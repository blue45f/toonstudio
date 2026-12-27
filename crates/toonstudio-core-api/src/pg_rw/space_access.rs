#![forbid(unsafe_code)]
//! `production_team_invite`, `studio_virtual_space_entry_code`,
//! `studio_virtual_space_entry_attempt` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS 패리티).
//! - 정본 스키마: `0085_production_team_workspace.sql`, `0103_studio_virtual_space_entry_code.sql`
//! - 런타임 DDL 금지, 초대 토큰·입장코드는 SHA-256 해시만 저장하고 원문은 발급 응답에서만 반환한다.

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, random_bytes, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::percent_decode_str;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const ENTRY_CODE_ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
pub const ENTRY_CODE_LENGTH: usize = 6;
pub const INVITE_TOKEN_LENGTH: usize = 43;
pub const IDENTITY_MAX_LENGTH: usize = 160;
pub const SPACE_NAME_MAX_UTF16: usize = 40;
pub const ENTRY_CODE_DEFAULT_TTL_DAYS: u64 = 30;
pub const ENTRY_CODE_MIN_TTL_DAYS: u64 = 1;
pub const ENTRY_CODE_MAX_TTL_DAYS: u64 = 90;
pub const ENTRY_CODE_MAX_ISSUE_ATTEMPTS: usize = 5;
pub const ENTRY_CODE_MAX_FAILED_ATTEMPTS: i32 = 5;
pub const ENTRY_CODE_LOCK_MS: i64 = 15 * 60 * 1_000;
pub const ENTRY_CODE_LOCK_SECONDS: i64 = ENTRY_CODE_LOCK_MS / 1_000;
const MS_PER_DAY: u64 = 86_400_000;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const INVALID_LOGIN_MSG: &str = "유효한 로그인이 필요해요.";
const INVALID_REQUEST_MSG: &str = "입장 요청 형식을 확인해 주세요.";
const ISSUE_FORBIDDEN_MSG: &str = "이 공간의 입장코드를 만들 권한이 없어요.";
const ISSUE_RETRY_MSG: &str = "입장코드를 만들지 못했어요. 다시 시도해주세요.";
const REVOKE_NOT_FOUND_MSG: &str = "입장코드를 찾을 수 없어요.";
const REVOKE_FORBIDDEN_MSG: &str = "이 입장코드를 회수할 권한이 없어요.";

const SELECT_ACTIVE_USER_SQL: &str = r#"SELECT id FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const SELECT_SPACE_PROJECT_OWNER_SQL: &str = r#"SELECT w."userId"::text FROM production_project p JOIN creator_work w ON w.id = p."workId" WHERE p.id = $1::text"#;
const SELECT_TEAM_SPACE_MANAGER_SQL: &str = r#"SELECT 1 FROM production_team_project l JOIN production_team_member m ON m.workspace_id = l.workspace_id AND m.user_id = $1::text WHERE l.project_id = $2::text AND m.role IN ('owner', 'admin') LIMIT 1"#;
const ENTRY_CODE_SPACE_LOCK_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('virtual-space-entry-code:' || $1::text, 0))"#;
const SELECT_NON_PROJECT_CLAIM_SQL: &str = r#"SELECT 1 FROM "studio_virtual_space_entry_code" WHERE "spaceId" = $1::text AND "createdByUserId" <> $2::text AND "revokedAt" IS NULL LIMIT 1"#;
const SELECT_INVITE_SQL: &str = r#"SELECT i.workspace_id::text, i.role::text, to_char((i.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (i.expires_at <= now()), (i.revoked_at IS NOT NULL), (i.accepted_at IS NOT NULL), EXISTS(SELECT 1 FROM production_team_project l WHERE l.workspace_id = i.workspace_id AND l.project_id::text = $2::text) FROM production_team_invite i WHERE i.token_hash = $1::text"#;
const INSERT_ENTRY_CODE_SQL: &str = r#"INSERT INTO "studio_virtual_space_entry_code" ("id", "spaceId", "spaceName", "codeHash", "createdByUserId", "expiresAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text::timestamptz)"#;
const SAVEPOINT_ISSUE_SQL: &str = "SAVEPOINT issue_entry_code";
const RELEASE_SAVEPOINT_ISSUE_SQL: &str = "RELEASE SAVEPOINT issue_entry_code";
const ROLLBACK_SAVEPOINT_ISSUE_SQL: &str = "ROLLBACK TO SAVEPOINT issue_entry_code";
const SELECT_ANY_ENTRY_CODE_SQL: &str = r#"SELECT 1 FROM "studio_virtual_space_entry_code" WHERE "spaceId" = $1::text LIMIT 1"#;
const INSERT_ENTRY_ATTEMPT_SQL: &str = r#"INSERT INTO "studio_virtual_space_entry_attempt" ("spaceId") VALUES ($1::text) ON CONFLICT ("spaceId") DO NOTHING"#;
const LOCK_ENTRY_ATTEMPT_SQL: &str = r#"SELECT "failedAttempts"::int4, ("lockedUntil" IS NOT NULL AND "lockedUntil" > now()), CASE WHEN "lockedUntil" IS NOT NULL AND "lockedUntil" > now() THEN GREATEST(1::bigint, CEIL(EXTRACT(EPOCH FROM ("lockedUntil" - now())))::bigint) ELSE 0::bigint END FROM "studio_virtual_space_entry_attempt" WHERE "spaceId" = $1::text FOR UPDATE"#;
const SELECT_LIVE_ENTRY_CODE_SQL: &str = r#"SELECT "spaceName"::text, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), ("expiresAt" > now()) FROM "studio_virtual_space_entry_code" WHERE "spaceId" = $1::text AND "codeHash" = $2::text AND "revokedAt" IS NULL LIMIT 1"#;
const SELECT_REVOKED_ENTRY_CODE_SQL: &str = r#"SELECT 1 FROM "studio_virtual_space_entry_code" WHERE "spaceId" = $1::text AND "codeHash" = $2::text AND "revokedAt" IS NOT NULL LIMIT 1"#;
const RESET_ENTRY_ATTEMPT_SQL: &str = r#"UPDATE "studio_virtual_space_entry_attempt" SET "failedAttempts" = 0, "lockedUntil" = NULL, "updatedAt" = now() WHERE "spaceId" = $1::text"#;
const LOCK_ENTRY_ATTEMPT_UPDATE_SQL: &str = r#"UPDATE "studio_virtual_space_entry_attempt" SET "failedAttempts" = 0, "lockedUntil" = now() + interval '900 seconds', "updatedAt" = now() WHERE "spaceId" = $1::text"#;
const INCREMENT_ENTRY_ATTEMPT_SQL: &str = r#"UPDATE "studio_virtual_space_entry_attempt" SET "failedAttempts" = $2::int4, "updatedAt" = now() WHERE "spaceId" = $1::text"#;
const LOCK_ENTRY_CODE_FOR_REVOKE_SQL: &str = r#"SELECT "spaceId"::text, "createdByUserId"::text, ("revokedAt" IS NOT NULL) FROM "studio_virtual_space_entry_code" WHERE "id" = $1::text FOR UPDATE"#;
const REVOKE_ENTRY_CODE_SQL: &str = r#"UPDATE "studio_virtual_space_entry_code" SET "revokedAt" = now() WHERE "id" = $1::text"#;

#[derive(Debug, Clone, PartialEq, Eq)]
struct VerifyInviteInput {
    token_hash: String,
    project_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct IssueEntryCodeInput {
    space_id: String,
    space_name: String,
    ttl_days: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct VerifyEntryCodeInput {
    space_id: String,
    code_hash: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FailureOutcome {
    Retry { next_failed_attempts: i32, attempts_remaining: i32 },
    Locked { retry_after_seconds: i64 },
}

fn invalid_request() -> PgRwError {
    PgRwError::BadRequest(INVALID_REQUEST_MSG.into())
}

fn parse_json_body(raw_body: &[u8]) -> Result<Value, PgRwError> {
    serde_json::from_slice(raw_body).map_err(|_| invalid_request())
}

fn require_strict_object<'a>(value: &'a Value, allowed: &[&str]) -> Result<&'a Map<String, Value>, PgRwError> {
    value.as_object().filter(|m| m.keys().all(|k| allowed.contains(&k.as_str()))).ok_or_else(invalid_request)
}

fn require_actor_id(actor_id: &str) -> Result<String, PgRwError> {
    let trimmed = actor_id.trim();
    if trimmed.is_empty() || trimmed.contains('\u{0000}') {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn validate_identity(raw: &str) -> Result<String, PgRwError> {
    let s = raw.trim();
    let ok = !s.is_empty()
        && s.len() <= IDENTITY_MAX_LENGTH
        && s.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b));
    ok.then(|| s.to_string()).ok_or_else(invalid_request)
}

fn is_valid_invite_token(token: &str) -> bool {
    token.len() == INVITE_TOKEN_LENGTH && token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn normalize_entry_code(raw: &str) -> Option<String> {
    let upper = raw.trim().to_ascii_uppercase();
    (upper.len() == ENTRY_CODE_LENGTH && upper.bytes().all(|b| ENTRY_CODE_ALPHABET.contains(&b))).then_some(upper)
}

fn parse_verify_invite_input(value: &Value) -> Result<VerifyInviteInput, PgRwError> {
    let obj = require_strict_object(value, &["token", "context"])?;
    let token = obj.get("token").and_then(Value::as_str).filter(|s| is_valid_invite_token(s)).ok_or_else(invalid_request)?;
    let ctx_val = obj.get("context").ok_or_else(invalid_request)?;
    let ctx = ctx_val.as_object().ok_or_else(invalid_request)?;
    let project_id = match ctx.get("kind").and_then(Value::as_str) {
        Some("team-lobby" | "interview-waiting") => {
            require_strict_object(ctx_val, &["kind"])?;
            None
        }
        Some("project-space") => {
            require_strict_object(ctx_val, &["kind", "projectId"])?;
            let raw_project = ctx.get("projectId").and_then(Value::as_str).ok_or_else(invalid_request)?;
            Some(validate_identity(raw_project)?)
        }
        _ => return Err(invalid_request()),
    };
    Ok(VerifyInviteInput { token_hash: sha256_hex(token.as_bytes()), project_id })
}

fn parse_issue_entry_code_input(value: &Value) -> Result<IssueEntryCodeInput, PgRwError> {
    let obj = require_strict_object(value, &["spaceId", "spaceName", "ttlDays"])?;
    let space_id = validate_identity(obj.get("spaceId").and_then(Value::as_str).ok_or_else(invalid_request)?)?;
    let space_name = match obj.get("spaceName") {
        None => String::new(),
        Some(v) => {
            let raw = v.as_str().ok_or_else(invalid_request)?;
            let trimmed = raw.trim();
            if raw.contains('\u{0000}') || trimmed.encode_utf16().count() > SPACE_NAME_MAX_UTF16 {
                return Err(invalid_request());
            }
            trimmed.to_string()
        }
    };
    let ttl_days = match obj.get("ttlDays") {
        None => ENTRY_CODE_DEFAULT_TTL_DAYS,
        Some(v) => v
            .as_f64()
            .filter(|n| n.is_finite() && n.fract() == 0.0 && (ENTRY_CODE_MIN_TTL_DAYS as f64..=ENTRY_CODE_MAX_TTL_DAYS as f64).contains(n))
            .map(|n| n as u64)
            .ok_or_else(invalid_request)?,
    };
    Ok(IssueEntryCodeInput { space_id, space_name, ttl_days })
}

fn parse_verify_entry_code_input(value: &Value) -> Result<VerifyEntryCodeInput, PgRwError> {
    let obj = require_strict_object(value, &["spaceId", "code"])?;
    let space_id = validate_identity(obj.get("spaceId").and_then(Value::as_str).ok_or_else(invalid_request)?)?;
    let code = obj.get("code").and_then(Value::as_str).and_then(normalize_entry_code).ok_or_else(invalid_request)?;
    Ok(VerifyEntryCodeInput { space_id, code_hash: sha256_hex(code.as_bytes()) })
}

fn encode_entry_code(raw: &[u8; ENTRY_CODE_LENGTH]) -> String {
    // 알파벳 길이가 32(2^5)이므로 하위 5비트 마스킹에 모듈로 편향이 없다.
    raw.iter().map(|&b| ENTRY_CODE_ALPHABET[usize::from(b & 31)] as char).collect()
}

fn generate_entry_code() -> Result<String, PgRwError> {
    let bytes = random_bytes(ENTRY_CODE_LENGTH)
        .map_err(|e| PgRwError::Unavailable(redact_pg_error_text(&format!("rng error: {e}"), "")))?;
    let buf: [u8; ENTRY_CODE_LENGTH] = bytes.as_slice().try_into().map_err(|_| PgRwError::Unavailable("rng length mismatch".into()))?;
    Ok(encode_entry_code(&buf))
}

#[cfg(test)]
fn compute_retry_after_seconds(locked_until_ms: i64, now_ms: i64) -> Option<i64> {
    let remaining_ms = locked_until_ms.checked_sub(now_ms)?;
    (remaining_ms > 0).then(|| remaining_ms.saturating_add(999) / 1_000)
}

fn next_failure_outcome(current_failed: i32) -> FailureOutcome {
    let next = current_failed.max(0).saturating_add(1);
    if next >= ENTRY_CODE_MAX_FAILED_ATTEMPTS {
        FailureOutcome::Locked { retry_after_seconds: ENTRY_CODE_LOCK_SECONDS }
    } else {
        FailureOutcome::Retry { next_failed_attempts: next, attempts_remaining: ENTRY_CODE_MAX_FAILED_ATTEMPTS - next }
    }
}

fn is_unique_violation(err: &tokio_postgres::Error) -> bool {
    err.as_db_error().is_some_and(|db_err| db_err.code().code() == "23505")
}

fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => PgRwError::Forbidden(INVALID_LOGIN_MSG.into()),
        "23505" => PgRwError::Conflict { code: None, message: ISSUE_RETRY_MSG.into(), details: None },
        "22P02" | "22P05" | "22021" | "23514" => PgRwError::BadRequest(INVALID_REQUEST_MSG.into()),
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    match err.as_db_error() {
        Some(db_err) => map_pg_sqlstate(db_err.code().code(), redacted),
        None => PgRwError::Unavailable(redacted),
    }
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}

async fn require_active_user(tx: &Transaction<'_>, actor: &str) -> Result<(), PgRwError> {
    if tx.query_opt(SELECT_ACTIVE_USER_SQL, &[&actor]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Forbidden(INVALID_LOGIN_MSG.into()));
    }
    Ok(())
}

async fn space_project_owner(tx: &Transaction<'_>, space_id: &str) -> Result<Option<String>, PgRwError> {
    let Some(row) = tx.query_opt(SELECT_SPACE_PROJECT_OWNER_SQL, &[&space_id]).await.map_err(map_pg_error)? else {
        return Ok(None);
    };
    Ok(Some(row.try_get(0).map_err(decode_err)?))
}

async fn is_team_space_manager(tx: &Transaction<'_>, actor: &str, space_id: &str) -> Result<bool, PgRwError> {
    Ok(tx.query_opt(SELECT_TEAM_SPACE_MANAGER_SQL, &[&actor, &space_id]).await.map_err(map_pg_error)?.is_some())
}

async fn is_space_manager(tx: &Transaction<'_>, actor: &str, space_id: &str) -> Result<bool, PgRwError> {
    let Some(owner) = space_project_owner(tx, space_id).await? else { return Ok(false); };
    if owner == actor { return Ok(true); }
    is_team_space_manager(tx, actor, space_id).await
}

async fn verify_invite_with_client(client: &PgRwClient<'_>, input: &VerifyInviteInput) -> Result<Value, PgRwError> {
    let Some(row) = client.query_opt(SELECT_INVITE_SQL, &[&input.token_hash, &input.project_id]).await.map_err(map_pg_error)? else {
        return Ok(json!({ "valid": false, "reason": "not-found" }));
    };
    let workspace_id: String = row.try_get(0).map_err(decode_err)?;
    let role: String = row.try_get(1).map_err(decode_err)?;
    let expires_at: String = row.try_get(2).map_err(decode_err)?;
    let is_expired: bool = row.try_get(3).map_err(decode_err)?;
    let is_revoked: bool = row.try_get(4).map_err(decode_err)?;
    let is_accepted: bool = row.try_get(5).map_err(decode_err)?;
    let is_linked: bool = row.try_get(6).map_err(decode_err)?;
    let reason = if is_revoked { "revoked" }
        else if is_accepted { "consumed" }
        else if is_expired { "expired" }
        else if input.project_id.is_some() && !is_linked { "space-mismatch" }
        else { return Ok(json!({ "valid": true, "workspaceId": workspace_id, "role": role, "expiresAt": expires_at })); };
    Ok(json!({ "valid": false, "reason": reason }))
}

fn verify_invite_parsed(pool: &PgRwPool, input: VerifyInviteInput) -> Result<Value, PgRwError> {
    pool.with_query_client(move |client| Box::pin(async move { verify_invite_with_client(&client, &input).await }))
}

fn verify_entry_code_parsed(pool: &PgRwPool, input: VerifyEntryCodeInput) -> Result<Value, PgRwError> {
    pool.with_rw_tx(move |tx| Box::pin(async move {
        // 발급 이력이 전혀 없는 공간에는 시도 행을 만들지 않아 임의 spaceId로 테이블이 비대해지는 것을 막는다.
        if tx.query_opt(SELECT_ANY_ENTRY_CODE_SQL, &[&input.space_id]).await.map_err(map_pg_error)?.is_none() {
            return Ok(json!({ "valid": false, "reason": "not-found", "attemptsRemaining": ENTRY_CODE_MAX_FAILED_ATTEMPTS - 1 }));
        }
        tx.execute(INSERT_ENTRY_ATTEMPT_SQL, &[&input.space_id]).await.map_err(map_pg_error)?;
        let attempt = tx.query_opt(LOCK_ENTRY_ATTEMPT_SQL, &[&input.space_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable("entry attempt row missing".into()))?;
        let failed_attempts: i32 = attempt.try_get(0).map_err(decode_err)?;
        let is_locked: bool = attempt.try_get(1).map_err(decode_err)?;
        let retry_after_seconds: i64 = attempt.try_get(2).map_err(decode_err)?;
        if is_locked {
            return Ok(json!({ "valid": false, "reason": "locked", "retryAfterSeconds": retry_after_seconds }));
        }
        let live = tx.query_opt(SELECT_LIVE_ENTRY_CODE_SQL, &[&input.space_id, &input.code_hash]).await.map_err(map_pg_error)?;
        let reason = if let Some(row) = live {
            let space_name: String = row.try_get(0).map_err(decode_err)?;
            let expires_at: String = row.try_get(1).map_err(decode_err)?;
            let is_unexpired: bool = row.try_get(2).map_err(decode_err)?;
            if is_unexpired {
                tx.execute(RESET_ENTRY_ATTEMPT_SQL, &[&input.space_id]).await.map_err(map_pg_error)?;
                return Ok(json!({ "valid": true, "spaceId": input.space_id, "spaceName": space_name, "expiresAt": expires_at }));
            }
            "expired"
        } else if tx.query_opt(SELECT_REVOKED_ENTRY_CODE_SQL, &[&input.space_id, &input.code_hash]).await.map_err(map_pg_error)?.is_some() {
            "revoked"
        } else {
            "not-found"
        };
        match next_failure_outcome(failed_attempts) {
            FailureOutcome::Locked { retry_after_seconds } => {
                tx.execute(LOCK_ENTRY_ATTEMPT_UPDATE_SQL, &[&input.space_id]).await.map_err(map_pg_error)?;
                Ok(json!({ "valid": false, "reason": "locked", "retryAfterSeconds": retry_after_seconds }))
            }
            FailureOutcome::Retry { next_failed_attempts, attempts_remaining } => {
                tx.execute(INCREMENT_ENTRY_ATTEMPT_SQL, &[&input.space_id, &next_failed_attempts]).await.map_err(map_pg_error)?;
                Ok(json!({ "valid": false, "reason": reason, "attemptsRemaining": attempts_remaining }))
            }
        }
    }))
}

pub fn verify_invite(pool: &PgRwPool, raw_body: &[u8]) -> Result<Value, PgRwError> {
    verify_invite_parsed(pool, parse_verify_invite_input(&parse_json_body(raw_body)?)?)
}

pub fn issue_entry_code(pool: &PgRwPool, actor_id: &str, raw_body: &[u8]) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let input = parse_issue_entry_code_input(&parse_json_body(raw_body)?)?;
    let expires_ms = unix_timestamp_ms().checked_add(input.ttl_days.saturating_mul(MS_PER_DAY)).ok_or_else(invalid_request)?;
    let expires_at_iso = format_iso8601_utc(expires_ms);
    pool.with_rw_tx(move |tx| Box::pin(async move {
        require_active_user(tx, &actor).await?;
        match space_project_owner(tx, &input.space_id).await? {
            Some(owner) => {
                if owner != actor && !is_team_space_manager(tx, &actor, &input.space_id).await? {
                    return Err(PgRwError::Forbidden(ISSUE_FORBIDDEN_MSG.into()));
                }
            }
            None => {
                // 동시 첫 발급자가 같은 비프로젝트 spaceId를 함께 점유하지 못하도록 공간별 트랜잭션 락을 잡는다.
                tx.execute(ENTRY_CODE_SPACE_LOCK_SQL, &[&input.space_id]).await.map_err(map_pg_error)?;
                if tx.query_opt(SELECT_NON_PROJECT_CLAIM_SQL, &[&input.space_id, &actor]).await.map_err(map_pg_error)?.is_some() {
                    return Err(PgRwError::Forbidden(ISSUE_FORBIDDEN_MSG.into()));
                }
            }
        }
        for _ in 0..ENTRY_CODE_MAX_ISSUE_ATTEMPTS {
            let code = generate_entry_code()?;
            let code_hash = sha256_hex(code.as_bytes());
            let id = random_uuid_v4();
            // 유니크 충돌(23505)은 트랜잭션을 abort 상태로 만들므로 매 시도마다 SAVEPOINT로 감싼다.
            tx.batch_execute(SAVEPOINT_ISSUE_SQL).await.map_err(map_pg_error)?;
            match tx.execute(INSERT_ENTRY_CODE_SQL, &[&id, &input.space_id, &input.space_name, &code_hash, &actor, &expires_at_iso]).await {
                Ok(_) => {
                    tx.batch_execute(RELEASE_SAVEPOINT_ISSUE_SQL).await.map_err(map_pg_error)?;
                    return Ok(json!({ "id": id, "code": code, "spaceId": input.space_id, "spaceName": input.space_name, "expiresAt": expires_at_iso }));
                }
                Err(err) => {
                    let retryable = is_unique_violation(&err);
                    tx.batch_execute(ROLLBACK_SAVEPOINT_ISSUE_SQL).await.map_err(map_pg_error)?;
                    if retryable {
                        tx.batch_execute(RELEASE_SAVEPOINT_ISSUE_SQL).await.map_err(map_pg_error)?;
                        continue;
                    }
                    return Err(map_pg_error(err));
                }
            }
        }
        Err(PgRwError::Forbidden(ISSUE_RETRY_MSG.into()))
    }))
}

pub fn verify_entry_code(pool: &PgRwPool, raw_body: &[u8]) -> Result<Value, PgRwError> {
    verify_entry_code_parsed(pool, parse_verify_entry_code_input(&parse_json_body(raw_body)?)?)
}

pub fn revoke_entry_code(pool: &PgRwPool, actor_id: &str, raw_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let decoded = percent_decode_str(raw_id).ok_or_else(invalid_request)?;
    let id = validate_identity(&decoded)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        require_active_user(tx, &actor).await?;
        let Some(record) = tx.query_opt(LOCK_ENTRY_CODE_FOR_REVOKE_SQL, &[&id]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound(REVOKE_NOT_FOUND_MSG.into()));
        };
        let space_id: String = record.try_get(0).map_err(decode_err)?;
        let created_by_user_id: String = record.try_get(1).map_err(decode_err)?;
        let is_revoked: bool = record.try_get(2).map_err(decode_err)?;
        if created_by_user_id != actor && !is_space_manager(tx, &actor, &space_id).await? {
            return Err(PgRwError::Forbidden(REVOKE_FORBIDDEN_MSG.into()));
        }
        if !is_revoked {
            tx.execute(REVOKE_ENTRY_CODE_SQL, &[&id]).await.map_err(map_pg_error)?;
        }
        Ok(json!({ "id": id, "revoked": true }))
    }))
}

pub fn verify_guest_permission(pool: &PgRwPool, space_id: &str, credential: &str, permission: &str) -> Result<bool, PgRwError> {
    if permission != "presence" { return Ok(false); }
    let result = if credential.len() == INVITE_TOKEN_LENGTH {
        let input = parse_verify_invite_input(&json!({ "token": credential, "context": { "kind": "project-space", "projectId": space_id } }))?;
        verify_invite_parsed(pool, input)?
    } else if credential.len() == ENTRY_CODE_LENGTH {
        let input = parse_verify_entry_code_input(&json!({ "spaceId": space_id, "code": credential }))?;
        verify_entry_code_parsed(pool, input)?
    } else {
        return Ok(false);
    };
    Ok(result.get("valid").and_then(Value::as_bool) == Some(true))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 20] = [
        SELECT_ACTIVE_USER_SQL, SELECT_SPACE_PROJECT_OWNER_SQL, SELECT_TEAM_SPACE_MANAGER_SQL,
        ENTRY_CODE_SPACE_LOCK_SQL, SELECT_NON_PROJECT_CLAIM_SQL, SELECT_INVITE_SQL,
        INSERT_ENTRY_CODE_SQL, SAVEPOINT_ISSUE_SQL, RELEASE_SAVEPOINT_ISSUE_SQL,
        ROLLBACK_SAVEPOINT_ISSUE_SQL, SELECT_ANY_ENTRY_CODE_SQL, INSERT_ENTRY_ATTEMPT_SQL,
        LOCK_ENTRY_ATTEMPT_SQL, SELECT_LIVE_ENTRY_CODE_SQL, SELECT_REVOKED_ENTRY_CODE_SQL,
        RESET_ENTRY_ATTEMPT_SQL, LOCK_ENTRY_ATTEMPT_UPDATE_SQL, INCREMENT_ENTRY_ATTEMPT_SQL,
        LOCK_ENTRY_CODE_FOR_REVOKE_SQL, REVOKE_ENTRY_CODE_SQL,
    ];

    #[test]
    fn sql_constants_have_zero_ddl_and_match_pg17_parity_contracts() {
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            assert!(!u.contains("CREATE TABLE") && !u.contains("ALTER TABLE") && !u.contains("DROP TABLE") && !u.contains("TRUNCATE"));
        }
        assert!(SELECT_ACTIVE_USER_SQL.contains("status = 'active' FOR SHARE"));
        assert!(SELECT_NON_PROJECT_CLAIM_SQL.contains(r#""createdByUserId" <> $2::text AND "revokedAt" IS NULL LIMIT 1"#));
        assert!(ENTRY_CODE_SPACE_LOCK_SQL.contains("pg_advisory_xact_lock"));
        assert_eq!(SAVEPOINT_ISSUE_SQL, "SAVEPOINT issue_entry_code");
        assert_eq!(ROLLBACK_SAVEPOINT_ISSUE_SQL, "ROLLBACK TO SAVEPOINT issue_entry_code");
        assert_eq!(RELEASE_SAVEPOINT_ISSUE_SQL, "RELEASE SAVEPOINT issue_entry_code");
        assert!(INSERT_ENTRY_ATTEMPT_SQL.contains(r#"ON CONFLICT ("spaceId") DO NOTHING"#));
        assert!(LOCK_ENTRY_ATTEMPT_SQL.contains("FOR UPDATE"));
        assert!(LOCK_ENTRY_ATTEMPT_UPDATE_SQL.contains("interval '900 seconds'"));
        assert!(SELECT_LIVE_ENTRY_CODE_SQL.contains(r#""revokedAt" IS NULL"#));
        assert!(SELECT_REVOKED_ENTRY_CODE_SQL.contains(r#""revokedAt" IS NOT NULL"#));
        assert!(SELECT_INVITE_SQL.contains("production_team_project"));
        assert!(LOCK_ENTRY_CODE_FOR_REVOKE_SQL.contains("FOR UPDATE"));
    }

    #[test]
    fn enforces_entry_code_alphabet_and_normalization() {
        assert_eq!(ENTRY_CODE_ALPHABET, b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
        assert_eq!(ENTRY_CODE_ALPHABET.len(), 32);
        for excluded in *b"0O1I" {
            assert!(!ENTRY_CODE_ALPHABET.contains(&excluded));
        }
        let sample = encode_entry_code(&[0, 31, 32, 63, 255, 17]);
        assert_eq!(sample.len(), ENTRY_CODE_LENGTH);
        assert!(sample.bytes().all(|b| ENTRY_CODE_ALPHABET.contains(&b)));
        assert_eq!(normalize_entry_code("  ab29kz  ").as_deref(), Some("AB29KZ"));
        for bad in ["AB29K", "AB29KZZ", "AB09KZ", "ABO9KZ", "AB19KZ", "ABI9KZ"] {
            assert_eq!(normalize_entry_code(bad), None, "{bad}");
        }
        let generated = generate_entry_code().unwrap();
        assert_eq!(generated.len(), ENTRY_CODE_LENGTH);
        assert!(generated.bytes().all(|b| ENTRY_CODE_ALPHABET.contains(&b)));
    }

    #[test]
    fn validates_invite_token_identity_and_strict_payloads() {
        let valid_token = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde";
        assert_eq!(valid_token.len(), INVITE_TOKEN_LENGTH);
        assert!(is_valid_invite_token(valid_token));
        for bad in [
            &valid_token[..42],
            "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcdef",
            "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd+",
            "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd/",
            "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd=",
            " AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd",
        ] {
            assert!(!is_valid_invite_token(bad), "{bad}");
        }
        let lobby = parse_verify_invite_input(&json!({ "token": valid_token, "context": { "kind": "team-lobby" } })).unwrap();
        assert_eq!((lobby.project_id, lobby.token_hash.len()), (None, 64));
        let project = parse_verify_invite_input(&json!({
            "token": valid_token,
            "context": { "kind": "project-space", "projectId": "  proj_1:a-b.c  " }
        })).unwrap();
        assert_eq!(project.project_id.as_deref(), Some("proj_1:a-b.c"));
        assert!(parse_verify_invite_input(&json!({ "token": valid_token, "context": { "kind": "team-lobby", "extra": true } })).is_err());
        assert!(parse_issue_entry_code_input(&json!({ "spaceId": "room-1", "spaceName": "작업실 A", "ttlDays": 90 })).is_ok());
        for bad_issue in [
            json!({ "spaceId": "_bad" }),
            json!({ "spaceId": "room-1", "ttlDays": 0 }),
            json!({ "spaceId": "room-1", "ttlDays": 91 }),
            json!({ "spaceId": "room-1", "ttlDays": 1.5 }),
            json!({ "spaceId": "room-1", "ttlDays": null }),
            json!({ "spaceId": "room-1", "spaceName": "가".repeat(41) }),
            json!({ "spaceId": "room-1", "spaceName": "a\u{0000}b" }),
            json!({ "spaceId": "room-1", "extra": 1 }),
        ] {
            assert!(matches!(parse_issue_entry_code_input(&bad_issue), Err(PgRwError::BadRequest(_))), "{bad_issue}");
        }
        assert!(matches!(require_actor_id("  "), Err(PgRwError::Forbidden(_))));
        assert!(matches!(require_actor_id("u\u{0000}1"), Err(PgRwError::Forbidden(_))));
    }

    #[test]
    fn lockout_math_matches_five_failures_and_fifteen_minute_window() {
        assert_eq!((ENTRY_CODE_MAX_FAILED_ATTEMPTS, ENTRY_CODE_LOCK_MS, ENTRY_CODE_LOCK_SECONDS), (5, 900_000, 900));
        for (current, expected) in [
            (0, FailureOutcome::Retry { next_failed_attempts: 1, attempts_remaining: 4 }),
            (3, FailureOutcome::Retry { next_failed_attempts: 4, attempts_remaining: 1 }),
            (4, FailureOutcome::Locked { retry_after_seconds: 900 }),
            (9, FailureOutcome::Locked { retry_after_seconds: 900 }),
        ] {
            assert_eq!(next_failure_outcome(current), expected);
        }
        assert_eq!(compute_retry_after_seconds(10_001, 10_000), Some(1));
        assert_eq!(compute_retry_after_seconds(11_000, 10_000), Some(1));
        assert_eq!(compute_retry_after_seconds(11_001, 10_000), Some(2));
        assert_eq!(compute_retry_after_seconds(10_000 + ENTRY_CODE_LOCK_MS, 10_000), Some(900));
        assert_eq!(compute_retry_after_seconds(10_000, 10_000), None);
        assert_eq!(compute_retry_after_seconds(9_999, 10_000), None);
    }

    #[test]
    fn maps_sqlstates_and_redacts_connection_secrets() {
        assert!(matches!(map_pg_sqlstate("23503", "fk".into()), PgRwError::Forbidden(ref m) if m == INVALID_LOGIN_MSG));
        assert!(matches!(map_pg_sqlstate("23505", "dup".into()), PgRwError::Conflict { ref message, .. } if message == ISSUE_RETRY_MSG));
        for code in ["22P02", "22P05", "22021", "23514"] {
            assert!(matches!(map_pg_sqlstate(code, "bad".into()), PgRwError::BadRequest(ref m) if m == INVALID_REQUEST_MSG));
        }
        let redacted = redact_pg_error_text(concat!("postgres", "://", "rwuser:s3cr3tPass@127.0.0.1:5432/toonstudio connection refused"), "");
        assert!(matches!(map_pg_sqlstate("08006", redacted), PgRwError::Unavailable(ref m) if !m.contains("s3cr3tPass")));
    }
}
