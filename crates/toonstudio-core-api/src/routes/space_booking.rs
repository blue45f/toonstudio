//! 작품 팀 권한과 예약·대기열·갤러리를 같은 원장에 넣어 권한 변경과 예약 커밋을 직렬화한다.
use super::{
    creator_studio_store::{no_store_json, parse_json, CreatorStudioInner},
    CoreState,
};
use crate::{
    crypto::unix_timestamp_ms,
    http_types::{percent_decode_str, HttpMethod, HttpRequest, HttpResponse},
    pg_rw::{space_booking as pg_sb, PgRwError, PgRwPool},
    pg_tls::redact_pg_error_text,
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Spaces {
    bookings: BTreeMap<String, Booking>,
    waitlist: BTreeMap<String, Waiting>,
    likes: BTreeMap<String, BTreeMap<String, Vec<String>>>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Slot {
    id: String,
    space_id: String,
    space_name: String,
    capacity: u64,
    equipment_tags: Vec<String>,
    starts_at: i64,
    ends_at: i64,
    booker_names: Vec<String>,
    note: String,
    created_by_user_id: String,
}
#[derive(Serialize, Deserialize)]
struct Booking {
    scope: String,
    slot: Slot,
    cancelled: bool,
}
#[derive(Serialize, Deserialize)]
struct Waiting {
    scope: String,
    slot: Slot,
    requested_at: i64,
}
struct Scope<'a> {
    key: &'a str,
    storage: String,
    actor: &'a str,
}
impl<'a> Scope<'a> {
    fn resolve(
        key: &'a str,
        actor: &'a str,
        studio: &CreatorStudioInner,
    ) -> Result<Self, ApiError> {
        let key = text(key, 512).ok_or_else(|| ApiError::not_found("알 수 없는 공간 범위예요."))?;
        let parsed = serde_json::from_str::<Value>(key).ok();
        let work = parsed
            .as_ref()
            .and_then(|v| v[0].as_str())
            .filter(|s| {
                !s.is_empty()
                    && s.encode_utf16().count() <= 128
                    && *s != "virtual-demo:personal-home"
            })
            .and_then(|id| studio.works.get(id));
        let storage = if let Some(work) = work {
            // 공개 작품도 예약 명단은 소유자와 수락한 팀원에게만 보인다.
            if work.author_id != actor
                && !studio.team_members.get(&work.id).is_some_and(|list| {
                    list.iter()
                        .any(|m| m.user_id == actor && m.status == "accepted")
                })
            {
                return Err(ApiError::forbidden(
                    "이 공간의 예약과 좋아요를 볼 권한이 없어요.",
                ));
            }
            key.to_owned()
        } else {
            format!("private:{}:{actor}{key}", actor.len())
        };
        Ok(Self {
            key,
            storage,
            actor,
        })
    }
}
fn text(raw: &str, max: usize) -> Option<&str> {
    let t = raw.trim();
    (!t.is_empty() && t.encode_utf16().count() <= max).then_some(t)
}
fn list(v: &Value, count: usize, limit: usize) -> Option<Vec<String>> {
    let array = v.as_array().filter(|a| a.len() <= count)?;
    let mut out = Vec::new();
    for item in array {
        let mut len = 0;
        let s: String = item
            .as_str()?
            .trim()
            .chars()
            .take_while(|c| {
                len += c.len_utf16();
                len <= limit
            })
            .collect();
        if !s.is_empty() && !out.contains(&s) {
            out.push(s)
        }
    }
    Some(out)
}
fn epoch(v: &Value) -> Option<i64> {
    let n = v.as_f64()?.floor();
    (n.abs() <= 9_007_199_254_740_991.).then_some(n as i64)
}
impl Slot {
    fn parse(v: &Value, actor: &str) -> Result<Self, ApiError> {
        let invalid = || ApiError::bad_request("예약 정보가 올바르지 않아요.");
        let field = |name: &str, max| {
            v[name]
                .as_str()
                .and_then(|s| text(s, max))
                .map(str::to_owned)
                .ok_or_else(invalid)
        };
        let capacity = v["capacity"]
            .as_f64()
            .filter(|n| n.fract() == 0. && (1.0..=1000.).contains(n))
            .ok_or_else(invalid)? as u64;
        let booker_names = list(&v["bookerNames"], 30, 80)
            .filter(|a| !a.is_empty())
            .ok_or_else(invalid)?;
        let equipment_tags = if v["equipmentTags"].is_null() {
            vec![]
        } else {
            list(&v["equipmentTags"], 10, 30).ok_or_else(invalid)?
        };
        let note = if v["note"].is_null() {
            ""
        } else {
            v["note"]
                .as_str()
                .filter(|s| s.encode_utf16().count() <= 200)
                .ok_or_else(invalid)?
        };
        let starts_at = epoch(&v["startsAt"]).ok_or_else(invalid)?;
        let ends_at = epoch(&v["endsAt"]).ok_or_else(invalid)?;
        if booker_names.len() as u64 > capacity {
            return Err(ApiError::bad_request("예약자 수가 수용 인원을 초과했어요."));
        }
        if !(1..=31 * 86_400_000).contains(&(ends_at - starts_at)) {
            return Err(ApiError::bad_request("예약 시간 범위가 올바르지 않아요."));
        }
        if starts_at < unix_timestamp_ms() as i64 - 600000 {
            return Err(ApiError::bad_request("과거 시간에는 예약할 수 없어요."));
        }
        Ok(Self {
            id: field("id", 128)?,
            space_id: field("spaceId", 128)?,
            space_name: field("spaceName", 80)?,
            capacity,
            equipment_tags,
            starts_at,
            ends_at,
            booker_names,
            note: note.trim().into(),
            created_by_user_id: actor.into(),
        })
    }
    fn overlaps(&self, other: &Self) -> bool {
        self.starts_at < other.ends_at && other.starts_at < self.ends_at
    }
}
fn conflict(msg: &str) -> ApiError {
    ApiError::new(
        409,
        json!({"message":msg,"statusCode":409,"error":"Conflict"}),
    )
}
impl Spaces {
    fn queue(&self, s: &Scope) -> Vec<&Waiting> {
        let mut q: Vec<_> = self
            .waitlist
            .values()
            .filter(|w| w.scope == s.storage)
            .collect();
        q.sort_by_key(|w| (w.requested_at, &w.slot.id));
        q
    }
    fn snapshot(&self, s: &Scope) -> Value {
        let mut slots: Vec<_> = self
            .bookings
            .values()
            .filter(|b| b.scope == s.storage)
            .collect();
        slots.sort_by_key(|b| b.slot.starts_at);
        let bookings: Vec<_> = slots
            .into_iter()
            .map(|b| {
                let mut row = json!(b.slot);
                row["status"] = json!(if b.cancelled {
                    "cancelled"
                } else {
                    "confirmed"
                });
                row
            })
            .collect();
        let waitlist: Vec<_> = self
            .queue(s)
            .into_iter()
            .map(|w| {
                let mut row = json!(w.slot);
                row["requestedAt"] = json!(w.requested_at);
                row
            })
            .collect();
        json!({"scopeKey":s.key,"bookings":bookings,"waitlist":waitlist})
    }
    fn insert(&mut self, s: &Scope, v: Value, wait: bool) -> Result<(), ApiError> {
        let slot = Slot::parse(&v, s.actor)?;
        if wait {
            if let Some(w) = self.waitlist.get(&slot.id) {
                if w.scope == s.storage && w.slot.created_by_user_id == s.actor {
                    return Ok(());
                }
                return Err(conflict("이미 처리된 대기 신청이에요."));
            }
            if self
                .bookings
                .get(&slot.id)
                .is_some_and(|b| b.scope == s.storage)
            {
                return Ok(());
            }
            let requested_at =
                epoch(&v["requestedAt"]).unwrap_or_else(|| unix_timestamp_ms() as i64);
            self.waitlist.insert(
                slot.id.clone(),
                Waiting {
                    scope: s.storage.clone(),
                    slot,
                    requested_at,
                },
            );
        } else {
            if let Some(b) = self.bookings.get(&slot.id) {
                if b.scope == s.storage && b.slot.created_by_user_id == s.actor {
                    return Ok(());
                }
                return Err(conflict("이미 처리된 예약이에요."));
            }
            if self.bookings.values().any(|b| {
                b.scope == s.storage
                    && !b.cancelled
                    && b.slot.space_id == slot.space_id
                    && slot.overlaps(&b.slot)
            }) {
                return Err(conflict("선택한 시간대에 이미 예약이 있어요."));
            }
            self.bookings.insert(
                slot.id.clone(),
                Booking {
                    scope: s.storage.clone(),
                    slot,
                    cancelled: false,
                },
            );
        }
        Ok(())
    }
    fn cancel(&mut self, s: &Scope, id: &str) -> Result<(), ApiError> {
        let b = text(id, 128)
            .and_then(|id| self.bookings.get_mut(id))
            .filter(|b| b.scope == s.storage)
            .ok_or_else(|| ApiError::not_found("예약을 찾을 수 없어요."))?;
        if b.slot.created_by_user_id != s.actor {
            return Err(ApiError::forbidden(
                "다른 사용자의 예약은 취소할 수 없어요.",
            ));
        }
        if b.cancelled {
            return Ok(());
        }
        let space = b.slot.space_id.clone();
        // 서비스와 동일하게 승격 후보는 해당 공간에서 고르되 다른 공간의 확정 시간과도 비교한다.
        let candidate = self
            .queue(s)
            .into_iter()
            .find(|w| {
                w.slot.space_id == space
                    && !self.bookings.values().any(|other| {
                        other.scope == s.storage
                            && !other.cancelled
                            && other.slot.id != id.trim()
                            && other.slot.overlaps(&w.slot)
                    })
            })
            .map(|w| w.slot.id.clone());
        if candidate
            .as_ref()
            .is_some_and(|id| self.bookings.contains_key(id))
        {
            return Err(conflict("이미 처리된 예약이에요."));
        }
        if let Some(b) = self.bookings.get_mut(id.trim()) {
            b.cancelled = true;
        }
        if let Some(w) = candidate.and_then(|id| self.waitlist.remove(&id)) {
            self.bookings.insert(
                w.slot.id.clone(),
                Booking {
                    scope: w.scope,
                    slot: w.slot,
                    cancelled: false,
                },
            );
        }
        Ok(())
    }
    fn leave(&mut self, s: &Scope, id: &str) -> Result<(), ApiError> {
        let w = text(id, 128)
            .and_then(|id| self.waitlist.get(id))
            .filter(|w| w.scope == s.storage)
            .ok_or_else(|| ApiError::not_found("대기 신청을 찾을 수 없어요."))?;
        if w.slot.created_by_user_id != s.actor {
            return Err(ApiError::forbidden(
                "다른 사용자의 대기 신청은 취소할 수 없어요.",
            ));
        }
        self.waitlist.remove(id.trim());
        Ok(())
    }
    fn gallery(&self, s: &Scope) -> Value {
        let mut frames = json!({});
        if let Some(map) = self.likes.get(&s.storage) {
            for (frame, users) in map {
                frames[frame] = json!({"likes":users.len(),"likedBy":users.iter().take(500).collect::<Vec<_>>()})
            }
        }
        json!({"scopeKey":s.key,"frames":frames})
    }
    fn toggle(&mut self, s: &Scope, v: Value) -> Result<Value, ApiError> {
        let frame = v["frameId"]
            .as_str()
            .and_then(|id| text(id, 128))
            .ok_or_else(|| ApiError::bad_request("프레임 정보가 올바르지 않아요."))?;
        let frames = self.likes.entry(s.storage.clone()).or_default();
        let users = frames.entry(frame.into()).or_default();
        let liked_by = if let Some(i) = users.iter().position(|id| id == s.actor) {
            users.remove(i);
            users.iter().take(500).cloned().collect::<Vec<_>>()
        } else {
            let mut ids = users.iter().take(499).cloned().collect::<Vec<_>>();
            ids.push(s.actor.into());
            users.push(s.actor.into());
            ids
        };
        let count = users.len();
        if count == 0 {
            frames.remove(frame);
            if frames.is_empty() {
                self.likes.remove(&s.storage);
            }
        }
        Ok(json!({"frameId":frame,"likes":count,"likedBy":liked_by}))
    }
}
const ROOT: &str = "/api/studio/space/";
const DOMAIN: &str = "studio-virtual-space-booking";
const NO_STORE: &str = "no-store, max-age=0";
const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const UNKNOWN_SCOPE_MSG: &str = "알 수 없는 공간 범위예요.";

pub(super) fn matches(path: &str) -> bool {
    matches!(path.strip_prefix(ROOT).and_then(|p| p.split('/').next()), Some("bookings" | "waitlist" | "gallery-likes"))
}
fn no_store_err(mut err: ApiError) -> ApiError {
    err.headers.retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers.push(("Cache-Control".into(), NO_STORE.into()));
    err
}
fn unavailable_503() -> ApiError { no_store_err(database_unavailable_503(DOMAIN)) }
fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = redact_pg_error_text(msg, "");
    eprintln!("{}", json!({ "level": "error", "event": "pg17_space_booking_error", "kind": kind, "message": redacted }));
}
fn map_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => no_store_err(ApiError::unauthorized(None, &m)),
        PgRwError::Forbidden(m) => no_store_err(ApiError::forbidden(&m)),
        PgRwError::NotFound(m) => no_store_err(ApiError::not_found(&m)),
        PgRwError::BadRequest(m) => no_store_err(ApiError::bad_request(&m)),
        PgRwError::Conflict { code, message, details } => no_store_err(if let Some(code) = code {
            ApiError::conflict(&code, &message, details)
        } else {
            let mut body = json!({ "statusCode": 409, "error": "Conflict", "message": message });
            if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                for (k, v) in extra { map.insert(k, v); }
            }
            ApiError::new(409, body)
        }),
        PgRwError::RateLimited(m) => no_store_err(ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }))),
        PgRwError::Unavailable(msg) => { log_pg_rw_error("unavailable", &msg); unavailable_503() }
        PgRwError::InvalidConfig(msg) => { log_pg_rw_error("invalid_config", &msg); unavailable_503() }
    }
}
fn parse_parts(req: &HttpRequest) -> Result<Vec<&str>, ApiError> {
    let not_found = || no_store_err(ApiError::not_found(UNKNOWN_SCOPE_MSG));
    // 디코딩 전에 경계를 나눠 범위 키 안의 %2F와 대소문자를 그대로 보존한다.
    let raw = req.raw_target.split(['?', '#']).next().ok_or_else(not_found)?.trim_end_matches('/');
    Ok(raw.split('/').skip(4).collect())
}
fn decode_part(parts: &[&str], idx: usize) -> Result<String, ApiError> {
    parts.get(idx).and_then(|s| percent_decode_str(s)).ok_or_else(|| no_store_err(ApiError::not_found(UNKNOWN_SCOPE_MSG)))
}

pub(super) fn handle_with_state(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> Result<Option<HttpResponse>, ApiError> {
    if !matches(req.normalized_lower_path.as_str()) { return Ok(None); }
    if state.config.is_pg17_domain_enabled(DOMAIN) {
        let Some(pool) = state.pg_rw.as_deref() else { return Err(unavailable_503()); };
        return dispatch_pg17(req, ctx, pool).map(Some);
    }
    state.journal.run(state, state.creator_studio.as_ref(), req.method.is_read_only(), || handle(req, ctx, state).map(Some))
}

fn dispatch_pg17(req: &HttpRequest, ctx: &RequestContext, pool: &PgRwPool) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    let actor = ctx.auth_user.as_ref().map(|u| u.user_id.as_str())
        .ok_or_else(|| no_store_err(ApiError::forbidden(LOGIN_REQUIRED_MSG)))?;
    let not_found = || no_store_err(ApiError::not_found(UNKNOWN_SCOPE_MSG));
    let parts = parse_parts(req)?;
    let kind = parts.first().ok_or_else(not_found)?.to_ascii_lowercase();
    // Express @Param("scopeKey")처럼 1회만 디코딩해 %2F 경계·대소문자를 유지하고 2회차 디코딩은 pg_sb에 맡긴다.
    let scope_key = decode_part(&parts, 1)?;
    let result = match (&req.method, kind.as_str(), parts.as_slice()) {
        (Get | Head, "bookings", [_, _]) => pg_sb::get_snapshot(pool, actor, &scope_key),
        (Post, "bookings", [_, _]) => pg_sb::create_booking(pool, actor, &scope_key, &req.body),
        (Post, "bookings", [_, _, raw_id, action]) if action.eq_ignore_ascii_case("cancel") => {
            pg_sb::cancel_booking(pool, actor, &scope_key, raw_id)
        }
        (Post, "waitlist", [_, _]) => pg_sb::join_waitlist(pool, actor, &scope_key, &req.body),
        (Delete, "waitlist", [_, _, raw_id]) => pg_sb::leave_waitlist(pool, actor, &scope_key, raw_id),
        (Get | Head, "gallery-likes", [_, _]) => pg_sb::get_gallery_likes(pool, actor, &scope_key),
        (Post, "gallery-likes", [_, _, action]) if action.eq_ignore_ascii_case("toggle") => {
            pg_sb::toggle_gallery_like(pool, actor, &scope_key, &req.body)
        }
        _ => return Err(not_found()),
    }.map_err(map_pg_rw_error)?;
    Ok(no_store_json(if req.method == Post { 201 } else { 200 }, &result))
}

pub(super) fn handle(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    if !state.storage.is_ready() { return Err(unavailable_503()); }
    let user = state.domain_actor(ctx)?.ok_or_else(|| ApiError::forbidden(LOGIN_REQUIRED_MSG))?;
    let not_found = || no_store_err(ApiError::not_found(UNKNOWN_SCOPE_MSG));
    let parts = parse_parts(req)?;
    let decode = |i: usize| decode_part(&parts, i);
    let key = decode(1)?;
    let key = percent_decode_str(&key).unwrap_or(key);
    let kind = parts.first().ok_or_else(not_found)?.to_ascii_lowercase();
    let mut studio = state.creator_studio.inner.write().map_err(|_| unavailable_503())?;
    let scope = Scope::resolve(&key, &user.id, &studio)?;
    let spaces = &mut studio.spaces;
    let result = match (&req.method, kind.as_str(), parts.as_slice()) {
        (Get | Head, "bookings", [_, _]) => spaces.snapshot(&scope),
        (Post, "bookings" | "waitlist", [_, _]) => {
            spaces.insert(&scope, parse_json(req)?, kind == "waitlist")?;
            spaces.snapshot(&scope)
        }
        (Post, "bookings", [_, _, _, action]) if action.eq_ignore_ascii_case("cancel") => {
            spaces.cancel(&scope, &decode(2)?)?;
            spaces.snapshot(&scope)
        }
        (Delete, "waitlist", [_, _, _]) => {
            spaces.leave(&scope, &decode(2)?)?;
            spaces.snapshot(&scope)
        }
        (Get | Head, "gallery-likes", [_, _]) => spaces.gallery(&scope),
        (Post, "gallery-likes", [_, _, action]) if action.eq_ignore_ascii_case("toggle") => {
            spaces.toggle(&scope, parse_json(req)?)?
        }
        _ => return Err(not_found()),
    };
    Ok(no_store_json(if req.method == Post { 201 } else { 200 }, &result))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::parse_request_target;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::net::TcpListener;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, body: &[u8]) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method, raw_target: target.into(), path, normalized_lower_path, raw_query, query,
            headers: vec![], body: Bytes::copy_from_slice(body),
        }
    }
    fn ctx_for(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-space-booking-test".into(),
            auth_user: uid.map(|id| VerifiedSession { user_id: id.into(), session_version: 1, expires_at_ms: u64::MAX }),
            auth_source: None,
        }
    }
    fn cache_hdr(err: &ApiError) -> Option<&str> {
        err.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("cache-control")).map(|(_, v)| v.as_str())
    }
    fn closed_port_pool() -> PgRwPool {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind port");
        let port = listener.local_addr().expect("local addr").port();
        drop(listener);
        PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://sb:topS3cr3tPw@127.0.0.1:{port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: PgConnectionMode::Direct, extra_ca_paths: vec![], cert_sha256_pin: None,
        }).expect("build closed-port pool")
    }

    #[test]
    fn handle_with_state_returns_none_for_unmatched_and_503_when_pg_rw_missing() {
        let mut cfg = ServerConfig::from_env_map(|_| None).expect("default config");
        cfg.rust_pg17_domains.insert(DOMAIN.into());
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        assert!(state.pg_rw.is_none());
        let unmatched = make_req(HttpMethod::Get, "/api/studio/space/access/scope1", b"");
        assert!(handle_with_state(&unmatched, &ctx_for(None), &state).expect("unmatched").is_none());

        let req = make_req(HttpMethod::Get, "/api/studio/space/bookings/%5B%22WorkA%22%2C%22room%2F1%22%5D", b"");
        let err = handle_with_state(&req, &ctx_for(Some("u1")), &state).err().expect("expected 503");
        assert_eq!((err.status, err.body["code"].as_str(), err.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some(DOMAIN)));
        assert_eq!(cache_hdr(&err), Some(NO_STORE));
    }

    #[test]
    fn dispatch_pg17_enforces_anon_403_no_store_on_4xx_and_single_scope_decode() {
        let pool = closed_port_pool();
        let req = make_req(HttpMethod::Get, "/api/studio/space/bookings/%5B%22WorkA%22%5D", b"");
        let anon_err = dispatch_pg17(&req, &ctx_for(None), &pool).err().expect("expected 403");
        assert_eq!((anon_err.status, anon_err.body["message"].as_str(), cache_hdr(&anon_err)), (403, Some(LOGIN_REQUIRED_MSG), Some(NO_STORE)));

        let user = ctx_for(Some("u1"));
        // 본문/ID 검증은 PG 권한 확인(resolve_access_with_client) 이후 실행되므로 닫힌 포트에서는 400/404 오라클 대신 503으로 실패한다.
        for (req, expected_status) in [
            (make_req(HttpMethod::Post, "/api/studio/space/bookings/%5B%22WorkA%22%5D", b"{"), 503),
            (make_req(HttpMethod::Post, "/api/studio/space/gallery-likes/%5B%22WorkA%22%5D/toggle", br#"{"frameId":123}"#), 503),
            (make_req(HttpMethod::Post, "/api/studio/space/bookings/%5B%22WorkA%22%5D/%ZZ/cancel", b""), 503),
            (make_req(HttpMethod::Delete, "/api/studio/space/waitlist/%5B%22WorkA%22%5D/%ZZ", b""), 503),
            (make_req(HttpMethod::Get, "/api/studio/space/bookings/%ZZ", b""), 404),
            (make_req(HttpMethod::Get, "/api/studio/space/bookings/%5B%22WorkA%22%5D/extra", b""), 404),
        ] {
            let err = dispatch_pg17(&req, &user, &pool).err().expect("expected error");
            assert_eq!((err.status, cache_hdr(&err)), (expected_status, Some(NO_STORE)));
        }

        let double_enc = make_req(HttpMethod::Get, "/api/studio/space/bookings/%255B%2522WorkA%2522%252C%2522room%252F1%2522%255D/", b"");
        let parts = parse_parts(&double_enc).expect("parse parts");
        assert_eq!(decode_part(&parts, 1).expect("single decode"), "%5B%22WorkA%22%2C%22room%2F1%22%5D");
    }

    #[test]
    fn maps_pg_rw_errors_and_redacts_closed_port_503_across_endpoints() {
        for (err, status) in [
            (PgRwError::BadRequest("bad".into()), 400),
            (PgRwError::Forbidden("no".into()), 403),
            (PgRwError::NotFound("miss".into()), 404),
            (PgRwError::Conflict { code: None, message: "dup".into(), details: None }, 409),
        ] {
            let mapped = map_pg_rw_error(err);
            assert_eq!((mapped.status, cache_hdr(&mapped)), (status, Some(NO_STORE)));
        }
        let unavail = map_pg_rw_error(PgRwError::Unavailable(concat!("postgres", "://", "sb:topS3cr3tPw@db/app").into()));
        assert_eq!((unavail.status, cache_hdr(&unavail)), (503, Some(NO_STORE)));
        assert!(!unavail.body.to_string().contains("topS3cr3tPw"));

        let (pool, user) = (closed_port_pool(), ctx_for(Some("u1")));
        let start = unix_timestamp_ms() as i64 + 60_000;
        let slot = serde_json::to_vec(&json!({
            "id": "bk-1", "spaceId": "room-a", "spaceName": "작업실 A", "capacity": 2,
            "startsAt": start, "endsAt": start + 3_600_000, "bookerNames": ["민수"], "note": ""
        })).expect("serialize slot");
        for req in [
            make_req(HttpMethod::Get, "/api/studio/space/bookings/%5B%22WorkA%22%2C%22room%2F1%22%5D", b""),
            make_req(HttpMethod::Post, "/api/studio/space/bookings/%5B%22WorkA%22%5D", &slot),
            make_req(HttpMethod::Post, "/api/studio/space/bookings/%5B%22WorkA%22%5D/bk-1/cancel", b""),
            make_req(HttpMethod::Post, "/api/studio/space/waitlist/%5B%22WorkA%22%5D", &slot),
            make_req(HttpMethod::Delete, "/api/studio/space/waitlist/%5B%22WorkA%22%5D/wt-1", b""),
            make_req(HttpMethod::Get, "/api/studio/space/gallery-likes/%5B%22WorkA%22%5D", b""),
            make_req(HttpMethod::Post, "/api/studio/space/gallery-likes/%5B%22WorkA%22%5D/toggle", br#"{"frameId":"f-1"}"#),
        ] {
            let err = dispatch_pg17(&req, &user, &pool).err().expect("expected 503");
            assert_eq!((err.status, err.body["code"].as_str(), err.body["capability"].as_str(), cache_hdr(&err)),
                (503, Some("DATABASE_UNAVAILABLE"), Some(DOMAIN), Some(NO_STORE)));
            let serialized = err.body.to_string();
            assert!(!serialized.contains("topS3cr3tPw") && !serialized.contains("postgres://"));
        }
    }
}
