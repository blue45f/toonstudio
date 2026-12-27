//! 사업계획서: 소유권과 명시적 위임, 영수증, 접근 감사, 원본 이력을 한 번에 커밋한다.
use super::{plan_schema::normalize, validation::*, Actor, ApiError, Board, CoreState};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
#[derive(Serialize, Deserialize)]
struct Revision {
    actor: String,
    mutation: String,
    request_digest: String,
    updated_at: String,
    before_digest: String,
    after_digest: String,
    board: Value,
}
#[derive(Serialize, Deserialize)]
struct Audit {
    actor: String,
    action: String,
    at: String,
    mutation: Option<String>,
    request_digest: Option<String>,
    subject: Option<String>,
    permissions: Option<(bool, bool)>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Grant {
    user_id: String,
    can_read: bool,
    can_write: bool,
    can_export: bool,
    updated_at: String,
}
#[derive(Default, Serialize, Deserialize)]
pub(in crate::routes) struct Plan {
    owner: Option<String>,
    grants: BTreeMap<String, Grant>,
    history: Vec<Revision>,
    audit: Vec<Audit>,
}
impl Board for Plan {
    const NAME: &'static str = "business_plan";
    fn valid(&self) -> bool {
        let Some(owner) = self.owner.as_ref() else {
            return self.grants.is_empty() && self.history.is_empty() && self.audit.is_empty();
        };
        let mut changes = HashSet::new();
        let mut last = digest(&Value::Null);
        let now = unix_timestamp_ms();
        !owner.is_empty()
            && self
                .audit
                .first()
                .is_some_and(|a| a.action == "claim" && a.actor == *owner)
            && self
                .grants
                .iter()
                .all(|(id, g)| id != owner && *id == g.user_id && g.can_read)
            && self.history.iter().all(|r| {
                let before = std::mem::replace(&mut last, digest(&r.board));
                before == r.before_digest
                    && last == r.after_digest
                    && changes.insert((&r.actor, &r.mutation))
                    && hex(&r.request_digest, 64)
                    && normalize(&mut r.board.clone(), now).is_some()
            })
    }
}
fn denied() -> ApiError {
    ApiError::forbidden("사업계획서 자료의 명시적 접근 권한을 확인할 수 없어요.")
}
fn stamp() -> String {
    format_iso8601_utc(unix_timestamp_ms())
}
fn invalid() -> ApiError {
    ApiError::new(
        400,
        json!({"code":"business_plan_invalid_request","message":"사업계획서 저장 요청의 버전과 요청 ID를 확인해주세요."}),
    )
}
fn envelope<'a>(v: &'a Value, keys: &str) -> Result<&'a str, ApiError> {
    exact(v, keys)
        .and_then(|_| uuid(&v["mutationId"]))
        .ok_or_else(invalid)
}
impl Plan {
    fn manages(&self, a: &Actor) -> bool {
        a.role == "admin" && self.owner.as_ref() == Some(&a.id)
    }
    fn claimable(&self, a: &Actor) -> bool {
        self.owner.is_none()
            && a.role == "admin"
            && self.history.is_empty()
            && self.audit.is_empty()
    }
    fn access(&self, a: &Actor) -> Value {
        let owner = self.manages(a);
        let grant = self.grants.get(&a.id);
        json!({"canManageAccess":owner,"canClaimOwnership":self.claimable(a),"canRead":owner||grant.is_some(),"canWrite":owner||grant.is_some_and(|g|g.can_write),"canExport":owner||grant.is_some_and(|g|g.can_export)})
    }
    fn record(&self, a: &Actor, revision: usize) -> Value {
        let row = revision.checked_sub(1).and_then(|i| self.history.get(i));
        json!({"access":self.access(a),"revision":revision,"board":row.map(|r|&r.board),"updatedAt":row.map(|r|&r.updated_at)})
    }
    fn log(&mut self, a: &Actor, action: &str, input: Option<&Value>) -> String {
        let at = stamp();
        self.audit.push(Audit {
            actor: a.id.clone(),
            action: action.into(),
            at: at.clone(),
            mutation: input
                .and_then(|v| v["mutationId"].as_str())
                .map(str::to_owned),
            request_digest: input.map(digest),
            subject: input.and_then(|v| v["userId"].as_str()).map(str::to_owned),
            permissions: input
                .and_then(|v| Some((v["canWrite"].as_bool()?, v["canExport"].as_bool()?))),
        });
        at
    }
    fn receipt(&self, a: &Actor, mutation: &str, input: &Value) -> Result<Option<&str>, ApiError> {
        let Some(entry) = self
            .audit
            .iter()
            .find(|r| r.actor == a.id && r.mutation.as_deref() == Some(mutation))
        else {
            return Ok(None);
        };
        if entry.request_digest.as_ref() != Some(&digest(input)) {
            return Err(ApiError::new(
                409,
                json!({"message":"같은 접근 권한 요청 ID의 내용이 달라요. 새 요청 ID로 확인해주세요."}),
            ));
        }
        Ok(Some(&entry.at))
    }
    pub(super) fn read(&mut self, a: &Actor, path: &str) -> Result<Value, ApiError> {
        if path == "business-plan/access" {
            if !self.manages(a) {
                return Err(denied());
            }
            self.log(a, "access-list", None);
            return Ok(
                json!({"ownerUserId":self.owner,"grants":self.grants.values().collect::<Vec<_>>()}),
            );
        }
        let export = path == "business-plan/export";
        let access = self.access(a);
        if access[if export { "canExport" } else { "canRead" }] == true {
            self.log(a, if export { "export" } else { "read" }, None);
        } else if export || !self.claimable(a) {
            return Err(denied());
        }
        Ok(self.record(a, self.history.len()))
    }
    pub(super) fn claim(&mut self, a: &Actor, input: Value) -> Result<Value, ApiError> {
        let mutation = envelope(&input, "mutationId")?;
        if !self.manages(a) && !self.claimable(a) {
            return Err(denied());
        }
        if self.receipt(a, mutation, &input)?.is_some() {
            return self.read(a, "business-plan");
        }
        if !self.claimable(a) {
            return Err(denied());
        }
        self.owner = Some(a.id.clone());
        self.log(a, "claim", Some(&input));
        Ok(self.record(a, 0))
    }
    pub(super) fn change(
        &mut self,
        state: &CoreState,
        a: &Actor,
        v: Value,
    ) -> Result<Value, ApiError> {
        let mutation = envelope(&v, "mutationId userId canRead canWrite canExport")?;
        let id = text(&v["userId"], 255, true)
            .filter(|s| s.trim() == *s && !s.bytes().any(|b| b.is_ascii_control()))
            .ok_or_else(invalid)?;
        let read = v["canRead"].as_bool().ok_or_else(invalid)?;
        let write = v["canWrite"].as_bool().ok_or_else(invalid)?;
        let export = v["canExport"].as_bool().ok_or_else(invalid)?;
        if !read && (write || export) {
            return Err(invalid());
        }
        if !self.manages(a) || a.id == id {
            return Err(denied());
        }
        if let Some(at) = self.receipt(a, mutation, &v)? {
            return Ok(json!({"updatedAt":at,"replayed":true}));
        }
        if read
            && !state
                .domain_profiles([id], false)?
                .get(id)
                .is_some_and(|u| u.active && matches!(u.role.as_str(), "admin" | "operator"))
        {
            return Err(denied());
        }
        let at = self.log(a, if read { "grant" } else { "revoke" }, Some(&v));
        if read {
            self.grants.insert(
                id.into(),
                Grant {
                    user_id: id.into(),
                    can_read: true,
                    can_write: write,
                    can_export: export,
                    updated_at: at.clone(),
                },
            );
        } else {
            self.grants.remove(id);
        }
        Ok(json!({"updatedAt":at,"replayed":false}))
    }
    pub(super) fn save(&mut self, a: &Actor, mut input: Value) -> Result<Value, ApiError> {
        let mutation = envelope(&input, "mutationId expectedRevision board")?.to_owned();
        let expected = integer(&input["expectedRevision"])
            .filter(|n| *n <= 2147483646)
            .ok_or_else(invalid)? as usize;
        normalize(&mut input["board"], unix_timestamp_ms()).ok_or_else(|| {
            ApiError::new(
                400,
                json!({
                    "code": "business_plan_invalid_board",
                    "message": "사업계획서 형식·근거·날짜와 2MiB 한도를 확인해주세요."
                }),
            )
        })?;
        if self.access(a)["canWrite"] != true {
            return Err(denied());
        }
        let request_digest = digest(&input);
        let rev = self.history.len();
        let conflict = |code: &str, message: &str| {
            ApiError::new(
                409,
                json!({"code":code,"currentRevision":rev,"message":message}),
            )
        };
        if let Some(i) = self
            .history
            .iter()
            .position(|r| r.actor == a.id && r.mutation == mutation)
        {
            if self.history[i].request_digest != request_digest {
                return Err(conflict("business_plan_mutation_reused","같은 저장 요청 ID의 내용이 달라요. 최신 보드를 확인한 뒤 새 요청으로 저장해주세요."));
            }
            self.log(a, "read", None);
            return Ok(self.record(a, i + 1));
        }
        if expected != rev {
            return Err(conflict(
                "business_plan_conflict",
                "다른 관리자가 보드를 변경했어요. 작업을 보관하고 최신 버전을 다시 확인해주세요.",
            ));
        }
        let board = input["board"].take();
        let before_digest = self
            .history
            .last()
            .map_or_else(|| digest(&Value::Null), |r| r.after_digest.clone());
        self.history.push(Revision {
            actor: a.id.clone(),
            mutation,
            request_digest,
            updated_at: stamp(),
            before_digest,
            after_digest: digest(&board),
            board,
        });
        Ok(self.record(a, rev + 1))
    }
}

fn pg17_err(err: crate::pg_rw::PgRwError) -> ApiError {
    use crate::pg_rw::{business_plan as pg_bp, PgRwError};
    let mut api = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => {
            if let Some((code, msg)) = m.split_once(": ") {
                if matches!(code, pg_bp::CODE_INVALID_REQUEST | pg_bp::CODE_INVALID_BOARD) {
                    ApiError::new(400, json!({ "code": code, "message": msg }))
                } else {
                    ApiError::bad_request(&m)
                }
            } else {
                ApiError::bad_request(&m)
            }
        }
        PgRwError::Conflict { code, message, details } => {
            let mut body = json!({ "message": message });
            if let Some(map) = body.as_object_mut() {
                if let Some(c) = code { map.insert("code".into(), json!(c)); }
                if let Some(Value::Object(extra)) = details {
                    for (k, v) in extra { map.insert(k, v); }
                }
            }
            ApiError::new(409, body)
        }
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "message": m })),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => ApiError::new(
            503,
            json!({
                "code": pg_bp::CODE_STORAGE_UNAVAILABLE,
                "message": pg_bp::STORAGE_UNAVAILABLE_MESSAGE,
            }),
        ),
    };
    api.headers.retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control") && !k.eq_ignore_ascii_case("pragma"));
    api.headers.push(("Cache-Control".into(), "private, no-store".into()));
    api.headers.push(("Pragma".into(), "no-cache".into()));
    api
}

pub(super) fn pg17_unavailable_err() -> ApiError {
    pg17_err(crate::pg_rw::PgRwError::Unavailable(
        crate::pg_rw::business_plan::STORAGE_UNAVAILABLE_ERROR.into(),
    ))
}

fn require_pg17_uid(ctx: &crate::security_middleware::RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.as_str())
        .filter(|id| !id.is_empty() && id.trim() == *id && id.encode_utf16().count() <= 255 && !id.bytes().any(|b| b.is_ascii_control()))
        .ok_or_else(|| pg17_err(crate::pg_rw::PgRwError::Forbidden(crate::pg_rw::business_plan::LOGIN_REQUIRED_MESSAGE.into())))
}

pub(super) fn handle_pg17_read(
    path: &str,
    ctx: &crate::security_middleware::RequestContext,
    pool: &crate::pg_rw::PgRwPool,
) -> Result<Value, ApiError> {
    use crate::pg_rw::business_plan as pg_bp;
    let uid = require_pg17_uid(ctx)?;
    pg_bp::assert_actor_allowed(pool, uid, false).map_err(pg17_err)?;
    match path {
        "business-plan/access" => pg_bp::list_access(pool, uid),
        "business-plan/export" => pg_bp::export_board(pool, uid),
        _ => pg_bp::read_board(pool, uid),
    }
    .map_err(pg17_err)
}

pub(super) fn handle_pg17_post(
    path: &str,
    req: &super::HttpRequest,
    ctx: &crate::security_middleware::RequestContext,
    pool: &crate::pg_rw::PgRwPool,
) -> Result<Value, ApiError> {
    use crate::pg_rw::business_plan as pg_bp;
    let uid = require_pg17_uid(ctx)?;
    // 2MiB 본문 파싱·정규화·검증보다 먼저 역할과(저장 시) 쓰기 권한을 확인한다.
    pg_bp::assert_actor_allowed(pool, uid, path == "business-plan/save").map_err(pg17_err)?;
    let parsed = super::parse_json(req).map_err(|_| {
        pg17_err(crate::pg_rw::PgRwError::BadRequest(format!(
            "{}: {}",
            pg_bp::CODE_INVALID_REQUEST,
            pg_bp::INVALID_REQUEST_MESSAGE
        )))
    })?;
    handle_pg17_mutation(path, parsed, uid, pool)
}

fn handle_pg17_mutation(
    path: &str,
    mut body: Value,
    uid: &str,
    pool: &crate::pg_rw::PgRwPool,
) -> Result<Value, ApiError> {
    use crate::pg_rw::business_plan as pg_bp;
    let bad = |msg: &str| pg17_err(crate::pg_rw::PgRwError::BadRequest(msg.into()));
    match path {
        "business-plan/claim" => {
            let mutation = envelope(&body, "mutationId").map_err(|_| bad(&format!("{}: {}", pg_bp::CODE_INVALID_REQUEST, pg_bp::INVALID_CLAIM_MESSAGE)))?;
            pg_bp::claim_ownership(pool, uid, mutation).map_err(pg17_err)
        }
        "business-plan/access" => {
            let mutation = envelope(&body, "mutationId userId canRead canWrite canExport")
                .map_err(|_| bad(&format!("{}: {}", pg_bp::CODE_INVALID_REQUEST, pg_bp::INVALID_ACCESS_MESSAGE)))?;
            let target_id = text(&body["userId"], 255, true)
                .filter(|s| s.trim() == *s && !s.bytes().any(|b| b.is_ascii_control()))
                .ok_or_else(|| bad(&format!("{}: {}", pg_bp::CODE_INVALID_REQUEST, pg_bp::INVALID_ACCESS_MESSAGE)))?;
            let can_read = body["canRead"].as_bool().ok_or_else(|| bad(&format!("{}: {}", pg_bp::CODE_INVALID_REQUEST, pg_bp::INVALID_ACCESS_MESSAGE)))?;
            let can_write = body["canWrite"].as_bool().ok_or_else(|| bad(&format!("{}: {}", pg_bp::CODE_INVALID_REQUEST, pg_bp::INVALID_ACCESS_MESSAGE)))?;
            let can_export = body["canExport"].as_bool().ok_or_else(|| bad(&format!("{}: {}", pg_bp::CODE_INVALID_REQUEST, pg_bp::INVALID_ACCESS_MESSAGE)))?;
            pg_bp::set_access(
                pool,
                uid,
                pg_bp::BusinessPlanAccessChangeInput {
                    mutation_id: mutation.to_owned(),
                    user_id: target_id.to_owned(),
                    can_read,
                    can_write,
                    can_export,
                },
            )
            .map_err(pg17_err)
        }
        _ => {
            let mutation = envelope(&body, "mutationId expectedRevision board")
                .map_err(|_| bad(&format!("{}: {}", pg_bp::CODE_INVALID_REQUEST, pg_bp::INVALID_REQUEST_MESSAGE)))?
                .to_owned();
            let expected = integer(&body["expectedRevision"])
                .filter(|n| *n <= pg_bp::MAX_BOARD_REVISION as u64)
                .ok_or_else(|| bad(&format!("{}: {}", pg_bp::CODE_INVALID_REQUEST, pg_bp::INVALID_REQUEST_MESSAGE)))? as i32;
            normalize(&mut body["board"], unix_timestamp_ms()).ok_or_else(|| {
                bad(&format!("{}: {}", pg_bp::CODE_INVALID_BOARD, pg_bp::INVALID_BOARD_MESSAGE))
            })?;
            pg_bp::save_board(
                pool,
                uid,
                pg_bp::BusinessPlanSaveInput {
                    expected_revision: expected,
                    mutation_id: mutation,
                    board: body["board"].take(),
                },
            )
            .map_err(pg17_err)
        }
    }
}
