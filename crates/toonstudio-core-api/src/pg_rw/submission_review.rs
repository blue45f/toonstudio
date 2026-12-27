#![forbid(unsafe_code)]
//! `public.admin_final_submission`, `public.admin_final_submission_audit`,
//! `public.admin_final_submission_receipt` PG 17 직접 R/W + RLS 쿼리.
//!
//! 최소 권한 ACL (`0134_admin_final_submission.sql`, `scripts/admin-final-submission-database-contract.mjs`):
//! - 3개 테이블 모두 `SELECT`, `INSERT` 전용 (`DELETE`·`TRUNCATE`·런타임 DDL 금지).
//! - `UPDATE`는 `public.admin_final_submission (revision, payload, updated_at)` 전용 (`owner_user_id` 금지).
//! - 트랜잭션은 `READ WRITE`로 열고(`FOR SHARE`는 `READ ONLY`에서 `25006`으로 실패한다)
//!   `SET LOCAL lock_timeout = '5s'`, `SET LOCAL statement_timeout = 4500`, 활성 관리자·운영자 확인 뒤
//!   `set_config('toonstudio.final_submission_owner', $1::text, true)`로 RLS 범위를 고정한다.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::constant_time_eq;
use crate::pg_rw::{PgRwError, PgRwPool};

pub use super::admin_nestjs_quality::canonical_digest;

pub const MAX_BOARD_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_ACTOR_UTF16_LEN: usize = 255;
pub const MAX_SUMMARY_UTF16_LEN: usize = 500;
pub const HISTORY_LIMIT: i64 = 100;
pub const CONFLICT_CODE: &str = "final_submission_conflict";

pub const LOGIN_REQUIRED_MESSAGE: &str = "관리자 로그인이 필요해요.";
pub const FORBIDDEN_OWNER_MESSAGE: &str = "활성 관리자·운영자만 본인의 최종 제출 점검 기록을 사용할 수 있어요.";
pub const INVALID_REQUEST_MESSAGE: &str = "저장 요청의 버전·요청 ID·변경 요약을 확인해 주세요.";
pub const INVALID_AFTER_BOARD_MESSAGE: &str = "서버 시각을 반영한 기록의 형식·크기를 확인해 주세요.";
pub const MUTATION_CONFLICT_MESSAGE: &str = "같은 저장 요청 ID의 내용이나 요약이 달라요. 입력을 보관하고 새 요청으로 저장해 주세요.";
pub const REVISION_CONFLICT_MESSAGE: &str = "다른 기기에서 기록이 변경됐어요. 현재 입력을 보관하고 최신 저장본을 다시 확인해 주세요.";
pub const STORAGE_UNAVAILABLE_MESSAGE: &str = "최종 제출 점검 저장소를 사용할 수 없어요. 서버 연결과 migration 준비 상태를 확인해 주세요. 기존 기록은 초기화하지 않아요.";

const TX_READ_ONLY: bool = false;
const LOCAL_TIMEOUTS_SQL: &str = "SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = 4500;";
const REQUIRE_OWNER_SQL: &str = r#"SELECT role::text FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const SET_OWNER_RLS_SQL: &str = "SELECT set_config('toonstudio.final_submission_owner', $1::text, true)";
const READY_SQL: &str = "SELECT board.owner_user_id, board.revision, board.payload, board.updated_at, \
    audit.owner_user_id, audit.revision, audit.actor_user_id, audit.mutation_id, audit.summary, \
    audit.before_digest, audit.after_digest, audit.occurred_at, \
    receipt.owner_user_id, receipt.mutation_id, receipt.request_digest, receipt.accepted_revision \
    FROM public.admin_final_submission board \
    CROSS JOIN public.admin_final_submission_audit audit \
    CROSS JOIN public.admin_final_submission_receipt receipt WHERE FALSE";
const SEED_BOARD_SQL: &str = "INSERT INTO public.admin_final_submission (owner_user_id) VALUES ($1::text) ON CONFLICT (owner_user_id) DO NOTHING";
const SELECT_BOARD_FOR_SHARE_SQL: &str = r#"SELECT revision::int4, payload, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_final_submission WHERE owner_user_id = $1::text FOR SHARE"#;
const SELECT_BOARD_FOR_UPDATE_SQL: &str = r#"SELECT revision::int4, payload, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_final_submission WHERE owner_user_id = $1::text FOR UPDATE"#;
const SELECT_AUDIT_SQL: &str = r#"SELECT mutation_id::text, revision::int4, to_char((occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), summary::text FROM public.admin_final_submission_audit WHERE owner_user_id = $1::text AND revision <= $2::int4 ORDER BY revision DESC LIMIT 100"#;
const SELECT_RECEIPT_SQL: &str = "SELECT request_digest::text, accepted_revision::int4 FROM public.admin_final_submission_receipt WHERE owner_user_id = $1::text AND mutation_id = $2::text::uuid";
const SELECT_DB_CLOCK_SQL: &str = r#"SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_BOARD_SQL: &str = r#"UPDATE public.admin_final_submission SET revision = $2::int4, payload = $3::jsonb, updated_at = $4::text::timestamptz WHERE owner_user_id = $1::text RETURNING revision::int4, payload, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_AUDIT_SQL: &str = "INSERT INTO public.admin_final_submission_audit (owner_user_id, revision, actor_user_id, mutation_id, summary, before_digest, after_digest, occurred_at) VALUES ($1::text, $2::int4, $1::text, $3::text::uuid, $4::text, $5::text, $6::text, $7::text::timestamptz)";
const INSERT_RECEIPT_SQL: &str = "INSERT INTO public.admin_final_submission_receipt (owner_user_id, mutation_id, request_digest, accepted_revision) VALUES ($1::text, $2::text::uuid, $3::text, $4::int4)";

/// `save_mutation` 입력 계약 (`mutation_id`는 소문자 정규화되어 영수증·감사에 저장된다).
#[derive(Debug, Clone)]
pub struct FinalSubmissionSaveInput {
    pub mutation_id: String,
    pub expected_revision: i32,
    pub request_digest: String,
    pub summary: String,
}

#[derive(Debug, Clone, PartialEq)]
struct BoardState {
    revision: i32,
    payload: Option<Value>,
    updated_at: Option<String>,
}

fn unavailable() -> PgRwError {
    PgRwError::Unavailable(STORAGE_UNAVAILABLE_MESSAGE.into())
}

fn map_tx_error(err: PgRwError) -> PgRwError {
    match err {
        PgRwError::Unavailable(_) => unavailable(),
        other => other,
    }
}

fn conflict_error(current_revision: i32, message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some(CONFLICT_CODE.into()),
        message: message.into(),
        details: Some(json!({ "currentRevision": current_revision })),
    }
}

fn validate_actor_id(actor_id: &str) -> Result<(), PgRwError> {
    if actor_id.is_empty()
        || actor_id.trim() != actor_id
        || actor_id.encode_utf16().count() > MAX_ACTOR_UTF16_LEN
        || actor_id.chars().any(|ch| (ch as u32) < 32 || (ch as u32) == 127)
    {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MESSAGE.into()));
    }
    Ok(())
}

fn is_uuid_syntax(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    bytes.len() == 36
        && bytes.iter().enumerate().all(|(idx, &b)| {
            if matches!(idx, 8 | 13 | 18 | 23) { b == b'-' } else { b.is_ascii_hexdigit() }
        })
}

fn is_valid_mutation_uuid(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    is_uuid_syntax(raw)
        && ((matches!(bytes[14], b'1'..=b'8') && b"89aAbB".contains(&bytes[19]))
            || raw == "00000000-0000-0000-0000-000000000000"
            || raw.eq_ignore_ascii_case("ffffffff-ffff-ffff-ffff-ffffffffffff"))
}

fn is_valid_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn is_valid_summary(value: &str) -> bool {
    !value.is_empty()
        && !value.trim().is_empty()
        && value.encode_utf16().count() <= MAX_SUMMARY_UTF16_LEN
        && !value.contains('\0')
}

fn is_valid_utc_iso_ms(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 24
        && b[4] == b'-' && b[7] == b'-' && b[10] == b'T'
        && b[13] == b':' && b[16] == b':' && b[19] == b'.' && b[23] == b'Z'
        && [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18, 20, 21, 22]
            .into_iter()
            .all(|i| b[i].is_ascii_digit())
}

fn has_nul_char(root: &Value) -> bool {
    let mut stack = vec![root];
    while let Some(node) = stack.pop() {
        match node {
            Value::String(s) if s.contains('\0') => return true,
            Value::Array(items) => stack.extend(items),
            Value::Object(map) => {
                for (k, v) in map {
                    if k.contains('\0') { return true; }
                    stack.push(v);
                }
            }
            _ => {}
        }
    }
    false
}

fn validate_board_shape(payload: &Value, expected_revision: i32, expected_updated_at: &str) -> bool {
    let Some(obj) = payload.as_object() else { return false; };
    obj.get("schemaVersion").and_then(Value::as_i64) == Some(1)
        && obj.get("revision").and_then(Value::as_i64) == Some(i64::from(expected_revision))
        && obj.get("updatedAt").and_then(Value::as_str) == Some(expected_updated_at)
        && obj.get("documents").is_some_and(Value::is_array)
        && obj.get("tasks").is_some_and(Value::is_array)
        && obj.get("sources").is_some_and(Value::is_array)
}

fn validate_after_payload(payload: &Value, next_revision: i32, expected_updated_at: &str) -> bool {
    validate_board_shape(payload, next_revision, expected_updated_at)
        && !has_nul_char(payload)
        && serde_json::to_vec(payload).map(|bytes| bytes.len() <= MAX_BOARD_BYTES).unwrap_or(false)
}

fn validate_save_input(input: &FinalSubmissionSaveInput) -> Result<String, PgRwError> {
    if !(0..i32::MAX).contains(&input.expected_revision)
        || !is_valid_mutation_uuid(&input.mutation_id)
        || !is_valid_sha256_hex(&input.request_digest)
        || !is_valid_summary(&input.summary)
    {
        return Err(PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()));
    }
    Ok(input.mutation_id.to_ascii_lowercase())
}

fn check_receipt(saved_digest: &str, accepted_revision: i32, request_digest: &str, current_revision: i32) -> Result<(), PgRwError> {
    if !constant_time_eq(saved_digest.as_bytes(), request_digest.as_bytes()) {
        return Err(conflict_error(current_revision, MUTATION_CONFLICT_MESSAGE));
    }
    if accepted_revision < 1 || accepted_revision > current_revision {
        return Err(unavailable());
    }
    Ok(())
}

fn decode_board_state(revision: i32, payload: Option<Value>, updated_at: Option<String>) -> Result<BoardState, PgRwError> {
    if revision < 0 {
        return Err(unavailable());
    }
    if revision == 0 {
        return if payload.is_none() && updated_at.is_none() {
            Ok(BoardState { revision: 0, payload: None, updated_at: None })
        } else {
            Err(unavailable())
        };
    }
    let (Some(payload), Some(updated_at)) = (payload, updated_at) else { return Err(unavailable()); };
    if !is_valid_utc_iso_ms(&updated_at) || !validate_board_shape(&payload, revision, &updated_at) {
        return Err(unavailable());
    }
    Ok(BoardState { revision, payload: Some(payload), updated_at: Some(updated_at) })
}

fn decode_board_row(row: Option<&Row>) -> Result<BoardState, PgRwError> {
    let Some(row) = row else {
        return Ok(BoardState { revision: 0, payload: None, updated_at: None });
    };
    let revision: i32 = row.try_get(0).map_err(|_| unavailable())?;
    let payload: Option<Value> = row.try_get(1).map_err(|_| unavailable())?;
    let updated_at: Option<String> = row.try_get(2).map_err(|_| unavailable())?;
    decode_board_state(revision, payload, updated_at)
}

fn build_history_entry(mutation_id: String, revision: i32, occurred_at: String, summary: String, max_revision: i32) -> Result<Value, PgRwError> {
    if revision < 1 || revision > max_revision || !is_uuid_syntax(&mutation_id) || !is_valid_utc_iso_ms(&occurred_at) || !is_valid_summary(&summary) {
        return Err(unavailable());
    }
    Ok(json!({ "id": mutation_id, "revision": revision, "changedAt": occurred_at, "summary": summary }))
}

async fn finish_tx<T>(tx: deadpool_postgres::Transaction<'_>, outcome: Result<T, PgRwError>) -> Result<T, PgRwError> {
    match outcome {
        Ok(value) => {
            tx.commit().await.map_err(|_| unavailable())?;
            Ok(value)
        }
        Err(err) => {
            let _ = tx.rollback().await;
            Err(err)
        }
    }
}

async fn setup_owner_tx(tx: &deadpool_postgres::Transaction<'_>, actor: &str) -> Result<(), PgRwError> {
    tx.batch_execute(LOCAL_TIMEOUTS_SQL).await.map_err(|_| unavailable())?;
    let row = tx.query_opt(REQUIRE_OWNER_SQL, &[&actor]).await.map_err(|_| unavailable())?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_OWNER_MESSAGE.into()))?;
    let role: Option<String> = row.try_get(0).map_err(|_| unavailable())?;
    if !matches!(role.as_deref(), Some("admin" | "operator")) {
        return Err(PgRwError::Forbidden(FORBIDDEN_OWNER_MESSAGE.into()));
    }
    let applied_row = tx.query_opt(SET_OWNER_RLS_SQL, &[&actor]).await.map_err(|_| unavailable())?.ok_or_else(unavailable)?;
    let applied: Option<String> = applied_row.try_get(0).map_err(|_| unavailable())?;
    if applied.as_deref() != Some(actor) {
        return Err(unavailable());
    }
    Ok(())
}

async fn ready_tx(tx: &deadpool_postgres::Transaction<'_>) -> Result<(), PgRwError> {
    tx.query(READY_SQL, &[]).await.map_err(|_| unavailable())?;
    Ok(())
}

async fn load_board_tx(tx: &deadpool_postgres::Transaction<'_>, actor: &str, for_update: bool) -> Result<BoardState, PgRwError> {
    let sql = if for_update { SELECT_BOARD_FOR_UPDATE_SQL } else { SELECT_BOARD_FOR_SHARE_SQL };
    let row = tx.query_opt(sql, &[&actor]).await.map_err(|_| unavailable())?;
    if for_update && row.is_none() {
        return Err(unavailable());
    }
    decode_board_row(row.as_ref())
}

async fn snapshot_tx(tx: &deadpool_postgres::Transaction<'_>, actor: &str, board: &BoardState) -> Result<Value, PgRwError> {
    let (Some(payload), Some(updated_at)) = (board.payload.as_ref(), board.updated_at.as_deref()) else {
        if board.revision != 0 { return Err(unavailable()); }
        return Ok(json!({ "board": Value::Null, "revision": 0, "updatedAt": Value::Null, "ownerUserId": actor, "history": [] }));
    };
    let rows = tx.query(SELECT_AUDIT_SQL, &[&actor, &board.revision]).await.map_err(|_| unavailable())?;
    let mut history = Vec::with_capacity(rows.len());
    for row in &rows {
        let mutation_id: String = row.try_get(0).map_err(|_| unavailable())?;
        let entry_rev: i32 = row.try_get(1).map_err(|_| unavailable())?;
        let occurred_at: String = row.try_get(2).map_err(|_| unavailable())?;
        let summary: String = row.try_get(3).map_err(|_| unavailable())?;
        history.push(build_history_entry(mutation_id, entry_rev, occurred_at, summary, board.revision)?);
    }
    let Some(latest) = history.first() else { return Err(unavailable()); };
    if latest.get("revision").and_then(Value::as_i64) != Some(i64::from(board.revision))
        || latest.get("changedAt").and_then(Value::as_str) != Some(updated_at)
    {
        return Err(unavailable());
    }
    Ok(json!({ "board": payload, "revision": board.revision, "updatedAt": updated_at, "ownerUserId": actor, "history": history }))
}

/// 3개 테이블·열 접근 권한 및 RLS 컨텍스트 준비 상태를 DDL 없이 확인한다.
pub fn check_ready(pool: &PgRwPool, actor_id: &str) -> Result<(), PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            setup_owner_tx(tx, &actor).await?;
            ready_tx(tx).await
        })
    })
    .map_err(map_tx_error)
}

/// 본인 소유 최종 제출 점검 원장과 최근 감사 이력(`HISTORY_LIMIT`)을 검증 후 반환한다.
pub fn read_snapshot(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            setup_owner_tx(tx, &actor).await?;
            ready_tx(tx).await?;
            let board = load_board_tx(tx, &actor, false).await?;
            snapshot_tx(tx, &actor, &board).await
        })
    })
    .map_err(map_tx_error)
}

/// 내보내기용 본인 원장 스냅샷(`read_snapshot`과 동일한 검증 경로).
pub fn export_snapshot(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    read_snapshot(pool, actor_id)
}

/// 단일 RW 트랜잭션에서 권한·RLS → 준비 확인 → 행 시드·잠금 → 영수증 멱등성 →
/// 낙관적 잠금 → DB 시각 → `transform` → 갱신·감사·영수증 기록을 직렬 실행한다.
///
/// `with_rw_tx`는 `for<'tx> ... + 'tx`로 클로저에 `'static`을 요구하므로 비-`'static`
/// `transform`을 허용하기 위해 `admin_nestjs_quality::save_board_mutation`과 동일하게
/// `pool.with_client` + `build_transaction().read_only(false)`를 사용한다.
pub fn save_mutation<F>(pool: &PgRwPool, actor_id: &str, input: FinalSubmissionSaveInput, transform: F) -> Result<Value, PgRwError>
where
    F: FnOnce(Option<&Value>, i32, &str) -> Result<(Value, String, String, String), PgRwError>,
{
    validate_actor_id(actor_id)?;
    let mutation_id = validate_save_input(&input)?;
    let actor = actor_id.to_owned();
    let expected_revision = input.expected_revision;
    let request_digest = input.request_digest;
    pool.with_client(|mut client| async move {
        let tx = client.build_transaction().read_only(TX_READ_ONLY).start().await.map_err(|_| unavailable())?;
        let outcome = async {
            setup_owner_tx(&tx, &actor).await?;
            ready_tx(&tx).await?;
            tx.execute(SEED_BOARD_SQL, &[&actor]).await.map_err(|_| unavailable())?;
            let current = load_board_tx(&tx, &actor, true).await?;
            if let Some(receipt) = tx.query_opt(SELECT_RECEIPT_SQL, &[&actor, &mutation_id]).await.map_err(|_| unavailable())? {
                let saved_digest: String = receipt.try_get(0).map_err(|_| unavailable())?;
                let accepted_revision: i32 = receipt.try_get(1).map_err(|_| unavailable())?;
                check_receipt(&saved_digest, accepted_revision, &request_digest, current.revision)?;
                return snapshot_tx(&tx, &actor, &current).await;
            }
            if current.revision != expected_revision || current.revision == i32::MAX {
                return Err(conflict_error(current.revision, REVISION_CONFLICT_MESSAGE));
            }
            let clock_row = tx.query_opt(SELECT_DB_CLOCK_SQL, &[]).await.map_err(|_| unavailable())?.ok_or_else(unavailable)?;
            let at: String = clock_row.try_get(0).map_err(|_| unavailable())?;
            if !is_valid_utc_iso_ms(&at) {
                return Err(unavailable());
            }
            let next_revision = current.revision.checked_add(1).ok_or_else(unavailable)?;
            let (after_payload, audit_summary, before_digest, after_digest) =
                transform(current.payload.as_ref(), current.revision, &at)?;
            if !validate_after_payload(&after_payload, next_revision, &at)
                || !is_valid_summary(&audit_summary)
                || !is_valid_sha256_hex(&before_digest)
                || !is_valid_sha256_hex(&after_digest)
            {
                return Err(PgRwError::BadRequest(INVALID_AFTER_BOARD_MESSAGE.into()));
            }
            let saved_row = tx.query_opt(UPDATE_BOARD_SQL, &[&actor, &next_revision, &after_payload, &at])
                .await.map_err(|_| unavailable())?.ok_or_else(unavailable)?;
            let saved = decode_board_row(Some(&saved_row))?;
            if saved.revision != next_revision || saved.updated_at.as_deref() != Some(at.as_str()) {
                return Err(unavailable());
            }
            tx.execute(INSERT_AUDIT_SQL, &[&actor, &next_revision, &mutation_id, &audit_summary, &before_digest, &after_digest, &at])
                .await.map_err(|_| unavailable())?;
            tx.execute(INSERT_RECEIPT_SQL, &[&actor, &mutation_id, &request_digest, &next_revision])
                .await.map_err(|_| unavailable())?;
            snapshot_tx(&tx, &actor, &saved).await
        }
        .await;
        finish_tx(tx, outcome).await
    })
    .map_err(map_tx_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 13] = [
        LOCAL_TIMEOUTS_SQL, REQUIRE_OWNER_SQL, SET_OWNER_RLS_SQL, READY_SQL,
        SEED_BOARD_SQL, SELECT_BOARD_FOR_SHARE_SQL, SELECT_BOARD_FOR_UPDATE_SQL,
        SELECT_AUDIT_SQL, SELECT_RECEIPT_SQL, SELECT_DB_CLOCK_SQL,
        UPDATE_BOARD_SQL, INSERT_AUDIT_SQL, INSERT_RECEIPT_SQL,
    ];

    fn contains_sql_keyword(sql: &str, keyword: &str) -> bool {
        let (bytes, needle) = (sql.as_bytes(), keyword.as_bytes());
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = sql[offset..].find(keyword) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1])) && (end == bytes.len() || !is_ident(bytes[end])) {
                return true;
            }
            offset = start + 1;
        }
        false
    }

    fn sample_board(revision: i32, updated_at: &str) -> Value {
        json!({ "schemaVersion": 1, "revision": revision, "updatedAt": updated_at, "documents": [], "tasks": [], "sources": [] })
    }

    #[test]
    fn enforces_strict_column_level_acl_rls_locking_and_zero_ddl() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for kw in ["CREATE", "ALTER", "DROP", "TRUNCATE", "DELETE", "GRANT", "REVOKE"] {
                assert!(!contains_sql_keyword(&upper, kw), "forbidden {kw}: {sql}");
            }
            assert!(!upper.contains("READ ONLY"));
            assert!(!upper.contains("UPDATE PUBLIC.ADMIN_FINAL_SUBMISSION_AUDIT"));
            assert!(!upper.contains("UPDATE PUBLIC.ADMIN_FINAL_SUBMISSION_RECEIPT"));
            if sql != UPDATE_BOARD_SQL { assert!(!upper.contains("UPDATE PUBLIC.ADMIN_FINAL_SUBMISSION")); }
            if sql != SEED_BOARD_SQL { assert!(!upper.contains("INSERT INTO PUBLIC.ADMIN_FINAL_SUBMISSION (")); }
            if sql != INSERT_AUDIT_SQL { assert!(!upper.contains("INSERT INTO PUBLIC.ADMIN_FINAL_SUBMISSION_AUDIT")); }
            if sql != INSERT_RECEIPT_SQL { assert!(!upper.contains("INSERT INTO PUBLIC.ADMIN_FINAL_SUBMISSION_RECEIPT")); }
        }
        assert!(LOCAL_TIMEOUTS_SQL.contains("SET LOCAL lock_timeout = '5s'") && LOCAL_TIMEOUTS_SQL.contains("SET LOCAL statement_timeout = 4500"));
        assert!(REQUIRE_OWNER_SQL.contains("status = 'active'") && REQUIRE_OWNER_SQL.contains("FOR SHARE"));
        assert!(SET_OWNER_RLS_SQL.contains("set_config('toonstudio.final_submission_owner', $1::text, true)"));
        assert!(READY_SQL.contains("FROM public.admin_final_submission board")
            && READY_SQL.contains("CROSS JOIN public.admin_final_submission_audit")
            && READY_SQL.contains("CROSS JOIN public.admin_final_submission_receipt")
            && READY_SQL.contains("WHERE FALSE"));
        assert!(SEED_BOARD_SQL.contains("(owner_user_id)") && SEED_BOARD_SQL.contains("ON CONFLICT (owner_user_id) DO NOTHING"));
        let upd_upper = UPDATE_BOARD_SQL.to_ascii_uppercase();
        let set_clause = upd_upper.split_once("SET ").and_then(|(_, r)| r.split_once("WHERE ")).map(|(s, _)| s).unwrap();
        for col in ["REVISION = $2::INT4", "PAYLOAD = $3::JSONB", "UPDATED_AT = $4::TEXT::TIMESTAMPTZ"] {
            assert!(set_clause.contains(col), "missing {col}");
        }
        assert!(!contains_sql_keyword(set_clause, "OWNER_USER_ID"));
        assert!(SELECT_BOARD_FOR_SHARE_SQL.contains("FOR SHARE") && SELECT_BOARD_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(SELECT_AUDIT_SQL.contains("ORDER BY revision DESC LIMIT 100"));
        assert!(SELECT_DB_CLOCK_SQL.contains("clock_timestamp()") && SELECT_DB_CLOCK_SQL.contains("AT TIME ZONE 'UTC'"));
        assert!(INSERT_AUDIT_SQL.contains("$1::text, $2::int4, $1::text, $3::text::uuid") && INSERT_AUDIT_SQL.contains("$7::text::timestamptz"));
        assert!(INSERT_RECEIPT_SQL.contains("$2::text::uuid"));
        for sql in [SELECT_BOARD_FOR_SHARE_SQL, SELECT_BOARD_FOR_UPDATE_SQL, SELECT_AUDIT_SQL, UPDATE_BOARD_SQL] {
            assert!(sql.contains("AT TIME ZONE 'UTC'"), "missing UTC cast: {sql}");
        }
        const { assert!(!TX_READ_ONLY); }
    }

    #[test]
    fn validates_actor_input_receipt_board_and_history_boundaries() {
        assert!(validate_actor_id(&"a".repeat(MAX_ACTOR_UTF16_LEN)).is_ok());
        for bad in ["", " admin", "admin ", "ad\nmin", "ad\x01min", "ad\x7fmin", &"a".repeat(256)] {
            assert_eq!(validate_actor_id(bad).unwrap_err(), PgRwError::Forbidden(LOGIN_REQUIRED_MESSAGE.into()));
        }
        let base = FinalSubmissionSaveInput {
            mutation_id: "550E8400-E29B-41D4-A716-446655440000".into(),
            expected_revision: 0,
            request_digest: "a".repeat(64),
            summary: "가".repeat(MAX_SUMMARY_UTF16_LEN),
        };
        assert_eq!(validate_save_input(&base).unwrap(), "550e8400-e29b-41d4-a716-446655440000");
        assert!(is_valid_mutation_uuid("00000000-0000-0000-0000-000000000000"));
        assert!(is_valid_mutation_uuid("FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF"));
        for mutate in [
            (|i: &mut FinalSubmissionSaveInput| i.expected_revision = -1) as fn(&mut FinalSubmissionSaveInput),
            |i| i.expected_revision = i32::MAX,
            |i| i.mutation_id = "550e8400-e29b-01d4-a716-446655440000".into(),
            |i| i.mutation_id = "550e8400-e29b-41d4-0716-446655440000".into(),
            |i| i.request_digest = "A".repeat(64),
            |i| i.summary = "   ".into(),
            |i| i.summary = "a\0b".into(),
            |i| i.summary = "a".repeat(MAX_SUMMARY_UTF16_LEN + 1),
        ] {
            let mut bad = base.clone();
            mutate(&mut bad);
            assert_eq!(validate_save_input(&bad).unwrap_err(), PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()));
        }
        let ts = "2026-12-27T09:33:54.123Z";
        assert!(is_valid_utc_iso_ms(ts) && !is_valid_utc_iso_ms("2026-12-27T09:33:54Z"));
        assert_eq!(decode_board_state(0, None, None).unwrap().revision, 0);
        assert_eq!(decode_board_state(0, Some(Value::Null), None).unwrap_err(), unavailable());
        assert_eq!(decode_board_state(1, None, Some(ts.into())).unwrap_err(), unavailable());
        assert_eq!(decode_board_state(1, Some(sample_board(2, ts)), Some(ts.into())).unwrap_err(), unavailable());
        assert_eq!(decode_board_state(1, Some(sample_board(1, ts)), Some(ts.into())).unwrap().revision, 1);

        let good = sample_board(2, ts);
        assert!(validate_after_payload(&good, 2, ts));
        assert!(!validate_after_payload(&good, 3, ts));
        assert!(!validate_after_payload(&good, 2, "2026-12-27T09:33:54.124Z"));
        assert!(!validate_after_payload(&json!({ "schemaVersion": 2, "revision": 2, "updatedAt": ts, "documents": [], "tasks": [], "sources": [] }), 2, ts));
        assert!(!validate_after_payload(&json!({ "schemaVersion": 1, "revision": 2, "updatedAt": ts, "documents": ["\0"], "tasks": [], "sources": [] }), 2, ts));
        assert!(!validate_after_payload(&json!({ "schemaVersion": 1, "revision": 2, "updatedAt": ts, "documents": ["x".repeat(MAX_BOARD_BYTES)], "tasks": [], "sources": [] }), 2, ts));

        let digest = "b".repeat(64);
        assert!(check_receipt(&digest, 1, &digest, 2).is_ok());
        assert_eq!(check_receipt(&digest, 3, &digest, 2).unwrap_err(), unavailable());
        assert_eq!(check_receipt(&digest, 0, &digest, 2).unwrap_err(), unavailable());
        assert_eq!(check_receipt(&"c".repeat(64), 1, &digest, 2).unwrap_err(), PgRwError::Conflict {
            code: Some(CONFLICT_CODE.into()), message: MUTATION_CONFLICT_MESSAGE.into(), details: Some(json!({ "currentRevision": 2 })),
        });
        assert!(build_history_entry("550e8400-e29b-41d4-a716-446655440000".into(), 2, ts.into(), "ok".into(), 2).is_ok());
        assert_eq!(build_history_entry("550e8400-e29b-41d4-a716-446655440000".into(), 3, ts.into(), "ok".into(), 2).unwrap_err(), unavailable());
        assert_eq!(map_tx_error(PgRwError::Unavailable("secret".into())), unavailable());
        assert_eq!(canonical_digest(&json!({ "b": 1, "a": 2 })), super::super::admin_nestjs_quality::canonical_digest(&json!({ "a": 2, "b": 1 })));
    }
}
