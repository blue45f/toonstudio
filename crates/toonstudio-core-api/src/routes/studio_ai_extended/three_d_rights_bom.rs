#![forbid(unsafe_code)]
//! 3D Rights BOM 증적 발급·검증 (`POST /api/studio-ai/3d/rights-bom/{attest,verify}`).
//! SEC-001 Fail-Closed 및 SHA-256 + 필수 상수시간 HMAC-SHA256 검증을 강제한다.

use serde_json::{json, Map, Value};

use super::super::CoreState;
use super::three_d_broker::require_auth_and_csrf;
use super::three_d_broker_catalog::RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION;
use super::{json_no_store, parse_json_object};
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
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = match require_auth_and_csrf(state, req, ctx)? {
        Ok(u) => u,
        Err(csrf) => return Ok(csrf),
    };
    let input = parse_json_object(&req.body, "3D Rights BOM 증적 발급 입력이 올바르지 않아요.")?;
    // SEC-001 Fail-Closed: 완료된 서버 작업 원장 없이 외부 AI 3D 에셋 상업 증적 위조를 차단한다.
    if input.get("jobId").and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty()) {
        return Err(ApiError::bad_request("요청한 3D 생성 작업을 찾을 수 없어요."));
    }
    let provider_id = input.get("providerId").and_then(Value::as_str).unwrap_or("");
    if provider_id != "local-parametric" {
        return Err(ApiError::bad_request(
            "외부 AI 3D 에셋의 Rights BOM 증적은 본인 계정의 완료된 3D 생성 작업 원장(jobId)이 확인된 경우에만 발급할 수 있어요(Fail-Closed).",
        ));
    }
    let secret = resolve_rights_bom_secret(state)?;
    let asset_id = input.get("assetId").and_then(Value::as_str).map(str::trim).unwrap_or("");
    if asset_id.is_empty() || asset_id.chars().count() > 180 {
        return Err(ApiError::bad_request("assetId는 1~180자의 비어 있지 않은 문자열이어야 합니다."));
    }
    let license_tier = input.get("licenseTier").and_then(Value::as_str).unwrap_or("");
    if !matches!(license_tier, "paid-api-commercial" | "non-commercial-restricted") {
        return Err(ApiError::bad_request(&format!("허용되지 않은 라이선스 등급입니다: {license_tier}")));
    }
    let source_sha = assert_sha256_field(&input, "sourceArtworkSha256")?;
    let output_sha = assert_sha256_field(&input, "outputGlbSha256")?;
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
        reasons.push("무료 티어(non-commercial-restricted) 생성 에셋은 비상업 제약으로 상업 연재·굿즈 출고가 차단됩니다(Fail-Closed).");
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
    let hmac_hex = hex_encode(&hmac_sha256(secret.as_bytes(), canonical.as_bytes()));
    let summary = if commercial {
        "유료 API 상업 라이선스·Rights BOM 무결성 서명·3D AI 학습 금지 조항이 봉인되어 상업 출고가 승인되었습니다.".to_string()
    } else {
        format!("상업 출고 검증 실패({}건): {}", reasons.len(), reasons[0])
    };
    Ok(json_no_store(
        200,
        &json!({
            "schemaVersion": RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
            "assetId": asset_id,
            "providerId": provider_id,
            "licenseTier": license_tier,
            "commercialExportAllowed": commercial,
            "clearanceStatus": clearance,
            "sourceArtworkSha256": source_sha,
            "outputGlbSha256": output_sha,
            "no3dAiTrainingClause": no_train,
            "c2paManifestDigest": c2pa,
            "issuedAtIso": issued_at,
            "creatorId": creator_id,
            "digestAlgorithm": "SHA-256",
            "attestationDigestSha256": digest_hex,
            "signatureAlgorithm": "HMAC-SHA256",
            "attestationHmacSha256": hmac_hex,
            "blockReasonsKo": reasons,
            "summaryKo": summary,
        }),
    ))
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

fn verify_attestation_fields(att: &Map<String, Value>, secret: &str) -> bool {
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
    let verified_job = att.get("verifiedJobId").and_then(Value::as_str).filter(|s| !s.is_empty());
    let verified_transport = att.get("verifiedTransport").and_then(Value::as_str).filter(|s| !s.is_empty());
    let hmac_envelope = if verified_job.is_some() || verified_transport.is_some() {
        serde_json::to_string(&json!([canonical, verified_job, verified_transport])).unwrap_or_default()
    } else {
        canonical
    };
    let expected_hmac = hex_encode(&hmac_sha256(secret.as_bytes(), hmac_envelope.as_bytes()));
    constant_time_eq(expected_hmac.as_bytes(), sup_hmac.as_bytes())
}
