//! 게스트 자격 검증은 세션을 발급하거나 제작 팀 초대를 소모하지 않는다.
use super::{
    creator_studio_store::parse_json,
    domain_store::{run_ledger, Ledger},
    CoreState,
};
use crate::{
    crypto::{
        format_iso8601_utc as iso, random_bytes, random_uuid_v4, sha256_hex, unix_timestamp_ms,
    },
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
    storage_types::StorageError,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
const ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Access {
    codes: BTreeMap<String, Entry>,
    attempts: BTreeMap<String, Attempts>,
}

#[derive(Default, Serialize, Deserialize)]
struct Attempts {
    failed: u8,
    until: u64,
}

#[derive(Serialize, Deserialize)]
struct Entry {
    space: String,
    name: String,
    hash: String,
    creator: String,
    expires: u64,
    revoked: bool,
}

impl Ledger for Access {
    const NAME: &'static str = "space_access";
    fn valid(&self) -> bool {
        let mut live = BTreeSet::new();
        self.codes.iter().all(|(id, e)| {
            identity(id).is_ok()
                && identity(&e.space).is_ok()
                && !e.creator.is_empty()
                && e.name.encode_utf16().count() <= 40
                && e.hash.len() == 64
                && e.hash.bytes().all(|b| b.is_ascii_hexdigit())
                && (e.revoked || live.insert((&e.space, &e.hash)))
        }) && self
            .attempts
            .iter()
            .all(|(s, a)| a.failed < 5 && self.codes.values().any(|e| &e.space == s))
    }
}

fn unavailable() -> ApiError {
    database_unavailable_503(Access::NAME)
}

fn invalid() -> ApiError {
    ApiError::new(
        400,
        json!({"statusCode":400,"message":["입장 요청 형식을 확인해 주세요."],"error":"Bad Request"}),
    )
}

fn strict(v: &Value, keys: &[&str]) -> Result<(), ApiError> {
    v.as_object()
        .filter(|m| m.keys().all(|k| keys.contains(&k.as_str())))
        .map(|_| ())
        .ok_or_else(invalid)
}

fn identity(s: &str) -> Result<&str, ApiError> {
    let s = s.trim();
    if s.len() <= 160
        && s.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b))
    {
        Ok(s)
    } else {
        Err(invalid())
    }
}

fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str, ApiError> {
    identity(v[k].as_str().ok_or_else(invalid)?)
}
// 제작 협업 원장의 읽기 전용 자료다. 권한 철회를 즉시 반영하도록 매 요청에 조회한다.
#[derive(Default, Deserialize)]
struct Teams {
    invites: BTreeMap<String, Invite>,
    projects: BTreeMap<String, Project>,
    members: BTreeMap<String, BTreeMap<String, String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Project {
    owner_user_id: String,
    workspaces: BTreeSet<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Invite {
    workspace_id: String,
    role: String,
    expires_at: u64,
    revoked: bool,
    accepted: bool,
}

fn teams(state: &CoreState) -> Result<Teams, ApiError> {
    state.journal.projection(state, "production_teams")
}
// 등록된 제작 프로젝트가 없으면 발급자만 회수할 수 있다.
fn manager(state: &CoreState, actor: &str, space: &str) -> Result<Option<bool>, ApiError> {
    if let Some(pg) = &state.pg_read {
        let row = pg
            .query_opt(
                r#"
            SELECT w."userId"::text=$1 OR EXISTS(
                SELECT 1 FROM production_team_project l
                JOIN production_team_member m ON m.workspace_id=l.workspace_id
                WHERE m.user_id::text=$1 AND l.project_id=p.id AND m.role IN ('owner','admin')
            ) FROM production_project p JOIN creator_work w ON w.id=p."workId"
            WHERE p.id::text=$2"#,
                &[&actor, &space],
            )
            .map_err(|_| unavailable())?;
        return row
            .map(|r| r.try_get(0).map_err(|_| unavailable()))
            .transpose();
    }
    let directory = teams(state)?;
    if let Some(p) = directory.projects.get(space) {
        return Ok(Some(
            p.owner_user_id == actor
                || p.workspaces.iter().any(|ws| {
                    directory
                        .members
                        .get(ws)
                        .and_then(|m| m.get(actor))
                        .is_some_and(|r| matches!(r.as_str(), "admin" | "owner"))
                }),
        ));
    }
    match state.storage.get_project_graph(actor, space) {
        Ok(_) => Ok(Some(true)),
        Err(StorageError::Forbidden(_)) => Ok(Some(false)),
        Err(StorageError::NotFound(_)) => Ok(None),
        Err(_) => Err(unavailable()),
    }
}

fn invite(state: &CoreState, b: Value) -> Result<Value, ApiError> {
    strict(&b, &["token", "context"])?;
    let hash = sha256_hex(
        b["token"]
            .as_str()
            .filter(|s| {
                s.len() == 43
                    && s.bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"-_".contains(&c))
            })
            .ok_or_else(invalid)?
            .as_bytes(),
    );
    let ctx = &b["context"];
    let project = match ctx["kind"].as_str() {
        Some("team-lobby" | "interview-waiting") => {
            strict(ctx, &["kind"])?;
            None
        }
        Some("project-space") => {
            strict(ctx, &["kind", "projectId"])?;
            Some(field(ctx, "projectId")?)
        }
        _ => return Err(invalid()),
    };
    let missing = || json!({"valid":false,"reason":"not-found"});
    let (i, linked) = if let Some(pg) = &state.pg_read {
        let Some(row) = pg
            .query_opt(
                "SELECT workspace_id::text,role::text,
            (extract(epoch FROM expires_at)*1000)::bigint,
            revoked_at IS NOT NULL,accepted_at IS NOT NULL,
            EXISTS(SELECT 1 FROM production_team_project l
                WHERE l.workspace_id=i.workspace_id AND l.project_id::text=$2)
            FROM production_team_invite i WHERE token_hash=$1",
                &[&hash, &project],
            )
            .map_err(|_| unavailable())?
        else {
            return Ok(missing());
        };
        let expires: i64 = row.try_get(2).map_err(|_| unavailable())?;
        (
            Invite {
                workspace_id: row.try_get(0).map_err(|_| unavailable())?,
                role: row.try_get(1).map_err(|_| unavailable())?,
                expires_at: expires.max(0) as u64,
                revoked: row.try_get(3).map_err(|_| unavailable())?,
                accepted: row.try_get(4).map_err(|_| unavailable())?,
            },
            row.try_get(5).map_err(|_| unavailable())?,
        )
    } else {
        let mut directory = teams(state)?;
        let Some(i) = directory.invites.remove(&hash) else {
            return Ok(missing());
        };
        let linked = project
            .and_then(|id| directory.projects.get(id))
            .is_some_and(|p| p.workspaces.contains(&i.workspace_id));
        (i, linked)
    };
    let reason = if i.revoked {
        "revoked"
    } else if i.accepted {
        "consumed"
    } else if i.expires_at <= unix_timestamp_ms() {
        "expired"
    } else if project.is_some() && !linked {
        "space-mismatch"
    } else {
        return Ok(
            json!({"valid":true,"workspaceId":i.workspace_id,"role":i.role,"expiresAt":iso(i.expires_at)}),
        );
    };
    Ok(json!({"valid":false,"reason":reason}))
}

fn actor(state: &CoreState, ctx: &RequestContext) -> Result<String, ApiError> {
    state
        .domain_actor(ctx)?
        .map(|a| a.id)
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

impl Access {
    fn issue(
        &mut self,
        state: &CoreState,
        ctx: &RequestContext,
        b: Value,
    ) -> Result<Value, ApiError> {
        strict(&b, &["spaceId", "spaceName", "ttlDays"])?;
        let space = field(&b, "spaceId")?;
        let name = match b.get("spaceName") {
            None => "",
            Some(v) => v
                .as_str()
                .map(str::trim)
                .filter(|s| s.encode_utf16().count() <= 40)
                .ok_or_else(invalid)?,
        };
        let days = match b.get("ttlDays") {
            None => 30,
            Some(v) => v
                .as_f64()
                .filter(|n| n.fract() == 0. && (1.0..=90.).contains(n))
                .ok_or_else(invalid)? as u64,
        };
        let creator = actor(state, ctx)?;
        if manager(state, &creator, space)? == Some(false) {
            return Err(ApiError::forbidden(
                "이 공간의 입장코드를 만들 권한이 없어요.",
            ));
        }
        let expires = unix_timestamp_ms() + days * 86400000;
        for _ in 0..5 {
            let code: String = random_bytes(6)
                .map_err(|_| unavailable())?
                .into_iter()
                .map(|v| ALPHABET[usize::from(v & 31)] as char)
                .collect();
            let hash = sha256_hex(code.as_bytes());
            let id = random_uuid_v4();
            if self.codes.contains_key(&id)
                || self
                    .codes
                    .values()
                    .any(|e| e.space == space && !e.revoked && e.hash == hash)
            {
                continue;
            }
            self.codes.insert(
                id.clone(),
                Entry {
                    space: space.into(),
                    name: name.into(),
                    creator,
                    hash,
                    expires,
                    revoked: false,
                },
            );
            return Ok(
                json!({"code":code,"id":id,"spaceId":space,"spaceName":name,"expiresAt":iso(expires)}),
            );
        }
        Err(ApiError::forbidden(
            "입장코드를 만들지 못했어요. 다시 시도해주세요.",
        ))
    }

    fn verify(&mut self, b: Value) -> Result<Value, ApiError> {
        strict(&b, &["spaceId", "code"])?;
        let space = field(&b, "spaceId")?;
        let code = b["code"]
            .as_str()
            .map(str::trim)
            .map(str::to_uppercase)
            .filter(|s| s.len() == 6 && s.bytes().all(|c| ALPHABET.contains(&c)))
            .ok_or_else(invalid)?;
        if !self.codes.values().any(|e| e.space == space) {
            return Ok(json!({"valid":false,"reason":"not-found","attemptsRemaining":4}));
        }
        let attempt = self.attempts.entry(space.into()).or_default();
        let now = unix_timestamp_ms();
        let locked = |until: u64| json!({"valid":false,"reason":"locked","retryAfterSeconds":(until-now).div_ceil(1000)});
        if attempt.until > now {
            return Ok(locked(attempt.until));
        }
        let hash = sha256_hex(code.as_bytes());
        let mut reason = "not-found";
        for e in self
            .codes
            .values()
            .filter(|e| e.space == space && e.hash == hash)
        {
            if e.revoked {
                reason = "revoked";
                continue;
            }
            if e.expires <= now {
                reason = "expired";
                break;
            }
            self.attempts.remove(space);
            return Ok(
                json!({"valid":true,"spaceId":space,"spaceName":e.name,"expiresAt":iso(e.expires)}),
            );
        }
        attempt.failed += 1;
        if attempt.failed >= 5 {
            attempt.failed = 0;
            attempt.until = now + 900000;
            return Ok(locked(attempt.until));
        }
        Ok(json!({"valid":false,"reason":reason,"attemptsRemaining":5-attempt.failed}))
    }

    fn revoke(
        &mut self,
        state: &CoreState,
        ctx: &RequestContext,
        id: &str,
    ) -> Result<Value, ApiError> {
        let id = identity(id)?;
        let actor = actor(state, ctx)?;
        let code = self
            .codes
            .get_mut(id)
            .ok_or_else(|| ApiError::not_found("입장코드를 찾을 수 없어요."))?;
        if code.creator != actor && manager(state, &actor, &code.space)? != Some(true) {
            return Err(ApiError::forbidden("이 입장코드를 회수할 권한이 없어요."));
        }
        code.revoked = true;
        Ok(json!({"id":id,"revoked":true}))
    }
}

pub(super) fn matches(path: &str) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    matches!(
        (segs.next(), segs.next(), segs.next(), segs.next()),
        (Some("api"), Some("studio"), Some("space"), Some("access"))
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AccessRoute<'a> {
    InviteVerify,
    EntryCodeIssue,
    EntryCodeVerify,
    EntryCodeRevoke { id: &'a str },
}

/// `//`와 대문자 경로 세그먼트를 정규화하되 입장코드 `id` 원문 대소문자는 보존한다.
fn parse_access_route(path: &str) -> Option<AccessRoute<'_>> {
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if segs.len() < 5
        || !segs[0].eq_ignore_ascii_case("api")
        || !segs[1].eq_ignore_ascii_case("studio")
        || !segs[2].eq_ignore_ascii_case("space")
        || !segs[3].eq_ignore_ascii_case("access")
    {
        return None;
    }
    match &segs[4..] {
        [section, action]
            if section.eq_ignore_ascii_case("invite")
                && action.eq_ignore_ascii_case("verify") =>
        {
            Some(AccessRoute::InviteVerify)
        }
        [section] if section.eq_ignore_ascii_case("entry-codes") => {
            Some(AccessRoute::EntryCodeIssue)
        }
        [section, action]
            if section.eq_ignore_ascii_case("entry-codes")
                && action.eq_ignore_ascii_case("verify") =>
        {
            Some(AccessRoute::EntryCodeVerify)
        }
        [section, id, action]
            if section.eq_ignore_ascii_case("entry-codes")
                && action.eq_ignore_ascii_case("revoke") =>
        {
            Some(AccessRoute::EntryCodeRevoke { id })
        }
        _ => None,
    }
}

fn no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), "private, no-store".into()));
    err
}

fn map_pg_rw_error(err: crate::pg_rw::PgRwError) -> ApiError {
    use crate::pg_rw::PgRwError;
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => {
            if let Some(c) = code {
                ApiError::conflict(&c, &message, details)
            } else {
                ApiError::new(409, json!({ "statusCode": 409, "message": message }))
            }
        }
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "statusCode": 429, "message": m })),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503("studio-virtual-space-access")
        }
    };
    no_store_err(mapped)
}

pub(super) fn verify_guest_permission(
    state: &CoreState,
    space_id: &str,
    credential: &str,
    permission: &str,
) -> Result<bool, ApiError> {
    if state.config.is_pg17_domain_enabled("studio-virtual-space-access") {
        let Some(pool) = state.pg_rw.as_deref() else {
            return Err(no_store_err(database_unavailable_503(
                "studio-virtual-space-access",
            )));
        };
        return crate::pg_rw::space_access::verify_guest_permission(
            pool, space_id, credential, permission,
        )
        .map_err(map_pg_rw_error);
    }
    if permission != "presence" || !state.storage.is_ready() {
        return Ok(false);
    }
    let result = if credential.len() == 43 {
        invite(
            state,
            json!({
                "token": credential,
                "context": { "kind": "project-space", "projectId": space_id },
            }),
        )?
    } else if credential.len() == 6 {
        run_ledger(state, &state.access, false, |a| {
            a.verify(json!({ "spaceId": space_id, "code": credential }))
        })?
    } else {
        return Ok(false);
    };
    Ok(result.get("valid").and_then(Value::as_bool) == Some(true))
}

pub(super) fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches(&req.normalized_lower_path) {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled("studio-virtual-space-access") {
        let Some(pool) = state.pg_rw.as_deref() else {
            return Err(no_store_err(database_unavailable_503(
                "studio-virtual-space-access",
            )));
        };
        let missing = || no_store_err(ApiError::not_found("입장 경로를 찾을 수 없어요."));
        if req.method != HttpMethod::Post {
            return Err(missing());
        }
        let route = parse_access_route(&req.path).ok_or_else(missing)?;
        let value = match route {
            AccessRoute::InviteVerify => crate::pg_rw::space_access::verify_invite(pool, &req.body),
            AccessRoute::EntryCodeIssue => {
                let uid = ctx
                    .auth_user
                    .as_ref()
                    .map(|u| u.user_id.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| no_store_err(ApiError::forbidden("로그인이 필요해요.")))?;
                crate::pg_rw::space_access::issue_entry_code(pool, uid, &req.body)
            }
            AccessRoute::EntryCodeVerify => {
                crate::pg_rw::space_access::verify_entry_code(pool, &req.body)
            }
            AccessRoute::EntryCodeRevoke { id } => {
                let uid = ctx
                    .auth_user
                    .as_ref()
                    .map(|u| u.user_id.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| no_store_err(ApiError::forbidden("로그인이 필요해요.")))?;
                crate::pg_rw::space_access::revoke_entry_code(pool, uid, id)
            }
        }
        .map_err(map_pg_rw_error)?;
        let mut res = HttpResponse::json(201, &value);
        res.set_header("Cache-Control", "private, no-store");
        return Ok(Some(res));
    }
    handle(req, ctx, state).map(Some)
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    let missing = || ApiError::not_found("입장 경로를 찾을 수 없어요.");
    if req.method != HttpMethod::Post {
        return Err(missing());
    }
    if !state.storage.is_ready() {
        return Err(unavailable());
    }
    let route = parse_access_route(&req.path).ok_or_else(missing)?;
    let value = match route {
        AccessRoute::InviteVerify => invite(state, parse_json(req)?)?,
        route => run_ledger(state, &state.access, false, |a| match route {
            AccessRoute::EntryCodeIssue => a.issue(state, ctx, parse_json(req)?),
            AccessRoute::EntryCodeVerify => a.verify(parse_json(req)?),
            AccessRoute::EntryCodeRevoke { id } => a.revoke(state, ctx, id),
            AccessRoute::InviteVerify => Err(missing()),
        })?,
    };
    let mut res = HttpResponse::json(201, &value);
    res.set_header("Cache-Control", "private, no-store");
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_and_parses_duplicate_slash_and_uppercase_access_routes() {
        assert!(matches("/api/studio/space/access/entry-codes"));
        assert!(matches("//api/studio/space//access//invite//verify"));
        assert!(!matches("/api/studio/space/access-extra/entry-codes"));
        assert_eq!(
            parse_access_route("//API/Studio/Space//Access//INVITE/Verify/"),
            Some(AccessRoute::InviteVerify)
        );
        assert_eq!(
            parse_access_route("/api/studio/space/access//ENTRY-CODES/"),
            Some(AccessRoute::EntryCodeIssue)
        );
        assert_eq!(
            parse_access_route("/API/studio/space/access/entry-codes//VERIFY"),
            Some(AccessRoute::EntryCodeVerify)
        );
        assert_eq!(
            parse_access_route("/api/studio/space//access/Entry-Codes/CodeAbC123//REVOKE"),
            Some(AccessRoute::EntryCodeRevoke { id: "CodeAbC123" })
        );
        assert_eq!(
            parse_access_route("/api/studio/space/access/entry-codes/a/b/revoke"),
            None
        );
    }
}
