//! `public.production_operation_policy*` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `OperationPolicyRepository` 패리티).
//!
//! 최소 권한 ACL 계약:
//! - `public.production_operation_policy`: `SELECT`, `UPDATE (revision, payload, updated_at)` 전용 (`INSERT`/`DELETE`/`UPDATE(id)` 금지).
//! - `public.production_operation_policy_audit`: `SELECT`, `INSERT` 전용 (`UPDATE`/`DELETE` 금지).
//! - `public.production_operation_policy_receipt`: `SELECT`, `INSERT` 전용 (`UPDATE`/`DELETE` 금지).
//! - 런타임 DDL(`CREATE TABLE` 등) 금지, `id=1` 누락·오류 draft 시 revision 0을 만들지 않고 503 반환.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::operation_policy_logic::{
    build_operation_policy_preview, policy_digest, resolve_operation_policy,
    validate_operation_policy_draft,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::storage_domain_types::{OperationPolicyApplyInput, OperationPolicyStateRecord};

pub const POLICY_NOT_READY_MESSAGE: &str = "운영 정책이 준비되지 않았어요. 관리자에게 문의해주세요.";
pub const LOGIN_REQUIRED_MESSAGE: &str = "로그인이 필요해요.";
pub const ADMIN_REQUIRED_MESSAGE: &str = "운영 모드는 서비스 관리자만 관리할 수 있어요.";
pub const REVISION_CONFLICT_MESSAGE: &str =
    "다른 관리자가 설정을 변경했어요. 최신 내용을 다시 확인해주세요.";
pub const MUTATION_CONFLICT_MESSAGE: &str = "같은 요청 ID의 내용이 달라요.";
pub const DIGEST_MISMATCH_MESSAGE: &str = "변경 내용을 다시 미리 확인해주세요.";
pub const INVALID_POLICY_FORMAT_MESSAGE: &str = "운영 정책의 형식과 한도를 확인해주세요.";

const SELECT_ACTIVE_USER_SQL: &str =
    r#"SELECT "id"::text FROM "user" WHERE "id" = $1 AND "status" = 'active' LIMIT 1"#;
const REQUIRE_ADMIN_SQL: &str =
    r#"SELECT "role"::text FROM "user" WHERE "id" = $1 AND "status" = 'active' FOR SHARE"#;
const LOAD_POLICY_SQL: &str = r#"SELECT revision::int4, payload,
       to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_operation_policy WHERE id = 1"#;
const LOAD_POLICY_FOR_UPDATE_SQL: &str = r#"SELECT revision::int4, payload,
       to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_operation_policy WHERE id = 1 FOR UPDATE"#;
const LIST_AUDIT_SQL: &str = r#"SELECT revision::int4, actor_user_id::text, reason::text,
       to_char((occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_operation_policy_audit ORDER BY revision DESC LIMIT 30"#;
const SELECT_RECEIPT_SQL: &str = r#"SELECT request_digest::text, accepted_revision::int4
FROM public.production_operation_policy_receipt
WHERE actor_user_id = $1 AND mutation_id = $2::text::uuid"#;
const UPDATE_POLICY_SQL: &str = r#"UPDATE public.production_operation_policy
SET revision = $1, payload = $2::jsonb, updated_at = now() WHERE id = 1"#;
const INSERT_AUDIT_SQL: &str = r#"INSERT INTO public.production_operation_policy_audit
  (revision, actor_user_id, reason, before_digest, after_digest)
VALUES ($1, $2, $3, $4, $5)"#;
const INSERT_RECEIPT_SQL: &str = r#"INSERT INTO public.production_operation_policy_receipt
  (actor_user_id, mutation_id, request_digest, accepted_revision)
VALUES ($1, $2::text::uuid, $3, $4)"#;

#[derive(Debug, Clone, PartialEq, Eq)]
struct ReceiptRow {
    request_digest: String,
    accepted_revision: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum ReceiptCheckOutcome {
    Proceed,
    ReplayAccepted { accepted_revision: i64 },
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        if matches!(db_err.code().code(), "23514" | "22P02") {
            return PgRwError::BadRequest(INVALID_POLICY_FORMAT_MESSAGE.into());
        }
    }
    PgRwError::Unavailable(err.to_string())
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(format!("row decode error: {err}"))
}

fn validate_loaded_policy(
    revision: i32,
    payload: Option<Value>,
    updated_at: String,
) -> Result<OperationPolicyStateRecord, PgRwError> {
    if revision < 0 {
        return Err(PgRwError::Unavailable(POLICY_NOT_READY_MESSAGE.into()));
    }
    let Some(payload) = payload else {
        return Err(PgRwError::Unavailable(POLICY_NOT_READY_MESSAGE.into()));
    };
    let draft = validate_operation_policy_draft(&payload)
        .map_err(|_| PgRwError::Unavailable(POLICY_NOT_READY_MESSAGE.into()))?;
    Ok(OperationPolicyStateRecord {
        revision: i64::from(revision),
        draft,
        updated_at,
    })
}

fn parse_policy_row(row: Option<Row>) -> Result<OperationPolicyStateRecord, PgRwError> {
    let Some(row) = row else {
        return Err(PgRwError::Unavailable(POLICY_NOT_READY_MESSAGE.into()));
    };
    let revision: i32 = row.try_get(0).map_err(decode_err)?;
    let payload: Option<Value> = row.try_get(1).map_err(decode_err)?;
    let updated_at: String = row.try_get(2).map_err(decode_err)?;
    validate_loaded_policy(revision, payload, updated_at)
}

fn check_receipt_outcome(
    previous: Option<&ReceiptRow>,
    request_digest: &str,
) -> Result<ReceiptCheckOutcome, PgRwError> {
    let Some(prev) = previous else {
        return Ok(ReceiptCheckOutcome::Proceed);
    };
    if prev.request_digest != request_digest {
        return Err(PgRwError::Conflict {
            code: Some("MUTATION_ID_CONFLICT".into()),
            message: MUTATION_CONFLICT_MESSAGE.into(),
            details: None,
        });
    }
    Ok(ReceiptCheckOutcome::ReplayAccepted {
        accepted_revision: prev.accepted_revision,
    })
}

fn evaluate_preview(
    record: &OperationPolicyStateRecord,
    expected_revision: i64,
    draft: &Value,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    if record.revision != expected_revision {
        return Err(PgRwError::Conflict {
            code: Some("operation_policy_conflict".into()),
            message: REVISION_CONFLICT_MESSAGE.into(),
            details: Some(json!({ "currentRevision": record.revision })),
        });
    }
    Ok(build_operation_policy_preview(
        record,
        draft,
        fingerprint,
        now_ms,
    ))
}

fn validate_apply_preview(preview: &Value, preview_digest: &str) -> Result<(), PgRwError> {
    let blocked_reasons: Vec<&str> = preview
        .get("blockedReasons")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    if !blocked_reasons.is_empty() {
        return Err(PgRwError::Conflict {
            code: Some("license_review_required".into()),
            message: blocked_reasons.join(" "),
            details: None,
        });
    }
    if preview.get("digest").and_then(Value::as_str) != Some(preview_digest) {
        return Err(PgRwError::Conflict {
            code: Some("DIGEST_MISMATCH".into()),
            message: DIGEST_MISMATCH_MESSAGE.into(),
            details: None,
        });
    }
    Ok(())
}

fn checked_next_revision(current: i64) -> Result<i32, PgRwError> {
    current
        .checked_add(1)
        .filter(|&n| n >= 0)
        .and_then(|n| i32::try_from(n).ok())
        .ok_or_else(|| PgRwError::Unavailable(POLICY_NOT_READY_MESSAGE.into()))
}

async fn require_active_user_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    let row = client
        .query_opt(SELECT_ACTIVE_USER_SQL, &[&actor_id])
        .await
        .map_err(map_pg_error)?;
    if row.is_none() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MESSAGE.into()));
    }
    Ok(())
}

async fn require_admin_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    let row = tx
        .query_opt(REQUIRE_ADMIN_SQL, &[&actor_id])
        .await
        .map_err(map_pg_error)?;
    let Some(row) = row else {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MESSAGE.into()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    if role.as_deref() != Some("admin") {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MESSAGE.into()));
    }
    Ok(())
}

async fn load_policy_client(
    client: &PgRwClient<'_>,
) -> Result<OperationPolicyStateRecord, PgRwError> {
    parse_policy_row(
        client
            .query_opt(LOAD_POLICY_SQL, &[])
            .await
            .map_err(map_pg_error)?,
    )
}

async fn load_policy_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    for_update: bool,
) -> Result<OperationPolicyStateRecord, PgRwError> {
    let sql = if for_update {
        LOAD_POLICY_FOR_UPDATE_SQL
    } else {
        LOAD_POLICY_SQL
    };
    parse_policy_row(tx.query_opt(sql, &[]).await.map_err(map_pg_error)?)
}

async fn list_audit_tx(tx: &deadpool_postgres::Transaction<'_>) -> Result<Vec<Value>, PgRwError> {
    let rows = tx.query(LIST_AUDIT_SQL, &[]).await.map_err(map_pg_error)?;
    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let revision: i32 = row.try_get(0).map_err(decode_err)?;
        let actor_user_id: String = row.try_get(1).map_err(decode_err)?;
        let reason: String = row.try_get(2).map_err(decode_err)?;
        let occurred_at: String = row.try_get(3).map_err(decode_err)?;
        items.push(json!({
            "revision": i64::from(revision),
            "actorUserId": actor_user_id,
            "reason": reason,
            "occurredAt": occurred_at,
        }));
    }
    Ok(items)
}

async fn find_receipt_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_user_id: &str,
    mutation_id: &str,
) -> Result<Option<ReceiptRow>, PgRwError> {
    let Some(row) = tx
        .query_opt(SELECT_RECEIPT_SQL, &[&actor_user_id, &mutation_id])
        .await
        .map_err(map_pg_error)?
    else {
        return Ok(None);
    };
    let request_digest: String = row.try_get(0).map_err(decode_err)?;
    let accepted_revision: i32 = row.try_get(1).map_err(decode_err)?;
    Ok(Some(ReceiptRow {
        request_digest,
        accepted_revision: i64::from(accepted_revision),
    }))
}

pub fn get_public_policy(
    pool: &PgRwPool,
    actor_id: &str,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    if actor_id.trim().is_empty() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MESSAGE.into()));
    }
    let actor = actor_id.to_string();
    let fp = fingerprint.map(str::to_string);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user_client(&client, &actor).await?;
            let record = load_policy_client(&client).await?;
            Ok(resolve_operation_policy(&record, fp.as_deref(), now_ms))
        })
    })
}

pub fn get_admin_policy(
    pool: &PgRwPool,
    actor_id: &str,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    if actor_id.trim().is_empty() {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MESSAGE.into()));
    }
    let actor = actor_id.to_string();
    let fp = fingerprint.map(str::to_string);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_tx(tx, &actor).await?;
            let policy = load_policy_tx(tx, false).await?;
            let audit = list_audit_tx(tx).await?;
            let effective = resolve_operation_policy(&policy, fp.as_deref(), now_ms);
            Ok(json!({
                "policy": policy,
                "effective": effective,
                "runtimeFingerprint": fp,
                "audit": audit,
            }))
        })
    })
}

pub fn preview_policy(
    pool: &PgRwPool,
    actor_id: &str,
    expected_revision: i64,
    draft: Value,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    if actor_id.trim().is_empty() {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MESSAGE.into()));
    }
    let actor = actor_id.to_string();
    let fp = fingerprint.map(str::to_string);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_tx(tx, &actor).await?;
            let record = load_policy_tx(tx, false).await?;
            evaluate_preview(&record, expected_revision, &draft, fp.as_deref(), now_ms)
        })
    })
}

pub fn apply_policy(
    pool: &PgRwPool,
    input: OperationPolicyApplyInput,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    if input.actor_user_id.trim().is_empty() {
        return Err(PgRwError::Forbidden(ADMIN_REQUIRED_MESSAGE.into()));
    }
    if !(0..=2_147_483_646).contains(&input.expected_revision) {
        return Err(PgRwError::BadRequest(INVALID_POLICY_FORMAT_MESSAGE.into()));
    }
    let fp = fingerprint.map(str::to_string);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_tx(tx, &input.actor_user_id).await?;
            let record = load_policy_tx(tx, true).await?;
            let previous = find_receipt_tx(tx, &input.actor_user_id, &input.mutation_id).await?;
            if let ReceiptCheckOutcome::ReplayAccepted { accepted_revision } =
                check_receipt_outcome(previous.as_ref(), &input.request_digest)?
            {
                return Ok(json!({ "acceptedRevision": accepted_revision }));
            }
            let preview = evaluate_preview(
                &record,
                input.expected_revision,
                &input.draft,
                fp.as_deref(),
                now_ms,
            )?;
            validate_apply_preview(&preview, &input.preview_digest)?;
            let next_rev_i32 = checked_next_revision(record.revision)?;
            let before_digest = policy_digest(&record.draft);
            let after_digest = policy_digest(&input.draft);
            let updated_rows = tx
                .execute(UPDATE_POLICY_SQL, &[&next_rev_i32, &input.draft])
                .await
                .map_err(map_pg_error)?;
            if updated_rows != 1 {
                return Err(PgRwError::Unavailable(POLICY_NOT_READY_MESSAGE.into()));
            }
            tx.execute(
                INSERT_AUDIT_SQL,
                &[
                    &next_rev_i32,
                    &input.actor_user_id,
                    &input.reason,
                    &before_digest,
                    &after_digest,
                ],
            )
            .await
            .map_err(map_pg_error)?;
            tx.execute(
                INSERT_RECEIPT_SQL,
                &[
                    &input.actor_user_id,
                    &input.mutation_id,
                    &input.request_digest,
                    &next_rev_i32,
                ],
            )
            .await
            .map_err(map_pg_error)?;
            Ok(json!({ "acceptedRevision": i64::from(next_rev_i32) }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::operation_policy_logic::initial_operation_policy;

    const ALL_SQL: [&str; 9] = [
        SELECT_ACTIVE_USER_SQL,
        REQUIRE_ADMIN_SQL,
        LOAD_POLICY_SQL,
        LOAD_POLICY_FOR_UPDATE_SQL,
        LIST_AUDIT_SQL,
        SELECT_RECEIPT_SQL,
        UPDATE_POLICY_SQL,
        INSERT_AUDIT_SQL,
        INSERT_RECEIPT_SQL,
    ];

    #[test]
    fn enforces_least_privilege_acl_and_zero_runtime_ddl() {
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            assert!(!u.contains("CREATE TABLE") && !u.contains("ALTER TABLE"));
            assert!(!u.contains("DROP TABLE") && !u.contains("DELETE FROM"));
            assert!(!u.contains("INSERT INTO PUBLIC.PRODUCTION_OPERATION_POLICY "));
            assert!(!u.contains("INSERT INTO PUBLIC.PRODUCTION_OPERATION_POLICY("));
            assert!(!u.contains("UPDATE PUBLIC.PRODUCTION_OPERATION_POLICY_AUDIT"));
            assert!(!u.contains("UPDATE PUBLIC.PRODUCTION_OPERATION_POLICY_RECEIPT"));
            if sql != UPDATE_POLICY_SQL {
                assert!(!u.contains("UPDATE PUBLIC.PRODUCTION_OPERATION_POLICY"));
            }
        }
        let upd = UPDATE_POLICY_SQL.to_ascii_uppercase();
        assert!(upd.starts_with("UPDATE PUBLIC.PRODUCTION_OPERATION_POLICY\n"));
        assert!(upd.contains("SET REVISION = $1, PAYLOAD = $2::JSONB, UPDATED_AT = NOW()"));
        assert!(!upd.contains("SET ID") && !upd.contains(", ID ="));
        assert!(REQUIRE_ADMIN_SQL.contains("FOR SHARE"));
        assert!(LOAD_POLICY_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(LOAD_POLICY_SQL.contains("AT TIME ZONE 'UTC'"));
        assert!(LIST_AUDIT_SQL.contains("ORDER BY revision DESC LIMIT 30"));
        assert!(LIST_AUDIT_SQL.contains("AT TIME ZONE 'UTC'"));
        assert!(SELECT_RECEIPT_SQL.contains("$2::text::uuid"));
        assert!(INSERT_RECEIPT_SQL.contains("$2::text::uuid"));
    }

    #[test]
    fn missing_or_invalid_policy_row_returns_503_without_fabricating_revision_zero() {
        let not_ready = PgRwError::Unavailable(POLICY_NOT_READY_MESSAGE.into());
        let ts = "2026-12-27T00:00:00.000Z".to_string();
        assert_eq!(parse_policy_row(None).unwrap_err(), not_ready);
        assert_eq!(validate_loaded_policy(0, None, ts.clone()).unwrap_err(), not_ready);
        assert_eq!(
            validate_loaded_policy(0, Some(json!({ "schemaVersion": 99 })), ts.clone())
                .unwrap_err(),
            not_ready
        );
        assert_eq!(
            validate_loaded_policy(-1, Some(initial_operation_policy()), ts.clone()).unwrap_err(),
            not_ready
        );
        let valid =
            validate_loaded_policy(3, Some(initial_operation_policy()), ts).unwrap();
        assert_eq!(valid.revision, 3);
        assert!(checked_next_revision(i32::MAX as i64).is_err());
        assert_eq!(checked_next_revision(2_147_483_646).unwrap(), i32::MAX);
    }

    #[test]
    fn enforces_receipt_replay_revision_conflict_blocker_and_digest_shapes() {
        let prev = ReceiptRow {
            request_digest: "a".repeat(64),
            accepted_revision: 7,
        };
        assert_eq!(
            check_receipt_outcome(Some(&prev), &"a".repeat(64)).unwrap(),
            ReceiptCheckOutcome::ReplayAccepted {
                accepted_revision: 7
            }
        );
        assert_eq!(
            check_receipt_outcome(Some(&prev), &"b".repeat(64)).unwrap_err(),
            PgRwError::Conflict {
                code: Some("MUTATION_ID_CONFLICT".into()),
                message: MUTATION_CONFLICT_MESSAGE.into(),
                details: None,
            }
        );
        assert_eq!(
            check_receipt_outcome(None, &"a".repeat(64)).unwrap(),
            ReceiptCheckOutcome::Proceed
        );

        let record = OperationPolicyStateRecord {
            revision: 4,
            draft: initial_operation_policy(),
            updated_at: "2026-12-27T00:00:00.000Z".into(),
        };
        assert_eq!(
            evaluate_preview(&record, 3, &initial_operation_policy(), None, 1_700_000_000_000)
                .unwrap_err(),
            PgRwError::Conflict {
                code: Some("operation_policy_conflict".into()),
                message: REVISION_CONFLICT_MESSAGE.into(),
                details: Some(json!({ "currentRevision": 4 })),
            }
        );

        let mut paid_draft = initial_operation_policy();
        paid_draft["mode"] = json!("paid");
        let paid_preview =
            evaluate_preview(&record, 4, &paid_draft, None, 1_700_000_000_000).unwrap();
        let paid_digest = paid_preview["digest"].as_str().unwrap();
        assert!(matches!(
            validate_apply_preview(&paid_preview, paid_digest).unwrap_err(),
            PgRwError::Conflict { code: Some(ref c), .. } if c == "license_review_required"
        ));

        let free_preview =
            evaluate_preview(&record, 4, &initial_operation_policy(), None, 1_700_000_000_000)
                .unwrap();
        assert_eq!(
            validate_apply_preview(&free_preview, &"0".repeat(64)).unwrap_err(),
            PgRwError::Conflict {
                code: Some("DIGEST_MISMATCH".into()),
                message: DIGEST_MISMATCH_MESSAGE.into(),
                details: None,
            }
        );
        assert!(validate_apply_preview(&free_preview, free_preview["digest"].as_str().unwrap()).is_ok());
    }
}
