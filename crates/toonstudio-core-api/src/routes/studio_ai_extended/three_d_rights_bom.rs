#![forbid(unsafe_code)]
//! 3D Rights BOM 증적 발급·검증 (`POST /api/studio-ai/3d/rights-bom/{attest,verify}`).
//! SEC-001 Fail-Closed 및 SHA-256 + 필수 상수시간 HMAC-SHA256 검증을 강제한다.

use serde_json::{json, Map, Value};
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::three_d_broker::require_auth_and_csrf;
use super::three_d_broker_catalog::RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION;
use super::three_d_jobs::ThreeDJobRecord;
use super::{json_no_store, parse_json_object, StudioAiLedger};
use crate::crypto::{
    constant_time_eq, format_iso8601_utc, hex_encode, hmac_sha256, parse_iso8601_ms, sha256_hex,
    unix_timestamp_ms,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

fn resolve_rights_bom_secret(state: &CoreState) -> Result<String, ApiError> {
    for env_key in ["RIGHTS_BOM_ATTESTATION_SECRET", "STUDIO_3D_JOB_SECRET"] {
        if let Ok(v) = std::env::var(env_key) {
            let t = v.trim();
            if t.len() >= 16 {
                return Ok(t.to_string());
            }
        }
    }
    let fallback = state.config.auth_session_secret.trim();
    if fallback.len() >= 16 {
        return Ok(fallback.to_string());
    }
    Err(ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "message": "3D Rights BOM HMAC signing secret is not configured.",
        }),
    ))
}

fn is_sha256_hex(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn assert_sha256_field(obj: &Map<String, Value>, field: &str) -> Result<String, ApiError> {
    let raw = obj
        .get(field)
        .and_then(Value::as_str)
        .ok_or_else(|| ApiError::bad_request(&format!("{field}는 64자리 소문자 SHA-256 16진 문자열이어야 합니다.")))?;
    let norm = raw.trim().to_ascii_lowercase();
    if !is_sha256_hex(&norm) {
        return Err(ApiError::bad_request(&format!("{field} 형식이 올바른 SHA-256 해시가 아닙니다(Fail-Closed).")));
    }
    Ok(norm)
}

fn normalize_c2pa_digest(raw: &str) -> Result<String, ApiError> {
    let norm = raw.trim().to_ascii_lowercase();
    if is_sha256_hex(&norm) {
        return Ok(format!("sha256:{norm}"));
    }
    if let Some(hex) = norm.strip_prefix("sha256:") {
        if is_sha256_hex(hex) {
            return Ok(norm);
        }
    }
    Err(ApiError::bad_request("c2paManifestDigest 형식이 올바른 SHA-256 다이제스트가 아닙니다(Fail-Closed)."))
}

#[allow(clippy::too_many_arguments)]
fn canonical_attestation_payload(
    asset_id: &str,
    provider_id: &str,
    license_tier: &str,
    commercial: bool,
    clearance: &str,
    source_sha: &str,
    output_sha: &str,
    no_train: bool,
    c2pa: &str,
    issued_at: &str,
    creator_id: &str,
) -> String {
    serde_json::to_string(&json!([
        RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
        asset_id,
        provider_id,
        license_tier,
        commercial,
        clearance,
        source_sha,
        output_sha,
        no_train,
        c2pa,
        issued_at,
        creator_id,
    ]))
    .unwrap_or_default()
}

pub(super) fn handle_rights_bom_attest(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = match require_auth_and_csrf(state, req, ctx)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let input = parse_json_object(&req.body, "3D Rights BOM 증적 발급 입력이 올바르지 않아요.")?;
    let requested_job_id = input
        .get("jobId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let raw_provider = input.get("providerId").and_then(Value::as_str).unwrap_or("");
    let normalized_out_hint = input
        .get("outputGlbSha256")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();
    let raw_asset_id = input
        .get("assetId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");

    let matched_job: Option<ThreeDJobRecord> = if state
        .config
        .is_pg17_domain_enabled(super::pg17_common::STUDIO_AI_DOMAIN)
    {
        if !requested_job_id.is_empty() || raw_provider != "local-parametric" {
            super::pg17_three_d_jobs::find_ready_job_for_rights_bom(
                state,
                user_id,
                requested_job_id,
                &normalized_out_hint,
                raw_asset_id,
            )?
        } else {
            None
        }
    } else if !requested_job_id.is_empty() {
        let val = run_ledger(state, ledger, true, |g| {
            let job = g
                .three_d_jobs
                .jobs
                .get(requested_job_id)
                .ok_or_else(|| ApiError::bad_request("요청한 3D 생성 작업을 찾을 수 없어요."))?;
            if job.user_id != user_id {
                return Err(ApiError::forbidden(
                    "다른 사용자의 3D 생성 작업에 대해 Rights BOM 증적을 발급할 수 없어요.",
                ));
            }
            if job.state != "ready" || job.artifact_revision.is_none() {
                return Err(ApiError::bad_request(
                    "완료(ready) 상태이며 내부 아티팩트가 확정된 3D 작업만 증명할 수 있어요.",
                ));
            }
            Ok(serde_json::to_value(job).unwrap_or(Value::Null))
        })?;
        serde_json::from_value(val).ok()
    } else if raw_provider != "local-parametric" {
        let val = run_ledger(state, ledger, true, |g| {
            let found = g.three_d_jobs.jobs.values().find(|j| {
                if j.user_id != user_id || j.state != "ready" {
                    return false;
                }
                let Some(rev) = j.artifact_revision.as_ref() else {
                    return false;
                };
                (!normalized_out_hint.is_empty() && rev.content_hash_sha256 == normalized_out_hint)
                    || (!raw_asset_id.is_empty() && (j.id == raw_asset_id || rev.id == raw_asset_id))
            });
            match found {
                Some(job) => Ok(serde_json::to_value(job).unwrap_or(Value::Null)),
                None => Err(ApiError::bad_request(
                    "외부 AI 3D 에셋의 Rights BOM 증적은 본인 계정의 완료된 3D 생성 작업 원장(jobId)이 확인된 경우에만 발급할 수 있어요(Fail-Closed).",
                )),
            }
        })?;
        serde_json::from_value(val).ok()
    } else {
        None
    };

    if let Some(job) = matched_job.as_ref() {
        let rev = job.artifact_revision.as_ref().ok_or_else(|| {
            ApiError::bad_request("완료(ready) 상태이며 내부 아티팩트가 확정된 3D 작업만 증명할 수 있어요.")
        })?;
        if !normalized_out_hint.is_empty() && normalized_out_hint != rev.content_hash_sha256 {
            return Err(ApiError::bad_request(
                "요청한 GLB SHA-256 해시가 서버 생성 아티팩트의 실제 해시와 일치하지 않아요.",
            ));
        }
    }

    let secret = resolve_rights_bom_secret(state)?;
    let asset_id_owned = if !raw_asset_id.is_empty() {
        raw_asset_id.to_string()
    } else if let Some(job) = matched_job.as_ref() {
        job.artifact_revision
            .as_ref()
            .map(|r| r.id.clone())
            .unwrap_or_else(|| job.id.clone())
    } else {
        String::new()
    };
    let asset_id = asset_id_owned.as_str();
    if asset_id.is_empty() || asset_id.chars().count() > 180 {
        return Err(ApiError::bad_request("assetId는 1~180자의 비어 있지 않은 문자열이어야 합니다."));
    }
    let provider_id = matched_job
        .as_ref()
        .map(|j| j.request.provider.as_str())
        .unwrap_or(raw_provider);
    let license_tier = if let Some(job) = matched_job.as_ref() {
        let paid = job.actual_credits.unwrap_or(job.estimated_credits) > 0;
        // 개인 키와 내부 예상 사용량만으로는 VARCO 이용 플랜의 상업 이용 권리를 확인할 수 없다.
        if job.request.provider != "varco-3d" && (job.request.transport == "byok" || paid) {
            "paid-api-commercial"
        } else {
            "non-commercial-restricted"
        }
    } else {
        let raw_tier = input.get("licenseTier").and_then(Value::as_str).unwrap_or("");
        if !matches!(raw_tier, "paid-api-commercial" | "non-commercial-restricted") {
            return Err(ApiError::bad_request(&format!("허용되지 않은 라이선스 등급입니다: {raw_tier}")));
        }
        raw_tier
    };
    let source_sha = matched_job
        .as_ref()
        .and_then(|j| {
            j.request
                .input_content_hashes
                .iter()
                .find(|h| is_sha256_hex(h))
                .cloned()
        })
        .map(Ok)
        .unwrap_or_else(|| assert_sha256_field(&input, "sourceArtworkSha256"))?;
    let output_sha = matched_job
        .as_ref()
        .and_then(|j| j.artifact_revision.as_ref().map(|r| r.content_hash_sha256.clone()))
        .map(Ok)
        .unwrap_or_else(|| assert_sha256_field(&input, "outputGlbSha256"))?;
    let issued_at = match input.get("issuedAtIso").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
        Some(iso) => {
            if parse_iso8601_ms(iso).is_none() {
                return Err(ApiError::bad_request("issuedAtIso는 유효한 ISO-8601 시각 문자열이어야 합니다."));
            }
            iso.to_string()
        }
        None => format_iso8601_utc(unix_timestamp_ms()),
    };
    let creator_id: String = user_id.trim().chars().take(128).collect();
    let creator_id = if creator_id.is_empty() { "anonymous-creator".to_string() } else { creator_id };
    let no_train = input.get("no3dAiTrainingClause") == Some(&Value::Bool(true));
    let c2pa = match input.get("c2paManifestDigest").and_then(Value::as_str).filter(|s| !s.is_empty()) {
        Some(raw) => normalize_c2pa_digest(raw)?,
        None => {
            let c2pa_payload = serde_json::to_string(&json!([
                "c2pa.manifest.3d/1", asset_id, provider_id, license_tier,
                source_sha, output_sha, no_train, issued_at,
            ]))
            .unwrap_or_default();
            format!("sha256:{}", sha256_hex(c2pa_payload.as_bytes()))
        }
    };
    let mut reasons: Vec<&str> = Vec::new();
    if license_tier == "non-commercial-restricted" {
        reasons.push("상업 이용 권한을 확인하지 못해 상업 연재·굿즈 출고를 진행할 수 없어요.");
    }
    if !no_train {
        reasons.push("3D AI 학습 금지 조항(no3dAiTrainingClause: true)이 확인되지 않아 상업 출고가 차단됩니다.");
    }
    let commercial = reasons.is_empty();
    let clearance = if commercial { "cleared" } else { "blocked" };
    let canonical = canonical_attestation_payload(
        asset_id, provider_id, license_tier, commercial, clearance,
        &source_sha, &output_sha, no_train, &c2pa, &issued_at, &creator_id,
    );
    let digest_hex = sha256_hex(canonical.as_bytes());
    let verified_job_id = matched_job.as_ref().map(|j| j.id.as_str());
    let verified_transport = matched_job.as_ref().map(|j| j.request.transport.as_str());
    let hmac_envelope = if verified_job_id.is_some() || verified_transport.is_some() {
        serde_json::to_string(&json!([canonical, verified_job_id, verified_transport])).unwrap_or_default()
    } else {
        canonical
    };
    let hmac_hex = hex_encode(&hmac_sha256(secret.as_bytes(), hmac_envelope.as_bytes()));
    let summary = if commercial {
        "유료 API 상업 라이선스·Rights BOM 무결성 서명·3D AI 학습 금지 조항이 봉인되어 상업 출고가 승인되었습니다.".to_string()
    } else {
        format!("상업 출고 검증 실패({}건): {}", reasons.len(), reasons[0])
    };
    let mut resp = Map::new();
    resp.insert("schemaVersion".into(), json!(RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION));
    resp.insert("assetId".into(), json!(asset_id));
    resp.insert("providerId".into(), json!(provider_id));
    resp.insert("licenseTier".into(), json!(license_tier));
    resp.insert("commercialExportAllowed".into(), json!(commercial));
    resp.insert("clearanceStatus".into(), json!(clearance));
    resp.insert("sourceArtworkSha256".into(), json!(source_sha));
    resp.insert("outputGlbSha256".into(), json!(output_sha));
    resp.insert("no3dAiTrainingClause".into(), json!(no_train));
    resp.insert("c2paManifestDigest".into(), json!(c2pa));
    resp.insert("issuedAtIso".into(), json!(issued_at));
    resp.insert("creatorId".into(), json!(creator_id));
    resp.insert("digestAlgorithm".into(), json!("SHA-256"));
    resp.insert("attestationDigestSha256".into(), json!(digest_hex));
    resp.insert("signatureAlgorithm".into(), json!("HMAC-SHA256"));
    resp.insert("attestationHmacSha256".into(), json!(hmac_hex));
    if let Some(jid) = verified_job_id {
        resp.insert("verifiedJobId".into(), json!(jid));
    }
    if let Some(tr) = verified_transport {
        resp.insert("verifiedTransport".into(), json!(tr));
    }
    resp.insert("blockReasonsKo".into(), json!(reasons));
    resp.insert("summaryKo".into(), json!(summary));
    Ok(json_no_store(200, &Value::Object(resp)))
}

pub(super) fn handle_rights_bom_verify(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    if let Err(csrf) = require_auth_and_csrf(state, req, ctx)? {
        return Ok(csrf);
    }
    let att = parse_json_object(&req.body, "검증할 3D Rights BOM 증적 객체가 필요해요.")?;
    let secret = resolve_rights_bom_secret(state)?;
    let sig_alg = if att.get("signatureAlgorithm").and_then(Value::as_str) == Some("HMAC-SHA256") {
        "HMAC-SHA256"
    } else {
        "SHA-256"
    };
    let valid = verify_attestation_fields(&att, &secret);
    Ok(json_no_store(
        200,
        &json!({
            "valid": valid,
            "signatureAlgorithm": sig_alg,
            "schemaVersion": RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
        }),
    ))
}

pub(super) fn verify_attestation_fields(att: &Map<String, Value>, secret: &str) -> bool {
    if att.get("schemaVersion").and_then(Value::as_str) != Some(RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION) {
        return false;
    }
    let (
        Some(asset_id), Some(provider_id), Some(license_tier), Some(commercial), Some(clearance),
        Some(src), Some(out), Some(no_train), Some(c2pa), Some(issued), Some(creator),
        Some(sup_digest), Some(sup_hmac),
    ) = (
        att.get("assetId").and_then(Value::as_str),
        att.get("providerId").and_then(Value::as_str),
        att.get("licenseTier").and_then(Value::as_str),
        att.get("commercialExportAllowed").and_then(Value::as_bool),
        att.get("clearanceStatus").and_then(Value::as_str),
        att.get("sourceArtworkSha256").and_then(Value::as_str),
        att.get("outputGlbSha256").and_then(Value::as_str),
        att.get("no3dAiTrainingClause").and_then(Value::as_bool),
        att.get("c2paManifestDigest").and_then(Value::as_str),
        att.get("issuedAtIso").and_then(Value::as_str),
        att.get("creatorId").and_then(Value::as_str),
        att.get("attestationDigestSha256").and_then(Value::as_str),
        att.get("attestationHmacSha256").and_then(Value::as_str),
    ) else {
        return false;
    };
    if !is_sha256_hex(sup_digest) || !is_sha256_hex(sup_hmac) {
        return false;
    }
    let canonical = canonical_attestation_payload(
        asset_id, provider_id, license_tier, commercial, clearance, src, out, no_train, c2pa, issued, creator,
    );
    let expected_digest = sha256_hex(canonical.as_bytes());
    if !constant_time_eq(expected_digest.as_bytes(), sup_digest.as_bytes()) {
        return false;
    }
    let verified_job = match att.get("verifiedJobId") {
        None => None,
        Some(Value::String(s)) if !s.trim().is_empty() => Some(s.as_str()),
        Some(_) => return false,
    };
    let verified_transport = match att.get("verifiedTransport") {
        None => None,
        Some(Value::String(s)) if !s.trim().is_empty() => Some(s.as_str()),
        Some(_) => return false,
    };
    let hmac_envelope = if verified_job.is_some() || verified_transport.is_some() {
        serde_json::to_string(&json!([canonical, verified_job, verified_transport])).unwrap_or_default()
    } else {
        canonical
    };
    let expected_hmac = hex_encode(&hmac_sha256(secret.as_bytes(), hmac_envelope.as_bytes()));
    constant_time_eq(expected_hmac.as_bytes(), sup_hmac.as_bytes())
}
