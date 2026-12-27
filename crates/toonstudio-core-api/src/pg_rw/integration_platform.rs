#![forbid(unsafe_code)]
//! `public.production_integration_receipt` 및 프로젝트 ACL PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! - 정본 스키마: `0054_production_external_integrations.sql` (`timestamptz`, RLS 없음) 및
//!   `0053_production_collaboration_core.sql` (`production_project`), `0003_creator_work_collaboration.sql`.
//! - 런타임 DDL(`CREATE`/`ALTER`/`DROP` 등) 금지.
//! - 조회 경로(`check_project_access`, `require_staff_role`, `list_receipts`,
//!   `list_receipts_for_actor`)는 순수 `SELECT`만 실행하며 `FOR SHARE`/`FOR UPDATE` 없이
//!   `PgRwPool::with_query_client`를 사용한다.
//! - 변경 선점(`begin_mutation`)은 `with_rw_tx` 내부 `pg_advisory_xact_lock` + `FOR UPDATE`로
//!   일일 UTC 할당량과 멱등성 펜스를 직렬화하고, 외부 HTTP 호출 전에 `'pending'` 상태로 커밋한다.
//! - 사용자 응답 경로에서는 타 협력자의 영수증 노출을 막기 위해 `list_receipts_for_actor`를 권장한다.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{constant_time_eq, format_iso8601_utc, utc_day_key};
use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::{PgRwError, PgRwPool};

pub const INTEGRATION_RUNTIME_PROVIDER_IDS: [&str; 11] = [
    "notion", "linear", "jira", "trello", "slack", "microsoft-teams",
    "figma", "zoom", "naver-datalab", "wikidata", "google-books",
];

pub const DAILY_QUOTA_EXCEEDED_CODE: &str = "integration_runtime_daily_quota_exceeded";
pub const MAX_DAILY_LIMIT: usize = 1_000;
pub const MAX_RECEIPT_LIMIT: usize = 100;
const PROJECT_ID_MAX_LEN: usize = 160;
const OPERATION_MAX_CHARS: usize = 120;
const ERROR_CODE_MAX_CHARS: usize = 160;
const UTC_DAY_MS: u64 = 86_400_000;

const PROJECT_NOT_FOUND_MSG: &str = "제작 프로젝트를 찾을 수 없어요.";
const STAFF_REQUIRED_MSG: &str = "운영자 또는 관리자 권한이 필요해요.";
const INVALID_INPUT_MSG: &str = "외부 연동 요청 입력 형식이 올바르지 않아요.";
const INVALID_PROJECT_ID_MSG: &str = "제작 프로젝트 식별자 형식이 올바르지 않아요.";
const INVALID_MUTATION_ID_MSG: &str = "외부 연동 요청 ID(mutationId)는 소문자 UUID여야 해요.";
const INVALID_DAILY_LIMIT_MSG: &str = "integration_runtime_daily_limit_invalid";
const KEY_REUSE_MSG: &str = "같은 외부 연동 요청 ID가 다른 내용에 사용됐어요.";
const MUTATION_CONFLICT_MSG: &str = "같은 외부 연동 요청 ID가 이미 등록되어 있어요.";
const PENDING_MSG: &str = "같은 외부 연동 요청이 아직 처리 중이에요.";
const UNCERTAIN_MSG: &str =
    "외부 서비스 처리 결과가 불확실해요. 공급자 상태를 확인한 뒤 새 요청 ID로 재조정해 주세요.";
const PENDING_FENCE_LOST_MSG: &str = "외부 연동 영수증의 처리 중 잠금이 해제됐어요.";
const UNAVAILABLE_MSG: &str = "외부 연동 저장소를 일시적으로 사용할 수 없어요.";

const CHECK_PROJECT_ACCESS_SQL: &str = r#"SELECT p."workId"::text, w."userId"::text, c."role"::text, c."status"::text FROM public.production_project AS p LEFT JOIN public.creator_work AS w ON w."id" = p."workId" LEFT JOIN public.creator_work_collaborator AS c ON c."workId" = w."id" AND c."userId" = $2::text WHERE p."id" = $1::text LIMIT 1"#;

const SELECT_STAFF_ROLE_SQL: &str =
    r#"SELECT "role"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;

const LIST_RECEIPTS_BY_PROJECT_SQL: &str = r#"SELECT "projectId"::text, "actorUserId"::text, "mutationId"::text, "provider"::text, "operation"::text, "state"::text, "externalId"::text, "errorCode"::text, "response", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."production_integration_receipt" WHERE "projectId" = $1::text AND "provider" IN ('notion', 'linear', 'jira', 'trello', 'slack', 'microsoft-teams', 'figma', 'zoom', 'naver-datalab', 'wikidata', 'google-books') ORDER BY "updatedAt" DESC, "createdAt" DESC, "mutationId" ASC LIMIT $2::bigint"#;

const LIST_RECEIPTS_BY_PROJECT_ACTOR_SQL: &str = r#"SELECT "projectId"::text, "actorUserId"::text, "mutationId"::text, "provider"::text, "operation"::text, "state"::text, "externalId"::text, "errorCode"::text, "response", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."production_integration_receipt" WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "provider" IN ('notion', 'linear', 'jira', 'trello', 'slack', 'microsoft-teams', 'figma', 'zoom', 'naver-datalab', 'wikidata', 'google-books') ORDER BY "updatedAt" DESC, "createdAt" DESC, "mutationId" ASC LIMIT $3::bigint"#;

const ADVISORY_LOCK_SQL: &str = "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('integration-runtime:' || $1::text || ':' || $2::text, 0))";

const LOCK_RECEIPT_FOR_UPDATE_SQL: &str = r#"SELECT "requestDigest"::text, "state"::text, "externalId"::text, "response" FROM public."production_integration_receipt" WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text LIMIT 1 FOR UPDATE"#;

const RESET_FAILED_RECEIPT_SQL: &str = r#"UPDATE public."production_integration_receipt" SET "state" = 'pending', "externalId" = NULL, "response" = NULL, "errorCode" = NULL, "updatedAt" = now() WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text AND "state" = 'failed'"#;

const COUNT_ACTOR_DAILY_USAGE_SQL: &str = r#"SELECT count(*)::bigint FROM public."production_integration_receipt" WHERE "actorUserId" = $1::text AND "provider" IN ('notion', 'linear', 'jira', 'trello', 'slack', 'microsoft-teams', 'figma', 'zoom', 'naver-datalab', 'wikidata', 'google-books') AND "createdAt" >= $2::text::timestamptz"#;

const INSERT_PENDING_RECEIPT_SQL: &str = r#"INSERT INTO public."production_integration_receipt" ("projectId", "actorUserId", "mutationId", "provider", "operation", "requestDigest", "state", "externalId", "response", "errorCode") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, 'pending', NULL, NULL, NULL) ON CONFLICT ("projectId", "actorUserId", "mutationId") DO NOTHING RETURNING "mutationId"::text"#;

const COMPLETE_RECEIPT_SQL: &str = r#"UPDATE public."production_integration_receipt" SET "state" = 'succeeded', "externalId" = $4::text, "response" = $5::jsonb, "errorCode" = NULL, "updatedAt" = now() WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text AND "state" = 'pending'"#;

const FAIL_RECEIPT_SQL: &str = r#"UPDATE public."production_integration_receipt" SET "state" = $4::text, "externalId" = $5::text, "response" = NULL, "errorCode" = $6::text, "updatedAt" = now() WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text AND "state" = 'pending'"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProjectAccess {
    pub view: bool,
    pub edit: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct IntegrationReceiptRecord {
    pub project_id: String,
    pub actor_user_id: String,
    pub mutation_id: String,
    pub provider: String,
    pub operation: String,
    pub state: String,
    pub external_id: Option<String>,
    pub error_code: Option<String>,
    pub response: Option<Value>,
    pub created_at_iso: String,
    pub updated_at_iso: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum BeginMutationOutcome {
    Proceed,
    Replay { response: Value, external_id: Option<String> },
    DailyQuotaExceeded { code: &'static str, limit: usize, reset_at_iso: String },
}

#[derive(Debug, Clone, PartialEq)]
pub enum FinalizeMutationOutcome {
    Succeeded { external_id: Option<String>, response: Value },
    Failed { external_id: Option<String>, error_code: String },
    Uncertain { external_id: Option<String>, error_code: String },
}

#[derive(Debug, Clone, PartialEq)]
enum ExistingReceiptDecision {
    Replay { response: Value, external_id: Option<String> },
    RetryFailed,
}

fn unavailable() -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MSG.into())
}

fn map_pg_sqlstate(code: &str) -> PgRwError {
    match code {
        "23505" => PgRwError::Conflict {
            code: Some("integration_runtime_mutation_conflict".into()),
            message: MUTATION_CONFLICT_MSG.into(),
            details: None,
        },
        "22P02" | "23514" => PgRwError::BadRequest(INVALID_INPUT_MSG.into()),
        _ => unavailable(),
    }
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code());
    }
    unavailable()
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    unavailable()
}

pub fn is_runtime_provider_id(id: &str) -> bool {
    INTEGRATION_RUNTIME_PROVIDER_IDS.contains(&id)
}

pub fn is_valid_project_id(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.is_empty() || bytes.len() > PROJECT_ID_MAX_LEN || !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

/// `0054` CHECK 제약(`^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)과 일치.
pub fn is_rfc_uuid_lower(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (idx, &b) in bytes.iter().enumerate() {
        let valid = match idx {
            8 | 13 | 18 | 23 => b == b'-',
            14 => (b'1'..=b'8').contains(&b),
            19 => matches!(b, b'8' | b'9' | b'a' | b'b'),
            _ => b.is_ascii_digit() || (b'a'..=b'f').contains(&b),
        };
        if !valid {
            return false;
        }
    }
    true
}

/// `0054` CHECK 제약(`^sha256:[0-9a-f]{64}$`)과 일치.
pub fn is_valid_request_digest(raw: &str) -> bool {
    let Some(hex) = raw.strip_prefix("sha256:") else {
        return false;
    };
    hex.len() == 64
        && hex
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn validate_actor_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(PgRwError::Forbidden(STAFF_REQUIRED_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn validate_project_id(raw: &str) -> Result<String, PgRwError> {
    if !is_valid_project_id(raw) {
        return Err(PgRwError::BadRequest(INVALID_PROJECT_ID_MSG.into()));
    }
    Ok(raw.to_string())
}

fn validate_mutation_id(raw: &str) -> Result<String, PgRwError> {
    if !is_rfc_uuid_lower(raw) {
        return Err(PgRwError::BadRequest(INVALID_MUTATION_ID_MSG.into()));
    }
    Ok(raw.to_string())
}

fn validate_operation(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > OPERATION_MAX_CHARS || trimmed.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn validate_error_code(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    Ok(trimmed.chars().take(ERROR_CODE_MAX_CHARS).collect())
}

fn clamp_receipt_limit(limit: usize) -> i64 {
    i64::try_from(limit.clamp(1, MAX_RECEIPT_LIMIT)).unwrap_or(30)
}

fn evaluate_project_access(
    actor_user_id: &str,
    owner_user_id: Option<&str>,
    member_role: Option<&str>,
    member_status: Option<&str>,
) -> ProjectAccess {
    let Some(owner) = owner_user_id else {
        return ProjectAccess { view: false, edit: false };
    };
    if actor_user_id.is_empty() || owner.is_empty() {
        return ProjectAccess { view: false, edit: false };
    }
    if actor_user_id == owner {
        return ProjectAccess { view: true, edit: true };
    }
    if member_status != Some("active") {
        return ProjectAccess { view: false, edit: false };
    }
    match member_role {
        Some("owner" | "admin" | "editor") => ProjectAccess { view: true, edit: true },
        Some("commenter" | "viewer") => ProjectAccess { view: true, edit: false },
        _ => ProjectAccess { view: false, edit: false },
    }
}

fn evaluate_staff_role(raw_role: Option<&str>) -> Result<String, PgRwError> {
    let normalized = normalize_user_role(raw_role);
    if matches!(normalized.as_str(), "admin" | "operator") {
        Ok(normalized)
    } else {
        Err(PgRwError::Forbidden(STAFF_REQUIRED_MSG.into()))
    }
}

fn resolve_existing_receipt(
    stored_digest: &str,
    request_digest: &str,
    state: &str,
    external_id: Option<String>,
    response: Option<Value>,
) -> Result<ExistingReceiptDecision, PgRwError> {
    if !constant_time_eq(stored_digest.as_bytes(), request_digest.as_bytes()) {
        return Err(PgRwError::Conflict {
            code: Some("idempotency_key_reuse".into()),
            message: KEY_REUSE_MSG.into(),
            details: None,
        });
    }
    match state {
        "succeeded" => match response {
            Some(val) if val.is_object() => Ok(ExistingReceiptDecision::Replay {
                response: val,
                external_id,
            }),
            _ => Err(unavailable()),
        },
        "pending" => Err(PgRwError::Conflict {
            code: Some("integration_pending".into()),
            message: PENDING_MSG.into(),
            details: Some(json!({ "state": "pending", "externalId": external_id })),
        }),
        "uncertain" => Err(PgRwError::Conflict {
            code: Some("integration_uncertain".into()),
            message: UNCERTAIN_MSG.into(),
            details: Some(json!({ "state": "uncertain", "externalId": external_id })),
        }),
        "failed" => Ok(ExistingReceiptDecision::RetryFailed),
        _ => Err(unavailable()),
    }
}

fn validate_finalize_outcome(
    outcome: FinalizeMutationOutcome,
) -> Result<FinalizeMutationOutcome, PgRwError> {
    match outcome {
        FinalizeMutationOutcome::Succeeded { external_id, response } if response.is_object() => {
            Ok(FinalizeMutationOutcome::Succeeded { external_id, response })
        }
        FinalizeMutationOutcome::Succeeded { .. } => {
            Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()))
        }
        FinalizeMutationOutcome::Failed { external_id, error_code } => {
            Ok(FinalizeMutationOutcome::Failed { external_id, error_code: validate_error_code(&error_code)? })
        }
        FinalizeMutationOutcome::Uncertain { external_id, error_code } => {
            Ok(FinalizeMutationOutcome::Uncertain { external_id, error_code: validate_error_code(&error_code)? })
        }
    }
}

fn row_to_receipt(row: &Row) -> Result<IntegrationReceiptRecord, PgRwError> {
    Ok(IntegrationReceiptRecord {
        project_id: row.try_get(0).map_err(decode_err)?,
        actor_user_id: row.try_get(1).map_err(decode_err)?,
        mutation_id: row.try_get(2).map_err(decode_err)?,
        provider: row.try_get(3).map_err(decode_err)?,
        operation: row.try_get(4).map_err(decode_err)?,
        state: row.try_get(5).map_err(decode_err)?,
        external_id: row.try_get(6).map_err(decode_err)?,
        error_code: row.try_get(7).map_err(decode_err)?,
        response: row.try_get(8).map_err(decode_err)?,
        created_at_iso: row.try_get(9).map_err(decode_err)?,
        updated_at_iso: row.try_get(10).map_err(decode_err)?,
    })
}

/// 제작 프로젝트 열람·편집 권한을 순수 `SELECT`(`with_query_client`, 잠금 없음)로 확인한다.
pub fn check_project_access(
    pool: &PgRwPool,
    actor_user_id: &str,
    project_id: &str,
) -> Result<ProjectAccess, PgRwError> {
    let project = validate_project_id(project_id)?;
    let actor = actor_user_id.trim();
    if actor.is_empty() || actor.contains('\0') {
        return Ok(ProjectAccess { view: false, edit: false });
    }
    let actor_owned = actor.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client
                .query_opt(CHECK_PROJECT_ACCESS_SQL, &[&project, &actor_owned])
                .await
                .map_err(map_pg_error)?
            else {
                return Err(PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()));
            };
            let owner_user_id: Option<String> = row.try_get(1).map_err(decode_err)?;
            let member_role: Option<String> = row.try_get(2).map_err(decode_err)?;
            let member_status: Option<String> = row.try_get(3).map_err(decode_err)?;
            Ok(evaluate_project_access(
                &actor_owned,
                owner_user_id.as_deref(),
                member_role.as_deref(),
                member_status.as_deref(),
            ))
        })
    })
}

/// 활성 스태프(`admin` 또는 `operator`) 권한을 순수 `SELECT`(`with_query_client`, 잠금 없음)로 확인한다.
pub fn require_staff_role(pool: &PgRwPool, actor_user_id: &str) -> Result<String, PgRwError> {
    let actor = validate_actor_id(actor_user_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_STAFF_ROLE_SQL, &[&actor])
                .await
                .map_err(map_pg_error)?;
            let raw_role: Option<String> = match row {
                Some(r) => r.try_get(0).map_err(decode_err)?,
                None => return Err(PgRwError::Forbidden(STAFF_REQUIRED_MSG.into())),
            };
            evaluate_staff_role(raw_role.as_deref())
        })
    })
}

/// 프로젝트 단위 영수증 목록을 조회한다(순수 `SELECT`, 잠금 없음).
/// 사용자별 격리가 필요한 라우트에서는 `list_receipts_for_actor`를 사용한다.
pub fn list_receipts(
    pool: &PgRwPool,
    project_id: &str,
    limit: usize,
) -> Result<Vec<IntegrationReceiptRecord>, PgRwError> {
    let project = validate_project_id(project_id)?;
    let bounded_limit = clamp_receipt_limit(limit);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_RECEIPTS_BY_PROJECT_SQL, &[&project, &bounded_limit])
                .await
                .map_err(map_pg_error)?;
            rows.iter().map(row_to_receipt).collect()
        })
    })
}

/// 프로젝트·실행자 범위로 영수증 목록을 조회한다(NestJS `IntegrationRuntimeRepository.listReceipts` 패리티).
pub fn list_receipts_for_actor(
    pool: &PgRwPool,
    project_id: &str,
    actor_user_id: &str,
    limit: usize,
) -> Result<Vec<IntegrationReceiptRecord>, PgRwError> {
    let project = validate_project_id(project_id)?;
    let actor = validate_actor_id(actor_user_id)?;
    let bounded_limit = clamp_receipt_limit(limit);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(
                    LIST_RECEIPTS_BY_PROJECT_ACTOR_SQL,
                    &[&project, &actor, &bounded_limit],
                )
                .await
                .map_err(map_pg_error)?;
            rows.iter().map(row_to_receipt).collect()
        })
    })
}

/// 외부 HTTP 호출 전에 자문 잠금·멱등성·일일 UTC 할당량을 검증하고 `'pending'` 영수증을 커밋한다.
#[allow(clippy::too_many_arguments)]
pub fn begin_mutation(
    pool: &PgRwPool,
    project_id: &str,
    actor_user_id: &str,
    mutation_id: &str,
    provider: &str,
    operation: &str,
    request_digest: &str,
    daily_limit: usize,
    utc_day_start: u64,
) -> Result<BeginMutationOutcome, PgRwError> {
    let project = validate_project_id(project_id)?;
    let actor = validate_actor_id(actor_user_id)?;
    let mutation = validate_mutation_id(mutation_id)?;
    if !is_runtime_provider_id(provider) || !is_valid_request_digest(request_digest) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    if !(1..=MAX_DAILY_LIMIT).contains(&daily_limit) {
        return Err(PgRwError::InvalidConfig(INVALID_DAILY_LIMIT_MSG.into()));
    }
    let op_name = validate_operation(operation)?;
    let provider_owned = provider.to_string();
    let digest_owned = request_digest.to_string();
    let day_start_ms = (utc_day_start / UTC_DAY_MS) * UTC_DAY_MS;
    let day_key = utc_day_key(day_start_ms);
    let day_start_iso = format_iso8601_utc(day_start_ms);
    let reset_at_iso = format_iso8601_utc(day_start_ms.saturating_add(UTC_DAY_MS));
    let daily_limit_i64 = i64::try_from(daily_limit).map_err(|_| unavailable())?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_SQL, &[&actor, &day_key])
                .await
                .map_err(map_pg_error)?;

            if let Some(existing_row) = tx
                .query_opt(LOCK_RECEIPT_FOR_UPDATE_SQL, &[&project, &actor, &mutation])
                .await
                .map_err(map_pg_error)?
            {
                let stored_digest: String = existing_row.try_get(0).map_err(decode_err)?;
                let state: String = existing_row.try_get(1).map_err(decode_err)?;
                let external_id: Option<String> = existing_row.try_get(2).map_err(decode_err)?;
                let response: Option<Value> = existing_row.try_get(3).map_err(decode_err)?;
                return match resolve_existing_receipt(&stored_digest, &digest_owned, &state, external_id, response)? {
                    ExistingReceiptDecision::Replay { response, external_id } => {
                        Ok(BeginMutationOutcome::Replay { response, external_id })
                    }
                    ExistingReceiptDecision::RetryFailed => {
                        let affected = tx
                            .execute(RESET_FAILED_RECEIPT_SQL, &[&project, &actor, &mutation])
                            .await
                            .map_err(map_pg_error)?;
                        if affected != 1 {
                            return Err(unavailable());
                        }
                        Ok(BeginMutationOutcome::Proceed)
                    }
                };
            }

            let usage: i64 = tx
                .query_one(COUNT_ACTOR_DAILY_USAGE_SQL, &[&actor, &day_start_iso])
                .await
                .map_err(map_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            if usage < 0 || usage >= daily_limit_i64 {
                return Ok(BeginMutationOutcome::DailyQuotaExceeded {
                    code: DAILY_QUOTA_EXCEEDED_CODE,
                    limit: daily_limit,
                    reset_at_iso,
                });
            }

            let inserted = tx
                .query_opt(
                    INSERT_PENDING_RECEIPT_SQL,
                    &[&project, &actor, &mutation, &provider_owned, &op_name, &digest_owned],
                )
                .await
                .map_err(map_pg_error)?;
            if inserted.is_none() {
                return Err(PgRwError::Conflict {
                    code: Some("integration_runtime_mutation_conflict".into()),
                    message: MUTATION_CONFLICT_MSG.into(),
                    details: None,
                });
            }
            Ok(BeginMutationOutcome::Proceed)
        })
    })
}

/// `'pending'` 영수증을 `0054` 결과 `CHECK` 제약에 맞춰 `succeeded`/`failed`/`uncertain`으로 확정한다.
/// 성공 확정 시 `pending` 펜스를 잃었으면 `Err(Conflict)`를 반환해 거짓 성공을 차단한다.
pub fn finalize_mutation(
    pool: &PgRwPool,
    project_id: &str,
    actor_user_id: &str,
    mutation_id: &str,
    outcome: FinalizeMutationOutcome,
) -> Result<bool, PgRwError> {
    let project = validate_project_id(project_id)?;
    let actor = validate_actor_id(actor_user_id)?;
    let mutation = validate_mutation_id(mutation_id)?;
    let checked = validate_finalize_outcome(outcome)?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            match checked {
                FinalizeMutationOutcome::Succeeded { external_id, response } => {
                    let affected = tx
                        .execute(COMPLETE_RECEIPT_SQL, &[&project, &actor, &mutation, &external_id, &response])
                        .await
                        .map_err(map_pg_error)?;
                    if affected != 1 {
                        return Err(PgRwError::Conflict {
                            code: Some("integration_runtime_pending_fence_lost".into()),
                            message: PENDING_FENCE_LOST_MSG.into(),
                            details: None,
                        });
                    }
                    Ok(true)
                }
                FinalizeMutationOutcome::Failed { external_id, error_code } => {
                    let state = "failed";
                    let affected = tx
                        .execute(FAIL_RECEIPT_SQL, &[&project, &actor, &mutation, &state, &external_id, &error_code])
                        .await
                        .map_err(map_pg_error)?;
                    Ok(affected == 1)
                }
                FinalizeMutationOutcome::Uncertain { external_id, error_code } => {
                    let state = "uncertain";
                    let affected = tx
                        .execute(FAIL_RECEIPT_SQL, &[&project, &actor, &mutation, &state, &external_id, &error_code])
                        .await
                        .map_err(map_pg_error)?;
                    Ok(affected == 1)
                }
            }
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const RO_SQL: [&str; 4] = [
        CHECK_PROJECT_ACCESS_SQL,
        SELECT_STAFF_ROLE_SQL,
        LIST_RECEIPTS_BY_PROJECT_SQL,
        LIST_RECEIPTS_BY_PROJECT_ACTOR_SQL,
    ];

    const ALL_SQL: [&str; 11] = [
        CHECK_PROJECT_ACCESS_SQL,
        SELECT_STAFF_ROLE_SQL,
        LIST_RECEIPTS_BY_PROJECT_SQL,
        LIST_RECEIPTS_BY_PROJECT_ACTOR_SQL,
        ADVISORY_LOCK_SQL,
        LOCK_RECEIPT_FOR_UPDATE_SQL,
        RESET_FAILED_RECEIPT_SQL,
        COUNT_ACTOR_DAILY_USAGE_SQL,
        INSERT_PENDING_RECEIPT_SQL,
        COMPLETE_RECEIPT_SQL,
        FAIL_RECEIPT_SQL,
    ];

    fn has_keyword(sql: &str, keyword: &str) -> bool {
        let (bytes, needle) = (sql.as_bytes(), keyword.as_bytes());
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = sql[offset..].find(keyword) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1]))
                && (end == bytes.len() || !is_ident(bytes[end]))
            {
                return true;
            }
            offset = end;
        }
        false
    }

    #[test]
    fn sql_constants_enforce_zero_ddl_ro_lock_free_and_0054_contracts() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(!sql.contains(';'), "must be single statement: {sql}");
            for forbidden in ["CREATE", "ALTER", "DROP", "TRUNCATE", "GRANT", "REVOKE", "SET LOCAL", "SET ROLE", "SET SESSION", "SET SEARCH_PATH"] {
                assert!(!has_keyword(&upper, forbidden), "forbidden {forbidden} in {sql}");
            }
        }
        for sql in RO_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(upper.starts_with("SELECT "), "RO query must SELECT: {sql}");
            for forbidden in ["INSERT", "UPDATE", "DELETE", "SET", "FOR SHARE", "FOR UPDATE"] {
                assert!(!has_keyword(&upper, forbidden), "forbidden {forbidden} in RO SQL: {sql}");
            }
        }
        for provider in INTEGRATION_RUNTIME_PROVIDER_IDS {
            let quoted = format!("'{provider}'");
            assert!(LIST_RECEIPTS_BY_PROJECT_SQL.contains(&quoted), "missing {provider}");
            assert!(LIST_RECEIPTS_BY_PROJECT_ACTOR_SQL.contains(&quoted), "missing {provider}");
            assert!(COUNT_ACTOR_DAILY_USAGE_SQL.contains(&quoted), "missing {provider}");
        }
        assert!(ADVISORY_LOCK_SQL.contains("hashtextextended('integration-runtime:' || $1::text || ':' || $2::text, 0)"));
        assert!(LOCK_RECEIPT_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(RESET_FAILED_RECEIPT_SQL.contains(r#""state" = 'failed'"#));
        assert!(INSERT_PENDING_RECEIPT_SQL.contains(r#"ON CONFLICT ("projectId", "actorUserId", "mutationId") DO NOTHING"#));
        assert!(COMPLETE_RECEIPT_SQL.contains(r#""state" = 'pending'"#) && COMPLETE_RECEIPT_SQL.contains(r#""errorCode" = NULL"#));
        assert!(FAIL_RECEIPT_SQL.contains(r#""state" = 'pending'"#) && FAIL_RECEIPT_SQL.contains(r#""response" = NULL"#));
    }

    #[test]
    fn validates_strict_lowercase_rfc_uuid_and_request_digest() {
        assert!(is_rfc_uuid_lower("01234567-89ab-1def-8abc-0123456789ab"));
        assert!(is_rfc_uuid_lower("01234567-89ab-4def-9abc-0123456789ab"));
        assert!(is_rfc_uuid_lower("01234567-89ab-8def-babc-0123456789ab"));
        for bad in [
            "01234567-89AB-4def-8abc-0123456789ab",
            "01234567-89ab-0def-8abc-0123456789ab",
            "01234567-89ab-9def-8abc-0123456789ab",
            "01234567-89ab-4def-7abc-0123456789ab",
            "01234567-89ab-4def-cabc-0123456789ab",
            "0123456789ab4def8abc0123456789ab",
            "",
        ] {
            assert!(!is_rfc_uuid_lower(bad), "expected reject for {bad}");
        }

        let valid_digest = format!("sha256:{}", "a".repeat(64));
        assert!(is_valid_request_digest(&valid_digest));
        assert!(!is_valid_request_digest(&format!("sha256:{}", "A".repeat(64))));
        assert!(!is_valid_request_digest(&"a".repeat(64)));
        assert!(!is_valid_request_digest("sha256:abc"));

        assert!(is_valid_project_id("proj_01:alpha-2.beta"));
        assert!(!is_valid_project_id("-starts-with-dash"));
        assert!(!is_valid_project_id("bad space"));
        assert_eq!(clamp_receipt_limit(0), 1);
        assert_eq!(clamp_receipt_limit(500), 100);
        assert_eq!(clamp_receipt_limit(30), 30);
    }

    #[test]
    fn evaluates_acl_staff_roles_idempotency_transitions_and_result_checks() {
        assert_eq!(evaluate_project_access("o", Some("o"), None, None), ProjectAccess { view: true, edit: true });
        assert_eq!(evaluate_project_access("u", Some("o"), Some("editor"), Some("active")), ProjectAccess { view: true, edit: true });
        assert_eq!(evaluate_project_access("u", Some("o"), Some("viewer"), Some("active")), ProjectAccess { view: true, edit: false });
        assert_eq!(evaluate_project_access("u", Some("o"), Some("editor"), Some("accepted")), ProjectAccess { view: false, edit: false });
        assert_eq!(evaluate_project_access("u", Some("o"), Some("editor"), Some("pending")), ProjectAccess { view: false, edit: false });
        assert_eq!(evaluate_project_access("u", None, None, None), ProjectAccess { view: false, edit: false });

        assert_eq!(evaluate_staff_role(Some("ADMIN")).unwrap(), "admin");
        assert_eq!(evaluate_staff_role(Some("operator")).unwrap(), "operator");
        assert!(matches!(evaluate_staff_role(Some("creator")), Err(PgRwError::Forbidden(_))));
        assert!(matches!(evaluate_staff_role(Some("user")), Err(PgRwError::Forbidden(_))));
        assert!(matches!(evaluate_staff_role(None), Err(PgRwError::Forbidden(_))));

        let d1 = format!("sha256:{}", "1".repeat(64));
        let d2 = format!("sha256:{}", "2".repeat(64));
        assert!(matches!(
            resolve_existing_receipt(&d1, &d2, "succeeded", None, Some(json!({}))),
            Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "idempotency_key_reuse"
        ));
        assert!(matches!(
            resolve_existing_receipt(&d1, &d1, "succeeded", Some("ext-1".into()), Some(json!({"ok": true}))),
            Ok(ExistingReceiptDecision::Replay { external_id: Some(ref id), .. }) if id == "ext-1"
        ));
        assert!(matches!(
            resolve_existing_receipt(&d1, &d1, "succeeded", None, None),
            Err(PgRwError::Unavailable(_))
        ));
        assert!(matches!(
            resolve_existing_receipt(&d1, &d1, "pending", None, None),
            Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "integration_pending"
        ));
        assert!(matches!(
            resolve_existing_receipt(&d1, &d1, "uncertain", Some("ext-2".into()), None),
            Err(PgRwError::Conflict { code: Some(ref c), details: Some(ref d), .. })
                if c == "integration_uncertain" && d["externalId"] == "ext-2"
        ));
        assert_eq!(
            resolve_existing_receipt(&d1, &d1, "failed", None, None).unwrap(),
            ExistingReceiptDecision::RetryFailed
        );

        assert!(validate_finalize_outcome(FinalizeMutationOutcome::Succeeded { external_id: None, response: json!({"ok": true}) }).is_ok());
        assert!(matches!(
            validate_finalize_outcome(FinalizeMutationOutcome::Succeeded { external_id: None, response: json!(["not-object"]) }),
            Err(PgRwError::BadRequest(_))
        ));
        assert!(matches!(
            validate_finalize_outcome(FinalizeMutationOutcome::Failed { external_id: None, error_code: "   ".into() }),
            Err(PgRwError::BadRequest(_))
        ));
        match validate_finalize_outcome(FinalizeMutationOutcome::Uncertain {
            external_id: None,
            error_code: "가".repeat(200),
        })
        .unwrap()
        {
            FinalizeMutationOutcome::Uncertain { error_code, .. } => assert_eq!(error_code.chars().count(), 160),
            _ => panic!("expected Uncertain"),
        }
    }
}
