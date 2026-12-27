//! Personal review ledger. Only the authenticated owner can export or mutate it.
use super::{coordination, validation::*, Board};
use crate::{
    crypto::{format_iso8601_utc, unix_timestamp_ms},
    security_middleware::ApiError,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Submissions(BTreeMap<String, Record>);
#[derive(Default, Serialize, Deserialize)]
struct Record {
    board: Value,
    history: Vec<Audit>,
}
#[derive(Serialize, Deserialize)]
struct Audit {
    id: String,
    at: String,
    summary: String,
    request: String,
    before: String,
    after: String,
}
impl Board for Submissions {
    const NAME: &'static str = "admin_final_submission";
    fn valid(&self) -> bool {
        self.0.values().all(|r| {
            r.board["revision"] == r.history.len()
                && r.history
                    .last()
                    .is_some_and(|a| r.board["updatedAt"] == a.at && a.after == digest(&r.board))
                && validate(&mut r.board.clone()).is_some()
        })
    }
}
fn error(code: &str, message: &str) -> ApiError {
    ApiError::new(
        400,
        json!({"code":format!("final_submission_{code}"),"message":message}),
    )
}
fn envelope(v: &Value) -> Option<(&str, usize, &str)> {
    exact(v, "board expectedRevision mutationId summary")?;
    let expected = integer(&v["expectedRevision"])?;
    require(expected <= 2147483646)?;
    Some((
        uuid(&v["mutationId"])?,
        expected as usize,
        text(&v["summary"], 500, true)?,
    ))
}
impl Submissions {
    pub fn view(&self, user: &str) -> Value {
        let Some(r) = self.0.get(user) else {
            return json!({"board":null,"revision":0,"updatedAt":null,"ownerUserId":user,"history":[]});
        };
        let history: Vec<_> = r
            .history
            .iter()
            .enumerate()
            .rev()
            .take(100)
            .map(|(i, a)| json!({"id":a.id,"revision":i+1,"changedAt":a.at,"summary":a.summary}))
            .collect();
        json!({"board":r.board,"revision":r.history.len(),"updatedAt":r.board["updatedAt"],"ownerUserId":user,"history":history})
    }
    pub fn save(&mut self, user: &str, mut input: Value) -> Result<Value, ApiError> {
        let (id, expected, summary) = envelope(&input).ok_or_else(|| {
            error(
                "invalid_request",
                "저장 요청의 버전·요청 ID·변경 요약을 확인해 주세요.",
            )
        })?;
        let (id, summary) = (id.to_ascii_lowercase(), summary.to_owned());
        let invalid = || {
            error(
                "invalid_board",
                "점검 보드의 형식·근거·승인 항목과 서버 기준 버전을 확인해 주세요.",
            )
        };
        validate(&mut input["board"]).ok_or_else(invalid)?;
        if input["board"]["revision"] != expected {
            return Err(invalid());
        }
        let request = digest(&input);
        let mut next = input["board"].take();
        let current = self.0.get(user);
        let revision = current.map_or(0, |r| r.history.len());
        let conflict = |message: &str| {
            ApiError::new(
                409,
                json!({"code":"final_submission_conflict","currentRevision":revision,"message":message}),
            )
        };
        if let Some(prior) = current.and_then(|r| r.history.iter().find(|a| a.id == id)) {
            if prior.request != request {
                return Err(conflict("같은 저장 요청 ID의 내용이나 요약이 달라요. 입력을 보관하고 새 요청으로 저장해 주세요."));
            }
            return Ok(self.view(user));
        }
        if revision != expected {
            return Err(conflict("다른 기기에서 기록이 변경됐어요. 현재 입력을 보관하고 최신 저장본을 다시 확인해 주세요."));
        }
        let old = current.map_or(&Value::Null, |r| &r.board);
        if next.get("coordination").is_none() && old.get("coordination").is_some() {
            next["coordination"] = old["coordination"].clone();
        }
        transition(&next, old).ok_or_else(|| {
            error(
                "invalid_transition",
                "승인 항목과 변경된 파일의 최종 확인 근거를 다시 검토해 주세요.",
            )
        })?;
        let at = format_iso8601_utc(unix_timestamp_ms());
        next["revision"] = json!(revision + 1);
        next["updatedAt"] = json!(at);
        for t in next["tasks"].as_array_mut().ok_or_else(invalid)? {
            t["updatedAt"] = find(&old["tasks"], &t["id"])
                .filter(|prev| same_task(t, prev))
                .map_or_else(|| json!(at), |prev| prev["updatedAt"].clone());
        }
        validate(&mut next).ok_or_else(invalid)?;
        let audit = Audit {
            id,
            at,
            summary,
            request,
            before: digest(old),
            after: digest(&next),
        };
        let r = self.0.entry(user.into()).or_default();
        r.board = next;
        r.history.push(audit);
        Ok(self.view(user))
    }
}
const DOCS: [&str; 3] = ["report", "business", "ledger"];
const APPROVALS: [(&str, &str); 4] = [
    ("ACTION-01", "문서 수정"),
    ("ACTION-02", "제출 파일 교체"),
    ("ACTION-03", "플랫폼 실제 제출"),
    ("ACTION-04", "외부 계정 접근"),
];
fn validate(b: &mut Value) -> Option<()> {
    bounded(b, 12, 100000, 2 * 1024 * 1024)?;
    let has_coord = b.get("coordination").is_some();
    exact(
        b,
        if has_coord {
            "schemaVersion revision updatedAt tasks documents sources coordination"
        } else {
            "schemaVersion revision updatedAt tasks documents sources"
        },
    )?;
    require(b["schemaVersion"] == 1)?;
    integer(&b["revision"])?;
    dates(b, "updatedAt")?;
    for (key, max) in [
        ("documents", 50),
        ("tasks", 300),
        ("sources", 200),
        ("coordination", 300),
    ] {
        if key == "coordination" && !has_coord {
            continue;
        }
        list(&b[key], max)?;
        for row in b[key].as_array_mut()? {
            row.as_object()?;
            trim_id(row.get_mut("id")?)?;
            match key {
                "documents" => document(row)?,
                "coordination" => coordination::schema(row)?,
                "sources" => {
                    exact(row, "id title url type observedAt note")?;
                    text(&row["title"], 12000, true)?;
                    strings(row, "type note", 12000, false)?;
                    if row["url"] != "" {
                        http_url(&row["url"])?;
                    }
                    dates(row, "observedAt")?;
                }
                _ => (),
            }
        }
        unique(&b[key], "id")?;
    }
    for id in DOCS {
        find(&b["documents"], &json!(id))?;
    }
    for (id, title) in APPROVALS {
        let t = find(&b["tasks"], &json!(id))?;
        require(t["title"] == title && t["approvalRequired"] == true && t["unresolved"] == true)?;
    }
    for t in rows(&b["tasks"]) {
        task(t, &b["documents"])?;
    }
    coordination::validate(b)
}
fn document(d: &Value) -> Option<()> {
    exact(
        d,
        "id label fileName version versionBasis authoredAt modifiedAt metadataNote sourceUrl \
        availability candidateState candidateEvidence finalizedAt expectedFormat \
        formatStatus fileHash bytes lastConfirmedAt notes platform",
    )?;
    text(&d["label"], 12000, true)?;
    strings(
        d,
        "fileName version versionBasis metadataNote expectedFormat fileHash bytes notes",
        12000,
        false,
    )?;
    require(d["bytes"].as_str()?.bytes().all(|b| b.is_ascii_digit()))?;
    dates(d, "authoredAt modifiedAt finalizedAt lastConfirmedAt")?;
    for key in ["sourceUrl", "candidateEvidence"] {
        if d[key] != "" {
            http_url(&d[key])?;
        }
    }
    one_of(
        &d["availability"],
        &["미확보", "메타데이터 확인", "내용 확인"],
    )?;
    one_of(
        &d["candidateState"],
        &["미확인", "검토 후보", "최종본 확정"],
    )?;
    one_of(&d["formatStatus"], &["미확인", "적합 확인", "문제 확인"])?;
    if d["formatStatus"] != "미확인" {
        strings(d, "notes lastConfirmedAt sourceUrl", 12000, true)?;
        require(d["availability"] != "미확보")?;
    }
    if d["candidateState"] == "최종본 확정" {
        strings(d, "fileName candidateEvidence finalizedAt", 12000, true)?;
    }
    let p = &d["platform"];
    exact(
        p,
        "status fileName version hash uploadedAt submittedAt evidenceUrl receipt observedAt \
        comparison comparisonNote",
    )?;
    strings(
        p,
        "fileName version hash receipt comparisonNote",
        12000,
        false,
    )?;
    dates(p, "uploadedAt submittedAt observedAt")?;
    if p["evidenceUrl"] != "" {
        http_url(&p["evidenceUrl"])?;
    }
    one_of(&p["status"], &["미확인", "제출 확인", "미제출 확인"])?;
    one_of(&p["comparison"], &["미확인", "일치 확인", "차이 확인"])?;
    if p["status"] != "미확인" || p["comparison"] != "미확인" {
        strings(p, "evidenceUrl observedAt", 4096, true)?;
    }
    if p["comparison"] != "미확인" {
        strings(p, "fileName comparisonNote", 12000, true)?;
        text(&d["fileName"], 12000, true)?;
    }
    if p["comparison"] == "일치 확인" {
        let norm = |s: &str| {
            s.to_ascii_lowercase()
                .strip_prefix("sha256:")
                .unwrap_or(s)
                .trim()
                .to_ascii_lowercase()
        };
        let (a, b) = (norm(d["fileHash"].as_str()?), norm(p["hash"].as_str()?));
        require(!hex(&a, 64) || !hex(&b, 64) || a == b)?;
    }
    Some(())
}
fn task(t: &Value, docs: &Value) -> Option<()> {
    exact(
        t,
        "id title category docId status priority issueType fileName version authoredAt \
        modifiedAt evidenceLinks attachments discrepancy nextAction lastConfirmedAt \
        confirmedBy confirmationNote approvalRequired unresolved updatedAt provenance",
    )?;
    text(&t["title"], 12000, true)?;
    strings(
        t,
        "category docId fileName version discrepancy nextAction confirmedBy confirmationNote \
        provenance",
        12000,
        false,
    )?;
    dates(t, "authoredAt modifiedAt lastConfirmedAt updatedAt")?;
    one_of(
        &t["status"],
        &["미확인", "검토 필요", "보완 중", "승인 대기", "최종 확인"],
    )?;
    one_of(&t["priority"], &["높음", "보통"])?;
    one_of(&t["issueType"], &["미확인", "차이 확인", "확인 필요"])?;
    links(&t["attachments"])?;
    links(&t["evidenceLinks"])?;
    let doc = find(docs, &t["docId"]);
    require(t["docId"] == "" || doc.is_some())?;
    require(
        !t["approvalRequired"].as_bool()?
            || (t["status"] == "승인 대기" && t["category"] == "승인 대기"),
    )?;
    let unresolved = t["unresolved"].as_bool()?;
    if t["status"] == "최종 확인" {
        require(
            !unresolved
                && (!rows(&t["attachments"]).is_empty() || !rows(&t["evidenceLinks"]).is_empty()),
        )?;
        strings(
            t,
            "confirmationNote confirmedBy lastConfirmedAt",
            12000,
            true,
        )?;
        let observed = |d: &Value| {
            d["platform"]["status"] != "미확인" && d["platform"]["comparison"] != "미확인"
        };
        if t["id"] == "PLATFORM-01" {
            for id in DOCS {
                require(observed(find(docs, &json!(id))?))?;
            }
        } else if t["category"] == "플랫폼" {
            require(observed(doc?))?;
        }
        if t["category"] == "최종본" {
            require(doc?["candidateState"] == "최종본 확정")?;
        }
    }
    Some(())
}
const IDENTITY: &str = "fileName version fileHash sourceUrl";
fn transition(next: &Value, old: &Value) -> Option<()> {
    coordination::transition(next, old)?;
    for prev in rows(&old["documents"]) {
        let d = find(&next["documents"], &prev["id"])?;
        if changed(d, prev, IDENTITY) {
            require(
                d["candidateState"] != "최종본 확정"
                    && d["candidateEvidence"] == ""
                    && d["finalizedAt"] == ""
                    && d["lastConfirmedAt"] == ""
                    && d["formatStatus"] == "미확인"
                    && d["platform"]["comparison"] == "미확인",
            )?;
        }
        if changed(&d["platform"], &prev["platform"], "fileName version hash") {
            require(d["platform"]["comparison"] == "미확인")?;
        }
    }
    for prev in rows(&old["tasks"]) {
        let t = find(&next["tasks"], &prev["id"]);
        if prev["approvalRequired"] == true {
            require(t?["approvalRequired"] == true)?;
        }
        if prev["status"] == "최종 확인" && t.is_some_and(|v| v["status"] == "최종 확인") {
            require(!changed(
                t?,
                prev,
                "fileName version docId category evidenceLinks attachments discrepancy",
            ))?;
        }
    }
    for t in rows(&next["tasks"])
        .iter()
        .filter(|t| t["status"] == "최종 확인")
    {
        let global = t["id"] == "PLATFORM-01";
        for prev in rows(&old["documents"]) {
            let id = prev["id"].as_str()?;
            if t["docId"] != id
                && !(global && DOCS.contains(&id))
                && !(t["category"] == "증빙 대조" && matches!(id, "report" | "ledger"))
            {
                continue;
            }
            let doc = find(&next["documents"], &prev["id"])?;
            require(!changed(doc, prev, IDENTITY))?;
            if global || t["category"] == "플랫폼" {
                require(doc["platform"] == prev["platform"])?;
            } else if t["category"] == "파일 형식" {
                require(!changed(
                    doc,
                    prev,
                    "formatStatus expectedFormat availability lastConfirmedAt notes bytes",
                ))?;
            } else if t["category"] == "최종본" {
                require(!changed(
                    doc,
                    prev,
                    "candidateState candidateEvidence finalizedAt",
                ))?;
            }
        }
    }
    Some(())
}
