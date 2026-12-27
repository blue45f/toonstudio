#![forbid(unsafe_code)]
//! 운세 KST 달력·기간 계산, 자체 편집 별자리 운세 및 KASI/FreeHoroscope 외부 보강 어댑터.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use super::data_and_enrichment::SeededRng;
use crate::crypto::utc_day_key;
use crate::http_types::percent_encode_component;
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};

pub(super) const KST_OFFSET_MS: u64 = 9 * 60 * 60 * 1_000;
pub(super) const DAY_MS: u64 = 86_400_000;
pub(super) const FORTUNE_CONTENT_REVISION: &str = "fortune-editorial-20260920";
pub(super) const KASI_POLICY_REVISION: &str = "data-go-15012679-20260920";
pub(super) const KASI_SPECIAL_POLICY_REVISION: &str = "data-go-15012690-20260920";
const MAX_PROVIDER_BODY_BYTES: usize = 131_072;
const PROVIDER_TIMEOUT_MS: u64 = 2_500;

pub(super) const ZODIAC_IDS: [&str; 12] = [
    "aries", "taurus", "gemini", "cancer", "leo", "virgo",
    "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces",
];

pub(super) const SPECIAL_DAY_CATEGORIES: [&str; 5] = [
    "holidays", "national-days", "anniversaries", "solar-terms", "seasonal-days",
];

const HOROSCOPE_MOTIFS: [&str; 12] = [
    "첫걸음", "꾸준함", "호기심", "다정함", "표현", "관찰",
    "균형", "집중", "탐험", "완성", "새로운 관점", "상상",
];

const HOROSCOPE_QUESTIONS: [&str; 6] = [
    "아직 말로 표현하지 못한 마음을 한 줄의 대사로 써 보세요.",
    "익숙한 배경에서 평소 보지 못했던 작은 소품을 찾아보세요.",
    "완벽한 결과보다 오늘 마무리할 수 있는 작은 장면을 골라 보세요.",
    "같은 장면을 다른 인물의 시점에서 다시 구성해 보세요.",
    "혼자 몰두할 시간과 함께 의견을 나눌 시간을 구분해 보세요.",
    "최근 즐거웠던 순간의 색과 소리를 기록해 보세요.",
];

pub(super) fn fortune_kst_date(now_ms: u64) -> String {
    utc_day_key(now_ms.saturating_add(KST_OFFSET_MS))
}

pub(super) fn kst_next_midnight_ms(now_ms: u64) -> u64 {
    let shifted = now_ms.saturating_add(KST_OFFSET_MS);
    (((shifted / DAY_MS) + 1) * DAY_MS).saturating_sub(KST_OFFSET_MS)
}

pub(super) fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 { 29 } else { 28 },
        _ => 0,
    }
}

pub(super) fn parse_valid_month(raw: &str) -> Option<(i32, u32)> {
    let b = raw.as_bytes();
    if b.len() != 7 || b[4] != b'-' { return None; }
    let year: i32 = raw.get(0..4)?.parse().ok()?;
    let month: u32 = raw.get(5..7)?.parse().ok()?;
    ((1900..=2050).contains(&year) && (1..=12).contains(&month)).then_some((year, month))
}

pub(super) fn parse_valid_date(raw: &str) -> Option<(i32, u32, u32)> {
    let b = raw.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' { return None; }
    let year: i32 = raw.get(0..4)?.parse().ok()?;
    let month: u32 = raw.get(5..7)?.parse().ok()?;
    let day: u32 = raw.get(8..10)?.parse().ok()?;
    ((1900..=2050).contains(&year) && (1..=12).contains(&month) && (1..=days_in_month(year, month)).contains(&day))
        .then_some((year, month, day))
}

fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = u64::from(m);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + u64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + (doe as i64) - 719_468
}

fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    ((y + if m <= 2 { 1 } else { 0 }) as i32, m as u32, d as u32)
}

fn shift_date(year: i32, month: u32, day: u32, delta_days: i64) -> String {
    let (ny, nm, nd) = civil_from_days(days_from_civil(i64::from(year), month, day) + delta_days);
    format!("{ny:04}-{nm:02}-{nd:02}")
}

fn weekday_sunday_zero(year: i32, month: u32, day: u32) -> usize {
    (days_from_civil(i64::from(year), month, day) + 4).rem_euclid(7) as usize
}

pub(super) fn period_window(date: &str, period: &str) -> Option<(String, String)> {
    let (y, m, d) = parse_valid_date(date)?;
    match period {
        "daily" => Some((date.into(), shift_date(y, m, d, 1))),
        "monthly" => Some((format!("{y:04}-{m:02}-01"), shift_date(y, m, days_in_month(y, m), 1))),
        "weekly" => {
            let offset = (weekday_sunday_zero(y, m, d) as i64 + 6) % 7;
            Some((shift_date(y, m, d, -offset), shift_date(y, m, d, 7 - offset)))
        }
        _ => None,
    }
}

pub(super) fn local_horoscope(sign: &str, period: &str, date: &str) -> Option<Value> {
    let idx = ZODIAC_IDS.iter().position(|&s| s == sign)?;
    let (start, end_exc) = period_window(date, period)?;
    let mut rng = SeededRng::from_seed(&format!("{FORTUNE_CONTENT_REVISION}:{sign}:{period}:{start}"));
    let q = ((rng.next_f64() * HOROSCOPE_QUESTIONS.len() as f64).floor() as usize).min(HOROSCOPE_QUESTIONS.len() - 1);
    let text = format!(
        "{}을 창작의 질문으로 읽어 보세요. {} 별자리 상징에서 출발한 자체 편집 콘텐츠이며 미래를 예측하지 않아요.",
        HOROSCOPE_MOTIFS[idx], HOROSCOPE_QUESTIONS[q]
    );
    Some(json!({
        "kind": "horoscope", "sign": sign, "period": period, "referenceDate": date,
        "periodStart": start, "periodEndExclusive": end_exc,
        "status": "local", "source": "local", "language": "ko", "text": text,
        "policyRevision": FORTUNE_CONTENT_REVISION,
    }))
}

#[derive(Debug, Clone)]
pub(super) struct EnrichmentConfig {
    pub kasi_enabled: bool,
    pub kasi_service_key: String,
    pub special_days_enabled: bool,
    pub special_days_service_key: String,
    pub horoscope_enabled: bool,
    pub horoscope_rights_approved: bool,
    pub horoscope_policy_revision: String,
    pub snapshots_enabled: bool,
    pub refresh_enabled: bool,
    pub daily_request_limit: u32,
}

impl EnrichmentConfig {
    pub fn from_env<E: Fn(&str) -> Option<String>>(get_env: E) -> Self {
        let flag = |k: &str| get_env(k).as_deref() == Some("true");
        let text = |k: &str| get_env(k).map(|v| v.trim().to_string()).unwrap_or_default();
        let limit = get_env("FORTUNE_PROVIDER_DAILY_REQUEST_LIMIT")
            .and_then(|v| v.trim().parse::<u32>().ok())
            .filter(|&n| (1..=1_000).contains(&n))
            .unwrap_or(100);
        Self {
            kasi_enabled: flag("FORTUNE_KASI_ENABLED"),
            kasi_service_key: text("FORTUNE_KASI_SERVICE_KEY"),
            special_days_enabled: flag("FORTUNE_KASI_SPECIAL_DAYS_ENABLED"),
            special_days_service_key: text("FORTUNE_KASI_SPECIAL_SERVICE_KEY"),
            horoscope_enabled: flag("FORTUNE_HOROSCOPE_ENABLED"),
            horoscope_rights_approved: flag("FORTUNE_HOROSCOPE_DISPLAY_AND_CACHE_APPROVED"),
            horoscope_policy_revision: text("FORTUNE_HOROSCOPE_POLICY_REVISION"),
            snapshots_enabled: flag("FORTUNE_SHARED_SNAPSHOTS_ENABLED"),
            refresh_enabled: flag("FORTUNE_REFRESH_ENABLED"),
            daily_request_limit: limit,
        }
    }

    pub fn blocked_reason(&self, provider: &str) -> Option<&'static str> {
        match provider {
            "kasi" => (!self.kasi_enabled || self.kasi_service_key.is_empty()).then_some("not-configured"),
            "kasi-special" => (!self.special_days_enabled || self.special_days_service_key.is_empty()).then_some("not-configured"),
            "free-horoscope" => {
                if !self.horoscope_enabled {
                    Some("not-configured")
                } else if !self.horoscope_rights_approved || !is_valid_policy_revision(&self.horoscope_policy_revision) {
                    Some("rights-pending")
                } else {
                    None
                }
            }
            _ => Some("not-configured"),
        }
    }
}

fn is_valid_policy_revision(raw: &str) -> bool {
    let b = raw.as_bytes();
    (3..=96).contains(&b.len()) && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(c))
}

fn validate_bounded_xml(xml: &str) -> Result<(), &'static str> {
    if xml.len() > MAX_PROVIDER_BODY_BYTES || xml.contains("<!") {
        return Err("invalid-xml");
    }
    let mut depth: i32 = 0;
    let mut rest = xml;
    while let Some(open) = rest.find('<') {
        let after = &rest[open + 1..];
        let close = after.find('>').ok_or("invalid-xml")?;
        let tag = &after[..close];
        if !tag.starts_with('?') && !tag.ends_with('/') {
            depth += if tag.starts_with('/') { -1 } else { 1 };
            if !(0..=16).contains(&depth) { return Err("invalid-depth"); }
        }
        rest = &after[close + 1..];
    }
    (depth == 0).then_some(()).ok_or("unbalanced-xml")
}

fn extract_tag<'a>(xml: &'a str, tag: &str) -> Option<&'a str> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = xml.find(&open)? + open.len();
    let end = xml[start..].find(&close)? + start;
    Some(xml[start..end].trim())
}

fn extract_all_items(xml: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut cur = xml;
    while let Some(s) = cur.find("<item>") {
        let b = s + 6;
        let Some(e) = cur[b..].find("</item>") else { break; };
        out.push(&cur[b..b + e]);
        cur = &cur[b + e + 7..];
    }
    out
}

pub(super) struct KasiCalendarRow {
    pub sol_day: u32,
    pub sol_week: String,
    pub lun_year: i32,
    pub lun_month: u8,
    pub lun_day: u8,
    pub is_leap: bool,
}

pub(super) fn fetch_kasi_calendar_page(
    outbound: &dyn OutboundHttpClient,
    service_key: &str,
    month: &str,
    page_no: u32,
) -> Result<(Vec<KasiCalendarRow>, usize), &'static str> {
    let (year, m) = parse_valid_month(month).ok_or("bad-month")?;
    let expected_days = days_in_month(year, m) as usize;
    let url = format!(
        "https://apis.data.go.kr/B090041/openapi/service/LrsrCldInfoService/getLunCalInfo?serviceKey={}&solYear={year:04}&solMonth={m:02}&pageNo={page_no}&numOfRows=31",
        percent_encode_component(service_key)
    );
    let res = outbound.execute(&OutboundRequest {
        method: "GET".into(), url, headers: vec![("Accept".into(), "application/xml".into())],
        body: None, timeout_ms: PROVIDER_TIMEOUT_MS, max_response_bytes: MAX_PROVIDER_BODY_BYTES,
    }).map_err(|_| "fetch")?;
    if !(200..300).contains(&res.status) { return Err("http"); }
    let xml = std::str::from_utf8(&res.body).map_err(|_| "utf8")?;
    validate_bounded_xml(xml)?;
    if extract_tag(xml, "resultCode") != Some("00") { return Err("code"); }
    let parsed_page: u32 = extract_tag(xml, "pageNo").and_then(|s| s.parse().ok()).ok_or("page")?;
    let total: usize = extract_tag(xml, "totalCount").and_then(|s| s.parse().ok()).ok_or("total")?;
    if parsed_page != page_no || total != expected_days { return Err("mismatch"); }
    let items = extract_all_items(xml);
    if items.is_empty() || items.len() > 31 { return Err("items"); }
    let mut rows = Vec::with_capacity(items.len());
    for item in items {
        let sy: i32 = extract_tag(item, "solYear").and_then(|s| s.parse().ok()).ok_or("row")?;
        let sm: u32 = extract_tag(item, "solMonth").and_then(|s| s.parse().ok()).ok_or("row")?;
        let sd: u32 = extract_tag(item, "solDay").and_then(|s| s.parse().ok()).ok_or("row")?;
        let ly: i32 = extract_tag(item, "lunYear").and_then(|s| s.parse().ok()).ok_or("row")?;
        let lm: u32 = extract_tag(item, "lunMonth").and_then(|s| s.parse().ok()).ok_or("row")?;
        let ld: u32 = extract_tag(item, "lunDay").and_then(|s| s.parse().ok()).ok_or("row")?;
        let leap = extract_tag(item, "lunLeapmonth").ok_or("row")?;
        let sw = extract_tag(item, "solWeek").ok_or("row")?;
        if sy != year || sm != m || !(1..=expected_days as u32).contains(&sd)
            || !(1899..=2050).contains(&ly) || !(1..=12).contains(&lm) || !(1..=30).contains(&ld)
            || !matches!(leap, "평" | "윤") || !matches!(sw, "일" | "월" | "화" | "수" | "목" | "금" | "토")
        {
            return Err("row-mismatch");
        }
        rows.push(KasiCalendarRow {
            sol_day: sd,
            sol_week: sw.into(),
            lun_year: ly,
            lun_month: lm as u8,
            lun_day: ld as u8,
            is_leap: leap == "윤",
        });
    }
    Ok((rows, total))
}

pub(super) fn compare_kasi_calendar(month: &str, rows: &[KasiCalendarRow]) -> Result<Vec<Value>, &'static str> {
    const WEEK_KO: [&str; 7] = ["일", "월", "화", "수", "목", "금", "토"];
    let (year, m) = parse_valid_month(month).ok_or("bad-month")?;
    let expected = days_in_month(year, m) as usize;
    if rows.len() != expected { return Err("incomplete"); }
    let mut by_day = BTreeMap::new();
    for r in rows {
        if by_day.insert(r.sol_day, r).is_some() { return Err("dup"); }
    }
    (1..=(expected as u32)).map(|d| {
        let r = by_day.get(&d).ok_or("missing")?;
        let lunar = super::korean_lunar::solar_to_lunar(year, m, d).ok_or("lunar-range")?;
        let mut fields: Vec<&'static str> = Vec::new();
        if WEEK_KO[weekday_sunday_zero(year, m, d)] != r.sol_week { fields.push("weekday"); }
        if lunar.year != r.lun_year || lunar.month != r.lun_month || lunar.day != r.lun_day {
            fields.push("lunar-date");
        }
        if lunar.intercalation != r.is_leap { fields.push("leap-month"); }
        Ok(json!({ "date": format!("{year:04}-{m:02}-{d:02}"), "matches": fields.is_empty(), "fields": fields }))
    }).collect()
}

fn is_forbidden_text_char(c: char) -> bool {
    c == '<'
        || c == '>'
        || c.is_control()
        || matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}')
}

pub(super) fn fetch_kasi_special_days_page(
    outbound: &dyn OutboundHttpClient,
    service_key: &str,
    month: &str,
    category: &str,
    page_no: u32,
) -> Result<(Vec<Value>, usize), &'static str> {
    let (year, m) = parse_valid_month(month).ok_or("bad-month")?;
    let (op, kind_code) = match category {
        "holidays" => ("getRestDeInfo", "01"),
        "national-days" => ("getHoliDeInfo", "01"),
        "anniversaries" => ("getAnniversaryInfo", "02"),
        "solar-terms" => ("get24DivisionsInfo", "03"),
        "seasonal-days" => ("getSundryDayInfo", "04"),
        _ => return Err("category"),
    };
    let url = format!(
        "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/{op}?ServiceKey={}&solYear={year:04}&solMonth={m:02}&pageNo={page_no}&numOfRows=100",
        percent_encode_component(service_key)
    );
    let res = outbound.execute(&OutboundRequest {
        method: "GET".into(), url, headers: vec![("Accept".into(), "application/xml".into())],
        body: None, timeout_ms: PROVIDER_TIMEOUT_MS, max_response_bytes: MAX_PROVIDER_BODY_BYTES,
    }).map_err(|_| "fetch")?;
    if !(200..300).contains(&res.status) { return Err("http"); }
    let xml = std::str::from_utf8(&res.body).map_err(|_| "utf8")?;
    validate_bounded_xml(xml)?;
    if extract_tag(xml, "resultCode") != Some("00") { return Err("code"); }
    let parsed_page: u32 = extract_tag(xml, "pageNo").and_then(|s| s.parse().ok()).ok_or("page")?;
    let total: usize = extract_tag(xml, "totalCount").and_then(|s| s.parse().ok()).ok_or("total")?;
    if parsed_page != page_no || total > 100 { return Err("mismatch"); }
    let raw_items = extract_all_items(xml);
    if raw_items.len() > total || (total > 0 && raw_items.is_empty()) { return Err("rows"); }
    let mut seen = BTreeSet::new();
    let mut items = Vec::with_capacity(raw_items.len());
    for item in raw_items {
        let loc = extract_tag(item, "locdate").ok_or("row")?;
        if loc.len() != 8 || !loc.bytes().all(|b| b.is_ascii_digit()) { return Err("row"); }
        let date = format!("{}-{}-{}", &loc[0..4], &loc[4..6], &loc[6..8]);
        let (dy, dm, _) = parse_valid_date(&date).ok_or("date")?;
        if dy != year || dm != m { return Err("month"); }
        let seq: u32 = extract_tag(item, "seq").and_then(|s| s.parse().ok()).filter(|&n| (1..=99_999_999).contains(&n)).ok_or("seq")?;
        let kind = extract_tag(item, "dateKind").ok_or("kind")?;
        let name = extract_tag(item, "dateName").ok_or("name")?;
        let is_holiday = match extract_tag(item, "isHoliday") { Some("Y") => true, Some("N") => false, _ => return Err("hol") };
        if kind != kind_code || name.is_empty() || name.chars().count() > 50 || name.chars().any(is_forbidden_text_char) || !seen.insert((date.clone(), seq)) {
            return Err("invalid");
        }
        items.push(json!({ "date": date, "sequence": seq, "name": name, "isHoliday": is_holiday }));
    }
    Ok((items, total))
}

pub(super) fn fetch_free_horoscope(
    outbound: &dyn OutboundHttpClient,
    sign: &str,
    period: &str,
    date: &str,
) -> Result<String, &'static str> {
    let url = format!("https://freehoroscopeapi.com/api/v1/get-horoscope/{period}?sign={}", percent_encode_component(sign));
    let res = outbound.execute(&OutboundRequest {
        method: "GET".into(), url, headers: vec![("Accept".into(), "application/json".into())],
        body: None, timeout_ms: PROVIDER_TIMEOUT_MS, max_response_bytes: MAX_PROVIDER_BODY_BYTES,
    }).map_err(|_| "fetch")?;
    if !(200..300).contains(&res.status) { return Err("http"); }
    let parsed: Value = serde_json::from_slice(&res.body).map_err(|_| "json")?;
    let data = parsed.get("data").and_then(Value::as_object).ok_or("data")?;
    let r_date = data.get("date").and_then(Value::as_str).ok_or("date")?;
    let r_period = data.get("period").and_then(Value::as_str).ok_or("period")?;
    let r_sign = data.get("sign").and_then(Value::as_str).ok_or("sign")?;
    let text = data.get("horoscope").and_then(Value::as_str).map(str::trim).ok_or("text")?;
    let len = text.chars().count();
    if r_date != date || r_period != period || !r_sign.eq_ignore_ascii_case(sign) || !(20..=6_000).contains(&len) || text.chars().any(is_forbidden_text_char) {
        return Err("mismatch");
    }
    Ok(text.into())
}
