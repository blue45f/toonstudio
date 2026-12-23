#![forbid(unsafe_code)]
//! 교육 도메인 정책·정규화·검증 순수 함수 모음.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use serde_json::{json, Map, Value};
use url::{Host, Url};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_bytes, sha256_hex};

use super::model::RubricScores;

pub(super) const RUBRIC_AXES: [&str; 5] = [
    "direction-composition",
    "perspective-anatomy",
    "lineart-pressure",
    "balloon-readability",
    "finish-polish",
];

pub(super) const RUBRIC_GRADE_S_MIN: u8 = 23;
pub(super) const RUBRIC_GRADE_A_MIN: u8 = 19;
pub(super) const RUBRIC_GRADE_B_MIN: u8 = 15;
pub(super) const RUBRIC_AXIS_MIN: i64 = 1;
pub(super) const RUBRIC_AXIS_MAX: i64 = 5;

pub(super) const MAX_WEEKS: usize = 24;
pub(super) const MAX_PLAN_ASSIGNMENTS: usize = 100;
pub(super) const MAX_WEEK_ITEMS: usize = 12;

pub(super) const INVITE_CODE_LENGTH: usize = 12;
pub(super) const INVITE_CODE_ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
pub(super) const INVITE_TTL_MS: u64 = 30 * 24 * 60 * 60 * 1_000;
pub(super) const INVITE_DEFAULT_MAX_USES: u32 = 100;

pub(super) const MAX_LICENSE_SEATS: i64 = 10_000;
pub(super) const MAX_LICENSE_AMOUNT_KRW: i64 = 100_000_000;

pub(super) const PORTFOLIO_EXPORT_TTL_MS: u64 = 24 * 60 * 60 * 1_000;
pub(super) const PORTFOLIO_EXPORT_MAX_ASSIGNMENTS: usize = 100;

pub(super) const CANVAS_RUBRIC_POINTS_MIN: f64 = 0.5;
pub(super) const CANVAS_RUBRIC_POINTS_MAX: f64 = 100.0;

pub(super) fn rubric_axis_label_ko(axis: &str) -> &'static str {
    match axis {
        "direction-composition" => "연출 · 구성",
        "perspective-anatomy" => "투시 · 인체",
        "lineart-pressure" => "선화 · 필압",
        "balloon-readability" => "말풍선 · 가독성",
        "finish-polish" => "마감 · 완성도",
        _ => "",
    }
}

pub(super) fn institution_kind_label(kind: &str) -> &'static str {
    match kind {
        "university" => "대학·학과",
        "academy" => "학원",
        "public" => "공공기관",
        "online" => "온라인 교육",
        _ => "",
    }
}

pub(super) fn class_role_label(role: &str) -> &'static str {
    if role == "instructor" {
        "강사"
    } else {
        "학생"
    }
}

pub(super) fn submission_status_label(status: &str) -> &'static str {
    match status {
        "assigned" => "배포됨",
        "submitted" => "제출됨",
        "critiqued" => "피드백 완료",
        "revised" => "수정 제출됨",
        "passed" => "통과",
        _ => "",
    }
}

pub(super) fn is_institution_kind(value: &str) -> bool {
    matches!(value, "university" | "academy" | "public" | "online")
}

pub(super) fn is_class_role(value: &str) -> bool {
    matches!(value, "instructor" | "student")
}

pub(super) fn is_classroom_template_id(value: &str) -> bool {
    matches!(
        value,
        "webtoon-foundation" | "story-direction" | "visual-production"
    )
}

pub(super) fn is_rubric_axis(value: &str) -> bool {
    RUBRIC_AXES.contains(&value)
}

pub(super) fn is_valid_class_id(value: &str) -> bool {
    (1..=100).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(super) fn is_uuid_v1_to_8(value: &str) -> bool {
    let b = value.as_bytes();
    if b.len() != 36 {
        return false;
    }
    for (idx, &ch) in b.iter().enumerate() {
        match idx {
            8 | 13 | 18 | 23 => {
                if ch != b'-' {
                    return false;
                }
            }
            14 => {
                if !matches!(ch, b'1'..=b'8') {
                    return false;
                }
            }
            19 => {
                if !matches!(ch, b'8' | b'9' | b'a' | b'b' | b'A' | b'B') {
                    return false;
                }
            }
            _ => {
                if !ch.is_ascii_hexdigit() {
                    return false;
                }
            }
        }
    }
    true
}

/// 전각 ASCII 및 호환 공백을 표준 ASCII로 정규화(외부 크레이트 무의존 NFKC 호환 처리).
pub(super) fn nfkc_normalize(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        let code = ch as u32;
        if (0xFF01..=0xFF5E).contains(&code) {
            if let Some(mapped) = char::from_u32(code - 0xFEE0) {
                out.push(mapped);
                continue;
            }
        }
        if matches!(
            code,
            0x00A0 | 0x2000..=0x200A | 0x202F | 0x205F | 0x3000
        ) {
            out.push(' ');
        } else {
            out.push(ch);
        }
    }
    out
}

pub(super) fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

pub(super) fn is_database_text(value: &str) -> bool {
    value.chars().all(|ch| {
        let code = ch as u32;
        code >= 32 || matches!(ch, '\t' | '\n' | '\r')
    })
}

pub(super) fn normalize_bounded_text(value: Option<&Value>, max_len: usize) -> Option<String> {
    let raw = value?.as_str()?;
    let normalized = nfkc_normalize(raw);
    let trimmed = normalized.trim();
    if trimmed.is_empty() || utf16_len(trimmed) > max_len {
        return None;
    }
    Some(trimmed.to_string())
}

pub(super) fn normalize_education_name(value: Option<&Value>) -> Option<String> {
    normalize_bounded_text(value, 80)
}

pub(super) fn normalize_education_title(value: Option<&Value>) -> Option<String> {
    normalize_bounded_text(value, 160)
}

pub(super) fn normalize_education_notes(value: Option<&Value>) -> Option<String> {
    let raw = value?.as_str()?;
    let normalized = nfkc_normalize(raw);
    let trimmed = normalized.trim();
    if utf16_len(trimmed) > 1200 {
        return None;
    }
    Some(trimmed.to_string())
}

pub(super) fn strict_js_int(val: &Value) -> Option<i64> {
    match val {
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                Some(i)
            } else if let Some(u) = n.as_u64() {
                i64::try_from(u).ok()
            } else {
                let f = n.as_f64()?;
                if f.is_finite()
                    && f.fract() == 0.0
                    && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&f)
                {
                    Some(f as i64)
                } else {
                    None
                }
            }
        }
        _ => None,
    }
}

pub(super) fn strict_js_f64(val: &Value) -> Option<f64> {
    match val {
        Value::Number(n) => n.as_f64().filter(|f| f.is_finite()),
        _ => None,
    }
}

pub(super) fn has_only_keys(map: &Map<String, Value>, allowed: &[&str]) -> bool {
    map.keys().all(|k| allowed.contains(&k.as_str()))
}

pub(super) fn parse_canonical_iso_ms(raw: &str) -> Option<u64> {
    if raw.len() != 24 {
        return None;
    }
    let ms = parse_iso8601_ms(raw)?;
    let ms_u64 = u64::try_from(ms).ok()?;
    if format_iso8601_utc(ms_u64) == raw {
        Some(ms_u64)
    } else {
        None
    }
}

pub(super) fn parse_any_date_ms(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.len() == 10 && trimmed.as_bytes()[4] == b'-' && trimmed.as_bytes()[7] == b'-' {
        let expanded = format!("{trimmed}T00:00:00.000Z");
        let ms = parse_iso8601_ms(&expanded)?;
        if ms >= 0 && format_iso8601_utc(ms as u64).starts_with(trimmed) {
            return Some(ms);
        }
        return None;
    }
    parse_iso8601_ms(trimmed)
}

pub(super) fn create_invite_code() -> String {
    let mut code = String::with_capacity(INVITE_CODE_LENGTH);
    let bytes = random_bytes(INVITE_CODE_LENGTH).unwrap_or_else(|_| {
        let seed = crate::crypto::unix_timestamp_ms().to_le_bytes();
        let h = crate::crypto::sha256(&seed);
        h[..INVITE_CODE_LENGTH].to_vec()
    });
    for byte in bytes.into_iter().take(INVITE_CODE_LENGTH) {
        // 알파벳 길이가 32이므로 256의 정확한 약수여서 모듈로 편향이 없다.
        code.push(INVITE_CODE_ALPHABET[(byte & 0x1F) as usize] as char);
    }
    code
}

pub(super) fn hash_invite_code(code: &str) -> String {
    sha256_hex(code.as_bytes())
}

pub(super) struct RubricEvaluation {
    pub scores: RubricScores,
    pub total_score: u8,
    pub grade: &'static str,
}

pub(super) fn grade_rubric_scores(input: Option<&Value>) -> Option<RubricEvaluation> {
    let map = input?.as_object()?;
    let mut vals = [0_u8; 5];
    let mut total: u8 = 0;
    for (idx, axis) in RUBRIC_AXES.iter().enumerate() {
        let v = strict_js_int(map.get(*axis)?)?;
        if !(RUBRIC_AXIS_MIN..=RUBRIC_AXIS_MAX).contains(&v) {
            return None;
        }
        let score = v as u8;
        vals[idx] = score;
        total += score;
    }
    let grade = if total >= RUBRIC_GRADE_S_MIN {
        "S"
    } else if total >= RUBRIC_GRADE_A_MIN {
        "A"
    } else if total >= RUBRIC_GRADE_B_MIN {
        "B"
    } else {
        "C"
    };
    Some(RubricEvaluation {
        scores: RubricScores {
            direction_composition: vals[0],
            perspective_anatomy: vals[1],
            lineart_pressure: vals[2],
            balloon_readability: vals[3],
            finish_polish: vals[4],
        },
        total_score: total,
        grade,
    })
}

fn is_valid_string_array(val: Option<&Value>, max_items: usize, max_len: usize) -> Option<Vec<String>> {
    let arr = val?.as_array()?;
    if arr.len() > max_items {
        return None;
    }
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item.as_str()?;
        let len = utf16_len(s);
        if len == 0 || len > max_len {
            return None;
        }
        out.push(s.to_string());
    }
    Some(out)
}

pub(super) struct ValidatedLessonPlan {
    pub name: String,
    pub template_id: String,
    pub document: Value,
}

pub(super) fn validate_lesson_plan_document(
    input: &Value,
) -> Result<ValidatedLessonPlan, String> {
    let Some(map) = input.as_object() else {
        return Err("수업 계획 문서가 아니에요.".into());
    };
    if map.get("version").and_then(strict_js_int) != Some(1) {
        return Err("지원하지 않는 수업 계획 버전이에요.".into());
    }
    let Some(name) = normalize_education_name(map.get("name")) else {
        return Err("수업 계획 이름이 비어 있거나 너무 길어요.".into());
    };
    let Some(template_id) = map
        .get("templateId")
        .and_then(Value::as_str)
        .filter(|s| is_classroom_template_id(s))
    else {
        return Err("알 수 없는 수업 템플릿이에요.".into());
    };
    let Some(updated_at) = map
        .get("updatedAt")
        .and_then(Value::as_str)
        .filter(|s| parse_any_date_ms(s).is_some())
    else {
        return Err("수업 계획 갱신 시각이 올바르지 않아요.".into());
    };
    let Some(raw_weeks) = map.get("weeks").and_then(Value::as_array) else {
        return Err(format!(
            "수업 계획은 1–{MAX_WEEKS}주까지 구성할 수 있어요."
        ));
    };
    if raw_weeks.is_empty() || raw_weeks.len() > MAX_WEEKS {
        return Err(format!(
            "수업 계획은 1–{MAX_WEEKS}주까지 구성할 수 있어요."
        ));
    }
    let mut weeks = Vec::with_capacity(raw_weeks.len());
    for (idx, raw) in raw_weeks.iter().enumerate() {
        let week_num = (idx + 1) as i64;
        let Some(wmap) = raw.as_object() else {
            return Err(format!("{week_num}주차 내용이 올바르지 않아요."));
        };
        if wmap.get("week").and_then(strict_js_int) != Some(week_num) {
            return Err("주차 번호가 순서대로 이어지지 않아요.".into());
        }
        let Some(title) = normalize_bounded_text(wmap.get("title"), 160) else {
            return Err(format!("{week_num}주차 제목이 비어 있거나 너무 길어요."));
        };
        let Some(summary) = normalize_bounded_text(wmap.get("summary"), 1200) else {
            return Err(format!("{week_num}주차 설명이 너무 길어요."));
        };
        let Some(lesson_ids) = is_valid_string_array(wmap.get("lessonIds"), MAX_WEEK_ITEMS, 120)
        else {
            return Err(format!("{week_num}주차 강좌 연결이 올바르지 않아요."));
        };
        let Some(resource_ids) =
            is_valid_string_array(wmap.get("resourceIds"), MAX_WEEK_ITEMS, 120)
        else {
            return Err(format!("{week_num}주차 자료 연결이 올바르지 않아요."));
        };
        weeks.push(json!({
            "week": week_num,
            "title": title,
            "summary": summary,
            "lessonIds": lesson_ids,
            "resourceIds": resource_ids,
        }));
    }
    let Some(raw_assignments) = map.get("assignments").and_then(Value::as_array) else {
        return Err(format!(
            "수업 계획 과제는 최대 {MAX_PLAN_ASSIGNMENTS}개까지 저장할 수 있어요."
        ));
    };
    if raw_assignments.len() > MAX_PLAN_ASSIGNMENTS {
        return Err(format!(
            "수업 계획 과제는 최대 {MAX_PLAN_ASSIGNMENTS}개까지 저장할 수 있어요."
        ));
    }
    let mut assignments = Vec::with_capacity(raw_assignments.len());
    for raw in raw_assignments {
        let Some(amap) = raw.as_object() else {
            return Err("과제 항목이 올바르지 않아요.".into());
        };
        let Some(id) = amap
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty() && utf16_len(s) <= 120)
        else {
            return Err("과제 식별자가 올바르지 않아요.".into());
        };
        let Some(title) = normalize_education_title(amap.get("title")) else {
            return Err("과제 제목이 비어 있거나 너무 길어요.".into());
        };
        let Some(week) = amap.get("week").and_then(strict_js_int) else {
            return Err("과제 주차가 수업 계획 범위를 벗어났어요.".into());
        };
        if week < 1 || week > weeks.len() as i64 {
            return Err("과제 주차가 수업 계획 범위를 벗어났어요.".into());
        }
        let lesson_id: Value = match amap.get("lessonId") {
            Some(Value::Null) => Value::Null,
            Some(Value::String(s)) if utf16_len(s) <= 120 => Value::String(s.clone()),
            _ => return Err("과제 연결 강좌가 올바르지 않아요.".into()),
        };
        let Some(due_date) = amap
            .get("dueDate")
            .and_then(Value::as_str)
            .filter(|s| utf16_len(s) <= 20)
        else {
            return Err("과제 마감일이 올바르지 않아요.".into());
        };
        let Some(notes) = normalize_education_notes(amap.get("notes")) else {
            return Err("과제 안내가 너무 길어요.".into());
        };
        let Some(completed) = amap.get("completed").and_then(Value::as_bool) else {
            return Err("과제 완료 표시가 올바르지 않아요.".into());
        };
        assignments.push(json!({
            "id": id,
            "title": title,
            "week": week,
            "lessonId": lesson_id,
            "dueDate": due_date,
            "notes": notes,
            "completed": completed,
        }));
    }
    let document = json!({
        "version": 1,
        "name": name,
        "templateId": template_id,
        "weeks": weeks,
        "assignments": assignments,
        "updatedAt": updated_at,
    });
    Ok(ValidatedLessonPlan {
        name,
        template_id: template_id.to_string(),
        document,
    })
}

pub(super) fn is_canvas_id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 19 && value.bytes().all(|b| b.is_ascii_digit())
}

pub(super) fn is_canvas_criterion_id(value: &str) -> bool {
    let len = utf16_len(value);
    (1..=128).contains(&len) && !value.chars().any(char::is_whitespace)
}

pub(super) fn is_canvas_rubric_points_possible(value: f64) -> bool {
    value.is_finite() && (CANVAS_RUBRIC_POINTS_MIN..=CANVAS_RUBRIC_POINTS_MAX).contains(&value)
}

fn is_forbidden_public_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    a == 0
        || a == 10
        || a == 127
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 169 && b == 254)
        || (a == 100 && (64..=127).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 198 && (b == 18 || b == 19))
        || a >= 224
}

fn is_forbidden_public_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || ip.is_unique_local()
        || ip.is_unicast_link_local()
    {
        return true;
    }
    if let Some(v4) = ip.to_ipv4() {
        return is_forbidden_public_ipv4(v4);
    }
    let s = ip.segments();
    (s[0] == 0x0064 && s[1] == 0xff9b)
        || (s[0] == 0x2001 && (s[1] == 0x0db8 || s[1] == 0))
        || (s[0] & 0xffc0) == 0xfec0
}

pub(super) fn is_canvas_base_url(value: &str) -> bool {
    if value.is_empty() || value.len() > 200 {
        return false;
    }
    let Some(rest) = value.strip_prefix("https://") else {
        return false;
    };
    if rest.is_empty() || rest.bytes().any(|b| matches!(b, b'/' | b'?' | b'#')) {
        return false;
    }
    let Ok(parsed) = Url::parse(value) else {
        return false;
    };
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some()
    {
        return false;
    }
    match parsed.host() {
        Some(Host::Domain(dom)) => {
            let host = dom.trim_end_matches('.').to_ascii_lowercase();
            if host.is_empty()
                || !host.contains('.')
                || host == "localhost"
                || host.ends_with(".localhost")
                || host.ends_with(".local")
                || host.ends_with(".internal")
                || host.ends_with(".localdomain")
                || host == "metadata.google.internal"
                || host == "metadata.goog"
            {
                return false;
            }
            if let Ok(IpAddr::V4(v4)) = host.parse::<IpAddr>() {
                return !is_forbidden_public_ipv4(v4);
            }
            true
        }
        Some(Host::Ipv4(v4)) => !is_forbidden_public_ipv4(v4),
        Some(Host::Ipv6(v6)) => {
            let _ = is_forbidden_public_ipv6(v6);
            false
        }
        None => false,
    }
}

pub(super) fn base64_std_decode(raw: &str) -> Option<Vec<u8>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity((bytes.len() * 3) / 4);
    let mut i = 0;
    let mut seen_pad = false;
    while i < bytes.len() {
        if seen_pad {
            return None;
        }
        let rem = bytes.len() - i;
        let b0 = b64_std_val(bytes[i])?;
        let b1 = b64_std_val(*bytes.get(i + 1)?)?;
        out.push((b0 << 2) | (b1 >> 4));
        if rem > 2 {
            let c2 = bytes[i + 2];
            if c2 == b'=' {
                if rem != 4 || bytes[i + 3] != b'=' {
                    return None;
                }
                seen_pad = true;
            } else {
                let b2 = b64_std_val(c2)?;
                out.push(((b1 & 0x0F) << 4) | (b2 >> 2));
                if rem > 3 {
                    let c3 = bytes[i + 3];
                    if c3 == b'=' {
                        if rem != 4 {
                            return None;
                        }
                        seen_pad = true;
                    } else {
                        let b3 = b64_std_val(c3)?;
                        out.push(((b2 & 0x03) << 6) | b3);
                    }
                }
            }
        }
        i += 4;
    }
    Some(out)
}

fn b64_std_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

pub(super) fn format_clean_f64(value: f64) -> String {
    if value.fract() == 0.0 && value.abs() < 1e15 {
        format!("{}", value as i64)
    } else {
        format!("{value}")
    }
}

pub(super) fn encode_form_urlencoded(pairs: &[(&str, String)]) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::new();
    for (idx, (k, v)) in pairs.iter().enumerate() {
        if idx > 0 {
            out.push('&');
        }
        push_form_part(&mut out, k, HEX);
        out.push('=');
        push_form_part(&mut out, v, HEX);
    }
    out
}

fn push_form_part(out: &mut String, raw: &str, hex: &[u8; 16]) {
    for &b in raw.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'*') {
            out.push(b as char);
        } else if b == b' ' {
            out.push('+');
        } else {
            out.push('%');
            out.push(hex[(b >> 4) as usize] as char);
            out.push(hex[(b & 0x0F) as usize] as char);
        }
    }
}
