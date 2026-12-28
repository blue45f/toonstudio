#![forbid(unsafe_code)]
//! `GET /api/studio-project-graph/reviews/:reviewId/previews` — 검수 프리뷰 서명 URL 조회 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};
use url::Url;

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger_guard::load_attested_source_snapshot;
use super::source_map::derive_review_page_mapping;
use super::{
    err_code, is_sha256_hex, no_store_json, parse_capture_subject, require_entity_id,
    resolve_actor, resolve_live_review_approval, resolve_work_access, with_ledger,
    StudioProjectGraphCapturesLedger,
};

const PREVIEW_PAGE_SIZE: usize = 32;
const PREVIEW_URL_TTL_SECS: u64 = 30;

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        return Ok(None);
    }
    if !matches!(sub_l, ["reviews", _, "previews"]) {
        return Ok(None);
    }
    let review_id = require_entity_id(sub_o[1], "reviewId")?;
    get_review_previews(state, ledger, req, ctx, review_id).map(Some)
}

fn parse_preview_cursor(raw: &str) -> Option<(usize, &str)> {
    let (ord_s, hex) = raw.split_once('.')?;
    let ord = if ord_s == "0" {
        0
    } else if !ord_s.is_empty()
        && ord_s.len() <= 7
        && ord_s
            .as_bytes()
            .first()
            .is_some_and(|b| b.is_ascii_digit() && *b != b'0')
        && ord_s.bytes().all(|b| b.is_ascii_digit())
    {
        ord_s.parse::<usize>().ok()?
    } else {
        return None;
    };
    (ord <= 1_000_000 && is_sha256_hex(hex)).then_some((ord, hex))
}

fn get_review_previews(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    review_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    for key in req.query.keys() {
        if !matches!(
            key.as_str(),
            "projectId" | "workId" | "artifactId" | "revisionId" | "rootGraphHash" | "cursor"
        ) {
            return Err(ApiError::bad_request(
                "허용되지 않은 프리뷰 쿼리 파라미터가 포함됐어요.",
            ));
        }
    }
    let q = |k: &str| -> Result<String, ApiError> {
        let vals = req
            .query
            .get(k)
            .filter(|v| v.len() == 1)
            .ok_or_else(|| ApiError::bad_request(&format!("{k} 파라미터가 필요해요.")))?;
        Ok(vals[0].clone())
    };
    let subject = parse_capture_subject(Some(&json!({
        "schemaVersion": 1,
        "projectId": q("projectId")?,
        "workId": q("workId")?,
        "artifactId": q("artifactId")?,
        "reviewId": review_id,
        "revisionId": q("revisionId")?,
        "rootGraphHash": q("rootGraphHash")?,
    })))?;
    let cursor = match req.query.get("cursor") {
        None => None,
        Some(vals) if vals.len() == 1 => {
            let parsed = parse_preview_cursor(&vals[0])
                .ok_or_else(|| ApiError::bad_request("cursor 형식이 올바르지 않아요."))?;
            Some((parsed.0, parsed.1.to_string()))
        }
        _ => return Err(ApiError::bad_request("cursor 형식이 올바르지 않아요.")),
    };

    // ACL check runs BEFORE storage readiness
    let access = resolve_work_access(state, &actor, &subject.work_id)?.ok_or_else(|| {
        err_code(
            404,
            "studio_review_preview_not_found",
            "검수 프리뷰를 찾을 수 없어요.",
        )
    })?;
    if !access.view {
        return Err(err_code(
            403,
            "studio_project_forbidden",
            "이 검수에 접근할 권한이 없어요.",
        ));
    }

    let preview_res = |body: Value| {
        let mut res = no_store_json(200, &body);
        res.set_header("Referrer-Policy", "no-referrer");
        res
    };

    let capture = with_ledger(state, ledger, true, |data| {
        Ok(data.attested_captures.get(review_id).cloned())
    })?;
    let Some(capture) = capture else {
        if let Some(live) = resolve_live_review_approval(state, &subject, &actor.id)? {
            if live.status == "cancelled" {
                return Ok(preview_res(json!({ "ok": false, "reason": "closed" })));
            }
            return Ok(preview_res(
                json!({ "ok": false, "reason": "preview-unavailable" }),
            ));
        }
        return Err(err_code(
            404,
            "studio_review_preview_not_found",
            "검수 프리뷰를 찾을 수 없어요.",
        ));
    };

    if let Some(live) = resolve_live_review_approval(state, &subject, &actor.id)? {
        if live.status == "cancelled" {
            return Ok(preview_res(json!({ "ok": false, "reason": "closed" })));
        }
    }
    if capture.subject != subject {
        return Ok(preview_res(
            json!({ "ok": false, "reason": "version-mismatch" }),
        ));
    }

    let start_idx = match cursor {
        None => 0,
        Some((ord, ref hex)) => {
            if let Some(pos) = capture
                .page_rasters
                .iter()
                .position(|p| p.ordinal == ord && p.sha256 == *hex)
            {
                pos + 1
            } else {
                capture
                    .page_rasters
                    .iter()
                    .position(|p| p.ordinal > ord)
                    .unwrap_or(capture.page_rasters.len())
            }
        }
    };

    let slice = capture
        .page_rasters
        .get(start_idx..capture.page_rasters.len().min(start_idx + PREVIEW_PAGE_SIZE))
        .unwrap_or(&[]);
    if slice.is_empty() {
        return Ok(preview_res(
            json!({ "ok": false, "reason": "preview-unavailable" }),
        ));
    }

    let Some(storage) = CaptureStorageBackend::from_env() else {
        return Ok(preview_res(
            json!({ "ok": false, "reason": "preview-unavailable" }),
        ));
    };
    let Ok(snapshot) = load_attested_source_snapshot(state, &capture) else {
        return Ok(preview_res(
            json!({ "ok": false, "reason": "preview-unavailable" }),
        ));
    };

    let mut previews = Vec::with_capacity(slice.len());
    for page in slice {
        let Ok((url, expires_at_ms)) =
            storage.signed_read_url_v2(state, &page.object_ref, PREVIEW_URL_TTL_SECS)
        else {
            return Ok(preview_res(
                json!({ "ok": false, "reason": "preview-unavailable" }),
            ));
        };
        let now_ms = unix_timestamp_ms();
        let Ok(parsed_url) = Url::parse(&url) else {
            return Ok(preview_res(
                json!({ "ok": false, "reason": "preview-unavailable" }),
            ));
        };
        if !parsed_url.username().is_empty()
            || parsed_url.password().is_some()
            || url.len() > 8_192
            || expires_at_ms <= now_ms
            || expires_at_ms > now_ms.saturating_add(PREVIEW_URL_TTL_SECS * 1_000)
        {
            return Ok(preview_res(
                json!({ "ok": false, "reason": "preview-unavailable" }),
            ));
        }
        let mapping = derive_review_page_mapping(
            &snapshot,
            capture.source_server_revision,
            &capture.subject.root_graph_hash,
            page.ordinal,
            page.width,
            page.height,
        );
        previews.push(json!({
            "sha256": page.sha256,
            "ordinal": page.ordinal,
            "mediaType": page.media_type,
            "byteLength": page.byte_length,
            "url": url,
            "expiresAt": expires_at_ms,
            "mapping": mapping,
        }));
    }

    let next_cursor = if start_idx + PREVIEW_PAGE_SIZE < capture.page_rasters.len() {
        slice.last().map(|p| format!("{}.{}", p.ordinal, p.sha256))
    } else {
        None
    };

    Ok(preview_res(json!({
        "ok": true,
        "subject": capture.subject.to_json(),
        "previews": previews,
        "nextCursor": next_cursor,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_preview_cursor_rejects_empty_ordinal() {
        let digest = "a".repeat(64);
        assert_eq!(parse_preview_cursor(&format!(".{digest}")), None);
        assert_eq!(parse_preview_cursor(&format!("0.{digest}")), Some((0, digest.as_str())));
        assert_eq!(parse_preview_cursor(&format!("01.{digest}")), None);
    }
}
