#![forbid(unsafe_code)]
//! 실시간 스튜디오 협업(`creator_work_crdt_*`, `creator_work_live_lock*`, `creator_work_op_*`)
//! PostgreSQL 17 직접 R/W 공용 헬퍼, advisory lock 규약, 오류 비식별화 및 검증 유틸리티.
//!
//! - 정본 마이그레이션: `0005`, `0006`, `0012`, `0015`, `0017`, `0111`.
//! - 런타임 DDL 금지. DB 오류 원문(SQLSTATE·DSN·비밀번호·SQL 파라미터)은 고정 문구로 대체한다.

pub mod crdt_store;
pub mod crdt_tx_append;
pub mod locks_and_ops;

use deadpool_postgres::{Client, Transaction};
use tokio_postgres::IsolationLevel;

use crate::crypto::parse_iso8601_ms;
use crate::pg_rw::PgRwError;
use crate::pg_tls::redact_pg_error_text;

pub const STATEMENT_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL statement_timeout = 4500";
pub const MAX_IDENTIFIER_CHARS: usize = 160;

pub const STUDIO_CRDT_ADVISORY_LOCK_NAMESPACE: &str = "toonspectrum:creator-work-crdt:v1:";
pub const STUDIO_LIVE_LOCK_ADVISORY_NAMESPACE: &str = "toonspectrum:creator-work-live-lock:v1:";
pub const STUDIO_OP_ADVISORY_LOCK_NAMESPACE: &str = "toonspectrum:creator-work-op-log:v1:";

pub const ADVISORY_LOCK_CRDT_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended('toonspectrum:creator-work-crdt:v1:' || $1::text, 0))";
pub const ADVISORY_LOCK_LIVE_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended('toonspectrum:creator-work-live-lock:v1:' || $1::text, 0))";
pub const ADVISORY_LOCK_OP_LOG_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended('toonspectrum:creator-work-op-log:v1:' || $1::text, 0))";

pub const SQLSTATE_UNIQUE_VIOLATION: &str = "23505";
pub const SQLSTATE_FOREIGN_KEY_VIOLATION: &str = "23503";
pub const SQLSTATE_CHECK_VIOLATION: &str = "23514";

pub(crate) fn unavailable(message: &'static str) -> PgRwError {
    PgRwError::Unavailable(message.into())
}

pub(crate) fn map_pg_unavailable(_err: tokio_postgres::Error, message: &'static str) -> PgRwError {
    // SQLSTATE·DSN·SQL 파라미터를 외부 오류 문구에 남기지 않는다.
    unavailable(message)
}

pub(crate) fn pg_sqlstate(err: &tokio_postgres::Error) -> Option<&str> {
    err.as_db_error().map(|db_err| db_err.code().code())
}

/// raw 오류 텍스트에서 DSN·비밀번호·SQLSTATE 단서를 제거한다.
pub fn redact_pg_message(raw: &str, dsn: &str, fallback: &'static str) -> String {
    let redacted = redact_pg_error_text(raw, dsn);
    let upper = redacted.to_ascii_uppercase();
    if upper.contains("SQLSTATE")
        || upper.contains("POSTGRES://")
        || upper.contains("POSTGRESQL://")
    {
        return fallback.to_string();
    }
    redacted
}

pub(crate) async fn begin_tx<'a>(
    client: &'a mut Client,
    isolation: Option<IsolationLevel>,
    read_only: bool,
    set_local_timeout: bool,
    unavailable_msg: &'static str,
) -> Result<Transaction<'a>, PgRwError> {
    let mut builder = client.build_transaction().read_only(read_only);
    if let Some(level) = isolation {
        builder = builder.isolation_level(level);
    }
    let tx = builder
        .start()
        .await
        .map_err(|err| map_pg_unavailable(err, unavailable_msg))?;
    if set_local_timeout {
        tx.batch_execute(STATEMENT_TIMEOUT_LOCAL_SQL)
            .await
            .map_err(|err| map_pg_unavailable(err, unavailable_msg))?;
    }
    Ok(tx)
}

pub(crate) async fn finish_tx<T>(
    tx: Transaction<'_>,
    outcome: Result<T, PgRwError>,
    unavailable_msg: &'static str,
) -> Result<T, PgRwError> {
    match outcome {
        Ok(value) => {
            tx.commit()
                .await
                .map_err(|err| map_pg_unavailable(err, unavailable_msg))?;
            Ok(value)
        }
        Err(err) => {
            let _ = tx.rollback().await;
            Err(err)
        }
    }
}

pub(crate) async fn acquire_work_lock(
    tx: &Transaction<'_>,
    lock_sql: &'static str,
    work_id: &str,
    unavailable_msg: &'static str,
) -> Result<(), PgRwError> {
    tx.query_opt(lock_sql, &[&work_id])
        .await
        .map_err(|err| map_pg_unavailable(err, unavailable_msg))?;
    Ok(())
}

pub(crate) fn has_control_chars(value: &str) -> bool {
    value.chars().any(|ch| {
        let cp = u32::from(ch);
        cp <= 0x1f || (0x7f..=0x9f).contains(&cp)
    })
}

pub(crate) fn validate_bounded_id(
    raw: &str,
    min_chars: usize,
    max_chars: usize,
    error_msg: &'static str,
) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let count = trimmed.chars().count();
    if count < min_chars || count > max_chars || trimmed != raw || has_control_chars(trimmed) {
        return Err(PgRwError::BadRequest(error_msg.into()));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn validate_work_id(work_id: &str, error_msg: &'static str) -> Result<String, PgRwError> {
    validate_bounded_id(work_id, 1, MAX_IDENTIFIER_CHARS, error_msg)
}

pub(crate) fn is_lowercase_hex_64(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// PostgreSQL `0015` CHECK와 동일한 소문자 UUID v1~v8 형식 검사.
pub(crate) fn is_pg_rfc_uuid(value: &str) -> bool {
    let b = value.as_bytes();
    if b.len() != 36 || b[8] != b'-' || b[13] != b'-' || b[18] != b'-' || b[23] != b'-' {
        return false;
    }
    let is_lhex = |c: u8| c.is_ascii_digit() || (b'a'..=b'f').contains(&c);
    let version_ok = (b'1'..=b'8').contains(&b[14]);
    let variant_ok = matches!(b[19], b'8' | b'9' | b'a' | b'b');
    if !version_ok || !variant_ok {
        return false;
    }
    for (idx, &byte) in b.iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            continue;
        }
        if !is_lhex(byte) {
            return false;
        }
    }
    true
}

/// PostgreSQL `0015` CHECK(`^[A-Za-z0-9][A-Za-z0-9._:@-]*$`, 1..=160)와 동일한 검사.
pub(crate) fn is_safe_scope_id(value: &str) -> bool {
    let b = value.as_bytes();
    if b.is_empty() || b.len() > MAX_IDENTIFIER_CHARS || !b[0].is_ascii_alphanumeric() {
        return false;
    }
    b[1..]
        .iter()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'@' | b'-'))
}

/// PostgreSQL `0015` CHECK(`^(0|[1-9][0-9]{0,19})$`)와 동일한 논리 시계 검사.
pub(crate) fn is_logical_clock(value: &str) -> bool {
    if value == "0" {
        return true;
    }
    let b = value.as_bytes();
    !b.is_empty()
        && b.len() <= 20
        && (b'1'..=b'9').contains(&b[0])
        && b[1..].iter().all(u8::is_ascii_digit)
}

pub(crate) fn parse_iso_utc_ms(raw: &str, error_msg: &'static str) -> Result<i64, PgRwError> {
    if has_control_chars(raw) {
        return Err(PgRwError::BadRequest(error_msg.into()));
    }
    parse_iso8601_ms(raw).ok_or_else(|| PgRwError::BadRequest(error_msg.into()))
}

#[cfg(test)]
pub(crate) mod test_support {
    use std::collections::BTreeSet;

    pub fn has_keyword(sql: &str, keyword: &str) -> bool {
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

    pub fn assert_zero_ddl(sqls: &[&str]) {
        for sql in sqls {
            assert!(!sql.contains(';'), "multi-statement forbidden: {sql}");
            let upper = sql.to_ascii_uppercase();
            for kw in [
                "CREATE",
                "ALTER",
                "DROP",
                "TRUNCATE",
                "GRANT",
                "REVOKE",
                "VACUUM",
                "COPY",
                "LOCK TABLE",
                "PREPARE",
                "DEALLOCATE",
            ] {
                assert!(!has_keyword(&upper, kw), "forbidden DDL {kw} in {sql}");
            }
        }
    }

    pub fn assert_ro_lock_free(sqls: &[&str]) {
        assert_zero_ddl(sqls);
        for sql in sqls {
            let upper = sql.to_ascii_uppercase();
            assert!(upper.starts_with("SELECT "), "must start with SELECT: {sql}");
            for kw in [
                "INSERT",
                "UPDATE",
                "DELETE",
                "MERGE",
                "FOR UPDATE",
                "FOR SHARE",
                "FOR NO KEY UPDATE",
                "FOR KEY SHARE",
                "PG_ADVISORY_XACT_LOCK",
            ] {
                assert!(!has_keyword(&upper, kw), "forbidden RO keyword {kw} in {sql}");
            }
        }
    }

    pub fn assert_sequential_placeholders(sql: &str) {
        let bytes = sql.as_bytes();
        let mut found = BTreeSet::new();
        let mut idx = 0;
        while idx < bytes.len() {
            if bytes[idx] == b'$' {
                let start = idx + 1;
                let mut end = start;
                while end < bytes.len() && bytes[end].is_ascii_digit() {
                    end += 1;
                }
                if end > start {
                    let num: usize = sql[start..end].parse().expect("valid placeholder index");
                    assert!(num >= 1, "placeholder $0 forbidden in {sql}");
                    found.insert(num);
                    idx = end;
                    continue;
                }
            }
            idx += 1;
        }
        if let Some(&max_idx) = found.iter().next_back() {
            let expected: BTreeSet<usize> = (1..=max_idx).collect();
            assert_eq!(found, expected, "non-sequential placeholders in {sql}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::*;
    use super::*;

    #[test]
    fn advisory_lock_sql_matches_nestjs_namespaces_and_has_zero_ddl() {
        let locks = [
            ADVISORY_LOCK_CRDT_SQL,
            ADVISORY_LOCK_LIVE_LOCK_SQL,
            ADVISORY_LOCK_OP_LOG_SQL,
        ];
        assert_zero_ddl(&locks);
        for sql in locks {
            assert_sequential_placeholders(sql);
            assert!(sql.contains("hashtextextended("));
            assert!(sql.ends_with("|| $1::text, 0))"));
        }
        assert!(ADVISORY_LOCK_CRDT_SQL.contains(STUDIO_CRDT_ADVISORY_LOCK_NAMESPACE));
        assert!(ADVISORY_LOCK_LIVE_LOCK_SQL.contains(STUDIO_LIVE_LOCK_ADVISORY_NAMESPACE));
        assert!(ADVISORY_LOCK_OP_LOG_SQL.contains(STUDIO_OP_ADVISORY_LOCK_NAMESPACE));
        assert_eq!(
            STUDIO_CRDT_ADVISORY_LOCK_NAMESPACE,
            "toonspectrum:creator-work-crdt:v1:"
        );
        assert_eq!(
            STUDIO_LIVE_LOCK_ADVISORY_NAMESPACE,
            "toonspectrum:creator-work-live-lock:v1:"
        );
        assert_eq!(
            STUDIO_OP_ADVISORY_LOCK_NAMESPACE,
            "toonspectrum:creator-work-op-log:v1:"
        );
    }

    #[test]
    fn redacts_dsn_and_sqlstate_and_validates_identifiers() {
        let dsn = concat!("postgres", "://", "app:S3cr%40t@db.internal:5432/toonstudio");
        let leaked = concat!("connection failed for postgres", "://", "app:S3cr%40t@db.internal:5432/toonstudio SQLSTATE 42P01");
        let safe = redact_pg_message(leaked, dsn, "저장소 오류");
        assert_eq!(safe, "저장소 오류");
        assert!(!safe.contains("S3cr") && !safe.contains("SQLSTATE") && !safe.contains("postgres://"));

        assert!(validate_work_id("work-123", "bad").is_ok());
        assert!(validate_work_id(" work-123", "bad").is_err());
        assert!(validate_work_id("work\0bad", "bad").is_err());
        assert!(is_lowercase_hex_64(&"a".repeat(64)));
        assert!(!is_lowercase_hex_64(&"A".repeat(64)));
        assert!(is_pg_rfc_uuid("550e8400-e29b-41d4-a716-446655440000"));
        assert!(!is_pg_rfc_uuid("550e8400-e29b-01d4-a716-446655440000"));
        assert!(!is_pg_rfc_uuid("550e8400-e29b-41d4-0716-446655440000"));
        assert!(is_safe_scope_id("surface:main_1.0@a-b"));
        assert!(!is_safe_scope_id("_leading"));
        assert!(is_logical_clock("0"));
        assert!(is_logical_clock("42"));
        assert!(!is_logical_clock("01"));
    }
}
