#![forbid(unsafe_code)]
//! 제작 협업 외부 연동(`0054`, 19개 라우트 저장소) 영수증·일일 한도·연결 암호문·OAuth state PG17 직접 저장소.
//!
//! - 외부 HTTP 호출 전에 영수증(`'pending'`)·OAuth state 소비를 먼저 커밋한다.
//! - 푸시 구독 저장소와 `PUSH_SUBSCRIPTION_ADVISORY_LOCK_SQL`은 하위 `push_subscriptions` 모듈에서 재수출한다.
//! - 보안 경계: `ConnectionCiphertextRecord`·`UpsertConnectionInput`의 `Debug`는 암호문을 마스킹하며,
//!   `ConnectionPublicStatus`는 암호화 토큰·시크릿 필드를 갖지 않는다.

pub mod push_subscriptions;

use std::fmt;

use serde_json::{json, Value};
use tokio_postgres::types::ToSql;

use crate::crypto::{
    constant_time_eq, format_iso8601_utc, next_utc_midnight_ms, parse_iso8601_ms, unix_timestamp_ms,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub use push_subscriptions::{
    delete_push_subscription, delete_push_subscription_by_hash, evaluate_push_subscription_limits,
    list_push_subscription_summaries_for_actor, list_push_subscriptions, upsert_push_subscription,
    PushSubscriptionBatch, PushSubscriptionLimits, PushSubscriptionRecord, PushWriteDecision,
    PUSH_SUBSCRIPTION_ADVISORY_LOCK_SQL,
};

const RECEIPT_ADVISORY_LOCK_SQL: &str =
    "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-integration-receipt:' || $1::text, 0))";
const UNAVAILABLE_MSG: &str = "외부 연동 저장소를 일시적으로 사용할 수 없어요.";
const PROJECT_NOT_FOUND_MSG: &str = "제작 프로젝트를 찾을 수 없어요.";
pub(crate) const BAD_REQ_MSG: &str = "외부 연동 요청 입력 형식이 올바르지 않아요.";

const CHECK_PROJECT_ACCESS_SQL: &str = r#"SELECT p."workId"::text, cw."userId"::text,
  c.role::text, c.status::text, u.status::text
FROM public.production_project p
LEFT JOIN public.creator_work cw ON cw.id = p."workId" AND cw."deletedAt" IS NULL
LEFT JOIN public.creator_work_collaborator c ON c."workId" = cw.id AND c."userId" = $2::text
LEFT JOIN public."user" u ON u.id = $2::text AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL
WHERE p.id = $1::text
LIMIT 1"#;
const INSERT_PENDING_RECEIPT_SQL: &str = r#"INSERT INTO public."production_integration_receipt"
  ("projectId", "actorUserId", "mutationId", "provider", "operation", "requestDigest",
   "state", "externalId", "response", "errorCode")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, 'pending', NULL, NULL, NULL)
ON CONFLICT ("projectId", "actorUserId", "mutationId") DO NOTHING
RETURNING "mutationId"::text"#;
const LOCK_RECEIPT_FOR_UPDATE_SQL: &str = r#"SELECT "requestDigest"::text, "state"::text, "externalId"::text, "response"
FROM public."production_integration_receipt"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text
LIMIT 1
FOR UPDATE"#;
const RESET_FAILED_RECEIPT_SQL: &str = r#"UPDATE public."production_integration_receipt"
SET "state" = 'pending', "externalId" = NULL, "response" = NULL, "errorCode" = NULL, "updatedAt" = now()
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text AND "state" = 'failed'"#;
const COMPLETE_RECEIPT_SQL: &str = r#"UPDATE public."production_integration_receipt"
SET "state" = 'succeeded', "externalId" = $4::text, "response" = $5::jsonb, "errorCode" = NULL, "updatedAt" = now()
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text AND "state" = 'pending'"#;
const FAIL_RECEIPT_SQL: &str = r#"UPDATE public."production_integration_receipt"
SET "state" = $4::text, "externalId" = $5::text, "response" = NULL, "errorCode" = $6::text, "updatedAt" = now()
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text AND "state" = 'pending'"#;
const COUNT_ACTOR_MUTATIONS_SINCE_SQL: &str = r#"SELECT count(*)::bigint
FROM public."production_integration_receipt"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "operation" = $3::text
  AND "createdAt" >= $4::text::timestamptz"#;
const COUNT_PROJECT_MUTATIONS_SINCE_SQL: &str = r#"SELECT count(*)::bigint
FROM public."production_integration_receipt"
WHERE "projectId" = $1::text AND "operation" = $2::text AND "createdAt" >= $3::text::timestamptz"#;
const GET_CONNECTION_CIPHERTEXT_SQL: &str = r#"SELECT "ciphertext"::text, "externalAccountId"::text, "scopes",
  CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
FROM public."production_integration_connection"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "provider" = 'google-workspace'
LIMIT 1"#;
const GET_CONNECTION_STATUS_SQL: &str = r#"SELECT "externalAccountId"::text, "scopes",
  CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."production_integration_connection"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "provider" = 'google-workspace'
LIMIT 1"#;
const UPSERT_CONNECTION_SQL: &str = r#"INSERT INTO public."production_integration_connection"
  ("projectId", "actorUserId", "provider", "ciphertext", "externalAccountId", "scopes", "expiresAt")
VALUES ($1::text, $2::text, 'google-workspace', $3::text, $4::text, $5::jsonb, $6::text::timestamptz)
ON CONFLICT ("projectId", "actorUserId", "provider") DO UPDATE SET
  "ciphertext" = EXCLUDED."ciphertext",
  "externalAccountId" = EXCLUDED."externalAccountId",
  "scopes" = EXCLUDED."scopes",
  "expiresAt" = EXCLUDED."expiresAt",
  "updatedAt" = now()"#;
const DELETE_CONNECTION_SQL: &str = r#"DELETE FROM public."production_integration_connection"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "provider" = 'google-workspace'"#;
const INSERT_OAUTH_STATE_SQL: &str = r#"INSERT INTO public."production_integration_oauth_state"
  ("stateHash", "projectId", "actorUserId", "provider", "redirectPath", "expiresAt")
VALUES ($1::text, $2::text, $3::text, 'google-workspace', $4::text, $5::text::timestamptz)"#;
const CONSUME_OAUTH_STATE_SQL: &str = r#"UPDATE public."production_integration_oauth_state"
SET "consumedAt" = now()
WHERE "stateHash" = $1::text AND "actorUserId" = $2::text AND "provider" = 'google-workspace'
  AND "consumedAt" IS NULL AND "expiresAt" > now()
RETURNING "projectId"::text, "actorUserId"::text, "redirectPath"::text"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IntegrationProjectAccess {
    pub view: bool,
    pub edit: bool,
    pub manage_members: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuotaScope {
    PerProject,
    PerProjectActor,
}

#[derive(Debug, Clone)]
pub struct BeginMutationInput {
    pub project_id: String,
    pub actor_user_id: String,
    pub mutation_id: String,
    pub provider: String,
    pub operation: String,
    pub request_digest: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum BeginMutationOutcome {
    Proceed,
    Replay { response: Value, external_id: Option<String> },
    DailyQuotaExceeded { limit: i64, reset_at_iso: String },
}

/// 서버 내부 복호화 전용 레코드. `Debug` 출력은 암호문을 가린다.
#[derive(Clone, PartialEq, Eq)]
pub struct ConnectionCiphertextRecord {
    pub ciphertext: String,
    pub external_account_id: Option<String>,
    pub scopes: Vec<String>,
    pub expires_at_iso: Option<String>,
}

impl fmt::Debug for ConnectionCiphertextRecord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ConnectionCiphertextRecord")
            .field("ciphertext", &"[REDACTED]")
            .field("external_account_id", &self.external_account_id)
            .field("scopes", &self.scopes)
            .field("expires_at_iso", &self.expires_at_iso)
            .finish()
    }
}

/// 클라이언트 노출용 연결 상태 요약. 암호문·토큰 필드가 없다.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectionPublicStatus {
    pub connected: bool,
    pub external_account_id: Option<String>,
    pub scopes: Vec<String>,
    pub expires_at_iso: Option<String>,
    pub updated_at_iso: Option<String>,
}

impl ConnectionPublicStatus {
    pub fn to_json(&self) -> Value {
        json!({
            "connected": self.connected,
            "externalAccountId": self.external_account_id,
            "scopes": self.scopes,
            "expiresAt": self.expires_at_iso,
            "updatedAt": self.updated_at_iso,
        })
    }
}

#[derive(Clone)]
pub struct UpsertConnectionInput {
    pub project_id: String,
    pub actor_user_id: String,
    pub ciphertext: String,
    pub external_account_id: Option<String>,
    pub scopes: Vec<String>,
    pub expires_at_iso: Option<String>,
}

impl fmt::Debug for UpsertConnectionInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("UpsertConnectionInput")
            .field("project_id", &self.project_id)
            .field("actor_user_id", &self.actor_user_id)
            .field("ciphertext", &"[REDACTED]")
            .field("external_account_id", &self.external_account_id)
            .field("scopes", &self.scopes)
            .field("expires_at_iso", &self.expires_at_iso)
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OauthStateRecord {
    pub project_id: String,
    pub actor_user_id: String,
    pub redirect_path: String,
}

#[derive(Debug, Clone)]
pub struct CreateOauthStateInput {
    pub state_hash: String,
    pub project_id: String,
    pub actor_user_id: String,
    pub redirect_path: String,
    pub expires_at_iso: String,
}

pub(crate) fn map_pg_err(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db) = err.as_db_error() {
        return match db.code().code() {
            "22P02" | "23514" => PgRwError::BadRequest(BAD_REQ_MSG.into()),
            "23505" => PgRwError::Conflict {
                code: Some("production_integration_mutation_conflict".into()),
                message: "같은 외부 연동 요청 식별자가 이미 등록되어 있어요.".into(),
                details: None,
            },
            _ => PgRwError::Unavailable(UNAVAILABLE_MSG.into()),
        };
    }
    PgRwError::Unavailable(redact_pg_error_text(&err.to_string(), ""))
}

pub(crate) fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MSG.into())
}

pub fn is_valid_mutation_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, &c)| match i {
            8 | 13 | 18 | 23 => c == b'-',
            14 => (b'1'..=b'8').contains(&c),
            19 => matches!(c, b'8' | b'9' | b'a' | b'b'),
            _ => c.is_ascii_digit() || (b'a'..=b'f').contains(&c),
        })
}

pub fn is_valid_sha256_prefixed(raw: &str) -> bool {
    raw.strip_prefix("sha256:")
        .is_some_and(|hex| hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
}

pub fn is_valid_oauth_redirect_path(raw: &str) -> bool {
    (raw == "/production" || raw.starts_with("/production/"))
        && raw.len() <= 512
        && !raw.bytes().any(|b| b <= 0x1f || b == 0x7f || b == b'\\')
}

pub fn check_project_access(pool: &PgRwPool, actor_id: &str, project_id: &str) -> Result<IntegrationProjectAccess, PgRwError> {
    let (actor, pid) = (actor_id.trim().to_string(), project_id.trim().to_string());
    if actor.is_empty() || pid.is_empty() { return Err(PgRwError::BadRequest(BAD_REQ_MSG.into())); }
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(CHECK_PROJECT_ACCESS_SQL, &[&pid, &actor]).await.map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()))?;
            let owner: Option<String> = row.try_get(1).map_err(decode_err)?;
            let role: Option<String> = row.try_get(2).map_err(decode_err)?;
            let status: Option<String> = row.try_get(3).map_err(decode_err)?;
            let user_status: Option<String> = row.try_get(4).map_err(decode_err)?;
            if user_status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden("활성 사용자 계정만 접근할 수 있어요.".into()));
            }
            let Some(owner_id) = owner else { return Err(PgRwError::Forbidden("이 제작 프로젝트를 볼 권한이 없어요.".into())); };
            if owner_id == actor {
                return Ok(IntegrationProjectAccess { view: true, edit: true, manage_members: true });
            }
            if status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden("이 제작 프로젝트를 볼 권한이 없어요.".into()));
            }
            match role.as_deref() {
                Some("admin") => Ok(IntegrationProjectAccess { view: true, edit: true, manage_members: true }),
                Some("editor") => Ok(IntegrationProjectAccess { view: true, edit: true, manage_members: false }),
                Some("commenter" | "viewer") => Ok(IntegrationProjectAccess { view: true, edit: false, manage_members: false }),
                _ => Err(PgRwError::Forbidden("이 제작 프로젝트를 볼 권한이 없어요.".into())),
            }
        })
    })
}

async fn check_daily_quota_tx(
    client: &PgRwClient<'_>,
    input: &BeginMutationInput,
    daily_quota: Option<(QuotaScope, i64, u64)>,
) -> Result<Option<BeginMutationOutcome>, PgRwError> {
    let Some((scope, limit, now_ms)) = daily_quota else { return Ok(None); };
    let day_start_iso = format_iso8601_utc((now_ms / 86_400_000) * 86_400_000);
    let used_row = match scope {
        QuotaScope::PerProject => client.query_opt(COUNT_PROJECT_MUTATIONS_SINCE_SQL, &[&input.project_id, &input.operation, &day_start_iso]).await,
        QuotaScope::PerProjectActor => client.query_opt(COUNT_ACTOR_MUTATIONS_SINCE_SQL, &[&input.project_id, &input.actor_user_id, &input.operation, &day_start_iso]).await,
    }.map_err(map_pg_err)?;
    let used: i64 = used_row
        .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?
        .try_get(0)
        .map_err(decode_err)?;
    if limit <= 0 || used >= limit {
        return Ok(Some(BeginMutationOutcome::DailyQuotaExceeded {
            limit,
            reset_at_iso: format_iso8601_utc(next_utc_midnight_ms(now_ms)),
        }));
    }
    Ok(None)
}

/// 외부 HTTP 호출 전에 영수증 `'pending'` 행을 선점·커밋한다(선택적 일일 한도 원자 검사 포함).
pub fn begin_mutation(
    pool: &PgRwPool,
    input: BeginMutationInput,
    daily_quota: Option<(QuotaScope, i64, u64)>,
) -> Result<BeginMutationOutcome, PgRwError> {
    let p_len = input.provider.trim().chars().count();
    let o_len = input.operation.trim().chars().count();
    if input.project_id.trim().is_empty()
        || input.actor_user_id.trim().is_empty()
        || !is_valid_mutation_uuid(&input.mutation_id)
        || !(1..=80).contains(&p_len)
        || !(1..=120).contains(&o_len)
        || !is_valid_sha256_prefixed(&input.request_digest)
    {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.execute(RECEIPT_ADVISORY_LOCK_SQL, &[&input.project_id]).await.map_err(map_pg_err)?;
            let client = PgRwClient::Tx(tx);
            if let Some(row) = tx
                .query_opt(LOCK_RECEIPT_FOR_UPDATE_SQL, &[&input.project_id, &input.actor_user_id, &input.mutation_id])
                .await
                .map_err(map_pg_err)?
            {
                let stored_digest: String = row.try_get(0).map_err(decode_err)?;
                let state: String = row.try_get(1).map_err(decode_err)?;
                let external_id: Option<String> = row.try_get(2).map_err(decode_err)?;
                let response: Option<Value> = row.try_get(3).map_err(decode_err)?;
                if !constant_time_eq(stored_digest.as_bytes(), input.request_digest.as_bytes()) {
                    return Err(PgRwError::Conflict {
                        code: Some("production_integration_mutation_conflict".into()),
                        message: "같은 외부 연동 요청 식별자가 다른 내용에 사용됐어요.".into(),
                        details: None,
                    });
                }
                if state == "succeeded" {
                    let resp = response.ok_or_else(|| PgRwError::Unavailable("성공 영수증 응답이 누락됐어요.".into()))?;
                    return Ok(BeginMutationOutcome::Replay { response: resp, external_id });
                }
                if state == "pending" || state == "uncertain" {
                    let (code, msg) = if state == "uncertain" {
                        ("production_integration_mutation_uncertain", "외부 서비스 처리 결과가 불확실해요. 공급자 상태를 확인한 뒤 재조정해 주세요.")
                    } else {
                        ("production_integration_mutation_pending", "같은 외부 연동 요청이 아직 처리 중이에요.")
                    };
                    return Err(PgRwError::Conflict {
                        code: Some(code.into()),
                        message: msg.into(),
                        details: Some(json!({ "state": state, "externalId": external_id })),
                    });
                }
                if let Some(exceeded) = check_daily_quota_tx(&client, &input, daily_quota).await? {
                    return Ok(exceeded);
                }
                tx.execute(RESET_FAILED_RECEIPT_SQL, &[&input.project_id, &input.actor_user_id, &input.mutation_id]).await.map_err(map_pg_err)?;
                return Ok(BeginMutationOutcome::Proceed);
            }
            if let Some(exceeded) = check_daily_quota_tx(&client, &input, daily_quota).await? {
                return Ok(exceeded);
            }
            let params: [&(dyn ToSql + Sync); 6] = [
                &input.project_id, &input.actor_user_id, &input.mutation_id,
                &input.provider, &input.operation, &input.request_digest,
            ];
            if tx.query_opt(INSERT_PENDING_RECEIPT_SQL, &params).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Conflict {
                    code: Some("production_integration_mutation_pending".into()),
                    message: "같은 외부 연동 요청이 아직 처리 중이에요.".into(),
                    details: None,
                });
            }
            Ok(BeginMutationOutcome::Proceed)
        })
    })
}

pub fn complete_mutation(
    pool: &PgRwPool,
    project_id: &str,
    actor_user_id: &str,
    mutation_id: &str,
    external_id: Option<&str>,
    response: Value,
) -> Result<(), PgRwError> {
    if !is_valid_mutation_uuid(mutation_id) || !response.is_object() {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let (pid, uid, mid, ext) = (project_id.to_string(), actor_user_id.to_string(), mutation_id.to_string(), external_id.map(str::to_string));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let params: [&(dyn ToSql + Sync); 5] = [&pid, &uid, &mid, &ext, &response];
            if tx.execute(COMPLETE_RECEIPT_SQL, &params).await.map_err(map_pg_err)? != 1 {
                return Err(PgRwError::Unavailable("외부 연동 영수증의 처리 중 잠금이 해제됐어요.".into()));
            }
            Ok(())
        })
    })
}

pub fn fail_mutation(
    pool: &PgRwPool,
    project_id: &str,
    actor_user_id: &str,
    mutation_id: &str,
    state: &str,
    error_code: &str,
    external_id: Option<&str>,
) -> Result<(), PgRwError> {
    if !is_valid_mutation_uuid(mutation_id) || !matches!(state, "failed" | "uncertain") {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let safe_code: String = redact_pg_error_text(error_code, "").chars().take(160).collect();
    if safe_code.trim().is_empty() { return Err(PgRwError::BadRequest(BAD_REQ_MSG.into())); }
    let (pid, uid, mid, st, ext) = (project_id.to_string(), actor_user_id.to_string(), mutation_id.to_string(), state.to_string(), external_id.map(str::to_string));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let params: [&(dyn ToSql + Sync); 6] = [&pid, &uid, &mid, &st, &ext, &safe_code];
            tx.execute(FAIL_RECEIPT_SQL, &params).await.map_err(map_pg_err)?;
            Ok(())
        })
    })
}

pub fn count_mutations_since(pool: &PgRwPool, project_id: &str, actor_user_id: &str, operation: &str, since_iso: &str) -> Result<i64, PgRwError> {
    if parse_iso8601_ms(since_iso).is_none() { return Err(PgRwError::BadRequest(BAD_REQ_MSG.into())); }
    let (pid, uid, op, since) = (project_id.to_string(), actor_user_id.to_string(), operation.to_string(), since_iso.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            client
                .query_opt(COUNT_ACTOR_MUTATIONS_SINCE_SQL, &[&pid, &uid, &op, &since])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?
                .try_get(0)
                .map_err(decode_err)
        })
    })
}

pub fn count_project_mutations_since(pool: &PgRwPool, project_id: &str, operation: &str, since_iso: &str) -> Result<i64, PgRwError> {
    if parse_iso8601_ms(since_iso).is_none() { return Err(PgRwError::BadRequest(BAD_REQ_MSG.into())); }
    let (pid, op, since) = (project_id.to_string(), operation.to_string(), since_iso.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            client
                .query_opt(COUNT_PROJECT_MUTATIONS_SINCE_SQL, &[&pid, &op, &since])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?
                .try_get(0)
                .map_err(decode_err)
        })
    })
}

fn parse_scopes(val: &Value) -> Vec<String> {
    val.as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect()
}

pub fn get_connection_ciphertext(pool: &PgRwPool, project_id: &str, actor_user_id: &str) -> Result<Option<ConnectionCiphertextRecord>, PgRwError> {
    let (pid, uid) = (project_id.to_string(), actor_user_id.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(GET_CONNECTION_CIPHERTEXT_SQL, &[&pid, &uid]).await.map_err(map_pg_err)? else { return Ok(None); };
            Ok(Some(ConnectionCiphertextRecord {
                ciphertext: row.try_get(0).map_err(decode_err)?,
                external_account_id: row.try_get(1).map_err(decode_err)?,
                scopes: parse_scopes(&row.try_get::<_, Value>(2).map_err(decode_err)?),
                expires_at_iso: row.try_get(3).map_err(decode_err)?,
            }))
        })
    })
}

pub fn get_connection_status(pool: &PgRwPool, project_id: &str, actor_user_id: &str) -> Result<ConnectionPublicStatus, PgRwError> {
    let (pid, uid) = (project_id.to_string(), actor_user_id.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(GET_CONNECTION_STATUS_SQL, &[&pid, &uid]).await.map_err(map_pg_err)? else {
                return Ok(ConnectionPublicStatus { connected: false, external_account_id: None, scopes: Vec::new(), expires_at_iso: None, updated_at_iso: None });
            };
            Ok(ConnectionPublicStatus {
                connected: true,
                external_account_id: row.try_get(0).map_err(decode_err)?,
                scopes: parse_scopes(&row.try_get::<_, Value>(1).map_err(decode_err)?),
                expires_at_iso: row.try_get(2).map_err(decode_err)?,
                updated_at_iso: row.try_get(3).map_err(decode_err)?,
            })
        })
    })
}

pub fn upsert_connection(pool: &PgRwPool, input: UpsertConnectionInput) -> Result<(), PgRwError> {
    if !(32..=16_384).contains(&input.ciphertext.len()) || input.expires_at_iso.as_deref().is_some_and(|s| parse_iso8601_ms(s).is_none()) {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let scopes_json = json!(input.scopes);
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let params: [&(dyn ToSql + Sync); 6] = [
                &input.project_id, &input.actor_user_id, &input.ciphertext,
                &input.external_account_id, &scopes_json, &input.expires_at_iso,
            ];
            tx.execute(UPSERT_CONNECTION_SQL, &params).await.map_err(map_pg_err)?;
            Ok(())
        })
    })
}

pub fn delete_connection(pool: &PgRwPool, project_id: &str, actor_user_id: &str) -> Result<bool, PgRwError> {
    let (pid, uid) = (project_id.to_string(), actor_user_id.to_string());
    pool.with_rw_tx(|tx| {
        Box::pin(async move { Ok(tx.execute(DELETE_CONNECTION_SQL, &[&pid, &uid]).await.map_err(map_pg_err)? > 0) })
    })
}

pub fn create_oauth_state(pool: &PgRwPool, input: CreateOauthStateInput) -> Result<(), PgRwError> {
    let exp_ms = parse_iso8601_ms(&input.expires_at_iso).ok_or_else(|| PgRwError::BadRequest(BAD_REQ_MSG.into()))?;
    if !is_valid_sha256_prefixed(&input.state_hash) || !is_valid_oauth_redirect_path(&input.redirect_path) || exp_ms <= unix_timestamp_ms() as i64 {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let params: [&(dyn ToSql + Sync); 5] = [
                &input.state_hash, &input.project_id, &input.actor_user_id, &input.redirect_path, &input.expires_at_iso,
            ];
            tx.execute(INSERT_OAUTH_STATE_SQL, &params).await.map_err(map_pg_err)?;
            Ok(())
        })
    })
}

/// OAuth state를 호출 계정 소유 조건(`actorUserId`)과 함께 원자적으로 소비·커밋한다.
pub fn consume_oauth_state(
    pool: &PgRwPool,
    state_hash: &str,
    actor_user_id: &str,
) -> Result<Option<OauthStateRecord>, PgRwError> {
    let actor = actor_user_id.trim().to_string();
    if !is_valid_sha256_prefixed(state_hash) || actor.is_empty() || actor.contains('\0') {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let hash = state_hash.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let Some(row) = tx
                .query_opt(CONSUME_OAUTH_STATE_SQL, &[&hash, &actor])
                .await
                .map_err(map_pg_err)?
            else {
                return Ok(None);
            };
            Ok(Some(OauthStateRecord {
                project_id: row.try_get(0).map_err(decode_err)?,
                actor_user_id: row.try_get(1).map_err(decode_err)?,
                redirect_path: row.try_get(2).map_err(decode_err)?,
            }))
        })
    })
}

#[cfg(test)]
pub(crate) fn assert_sequential_placeholders(sql: &str) {
    let bytes = sql.as_bytes();
    let (mut i, mut in_str, mut max_idx, mut seen) = (0, false, 0_usize, Vec::new());
    while i < bytes.len() {
        if bytes[i] == b'\'' { in_str = !in_str; i += 1; continue; }
        if !in_str && bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
            if end > start {
                let n: usize = sql[start..end].parse().unwrap();
                assert!(n >= 1, "zero placeholder in {sql}");
                max_idx = max_idx.max(n);
                seen.push(n);
            }
            i = end;
        } else { i += 1; }
    }
    for k in 1..=max_idx {
        assert!(seen.contains(&k), "missing placeholder ${k} in {sql}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const READ_ONLY_SQL: &[&str] = &[
        CHECK_PROJECT_ACCESS_SQL, COUNT_ACTOR_MUTATIONS_SINCE_SQL,
        COUNT_PROJECT_MUTATIONS_SINCE_SQL, GET_CONNECTION_CIPHERTEXT_SQL,
        GET_CONNECTION_STATUS_SQL,
    ];
    const WRITE_SQL: &[&str] = &[
        RECEIPT_ADVISORY_LOCK_SQL, INSERT_PENDING_RECEIPT_SQL, LOCK_RECEIPT_FOR_UPDATE_SQL,
        RESET_FAILED_RECEIPT_SQL, COMPLETE_RECEIPT_SQL, FAIL_RECEIPT_SQL,
        UPSERT_CONNECTION_SQL, DELETE_CONNECTION_SQL, INSERT_OAUTH_STATE_SQL,
        CONSUME_OAUTH_STATE_SQL,
    ];

    #[test]
    fn sql_hygiene_secret_redaction_and_validation() {
        let forbidden_ddl = ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP TRIGGER", "TRUNCATE", "REVOKE ", "GRANT "];
        let ro_forbidden = ["FOR UPDATE", "FOR SHARE", "PG_ADVISORY_XACT_LOCK", "INSERT ", "UPDATE ", "DELETE "];
        for sql in READ_ONLY_SQL.iter().chain(WRITE_SQL.iter()) {
            let up = sql.to_ascii_uppercase();
            for pat in forbidden_ddl { assert!(!up.contains(pat), "DDL {pat} found in {sql}"); }
            assert_sequential_placeholders(sql);
        }
        for sql in READ_ONLY_SQL {
            let up = sql.to_ascii_uppercase();
            for pat in ro_forbidden { assert!(!up.contains(pat), "RO query contains {pat}: {sql}"); }
        }
        assert!(!GET_CONNECTION_STATUS_SQL.contains("ciphertext"));
        let conn = ConnectionCiphertextRecord {
            ciphertext: "super-secret-encrypted-blob-1234567890".into(),
            external_account_id: Some("acct-1".into()),
            scopes: vec!["openid".into()],
            expires_at_iso: None,
        };
        assert!(!format!("{conn:?}").contains("super-secret"));
        let status = ConnectionPublicStatus {
            connected: true, external_account_id: Some("acct-1".into()),
            scopes: vec!["openid".into()], expires_at_iso: None, updated_at_iso: None,
        };
        assert!(!status.to_json().to_string().contains("ciphertext"));
        assert!(is_valid_oauth_redirect_path("/production/p1/integrations"));
        assert!(!is_valid_oauth_redirect_path("/other"));
        assert!(is_valid_mutation_uuid("01234567-89ab-4def-8abc-0123456789ab"));
        assert!(!is_valid_mutation_uuid("01234567-89ab-0def-8abc-0123456789ab"));
    }
}
