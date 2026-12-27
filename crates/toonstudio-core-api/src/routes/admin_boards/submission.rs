//! Personal review ledger. Only the authenticated owner can export or mutate it.
use super::{coordination, private_no_store_json, validation::*, Board};
use crate::{
    crypto::{format_iso8601_utc, unix_timestamp_ms},
    http_types::{HttpRequest, HttpResponse},
    pg_rw::{submission_review as pg_sr, PgRwError},
    routes::{creator_studio_store::parse_json, CoreState},
    security_middleware::{ApiError, RequestContext},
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
const INVALID_BOARD_MESSAGE: &str =
    "점검 보드의 형식·근거·승인 항목과 서버 기준 버전을 확인해 주세요.";
const INVALID_TRANSITION_MESSAGE: &str =
    "승인 항목과 변경된 파일의 최종 확인 근거를 다시 검토해 주세요.";
struct ParsedSaveRequest {
    mutation_id: String,
    expected_revision: usize,
    summary: String,
    request_digest: String,
    board: Value,
}
fn parse_save_request(mut input: Value, canonical: bool) -> Result<ParsedSaveRequest, ApiError> {
    let (id, expected, summary) = envelope(&input)
        .ok_or_else(|| error("invalid_request", pg_sr::INVALID_REQUEST_MESSAGE))?;
    if canonical && summary.contains('\0') {
        return Err(error("invalid_request", pg_sr::INVALID_REQUEST_MESSAGE));
    }
    let (mutation_id, summary) = (id.to_ascii_lowercase(), summary.to_owned());
    let invalid = || error("invalid_board", INVALID_BOARD_MESSAGE);
    validate(&mut input["board"]).ok_or_else(invalid)?;
    if input["board"]["revision"] != expected {
        return Err(invalid());
    }
    let request_digest = if canonical {
        pg_sr::canonical_digest(&input)
    } else {
        digest(&input)
    };
    let board = input["board"].take();
    Ok(ParsedSaveRequest {
        mutation_id,
        expected_revision: expected,
        summary,
        request_digest,
        board,
    })
}
fn apply_board_transition(
    old: &Value,
    mut next: Value,
    next_revision: usize,
    at: &str,
) -> Result<Value, (&'static str, &'static str)> {
    let invalid = ("invalid_board", INVALID_BOARD_MESSAGE);
    if next.get("coordination").is_none() && old.get("coordination").is_some() {
        next["coordination"] = old["coordination"].clone();
    }
    transition(&next, old).ok_or(("invalid_transition", INVALID_TRANSITION_MESSAGE))?;
    next["revision"] = json!(next_revision);
    next["updatedAt"] = json!(at);
    for t in next["tasks"].as_array_mut().ok_or(invalid)? {
        t["updatedAt"] = find(&old["tasks"], &t["id"])
            .filter(|prev| same_task(t, prev))
            .map_or_else(|| json!(at), |prev| prev["updatedAt"].clone());
    }
    validate(&mut next).ok_or(invalid)?;
    Ok(next)
}
fn unavailable_503() -> HttpResponse {
    private_no_store_json(
        503,
        &json!({
            "code": "final_submission_storage_unavailable",
            "message": pg_sr::STORAGE_UNAVAILABLE_MESSAGE,
        }),
    )
}
fn private_no_store_err(mut err: ApiError) -> ApiError {
    if (400..500).contains(&err.status) {
        if !err
            .headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
        {
            err.headers
                .push(("Cache-Control".into(), "private, no-store".into()));
        }
        if !err
            .headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("pragma"))
        {
            err.headers.push(("Pragma".into(), "no-cache".into()));
        }
    }
    err
}
fn require_uid(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| private_no_store_err(ApiError::forbidden(pg_sr::LOGIN_REQUIRED_MESSAGE)))
}
fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_admin_final_submission_error",
            "kind": kind,
            "message": redacted,
        })
    );
}
fn map_pg_rw_error(err: PgRwError) -> Result<HttpResponse, ApiError> {
    match err {
        PgRwError::Unauthorized(m) => Err(private_no_store_err(ApiError::unauthorized(None, &m))),
        PgRwError::Forbidden(m) => Err(private_no_store_err(ApiError::forbidden(&m))),
        PgRwError::NotFound(m) => Err(private_no_store_err(ApiError::not_found(&m))),
        PgRwError::BadRequest(m) => {
            let err = match m.as_str() {
                pg_sr::INVALID_REQUEST_MESSAGE => error("invalid_request", &m),
                INVALID_BOARD_MESSAGE => error("invalid_board", &m),
                INVALID_TRANSITION_MESSAGE => error("invalid_transition", &m),
                _ => ApiError::bad_request(&m),
            };
            Err(private_no_store_err(err))
        }
        PgRwError::Conflict {
            code,
            message,
            details,
        } => Err(private_no_store_err(ApiError::conflict(
            code.as_deref().unwrap_or(pg_sr::CONFLICT_CODE),
            &message,
            details,
        ))),
        PgRwError::RateLimited(m) => Err(private_no_store_err(ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "code": "RATE_LIMITED",
                "message": m,
            }),
        ))),
        PgRwError::Unavailable(msg) => {
            log_pg_rw_error("unavailable", &msg);
            Ok(unavailable_503())
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error("invalid_config", &msg);
            Ok(unavailable_503())
        }
    }
}
pub(super) fn handle_pg17_read(
    export: bool,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let Some(pool) = state.pg_rw.as_deref() else {
        return Ok(unavailable_503());
    };
    let uid = require_uid(ctx)?;
    let outcome = if export {
        pg_sr::export_snapshot(pool, uid)
    } else {
        pg_sr::read_snapshot(pool, uid)
    };
    match outcome {
        Ok(data) => Ok(private_no_store_json(200, &data)),
        Err(err) => map_pg_rw_error(err),
    }
}
pub(super) fn handle_pg17_save(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let Some(pool) = state.pg_rw.as_deref() else {
        return Ok(unavailable_503());
    };
    let uid = require_uid(ctx)?;
    if let Err(err) = pg_sr::check_ready(pool, uid) {
        return map_pg_rw_error(err);
    }
    let body = parse_json(req).map_err(private_no_store_err)?;
    let parsed = parse_save_request(body, true).map_err(private_no_store_err)?;
    let expected_revision = i32::try_from(parsed.expected_revision).map_err(|_| {
        private_no_store_err(error("invalid_request", pg_sr::INVALID_REQUEST_MESSAGE))
    })?;
    let summary = parsed.summary;
    let next_board = parsed.board;
    let input = pg_sr::FinalSubmissionSaveInput {
        mutation_id: parsed.mutation_id,
        expected_revision,
        request_digest: parsed.request_digest,
        summary: summary.clone(),
    };
    let outcome = pg_sr::save_mutation(pool, uid, input, move |current, revision, at| {
        let old = current.unwrap_or(&Value::Null);
        let next_rev = revision
            .checked_add(1)
            .and_then(|r| usize::try_from(r).ok())
            .ok_or_else(|| PgRwError::Unavailable(pg_sr::STORAGE_UNAVAILABLE_MESSAGE.into()))?;
        let after = apply_board_transition(old, next_board, next_rev, at)
            .map_err(|(_, message)| PgRwError::BadRequest(message.into()))?;
        let before_digest = pg_sr::canonical_digest(old);
        let after_digest = pg_sr::canonical_digest(&after);
        Ok((after, summary, before_digest, after_digest))
    });
    match outcome {
        Ok(data) => Ok(private_no_store_json(200, &data)),
        Err(err) => map_pg_rw_error(err),
    }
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
    pub fn save(&mut self, user: &str, input: Value) -> Result<Value, ApiError> {
        let parsed = parse_save_request(input, false)?;
        let current = self.0.get(user);
        let revision = current.map_or(0, |r| r.history.len());
        let conflict = |message: &str| {
            ApiError::new(
                409,
                json!({"code":pg_sr::CONFLICT_CODE,"currentRevision":revision,"message":message}),
            )
        };
        if let Some(prior) = current
            .and_then(|r| r.history.iter().find(|a| a.id == parsed.mutation_id))
        {
            if prior.request != parsed.request_digest {
                return Err(conflict(pg_sr::MUTATION_CONFLICT_MESSAGE));
            }
            return Ok(self.view(user));
        }
        if revision != parsed.expected_revision {
            return Err(conflict(pg_sr::REVISION_CONFLICT_MESSAGE));
        }
        let old = current.map_or(&Value::Null, |r| &r.board);
        let at = format_iso8601_utc(unix_timestamp_ms());
        let next = apply_board_transition(old, parsed.board, revision + 1, &at)
            .map_err(|(code, message)| error(code, message))?;
        let audit = Audit {
            id: parsed.mutation_id,
            at,
            summary: parsed.summary,
            request: parsed.request_digest,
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        aes_gcm::VerifiedSession,
        config::ServerConfig,
        http_types::{parse_request_target, HttpMethod, ResponseBody},
        pg_read::PgReadSettings,
        pg_rw::PgRwPool,
        pg_tls::PgConnectionMode,
        routes::admin_boards::{handle_final_submission_with_state, matches_final_submission_path},
        storage::InMemoryStorage,
    };
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, body: &'static [u8]) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![],
            body: bytes::Bytes::from_static(body),
        }
    }
    fn make_ctx(user_id: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-submission".into(),
            auth_user: user_id.map(|id| VerifiedSession {
                user_id: id.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }
    fn closed_port_state() -> (CoreState, u16) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://op:qPwSecret99@127.0.0.1:{port}/app?sslmode=disable", "postgres"),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        let mut state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            Arc::new(InMemoryStorage::new()),
            "in-memory-test",
        );
        state.pg_rw = Some(Arc::new(pool));
        (state, port)
    }
    fn has_no_store<S: AsRef<str>>(headers: &[(S, S)]) -> bool {
        let cc = headers
            .iter()
            .any(|(k, v)| k.as_ref().eq_ignore_ascii_case("cache-control") && v.as_ref() == "private, no-store");
        let pragma = headers
            .iter()
            .any(|(k, v)| k.as_ref().eq_ignore_ascii_case("pragma") && v.as_ref() == "no-cache");
        cc && pragma
    }
    fn assert_unavailable_503(res: &HttpResponse, secrets: &[&str]) {
        assert_eq!(res.status, 503);
        assert!(has_no_store(&res.headers));
        let (raw, body) = match &res.body {
            ResponseBody::Bytes(bytes) => {
                let raw = std::str::from_utf8(bytes).expect("utf8 json body").to_owned();
                let body: Value = serde_json::from_str(&raw).expect("valid json body");
                (raw, body)
            }
            _ => panic!("expected bytes body"),
        };
        assert_eq!(body["code"], "final_submission_storage_unavailable");
        assert_eq!(body["message"], pg_sr::STORAGE_UNAVAILABLE_MESSAGE);
        for secret in secrets {
            assert!(!raw.contains(secret), "leaked secret in 503 body: {raw}");
        }
    }
    #[test]
    fn matches_only_strict_final_submission_paths() {
        for p in [
            "/api/admin/final-submission",
            "/api/admin/final-submission/export",
            "/api/admin/final-submission/save",
        ] {
            assert!(matches_final_submission_path(p), "expected match for {p}");
        }
        for p in [
            "/api/admin/final-submission/",
            "/api/admin/final-submission/other",
            "/api/admin/final-submission/save/extra",
            "/api/admin/quality/nestjs",
        ] {
            assert!(!matches_final_submission_path(p), "unexpected match for {p}");
        }
    }
    #[test]
    fn pg17_final_submission_fails_closed_503_when_enabled_without_pool() {
        let mut cfg = ServerConfig::from_env_map(|_| None).unwrap();
        cfg.rust_pg17_domains.insert("submission-review".into());
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test");
        for ctx in [make_ctx(None), make_ctx(Some("user-1"))] {
            for req in [
                make_req(HttpMethod::Get, "/api/admin/final-submission", b""),
                make_req(HttpMethod::Head, "/api/admin/final-submission", b""),
                make_req(HttpMethod::Get, "/api/admin/final-submission/export", b""),
                make_req(HttpMethod::Post, "/api/admin/final-submission/save", b"{}"),
            ] {
                match handle_final_submission_with_state(&req, &ctx, &state) {
                    Ok(Some(res)) => assert_unavailable_503(&res, &[]),
                    Ok(None) => panic!("expected Some(503)"),
                    Err(err) => panic!("expected 503 response, got err status {}", err.status),
                }
            }
        }
    }
    #[test]
    fn pg17_anon_returns_403_and_errors_include_private_no_store_and_conflict_fields() {
        let (state, _) = closed_port_state();
        let anon = make_ctx(None);
        let save_req = make_req(HttpMethod::Post, "/api/admin/final-submission/save", b"{}");
        for res in [
            handle_pg17_read(false, &anon, &state),
            handle_pg17_read(true, &anon, &state),
            handle_pg17_save(&save_req, &anon, &state),
        ] {
            let err = res.err().expect("expected 403 for anon");
            assert_eq!(err.status, 403);
            assert_eq!(err.body["message"], pg_sr::LOGIN_REQUIRED_MESSAGE);
            assert!(has_no_store(&err.headers));
        }
        let conflict = map_pg_rw_error(PgRwError::Conflict {
            code: Some(pg_sr::CONFLICT_CODE.into()),
            message: pg_sr::REVISION_CONFLICT_MESSAGE.into(),
            details: Some(json!({ "currentRevision": 7 })),
        })
        .err()
        .expect("expected 409");
        assert_eq!(conflict.status, 409);
        assert_eq!(conflict.body["code"], "final_submission_conflict");
        assert_eq!(conflict.body["currentRevision"], 7);
        assert!(has_no_store(&conflict.headers));
        for (pg_err, expected, code) in [
            (PgRwError::Unauthorized("u".into()), 401, None),
            (PgRwError::Forbidden("f".into()), 403, None),
            (PgRwError::NotFound("n".into()), 404, None),
            (PgRwError::BadRequest(pg_sr::INVALID_REQUEST_MESSAGE.into()), 400, Some("final_submission_invalid_request")),
            (PgRwError::BadRequest(INVALID_BOARD_MESSAGE.into()), 400, Some("final_submission_invalid_board")),
            (PgRwError::BadRequest(INVALID_TRANSITION_MESSAGE.into()), 400, Some("final_submission_invalid_transition")),
            (PgRwError::RateLimited("r".into()), 429, Some("RATE_LIMITED")),
        ] {
            let err = map_pg_rw_error(pg_err).err().expect("expected 4xx");
            assert_eq!(err.status, expected);
            assert!(has_no_store(&err.headers));
            if let Some(code) = code {
                assert_eq!(err.body["code"], code);
            }
        }
        let nul_summary = parse_save_request(
            json!({"board":{},"expectedRevision":0,"mutationId":"550e8400-e29b-41d4-a716-446655440000","summary":"ok\u{0}bad"}),
            true,
        )
        .err()
        .expect("expected 400 for NUL summary");
        assert_eq!(nul_summary.status, 400);
        assert_eq!(nul_summary.body["code"], "final_submission_invalid_request");
        for err in [
            PgRwError::Unavailable(concat!("postgres", "://", "op:super-secret@127.0.0.1:5432/app").into()),
            PgRwError::InvalidConfig(concat!("postgres", "://", "op:super-secret@127.0.0.1:5432/app").into()),
        ] {
            let res = map_pg_rw_error(err).expect("expected 503 response");
            assert_unavailable_503(&res, &["super-secret", "127.0.0.1", "postgres://"]);
        }
    }
    #[test]
    fn pg17_save_and_read_check_actor_and_redact_closed_port_503() {
        let (state, port) = closed_port_state();
        let port_str = port.to_string();
        let secrets = ["qPwSecret99", port_str.as_str(), "postgres://"];
        let bad_post = make_req(HttpMethod::Post, "/api/admin/final-submission/save", b"{bad");
        let bad_err = handle_pg17_save(&bad_post, &make_ctx(Some(" admin")), &state)
            .err()
            .expect("expected 403 before body parse");
        assert_eq!(bad_err.status, 403);
        assert!(has_no_store(&bad_err.headers));
        let valid_actor = make_ctx(Some("user-1"));
        assert_unavailable_503(&handle_pg17_save(&bad_post, &valid_actor, &state).expect("503"), &secrets);
        assert_unavailable_503(&handle_pg17_read(false, &valid_actor, &state).expect("503"), &secrets);
        assert_unavailable_503(&handle_pg17_read(true, &valid_actor, &state).expect("503"), &secrets);
    }
}
