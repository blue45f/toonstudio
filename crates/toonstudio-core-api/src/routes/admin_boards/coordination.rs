//! Evidence checks for the optional final-submission coordination ledger.
use super::validation::*;
use crate::crypto::unix_timestamp_ms;
use serde_json::Value;
use std::collections::HashSet;

const REQUIRED: &[&str] = &[
    "repo",
    "branch",
    "pr",
    "commit",
    "merge",
    "ci",
    "ciCommit",
    "deployment",
    "deployCommit",
    "smoke",
    "migration",
    "platform",
    "mentor",
    "file",
    "version",
    "approvedVersion",
    "digest",
    "owner",
    "checkedAt",
];
const OPTIONAL: &[&str] = &[
    "basisRefs",
    "sourceNote",
    "related",
    "required",
    "comparisons",
];
const MATERIAL: &str =
    "project sourceTaskId operationId title file version approvedVersion digest repo \
        branch pr commit merge ci ciCommit deployment deployCommit smoke migration platform \
        mentor owner refs attachments basisRefs candidate comparisons action required \
        related sourceNote";

fn sha(v: &Value) -> Option<()> {
    require(v == "" || hex(v.as_str()?, 64))
}
pub fn schema(r: &mut Value) -> Option<()> {
    let fields = "id title project status priority blocking sourceTaskId operationId file version \
        approvedVersion digest repo branch pr commit merge ci ciCommit deployment \
        deployCommit smoke migration platform mentor owner next evidenceAt checkedAt \
        latestVerified action refs attachments candidate";
    let keys: HashSet<_> = fields.split_whitespace().collect();
    let obj = r.as_object()?;
    require(
        keys.iter().all(|k| obj.contains_key(*k))
            && obj
                .keys()
                .all(|k| keys.contains(k.as_str()) || OPTIONAL.contains(&k.as_str())),
    )?;
    r["title"] = Value::String(text(&r["title"], 12000, true)?.trim().to_owned());
    strings(
        r,
        "project file version approvedVersion repo branch pr commit merge ci ciCommit \
        deployment deployCommit smoke migration platform mentor owner next",
        12000,
        false,
    )?;
    one_of(
        &r["status"],
        &[
            "미확인",
            "검토 필요",
            "진행 중",
            "보완 중",
            "승인 대기",
            "검증 완료",
            "최종 확인",
        ],
    )?;
    one_of(
        &r["action"],
        &[
            "",
            "병합",
            "배포",
            "외부 계정 접근",
            "파일 교체",
            "문서 수정",
            "실제 제출",
        ],
    )?;
    require((1..=3).contains(&integer(&r["priority"])?))?;
    for k in ["blocking", "latestVerified", "candidate"] {
        r[k].as_bool()?;
    }
    text(&r["sourceTaskId"], 120, false)?;
    text(&r["operationId"], 256, false)?;
    dates(r, "evidenceAt checkedAt")?;
    sha(&r["digest"])?;
    links(&r["refs"])?;
    links(&r["attachments"])?;
    if let Some(v) = r.get("basisRefs") {
        links(v)?;
    }
    if let Some(v) = r.get("sourceNote") {
        text(v, 2000, false)?;
    }
    if let Some(v) = r.get_mut("related") {
        list(v, 30)?;
        let mut seen = HashSet::new();
        for id in v.as_array_mut()? {
            trim_id(id)?;
            require(seen.insert(id.as_str()?))?;
        }
    }
    if let Some(v) = r.get("required") {
        let mut seen = HashSet::new();
        for k in list(v, REQUIRED.len())? {
            one_of(k, REQUIRED)?;
            require(seen.insert(k))?;
        }
    }
    if let Some(v) = r.get("comparisons") {
        for c in list(v, 30)? {
            exact(c, "label file version sha note")?;
            strings(c, "label file version note", 12000, false)?;
            sha(&c["sha"])?;
        }
    }
    Some(())
}
fn norm(v: &Value) -> String {
    v.as_str().unwrap_or_default().trim().to_lowercase()
}
fn known(v: &Value) -> bool {
    !matches!(norm(v).as_str(), "" | "미확인" | "확인 필요" | "unknown")
}
fn basename(v: &Value) -> String {
    norm(v)
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .into()
}
fn repo(s: &str) -> String {
    let name = s.trim().to_lowercase();
    let short = [
        "https://github.com/",
        "https://www.github.com/",
        "http://github.com/",
        "http://www.github.com/",
    ]
    .iter()
    .find_map(|prefix| name.strip_prefix(prefix))
    .unwrap_or(&name);
    let short = short.strip_suffix('/').unwrap_or(short);
    short.strip_suffix(".git").unwrap_or(short).into()
}
fn pr(r: &Value) -> Option<String> {
    let s = r["pr"].as_str()?;
    let n = if let Some((root, n)) = s.trim_end_matches('/').rsplit_once("/pull/") {
        require(repo(root) == repo(r["repo"].as_str()?))?;
        n
    } else {
        s.strip_prefix('#').unwrap_or(s)
    };
    require(!n.is_empty() && !n.starts_with('0') && n.bytes().all(|b| b.is_ascii_digit()))?;
    Some(n.to_owned())
}
fn full(v: &Value) -> bool {
    v.as_str().is_some_and(|s| hex(s, 40))
}
fn candidate(r: &Value, all: &[Value]) -> Option<()> {
    if r["candidate"] != true {
        return Some(());
    }
    if known(&r["file"]) {
        require(known(&r["version"]) && known(&r["approvedVersion"]))?;
    }
    for other in all
        .iter()
        .filter(|o| o["id"] != r["id"] && o["candidate"] == true)
    {
        if r["digest"] != "" {
            require(norm(&r["digest"]) != norm(&other["digest"]))?;
        }
        if known(&r["file"]) {
            require(basename(&r["file"]) != basename(&other["file"]))?;
        }
        if known(&r["repo"]) && repo(r["repo"].as_str()?) == repo(other["repo"].as_str()?) {
            if full(&r["commit"]) && full(&other["commit"]) {
                require(norm(&r["commit"]) != norm(&other["commit"]))?;
            } else if let Some(id) = pr(r) {
                require(pr(other) != Some(id))?;
            }
        }
    }
    Some(())
}
fn variants(r: &Value) -> Option<()> {
    let mut hashes = HashSet::new();
    let mut names = HashSet::new();
    let mut warning = false;
    for c in rows(&r["comparisons"]) {
        if c["sha"] == "" {
            continue;
        }
        let name = basename(&c["file"]);
        warning |= !hashes.insert(norm(&c["sha"])) || (!name.is_empty() && !names.insert(name));
    }
    require(!warning || hashes.contains(&norm(&r["digest"])))
}
pub fn validate(b: &Value) -> Option<()> {
    let now = unix_timestamp_ms() as i64;
    let all = rows(&b["coordination"]);
    for r in all {
        if r["sourceTaskId"] != "" {
            find(&b["tasks"], &r["sourceTaskId"])?;
        }
        if r["status"] != "검증 완료" && r["status"] != "최종 확인" {
            continue;
        }
        require(
            r["action"] == ""
                && r["latestVerified"] == true
                && (!rows(&r["refs"]).is_empty() || !rows(&r["attachments"]).is_empty()),
        )?;
        let at = timestamp(r["evidenceAt"].as_str()?, true)?;
        require(at <= now)?;
        if r["status"] == "최종 확인" {
            require(
                known(&r["owner"])
                    && (at..=now).contains(&timestamp(r["checkedAt"].as_str()?, true)?),
            )?;
        }
        for key in rows(&r["required"]) {
            let k = key.as_str()?;
            require(known(&r[k]))?;
            if matches!(k, "commit" | "ciCommit" | "deployCommit") && r[k] != "해당 없음" {
                require(full(&r[k]))?;
            }
        }
        if known(&r["pr"]) && r["pr"] != "해당 없음" {
            require(known(&r["merge"]))?;
        }
        require(r["merge"] != "미병합" && r["ci"] != "실패")?;
        if known(&r["version"]) && known(&r["approvedVersion"]) {
            require(norm(&r["version"]) == norm(&r["approvedVersion"]))?;
        }
        if full(&r["commit"]) && full(&r["ciCommit"]) {
            require(norm(&r["commit"]) == norm(&r["ciCommit"]))?;
        }
        if r["deployment"] == "배포 완료" {
            for k in ["commit", "ciCommit", "deployCommit"] {
                require(full(&r[k]) && norm(&r[k]) == norm(&r["commit"]))?;
            }
            for k in ["ci", "smoke"] {
                require(matches!(
                    norm(&r[k]).as_str(),
                    "통과" | "성공" | "passed" | "success"
                ))?;
            }
        }
        candidate(r, all)?;
        variants(r)?;
    }
    Some(())
}
fn basis_changed(r: &Value, prev: &Value, next: &Value, old: &Value) -> bool {
    if changed(r, prev, MATERIAL) {
        return true;
    }
    let id = &r["sourceTaskId"];
    if id == "" {
        return false;
    }
    match (find(&next["tasks"], id), find(&old["tasks"], id)) {
        (Some(t), Some(p)) => {
            !same_task(t, p)
                || find(&next["documents"], &t["docId"]) != find(&old["documents"], &p["docId"])
        }
        (a, b) => a != b,
    }
}
pub fn transition(next: &Value, old: &Value) -> Option<()> {
    for prev in rows(&old["coordination"]) {
        let row = find(&next["coordination"], &prev["id"]);
        if prev["action"] != "" {
            require(row?["action"] == prev["action"])?;
        }
        if let Some(r) = row {
            if prev["latestVerified"] == true && basis_changed(r, prev, next, old) {
                require(
                    r["latestVerified"] == false && r["checkedAt"] == "" && r["evidenceAt"] == "",
                )?;
            }
        }
    }
    Some(())
}
