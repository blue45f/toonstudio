use super::{
    private_no_store_json,
    quality_schema::{document, mutation},
    validation::*,
    Board,
};
use crate::{
    crypto::{format_iso8601_utc, unix_timestamp_ms},
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    pg_rw::{admin_nestjs_quality as pg_q, PgRwError},
    routes::{creator_studio_store::parse_json, CoreState},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

// Retain the original baseline on first save, so a new release's seed cannot
// retroactively change the before-image of revision one.
#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Quality {
    baseline: Option<Value>,
    revisions: Vec<Revision>,
}
#[derive(Serialize, Deserialize)]
struct Revision {
    actor: String,
    mutation: String,
    digest: String,
    reason: String,
    at: String,
    changed: Vec<Value>,
    snapshot_changed: bool,
    after: Value,
}
impl Revision {
    fn summary(&self, n: usize) -> Value {
        json!({
            "revision": n,
            "actorId": self.actor,
            "createdAt": self.at,
            "reason": self.reason,
            "changedTaskIds": self.changed,
            "snapshotChanged": self.snapshot_changed
        })
    }
}
impl Board for Quality {
    const NAME: &'static str = "admin_nestjs_quality";
    fn valid(&self) -> bool {
        let now = unix_timestamp_ms() as i64;
        self.revisions.is_empty() == self.baseline.is_none()
            && self
                .baseline
                .iter()
                .chain(self.revisions.iter().map(|r| &r.after))
                .all(|doc| document(&mut doc.clone(), now).is_some())
    }
}
fn seed_document() -> Option<Value> {
    // packages/contracts/src/admin-nestjs-quality-seed.ts: createNestBoardDocument()
    serde_json::from_str(include_str!("quality_seed.json")).ok()
}

fn stamp_document(
    before: &Value,
    mut after: Value,
    at: &str,
    now_ms: i64,
    after_invalid_msg: &str,
) -> Result<(Value, Vec<String>, bool), String> {
    let invalid = || pg_q::INVALID_BOARD_FORMAT_MESSAGE.to_string();
    for t in rows(&before["tasks"]) {
        let new = find(&after["tasks"], &t["id"]);
        if t["approvalRequired"] == true && !new.is_some_and(|n| n["approvalRequired"] == true) {
            return Err("기존 승인 대기 항목을 삭제하거나 승인 요구를 해제할 수 없어요.".into());
        }
    }
    let mut changed = vec![];
    for t in after["tasks"].as_array_mut().ok_or_else(invalid)? {
        let old = find(&before["tasks"], &t["id"]);
        if let Some(saved) = old {
            t["revision"] = saved["revision"].clone();
            if let Some(updated) = saved.get("updatedAt") {
                t["updatedAt"] = updated.clone();
            } else {
                t.as_object_mut().ok_or_else(invalid)?.remove("updatedAt");
            }
            if t == saved {
                continue;
            }
        }
        let task_id = t["id"].as_str().ok_or_else(invalid)?.to_owned();
        changed.push(task_id);
        t["revision"] = json!(old.and_then(|s| s["revision"].as_u64()).unwrap_or(0) + 1);
        t["updatedAt"] = json!(at);
    }
    for t in rows(&before["tasks"]) {
        if find(&after["tasks"], &t["id"]).is_none() {
            let task_id = t["id"].as_str().ok_or_else(invalid)?.to_owned();
            changed.push(task_id);
        }
    }
    document(&mut after, now_ms).ok_or_else(|| after_invalid_msg.to_string())?;
    let snapshot_changed = before["snapshot"] != after["snapshot"];
    Ok((after, changed, snapshot_changed))
}

fn unavailable_503() -> HttpResponse {
    private_no_store_json(
        503,
        &json!({
            "code": "nestjs_board_unavailable",
            "message": pg_q::BOARD_UNAVAILABLE_MESSAGE,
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
        .ok_or_else(|| private_no_store_err(ApiError::unauthorized(None, pg_q::LOGIN_REQUIRED_MESSAGE)))
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_admin_nestjs_quality_error",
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
        PgRwError::BadRequest(m) => Err(private_no_store_err(ApiError::bad_request(&m))),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => Err(private_no_store_err(ApiError::conflict(
            code.as_deref().unwrap_or("CONFLICT"),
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

pub(super) fn handle_pg17_board(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let Some(pool) = state.pg_rw.as_deref() else {
        return Ok(unavailable_503());
    };
    let uid = require_uid(ctx)?;
    let Some(seed_doc) = seed_document() else {
        return Ok(unavailable_503());
    };
    let outcome = if req.method == HttpMethod::Post {
        if let Err(err) = pg_q::ensure_actor(pool, uid, true) {
            return map_pg_rw_error(err);
        }
        let now = unix_timestamp_ms() as i64;
        let invalid = || {
            private_no_store_err(ApiError::bad_request(pg_q::INVALID_BOARD_FORMAT_MESSAGE))
        };
        let mut body =
            mutation(parse_json(req).map_err(private_no_store_err)?, now).ok_or_else(invalid)?;
        let request_digest = pg_q::canonical_digest(&body);
        let mutation_id = body["mutationId"].as_str().ok_or_else(invalid)?.to_owned();
        let expected_revision = body["expectedRevision"]
            .as_i64()
            .and_then(|n| i32::try_from(n).ok())
            .ok_or_else(invalid)?;
        let reason = body["reason"].as_str().ok_or_else(invalid)?.to_owned();
        let next_doc = body["document"].take();
        let input = pg_q::NestBoardSaveInput {
            mutation_id,
            expected_revision,
            request_digest,
            reason,
            seed_document: seed_doc,
        };
        pg_q::save_board_mutation(pool, uid, input, move |before, _rev, at, now_ms| {
            stamp_document(
                before,
                next_doc,
                at,
                now_ms,
                pg_q::INVALID_AFTER_DOCUMENT_MESSAGE,
            )
            .map_err(PgRwError::BadRequest)
        })
    } else {
        pg_q::read_board_view(pool, uid, seed_doc)
    };
    match outcome {
        Ok(data) => Ok(private_no_store_json(200, &data)),
        Err(err) => map_pg_rw_error(err),
    }
}

pub(super) fn handle_pg17_history(
    raw_revision: &str,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let Some(pool) = state.pg_rw.as_deref() else {
        return Ok(unavailable_503());
    };
    let uid = require_uid(ctx)?;
    if let Err(err) = pg_q::ensure_actor(pool, uid, false) {
        return map_pg_rw_error(err);
    }
    let revision = match pg_q::parse_history_revision(raw_revision) {
        Ok(rev) => rev,
        Err(err) => return map_pg_rw_error(err),
    };
    match pg_q::get_history_detail(pool, uid, revision) {
        Ok(data) => Ok(private_no_store_json(200, &data)),
        Err(err) => map_pg_rw_error(err),
    }
}

impl Quality {
    fn current(&self) -> Result<Value, ApiError> {
        if let Some(r) = self.revisions.last() {
            return Ok(r.after.clone());
        }
        seed_document().ok_or_else(|| database_unavailable_503(Self::NAME))
    }
    pub fn view(&self, edit: bool) -> Result<Value, ApiError> {
        let history: Vec<_> = self
            .revisions
            .iter()
            .enumerate()
            .rev()
            .take(20)
            .map(|(i, r)| r.summary(i + 1))
            .collect();
        Ok(json!({
            "document": self.current()?,
            "revision": self.revisions.len(),
            "updatedAt": self.revisions.last().map(|r|&r.at),
            "history": history,
            "canEdit": edit
        }))
    }
    pub fn detail(&self, n: usize) -> Result<Value, ApiError> {
        let r = self
            .revisions
            .get(n - 1)
            .ok_or_else(|| private_no_store_err(ApiError::not_found("변경 이력을 찾을 수 없어요.")))?;
        let mut result = r.summary(n);
        result["before"] = if n == 1 {
            json!(self.baseline)
        } else {
            self.revisions[n - 2].after.clone()
        };
        result["after"] = r.after.clone();
        Ok(result)
    }
    pub fn save(&mut self, actor: &str, input: Value) -> Result<(), ApiError> {
        let now = unix_timestamp_ms();
        let invalid = || private_no_store_err(ApiError::bad_request("검증 보드의 형식을 확인해주세요."));
        let mut body = mutation(input, now as i64).ok_or_else(invalid)?;
        let digest = digest(&body);
        let mutation = body["mutationId"].as_str().ok_or_else(invalid)?.to_owned();
        if let Some(r) = self
            .revisions
            .iter()
            .find(|r| r.actor == actor && r.mutation == mutation)
        {
            if digest == r.digest {
                return Ok(());
            }
            return Err(private_no_store_err(ApiError::new(
                409,
                json!({"code":"nestjs_board_mutation_conflict","message":"같은 요청 ID의 내용이 달라요."}),
            )));
        }
        if body["expectedRevision"] != self.revisions.len() {
            return Err(private_no_store_err(ApiError::new(
                409,
                json!({"code":"nestjs_board_conflict","currentRevision":self.revisions.len(),"message":"다른 관리자가 보드를 변경했어요. 초안을 내보낸 뒤 최신 기록과 비교해주세요."}),
            )));
        }
        let before = self.current()?;
        let at = format_iso8601_utc(now);
        let (after, changed_ids, snapshot_changed) = stamp_document(
            &before,
            body["document"].take(),
            &at,
            now as i64,
            pg_q::INVALID_BOARD_FORMAT_MESSAGE,
        )
        .map_err(|msg| private_no_store_err(ApiError::bad_request(&msg)))?;
        let reason = body["reason"].as_str().ok_or_else(invalid)?.to_owned();
        let changed = changed_ids.into_iter().map(Value::String).collect();
        if self.baseline.is_none() {
            self.baseline = Some(before);
        }
        self.revisions.push(Revision {
            actor: actor.into(),
            mutation,
            digest,
            reason,
            at,
            changed,
            snapshot_changed,
            after,
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        aes_gcm::VerifiedSession,
        config::ServerConfig,
        http_types::parse_request_target,
        pg_read::PgReadSettings,
        pg_rw::PgRwPool,
        pg_tls::PgConnectionMode,
        routes::admin_boards::handle_quality_with_state,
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
            request_id: "req-quality".into(),
            auth_user: user_id.map(|id| VerifiedSession {
                user_id: id.into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        }
    }

    fn err_has_private_no_store(err: &ApiError) -> bool {
        err.headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store")
    }

    fn res_has_private_no_store(res: &HttpResponse) -> bool {
        res.headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store")
    }

    #[test]
    fn pg17_quality_fails_closed_503_when_enabled_without_pool() {
        let mut cfg = ServerConfig::from_env_map(|_| None).unwrap();
        cfg.rust_pg17_domains
            .insert("admin-nestjs-quality".into());
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test");
        let anon = make_ctx(None);
        for req in [
            make_req(HttpMethod::Get, "/api/admin/quality/nestjs", b""),
            make_req(HttpMethod::Post, "/api/admin/quality/nestjs", b"{}"),
            make_req(HttpMethod::Get, "/api/admin/quality/nestjs/history/1", b""),
        ] {
            match handle_quality_with_state(&req, &anon, &state) {
                Ok(Some(res)) => {
                    assert_eq!(res.status, 503);
                    assert!(res_has_private_no_store(&res));
                }
                Ok(None) => panic!("expected Some(503) response"),
                Err(err) => panic!("expected 503 response, got err status {}", err.status),
            }
        }
    }

    #[test]
    fn quality_4xx_errors_include_private_no_store_header() {
        let uid_err = require_uid(&make_ctx(None)).expect_err("expected 401");
        assert_eq!(uid_err.status, 401);
        assert!(err_has_private_no_store(&uid_err));

        for (pg_err, expected) in [
            (PgRwError::Unauthorized("u".into()), 401),
            (PgRwError::Forbidden("f".into()), 403),
            (PgRwError::NotFound("n".into()), 404),
            (PgRwError::BadRequest("b".into()), 400),
            (
                PgRwError::Conflict {
                    code: Some("c".into()),
                    message: "m".into(),
                    details: None,
                },
                409,
            ),
            (PgRwError::RateLimited("r".into()), 429),
        ] {
            match map_pg_rw_error(pg_err) {
                Err(err) => {
                    assert_eq!(err.status, expected);
                    assert!(err_has_private_no_store(&err));
                }
                Ok(_) => panic!("expected Err({expected})"),
            }
        }

        let detail_err = Quality::default().detail(1).expect_err("expected 404");
        assert_eq!(detail_err.status, 404);
        assert!(err_has_private_no_store(&detail_err));

        let save_err = Quality::default()
            .save("admin-1", json!({}))
            .expect_err("expected 400");
        assert_eq!(save_err.status, 400);
        assert!(err_has_private_no_store(&save_err));
    }

    #[test]
    fn pg17_board_and_history_check_actor_before_parsing_bad_input() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("postgres://op:qPw@127.0.0.1:{port}/app?sslmode=disable"),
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
        let bad_post = make_req(HttpMethod::Post, "/api/admin/quality/nestjs", b"{bad");
        let bad_actor = make_ctx(Some(" admin"));
        let valid_actor = make_ctx(Some("user-1"));

        match handle_pg17_board(&bad_post, &bad_actor, &state) {
            Err(err) => {
                assert_eq!(err.status, 403);
                assert!(err_has_private_no_store(&err));
            }
            Ok(res) => panic!("expected 403, got {}", res.status),
        }
        match handle_pg17_board(&bad_post, &valid_actor, &state) {
            Ok(res) => {
                assert_eq!(res.status, 503);
                assert!(res_has_private_no_store(&res));
            }
            Err(err) => panic!("expected 503 before body parse, got err {}", err.status),
        }
        match handle_pg17_history("not-a-rev", &bad_actor, &state) {
            Err(err) => {
                assert_eq!(err.status, 403);
                assert!(err_has_private_no_store(&err));
            }
            Ok(res) => panic!("expected 403, got {}", res.status),
        }
        match handle_pg17_history("not-a-rev", &valid_actor, &state) {
            Ok(res) => {
                assert_eq!(res.status, 503);
                assert!(res_has_private_no_store(&res));
            }
            Err(err) => panic!("expected 503 before revision parse, got err {}", err.status),
        }
    }
}
