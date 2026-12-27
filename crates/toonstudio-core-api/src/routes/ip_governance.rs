//! 작품별 인증·철회·재발급 기록과 창작자 알림. 정산은 현재 인증에 따른 배분 판정으로, 외부 송금이 아니다.
use super::{
    creator_studio_store::parse_json,
    domain_store::{run_ledger, Ledger},
    CoreState,
};
use crate::{
    crypto::{format_iso8601_utc, unix_timestamp_ms},
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    pg_rw::{ip_governance as pg_gov, PgRwError, PgRwPool},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::{Mutex, OnceLock};

const CAPABILITY: &str = "ip-governance";
const ASSETS: &str = "commercialAssetsCleared";
const VOICE: &str = "voiceConsentVerified";
const STAGES: &str = "verifiedStagesCount";
const UNVERIFIED: &str = "unverified";
const FULL: &str = "verified-10-stage";
const COMMERCIAL: &str = "verified-commercial";
const LOGIN_REQUIRED_MESSAGE: &str = "서명된 세션 로그인이 필요해요.";
const PUBLIC_SEAL_CACHE: &str = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
const PRIVATE_NO_STORE: &str = "private, no-store";
const MAX_ALERT_SLUGS: usize = 2_000;
const MAX_ALERTS_PER_SLUG: usize = 100;

fn reason(code: &str) -> Option<(&'static str, &'static str)> {
    Some(match code {
        "font-license-expired" => (ASSETS, "만료된 외주 폰트를 Pretendard(OFL) 또는 상업 라이선스 갱신 폰트로 교체한 뒤 1클릭 재발급을 실행해 주세요."),
        "asset-takedown" => (ASSETS, "문제가 된 외부 3D/브러시 소재를 CC0 또는 스튜디오 자체 소재로 교체한 뒤 재검증해 주세요."),
        "voice-contract-terminated" => (VOICE, "성우 AI 음성권 계약 갱신본을 업로드하거나 무빙툰 더빙 트랙을 비활성화한 뒤 재발급해 주세요."),
        "manual-compliance-hold" => (STAGES, "법무·운영팀 검토 메모를 확인하고 증빙 참조 ID를 첨부해 재발급을 요청해 주세요."),
        _ => return None,
    })
}

// JS의 charCodeAt과 동일한 UTF-16 코드 단위, JSON 필드 순서를 유지한다.
fn fingerprint(input: &str) -> String {
    let hash = input.encode_utf16().fold(0x811c9dc5u32, |h, c| (h ^ u32::from(c)).wrapping_mul(0x01000193));
    format!("fnv1a-{hash:08x}")
}
fn hash<T: Serialize>(v: &T) -> Result<String, ApiError> {
    serde_json::to_string(v).map(|s| fingerprint(&s)).map_err(|_| database_unavailable_503(CAPABILITY))
}
fn stamp() -> String { format_iso8601_utc(unix_timestamp_ms()) }
fn invalid() -> ApiError { ApiError::bad_request(pg_gov::INVALID_REQUEST_MESSAGE) }
fn missing() -> ApiError { ApiError::not_found("이 작품에는 발급된 트러스트 배지가 없어요. 먼저 배지를 발급해 주세요.") }
fn private_err(mut err: ApiError) -> ApiError {
    err.headers.retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers.push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}
fn text(v: &Value, n: usize) -> Result<&str, ApiError> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty() && s.encode_utf16().count() <= n).ok_or_else(invalid)
}
fn flag(body: &Value, key: &str) -> Result<Option<bool>, ApiError> {
    body.get(key).map(|v| v.as_bool().ok_or_else(invalid)).transpose()
}
fn integer(v: &Value, max: u64) -> Result<u64, ApiError> {
    v.as_f64().filter(|n| n.fract() == 0. && (0.0..=max as f64).contains(n)).map(|n| n as u64).ok_or_else(invalid)
}
fn number(v: &Value, key: &str, max: u64, default: u64) -> Result<u64, ApiError> {
    v.get(key).map_or(Ok(default), |n| integer(n, max))
}
fn parse_body(req: &HttpRequest) -> Result<Value, ApiError> {
    let body = if req.body.is_empty() { Value::Null } else { parse_json(req)? };
    if !body.is_null() && !body.is_object() { return Err(invalid()); }
    Ok(body)
}
fn parse_revoke(v: &Value) -> Result<(&str, &'static str, &str), ApiError> {
    let code = v.get("reasonCode").and_then(Value::as_str).ok_or_else(invalid)?;
    let (_, guide) = reason(code).ok_or_else(invalid)?;
    let detail = text(v.get("reasonDetail").unwrap_or(&Value::Null), 500)?;
    Ok((code, guide, detail))
}
fn parse_reissue(v: &Value) -> Result<(&str, &str), ApiError> {
    let label = text(v.get("replacementAssetLabel").unwrap_or(&Value::Null), 200)?;
    let evidence = text(v.get("evidenceReferenceId").unwrap_or(&Value::Null), 200)?;
    flag(v, VOICE)?;
    flag(v, ASSETS)?;
    number(v, STAGES, 100, 0)?;
    Ok((label, evidence))
}
fn parse_settlement(v: &Value) -> Result<(u64, u64, f64), ApiError> {
    const MAX: u64 = 9_007_199_254_740_991;
    let gross = integer(v.get("grossRevenueKrw").unwrap_or(&Value::Null), MAX)?;
    let advance = number(v, "unrecoupedAdvanceKrw", MAX, 0)?.min(gross);
    let split = match v.get("creatorSplitPercent") {
        None => 60.,
        Some(n) => n.as_f64().filter(|n| n.is_finite() && (0.0..=100.0).contains(n)).ok_or_else(invalid)?,
    };
    Ok((gross, advance, split))
}
fn active_summary(level: &str) -> &'static str {
    match level {
        FULL => "클린 IP 10단계 실시간 유효",
        COMMERCIAL => "상업 클린 소재 실시간 유효",
        _ => "저작권 인증 대기",
    }
}
fn not_issued_response() -> Value {
    json!({
        "seal": null, "effectiveStatus": "not-issued", "effectiveLevel": UNVERIFIED,
        "matchedRevocation": null, "tdmReservation": null,
        "summary": "발급된 인증이 없어요", "supersededSealDigestHash": null
    })
}
fn make_hold_alert(slug: &str, series_title: &str, code: &str, detail: &str, guide: &str, now: &str) -> Value {
    let alert_id = format!("ALT-{}", &fingerprint(&format!("{slug}:hold:{now}:{code}"))[6..]);
    json!({
        "alertId": alert_id, "slug": slug, "kind": "revocation-hold", "reasonCode": code,
        "title": format!("[정산 보류 안내] {series_title} — {detail}"),
        "remediationGuide": guide, "createdAtIso": now
    })
}
fn make_reissue_alert(slug: &str, title: &str, code: &str, pending: Option<&str>, label: &str, now: &str, held: bool) -> Value {
    let (tag, kind, reason_code, message, guide) = if held {
        let guide = if let Some(f) = pending {
            format!("재발급한 인증에 {f} 확인이 아직 없어 정산 보류를 유지해요. 대체 소재 증빙을 운영팀에 보내 확인을 요청해 주세요.")
        } else {
            "재발급한 인증이 아직 미인증 수준이라 정산 보류를 유지해요. 확인 항목 증빙을 운영팀에 보내 확인을 요청해 주세요.".into()
        };
        ("reissue-hold", "revocation-hold", code, format!("[정산 보류 유지] {title} 트러스트 배지 재발급 — 확인 필요"), guide)
    } else {
        ("restored", "reissuance-restored", "reissued", format!("[정산 보류 해제] {title} 트러스트 배지 재발급 완료"),
            format!("대체 소재({label}) 증빙이 승인되어 에스크로 정상 지급이 재개됐어요."))
    };
    let alert_id = format!("ALT-{}", &fingerprint(&format!("{slug}:{tag}:{now}"))[6..]);
    json!({
        "alertId": alert_id, "slug": slug, "kind": kind, "reasonCode": reason_code,
        "title": message, "remediationGuide": guide, "createdAtIso": now
    })
}
fn compute_settlement(slug: &str, gross: u64, advance: u64, split: f64, live: &Value) -> Result<Value, ApiError> {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Release<'a> {
        slug: &'a str, gross: u64, advance_recouped_krw: u64,
        creator_payout_krw: u64, studio_share_krw: i64, seal_digest_hash: &'a str,
    }
    let hold = |reason_msg: &str, key: &str| {
        Ok(json!({
            "slug": slug, "action": "hold", "grossRevenueKrw": gross,
            "advanceRecoupedKrw": 0, "creatorPayoutKrw": 0, "studioShareKrw": 0,
            "reason": reason_msg, "settlementFinalityHash": fingerprint(&format!("hold:{slug}:{gross}:{key}"))
        }))
    };
    if live["seal"].is_null() {
        return hold("발급된 트러스트 배지가 없어 정산을 보류해요. 운영자가 배지를 발급한 뒤 다시 실행해 주세요.", "not-issued");
    }
    let digest = live["seal"]["sealDigestHash"].as_str().filter(|s| !s.trim().is_empty()).ok_or_else(|| {
        log_pg_rw_error("invalid_seal_payload", "missing sealDigestHash during settlement");
        database_unavailable_503(CAPABILITY)
    })?;
    if live["effectiveStatus"].as_str() != Some("active") {
        let summary = live["summary"].as_str().unwrap_or("");
        return hold(&format!("트러스트 배지 비활성({summary}) — 배지 재발급 완료 시까지 정산 보류"), digest);
    }
    if live["effectiveLevel"].as_str() == Some(UNVERIFIED) {
        return hold("트러스트 배지가 미인증 수준(저작권 인증 대기)이라 정산을 보류해요. 확인 항목을 밝혀 인증을 다시 발급한 뒤 실행해 주세요.", &format!("{digest}:unverified"));
    }
    let payout = (((gross - advance) as f64 * split) / 100.).round() as u64;
    let studio = (gross - advance) as i64 - payout as i64;
    let finality = hash(&Release { slug, gross, advance_recouped_krw: advance, creator_payout_krw: payout, studio_share_krw: studio, seal_digest_hash: digest })?;
    Ok(json!({
        "slug": slug, "action": "release", "grossRevenueKrw": gross,
        "advanceRecoupedKrw": advance, "creatorPayoutKrw": payout, "studioShareKrw": studio,
        "reason": "클린 IP 트러스트 배지 유효 — 1원 단위 정산 지급 승인", "settlementFinalityHash": finality
    }))
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Facts {
    series_title: String, level: String, verified_stages_count: u64, total_stages_count: u64,
    commercial_assets_cleared: bool, ai_training_opt_out: Option<bool>,
    voice_consent_verified: bool, global_locales_count: u64, master_audit_hash: String,
}
impl Facts {
    fn parse(slug: &str, v: &Value) -> Result<Self, ApiError> {
        let title = v.get("seriesTitle").map_or(Ok(slug), |t| text(t, 200))?;
        let total = number(v, "totalStagesCount", 100, 10)?;
        if total == 0 { return Err(invalid()); }
        let master = match v.get("masterAuditHash") {
            Some(s) => text(s, 200)?.to_owned(),
            None => fingerprint(&format!("toonstudio:{slug}:{title}")),
        };
        Ok(Self {
            series_title: title.into(), level: String::new(),
            verified_stages_count: number(v, STAGES, total, 0)?, total_stages_count: total,
            commercial_assets_cleared: flag(v, ASSETS)?.unwrap_or(false),
            ai_training_opt_out: flag(v, "aiTrainingOptOut")?,
            voice_consent_verified: flag(v, VOICE)?.unwrap_or(false),
            global_locales_count: number(v, "globalLocalesCount", 300, 0)?,
            master_audit_hash: master,
        })
    }
    fn level(&self) -> &'static str {
        if !self.commercial_assets_cleared || self.verified_stages_count == 0 { UNVERIFIED }
        else if self.verified_stages_count >= 10 && self.verified_stages_count == self.total_stages_count && self.voice_consent_verified { FULL }
        else { COMMERCIAL }
    }
    fn issue(mut self, slug: &str) -> Result<Seal, ApiError> {
        self.level = self.level().into();
        Ok(Seal { seal_schema_version: 1, slug: slug.into(), issued_at_iso: stamp(), seal_digest_hash: hash(&self)?, facts: self })
    }
    fn redeclare(&mut self, fact: Option<&str>, v: &Value) -> Result<Option<&'static str>, ApiError> {
        if [ASSETS, VOICE, STAGES].iter().any(|k| v.get(k).is_some() && Some(*k) != fact) {
            return Err(ApiError::bad_request("재발급에서는 철회 사유와 관련된 확인 항목만 다시 밝힐 수 있어요."));
        }
        Ok(match fact {
            Some(ASSETS) => { self.commercial_assets_cleared = flag(v, ASSETS)?.unwrap_or(false); (!self.commercial_assets_cleared).then_some("상업 소재 사용권") }
            Some(VOICE) => { self.voice_consent_verified = flag(v, VOICE)?.unwrap_or(false); (!self.voice_consent_verified).then_some("성우 음성권 계약") }
            Some(STAGES) => { self.verified_stages_count = number(v, STAGES, self.total_stages_count, 0)?; (self.verified_stages_count == 0).then_some("단계별 검수") }
            _ => None,
        })
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Seal {
    seal_schema_version: u8, slug: String, #[serde(flatten)] facts: Facts,
    issued_at_iso: String, seal_digest_hash: String,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Revocation {
    revocation_id: String, slug: String, seal_digest_hash: String,
    reason_code: String, reason_detail: String, revoked_at_iso: String,
}
#[derive(Serialize, Deserialize, Default)]
struct Title {
    seal: Option<Seal>, superseded: Option<String>,
    revocations: BTreeMap<String, Revocation>, alerts: Vec<Value>,
}
#[derive(Serialize, Deserialize, Default)]
pub(super) struct Governance(BTreeMap<String, Title>);
impl Ledger for Governance {
    const NAME: &'static str = "ip_governance";
    fn valid(&self) -> bool {
        self.0.iter().all(|(slug, t)| {
            t.seal.as_ref().is_some_and(|s| {
                s.slug == *slug && s.seal_schema_version == 1
                    && s.facts.level == s.facts.level()
                    && hash(&s.facts).is_ok_and(|h| h == s.seal_digest_hash)
            }) && t.revocations.iter().all(|(h, r)| {
                r.slug == *slug && r.seal_digest_hash == *h && reason(&r.reason_code).is_some()
            })
        })
    }
}
impl Title {
    fn revoked(&self) -> Option<&Revocation> { self.revocations.get(&self.seal.as_ref()?.seal_digest_hash) }
    fn live(&self) -> Value {
        let Some(s) = &self.seal else { return not_issued_response(); };
        let revoked = self.revoked();
        let (status, level, summary) = match revoked {
            Some(r) => ("revoked", UNVERIFIED, format!("인증 철회됨 ({}: {})", r.reason_code, r.reason_detail)),
            None => { let level = s.facts.level(); ("active", level, active_summary(level).to_owned()) }
        };
        json!({
            "seal": s, "effectiveStatus": status, "effectiveLevel": level, "matchedRevocation": revoked,
            "tdmReservation": s.facts.ai_training_opt_out.map(u8::from), "summary": summary,
            "supersededSealDigestHash": self.superseded
        })
    }
    fn revoke(&mut self, slug: &str, v: &Value) -> Result<(), ApiError> {
        let (code, guide, detail) = parse_revoke(v)?;
        let s = self.seal.as_ref().ok_or_else(missing)?;
        let digest = &s.seal_digest_hash;
        let now = stamp();
        let revocation_id = format!("REV-{}", &fingerprint(&format!("{slug}:{code}:{digest}"))[6..]);
        self.revocations.insert(digest.clone(), Revocation {
            revocation_id, slug: slug.into(), reason_code: code.into(),
            reason_detail: detail.into(), seal_digest_hash: digest.clone(), revoked_at_iso: now.clone(),
        });
        self.alerts.push(make_hold_alert(slug, &s.facts.series_title, code, detail, guide, &now));
        Ok(())
    }
    fn reissue(&mut self, slug: &str, v: &Value) -> Result<(), ApiError> {
        let (label, evidence) = parse_reissue(v)?;
        let current = self.seal.as_ref().ok_or_else(missing)?;
        let code = self.revoked().map_or("reissued", |r| r.reason_code.as_str());
        let mut facts = current.facts.clone();
        let pending = facts.redeclare(reason(code).map(|(f, _)| f), v)?;
        facts.master_audit_hash = fingerprint(&format!("{}:{evidence}:{label}", facts.master_audit_hash));
        let next = facts.issue(slug)?;
        let held = next.facts.level == UNVERIFIED || self.revocations.contains_key(&next.seal_digest_hash);
        self.alerts.push(make_reissue_alert(slug, &next.facts.series_title, code, pending, label, &next.issued_at_iso, held));
        self.superseded = Some(current.seal_digest_hash.clone());
        self.seal = Some(next);
        Ok(())
    }
    fn settle(&self, slug: &str, v: &Value) -> Result<Value, ApiError> {
        let (gross, advance, split) = parse_settlement(v)?;
        compute_settlement(slug, gross, advance, split, &self.live())
    }
}

fn pg_alerts() -> &'static Mutex<BTreeMap<String, Vec<Value>>> {
    static ALERTS: OnceLock<Mutex<BTreeMap<String, Vec<Value>>>> = OnceLock::new();
    ALERTS.get_or_init(|| Mutex::new(BTreeMap::new()))
}
fn push_alert_bounded(map: &mut BTreeMap<String, Vec<Value>>, slug: &str, alert: Value) {
    if map.len() >= MAX_ALERT_SLUGS && !map.contains_key(slug) {
        let oldest = map.iter()
            .min_by_key(|(_, list)| list.first().and_then(|a| a.get("createdAtIso")).and_then(Value::as_str).unwrap_or(""))
            .map(|(k, _)| k.clone());
        if let Some(key) = oldest { map.remove(&key); }
    }
    let list = map.entry(slug.to_owned()).or_default();
    list.insert(0, alert);
    list.truncate(MAX_ALERTS_PER_SLUG);
}
fn push_pg_alert(slug: &str, alert: Value) -> Result<(), ApiError> {
    let mut map = pg_alerts().lock().map_err(|_| database_unavailable_503(CAPABILITY))?;
    push_alert_bounded(&mut map, slug, alert);
    Ok(())
}
fn list_pg_alerts(slug: &str) -> Result<Vec<Value>, ApiError> {
    let map = pg_alerts().lock().map_err(|_| database_unavailable_503(CAPABILITY))?;
    Ok(map.get(slug).cloned().unwrap_or_default())
}

fn canonical_action(raw: &str) -> Option<&'static str> {
    if raw.eq_ignore_ascii_case("trust-seal") { Some("trust-seal") }
    else if raw.eq_ignore_ascii_case("revoke") { Some("revoke") }
    else if raw.eq_ignore_ascii_case("reissue") { Some("reissue") }
    else if raw.eq_ignore_ascii_case("escrow-settlement") { Some("escrow-settlement") }
    else if raw.eq_ignore_ascii_case("creator-alerts") { Some("creator-alerts") }
    else { None }
}
fn parse_route(path: &str) -> Option<(&str, &'static str)> {
    let mut it = path.trim_end_matches('/').strip_prefix('/')?.split('/');
    if !it.next()?.eq_ignore_ascii_case("api")
        || !it.next()?.eq_ignore_ascii_case("ip-governance")
        || !it.next()?.eq_ignore_ascii_case("titles")
    {
        return None;
    }
    let slug = it.next().filter(|s| !s.is_empty())?;
    let action = canonical_action(it.next()?)?;
    if it.next().is_some() { return None; }
    Some((slug, action))
}
fn is_supported(method: &HttpMethod, action: &str) -> bool {
    (method.is_read_only() && matches!(action, "trust-seal" | "creator-alerts"))
        || (*method == HttpMethod::Post && matches!(action, "trust-seal" | "revoke" | "reissue" | "escrow-settlement"))
}
pub(super) fn matches_path(path: &str) -> bool { parse_route(path).is_some() }
fn require_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user.as_ref().map(|u| u.user_id.as_str()).ok_or_else(|| ApiError::forbidden(LOGIN_REQUIRED_MESSAGE))
}
fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!("{}", json!({ "level": "error", "event": "pg17_ip_governance_error", "kind": kind, "message": redacted }));
}
fn map_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "code": "RATE_LIMITED", "message": m })),
        PgRwError::Unavailable(msg) => { log_pg_rw_error("unavailable", &msg); database_unavailable_503(CAPABILITY) }
        PgRwError::InvalidConfig(msg) => { log_pg_rw_error("invalid_config", &msg); database_unavailable_503(CAPABILITY) }
    }
}
fn seal_meta<'a>(seal: &'a Value, fallback_slug: &'a str) -> Result<(&'a str, &'a str), ApiError> {
    let digest = seal.get("sealDigestHash").and_then(Value::as_str).filter(|s| !s.trim().is_empty() && !s.contains('\0')).ok_or_else(|| {
        log_pg_rw_error("invalid_seal_payload", "missing sealDigestHash");
        database_unavailable_503(CAPABILITY)
    })?;
    let title = seal.get("seriesTitle").and_then(Value::as_str).unwrap_or(fallback_slug);
    Ok((digest, title))
}
fn describe_issued_seal_pg(pool: &PgRwPool, slug: &str, seal: Value) -> Result<Value, ApiError> {
    let (digest, _) = seal_meta(&seal, slug)?;
    let seal_slug = seal.get("slug").and_then(Value::as_str).filter(|s| !s.trim().is_empty() && !s.contains('\0')).unwrap_or(slug).to_owned();
    let digest_owned = digest.to_owned();
    let level = seal.get("level").and_then(Value::as_str).unwrap_or(UNVERIFIED).to_owned();
    let tdm = seal.get("aiTrainingOptOut").and_then(Value::as_bool).map(u8::from);
    let matched = pg_gov::find_title_revocation(pool, &seal_slug, &digest_owned).map_err(map_pg_rw_error)?;
    let superseded = pg_gov::find_superseded_seal_hash(pool, &seal_slug).map_err(map_pg_rw_error)?;
    let (status, eff_level, summary) = match &matched {
        Some(r) => {
            let code = r.get("reasonCode").and_then(Value::as_str).unwrap_or("");
            let detail = r.get("reasonDetail").and_then(Value::as_str).unwrap_or("");
            ("revoked", UNVERIFIED, format!("인증 철회됨 ({code}: {detail})"))
        }
        None => ("active", level.as_str(), active_summary(&level).to_owned()),
    };
    Ok(json!({
        "seal": seal, "effectiveStatus": status, "effectiveLevel": eff_level, "matchedRevocation": matched,
        "tdmReservation": tdm, "summary": summary, "supersededSealDigestHash": superseded,
    }))
}
fn get_live_trust_seal_pg(pool: &PgRwPool, slug: &str) -> Result<Value, ApiError> {
    match pg_gov::find_seal_by_slug(pool, slug).map_err(map_pg_rw_error)? {
        None => Ok(not_issued_response()),
        Some(seal) => describe_issued_seal_pg(pool, slug, seal),
    }
}
fn apply_seal_headers(res: &mut HttpResponse, result: &Value) {
    res.set_header("Cache-Control", PUBLIC_SEAL_CACHE);
    if let Some(digest) = result["seal"]["sealDigestHash"].as_str() { res.set_header("X-ToonStudio-Seal-Digest", digest); }
    if let Some(tdm) = result["tdmReservation"].as_u64() { res.set_header("TDM-Reservation", &tdm.to_string()); }
}

pub(super) fn handle_with_state(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> Result<Option<HttpResponse>, ApiError> {
    let Some((slug, action)) = parse_route(&req.path) else { return Ok(None); };
    if !is_supported(&req.method, action) { return Ok(None); }
    let is_alerts = action == "creator-alerts";
    if state.uses_pg17_direct(CAPABILITY) {
        let Some(pool) = state.pg_rw.as_deref() else {
            let err = database_unavailable_503(CAPABILITY);
            return Err(if is_alerts { private_err(err) } else { err });
        };
        return dispatch_pg17(req, ctx, slug, action, pool).map(Some);
    }
    if state.config.is_pg17_domain_enabled(CAPABILITY) {
        let err = database_unavailable_503(CAPABILITY);
        return Err(if is_alerts { private_err(err) } else { err });
    }
    handle(req, ctx, state)
}

fn dispatch_pg17(req: &HttpRequest, ctx: &RequestContext, slug: &str, action: &str, pool: &PgRwPool) -> Result<HttpResponse, ApiError> {
    let read = req.method.is_read_only();
    let result = match (read, action) {
        (true, "trust-seal") => get_live_trust_seal_pg(pool, slug)?,
        (true, "creator-alerts") => {
            let actor = require_actor(ctx).map_err(private_err)?;
            pg_gov::require_operator(pool, actor).map_err(|e| private_err(map_pg_rw_error(e)))?;
            if slug.trim().is_empty() || slug.contains('\0') { return Err(private_err(invalid())); }
            Value::Array(list_pg_alerts(slug).map_err(private_err)?)
        }
        (false, "trust-seal") => {
            let actor = require_actor(ctx)?;
            pg_gov::require_admin(pool, actor).map_err(map_pg_rw_error)?;
            let seal = Facts::parse(slug, &parse_body(req)?)?.issue(slug)?;
            let seal_val = serde_json::to_value(&seal).map_err(|_| database_unavailable_503(CAPABILITY))?;
            pg_gov::save_seal_as_admin(pool, actor, slug, seal_val.clone()).map_err(map_pg_rw_error)?;
            describe_issued_seal_pg(pool, slug, seal_val)?
        }
        (false, "revoke") => {
            let actor = require_actor(ctx)?;
            pg_gov::require_operator(pool, actor).map_err(map_pg_rw_error)?;
            let body = parse_body(req)?;
            let (code, guide, detail) = parse_revoke(&body)?;
            let Some(current) = pg_gov::find_seal_by_slug(pool, slug).map_err(map_pg_rw_error)? else { return Err(missing()); };
            let (digest, series_title) = seal_meta(&current, slug)?;
            let now = stamp();
            let record = Revocation {
                revocation_id: format!("REV-{}", &fingerprint(&format!("{slug}:{code}:{digest}"))[6..]),
                slug: slug.into(), seal_digest_hash: digest.to_owned(), reason_code: code.into(),
                reason_detail: detail.into(), revoked_at_iso: now.clone(),
            };
            let record_val = serde_json::to_value(&record).map_err(|_| database_unavailable_503(CAPABILITY))?;
            pg_gov::save_revocation_as_operator(pool, actor, slug, digest, record_val, &now).map_err(map_pg_rw_error)?;
            push_pg_alert(slug, make_hold_alert(slug, series_title, code, detail, guide, &now))?;
            describe_issued_seal_pg(pool, slug, current)?
        }
        (false, "reissue") => {
            let actor = require_actor(ctx)?;
            pg_gov::require_admin(pool, actor).map_err(map_pg_rw_error)?;
            let body = parse_body(req)?;
            let (label, evidence) = parse_reissue(&body)?;
            let Some(current) = pg_gov::find_seal_by_slug(pool, slug).map_err(map_pg_rw_error)? else { return Err(missing()); };
            let current_seal: Seal = serde_json::from_value(current).map_err(|_| {
                log_pg_rw_error("invalid_seal_payload", "failed to deserialize seal for reissue");
                database_unavailable_503(CAPABILITY)
            })?;
            let revocation = pg_gov::find_title_revocation(pool, slug, &current_seal.seal_digest_hash).map_err(map_pg_rw_error)?;
            let code = revocation.as_ref().and_then(|r| r.get("reasonCode")).and_then(Value::as_str).unwrap_or("reissued");
            let mut facts = current_seal.facts.clone();
            let pending = facts.redeclare(reason(code).map(|(f, _)| f), &body)?;
            facts.master_audit_hash = fingerprint(&format!("{}:{evidence}:{label}", facts.master_audit_hash));
            let next = facts.issue(slug)?;
            let next_val = serde_json::to_value(&next).map_err(|_| database_unavailable_503(CAPABILITY))?;
            pg_gov::replace_seal_as_admin(pool, actor, slug, next_val.clone(), &current_seal.seal_digest_hash).map_err(map_pg_rw_error)?;
            let restored = describe_issued_seal_pg(pool, slug, next_val)?;
            let held = restored["effectiveLevel"].as_str() == Some(UNVERIFIED);
            push_pg_alert(slug, make_reissue_alert(slug, &next.facts.series_title, code, pending, label, &next.issued_at_iso, held))?;
            restored
        }
        (false, "escrow-settlement") => {
            let actor = require_actor(ctx)?;
            pg_gov::require_admin(pool, actor).map_err(map_pg_rw_error)?;
            let (gross, advance, split) = parse_settlement(&parse_body(req)?)?;
            let live = get_live_trust_seal_pg(pool, slug)?;
            compute_settlement(slug, gross, advance, split, &live)?
        }
        _ => return Err(ApiError::not_found("Not Found")),
    };
    let mut res = HttpResponse::json(if read { 200 } else { 201 }, &result);
    if read && action == "trust-seal" { apply_seal_headers(&mut res, &result); }
    else if read && action == "creator-alerts" { res.set_header("Cache-Control", PRIVATE_NO_STORE); }
    Ok(res)
}

pub(super) fn handle(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> Result<Option<HttpResponse>, ApiError> {
    let Some((slug, action)) = parse_route(&req.path) else { return Ok(None); };
    if !is_supported(&req.method, action) { return Ok(None); }
    let read = req.method.is_read_only();
    let is_alerts = action == "creator-alerts";
    let wrap = |e: ApiError| if is_alerts { private_err(e) } else { e };
    if !state.storage.is_ready() { return Err(wrap(database_unavailable_503(Governance::NAME))); }
    if !read || is_alerts {
        if ctx.auth_user.is_none() { return Err(wrap(ApiError::forbidden(LOGIN_REQUIRED_MESSAGE))); }
        let actor = state.domain_actor(ctx).map_err(wrap)?;
        let op_action = matches!(action, "revoke" | "creator-alerts");
        let allowed = actor.is_some_and(|a| if op_action { a.staff() } else { a.role == "admin" });
        if !allowed {
            let msg = if op_action { pg_gov::OPERATOR_REQUIRED_MESSAGE } else { pg_gov::ADMIN_REQUIRED_MESSAGE };
            return Err(wrap(ApiError::forbidden(msg)));
        }
    }
    let body = if read { Value::Null } else { parse_body(req)? };
    let result = run_ledger(state, &state.governance, read || action == "escrow-settlement", |g| {
        if read || action == "escrow-settlement" {
            let absent = Title::default();
            let t = g.0.get(slug).unwrap_or(&absent);
            return match action {
                "creator-alerts" => Ok(json!(t.alerts.iter().rev().collect::<Vec<_>>())),
                "escrow-settlement" => t.settle(slug, &body),
                _ => Ok(t.live()),
            };
        }
        if action == "trust-seal" {
            let seal = Facts::parse(slug, &body)?.issue(slug)?;
            g.0.entry(slug.into()).or_default().seal = Some(seal);
        }
        // 발급 전 요청도 컨트롤러와 같은 순서로 본문 검증 후 404를 반환한다.
        let mut absent = Title::default();
        let t = g.0.get_mut(slug).unwrap_or(&mut absent);
        match action {
            "revoke" => t.revoke(slug, &body)?,
            "reissue" => t.reissue(slug, &body)?,
            _ => (),
        };
        Ok(t.live())
    }).map_err(wrap)?;
    let mut res = HttpResponse::json(if read { 200 } else { 201 }, &result);
    if read && action == "trust-seal" { apply_seal_headers(&mut res, &result); }
    else if read && is_alerts { res.set_header("Cache-Control", PRIVATE_NO_STORE); }
    Ok(Some(res))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::storage::{CoreStorage, InMemoryStorage};
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use std::net::TcpListener;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method, raw_target: target.into(), path, normalized_lower_path, raw_query, query,
            headers: vec![], body: Bytes::from(serde_json::to_vec(&body).unwrap()),
        }
    }
    fn ctx_for(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-ip-gov-test".into(),
            auth_user: uid.map(|id| VerifiedSession { user_id: id.into(), session_version: 1, expires_at_ms: u64::MAX }),
            auth_source: None,
        }
    }
    fn header_val<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
        headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
    fn res_header<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_ref())
    }
    fn seed_user(storage: &InMemoryStorage, id: &str, role: &str) {
        let now = stamp();
        storage.create_user(UserRecord {
            id: id.into(), email: format!("{id}@example.com"), name: Some(id.into()),
            image: None, avatar: String::new(), role: role.into(), password_hash: None,
            email_verified_at: Some(now.clone()), status: "active".into(), session_version: 1,
            linked_providers: Default::default(), created_at: now, bio: None,
            creator_role_profile: None, region_settings: None, deleted_at: None,
        }).expect("seed user");
    }

    #[test]
    fn matches_supported_paths_preserving_slug_case() {
        for action in ["trust-seal", "revoke", "reissue", "escrow-settlement", "creator-alerts"] {
            let p = format!("/api/ip-governance/titles/MySeries/{action}");
            assert!(matches_path(&p));
            assert!(matches_path(&format!("{p}/")));
            assert_eq!(parse_route(&p), Some(("MySeries", action)));
        }
        for bad in [
            "/api/ip-governance/titles/MySeries",
            "/api/ip-governance/titles//trust-seal",
            "/api/ip-governance/titles/MySeries/unknown",
            "/api/ip-governance/titles/MySeries/trust-seal/extra",
        ] {
            assert!(!matches_path(bad));
        }
    }

    #[test]
    fn requires_operator_or_admin_for_creator_alerts_in_memory() {
        let storage = Arc::new(InMemoryStorage::new());
        for (id, role) in [("m1", "user"), ("op1", "operator"), ("adm1", "admin")] { seed_user(&storage, id, role); }
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), storage, "in-memory");
        let alerts_req = make_req(HttpMethod::Get, "/api/ip-governance/titles/MySeries/creator-alerts", json!({}));
        let anon_err = handle_with_state(&alerts_req, &ctx_for(None), &state).err().unwrap();
        assert_eq!((anon_err.status, anon_err.body["message"].as_str()), (403, Some(LOGIN_REQUIRED_MESSAGE)));
        assert_eq!(header_val(&anon_err.headers, "cache-control"), Some(PRIVATE_NO_STORE));
        let member_err = handle_with_state(&alerts_req, &ctx_for(Some("m1")), &state).err().unwrap();
        assert_eq!(member_err.status, 403);
        assert_eq!(header_val(&member_err.headers, "cache-control"), Some(PRIVATE_NO_STORE));
        for uid in ["op1", "adm1"] {
            let res = handle_with_state(&alerts_req, &ctx_for(Some(uid)), &state).unwrap().unwrap();
            assert_eq!((res.status, res_header(&res, "cache-control")), (200, Some(PRIVATE_NO_STORE)));
            let ResponseBody::Bytes(b) = res.body else { panic!("expected bytes body"); };
            assert_eq!(serde_json::from_slice::<Value>(&b).unwrap(), json!([]));
        }
    }

    #[test]
    fn maps_pg_rw_errors_and_redacts_unavailable_and_pg17_guards() {
        let conflict = map_pg_rw_error(PgRwError::Conflict {
            code: Some(pg_gov::SEAL_CONFLICT_CODE.into()),
            message: pg_gov::SEAL_CONFLICT_MESSAGE.into(),
            details: None,
        });
        assert_eq!((conflict.status, conflict.body["code"].as_str()), (409, Some(pg_gov::SEAL_CONFLICT_CODE)));
        let unavail = map_pg_rw_error(PgRwError::Unavailable(concat!("postgres", "://", "u:superSecret@db:5432/app").into()));
        assert_eq!((unavail.status, unavail.body["capability"].as_str()), (503, Some(CAPABILITY)));
        assert!(!unavail.body.to_string().contains("superSecret"));

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://ip:hiddenPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: PgConnectionMode::Direct, extra_ca_paths: vec![], cert_sha256_pin: None,
        }).unwrap();
        let anon_alerts = dispatch_pg17(
            &make_req(HttpMethod::Get, "/api/ip-governance/titles/S1/creator-alerts", json!({})),
            &ctx_for(None), "S1", "creator-alerts", &pool,
        ).err().unwrap();
        assert_eq!((anon_alerts.status, anon_alerts.body["message"].as_str()), (403, Some(LOGIN_REQUIRED_MESSAGE)));
        assert_eq!(header_val(&anon_alerts.headers, "cache-control"), Some(PRIVATE_NO_STORE));
        let pg_err = dispatch_pg17(
            &make_req(HttpMethod::Get, "/api/ip-governance/titles/S1/trust-seal", json!({})),
            &ctx_for(None), "S1", "trust-seal", &pool,
        ).err().unwrap();
        assert_eq!((pg_err.status, pg_err.body["code"].as_str()), (503, Some("DATABASE_UNAVAILABLE")));
        assert!(!pg_err.body.to_string().contains("hiddenPw"));

        let mut map = BTreeMap::new();
        for i in 0..(MAX_ALERTS_PER_SLUG + 5) {
            push_alert_bounded(&mut map, "S1", json!({ "idx": i, "createdAtIso": format!("2026-12-27T00:00:{:02}Z", i % 60) }));
        }
        assert_eq!((map["S1"].len(), map["S1"][0]["idx"].as_u64()), (MAX_ALERTS_PER_SLUG, Some((MAX_ALERTS_PER_SLUG + 4) as u64)));
    }
}
