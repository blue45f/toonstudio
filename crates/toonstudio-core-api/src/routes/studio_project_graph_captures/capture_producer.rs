#![forbid(unsafe_code)]
//! 검수 캡처 프로듀서(`/api/studio-project-graph/review-captures/{prepare,status,pages/:ordinal,complete,cancel}`, 5 라우트).

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage_types::StorageError;

use super::capture_commit::{cancel_capture, complete_capture};
use super::capture_contracts::{
    assert_admission_enabled, intent_key_for, is_valid_ordinal_str, load_and_verify_work_source,
    parse_capture_base, parse_intent, PreparedCaptureRecord,
};
use super::capture_png::{canonicalize_review_preview_png, STUDIO_REVIEW_PREVIEW_MAX_BYTES};
use super::ledger_guard::{delete_object_if_unreferenced, evict_prepared_capture_slot};
use super::multipart::parse_multipart_file_and_field;
use super::{
    canonical_json_string, canonical_sha256, err_code, no_store_json, parse_json_object,
    resolve_actor, with_ledger, CaptureSubject, PageRasterRecord,
    StudioProjectGraphCapturesLedger,
};

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (HttpMethod::Post, ["review-captures", "prepare"]) => {
            prepare_capture(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["review-captures", "status"]) => {
            capture_status(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Put, ["review-captures", "pages", _]) => {
            upload_capture_page(state, ledger, req, ctx, sub_o[2]).map(Some)
        }
        (HttpMethod::Post, ["review-captures", "complete"]) => {
            complete_capture(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Post, ["review-captures", "cancel"]) => {
            cancel_capture(state, ledger, req, ctx).map(Some)
        }
        _ => Ok(None),
    }
}

fn prepare_capture(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    assert_admission_enabled()?;
    let obj = parse_json_object(req)?;
    let capture_input = parse_capture_base(&obj, false)?;
    let work_id = capture_input["workId"].as_str().unwrap_or("");
    let intent_id = capture_input["intentId"].as_str().unwrap_or("");
    let expected_rev = capture_input["sourceServerRevision"].as_u64().unwrap_or(0);
    let expected_digest = capture_input["sourceContentDigest"].as_str().unwrap_or("");
    let page_count = capture_input["pageCount"].as_u64().unwrap_or(0) as usize;
    let device_id = capture_input["deviceId"].as_str().unwrap_or("");
    let created_at = capture_input["createdAt"].as_str().unwrap_or("");

    let key = intent_key_for(&actor.id, work_id, intent_id);
    let prior = with_ledger(state, ledger, true, |data| {
        Ok(data.prepared_captures.get(&key).cloned())
    })?;
    if let Some(rec) = prior {
        let _ = load_and_verify_work_source(
            state,
            &actor,
            work_id,
            expected_rev,
            expected_digest,
            page_count,
            false,
        )?;
        if canonical_json_string(&rec.capture_input) != canonical_json_string(&capture_input) {
            return Err(err_code(
                409,
                "preview-idempotency-conflict",
                "같은 intentId가 다른 캡처 요청에 이미 사용됐어요.",
            ));
        }
        return Ok(no_store_json(201, &rec.intent));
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

    if let Some(rids) = capture_input.get("reviewerIds").and_then(Value::as_array) {
        if !source.can_manage {
            return Err(err_code(
                403,
                "preview-access-denied",
                "검수자 지정은 관리 권한이 필요해요.",
            ));
        }
        for rid in rids {
            let s = rid.as_str().unwrap_or("");
            if !source.active_members.contains(s) {
                return Err(err_code(
                    409,
                    "reviewer_access_missing",
                    "작품 멤버가 아닌 검수자가 포함됐어요.",
                ));
            }
        }
    }

    let work_digest = canonical_sha256(&json!(work_id));
    let artifact_id = format!("review-manuscript-{work_digest}");
    let initial_id = format!("review-initial-{work_digest}");
    let workspace_id = format!("review-workspace-{work_digest}");
    let default_project_id = format!("review-project-{work_digest}");

    let project_payload = match state.storage.get_project_by_work(&source.owner_id, work_id) {
        Ok(p) => p,
        Err(StorageError::NotFound(_)) => {
            let input = json!({
                "projectId": default_project_id,
                "workId": work_id,
                "workspaceId": workspace_id,
                "artifact": {
                    "id": artifact_id,
                    "kind": "review-snapshot",
                    "title": "Review manuscript",
                    "scope": { "projectId": default_project_id },
                },
                "initialRevision": {
                    "id": initial_id,
                    "rootGraphHash": expected_digest,
                    "deviceId": device_id,
                    "createdAt": created_at,
                    "blobRefs": [],
                }
            });
            let _ = state.storage.create_project_graph(
                &source.owner_id,
                &format!("review-prepare:{intent_id}"),
                &input,
            );
            state
                .storage
                .get_project_by_work(&source.owner_id, work_id)
                .map_err(|_| database_unavailable_503("studio_project_graph"))?
        }
        Err(_) => return Err(database_unavailable_503("studio_project_graph")),
    };

    let project_id = project_payload["id"]
        .as_str()
        .ok_or_else(|| database_unavailable_503("studio_project_graph"))?
        .to_string();
    let has_artifact = project_payload["artifacts"]
        .as_array()
        .is_some_and(|arr| arr.iter().any(|a| a["id"].as_str() == Some(artifact_id.as_str())));
    let project_payload = if !has_artifact {
        let art_input = json!({
            "workspaceId": workspace_id,
            "artifact": {
                "id": artifact_id,
                "kind": "review-snapshot",
                "title": "Review manuscript",
                "scope": { "projectId": project_id },
            },
            "initialRevision": {
                "id": initial_id,
                "rootGraphHash": expected_digest,
                "deviceId": device_id,
                "createdAt": created_at,
                "blobRefs": [],
            }
        });
        let _ = state.storage.create_artifact(
            &source.owner_id,
            &project_id,
            &format!("review-artifact:{intent_id}"),
            &art_input,
        );
        state
            .storage
            .get_project_by_work(&source.owner_id, work_id)
            .map_err(|_| database_unavailable_503("studio_project_graph"))?
    } else {
        project_payload
    };

    let artifact_val = project_payload["artifacts"]
        .as_array()
        .and_then(|arr| arr.iter().find(|a| a["id"].as_str() == Some(artifact_id.as_str())))
        .ok_or_else(|| err_code(409, "preview-target-mismatch", "검수 아티팩트를 확인할 수 없어요."))?;
    if artifact_val["kind"].as_str() != Some("review-snapshot") {
        return Err(err_code(
            409,
            "preview-target-mismatch",
            "검수 스냅샷 아티팩트가 아니에요.",
        ));
    }
    let head_rev_id = artifact_val["headRevisionId"]
        .as_str()
        .ok_or_else(|| err_code(409, "preview-head-version-mismatch", "헤드 리비전이 없어요."))?
        .to_string();
    let revisions = state
        .storage
        .list_revisions(&source.owner_id, &artifact_id)
        .map_err(|_| database_unavailable_503("studio_project_graph"))?;
    let head_hash = revisions
        .iter()
        .find(|r| r.id == head_rev_id)
        .map(|r| r.root_graph_hash.clone())
        .ok_or_else(|| {
            err_code(409, "preview-head-version-mismatch", "헤드 리비전을 찾을 수 없어요.")
        })?;

    let mut source_revision_scope: Option<Value> = None;
    if let Some(sr) = capture_input.get("sourceRevision") {
        let sr_aid = sr["artifactId"].as_str().unwrap_or("");
        let sr_rid = sr["revisionId"].as_str().unwrap_or("");
        let sr_hash = sr["rootGraphHash"].as_str().unwrap_or("");
        if sr_hash != expected_digest {
            return Err(err_code(
                409,
                "preview-source-revision-mismatch",
                "원본 리비전 해시가 일치하지 않아요.",
            ));
        }
        let sr_art = project_payload["artifacts"]
            .as_array()
            .and_then(|arr| arr.iter().find(|a| a["id"].as_str() == Some(sr_aid)))
            .ok_or_else(|| {
                err_code(409, "preview-source-revision-mismatch", "원본 아티팩트를 찾을 수 없어요.")
            })?;
        let sr_revs = state
            .storage
            .list_revisions(&source.owner_id, sr_aid)
            .map_err(|_| {
                err_code(409, "preview-source-revision-mismatch", "원본 리비전을 조회할 수 없어요.")
            })?;
        if !sr_revs
            .iter()
            .any(|r| r.id == sr_rid && r.root_graph_hash == sr_hash)
        {
            return Err(err_code(
                409,
                "preview-source-revision-mismatch",
                "원본 리비전이 일치하지 않아요.",
            ));
        }
        source_revision_scope = Some(sr_art["scope"].clone());
    }

    let mut intent = capture_input.clone();
    if let Some(m) = intent.as_object_mut() {
        m.insert("projectId".into(), json!(project_id));
        m.insert("artifactId".into(), json!(artifact_id));
        m.insert("expectedHeadRevisionId".into(), json!(head_rev_id));
        m.insert("expectedHeadRootGraphHash".into(), json!(head_hash));
        if let Some(scope) = source_revision_scope {
            m.insert("sourceRevisionScope".into(), scope);
        }
    }

    let saved = with_ledger(state, ledger, false, |data| {
        if let Some(existing) = data.prepared_captures.get(&key) {
            if canonical_json_string(&existing.capture_input)
                != canonical_json_string(&capture_input)
            {
                return Err(err_code(
                    409,
                    "preview-idempotency-conflict",
                    "같은 intentId가 다른 캡처 요청에 이미 사용됐어요.",
                ));
            }
            return Ok(existing.intent.clone());
        }
        evict_prepared_capture_slot(data)?;
        let seq = data.alloc_seq();
        data.prepared_captures.insert(
            key.clone(),
            PreparedCaptureRecord {
                intent_key: key,
                actor_user_id: actor.id.clone(),
                capture_input,
                intent: intent.clone(),
                status: "pending".into(),
                pages: BTreeMap::new(),
                subject: None,
                completed_pages: Vec::new(),
                seq,
            },
        );
        data.revision = data.revision.saturating_add(1);
        Ok(intent)
    })?;

    Ok(no_store_json(201, &saved))
}

fn capture_status(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    let intent = parse_intent(Some(&Value::Object(obj)))?;
    let work_id = intent["workId"].as_str().unwrap_or("");
    let intent_id = intent["intentId"].as_str().unwrap_or("");
    let _ = load_and_verify_work_source(state, &actor, work_id, 0, "", 0, false)?;
    let key = intent_key_for(&actor.id, work_id, intent_id);
    let body = with_ledger(state, ledger, true, |data| {
        let rec = data
            .prepared_captures
            .get(&key)
            .filter(|r| canonical_json_string(&r.intent) == canonical_json_string(&intent))
            .ok_or_else(|| {
                err_code(409, "preview-intent-unprepared", "준비되지 않은 캡처 요청이에요.")
            })?;
        Ok(match rec.status.as_str() {
            "completed" => json!({
                "status": "completed",
                "subject": rec.subject.as_ref().map(CaptureSubject::to_json),
            }),
            "cancelled" => json!({ "status": "cancelled" }),
            _ => json!({ "status": "pending" }),
        })
    })?;
    Ok(no_store_json(201, &body))
}

fn upload_capture_page(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_ordinal: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    assert_admission_enabled()?;
    let ordinal = is_valid_ordinal_str(raw_ordinal)
        .ok_or_else(|| ApiError::bad_request("페이지 ordinal 형식이 올바르지 않아요."))?;
    let part = parse_multipart_file_and_field(
        req,
        "intent",
        8_192,
        STUDIO_REVIEW_PREVIEW_MAX_BYTES,
        "preview-byte-budget-exceeded",
        "preview-page-invalid",
    )?;
    if part.file_mime != "image/png" {
        return Err(err_code(
            400,
            "preview-page-invalid",
            "프리뷰 페이지는 image/png 형식이어야 해요.",
        ));
    }
    let intent_val: Value = serde_json::from_str(&part.field_value)
        .map_err(|_| ApiError::bad_request("intent JSON 형식이 올바르지 않아요."))?;
    let intent = parse_intent(Some(&intent_val))?;
    let work_id = intent["workId"].as_str().unwrap_or("");
    let intent_id = intent["intentId"].as_str().unwrap_or("");
    let page_count = intent["pageCount"].as_u64().unwrap_or(0) as usize;
    if ordinal >= page_count {
        return Err(err_code(
            400,
            "preview-page-invalid",
            "ordinal이 pageCount 범위를 벗어났어요.",
        ));
    }
    let expected_rev = intent["sourceServerRevision"].as_u64().unwrap_or(0);
    let expected_digest = intent["sourceContentDigest"].as_str().unwrap_or("");
    let source = load_and_verify_work_source(
        state,
        &actor,
        work_id,
        expected_rev,
        expected_digest,
        page_count,
        true,
    )?;

    let key = intent_key_for(&actor.id, work_id, intent_id);
    with_ledger(state, ledger, true, |data| {
        let rec = data
            .prepared_captures
            .get(&key)
            .filter(|r| canonical_json_string(&r.intent) == canonical_json_string(&intent))
            .ok_or_else(|| {
                err_code(409, "preview-intent-unprepared", "준비되지 않은 캡처 요청이에요.")
            })?;
        if rec.status != "pending" {
            return Err(err_code(
                409,
                "preview-intent-terminal",
                "이미 종료된 캡처 요청이에요.",
            ));
        }
        Ok(())
    })?;

    let page_identity = format!("{}:{ordinal}", canonical_sha256(&intent));
    let canonical = canonicalize_review_preview_png(&part.file_bytes, &page_identity)?;
    let storage = CaptureStorageBackend::from_env().ok_or_else(|| {
        err_code(503, "preview-storage-unavailable", "프리뷰 저장소를 사용할 수 없어요.")
    })?;
    let asset_id = format!("review-preview-{key}-{ordinal}");
    let control = json!({
        "documentId": work_id,
        "operationId": asset_id,
        "labels": { "kind": "review-preview-page", "ordinal": ordinal }
    })
    .to_string();
    let object_ref = storage
        .upload_immutable_v2(state, "derived", &canonical.bytes, "image/png", &control)
        .map_err(|_| {
            err_code(503, "preview-storage-unavailable", "프리뷰 페이지 업로드에 실패했어요.")
        })?;

    let project_id = intent["projectId"].as_str().unwrap_or("");
    let _ = state.storage.register_blob(
        &source.owner_id,
        project_id,
        &json!({
            "hash": canonical.sha256,
            "size": canonical.bytes.len(),
            "mediaType": "image/png",
            "objectKey": canonical_json_string(&object_ref),
        }),
    );

    let raster = PageRasterRecord {
        ordinal,
        sha256: canonical.sha256.clone(),
        byte_length: canonical.bytes.len(),
        media_type: "image/png".into(),
        width: canonical.width,
        height: canonical.height,
        object_ref: object_ref.clone(),
    };

    let write_res = with_ledger(state, ledger, false, |data| {
        let rec = data
            .prepared_captures
            .get_mut(&key)
            .filter(|r| canonical_json_string(&r.intent) == canonical_json_string(&intent))
            .ok_or_else(|| {
                err_code(409, "preview-intent-unprepared", "준비되지 않은 캡처 요청이에요.")
            })?;
        if rec.status != "pending" {
            return Err(err_code(
                409,
                "preview-intent-terminal",
                "이미 종료된 캡처 요청이에요.",
            ));
        }
        if let Some(prev) = rec.pages.get(&ordinal) {
            if prev.sha256 != raster.sha256
                || prev.width != raster.width
                || prev.height != raster.height
            {
                return Err(err_code(
                    409,
                    "preview-idempotency-conflict",
                    "같은 페이지 ordinal에 다른 이미지가 이미 등록됐어요.",
                ));
            }
        } else {
            rec.pages.insert(ordinal, raster.clone());
            data.revision = data.revision.saturating_add(1);
        }
        Ok(())
    });

    if let Err(err) = write_res {
        let _ = delete_object_if_unreferenced(state, ledger, &storage, &object_ref);
        return Err(err);
    }

    Ok(no_store_json(
        200,
        &json!({
            "ordinal": ordinal,
            "sha256": canonical.sha256,
            "width": canonical.width,
            "height": canonical.height,
        }),
    ))
}
