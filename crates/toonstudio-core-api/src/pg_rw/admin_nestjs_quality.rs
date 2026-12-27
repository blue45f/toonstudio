#![forbid(unsafe_code)]
//! `public.admin_nestjs_quality_board`, `public.admin_nestjs_quality_history` PG 17 직접 R/W 쿼리.
//!
//! 최소 권한 ACL (`0124_admin_nestjs_quality.sql`, `scripts/admin-nestjs-quality-database-contract.mjs`):
//! - `public.admin_nestjs_quality_board`: `SELECT`, `INSERT (repository, document, revision)`,
//!   `UPDATE (document, revision, updated_by, updated_at)` 전용 (`UPDATE(repository)`·`DELETE` 금지).
//! - `public.admin_nestjs_quality_history`: `SELECT`, `INSERT` 전용 (불변 트리거, `UPDATE`·`DELETE` 금지).
//! - 런타임 DDL(`CREATE`/`ALTER`/`DROP`/`TRUNCATE`) 금지.
//! - 조회 트랜잭션은 `BEGIN ISOLATION LEVEL REPEATABLE READ`와 동일한
//!   `START TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ WRITE`로 연다
//!   (`SELECT ... FOR SHARE`는 `READ ONLY` 트랜잭션에서 SQLSTATE `25006`으로 실패한다).

use std::fmt::Write as _;

use serde_json::{json, Value};
use tokio_postgres::{IsolationLevel, Row};

use crate::crypto::{constant_time_eq, sha256_hex};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const NEST_BOARD_REPOSITORY: &str = "blue45f/toonstudio";
pub const HISTORY_LIMIT: i64 = 20;
pub const MAX_DOCUMENT_BYTES: usize = 4_194_304;

pub const LOGIN_REQUIRED_MESSAGE: &str = "로그인이 필요해요.";
pub const FORBIDDEN_ACTOR_MESSAGE: &str = "검증 보드 조회는 관리자·운영자, 변경은 관리자 권한이 필요해요.";
pub const INVALID_HISTORY_REVISION_MESSAGE: &str = "유효한 변경 이력 번호가 필요해요.";
pub const HISTORY_NOT_FOUND_MESSAGE: &str = "변경 이력을 찾을 수 없어요.";
pub const INVALID_BOARD_FORMAT_MESSAGE: &str = "검증 보드의 형식을 확인해주세요.";
pub const INVALID_AFTER_DOCUMENT_MESSAGE: &str = "서버 수정 정보를 포함한 문서가 저장 한도를 넘거나 올바르지 않아요.";
pub const MUTATION_CONFLICT_MESSAGE: &str = "같은 요청 ID의 내용이 달라요.";
pub const REVISION_CONFLICT_MESSAGE: &str = "다른 관리자가 보드를 변경했어요. 초안을 내보낸 뒤 최신 기록과 비교해주세요.";
pub const BOARD_UNAVAILABLE_MESSAGE: &str = "검증 보드 저장소를 사용할 수 없어요. 저장된 기록을 대체하지 않고 다시 확인해주세요.";

const STATEMENT_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL statement_timeout = 4500";
const READ_ISOLATION_LEVEL: IsolationLevel = IsolationLevel::RepeatableRead;
const READ_TX_READ_ONLY: bool = false;

const REQUIRE_ACTOR_SQL: &str = r#"SELECT role::text FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const SEED_BOARD_SQL: &str = r#"INSERT INTO public.admin_nestjs_quality_board (repository, document, revision) VALUES ($1::text, $2::jsonb, 0) ON CONFLICT (repository) DO NOTHING"#;
const SELECT_BOARD_SQL: &str = r#"SELECT revision::int4, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_nestjs_quality_board WHERE repository = $1::text"#;
const SELECT_BOARD_FOR_UPDATE_SQL: &str = r#"SELECT revision::int4, document, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_nestjs_quality_board WHERE repository = $1::text FOR UPDATE"#;
const LIST_HISTORY_SQL: &str = r#"SELECT revision::int4, actor_id::text, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), reason::text, changed_task_ids, snapshot_changed FROM public.admin_nestjs_quality_history WHERE repository = $1::text ORDER BY revision DESC LIMIT $2::int8"#;
const SELECT_HISTORY_DETAIL_SQL: &str = r#"SELECT revision::int4, actor_id::text, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), reason::text, changed_task_ids, snapshot_changed, before_document, after_document FROM public.admin_nestjs_quality_history WHERE repository = $1::text AND revision = $2::int4"#;
const SELECT_MUTATION_DIGEST_SQL: &str = r#"SELECT request_digest::text FROM public.admin_nestjs_quality_history WHERE repository = $1::text AND actor_id = $2::text AND mutation_id = $3::text"#;
const SELECT_DB_CLOCK_SQL: &str = r#"SELECT to_char((now() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (extract(epoch FROM now()) * 1000)::int8"#;
const UPDATE_BOARD_SQL: &str = r#"UPDATE public.admin_nestjs_quality_board SET document = $2::jsonb, revision = $3::int4, updated_by = $4::text, updated_at = $5::text::timestamptz WHERE repository = $1::text"#;
const INSERT_HISTORY_SQL: &str = r#"INSERT INTO public.admin_nestjs_quality_history (repository, revision, actor_id, mutation_id, request_digest, reason, changed_task_ids, snapshot_changed, before_document, after_document, created_at) VALUES ($1::text, $2::int4, $3::text, $4::text, $5::text, $6::text, $7::jsonb, $8::bool, $9::jsonb, $10::jsonb, $11::text::timestamptz)"#;

/// `save_board_mutation` 입력 계약 (호출자가 `canonical_digest`로 요청 지문을 계산해 전달한다).
#[derive(Debug, Clone)]
pub struct NestBoardSaveInput {
    pub mutation_id: String,
    pub expected_revision: i32,
    pub request_digest: String,
    pub reason: String,
    pub seed_document: Value,
}

#[derive(Debug, Clone)]
struct BoardState {
    revision: i32,
    document: Value,
    updated_at: Option<String>,
}

fn unavailable() -> PgRwError {
    PgRwError::Unavailable(BOARD_UNAVAILABLE_MESSAGE.into())
}

fn mutation_conflict_error() -> PgRwError {
    PgRwError::Conflict {
        code: Some("nestjs_board_mutation_conflict".into()),
        message: MUTATION_CONFLICT_MESSAGE.into(),
        details: None,
    }
}

fn revision_conflict_error(current_revision: i32) -> PgRwError {
    PgRwError::Conflict {
        code: Some("nestjs_board_conflict".into()),
        message: REVISION_CONFLICT_MESSAGE.into(),
        details: Some(json!({ "currentRevision": current_revision })),
    }
}

fn push_json_string(value: &str, out: &mut String) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

fn write_canonical_json(value: &Value, out: &mut String) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(true) => out.push_str("true"),
        Value::Bool(false) => out.push_str("false"),
        Value::Number(num) => out.push_str(&num.to_string()),
        Value::String(s) => push_json_string(s, out),
        Value::Array(items) => {
            out.push('[');
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 { out.push(','); }
                write_canonical_json(item, out);
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut entries: Vec<(&str, &Value)> = map.iter().map(|(k, v)| (k.as_str(), v)).collect();
            // JS `a < b ? -1 : a > b ? 1 : 0`와 동일한 UTF-16 코드 유닛 정렬
            entries.sort_by(|(a, _), (b, _)| a.encode_utf16().cmp(b.encode_utf16()));
            out.push('{');
            for (idx, (key, item)) in entries.into_iter().enumerate() {
                if idx > 0 { out.push(','); }
                push_json_string(key, out);
                out.push(':');
                write_canonical_json(item, out);
            }
            out.push('}');
        }
    }
}

/// 객체 키를 UTF-16 코드 유닛 오름차순으로 재귀 정렬한 정규 JSON 문자열.
pub fn canonical_json(value: &Value) -> String {
    let mut out = String::new();
    write_canonical_json(value, &mut out);
    out
}

/// `admin-nestjs-quality.repository.ts`의 `nestBoardDigest`와 동일한 SHA-256 hex 지문.
pub fn canonical_digest(value: &Value) -> String {
    sha256_hex(canonical_json(value).as_bytes())
}

/// `admin-nestjs-quality.controller.ts:40`의 엄격한 이력 번호 검증 (`^[1-9]\d{0,9}$`, `<= i32::MAX`).
pub fn parse_history_revision(raw: &str) -> Result<i32, PgRwError> {
    let invalid = || PgRwError::BadRequest(INVALID_HISTORY_REVISION_MESSAGE.into());
    let bytes = raw.as_bytes();
    if bytes.is_empty() || bytes.len() > 10 || !matches!(bytes[0], b'1'..=b'9') || !bytes.iter().all(u8::is_ascii_digit) {
        return Err(invalid());
    }
    raw.parse::<i32>().ok().filter(|n| *n > 0).ok_or_else(invalid)
}

fn validate_actor_id(actor_id: &str) -> Result<(), PgRwError> {
    if actor_id.is_empty() {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into()));
    }
    if actor_id.trim() != actor_id || actor_id.encode_utf16().count() > 255 || actor_id.bytes().any(|b| b.is_ascii_control()) {
        return Err(PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into()));
    }
    Ok(())
}

fn is_valid_mutation_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    (8..=128).contains(&bytes.len())
        && bytes.iter().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

fn is_valid_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn is_valid_board_document_shape(doc: &Value) -> bool {
    doc.is_object()
        && doc.get("schemaVersion").and_then(Value::as_i64) == Some(1)
        && doc.get("repository").and_then(Value::as_str) == Some(NEST_BOARD_REPOSITORY)
        && doc.get("tasks").and_then(Value::as_array).is_some_and(|tasks| !tasks.is_empty())
        && doc.get("snapshot").is_some_and(Value::is_object)
        && doc.get("sourceHistory").is_some_and(Value::is_array)
}

fn is_document_within_limit(doc: &Value) -> bool {
    serde_json::to_vec(doc).map(|b| b.len() <= MAX_DOCUMENT_BYTES).unwrap_or(false)
}

fn validate_save_input(input: &NestBoardSaveInput) -> Result<(), PgRwError> {
    let invalid = || PgRwError::BadRequest(INVALID_BOARD_FORMAT_MESSAGE.into());
    if input.expected_revision < 0 || !is_valid_mutation_id(&input.mutation_id) || !is_valid_sha256_hex(&input.request_digest) {
        return Err(invalid());
    }
    if input.reason.trim().is_empty() || input.reason.encode_utf16().count() > 1000 || input.reason.contains('\0') {
        return Err(invalid());
    }
    if !is_valid_board_document_shape(&input.seed_document) || !is_document_within_limit(&input.seed_document) {
        return Err(unavailable());
    }
    Ok(())
}

fn decode_changed_task_ids(raw: Value) -> Result<Vec<String>, PgRwError> {
    let Value::Array(items) = raw else { return Err(unavailable()); };
    let mut ids = Vec::with_capacity(items.len());
    for item in items {
        let Value::String(id) = item else { return Err(unavailable()); };
        ids.push(id);
    }
    Ok(ids)
}

fn decode_history_summary(row: &Row) -> Result<Value, PgRwError> {
    let revision: i32 = row.try_get(0).map_err(|_| unavailable())?;
    let actor_id: String = row.try_get(1).map_err(|_| unavailable())?;
    let created_at: String = row.try_get(2).map_err(|_| unavailable())?;
    let reason: String = row.try_get(3).map_err(|_| unavailable())?;
    let changed_task_ids = decode_changed_task_ids(row.try_get(4).map_err(|_| unavailable())?)?;
    let snapshot_changed: bool = row.try_get(5).map_err(|_| unavailable())?;
    Ok(json!({
        "revision": revision,
        "actorId": actor_id,
        "createdAt": created_at,
        "reason": reason,
        "changedTaskIds": changed_task_ids,
        "snapshotChanged": snapshot_changed,
    }))
}

async fn begin_tx(
    client: &mut deadpool_postgres::Client,
    isolation: Option<IsolationLevel>,
    set_local_timeout: bool,
) -> Result<deadpool_postgres::Transaction<'_>, PgRwError> {
    let mut builder = client.build_transaction().read_only(READ_TX_READ_ONLY);
    if let Some(level) = isolation {
        builder = builder.isolation_level(level);
    }
    let tx = builder.start().await.map_err(|_| unavailable())?;
    if set_local_timeout {
        tx.batch_execute(STATEMENT_TIMEOUT_LOCAL_SQL).await.map_err(|_| unavailable())?;
    }
    Ok(tx)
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

async fn require_actor_tx(tx: &deadpool_postgres::Transaction<'_>, actor_id: &str, mutation: bool) -> Result<bool, PgRwError> {
    let row = tx.query_opt(REQUIRE_ACTOR_SQL, &[&actor_id]).await.map_err(|_| unavailable())?;
    let role: Option<String> = row.ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into()))?
        .try_get(0).map_err(|_| unavailable())?;
    let Some(role) = role else { return Err(PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into())); };
    if role != "admin" && (mutation || role != "operator") {
        return Err(PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into()));
    }
    Ok(role == "admin")
}

async fn load_board_tx(tx: &deadpool_postgres::Transaction<'_>, seed_document: &Value, for_update: bool) -> Result<BoardState, PgRwError> {
    let sql = if for_update { SELECT_BOARD_FOR_UPDATE_SQL } else { SELECT_BOARD_SQL };
    let Some(row) = tx.query_opt(sql, &[&NEST_BOARD_REPOSITORY]).await.map_err(|_| unavailable())? else {
        if for_update { return Err(unavailable()); }
        return Ok(BoardState { revision: 0, document: seed_document.clone(), updated_at: None });
    };
    let revision: i32 = row.try_get(0).map_err(|_| unavailable())?;
    let document: Value = row.try_get(1).map_err(|_| unavailable())?;
    let updated_at: String = row.try_get(2).map_err(|_| unavailable())?;
    if revision < 0 || !is_valid_board_document_shape(&document) {
        return Err(unavailable());
    }
    Ok(BoardState { revision, document, updated_at: Some(updated_at) })
}

async fn load_view_tx(tx: &deadpool_postgres::Transaction<'_>, seed_document: &Value, can_edit: bool) -> Result<Value, PgRwError> {
    let board = load_board_tx(tx, seed_document, false).await?;
    let rows = tx.query(LIST_HISTORY_SQL, &[&NEST_BOARD_REPOSITORY, &HISTORY_LIMIT]).await.map_err(|_| unavailable())?;
    let mut history = Vec::with_capacity(rows.len());
    for row in &rows {
        history.push(decode_history_summary(row)?);
    }
    Ok(json!({
        "document": board.document,
        "revision": board.revision,
        "updatedAt": board.updated_at,
        "history": history,
        "canEdit": can_edit,
    }))
}

/// 권한 검증 전용(`SELECT ... FOR SHARE`는 `READ WRITE` 트랜잭션 필요).
/// 본문·파라미터 파싱 전에 호출해 400/403 오라클을 차단한다.
pub fn ensure_actor(pool: &PgRwPool, actor_id: &str, write: bool) -> Result<(), PgRwError> {
    validate_actor_id(actor_id)?;
    let actor = actor_id.to_owned();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move { require_actor_tx(tx, &actor, write).await.map(|_| ()) })
    })
}

/// 보드 현재 상태와 최근 변경 이력(`HISTORY_LIMIT`)을 `REPEATABLE READ` 스냅샷으로 조회한다.
pub fn read_board_view(pool: &PgRwPool, actor_id: &str, seed_document: Value) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    if !is_valid_board_document_shape(&seed_document) || !is_document_within_limit(&seed_document) {
        return Err(unavailable());
    }
    let actor = actor_id.to_owned();
    let uses_tx_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = begin_tx(&mut client, Some(READ_ISOLATION_LEVEL), uses_tx_pooler).await?;
        let outcome = async {
            let can_edit = require_actor_tx(&tx, &actor, false).await?;
            load_view_tx(&tx, &seed_document, can_edit).await
        }.await;
        finish_tx(tx, outcome).await
    })
}

/// 특정 revision의 변경 이력 상세(`before`/`after` 포함)를 `REPEATABLE READ` 스냅샷으로 조회한다.
pub fn get_history_detail(pool: &PgRwPool, actor_id: &str, revision: i32) -> Result<Value, PgRwError> {
    validate_actor_id(actor_id)?;
    if revision <= 0 {
        return Err(PgRwError::BadRequest(INVALID_HISTORY_REVISION_MESSAGE.into()));
    }
    let actor = actor_id.to_owned();
    let uses_tx_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = begin_tx(&mut client, Some(READ_ISOLATION_LEVEL), uses_tx_pooler).await?;
        let outcome = async {
            require_actor_tx(&tx, &actor, false).await?;
            let row = tx.query_opt(SELECT_HISTORY_DETAIL_SQL, &[&NEST_BOARD_REPOSITORY, &revision])
                .await.map_err(|_| unavailable())?
                .ok_or_else(|| PgRwError::NotFound(HISTORY_NOT_FOUND_MESSAGE.into()))?;
            let mut detail = decode_history_summary(&row)?;
            let before: Value = row.try_get(6).map_err(|_| unavailable())?;
            let after: Value = row.try_get(7).map_err(|_| unavailable())?;
            if !is_valid_board_document_shape(&before) || !is_valid_board_document_shape(&after) {
                return Err(unavailable());
            }
            let obj = detail.as_object_mut().ok_or_else(unavailable)?;
            obj.insert("before".into(), before);
            obj.insert("after".into(), after);
            Ok(detail)
        }.await;
        finish_tx(tx, outcome).await
    })
}

/// 단일 RW 트랜잭션에서 권한 확인 → 시드 초기화 → 행 잠금 → 멱등 확인 → 낙관적 잠금 →
/// DB 시각 조회 → `transform` 적용 → 보드 갱신 → 이력 추가를 직렬 실행한다.
pub fn save_board_mutation<F>(pool: &PgRwPool, actor_id: &str, input: NestBoardSaveInput, transform: F) -> Result<Value, PgRwError>
where
    F: FnOnce(&Value, i32, &str, i64) -> Result<(Value, Vec<String>, bool), PgRwError>,
{
    validate_actor_id(actor_id)?;
    validate_save_input(&input)?;
    let actor = actor_id.to_owned();
    let uses_tx_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = begin_tx(&mut client, None, uses_tx_pooler).await?;
        let outcome = async {
            // 1. 쓰기 권한 확인 (관리자 전용, 초기 행 생성 이전)
            require_actor_tx(&tx, &actor, true).await?;
            // 2. 첫 저장 행 잠금 직렬화를 위한 idempotent 시드 생성
            tx.execute(SEED_BOARD_SQL, &[&NEST_BOARD_REPOSITORY, &input.seed_document]).await.map_err(|_| unavailable())?;
            // 3. 현재 보드 행 잠금 조회
            let before = load_board_tx(&tx, &input.seed_document, true).await?;
            // 4. 동일 (repository, actor_id, mutation_id) 재전송 판별
            if let Some(row) = tx.query_opt(SELECT_MUTATION_DIGEST_SQL, &[&NEST_BOARD_REPOSITORY, &actor, &input.mutation_id])
                .await.map_err(|_| unavailable())?
            {
                let saved_digest: String = row.try_get(0).map_err(|_| unavailable())?;
                if !constant_time_eq(saved_digest.as_bytes(), input.request_digest.as_bytes()) {
                    return Err(mutation_conflict_error());
                }
                return load_view_tx(&tx, &input.seed_document, true).await;
            }
            // 5. 낙관적 잠금 검증
            if before.revision != input.expected_revision {
                return Err(revision_conflict_error(before.revision));
            }
            // 6. DB 단일 시각 조회
            let clock_row = tx.query_opt(SELECT_DB_CLOCK_SQL, &[]).await.map_err(|_| unavailable())?.ok_or_else(unavailable)?;
            let now_iso: String = clock_row.try_get(0).map_err(|_| unavailable())?;
            let now_ms: i64 = clock_row.try_get(1).map_err(|_| unavailable())?;
            // 7. 호출자 변환 및 결과 문서 가드
            let (after_document, changed_task_ids, snapshot_changed) = transform(&before.document, before.revision, &now_iso, now_ms)?;
            if !is_valid_board_document_shape(&after_document)
                || !is_document_within_limit(&after_document)
                || changed_task_ids.iter().any(|id| id.contains('\0'))
            {
                return Err(PgRwError::BadRequest(INVALID_AFTER_DOCUMENT_MESSAGE.into()));
            }
            let next_revision = before.revision.checked_add(1).ok_or_else(unavailable)?;
            let changed_ids_json = Value::Array(changed_task_ids.into_iter().map(Value::String).collect());
            // 8. 지정 가변 열만 갱신 (repository 열 변경 금지)
            let updated_rows = tx.execute(
                UPDATE_BOARD_SQL,
                &[&NEST_BOARD_REPOSITORY, &after_document, &next_revision, &actor, &now_iso],
            ).await.map_err(|_| unavailable())?;
            if updated_rows != 1 { return Err(unavailable()); }
            // 9. append-only 변경 이력 기록
            tx.execute(
                INSERT_HISTORY_SQL,
                &[
                    &NEST_BOARD_REPOSITORY, &next_revision, &actor, &input.mutation_id,
                    &input.request_digest, &input.reason, &changed_ids_json,
                    &snapshot_changed, &before.document, &after_document, &now_iso,
                ],
            ).await.map_err(|_| unavailable())?;
            // 10. 갱신된 뷰 반환
            load_view_tx(&tx, &input.seed_document, true).await
        }.await;
        finish_tx(tx, outcome).await
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 10] = [
        REQUIRE_ACTOR_SQL, SEED_BOARD_SQL, SELECT_BOARD_SQL, SELECT_BOARD_FOR_UPDATE_SQL,
        LIST_HISTORY_SQL, SELECT_HISTORY_DETAIL_SQL, SELECT_MUTATION_DIGEST_SQL,
        SELECT_DB_CLOCK_SQL, UPDATE_BOARD_SQL, INSERT_HISTORY_SQL,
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

    fn sample_doc() -> Value {
        json!({
            "schemaVersion": 1, "repository": NEST_BOARD_REPOSITORY,
            "tasks": [{ "id": "nest-001", "revision": 0 }], "snapshot": {}, "sourceHistory": [],
        })
    }

    #[test]
    fn enforces_strict_column_level_acl_isolation_and_zero_ddl() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for kw in ["CREATE", "ALTER", "DROP", "TRUNCATE", "DELETE"] {
                assert!(!contains_sql_keyword(&upper, kw), "forbidden {kw}: {sql}");
            }
            assert!(!upper.contains("UPDATE PUBLIC.ADMIN_NESTJS_QUALITY_HISTORY"));
            if sql != UPDATE_BOARD_SQL { assert!(!upper.contains("UPDATE PUBLIC.ADMIN_NESTJS_QUALITY_BOARD")); }
            if sql != SEED_BOARD_SQL { assert!(!upper.contains("INSERT INTO PUBLIC.ADMIN_NESTJS_QUALITY_BOARD")); }
            if sql != INSERT_HISTORY_SQL { assert!(!upper.contains("INSERT INTO PUBLIC.ADMIN_NESTJS_QUALITY_HISTORY")); }
        }
        let seed_upper = SEED_BOARD_SQL.to_ascii_uppercase();
        assert!(seed_upper.contains("(REPOSITORY, DOCUMENT, REVISION)"));
        assert!(seed_upper.contains("ON CONFLICT (REPOSITORY) DO NOTHING"));
        assert!(!seed_upper.contains("UPDATED_BY") && !seed_upper.contains("UPDATED_AT"));

        let upd_upper = UPDATE_BOARD_SQL.to_ascii_uppercase();
        let set_clause = upd_upper.split_once("SET ").and_then(|(_, r)| r.split_once("WHERE ")).map(|(s, _)| s).unwrap();
        for col in ["DOCUMENT = $2::JSONB", "REVISION = $3::INT4", "UPDATED_BY = $4::TEXT", "UPDATED_AT = $5::TEXT::TIMESTAMPTZ"] {
            assert!(set_clause.contains(col), "missing {col}");
        }
        assert!(!contains_sql_keyword(set_clause, "REPOSITORY"));
        assert!(REQUIRE_ACTOR_SQL.contains("FOR SHARE") && SELECT_BOARD_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(LIST_HISTORY_SQL.contains("ORDER BY revision DESC") && LIST_HISTORY_SQL.contains("LIMIT $2::int8"));
        for sql in [SELECT_BOARD_SQL, SELECT_BOARD_FOR_UPDATE_SQL, LIST_HISTORY_SQL, SELECT_HISTORY_DETAIL_SQL] {
            assert!(sql.contains("AT TIME ZONE 'UTC'"));
        }
        assert!(SELECT_DB_CLOCK_SQL.contains("(extract(epoch FROM now()) * 1000)::int8"));
        assert!(matches!(READ_ISOLATION_LEVEL, IsolationLevel::RepeatableRead));
        const {
            assert!(!READ_TX_READ_ONLY);
        }
    }

    #[test]
    fn canonical_digest_matches_recursive_utf16_sorted_json_sha256() {
        let first = json!({ "b": { "d": 3, "c": 2 }, "a": 1 });
        let second = json!({ "a": 1, "b": { "c": 2, "d": 3 } });
        assert_eq!(canonical_json(&first), r#"{"a":1,"b":{"c":2,"d":3}}"#);
        assert_eq!(canonical_digest(&first), canonical_digest(&second));
        assert_eq!(canonical_digest(&first), sha256_hex(br#"{"a":1,"b":{"c":2,"d":3}}"#));
        assert_ne!(canonical_digest(&json!({ "a": [1, 2] })), canonical_digest(&json!({ "a": [2, 1] })));
        let escaped = json!({ "s": "a\"b\\c\n\r\t\u{08}\u{0c}\u{01}" });
        assert_eq!(canonical_json(&escaped), r#"{"s":"a\"b\\c\n\r\t\b\f\u0001"}"#);
        // UTF-16 코드 유닛 정렬에서 U+1F600(0xD83D)은 U+E000보다 앞선다.
        let utf16_keys = json!({ "\u{E000}": 1, "\u{1F600}": 2 });
        assert_eq!(canonical_json(&utf16_keys), "{\"😀\":2,\"\u{E000}\":1}");
    }

    #[test]
    fn parse_history_revision_enforces_strict_positive_i32_regex() {
        assert_eq!(parse_history_revision("1").unwrap(), 1);
        assert_eq!(parse_history_revision("42").unwrap(), 42);
        assert_eq!(parse_history_revision("2147483647").unwrap(), i32::MAX);
        for bad in ["", "0", "01", "-1", "+1", "1.0", "1 ", " 1", "1 OR 1=1", "2147483648", "99999999999"] {
            assert_eq!(parse_history_revision(bad).unwrap_err(), PgRwError::BadRequest(INVALID_HISTORY_REVISION_MESSAGE.into()));
        }
    }

    #[test]
    fn validates_actor_id_save_input_conflict_and_decode_boundaries() {
        assert_eq!(validate_actor_id("").unwrap_err(), PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into()));
        for bad_actor in [" admin", "admin ", "   ", "ad\nmin", &"a".repeat(256)] {
            assert_eq!(validate_actor_id(bad_actor).unwrap_err(), PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into()));
        }
        assert!(validate_actor_id("admin-user_1").is_ok());

        let base = NestBoardSaveInput {
            mutation_id: "save-1234-ok".into(),
            expected_revision: 0,
            request_digest: "a".repeat(64),
            reason: "근거 확인".into(),
            seed_document: sample_doc(),
        };
        assert!(validate_save_input(&base).is_ok());
        let bad_cases: [fn(&mut NestBoardSaveInput); 4] = [
            |i| i.expected_revision = -1,
            |i| i.mutation_id = "save-12\u{212A}".into(),
            |i| i.request_digest = "A".repeat(64),
            |i| i.reason = "   ".into(),
        ];
        for mutate in bad_cases {
            let mut bad = base.clone();
            mutate(&mut bad);
            assert!(matches!(validate_save_input(&bad), Err(PgRwError::BadRequest(_))));
        }
        let mut bad_seed = base;
        bad_seed.seed_document = json!({ "schemaVersion": 1, "repository": NEST_BOARD_REPOSITORY, "tasks": [], "snapshot": {}, "sourceHistory": [] });
        assert_eq!(validate_save_input(&bad_seed).unwrap_err(), unavailable());
        assert!(!is_valid_board_document_shape(&json!({ "schemaVersion": 2, "repository": NEST_BOARD_REPOSITORY, "tasks": [{}], "snapshot": {}, "sourceHistory": [] })));
        assert!(!is_valid_board_document_shape(&json!({ "schemaVersion": 1, "repository": "other/repo", "tasks": [{}], "snapshot": {}, "sourceHistory": [] })));

        assert_eq!(mutation_conflict_error(), PgRwError::Conflict {
            code: Some("nestjs_board_mutation_conflict".into()), message: MUTATION_CONFLICT_MESSAGE.into(), details: None,
        });
        assert_eq!(revision_conflict_error(7), PgRwError::Conflict {
            code: Some("nestjs_board_conflict".into()), message: REVISION_CONFLICT_MESSAGE.into(), details: Some(json!({ "currentRevision": 7 })),
        });
        assert_eq!(decode_changed_task_ids(json!(["nest-001"])).unwrap(), vec!["nest-001".to_string()]);
        assert_eq!(decode_changed_task_ids(json!({})).unwrap_err(), unavailable());
        assert_eq!(decode_changed_task_ids(json!([123])).unwrap_err(), unavailable());
    }

    #[test]
    fn ensure_actor_validates_actor_before_pool_and_fails_closed() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&crate::pg_read::PgReadSettings {
            dsn: format!("{}://op:ensureSecretPw@127.0.0.1:{port}/app?sslmode=disable", "postgres"),
            max_size: 1,
            connection_mode: crate::pg_tls::PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        assert_eq!(
            ensure_actor(&pool, "", false).unwrap_err(),
            PgRwError::Unauthorized(LOGIN_REQUIRED_MESSAGE.into())
        );
        assert_eq!(
            ensure_actor(&pool, " admin", true).unwrap_err(),
            PgRwError::Forbidden(FORBIDDEN_ACTOR_MESSAGE.into())
        );
        match ensure_actor(&pool, "admin-1", true) {
            Err(PgRwError::Unavailable(msg)) => assert!(!msg.contains("ensureSecretPw")),
            other => panic!("expected redacted Unavailable, got {other:?}"),
        }
    }
}
