#![forbid(unsafe_code)]
//! 운세 도메인 9종 라우트(`/api/fortune/*`) 및 공개 보강 스냅샷 원장(`FortuneSnapshotLedger`).

mod data_and_enrichment;
mod enrichment_fetch;
mod korean_lunar;

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::domain_store::{run_ledger, Ledger};
use super::CoreState;
use crate::catalog_store::CatalogTitle;
use crate::crypto::{format_iso8601_utc, hex_encode, sha256, unix_timestamp_ms, utc_day_key};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::fortune_snapshot as pg_fortune_snapshot;
use crate::pg_rw::studio_project_library::parse_iso8601_offset_ms;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use data_and_enrichment::{
    build_tarot_card, character_of, fallback_prescription, fallback_tarot_one,
    fallback_tarot_spread, genres_for_prescription, genres_for_tarot, parse_panels, CHARACTERS,
};
use enrichment_fetch::{
    compare_kasi_calendar, days_in_month, fetch_free_horoscope, fetch_kasi_calendar_page,
    fetch_kasi_special_days_page, fortune_kst_date, kst_next_midnight_ms, local_horoscope,
    parse_valid_date, parse_valid_month, EnrichmentConfig, KasiCalendarRow, DAY_MS,
    KASI_POLICY_REVISION, KASI_SPECIAL_POLICY_REVISION, SPECIAL_DAY_CATEGORIES, ZODIAC_IDS,
};

const ROOT_PATH: &str = "/api/fortune";
const PUBLIC_FORTUNE_CACHE_CONTROL: &str =
    "public, max-age=60, s-maxage=300, stale-while-revalidate=1800";
const PRIVATE_NO_STORE_CACHE_CONTROL: &str = "private, no-store, max-age=0";
const MAX_SNAPSHOTS: usize = 72;
const CIRCUIT_FAILURE_THRESHOLD: u32 = 3;
const CIRCUIT_COOLDOWN_MS: u64 = 60_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedSnapshot {
    payload: Value,
    checked_at_ms: u64,
    expires_at_ms: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProviderCircuit {
    consecutive_failures: u32,
    opened_until_ms: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DailyBudget {
    utc_day: String,
    used: u32,
}

#[derive(Default, Serialize, Deserialize)]
pub struct FortuneSnapshotLedger {
    #[serde(default)]
    snapshots: BTreeMap<String, CachedSnapshot>,
    #[serde(default)]
    circuits: BTreeMap<String, ProviderCircuit>,
    #[serde(default)]
    budgets: BTreeMap<String, DailyBudget>,
}

/// 프로세스 로컬 운세 L1 캐시·일일 예산·서킷 브레이커 상태.
/// `Ledger`를 구현하지 않으므로 `run_ledger`/`state.journal.run`으로 잘못 전달되지 않는다.
#[derive(Default)]
pub(crate) struct FortuneRuntimeState(FortuneSnapshotLedger);

impl Ledger for FortuneSnapshotLedger {
    const NAME: &'static str = "fortune_public_snapshot";

    fn valid(&self) -> bool {
        self.snapshots.len() <= MAX_SNAPSHOTS
            && self.snapshots.iter().all(|(k, v)| !k.is_empty() && v.expires_at_ms > v.checked_at_ms)
    }
}

impl FortuneSnapshotLedger {
    fn get_cached(&self, key: &str, now_ms: u64) -> Option<Value> {
        let entry = self.snapshots.get(key)?;
        if entry.expires_at_ms <= now_ms { return None; }
        let mut cloned = entry.payload.clone();
        if let Some(obj) = cloned.as_object_mut() {
            if obj.get("status").and_then(Value::as_str) == Some("external") {
                obj.insert("status".into(), json!("external-cache"));
            }
        }
        Some(cloned)
    }

    fn put_cached(&mut self, key: String, payload: Value, checked_at_ms: u64, expires_at_ms: u64, now_ms: u64) {
        self.snapshots.retain(|_, v| v.expires_at_ms > now_ms);
        while self.snapshots.len() >= MAX_SNAPSHOTS {
            let Some(oldest) = self.snapshots.iter().min_by_key(|(_, v)| v.checked_at_ms).map(|(k, _)| k.clone()) else { break; };
            self.snapshots.remove(&oldest);
        }
        self.snapshots.insert(key, CachedSnapshot { payload, checked_at_ms, expires_at_ms });
    }

    fn consume_slot(&mut self, provider_id: &str, daily_limit: u32, now_ms: u64) -> Result<(), &'static str> {
        if self.circuits.get(provider_id).is_some_and(|c| c.opened_until_ms > now_ms) {
            return Err("provider-unavailable");
        }
        let day = utc_day_key(now_ms);
        let entry = self.budgets.entry(provider_id.into()).or_default();
        if entry.utc_day != day {
            entry.utc_day = day;
            entry.used = 0;
        }
        if entry.used >= daily_limit { return Err("budget-exhausted"); }
        entry.used += 1;
        Ok(())
    }

    fn record_success(&mut self, provider_id: &str) {
        self.circuits.remove(provider_id);
    }

    fn record_failure(&mut self, provider_id: &str, now_ms: u64) {
        let circuit = self.circuits.entry(provider_id.into()).or_default();
        circuit.consecutive_failures = circuit.consecutive_failures.saturating_add(1);
        if circuit.consecutive_failures >= CIRCUIT_FAILURE_THRESHOLD {
            circuit.opened_until_ms = now_ms.saturating_add(CIRCUIT_COOLDOWN_MS);
            circuit.consecutive_failures = 0;
        }
    }
}

pub(super) fn matches_path(normalized_lower_path: &str) -> bool {
    normalized_lower_path == ROOT_PATH
        || normalized_lower_path.strip_prefix(ROOT_PATH).is_some_and(|r| r.starts_with('/'))
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<FortuneSnapshotLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let suffix = req.normalized_lower_path.trim_end_matches('/').strip_prefix(ROOT_PATH).unwrap_or("");
    let now_ms = unix_timestamp_ms();
    let cfg = EnrichmentConfig::from_env(|k| std::env::var(k).ok());
    match (&req.method, suffix) {
        (HttpMethod::Get | HttpMethod::Head, "/characters") => {
            let mut res = HttpResponse::serializable_json(200, &CHARACTERS);
            res.set_header("Cache-Control", PUBLIC_FORTUNE_CACHE_CONTROL);
            Ok(Some(res))
        }
        (HttpMethod::Post, "/used") => {
            let (response, mode) = handle_used(req)?;
            reward_fortune_use(state, ctx, &mode);
            Ok(Some(response))
        }
        (HttpMethod::Post, "/tarot") => {
            let response = handle_tarot(state, req, now_ms)?;
            reward_fortune_use(state, ctx, "tarot");
            Ok(Some(response))
        }
        (HttpMethod::Post, "/prescription") => {
            let response = handle_prescription(state, req)?;
            reward_fortune_use(state, ctx, "prescription");
            Ok(Some(response))
        }
        (HttpMethod::Post, "/source/zodiac") => Ok(Some(crate::fortune_zodiac::local_response(&req.body, now_ms))),
        (HttpMethod::Get | HttpMethod::Head, "/capabilities") => Ok(Some(handle_capabilities(&cfg))),
        (HttpMethod::Get | HttpMethod::Head, "/calendar") => handle_calendar(state, ledger, req, &cfg, now_ms).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/special-days") => handle_special_days(state, ledger, req, &cfg, now_ms).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/horoscope") => handle_horoscope(state, ledger, req, &cfg, now_ms).map(Some),
        _ => Ok(None),
    }
}

fn curate_titles(state: &CoreState, target_genres: &[&str]) -> Vec<CatalogTitle> {
    state.catalog.snapshot_read(state.config.catalog_file.as_deref(), |snap| {
        let mut matched: Vec<&CatalogTitle> = snap.titles.iter()
            .filter(|t| t.age_rating != "19" && t.genres.iter().any(|g| target_genres.contains(&g.as_str())))
            .collect();
        matched.sort_by(|a, b| b.stats.rating_avg.total_cmp(&a.stats.rating_avg));
        matched.into_iter().take(3).cloned().collect()
    })
}

fn parse_body_object(req: &HttpRequest) -> Result<serde_json::Map<String, Value>, ApiError> {
    serde_json::from_slice::<Value>(&req.body)
        .ok()
        .and_then(|v| v.as_object().cloned())
        .ok_or_else(|| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))
}

fn reward_fortune_use(state: &CoreState, ctx: &RequestContext, mode: &str) {
    // 기존 Nest와 같이 포인트 원장이 일시 중단되어도 정상 운세 결과는 반환한다.
    let _ = super::membership_wallet::grant_fortune_use(state, ctx, mode, unix_timestamp_ms());
}

fn handle_used(req: &HttpRequest) -> Result<(HttpResponse, String), ApiError> {
    let obj = parse_body_object(req)?;
    let mode = obj.get("mode").and_then(Value::as_str).unwrap_or("");
    if !matches!(mode, "today" | "saju" | "compatibility" | "zodiac") {
        return Err(ApiError::bad_request("지원하지 않는 운세 모드예요."));
    }
    Ok((no_store_json(&crate::http_types::json_ok()), mode.to_owned()))
}

fn handle_tarot(state: &CoreState, req: &HttpRequest, now_ms: u64) -> Result<HttpResponse, ApiError> {
    let obj = parse_body_object(req)?;
    let character_id = obj.get("characterId").and_then(Value::as_str).filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("캐릭터를 선택해 주세요."))?;
    let card_idx = match obj.get("cardIdx") {
        None => 0_u64,
        Some(v) => v.as_u64().filter(|&n| n <= 11).ok_or_else(|| ApiError::bad_request("카드 번호는 0~11 사이 정수여야 해요."))?,
    };
    let spread = match obj.get("spread") {
        None => "one",
        Some(v) => match v.as_str() {
            Some("one") => "one",
            Some("three") => "three",
            _ => return Err(ApiError::bad_request("타로 스프레드 형식을 확인해 주세요.")),
        },
    };
    let character = character_of(character_id);
    let day = format!("{}:{character_id}", fortune_kst_date(now_ms));
    if spread == "three" {
        const POSITIONS: [&str; 3] = ["과거", "현재", "미래"];
        let mut used = BTreeSet::new();
        let mut cards = Vec::with_capacity(3);
        for (i, pos) in POSITIONS.iter().enumerate() {
            let mut card = build_tarot_card(&format!("{day}:tarot3:{card_idx}:{i}"), Some(pos));
            let mut salt = 0_u32;
            while used.contains(&card.id) && salt < 30 {
                salt += 1;
                card = build_tarot_card(&format!("{day}:tarot3:{card_idx}:{i}:{salt}"), Some(pos));
            }
            used.insert(card.id);
            cards.push(card);
        }
        let present = &cards[1];
        let recs = curate_titles(state, genres_for_tarot(present.id));
        let interp = fallback_tarot_spread(&cards, character);
        let panels = parse_panels(&interp, character.id);
        return Ok(no_store_json(&json!({
            "character": character, "card": present, "cards": cards, "spread": "three",
            "interpretation": interp, "panels": panels, "recommendations": recs,
        })));
    }
    let card = build_tarot_card(&format!("{day}:tarot:{card_idx}"), None);
    let mut with_pos = card.clone();
    with_pos.position = Some("오늘");
    let recs = curate_titles(state, genres_for_tarot(card.id));
    let interp = fallback_tarot_one(&card, character);
    let panels = parse_panels(&interp, character.id);
    Ok(no_store_json(&json!({
        "character": character, "card": card, "cards": [with_pos], "spread": "one",
        "interpretation": interp, "panels": panels, "recommendations": recs,
    })))
}

fn handle_prescription(state: &CoreState, req: &HttpRequest) -> Result<HttpResponse, ApiError> {
    let obj = parse_body_object(req)?;
    let character_id = obj.get("characterId").and_then(Value::as_str).filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("캐릭터를 선택해 주세요."))?;
    let query = obj.get("query").and_then(Value::as_str).map(str::trim)
        .ok_or_else(|| ApiError::bad_request("고민을 조금만 더 적어 주세요."))?;
    let chars = query.chars().count();
    if chars < 2 { return Err(ApiError::bad_request("고민을 조금만 더 적어 주세요.")); }
    if chars > 500 { return Err(ApiError::bad_request("내용이 너무 길어요. 500자 이내로 적어 주세요.")); }
    let character = character_of(character_id);
    let recs = curate_titles(state, genres_for_prescription(query));
    let interp = fallback_prescription(query, character);
    let panels = parse_panels(&interp, character.id);
    Ok(no_store_json(&json!({
        "character": character, "query": query, "interpretation": interp,
        "panels": panels, "recommendations": recs,
    })))
}

fn no_store_json(val: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, val);
    res.set_header("Cache-Control", PRIVATE_NO_STORE_CACHE_CONTROL);
    res
}

fn public_fortune_json(val: &Value) -> HttpResponse {
    no_store_json(val)
}

fn strict_query<'a>(req: &'a HttpRequest, keys: &[&'static str]) -> Result<BTreeMap<&'static str, &'a str>, ApiError> {
    let bad = || ApiError::bad_request("요청 쿼리 형식을 확인해 주세요.");
    if req.query.len() != keys.len() { return Err(bad()); }
    let mut out = BTreeMap::new();
    for &k in keys {
        let vals = req.query.get(k).ok_or_else(bad)?;
        if vals.len() != 1 { return Err(bad()); }
        out.insert(k, vals[0].as_str());
    }
    Ok(out)
}

fn handle_capabilities(cfg: &EnrichmentConfig) -> HttpResponse {
    let (kasi, spec, horo) = (cfg.blocked_reason("kasi"), cfg.blocked_reason("kasi-special"), cfg.blocked_reason("free-horoscope"));
    public_fortune_json(&json!({
        "version": 1, "base": "local", "serviceTimeZone": "Asia/Seoul", "paidFallback": false,
        "specialDays": { "available": spec.is_none(), "reason": spec },
        "refreshConfigured": cfg.refresh_enabled && cfg.snapshots_enabled,
        "calendar": { "available": kasi.is_none(), "reason": kasi },
        "horoscope": { "available": horo.is_none(), "reason": horo, "translated": false },
        "tarotDecks": ["major-22", "full-78"],
        "cacheScope": if cfg.snapshots_enabled { "shared-postgres-with-l1" } else { "per-instance" },
        "budgetScope": "distributed-utc-day",
        "maintenance": { "scope": "process-local", "enabled": false, "refreshEnabled": false, "running": false, "nextRunAt": Value::Null, "lastRun": Value::Null },
    }))
}

fn handle_calendar(
    state: &CoreState,
    ledger: &Mutex<FortuneSnapshotLedger>,
    req: &HttpRequest,
    cfg: &EnrichmentConfig,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let params = strict_query(req, &["month"])?;
    let month = params["month"];
    if parse_valid_month(month).is_none() {
        return Err(ApiError::bad_request("올바른 연월을 입력해 주세요."));
    }
    let fb = |reason: &str| public_fortune_json(&json!({
        "kind": "calendar", "month": month, "status": "local-fallback",
        "reason": reason, "source": "local", "checks": [], "policyRevision": KASI_POLICY_REVISION,
    }));
    if let Some(reason) = cfg.blocked_reason("kasi") { return Ok(fb(reason)); }
    let key = calendar_snapshot_key(month, KASI_POLICY_REVISION);
    let snap = SnapshotCtx { state, ledger, cfg };
    match read_cached(snap, &key, now_ms)? {
        CacheLookup::Hit(hit) => return Ok(public_fortune_json(&hit)),
        CacheLookup::Unavailable => return Ok(fb("provider-unavailable")),
        CacheLookup::Miss => {}
    }
    let mut rows: Vec<KasiCalendarRow> = Vec::new();
    for page in 1..=4_u32 {
        if let Err(reason) = consume_slot(state, ledger, "fortune-kasi", cfg.daily_request_limit, now_ms)? {
            return Ok(fb(reason));
        }
        match fetch_kasi_calendar_page(state.outbound.as_ref(), &cfg.kasi_service_key, month, page) {
            Ok((mut pr, total)) => {
                rows.append(&mut pr);
                if rows.len() >= total { break; }
            }
            Err(_) => { record_fail(state, ledger, "fortune-kasi", now_ms)?; return Ok(fb("provider-unavailable")); }
        }
    }
    let Ok(checks) = compare_kasi_calendar(month, &rows) else {
        record_fail(state, ledger, "fortune-kasi", now_ms)?;
        return Ok(fb("provider-unavailable"));
    };
    let exp = now_ms.saturating_add(DAY_MS);
    let payload = json!({
        "kind": "calendar", "month": month, "status": "external", "source": "kasi", "checks": checks,
        "checkedAt": format_iso8601_utc(now_ms), "expiresAt": format_iso8601_utc(exp), "policyRevision": KASI_POLICY_REVISION,
    });
    if !store_ok(snap, "fortune-kasi", key, payload.clone(), now_ms, exp)? { return Ok(fb("provider-unavailable")); }
    Ok(public_fortune_json(&payload))
}

fn handle_special_days(
    state: &CoreState,
    ledger: &Mutex<FortuneSnapshotLedger>,
    req: &HttpRequest,
    cfg: &EnrichmentConfig,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let params = strict_query(req, &["month", "category"])?;
    let (month, category) = (params["month"], params["category"]);
    if parse_valid_month(month).is_none() || !SPECIAL_DAY_CATEGORIES.contains(&category) {
        return Err(ApiError::bad_request("연월과 특일 분류를 확인해 주세요."));
    }
    let fb = |reason: &str| public_fortune_json(&json!({
        "kind": "special-days", "month": month, "category": category, "status": "local-fallback",
        "reason": reason, "source": "local", "items": [], "policyRevision": KASI_SPECIAL_POLICY_REVISION,
    }));
    if let Some(reason) = cfg.blocked_reason("kasi-special") { return Ok(fb(reason)); }
    let key = format!("v2:special-days:{month}:{category}:{KASI_SPECIAL_POLICY_REVISION}");
    let snap = SnapshotCtx { state, ledger, cfg };
    match read_cached(snap, &key, now_ms)? {
        CacheLookup::Hit(hit) => return Ok(public_fortune_json(&hit)),
        CacheLookup::Unavailable => return Ok(fb("provider-unavailable")),
        CacheLookup::Miss => {}
    }
    let (mut items, mut total_opt) = (Vec::new(), None);
    for page in 1..=4_u32 {
        if let Err(reason) = consume_slot(state, ledger, "fortune-kasi", cfg.daily_request_limit, now_ms)? {
            return Ok(fb(reason));
        }
        match fetch_kasi_special_days_page(state.outbound.as_ref(), &cfg.special_days_service_key, month, category, page) {
            Ok((mut pi, total)) => {
                if total_opt.is_some_and(|t| t != total) {
                    record_fail(state, ledger, "fortune-kasi", now_ms)?;
                    return Ok(fb("provider-unavailable"));
                }
                total_opt = Some(total);
                items.append(&mut pi);
                if items.len() >= total { break; }
            }
            Err(_) => { record_fail(state, ledger, "fortune-kasi", now_ms)?; return Ok(fb("provider-unavailable")); }
        }
    }
    if total_opt.is_none_or(|t| items.len() != t) {
        record_fail(state, ledger, "fortune-kasi", now_ms)?;
        return Ok(fb("provider-unavailable"));
    }
    items.sort_by(|a, b| {
        a["date"].as_str().cmp(&b["date"].as_str()).then_with(|| a["sequence"].as_u64().cmp(&b["sequence"].as_u64()))
    });
    let exp = now_ms.saturating_add(DAY_MS);
    let payload = json!({
        "kind": "special-days", "month": month, "category": category, "status": "external", "source": "kasi",
        "items": items, "checkedAt": format_iso8601_utc(now_ms), "expiresAt": format_iso8601_utc(exp),
        "policyRevision": KASI_SPECIAL_POLICY_REVISION,
    });
    if !store_ok(snap, "fortune-kasi", key, payload.clone(), now_ms, exp)? { return Ok(fb("provider-unavailable")); }
    Ok(public_fortune_json(&payload))
}

fn handle_horoscope(
    state: &CoreState,
    ledger: &Mutex<FortuneSnapshotLedger>,
    req: &HttpRequest,
    cfg: &EnrichmentConfig,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let params = strict_query(req, &["sign", "period", "date"])?;
    let (sign, period, date) = (params["sign"], params["period"], params["date"]);
    if !ZODIAC_IDS.contains(&sign) || !matches!(period, "daily" | "weekly" | "monthly") || parse_valid_date(date).is_none() {
        return Err(ApiError::bad_request("1900~2050년의 올바른 날짜와 별자리를 입력해 주세요."));
    }
    let mut local = local_horoscope(sign, period, date)
        .ok_or_else(|| ApiError::bad_request("별자리 운세 조회 형식을 확인해 주세요."))?;
    let fb = |mut base: Value, reason: &str| {
        if let Some(obj) = base.as_object_mut() {
            obj.insert("status".into(), json!("local-fallback"));
            obj.insert("reason".into(), json!(reason));
        }
        public_fortune_json(&base)
    };
    if date != fortune_kst_date(now_ms) { return Ok(fb(local, "historical-request")); }
    if let Some(reason) = cfg.blocked_reason("free-horoscope") { return Ok(fb(local, reason)); }
    let key = format!("v2:horoscope:{sign}:{period}:{date}:{}", cfg.horoscope_policy_revision);
    let snap = SnapshotCtx { state, ledger, cfg };
    match read_cached(snap, &key, now_ms)? {
        CacheLookup::Hit(hit) => return Ok(public_fortune_json(&hit)),
        CacheLookup::Unavailable => return Ok(fb(local, "provider-unavailable")),
        CacheLookup::Miss => {}
    }
    if let Err(reason) = consume_slot(state, ledger, "fortune-free-horoscope", cfg.daily_request_limit, now_ms)? {
        return Ok(fb(local, reason));
    }
    let Ok(text) = fetch_free_horoscope(state.outbound.as_ref(), sign, period, date) else {
        record_fail(state, ledger, "fortune-free-horoscope", now_ms)?;
        return Ok(fb(local, "provider-unavailable"));
    };
    let exp = now_ms.saturating_add(3_600_000).min(kst_next_midnight_ms(now_ms));
    if let Some(obj) = local.as_object_mut() {
        obj.insert("status".into(), json!("external"));
        obj.insert("source".into(), json!("free-horoscope"));
        obj.insert("language".into(), json!("en"));
        obj.insert("text".into(), json!(text));
        obj.insert("sourceDate".into(), json!(date));
        obj.insert("checkedAt".into(), json!(format_iso8601_utc(now_ms)));
        obj.insert("expiresAt".into(), json!(format_iso8601_utc(exp)));
        obj.insert("policyRevision".into(), json!(cfg.horoscope_policy_revision));
    }
    if !store_ok(snap, "fortune-free-horoscope", key, local.clone(), now_ms, exp)? { return Ok(fb(local, "provider-unavailable")); }
    Ok(public_fortune_json(&local))
}

#[derive(Clone, Copy)]
struct SnapshotCtx<'a> { state: &'a CoreState, ledger: &'a Mutex<FortuneSnapshotLedger>, cfg: &'a EnrichmentConfig }
enum CacheLookup { Hit(Value), Miss, Unavailable }

fn pg17_snapshot_pool<'a>(
    state: &'a CoreState,
    cfg: &EnrichmentConfig,
) -> Result<Option<&'a PgRwPool>, ApiError> {
    if !cfg.snapshots_enabled || !state.config.is_pg17_domain_enabled("fortune") {
        return Ok(None);
    }
    state
        .pg_rw
        .as_deref()
        .map(Some)
        .ok_or_else(|| database_unavailable_503("fortune"))
}
fn log_pg_rw_snapshot_error(op: &str, err: &PgRwError) {
    let msg = match err { PgRwError::Unavailable(m) | PgRwError::InvalidConfig(m) => m.as_str(), _ => "snapshot-validation-failed" };
    eprintln!("{}", json!({ "level": "error", "event": "pg17_fortune_snapshot_error", "op": op, "message": crate::pg_tls::redact_pg_error_text(msg, "") }));
}
fn weekday_sunday_zero(y: i64, m: u32, d: u32) -> u8 {
    let y = y - i64::from(m <= 2);
    let (era, yoe) = (y.div_euclid(400), y.rem_euclid(400) as u64);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + u64::from(doy);
    ((era * 146_097 + doe as i64 - 719_468) + 4).rem_euclid(7) as u8
}
pub(super) fn calendar_snapshot_key_for_baseline(month: &str, baseline: &[(String, u8, i32, u8, u8, bool)], policy_revision: &str) -> String {
    format!("v3:calendar:{month}:{}:{policy_revision}", hex_encode(&sha256(&serde_json::to_vec(baseline).unwrap_or_default())))
}
/// NestJS `fortuneCalendarSnapshotKey`와 동일한 6-튜플 `[date, weekday, lunYear, lunMonth, lunDay, intercalation]` SHA-256 키.
fn calendar_snapshot_key(month: &str, policy_revision: &str) -> String {
    let Some((year, m)) = parse_valid_month(month) else {
        return format!("v3:calendar:{month}:{}:{policy_revision}", hex_encode(&sha256(b"[]")));
    };
    let baseline: Vec<(String, u8, i32, u8, u8, bool)> = (1..=days_in_month(year, m))
        .filter_map(|d| {
            let lunar = korean_lunar::solar_to_lunar(year, m, d)?;
            Some((
                format!("{year:04}-{m:02}-{d:02}"),
                weekday_sunday_zero(i64::from(year), m, d),
                lunar.year,
                lunar.month,
                lunar.day,
                lunar.intercalation,
            ))
        })
        .collect();
    calendar_snapshot_key_for_baseline(month, &baseline, policy_revision)
}
fn with_fortune_ephemeral<R>(
    state: &CoreState,
    ledger: &Mutex<FortuneSnapshotLedger>,
    read: bool,
    op: impl FnOnce(&mut FortuneSnapshotLedger) -> R,
) -> Result<R, ApiError> {
    if state.config.runtime_mode == crate::config::CoreRuntimeMode::RustPg17Runtime
        || state.config.is_pg17_domain_enabled("fortune")
    {
        let mut guard = state
            .fortune_runtime
            .lock()
            .map_err(|_| database_unavailable_503("fortune_runtime"))?;
        return Ok(op(&mut guard.0));
    }
    let mut out = None;
    let _ = run_ledger(state, ledger, read, |d| {
        out = Some(op(d));
        Ok(Value::Null)
    })?;
    out.ok_or_else(|| database_unavailable_503(FortuneSnapshotLedger::NAME))
}
fn read_cached(ctx: SnapshotCtx<'_>, key: &str, now_ms: u64) -> Result<CacheLookup, ApiError> {
    let pool = pg17_snapshot_pool(ctx.state, ctx.cfg)?;
    let val = with_fortune_ephemeral(ctx.state, ctx.ledger, true, |d| {
        d.get_cached(key, now_ms).unwrap_or(Value::Null)
    })?;
    if !val.is_null() { return Ok(CacheLookup::Hit(val)); }
    let Some(pool) = pool else { return Ok(CacheLookup::Miss); };
    match pg_fortune_snapshot::get_snapshot(pool, key, &format_iso8601_utc(now_ms)) {
        Ok(None) => Ok(CacheLookup::Miss),
        Ok(Some(mut payload)) => {
            if let (Some(c), Some(e)) = (
                payload.get("checkedAt").and_then(Value::as_str).and_then(parse_iso8601_offset_ms).and_then(|v| u64::try_from(v).ok()),
                payload.get("expiresAt").and_then(Value::as_str).and_then(parse_iso8601_offset_ms).and_then(|v| u64::try_from(v).ok()),
            ) {
                let raw = payload.clone();
                let _ = with_fortune_ephemeral(ctx.state, ctx.ledger, false, |d| {
                    d.put_cached(key.to_string(), raw, c, e, now_ms);
                });
            }
            if let Some(obj) = payload.as_object_mut() {
                if obj.get("status").and_then(Value::as_str) == Some("external") { obj.insert("status".into(), json!("external-cache")); }
            }
            Ok(CacheLookup::Hit(payload))
        }
        Err(err) => { log_pg_rw_snapshot_error("read", &err); Ok(CacheLookup::Unavailable) }
    }
}
fn consume_slot(state: &CoreState, ledger: &Mutex<FortuneSnapshotLedger>, pid: &str, limit: u32, now_ms: u64) -> Result<Result<(), &'static str>, ApiError> {
    let res = with_fortune_ephemeral(state, ledger, false, |d| d.consume_slot(pid, limit, now_ms).err())?;
    Ok(match res { None => Ok(()), Some("budget-exhausted") => Err("budget-exhausted"), _ => Err("provider-unavailable") })
}
fn record_fail(state: &CoreState, ledger: &Mutex<FortuneSnapshotLedger>, pid: &str, now_ms: u64) -> Result<(), ApiError> {
    with_fortune_ephemeral(state, ledger, false, |d| d.record_failure(pid, now_ms))
}
fn store_ok(ctx: SnapshotCtx<'_>, pid: &str, key: String, payload: Value, now_ms: u64, exp: u64) -> Result<bool, ApiError> {
    if let Some(pool) = pg17_snapshot_pool(ctx.state, ctx.cfg)? {
        match pg_fortune_snapshot::put_snapshot(pool, &key, &payload, &format_iso8601_utc(now_ms), &format_iso8601_utc(exp)) {
            Ok(true) => {}
            Ok(false) => {
                with_fortune_ephemeral(ctx.state, ctx.ledger, false, |d| d.record_success(pid))?;
                return Ok(true);
            }
            Err(err) => { log_pg_rw_snapshot_error("write", &err); return Ok(false); }
        }
    }
    with_fortune_ephemeral(ctx.state, ctx.ledger, false, |d| {
        d.record_success(pid);
        d.put_cached(key, payload, now_ms, exp, now_ms);
    })?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog_store::{CatalogTitle, TitleStats};
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::sync::Arc;

    fn req(method: HttpMethod, target: &str, body: &'static [u8]) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest { method, raw_target: target.into(), path, normalized_lower_path, raw_query, query, headers: vec![], body: Bytes::from_static(body) }
    }

    fn json_body(res: &HttpResponse) -> Value {
        let ResponseBody::Bytes(ref b) = res.body else { panic!("bytes"); };
        serde_json::from_slice(b).expect("json")
    }

    #[test]
    fn seeded_rng_parity_and_tarot_curation() {
        let mut rng = data_and_enrichment::SeededRng::from_seed("2025-01-01:ara:zodiac:aries");
        let score = 62 + ((u64::from(rng.next_u32()) * 36) >> 32);
        assert!((62..=97).contains(&score));
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory");
        state.catalog.seed_for_test(vec![CatalogTitle {
            id: "t-1".into(), slug: "t-1".into(), work_type: "webtoon".into(), title: "Sample".into(),
            author: "Author".into(), artist: None, genres: vec!["로맨스".into(), "판타지".into(), "스릴러".into()],
            tags: vec![], synopsis: String::new(), cover: None, cover_image: None, status: "ongoing".into(),
            age_rating: "all".into(), release_year: 2025, update_days: vec![], availability: vec![],
            stats: TitleStats { rating_avg: 9.5, ..Default::default() }, featured: false, adapted_from: None, total_episodes: None,
        }]);
        let r = req(HttpMethod::Post, "/api/fortune/tarot", br#"{"characterId":"ara","cardIdx":2,"spread":"three"}"#);
        let body = json_body(&handle_tarot(&state, &r, 1_785_459_600_000).unwrap());
        assert_eq!(body["spread"], "three");
        assert_eq!(body["cards"].as_array().unwrap().len(), 3);
        assert_eq!(body["recommendations"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn strict_queries_kst_dates_and_zodiac_source_delegation() {
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory");
        let ledger = Mutex::new(FortuneSnapshotLedger::default());
        let env_cfg = EnrichmentConfig::from_env(|_| None);
        let now_ms = 1_789_866_000_000; // 2026-09-20T01:00:00Z -> KST 2026-09-20
        assert_eq!(handle_calendar(&state, &ledger, &req(HttpMethod::Get, "/api/fortune/calendar?month=2024-02&birthDate=1996-02-01", b""), &env_cfg, now_ms).err().expect("err").status, 400);
        assert_eq!(handle_horoscope(&state, &ledger, &req(HttpMethod::Get, "/api/fortune/horoscope?sign=aries&period=daily&date=2026-02-30", b""), &env_cfg, now_ms).err().expect("err").status, 400);
        let hist = handle_horoscope(&state, &ledger, &req(HttpMethod::Get, "/api/fortune/horoscope?sign=aries&period=daily&date=2026-09-19", b""), &env_cfg, now_ms).unwrap();
        assert_eq!(json_body(&hist)["reason"], "historical-request");
        fn cc(res: &HttpResponse) -> Option<&str> { res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("cache-control")).map(|(_, v)| v.as_ref()) }
        assert_eq!(cc(&hist), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
        let ctx = RequestContext { request_id: "r".into(), auth_user: None, auth_source: None };
        let chars = handle(&state, &ledger, &req(HttpMethod::Get, "/api/fortune/characters", b""), &ctx).unwrap().unwrap();
        assert_eq!(cc(&chars), Some(PUBLIC_FORTUNE_CACHE_CONTROL));
        let caps = handle(&state, &ledger, &req(HttpMethod::Get, "/api/fortune/capabilities", b""), &ctx).unwrap().unwrap();
        assert_eq!(cc(&caps), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
        let used = handle(&state, &ledger, &req(HttpMethod::Post, "/api/fortune/used", br#"{"mode":"today"}"#), &ctx).unwrap().unwrap();
        assert_eq!(cc(&used), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
        let zod = handle(&state, &ledger, &req(HttpMethod::Post, "/api/fortune/source/zodiac", br#"{"sign":"aries"}"#), &ctx).unwrap().unwrap();
        assert_eq!(zod.status, 201);
        assert_eq!(cc(&zod), Some(PRIVATE_NO_STORE_CACHE_CONTROL));
    }

    #[test]
    fn calendar_snapshot_key_uses_v3_sha256_baseline_and_keeps_pg17_gated() {
        let tuple = vec![("2024-09-01".to_string(), 0_u8, 2024_i32, 7_u8, 29_u8, false)];
        let expected_digest = "9f239b603f7a5278ed65da7062d0a1e369afa3d3e635a3972a11fd9e3b960d43";
        assert_eq!(calendar_snapshot_key_for_baseline("2024-09", &tuple, KASI_POLICY_REVISION), format!("v3:calendar:2024-09:{expected_digest}:{KASI_POLICY_REVISION}"));
        let key = calendar_snapshot_key("2024-09", KASI_POLICY_REVISION);
        let suffix = format!(":{KASI_POLICY_REVISION}");
        let digest = key.strip_prefix("v3:calendar:2024-09:").and_then(|s| s.strip_suffix(&suffix)).expect("v3 key");
        assert!(digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
        assert_eq!(key, calendar_snapshot_key("2024-09", KASI_POLICY_REVISION));
        assert_ne!(key, calendar_snapshot_key("2024-02", KASI_POLICY_REVISION));
        assert_eq!((weekday_sunday_zero(2024, 9, 1), weekday_sunday_zero(2026, 9, 20), days_in_month(2024, 2)), (0, 0, 29));
        assert!(crate::pg_rw::is_pg17_direct_ready("fortune"));
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory");
        let cfg = EnrichmentConfig::from_env(|k| (k == "FORTUNE_SHARED_SNAPSHOTS_ENABLED").then(|| "true".into()));
        assert!(pg17_snapshot_pool(&state, &cfg).unwrap().is_none());
        let mut pg_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        pg_cfg.rust_pg17_domains.insert("fortune".into());
        let pg_state = CoreState::with_storage(pg_cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        assert!(pg_state.config.is_pg17_domain_enabled("fortune"));
        assert!(pg_state.pg_rw.is_none());
        let err = pg17_snapshot_pool(&pg_state, &cfg).unwrap_err();
        assert_eq!(err.status, 503);
        assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(err.body["capability"], "fortune");
        let ledger = Mutex::new(FortuneSnapshotLedger::default());
        ledger.lock().unwrap().put_cached(
            "v2:horoscope:aries:daily:2026-09-20:rev".into(),
            json!({ "status": "external" }),
            1_000,
            2_000,
            1_000,
        );
        let snap_ctx = SnapshotCtx { state: &pg_state, ledger: &ledger, cfg: &cfg };
        assert_eq!(read_cached(snap_ctx, "v2:horoscope:aries:daily:2026-09-20:rev", 1_500).err().expect("503").status, 503);
        assert_eq!(store_ok(snap_ctx, "fortune-free-horoscope", "k".into(), json!({}), 1_500, 2_500).expect_err("503").status, 503);
        let disabled_cfg = EnrichmentConfig::from_env(|_| None);
        assert!(pg17_snapshot_pool(&pg_state, &disabled_cfg).unwrap().is_none());
    }

    #[test]
    fn ephemeral_throttle_and_l1_cache_bypass_journal_in_pg17_runtime_and_keep_standalone_wal() {
        use crate::routes::domain_store::DomainStore;
        use crate::rust_db_adapter::RustDbStorage;

        // 1) rust-pg17-runtime: never mutates journal/WAL or FortuneSnapshotLedger.
        let pg_db = Arc::new(RustDbStorage::open_in_memory().unwrap());
        let mut pg_state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            pg_db.clone(),
            pg_db.backend_label(),
        );
        pg_state.config.runtime_mode = crate::config::CoreRuntimeMode::RustPg17Runtime;
        let ledger = Mutex::new(FortuneSnapshotLedger::default());
        let cfg = EnrichmentConfig::from_env(|_| None);
        let snap = SnapshotCtx { state: &pg_state, ledger: &ledger, cfg: &cfg };

        assert!(consume_slot(&pg_state, &ledger, "fortune-kasi", 2, 10_000).unwrap().is_ok());
        record_fail(&pg_state, &ledger, "fortune-kasi", 10_000).unwrap();
        assert!(store_ok(snap, "fortune-kasi", "k1".into(), json!({ "status": "external" }), 10_000, 20_000).unwrap());
        assert!(matches!(read_cached(snap, "k1", 11_000).unwrap(), CacheLookup::Hit(_)));
        assert!(pg_db.load(FortuneSnapshotLedger::NAME).unwrap().is_none());
        assert!(ledger.lock().unwrap().snapshots.is_empty());
        assert!(pg_state.fortune_runtime.lock().unwrap().0.snapshots.contains_key("k1"));

        // 2) rust-standalone: preserves journal/WAL persistence.
        let wal_db = Arc::new(RustDbStorage::open_in_memory().unwrap());
        let wal_state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            wal_db.clone(),
            wal_db.backend_label(),
        );
        let wal_ledger = Mutex::new(FortuneSnapshotLedger::default());
        let wal_snap = SnapshotCtx { state: &wal_state, ledger: &wal_ledger, cfg: &cfg };
        assert!(store_ok(wal_snap, "fortune-kasi", "k-wal".into(), json!({ "status": "external" }), 10_000, 20_000).unwrap());
        assert!(wal_db.load(FortuneSnapshotLedger::NAME).unwrap().is_some());
        assert!(wal_ledger.lock().unwrap().snapshots.contains_key("k-wal"));
    }
}
