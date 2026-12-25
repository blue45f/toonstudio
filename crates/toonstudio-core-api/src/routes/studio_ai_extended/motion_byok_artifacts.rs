#![forbid(unsafe_code)]
//! PixVerse BYOK 모션 산출물 프록시 다운로드 (`POST /api/studio-ai/motion/artifacts/:id?kind=video|image`).
//! 프로세스 로컬 RAII 동시성 가드(사용자별 1건 · 전체 2건)와 공식 호스트 무자격증명·무디스크 검증 다운로드를 강제한다.

use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::Mutex;

use super::super::CoreState;
use super::json_no_store;
use super::motion_byok::{
    bad_req_code, invalid_get_err, provider_failure_response, provider_request, require_credentials,
};
use super::motion_byok_contracts::{validate_motion_resource_id, validate_motion_resource_id_str};
use super::motion_byok_media::motion_media_mime;
use crate::crypto::sha256_hex;
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundRequest};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) const MOTION_ARTIFACT_LIMIT: usize = 64 * 1024 * 1024;
const MOTION_ARTIFACT_TIMEOUT_MS: u64 = 60_000;
const MAX_CONCURRENT_DOWNLOADS: usize = 2;

#[derive(Default)]
pub struct MotionArtifactRuntime {
    downloading_users: Mutex<HashSet<String>>,
}

struct DownloadSlotGuard<'a> {
    runtime: &'a MotionArtifactRuntime,
    actor: String,
}

impl Drop for DownloadSlotGuard<'_> {
    fn drop(&mut self) {
        let mut set = self
            .runtime
            .downloading_users
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        set.remove(&self.actor);
    }
}

impl MotionArtifactRuntime {
    fn try_acquire(&self, actor: &str) -> Option<DownloadSlotGuard<'_>> {
        let mut set = self
            .downloading_users
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if set.contains(actor) || set.len() >= MAX_CONCURRENT_DOWNLOADS {
            return None;
        }
        set.insert(actor.to_string());
        Some(DownloadSlotGuard {
            runtime: self,
            actor: actor.to_string(),
        })
    }

    #[cfg(test)]
    pub(super) fn active_count(&self) -> usize {
        self.downloading_users
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .len()
    }
}

/// 공식 `media.pixverse.ai` HTTPS 주소만 허용한다(자격증명·명시 포트·프래그먼트 금지).
pub(super) fn is_motion_artifact_url(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 4_096 || raw.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return false;
    }
    let Ok(parsed) = url::Url::parse(raw) else {
        return false;
    };
    parsed.scheme() == "https"
        && parsed.host_str() == Some("media.pixverse.ai")
        && parsed.username().is_empty()
        && parsed.password().is_none()
        && parsed.port().is_none()
        && parsed.fragment().is_none()
}

fn direct_502(code: &str) -> HttpResponse {
    json_no_store(
        502,
        &json!({
            "statusCode": 502,
            "code": code,
            "retryable": false,
        }),
    )
}

pub(super) fn handle_artifact(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<HttpResponse, ApiError> {
    let (actor, key) = match require_credentials(state, req, ctx)? {
        Ok(pair) => pair,
        Err(csrf) => return Ok(csrf),
    };
    let kind = match req.query_first("kind") {
        None | Some("video") => "video",
        Some("image") => "image",
        _ => {
            return Err(bad_req_code(
                "MOTION_KIND_INVALID",
                "영상 또는 이미지 결과를 선택해 주세요.",
            ))
        }
    };
    let task_id = validate_motion_resource_id_str(raw_id).map_err(|_| {
        ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "MOTION_INPUT_INVALID",
                "message": "선택한 기능의 입력 조건을 확인해 주세요.",
                "retryable": false,
            }),
        )
    })?;

    let Some(_slot_guard) = state.motion_artifacts.try_acquire(actor) else {
        return Ok(json_no_store(
            429,
            &json!({
                "statusCode": 429,
                "code": "MOTION_DOWNLOAD_BUSY",
                "message": "진행 중인 결과 저장이 끝나면 다시 확인해 주세요.",
                "retryable": false,
            }),
        ));
    };

    // Step 1: PixVerse 작업 완료 여부와 출력 주소 확인
    let status_path = format!("/openapi/v2/{kind}/result/{task_id}");
    let (resp, _trace_id) =
        match provider_request(state, key, "GET", &status_path, None, None, 30_000) {
            Ok(pair) => pair,
            Err(err) => return Ok(provider_failure_response(err)),
        };
    let id_field = if kind == "image" { "image_id" } else { "id" };
    let reply_id = resp
        .get(id_field)
        .and_then(|v| validate_motion_resource_id(v).ok());
    if reply_id.as_deref() != Some(task_id.as_str()) {
        return Ok(provider_failure_response(invalid_get_err()));
    }
    let Some(pstatus) = resp
        .get("status")
        .and_then(Value::as_u64)
        .filter(|&s| s <= 999)
    else {
        return Ok(provider_failure_response(invalid_get_err()));
    };
    let raw_url = resp
        .get("url")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if pstatus != 1 || raw_url.is_none() {
        return Err(bad_req_code(
            "MOTION_OUTPUT_NOT_READY",
            "공급자에서 완료된 결과를 먼저 확인해 주세요.",
        ));
    }
    let output_url = raw_url.unwrap_or_default();

    // Step 2: 공식 미디어 호스트 엄격 검증 후 무자격증명·무리다이렉트 다운로드
    if !is_motion_artifact_url(output_url) {
        return Ok(direct_502("MOTION_OUTPUT_HOST_UNVERIFIED"));
    }
    let out_req = OutboundRequest {
        method: "GET".to_string(),
        url: output_url.to_string(),
        headers: Vec::new(),
        body: None,
        timeout_ms: MOTION_ARTIFACT_TIMEOUT_MS,
        max_response_bytes: MOTION_ARTIFACT_LIMIT,
    };
    let dl = match state.outbound.execute(&out_req) {
        Ok(res) => res,
        Err(OutboundError::TooLarge) => return Ok(direct_502("MOTION_OUTPUT_TOO_LARGE")),
        Err(_) => return Ok(direct_502("MOTION_OUTPUT_UNAVAILABLE")),
    };
    // 리다이렉트(3xx) 포함 200 외 모든 응답을 거부한다.
    if dl.status != 200 {
        return Ok(direct_502("MOTION_OUTPUT_UNAVAILABLE"));
    }
    let declared_len = match dl.header("content-length") {
        None => None,
        Some(raw_cl) => {
            let trimmed = raw_cl.trim();
            if trimmed.is_empty() || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
                return Ok(direct_502("MOTION_OUTPUT_UNAVAILABLE"));
            }
            let Ok(parsed) = trimmed.parse::<usize>() else {
                return Ok(direct_502("MOTION_OUTPUT_TOO_LARGE"));
            };
            if parsed == 0 {
                return Ok(direct_502("MOTION_OUTPUT_UNAVAILABLE"));
            }
            if parsed > MOTION_ARTIFACT_LIMIT {
                return Ok(direct_502("MOTION_OUTPUT_TOO_LARGE"));
            }
            Some(parsed)
        }
    };
    let actual_len = dl.body.len();
    if actual_len > MOTION_ARTIFACT_LIMIT {
        return Ok(direct_502("MOTION_OUTPUT_TOO_LARGE"));
    }
    if actual_len == 0 {
        return Ok(direct_502("MOTION_OUTPUT_INCOMPLETE"));
    }
    if let Some(declared) = declared_len {
        if actual_len > declared {
            return Ok(direct_502("MOTION_OUTPUT_TOO_LARGE"));
        }
        if actual_len < declared {
            return Ok(direct_502("MOTION_OUTPUT_INCOMPLETE"));
        }
    }

    let mime = motion_media_mime(&dl.body, kind).map_err(|e| bad_req_code(e.code, e.message))?;
    let sha256 = sha256_hex(&dl.body);
    let mut res = HttpResponse {
        status: 200,
        headers: vec![
            ("Content-Type".to_string(), mime.to_string()),
            ("X-Content-Sha256".to_string(), sha256),
            ("Cache-Control".to_string(), "no-store, max-age=0".to_string()),
            ("X-Content-Type-Options".to_string(), "nosniff".to_string()),
        ],
        body: ResponseBody::Bytes(dl.body),
    };
    res.set_header("Content-Length", &actual_len.to_string());
    Ok(res)
}
