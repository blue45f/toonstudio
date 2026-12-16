//! Projection and validation matching contracts/admin-nestjs-quality-validation.
use super::validation::*;
use serde_json::Value;
use url::Url;

const REPO: &str = "blue45f/toonstudio";
const STATUSES: &[&str] = &[
    "미확인",
    "진행 중",
    "검토 필요",
    "승인 대기",
    "검증 완료",
    "main 머지 완료",
];
fn project(v: &mut Value, fields: &str) -> Option<()> {
    v.as_object_mut()?
        .retain(|k, _| fields.split_whitespace().any(|f| k == f));
    Some(())
}
fn id(v: &Value, max: usize) -> Option<&str> {
    let s = text(v, max, true)?;
    require(
        s.as_bytes().first()?.is_ascii_alphanumeric()
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b)),
    )?;
    Some(s)
}
fn date(v: &Value, now: i64, optional: bool, display: bool) -> Option<()> {
    let s = text(v, 64, !optional)?;
    if optional && matches!(s, "" | "미확인") {
        return Some(());
    }
    require(s.get(..4)?.parse::<u32>().ok()? >= 1970)?;
    let ms = if let Some(kst) = s.strip_suffix(" KST") {
        require(display && matches!(kst.len(), 16 | 19) && kst.get(10..11) == Some(" "))?;
        timestamp(&format!("{kst}+09:00"), true)?
    } else {
        timestamp(s, false)?
    };
    require(ms <= now + 300_000 + if s.len() == 10 { 32_400_000 } else { 0 })
}
fn sha(v: &Value, required: bool) -> Option<()> {
    let s = text(v, 40, required)?;
    require((!required && matches!(s, "" | "미확인")) || (s.len() >= 7 && hex(s, s.len())))
}
fn pr(u: &Url, number: Option<u64>) -> bool {
    let Some(n) = u.path().strip_prefix("/blue45f/toonstudio/pull/") else {
        return false;
    };
    let n = n.strip_suffix('/').unwrap_or(n);
    u.scheme() == "https"
        && u.host_str() == Some("github.com")
        && u.port().is_none()
        && !n.is_empty()
        && !n.starts_with('0')
        && n.bytes().all(|b| b.is_ascii_digit())
        && number.is_none_or(|v| v.to_string() == n)
}
fn links(v: &mut Value) -> Option<bool> {
    list(v, 100)?;
    let mut has_pr = false;
    for l in v.as_array_mut()? {
        project(l, "label url type")?;
        text(&l["label"], 200, true)?;
        if let Some(t) = l.get("type") {
            text(t, 100, false)?;
        }
        has_pr |= pr(&http_url(&l["url"])?, None);
    }
    Some(has_pr)
}
fn evidence(v: &Value) -> bool {
    let s = v.as_str().unwrap_or_default().trim().to_lowercase();
    !s.is_empty()
        && ![
            "미확인",
            "미검증",
            "미실행",
            "실행 증거 없음",
            "unknown",
            "not verified",
            "n/a",
        ]
        .iter()
        .any(|word| {
            s.strip_prefix(word).is_some_and(|rest| {
                rest.chars()
                    .next()
                    .is_none_or(|c| c.is_whitespace() || "·:.-".contains(c))
            })
        })
}
fn lines(v: &Value) -> Option<()> {
    for line in list(v, 100)? {
        text(line, 4000, true)?;
    }
    Some(())
}
fn task(t: &mut Value, now: i64) -> Option<()> {
    project(
        t,
        "id title category priority status kind summary scope nextAction owner commit \
        checkedAt verificationDate environment result steps acceptance beforeEvidence \
        afterEvidence evidenceLinks notes approvalRequired archived revision updatedAt",
    )?;
    id(&t["id"], 120)?;
    text(&t["title"], 300, true)?;
    text(&t["category"], 100, true)?;
    text(&t["kind"], 200, true)?;
    one_of(&t["priority"], &["P0", "P1", "P2"])?;
    one_of(&t["status"], STATUSES)?;
    strings(t, "summary nextAction acceptance", 12000, false)?;
    strings(t, "scope", 2000, false)?;
    strings(t, "owner", 256, false)?;
    strings(t, "environment result", 4000, false)?;
    strings(t, "beforeEvidence afterEvidence notes", 25000, false)?;
    date(&t["checkedAt"], now, true, false)?;
    date(&t["verificationDate"], now, true, false)?;
    if let Some(at) = t.get("updatedAt") {
        date(at, now, false, false)?;
    }
    lines(&t["steps"])?;
    integer(&t["revision"])?;
    t["archived"].as_bool()?;
    require(!t["approvalRequired"].as_bool()? || t["status"] == "승인 대기")?;
    let has_pr = links(&mut t["evidenceLinks"])?;
    let merged = t["status"] == "main 머지 완료";
    sha(&t["commit"], merged)?;
    require(!merged || has_pr)?;
    if merged || t["status"] == "검증 완료" {
        require(
            !rows(&t["evidenceLinks"]).is_empty()
                && ["verificationDate", "result", "afterEvidence"]
                    .iter()
                    .all(|k| evidence(&t[*k])),
        )?;
    }
    Some(())
}
fn snapshot(s: &mut Value, now: i64) -> Option<()> {
    project(
        s,
        "observedAt observedKst repository mainSha mainUrl mainCiUrl mainCiState releaseUrl \
        releaseDate packages prs ci paths exclusions sources sequence",
    )?;
    require(s["repository"] == REPO && hex(s["mainSha"].as_str()?, 40))?;
    date(&s["observedAt"], now, false, false)?;
    date(&s["observedKst"], now, false, true)?;
    date(&s["releaseDate"], now, true, true)?;
    http_url(&s["mainUrl"])?;
    http_url(&s["releaseUrl"])?;
    if s["mainCiUrl"] != "" {
        http_url(&s["mainCiUrl"])?;
    }
    text(&s["mainCiState"], 4000, true)?;
    links(&mut s["sources"])?;
    for (k, max) in [
        ("packages", 100),
        ("prs", 100),
        ("ci", 200),
        ("paths", 100),
        ("exclusions", 200),
        ("sequence", 50),
    ] {
        list(&s[k], max)?;
    }
    for p in s["packages"].as_array_mut()? {
        project(
            p,
            "name declared locked target targetNote peerSummary assessment scope links taskId",
        )?;
        strings(p, "name declared locked", 200, true)?;
        text(&p["target"], 300, true)?;
        strings(p, "targetNote peerSummary", 12000, false)?;
        text(&p["assessment"], 4000, false)?;
        text(&p["scope"], 2000, false)?;
        links(&mut p["links"])?;
    }
    for r in s["prs"].as_array_mut()? {
        project(r, "number title state sha mergedAt url note")?;
        let n = integer(&r["number"])?;
        require(n > 0 && pr(&http_url(&r["url"])?, Some(n)))?;
        text(&r["title"], 500, true)?;
        text(&r["state"], 200, true)?;
        sha(&r["sha"], false)?;
        date(&r["mergedAt"], now, true, true)?;
        text(&r["note"], 12000, false)?;
    }
    for r in s["ci"].as_array_mut()? {
        project(r, "title scope result detail url counted")?;
        text(&r["title"], 500, true)?;
        text(&r["scope"], 2000, false)?;
        text(&r["result"], 4000, true)?;
        text(&r["detail"], 12000, false)?;
        if r["url"] != "" {
            http_url(&r["url"])?;
        }
        r["counted"].as_bool()?;
    }
    for r in s["paths"].as_array_mut()? {
        project(r, "id title subtitle detail url taskId")?;
        id(&r["id"], 120)?;
        text(&r["title"], 500, true)?;
        text(&r["subtitle"], 2000, false)?;
        text(&r["detail"], 12000, false)?;
        http_url(&r["url"])?;
    }
    for r in s["exclusions"].as_array_mut()? {
        project(r, "title reason url")?;
        text(&r["title"], 500, true)?;
        text(&r["reason"], 12000, true)?;
        http_url(&r["url"])?;
    }
    for r in s["sequence"].as_array_mut()? {
        project(r, "title detail status")?;
        text(&r["title"], 500, true)?;
        text(&r["detail"], 12000, false)?;
        one_of(&r["status"], STATUSES)?;
    }
    unique(&s["packages"], "name")?;
    unique(&s["prs"], "number")?;
    unique(&s["paths"], "id")
}
pub fn document(v: &mut Value, now: i64) -> Option<()> {
    project(v, "schemaVersion repository tasks snapshot sourceHistory")?;
    require(
        v["schemaVersion"] == 1 && v["repository"] == REPO && !list(&v["tasks"], 300)?.is_empty(),
    )?;
    for t in v["tasks"].as_array_mut()? {
        task(t, now)?;
    }
    unique(&v["tasks"], "id")?;
    snapshot(&mut v["snapshot"], now)?;
    for k in ["packages", "paths"] {
        for r in rows(&v["snapshot"][k]) {
            find(&v["tasks"], &r["taskId"])?;
        }
    }
    list(&v["sourceHistory"], 500)?;
    for r in v["sourceHistory"].as_array_mut()? {
        project(r, "id taskId taskTitle changedAt actor changes")?;
        id(&r["id"], 120)?;
        id(&r["taskId"], 120)?;
        text(&r["taskTitle"], 300, true)?;
        text(&r["actor"], 500, true)?;
        date(&r["changedAt"], now, false, false)?;
        lines(&r["changes"])?;
    }
    unique(&v["sourceHistory"], "id")?;
    bounded(v, 20, 50000, 2000000)
}
pub fn mutation(mut v: Value, now: i64) -> Option<Value> {
    if let Some(s) = v.as_str() {
        require(s.len() <= 2000000)?;
        v = serde_json::from_str(s).ok()?;
    }
    bounded(&v, 20, 50000, 2000000)?;
    project(&mut v, "mutationId expectedRevision document reason")?;
    require(id(&v["mutationId"], 128)?.len() >= 8)?;
    integer(&v["expectedRevision"])?;
    text(&v["reason"], 1000, true)?;
    document(&mut v["document"], now)?;
    Some(v)
}
