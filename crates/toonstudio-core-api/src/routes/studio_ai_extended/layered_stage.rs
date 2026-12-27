#![forbid(unsafe_code)]
//! 4단계 작화·영역 생성·캐릭터 시트 4개 라우트 (`/api/studio-ai/layered-stage/*`).
//! 운영자 유료 이미지 미구성 계약(zero-operator-image) + 원장 컴팩트 저장(원본 base64 미저장).

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::membership_wallet::account_map_key;
use super::super::CoreState;
use super::{json_no_store, parse_json_object, require_session_user_id, StudioAiLedger};
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{check_csrf_protection, ApiError, AuthSource, RequestContext};

const MAX_LAYERED_STAGE_JOBS: usize = 2_000;
const RIGHTS_NOTICE_KO: &str = "현재 이미지 제공자의 상업 이용 조건을 확인하지 못했어요. 구독 등급이나 생성 성공만으로 상업 이용 허용을 확정하지 않아요.";
const RETRYABLE_UNAVAILABLE_MSG: &str = "이미지 요청을 실행할 수 없었어요. 잠시 뒤 같은 요청으로 이어서 시도할 수 있어요.";
const REGION_ALLOWED_KEYS: &[&str] = &[
    "requestId",
    "projectId",
    "targetStages",
    "regionMask",
    "characterId",
    "sceneInstruction",
    "backgroundReferenceRef",
    "storedQuality",
    "requestedQuality",
    "references",
];
const SHEET_ALLOWED_KEYS: &[&str] = &[
    "requestId",
    "characterName",
    "conversationBrief",
    "mode",
    "selectedFeedbackViews",
    "references",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayeredStageFailureRecord {
    pub stage: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modality: Option<String>,
    pub code: String,
    pub message: String,
    pub retryable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayeredStageJobRecord {
    pub id: String,
    pub user_id: String,
    pub request_hash: String,
    pub request_id: String,
    pub operation: String,
    pub requested_quality: String,
    pub plan_at_generation: String,
    pub failures: Vec<LayeredStageFailureRecord>,
}

impl LayeredStageJobRecord {
    fn valid(&self) -> bool {
        is_valid_job_id(&self.id)
            && !self.user_id.is_empty()
            && self.user_id.len() <= 256
            && self.request_hash.len() == 64
            && is_safe_id(&self.request_id)
            && matches!(self.operation.as_str(), "region" | "character-sheet")
            && matches!(self.requested_quality.as_str(), "standard" | "high" | "xhigh" | "max")
            && !self.plan_at_generation.is_empty()
            && self.plan_at_generation.len() <= 100
            && self.failures.len() <= 6
    }

    fn to_public_json(&self) -> Value {
        json!({
            "jobId": self.id,
            "requestId": self.request_id,
            "status": "failed",
            "assets": [],
            "failures": self.failures,
            "commercialRights": commercial_rights_json(&self.plan_at_generation),
            "settlement": {
                "billingMode": "free-pool",
                "quotedCredits": 0,
                "reservedCredits": 0,
                "committedCredits": 0,
                "releasedCredits": 0,
                "deliveredSheets": 0,
            },
            "quality": {
                "requested": self.requested_quality,
                "applied": "provider-default",
                "selectable": false,
            },
        })
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayeredStageLedger {
    #[serde(default)]
    pub jobs: BTreeMap<String, LayeredStageJobRecord>,
    #[serde(default)]
    pub order: VecDeque<String>,
}

impl LayeredStageLedger {
    pub fn valid(&self) -> bool {
        let mut seen = BTreeSet::new();
        self.jobs.len() <= MAX_LAYERED_STAGE_JOBS
            && self.order.len() <= MAX_LAYERED_STAGE_JOBS
            && self.order.iter().all(|k| self.jobs.contains_key(k) && seen.insert(k.as_str()))
            && self.jobs.values().all(LayeredStageJobRecord::valid)
    }

    fn insert_bounded(&mut self, record: LayeredStageJobRecord) {
        while self.jobs.len() >= MAX_LAYERED_STAGE_JOBS {
            if let Some(oldest) = self.order.pop_front() {
                self.jobs.remove(&oldest);
            } else {
                break;
            }
        }
        let key = record.id.clone();
        self.jobs.insert(key.clone(), record);
        self.order.push_back(key);
    }
}

pub(super) fn matches_path(path: &str) -> bool {
    let p = path.trim_end_matches('/');
    if matches!(
        p,
        "/api/studio-ai/layered-stage/status"
            | "/api/studio-ai/layered-stage/region-generate"
            | "/api/studio-ai/layered-stage/character-sheet"
    ) {
        return true;
    }
    p.strip_prefix("/api/studio-ai/layered-stage/jobs/")
        .is_some_and(|rest| !rest.is_empty() && !rest.contains('/'))
}

pub(super) struct ParsedLayeredStageRequest {
    pub key: String,
    pub request_id: String,
    pub effective_quality: String,
    pub canonical_input: Value,
    pub failure: LayeredStageFailureRecord,
}

pub(super) fn extract_tail_segment<'a>(lower: &'a str, raw: &'a str, prefix_segments: &[&str]) -> Option<&'a str> {
    let lower_trimmed = lower.trim_end_matches('/');
    let lower_segs: Vec<&str> = lower_trimmed.strip_prefix('/')?.split('/').collect();
    if lower_segs.len() != prefix_segments.len() + 1
        || lower_segs[..prefix_segments.len()] != *prefix_segments
        || lower_segs[prefix_segments.len()].is_empty()
    {
        return None;
    }
    let raw_trimmed = raw.trim_end_matches('/');
    if let Some(raw_rest) = raw_trimmed.strip_prefix('/') {
        let raw_segs: Vec<&str> = raw_rest.split('/').collect();
        if raw_segs.len() == lower_segs.len()
            && raw_segs[..prefix_segments.len()]
                .iter()
                .zip(prefix_segments.iter())
                .all(|(r, p)| r.eq_ignore_ascii_case(p))
            && !raw_segs[prefix_segments.len()].is_empty()
        {
            return Some(raw_segs[prefix_segments.len()]);
        }
    }
    Some(lower_segs[prefix_segments.len()])
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        return super::pg17_layered_stage::handle(state, req, ctx);
    }
    let lower = req.normalized_lower_path.trim_end_matches('/');
    if lower == "/api/studio-ai/layered-stage/status" && req.method == HttpMethod::Get {
        return handle_status(state, ctx).map(Some);
    }
    if lower == "/api/studio-ai/layered-stage/region-generate" && req.method == HttpMethod::Post {
        return handle_region_generate(state, ledger, req, ctx).map(Some);
    }
    if lower == "/api/studio-ai/layered-stage/character-sheet" && req.method == HttpMethod::Post {
        return handle_character_sheet(state, ledger, req, ctx).map(Some);
    }
    if req.method == HttpMethod::Get {
        if let Some(job_id) = extract_tail_segment(
            &req.normalized_lower_path,
            &req.path,
            &["api", "studio-ai", "layered-stage", "jobs"],
        ) {
            return handle_get_job(state, ledger, ctx, job_id).map(Some);
        }
    }
    Ok(None)
}

pub(super) fn require_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    require_session_user_id(
        ctx,
        Some("AUTH_REQUIRED"),
        "이미지를 생성하거나 저장된 결과를 불러오려면 로그인해 주세요.",
    )
}

pub(super) fn check_cookie_csrf(state: &CoreState, req: &HttpRequest, ctx: &RequestContext) -> Option<HttpResponse> {
    if req.method.is_csrf_protected() && ctx.auth_source == Some(AuthSource::Cookie) {
        return check_csrf_protection(req, ctx.auth_source, &state.config, &ctx.request_id);
    }
    None
}

pub(super) fn commercial_rights_json(plan_id: &str) -> Value {
    json!({
        "status": "unknown",
        "planAtGeneration": plan_id,
        "commercialUseAllowed": Value::Null,
        "retroactiveUpgradeAllowed": false,
        "rightsNoticeKo": RIGHTS_NOTICE_KO,
    })
}

pub(super) fn resolve_user_daily_limit() -> u64 {
    std::env::var("STUDIO_AI_IMAGE_USER_DAILY_LIMIT")
        .ok()
        .and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|&v| v >= 1)
        .map_or(10, |v| v.min(200))
}

fn read_account_plan_and_credits(state: &CoreState, user_id: &str) -> Result<(String, u64, u64), ApiError> {
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, &state.membership_wallet, true, |wallet| {
        let plan_id = wallet.resolve_membership_plan(user_id, now_ms);
        let key = account_map_key(user_id, "studio_credit");
        let (avail, resv) = wallet
            .accounts
            .get(&key)
            .map_or((0, 0), |a| (a.available_amount, a.reserved_amount));
        Ok(json!({ "planId": plan_id, "available": avail, "reserved": resv }))
    })?;
    Ok((
        val["planId"].as_str().unwrap_or("free").to_string(),
        val["available"].as_u64().unwrap_or(0),
        val["reserved"].as_u64().unwrap_or(0),
    ))
}

fn handle_status(state: &CoreState, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let user_id = require_user(ctx)?;
    let (plan_id, available, reserved) = read_account_plan_and_credits(state, user_id)?;
    Ok(json_no_store(
        200,
        &json!({
            "configured": false,
            "provider": "none",
            "model": "",
            "width": 1024,
            "height": 1024,
            "userDailyLimit": resolve_user_daily_limit(),
            "references": {
                "configured": false,
                "model": "",
                "maxReferences": 4,
                "maxEdge": 512,
            },
            "account": {
                "planId": plan_id,
                "credits": { "available": available, "reserved": reserved },
            },
            "commercialRights": commercial_rights_json(&plan_id),
            "billing": {
                "mode": "free-pool",
                "creditsPerImage": 0,
                "externalPaidFallback": false,
            },
            "quality": {
                "applied": "provider-default",
                "selectable": false,
            },
        }),
    ))
}

fn handle_get_job(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    ctx: &RequestContext,
    job_id: &str,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user(ctx)?;
    if !is_valid_job_id(job_id) {
        return Err(ApiError::bad_request("작업 식별자를 확인해 주세요."));
    }
    let val = run_ledger(state, ledger, true, |data| {
        let Some(job) = data.layered_stage.jobs.get(job_id) else {
            return Err(ApiError::not_found("내 생성 작업을 찾을 수 없어요."));
        };
        if job.user_id != user_id {
            return Err(ApiError::not_found("내 생성 작업을 찾을 수 없어요."));
        }
        Ok(job.to_public_json())
    })?;
    Ok(json_no_store(200, &val))
}

fn parse_idempotency_key(req: &HttpRequest) -> Result<String, ApiError> {
    let raw = req.single_header("idempotency-key").unwrap_or("");
    let b = raw.as_bytes();
    let ok = (16..=128).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|&c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'-'));
    if !ok {
        return Err(ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "INVALID_IDEMPOTENCY_KEY",
                "message": "유효한 Idempotency-Key가 필요해요.",
            }),
        ));
    }
    Ok(raw.to_string())
}

fn is_safe_id(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= 100
        && raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(super) fn is_valid_job_id(raw: &str) -> bool {
    let Some(hex) = raw.strip_prefix("ls_") else { return false; };
    hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_strict_base64(s: &str, max_len: usize) -> bool {
    let b = s.as_bytes();
    if b.len() < 4 || b.len() > max_len || !b.len().is_multiple_of(4) {
        return false;
    }
    let body_end = if b.ends_with(b"==") {
        b.len() - 2
    } else if b.ends_with(b"=") {
        b.len() - 1
    } else {
        b.len()
    };
    b[..body_end]
        .iter()
        .all(|&c| c.is_ascii_alphanumeric() || c == b'+' || c == b'/')
}

fn validate_references(raw: Option<&Value>, max_count: usize) -> Result<Vec<(String, String)>, ApiError> {
    let Some(val) = raw else { return Ok(Vec::new()); };
    let arr = val.as_array().ok_or_else(|| ApiError::bad_request("참고 이미지 형식을 확인해 주세요."))?;
    if arr.len() > max_count {
        return Err(ApiError::bad_request("참고 이미지는 최대 4장까지 보낼 수 있어요."));
    }
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let obj = item.as_object().ok_or_else(|| ApiError::bad_request("참고 이미지 형식을 확인해 주세요."))?;
        if obj.keys().any(|k| k != "contentType" && k != "base64") {
            return Err(ApiError::bad_request("참고 이미지에 허용되지 않은 필드가 있어요."));
        }
        let ct = obj.get("contentType").and_then(Value::as_str).unwrap_or("");
        if !matches!(ct, "image/png" | "image/jpeg") {
            return Err(ApiError::bad_request("참고 이미지는 PNG 또는 JPEG만 허용돼요."));
        }
        let b64 = obj.get("base64").and_then(Value::as_str).unwrap_or("");
        if !is_strict_base64(b64, 1_048_576) {
            return Err(ApiError::bad_request("참고 이미지 base64 형식을 확인해 주세요."));
        }
        out.push((ct.to_string(), sha256_hex(b64.as_bytes())));
    }
    Ok(out)
}

fn validate_rect_bounds(obj: &Map<String, Value>, allowed: &[&str]) -> Result<Value, ApiError> {
    if obj.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(ApiError::bad_request("영역 마스크 필드를 확인해 주세요."));
    }
    let x = obj.get("x").and_then(Value::as_u64).filter(|&v| v <= 300_000);
    let y = obj.get("y").and_then(Value::as_u64).filter(|&v| v <= 300_000);
    let w = obj.get("width").and_then(Value::as_u64).filter(|&v| (1..=300_000).contains(&v));
    let h = obj.get("height").and_then(Value::as_u64).filter(|&v| (1..=300_000).contains(&v));
    let (Some(x), Some(y), Some(w), Some(h)) = (x, y, w, h) else {
        return Err(ApiError::bad_request("영역 마스크 좌표를 확인해 주세요."));
    };
    Ok(json!({ "x": x, "y": y, "width": w, "height": h }))
}

fn validate_region_mask(raw: Option<&Value>) -> Result<Value, ApiError> {
    let obj = raw.and_then(Value::as_object).ok_or_else(|| ApiError::bad_request("영역 마스크를 확인해 주세요."))?;
    match obj.get("kind").and_then(Value::as_str) {
        Some("rect") => {
            let b = validate_rect_bounds(obj, &["kind", "x", "y", "width", "height"])?;
            Ok(json!({ "kind": "rect", "x": b["x"], "y": b["y"], "width": b["width"], "height": b["height"] }))
        }
        Some("lasso") => {
            if obj.keys().any(|k| !matches!(k.as_str(), "kind" | "points" | "bounds")) {
                return Err(ApiError::bad_request("올가미 영역 필드를 확인해 주세요."));
            }
            let pts_raw = obj.get("points").and_then(Value::as_array)
                .filter(|a| (3..=2_048).contains(&a.len()))
                .ok_or_else(|| ApiError::bad_request("올가미 영역 점을 확인해 주세요."))?;
            let mut pts = Vec::with_capacity(pts_raw.len());
            for pt in pts_raw {
                let po = pt.as_object().ok_or_else(|| ApiError::bad_request("올가미 좌표를 확인해 주세요."))?;
                if po.keys().any(|k| k != "x" && k != "y") {
                    return Err(ApiError::bad_request("올가미 좌표를 확인해 주세요."));
                }
                let px = po.get("x").and_then(Value::as_f64).filter(|v| v.is_finite() && *v >= 0.0 && *v <= 300_000.0);
                let py = po.get("y").and_then(Value::as_f64).filter(|v| v.is_finite() && *v >= 0.0 && *v <= 300_000.0);
                let (Some(px), Some(py)) = (px, py) else {
                    return Err(ApiError::bad_request("올가미 좌표를 확인해 주세요."));
                };
                pts.push(json!([px, py]));
            }
            let bounds_obj = obj.get("bounds").and_then(Value::as_object)
                .ok_or_else(|| ApiError::bad_request("올가미 경계를 확인해 주세요."))?;
            let bounds = validate_rect_bounds(bounds_obj, &["x", "y", "width", "height"])?;
            Ok(json!({ "kind": "lasso", "points": pts, "bounds": bounds }))
        }
        _ => Err(ApiError::bad_request("지원하지 않는 영역 마스크 형식이에요.")),
    }
}

fn opt_quality(obj: &Map<String, Value>, field: &str) -> Result<Option<String>, ApiError> {
    let Some(v) = obj.get(field) else { return Ok(None); };
    let Some(s) = v.as_str() else {
        return Err(ApiError::bad_request("품질 등급을 확인해 주세요."));
    };
    if !matches!(s, "standard" | "high" | "xhigh" | "max") {
        return Err(ApiError::bad_request("품질 등급을 확인해 주세요."));
    }
    Ok(Some(s.to_string()))
}

fn resolve_effective_quality(stored: Option<&str>, requested: Option<&str>) -> String {
    if let Some(req_q) = requested {
        return req_q.to_string();
    }
    match stored {
        Some("xhigh") | Some("max") | None => "high".to_string(),
        Some(other) => other.to_string(),
    }
}

pub(super) fn parse_region_generate_request(
    req: &HttpRequest,
) -> Result<ParsedLayeredStageRequest, ApiError> {
    let body = parse_json_object(&req.body, "영역 생성 입력을 확인해 주세요.")?;
    if body.keys().any(|k| !REGION_ALLOWED_KEYS.contains(&k.as_str())) {
        return Err(ApiError::bad_request("영역 생성 입력에 허용되지 않은 필드가 있어요."));
    }
    let request_id = body.get("requestId").and_then(Value::as_str).filter(|s| is_safe_id(s))
        .ok_or_else(|| ApiError::bad_request("requestId를 확인해 주세요."))?;
    let project_id = body.get("projectId").and_then(Value::as_str).filter(|s| is_safe_id(s))
        .ok_or_else(|| ApiError::bad_request("projectId를 확인해 주세요."))?;
    let stages_raw = body.get("targetStages").and_then(Value::as_array)
        .filter(|a| (1..=3).contains(&a.len()))
        .ok_or_else(|| ApiError::bad_request("작화 단계를 1~3개 선택해 주세요."))?;
    let mut target_stages = Vec::with_capacity(stages_raw.len());
    let mut seen_stages = BTreeSet::new();
    for s in stages_raw {
        let st = s.as_str().filter(|v| matches!(*v, "lineart" | "coloring" | "background"))
            .ok_or_else(|| ApiError::bad_request("지원하지 않는 작화 단계예요."))?;
        if !seen_stages.insert(st) {
            return Err(ApiError::bad_request("같은 작화 단계를 중복 요청할 수 없어요."));
        }
        target_stages.push(st.to_string());
    }
    let mask_canonical = validate_region_mask(body.get("regionMask"))?;
    let character_id = match body.get("characterId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) if is_safe_id(s) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("characterId를 확인해 주세요.")),
    };
    let scene_instruction = body
        .get("sceneInstruction")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 1_500)
        .ok_or_else(|| ApiError::bad_request("장면 설명을 1~1500자로 입력해 주세요."))?;
    let bg_ref_hash = match body.get("backgroundReferenceRef") {
        Some(Value::Null) => None,
        Some(Value::String(raw)) => {
            if raw.len() > 2_097_152 {
                return Err(ApiError::bad_request("배경 참고 이미지가 크기 제한을 넘었어요."));
            }
            let Some(rest) = raw.strip_prefix("data:") else {
                return Err(ApiError::bad_request("배경 참고는 축소 PNG/JPEG 이미지로 보내 주세요. 외부 URL은 조회하지 않아요."));
            };
            let Some((mime, b64)) = rest.split_once(";base64,") else {
                return Err(ApiError::bad_request("배경 참고는 축소 PNG/JPEG 이미지로 보내 주세요. 외부 URL은 조회하지 않아요."));
            };
            if !matches!(mime, "image/png" | "image/jpeg") || !is_strict_base64(b64, 2_097_152) {
                return Err(ApiError::bad_request("배경 참고는 축소 PNG/JPEG 이미지로 보내 주세요. 외부 URL은 조회하지 않아요."));
            }
            Some((mime.to_string(), sha256_hex(b64.as_bytes())))
        }
        _ => return Err(ApiError::bad_request("backgroundReferenceRef를 확인해 주세요.")),
    };
    let stored_q = opt_quality(&body, "storedQuality")?;
    let requested_q = opt_quality(&body, "requestedQuality")?;
    let refs = validate_references(body.get("references"), 4)?;
    if refs.len() + usize::from(bg_ref_hash.is_some()) > 4 {
        return Err(ApiError::bad_request("참고 이미지는 배경을 포함해 최대 4장까지 보낼 수 있어요."));
    }
    let key = parse_idempotency_key(req)?;
    let eff_quality = resolve_effective_quality(stored_q.as_deref(), requested_q.as_deref());
    let canonical_input = json!([
        "region", request_id, project_id, target_stages, mask_canonical,
        character_id, scene_instruction, bg_ref_hash, stored_q, requested_q, refs,
    ]);
    let failure = LayeredStageFailureRecord {
        stage: target_stages[0].clone(),
        view: None,
        modality: None,
        code: "FREE_AI_IMAGE_UNAVAILABLE".to_string(),
        message: RETRYABLE_UNAVAILABLE_MSG.to_string(),
        retryable: true,
    };
    Ok(ParsedLayeredStageRequest {
        key,
        request_id: request_id.to_string(),
        effective_quality: eff_quality,
        canonical_input,
        failure,
    })
}

fn handle_region_generate(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user(ctx)?;
    if let Some(csrf) = check_cookie_csrf(state, req, ctx) {
        return Ok(csrf);
    }
    let parsed = parse_region_generate_request(req)?;
    persist_or_replay(
        state,
        ledger,
        user_id,
        &parsed.key,
        &parsed.request_id,
        "region",
        &parsed.effective_quality,
        &parsed.canonical_input,
        parsed.failure,
    )
}

pub(super) fn parse_character_sheet_request(
    req: &HttpRequest,
) -> Result<ParsedLayeredStageRequest, ApiError> {
    let body = parse_json_object(&req.body, "캐릭터 시트 입력을 확인해 주세요.")?;
    if body.keys().any(|k| !SHEET_ALLOWED_KEYS.contains(&k.as_str())) {
        return Err(ApiError::bad_request("캐릭터 시트 입력에 허용되지 않은 필드가 있어요."));
    }
    let request_id = body.get("requestId").and_then(Value::as_str).filter(|s| is_safe_id(s))
        .ok_or_else(|| ApiError::bad_request("requestId를 확인해 주세요."))?;
    let character_name = body
        .get("characterName")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.chars().count() <= 80)
        .ok_or_else(|| ApiError::bad_request("캐릭터 이름을 1~80자로 입력해 주세요."))?;
    let conversation_brief = body
        .get("conversationBrief")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.chars().count() <= 1_500)
        .ok_or_else(|| ApiError::bad_request("캐릭터 설명을 1~1500자로 입력해 주세요."))?;
    let mode = body
        .get("mode")
        .and_then(Value::as_str)
        .filter(|m| matches!(*m, "initial" | "feedback"))
        .ok_or_else(|| ApiError::bad_request("캐릭터 시트 모드를 확인해 주세요."))?;
    let selected_views: Option<Vec<String>> = match body.get("selectedFeedbackViews") {
        None => None,
        Some(v) => {
            let arr = v.as_array().filter(|a| (1..=3).contains(&a.len()))
                .ok_or_else(|| ApiError::bad_request("피드백 구도를 1~3개 선택해 주세요."))?;
            let mut out = Vec::with_capacity(arr.len());
            let mut seen = BTreeSet::new();
            for item in arr {
                let view = item.as_str().filter(|s| matches!(*s, "front" | "side" | "back"))
                    .ok_or_else(|| ApiError::bad_request("지원하지 않는 캐릭터 구도예요."))?;
                if !seen.insert(view) {
                    return Err(ApiError::bad_request("같은 구도를 중복 요청할 수 없어요."));
                }
                out.push(view.to_string());
            }
            Some(out)
        }
    };
    let refs = validate_references(body.get("references"), 4)?;
    if mode == "initial" && selected_views.is_some() {
        return Err(ApiError::bad_request("최초 캐릭터 시트는 정면·측면·후면 전체를 생성해요."));
    }
    if mode == "feedback" && refs.is_empty() {
        return Err(ApiError::bad_request("기존 캐릭터를 수정하려면 참고 이미지가 최소 1장 필요해요."));
    }
    let key = parse_idempotency_key(req)?;
    let first_view = if mode == "initial" {
        "front".to_string()
    } else {
        selected_views.as_ref().and_then(|v| v.first()).cloned().unwrap_or_else(|| "front".to_string())
    };
    let canonical_input = json!([
        "character-sheet", request_id, character_name, conversation_brief, mode, selected_views, refs,
    ]);
    let failure = LayeredStageFailureRecord {
        stage: "lineart".to_string(),
        view: Some(first_view),
        modality: Some("lineart".to_string()),
        code: "LAYERED_STAGE_REFERENCE_UNAVAILABLE".to_string(),
        message: RETRYABLE_UNAVAILABLE_MSG.to_string(),
        retryable: true,
    };
    Ok(ParsedLayeredStageRequest {
        key,
        request_id: request_id.to_string(),
        effective_quality: "high".to_string(),
        canonical_input,
        failure,
    })
}

fn handle_character_sheet(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_user(ctx)?;
    if let Some(csrf) = check_cookie_csrf(state, req, ctx) {
        return Ok(csrf);
    }
    let parsed = parse_character_sheet_request(req)?;
    persist_or_replay(
        state,
        ledger,
        user_id,
        &parsed.key,
        &parsed.request_id,
        "character-sheet",
        &parsed.effective_quality,
        &parsed.canonical_input,
        parsed.failure,
    )
}

#[allow(clippy::too_many_arguments)]
fn persist_or_replay(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    user_id: &str,
    key: &str,
    request_id: &str,
    operation: &str,
    requested_quality: &str,
    canonical_input: &Value,
    failure: LayeredStageFailureRecord,
) -> Result<HttpResponse, ApiError> {
    let (plan_id, _, _) = read_account_plan_and_credits(state, user_id)?;
    let key_hash = sha256_hex(
        serde_json::to_string(&json!(["layered-stage", user_id, key]))
            .unwrap_or_default()
            .as_bytes(),
    );
    let job_id = format!("ls_{key_hash}");
    let request_hash = sha256_hex(serde_json::to_string(canonical_input).unwrap_or_default().as_bytes());

    let out = run_ledger(state, ledger, false, |data| {
        if let Some(existing) = data.layered_stage.jobs.get(&job_id) {
            if existing.request_hash != request_hash {
                return Err(ApiError::conflict(
                    "LAYERED_STAGE_CONFLICT",
                    "같은 요청 식별자의 입력을 바꿀 수 없어요.",
                    None,
                ));
            }
            return Ok(existing.to_public_json());
        }
        let rec = LayeredStageJobRecord {
            id: job_id.clone(),
            user_id: user_id.to_string(),
            request_hash,
            request_id: request_id.to_string(),
            operation: operation.to_string(),
            requested_quality: requested_quality.to_string(),
            plan_at_generation: plan_id,
            failures: vec![failure],
        };
        let pub_json = rec.to_public_json();
        data.layered_stage.insert_bounded(rec);
        data.revision = data.revision.saturating_add(1);
        Ok(pub_json)
    })?;
    Ok(json_no_store(200, &out))
}
