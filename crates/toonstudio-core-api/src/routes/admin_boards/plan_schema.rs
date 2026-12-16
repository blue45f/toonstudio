//! 사업계획서 v1 백업을 검증한다. 원문과 확장 필드를 보존하고 초기 v1의 선택 필드만 보완한다.
use super::validation::*;
use serde_json::{json, Value};
use std::collections::HashSet;
use url::Url;
const APPROVALS: &[&str] = &["코드 수정", "외부 제출", "계정 설정 변경", "외부 배포"];
const KINDS: &[&str] = &[
    "정성 주장",
    "수치",
    "시장 규모",
    "매출 전망",
    "비교표",
    "제품 구현",
];
const FACTS: &[&str] = &["미확인", "검증 중", "근거 확인", "출처 상충", "근거 부족"];
const STATUS: &[&str] = &[
    "초안",
    "검토 필요",
    "근거 확인 중",
    "보완 완료",
    "승인 대기",
    "최종 확인",
];
fn string_sizes(v: &Value) -> bool {
    match v {
        Value::String(s) => s.encode_utf16().count() <= 524288,
        Value::Array(a) => a.iter().all(string_sizes),
        Value::Object(m) => m.values().all(string_sizes),
        _ => true,
    }
}
fn fill(v: &mut Value, fields: &str) {
    for k in fields.split_whitespace() {
        if v.get(k).is_none() {
            v[k] = json!("")
        }
    }
}
fn optional(v: &Value, fields: &str) -> Option<()> {
    for k in fields.split_whitespace() {
        if let Some(s) = v.get(k) {
            text(s, 40000, false)?;
        }
    }
    Some(())
}
fn url(v: &Value) -> Option<Url> {
    require(!v.as_str()?.bytes().any(|b| b.is_ascii_control()))?;
    http_url(v)
}
fn urls(v: &Value, keys: &str) -> Option<()> {
    for k in keys.split_whitespace() {
        if let Some(s) = v.get(k) {
            if !s.as_str()?.trim().is_empty() {
                url(s)?;
            }
        }
    }
    Some(())
}
fn identity(mut u: Url) -> Url {
    u.set_fragment(None);
    let mut pairs: Vec<_> = u
        .query_pairs()
        .filter(|(k, _)| {
            let name = k.to_ascii_lowercase();
            !name.starts_with("utm_") && !matches!(name.as_str(), "fbclid" | "gclid" | "msclkid")
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    pairs.sort_by(|a, b| a.0.cmp(&b.0));
    u.set_query(None);
    if !pairs.is_empty() {
        u.query_pairs_mut().extend_pairs(pairs);
    }
    let path = u.path().trim_end_matches('/').to_owned();
    u.set_path(&path);
    u
}
struct Date {
    ms: i64,
    exact: bool,
}
impl Date {
    fn day(&self) -> i64 {
        (self.ms + if self.exact { 32_400_000 } else { 0 }).div_euclid(86_400_000)
    }
    fn after(&self, other: &Self) -> bool {
        if self.exact && other.exact {
            self.ms > other.ms
        } else {
            self.day() > other.day()
        }
    }
}
fn date(v: &Value) -> Option<Date> {
    let s = text(v, 40, true)?;
    let exact = s.len() != 10;
    let ms = if exact
        && s.as_bytes()
            .get(16)
            .is_some_and(|b| matches!(b, b'Z' | b'+' | b'-'))
    {
        timestamp(&format!("{}:00{}", s.get(..16)?, s.get(16..)?), false)?
    } else {
        timestamp(s, false)?
    };
    Some(Date { ms, exact })
}
fn optional_dates(v: &Value, keys: &str) -> Option<()> {
    for k in keys.split_whitespace() {
        if let Some(s) = v.get(k) {
            if s != "" {
                date(s)?;
            }
        }
    }
    Some(())
}
fn substantive(v: &Value, keys: &str) -> Option<()> {
    for k in keys.split_whitespace() {
        let s = v[k].as_str()?.trim();
        require(
            !s.is_empty()
                && !matches!(
                    s.to_ascii_lowercase().as_str(),
                    "미확인"
                        | "미등록"
                        | "미입력"
                        | "없음"
                        | "tbd"
                        | "n/a"
                        | "na"
                        | "null"
                        | "undefined"
                )
                && !s.chars().all(|c| matches!(c, '-' | '—' | '–'))
                && !s
                    .strip_prefix("확인")
                    .is_some_and(|tail| tail.trim_start() == "필요"),
        )?;
    }
    Some(())
}
fn claim(v: &Value, now: &Date) -> Option<()> {
    one_of(&v["kind"], KINDS)?;
    one_of(&v["factStatus"], FACTS)?;
    strings(v,"title text value unit period scope sourceUrl sourceTitle publisher publishedAt sourceLocation originalExcerpt crossSourceUrl crossSourceTitle crossNotes verifiedAt reviewer notes assumptions formula",40000,false)?;
    text(&v["title"], 500, true)?;
    urls(v, "sourceUrl crossSourceUrl")?;
    optional_dates(v, "verifiedAt publishedAt")?;
    date(&v["updatedAt"])?;
    require((1..=365).contains(&integer(&v["reviewDays"])?))?;
    if v["factStatus"] != "근거 확인" {
        return Some(());
    }
    substantive(v, "text").or_else(|| substantive(v, "title"))?;
    substantive(
        v,
        "sourceTitle publisher sourceLocation originalExcerpt reviewer",
    )?;
    let source = url(&v["sourceUrl"])?;
    let verified = date(&v["verifiedAt"])?;
    require(!verified.after(now))?;
    if v["publishedAt"] != "" {
        let published = date(&v["publishedAt"])?;
        require(!published.after(now) && !published.after(&verified))?;
    }
    let kind = v["kind"].as_str()?;
    if matches!(kind, "시장 규모" | "매출 전망" | "수치") {
        substantive(v, "value unit period scope")?;
    }
    if kind == "비교표" {
        substantive(v, "scope")?;
    }
    if matches!(kind, "시장 규모" | "매출 전망") {
        require(identity(source) != identity(url(&v["crossSourceUrl"])?))?;
        substantive(v, "crossSourceTitle crossNotes")?;
    }
    if kind == "매출 전망" {
        substantive(v, "assumptions formula")?;
    }
    Some(())
}
fn document(v: &mut Value) -> Option<()> {
    text(&v["title"], 500, true)?;
    date(&v["updatedAt"])?;
    strings(v, "workingText previousText", 524288, false)?;
    for entry in list(&v["history"], 100)? {
        entry["text"].as_str()?;
        text(&entry["label"], 40000, false)?;
        one_of(&entry["type"], &["작업용", "제출 후보"])?;
        date(entry.get("createdAt").or_else(|| entry.get("at"))?)?;
        for k in ["createdAt", "at", "sourceUpdatedAt"] {
            if let Some(d) = entry.get(k) {
                date(d)?;
            }
        }
    }
    let submission = v.get("submission")?;
    if !submission.is_null() {
        submission["text"].as_str()?;
        text(&submission["label"], 500, true)?;
        date(&submission["createdAt"])?;
        date(&submission["sourceUpdatedAt"])?;
    }
    urls(v, "sourceUrl fileUrl")?;
    optional(v, "workingLabel previousLabel fileName notes")?;
    fill(v, "sourceUrl fileName workingLabel previousLabel notes");
    Some(())
}
fn project(p: &mut Value) -> Option<()> {
    text(&p["title"], 500, true)?;
    optional(p, "subtitle")?;
    optional_dates(p, "createdAt")?;
    fill(p, "subtitle createdAt");
    list(&p["deadlines"], 20)?;
    unique(&p["deadlines"], "id")?;
    for d in p["deadlines"].as_array_mut()? {
        require(!text(&d["id"], 120, false)?.is_empty())?;
        let verified = d["verified"].as_bool()?;
        if verified || d["at"] != "" {
            require(date(&d["at"])?.exact)?;
        }
        text(&d["label"], 500, true)?;
        urls(d, "sourceUrl")?;
        if verified {
            url(&d["sourceUrl"])?;
        }
        optional(d, "note")?;
        fill(d, "sourceUrl note");
    }
    Some(())
}
fn reference(v: &Value, key: &str, ids: &HashSet<String>) -> Option<()> {
    if let Some(r) = v.get(key) {
        require(r == "" || ids.contains(r.as_str()?))?;
    }
    Some(())
}
pub(super) fn normalize(v: &mut Value, now_ms: u64) -> Option<()> {
    bounded(v, 12, 60000, 2 * 1024 * 1024)?;
    require(string_sizes(v) && v["schemaVersion"] == 1)?;
    if let Some(d) = v.get("savedAt") {
        date(d)?;
    }
    project(&mut v["project"])?;
    let mut ids = HashSet::new();
    let mut tasks = HashSet::new();
    let mut docs = HashSet::new();
    for (key, cap) in [
        ("tasks", 200),
        ("claims", 1000),
        ("documents", 100),
        ("mentor", 300),
        ("checks", 300),
        ("approvals", 4),
    ] {
        for r in list(&v[key], cap)? {
            let id = text(&r["id"], 120, true)?;
            require(
                id.as_bytes()[0].is_ascii_alphanumeric()
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"_.:-".contains(&b))
                    && ids.insert(id),
            )?;
            if key == "tasks" {
                tasks.insert(id.to_owned());
            } else if key == "documents" {
                docs.insert(id.to_owned());
            }
            if let Some(t) = r.get("title") {
                text(t, 500, false)?;
            }
            optional_dates(r, "updatedAt")?;
        }
    }
    for t in v["tasks"].as_array_mut()? {
        text(&t["title"], 500, true)?;
        one_of(&t["status"], STATUS)?;
        urls(t, "sourceUrl evidenceUrl")?;
        optional(t,"owner assignedWork assignment nextAction notes note description category priority sourceTitle")?;
        optional_dates(t, "verifiedAt dueDate")?;
        reference(t, "documentId", &docs)?;
        for (key, alias) in [
            ("assignment", "assignedWork"),
            ("notes", "note"),
            ("evidenceUrl", "sourceUrl"),
        ] {
            if t.get(key).is_none() {
                t[key] = t.get(alias).cloned().unwrap_or(json!(""))
            }
        }
        fill(t,"category priority description owner nextAction sourceTitle verifiedAt dueDate updatedAt");
    }
    let now = Date {
        ms: now_ms as i64,
        exact: true,
    };
    for c in rows(&v["claims"]) {
        require(tasks.contains(c["taskId"].as_str()?))?;
        claim(c, &now)?;
    }
    for doc in v["documents"].as_array_mut()? {
        document(doc)?;
    }
    for m in v["mentor"].as_array_mut()? {
        m["reflected"].as_bool()?;
        optional(m, "evidence location request round note")?;
        m["documentId"].as_str()?;
        reference(m, "documentId", &docs)?;
        reference(m, "taskId", &tasks)?;
        urls(m, "sourceUrl")?;
        fill(
            m,
            "title request round sourceUrl taskId location evidence note",
        );
    }
    for c in v["checks"].as_array_mut()? {
        c["checked"].as_bool()?;
        optional(c, "note group")?;
        urls(c, "evidenceUrl")?;
        fill(c, "title note evidenceUrl group");
    }
    require(rows(&v["approvals"]).len() == 4)?;
    unique(&v["approvals"], "type")?;
    for a in v["approvals"].as_array_mut()? {
        require(a["status"] == "승인 대기")?;
        one_of(&a["type"], APPROVALS)?;
        optional(a, "scope note")?;
        fill(a, "title scope note");
    }
    for a in list(&v["activity"], 1000)? {
        strings(a, "id type text", 40000, false)?;
        date(&a["at"])?;
    }
    bounded(v, 12, 60000, 2 * 1024 * 1024)
}
