#![forbid(unsafe_code)]
//! 창작·스튜디오·퍼블리싱 도메인(`creator_*`, `studio_bg3d_bundle_*`, `studio_work_vrm_cut`)
//! PostgreSQL 17 직접 읽기/쓰기 공용 헬퍼, 오류 비식별화, 잠금 순서 가드 및 검증 유틸리티.
//!
//! - naive UTC(`timestamp without time zone`): `"user"`, `creator_profile`, `creator_work.{createdAt,updatedAt}`,
//!   `creator_series`, `creator_challenge`, `creator_follow`, `creator_work_comment.{deletedAt,createdAt,updatedAt}`.
//! - `timestamptz`: `creator_work."deletedAt"` 및 `0002`~`0169` 신규 테이블 전반.
//! - 잠금 순서: `"user" FOR SHARE`를 `creator_work FOR UPDATE`보다 먼저 획득해 데드락을 방지한다.
//! - `JOIN`이 포함된 잠금 쿼리는 반드시 `FOR UPDATE OF work` 형태로 대상 별칭을 명시한다.
//! - `with_query_client` 경로는 비잠금(`FOR SHARE`/`FOR UPDATE` 없음)으로 유지한다.
//! - `objectPath`, `deleteToken`, `tokenHash`, `passwordHash`, `payoutHandle`,
//!   `providerId`, `inviteToken`, `recipientBindingHash`, `ciphertext`는 외부 투영 금지다.
//!   `invitationId`는 팀 멤버 목록 등 타인 노출 경로에는 금지하고 본인 초대함(`list_my_invitations`)에만 반환한다.

pub mod assets_and_bundles;
pub mod bg3d_bundle_chain;
pub mod bg3d_bundle_contract;
pub mod bg3d_bundles;
pub(crate) mod bg3d_bundles_auth;
pub(crate) mod bg3d_bundles_scope;
pub mod bundles_and_bindings;
pub mod collaborators;
pub mod draft_rooms;
pub mod production_and_workflow;
pub(crate) mod production_guards;
pub mod publishing_and_social;
pub mod review_links;
pub mod review_task_completion;
mod review_task_completion_invalidation;
pub mod role_directory;
pub(crate) mod scoped_write_effects;
pub(crate) mod scoped_write_geometry;
mod scoped_write_mapped_full;
pub(crate) mod scoped_write_receipts;
pub mod series_and_directory;
pub mod shared_asset_media;
pub mod shared_assets;
pub mod social_engagement;
pub mod team_and_comments;
pub mod work_asset_contract;
pub mod work_asset_descriptor;
pub mod work_asset_vrm_license;
pub mod work_assets;
pub mod work_assets_sql;
pub mod work_assets_storage_refs;
pub mod works_and_revisions;
pub(crate) mod works_bg3d_linked_gates;
pub(crate) mod works_document_gates;
pub(crate) mod works_public_draft_guard;
pub(crate) mod works_role_pipeline_guard;

use deadpool_postgres::{Client, Transaction};
use serde_json::Value;
use tokio_postgres::{IsolationLevel, Row};

use crate::crypto::parse_iso8601_ms;
use crate::pg_rw::PgRwError;

pub const STATEMENT_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL statement_timeout = 4500";
pub const MAX_ID_UTF16_LEN: usize = 160;
pub const MAX_MUTATION_ID_UTF16_LEN: usize = 160;
pub const MAX_SCOPED_MUTATION_ID_UTF16_LEN: usize = 240;

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const FORBIDDEN_MSG: &str = "이 작업을 실행할 권한이 없어요.";
pub const WORK_NOT_FOUND_MSG: &str = "작품을 찾을 수 없어요.";
pub const INVALID_INPUT_MSG: &str = "요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 최신 상태를 확인한 뒤 다시 시도해 주세요.";
pub const SCHEMA_UNAVAILABLE_MSG: &str =
    "창작 저장소를 준비하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub const STORE_UNAVAILABLE_MSG: &str =
    "창작 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.";
pub const ROW_DECODE_ERR_MSG: &str = "creator row decode error";

pub const ERR_CODE_DUPLICATE_CONFLICT: &str = "DUPLICATE_CONFLICT";
pub const ERR_CODE_RESOURCE_IN_USE: &str = "RESOURCE_IN_USE";
pub const ERR_CODE_CONSTRAINT_VIOLATION: &str = "CONSTRAINT_VIOLATION";
pub const ERR_CODE_CONCURRENT_MODIFICATION: &str = "CONCURRENT_MODIFICATION";
pub const ERR_CODE_REVISION_CONFLICT: &str = "REVISION_CONFLICT";
pub const ERR_CODE_IDEMPOTENCY_CONFLICT: &str = "IDEMPOTENCY_CONFLICT";

/// `"user" FOR SHARE`를 `creator_work FOR UPDATE`보다 먼저 획득한다(`studio_team_trash.rs:242`).
pub const LOCK_ACTIVE_USER_FOR_SHARE_SQL: &str = r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1 FOR SHARE"#;
pub const LOCK_WORK_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text, "userId"::text, "revision"::int4, "status"::text, "hidden"::bool, ("deletedAt" IS NOT NULL) FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1 FOR UPDATE"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LockedWorkRow {
    pub id: String,
    pub owner_user_id: String,
    pub revision: i32,
    pub status: String,
    pub hidden: bool,
    pub is_deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LockedActor {
    pub user_id: String,
    pub role: String,
}

impl LockedActor {
    pub fn is_admin(&self) -> bool {
        matches!(self.role.as_str(), "admin" | "operator")
    }
}

/// 행 디코딩 실패를 원시 오류/컬럼명 없이 고정 메시지로 변환한다.
pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.to_string())
}

pub fn conflict_err(message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: None,
        message: message.to_string(),
        details: None,
    }
}

pub fn conflict_with_code(code: &str, message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some(code.to_string()),
        message: message.to_string(),
        details: None,
    }
}

pub(crate) fn map_creator_sqlstate(code: &str, constraint: Option<&str>) -> PgRwError {
    match code {
        "23505" => conflict_with_code(ERR_CODE_DUPLICATE_CONFLICT, CONFLICT_MSG),
        "23503" => conflict_with_code(ERR_CODE_RESOURCE_IN_USE, CONFLICT_MSG),
        "23514" => {
            if constraint.is_some_and(|c| c.contains("immutable") || c.contains("seal")) {
                conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, CONFLICT_MSG)
            } else {
                PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
            }
        }
        "40P01" | "40001" | "55P03" => {
            conflict_with_code(ERR_CODE_CONCURRENT_MODIFICATION, CONFLICT_MSG)
        }
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        }
        "42P01" | "42703" | "42501" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

/// PostgreSQL 오류에서 DSN·원시 SQLSTATE·상세 문구를 제거하고 안전한 오류로 매핑한다.
pub fn map_creator_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error() {
        Some(db_err) => {
            let code = db_err.code().code();
            let constraint = db_err.constraint();
            // 0049 불변 트리거는 SQLSTATE 지정 없이 P0001을 발생시킨다.
            if code == "P0001" {
                let lower = db_err.message().to_ascii_lowercase();
                if lower.contains("immutable")
                    || lower.contains("requires scene and six artifacts")
                    || lower.contains("must start prepared")
                    || lower.contains("cannot accept artifacts")
                    || lower.contains("retained until work deletion")
                    || lower.contains("entitlement")
                {
                    return conflict_with_code(ERR_CODE_CONSTRAINT_VIOLATION, CONFLICT_MSG);
                }
            }
            map_creator_sqlstate(code, constraint)
        }
        None => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

pub fn unique_violation_constraint(err: &tokio_postgres::Error) -> Option<&str> {
    let db_err = err.as_db_error()?;
    (db_err.code().code() == "23505")
        .then(|| db_err.constraint())
        .flatten()
}

pub fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

pub fn require_actor_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0') || trimmed.is_empty() || utf16_len(trimmed) > MAX_ID_UTF16_LEN {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn optional_viewer_id(raw: Option<&str>) -> Option<String> {
    let value = raw?;
    if value.contains('\0') {
        return None;
    }
    let trimmed = value.trim();
    (!trimmed.is_empty() && utf16_len(trimmed) <= MAX_ID_UTF16_LEN).then(|| trimmed.to_string())
}

pub fn normalize_id(raw: &str, max_utf16: usize, msg: &str) -> Result<String, PgRwError> {
    if raw.chars().any(char::is_control) {
        return Err(PgRwError::BadRequest(msg.to_string()));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || utf16_len(trimmed) > max_utf16 {
        return Err(PgRwError::BadRequest(msg.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn normalize_non_empty_text(raw: &str, max_chars: usize, msg: &str) -> Result<String, PgRwError> {
    if raw.contains('\0') {
        return Err(PgRwError::BadRequest(msg.to_string()));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max_chars {
        return Err(PgRwError::BadRequest(msg.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn normalize_bounded_text(raw: &str, max_chars: usize, msg: &str) -> Result<String, PgRwError> {
    if raw.contains('\0') {
        return Err(PgRwError::BadRequest(msg.to_string()));
    }
    let trimmed = raw.trim();
    if trimmed.chars().count() > max_chars {
        return Err(PgRwError::BadRequest(msg.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn require_iso8601_utc(raw: &str, msg: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || parse_iso8601_ms(trimmed).is_none() {
        return Err(PgRwError::BadRequest(msg.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn is_lower_hex(bytes: &[u8]) -> bool {
    bytes
        .iter()
        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b))
}

pub fn is_sha256_hex(raw: &str) -> bool {
    raw.len() == 64 && is_lower_hex(raw.as_bytes())
}

pub fn is_sha256_prefixed(raw: &str) -> bool {
    raw.strip_prefix("sha256:").is_some_and(is_sha256_hex)
}

pub fn is_uuid_v1_to_v8(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b[8] == b'-'
        && b[13] == b'-'
        && b[18] == b'-'
        && b[23] == b'-'
        && (b'1'..=b'8').contains(&b[14])
        && matches!(b[19], b'8' | b'9' | b'a' | b'b')
        && is_lower_hex(&b[0..8])
        && is_lower_hex(&b[9..13])
        && is_lower_hex(&b[15..18])
        && is_lower_hex(&b[20..23])
        && is_lower_hex(&b[24..36])
}

pub fn is_uuid_v4_or_v8(raw: &str) -> bool {
    is_uuid_v1_to_v8(raw) && matches!(raw.as_bytes()[14], b'4' | b'8')
}

pub fn require_json_object(val: &Value, msg: &str) -> Result<(), PgRwError> {
    if val.is_object() {
        Ok(())
    } else {
        Err(PgRwError::BadRequest(msg.to_string()))
    }
}

pub fn clamp_limit(raw: Option<i64>, default_val: i64, max_val: i64) -> i64 {
    match raw {
        Some(v) if v >= 1 => v.min(max_val),
        _ => default_val,
    }
}

pub async fn begin_tx<'a>(
    client: &'a mut Client,
    isolation: Option<IsolationLevel>,
    read_only: bool,
    set_local_timeout: bool,
) -> Result<Transaction<'a>, PgRwError> {
    let mut builder = client.build_transaction().read_only(read_only);
    if let Some(level) = isolation {
        builder = builder.isolation_level(level);
    }
    let tx = builder.start().await.map_err(map_creator_pg_error)?;
    if set_local_timeout {
        tx.batch_execute(STATEMENT_TIMEOUT_LOCAL_SQL)
            .await
            .map_err(map_creator_pg_error)?;
    }
    Ok(tx)
}

pub async fn finish_tx<T>(
    tx: Transaction<'_>,
    outcome: Result<T, PgRwError>,
) -> Result<T, PgRwError> {
    match outcome {
        Ok(value) => {
            tx.commit().await.map_err(map_creator_pg_error)?;
            Ok(value)
        }
        Err(err) => {
            let _ = tx.rollback().await;
            Err(err)
        }
    }
}

/// `"user" FOR SHARE`를 가장 먼저 획득해 활성 사용자와 역할을 검증한다.
pub async fn require_active_user_for_share_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
) -> Result<LockedActor, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let Some(row) = tx
        .query_opt(LOCK_ACTIVE_USER_FOR_SHARE_SQL, &[&actor])
        .await
        .map_err(map_creator_pg_error)?
    else {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.to_string()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    Ok(LockedActor {
        user_id: actor,
        role: role.unwrap_or_else(|| "user".to_string()),
    })
}

pub async fn lock_work_for_update_tx(
    tx: &Transaction<'_>,
    work_id: &str,
) -> Result<LockedWorkRow, PgRwError> {
    let Some(row) = tx
        .query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id])
        .await
        .map_err(map_creator_pg_error)?
    else {
        return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
    };
    decode_locked_work_row(&row)
}

/// 반드시 `"user" FOR SHARE` -> `creator_work FOR UPDATE` 순서로 잠금을 획득한다.
pub async fn lock_user_then_work_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
) -> Result<(LockedActor, LockedWorkRow), PgRwError> {
    let actor = require_active_user_for_share_tx(tx, actor_id).await?;
    let work = lock_work_for_update_tx(tx, work_id).await?;
    Ok((actor, work))
}

fn decode_locked_work_row(row: &Row) -> Result<LockedWorkRow, PgRwError> {
    Ok(LockedWorkRow {
        id: row.try_get(0).map_err(decode_err)?,
        owner_user_id: row.try_get(1).map_err(decode_err)?,
        revision: row.try_get(2).map_err(decode_err)?,
        status: row.try_get(3).map_err(decode_err)?,
        hidden: row.try_get(4).map_err(decode_err)?,
        is_deleted: row.try_get(5).map_err(decode_err)?,
    })
}

#[cfg(test)]
pub fn assert_no_runtime_ddl(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "CREATE ",
        "ALTER ",
        "DROP ",
        "TRUNCATE ",
        "GRANT ",
        "REVOKE ",
        "VACUUM ",
    ] {
        assert!(
            !upper.contains(kw),
            "unexpected runtime DDL keyword {kw} in SQL: {sql_text}"
        );
    }
}

#[cfg(test)]
pub fn assert_lock_free_read_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "FOR SHARE",
        "FOR UPDATE",
        "FOR NO KEY UPDATE",
        "FOR KEY SHARE",
        "PG_ADVISORY_",
        "INSERT ",
        "UPDATE ",
        "DELETE ",
    ] {
        assert!(
            !upper.contains(kw),
            "unexpected lock/write keyword {kw} in read SQL: {sql_text}"
        );
    }
}

#[cfg(test)]
pub fn assert_no_bare_for_update_on_join(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    if !upper.contains(" JOIN ") {
        return;
    }
    let mut pos = 0;
    while let Some(offset) = upper[pos..].find("FOR UPDATE") {
        let after = &upper[pos + offset + "FOR UPDATE".len()..];
        assert!(
            after.starts_with(" OF "),
            "JOIN query must qualify lock target with FOR UPDATE OF <alias>: {sql_text}"
        );
        pos += offset + "FOR UPDATE".len();
    }
}

#[cfg(test)]
pub fn assert_naive_utc_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "CLOCK_TIMESTAMP(",
        "LOCALTIMESTAMP",
        "CURRENT_TIMESTAMP",
        "TIMESTAMP WITHOUT TIME ZONE",
    ] {
        assert!(
            !upper.contains(kw),
            "unexpected timestamp expression {kw} in naive UTC SQL: {sql_text}"
        );
    }
    let bytes = upper.as_bytes();
    let mut pos = 0;
    while let Some(offset) = upper[pos..].find("TO_CHAR(") {
        let start = pos + offset + "TO_CHAR(".len();
        let mut depth = 1_usize;
        let mut idx = start;
        while idx < bytes.len() && depth > 0 {
            match bytes[idx] {
                b'(' => depth += 1,
                b')' => depth -= 1,
                _ => {}
            }
            idx += 1;
        }
        let body = &upper[start..idx.saturating_sub(1)];
        assert!(
            !body.contains("AT TIME ZONE"),
            "double-shifted naive UTC read inside to_char(): {sql_text}"
        );
        pos = idx;
    }
    pos = 0;
    while let Some(offset) = upper[pos..].find("NOW()") {
        let abs = pos + offset;
        let prefix = upper[..abs].trim_end();
        assert!(
            prefix.ends_with("TIMEZONE('UTC',"),
            "bare now() in naive UTC SQL (use timezone('UTC', now())): {sql_text}"
        );
        pos = abs + "NOW()".len();
    }
}

#[cfg(test)]
pub fn assert_tz_utc_to_char(sql_text: &str, column_needle: &str) {
    let needle_upper = column_needle.to_ascii_uppercase();
    let upper = sql_text.to_ascii_uppercase();
    let bytes = upper.as_bytes();
    let mut pos = 0;
    let mut found = false;
    while let Some(offset) = upper[pos..].find("TO_CHAR(") {
        let start = pos + offset + "TO_CHAR(".len();
        let mut depth = 1_usize;
        let mut idx = start;
        while idx < bytes.len() && depth > 0 {
            match bytes[idx] {
                b'(' => depth += 1,
                b')' => depth -= 1,
                _ => {}
            }
            idx += 1;
        }
        let body = &upper[start..idx.saturating_sub(1)];
        if body.contains(&needle_upper) {
            assert!(
                body.contains("AT TIME ZONE 'UTC'"),
                "timestamptz column {column_needle} must use AT TIME ZONE 'UTC' inside to_char(): {sql_text}"
            );
            found = true;
        }
        pos = idx;
    }
    assert!(
        found,
        "expected to_char() formatting for timestamptz column {column_needle} in: {sql_text}"
    );
}

#[cfg(test)]
fn assert_no_forbidden_projection(sql_text: &str, forbidden: &[&str]) {
    let lower = sql_text.to_ascii_lowercase();
    let sanitize = |s: &str| {
        s.replace(r#"(length(btrim(p."payouthandle")) > 0)"#, "has_payout")
            .replace(r#"(length(btrim("payouthandle")) > 0)"#, "has_payout")
    };
    if let Some(after_select) = lower.strip_prefix("select ") {
        let bytes = after_select.as_bytes();
        let mut depth = 0_usize;
        let mut from_idx = after_select.len();
        for (i, &b) in bytes.iter().enumerate() {
            match b {
                b'(' => depth += 1,
                b')' => depth = depth.saturating_sub(1),
                _ if depth == 0 && after_select[i..].starts_with(" from ") => {
                    from_idx = i;
                    break;
                }
                _ => {}
            }
        }
        let proj = sanitize(&after_select[..from_idx]);
        for key in forbidden {
            assert!(!proj.contains(key), "{key} leaked in SELECT projection: {sql_text}");
        }
    }
    if let Some(idx) = lower.find(" returning ") {
        let proj = sanitize(&lower[idx..]);
        for key in forbidden {
            assert!(
                !proj.contains(key),
                "{key} leaked in RETURNING projection: {sql_text}"
            );
        }
    }
}

#[cfg(test)]
pub fn assert_no_secret_or_object_path_projection(sql_text: &str) {
    const FORBIDDEN: [&str; 10] = [
        "objectpath",
        "deletetoken",
        "tokenhash",
        "passwordhash",
        "payouthandle",
        "invitationid",
        "providerid",
        "invitetoken",
        "recipientbindinghash",
        "ciphertext",
    ];
    assert_no_forbidden_projection(sql_text, &FORBIDDEN);
}

#[cfg(test)]
pub fn assert_no_secret_or_object_path_projection_allow_personal_invitation_id(sql_text: &str) {
    const FORBIDDEN: [&str; 9] = [
        "objectpath",
        "deletetoken",
        "tokenhash",
        "passwordhash",
        "payouthandle",
        "providerid",
        "invitetoken",
        "recipientbindinghash",
        "ciphertext",
    ];
    assert_no_forbidden_projection(sql_text, &FORBIDDEN);
}

#[cfg(test)]
pub fn assert_sequential_placeholders(sql_text: &str, expected_count: usize) {
    let mut found = std::collections::BTreeSet::new();
    let bytes = sql_text.as_bytes();
    let (mut in_single, mut i) = (false, 0);
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            in_single = !in_single;
            i += 1;
            continue;
        }
        if !in_single && bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() {
                end += 1;
            }
            if end > start {
                found.insert(sql_text[start..end].parse::<usize>().unwrap());
                i = end;
                continue;
            }
        }
        i += 1;
    }
    let expected: std::collections::BTreeSet<usize> = (1..=expected_count).collect();
    assert_eq!(found, expected, "placeholder mismatch in SQL: {sql_text}");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random_uuid_v4;

    #[test]
    fn validates_ids_hashes_uuids_and_error_mapping() {
        assert_no_runtime_ddl(LOCK_ACTIVE_USER_FOR_SHARE_SQL);
        assert_no_runtime_ddl(LOCK_WORK_FOR_UPDATE_SQL);
        assert_sequential_placeholders(LOCK_ACTIVE_USER_FOR_SHARE_SQL, 1);
        assert_sequential_placeholders(LOCK_WORK_FOR_UPDATE_SQL, 1);
        assert!(LOCK_ACTIVE_USER_FOR_SHARE_SQL.contains("FOR SHARE"));
        assert!(LOCK_ACTIVE_USER_FOR_SHARE_SQL.contains(r#""deletedAt" IS NULL"#));
        assert!(LOCK_ACTIVE_USER_FOR_SHARE_SQL.contains(r#""mergedIntoUserId" IS NULL"#));
        assert!(LOCK_WORK_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(LOCK_WORK_FOR_UPDATE_SQL.contains(r#""deletedAt" IS NULL"#));

        assert_eq!(require_actor_id("  u-1  ").unwrap(), "u-1");
        assert!(matches!(require_actor_id(""), Err(PgRwError::Unauthorized(_))));
        assert!(matches!(require_actor_id("u\0x"), Err(PgRwError::Unauthorized(_))));
        assert_eq!(optional_viewer_id(Some("  ")), None);
        assert_eq!(optional_viewer_id(Some("u-2")).as_deref(), Some("u-2"));

        let sha = "a".repeat(64);
        assert!(is_sha256_hex(&sha));
        assert!(is_sha256_prefixed(&format!("sha256:{sha}")));
        assert!(!is_sha256_hex(&"A".repeat(64)));
        assert!(!is_sha256_prefixed(&sha));

        let uuid = random_uuid_v4();
        assert!(is_uuid_v1_to_v8(&uuid));
        assert!(is_uuid_v4_or_v8(&uuid));
        assert!(!is_uuid_v4_or_v8("550e8400-e29b-11d4-a716-446655440000"));
        assert!(is_uuid_v1_to_v8("550e8400-e29b-11d4-a716-446655440000"));

        assert!(matches!(
            map_creator_sqlstate("23505", None),
            PgRwError::Conflict { code: Some(ref c), .. } if c == ERR_CODE_DUPLICATE_CONFLICT
        ));
        assert!(matches!(
            map_creator_sqlstate("23503", None),
            PgRwError::Conflict { code: Some(ref c), .. } if c == ERR_CODE_RESOURCE_IN_USE
        ));
        assert!(matches!(
            map_creator_sqlstate("23514", Some("creator_work_release_immutable")),
            PgRwError::Conflict { code: Some(ref c), .. } if c == ERR_CODE_CONSTRAINT_VIOLATION
        ));
        assert!(matches!(
            map_creator_sqlstate("23514", Some("other_check")),
            PgRwError::BadRequest(_)
        ));
        assert!(matches!(
            map_creator_sqlstate("40001", None),
            PgRwError::Conflict { code: Some(ref c), .. } if c == ERR_CODE_CONCURRENT_MODIFICATION
        ));
        assert!(matches!(map_creator_sqlstate("22P02", None), PgRwError::BadRequest(_)));
        assert!(matches!(map_creator_sqlstate("42P01", None), PgRwError::Unavailable(_)));
        assert_no_secret_or_object_path_projection(
            r#"SELECT "id", "purpose", "digest" FROM public."creator_asset_storage_object""#,
        );
        assert_no_secret_or_object_path_projection_allow_personal_invitation_id(
            r#"SELECT "workId", "invitationId" FROM public."creator_work_collaborator" WHERE "userId" = $1"#,
        );
        assert_no_bare_for_update_on_join(
            r#"SELECT work."id" FROM public."creator_work" AS work LEFT JOIN public."creator_work_collaborator" AS c ON c."workId" = work."id" FOR UPDATE OF work"#,
        );
    }

    #[test]
    #[should_panic(expected = "objectpath leaked")]
    fn detects_object_path_projection_leak() {
        assert_no_secret_or_object_path_projection(
            r#"SELECT "digest", "objectPath" FROM public."creator_asset_storage_object""#,
        );
    }

    #[test]
    #[should_panic(expected = "FOR UPDATE OF")]
    fn detects_bare_for_update_on_join() {
        assert_no_bare_for_update_on_join(
            r#"SELECT work."id" FROM public."creator_work" AS work LEFT JOIN public."creator_work_collaborator" AS c ON c."workId" = work."id" FOR UPDATE"#,
        );
    }

    #[test]
    #[should_panic(expected = "double-shifted")]
    fn detects_naive_utc_double_shift() {
        assert_naive_utc_sql(
            r#"SELECT to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work""#,
        );
    }
}
