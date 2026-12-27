//! `public.traffic_*` PostgreSQL 17 직접 쓰기 및 정규화·검증 로직 (NestJS `traffic-analytics` 패리티, 자동 DDL 금지).

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use serde_json::Value;
use url::Url;

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const TRAFFIC_MAX_ENGAGED_SECONDS: i32 = 12 * 60 * 60;
pub const TRAFFIC_MAX_LOAD_TIME_MS: i32 = 120_000;
const MAX_PATH_LENGTH: usize = 320;
const MAX_REFERRER_LENGTH: usize = 256;
const MAX_CAMPAIGN_TOKEN_LENGTH: usize = 96;
const MAX_VITAL_MS: i32 = 600_000;
const MAX_CLS: f64 = 100.0;
const RATE_WINDOW_MS: u64 = 60_000;
const MAX_PAGE_VIEWS_PER_SESSION_WINDOW: u32 = 120;
const MAX_HEARTBEATS_PER_SESSION_WINDOW: u32 = 4;
const MAX_SHARES_PER_SESSION_WINDOW: u32 = 60;
const MAX_WEB_VITALS_PER_SESSION_WINDOW: u32 = 120;
const MAX_RATE_LIMIT_ENTRIES: usize = 10_000;
const MAX_GLOBAL_EVENTS_PER_WINDOW: u32 = 5_000;

pub const TRAFFIC_SHARE_CHANNELS: [&str; 10] = [
    "native", "kakao", "naver", "line", "x", "facebook", "telegram", "email", "copy", "qr",
];
pub const TRAFFIC_SHARE_OUTCOMES: [&str; 5] =
    ["opened", "completed", "success", "cancelled", "failed"];
const SCREEN_CLASSES: [&str; 5] = ["small", "medium", "desktop", "large", "unknown"];
const BOT_TOKENS: [&str; 11] = [
    "bot", "crawler", "spider", "slurp", "headlesschrome", "lighthouse", "pagespeed",
    "facebookexternalhit", "twitterbot", "bingpreview", "preview",
];
const SEARCH_DOMAINS: [&str; 4] = ["bing.com", "search.naver.com", "daum.net", "duckduckgo.com"];
const SOCIAL_DOMAINS: [&str; 11] = [
    "instagram.com", "facebook.com", "twitter.com", "x.com", "youtube.com", "tiktok.com",
    "t.co", "x.co", "youtu.be", "threads.net", "linkedin.com",
];

// Step 1: upsert session row (page_views stays 0 until CTE inserts a new event).
const PERSIST_PAGE_VIEW_SESSION_SQL: &str = r#"INSERT INTO public.traffic_session (
  session_hash, visitor_hash, first_seen_at, last_seen_at, entry_path, last_path,
  referrer_host, source, medium, campaign, country_code, device_type, browser, os,
  screen_class, page_views, engaged_seconds, is_bot, updated_at
) VALUES ($1, $2, $3::text::timestamptz, $4::text::timestamptz, $5, $6, $7::text, $8, $9, $10::text, $11::text, $12, $13, $14, $15, 0, $16::integer, $17::boolean, $4::text::timestamptz)
ON CONFLICT (session_hash) DO UPDATE SET
  entry_path = CASE WHEN public.traffic_session.page_views = 0 THEN EXCLUDED.entry_path ELSE public.traffic_session.entry_path END,
  referrer_host = CASE WHEN public.traffic_session.page_views = 0 THEN EXCLUDED.referrer_host ELSE public.traffic_session.referrer_host END,
  source = CASE WHEN public.traffic_session.page_views = 0 THEN EXCLUDED.source ELSE public.traffic_session.source END,
  medium = CASE WHEN public.traffic_session.page_views = 0 THEN EXCLUDED.medium ELSE public.traffic_session.medium END,
  campaign = CASE WHEN public.traffic_session.page_views = 0 THEN EXCLUDED.campaign ELSE public.traffic_session.campaign END,
  last_seen_at = GREATEST(public.traffic_session.last_seen_at, EXCLUDED.last_seen_at),
  last_path = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN EXCLUDED.last_path ELSE public.traffic_session.last_path END,
  country_code = COALESCE(public.traffic_session.country_code, EXCLUDED.country_code),
  device_type = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN EXCLUDED.device_type ELSE public.traffic_session.device_type END,
  browser = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN EXCLUDED.browser ELSE public.traffic_session.browser END,
  os = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN EXCLUDED.os ELSE public.traffic_session.os END,
  screen_class = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN COALESCE(NULLIF(EXCLUDED.screen_class, 'unknown'), public.traffic_session.screen_class) ELSE public.traffic_session.screen_class END,
  engaged_seconds = GREATEST(public.traffic_session.engaged_seconds, EXCLUDED.engaged_seconds),
  updated_at = GREATEST(public.traffic_session.updated_at, EXCLUDED.updated_at)
WHERE public.traffic_session.visitor_hash = EXCLUDED.visitor_hash"#;

// Step 2: separate command because PostgreSQL forbids updating the same row twice in one CTE.
const PERSIST_PAGE_VIEW_EVENT_SQL: &str = r#"WITH admitted_session AS (
  SELECT session_hash, visitor_hash FROM public.traffic_session WHERE session_hash = $4 AND visitor_hash = $3
), inserted_event AS (
  INSERT INTO public.traffic_page_view (
    id, occurred_at, visitor_hash, session_hash, path, title, referrer_host, source,
    medium, campaign, country_code, device_type, browser, os, screen_class, load_time_ms, is_bot
  )
  SELECT $1, $2::text::timestamptz, $3, $4, $5, $6::text, $7::text, $8, $9, $10::text, $11::text, $12, $13, $14, $15, $16::integer, $17::boolean
  FROM admitted_session ON CONFLICT (id) DO NOTHING RETURNING session_hash, visitor_hash
)
UPDATE public.traffic_session AS target SET page_views = target.page_views + 1
FROM inserted_event WHERE target.session_hash = inserted_event.session_hash AND target.visitor_hash = inserted_event.visitor_hash"#;

const PERSIST_HEARTBEAT_SQL: &str = r#"INSERT INTO public.traffic_session (
  session_hash, visitor_hash, first_seen_at, last_seen_at, entry_path, last_path,
  referrer_host, source, medium, campaign, country_code, device_type, browser, os,
  screen_class, page_views, engaged_seconds, is_bot, updated_at
) VALUES ($1, $2, $3::text::timestamptz, $4::text::timestamptz, $5, $6, $7::text, $8, $9, $10::text, $11::text, $12, $13, $14, $15, $16::integer, $17::integer, $18::boolean, $4::text::timestamptz)
ON CONFLICT (session_hash) DO UPDATE SET
  last_seen_at = GREATEST(public.traffic_session.last_seen_at, EXCLUDED.last_seen_at),
  last_path = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN EXCLUDED.last_path ELSE public.traffic_session.last_path END,
  country_code = COALESCE(public.traffic_session.country_code, EXCLUDED.country_code),
  device_type = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN EXCLUDED.device_type ELSE public.traffic_session.device_type END,
  browser = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN EXCLUDED.browser ELSE public.traffic_session.browser END,
  os = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN EXCLUDED.os ELSE public.traffic_session.os END,
  screen_class = CASE WHEN EXCLUDED.last_seen_at >= public.traffic_session.last_seen_at THEN COALESCE(NULLIF(EXCLUDED.screen_class, 'unknown'), public.traffic_session.screen_class) ELSE public.traffic_session.screen_class END,
  engaged_seconds = GREATEST(public.traffic_session.engaged_seconds, EXCLUDED.engaged_seconds),
  updated_at = GREATEST(public.traffic_session.updated_at, EXCLUDED.updated_at)
WHERE public.traffic_session.visitor_hash = EXCLUDED.visitor_hash"#;

const PERSIST_SHARE_EVENT_SQL: &str = r#"INSERT INTO public.traffic_share_event (
  id, occurred_at, visitor_hash, session_hash, path, channel, outcome, country_code, device_type, browser, os
) VALUES ($1, $2::text::timestamptz, $3, $4, $5, $6, $7, $8::text, $9, $10, $11) ON CONFLICT (id) DO NOTHING"#;

const PERSIST_WEB_VITALS_SQL: &str = r#"INSERT INTO public.traffic_web_vital (
  id, occurred_at, visitor_hash, session_hash, path, lcp_ms, cls, inp_ms, country_code, device_type, browser, os
) VALUES ($1::text::uuid, $2::text::timestamptz, $3, $4, $5, $6::integer, $7::text::numeric(8,4), $8::integer, $9::text, $10, $11, $12) ON CONFLICT (id) DO NOTHING"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrafficEventKind { PageView, Heartbeat, ShareEvent, WebVitals }

impl TrafficEventKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::PageView => "page-view",
            Self::Heartbeat => "heartbeat",
            Self::ShareEvent => "share-event",
            Self::WebVitals => "web-vitals",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TrafficDeviceContext { pub browser: &'static str, pub os: &'static str, pub device_type: &'static str, pub is_bot: bool }

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrafficSourceAttribution { pub source: String, pub medium: String, pub campaign: Option<String> }

#[derive(Debug, Clone, PartialEq)]
pub struct WebVitalsMetrics { pub lcp_ms: Option<i32>, pub cls: Option<f64>, pub inp_ms: Option<i32> }

#[derive(Debug, Clone)]
pub struct TrafficClientMeta {
    pub visitor_hash: String,
    pub session_hash: String,
    pub path: String,
    pub country_code: Option<String>,
    pub device_type: &'static str,
    pub browser: &'static str,
    pub os: &'static str,
}

#[derive(Debug, Clone)]
pub struct PageViewPersistInput {
    pub meta: TrafficClientMeta,
    pub referrer_host: Option<String>,
    pub source: String,
    pub medium: String,
    pub campaign: Option<String>,
    pub screen_class: &'static str,
    pub load_time_ms: Option<i32>,
}

#[derive(Debug, Clone)]
pub struct HeartbeatPersistInput { pub meta: TrafficClientMeta, pub engaged_seconds: i32 }

#[derive(Debug, Clone)]
pub struct ShareEventPersistInput { pub meta: TrafficClientMeta, pub channel: &'static str, pub outcome: &'static str }

#[derive(Debug, Clone)]
pub struct WebVitalsPersistInput { pub meta: TrafficClientMeta, pub metrics: WebVitalsMetrics }

#[derive(Default)]
struct RateLimitEntry { window_started_at: u64, page_views: u32, heartbeats: u32, shares: u32, web_vitals: u32 }
#[derive(Default)]
struct RateLimitInner { global_window_started_at: Option<u64>, global_events: u32, entries: HashMap<String, RateLimitEntry> }
#[derive(Default)]
pub struct TrafficRateLimiter(Mutex<RateLimitInner>);

impl TrafficRateLimiter {
    pub fn check(&self, session_hash: &str, kind: TrafficEventKind, now_ms: u64) -> Result<(), PgRwError> {
        let mut inner = self.0.lock().map_err(|_| PgRwError::RateLimited("트래픽 수집 요청이 너무 많아요.".into()))?;
        if inner.global_window_started_at.is_none_or(|s| now_ms.saturating_sub(s) >= RATE_WINDOW_MS) {
            inner.global_window_started_at = Some(now_ms);
            inner.global_events = 0;
        }
        inner.global_events = inner.global_events.saturating_add(1);
        if inner.global_events > MAX_GLOBAL_EVENTS_PER_WINDOW {
            return Err(PgRwError::RateLimited("트래픽 수집 요청이 너무 많아요.".into()));
        }
        if !inner.entries.contains_key(session_hash) && inner.entries.len() >= MAX_RATE_LIMIT_ENTRIES {
            inner.entries.retain(|_, e| now_ms.saturating_sub(e.window_started_at) < RATE_WINDOW_MS);
            if inner.entries.len() >= MAX_RATE_LIMIT_ENTRIES {
                return Err(PgRwError::RateLimited("트래픽 수집 요청이 너무 많아요.".into()));
            }
        }
        let entry = inner.entries.entry(session_hash.to_string()).or_insert_with(|| RateLimitEntry { window_started_at: now_ms, ..Default::default() });
        if now_ms.saturating_sub(entry.window_started_at) >= RATE_WINDOW_MS {
            *entry = RateLimitEntry { window_started_at: now_ms, ..Default::default() };
        }
        let (counter, limit, msg) = match kind {
            TrafficEventKind::PageView => (&mut entry.page_views, MAX_PAGE_VIEWS_PER_SESSION_WINDOW, "트래픽 수집 요청이 너무 많아요."),
            TrafficEventKind::Heartbeat => (&mut entry.heartbeats, MAX_HEARTBEATS_PER_SESSION_WINDOW, "트래픽 수집 요청이 너무 많아요."),
            TrafficEventKind::ShareEvent => (&mut entry.shares, MAX_SHARES_PER_SESSION_WINDOW, "공유 분석 요청이 너무 많아요."),
            TrafficEventKind::WebVitals => (&mut entry.web_vitals, MAX_WEB_VITALS_PER_SESSION_WINDOW, "성능 측정 요청이 너무 많아요."),
        };
        *counter = counter.saturating_add(1);
        if *counter > limit {
            return Err(PgRwError::RateLimited(msg.into()));
        }
        Ok(())
    }
}

pub fn enforce_rate_limit(session_hash: &str, kind: TrafficEventKind) -> Result<(), PgRwError> {
    static LIMITER: OnceLock<TrafficRateLimiter> = OnceLock::new();
    LIMITER.get_or_init(TrafficRateLimiter::default).check(session_hash, kind, unix_timestamp_ms())
}

fn json_to_js_number(val: &Value) -> Option<f64> {
    let parsed = match val {
        Value::Number(n) => n.as_f64()?,
        Value::String(s) if s.trim().is_empty() => 0.0,
        Value::String(s) => s.trim().parse::<f64>().ok()?,
        Value::Bool(b) => if *b { 1.0 } else { 0.0 },
        Value::Null => 0.0,
        Value::Array(_) | Value::Object(_) => return None,
    };
    parsed.is_finite().then_some(parsed)
}

pub fn bounded_traffic_integer(value: Option<&Value>, fallback: i32, min: i32, max: i32) -> i32 {
    value
        .and_then(json_to_js_number)
        .map(|n| n.round().clamp(min as f64, max as f64) as i32)
        .unwrap_or(fallback)
}

pub fn normalize_traffic_campaign_token(value: Option<&Value>) -> Option<String> {
    let raw_trimmed = value.and_then(Value::as_str)?.trim();
    if raw_trimmed.is_empty() {
        return None;
    }
    let raw: String = raw_trimmed.chars().take(MAX_CAMPAIGN_TOKEN_LENGTH).collect();
    if raw.contains(['@', '?', '&', '=', '#']) || raw.to_ascii_lowercase().contains("%40") {
        return None;
    }
    let mut digit_run = 0_usize;
    for b in raw.bytes() {
        digit_run = if b.is_ascii_digit() { digit_run + 1 } else { 0 };
        if digit_run >= 7 {
            return None;
        }
    }
    let mut out = String::with_capacity(raw.len());
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '~' | ':' | '-') {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }
    let normalized = out.trim_matches('-');
    (!normalized.is_empty()).then(|| normalized.to_string())
}

pub fn normalize_traffic_screen_class(value: Option<&Value>) -> &'static str {
    let Some(raw) = value.and_then(Value::as_str) else { return "unknown"; };
    let lower = raw.trim().to_ascii_lowercase();
    SCREEN_CLASSES.iter().copied().find(|&c| c == lower).unwrap_or("unknown")
}

pub fn require_traffic_identifier(value: Option<&Value>, label: &str) -> Result<String, PgRwError> {
    let raw = value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| (16..=128).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
        .ok_or_else(|| PgRwError::BadRequest(format!("{label}가 올바르지 않아요.")))?;
    Ok(raw.to_string())
}

pub fn require_traffic_share_channel(value: Option<&Value>) -> Result<&'static str, PgRwError> {
    let raw = value.and_then(Value::as_str).unwrap_or("");
    TRAFFIC_SHARE_CHANNELS.iter().copied().find(|&ch| ch == raw)
        .ok_or_else(|| PgRwError::BadRequest("공유 채널이 올바르지 않아요.".into()))
}

pub fn require_traffic_share_outcome(value: Option<&Value>) -> Result<&'static str, PgRwError> {
    let raw = value.and_then(Value::as_str).unwrap_or("");
    TRAFFIC_SHARE_OUTCOMES.iter().copied().find(|&o| o == raw)
        .ok_or_else(|| PgRwError::BadRequest("공유 결과가 올바르지 않아요.".into()))
}

pub fn to_stored_traffic_share_outcome(outcome: &'static str) -> &'static str {
    if outcome == "success" { "completed" } else { outcome }
}

pub fn normalize_traffic_path(value: Option<&Value>) -> Result<String, PgRwError> {
    let raw = value.and_then(Value::as_str)
        .ok_or_else(|| PgRwError::BadRequest("페이지 경로가 필요해요.".into()))?;
    let parsed = Url::parse("https://traffic.invalid")
        .and_then(|base| base.join(raw))
        .map_err(|_| PgRwError::BadRequest("페이지 경로가 올바르지 않아요.".into()))?;
    let mut collapsed = String::with_capacity(parsed.path().len());
    let mut prev_slash = false;
    for ch in parsed.path().chars() {
        if ch != '/' || !prev_slash {
            collapsed.push(ch);
        }
        prev_slash = ch == '/';
    }
    let normalized: String = collapsed.chars().take(MAX_PATH_LENGTH).collect();
    if !normalized.starts_with('/') || normalized == "/api" || normalized.starts_with("/api/") {
        return Err(PgRwError::BadRequest("수집할 수 없는 페이지 경로예요.".into()));
    }
    if normalized == "/studio" || normalized.starts_with("/studio/") {
        return Ok("/studio/*".into());
    }
    if normalized.strip_prefix("/u/").is_some_and(|r| !r.is_empty() && !r.contains('/')) {
        return Ok("/u/:userId".into());
    }
    if normalized.strip_prefix("/create/series/").is_some_and(|r| !r.is_empty() && !r.contains('/')) {
        return Ok("/create/series/:id".into());
    }
    if normalized != "/create/challenges"
        && normalized.strip_prefix("/create/").is_some_and(|r| !r.is_empty() && !r.contains('/'))
    {
        return Ok("/create/:id".into());
    }
    Ok(if normalized.is_empty() { "/".into() } else { normalized })
}

pub fn normalize_traffic_share_path(body: &Value) -> Result<String, PgRwError> {
    let raw_primary = body.get("path").filter(|v| !v.is_null()).or_else(|| body.get("sourcePath"));
    let path = normalize_traffic_path(raw_primary)?;
    if body.get("path").is_some() && body.get("sourcePath").is_some() && path != normalize_traffic_path(body.get("sourcePath"))? {
        return Err(PgRwError::BadRequest("공유 페이지 경로가 서로 달라요.".into()));
    }
    Ok(path)
}

pub fn is_excluded_traffic_path(path: &str) -> bool {
    path == "/admin" || path.starts_with("/admin/") || path == "/auth/callback" || path.starts_with("/auth/callback/")
}

pub fn is_public_web_vitals_path(normalized_path: &str) -> bool {
    matches!(normalized_path, "/" | "/discover")
}

fn normalize_host(value: Option<&str>) -> Option<String> {
    let lower = value?.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    let stripped = match lower.rsplit_once(':') {
        Some((prefix, port)) if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) => prefix,
        _ => lower.as_str(),
    };
    (!stripped.is_empty()).then(|| stripped.to_string())
}

pub fn normalize_traffic_referrer_host(
    payload_referrer: Option<&Value>,
    header_referer: Option<&str>,
    request_host: Option<&str>,
) -> Option<String> {
    let candidate = payload_referrer.and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
        .or_else(|| header_referer.map(str::trim).filter(|s| !s.is_empty()))?;
    let hostname = Url::parse(candidate).ok()?.host_str()?.to_ascii_lowercase();
    if hostname.is_empty() || hostname.len() > MAX_REFERRER_LENGTH || normalize_host(request_host).as_deref() == Some(hostname.as_str()) {
        return None;
    }
    Some(hostname)
}

pub fn normalize_traffic_country_code(value: Option<&str>) -> Option<String> {
    let normalized = value?.trim().to_ascii_uppercase();
    (normalized.len() == 2 && normalized.bytes().all(|b| b.is_ascii_uppercase())).then_some(normalized)
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn contains_ascii_word(haystack: &[u8], needle: &[u8]) -> bool {
    let mut start = 0;
    while start + needle.len() <= haystack.len() {
        let Some(rel) = haystack[start..].windows(needle.len()).position(|w| w == needle) else { return false; };
        let pos = start + rel;
        let left_ok = pos == 0 || !is_word_byte(haystack[pos - 1]);
        let right_ok = pos + needle.len() == haystack.len() || !is_word_byte(haystack[pos + needle.len()]);
        if left_ok && right_ok {
            return true;
        }
        start = pos + 1;
    }
    false
}

pub fn classify_traffic_device(user_agent: Option<&str>) -> TrafficDeviceContext {
    let lower = user_agent.unwrap_or("").to_ascii_lowercase();
    let is_bot = BOT_TOKENS.iter().any(|t| contains_ascii_word(lower.as_bytes(), t.as_bytes()));
    let is_tablet = ["ipad", "tablet", "kindle", "silk", "playbook"].iter().any(|t| lower.contains(t));
    let is_mobile = !is_tablet && (
        ["mobi", "iphone", "ipod", "windows phone"].iter().any(|t| lower.contains(t))
            || lower.split(['\n', '\r']).any(|line| line.find("android").is_some_and(|i| line[i + 7..].contains("mobile")))
    );
    let browser = if lower.contains("edg/") { "Edge" }
        else if lower.contains("opr/") || lower.contains("opera") { "Opera" }
        else if lower.contains("samsungbrowser/") { "Samsung Internet" }
        else if lower.contains("firefox/") || lower.contains("fxios/") { "Firefox" }
        else if lower.contains("crios/") || lower.contains("chrome/") { "Chrome" }
        else if lower.contains("safari/") { "Safari" }
        else { "Other" };
    let os = if lower.contains("iphone") || lower.contains("ipad") || lower.contains("ipod") { "iOS" }
        else if lower.contains("android") { "Android" }
        else if lower.contains("windows") { "Windows" }
        else if lower.contains("mac os x") || lower.contains("macintosh") { "macOS" }
        else if lower.contains("linux") { "Linux" }
        else { "Other" };
    TrafficDeviceContext {
        browser,
        os,
        device_type: if is_tablet { "tablet" } else if is_mobile { "mobile" } else { "desktop" },
        is_bot,
    }
}

fn host_matches_domain(host: &str, domain: &str) -> bool {
    host == domain || host.strip_suffix(domain).is_some_and(|p| p.ends_with('.'))
}

pub fn classify_traffic_source(
    utm_source: Option<String>,
    utm_medium: Option<String>,
    utm_campaign: Option<String>,
    referrer_host: Option<&str>,
) -> TrafficSourceAttribution {
    if let Some(src) = utm_source {
        return TrafficSourceAttribution {
            source: src.to_ascii_lowercase(),
            medium: utm_medium.map(|m| m.to_ascii_lowercase()).unwrap_or_else(|| "campaign".into()),
            campaign: utm_campaign,
        };
    }
    let Some(host) = referrer_host else {
        return TrafficSourceAttribution { source: "direct".into(), medium: "none".into(), campaign: None };
    };
    let lower = host.to_ascii_lowercase();
    let is_search = lower.contains("google.") || lower.contains("yahoo.") || SEARCH_DOMAINS.iter().any(|&d| host_matches_domain(&lower, d));
    let medium = if is_search {
        "organic"
    } else if SOCIAL_DOMAINS.iter().any(|&d| host_matches_domain(&lower, d)) {
        "social"
    } else {
        "referral"
    };
    TrafficSourceAttribution { source: host.to_string(), medium: medium.into(), campaign: None }
}

fn bounded_vital_ms(value: Option<&Value>) -> Option<i32> {
    let parsed = value.filter(|v| !v.is_null()).and_then(json_to_js_number).filter(|&n| n >= 0.0)?;
    Some(parsed.round().min(MAX_VITAL_MS as f64) as i32)
}

fn bounded_cls(value: Option<&Value>) -> Option<f64> {
    let parsed = value.filter(|v| !v.is_null()).and_then(json_to_js_number).filter(|&n| n >= 0.0)?;
    if parsed >= MAX_CLS { return Some(MAX_CLS); }
    Some(((parsed * 10_000.0).round() / 10_000.0).clamp(0.0, MAX_CLS))
}

pub fn normalize_web_vitals_metrics(body: &Value) -> Result<WebVitalsMetrics, PgRwError> {
    let metrics = WebVitalsMetrics {
        lcp_ms: bounded_vital_ms(body.get("lcpMs")),
        cls: bounded_cls(body.get("cls")),
        inp_ms: bounded_vital_ms(body.get("inpMs")),
    };
    if metrics.lcp_ms.is_none() && metrics.cls.is_none() && metrics.inp_ms.is_none() {
        return Err(PgRwError::BadRequest("측정된 성능 지표가 없어요.".into()));
    }
    Ok(metrics)
}

pub(crate) fn map_pg_error_code(code: &str, is_web_vitals: bool) -> Option<PgRwError> {
    match code {
        "42P01" => Some(PgRwError::Unavailable(
            if is_web_vitals { "relation_missing:traffic_web_vital" } else { "relation_missing:traffic_analytics" }.into(),
        )),
        "23514" | "22P02" => Some(PgRwError::BadRequest("트래픽 수집 내용을 확인해 주세요.".into())),
        _ => None,
    }
}

fn map_pg_error(err: tokio_postgres::Error, is_web_vitals: bool) -> PgRwError {
    if let Some(mapped) = err.as_db_error().and_then(|db| map_pg_error_code(db.code().code(), is_web_vitals)) {
        return mapped;
    }
    PgRwError::Unavailable(err.to_string())
}

pub fn persist_page_view(pool: &PgRwPool, input: PageViewPersistInput) -> Result<(), PgRwError> {
    let (id, occurred_at) = (random_uuid_v4(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let m = &input.meta;
            let (referrer, campaign, country) = (input.referrer_host.as_deref(), input.campaign.as_deref(), m.country_code.as_deref());
            let (engaged_zero, not_bot, no_title) = (0_i32, false, Option::<&str>::None);
            tx.execute(PERSIST_PAGE_VIEW_SESSION_SQL, &[
                &m.session_hash, &m.visitor_hash, &occurred_at, &occurred_at, &m.path, &m.path,
                &referrer, &input.source, &input.medium, &campaign, &country, &m.device_type, &m.browser,
                &m.os, &input.screen_class, &engaged_zero, &not_bot,
            ]).await.map_err(|e| map_pg_error(e, false))?;
            tx.execute(PERSIST_PAGE_VIEW_EVENT_SQL, &[
                &id, &occurred_at, &m.visitor_hash, &m.session_hash, &m.path, &no_title,
                &referrer, &input.source, &input.medium, &campaign, &country, &m.device_type,
                &m.browser, &m.os, &input.screen_class, &input.load_time_ms, &not_bot,
            ]).await.map_err(|e| map_pg_error(e, false))?;
            Ok(())
        })
    })
}

pub fn persist_heartbeat(pool: &PgRwPool, input: HeartbeatPersistInput) -> Result<(), PgRwError> {
    let occurred_at = format_iso8601_utc(unix_timestamp_ms());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let m = &input.meta;
            let (no_text, country, zero, not_bot) = (Option::<&str>::None, m.country_code.as_deref(), 0_i32, false);
            let (source, medium, screen) = ("direct", "none", "unknown");
            tx.execute(PERSIST_HEARTBEAT_SQL, &[
                &m.session_hash, &m.visitor_hash, &occurred_at, &occurred_at, &m.path, &m.path,
                &no_text, &source, &medium, &no_text, &country, &m.device_type, &m.browser, &m.os,
                &screen, &zero, &input.engaged_seconds, &not_bot,
            ]).await.map_err(|e| map_pg_error(e, false))?;
            Ok(())
        })
    })
}

pub fn persist_share_event(pool: &PgRwPool, input: ShareEventPersistInput) -> Result<(), PgRwError> {
    let (id, occurred_at) = (random_uuid_v4(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let m = &input.meta;
            let country = m.country_code.as_deref();
            tx.execute(PERSIST_SHARE_EVENT_SQL, &[
                &id, &occurred_at, &m.visitor_hash, &m.session_hash, &m.path,
                &input.channel, &input.outcome, &country, &m.device_type, &m.browser, &m.os,
            ]).await.map_err(|e| map_pg_error(e, false))?;
            Ok(())
        })
    })
}

const RETENTION_CLEANUP_INTERVAL_MS: u64 = 6 * 60 * 60 * 1000;
const DEFAULT_RETENTION_DAYS: i64 = 90;
const MIN_RETENTION_DAYS: i64 = 7;
const MAX_RETENTION_DAYS: i64 = 365;
const CLEANUP_LOCK_SQL: &str =
    "SELECT pg_try_advisory_xact_lock(hashtext('toonspectrum:traffic-analytics:retention:v2'))";
const CLEANUP_PAGE_VIEW_SQL: &str =
    "DELETE FROM public.traffic_page_view WHERE occurred_at < $1::text::timestamptz";
const CLEANUP_SESSION_SQL: &str =
    "DELETE FROM public.traffic_session WHERE last_seen_at < $1::text::timestamptz";
const CLEANUP_SHARE_EVENT_SQL: &str =
    "DELETE FROM public.traffic_share_event WHERE occurred_at < $1::text::timestamptz";
const HAS_WEB_VITAL_TABLE_SQL: &str =
    "SELECT to_regclass('public.traffic_web_vital') IS NOT NULL";
const CLEANUP_WEB_VITAL_SQL: &str =
    "DELETE FROM public.traffic_web_vital WHERE occurred_at < $1::text::timestamptz";

static LAST_CLEANUP_MS: AtomicU64 = AtomicU64::new(0);

fn retention_days_from_env() -> i64 {
    std::env::var("TRAFFIC_ANALYTICS_RETENTION_DAYS")
        .ok()
        .and_then(|v| v.trim().parse::<i64>().ok())
        .map(|d| d.clamp(MIN_RETENTION_DAYS, MAX_RETENTION_DAYS))
        .unwrap_or(DEFAULT_RETENTION_DAYS)
}

fn should_run_cleanup(last_ms: &AtomicU64, now_ms: u64) -> bool {
    let prev = last_ms.load(Ordering::Relaxed);
    if prev != 0 && now_ms.saturating_sub(prev) < RETENTION_CLEANUP_INTERVAL_MS {
        return false;
    }
    last_ms
        .compare_exchange(prev, now_ms, Ordering::Relaxed, Ordering::Relaxed)
        .is_ok()
}

pub fn maybe_cleanup_expired(pool: &PgRwPool, now_ms: u64) {
    if !should_run_cleanup(&LAST_CLEANUP_MS, now_ms) {
        return;
    }
    let retention_ms = (retention_days_from_env() as u64).saturating_mul(24 * 60 * 60 * 1000);
    let cutoff = format_iso8601_utc(now_ms.saturating_sub(retention_ms));
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let locked: bool = tx
                .query_one(CLEANUP_LOCK_SQL, &[])
                .await
                .map_err(|e| map_pg_error(e, false))?
                .get(0);
            if !locked {
                return Ok(());
            }
            for sql in [CLEANUP_PAGE_VIEW_SQL, CLEANUP_SESSION_SQL, CLEANUP_SHARE_EVENT_SQL] {
                tx.execute(sql, &[&cutoff])
                    .await
                    .map_err(|e| map_pg_error(e, false))?;
            }
            let has_vital: bool = tx
                .query_one(HAS_WEB_VITAL_TABLE_SQL, &[])
                .await
                .map_err(|e| map_pg_error(e, false))?
                .get(0);
            if has_vital {
                tx.execute(CLEANUP_WEB_VITAL_SQL, &[&cutoff])
                    .await
                    .map_err(|e| map_pg_error(e, true))?;
            }
            Ok(())
        })
    });
    if let Err(err) = res {
        let redacted = crate::pg_tls::redact_pg_error_text(&err.to_string(), "");
        eprintln!(
            "{}",
            serde_json::json!({
                "level": "warn",
                "event": "pg17_traffic_analytics_retention_cleanup_failed",
                "message": redacted,
            })
        );
    }
}

pub fn persist_web_vitals(pool: &PgRwPool, input: WebVitalsPersistInput) -> Result<(), PgRwError> {
    let (id, occurred_at) = (random_uuid_v4(), format_iso8601_utc(unix_timestamp_ms()));
    let cls_text = input.metrics.cls.map(|v| format!("{v:.4}"));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let m = &input.meta;
            let (cls_param, country) = (cls_text.as_deref(), m.country_code.as_deref());
            tx.execute(PERSIST_WEB_VITALS_SQL, &[
                &id, &occurred_at, &m.visitor_hash, &m.session_hash, &m.path,
                &input.metrics.lcp_ms, &cls_param, &input.metrics.inp_ms, &country, &m.device_type, &m.browser, &m.os,
            ]).await.map_err(|e| map_pg_error(e, true))?;
            Ok(())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_paths_exclusions_share_conflicts_and_outcomes() {
        assert_eq!(normalize_traffic_path(Some(&json!("https://www.toonstudio.cloud/title//demo?email=secret#ep"))).unwrap(), "/title/demo");
        assert_eq!(normalize_traffic_path(Some(&json!("/studio"))).unwrap(), "/studio/*");
        assert_eq!(normalize_traffic_path(Some(&json!("/studio/projects/p-1"))).unwrap(), "/studio/*");
        assert_eq!(normalize_traffic_path(Some(&json!("/u/user-1"))).unwrap(), "/u/:userId");
        assert_eq!(normalize_traffic_path(Some(&json!("/u/"))).unwrap(), "/u/");
        assert_eq!(normalize_traffic_path(Some(&json!("/create/series/s-1"))).unwrap(), "/create/series/:id");
        assert_eq!(normalize_traffic_path(Some(&json!("/create/work-1"))).unwrap(), "/create/:id");
        assert_eq!(normalize_traffic_path(Some(&json!("/create/challenges"))).unwrap(), "/create/challenges");
        assert_eq!(normalize_traffic_path(Some(&json!("/apiculture"))).unwrap(), "/apiculture");
        assert!(normalize_traffic_path(Some(&json!("/api"))).is_err());
        assert!(normalize_traffic_path(Some(&json!("/api/admin/users"))).is_err());
        assert!(normalize_traffic_path(None).is_err());

        assert!(is_excluded_traffic_path("/admin") && is_excluded_traffic_path("/admin/members"));
        assert!(is_excluded_traffic_path("/auth/callback") && is_excluded_traffic_path("/auth/callback/google"));
        assert!(!is_excluded_traffic_path("/authors") && !is_excluded_traffic_path("/administrator"));
        assert!(is_public_web_vitals_path("/") && is_public_web_vitals_path("/discover") && !is_public_web_vitals_path("/studio/*"));

        assert_eq!(normalize_traffic_share_path(&json!({ "path": "/library?p=1", "sourcePath": "/library#f" })).unwrap(), "/library");
        assert_eq!(normalize_traffic_share_path(&json!({ "sourcePath": "/library?a=1" })).unwrap(), "/library");
        assert!(matches!(normalize_traffic_share_path(&json!({ "path": "/library", "sourcePath": "/other" })), Err(PgRwError::BadRequest(_))));
        assert!(normalize_traffic_share_path(&json!({ "path": "/library", "sourcePath": null })).is_err());
        assert_eq!((to_stored_traffic_share_outcome("success"), to_stored_traffic_share_outcome("opened")), ("completed", "opened"));
    }

    #[test]
    fn validates_campaign_device_bot_referrer_cwv_error_codes_and_rate_limiter() {
        assert_eq!(normalize_traffic_campaign_token(Some(&json!("launch newsletter"))).as_deref(), Some("launch-newsletter"));
        assert_eq!(normalize_traffic_campaign_token(Some(&json!("u@example.com"))), None);
        assert_eq!(normalize_traffic_campaign_token(Some(&json!("u%40example.com"))), None);
        assert_eq!(normalize_traffic_campaign_token(Some(&json!("01012345678"))), None);
        assert_eq!(normalize_traffic_campaign_token(Some(&json!("한글 캠페인"))), None);

        let android = classify_traffic_device(Some("Mozilla/5.0 (Linux; Android 16; SM-S931N) Chrome/140.0 Mobile Safari/537.36"));
        assert_eq!((android.browser, android.os, android.device_type, android.is_bot), ("Chrome", "Android", "mobile", false));
        assert!(classify_traffic_device(Some("Googlebot/2.1 (+https://www.google.com/bot.html)")).is_bot);
        assert!(!classify_traffic_device(Some("CustomAcrobat/1.0")).is_bot);
        assert_eq!(normalize_traffic_referrer_host(Some(&json!("https://www.toonstudio.cloud/a")), None, Some("www.toonstudio.cloud:443")), None);
        assert_eq!(normalize_traffic_referrer_host(Some(&json!("https://search.naver.com/?q=x")), None, Some("www.toonstudio.cloud")).as_deref(), Some("search.naver.com"));
        assert_eq!(classify_traffic_source(None, None, None, Some("search.naver.com")).medium, "organic");
        assert_eq!(classify_traffic_source(None, None, None, Some("x.com")).medium, "social");
        assert_eq!(bounded_traffic_integer(Some(&json!(999_999)), 0, 0, TRAFFIC_MAX_ENGAGED_SECONDS), TRAFFIC_MAX_ENGAGED_SECONDS);
        assert_eq!(bounded_traffic_integer(Some(&json!(0)), 0, 0, TRAFFIC_MAX_LOAD_TIME_MS), 0);

        let cwv = normalize_web_vitals_metrics(&json!({ "lcpMs": 2100.4, "cls": 0.12345, "inpMs": -5 })).unwrap();
        assert_eq!((cwv.lcp_ms, cwv.cls, cwv.inp_ms), (Some(2100), Some(0.1235), None));
        assert_eq!(normalize_web_vitals_metrics(&json!({ "cls": 1e308 })).unwrap().cls, Some(100.0));
        assert!(normalize_web_vitals_metrics(&json!({ "lcpMs": null, "cls": "bad" })).is_err());

        assert_eq!(map_pg_error_code("42P01", true), Some(PgRwError::Unavailable("relation_missing:traffic_web_vital".into())));
        assert!(matches!(map_pg_error_code("23514", false), Some(PgRwError::BadRequest(_))));
        assert_eq!(map_pg_error_code("08006", false), None);

        let limiter = TrafficRateLimiter::default();
        for _ in 0..MAX_HEARTBEATS_PER_SESSION_WINDOW {
            assert!(limiter.check("sess-a", TrafficEventKind::Heartbeat, 10_000).is_ok());
        }
        assert!(matches!(limiter.check("sess-a", TrafficEventKind::Heartbeat, 10_001), Err(PgRwError::RateLimited(_))));
        assert!(limiter.check("sess-a", TrafficEventKind::Heartbeat, 70_001).is_ok());
        let global_limiter = TrafficRateLimiter::default();
        for i in 0..MAX_GLOBAL_EVENTS_PER_WINDOW {
            global_limiter.check(&format!("g:{i}"), TrafficEventKind::Heartbeat, 100_000).unwrap();
        }
        assert!(matches!(global_limiter.check("g:overflow", TrafficEventKind::Heartbeat, 100_000), Err(PgRwError::RateLimited(_))));

        let cap_limiter = TrafficRateLimiter::default();
        {
            let mut inner = cap_limiter.0.lock().unwrap();
            for i in 0..MAX_RATE_LIMIT_ENTRIES {
                inner.entries.insert(format!("s:{i}"), RateLimitEntry { window_started_at: 100_000, heartbeats: 1, ..Default::default() });
            }
        }
        assert!(matches!(cap_limiter.check("s:overflow", TrafficEventKind::Heartbeat, 100_000), Err(PgRwError::RateLimited(_))));
        assert!(cap_limiter.check("s:0", TrafficEventKind::Heartbeat, 100_001).is_ok());
        assert!(cap_limiter.check("s:after", TrafficEventKind::Heartbeat, 161_000).is_ok());

        for sql in [PERSIST_PAGE_VIEW_SESSION_SQL, PERSIST_PAGE_VIEW_EVENT_SQL, PERSIST_HEARTBEAT_SQL, PERSIST_SHARE_EVENT_SQL, PERSIST_WEB_VITALS_SQL, CLEANUP_LOCK_SQL, CLEANUP_PAGE_VIEW_SQL, CLEANUP_SESSION_SQL, CLEANUP_SHARE_EVENT_SQL, CLEANUP_WEB_VITAL_SQL] {
            assert!(!sql.to_ascii_uppercase().contains("CREATE TABLE"));
        }
        let gate = AtomicU64::new(0);
        assert!(should_run_cleanup(&gate, 1_000));
        assert!(!should_run_cleanup(&gate, 1_000 + RETENTION_CLEANUP_INTERVAL_MS - 1));
        assert!(should_run_cleanup(&gate, 1_000 + RETENTION_CLEANUP_INTERVAL_MS));
        assert!(CLEANUP_LOCK_SQL.contains("pg_try_advisory_xact_lock"));
        assert!(HAS_WEB_VITAL_TABLE_SQL.contains("to_regclass('public.traffic_web_vital')"));
        assert!(PERSIST_PAGE_VIEW_EVENT_SQL.contains("WITH admitted_session AS") && PERSIST_PAGE_VIEW_EVENT_SQL.contains("ON CONFLICT (id) DO NOTHING"));
        assert!(PERSIST_WEB_VITALS_SQL.contains("$1::text::uuid") && PERSIST_WEB_VITALS_SQL.contains("$7::text::numeric(8,4)"));
    }
}
