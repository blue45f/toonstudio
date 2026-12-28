#![forbid(unsafe_code)]
//! 관리자 작업 보드(`/api/admin/workspaces/toonstudio*`) 5개 엔드포인트 구현.

pub mod scope;
pub mod validation;

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{admin_workspace as pg_aw, PgRwError, PgRwPool};
use crate::routes::domain_store::{run_ledger, Ledger};
use crate::routes::domain_users::Actor;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use scope::{
    has_private_workspace_data, merge_workspace_scope, parse_save_envelope,
    project_workspace_scope, require_scoped_workspace, validate_workspace_transition,
};
use validation::{
    parse_admin_workspace, workspace_digest, workspace_json_bounds, MAX_WORKSPACE_BYTES,
};

const BOARD_ID: &str = "toonstudio";
const MAX_REVISION: u64 = 2_147_483_647;
const REQUIRE_STAFF_SQL: &str =
    r#"SELECT role::text FROM "user" WHERE id = $1::text AND status = 'active' LIMIT 1"#;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct ScopeVersion {
    revision: u64,
    updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct BusinessGrant {
    user_id: String,
    can_write: bool,
    can_export: bool,
    granted_by: String,
    updated_at: String,
    revoked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct WorkspaceAuditEntry {
    revision: u64,
    actor_user_id: String,
    action: String,
    before_digest: Option<String>,
    after_digest: String,
    occurred_at: String,
    scope: String,
    scope_revision: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SaveReceipt {
    request_digest: String,
    accepted_revision: u64,
    accepted_at: String,
    scope: String,
    accepted_scope_revision: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AccessAuditEntry {
    id: String,
    actor_user_id: String,
    subject_user_id: Option<String>,
    action: String,
    mutation_id: Option<String>,
    request_digest: Option<String>,
    can_write: Option<bool>,
    can_export: Option<bool>,
    occurred_at: String,
}

#[derive(Default, Serialize, Deserialize)]
pub struct AdminWorkspaceLedger {
    revision: u64,
    payload: Option<Value>,
    payload_digest: Option<String>,
    updated_by: Option<String>,
    updated_at: Option<String>,
    operations: ScopeVersion,
    business: ScopeVersion,
    business_owner_user_id: Option<String>,
    grants: BTreeMap<String, BusinessGrant>,
    audits: Vec<WorkspaceAuditEntry>,
    #[serde(default, with = "crate::routes::domain_store::pairs")]
    save_receipts: HashMap<(String, String), SaveReceipt>,
    access_audits: Vec<AccessAuditEntry>,
    #[serde(default, with = "crate::routes::domain_store::pairs")]
    access_receipts: HashMap<(String, String), (String, String)>,
}

impl Ledger for AdminWorkspaceLedger {
    const NAME: &'static str = "admin_workspace";

    fn valid(&self) -> bool {
        let ok_scope = |s: &ScopeVersion| {
            s.revision <= MAX_REVISION && (s.revision == 0) == s.updated_at.is_none()
        };
        if !ok_scope(&self.operations) || !ok_scope(&self.business) || self.revision > MAX_REVISION {
            return false;
        }
        match &self.payload {
            None => {
                self.revision == 0
                    && self.payload_digest.is_none()
                    && self.updated_at.is_none()
                    && self.business_owner_user_id.is_none()
                    && self.operations.revision == 0
                    && self.business.revision == 0
            }
            Some(doc) => {
                self.revision > 0
                    && self.updated_at.is_some()
                    && self.payload_digest.as_deref() == Some(workspace_digest(doc).as_str())
            }
        }
    }
}

pub(super) fn matches_path(normalized_lower_path: &str) -> bool {
    let p = crate::routes::native_dispatch::collapsed_lower_path(normalized_lower_path);
    p == "/api/admin/workspaces/toonstudio" || p.starts_with("/api/admin/workspaces/toonstudio/")
}

fn require_staff(state: &CoreState, ctx: &RequestContext) -> Result<Actor, ApiError> {
    // AdminWorkspaceController: 익명 요청은 401이 아닌 403 Forbidden 반환.
    let session = ctx
        .auth_user
        .as_ref()
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
    let id = session.user_id.as_str();
    if id.trim().is_empty() || id.len() > 256 {
        return Err(ApiError::forbidden("로그인이 필요해요."));
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(AdminWorkspaceLedger::NAME));
    }
    let denied = || ApiError::forbidden("활성 관리자·운영자 계정만 작업 보드를 볼 수 있어요.");
    let actor = match state.domain_actor(ctx) {
        Ok(Some(a)) => a,
        Ok(None) => return Err(denied()),
        Err(e) if e.status == 403 => return Err(denied()),
        Err(e) => return Err(e),
    };
    if !actor.staff() {
        return Err(denied());
    }
    Ok(actor)
}

fn parse_scope_query(req: &HttpRequest) -> Result<&'static str, ApiError> {
    match req.query_first("scope") {
        None | Some("operations") => Ok("operations"),
        Some("business") => Ok("business"),
        Some(_) => Err(ApiError::bad_request("작업 보드의 조회 범위를 확인해 주세요.")),
    }
}

fn parse_grant_input(body: &Value) -> Result<(String, String, bool, bool, bool), ApiError> {
    let bad = || ApiError::bad_request("대상 계정과 읽기·편집·내보내기 권한을 확인해 주세요.");
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("접근 권한 요청을 확인해 주세요."))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "mutationId" | "userId" | "canRead" | "canWrite" | "canExport"
        )
    }) {
        return Err(bad());
    }
    let mutation_id = obj
        .get("mutationId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(bad)?;
    let user_id = obj
        .get("userId")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= 256)
        .ok_or_else(bad)?;
    let (can_read, can_write, can_export) = (
        obj.get("canRead").and_then(Value::as_bool).ok_or_else(bad)?,
        obj.get("canWrite").and_then(Value::as_bool).ok_or_else(bad)?,
        obj.get("canExport").and_then(Value::as_bool).ok_or_else(bad)?,
    );
    if !can_read && (can_write || can_export) {
        return Err(bad());
    }
    Ok((mutation_id.into(), user_id.into(), can_read, can_write, can_export))
}

fn conflict(current_revision: u64, message: &str) -> ApiError {
    ApiError::conflict(
        "admin_workspace_conflict",
        message,
        Some(json!({ "currentRevision": current_revision })),
    )
}

fn invalid_workspace(message: &str, errors: Vec<String>) -> ApiError {
    ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": "admin_workspace_invalid",
            "message": message,
            "errors": errors.into_iter().take(20).collect::<Vec<_>>(),
        }),
    )
}

fn with_no_store(mut res: HttpResponse) -> HttpResponse {
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers.retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers.push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
    err
}

fn require_session_user_id(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user.as_ref().map(|s| s.user_id.as_str())
        .filter(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 256 && !s.contains('\0'))
        .ok_or_else(|| with_no_store_err(ApiError::forbidden(pg_aw::LOGIN_REQUIRED_MESSAGE)))
}

fn require_pg17_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state.pg_rw.as_deref()
        .ok_or_else(|| with_no_store_err(database_unavailable_503("admin-workspace")))
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => ApiError::conflict(
            code.as_deref().unwrap_or("admin_workspace_conflict"), &message, details,
        ),
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "message": m })),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => database_unavailable_503("admin-workspace"),
    };
    with_no_store_err(mapped)
}

fn map_save_pg_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::BadRequest(message) => {
            let errors = if message == pg_aw::TOO_LARGE_MESSAGE {
                vec!["원문을 변환하거나 버리지 않고 저장하려면 자료를 12MiB 이내로 줄여야 해요.".into()]
            } else { Vec::new() };
            with_no_store_err(invalid_workspace(&message, errors))
        }
        other => map_pg_rw_error(other),
    }
}

fn merge_scope_pg(previous: Option<&Value>, incoming: &Value, scope: &str) -> Result<Value, PgRwError> {
    merge_workspace_scope(previous, incoming, scope).map_err(|err| {
        let msg = err.body.get("message").and_then(Value::as_str).unwrap_or(pg_aw::FORBIDDEN_SCOPE_MESSAGE);
        PgRwError::Forbidden(msg.to_string())
    })
}

fn pg_workspace_policy() -> pg_aw::AdminWorkspacePolicy {
    pg_aw::AdminWorkspacePolicy {
        validate_workspace: parse_admin_workspace,
        project_scope: project_workspace_scope,
        has_private_data: has_private_workspace_data,
        validate_transition: validate_workspace_transition,
        merge_scope: merge_scope_pg,
    }
}

fn require_staff_pg17(pool: &PgRwPool, actor_id: &str) -> Result<(), ApiError> {
    let actor = actor_id.to_owned();
    pool.with_query_client(move |client| Box::pin(async move {
        let Some(row) = client.query_opt(REQUIRE_STAFF_SQL, &[&actor]).await
            .map_err(|_| PgRwError::Unavailable(pg_aw::UNAVAILABLE_MESSAGE.into()))?
        else { return Err(PgRwError::Forbidden(pg_aw::FORBIDDEN_STAFF_MESSAGE.into())); };
        let role: String = row.try_get(0)
            .map_err(|_| PgRwError::Unavailable(pg_aw::UNAVAILABLE_MESSAGE.into()))?;
        if matches!(role.as_str(), "admin" | "operator") { Ok(()) } else {
            Err(PgRwError::Forbidden(pg_aw::FORBIDDEN_STAFF_MESSAGE.into()))
        }
    })).map_err(map_pg_rw_error)
}

fn parse_save_request(req: &HttpRequest, now_ms: u64) -> Result<pg_aw::SaveWorkspaceInput, ApiError> {
    if req.body.len() > MAX_WORKSPACE_BYTES + 65_536 {
        return Err(invalid_workspace(pg_aw::TOO_LARGE_MESSAGE, vec!["자료는 12MiB 이내여야 해요.".into()]));
    }
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| invalid_workspace(pg_aw::INVALID_WORKSPACE_MESSAGE, vec![]))?;
    let (expected_rev, mutation_id, scope, claim, state) = parse_save_envelope(&body, now_ms as i64)?;
    require_scoped_workspace(&state, &scope)?;
    let pg_scope = pg_aw::parse_scope(Some(scope.as_str()))
        .map_err(|err| invalid_workspace(&err.to_string(), vec![]))?;
    let expected_revision = i32::try_from(expected_rev)
        .map_err(|_| invalid_workspace(pg_aw::INVALID_SAVE_META_MESSAGE, vec![]))?;
    Ok(pg_aw::SaveWorkspaceInput {
        expected_revision, mutation_id, scope: pg_scope,
        claim_business_ownership: body.get("claimBusinessOwnership").map(|_| claim), state,
    })
}

impl AdminWorkspaceLedger {
    fn scope_meta(&self, scope: &str) -> &ScopeVersion {
        if scope == "business" { &self.business } else { &self.operations }
    }

    fn compute_access(&self, actor: &Actor) -> Value {
        let is_owner = self.business_owner_user_id.as_deref() == Some(actor.id.as_str());
        let grant = self.grants.get(&actor.id).filter(|g| g.revoked_at.is_none());
        let business = if self.business_owner_user_id.is_none() || (!is_owner && grant.is_none()) {
            json!({ "canRead": false, "canWrite": false, "canExport": false, "canManageAccess": false })
        } else {
            json!({
                "canRead": true,
                "canWrite": is_owner || grant.is_some_and(|g| g.can_write),
                "canExport": is_owner || grant.is_some_and(|g| g.can_export),
                "canManageAccess": is_owner,
            })
        };
        json!({
            "operations": { "canRead": true, "canWrite": actor.role == "admin", "canExport": true, "canManageAccess": false },
            "business": business,
        })
    }

    fn log_access(&mut self, actor_id: &str, action: &str, at: &str) {
        self.access_audits.push(AccessAuditEntry {
            id: random_uuid_v4(),
            actor_user_id: actor_id.to_string(),
            subject_user_id: None,
            action: action.to_string(),
            mutation_id: None,
            request_digest: None,
            can_write: None,
            can_export: None,
            occurred_at: at.to_string(),
        });
    }

    fn read_scope(&mut self, actor: &Actor, scope: &str, exporting: bool, now_ms: u64) -> Result<Value, ApiError> {
        let access = self.compute_access(actor);
        if access[scope]["canRead"] != true || (exporting && access[scope]["canExport"] != true) {
            return Err(ApiError::forbidden("이 자료를 조회하거나 내보낼 권한이 없어요."));
        }
        if scope == "business" {
            self.log_access(&actor.id, if exporting { "export" } else { "read" }, &format_iso8601_utc(now_ms));
        }
        let projected = self.payload.as_ref().map(|doc| project_workspace_scope(doc, scope));
        // 비공개 자료의 최초 저장 여부도 운영 응답의 null/빈 객체 차이로 노출하지 않는다.
        let state = match projected {
            Some(ref p)
                if scope == "operations"
                    && self.operations.revision == 0
                    && p["records"].as_array().is_some_and(Vec::is_empty) =>
            {
                Value::Null
            }
            Some(p) => p,
            None => Value::Null,
        };
        let meta = self.scope_meta(scope);
        Ok(json!({
            "boardId": BOARD_ID, "revision": meta.revision, "updatedAt": meta.updated_at,
            "state": state, "canEdit": access[scope]["canWrite"], "scope": scope, "access": access,
        }))
    }

    #[allow(clippy::too_many_arguments)]
    fn save_scope(
        &mut self,
        actor: &Actor,
        expected_revision: u64,
        mutation_id: &str,
        scope: &str,
        claim_ownership: bool,
        incoming_state: &Value,
        request_digest: &str,
        now_ms: u64,
    ) -> Result<Value, ApiError> {
        // 인증·권한 검사를 idempotency receipt 조회보다 반드시 먼저 실행한다.
        let access = self.compute_access(actor);
        let can_claim = scope == "business"
            && claim_ownership
            && actor.role == "admin"
            && self.business_owner_user_id.is_none()
            && !has_private_workspace_data(self.payload.as_ref());
        let is_owner = self.business_owner_user_id.as_deref() == Some(actor.id.as_str());
        if (access[scope]["canWrite"] != true && !can_claim) || (claim_ownership && !is_owner && !can_claim) {
            return Err(ApiError::forbidden(
                "이 범위를 저장할 권한이 없어요. 비공개 자료는 소유자 또는 명시적으로 허용된 담당자만 변경할 수 있어요.",
            ));
        }

        let current_scope_rev = self.scope_meta(scope).revision;
        let receipt_key = (actor.id.clone(), mutation_id.to_string());
        if let Some(prev) = self.save_receipts.get(&receipt_key) {
            if prev.request_digest != request_digest || prev.scope != scope {
                return Err(conflict(
                    current_scope_rev,
                    "같은 저장 요청 ID의 내용이 달라요. 현재 편집을 보존한 뒤 새 요청으로 저장해 주세요.",
                ));
            }
            if prev.accepted_revision < 1
                || prev.accepted_revision > self.revision
                || prev.accepted_scope_revision < 1
                || prev.accepted_scope_revision > current_scope_rev
            {
                return Err(database_unavailable_503(Self::NAME));
            }
            return Ok(json!({
                "boardId": BOARD_ID, "revision": prev.accepted_scope_revision,
                "updatedAt": prev.accepted_at, "replayed": true, "scope": scope,
            }));
        }

        if current_scope_rev != expected_revision {
            return Err(conflict(
                current_scope_rev,
                "다른 관리자가 기록을 변경했어요. 현재 편집을 백업한 뒤 최신 기록을 다시 확인해 주세요.",
            ));
        }
        if self.revision >= MAX_REVISION || current_scope_rev >= MAX_REVISION {
            return Err(conflict(
                current_scope_rev,
                "이 보드의 버전 한도에 도달했어요. 기록을 보존한 뒤 관리자에게 확인해 주세요.",
            ));
        }

        let projected_before = self.payload.as_ref().map(|doc| project_workspace_scope(doc, scope));
        let scope_errs = validate_workspace_transition(projected_before.as_ref(), incoming_state, now_ms as i64);
        if !scope_errs.is_empty() {
            return Err(invalid_workspace("원본·근거·승인 상태의 변경 조건을 확인해 주세요.", scope_errs));
        }
        let merged = merge_workspace_scope(self.payload.as_ref(), incoming_state, scope)?;
        if parse_admin_workspace(&merged, now_ms as i64).is_err()
            || !validate_workspace_transition(self.payload.as_ref(), &merged, now_ms as i64).is_empty()
        {
            return Err(invalid_workspace("보존된 원문과 다른 영역의 기록을 변경할 수 없어요.", Vec::new()));
        }
        if workspace_json_bounds(&merged, MAX_WORKSPACE_BYTES).is_err() {
            return Err(invalid_workspace(
                "원문과 숫자를 보존한 저장 자료가 12MiB 한도를 넘어요. 가져올 자료의 범위를 줄여 주세요.",
                vec!["원문을 변환하거나 버리지 않고 저장하려면 자료를 12MiB 이내로 줄여야 해요.".into()],
            ));
        }

        let at = format_iso8601_utc(now_ms);
        let next_rev = self.revision + 1;
        let next_scope_rev = current_scope_rev + 1;
        let after_digest = workspace_digest(&merged);
        let before_digest = self.payload_digest.clone();
        let action = if self.payload.is_none() { "import" } else { "save" };

        self.revision = next_rev;
        self.payload = Some(merged);
        self.payload_digest = Some(after_digest.clone());
        self.updated_by = Some(actor.id.clone());
        self.updated_at = Some(at.clone());
        if scope == "business" {
            self.business = ScopeVersion { revision: next_scope_rev, updated_at: Some(at.clone()) };
        } else {
            self.operations = ScopeVersion { revision: next_scope_rev, updated_at: Some(at.clone()) };
        }
        if can_claim {
            self.business_owner_user_id = Some(actor.id.clone());
            self.log_access(&actor.id, "claim", &at);
        }
        self.audits.push(WorkspaceAuditEntry {
            revision: next_rev, actor_user_id: actor.id.clone(), action: action.into(),
            before_digest, after_digest, occurred_at: at.clone(),
            scope: scope.into(), scope_revision: next_scope_rev,
        });
        self.save_receipts.insert(
            receipt_key,
            SaveReceipt {
                request_digest: request_digest.into(), accepted_revision: next_rev,
                accepted_at: at.clone(), scope: scope.into(), accepted_scope_revision: next_scope_rev,
            },
        );
        Ok(json!({ "boardId": BOARD_ID, "revision": next_scope_rev, "updatedAt": at, "replayed": false, "scope": scope }))
    }

    fn list_business_access(&mut self, actor: &Actor, now_ms: u64) -> Result<Value, ApiError> {
        if self.compute_access(actor)["business"]["canManageAccess"] != true {
            return Err(ApiError::forbidden("비공개 자료의 소유자만 접근 권한을 관리할 수 있어요."));
        }
        self.log_access(&actor.id, "access-list", &format_iso8601_utc(now_ms));
        let grants: Vec<Value> = self
            .grants
            .values()
            .filter(|g| g.revoked_at.is_none())
            .map(|g| json!({
                "userId": g.user_id, "canRead": true, "canWrite": g.can_write,
                "canExport": g.can_export, "updatedAt": g.updated_at,
            }))
            .collect();
        Ok(json!({ "ownerUserId": self.business_owner_user_id, "grants": grants }))
    }

    #[allow(clippy::too_many_arguments)]
    fn change_business_access(
        &mut self,
        state: &CoreState,
        actor: &Actor,
        mutation_id: &str,
        target_user_id: &str,
        can_read: bool,
        can_write: bool,
        can_export: bool,
        digest: &str,
        now_ms: u64,
    ) -> Result<Value, ApiError> {
        if self.compute_access(actor)["business"]["canManageAccess"] != true {
            return Err(ApiError::forbidden("비공개 자료의 소유자만 접근 권한을 관리할 수 있어요."));
        }
        if self.business_owner_user_id.as_deref() == Some(target_user_id) {
            return Err(ApiError::bad_request("소유자의 권한은 담당자 권한 변경으로 수정할 수 없어요."));
        }
        let receipt_key = (actor.id.clone(), mutation_id.to_string());
        if let Some((prev_digest, prev_at)) = self.access_receipts.get(&receipt_key) {
            if prev_digest != digest {
                return Err(ApiError::conflict("admin_workspace_access_conflict", "같은 권한 변경 요청의 내용이 달라요.", None));
            }
            return Ok(json!({ "updatedAt": prev_at, "replayed": true }));
        }
        if can_read {
            let ok = state
                .domain_profiles([target_user_id], false)?
                .get(target_user_id)
                .is_some_and(|p| p.active && matches!(p.role.as_str(), "admin" | "operator"));
            if !ok {
                return Err(ApiError::forbidden("활성 관리자·운영자 계정만 작업 보드를 볼 수 있어요."));
            }
        }
        let at = format_iso8601_utc(now_ms);
        self.grants.insert(
            target_user_id.into(),
            BusinessGrant {
                user_id: target_user_id.into(), can_write, can_export,
                granted_by: actor.id.clone(), updated_at: at.clone(),
                revoked_at: (!can_read).then(|| at.clone()),
            },
        );
        self.access_audits.push(AccessAuditEntry {
            id: random_uuid_v4(), actor_user_id: actor.id.clone(),
            subject_user_id: Some(target_user_id.into()),
            action: if can_read { "grant" } else { "revoke" }.into(),
            mutation_id: Some(mutation_id.into()), request_digest: Some(digest.into()),
            can_write: Some(can_write), can_export: Some(can_export), occurred_at: at.clone(),
        });
        self.access_receipts.insert(receipt_key, (digest.into(), at.clone()));
        Ok(json!({ "updatedAt": at, "replayed": false }))
    }
}

fn handle_pg17(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    tail: &str,
    is_read: bool,
    is_post: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    match (tail, is_read, is_post) {
        ("" | "/export", true, _) => {
            let actor_id = require_session_user_id(ctx)?;
            let pool = require_pg17_pool(state)?;
            let scope = match pg_aw::parse_scope(req.query_first("scope")) {
                Ok(s) => s,
                Err(err) => { require_staff_pg17(pool, actor_id)?; return Err(map_pg_rw_error(err)); }
            };
            let out = pg_aw::read_workspace(pool, actor_id, scope, tail == "/export", pg_workspace_policy())
                .map_err(map_pg_rw_error)?;
            Ok(Some(with_no_store(HttpResponse::json(200, &out))))
        }
        ("/business-access", true, _) => {
            let (actor_id, pool) = (require_session_user_id(ctx)?, require_pg17_pool(state)?);
            let out = pg_aw::list_business_access(pool, actor_id, parse_admin_workspace).map_err(map_pg_rw_error)?;
            Ok(Some(with_no_store(HttpResponse::json(200, &out))))
        }
        ("/business-access", _, true) => {
            let (actor_id, pool) = (require_session_user_id(ctx)?, require_pg17_pool(state)?);
            require_staff_pg17(pool, actor_id)?;
            let body: Value = serde_json::from_slice(&req.body)
                .map_err(|_| with_no_store_err(ApiError::bad_request(pg_aw::INVALID_GRANT_BODY_MESSAGE)))?;
            let out = pg_aw::change_business_access(pool, actor_id, &body, parse_admin_workspace)
                .map_err(map_pg_rw_error)?;
            Ok(Some(with_no_store(HttpResponse::json(201, &out))))
        }
        ("/save", _, true) => {
            let (actor_id, pool) = (require_session_user_id(ctx)?, require_pg17_pool(state)?);
            require_staff_pg17(pool, actor_id)?;
            let input = parse_save_request(req, unix_timestamp_ms()).map_err(with_no_store_err)?;
            let out = pg_aw::save_workspace(pool, actor_id, input, pg_workspace_policy())
                .map_err(map_save_pg_error)?;
            Ok(Some(with_no_store(HttpResponse::json(201, &out))))
        }
        _ => Ok(None),
    }
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<AdminWorkspaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = crate::routes::native_dispatch::collapsed_lower_path(&req.normalized_lower_path);
    if !matches_path(&path) {
        return Ok(None);
    }
    let tail = path.trim_end_matches('/').strip_prefix("/api/admin/workspaces/toonstudio").unwrap_or("");
    let is_read = req.method.is_read_only();
    let is_post = req.method == HttpMethod::Post;

    if state.config.is_pg17_domain_enabled("admin-workspace") {
        return handle_pg17(state, req, ctx, tail, is_read, is_post);
    }

    match (tail, is_read, is_post) {
        ("" | "/export", true, _) => {
            let actor = require_staff(state, ctx)?;
            let scope = parse_scope_query(req)?;
            let exporting = tail == "/export";
            // 비공개(business) 조회와 내보내기는 반드시 접근 감사를 영속 기록한다.
            let read_only = scope == "operations";
            let out = run_ledger(state, ledger, read_only, |board| {
                board.read_scope(&actor, scope, exporting, unix_timestamp_ms())
            })?;
            Ok(Some(with_no_store(HttpResponse::json(200, &out))))
        }
        ("/business-access", true, _) => {
            let actor = require_staff(state, ctx)?;
            let out = run_ledger(state, ledger, false, |board| {
                board.list_business_access(&actor, unix_timestamp_ms())
            })?;
            Ok(Some(with_no_store(HttpResponse::json(200, &out))))
        }
        ("/business-access", _, true) => {
            let actor = require_staff(state, ctx)?;
            let body: Value = serde_json::from_slice(&req.body)
                .map_err(|_| ApiError::bad_request("접근 권한 요청을 확인해 주세요."))?;
            let (mutation_id, target_user_id, can_read, can_write, can_export) =
                parse_grant_input(&body)?;
            let digest = workspace_digest(&json!({
                "mutationId": mutation_id, "userId": target_user_id,
                "canRead": can_read, "canWrite": can_write, "canExport": can_export,
            }));
            let out = run_ledger(state, ledger, false, |board| {
                board.change_business_access(
                    state, &actor, &mutation_id, &target_user_id,
                    can_read, can_write, can_export, &digest, unix_timestamp_ms(),
                )
            })?;
            Ok(Some(with_no_store(HttpResponse::json(201, &out))))
        }
        ("/save", _, true) => {
            let actor = require_staff(state, ctx)?;
            let now_ms = unix_timestamp_ms();
            let input = parse_save_request(req, now_ms)?;
            let scope = input.scope.as_str();
            let expected_rev = u64::try_from(input.expected_revision).unwrap_or(0);
            let mut canonical_cmd = json!({
                "expectedRevision": expected_rev, "mutationId": input.mutation_id,
                "state": input.state, "scope": scope,
            });
            if let Some(claim) = input.claim_business_ownership {
                canonical_cmd["claimBusinessOwnership"] = json!(claim);
            }
            let request_digest = workspace_digest(&canonical_cmd);
            let out = run_ledger(state, ledger, false, |board| {
                board.save_scope(
                    &actor, expected_rev, &input.mutation_id, scope,
                    input.claim_business_ownership.unwrap_or(false), &input.state, &request_digest, now_ms,
                )
            })?;
            Ok(Some(with_no_store(HttpResponse::json(201, &out))))
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use scope::create_operations_workspace;

    fn sample_ops_record(id: &str) -> Value {
        json!({
            "id": id, "module": "ai", "recordType": "task", "taskId": "",
            "project": "ToonStudio", "title": "합성 운영 기록", "category": "",
            "status": "초안", "factStatus": "미확인", "owner": "", "assignment": "",
            "nextAction": "", "notes": "", "text": "", "kind": "일반", "value": null,
            "unit": "", "period": "", "scope": "", "sourceTitle": "", "sourceUrl": "",
            "sourceDate": "", "quote": "", "secondSourceTitle": "", "secondSourceUrl": "",
            "verifiedAt": "", "reviewer": "", "verificationNote": "", "formula": "",
            "assumptions": "", "freshnessDays": 7, "localSha": "", "remoteSha": "",
            "mainSha": "", "deployedSha": "", "approvalOnly": false, "approvalReason": "",
            "origin": null
        })
    }

    #[test]
    fn enforces_scope_isolation_non_leakage_and_auth_before_replay() {
        let mut board = AdminWorkspaceLedger::default();
        let admin = Actor { id: "admin".into(), role: "admin".into() };
        let other = Actor { id: "admin2".into(), role: "admin".into() };
        let oper = Actor { id: "oper".into(), role: "operator".into() };
        let now = 1_760_000_000_000u64;

        let mut biz = create_operations_workspace();
        biz["documents"] = json!([{
            "id": "doc-1", "title": "사업계획서", "purpose": "submission",
            "working": { "label": "초안", "url": "", "content": "비공개 원문", "updatedAt": "" },
            "submission": null, "history": []
        }]);
        let m_biz = random_uuid_v4();
        let d_biz = workspace_digest(&json!({ "m": m_biz, "s": biz }));
        let ack = board.save_scope(&admin, 0, &m_biz, "business", true, &biz, &d_biz, now).unwrap();
        assert_eq!(ack["revision"], 1);

        let ops_view = board.read_scope(&other, "operations", false, now + 1000).unwrap();
        assert_eq!(ops_view["revision"], 0);
        assert_eq!(ops_view["state"], Value::Null);
        assert_eq!(board.read_scope(&other, "business", false, now + 1000).unwrap_err().status, 403);

        let before_audits = board.access_audits.len();
        let biz_view = board.read_scope(&admin, "business", false, now + 2000).unwrap();
        assert_eq!(biz_view["revision"], 1);
        assert_eq!(board.access_audits.len(), before_audits + 1);

        let mut ops = create_operations_workspace();
        ops["records"] = json!([sample_ops_record("ops-1")]);
        let m_ops = random_uuid_v4();
        let d_ops = workspace_digest(&json!({ "m": m_ops, "s": ops }));
        let _ = board.save_scope(&admin, 0, &m_ops, "operations", false, &ops, &d_ops, now + 3000).unwrap();
        let demoted = Actor { id: "admin".into(), role: "operator".into() };
        assert_eq!(board.save_scope(&demoted, 0, &m_ops, "operations", false, &ops, &d_ops, now + 4000).unwrap_err().status, 403);
        assert_eq!(board.read_scope(&oper, "operations", false, now + 4000).unwrap()["canEdit"], false);
        assert!(board.valid());

        // 익명 요청은 401이 아니라 403(NestJS 가드 동일) + matches_path 경계 확인
        use crate::config::ServerConfig;
        use crate::http_types::parse_request_target;
        use crate::storage::InMemoryStorage;
        use bytes::Bytes;
        use std::sync::Arc;
        assert!(matches_path("/api/admin/workspaces/toonstudio"));
        assert!(matches_path("/api/admin//workspaces//toonstudio//save"));
        assert!(!matches_path("/api/admin/workspaces/toonstudio-other"));
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory");
        let ledger = Mutex::new(AdminWorkspaceLedger::default());
        let (path, normalized_lower_path, raw_query, query) = parse_request_target("/api/admin/workspaces/toonstudio");
        let req = HttpRequest { method: HttpMethod::Get, raw_target: path.clone(), path, normalized_lower_path, raw_query, query, headers: vec![], body: Bytes::new() };
        let anon = RequestContext { request_id: "r".into(), auth_user: None, auth_source: None };
        assert_eq!(handle(&state, &ledger, &req, &anon).err().expect("err").status, 403);
        let (path_ts, lower_ts, raw_q_ts, q_ts) = parse_request_target("/api/admin/workspaces/toonstudio/");
        let req_ts = HttpRequest { method: HttpMethod::Get, raw_target: path_ts.clone(), path: path_ts, normalized_lower_path: lower_ts, raw_query: raw_q_ts, query: q_ts, headers: vec![], body: Bytes::new() };
        assert_eq!(handle(&state, &ledger, &req_ts, &anon).err().expect("trailing slash 403").status, 403);
    }
}
