#![forbid(unsafe_code)]
//! 관리자 작업 보드(`/api/admin/workspaces/toonstudio*`) JSON 경계·근거·아카이브 원문 검증.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde_json::{Map, Value};
use url::Url;

use crate::crypto::{parse_iso8601_ms, sha256_hex};

pub const MAX_WORKSPACE_BYTES: usize = 12 * 1024 * 1024;
pub const MAX_JSON_DEPTH: usize = 40;
pub const MAX_JSON_NODES: usize = 250_000;
const MAX_STRING_LEN: usize = 2_000_000;
const MAX_ARRAY_LEN: usize = 5_000;

const MODULES: &[&str] = &["coordination", "business", "cloud", "nestjs", "dependency", "ai"];
const STATUSES: &[&str] = &["초안", "검토 필요", "근거 확인 중", "보완 완료", "승인 대기", "최종 확인"];
const FACT_STATUSES: &[&str] = &["미확인", "확인 중", "확인", "상충", "제외"];
const CLAIM_KINDS: &[&str] = &["일반", "숫자", "시장 규모", "매출 전망", "비교"];
const APPROVAL_TYPES: &[&str] = &["코드 수정", "외부 제출", "계정 설정 변경", "외부 배포"];
const EXECUTION_CATEGORIES: &[&str] = &[
    "코드 수정", "원격 푸시", "푸시", "PR 병합", "main 병합", "병합", "외부 제출", "외부 배포",
    "운영 배포", "계정 설정 변경", "계정·인프라 변경", "운영 데이터 변경", "CI 실행",
    "런타임 검증 실행",
];

pub fn canonical_json(v: &Value) -> Value {
    match v {
        Value::Array(a) => Value::Array(a.iter().map(canonical_json).collect()),
        Value::Object(o) => {
            let sorted: BTreeMap<String, Value> =
                o.iter().map(|(k, val)| (k.clone(), canonical_json(val))).collect();
            let mut out = Map::with_capacity(sorted.len());
            for (k, val) in sorted {
                out.insert(k, val);
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub fn workspace_digest(v: &Value) -> String {
    let serialized = serde_json::to_string(&canonical_json(v)).unwrap_or_default();
    sha256_hex(serialized.as_bytes())
}

pub fn workspace_json_bounds(v: &Value, max_bytes: usize) -> Result<(), String> {
    fn visit(val: &Value, depth: usize, nodes: &mut usize, extra_num: &mut usize) -> Result<(), String> {
        *nodes += 1;
        if *nodes > MAX_JSON_NODES || depth > MAX_JSON_DEPTH {
            return Err("자료의 항목 수나 중첩이 허용 범위를 넘었어요.".into());
        }
        match val {
            Value::Null | Value::Bool(_) => Ok(()),
            Value::Number(n) => {
                if let Some(f) = n.as_f64() {
                    if !f.is_finite() {
                        return Err("일반 JSON 값만 사용할 수 있어요.".into());
                    }
                    let abs = f.abs();
                    if abs >= 1e21 {
                        let exp = abs.log10().floor().clamp(0.0, 400.0) as usize;
                        *extra_num = extra_num.saturating_add(exp);
                    }
                }
                Ok(())
            }
            Value::String(s) => {
                if s.encode_utf16().count() > MAX_STRING_LEN {
                    return Err("텍스트가 너무 길어요.".into());
                }
                Ok(())
            }
            Value::Array(arr) => {
                if arr.len() > MAX_ARRAY_LEN {
                    return Err("배열 항목이 너무 많아요.".into());
                }
                for item in arr {
                    visit(item, depth + 1, nodes, extra_num)?;
                }
                Ok(())
            }
            Value::Object(obj) => {
                for (k, item) in obj {
                    if matches!(k.as_str(), "__proto__" | "constructor" | "prototype") {
                        return Err("허용되지 않는 객체 속성이 있어요.".into());
                    }
                    visit(item, depth + 1, nodes, extra_num)?;
                }
                Ok(())
            }
        }
    }
    let (mut nodes, mut extra_num) = (0usize, 0usize);
    visit(v, 0, &mut nodes, &mut extra_num)?;
    let compact = serde_json::to_vec(v).map_or(usize::MAX, |b| b.len());
    let pretty = serde_json::to_vec_pretty(v).map_or(usize::MAX, |b| b.len());
    if compact.saturating_add(extra_num) > max_bytes || pretty > max_bytes {
        return Err("작업 자료는 12MiB 이하여야 해요.".into());
    }
    Ok(())
}

pub fn workspace_safe_url(raw: &str) -> bool {
    Url::parse(raw).is_ok_and(|u| {
        matches!(u.scheme(), "https" | "http")
            && u.host().is_some()
            && u.username().is_empty()
            && u.password().is_none()
    })
}

fn is_valid_calendar_day(day: &str) -> bool {
    let b = day.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' { return false; }
    let (Ok(y), Ok(m), Ok(d)) = (
        day[..4].parse::<u32>(), day[5..7].parse::<u32>(), day[8..10].parse::<u32>(),
    ) else { return false };
    let leap = y.is_multiple_of(4) && (!y.is_multiple_of(100) || y.is_multiple_of(400));
    let max_d = match m {
        2 => 28 + u32::from(leap),
        4 | 6 | 9 | 11 => 30,
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        _ => return false,
    };
    (1..=max_d).contains(&d)
}

pub fn workspace_date_ms(raw: &str) -> Option<i64> {
    if !raw.is_ascii() || !(10..=100).contains(&raw.len()) || !is_valid_calendar_day(&raw[..10]) {
        return None;
    }
    let day = &raw[..10];
    if raw.len() == 10 { return parse_iso8601_ms(&format!("{day}T00:00:00+09:00")); }
    if raw.as_bytes()[10] != b'T' { return None; }
    let tail = &raw[11..];
    let tz_pos = tail.find(['Z', '+', '-']).unwrap_or(tail.len());
    let (time_p, tz_p) = tail.split_at(tz_pos);
    let time_norm = if time_p.len() == 5 { format!("{time_p}:00") } else { time_p.to_string() };
    let tz_norm = if tz_p.is_empty() { "+09:00" } else { tz_p };
    parse_iso8601_ms(&format!("{day}T{time_norm}{tz_norm}"))
}

fn is_sha40(s: &str) -> bool { s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()) }

fn is_valid_id(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=150).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'.' | b':' | b'-'))
}

fn is_workspace_numeric(v: &Value) -> bool {
    match v {
        Value::Number(n) => n.as_f64().is_some_and(f64::is_finite),
        Value::String(s) => {
            let t = s.trim();
            let body = t.strip_prefix(['+', '-']).unwrap_or(t);
            if body.is_empty() {
                return false;
            }
            let (int_p, frac_p) = body.split_once('.').unwrap_or((body, ""));
            if (body.contains('.') && frac_p.is_empty()) || !frac_p.bytes().all(|b| b.is_ascii_digit()) {
                return false;
            }
            if int_p.is_empty() {
                return !frac_p.is_empty();
            }
            if int_p.contains(',') {
                let mut groups = int_p.split(',');
                let first = groups.next().unwrap_or("");
                (1..=3).contains(&first.len())
                    && first.bytes().all(|b| b.is_ascii_digit())
                    && groups.all(|g| g.len() == 3 && g.bytes().all(|b| b.is_ascii_digit()))
            } else {
                int_p.bytes().all(|b| b.is_ascii_digit())
            }
        }
        _ => false,
    }
}

fn normalized_url(raw: &str) -> String {
    let Ok(mut u) = Url::parse(raw) else { return raw.to_string() };
    u.set_fragment(None);
    let mut pairs: Vec<(String, String)> = u
        .query_pairs()
        .filter(|(k, _)| {
            let low = k.to_ascii_lowercase();
            !low.starts_with("utm_") && low != "fbclid" && low != "gclid"
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    pairs.sort();
    if pairs.is_empty() {
        u.set_query(None);
    } else {
        let mut ser = u.query_pairs_mut();
        ser.clear();
        for (k, v) in pairs {
            ser.append_pair(&k, &v);
        }
    }
    u.to_string().trim_end_matches('/').to_string()
}

fn normalized_title(raw: &str) -> String {
    raw.chars()
        .filter(|c| !c.is_whitespace() && !c.is_ascii_punctuation())
        .flat_map(char::to_lowercase)
        .collect()
}

pub fn workspace_evidence_issues(rec: &Value, now_ms: i64) -> Vec<String> {
    let mut errs = Vec::new();
    let s = |k: &str| rec[k].as_str().unwrap_or("");
    let is_claim = s("recordType") == "claim";
    if is_claim && s("text").trim().is_empty() {
        errs.push("검증할 주장 원문이 필요해요.".into());
    }
    if s("sourceTitle").trim().is_empty() {
        errs.push("원문 출처·위치가 필요해요.".into());
    }
    if !workspace_safe_url(s("sourceUrl")) {
        errs.push("원문 근거 링크가 필요해요.".into());
    }
    if is_claim && s("quote").trim().is_empty() {
        errs.push("원문 인용 또는 쪽수·섹션이 필요해요.".into());
    }
    if is_claim && s("sourceDate").is_empty() {
        errs.push("원문 기준일이 필요해요.".into());
    }
    let verified = workspace_date_ms(s("verifiedAt"));
    if verified.is_none_or(|ms| ms > now_ms) {
        errs.push("현재 또는 과거의 유효한 검증일이 필요해요.".into());
    }
    if let (Some(src), Some(ver)) = (workspace_date_ms(s("sourceDate")), verified) {
        if src > ver {
            errs.push("검증일은 원문 기준일보다 빠를 수 없어요.".into());
        }
    }
    if s("reviewer").trim().is_empty() {
        errs.push("검증자를 기록하세요.".into());
    }
    if s("verificationNote").trim().is_empty() {
        errs.push("원문 대조 결과를 기록하세요.".into());
    }
    let kind = s("kind");
    if matches!(kind, "숫자" | "시장 규모" | "매출 전망") {
        let val = &rec["value"];
        if val.is_null() || val.as_str() == Some("") || !is_workspace_numeric(val) {
            errs.push("확인된 수치가 필요해요. 미확인을 0으로 대체하지 마세요.".into());
        }
        if s("unit").trim().is_empty() || s("period").trim().is_empty() || s("scope").trim().is_empty() {
            errs.push("단위·기간·조사 범위를 기록하세요.".into());
        }
    }
    if matches!(kind, "시장 규모" | "매출 전망" | "비교") {
        if !workspace_safe_url(s("secondSourceUrl")) || s("secondSourceTitle").trim().is_empty() {
            errs.push("교차검증할 두 번째 원출처가 필요해요.".into());
        }
        if normalized_url(s("sourceUrl")) == normalized_url(s("secondSourceUrl"))
            || normalized_title(s("sourceTitle")) == normalized_title(s("secondSourceTitle"))
        {
            errs.push("같은 원출처를 독립 출처로 사용할 수 없어요.".into());
        }
        let indep = s("verificationNote")
            .lines()
            .find_map(|line| {
                let pos = line.find("독립성")?;
                let rest = line[pos + "독립성".len()..].trim_start();
                rest.strip_prefix(':').or_else(|| rest.strip_prefix('：')).map(str::trim)
            })
            .unwrap_or("");
        let compact: String = indep.chars().filter(|c| !c.is_whitespace()).collect();
        if compact.chars().count() < 8
            || ["미확인", "확인필요", "확인하지", "미검증", "불명확"]
                .iter()
                .any(|w| compact.contains(w))
        {
            errs.push("검증 메모에 독립성: 발행기관·조사자료 대조 근거를 기록하세요.".into());
        }
        if s("scope").trim().is_empty() {
            errs.push("제품·버전·환경 또는 조사 범위를 기록하세요.".into());
        }
    }
    if kind == "매출 전망" && (s("formula").trim().is_empty() || s("assumptions").trim().is_empty()) {
        errs.push("매출 전망의 산식과 입력 가정을 기록하세요.".into());
    }
    errs
}

fn validate_record(rec: &Value, path: &str, now_ms: i64, errs: &mut Vec<String>) {
    let Some(o) = rec.as_object() else {
        errs.push(format!("{path}: 일반 JSON 객체가 필요해요."));
        return;
    };
    let check_s = |k: &str, max: usize, req: bool, e: &mut Vec<String>| -> String {
        match o.get(k).and_then(Value::as_str) {
            Some(s) if s.encode_utf16().count() <= max && (!req || !s.trim().is_empty()) => s.to_string(),
            _ => {
                if e.len() < 100 {
                    e.push(format!("{path}.{k}: 유효한 {max}자 이하 문자열이 필요해요."));
                }
                String::new()
            }
        }
    };
    if !is_valid_id(&check_s("id", 150, true, errs)) {
        errs.push(format!("{path}.id: ID 형식이 올바르지 않아요."));
    }
    if !o.get("module").and_then(Value::as_str).is_some_and(|m| MODULES.contains(&m)) {
        errs.push(format!("{path}.module: 지원하지 않는 값이에요."));
    }
    if !matches!(o.get("recordType").and_then(Value::as_str), Some("task" | "claim" | "operation")) {
        errs.push(format!("{path}.recordType: 지원하지 않는 값이에요."));
    }
    let _ = check_s("title", 30_000, true, errs);
    let status = o.get("status").and_then(Value::as_str).unwrap_or("");
    let fact = o.get("factStatus").and_then(Value::as_str).unwrap_or("");
    if !STATUSES.contains(&status) {
        errs.push(format!("{path}.status: 지원하지 않는 값이에요."));
    }
    if !FACT_STATUSES.contains(&fact) {
        errs.push(format!("{path}.factStatus: 지원하지 않는 값이에요."));
    }
    if !o.get("kind").and_then(Value::as_str).is_some_and(|k| CLAIM_KINDS.contains(&k)) {
        errs.push(format!("{path}.kind: 지원하지 않는 값이에요."));
    }
    for k in [
        "taskId", "project", "category", "owner", "assignment", "nextAction", "notes", "text",
        "unit", "period", "scope", "sourceTitle", "quote", "secondSourceTitle", "reviewer",
        "verificationNote", "formula", "assumptions", "approvalReason",
    ] {
        let _ = check_s(k, 30_000, false, errs);
    }
    for k in ["sourceUrl", "secondSourceUrl"] {
        let u = check_s(k, 4_000, false, errs);
        if !u.is_empty() && !workspace_safe_url(&u) {
            errs.push(format!("{path}.{k}: 사용자 정보가 없는 HTTP(S) 주소가 필요해요."));
        }
    }
    for k in ["sourceDate", "verifiedAt"] {
        let d = check_s(k, 100, false, errs);
        if !d.is_empty() && workspace_date_ms(&d).is_none_or(|ms| ms > now_ms + 5_000) {
            errs.push(format!("{path}.{k}: 유효한 날짜가 필요하며 검증일은 미래일 수 없어요."));
        }
    }
    for k in ["localSha", "remoteSha", "mainSha", "deployedSha"] {
        let sha = check_s(k, 30_000, false, errs);
        if !sha.is_empty() && !is_sha40(&sha) {
            errs.push(format!("{path}.{k}: 전체 40자리 SHA가 필요해요."));
        }
    }
    if !o.get("freshnessDays").and_then(Value::as_u64).is_some_and(|n| (1..=365).contains(&n)) {
        errs.push(format!("{path}.freshnessDays: 1~365 정수가 필요해요."));
    }
    if o.get("value").is_none_or(|val| !val.is_null() && !is_workspace_numeric(val)) {
        errs.push(format!("{path}.value: 수치가 미확인이면 null이어야 해요."));
    }
    let approval_only = o.get("approvalOnly").and_then(Value::as_bool);
    if approval_only.is_none() {
        errs.push(format!("{path}.approvalOnly: 참/거짓 값이 필요해요."));
    }
    match o.get("origin") {
        Some(Value::Null) => {}
        Some(Value::Object(orig)) => {
            if !orig.get("importId").and_then(Value::as_str).is_some_and(is_valid_id)
                || !orig.get("sourceId").is_some_and(Value::is_string)
                || !orig.get("sourceRecordId").is_some_and(Value::is_string)
                || !orig.contains_key("raw")
            {
                errs.push(format!("{path}.origin: 원문 연결 형식이 올바르지 않아요."));
            }
        }
        _ => errs.push(format!("{path}.origin: 일반 JSON 객체 또는 null이 필요해요.")),
    }
    let cat = o.get("category").and_then(Value::as_str).unwrap_or("");
    let exec_cat = EXECUTION_CATEGORIES.contains(&cat);
    if (approval_only == Some(true) || exec_cat) && status != "승인 대기" {
        errs.push(format!("{path}: 외부 실행 항목은 승인 대기로만 관리해요."));
    }
    if exec_cat && approval_only != Some(true) {
        errs.push(format!("{path}: 외부 실행 범주는 승인 전용이어야 해요."));
    }
    if fact == "제외" && o.get("notes").and_then(Value::as_str).unwrap_or("").trim().is_empty() {
        errs.push(format!("{path}: 제외 사유를 메모에 기록하세요."));
    }
    if fact == "확인" {
        for issue in workspace_evidence_issues(rec, now_ms) {
            errs.push(format!("{path}: {issue}"));
        }
    }
    if status == "최종 확인" && fact != "확인" {
        errs.push(format!("{path}: 최종 확인에는 사실 확인이 필요해요."));
    }
}

fn register_id(v: &Value, path: &str, all_ids: &mut HashSet<String>, errs: &mut Vec<String>) -> Option<String> {
    let Some(id) = v["id"].as_str().filter(|s| is_valid_id(s)) else {
        errs.push(format!("{path}.id: ID 형식이 올바르지 않아요."));
        return None;
    };
    if !all_ids.insert(id.to_string()) { errs.push(format!("{id}: 중복 ID예요.")); }
    Some(id.to_string())
}

fn index_archive<'a>(
    list: &'a Value, id: &str, def_mod: &str, def_rt: &str,
    idx: &mut HashMap<String, (&'a Value, String, String)>, errs: &mut Vec<String>,
) {
    let Some(arr) = list.as_array() else { errs.push(format!("{id}: 원문 작업 목록이 없어요.")); return; };
    for entry in arr {
        let Some(eid) = entry["id"].as_str().filter(|s| !s.is_empty()) else {
            errs.push(format!("{id}: 원문 항목 ID가 없어요."));
            continue;
        };
        if idx.contains_key(eid) { errs.push(format!("{id}: 원문 항목 ID가 중복됐어요.")); }
        let m = if def_mod.is_empty() { entry["module"].as_str().unwrap_or("") } else { def_mod };
        let rt = if def_rt.is_empty() { entry["recordType"].as_str().unwrap_or("") } else { def_rt };
        idx.insert(eid.to_string(), (entry, m.to_string(), rt.to_string()));
    }
}

pub fn parse_admin_workspace(val: &Value, now_ms: i64) -> Result<(), Vec<String>> {
    if let Err(err) = workspace_json_bounds(val, MAX_WORKSPACE_BYTES) {
        return Err(vec![err]);
    }
    let mut errs = Vec::new();
    let Some(root) = val.as_object() else {
        return Err(vec!["workspace: 일반 JSON 객체가 필요해요.".into()]);
    };
    if root.get("kind").and_then(Value::as_str) != Some("toonstudio-admin-workspace")
        || root.get("schemaVersion").and_then(Value::as_u64) != Some(1)
    {
        errs.push("workspace: 지원하지 않는 작업실 형식이에요.".into());
    }
    let (records, documents, mentor, checklist, approvals, imports) = (
        root.get("records").and_then(Value::as_array),
        root.get("documents").and_then(Value::as_array),
        root.get("mentor").and_then(Value::as_array),
        root.get("checklist").and_then(Value::as_array),
        root.get("approvals").and_then(Value::as_array),
        root.get("imports").and_then(Value::as_array),
    );
    for (arr, name, max) in [
        (records, "records", 2000), (documents, "documents", 100), (mentor, "mentor", 500),
        (checklist, "checklist", 500), (approvals, "approvals", 500), (imports, "imports", 20),
    ] {
        if arr.is_none_or(|v| v.len() > max) {
            errs.push(format!("{name}: 최대 {max}개 배열이 필요해요."));
        }
    }
    match root.get("settings").and_then(Value::as_object) {
        Some(st) => {
            if !st.get("freshnessDays").and_then(Value::as_u64).is_some_and(|n| (1..=365).contains(&n)) {
                errs.push("settings.freshnessDays: 1~365 정수가 필요해요.".into());
            }
            if st.get("deadline").and_then(Value::as_str).is_none_or(|dl| !dl.is_empty() && workspace_date_ms(dl).is_none()) {
                errs.push("settings.deadline: 유효한 날짜가 필요해요.".into());
            }
            if !st.get("deadlineSource").is_some_and(Value::is_string) {
                errs.push("settings.deadlineSource: 문자열이 필요해요.".into());
            }
        }
        None => errs.push("settings: 일반 JSON 객체가 필요해요.".into()),
    }

    let (mut all_ids, mut task_ids, mut import_ids) = (HashSet::new(), HashSet::new(), HashSet::new());
    let mut archive_indexes: HashMap<String, HashMap<String, (&Value, String, String)>> = HashMap::new();
    for (i, r) in records.map_or(&[][..], Vec::as_slice).iter().enumerate() {
        validate_record(r, &format!("records[{i}]"), now_ms, &mut errs);
        if let Some(id) = r["id"].as_str() {
            if !all_ids.insert(id.to_string()) {
                errs.push(format!("{id}: 중복 ID예요."));
            }
            if r["recordType"] == "task" {
                task_ids.insert(id.to_string());
            }
        }
    }
    for (i, d) in documents.map_or(&[][..], Vec::as_slice).iter().enumerate() {
        let p = format!("documents[{i}]");
        let _ = register_id(d, &p, &mut all_ids, &mut errs);
        if !matches!(d["purpose"].as_str(), Some("submission" | "reference"))
            || d["title"].as_str().is_none_or(|t| t.trim().is_empty())
            || !d["working"].is_object()
        {
            errs.push(format!("{p}: 문서 형식이 올바르지 않아요."));
        }
        let mut snap_ids = HashSet::new();
        for sn in d["history"].as_array().map_or(&[][..], Vec::as_slice).iter().chain(d["submission"].is_object().then_some(&d["submission"])) {
            if sn["status"] != "승인 대기" || sn["frozenAt"].as_str().and_then(workspace_date_ms).is_none_or(|ms| ms > now_ms + 5_000) {
                errs.push(format!("{p}: 고정본 상태·시각이 올바르지 않아요."));
            }
            if sn["id"].as_str().filter(|s| is_valid_id(s)).is_none_or(|sid| !snap_ids.insert(sid.to_string())) {
                errs.push(format!("{p}: 고정본 ID가 중복되거나 올바르지 않아요."));
            }
        }
    }
    for (i, m) in mentor.map_or(&[][..], Vec::as_slice).iter().enumerate() {
        let p = format!("mentor[{i}]");
        let _ = register_id(m, &p, &mut all_ids, &mut errs);
        if !matches!(m["status"].as_str(), Some("미반영" | "반영 중" | "반영 완료")) {
            errs.push(format!("{p}.status: 지원하지 않는 값이에요."));
        }
        if m["taskId"].as_str().is_some_and(|tid| !tid.is_empty() && !task_ids.contains(tid)) {
            errs.push(format!("{}: 연결 작업이 없어요.", m["id"].as_str().unwrap_or(&p)));
        }
    }
    for (i, c) in checklist.map_or(&[][..], Vec::as_slice).iter().enumerate() {
        let p = format!("checklist[{i}]");
        let _ = register_id(c, &p, &mut all_ids, &mut errs);
        if !c["done"].is_boolean() {
            errs.push(format!("{p}.done: 참/거짓 값이 필요해요."));
        }
        if c["verifiedAt"].as_str().is_some_and(|d| !d.is_empty() && workspace_date_ms(d).is_none_or(|ms| ms > now_ms + 5_000)) {
            errs.push(format!("{p}.verifiedAt: 유효한 날짜가 필요해요."));
        }
    }
    for (i, a) in approvals.map_or(&[][..], Vec::as_slice).iter().enumerate() {
        let p = format!("approvals[{i}]");
        let _ = register_id(a, &p, &mut all_ids, &mut errs);
        if a["status"] != "승인 대기" || !a["type"].as_str().is_some_and(|t| APPROVAL_TYPES.contains(&t)) {
            errs.push(format!("{p}: 외부 작업은 승인 대기로만 관리해요."));
        }
    }
    for (i, imp) in imports.map_or(&[][..], Vec::as_slice).iter().enumerate() {
        let Some(id) = register_id(imp, &format!("imports[{i}]"), &mut all_ids, &mut errs) else { continue };
        import_ids.insert(id.clone());
        if imp["importedAt"].as_str().and_then(workspace_date_ms).is_none_or(|ms| ms > now_ms + 5_000) {
            errs.push(format!("{id}: 가져오기 시각이 필요해요."));
        }
        let fmt = imp["format"].as_str().unwrap_or("");
        if !matches!(fmt, "legacy-unified" | "legacy-business" | "native-backup") {
            errs.push(format!("{id}: 지원하지 않는 가져오기 형식이에요."));
            continue;
        }
        let arch = &imp["archive"];
        let biz = if fmt == "legacy-unified" && arch["business"].is_object() { &arch["business"] } else { arch };
        if arch["schemaVersion"] != 1
            || (fmt == "legacy-unified" && arch["kind"] != "toonstudio-admin-integration")
            || (fmt == "native-backup" && arch["kind"] != "toonstudio-admin-workspace")
        {
            errs.push(format!("{id}: 원문 보드 버전이 올바르지 않아요."));
        }
        let mut idx = HashMap::new();
        if fmt == "native-backup" {
            index_archive(&arch["records"], &id, "", "", &mut idx, &mut errs);
        } else {
            index_archive(&biz["tasks"], &id, "business", "task", &mut idx, &mut errs);
            index_archive(&biz["claims"], &id, "business", "claim", &mut idx, &mut errs);
        }
        if fmt == "legacy-unified" {
            index_archive(&arch["operations"]["records"], &id, "", "operation", &mut idx, &mut errs);
        }
        archive_indexes.insert(id, idx);
    }

    let mut linked_origins = HashSet::new();
    for r in records.map_or(&[][..], Vec::as_slice) {
        let rid = r["id"].as_str().unwrap_or("");
        if r["taskId"].as_str().is_some_and(|tid| !tid.is_empty() && !task_ids.contains(tid)) {
            errs.push(format!("{rid}: 연결 작업이 없어요."));
        }
        if let Some(orig) = r["origin"].as_object() {
            let imp_id = orig.get("importId").and_then(Value::as_str).unwrap_or("");
            if !import_ids.contains(imp_id) {
                errs.push(format!("{rid}: 원문 가져오기 기록이 없어요."));
                continue;
            }
            let raw = &orig["raw"];
            let raw_id = raw["id"].as_str().unwrap_or("");
            if !linked_origins.insert(format!("{imp_id}:{raw_id}")) {
                errs.push(format!("{rid}: 같은 원문 항목 연결이 중복됐어요."));
            }
            match archive_indexes.get(imp_id).and_then(|m| m.get(raw_id)) {
                Some((arch_raw, arch_mod, arch_rt)) if *arch_raw == raw => {
                    let exp_src = arch_raw["sourceId"].as_str().filter(|s| !s.is_empty()).unwrap_or("business");
                    let exp_rec = arch_raw["sourceRecordId"].as_str().filter(|s| !s.is_empty()).unwrap_or(raw_id);
                    if arch_mod != r["module"].as_str().unwrap_or("")
                        || arch_rt != r["recordType"].as_str().unwrap_or("")
                        || orig["sourceId"].as_str() != Some(exp_src)
                        || orig["sourceRecordId"].as_str() != Some(exp_rec)
                    {
                        errs.push(format!("{rid}: 원문 출처·항목 연결이 올바르지 않아요."));
                    }
                }
                _ => errs.push(format!("{rid}: 연결한 원문이 가져오기 자료와 일치하지 않아요.")),
            }
        }
    }
    if errs.is_empty() { Ok(()) } else { errs.truncate(100); Err(errs) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_excessive_depth_prototype_pollution_and_12mib_exponent_expansion() {
        let mut nested = json!({});
        for _ in 0..42 {
            nested = json!({ "a": nested });
        }
        assert!(workspace_json_bounds(&nested, MAX_WORKSPACE_BYTES).is_err());
        assert!(workspace_json_bounds(&json!({ "__proto__": { "admin": true } }), MAX_WORKSPACE_BYTES).is_err());
        let big = Value::Array(vec![Value::Array(vec![json!(1e308); 5000]); 10]);
        assert!(workspace_json_bounds(&big, MAX_WORKSPACE_BYTES).is_err());

        // 아카이브 원문 불일치 차단 검증
        let doc: Value = serde_json::from_str(r#"{
            "kind":"toonstudio-admin-workspace","schemaVersion":1,
            "settings":{"freshnessDays":7,"deadline":"","deadlineSource":""},
            "records":[{
                "id":"rec-1","module":"ai","recordType":"task","taskId":"",
                "project":"","title":"작업","category":"","status":"초안","factStatus":"미확인",
                "owner":"","assignment":"","nextAction":"","notes":"","text":"","kind":"일반",
                "value":null,"unit":"","period":"","scope":"","sourceTitle":"","sourceUrl":"",
                "sourceDate":"","quote":"","secondSourceTitle":"","secondSourceUrl":"",
                "verifiedAt":"","reviewer":"","verificationNote":"","formula":"","assumptions":"",
                "freshnessDays":7,"localSha":"","remoteSha":"","mainSha":"","deployedSha":"",
                "approvalOnly":false,"approvalReason":"",
                "origin":{"importId":"imp-1","sourceId":"business","sourceRecordId":"orig-1","raw":{"id":"orig-1","tampered":true}}
            }],
            "documents":[],"mentor":[],"checklist":[],"approvals":[],
            "imports":[{
                "id":"imp-1","importedAt":"2026-09-20","format":"native-backup",
                "archive":{"kind":"toonstudio-admin-workspace","schemaVersion":1,"records":[{"id":"orig-1","module":"ai","recordType":"task"}]}
            }]
        }"#).unwrap();
        assert!(parse_admin_workspace(&doc, 1_760_000_000_000).is_err());
    }
}
