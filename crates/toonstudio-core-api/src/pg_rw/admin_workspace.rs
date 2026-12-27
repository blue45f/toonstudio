#![forbid(unsafe_code)]
//! 관리자 작업 보드(`/api/admin/workspaces/toonstudio*`) PG 17 직접 R/W 저장소.
//!
//! 최소 권한 ACL (`0122_admin_workspace.sql`, `0127_admin_workspace_access.sql`,
//! `scripts/admin-workspace-database-contract.mjs`):
//! - `public.admin_workspace`: `SELECT`, 지정 10개 가변 열 `UPDATE` 전용 (`INSERT`·`UPDATE(id)`·`DELETE` 금지).
//! - `public.admin_workspace_audit`, `public.admin_workspace_receipt`,
//!   `public.admin_workspace_access_audit`: `SELECT, INSERT` 전용 (`UPDATE`·`DELETE` 금지).
//! - `public.admin_workspace_business_grant`: `SELECT, INSERT`,
//!   `UPDATE (can_write, can_export, granted_by, updated_at, revoked_at)` 전용.
//! - 모든 메서드는 `SELECT ... FOR SHARE`/`FOR UPDATE`를 쓰므로 반드시 `PgRwPool::with_rw_tx`로 연다
//!   (`READ ONLY` 트랜잭션에서는 SQLSTATE `25006`으로 실패한다).
//! - 런타임 DDL 금지. DB 오류 원문(SQLSTATE·DSN·SQL 값·원문)은 반환하지 않고 고정 문구로 대체한다.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

pub use super::admin_nestjs_quality::{canonical_digest, canonical_json};
use crate::crypto::{constant_time_eq, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_validation::is_valid_uuid;

pub const BOARD_ID: &str = "toonstudio";
pub const MAX_REVISION: i32 = 2_147_483_647;
pub const MAX_WORKSPACE_BYTES: usize = 12 * 1024 * 1024;
pub const MAX_WORKSPACE_BYTES_I32: i32 = 12_582_912;

pub const LOGIN_REQUIRED_MESSAGE: &str = "로그인이 필요해요.";
pub const FORBIDDEN_STAFF_MESSAGE: &str = "활성 관리자·운영자 계정만 작업 보드를 볼 수 있어요.";
pub const FORBIDDEN_READ_EXPORT_MESSAGE: &str = "이 자료를 조회하거나 내보낼 권한이 없어요.";
pub const FORBIDDEN_SAVE_MESSAGE: &str = "이 범위를 저장할 권한이 없어요. 비공개 자료는 소유자 또는 명시적으로 허용된 담당자만 변경할 수 있어요.";
pub const FORBIDDEN_SCOPE_MESSAGE: &str = "허용된 작업 범위의 기록만 저장할 수 있어요. 비공개 원문은 별도 권한으로 확인해 주세요.";
pub const FORBIDDEN_MANAGE_ACCESS_MESSAGE: &str = "비공개 자료의 소유자만 접근 권한을 관리할 수 있어요.";
pub const INVALID_SCOPE_MESSAGE: &str = "작업 보드의 조회 범위를 확인해 주세요.";
pub const INVALID_GRANT_BODY_MESSAGE: &str = "접근 권한 요청을 확인해 주세요.";
pub const INVALID_GRANT_FIELDS_MESSAGE: &str = "대상 계정과 읽기·편집·내보내기 권한을 확인해 주세요.";
pub const OWNER_GRANT_FORBIDDEN_MESSAGE: &str = "소유자의 권한은 담당자 권한 변경으로 수정할 수 없어요.";
pub const INVALID_ENVELOPE_MESSAGE: &str = "저장 범위와 비공개 자료 소유권 요청을 확인해 주세요.";
pub const INVALID_SAVE_META_MESSAGE: &str = "저장 revision과 UUID mutationId가 필요해요.";
pub const INVALID_WORKSPACE_MESSAGE: &str = "작업 보드의 형식·근거·실행 제한을 확인해 주세요.";
pub const TRANSITION_INVALID_MESSAGE: &str = "원본·근거·승인 상태의 변경 조건을 확인해 주세요.";
pub const MERGED_INVALID_MESSAGE: &str = "보존된 원문과 다른 영역의 기록을 변경할 수 없어요.";
pub const TOO_LARGE_MESSAGE: &str = "원문과 숫자를 보존한 저장 자료가 12MiB 한도를 넘어요. 가져올 자료의 범위를 줄여 주세요.";
pub const CONFLICT_STALE_MESSAGE: &str = "다른 관리자가 기록을 변경했어요. 현재 편집을 백업한 뒤 최신 기록을 다시 확인해 주세요.";
pub const CONFLICT_MUTATION_MESSAGE: &str = "같은 저장 요청 ID의 내용이 달라요. 현재 편집을 보존한 뒤 새 요청으로 저장해 주세요.";
pub const CONFLICT_LIMIT_MESSAGE: &str = "이 보드의 버전 한도에 도달했어요. 기록을 보존한 뒤 관리자에게 확인해 주세요.";
pub const ACCESS_CONFLICT_MESSAGE: &str = "같은 권한 변경 요청의 내용이 달라요.";
pub const UNAVAILABLE_MESSAGE: &str = "작업 보드 저장소가 준비되지 않았거나 연결할 수 없어요. 관리자에게 migration·접근 권한을 확인해 달라고 요청해 주세요. 기존 기록은 초기화하지 않아요.";

const REQUIRE_ACTOR_SQL: &str = r#"SELECT role::text FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const READY_SQL: &str = "SELECT workspace.id, workspace.revision, workspace.payload, workspace.payload_digest, workspace.updated_by, workspace.updated_at, workspace.operations_revision, workspace.operations_updated_at, workspace.business_revision, workspace.business_updated_at, workspace.business_owner_user_id, audit.board_id, audit.revision, audit.actor_user_id, audit.action, audit.before_digest, audit.after_digest, audit.occurred_at, audit.scope, audit.scope_revision, receipt.board_id, receipt.actor_user_id, receipt.mutation_id, receipt.request_digest, receipt.accepted_revision, receipt.accepted_at, receipt.scope, receipt.accepted_scope_revision, permission.board_id, permission.user_id, permission.can_write, permission.can_export, permission.granted_by, permission.updated_at, permission.revoked_at, access.id, access.board_id, access.actor_user_id, access.subject_user_id, access.action, access.mutation_id, access.request_digest, access.can_write, access.can_export, access.occurred_at FROM public.admin_workspace AS workspace CROSS JOIN public.admin_workspace_audit AS audit CROSS JOIN public.admin_workspace_receipt AS receipt CROSS JOIN public.admin_workspace_business_grant AS permission CROSS JOIN public.admin_workspace_access_audit AS access WHERE FALSE";
const DB_CLOCK_MS_SQL: &str = "SELECT (extract(epoch FROM date_trunc('milliseconds', clock_timestamp())) * 1000)::int8";
const SELECT_WORKSPACE_FOR_SHARE_SQL: &str = r#"SELECT revision::int4, payload, payload_digest::text, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), operations_revision::int4, to_char((operations_updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), business_revision::int4, to_char((business_updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), business_owner_user_id::text FROM public.admin_workspace WHERE id = $1::text FOR SHARE"#;
const SELECT_WORKSPACE_FOR_UPDATE_SQL: &str = r#"SELECT revision::int4, payload, payload_digest::text, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), operations_revision::int4, to_char((operations_updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), business_revision::int4, to_char((business_updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), business_owner_user_id::text FROM public.admin_workspace WHERE id = $1::text FOR UPDATE"#;
const SELECT_ACTIVE_GRANT_SQL: &str = "SELECT can_write, can_export FROM public.admin_workspace_business_grant WHERE board_id = $1::text AND user_id = $2::text AND revoked_at IS NULL FOR SHARE";
const LIST_ACTIVE_GRANTS_SQL: &str = r#"SELECT user_id::text, can_write, can_export, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_workspace_business_grant WHERE board_id = $1::text AND revoked_at IS NULL ORDER BY user_id"#;
const SELECT_SAVE_RECEIPT_SQL: &str = r#"SELECT request_digest::text, accepted_revision::int4, to_char((accepted_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), scope::text, accepted_scope_revision::int4 FROM public.admin_workspace_receipt WHERE board_id = $1::text AND actor_user_id = $2::text AND mutation_id = $3::text::uuid"#;
const CHECK_JSONB_BYTES_SQL: &str = "SELECT octet_length($1::text::jsonb::text)::int4";
const UPDATE_OPERATIONS_WORKSPACE_SQL: &str = r#"UPDATE public.admin_workspace SET revision = $1::int4, payload = $2::text::jsonb, payload_digest = $3::text, updated_by = $4::text, updated_at = now(), operations_revision = $7::int4, operations_updated_at = now(), business_owner_user_id = $8::text WHERE id = $5::text AND revision = $6::int4 RETURNING to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_BUSINESS_WORKSPACE_SQL: &str = r#"UPDATE public.admin_workspace SET revision = $1::int4, payload = $2::text::jsonb, payload_digest = $3::text, updated_by = $4::text, updated_at = now(), business_revision = $7::int4, business_updated_at = now(), business_owner_user_id = $8::text WHERE id = $5::text AND revision = $6::int4 RETURNING to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_AUDIT_SQL: &str = "INSERT INTO public.admin_workspace_audit (board_id, revision, actor_user_id, action, before_digest, after_digest, occurred_at, scope, scope_revision) VALUES ($1::text, $2::int4, $3::text, $4::text, $5::text, $6::text, $7::text::timestamptz, $8::text, $9::int4)";
const INSERT_RECEIPT_SQL: &str = "INSERT INTO public.admin_workspace_receipt (board_id, actor_user_id, mutation_id, request_digest, accepted_revision, accepted_at, scope, accepted_scope_revision) VALUES ($1::text, $2::text, $3::text::uuid, $4::text, $5::int4, $6::text::timestamptz, $7::text, $8::int4)";
const INSERT_ACCESS_AUDIT_EVENT_SQL: &str = "INSERT INTO public.admin_workspace_access_audit (id, board_id, actor_user_id, action) VALUES ($1::text::uuid, $2::text, $3::text, $4::text)";
const SELECT_ACCESS_RECEIPT_SQL: &str = r#"SELECT request_digest::text, to_char((occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_workspace_access_audit WHERE board_id = $1::text AND actor_user_id = $2::text AND mutation_id = $3::text::uuid"#;
const UPSERT_BUSINESS_GRANT_SQL: &str = r#"INSERT INTO public.admin_workspace_business_grant (board_id, user_id, can_write, can_export, granted_by, updated_at, revoked_at) VALUES ($1::text, $2::text, $3::bool, $4::bool, $5::text, now(), CASE WHEN $6::bool THEN NULL ELSE now() END) ON CONFLICT (board_id, user_id) DO UPDATE SET can_write = EXCLUDED.can_write, can_export = EXCLUDED.can_export, granted_by = EXCLUDED.granted_by, updated_at = EXCLUDED.updated_at, revoked_at = EXCLUDED.revoked_at RETURNING to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_ACCESS_AUDIT_GRANT_SQL: &str = "INSERT INTO public.admin_workspace_access_audit (id, board_id, actor_user_id, subject_user_id, action, mutation_id, request_digest, can_write, can_export, occurred_at) VALUES ($1::text::uuid, $2::text, $3::text, $4::text, $5::text, $6::text::uuid, $7::text, $8::bool, $9::bool, $10::text::timestamptz)";

pub type ValidateWorkspaceFn = fn(&Value, i64) -> Result<(), Vec<String>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkspaceScope { Operations, Business }

impl WorkspaceScope {
    pub fn as_str(self) -> &'static str {
        match self { Self::Operations => "operations", Self::Business => "business" }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BusinessGrantInput {
    pub mutation_id: String,
    pub user_id: String,
    pub can_read: bool,
    pub can_write: bool,
    pub can_export: bool,
}

#[derive(Debug, Clone)]
pub struct SaveWorkspaceInput {
    pub expected_revision: i32,
    pub mutation_id: String,
    pub scope: WorkspaceScope,
    /// `None`은 생략, `Some(false)`는 명시 전달 — 요청 지문(TS Zod 패리티)에 구분 반영된다.
    pub claim_business_ownership: Option<bool>,
    pub state: Value,
}

/// 라우트 계층(`routes::admin_workspace::{scope, validation}`)의 순수 검증·병합 함수를 주입한다.
#[derive(Debug, Clone, Copy)]
pub struct AdminWorkspacePolicy {
    pub validate_workspace: ValidateWorkspaceFn,
    pub project_scope: fn(&Value, &str) -> Value,
    pub has_private_data: fn(Option<&Value>) -> bool,
    pub validate_transition: fn(Option<&Value>, &Value, i64) -> Vec<String>,
    pub merge_scope: fn(Option<&Value>, &Value, &str) -> Result<Value, PgRwError>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StaffRole { Admin, Operator }

#[derive(Debug, Clone, PartialEq, Eq)]
struct ScopeMeta { revision: i32, updated_at: Option<String> }

#[derive(Debug, Clone)]
struct WorkspaceRecord {
    revision: i32,
    state: Option<Value>,
    digest: Option<String>,
    operations: ScopeMeta,
    business: ScopeMeta,
    business_owner_user_id: Option<String>,
}

impl WorkspaceRecord {
    fn scope_meta(&self, scope: WorkspaceScope) -> &ScopeMeta {
        match scope { WorkspaceScope::Operations => &self.operations, WorkspaceScope::Business => &self.business }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct AreaAccess { can_read: bool, can_write: bool, can_export: bool, can_manage_access: bool }

impl AreaAccess {
    fn denied() -> Self {
        Self { can_read: false, can_write: false, can_export: false, can_manage_access: false }
    }
    fn to_json(self) -> Value {
        json!({ "canRead": self.can_read, "canWrite": self.can_write, "canExport": self.can_export, "canManageAccess": self.can_manage_access })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct WorkspaceAccess { operations: AreaAccess, business: AreaAccess }

impl WorkspaceAccess {
    fn area(self, scope: WorkspaceScope) -> AreaAccess {
        match scope { WorkspaceScope::Operations => self.operations, WorkspaceScope::Business => self.business }
    }
    fn to_json(self) -> Value {
        json!({ "operations": self.operations.to_json(), "business": self.business.to_json() })
    }
}

fn unavailable() -> PgRwError { PgRwError::Unavailable(UNAVAILABLE_MESSAGE.into()) }

fn map_pg_error(_err: tokio_postgres::Error) -> PgRwError {
    // SQLSTATE·DSN·SQL 파라미터·보드 원문은 어떤 경우에도 응답으로 흘리지 않는다.
    unavailable()
}

fn conflict(current_revision: i32, message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some("admin_workspace_conflict".into()),
        message: message.into(),
        details: Some(json!({ "currentRevision": current_revision })),
    }
}

fn is_sha256_lower_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn is_valid_user_id(value: &str) -> bool {
    !value.trim().is_empty() && value.encode_utf16().count() <= 256 && !value.contains('\0')
}

fn validate_actor_id(actor_id: &str) -> Result<(), PgRwError> {
    if !is_valid_user_id(actor_id) {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MESSAGE.into()));
    }
    Ok(())
}

pub fn parse_scope(raw: Option<&str>) -> Result<WorkspaceScope, PgRwError> {
    match raw {
        None | Some("operations") => Ok(WorkspaceScope::Operations),
        Some("business") => Ok(WorkspaceScope::Business),
        Some(_) => Err(PgRwError::BadRequest(INVALID_SCOPE_MESSAGE.into())),
    }
}

pub fn parse_business_grant_input(value: &Value) -> Result<BusinessGrantInput, PgRwError> {
    let obj = value.as_object().ok_or_else(|| PgRwError::BadRequest(INVALID_GRANT_BODY_MESSAGE.into()))?;
    let bad = || PgRwError::BadRequest(INVALID_GRANT_FIELDS_MESSAGE.into());
    if obj.keys().any(|k| !matches!(k.as_str(), "mutationId" | "userId" | "canRead" | "canWrite" | "canExport")) {
        return Err(bad());
    }
    let mutation_id = obj.get("mutationId").and_then(Value::as_str).filter(|s| is_valid_uuid(s)).ok_or_else(bad)?;
    let user_id = obj.get("userId").and_then(Value::as_str).filter(|s| is_valid_user_id(s)).ok_or_else(bad)?;
    let (can_read, can_write, can_export) = (
        obj.get("canRead").and_then(Value::as_bool).ok_or_else(bad)?,
        obj.get("canWrite").and_then(Value::as_bool).ok_or_else(bad)?,
        obj.get("canExport").and_then(Value::as_bool).ok_or_else(bad)?,
    );
    if !can_read && (can_write || can_export) { return Err(bad()); }
    Ok(BusinessGrantInput { mutation_id: mutation_id.into(), user_id: user_id.into(), can_read, can_write, can_export })
}

fn validate_save_envelope(input: &SaveWorkspaceInput) -> Result<(), PgRwError> {
    if input.claim_business_ownership == Some(true) && input.scope != WorkspaceScope::Business {
        return Err(PgRwError::BadRequest(INVALID_ENVELOPE_MESSAGE.into()));
    }
    if !(0..=MAX_REVISION).contains(&input.expected_revision) || !is_valid_uuid(&input.mutation_id) {
        return Err(PgRwError::BadRequest(INVALID_SAVE_META_MESSAGE.into()));
    }
    Ok(())
}

fn build_save_digest_payload(input: &SaveWorkspaceInput) -> Value {
    let mut cmd = json!({
        "expectedRevision": input.expected_revision,
        "mutationId": input.mutation_id,
        "state": input.state,
        "scope": input.scope.as_str(),
    });
    if let Some(claim) = input.claim_business_ownership {
        cmd["claimBusinessOwnership"] = json!(claim);
    }
    cmd
}

fn compute_access(role: StaffRole, actor_id: &str, business_owner: Option<&str>, grant: Option<(bool, bool)>) -> WorkspaceAccess {
    let is_owner = business_owner.is_some_and(|owner| owner == actor_id);
    let business = if business_owner.is_none() || (!is_owner && grant.is_none()) {
        AreaAccess::denied()
    } else {
        AreaAccess {
            can_read: true,
            can_write: is_owner || grant.is_some_and(|(w, _)| w),
            can_export: is_owner || grant.is_some_and(|(_, e)| e),
            can_manage_access: is_owner,
        }
    };
    WorkspaceAccess {
        operations: AreaAccess { can_read: true, can_write: role == StaffRole::Admin, can_export: true, can_manage_access: false },
        business,
    }
}

fn decode_scope_meta(revision: i32, updated_at: Option<String>) -> Result<ScopeMeta, PgRwError> {
    if !(0..=MAX_REVISION).contains(&revision) || (revision == 0) != updated_at.is_none() {
        return Err(unavailable());
    }
    Ok(ScopeMeta { revision, updated_at })
}

#[allow(clippy::too_many_arguments)]
fn validate_decoded_workspace(
    revision: i32,
    payload: Option<Value>,
    payload_digest: Option<String>,
    updated_at: Option<String>,
    operations: ScopeMeta,
    business: ScopeMeta,
    business_owner_user_id: Option<String>,
    now_ms: i64,
    validate_workspace: ValidateWorkspaceFn,
) -> Result<WorkspaceRecord, PgRwError> {
    if !(0..=MAX_REVISION).contains(&revision)
        || business_owner_user_id.as_deref().is_some_and(|owner| !is_valid_user_id(owner))
    {
        return Err(unavailable());
    }
    let Some(doc) = payload else {
        if revision != 0 || payload_digest.is_some() || updated_at.is_some()
            || business_owner_user_id.is_some() || operations.revision != 0 || business.revision != 0
        {
            return Err(unavailable());
        }
        return Ok(WorkspaceRecord { revision: 0, state: None, digest: None, operations, business, business_owner_user_id });
    };
    let Some(digest) = payload_digest.filter(|d| is_sha256_lower_hex(d)) else { return Err(unavailable()); };
    if revision == 0 || updated_at.is_none()
        || doc.get("kind").and_then(Value::as_str) != Some("toonstudio-admin-workspace")
        || doc.get("schemaVersion").and_then(Value::as_u64) != Some(1)
        || validate_workspace(&doc, now_ms).is_err()
        || !constant_time_eq(canonical_digest(&doc).as_bytes(), digest.as_bytes())
    {
        return Err(unavailable());
    }
    Ok(WorkspaceRecord { revision, state: Some(doc), digest: Some(digest), operations, business, business_owner_user_id })
}

fn decode_workspace_row(row: &Row, now_ms: i64, validate_workspace: ValidateWorkspaceFn) -> Result<WorkspaceRecord, PgRwError> {
    let operations = decode_scope_meta(row.try_get(4).map_err(map_pg_error)?, row.try_get(5).map_err(map_pg_error)?)?;
    let business = decode_scope_meta(row.try_get(6).map_err(map_pg_error)?, row.try_get(7).map_err(map_pg_error)?)?;
    validate_decoded_workspace(
        row.try_get(0).map_err(map_pg_error)?,
        row.try_get(1).map_err(map_pg_error)?,
        row.try_get(2).map_err(map_pg_error)?,
        row.try_get(3).map_err(map_pg_error)?,
        operations,
        business,
        row.try_get(8).map_err(map_pg_error)?,
        now_ms,
        validate_workspace,
    )
}

async fn require_actor_tx(tx: &Transaction<'_>, user_id: &str) -> Result<StaffRole, PgRwError> {
    let Some(row) = tx.query_opt(REQUIRE_ACTOR_SQL, &[&user_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::Forbidden(FORBIDDEN_STAFF_MESSAGE.into()));
    };
    match row.try_get::<_, String>(0).map_err(map_pg_error)?.as_str() {
        "admin" => Ok(StaffRole::Admin),
        "operator" => Ok(StaffRole::Operator),
        _ => Err(PgRwError::Forbidden(FORBIDDEN_STAFF_MESSAGE.into())),
    }
}

async fn ready_tx(tx: &Transaction<'_>) -> Result<(), PgRwError> {
    tx.query(READY_SQL, &[]).await.map_err(map_pg_error)?;
    Ok(())
}

async fn db_clock_ms_tx(tx: &Transaction<'_>) -> Result<i64, PgRwError> {
    tx.query_opt(DB_CLOCK_MS_SQL, &[]).await.map_err(map_pg_error)?.ok_or_else(unavailable)?.try_get(0).map_err(map_pg_error)
}

async fn load_workspace_tx(tx: &Transaction<'_>, for_update: bool, now_ms: i64, validate_workspace: ValidateWorkspaceFn) -> Result<WorkspaceRecord, PgRwError> {
    let sql = if for_update { SELECT_WORKSPACE_FOR_UPDATE_SQL } else { SELECT_WORKSPACE_FOR_SHARE_SQL };
    let rows = tx.query(sql, &[&BOARD_ID]).await.map_err(map_pg_error)?;
    let [row] = rows.as_slice() else { return Err(unavailable()); };
    decode_workspace_row(row, now_ms, validate_workspace)
}

async fn load_access_tx(tx: &Transaction<'_>, record: &WorkspaceRecord, actor_id: &str, role: StaffRole) -> Result<WorkspaceAccess, PgRwError> {
    let grant = if record.business_owner_user_id.as_deref().is_some_and(|owner| owner != actor_id) {
        match tx.query_opt(SELECT_ACTIVE_GRANT_SQL, &[&BOARD_ID, &actor_id]).await.map_err(map_pg_error)? {
            Some(row) => Some((row.try_get::<_, bool>(0).map_err(map_pg_error)?, row.try_get::<_, bool>(1).map_err(map_pg_error)?)),
            None => None,
        }
    } else {
        None
    };
    Ok(compute_access(role, actor_id, record.business_owner_user_id.as_deref(), grant))
}

async fn insert_access_audit_event_tx(tx: &Transaction<'_>, actor_id: &str, action: &str) -> Result<(), PgRwError> {
    let id = random_uuid_v4();
    tx.execute(INSERT_ACCESS_AUDIT_EVENT_SQL, &[&id, &BOARD_ID, &actor_id, &action]).await.map_err(map_pg_error)?;
    Ok(())
}

/// `GET /api/admin/workspaces/toonstudio` 및 `/export` 조회(`business`는 접근 감사 필수 기록).
pub fn read_workspace(pool: &PgRwPool, actor_id: &str, scope: WorkspaceScope, exporting: bool, policy: AdminWorkspacePolicy) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let role = require_actor_tx(tx, &actor).await?;
        ready_tx(tx).await?;
        let now_ms = db_clock_ms_tx(tx).await?;
        let record = load_workspace_tx(tx, false, now_ms, policy.validate_workspace).await?;
        let access = load_access_tx(tx, &record, &actor, role).await?;
        let area = access.area(scope);
        if !area.can_read || (exporting && !area.can_export) {
            return Err(PgRwError::Forbidden(FORBIDDEN_READ_EXPORT_MESSAGE.into()));
        }
        if scope == WorkspaceScope::Business {
            insert_access_audit_event_tx(tx, &actor, if exporting { "export" } else { "read" }).await?;
        }
        let projected = record.state.as_ref().map(|doc| (policy.project_scope)(doc, scope.as_str()));
        // 비공개 자료의 최초 저장 여부도 운영 응답의 null/빈 객체 차이로 노출하지 않는다.
        let state = match projected {
            Some(ref p) if scope == WorkspaceScope::Operations && record.operations.revision == 0 && p["records"].as_array().is_some_and(Vec::is_empty) => Value::Null,
            Some(p) => p,
            None => Value::Null,
        };
        let meta = record.scope_meta(scope);
        Ok(json!({ "boardId": BOARD_ID, "revision": meta.revision, "updatedAt": meta.updated_at, "state": state, "canEdit": area.can_write, "scope": scope.as_str(), "access": access.to_json() }))
    }))
}

/// `POST /api/admin/workspaces/toonstudio/save` — 권한 검증 → receipt 재전송 → 버전·전이·12MiB 검증 → 감사 저장.
pub fn save_workspace(pool: &PgRwPool, actor_id: &str, input: SaveWorkspaceInput, policy: AdminWorkspacePolicy) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    validate_save_envelope(&input)?;
    let request_digest = canonical_digest(&build_save_digest_payload(&input));
    let actor = actor_id.to_owned();
    let scope = input.scope;
    let scope_str = scope.as_str();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let role = require_actor_tx(tx, &actor).await?;
        ready_tx(tx).await?;
        let now_ms = db_clock_ms_tx(tx).await?;
        if (policy.validate_workspace)(&input.state, now_ms).is_err() {
            return Err(PgRwError::BadRequest(INVALID_WORKSPACE_MESSAGE.into()));
        }
        if canonical_json(&input.state) != canonical_json(&(policy.project_scope)(&input.state, scope_str)) {
            return Err(PgRwError::Forbidden(FORBIDDEN_SCOPE_MESSAGE.into()));
        }
        let record = load_workspace_tx(tx, true, now_ms, policy.validate_workspace).await?;
        let access = load_access_tx(tx, &record, &actor, role).await?;
        // 빈 보관함 소유권만 명시 생성 가능하며 기존 비공개 원문에는 자동 지정하지 않는다.
        let can_claim = scope == WorkspaceScope::Business && input.claim_business_ownership == Some(true)
            && role == StaffRole::Admin && record.business_owner_user_id.is_none() && !(policy.has_private_data)(record.state.as_ref());
        let is_owner = record.business_owner_user_id.as_deref() == Some(actor.as_str());
        if (!access.area(scope).can_write && !can_claim) || (input.claim_business_ownership == Some(true) && !is_owner && !can_claim) {
            return Err(PgRwError::Forbidden(FORBIDDEN_SAVE_MESSAGE.into()));
        }
        let current_scope_rev = record.scope_meta(scope).revision;
        if let Some(prev) = tx.query_opt(SELECT_SAVE_RECEIPT_SQL, &[&BOARD_ID, &actor, &input.mutation_id]).await.map_err(map_pg_error)? {
            let (prev_digest, prev_rev, prev_at, prev_scope, prev_scope_rev): (String, i32, String, String, Option<i32>) = (
                prev.try_get(0).map_err(map_pg_error)?, prev.try_get(1).map_err(map_pg_error)?,
                prev.try_get(2).map_err(map_pg_error)?, prev.try_get(3).map_err(map_pg_error)?,
                prev.try_get(4).map_err(map_pg_error)?,
            );
            if !constant_time_eq(prev_digest.as_bytes(), request_digest.as_bytes()) || prev_scope != scope_str {
                return Err(conflict(current_scope_rev, CONFLICT_MUTATION_MESSAGE));
            }
            let Some(accepted_scope_rev) = prev_scope_rev else { return Err(unavailable()); };
            if prev_rev < 1 || prev_rev > record.revision || accepted_scope_rev < 1 || accepted_scope_rev > current_scope_rev {
                return Err(unavailable());
            }
            return Ok(json!({ "boardId": BOARD_ID, "revision": accepted_scope_rev, "updatedAt": prev_at, "replayed": true, "scope": scope_str }));
        }
        if current_scope_rev != input.expected_revision { return Err(conflict(current_scope_rev, CONFLICT_STALE_MESSAGE)); }
        if record.revision == MAX_REVISION || current_scope_rev == MAX_REVISION { return Err(conflict(current_scope_rev, CONFLICT_LIMIT_MESSAGE)); }
        let projected_before = record.state.as_ref().map(|doc| (policy.project_scope)(doc, scope_str));
        if !(policy.validate_transition)(projected_before.as_ref(), &input.state, now_ms).is_empty() {
            return Err(PgRwError::BadRequest(TRANSITION_INVALID_MESSAGE.into()));
        }
        let merged = (policy.merge_scope)(record.state.as_ref(), &input.state, scope_str)?;
        if (policy.validate_workspace)(&merged, now_ms).is_err() || !(policy.validate_transition)(record.state.as_ref(), &merged, now_ms).is_empty() {
            return Err(PgRwError::BadRequest(MERGED_INVALID_MESSAGE.into()));
        }
        let payload_str = serde_json::to_string(&merged).map_err(|_| unavailable())?;
        let bytes: i32 = tx.query_opt(CHECK_JSONB_BYTES_SQL, &[&payload_str]).await.map_err(map_pg_error)?.ok_or_else(unavailable)?.try_get(0).map_err(map_pg_error)?;
        if bytes < 2 { return Err(unavailable()); }
        if bytes > MAX_WORKSPACE_BYTES_I32 { return Err(PgRwError::BadRequest(TOO_LARGE_MESSAGE.into())); }
        let (next_rev, next_scope_rev) = (record.revision.checked_add(1).ok_or_else(unavailable)?, current_scope_rev.checked_add(1).ok_or_else(unavailable)?);
        let after_digest = canonical_digest(&merged);
        let next_owner: Option<&str> = if can_claim { Some(actor.as_str()) } else { record.business_owner_user_id.as_deref() };
        let update_sql = match scope { WorkspaceScope::Operations => UPDATE_OPERATIONS_WORKSPACE_SQL, WorkspaceScope::Business => UPDATE_BUSINESS_WORKSPACE_SQL };
        let Some(updated) = tx.query_opt(update_sql, &[&next_rev, &payload_str, &after_digest, &actor, &BOARD_ID, &record.revision, &next_scope_rev, &next_owner]).await.map_err(map_pg_error)? else {
            return Err(conflict(current_scope_rev, CONFLICT_STALE_MESSAGE));
        };
        let updated_at: String = updated.try_get(0).map_err(map_pg_error)?;
        let (action, before_digest) = (if record.state.is_none() { "import" } else { "save" }, record.digest.as_deref());
        tx.execute(INSERT_AUDIT_SQL, &[&BOARD_ID, &next_rev, &actor, &action, &before_digest, &after_digest, &updated_at, &scope_str, &next_scope_rev]).await.map_err(map_pg_error)?;
        tx.execute(INSERT_RECEIPT_SQL, &[&BOARD_ID, &actor, &input.mutation_id, &request_digest, &next_rev, &updated_at, &scope_str, &next_scope_rev]).await.map_err(map_pg_error)?;
        if can_claim { insert_access_audit_event_tx(tx, &actor, "claim").await?; }
        Ok(json!({ "boardId": BOARD_ID, "revision": next_scope_rev, "updatedAt": updated_at, "replayed": false, "scope": scope_str }))
    }))
}

/// `GET /api/admin/workspaces/toonstudio/business-access` — 소유자 전용 권한 목록 조회 및 감사 기록.
pub fn list_business_access(pool: &PgRwPool, actor_id: &str, validate_workspace: ValidateWorkspaceFn) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let role = require_actor_tx(tx, &actor).await?;
        ready_tx(tx).await?;
        let now_ms = db_clock_ms_tx(tx).await?;
        let record = load_workspace_tx(tx, false, now_ms, validate_workspace).await?;
        if !load_access_tx(tx, &record, &actor, role).await?.business.can_manage_access {
            return Err(PgRwError::Forbidden(FORBIDDEN_MANAGE_ACCESS_MESSAGE.into()));
        }
        let rows = tx.query(LIST_ACTIVE_GRANTS_SQL, &[&BOARD_ID]).await.map_err(map_pg_error)?;
        let mut grants = Vec::with_capacity(rows.len());
        for row in &rows {
            grants.push(json!({
                "userId": row.try_get::<_, String>(0).map_err(map_pg_error)?,
                "canRead": true,
                "canWrite": row.try_get::<_, bool>(1).map_err(map_pg_error)?,
                "canExport": row.try_get::<_, bool>(2).map_err(map_pg_error)?,
                "updatedAt": row.try_get::<_, String>(3).map_err(map_pg_error)?,
            }));
        }
        insert_access_audit_event_tx(tx, &actor, "access-list").await?;
        Ok(json!({ "ownerUserId": record.business_owner_user_id, "grants": grants }))
    }))
}

/// `POST /api/admin/workspaces/toonstudio/business-access` — 소유자 전용 담당자 권한 부여·회수 및 감사 기록.
pub fn change_business_access(pool: &PgRwPool, actor_id: &str, raw_input: &Value, validate_workspace: ValidateWorkspaceFn) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let input = parse_business_grant_input(raw_input)?;
    let digest = canonical_digest(&json!({ "mutationId": input.mutation_id, "userId": input.user_id, "canRead": input.can_read, "canWrite": input.can_write, "canExport": input.can_export }));
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let role = require_actor_tx(tx, &actor).await?;
        ready_tx(tx).await?;
        let now_ms = db_clock_ms_tx(tx).await?;
        let record = load_workspace_tx(tx, true, now_ms, validate_workspace).await?;
        if !load_access_tx(tx, &record, &actor, role).await?.business.can_manage_access {
            return Err(PgRwError::Forbidden(FORBIDDEN_MANAGE_ACCESS_MESSAGE.into()));
        }
        if record.business_owner_user_id.as_deref() == Some(input.user_id.as_str()) {
            return Err(PgRwError::BadRequest(OWNER_GRANT_FORBIDDEN_MESSAGE.into()));
        }
        if let Some(prev) = tx.query_opt(SELECT_ACCESS_RECEIPT_SQL, &[&BOARD_ID, &actor, &input.mutation_id]).await.map_err(map_pg_error)? {
            let Some(prev_digest) = prev.try_get::<_, Option<String>>(0).map_err(map_pg_error)? else { return Err(unavailable()); };
            let prev_at: String = prev.try_get(1).map_err(map_pg_error)?;
            if !constant_time_eq(prev_digest.as_bytes(), digest.as_bytes()) {
                return Err(PgRwError::Conflict { code: Some("admin_workspace_access_conflict".into()), message: ACCESS_CONFLICT_MESSAGE.into(), details: None });
            }
            return Ok(json!({ "updatedAt": prev_at, "replayed": true }));
        }
        if input.can_read { let _ = require_actor_tx(tx, &input.user_id).await?; }
        let changed = tx.query_opt(UPSERT_BUSINESS_GRANT_SQL, &[&BOARD_ID, &input.user_id, &input.can_write, &input.can_export, &actor, &input.can_read]).await.map_err(map_pg_error)?.ok_or_else(unavailable)?;
        let updated_at: String = changed.try_get(0).map_err(map_pg_error)?;
        let (audit_id, action) = (random_uuid_v4(), if input.can_read { "grant" } else { "revoke" });
        tx.execute(INSERT_ACCESS_AUDIT_GRANT_SQL, &[&audit_id, &BOARD_ID, &actor, &input.user_id, &action, &input.mutation_id, &digest, &input.can_write, &input.can_export, &updated_at]).await.map_err(map_pg_error)?;
        Ok(json!({ "updatedAt": updated_at, "replayed": false }))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 17] = [
        REQUIRE_ACTOR_SQL, READY_SQL, DB_CLOCK_MS_SQL,
        SELECT_WORKSPACE_FOR_SHARE_SQL, SELECT_WORKSPACE_FOR_UPDATE_SQL,
        SELECT_ACTIVE_GRANT_SQL, LIST_ACTIVE_GRANTS_SQL, SELECT_SAVE_RECEIPT_SQL,
        CHECK_JSONB_BYTES_SQL, UPDATE_OPERATIONS_WORKSPACE_SQL, UPDATE_BUSINESS_WORKSPACE_SQL,
        INSERT_AUDIT_SQL, INSERT_RECEIPT_SQL, INSERT_ACCESS_AUDIT_EVENT_SQL,
        SELECT_ACCESS_RECEIPT_SQL, UPSERT_BUSINESS_GRANT_SQL, INSERT_ACCESS_AUDIT_GRANT_SQL,
    ];

    fn has_keyword(sql: &str, keyword: &str) -> bool {
        let (bytes, needle) = (sql.as_bytes(), keyword.as_bytes());
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = sql[offset..].find(keyword) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1])) && (end == bytes.len() || !is_ident(bytes[end])) { return true; }
            offset = end;
        }
        false
    }

    fn split_top_level_commas(input: &str) -> Vec<&str> {
        let (mut depth, mut start, mut out) = (0usize, 0usize, Vec::new());
        for (i, ch) in input.char_indices() {
            match ch {
                '(' => depth += 1,
                ')' => depth = depth.saturating_sub(1),
                ',' if depth == 0 => { out.push(input[start..i].trim()); start = i + 1; }
                _ => {}
            }
        }
        out.push(input[start..].trim());
        out
    }

    fn insert_counts(sql: &str) -> (usize, usize) {
        let open_cols = sql.find('(').unwrap();
        let close_cols = sql[open_cols + 1..].find(')').unwrap() + open_cols + 1;
        let cols = split_top_level_commas(&sql[open_cols + 1..close_cols]).len();
        let val_pos = sql.find("VALUES (").unwrap() + "VALUES (".len();
        let (mut depth, mut end) = (1usize, val_pos);
        for (i, ch) in sql[val_pos..].char_indices() {
            match ch {
                '(' => depth += 1,
                ')' => { depth -= 1; if depth == 0 { end = val_pos + i; break; } }
                _ => {}
            }
        }
        (cols, split_top_level_commas(&sql[val_pos..end]).len())
    }

    #[test]
    fn sql_constants_are_ddl_free_and_match_column_and_placeholder_counts() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for forbidden in ["CREATE", "ALTER", "DROP", "TRUNCATE", "GRANT", "REVOKE", "DELETE"] {
                assert!(!has_keyword(&upper, forbidden), "forbidden {forbidden} in {sql}");
            }
        }
        assert_eq!(insert_counts(INSERT_AUDIT_SQL), (9, 9));
        assert_eq!(insert_counts(INSERT_RECEIPT_SQL), (8, 8));
        assert_eq!(insert_counts(INSERT_ACCESS_AUDIT_EVENT_SQL), (4, 4));
        assert_eq!(insert_counts(UPSERT_BUSINESS_GRANT_SQL), (7, 7));
        assert_eq!(insert_counts(INSERT_ACCESS_AUDIT_GRANT_SQL), (10, 10));
        for upd in [UPDATE_OPERATIONS_WORKSPACE_SQL, UPDATE_BUSINESS_WORKSPACE_SQL] {
            assert!(!upd.contains(" id = $1") && !upd.contains(", id ="));
            for idx in 1..=8 { assert!(upd.contains(&format!("${idx}::")), "missing ${idx} in {upd}"); }
        }
        assert!(UPSERT_BUSINESS_GRANT_SQL.contains("DO UPDATE SET can_write = EXCLUDED.can_write"));
        assert!(!UPSERT_BUSINESS_GRANT_SQL.contains("DO UPDATE SET board_id"));
        assert!(REQUIRE_ACTOR_SQL.contains("FOR SHARE"));
        assert!(SELECT_WORKSPACE_FOR_SHARE_SQL.contains("FOR SHARE"));
        assert!(SELECT_WORKSPACE_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(SELECT_ACTIVE_GRANT_SQL.contains("FOR SHARE"));
    }

    #[test]
    fn canonical_digest_inputs_access_and_decoded_invariants_match_contract() {
        let ok_validator: ValidateWorkspaceFn = |_, _| Ok(());
        assert_eq!(canonical_digest(&json!({"b": 1, "a": 2})), canonical_digest(&json!({"a": 2, "b": 1})));
        assert_eq!(canonical_json(&json!({"\u{E000}": 1, "\u{1F600}": 2})), "{\"😀\":2,\"\u{E000}\":1}");
        assert_eq!(parse_scope(None).unwrap(), WorkspaceScope::Operations);
        assert_eq!(parse_scope(Some("business")).unwrap(), WorkspaceScope::Business);
        assert!(matches!(parse_scope(Some("other")), Err(PgRwError::BadRequest(_))));
        let mid = "550e8400-e29b-41d4-a716-446655440000";
        assert!(parse_business_grant_input(&json!({"mutationId": mid, "userId": "u1", "canRead": true, "canWrite": false, "canExport": true})).is_ok());
        for bad in [
            json!({"mutationId": mid, "userId": "u1", "canRead": false, "canWrite": true, "canExport": false}),
            json!({"mutationId": mid, "userId": "u1", "canRead": false, "canWrite": false, "canExport": true}),
            json!({"mutationId": "bad", "userId": "u1", "canRead": true, "canWrite": false, "canExport": false}),
            json!({"mutationId": mid, "userId": " ", "canRead": true, "canWrite": false, "canExport": false}),
            json!({"mutationId": mid, "userId": "u1", "canRead": true, "canWrite": false, "canExport": false, "x": 1}),
        ] {
            assert!(matches!(parse_business_grant_input(&bad), Err(PgRwError::BadRequest(_))), "{bad}");
        }
        assert!(matches!(validate_actor_id(" "), Err(PgRwError::Forbidden(_))));
        assert!(matches!(validate_actor_id("u\x001"), Err(PgRwError::Forbidden(_))));
        let omitted = SaveWorkspaceInput { expected_revision: 0, mutation_id: mid.into(), scope: WorkspaceScope::Business, claim_business_ownership: None, state: json!({}) };
        let explicit_false = SaveWorkspaceInput { claim_business_ownership: Some(false), ..omitted.clone() };
        assert_ne!(canonical_digest(&build_save_digest_payload(&omitted)), canonical_digest(&build_save_digest_payload(&explicit_false)));
        let bad_claim = SaveWorkspaceInput { scope: WorkspaceScope::Operations, claim_business_ownership: Some(true), ..omitted };
        assert!(matches!(validate_save_envelope(&bad_claim), Err(PgRwError::BadRequest(_))));
        assert!(compute_access(StaffRole::Operator, "u1", Some("owner"), Some((false, true))).business.can_export);
        assert_eq!(compute_access(StaffRole::Admin, "u1", None, None).business, AreaAccess::denied());
        assert!(!compute_access(StaffRole::Operator, "u1", None, None).operations.can_write);
        assert!(compute_access(StaffRole::Admin, "u1", None, None).operations.can_write);
        let empty = validate_decoded_workspace(0, None, None, None, ScopeMeta { revision: 0, updated_at: None }, ScopeMeta { revision: 0, updated_at: None }, None, 1_000, ok_validator).unwrap();
        assert_eq!(empty.revision, 0);
        let doc = json!({"kind": "toonstudio-admin-workspace", "schemaVersion": 1});
        let dig = canonical_digest(&doc);
        assert!(validate_decoded_workspace(1, Some(doc.clone()), Some(dig), Some("2026-08-01T00:00:00.000Z".into()), ScopeMeta { revision: 1, updated_at: Some("2026-08-01T00:00:00.000Z".into()) }, ScopeMeta { revision: 0, updated_at: None }, None, 1_000, ok_validator).is_ok());
        assert!(validate_decoded_workspace(1, Some(doc), Some("0".repeat(64)), Some("2026-08-01T00:00:00.000Z".into()), ScopeMeta { revision: 1, updated_at: Some("2026-08-01T00:00:00.000Z".into()) }, ScopeMeta { revision: 0, updated_at: None }, None, 1_000, ok_validator).is_err());
        assert_eq!(unavailable().to_string(), format!("postgres rw unavailable: {UNAVAILABLE_MESSAGE}"));
        assert!(!UNAVAILABLE_MESSAGE.contains("postgres://") && !UNAVAILABLE_MESSAGE.contains("SQLSTATE"));
    }
}
