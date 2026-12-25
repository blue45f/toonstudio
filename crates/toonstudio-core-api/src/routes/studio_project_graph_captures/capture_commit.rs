#![forbid(unsafe_code)]
//! 검수 캡처 완료·취소(`/api/studio-project-graph/review-captures/{complete,cancel}`).

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::capture_contracts::{
    assert_admission_enabled, intent_key_for, load_and_verify_work_source, parse_capture_base,
    parse_intent,
};
use super::capture_png::STUDIO_REVIEW_PREVIEW_VALIDATOR;
use super::ledger_guard::{
    delete_object_if_unreferenced, evict_attested_capture_slot, is_object_referenced,
    MAX_SOURCE_SNAPSHOT_BYTES,
};
use super::{
    canonical_json_string, canonical_sha256, check_exact_keys, err_code, is_sha256_hex,
    no_store_json, parse_json_object, resolve_actor, with_ledger, AttestedCaptureRecord,
    CaptureSubject, StudioProjectGraphCapturesLedger,
};

pub(super) fn complete_capture(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    assert_admission_enabled()?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["intent", "pages"])?;
    let intent = parse_intent(obj.get("intent"))?;
    let work_id = intent["workId"].as_str().unwrap_or("");
    let project_id = intent["projectId"].as_str().unwrap_or("");
    let artifact_id = intent["artifactId"].as_str().unwrap_or("");
    let intent_id = intent["intentId"].as_str().unwrap_or("");
    let expected_head = intent["expectedHeadRevisionId"].as_str().unwrap_or("");
    let expected_rev = intent["sourceServerRevision"].as_u64().unwrap_or(0);
    let expected_digest = intent["sourceContentDigest"].as_str().unwrap_or("");
    let page_count = intent["pageCount"].as_u64().unwrap_or(0) as usize;
    let title = intent["title"].as_str().unwrap_or("");
    let device_id = intent["deviceId"].as_str().unwrap_or("");
    let created_at = intent["createdAt"].as_str().unwrap_or("");

    let pages_arr = obj
        .get("pages")
        .and_then(Value::as_array)
        .filter(|a| a.len() == page_count)
        .ok_or_else(|| ApiError::bad_request("pages 길이가 pageCount와 일치해야 해요."))?;
    let mut pages = Vec::with_capacity(page_count);
    let mut seen_hashes = HashSet::new();
    for (idx, item) in pages_arr.iter().enumerate() {
        let p = item
            .as_object()
            .ok_or_else(|| ApiError::bad_request("pages 항목은 JSON 객체여야 해요."))?;
        check_exact_keys(p, &["ordinal", "sha256"])?;
        let ord = p.get("ordinal").and_then(Value::as_u64).map(|v| v as usize);
        let sha = p.get("sha256").and_then(Value::as_str).unwrap_or("");
        if ord != Some(idx) || !is_sha256_hex(sha) || !seen_hashes.insert(sha.to_string()) {
            return Err(ApiError::bad_request(
                "pages 순서와 고유 해시가 올바르지 않아요.",
            ));
        }
        pages.push((idx, sha.to_string()));
    }

    let key = intent_key_for(&actor.id, work_id, intent_id);
    let _ = load_and_verify_work_source(
        state,
        &actor,
        work_id,
        expected_rev,
        expected_digest,
        page_count,
        false,
    )?;

    let precheck = with_ledger(state, ledger, true, |data| {
        data.prepared_captures
            .get(&key)
            .filter(|r| canonical_json_string(&r.intent) == canonical_json_string(&intent))
            .cloned()
            .ok_or_else(|| {
                err_code(409, "preview-intent-unprepared", "준비되지 않은 캡처 요청이에요.")
            })
    })?;

    if precheck.status == "completed" {
        if precheck.completed_pages != pages {
            return Err(err_code(
                409,
                "preview-idempotency-conflict",
                "이미 다른 페이지 목록으로 완료된 캡처예요.",
            ));
        }
        return Ok(no_store_json(
            201,
            &json!({
                "status": "completed",
                "subject": precheck.subject.as_ref().map(CaptureSubject::to_json),
            }),
        ));
    }
    if precheck.status == "cancelled" {
        return Ok(no_store_json(201, &json!({ "status": "cancelled" })));
    }

    let source = load_and_verify_work_source(
        state,
        &actor,
        work_id,
        expected_rev,
        expected_digest,
        page_count,
        true,
    )?;

    let mut page_rasters = Vec::with_capacity(page_count);
    for (ord, sha) in &pages {
        let stored = precheck.pages.get(ord).ok_or_else(|| {
            err_code(409, "preview-blob-unready", "누락된 프리뷰 페이지가 있어요.")
        })?;
        if stored.sha256 != *sha {
            return Err(err_code(
                409,
                "preview-blob-unready",
                "업로드된 페이지 해시가 일치하지 않아요.",
            ));
        }
        page_rasters.push(stored.clone());
    }

    let checkpoint_id = format!("review-checkpoint-{key}");
    let submission_id = format!("review-submission-{key}");
    let revision_id = format!("review-snapshot-{key}");
    let review_id = format!("review-{key}");

    let designated_reviewers: Vec<String> =
        if let Some(arr) = intent.get("reviewerIds").and_then(Value::as_array) {
            if !source.can_manage {
                return Err(err_code(
                    403,
                    "preview-access-denied",
                    "검수자 지정은 관리 권한이 필요해요.",
                ));
            }
            let mut out = Vec::with_capacity(arr.len());
            for v in arr {
                let s = v.as_str().unwrap_or("");
                if !source.active_members.contains(s) {
                    return Err(err_code(
                        409,
                        "reviewer_access_missing",
                        "작품 멤버가 아닌 검수자가 포함됐어요.",
                    ));
                }
                out.push(s.to_string());
            }
            out
        } else {
            vec![source.owner_id.clone()]
        };

    let snap_bytes = canonical_json_string(&source.doc).into_bytes();
    if snap_bytes.is_empty() || snap_bytes.len() > MAX_SOURCE_SNAPSHOT_BYTES {
        return Err(err_code(
            413,
            "preview-byte-budget-exceeded",
            "원고 스냅샷 크기가 허용 한도를 초과했어요.",
        ));
    }
    let snap_sha256 = sha256_hex(&snap_bytes);
    let storage = CaptureStorageBackend::from_env().ok_or_else(|| {
        err_code(
            503,
            "preview-storage-unavailable",
            "프리뷰 저장소를 사용할 수 없어요.",
        )
    })?;
    let source_snapshot_ref = storage
        .upload_immutable_v2(
            state,
            "derived",
            &snap_bytes,
            "application/json",
            "studio-review-capture-snapshot",
        )
        .map_err(|_| {
            err_code(
                503,
                "preview-storage-unavailable",
                "원고 스냅샷 업로드에 실패했어요.",
            )
        })?;
    let snap_byte_length = snap_bytes.len();
    let cleanup_snapshot = || {
        let _ = delete_object_if_unreferenced(state, ledger, &storage, &source_snapshot_ref);
    };

    let scope = json!({ "projectId": project_id });
    let blob_refs: Vec<Value> = page_rasters
        .iter()
        .map(|p| json!({ "sha256": p.sha256, "role": "preview", "ordinal": p.ordinal }))
        .collect();
    let payload_hash = canonical_sha256(&json!({
        "intent": intent,
        "previews": pages.iter().map(|(o, s)| json!({ "ordinal": o, "sha256": s })).collect::<Vec<_>>(),
        "validation": STUDIO_REVIEW_PREVIEW_VALIDATOR,
    }));

    let commit_step = |rev_id: &str, kind: &str, parent: &str, cmd_id: &str, blobs: Vec<Value>| {
        state.storage.commit_revision(
            &source.owner_id,
            artifact_id,
            parent,
            cmd_id,
            &json!({
                "revisionId": rev_id,
                "kind": kind,
                "parentIds": [parent],
                "rootGraphHash": expected_digest,
                "deviceId": device_id,
                "createdAt": created_at,
                "message": title,
                "blobRefs": blobs,
                "command": {
                    "id": cmd_id,
                    "type": "review.snapshot-create",
                    "scope": scope,
                    "payloadHash": payload_hash,
                    "issuedAt": created_at,
                }
            }),
        )
    };
    if commit_step(
        &checkpoint_id,
        "checkpoint",
        expected_head,
        &format!("review-cp-{key}"),
        Vec::new(),
    )
    .is_err()
    {
        cleanup_snapshot();
        return Err(err_code(
            409,
            "preview-head-version-mismatch",
            "헤드 리비전이 변경됐어요.",
        ));
    }
    if commit_step(
        &submission_id,
        "submission",
        &checkpoint_id,
        &format!("review-sub-{key}"),
        Vec::new(),
    )
    .is_err()
    {
        cleanup_snapshot();
        return Err(err_code(
            409,
            "preview-head-version-mismatch",
            "제출 리비전 커밋에 실패했어요.",
        ));
    }
    if commit_step(
        &revision_id,
        "review-snapshot",
        &submission_id,
        &format!("review-capture-{key}"),
        blob_refs,
    )
    .is_err()
    {
        cleanup_snapshot();
        return Err(err_code(
            409,
            "preview-head-version-mismatch",
            "검수 스냅샷 커밋에 실패했어요.",
        ));
    }

    if state
        .storage
        .create_review(
            &source.owner_id,
            artifact_id,
            &json!({
                "id": review_id,
                "revisionId": revision_id,
                "title": title,
                "reviewerIds": designated_reviewers,
            }),
        )
        .is_err()
    {
        cleanup_snapshot();
        return Err(err_code(
            409,
            "preview-review-create-failed",
            "검수 레코드 생성에 실패했어요.",
        ));
    }

    let subject = CaptureSubject {
        schema_version: 1,
        project_id: project_id.to_string(),
        work_id: work_id.to_string(),
        artifact_id: artifact_id.to_string(),
        review_id: review_id.clone(),
        revision_id,
        root_graph_hash: expected_digest.to_string(),
    };

    let mut attested = AttestedCaptureRecord {
        subject: subject.clone(),
        owner_user_id: source.owner_id,
        source_server_revision: source.revision,
        source_snapshot_ref: source_snapshot_ref.clone(),
        source_snapshot_sha256: snap_sha256,
        source_snapshot_byte_length: snap_byte_length,
        page_rasters,
        created_by: actor.id,
        created_at: created_at.to_string(),
        source_revision: intent.get("sourceRevision").cloned(),
        source_revision_scope: intent.get("sourceRevisionScope").cloned(),
        seq: 0,
    };

    let now_ms = unix_timestamp_ms() as i64;
    let commit_res = with_ledger(state, ledger, false, |data| {
        let Some(rec) = data.prepared_captures.get(&key) else {
            return Err(err_code(
                409,
                "preview-intent-unprepared",
                "준비되지 않은 캡처 요청이에요.",
            ));
        };
        if canonical_json_string(&rec.intent) != canonical_json_string(&intent) {
            return Err(err_code(
                409,
                "preview-intent-unprepared",
                "준비되지 않은 캡처 요청이에요.",
            ));
        }
        if rec.status == "cancelled" {
            return Ok(json!({ "status": "cancelled" }));
        }
        if rec.status == "completed" {
            if rec.completed_pages != pages {
                return Err(err_code(
                    409,
                    "preview-idempotency-conflict",
                    "이미 다른 페이지 목록으로 완료된 캡처예요.",
                ));
            }
            return Ok(json!({
                "status": "completed",
                "subject": rec.subject.as_ref().map(CaptureSubject::to_json),
            }));
        }
        if rec.status != "pending" {
            return Err(err_code(
                409,
                "preview-intent-terminal",
                "이미 종료된 캡처 요청이에요.",
            ));
        }
        for (ord, sha) in &pages {
            if rec.pages.get(ord).is_none_or(|p| p.sha256 != *sha) {
                return Err(err_code(
                    409,
                    "preview-blob-unready",
                    "업로드된 페이지 해시가 일치하지 않아요.",
                ));
            }
        }
        evict_attested_capture_slot(state, data, now_ms)?;
        attested.seq = data.alloc_seq();
        data.attested_captures.insert(review_id, attested);
        let rec_mut = data.prepared_captures.get_mut(&key).expect("present");
        rec_mut.status = "completed".into();
        rec_mut.subject = Some(subject.clone());
        rec_mut.completed_pages = pages;
        data.revision = data.revision.saturating_add(1);
        Ok(json!({ "status": "completed", "subject": subject.to_json() }))
    });

    match commit_res {
        Ok(body) => {
            if body["status"] == "cancelled" {
                cleanup_snapshot();
            }
            Ok(no_store_json(201, &body))
        }
        Err(err) => {
            cleanup_snapshot();
            Err(err)
        }
    }
}

pub(super) fn cancel_capture(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["intent"])?;
    let intent_val = obj
        .get("intent")
        .ok_or_else(|| ApiError::bad_request("intent가 필요해요."))?;
    let (work_id, intent_id, exact_intent) = if let Ok(full) = parse_intent(Some(intent_val)) {
        (
            full["workId"].as_str().unwrap_or("").to_string(),
            full["intentId"].as_str().unwrap_or("").to_string(),
            Some(full),
        )
    } else {
        let base_obj = intent_val
            .as_object()
            .ok_or_else(|| ApiError::bad_request("intent는 JSON 객체여야 해요."))?;
        let base = parse_capture_base(base_obj, false)?;
        (
            base["workId"].as_str().unwrap_or("").to_string(),
            base["intentId"].as_str().unwrap_or("").to_string(),
            None,
        )
    };
    let _ = load_and_verify_work_source(state, &actor, &work_id, 0, "", 0, false)?;
    let key = intent_key_for(&actor.id, &work_id, &intent_id);

    let (status_val, objects_to_delete) = with_ledger(state, ledger, false, |data| {
        let Some(rec) = data.prepared_captures.get_mut(&key) else {
            return Ok((
                json!({ "status": "cancelled", "cleanupPending": false }),
                Vec::new(),
            ));
        };
        if let Some(ref full) = exact_intent {
            if canonical_json_string(&rec.intent) != canonical_json_string(full) {
                return Err(err_code(
                    409,
                    "preview-intent-unprepared",
                    "캡처 intent가 일치하지 않아요.",
                ));
            }
        }
        if rec.status == "completed" {
            return Ok((
                json!({
                    "status": "completed",
                    "subject": rec.subject.as_ref().map(CaptureSubject::to_json),
                }),
                Vec::new(),
            ));
        }
        rec.status = "cancelled".into();
        let candidate_objs: Vec<Value> =
            rec.pages.values().map(|p| p.object_ref.clone()).collect();
        data.revision = data.revision.saturating_add(1);
        let now_ms = unix_timestamp_ms() as i64;
        let objs: Vec<Value> = candidate_objs
            .into_iter()
            .filter(|o| !is_object_referenced(data, o, now_ms))
            .collect();
        Ok((json!({ "status": "cancelled" }), objs))
    })?;

    if status_val["status"] == "completed" || status_val.get("cleanupPending").is_some() {
        return Ok(no_store_json(201, &status_val));
    }

    let mut cleanup_pending = false;
    if !objects_to_delete.is_empty() {
        if let Some(storage) = CaptureStorageBackend::from_env() {
            for obj_ref in objects_to_delete {
                if delete_object_if_unreferenced(state, ledger, &storage, &obj_ref).is_err() {
                    cleanup_pending = true;
                }
            }
        } else {
            cleanup_pending = true;
        }
    }
    Ok(no_store_json(
        201,
        &json!({ "status": "cancelled", "cleanupPending": cleanup_pending }),
    ))
}
