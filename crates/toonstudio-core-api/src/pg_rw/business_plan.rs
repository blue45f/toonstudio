#![forbid(unsafe_code)]
//! 관리자 사업계획서 보드 PG 17 직접 R/W 쿼리 (NestJS `BusinessPlanRepository` 패리티).
//!
//! 최소 권한 컬럼 단위 ACL (`0123_admin_business_plan.sql`, `0128_admin_business_plan_access.sql`,
//! `scripts/admin-database-contract.mjs`):
//! - `public.admin_business_plan`: `SELECT`, `INSERT`, `UPDATE (revision, payload, updated_at, owner_user_id)`.
//! - `public.admin_business_plan_grant`: `SELECT`, `INSERT`, `UPDATE (can_write, can_export, granted_by, updated_at, revoked_at)`.
//! - `public.admin_business_plan_{revision,audit,receipt,access_audit}`: `SELECT`, `INSERT` (append-only 불변 트리거).
//! - `read`, `export`, `list_access`도 감사 기록과 `FOR SHARE`를 쓰므로 모든 쿼리는 `PgRwPool::with_rw_tx`에서 실행한다.
//! - 런타임 DDL(`CREATE`/`ALTER`/`DROP`/`TRUNCATE`/`DELETE`) 금지.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{constant_time_eq, random_uuid_v4};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::me_validation::is_valid_uuid;

pub use super::admin_nestjs_quality::canonical_digest;

pub const MAX_ACTOR_UTF16_LEN: usize = 255;
pub const MAX_BOARD_REVISION: i32 = 2_147_483_646;
pub const MAX_BOARD_BYTES: usize = 2 * 1024 * 1024;
const MAX_BOARD_DEPTH: usize = 12;
const MAX_BOARD_NODES: usize = 60_000;
const REQUIRED_ARRAY_KEYS: [&str; 7] = [
    "tasks", "claims", "documents", "mentor", "checks", "approvals", "activity",
];

pub const CODE_STORAGE_UNAVAILABLE: &str = "business_plan_storage_unavailable";
pub const CODE_INVALID_REQUEST: &str = "business_plan_invalid_request";
pub const CODE_INVALID_BOARD: &str = "business_plan_invalid_board";
pub const CODE_MUTATION_REUSED: &str = "business_plan_mutation_reused";
pub const CODE_CONFLICT: &str = "business_plan_conflict";

pub const LOGIN_REQUIRED_MESSAGE: &str = "사업계획서 보드를 이용하려면 관리자 로그인이 필요해요.";
pub const ACCESS_DENIED_MESSAGE: &str = "사업계획서 자료의 명시적 접근 권한을 확인할 수 없어요.";
pub const INVALID_CLAIM_MESSAGE: &str = "빈 보드 소유권 요청의 요청 ID를 확인해주세요.";
pub const INVALID_ACCESS_MESSAGE: &str = "명시적으로 지정할 계정과 읽기·수정·내보내기 권한을 확인해주세요.";
pub const INVALID_REQUEST_MESSAGE: &str = "사업계획서 저장 요청의 버전과 요청 ID를 확인해주세요.";
pub const INVALID_BOARD_MESSAGE: &str = "사업계획서 형식·근거·날짜와 2MiB 한도를 확인해주세요.";
pub const ACCESS_MUTATION_REUSED_MESSAGE: &str = "같은 접근 권한 요청 ID의 내용이 달라요. 새 요청 ID로 확인해주세요.";
pub const MUTATION_REUSED_MESSAGE: &str = "같은 저장 요청 ID의 내용이 달라요. 최신 보드를 확인한 뒤 새 요청으로 저장해주세요.";
pub const CONFLICT_MESSAGE: &str = "다른 관리자가 보드를 변경했어요. 작업을 보관하고 최신 버전을 다시 확인해주세요.";
pub const STORAGE_UNAVAILABLE_MESSAGE: &str = "사업계획서 저장소를 사용할 수 없어요. 잠시 후 다시 시도해주세요.";
pub const STORAGE_UNAVAILABLE_ERROR: &str =
    "business_plan_storage_unavailable: 사업계획서 저장소를 사용할 수 없어요. 잠시 후 다시 시도해주세요.";

const LOCAL_TIMEOUTS_SQL: &str = "SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = 4500;";
const REQUIRE_ACTOR_SQL: &str = r#"SELECT role::text FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const SELECT_ACTOR_ROLE_SQL: &str = r#"SELECT role::text FROM "user" WHERE id = $1::text AND status = 'active'"#;
const SELECT_BOARD_OWNER_SQL: &str = r#"SELECT owner_user_id::text FROM public.admin_business_plan WHERE id = 1"#;
const SELECT_GRANT_FOR_CHECK_SQL: &str = "SELECT user_id::text, can_write::bool FROM public.admin_business_plan_grant WHERE user_id = $1::text AND revoked_at IS NULL";
const LOAD_BOARD_FOR_SHARE_SQL: &str = r#"SELECT revision::int4, payload, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), owner_user_id::text FROM public.admin_business_plan WHERE id = 1 FOR SHARE"#;
const LOAD_BOARD_FOR_UPDATE_SQL: &str = r#"SELECT revision::int4, payload, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), owner_user_id::text FROM public.admin_business_plan WHERE id = 1 FOR UPDATE"#;
const SELECT_GRANT_FOR_SHARE_SQL: &str = "SELECT user_id::text, can_write::bool, can_export::bool FROM public.admin_business_plan_grant WHERE user_id = $1::text AND revoked_at IS NULL FOR SHARE";
const SELECT_CLAIM_HISTORY_EXISTS_SQL: &str = "SELECT EXISTS(SELECT 1 FROM public.admin_business_plan_revision UNION ALL SELECT accepted_revision FROM public.admin_business_plan_receipt UNION ALL SELECT revision FROM public.admin_business_plan_audit)";
const INSERT_ACCESS_AUDIT_SQL: &str = r#"INSERT INTO public.admin_business_plan_access_audit (id, actor_user_id, action, subject_user_id, mutation_id, request_digest, can_write, can_export) VALUES ($1::text::uuid, $2::text, $3::text, $4::text, $5::text::uuid, $6::text, $7::bool, $8::bool) RETURNING to_char((occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_ACCESS_RECEIPT_SQL: &str = r#"SELECT request_digest::text, to_char((occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_business_plan_access_audit WHERE actor_user_id = $1::text AND mutation_id = $2::text::uuid"#;
const SEED_BOARD_ROW_SQL: &str = "INSERT INTO public.admin_business_plan (id, revision) VALUES (1, 0) ON CONFLICT (id) DO NOTHING";
const CLAIM_BOARD_OWNER_SQL: &str = "UPDATE public.admin_business_plan SET owner_user_id = $1::text WHERE id = 1";
const LIST_ACTIVE_GRANTS_SQL: &str = r#"SELECT user_id::text, can_write::bool, can_export::bool, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_business_plan_grant WHERE revoked_at IS NULL ORDER BY user_id"#;
const UPSERT_GRANT_SQL: &str = "INSERT INTO public.admin_business_plan_grant (user_id, can_write, can_export, granted_by, updated_at, revoked_at) VALUES ($1::text, $2::bool, $3::bool, $4::text, $5::text::timestamptz, CASE WHEN $6::bool THEN NULL ELSE $5::text::timestamptz END) ON CONFLICT (user_id) DO UPDATE SET can_write = EXCLUDED.can_write, can_export = EXCLUDED.can_export, granted_by = EXCLUDED.granted_by, updated_at = EXCLUDED.updated_at, revoked_at = EXCLUDED.revoked_at";
const SELECT_SAVE_RECEIPT_SQL: &str = "SELECT request_digest::text, accepted_revision::int4 FROM public.admin_business_plan_receipt WHERE actor_user_id = $1::text AND mutation_id = $2::text::uuid";
const SELECT_REVISION_SNAPSHOT_SQL: &str = r#"SELECT revision::int4, payload, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_business_plan_revision WHERE revision = $1::int4"#;
const SAVE_BOARD_ROW_SQL: &str = r#"UPDATE public.admin_business_plan SET revision = $1::int4, payload = $2::jsonb, updated_at = clock_timestamp() WHERE id = 1 RETURNING revision::int4, payload, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_REVISION_SQL: &str = "INSERT INTO public.admin_business_plan_revision (revision, payload, created_at) VALUES ($1::int4, $2::jsonb, $3::text::timestamptz)";
const INSERT_BOARD_AUDIT_SQL: &str = "INSERT INTO public.admin_business_plan_audit (revision, actor_user_id, before_digest, after_digest, occurred_at) VALUES ($1::int4, $2::text, $3::text, $4::text, $5::text::timestamptz)";
const INSERT_SAVE_RECEIPT_SQL: &str = "INSERT INTO public.admin_business_plan_receipt (actor_user_id, mutation_id, request_digest, accepted_revision, created_at) VALUES ($1::text, $2::text::uuid, $3::text, $4::int4, $5::text::timestamptz)";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ActorRole {
    Admin,
    Operator,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BusinessPlanAccess {
    pub can_read: bool,
    pub can_write: bool,
    pub can_export: bool,
    pub can_manage_access: bool,
    pub can_claim_ownership: bool,
}

impl BusinessPlanAccess {
    pub const fn none() -> Self {
        Self { can_read: false, can_write: false, can_export: false, can_manage_access: false, can_claim_ownership: false }
    }
    pub const fn owner() -> Self {
        Self { can_read: true, can_write: true, can_export: true, can_manage_access: true, can_claim_ownership: false }
    }
    pub const fn claimable() -> Self {
        Self { can_read: false, can_write: false, can_export: false, can_manage_access: false, can_claim_ownership: true }
    }
    pub fn to_json(self) -> Value {
        json!({ "canRead": self.can_read, "canWrite": self.can_write, "canExport": self.can_export, "canManageAccess": self.can_manage_access, "canClaimOwnership": self.can_claim_ownership })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BusinessPlanAccessChangeInput {
    pub mutation_id: String,
    pub user_id: String,
    pub can_read: bool,
    pub can_write: bool,
    pub can_export: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BusinessPlanSaveInput {
    pub expected_revision: i32,
    pub mutation_id: String,
    pub board: Value,
}

#[derive(Debug, Clone)]
struct BoardRow {
    revision: i32,
    payload: Option<Value>,
    updated_at: Option<String>,
    owner_user_id: Option<String>,
}

impl BoardRow {
    fn is_empty_state(&self) -> bool {
        self.revision == 0 && self.payload.is_none() && self.updated_at.is_none()
    }
}

struct DecodedBoard {
    board: Option<Value>,
    revision: i32,
    updated_at: Option<String>,
}

struct AccessAuditMeta<'a> {
    mutation_id: &'a str,
    digest: &'a str,
    subject: Option<&'a str>,
    can_write: Option<bool>,
    can_export: Option<bool>,
}

fn unavailable() -> PgRwError { PgRwError::Unavailable(STORAGE_UNAVAILABLE_ERROR.into()) }
fn redact_unavailable_message(raw: &str) -> String {
    let _redacted = redact_pg_error_text(raw, "");
    STORAGE_UNAVAILABLE_ERROR.to_owned()
}
fn unavailable_pg(err: tokio_postgres::Error) -> PgRwError { PgRwError::Unavailable(redact_unavailable_message(&err.to_string())) }
fn map_tx_error(err: PgRwError) -> PgRwError {
    match err {
        PgRwError::Unavailable(raw) => PgRwError::Unavailable(redact_unavailable_message(&raw)),
        other => other,
    }
}
fn denied() -> PgRwError { PgRwError::Forbidden(ACCESS_DENIED_MESSAGE.into()) }
fn conflict(code: Option<&str>, message: &str, current_revision: Option<i32>) -> PgRwError {
    PgRwError::Conflict {
        code: code.map(str::to_owned),
        message: message.into(),
        details: current_revision.map(|rev| json!({ "currentRevision": rev })),
    }
}

fn is_valid_user_id(value: &str) -> bool {
    !value.is_empty() && value.trim() == value && value.encode_utf16().count() <= MAX_ACTOR_UTF16_LEN
        && value.chars().all(|ch| (ch as u32) >= 32 && (ch as u32) != 127)
}
fn validate_actor_id(actor_id: &str) -> Result<(), PgRwError> {
    if !is_valid_user_id(actor_id) { return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MESSAGE.into())); }
    Ok(())
}
fn validate_uuid(raw: &str, message: &str) -> Result<String, PgRwError> {
    let bytes = raw.as_bytes();
    let ok = is_valid_uuid(raw)
        && ((matches!(bytes[14], b'1'..=b'8') && b"89aAbB".contains(&bytes[19]))
            || raw == "00000000-0000-0000-0000-000000000000"
            || raw.eq_ignore_ascii_case("ffffffff-ffff-ffff-ffff-ffffffffffff"));
    if !ok { return Err(PgRwError::BadRequest(message.into())); }
    Ok(raw.to_ascii_lowercase())
}
fn is_valid_utc_iso_ms(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 24 && b[4] == b'-' && b[7] == b'-' && b[10] == b'T'
        && b[13] == b':' && b[16] == b':' && b[19] == b'.' && b[23] == b'Z'
        && [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18, 20, 21, 22].into_iter().all(|i| b[i].is_ascii_digit())
}

fn validate_board_envelope(board: &Value) -> bool {
    let Some(obj) = board.as_object() else { return false; };
    if obj.get("schemaVersion").and_then(Value::as_i64) != Some(1)
        || !obj.get("project").is_some_and(Value::is_object)
        || !REQUIRED_ARRAY_KEYS.iter().all(|key| obj.get(*key).is_some_and(Value::is_array))
    {
        return false;
    }
    let Some(approvals) = obj.get("approvals").and_then(Value::as_array) else { return false; };
    if approvals.len() != 4 || !approvals.iter().all(|item| item.get("status").and_then(Value::as_str) == Some("승인 대기")) {
        return false;
    }
    let (mut stack, mut nodes) = (vec![(board, 0_usize)], 0_usize);
    while let Some((node, depth)) = stack.pop() {
        nodes += 1;
        if depth > MAX_BOARD_DEPTH || nodes > MAX_BOARD_NODES { return false; }
        match node {
            Value::String(s) if s.contains('\0') => return false,
            Value::Array(items) => stack.extend(items.iter().map(|child| (child, depth + 1))),
            Value::Object(map) => {
                for (key, child) in map {
                    if key.contains('\0') || matches!(key.as_str(), "__proto__" | "constructor" | "prototype") { return false; }
                    stack.push((child, depth + 1));
                }
            }
            _ => {}
        }
    }
    serde_json::to_vec(board).map(|bytes| bytes.len() <= MAX_BOARD_BYTES).unwrap_or(false)
}

fn validate_access_change_input(input: &BusinessPlanAccessChangeInput) -> Result<String, PgRwError> {
    let mutation_id = validate_uuid(&input.mutation_id, INVALID_ACCESS_MESSAGE)?;
    if !is_valid_user_id(&input.user_id) || (!input.can_read && (input.can_write || input.can_export)) {
        return Err(PgRwError::BadRequest(INVALID_ACCESS_MESSAGE.into()));
    }
    Ok(mutation_id)
}
fn validate_save_input(input: &BusinessPlanSaveInput) -> Result<String, PgRwError> {
    let invalid_req = || format!("{CODE_INVALID_REQUEST}: {INVALID_REQUEST_MESSAGE}");
    if !(0..=MAX_BOARD_REVISION).contains(&input.expected_revision) { return Err(PgRwError::BadRequest(invalid_req())); }
    let mutation_id = validate_uuid(&input.mutation_id, &invalid_req())?;
    if !validate_board_envelope(&input.board) {
        return Err(PgRwError::BadRequest(format!("{CODE_INVALID_BOARD}: {INVALID_BOARD_MESSAGE}")));
    }
    Ok(mutation_id)
}

fn parse_actor_role(raw: Option<&str>) -> Option<ActorRole> {
    match raw { Some("admin") => Some(ActorRole::Admin), Some("operator") => Some(ActorRole::Operator), _ => None }
}
fn compute_access(
    actor_user_id: &str,
    role: ActorRole,
    owner_user_id: Option<&str>,
    is_empty_board: bool,
    has_prior_history: bool,
    grant: Option<(bool, bool)>,
) -> BusinessPlanAccess {
    if owner_user_id == Some(actor_user_id) && role == ActorRole::Admin { return BusinessPlanAccess::owner(); }
    if owner_user_id.is_some() {
        return grant.map_or_else(BusinessPlanAccess::none, |(can_write, can_export)| BusinessPlanAccess {
            can_read: true, can_write, can_export, can_manage_access: false, can_claim_ownership: false,
        });
    }
    if role == ActorRole::Admin && is_empty_board && !has_prior_history { return BusinessPlanAccess::claimable(); }
    BusinessPlanAccess::none()
}

fn decode_board_row(row: &Row, include_owner: bool) -> Result<BoardRow, PgRwError> {
    Ok(BoardRow {
        revision: row.try_get(0).map_err(unavailable_pg)?,
        payload: row.try_get(1).map_err(unavailable_pg)?,
        updated_at: row.try_get(2).map_err(unavailable_pg)?,
        owner_user_id: if include_owner { row.try_get(3).map_err(unavailable_pg)? } else { None },
    })
}
fn decode_board_state(row: Option<&BoardRow>) -> Result<DecodedBoard, PgRwError> {
    let Some(row) = row else { return Ok(DecodedBoard { board: None, revision: 0, updated_at: None }); };
    if row.is_empty_state() { return Ok(DecodedBoard { board: None, revision: 0, updated_at: None }); }
    let (Some(payload), Some(updated_at)) = (row.payload.as_ref(), row.updated_at.as_deref()) else { return Err(unavailable()); };
    if row.revision < 1 || !is_valid_utc_iso_ms(updated_at) || !validate_board_envelope(payload) { return Err(unavailable()); }
    Ok(DecodedBoard { board: Some(payload.clone()), revision: row.revision, updated_at: Some(updated_at.to_owned()) })
}
fn encode_board_record(row: Option<&BoardRow>, access: BusinessPlanAccess) -> Result<Value, PgRwError> {
    let decoded = decode_board_state(row)?;
    Ok(json!({ "board": decoded.board, "revision": decoded.revision, "updatedAt": decoded.updated_at, "access": access.to_json() }))
}

async fn setup_tx(tx: &deadpool_postgres::Transaction<'_>) -> Result<(), PgRwError> {
    tx.batch_execute(LOCAL_TIMEOUTS_SQL).await.map_err(unavailable_pg)
}
async fn require_actor_tx(tx: &deadpool_postgres::Transaction<'_>, actor_user_id: &str) -> Result<ActorRole, PgRwError> {
    let row = tx.query_opt(REQUIRE_ACTOR_SQL, &[&actor_user_id]).await.map_err(unavailable_pg)?.ok_or_else(denied)?;
    let role: Option<String> = row.try_get(0).map_err(unavailable_pg)?;
    parse_actor_role(role.as_deref()).ok_or_else(denied)
}
async fn load_board_tx(tx: &deadpool_postgres::Transaction<'_>, for_update: bool) -> Result<Option<BoardRow>, PgRwError> {
    let sql = if for_update { LOAD_BOARD_FOR_UPDATE_SQL } else { LOAD_BOARD_FOR_SHARE_SQL };
    let Some(row) = tx.query_opt(sql, &[]).await.map_err(unavailable_pg)? else { return Ok(None); };
    decode_board_row(&row, true).map(Some)
}

async fn resolve_access_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_user_id: &str,
    role: ActorRole,
    row: Option<&BoardRow>,
) -> Result<BusinessPlanAccess, PgRwError> {
    let owner_user_id = row.and_then(|item| item.owner_user_id.as_deref());
    if owner_user_id == Some(actor_user_id) && role == ActorRole::Admin { return Ok(BusinessPlanAccess::owner()); }
    if owner_user_id.is_some() {
        let grant_row = tx.query_opt(SELECT_GRANT_FOR_SHARE_SQL, &[&actor_user_id]).await.map_err(unavailable_pg)?;
        let grant = match grant_row {
            Some(found) => {
                let grantee: String = found.try_get(0).map_err(unavailable_pg)?;
                if grantee != actor_user_id { return Err(unavailable()); }
                Some((found.try_get(1).map_err(unavailable_pg)?, found.try_get(2).map_err(unavailable_pg)?))
            }
            None => None,
        };
        return Ok(compute_access(actor_user_id, role, owner_user_id, false, false, grant));
    }
    if role == ActorRole::Admin && row.is_none_or(BoardRow::is_empty_state) {
        let history_row = tx.query_opt(SELECT_CLAIM_HISTORY_EXISTS_SQL, &[]).await.map_err(unavailable_pg)?.ok_or_else(unavailable)?;
        let has_prior_history: bool = history_row.try_get(0).map_err(unavailable_pg)?;
        return Ok(compute_access(actor_user_id, role, None, true, has_prior_history, None));
    }
    Ok(BusinessPlanAccess::none())
}

async fn audit_access_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_user_id: &str,
    action: &str,
    meta: Option<AccessAuditMeta<'_>>,
) -> Result<String, PgRwError> {
    let audit_id = random_uuid_v4();
    let (subject, mutation_id, digest) = (meta.as_ref().and_then(|m| m.subject), meta.as_ref().map(|m| m.mutation_id), meta.as_ref().map(|m| m.digest));
    let (can_write, can_export) = (meta.as_ref().and_then(|m| m.can_write), meta.as_ref().and_then(|m| m.can_export));
    let row = tx
        .query_opt(INSERT_ACCESS_AUDIT_SQL, &[&audit_id, &actor_user_id, &action, &subject, &mutation_id, &digest, &can_write, &can_export])
        .await.map_err(unavailable_pg)?.ok_or_else(unavailable)?;
    let occurred_at: Option<String> = row.try_get(0).map_err(unavailable_pg)?;
    occurred_at.filter(|ts| is_valid_utc_iso_ms(ts)).ok_or_else(unavailable)
}

async fn check_access_receipt_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_user_id: &str,
    mutation_id: &str,
    request_digest: &str,
) -> Result<Option<Value>, PgRwError> {
    let Some(row) = tx.query_opt(SELECT_ACCESS_RECEIPT_SQL, &[&actor_user_id, &mutation_id]).await.map_err(unavailable_pg)? else { return Ok(None); };
    let saved_digest: Option<String> = row.try_get(0).map_err(unavailable_pg)?;
    let occurred_at: Option<String> = row.try_get(1).map_err(unavailable_pg)?;
    let saved_digest = saved_digest.ok_or_else(unavailable)?;
    if !constant_time_eq(saved_digest.as_bytes(), request_digest.as_bytes()) {
        return Err(conflict(None, ACCESS_MUTATION_REUSED_MESSAGE, None));
    }
    let updated_at = occurred_at.filter(|ts| is_valid_utc_iso_ms(ts)).ok_or_else(unavailable)?;
    Ok(Some(json!({ "updatedAt": updated_at, "replayed": true })))
}

/// 본문 파싱·정규화 전에 호출자 역할과(쓰기 시) 편집 권한을 `FOR SHARE` 없는 풀러 안전 조회로 선검증한다.
/// 실제 읽기·쓰기 트랜잭션은 `require_actor_tx`와 행 잠금으로 재검증해 TOCTOU를 막는다.
pub fn assert_actor_allowed(pool: &PgRwPool, actor_user_id: &str, write: bool) -> Result<(), PgRwError> {
    validate_actor_id(actor_user_id)?;
    let actor = actor_user_id.to_owned();
    pool.with_query_client(move |client| Box::pin(async move {
        let row = client.query_opt(SELECT_ACTOR_ROLE_SQL, &[&actor]).await.map_err(unavailable_pg)?.ok_or_else(denied)?;
        let role: Option<String> = row.try_get(0).map_err(unavailable_pg)?;
        let role = parse_actor_role(role.as_deref()).ok_or_else(denied)?;
        if !write {
            return Ok(());
        }
        let owner_row = client.query_opt(SELECT_BOARD_OWNER_SQL, &[]).await.map_err(unavailable_pg)?.ok_or_else(denied)?;
        let owner_user_id: Option<String> = owner_row.try_get(0).map_err(unavailable_pg)?;
        let Some(owner_user_id) = owner_user_id else {
            return Err(denied());
        };
        if owner_user_id == actor && role == ActorRole::Admin {
            return Ok(());
        }
        let grant_row = client.query_opt(SELECT_GRANT_FOR_CHECK_SQL, &[&actor]).await.map_err(unavailable_pg)?.ok_or_else(denied)?;
        let grantee: String = grant_row.try_get(0).map_err(unavailable_pg)?;
        let can_write: bool = grant_row.try_get(1).map_err(unavailable_pg)?;
        if grantee != actor {
            return Err(unavailable());
        }
        if !can_write {
            return Err(denied());
        }
        Ok(())
    })).map_err(map_tx_error)
}

fn read_board_inner(pool: &PgRwPool, actor_id: &str, export_requested: bool) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        setup_tx(tx).await?;
        let role = require_actor_tx(tx, &actor).await?;
        let row = load_board_tx(tx, false).await?;
        let access = resolve_access_tx(tx, &actor, role, row.as_ref()).await?;
        let allowed = if export_requested { access.can_export } else { access.can_read || access.can_claim_ownership };
        if !allowed { return Err(denied()); }
        if access.can_read {
            audit_access_tx(tx, &actor, if export_requested { "export" } else { "read" }, None).await?;
        }
        encode_board_record(row.as_ref(), access)
    })).map_err(map_tx_error)
}

/// 명시적 읽기 권한(또는 미귀속 빈 보드의 최초 소유권 요청 자격)을 검증하고 접근 감사를 남긴다.
pub fn read_board(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    read_board_inner(pool, actor_id, false)
}

/// 명시적 내보내기 권한(`canExport`)을 검증하고 `export` 접근 감사를 기록한 뒤 보드를 반환한다.
pub fn export_board(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    read_board_inner(pool, actor_id, true)
}

/// 보드 소유자(활성 `admin`)에게 활성 위임 목록을 반환하고 `access-list` 접근 감사를 남긴다.
pub fn list_access(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        setup_tx(tx).await?;
        let role = require_actor_tx(tx, &actor).await?;
        let row = load_board_tx(tx, false).await?;
        let access = resolve_access_tx(tx, &actor, role, row.as_ref()).await?;
        let Some(owner_user_id) = row.and_then(|item| item.owner_user_id) else { return Err(denied()); };
        if !access.can_manage_access { return Err(denied()); }
        let rows = tx.query(LIST_ACTIVE_GRANTS_SQL, &[]).await.map_err(unavailable_pg)?;
        let mut grants = Vec::with_capacity(rows.len());
        for grant_row in &rows {
            let user_id: String = grant_row.try_get(0).map_err(unavailable_pg)?;
            let can_write: bool = grant_row.try_get(1).map_err(unavailable_pg)?;
            let can_export: bool = grant_row.try_get(2).map_err(unavailable_pg)?;
            let updated_at: String = grant_row.try_get(3).map_err(unavailable_pg)?;
            if !is_valid_utc_iso_ms(&updated_at) { return Err(unavailable()); }
            grants.push(json!({ "userId": user_id, "canRead": true, "canWrite": can_write, "canExport": can_export, "updatedAt": updated_at }));
        }
        audit_access_tx(tx, &actor, "access-list", None).await?;
        Ok(json!({ "ownerUserId": owner_user_id, "grants": grants }))
    })).map_err(map_tx_error)
}

/// 이력이 없는 빈 보드(`rev=0`, `payload IS NULL`, `updated_at IS NULL`, `_revision`/`_receipt`/`_audit` 공백)의 최초 소유권을 활성 관리자에게 귀속한다.
pub fn claim_ownership(pool: &PgRwPool, actor_id: &str, mutation_id: &str) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let mutation_id = validate_uuid(mutation_id, INVALID_CLAIM_MESSAGE)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        setup_tx(tx).await?;
        let role = require_actor_tx(tx, &actor).await?;
        if role != ActorRole::Admin { return Err(denied()); }
        tx.execute(SEED_BOARD_ROW_SQL, &[]).await.map_err(unavailable_pg)?;
        let row = load_board_tx(tx, true).await?.ok_or_else(unavailable)?;
        let access = resolve_access_tx(tx, &actor, role, Some(&row)).await?;
        if !access.can_claim_ownership && !access.can_manage_access { return Err(denied()); }
        let digest = canonical_digest(&json!({ "action": "claim", "mutationId": &mutation_id }));
        if check_access_receipt_tx(tx, &actor, &mutation_id, &digest).await?.is_some() {
            audit_access_tx(tx, &actor, "read", None).await?;
            return encode_board_record(Some(&row), access);
        }
        if !access.can_claim_ownership { return Err(denied()); }
        if tx.execute(CLAIM_BOARD_OWNER_SQL, &[&actor]).await.map_err(unavailable_pg)? != 1 { return Err(unavailable()); }
        let meta = AccessAuditMeta { mutation_id: &mutation_id, digest: &digest, subject: None, can_write: None, can_export: None };
        audit_access_tx(tx, &actor, "claim", Some(meta)).await?;
        encode_board_record(Some(&row), BusinessPlanAccess::owner())
    })).map_err(map_tx_error)
}

/// 보드 소유자가 다른 활성 관리자·운영자에게 읽기·수정·내보내기 권한을 부여하거나 철회한다.
pub fn set_access(pool: &PgRwPool, actor_id: &str, input: BusinessPlanAccessChangeInput) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let mutation_id = validate_access_change_input(&input)?;
    let (actor, subject) = (actor_id.to_owned(), input.user_id);
    let (can_read, can_write, can_export) = (input.can_read, input.can_write, input.can_export);
    pool.with_rw_tx(move |tx| Box::pin(async move {
        setup_tx(tx).await?;
        let role = require_actor_tx(tx, &actor).await?;
        let row = load_board_tx(tx, true).await?;
        let access = resolve_access_tx(tx, &actor, role, row.as_ref()).await?;
        let owner_id = row.as_ref().and_then(|item| item.owner_user_id.as_deref());
        if !access.can_manage_access || owner_id == Some(subject.as_str()) { return Err(denied()); }
        // NestJS `changeAccess`와 동일하게 철회 시에도 영수증 digest의 `action`은 `"grant"`로 고정한다.
        let digest = canonical_digest(&json!({ "action": "grant", "mutationId": &mutation_id, "userId": &subject, "canRead": can_read, "canWrite": can_write, "canExport": can_export }));
        if let Some(replayed) = check_access_receipt_tx(tx, &actor, &mutation_id, &digest).await? { return Ok(replayed); }
        if can_read { require_actor_tx(tx, &subject).await?; }
        let meta = AccessAuditMeta { mutation_id: &mutation_id, digest: &digest, subject: Some(&subject), can_write: Some(can_write), can_export: Some(can_export) };
        let updated_at = audit_access_tx(tx, &actor, if can_read { "grant" } else { "revoke" }, Some(meta)).await?;
        tx.execute(UPSERT_GRANT_SQL, &[&subject, &can_write, &can_export, &actor, &updated_at, &can_read]).await.map_err(unavailable_pg)?;
        Ok(json!({ "updatedAt": updated_at, "replayed": false }))
    })).map_err(map_tx_error)
}

/// 낙관적 잠금·멱등 영수증·DB `clock_timestamp()`·append-only 스냅샷/감사 기록을 단일 트랜잭션으로 저장한다.
pub fn save_board(pool: &PgRwPool, actor_id: &str, input: BusinessPlanSaveInput) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let mutation_id = validate_save_input(&input)?;
    let (actor, expected_revision, board) = (actor_id.to_owned(), input.expected_revision, input.board);
    pool.with_rw_tx(move |tx| Box::pin(async move {
        setup_tx(tx).await?;
        let role = require_actor_tx(tx, &actor).await?;
        let current_row = load_board_tx(tx, true).await?;
        let access = resolve_access_tx(tx, &actor, role, current_row.as_ref()).await?;
        let Some(current_row) = current_row else { return Err(denied()); };
        if !access.can_write { return Err(denied()); }
        let digest = canonical_digest(&json!({ "expectedRevision": expected_revision, "mutationId": &mutation_id, "board": &board }));
        if let Some(prev) = tx.query_opt(SELECT_SAVE_RECEIPT_SQL, &[&actor, &mutation_id]).await.map_err(unavailable_pg)? {
            let prev_digest: String = prev.try_get(0).map_err(unavailable_pg)?;
            let accepted_revision: i32 = prev.try_get(1).map_err(unavailable_pg)?;
            if !constant_time_eq(prev_digest.as_bytes(), digest.as_bytes()) {
                return Err(conflict(Some(CODE_MUTATION_REUSED), MUTATION_REUSED_MESSAGE, Some(current_row.revision)));
            }
            let snap_row = tx.query_opt(SELECT_REVISION_SNAPSHOT_SQL, &[&accepted_revision]).await.map_err(unavailable_pg)?.ok_or_else(unavailable)?;
            let snapshot = decode_board_row(&snap_row, false)?;
            if snapshot.revision < 1 { return Err(unavailable()); }
            audit_access_tx(tx, &actor, "read", None).await?;
            return encode_board_record(Some(&snapshot), access);
        }
        let current = decode_board_state(Some(&current_row))?;
        if current.revision != expected_revision {
            return Err(conflict(Some(CODE_CONFLICT), CONFLICT_MESSAGE, Some(current.revision)));
        }
        let next_revision = current.revision.checked_add(1).ok_or_else(unavailable)?;
        let saved_pg_row = tx.query_opt(SAVE_BOARD_ROW_SQL, &[&next_revision, &board]).await.map_err(unavailable_pg)?.ok_or_else(unavailable)?;
        let saved_row = decode_board_row(&saved_pg_row, false)?;
        let saved = decode_board_state(Some(&saved_row))?;
        let (Some(result_board), Some(saved_at)) = (saved.board, saved.updated_at) else { return Err(unavailable()); };
        if saved.revision != next_revision { return Err(unavailable()); }
        let before_digest = canonical_digest(current.board.as_ref().unwrap_or(&Value::Null));
        let after_digest = canonical_digest(&result_board);
        tx.execute(INSERT_REVISION_SQL, &[&next_revision, &result_board, &saved_at]).await.map_err(unavailable_pg)?;
        tx.execute(INSERT_BOARD_AUDIT_SQL, &[&next_revision, &actor, &before_digest, &after_digest, &saved_at]).await.map_err(unavailable_pg)?;
        tx.execute(INSERT_SAVE_RECEIPT_SQL, &[&actor, &mutation_id, &digest, &next_revision, &saved_at]).await.map_err(unavailable_pg)?;
        Ok(json!({ "board": result_board, "revision": next_revision, "updatedAt": saved_at, "access": access.to_json() }))
    })).map_err(map_tx_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 21] = [
        LOCAL_TIMEOUTS_SQL, REQUIRE_ACTOR_SQL, SELECT_ACTOR_ROLE_SQL, SELECT_BOARD_OWNER_SQL,
        SELECT_GRANT_FOR_CHECK_SQL, LOAD_BOARD_FOR_SHARE_SQL, LOAD_BOARD_FOR_UPDATE_SQL,
        SELECT_GRANT_FOR_SHARE_SQL, SELECT_CLAIM_HISTORY_EXISTS_SQL, INSERT_ACCESS_AUDIT_SQL,
        SELECT_ACCESS_RECEIPT_SQL, SEED_BOARD_ROW_SQL, CLAIM_BOARD_OWNER_SQL,
        LIST_ACTIVE_GRANTS_SQL, UPSERT_GRANT_SQL, SELECT_SAVE_RECEIPT_SQL,
        SELECT_REVISION_SNAPSHOT_SQL, SAVE_BOARD_ROW_SQL, INSERT_REVISION_SQL,
        INSERT_BOARD_AUDIT_SQL, INSERT_SAVE_RECEIPT_SQL,
    ];

    fn contains_sql_keyword(sql: &str, keyword: &str) -> bool {
        let (upper, needle) = (sql.to_ascii_uppercase(), keyword.to_ascii_uppercase());
        let bytes = upper.as_bytes();
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = upper[offset..].find(&needle) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1])) && (end == bytes.len() || !is_ident(bytes[end])) { return true; }
            offset = end;
        }
        false
    }

    fn update_set_columns(sql: &str) -> Vec<&str> {
        let (_, after_set) = sql.split_once("SET ").expect("SET clause");
        let assignments = after_set.split_once(" WHERE ").map_or(after_set, |(left, _)| left);
        assignments.split(',').map(|item| item.split('=').next().expect("lhs").trim()).collect()
    }

    fn sample_board() -> Value {
        let approvals: Vec<Value> = ["코드 수정", "외부 제출", "계정 설정 변경", "외부 배포"]
            .into_iter().enumerate()
            .map(|(idx, kind)| json!({ "id": format!("a{idx}"), "type": kind, "status": "승인 대기" }))
            .collect();
        json!({ "schemaVersion": 1, "project": { "title": "사업계획" }, "tasks": [], "claims": [], "documents": [], "mentor": [], "checks": [], "approvals": approvals, "activity": [] })
    }

    #[test]
    fn sql_enforces_zero_ddl_and_strict_column_acl() {
        for sql in ALL_SQL {
            for kw in ["DELETE", "TRUNCATE", "CREATE", "ALTER", "DROP", "GRANT", "REVOKE", "POLICY"] {
                assert!(!contains_sql_keyword(sql, kw), "forbidden {kw} in {sql}");
            }
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("READ ONLY"), "READ ONLY in {sql}");
            let without_for_update = upper.replace("FOR UPDATE", "");
            let allowed_update = matches!(sql, CLAIM_BOARD_OWNER_SQL | UPSERT_GRANT_SQL | SAVE_BOARD_ROW_SQL);
            assert_eq!(contains_sql_keyword(&without_for_update, "UPDATE"), allowed_update, "UPDATE check: {sql}");
        }
        assert!(LOCAL_TIMEOUTS_SQL.contains("SET LOCAL lock_timeout = '5s'"));
        assert!(REQUIRE_ACTOR_SQL.contains("status = 'active' FOR SHARE"));
        for sql in [SELECT_ACTOR_ROLE_SQL, SELECT_BOARD_OWNER_SQL, SELECT_GRANT_FOR_CHECK_SQL] {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("FOR SHARE") && !upper.contains("FOR UPDATE"), "precheck must not lock: {sql}");
        }
        assert!(SELECT_CLAIM_HISTORY_EXISTS_SQL.contains("admin_business_plan_revision"));
        assert!(SELECT_CLAIM_HISTORY_EXISTS_SQL.contains("admin_business_plan_receipt"));
        assert!(SELECT_CLAIM_HISTORY_EXISTS_SQL.contains("admin_business_plan_audit"));
        assert_eq!(update_set_columns(CLAIM_BOARD_OWNER_SQL), vec!["owner_user_id"]);
        assert_eq!(update_set_columns(SAVE_BOARD_ROW_SQL), vec!["revision", "payload", "updated_at"]);
        assert_eq!(update_set_columns(UPSERT_GRANT_SQL), vec!["can_write", "can_export", "granted_by", "updated_at", "revoked_at"]);
        assert!(SAVE_BOARD_ROW_SQL.contains("clock_timestamp()") && !SAVE_BOARD_ROW_SQL.contains("now()"));
        for sql in [LOAD_BOARD_FOR_SHARE_SQL, LOAD_BOARD_FOR_UPDATE_SQL, INSERT_ACCESS_AUDIT_SQL, SELECT_ACCESS_RECEIPT_SQL, LIST_ACTIVE_GRANTS_SQL, SELECT_REVISION_SNAPSHOT_SQL, SAVE_BOARD_ROW_SQL] {
            assert!(sql.contains("AT TIME ZONE 'UTC'"), "missing UTC cast: {sql}");
        }
    }

    #[test]
    fn access_matrix_matches_owner_grant_and_claim_rules() {
        let flags = |a: BusinessPlanAccess| (a.can_read, a.can_write, a.can_export, a.can_manage_access, a.can_claim_ownership);
        assert_eq!(flags(compute_access("owner", ActorRole::Admin, Some("owner"), false, true, None)), (true, true, true, true, false));
        assert_eq!(flags(compute_access("owner", ActorRole::Operator, Some("owner"), false, true, None)), (false, false, false, false, false));
        assert_eq!(flags(compute_access("other", ActorRole::Admin, Some("owner"), false, true, None)), (false, false, false, false, false));
        for (cw, ce) in [(false, false), (true, false), (false, true), (true, true)] {
            assert_eq!(flags(compute_access("op", ActorRole::Operator, Some("owner"), false, true, Some((cw, ce)))), (true, cw, ce, false, false));
        }
        assert_eq!(flags(compute_access("admin", ActorRole::Admin, None, true, false, None)), (false, false, false, false, true));
        assert_eq!(flags(compute_access("op", ActorRole::Operator, None, true, false, None)), (false, false, false, false, false));
        assert_eq!(flags(compute_access("admin", ActorRole::Admin, None, false, false, None)), (false, false, false, false, false));
        assert_eq!(flags(compute_access("admin", ActorRole::Admin, None, true, true, None)), (false, false, false, false, false));
    }

    #[test]
    fn redacts_unexpected_db_errors_without_leaking_details() {
        let raw = concat!("postgres", "://", "admin:S3cr3tPw@db.internal:5432/toonstudio SQL detail");
        assert!(!redact_pg_error_text(raw, "").contains("S3cr3tPw"));
        assert_eq!(redact_unavailable_message(raw), STORAGE_UNAVAILABLE_ERROR);
        assert_eq!(map_tx_error(PgRwError::Unavailable(raw.into())), PgRwError::Unavailable(STORAGE_UNAVAILABLE_ERROR.into()));
        assert!(STORAGE_UNAVAILABLE_ERROR.starts_with(CODE_STORAGE_UNAVAILABLE));
        assert_eq!(map_tx_error(denied()), denied());
    }

    #[test]
    fn validates_digest_actor_uuid_access_change_and_board_envelope() {
        assert_eq!(canonical_digest(&json!({ "b": { "y": 2, "x": 1 }, "a": [2, 1] })), canonical_digest(&json!({ "a": [2, 1], "b": { "x": 1, "y": 2 } })));
        assert_ne!(canonical_digest(&json!([1, 2])), canonical_digest(&json!([2, 1])));
        assert_eq!(canonical_digest(&json!(null)).len(), 64);
        assert!(validate_actor_id(&"a".repeat(MAX_ACTOR_UTF16_LEN)).is_ok());
        for bad in ["", " admin", "admin ", "a\x01b", "a\x7fb", &"a".repeat(256)] {
            assert_eq!(validate_actor_id(bad).unwrap_err(), PgRwError::Forbidden(LOGIN_REQUIRED_MESSAGE.into()));
        }
        let valid_uuid = "550E8400-E29B-41D4-A716-446655440000";
        assert_eq!(validate_uuid(valid_uuid, "bad").unwrap(), valid_uuid.to_ascii_lowercase());
        assert!(validate_uuid("550e8400-e29b-01d4-a716-446655440000", "bad").is_err());
        assert!(validate_access_change_input(&BusinessPlanAccessChangeInput {
            mutation_id: valid_uuid.into(), user_id: "op".into(), can_read: false, can_write: true, can_export: false,
        }).is_err());
        assert!(validate_save_input(&BusinessPlanSaveInput { expected_revision: 0, mutation_id: valid_uuid.into(), board: sample_board() }).is_ok());
        let mut bad_rev = BusinessPlanSaveInput { expected_revision: MAX_BOARD_REVISION + 1, mutation_id: valid_uuid.into(), board: sample_board() };
        assert!(matches!(validate_save_input(&bad_rev), Err(PgRwError::BadRequest(msg)) if msg.starts_with(CODE_INVALID_REQUEST)));
        bad_rev.expected_revision = 0;
        bad_rev.board["approvals"][0]["status"] = json!("승인");
        assert!(matches!(validate_save_input(&bad_rev), Err(PgRwError::BadRequest(msg)) if msg.starts_with(CODE_INVALID_BOARD)));
        let mut with_nul = sample_board();
        with_nul["project"]["title"] = json!("bad\0title");
        assert!(!validate_board_envelope(&with_nul));
        assert!(!validate_board_envelope(&json!({ "schemaVersion": 2 })));
    }
}
