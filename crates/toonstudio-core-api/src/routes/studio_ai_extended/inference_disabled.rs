//! 운영측 GPU/미디어 추론 비활성 계약 핸들러 (18개 경로).
//! `creator-inference.controller.ts` (12개) + `studio-media-inference.controller.ts` (6개)와 100% 계약 일치.

use serde_json::json;

use super::super::native_dispatch::has_sensitive_auth_headers;
use super::json_no_store;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::RequestContext;

const PUBLIC_STATUS_CACHE: &str =
    "public, max-age=60, s-maxage=300, stale-while-revalidate=1800, stale-if-error=86400";
const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const VARY_AUTH_HEADERS: &str = "Authorization, Cookie, X-User-Id";

const SETTINGS_HREF: &str = "/settings/ai";
const INFERENCE_DISABLED_MSG: &str = "운영측 GPU 추론 경로는 비활성화되어 있어요. 통합 AI 설정에서 관리형 클라우드 Creator Runtime을 연결하세요.";
const MEDIA_DISABLED_MSG: &str = "운영측 미디어 추론은 비활성화되어 있어요. 통합 AI 설정에서 관리형 클라우드 Creator Runtime을 연결하세요.";

fn non_empty_segment(seg: &str) -> bool {
    !seg.is_empty() && seg.len() <= 160
}

fn path_segments(path: &str) -> Vec<&str> {
    path.trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect()
}

pub(super) fn matches_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    let segs = path_segments(&lower);
    matches!(
        segs.as_slice(),
        ["api", "studio-ai", "inference", "status"]
            | ["api", "studio-ai", "inference", "jobs"]
            | ["api", "studio-ai", "inference", "uploads"]
            | ["api", "studio-ai", "inference", "uploads", "cleanup"]
            | ["api", "studio-ai", "media", "status"]
            | ["api", "studio-ai", "media", "jobs"]
    ) || matches!(
        segs.as_slice(),
        ["api", "studio-ai", "inference", "jobs", id]
            | ["api", "studio-ai", "inference", "jobs", id, "cancel"]
            | ["api", "studio-ai", "inference", "uploads", id]
            | ["api", "studio-ai", "inference", "uploads", id, "complete"]
            | ["api", "studio-ai", "media", "jobs", id]
            | ["api", "studio-ai", "media", "jobs", id, "cancel"]
            if non_empty_segment(id)
    ) || matches!(
        segs.as_slice(),
        ["api", "studio-ai", "inference", "uploads", id, "chunks", idx]
            | ["api", "studio-ai", "media", "jobs", id, "artifacts", idx]
            if non_empty_segment(id) && non_empty_segment(idx)
    ) || matches!(
        segs.as_slice(),
        [
            "api",
            "studio-ai",
            "inference",
            "jobs",
            id,
            "artifacts",
            name,
            "chunks",
            idx
        ] if non_empty_segment(id) && non_empty_segment(name) && non_empty_segment(idx)
    )
}

fn disabled_503(message: &str) -> HttpResponse {
    json_no_store(
        503,
        &json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "code": "PERSONAL_CREATOR_RUNTIME_REQUIRED",
            "directBrowserConnection": true,
            "operatorFunded": false,
            "settingsHref": SETTINGS_HREF,
            "message": message,
        }),
    )
}

fn with_status_cache(
    req: &HttpRequest,
    ctx: Option<&RequestContext>,
    payload: &serde_json::Value,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, payload);
    let is_public = ctx.is_none_or(|c| c.auth_user.is_none()) && !has_sensitive_auth_headers(req);
    res.set_header(
        "Cache-Control",
        if is_public { PUBLIC_STATUS_CACHE } else { PRIVATE_NO_STORE },
    );
    res.set_header("Vary", VARY_AUTH_HEADERS);
    res
}

fn inference_status_200(req: &HttpRequest, ctx: Option<&RequestContext>) -> HttpResponse {
    with_status_cache(
        req,
        ctx,
        &json!({
            "enabled": false,
            "configured": false,
            "engines": {},
            "capabilities": [],
            "models": [],
            "reason": INFERENCE_DISABLED_MSG,
            "settingsHref": SETTINGS_HREF,
            "directBrowserConnection": true,
            "operatorFunded": false,
        }),
    )
}

fn media_status_200(req: &HttpRequest, ctx: Option<&RequestContext>) -> HttpResponse {
    with_status_cache(
        req,
        ctx,
        &json!({
            "enabled": false,
            "configured": false,
            "provider": "personal-creator-runtime",
            "capabilities": [],
            "models": [],
            "externalPaidFallback": false,
            "directBrowserConnection": true,
            "operatorFunded": false,
            "settingsHref": SETTINGS_HREF,
        }),
    )
}

pub(super) fn matches_public_stateless_route(req: &HttpRequest) -> bool {
    matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && !has_sensitive_auth_headers(req)
        && matches!(
            req.normalized_lower_path.trim_end_matches('/'),
            "/api/studio-ai/inference/status" | "/api/studio-ai/media/status"
        )
}

pub(super) fn handle_public_stateless(req: &HttpRequest) -> Option<HttpResponse> {
    if !matches_public_stateless_route(req) {
        return None;
    }
    match req.normalized_lower_path.trim_end_matches('/') {
        "/api/studio-ai/inference/status" => Some(inference_status_200(req, None)),
        "/api/studio-ai/media/status" => Some(media_status_200(req, None)),
        _ => None,
    }
}

pub(super) fn handle(req: &HttpRequest, ctx: Option<&RequestContext>) -> Option<HttpResponse> {
    let segs = path_segments(&req.normalized_lower_path);
    match (&req.method, segs.as_slice()) {
        // CreatorInferenceController (12 routes)
        (HttpMethod::Get | HttpMethod::Head, ["api", "studio-ai", "inference", "status"]) => {
            Some(inference_status_200(req, ctx))
        }
        (HttpMethod::Get | HttpMethod::Post, ["api", "studio-ai", "inference", "jobs"])
        | (HttpMethod::Post, ["api", "studio-ai", "inference", "uploads"])
        | (HttpMethod::Post, ["api", "studio-ai", "inference", "uploads", "cleanup"]) => {
            Some(disabled_503(INFERENCE_DISABLED_MSG))
        }
        (HttpMethod::Get | HttpMethod::Delete, ["api", "studio-ai", "inference", "jobs", id])
        | (HttpMethod::Post, ["api", "studio-ai", "inference", "jobs", id, "cancel"])
        | (HttpMethod::Post, ["api", "studio-ai", "inference", "uploads", id, "complete"])
        | (HttpMethod::Delete, ["api", "studio-ai", "inference", "uploads", id])
            if non_empty_segment(id) =>
        {
            Some(disabled_503(INFERENCE_DISABLED_MSG))
        }
        (
            HttpMethod::Put,
            ["api", "studio-ai", "inference", "uploads", id, "chunks", idx],
        ) if non_empty_segment(id) && non_empty_segment(idx) => {
            Some(disabled_503(INFERENCE_DISABLED_MSG))
        }
        (
            HttpMethod::Get,
            [
                "api",
                "studio-ai",
                "inference",
                "jobs",
                id,
                "artifacts",
                name,
                "chunks",
                idx,
            ],
        ) if non_empty_segment(id) && non_empty_segment(name) && non_empty_segment(idx) => {
            Some(disabled_503(INFERENCE_DISABLED_MSG))
        }

        // StudioMediaInferenceController (6 routes)
        (HttpMethod::Get | HttpMethod::Head, ["api", "studio-ai", "media", "status"]) => {
            Some(media_status_200(req, ctx))
        }
        (HttpMethod::Get | HttpMethod::Post, ["api", "studio-ai", "media", "jobs"]) => {
            Some(disabled_503(MEDIA_DISABLED_MSG))
        }
        (HttpMethod::Get, ["api", "studio-ai", "media", "jobs", id])
        | (HttpMethod::Post, ["api", "studio-ai", "media", "jobs", id, "cancel"])
            if non_empty_segment(id) =>
        {
            Some(disabled_503(MEDIA_DISABLED_MSG))
        }
        (HttpMethod::Get, ["api", "studio-ai", "media", "jobs", id, "artifacts", idx])
            if non_empty_segment(id) && non_empty_segment(idx) =>
        {
            Some(disabled_503(MEDIA_DISABLED_MSG))
        }

        _ => None,
    }
}
