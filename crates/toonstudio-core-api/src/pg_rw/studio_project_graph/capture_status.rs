#![forbid(unsafe_code)]
//! `POST /api/studio-project-graph/review-captures/status` 전용 PG17 조회 저장소.
//!
//! - 일반 편집 권한(`edit`) 요청은 비잠금 읽기(`read_capture_status_ro`)로 확인한다.
//! - `writeContext`가 포함된 제한 편집 요청은 트랜잭션 안에서 `capture_scoped_write` 현재성 검증을 거쳐
//!   `studio_mutation_receipt` 기록을 반환한다(`read_capture_status_scoped_pg17`).

use serde_json::{json, Map, Value};

use super::capture_attestation::canonical_sha256_pg;
use super::capture_write::{
    assert_prepared_tx, lock_target_artifact_tx, lock_work_source_tx, terminal_receipt_tx,
    CaptureTerminalStatus,
};
use super::shares::SELECT_SHARE_WORK_ACCESS_RO_SQL;
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_user_401,
    resolve_collaboration_access, FORBIDDEN_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

const SELECT_TARGET_ARTIFACT_HEAD_RO_SQL: &str = r#"SELECT a."projectId"::text, p."workId"::text, a.kind::text FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" WHERE a.id = $1::text LIMIT 1"#;

const SELECT_CAPTURE_RECEIPT_RO_SQL: &str = r#"SELECT response FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND "actorUserId" = $2::text AND "idempotencyKeyHash" = $3::text LIMIT 1"#;

#[derive(Debug, Clone)]
pub enum CaptureStatusResult {
    Pending,
    Cancelled,
    Completed(Value),
}

fn validate_capture_artifact_target(
    t_pid: &str,
    t_wid: &str,
    a_kind: &str,
    project_id: &str,
    work_id: &str,
) -> Result<(), PgRwError> {
    if t_pid != project_id || t_wid != work_id || a_kind != "review-snapshot" {
        return Err(conflict(
            "preview-target-mismatch",
            "검수 스냅샷 아티팩트가 아니에요.",
        ));
    }
    Ok(())
}

fn strip_intent_fields(intent: &Value) -> Value {
    let mut map: Map<String, Value> = intent.as_object().cloned().unwrap_or_default();
    for key in [
        "projectId",
        "artifactId",
        "expectedHeadRevisionId",
        "expectedHeadRootGraphHash",
        "sourceRevisionScope",
    ] {
        map.remove(key);
    }
    Value::Object(map)
}

pub fn read_capture_status_ro(
    pool: &PgRwPool,
    actor_id: &str,
    intent: Value,
) -> Result<CaptureStatusResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let work_id = require_id(
        intent.get("workId").and_then(Value::as_str).unwrap_or(""),
        MAX_IDENTIFIER_CHARS,
    )?;
    let project_id = require_id(
        intent.get("projectId").and_then(Value::as_str).unwrap_or(""),
        MAX_IDENTIFIER_CHARS,
    )?;
    let artifact_id = require_id(
        intent.get("artifactId").and_then(Value::as_str).unwrap_or(""),
        MAX_IDENTIFIER_CHARS,
    )?;
    let intent_id = require_id(
        intent.get("intentId").and_then(Value::as_str).unwrap_or(""),
        MAX_IDENTIFIER_CHARS,
    )?;
    let expected_artifact_id = format!(
        "review-manuscript-{}",
        canonical_sha256_pg(&json!(work_id))
    );
    if artifact_id != expected_artifact_id {
        return Err(conflict(
            "preview-target-mismatch",
            "검수 스냅샷 아티팩트가 일치하지 않아요.",
        ));
    }
    let prepare_key = canonical_sha256_pg(&json!({
        "phase": "prepare",
        "actor": actor,
        "workId": work_id,
        "intentId": intent_id,
    }));
    let terminal_key = canonical_sha256_pg(&json!({
        "actorUserId": actor,
        "workId": work_id,
        "intentId": intent_id,
    }));
    let intent_digest = canonical_sha256_pg(&intent);
    let capture_digest = canonical_sha256_pg(&strip_intent_fields(&intent));

    pool.with_query_client(move |client| {
        Box::pin(async move {
            let acc = client
                .query_opt(SELECT_SHARE_WORK_ACCESS_RO_SQL, &[&work_id, &actor])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner: String = acc.try_get(0).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(1).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let user_status: String = acc.try_get(3).map_err(decode_err)?;
            if user_status != "active"
                || !resolve_collaboration_access(&actor, &owner, role.as_deref(), status.as_deref())
                    .edit
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let target = client
                .query_opt(SELECT_TARGET_ARTIFACT_HEAD_RO_SQL, &[&artifact_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let t_pid: String = target.try_get(0).map_err(decode_err)?;
            let t_wid: String = target.try_get(1).map_err(decode_err)?;
            let a_kind: String = target.try_get(2).map_err(decode_err)?;
            // headRevisionId는 초기 checkpoint 또는 완료 후 submission으로 이동하므로 아티팩트 종류와 범위만 확인한다.
            validate_capture_artifact_target(&t_pid, &t_wid, &a_kind, &project_id, &work_id)?;
            let Some(prep_row) = client
                .query_opt(
                    SELECT_CAPTURE_RECEIPT_RO_SQL,
                    &[&artifact_id, &actor, &prepare_key],
                )
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Err(conflict(
                    "preview-intent-unprepared",
                    "준비되지 않은 캡처 요청이에요.",
                ));
            };
            let prep_resp: Value = prep_row.try_get(0).map_err(decode_err)?;
            let Some(stored_intent) = prep_resp.get("intent") else {
                return Err(conflict(
                    "preview-intent-unprepared",
                    "준비되지 않은 캡처 요청이에요.",
                ));
            };
            if canonical_sha256_pg(&strip_intent_fields(stored_intent)) != capture_digest {
                return Err(conflict(
                    "preview-idempotency-conflict",
                    "같은 intentId가 다른 캡처 요청에 이미 사용됐어요.",
                ));
            }
            if canonical_sha256_pg(stored_intent) != intent_digest {
                return Err(conflict(
                    "preview-intent-unprepared",
                    "준비되지 않은 캡처 요청이에요.",
                ));
            }
            let Some(term_row) = client
                .query_opt(
                    SELECT_CAPTURE_RECEIPT_RO_SQL,
                    &[&artifact_id, &actor, &terminal_key],
                )
                .await
                .map_err(map_graph_pg_error)?
            else {
                return Ok(CaptureStatusResult::Pending);
            };
            let term_resp: Value = term_row.try_get(0).map_err(decode_err)?;
            if term_resp.get("fingerprint").and_then(Value::as_str) != Some(intent_digest.as_str())
            {
                return Err(conflict(
                    "preview-idempotency-conflict",
                    "같은 intentId가 다른 내용으로 이미 종료됐어요.",
                ));
            }
            match term_resp.get("status").and_then(Value::as_str) {
                Some("cancelled") => Ok(CaptureStatusResult::Cancelled),
                Some("completed") => {
                    let subject = term_resp
                        .get("subject")
                        .cloned()
                        .ok_or_else(|| conflict("studio_invariant_violation", "완료 대상이 없어요."))?;
                    Ok(CaptureStatusResult::Completed(subject))
                }
                _ => Err(conflict(
                    "studio_invariant_violation",
                    "캡처 영수증 상태가 올바르지 않아요.",
                )),
            }
        })
    })
}

/// `writeContext`가 포함된 검수 캡처 상태 조회(트랜잭션 내 현재 배정·정책·원고 잠금 검증).
pub fn read_capture_status_scoped_pg17(
    pool: &PgRwPool,
    actor_id: &str,
    intent: Value,
) -> Result<CaptureStatusResult, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let work_id = require_id(
        intent.get("workId").and_then(Value::as_str).unwrap_or(""),
        MAX_IDENTIFIER_CHARS,
    )?;
    let _ = require_id(
        intent.get("projectId").and_then(Value::as_str).unwrap_or(""),
        MAX_IDENTIFIER_CHARS,
    )?;
    let _ = require_id(
        intent.get("artifactId").and_then(Value::as_str).unwrap_or(""),
        MAX_IDENTIFIER_CHARS,
    )?;
    let _ = require_id(
        intent.get("intentId").and_then(Value::as_str).unwrap_or(""),
        MAX_IDENTIFIER_CHARS,
    )?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = lock_work_source_tx(tx, &actor, &work_id, intent.get("writeContext")).await?;
            let _ = lock_target_artifact_tx(tx, &intent, false).await?;
            assert_prepared_tx(tx, &actor, &intent).await?;
            match terminal_receipt_tx(tx, &actor, &intent).await? {
                None => Ok(CaptureStatusResult::Pending),
                Some(CaptureTerminalStatus::Cancelled) => Ok(CaptureStatusResult::Cancelled),
                Some(CaptureTerminalStatus::Completed(subject)) => {
                    Ok(CaptureStatusResult::Completed(subject))
                }
            }
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_capture_status_sql_hygiene() {
        for (sql, n) in [
            (SELECT_TARGET_ARTIFACT_HEAD_RO_SQL, 1),
            (SELECT_CAPTURE_RECEIPT_RO_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
    }

    #[test]
    fn validates_review_snapshot_artifact_without_restricting_head_revision_kind() {
        assert!(validate_capture_artifact_target("p1", "w1", "review-snapshot", "p1", "w1").is_ok());
        for (pid, wid, kind) in [
            ("p2", "w1", "review-snapshot"),
            ("p1", "w2", "review-snapshot"),
            ("p1", "w1", "checkpoint"),
            ("p1", "w1", "submission"),
        ] {
            let err = validate_capture_artifact_target(pid, wid, kind, "p1", "w1").unwrap_err();
            assert!(matches!(
                err,
                PgRwError::Conflict { code: Some(ref c), .. } if c == "preview-target-mismatch"
            ));
        }
    }
}
