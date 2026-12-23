#![forbid(unsafe_code)]
//! 제작 변경 요청 데이터 검증·정규화·URL/근거 검사(`@toonstudio/contracts/admin-production-change`).

use std::collections::{BTreeMap, HashSet};

use serde_json::{json, Map, Value};
use url::Url;

use crate::crypto::{parse_iso8601_ms, sha256_hex};
use crate::routes::me_validation::is_valid_uuid;

pub const PRODUCTION_CHANGE_RECORD_MAX_BYTES: usize = 2 * 1024 * 1024;
const CAPTURE_PREFIX: &str = "/api/admin/production-changes/captures/";

pub const STATUSES: &[&str] = &[
    "draft",
    "submitted",
    "analysis",
    "review",
    "approved",
    "rejected",
    "scheduled",
    "applied",
    "verified",
    "closed",
];

#[derive(Debug, Clone)]
pub struct WorkflowActor {
    pub user_id: String,
    pub display_name: String,
}

pub fn canonical_json(value: &Value) -> Value {
    match value {
        Value::Array(arr) => Value::Array(arr.iter().map(canonical_json).collect()),
        Value::Object(obj) => {
            let sorted: BTreeMap<String, Value> = obj
                .iter()
                .map(|(k, v)| (k.clone(), canonical_json(v)))
                .collect();
            let mut out = Map::with_capacity(sorted.len());
            for (k, v) in sorted {
                out.insert(k, v);
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub fn canonical_digest(value: &Value) -> String {
    let serialized = serde_json::to_string(&canonical_json(value)).unwrap_or_default();
    sha256_hex(serialized.as_bytes())
}

fn check_text(v: &Value, max: usize, min: usize) -> Result<String, String> {
    let trimmed = v
        .as_str()
        .ok_or_else(|| "문자열이 필요해요.".to_string())?
        .trim();
    if trimmed.contains('\0') {
        return Err("저장할 수 없는 문자가 있어요. 복사한 내용을 확인해 주세요.".into());
    }
    let len = trimmed.encode_utf16().count();
    if len < min || len > max {
        return Err(format!("최대 {max}자까지 입력할 수 있어요."));
    }
    Ok(trimmed.to_string())
}

fn exact_keys<'a>(v: &'a Value, allowed: &[&str]) -> Result<&'a Map<String, Value>, String> {
    let obj = v.as_object().ok_or_else(|| "객체가 필요해요.".to_string())?;
    if obj.len() != allowed.len() || !allowed.iter().all(|k| obj.contains_key(*k)) {
        return Err("허용되지 않는 필드가 포함되어 있어요.".into());
    }
    Ok(obj)
}

fn check_enum(v: &Value, choices: &[&str]) -> Result<String, String> {
    let s = v.as_str().ok_or_else(|| "유효한 선택값이 필요해요.".to_string())?;
    if choices.contains(&s) {
        Ok(s.to_string())
    } else {
        Err("지원하지 않는 값이에요.".into())
    }
}

pub fn is_safe_url(value: &str) -> bool {
    if value.is_empty() || value.strip_prefix(CAPTURE_PREFIX).is_some_and(is_valid_uuid) {
        return true;
    }
    if value.contains('\\') || value.chars().any(|c| (c as u32) <= 32 || (c as u32) == 127) {
        return false;
    }
    Url::parse(value).is_ok_and(|u| {
        matches!(u.scheme(), "https" | "http")
            && u.host().is_some()
            && u.username().is_empty()
            && u.password().is_none()
    })
}

fn check_url(v: &Value) -> Result<String, String> {
    let s = check_text(v, 2048, 0)?;
    if !is_safe_url(&s) {
        return Err("http(s) 링크 또는 업로드한 캡처 경로만 사용할 수 있어요.".into());
    }
    Ok(s)
}

pub fn parse_strict_datetime_ms(raw: &str) -> Option<i64> {
    if raw.len() > 40 || !raw.is_ascii() {
        return None;
    }
    let day = raw.get(..10)?;
    if &day[4..5] != "-" || &day[7..8] != "-" {
        return None;
    }
    let (y, m, d): (u32, u32, u32) = (
        day[..4].parse().ok()?,
        day[5..7].parse().ok()?,
        day[8..10].parse().ok()?,
    );
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let max_d = match m {
        2 => 28 + u32::from(leap),
        4 | 6 | 9 | 11 => 30,
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        _ => return None,
    };
    if d == 0 || d > max_d {
        return None;
    }
    parse_iso8601_ms(raw)
}

fn check_opt_date(v: &Value) -> Result<String, String> {
    let s = check_text(v, 40, 0)?;
    if !s.is_empty() && parse_strict_datetime_ms(&s).is_none() {
        return Err("실제로 존재하는 날짜와 시간대를 입력해 주세요.".into());
    }
    Ok(s)
}

fn check_side(v: &Value) -> Result<Value, String> {
    let o = exact_keys(
        v,
        &[
            "baseRevision",
            "revision",
            "author",
            "observedAt",
            "summary",
            "captureUrl",
        ],
    )?;
    Ok(json!({
        "baseRevision": check_text(&o["baseRevision"], 240, 0)?,
        "revision": check_text(&o["revision"], 240, 0)?,
        "author": check_text(&o["author"], 240, 0)?,
        "observedAt": check_opt_date(&o["observedAt"])?,
        "summary": check_text(&o["summary"], 8000, 0)?,
        "captureUrl": check_url(&o["captureUrl"])?,
    }))
}

pub fn has_resolution_evidence(summary: &str) -> bool {
    let bytes = summary.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let rest = &summary[i..];
        let matched = rest.get(..8).is_some_and(|p| p.eq_ignore_ascii_case("https://"))
            || rest.get(..7).is_some_and(|p| p.eq_ignore_ascii_case("http://"))
            || rest
                .get(..CAPTURE_PREFIX.len())
                .is_some_and(|p| p.eq_ignore_ascii_case(CAPTURE_PREFIX));
        if matched {
            let preceded = summary[..i]
                .chars()
                .next_back()
                .is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '/');
            let end = rest
                .find(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '\''))
                .unwrap_or(rest.len());
            if !preceded {
                let candidate = rest[..end].trim_end_matches([
                    ')', ']', '}', '>', '.', ',', '!', '?', ';', ':', '…', '。', '、', '*', '`',
                ]);
                if !candidate.is_empty() && is_safe_url(candidate) {
                    return true;
                }
            }
            i += end.max(1);
        } else {
            i += rest.chars().next().map_or(1, char::len_utf8);
        }
    }
    false
}

pub fn validate_data(input: &Value, now_ms: i64) -> Result<Value, String> {
    let o = exact_keys(
        input,
        &[
            "title", "description", "project", "episode", "assets", "baseRevision", "owner",
            "impact", "nextAction", "notes", "links", "requestedActions", "conflictState",
            "conflict", "application", "verification",
        ],
    )?;
    let req_act = exact_keys(&o["requestedActions"], &["code", "deploy", "data"])?;
    let (ra_code, ra_deploy, ra_data) = (
        req_act["code"].as_bool().ok_or("requestedActions.code")?,
        req_act["deploy"].as_bool().ok_or("requestedActions.deploy")?,
        req_act["data"].as_bool().ok_or("requestedActions.data")?,
    );

    let mut observations: Vec<(&str, String)> = Vec::new();
    let links_raw = o["links"].as_array().ok_or("links")?;
    if links_raw.len() > 100 {
        return Err("links는 최대 100개까지 입력할 수 있어요.".into());
    }
    let mut link_ids = HashSet::new();
    let mut links = Vec::with_capacity(links_raw.len());
    for item in links_raw {
        let lo = exact_keys(item, &["id", "title", "url", "observedAt"])?;
        let lid = check_text(&lo["id"], 100, 1)?;
        if !link_ids.insert(lid.clone()) {
            return Err("같은 목록 안에서 항목 ID가 중복될 수 없어요.".into());
        }
        let obs = check_opt_date(&lo["observedAt"])?;
        observations.push(("근거 확인", obs.clone()));
        links.push(json!({
            "id": lid,
            "title": check_text(&lo["title"], 240, 0)?,
            "url": check_url(&lo["url"])?,
            "observedAt": obs,
        }));
    }

    let cf = exact_keys(
        &o["conflict"],
        &[
            "local", "remote", "visualDiff", "structuralDiff", "impactScope", "publishingImpact",
            "cause", "method", "resolutionNotes", "resolvedBy", "resolvedAt", "resolutionEvidence",
            "resultRevision",
        ],
    )?;
    let local = check_side(&cf["local"])?;
    let remote = check_side(&cf["remote"])?;
    observations.push(("로컬 확인", local["observedAt"].as_str().unwrap_or("").into()));
    observations.push(("원격 확인", remote["observedAt"].as_str().unwrap_or("").into()));
    let sdiff_raw = cf["structuralDiff"].as_array().ok_or("structuralDiff")?;
    if sdiff_raw.len() > 100 {
        return Err("structuralDiff는 최대 100개까지 입력할 수 있어요.".into());
    }
    let mut sdiff_ids = HashSet::new();
    let mut sdiff = Vec::with_capacity(sdiff_raw.len());
    for row in sdiff_raw {
        let ro = exact_keys(row, &["id", "path", "local", "remote", "note"])?;
        let rid = check_text(&ro["id"], 100, 1)?;
        if !sdiff_ids.insert(rid.clone()) {
            return Err("같은 목록 안에서 항목 ID가 중복될 수 없어요.".into());
        }
        sdiff.push(json!({
            "id": rid,
            "path": check_text(&ro["path"], 240, 0)?,
            "local": check_text(&ro["local"], 4000, 0)?,
            "remote": check_text(&ro["remote"], 4000, 0)?,
            "note": check_text(&ro["note"], 4000, 0)?,
        }));
    }
    let resolved_at = check_opt_date(&cf["resolvedAt"])?;
    observations.push(("충돌 해결", resolved_at.clone()));

    let app = exact_keys(
        &o["application"],
        &[
            "scheduledAt", "scheduleNote", "appliedAt", "appliedBy", "resultRevision",
            "evidenceUrl", "notes",
        ],
    )?;
    let applied_at = check_opt_date(&app["appliedAt"])?;
    observations.push(("실제 적용", applied_at.clone()));

    let ver = exact_keys(
        &o["verification"],
        &[
            "beforeCaptureUrl", "beforeCapturedAt", "beforeRevision", "afterCaptureUrl",
            "afterCapturedAt", "afterRevision", "tests", "result", "regression", "verifiedBy",
            "verifiedAt", "targetRevision", "summary", "unknowns", "unknownsReviewed",
            "freshnessHours",
        ],
    )?;
    let before_cap_at = check_opt_date(&ver["beforeCapturedAt"])?;
    let after_cap_at = check_opt_date(&ver["afterCapturedAt"])?;
    let verified_at = check_opt_date(&ver["verifiedAt"])?;
    observations.push(("변경 전 캡처", before_cap_at.clone()));
    observations.push(("변경 후 캡처", after_cap_at.clone()));
    observations.push(("검증 확인", verified_at.clone()));
    let tests_raw = ver["tests"].as_array().ok_or("tests")?;
    if tests_raw.len() > 100 {
        return Err("tests는 최대 100개까지 입력할 수 있어요.".into());
    }
    let mut test_ids = HashSet::new();
    let mut tests = Vec::with_capacity(tests_raw.len());
    for t in tests_raw {
        let to = exact_keys(
            t,
            &["id", "name", "result", "url", "ranAt", "revision", "required"],
        )?;
        let tid = check_text(&to["id"], 100, 1)?;
        if !test_ids.insert(tid.clone()) {
            return Err("같은 목록 안에서 항목 ID가 중복될 수 없어요.".into());
        }
        let ran_at = check_opt_date(&to["ranAt"])?;
        observations.push(("테스트 실행", ran_at.clone()));
        tests.push(json!({
            "id": tid,
            "name": check_text(&to["name"], 240, 0)?,
            "result": check_enum(&to["result"], &["unknown", "pass", "fail", "partial"])?,
            "url": check_url(&to["url"])?,
            "ranAt": ran_at,
            "revision": check_text(&to["revision"], 240, 0)?,
            "required": to["required"].as_bool().ok_or("test.required")?,
        }));
    }
    let freshness_hours = ver["freshnessHours"]
        .as_u64()
        .filter(|n| (1..=720).contains(n))
        .ok_or("freshnessHours")?;

    for (label, ts) in &observations {
        if !ts.is_empty() && parse_strict_datetime_ms(ts).is_some_and(|ms| ms > now_ms) {
            return Err(format!("{label} 시각은 미래일 수 없어요."));
        }
    }

    Ok(json!({
        "title": check_text(&o["title"], 180, 0)?,
        "description": check_text(&o["description"], 8000, 0)?,
        "project": check_text(&o["project"], 240, 0)?,
        "episode": check_text(&o["episode"], 240, 0)?,
        "assets": check_text(&o["assets"], 4000, 0)?,
        "baseRevision": check_text(&o["baseRevision"], 240, 0)?,
        "owner": check_text(&o["owner"], 240, 0)?,
        "impact": check_enum(&o["impact"], &["unknown", "low", "medium", "high", "critical"])?,
        "nextAction": check_text(&o["nextAction"], 4000, 0)?,
        "notes": check_text(&o["notes"], 16000, 0)?,
        "links": links,
        "requestedActions": { "code": ra_code, "deploy": ra_deploy, "data": ra_data },
        "conflictState": check_enum(&o["conflictState"], &["unknown", "none", "open", "resolved"])?,
        "conflict": {
            "local": local, "remote": remote,
            "visualDiff": check_text(&cf["visualDiff"], 8000, 0)?,
            "structuralDiff": sdiff,
            "impactScope": check_text(&cf["impactScope"], 8000, 0)?,
            "publishingImpact": check_enum(&cf["publishingImpact"], &["unknown", "none", "republish", "review"])?,
            "cause": check_text(&cf["cause"], 8000, 0)?,
            "method": check_enum(&cf["method"], &["unknown", "local", "remote", "manual", "merge"])?,
            "resolutionNotes": check_text(&cf["resolutionNotes"], 8000, 0)?,
            "resolvedBy": check_text(&cf["resolvedBy"], 240, 0)?,
            "resolvedAt": resolved_at,
            "resolutionEvidence": check_url(&cf["resolutionEvidence"])?,
            "resultRevision": check_text(&cf["resultRevision"], 240, 0)?,
        },
        "application": {
            "scheduledAt": check_opt_date(&app["scheduledAt"])?,
            "scheduleNote": check_text(&app["scheduleNote"], 4000, 0)?,
            "appliedAt": applied_at,
            "appliedBy": check_text(&app["appliedBy"], 240, 0)?,
            "resultRevision": check_text(&app["resultRevision"], 240, 0)?,
            "evidenceUrl": check_url(&app["evidenceUrl"])?,
            "notes": check_text(&app["notes"], 8000, 0)?,
        },
        "verification": {
            "beforeCaptureUrl": check_url(&ver["beforeCaptureUrl"])?,
            "beforeCapturedAt": before_cap_at,
            "beforeRevision": check_text(&ver["beforeRevision"], 240, 0)?,
            "afterCaptureUrl": check_url(&ver["afterCaptureUrl"])?,
            "afterCapturedAt": after_cap_at,
            "afterRevision": check_text(&ver["afterRevision"], 240, 0)?,
            "tests": tests,
            "result": check_enum(&ver["result"], &["unknown", "pass", "fail", "partial"])?,
            "regression": check_enum(&ver["regression"], &["unknown", "none", "found", "resolved"])?,
            "verifiedBy": check_text(&ver["verifiedBy"], 240, 0)?,
            "verifiedAt": verified_at,
            "targetRevision": check_text(&ver["targetRevision"], 240, 0)?,
            "summary": check_text(&ver["summary"], 8000, 0)?,
            "unknowns": check_text(&ver["unknowns"], 8000, 0)?,
            "unknownsReviewed": ver["unknownsReviewed"].as_bool().ok_or("unknownsReviewed")?,
            "freshnessHours": freshness_hours,
        },
    }))
}

pub fn valid_stored_record(record: &Value) -> bool {
    let (Some(id), Some(version), Some(scope_ver), Some(status), Some(history)) = (
        record["id"].as_str(),
        record["version"].as_u64(),
        record["scopeVersion"].as_u64(),
        record["status"].as_str(),
        record["history"].as_array(),
    ) else {
        return false;
    };
    is_valid_uuid(id)
        && version > 0
        && scope_ver > 0
        && scope_ver <= version
        && STATUSES.contains(&status)
        && history.len() == version as usize
        && history.last().is_some_and(|e| e["to"] == status)
        && serde_json::to_vec(record).is_ok_and(|b| b.len() <= PRODUCTION_CHANGE_RECORD_MAX_BYTES)
}
