#![forbid(unsafe_code)]
//! 웹 푸시 구독(`0054` `production_push_subscription`) PG17 직접 저장소.
//!
//! - 프로젝트 단위 자문 잠금 `hashtextextended('production-push-subscription:' || projectId, 0)`으로 상한을 직렬화한다.
//! - `PushSubscriptionRecord`의 `Debug`는 `endpoint`·`p256dh`·`auth`를 마스킹하며,
//!   사용자용 요약 조회(`list_push_subscription_summaries_for_actor`)는 키 재료를 조회조차 하지 않는다.

use std::fmt;

use serde_json::{json, Value};
use tokio_postgres::types::ToSql;

use crate::pg_rw::production_collaboration::integrations_store::{
    decode_err, is_valid_sha256_prefixed, map_pg_err, BAD_REQ_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const PUSH_SUBSCRIPTION_ADVISORY_LOCK_SQL: &str =
    "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-push-subscription:' || $1::text, 0))";

const PUSH_SUBSCRIPTION_COUNTS_SQL: &str = r#"SELECT
  count(*)::bigint,
  count(*) FILTER (WHERE "actorUserId" = $2::text)::bigint,
  count(*) FILTER (WHERE "actorUserId" = $2::text AND "endpointHash" = $3::text)::bigint
FROM public."production_push_subscription"
WHERE "projectId" = $1::text"#;
const SELECT_OLDEST_OWN_PUSH_SQL: &str = r#"SELECT "endpointHash"::text
FROM public."production_push_subscription"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text
ORDER BY "updatedAt" ASC, "createdAt" ASC, "endpointHash" ASC
LIMIT 1"#;
const DELETE_PUSH_SUBSCRIPTION_SQL: &str = r#"DELETE FROM public."production_push_subscription"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "endpointHash" = $3::text"#;
const DELETE_PUSH_BY_HASH_SQL: &str =
    r#"DELETE FROM public."production_push_subscription" WHERE "endpointHash" = $1::text"#;
const UPSERT_PUSH_SUBSCRIPTION_SQL: &str = r#"INSERT INTO public."production_push_subscription"
  ("projectId", "actorUserId", "endpointHash", "endpoint", "p256dh", "auth", "expirationTime")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bigint)
ON CONFLICT ("projectId", "actorUserId", "endpointHash") DO UPDATE SET
  "endpoint" = EXCLUDED."endpoint",
  "p256dh" = EXCLUDED."p256dh",
  "auth" = EXCLUDED."auth",
  "expirationTime" = EXCLUDED."expirationTime",
  "updatedAt" = now()"#;
const LIST_PUSH_SUBSCRIPTIONS_SQL: &str = r#"SELECT "projectId"::text, "actorUserId"::text,
  "endpointHash"::text, "endpoint"::text, "p256dh"::text, "auth"::text, "expirationTime",
  count(*) OVER ()::bigint
FROM public."production_push_subscription"
WHERE "projectId" = $1::text
ORDER BY "updatedAt" DESC, "endpointHash" ASC
LIMIT $2::bigint"#;
const LIST_PUSH_SUMMARIES_FOR_ACTOR_SQL: &str = r#"SELECT "endpointHash"::text, "expirationTime",
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public."production_push_subscription"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text
ORDER BY "updatedAt" DESC, "endpointHash" ASC
LIMIT 100"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PushSubscriptionLimits {
    pub max_per_project: i64,
    pub max_per_user: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PushWriteDecision {
    Write,
    ReplaceOldestOwn,
    Reject { limit: i64 },
}

#[derive(Clone, PartialEq, Eq)]
pub struct PushSubscriptionRecord {
    pub project_id: String,
    pub actor_user_id: String,
    pub endpoint_hash: String,
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
    pub expiration_time: Option<i64>,
}

impl fmt::Debug for PushSubscriptionRecord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PushSubscriptionRecord")
            .field("project_id", &self.project_id)
            .field("actor_user_id", &self.actor_user_id)
            .field("endpoint_hash", &self.endpoint_hash)
            .field("endpoint", &"[REDACTED]")
            .field("p256dh", &"[REDACTED]")
            .field("auth", &"[REDACTED]")
            .field("expiration_time", &self.expiration_time)
            .finish()
    }
}

#[derive(Debug, Clone)]
pub struct PushSubscriptionBatch {
    pub subscriptions: Vec<PushSubscriptionRecord>,
    pub omitted: i64,
}

pub fn evaluate_push_subscription_limits(
    already_registered: bool,
    project_count: i64,
    user_count: i64,
    limits: PushSubscriptionLimits,
) -> PushWriteDecision {
    if already_registered { return PushWriteDecision::Write; }
    if user_count >= limits.max_per_user { return PushWriteDecision::ReplaceOldestOwn; }
    if project_count >= limits.max_per_project { return PushWriteDecision::Reject { limit: limits.max_per_project }; }
    PushWriteDecision::Write
}

pub fn upsert_push_subscription(
    pool: &PgRwPool,
    input: PushSubscriptionRecord,
    limits: PushSubscriptionLimits,
) -> Result<(), PgRwError> {
    if !is_valid_sha256_prefixed(&input.endpoint_hash)
        || !input.endpoint.starts_with("https://")
        || input.endpoint.len() > 4_096
        || !(32..=512).contains(&input.p256dh.len())
        || !(8..=256).contains(&input.auth.len())
        || input.expiration_time.is_some_and(|t| t < 0)
    {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.execute(PUSH_SUBSCRIPTION_ADVISORY_LOCK_SQL, &[&input.project_id]).await.map_err(map_pg_err)?;
            let counts = tx
                .query_one(PUSH_SUBSCRIPTION_COUNTS_SQL, &[&input.project_id, &input.actor_user_id, &input.endpoint_hash])
                .await
                .map_err(map_pg_err)?;
            let project_count: i64 = counts.try_get(0).map_err(decode_err)?;
            let user_count: i64 = counts.try_get(1).map_err(decode_err)?;
            let registered: i64 = counts.try_get(2).map_err(decode_err)?;
            match evaluate_push_subscription_limits(registered > 0, project_count, user_count, limits) {
                PushWriteDecision::Reject { limit } => {
                    return Err(PgRwError::Conflict {
                        code: Some("production_push_subscription_limit".into()),
                        message: format!("이 프로젝트에 등록할 수 있는 알림 기기가 가득 찼어요(최대 {limit}대). 쓰지 않는 기기의 알림이 정리된 뒤 다시 시도해 주세요."),
                        details: Some(json!({ "scope": "project", "limit": limit })),
                    });
                }
                PushWriteDecision::ReplaceOldestOwn => {
                    if let Some(oldest) = tx
                        .query_opt(SELECT_OLDEST_OWN_PUSH_SQL, &[&input.project_id, &input.actor_user_id])
                        .await
                        .map_err(map_pg_err)?
                    {
                        let old_hash: String = oldest.try_get(0).map_err(decode_err)?;
                        tx.execute(DELETE_PUSH_SUBSCRIPTION_SQL, &[&input.project_id, &input.actor_user_id, &old_hash])
                            .await
                            .map_err(map_pg_err)?;
                    }
                }
                PushWriteDecision::Write => {}
            }
            let params: [&(dyn ToSql + Sync); 7] = [
                &input.project_id, &input.actor_user_id, &input.endpoint_hash,
                &input.endpoint, &input.p256dh, &input.auth, &input.expiration_time,
            ];
            tx.execute(UPSERT_PUSH_SUBSCRIPTION_SQL, &params).await.map_err(map_pg_err)?;
            Ok(())
        })
    })
}

pub fn delete_push_subscription(pool: &PgRwPool, project_id: &str, actor_user_id: &str, endpoint_hash: &str) -> Result<bool, PgRwError> {
    if !is_valid_sha256_prefixed(endpoint_hash) { return Err(PgRwError::BadRequest(BAD_REQ_MSG.into())); }
    let (pid, uid, hash) = (project_id.to_string(), actor_user_id.to_string(), endpoint_hash.to_string());
    pool.with_rw_tx(|tx| {
        Box::pin(async move { Ok(tx.execute(DELETE_PUSH_SUBSCRIPTION_SQL, &[&pid, &uid, &hash]).await.map_err(map_pg_err)? > 0) })
    })
}

pub fn delete_push_subscription_by_hash(pool: &PgRwPool, endpoint_hash: &str) -> Result<bool, PgRwError> {
    if !is_valid_sha256_prefixed(endpoint_hash) { return Err(PgRwError::BadRequest(BAD_REQ_MSG.into())); }
    let hash = endpoint_hash.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move { Ok(tx.execute(DELETE_PUSH_BY_HASH_SQL, &[&hash]).await.map_err(map_pg_err)? > 0) })
    })
}

pub fn list_push_subscriptions(pool: &PgRwPool, project_id: &str, limit: i64) -> Result<PushSubscriptionBatch, PgRwError> {
    let (pid, bounded) = (project_id.to_string(), limit.clamp(1, 1_000));
    pool.with_query_client(|client| {
        Box::pin(async move {
            let rows = client.query(LIST_PUSH_SUBSCRIPTIONS_SQL, &[&pid, &bounded]).await.map_err(map_pg_err)?;
            let total: i64 = rows.first().map(|r| r.try_get(7)).transpose().map_err(decode_err)?.unwrap_or(0);
            let mut subscriptions = Vec::with_capacity(rows.len());
            for row in rows {
                subscriptions.push(PushSubscriptionRecord {
                    project_id: row.try_get(0).map_err(decode_err)?,
                    actor_user_id: row.try_get(1).map_err(decode_err)?,
                    endpoint_hash: row.try_get(2).map_err(decode_err)?,
                    endpoint: row.try_get(3).map_err(decode_err)?,
                    p256dh: row.try_get(4).map_err(decode_err)?,
                    auth: row.try_get(5).map_err(decode_err)?,
                    expiration_time: row.try_get(6).map_err(decode_err)?,
                });
            }
            let omitted = total.saturating_sub(subscriptions.len() as i64);
            Ok(PushSubscriptionBatch { subscriptions, omitted })
        })
    })
}

pub fn list_push_subscription_summaries_for_actor(pool: &PgRwPool, project_id: &str, actor_user_id: &str) -> Result<Vec<Value>, PgRwError> {
    let (pid, uid) = (project_id.to_string(), actor_user_id.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            let rows = client.query(LIST_PUSH_SUMMARIES_FOR_ACTOR_SQL, &[&pid, &uid]).await.map_err(map_pg_err)?;
            rows.into_iter().map(|r| Ok(json!({
                "endpointHash": r.try_get::<_, String>(0).map_err(decode_err)?,
                "expirationTime": r.try_get::<_, Option<i64>>(1).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(2).map_err(decode_err)?,
            }))).collect()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::production_collaboration::integrations_store::assert_sequential_placeholders;

    const READ_ONLY_SQL: &[&str] = &[LIST_PUSH_SUBSCRIPTIONS_SQL, LIST_PUSH_SUMMARIES_FOR_ACTOR_SQL];
    const WRITE_SQL: &[&str] = &[
        PUSH_SUBSCRIPTION_ADVISORY_LOCK_SQL, PUSH_SUBSCRIPTION_COUNTS_SQL,
        SELECT_OLDEST_OWN_PUSH_SQL, DELETE_PUSH_SUBSCRIPTION_SQL,
        DELETE_PUSH_BY_HASH_SQL, UPSERT_PUSH_SUBSCRIPTION_SQL,
    ];

    #[test]
    fn push_sql_hygiene_advisory_lock_redaction_and_limits() {
        assert!(PUSH_SUBSCRIPTION_ADVISORY_LOCK_SQL.contains("hashtextextended('production-push-subscription:' || $1::text, 0)"));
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
        assert!(!LIST_PUSH_SUMMARIES_FOR_ACTOR_SQL.contains("p256dh") && !LIST_PUSH_SUMMARIES_FOR_ACTOR_SQL.contains("\"auth\""));
        let sub = PushSubscriptionRecord {
            project_id: "p1".into(), actor_user_id: "u1".into(),
            endpoint_hash: format!("sha256:{}", "a".repeat(64)),
            endpoint: "https://fcm.googleapis.com/secret-token".into(),
            p256dh: "p256dh-secret-key-material-0123456789".into(),
            auth: "auth-secret-material".into(), expiration_time: None,
        };
        let dbg = format!("{sub:?}");
        assert!(!dbg.contains("secret-token") && !dbg.contains("p256dh-secret") && !dbg.contains("auth-secret"));
        assert_eq!(evaluate_push_subscription_limits(true, 200, 10, PushSubscriptionLimits { max_per_project: 200, max_per_user: 10 }), PushWriteDecision::Write);
        assert_eq!(evaluate_push_subscription_limits(false, 200, 10, PushSubscriptionLimits { max_per_project: 200, max_per_user: 10 }), PushWriteDecision::ReplaceOldestOwn);
        assert_eq!(evaluate_push_subscription_limits(false, 200, 2, PushSubscriptionLimits { max_per_project: 200, max_per_user: 10 }), PushWriteDecision::Reject { limit: 200 });
    }
}
