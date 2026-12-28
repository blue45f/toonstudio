#![forbid(unsafe_code)]
//! PG17 고정 검수 공유 생성·게스트 `PublicId` 검증·래스터 다운로드/워터마크 합성 헬퍼.

use std::collections::HashSet;

use serde_json::{json, Map, Value};

use super::super::pg17::{
    build_internal_object_ref, map_pg_err, parse_json_object_no_store, with_private_share_err,
};
use super::super::pinned_share_guest::ShareAccessKey;
use super::super::pinned_share_watermark::{
    render_pinned_share_watermark, supports_pinned_share_watermark,
};
use super::super::pinned_shares::{
    is_download_blocked, private_json, PINNED_SHARE_IMAGE_BYTES,
};
use super::super::{
    apply_private_share_headers, canonical_json_string, canonical_sha256, is_uuid,
    parse_capture_subject, require_bounded_str, CaptureSubject,
};
use crate::crypto::{base64url_encode, format_iso8601_utc, random_bytes, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::capture_attestation::CaptureSubjectPin;
use crate::pg_rw::studio_project_graph::capture_preview_objects::{
    load_pinned_share_create_source, read_pinned_share_page_object, verify_pinned_share_active_ro,
    PinnedSharePageLookup,
};
use crate::pg_rw::studio_project_graph::shares::{
    self as pg_shares, CreatePinnedShareInput, PinnedShareRecord,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

const PINNED_SHARE_TOTAL_BYTES: usize = 128 * 1024 * 1024;

fn pin_from_subject(s: &CaptureSubject) -> CaptureSubjectPin {
    CaptureSubjectPin {
        schema_version: s.schema_version,
        work_id: s.work_id.clone(),
        project_id: s.project_id.clone(),
        artifact_id: s.artifact_id.clone(),
        review_id: s.review_id.clone(),
        revision_id: s.revision_id.clone(),
        root_graph_hash: s.root_graph_hash.clone(),
    }
}

fn map_share_pg_err(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Conflict {
            code: Some(ref c), ..
        } if c == "studio_pinned_share_invalid-source" => super::share_err_private("invalid-source"),
        PgRwError::Conflict {
            code: Some(ref c), ..
        } if c == "studio_pinned_share_unavailable" => super::share_err_private("unavailable"),
        PgRwError::Conflict {
            code: Some(ref c), ..
        } if c == "studio_pinned_share_revoked" => super::share_err_private("revoked"),
        PgRwError::Conflict {
            code: Some(ref c), ..
        } if c == "studio_idempotency_conflict" => super::share_err_private("conflict"),
        PgRwError::Conflict {
            code: Some(ref c), ..
        } if c == "studio_share_quota" => super::share_err_private("quota"),
        other => with_private_share_err(map_pg_err(other)),
    }
}

fn parse_create_input(
    obj: &Map<String, Value>,
) -> Result<(CaptureSubject, Value, Vec<usize>), ApiError> {
    for k in obj.keys() {
        if !matches!(
            k.as_str(),
            "id" | "operationId"
                | "subject"
                | "title"
                | "instructions"
                | "purpose"
                | "role"
                | "pageOrdinals"
                | "expiresInHours"
                | "watermark"
                | "downloadPolicy"
                | "guestDecision"
                | "versionPolicy"
                | "rightsStatement"
                | "publicationConsent"
        ) {
            return Err(ApiError::bad_request("허용되지 않은 공유 필드가 포함됐어요."));
        }
    }
    let id = obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("id는 UUID여야 해요."))?;
    let op_id = obj
        .get("operationId")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("operationId는 UUID여야 해요."))?;
    let subject = parse_capture_subject(obj.get("subject"))?;
    let title = require_bounded_str(obj, "title", 1, 160)?;
    let instructions = obj
        .get("instructions")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.chars().count() <= 2_000)
        .ok_or_else(|| ApiError::bad_request("instructions 형식이 올바르지 않아요."))?;
    let purpose = obj
        .get("purpose")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "external-review" | "mentoring" | "showcase"))
        .ok_or_else(|| ApiError::bad_request("purpose가 올바르지 않아요."))?;
    let role = obj
        .get("role")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "viewer" | "commenter"))
        .ok_or_else(|| ApiError::bad_request("role이 올바르지 않아요."))?;
    let ord_arr = obj
        .get("pageOrdinals")
        .and_then(Value::as_array)
        .filter(|a| (1..=100).contains(&a.len()))
        .ok_or_else(|| ApiError::bad_request("pageOrdinals는 1~100개여야 해요."))?;
    let mut ordinals = Vec::with_capacity(ord_arr.len());
    let mut seen_ord = HashSet::new();
    for v in ord_arr {
        let o = v
            .as_u64()
            .filter(|&n| n <= 99_999)
            .ok_or_else(|| ApiError::bad_request("pageOrdinals 항목이 올바르지 않아요."))?
            as usize;
        if !seen_ord.insert(o) {
            return Err(ApiError::bad_request("중복된 pageOrdinals가 있어요."));
        }
        ordinals.push(o);
    }
    let expires_in_hours = obj
        .get("expiresInHours")
        .and_then(Value::as_u64)
        .filter(|&h| (1..=720).contains(&h))
        .ok_or_else(|| ApiError::bad_request("expiresInHours는 1~720 사이 정수여야 해요."))?;
    let watermark = obj
        .get("watermark")
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("watermark는 불리언이어야 해요."))?;
    let rights_statement = obj
        .get("rightsStatement")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.chars().count() <= 2_000)
        .ok_or_else(|| ApiError::bad_request("rightsStatement 형식이 올바르지 않아요."))?;
    let publication_consent = obj
        .get("publicationConsent")
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("publicationConsent는 불리언이어야 해요."))?;
    let download_policy = match obj.get("downloadPolicy") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .filter(|s| matches!(*s, "blocked" | "allowed"))
                .ok_or_else(|| ApiError::bad_request("downloadPolicy가 올바르지 않아요."))?,
        ),
    };
    let guest_decision = match obj.get("guestDecision") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .filter(|s| matches!(*s, "none" | "approve-or-request-changes"))
                .ok_or_else(|| ApiError::bad_request("guestDecision이 올바르지 않아요."))?,
        ),
    };
    let version_policy = match obj.get("versionPolicy") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .filter(|s| matches!(*s, "pinned" | "latest-only"))
                .ok_or_else(|| ApiError::bad_request("versionPolicy가 올바르지 않아요."))?,
        ),
    };

    if purpose == "showcase"
        && (!publication_consent || role != "viewer" || rights_statement.is_empty())
    {
        return Err(ApiError::bad_request(
            "쇼케이스는 공개 동의·권리 진술·읽기 전용 권한이 필요해요.",
        ));
    }
    if purpose != "showcase" && publication_consent {
        return Err(ApiError::bad_request(
            "비공개 공유 링크에는 공개 동의를 켤 수 없어요.",
        ));
    }
    if guest_decision == Some("approve-or-request-changes")
        && (purpose != "external-review" || role != "commenter")
    {
        return Err(ApiError::bad_request(
            "게스트 결정은 외부 검토 댓글 링크에서만 켤 수 있어요.",
        ));
    }
    if version_policy == Some("latest-only") && purpose == "showcase" {
        return Err(ApiError::bad_request(
            "쇼케이스 공유본은 고정 버전 정책만 사용할 수 있어요.",
        ));
    }

    let mut clean = Map::new();
    clean.insert("id".into(), json!(id));
    clean.insert("operationId".into(), json!(op_id));
    clean.insert("subject".into(), subject.to_json());
    clean.insert("title".into(), json!(title));
    clean.insert("instructions".into(), json!(instructions));
    clean.insert("purpose".into(), json!(purpose));
    clean.insert("role".into(), json!(role));
    clean.insert("pageOrdinals".into(), json!(ordinals));
    clean.insert("expiresInHours".into(), json!(expires_in_hours));
    clean.insert("watermark".into(), json!(watermark));
    if let Some(dp) = download_policy {
        clean.insert("downloadPolicy".into(), json!(dp));
    }
    if let Some(gd) = guest_decision {
        clean.insert("guestDecision".into(), json!(gd));
    }
    if let Some(vp) = version_policy {
        clean.insert("versionPolicy".into(), json!(vp));
    }
    clean.insert("rightsStatement".into(), json!(rights_statement));
    clean.insert("publicationConsent".into(), json!(publication_consent));
    Ok((subject, Value::Object(clean), ordinals))
}

pub(super) fn owner_create(
    pool: &PgRwPool,
    req: &HttpRequest,
    actor_id: &str,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let obj = parse_json_object_no_store(req).map_err(with_private_share_err)?;
    let (subject, input, ordinals) = parse_create_input(&obj).map_err(with_private_share_err)?;
    if subject.work_id != work_id {
        return Err(super::share_err_private("invalid-source"));
    }
    let share_id = input["id"].as_str().unwrap_or("").to_string();
    let op_id = input["operationId"].as_str().unwrap_or("").to_string();
    let req_hash = canonical_sha256(&input);
    // 권한 확인 직후, 현재 캡처·승인·스토리지 검증 전에 동일 operationId 재시도 결과를 먼저 반환한다.
    if let Some(existing) =
        pg_shares::find_pinned_share_by_op_ro(pool, actor_id, work_id, &op_id, &req_hash)
            .map_err(map_share_pg_err)?
    {
        return Ok(private_json(
            200,
            &json!({
                "share": super::pinned_share_owner_dto(&existing),
                "token": Value::Null,
                "replayed": true,
            }),
        ));
    }
    let purpose = input["purpose"].as_str().unwrap_or("");
    let is_showcase = purpose == "showcase";
    let src = load_pinned_share_create_source(
        pool,
        actor_id,
        pin_from_subject(&subject),
        ordinals,
        is_showcase,
    )
    .map_err(map_share_pg_err)?;
    if CaptureStorageBackend::from_env().is_none_or(|b| b.provider_id_for("derived").is_none()) {
        return Err(super::share_err_private("unavailable"));
    }
    let watermark_required =
        input["watermark"].as_bool() == Some(true) || is_download_blocked(&input);
    let mut total_bytes = 0usize;
    for p in &src.pages {
        let byte_len = p.get("byteLength").and_then(Value::as_u64).unwrap_or(0) as usize;
        let width = p.get("width").and_then(Value::as_u64).unwrap_or(0) as u32;
        let height = p.get("height").and_then(Value::as_u64).unwrap_or(0) as u32;
        let media_type = p.get("mediaType").and_then(Value::as_str).unwrap_or("");
        if byte_len == 0 || byte_len > PINNED_SHARE_IMAGE_BYTES {
            return Err(super::share_err_private("invalid-source"));
        }
        if watermark_required
            && !supports_pinned_share_watermark(media_type, byte_len, width, height)
        {
            return Err(super::share_err_private("protected-preview-unsupported"));
        }
        total_bytes = total_bytes.saturating_add(byte_len);
    }
    if total_bytes > PINNED_SHARE_TOTAL_BYTES {
        return Err(super::share_err_private("invalid-source"));
    }

    let now_ms = unix_timestamp_ms();
    let expires_in_hours = input["expiresInHours"].as_u64().unwrap_or(24);
    let created_at = format_iso8601_utc(now_ms);
    let expires_at = format_iso8601_utc(now_ms.saturating_add(expires_in_hours * 3_600_000));
    let raw_token = base64url_encode(
        &random_bytes(32).map_err(|_| super::share_err_private("unavailable"))?,
    );
    let token_hash = sha256_hex(raw_token.as_bytes());
    let snapshot = json!({
        "contract": "studio-pinned-review-share-v1",
        "input": input,
        "pages": src.pages,
        "createdBy": actor_id,
        "managerDigest": src.manager_digest,
        "createdAt": created_at,
        "expiresAt": expires_at,
        "approvalDigest": if is_showcase { json!(src.approval_digest) } else { Value::Null },
    });
    let snapshot_hash = canonical_sha256(&snapshot);

    let replayed = pg_shares::create_pinned_share(
        pool,
        actor_id,
        CreatePinnedShareInput {
            id: share_id.clone(),
            work_id: work_id.to_string(),
            review_id: subject.review_id,
            operation_id: op_id,
            request_hash: req_hash,
            token_hash,
            snapshot,
            snapshot_hash,
            created_at,
            expires_at,
        },
    )
    .map_err(map_share_pg_err)?;

    let rec = pg_shares::get_pinned_share_by_id_ro(pool, actor_id, work_id, &share_id)
        .map_err(map_share_pg_err)?
        .ok_or_else(|| super::share_err_private("unavailable"))?;
    let token_out = if replayed || is_showcase {
        Value::Null
    } else {
        json!(raw_token)
    };
    Ok(private_json(
        200,
        &json!({
            "share": super::pinned_share_owner_dto(&rec),
            "token": token_out,
            "replayed": replayed,
        }),
    ))
}

pub(super) fn resolve_guest_share_pg(
    pool: &PgRwPool,
    access: &ShareAccessKey,
) -> Result<(Option<String>, PinnedShareRecord), ApiError> {
    let (token_hash, resolved) = match access {
        ShareAccessKey::Token(t) => {
            let h = sha256_hex(t.as_bytes());
            let r = pg_shares::resolve_pinned_share_ro(pool, &h).map_err(map_share_pg_err)?;
            (Some(h), r)
        }
        ShareAccessKey::PublicId(pid) => {
            let r = pg_shares::resolve_pinned_share_by_public_id_ro(pool, pid)
                .map_err(map_share_pg_err)?;
            (None, r)
        }
    };
    let (rec, expired, superseded) =
        resolved.ok_or_else(|| super::share_err_private("not-found"))?;
    if rec.revoked_at.is_some() {
        return Err(super::share_err_private("revoked"));
    }
    if expired {
        return Err(super::share_err_private("expired"));
    }
    if superseded {
        return Err(super::share_err_private("superseded"));
    }
    let input = rec.snapshot.get("input").unwrap_or(&Value::Null);
    let is_showcase = input.get("purpose").and_then(Value::as_str) == Some("showcase");
    if matches!(access, ShareAccessKey::PublicId(_)) && !is_showcase {
        return Err(super::share_err_private("not-found"));
    }
    let subject = parse_capture_subject(input.get("subject"))
        .map_err(|_| super::share_err_private("invalid-source"))?;
    let expected_mgr = rec
        .snapshot
        .get("managerDigest")
        .and_then(Value::as_str)
        .ok_or_else(|| super::share_err_private("unavailable"))?;
    let expected_approval = rec
        .snapshot
        .get("approvalDigest")
        .and_then(Value::as_str)
        .map(str::to_string);
    verify_pinned_share_active_ro(
        pool,
        &rec.work_id,
        &rec.created_by,
        pin_from_subject(&subject),
        expected_mgr,
        expected_approval,
        is_showcase,
    )
    .map_err(map_share_pg_err)?;
    Ok((token_hash, rec))
}

pub(super) fn guest_page_fetch_and_watermark(
    state: &CoreState,
    pool: &PgRwPool,
    access: &ShareAccessKey,
    rec: &PinnedShareRecord,
    ordinal: u64,
    intent: &str,
) -> Result<HttpResponse, ApiError> {
    let input = rec.snapshot.get("input").unwrap_or(&Value::Null);
    let download_blocked = is_download_blocked(input);
    if intent == "download" && download_blocked {
        return Err(super::share_err_private("forbidden"));
    }
    let expected_page = rec
        .snapshot
        .get("pages")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|p| p.get("ordinal").and_then(Value::as_u64) == Some(ordinal))
        })
        .ok_or_else(|| super::share_err_private("forbidden"))?;
    let subject = parse_capture_subject(input.get("subject"))
        .map_err(|_| super::share_err_private("invalid-source"))?;
    let is_showcase = input.get("purpose").and_then(Value::as_str) == Some("showcase");
    let expected_mgr = rec
        .snapshot
        .get("managerDigest")
        .and_then(Value::as_str)
        .ok_or_else(|| super::share_err_private("unavailable"))?;
    let expected_approval = rec
        .snapshot
        .get("approvalDigest")
        .and_then(Value::as_str)
        .map(str::to_string);
    let storage = CaptureStorageBackend::from_env()
        .filter(|b| b.provider_id_for("derived").is_some())
        .ok_or_else(|| super::share_err_private("unavailable"))?;
    let verified = read_pinned_share_page_object(
        pool,
        PinnedSharePageLookup {
            work_id: &rec.work_id,
            created_by: &rec.created_by,
            subject: pin_from_subject(&subject),
            expected_manager_digest: expected_mgr,
            expected_approval_digest: expected_approval,
            is_showcase,
            ordinal: ordinal as usize,
        },
    )
    .map_err(map_share_pg_err)?;
    if canonical_json_string(&verified.public_page_json()) != canonical_json_string(expected_page) {
        return Err(super::share_err_private("unavailable"));
    }
    let internal_ref = build_internal_object_ref(&verified.object);
    let raw_bytes = storage
        .fetch_signed_object(
            state,
            &internal_ref,
            &verified.media_type,
            verified.byte_length,
            &verified.sha256,
            PINNED_SHARE_IMAGE_BYTES,
        )
        .map_err(|_| super::share_err_private("unavailable"))?;

    let watermark = input.get("watermark").and_then(Value::as_bool) == Some(true);
    let (out_bytes, out_mime) = if watermark || download_blocked {
        let burned = render_pinned_share_watermark(
            &raw_bytes,
            &verified.media_type,
            verified.width,
            verified.height,
        )
        .map_err(with_private_share_err)?;
        (burned, "image/png")
    } else {
        (raw_bytes, verified.media_type.as_str())
    };

    // 원격 조회·워터마크 합성 종료 후 권한·보호 정책 변경 여부를 재확인한다(TOCTOU 방어).
    let (_, current) = resolve_guest_share_pg(pool, access)?;
    let cur_input = current.snapshot.get("input").unwrap_or(&Value::Null);
    if intent == "download" && is_download_blocked(cur_input) {
        return Err(super::share_err_private("forbidden"));
    }
    if current.id != rec.id
        || cur_input.get("watermark") != input.get("watermark")
        || is_download_blocked(cur_input) != download_blocked
    {
        return Err(super::share_err_private("unavailable"));
    }

    let ext = match out_mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        _ => "webp",
    };
    let mut res = HttpResponse::text(200, out_mime, out_bytes);
    apply_private_share_headers(&mut res);
    res.set_header(
        "Content-Disposition",
        &format!("inline; filename=\"review-page-{}.{ext}\"", ordinal + 1),
    );
    Ok(res)
}
