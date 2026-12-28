//! `public.fortune_public_snapshot` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `PostgresFortuneSnapshotRepository` 패리티).
//! 최소 권한 ACL (`scripts/fortune-snapshot-database-contract.mjs`, `0081_fortune_public_snapshot.sql`):
//! `GRANT SELECT, INSERT, DELETE` + `GRANT UPDATE (payload, checked_at, expires_at)` 전용 (`UPDATE(snapshot_key)`·`TRUNCATE`·런타임 DDL 금지).

use std::collections::BTreeSet;

use serde_json::{Map, Value};

use crate::pg_rw::studio_project_library::parse_iso8601_offset_ms;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const MAX_SNAPSHOT_KEY_LEN: usize = 256;
pub const MAX_SNAPSHOT_PAYLOAD_BYTES: usize = 32_768;
pub const MAX_SNAPSHOT_TTL_MS: i64 = 86_400_000;
pub const MAX_HOROSCOPE_TTL_MS: i64 = 3_600_000;
pub const PRUNE_BATCH_LIMIT: usize = 1_000;
const KST_OFFSET_MS: i64 = 9 * 3_600_000;

const ZODIAC_IDS: [&str; 12] = [
    "aries", "taurus", "gemini", "cancer", "leo", "virgo",
    "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces",
];
const SPECIAL_DAY_CATEGORIES: [&str; 5] = [
    "holidays", "national-days", "anniversaries", "solar-terms", "seasonal-days",
];
const CALENDAR_CHECK_FIELDS: [&str; 3] = ["lunar-date", "leap-month", "weekday"];
const CALENDAR_KEYS: [&str; 8] = ["kind", "source", "status", "policyRevision", "checkedAt", "expiresAt", "month", "checks"];
const SPECIAL_DAYS_KEYS: [&str; 9] = ["kind", "source", "status", "policyRevision", "checkedAt", "expiresAt", "month", "category", "items"];
const HOROSCOPE_KEYS: [&str; 14] = [
    "kind", "source", "status", "policyRevision", "checkedAt", "expiresAt",
    "sign", "period", "referenceDate", "sourceDate", "periodStart", "periodEndExclusive", "language", "text",
];

const GET_SNAPSHOT_SQL: &str = r#"SELECT payload
FROM public.fortune_public_snapshot
WHERE snapshot_key = $1 AND expires_at > $2::text::timestamptz
LIMIT 1"#;

const PUT_SNAPSHOT_SQL: &str = r#"INSERT INTO public.fortune_public_snapshot (snapshot_key, payload, checked_at, expires_at)
VALUES ($1, $2::jsonb, $3::text::timestamptz, $4::text::timestamptz)
ON CONFLICT (snapshot_key) DO UPDATE SET
  payload = EXCLUDED.payload,
  checked_at = EXCLUDED.checked_at,
  expires_at = EXCLUDED.expires_at
WHERE public.fortune_public_snapshot.checked_at < EXCLUDED.checked_at"#;

const PRUNE_EXPIRED_SQL: &str = r#"WITH expired AS (
  SELECT snapshot_key FROM public.fortune_public_snapshot
  WHERE expires_at <= $1::text::timestamptz
  ORDER BY expires_at, snapshot_key
  LIMIT 1000 FOR UPDATE SKIP LOCKED
)
DELETE FROM public.fortune_public_snapshot AS snapshot
USING expired
WHERE snapshot.snapshot_key = expired.snapshot_key AND snapshot.expires_at <= $1::text::timestamptz"#;

fn bad_request(msg: &str) -> PgRwError { PgRwError::BadRequest(msg.into()) }
fn redact_pg_error(raw: &str) -> String { redact_pg_error_text(raw, "") }
fn decode_err(err: tokio_postgres::Error) -> PgRwError { PgRwError::Unavailable(redact_pg_error(&format!("row decode error: {err}"))) }
fn parse_ts(raw: &str, label: &str) -> Result<i64, PgRwError> {
    parse_iso8601_offset_ms(raw).ok_or_else(|| bad_request(&format!("{label} 시각 형식을 확인해 주세요.")))
}
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        if matches!(db_err.code().code(), "23514" | "22P02") { return bad_request("공개 운세 스냅샷 형식을 확인해 주세요."); }
    }
    PgRwError::Unavailable(redact_pg_error(&err.to_string()))
}
fn has_exact_keys(obj: &Map<String, Value>, allowed: &[&str]) -> bool {
    obj.len() == allowed.len() && allowed.iter().all(|k| obj.contains_key(*k))
}
fn is_valid_policy_revision(raw: &str) -> bool {
    let b = raw.as_bytes();
    (3..=96).contains(&b.len()) && b[0].is_ascii_alphanumeric() && b[1..].iter().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(c))
}
fn days_in_month(y: i32, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29,
        2 => 28,
        _ => 0,
    }
}
fn parse_ym(raw: &str) -> Option<(i32, u32)> {
    let b = raw.as_bytes();
    if b.len() != 7 || b[4] != b'-' || !b[0..4].iter().all(u8::is_ascii_digit) || !b[5..7].iter().all(u8::is_ascii_digit) { return None; }
    let (y, m) = (raw[0..4].parse::<i32>().ok()?, raw[5..7].parse::<u32>().ok()?);
    ((1900..=2050).contains(&y) && (1..=12).contains(&m)).then_some((y, m))
}
fn is_valid_ym(raw: &str) -> bool { parse_ym(raw).is_some() }
fn parse_ymd(raw: &str) -> Option<(i32, u32, u32)> {
    let b = raw.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' || !b[8..10].iter().all(u8::is_ascii_digit) { return None; }
    let (y, m) = parse_ym(&raw[0..7])?;
    let d = raw[8..10].parse::<u32>().ok()?;
    (1..=days_in_month(y, m)).contains(&d).then_some((y, m, d))
}
fn is_valid_ymd(raw: &str) -> bool { parse_ymd(raw).is_some() }
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - i64::from(m <= 2);
    let (era, doy) = (y.div_euclid(400), (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1);
    let yoe = (y - era * 400) as u64;
    era * 146_097 + ((yoe * 365 + yoe / 4 - yoe / 100 + u64::from(doy)) as i64) - 719_468
}
fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (((yoe as i64) + era * 400 + i64::from(m <= 2)) as i32, m as u32, (doy - (153 * mp + 2) / 5 + 1) as u32)
}
fn shift_ymd(y: i32, m: u32, d: u32, delta_days: i64) -> String {
    let (ny, nm, nd) = civil_from_days(days_from_civil(i64::from(y), m, d) + delta_days);
    format!("{ny:04}-{nm:02}-{nd:02}")
}
fn fortune_kst_date(ms: i64) -> Option<String> {
    let (y, m, d) = civil_from_days(ms.checked_add(KST_OFFSET_MS)?.div_euclid(MAX_SNAPSHOT_TTL_MS));
    Some(format!("{y:04}-{m:02}-{d:02}"))
}
fn kst_next_midnight_ms_for_date(ref_d: &str) -> Option<i64> {
    let (y, m, d) = parse_ymd(ref_d)?;
    days_from_civil(i64::from(y), m, d).checked_add(1)?.checked_mul(MAX_SNAPSHOT_TTL_MS)?.checked_sub(KST_OFFSET_MS)
}
fn fortune_period_window(ref_d: &str, period: &str) -> Option<(String, String)> {
    let (y, m, d) = parse_ymd(ref_d)?;
    match period {
        "daily" => Some((ref_d.to_string(), shift_ymd(y, m, d, 1))),
        "monthly" => Some((format!("{y:04}-{m:02}-01"), shift_ymd(y, m, days_in_month(y, m), 1))),
        "weekly" => {
            let offset = ((days_from_civil(i64::from(y), m, d) + 4).rem_euclid(7) + 6) % 7;
            Some((shift_ymd(y, m, d, -offset), shift_ymd(y, m, d, 7 - offset)))
        }
        _ => None,
    }
}
fn has_unsafe_text_char(s: &str) -> bool {
    s.chars().any(|c| {
        c == '<' || c == '>' || c.is_control()
            || matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}')
    })
}
fn is_valid_calendar_key(key: &str, month: &str, policy_rev: &str) -> bool {
    let (prefix, suffix) = (format!("v3:calendar:{month}:"), format!(":{policy_rev}"));
    let Some(digest) = key.strip_prefix(&prefix).and_then(|s| s.strip_suffix(&suffix)) else { return false };
    digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn validate_snapshot_key(key: &str) -> Result<(), PgRwError> {
    if key.is_empty() || key.len() > MAX_SNAPSHOT_KEY_LEN || !key.bytes().all(|b| (0x21..=0x7e).contains(&b)) {
        return Err(bad_request("공개 운세 스냅샷 키 형식을 확인해 주세요."));
    }
    Ok(())
}
fn validate_expiry_bounds(checked_at: &str, expires_at: &str) -> Result<(i64, i64), PgRwError> {
    let (checked_ms, expires_ms) = (parse_ts(checked_at, "checkedAt")?, parse_ts(expires_at, "expiresAt")?);
    let ttl = expires_ms.checked_sub(checked_ms).ok_or_else(|| bad_request("스냅샷 만료 시각이 범위를 벗어났어요."))?;
    if ttl <= 0 || ttl > MAX_SNAPSHOT_TTL_MS {
        return Err(bad_request("스냅샷 유효 기간은 checkedAt 이후 최대 1일이어야 해요."));
    }
    Ok((checked_ms, expires_ms))
}

fn validate_calendar_checks(checks: &[Value], month: &str) -> bool {
    let Some((year, mon)) = parse_ym(month) else { return false };
    let expected = days_in_month(year, mon) as usize;
    if checks.len() != expected { return false; }
    let mut seen_dates = BTreeSet::new();
    for item in checks {
        let Some(obj) = item.as_object() else { return false };
        if !has_exact_keys(obj, &["date", "matches", "fields"]) { return false; }
        let (Some(date), Some(matches), Some(fields)) = (
            obj.get("date").and_then(Value::as_str),
            obj.get("matches").and_then(Value::as_bool),
            obj.get("fields").and_then(Value::as_array),
        ) else { return false };
        if !is_valid_ymd(date) || !date.starts_with(month) || !seen_dates.insert(date) || fields.len() > 3 { return false; }
        let mut seen_fields = BTreeSet::new();
        for f in fields {
            let Some(name) = f.as_str() else { return false };
            if !CALENDAR_CHECK_FIELDS.contains(&name) || !seen_fields.insert(name) { return false; }
        }
        if matches != fields.is_empty() { return false; }
    }
    (1..=expected as u32).all(|d| seen_dates.contains(format!("{month}-{d:02}").as_str()))
}

fn validate_special_items(items: &[Value], month: &str) -> bool {
    if items.len() > 100 { return false; }
    let mut seen = BTreeSet::new();
    for item in items {
        let Some(obj) = item.as_object() else { return false };
        if !has_exact_keys(obj, &["date", "sequence", "name", "isHoliday"]) { return false; }
        let (Some(date), Some(seq), Some(name), Some(_)) = (
            obj.get("date").and_then(Value::as_str),
            obj.get("sequence").and_then(Value::as_u64),
            obj.get("name").and_then(Value::as_str),
            obj.get("isHoliday").and_then(Value::as_bool),
        ) else { return false };
        if !is_valid_ymd(date) || !date.starts_with(month) || !(1..=99_999_999).contains(&seq)
            || name.is_empty() || name.chars().count() > 50 || has_unsafe_text_char(name) || !seen.insert((date, seq))
        { return false; }
    }
    true
}

fn validate_snapshot_payload(key: &str, payload: &Value, checked_ms: i64, expires_ms: i64, now_ms: i64) -> Result<(), PgRwError> {
    let encoded_len = serde_json::to_vec(payload).map_err(|_| bad_request("스냅샷 JSON 형식이 올바르지 않아요."))?.len();
    if encoded_len > MAX_SNAPSHOT_PAYLOAD_BYTES { return Err(bad_request("스냅샷 크기가 32KiB 한도를 초과했어요.")); }
    let obj = payload.as_object().ok_or_else(|| bad_request("스냅샷은 JSON 객체여야 해요."))?;
    let (Some("external"), Some(kind), Some(source), Some(policy_rev), Some(p_checked), Some(p_expires)) = (
        obj.get("status").and_then(Value::as_str),
        obj.get("kind").and_then(Value::as_str),
        obj.get("source").and_then(Value::as_str),
        obj.get("policyRevision").and_then(Value::as_str),
        obj.get("checkedAt").and_then(Value::as_str),
        obj.get("expiresAt").and_then(Value::as_str),
    ) else { return Err(bad_request("공개 보강 스냅샷 필수 필드를 확인해 주세요.")); };
    if !is_valid_policy_revision(policy_rev) { return Err(bad_request("스냅샷 정책 버전을 확인해 주세요.")); }
    if parse_ts(p_checked, "checkedAt")? != checked_ms || parse_ts(p_expires, "expiresAt")? != expires_ms {
        return Err(bad_request("스냅샷 타임스탬프가 본문과 일치하지 않아요."));
    }
    let ttl = expires_ms.saturating_sub(checked_ms);
    if checked_ms > now_ms || expires_ms <= now_ms || ttl <= 0 || ttl > MAX_SNAPSHOT_TTL_MS {
        return Err(bad_request("스냅샷 유효 시간 범위를 벗어났어요."));
    }
    match (kind, source) {
        ("calendar", "kasi") => {
            if !has_exact_keys(obj, &CALENDAR_KEYS) { return Err(bad_request("달력 스냅샷 허용 필드 범위를 벗어났어요.")); }
            let (Some(month), Some(checks)) = (obj.get("month").and_then(Value::as_str), obj.get("checks").and_then(Value::as_array)) else {
                return Err(bad_request("달력 스냅샷 형식을 확인해 주세요."));
            };
            if !is_valid_ym(month) || !is_valid_calendar_key(key, month, policy_rev) || !validate_calendar_checks(checks, month) {
                return Err(bad_request("달력 스냅샷 키 또는 검증 목록을 확인해 주세요."));
            }
        }
        ("special-days", "kasi") => {
            if !has_exact_keys(obj, &SPECIAL_DAYS_KEYS) { return Err(bad_request("특일 스냅샷 허용 필드 범위를 벗어났어요.")); }
            let (Some(month), Some(category), Some(items)) = (
                obj.get("month").and_then(Value::as_str),
                obj.get("category").and_then(Value::as_str),
                obj.get("items").and_then(Value::as_array),
            ) else { return Err(bad_request("특일 스냅샷 형식을 확인해 주세요.")); };
            let expected_key = format!("v2:special-days:{month}:{category}:{policy_rev}");
            if !is_valid_ym(month) || !SPECIAL_DAY_CATEGORIES.contains(&category) || key != expected_key || !validate_special_items(items, month) {
                return Err(bad_request("특일 스냅샷 키 또는 항목 형식을 확인해 주세요."));
            }
        }
        ("horoscope", "free-horoscope") => {
            if !has_exact_keys(obj, &HOROSCOPE_KEYS) { return Err(bad_request("별자리 스냅샷 허용 필드 범위를 벗어났어요.")); }
            let (Some(sign), Some(period), Some(ref_d), Some(src_d), Some(p_s), Some(p_e), Some("en"), Some(text)) = (
                obj.get("sign").and_then(Value::as_str), obj.get("period").and_then(Value::as_str),
                obj.get("referenceDate").and_then(Value::as_str), obj.get("sourceDate").and_then(Value::as_str),
                obj.get("periodStart").and_then(Value::as_str), obj.get("periodEndExclusive").and_then(Value::as_str),
                obj.get("language").and_then(Value::as_str), obj.get("text").and_then(Value::as_str),
            ) else { return Err(bad_request("별자리 스냅샷 형식을 확인해 주세요.")); };
            let expected_key = format!("v2:horoscope:{sign}:{period}:{ref_d}:{policy_rev}");
            let len = text.chars().count();
            let Some((exp_start, exp_end)) = fortune_period_window(ref_d, period) else {
                return Err(bad_request("별자리 스냅샷 기간 정보를 확인해 주세요."));
            };
            let (Some(kst_today), Some(kst_midnight)) = (fortune_kst_date(now_ms), kst_next_midnight_ms_for_date(ref_d)) else {
                return Err(bad_request("별자리 스냅샷 기준 시각을 확인해 주세요."));
            };
            if !ZODIAC_IDS.contains(&sign) || ref_d != src_d || ref_d != kst_today
                || p_s != exp_start || p_e != exp_end || expires_ms > kst_midnight
                || !(20..=6_000).contains(&len) || has_unsafe_text_char(text) || ttl > MAX_HOROSCOPE_TTL_MS || key != expected_key
            { return Err(bad_request("별자리 스냅샷 키 또는 본문 형식을 확인해 주세요.")); }
        }
        _ => return Err(bad_request("허용되지 않은 공개 보강 출처예요.")),
    }
    Ok(())
}

pub fn get_snapshot(pool: &PgRwPool, key: &str, now_iso: &str) -> Result<Option<Value>, PgRwError> {
    validate_snapshot_key(key)?;
    let now_ms = parse_ts(now_iso, "now")?;
    let (key_owned, now_owned) = (key.to_string(), now_iso.to_string());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(GET_SNAPSHOT_SQL, &[&key_owned, &now_owned]).await.map_err(map_pg_error)? else {
                return Ok(None);
            };
            let payload: Value = row.try_get(0).map_err(decode_err)?;
            let c_str = payload.get("checkedAt").and_then(Value::as_str).unwrap_or("");
            let e_str = payload.get("expiresAt").and_then(Value::as_str).unwrap_or("");
            let (c_ms, e_ms) = validate_expiry_bounds(c_str, e_str)?;
            validate_snapshot_payload(&key_owned, &payload, c_ms, e_ms, now_ms)?;
            Ok(Some(payload))
        })
    })
}

pub fn put_snapshot(pool: &PgRwPool, key: &str, payload: &Value, checked_at: &str, expires_at: &str) -> Result<bool, PgRwError> {
    validate_snapshot_key(key)?;
    let (checked_ms, expires_ms) = validate_expiry_bounds(checked_at, expires_at)?;
    validate_snapshot_payload(key, payload, checked_ms, expires_ms, checked_ms)?;
    let (k, p, c, e) = (key.to_string(), payload.clone(), checked_at.to_string(), expires_at.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            Ok(tx.execute(PUT_SNAPSHOT_SQL, &[&k, &p, &c, &e]).await.map_err(map_pg_error)? > 0)
        })
    })
}

pub fn prune_expired(pool: &PgRwPool, now_iso: &str) -> Result<u64, PgRwError> {
    parse_ts(now_iso, "now")?;
    let now_owned = now_iso.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move { tx.execute(PRUNE_EXPIRED_SQL, &[&now_owned]).await.map_err(map_pg_error) })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const CHECKED: &str = "2026-09-20T01:00:00.000Z";
    const EXPIRES_1H: &str = "2026-09-20T02:00:00.000Z";
    const EXPIRES_1D: &str = "2026-09-21T01:00:00.000Z";

    fn special_payload() -> (String, Value) {
        ("v2:special-days:2024-09:holidays:data-go-15012690-20260920".to_string(), json!({
            "kind": "special-days", "source": "kasi", "status": "external",
            "policyRevision": "data-go-15012690-20260920", "month": "2024-09", "category": "holidays",
            "items": [], "checkedAt": CHECKED, "expiresAt": EXPIRES_1D,
        }))
    }

    #[test]
    fn enforces_least_privilege_acl_and_zero_runtime_ddl() {
        for sql in [GET_SNAPSHOT_SQL, PUT_SNAPSHOT_SQL, PRUNE_EXPIRED_SQL] {
            let u = sql.to_ascii_uppercase();
            for bad in ["CREATE TABLE", "ALTER TABLE", "DROP TABLE", "TRUNCATE", "GRANT ", "REVOKE "] {
                assert!(!u.contains(bad), "forbidden SQL token: {bad}");
            }
        }
        assert!(GET_SNAPSHOT_SQL.contains("public.fortune_public_snapshot"));
        assert!(GET_SNAPSHOT_SQL.contains("expires_at > $2::text::timestamptz") && GET_SNAPSHOT_SQL.contains("LIMIT 1"));
        assert!(PUT_SNAPSHOT_SQL.contains("WHERE public.fortune_public_snapshot.checked_at < EXCLUDED.checked_at"));
        let set_clause = PUT_SNAPSHOT_SQL.split("DO UPDATE SET").nth(1).unwrap().split("WHERE").next().unwrap();
        assert!(!set_clause.contains("snapshot_key"));
        assert!(["payload", "checked_at", "expires_at"].iter().all(|c| set_clause.contains(c)));
        assert!(PRUNE_EXPIRED_SQL.contains("LIMIT 1000 FOR UPDATE SKIP LOCKED"));
        assert!(PRUNE_EXPIRED_SQL.contains("DELETE FROM public.fortune_public_snapshot"));
    }

    #[test]
    fn validates_32kib_limit_expiry_bounds_and_external_only_shape() {
        let (key, val) = special_payload();
        let (c_ms, e_ms) = validate_expiry_bounds(CHECKED, EXPIRES_1D).unwrap();
        assert!(validate_snapshot_payload(&key, &val, c_ms, e_ms, c_ms).is_ok());
        assert!(validate_snapshot_payload(&key, &val, c_ms, e_ms, c_ms - 1).is_err());
        assert!(validate_snapshot_payload(&key, &val, c_ms, e_ms, e_ms).is_err());
        assert!(validate_expiry_bounds(CHECKED, CHECKED).is_err() && validate_expiry_bounds(EXPIRES_1D, CHECKED).is_err());
        assert!(validate_expiry_bounds(CHECKED, "2026-09-21T01:00:00.001Z").is_err());
        assert!(validate_expiry_bounds("2026-02-30T00:00:00Z", "2026-03-01T00:00:00Z").is_err());
        let mut with_private = val.clone();
        with_private["birthDate"] = json!("1990-01-01");
        assert!(validate_snapshot_payload(&key, &with_private, c_ms, e_ms, c_ms).is_err());
        let mut oversized = val;
        oversized["items"] = json!((0..400).map(|i| json!({ "date": "2024-09-17", "sequence": i + 1, "name": "가".repeat(25), "isHoliday": false })).collect::<Vec<_>>());
        assert!(matches!(validate_snapshot_payload(&key, &oversized, c_ms, e_ms, c_ms), Err(PgRwError::BadRequest(ref m)) if m.contains("32KiB")));
        let (cal_key, cal) = calendar_fixture("2024-09", json!((1..=30).map(|d| json!({ "date": format!("2024-09-{d:02}"), "matches": true, "fields": [] })).collect::<Vec<_>>()));
        assert!(validate_snapshot_payload(&cal_key, &cal, c_ms, e_ms, c_ms).is_ok());
        assert!(validate_snapshot_key("").is_err() && validate_snapshot_key(&"k".repeat(257)).is_err());
        let (horo_key, horo, hc, he_ok) = horoscope_fixture("daily", "2026-09-20", "2026-09-20", "2026-09-21", CHECKED, EXPIRES_1H);
        assert!(validate_snapshot_payload(&horo_key, &horo, hc, he_ok, hc).is_ok());
        let mut horo_long = horo;
        horo_long["expiresAt"] = json!(EXPIRES_1D);
        assert!(validate_snapshot_payload(&horo_key, &horo_long, c_ms, e_ms, c_ms).is_err());
    }

    fn calendar_fixture(month: &str, checks: Value) -> (String, Value) {
        (format!("v3:calendar:{month}:{}:data-go-15012679-20260920", "a".repeat(64)), json!({
            "kind": "calendar", "source": "kasi", "status": "external", "policyRevision": "data-go-15012679-20260920",
            "month": month, "checks": checks, "checkedAt": CHECKED, "expiresAt": EXPIRES_1D,
        }))
    }

    fn horoscope_fixture(period: &str, ref_d: &str, start: &str, end: &str, checked: &str, expires: &str) -> (String, Value, i64, i64) {
        let (c_ms, e_ms) = validate_expiry_bounds(checked, expires).unwrap();
        let key = format!("v2:horoscope:aries:{period}:{ref_d}:rev-2026");
        let val = json!({
            "kind": "horoscope", "source": "free-horoscope", "status": "external", "policyRevision": "rev-2026",
            "sign": "aries", "period": period, "referenceDate": ref_d, "sourceDate": ref_d,
            "periodStart": start, "periodEndExclusive": end, "language": "en",
            "text": "Today brings calm clarity for creative sketches.", "checkedAt": checked, "expiresAt": expires,
        });
        (key, val, c_ms, e_ms)
    }

    #[test]
    fn enforces_horoscope_kst_window_and_full_month_calendar_invariants() {
        for (period, ref_d, start, end, checked, expires, ok) in [
            ("weekly", "2026-01-01", "2025-12-29", "2026-01-05", "2026-01-01T01:00:00.000Z", "2026-01-01T02:00:00.000Z", true),
            ("monthly", "2024-02-29", "2024-02-01", "2024-03-01", "2024-02-29T01:00:00.000Z", "2024-02-29T02:00:00.000Z", true),
            ("daily", "2050-12-31", "2050-12-31", "2051-01-01", "2050-12-31T01:00:00.000Z", "2050-12-31T02:00:00.000Z", true),
            ("daily", "2026-09-20", "2026-09-21", "2026-09-20", CHECKED, EXPIRES_1H, false),
            ("weekly", "2026-09-20", "2026-09-20", "2026-09-27", CHECKED, EXPIRES_1H, false),
            ("daily", "2026-09-20", "2026-09-20", "2026-09-21", "2026-09-20T14:30:00.000Z", "2026-09-20T15:00:00.000Z", true),
            ("daily", "2026-09-20", "2026-09-20", "2026-09-21", "2026-09-20T14:30:00.000Z", "2026-09-20T15:00:00.001Z", false),
            ("daily", "2026-09-19", "2026-09-19", "2026-09-20", CHECKED, EXPIRES_1H, false),
        ] {
            let (k, v, c, e) = horoscope_fixture(period, ref_d, start, end, checked, expires);
            assert_eq!(validate_snapshot_payload(&k, &v, c, e, c).is_ok(), ok, "{period} {ref_d} {start}..{end} {expires}");
        }
        let (mid_key, mid_ok, m_c, m_e) = horoscope_fixture("daily", "2026-09-20", "2026-09-20", "2026-09-21", "2026-09-20T14:30:00.000Z", "2026-09-20T15:00:00.000Z");
        assert!(validate_snapshot_payload(&mid_key, &mid_ok, m_c, m_e, parse_ts("2026-09-20T15:00:00.000Z", "now").unwrap()).is_err());
        let (c_ms, e_ms) = validate_expiry_bounds(CHECKED, EXPIRES_1D).unwrap();
        for bad_checks in [
            json!([]),
            json!([{ "date": "2024-09-01", "matches": true, "fields": [] }]),
            json!((1..=30).map(|d| json!({ "date": format!("2024-09-{:02}", if d == 30 { 1 } else { d }), "matches": true, "fields": [] })).collect::<Vec<_>>()),
        ] {
            let (cal_key, bad) = calendar_fixture("2024-09", bad_checks);
            assert!(validate_snapshot_payload(&cal_key, &bad, c_ms, e_ms, c_ms).is_err());
        }
        let (feb_key, feb_ok) = calendar_fixture("2024-02", json!((1..=29).map(|d| json!({ "date": format!("2024-02-{d:02}"), "matches": true, "fields": [] })).collect::<Vec<_>>()));
        assert!(validate_snapshot_payload(&feb_key, &feb_ok, c_ms, e_ms, c_ms).is_ok());
    }

    #[test]
    fn redacts_pg_errors_without_leaking_credentials_or_newlines() {
        let dsn = concat!("postgres", "://", "fortune_rw:s3cr%40tPass@db.internal:5432/toonstudio");
        let redacted = PgRwError::Unavailable(redact_pg_error(&format!("connect failed {dsn}\nDETAIL: auth failed")))
            .redact_unavailable(dsn)
            .to_string();
        assert!(!redacted.contains("s3cr%40tPass") && !redacted.contains("s3cr@tPass"));
        assert!(!redacted.contains('\n') && !redacted.contains('\r'));
    }
}
