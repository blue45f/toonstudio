#![forbid(unsafe_code)]
//! 창작자 협업·채용(`creator_collab_*`, `creator_hiring_*`) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! 자동 DDL 금지(`0047`, `0078`, `0092` 마이그레이션이 스키마 정본).
//! - `HiringStore::tx`는 `PgRwPool::with_rw_tx` 내부에서 `SET LOCAL lock_timeout = '3s'`와
//!   `SELECT creator_hiring_require_ready()`만 실행해 풀러의 `statement_timeout = 4500`을 보존한다.
//! - `SELECT ... FOR SHARE` / `FOR UPDATE` 및 자문 잠금은 `with_rw_tx` 내부에서만 사용한다.

pub mod posts;
pub mod rooms;
pub mod teams;
pub mod career;
pub mod confirmations;
pub mod resumes;
pub mod slots_offers;
pub mod campaigns;

use std::future::Future;
use std::pin::Pin;

use deadpool_postgres::Transaction;
use serde_json::Value;

use crate::crypto::{constant_time_eq, format_iso8601_utc, parse_iso8601_ms, sha256_hex};
use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::routes::me_validation::is_valid_uuid;
use crate::security_middleware::ApiError;

pub const DAY_MS: u64 = 86_400_000;
pub const LOCK_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL lock_timeout = '3s'";
pub const HIRING_READY_SQL: &str = "SELECT creator_hiring_require_ready()";

pub const STORE_UNAVAILABLE_MSG: &str = "저장소 응답을 확인하지 못했어요. 완료로 처리하지 않았어요.";
pub const COLLAB_UNAVAILABLE_MSG: &str =
    "구인·의뢰 저장소에 연결하지 못했어요. 등록·지원 완료로 처리되지 않았어요. 잠시 후 다시 시도해 주세요.";
pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const INACTIVE_ACCOUNT_MSG: &str = "사용 가능한 계정으로 로그인해 주세요.";
pub const POST_NOT_FOUND_MSG: &str = "공고를 찾을 수 없어요.";
pub const POST_OWNER_FORBIDDEN_MSG: &str = "공고 작성자만 관리할 수 있어요.";
pub const POST_CLOSED_MSG: &str = "모집이 마감되었어요.";
pub const RECEIPT_DIGEST_CONFLICT_MSG: &str = "같은 요청 번호에 다른 내용이 사용되었어요.";
pub const AUTHOR_NAME_FALLBACK: &str = "창작자";

pub const SELECT_ACTIVE_USER_SHARE_SQL: &str =
    r#"SELECT id::text FROM public."user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
pub const SELECT_USER_STATUS_SHARE_SQL: &str =
    r#"SELECT status::text FROM public."user" WHERE id = $1::text FOR SHARE"#;
pub const SELECT_OPERATOR_ROLE_SQL: &str =
    r#"SELECT role::text FROM public."user" WHERE id = $1::text AND status = 'active' LIMIT 1"#;
pub const ADVISORY_LOCK_RECEIPT_SQL: &str =
    "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))";
pub const SELECT_RECEIPT_SQL: &str = r#"SELECT request_digest, result
FROM public.creator_hiring_receipt
WHERE actor_id = $1::text AND action = $2::text AND mutation_id = $3::text"#;
pub const INSERT_RECEIPT_SQL: &str = r#"INSERT INTO public.creator_hiring_receipt
  (actor_id, action, mutation_id, request_digest, result)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb)"#;
pub const LOCK_POST_SQL: &str = r#"SELECT
  id::text, "userId"::text, version, status::text, hidden,
  ("deletedAt" IS NOT NULL) AS deleted,
  COALESCE("deadlineAt" < clock_timestamp(), false) AS expired,
  CASE WHEN "deadlineAt" IS NULL THEN NULL ELSE to_char(("deadlineAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_collab_post
WHERE id = $1::text
FOR UPDATE"#;
pub const SELECT_CLOCK_NOW_SQL: &str =
    r#"SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

/// `with_rw_tx` 기반 `creator_hiring_*` 공통 트랜잭션 실행기.
pub struct HiringStore;

impl HiringStore {
    pub fn tx<F, T>(pool: &PgRwPool, op: F) -> Result<T, PgRwError>
    where
        F: for<'tx> FnOnce(
                &'tx Transaction<'tx>,
            ) -> Pin<Box<dyn Future<Output = Result<T, PgRwError>> + 'tx>>
            + 'static,
    {
        pool.with_rw_tx(|tx| {
            Box::pin(async move {
                ensure_hiring_ready_tx(tx).await?;
                op(tx).await
            })
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HiringPostRow {
    pub id: String,
    pub user_id: String,
    pub version: i32,
    pub status: String,
    pub hidden: bool,
    pub expired: bool,
    pub deadline_at: Option<String>,
    pub now_iso: String,
}

/// 트랜잭션 내 잠금 대기 상한을 `3s`로 제한하고 `0078` 준비 상태를 검증한다.
/// `PgRwPool::with_rw_tx`가 설정한 `statement_timeout = 4500`은 변경하지 않는다.
pub async fn ensure_hiring_ready_tx(tx: &Transaction<'_>) -> Result<(), PgRwError> {
    tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL)
        .await
        .map_err(map_hiring_pg_error)?;
    tx.query_one(HIRING_READY_SQL, &[])
        .await
        .map_err(map_hiring_pg_error)?;
    Ok(())
}

/// `creator_collab_*` 쓰기 트랜잭션에서 `lock_timeout = '3s'`만 적용한다(`0078` 미의존).
pub async fn set_lock_timeout_tx(tx: &Transaction<'_>) -> Result<(), PgRwError> {
    tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL)
        .await
        .map_err(map_hiring_pg_error)
}

pub fn require_non_empty_actor(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn require_uuid(raw: &str, message: &str) -> Result<String, PgRwError> {
    if is_valid_uuid(raw) {
        Ok(raw.to_string())
    } else {
        Err(PgRwError::BadRequest(message.to_string()))
    }
}

pub fn display_name(raw: Option<&str>) -> String {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => name.to_string(),
        None => AUTHOR_NAME_FALLBACK.to_string(),
    }
}

pub fn conflict_err(code: Option<&str>, message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: code.map(ToOwned::to_owned),
        message: message.to_string(),
        details: None,
    }
}

pub fn sort_unique_ids<'a>(user_ids: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut ids: Vec<String> = user_ids.into_iter().map(ToOwned::to_owned).collect();
    ids.sort();
    ids.dedup();
    ids
}

/// 활성 계정 행을 `FOR SHARE`로 잠가 계정 비활성화 트리거와의 경합을 직렬화한다.
pub async fn active_user_tx(tx: &Transaction<'_>, user_id: &str) -> Result<(), PgRwError> {
    let trimmed = user_id.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
    }
    let row = tx
        .query_opt(SELECT_ACTIVE_USER_SHARE_SQL, &[&trimmed])
        .await
        .map_err(map_hiring_pg_error)?;
    if row.is_none() {
        return Err(PgRwError::Unauthorized(INACTIVE_ACCOUNT_MSG.to_string()));
    }
    Ok(())
}

/// 다수 계정 행을 오름차순 정렬·중복 제거 후 `FOR SHARE`로 잠가 AB-BA 교착을 방지한다.
pub async fn active_users_sorted_tx<'a>(
    tx: &Transaction<'_>,
    user_ids: impl IntoIterator<Item = &'a str>,
) -> Result<Vec<String>, PgRwError> {
    let ids = sort_unique_ids(user_ids);
    for uid in &ids {
        active_user_tx(tx, uid).await?;
    }
    Ok(ids)
}

/// `creator_collab_post` 행을 `FOR UPDATE`로 잠그고 삭제 여부를 확인한다.
pub async fn lock_post_tx(tx: &Transaction<'_>, post_id: &str) -> Result<HiringPostRow, PgRwError> {
    let row = tx
        .query_opt(LOCK_POST_SQL, &[&post_id])
        .await
        .map_err(map_hiring_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()))?;
    let deleted: bool = row.try_get(5).map_err(decode_err)?;
    if deleted {
        return Err(PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()));
    }
    Ok(HiringPostRow {
        id: row.try_get(0).map_err(decode_err)?,
        user_id: row.try_get(1).map_err(decode_err)?,
        version: row.try_get(2).map_err(decode_err)?,
        status: row.try_get(3).map_err(decode_err)?,
        hidden: row.try_get(4).map_err(decode_err)?,
        expired: row.try_get(6).map_err(decode_err)?,
        deadline_at: row.try_get(7).map_err(decode_err)?,
        now_iso: row.try_get(8).map_err(decode_err)?,
    })
}

pub fn check_post_owner(post: &HiringPostRow, actor: &str) -> Result<(), PgRwError> {
    if post.user_id != actor {
        return Err(PgRwError::Forbidden(POST_OWNER_FORBIDDEN_MSG.to_string()));
    }
    Ok(())
}

pub fn check_post_open(post: &HiringPostRow) -> Result<(), PgRwError> {
    if post.hidden {
        return Err(PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()));
    }
    if post.status != "open" || post.expired {
        return Err(conflict_err(Some("collab_post_closed"), POST_CLOSED_MSG));
    }
    Ok(())
}

pub fn is_operator_role(raw: Option<&str>) -> bool {
    matches!(normalize_user_role(raw).as_str(), "admin" | "operator")
}

/// 쓰기 트랜잭션 내부에서 활성 `admin`/`operator` 여부를 확인한다.
pub async fn is_operator_tx(
    tx: &Transaction<'_>,
    user_id: Option<&str>,
) -> Result<bool, PgRwError> {
    let Some(uid) = user_id.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(false);
    };
    let row = tx
        .query_opt(SELECT_OPERATOR_ROLE_SQL, &[&uid])
        .await
        .map_err(map_hiring_pg_error)?;
    let role: Option<String> = row.map(|r| r.try_get(0)).transpose().map_err(decode_err)?;
    Ok(is_operator_role(role.as_deref()))
}

/// 읽기 전용 `with_query_client` 레인에서 활성 `admin`/`operator` 여부를 확인한다(잠금 없음).
pub async fn is_operator_client(
    client: &PgRwClient<'_>,
    user_id: Option<&str>,
) -> Result<bool, PgRwError> {
    let Some(uid) = user_id.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(false);
    };
    let row = client
        .query_opt(SELECT_OPERATOR_ROLE_SQL, &[&uid])
        .await
        .map_err(map_hiring_pg_error)?;
    let role: Option<String> = row.map(|r| r.try_get(0)).transpose().map_err(decode_err)?;
    Ok(is_operator_role(role.as_deref()))
}

pub fn receipt_digest(input: &Value) -> Result<String, PgRwError> {
    let serialized = serde_json::to_string(input)
        .map_err(|_| PgRwError::BadRequest("요청 본문을 확인해 주세요.".to_string()))?;
    Ok(sha256_hex(serialized.as_bytes()))
}

/// 멱등성 키 자문 잠금을 획득한 뒤 기존 영수증과 본문 SHA-256 다이제스트를 대조한다.
pub async fn check_receipt_tx(
    tx: &Transaction<'_>,
    actor: &str,
    action: &str,
    mutation_id: &str,
    input: &Value,
) -> Result<Option<Value>, PgRwError> {
    let lock_key = format!("hiring-receipt:{actor}:{action}:{mutation_id}");
    tx.execute(ADVISORY_LOCK_RECEIPT_SQL, &[&lock_key])
        .await
        .map_err(map_hiring_pg_error)?;
    let row = tx
        .query_opt(SELECT_RECEIPT_SQL, &[&actor, &action, &mutation_id])
        .await
        .map_err(map_hiring_pg_error)?;
    let Some(row) = row else {
        return Ok(None);
    };
    let stored_digest: String = row.try_get(0).map_err(decode_err)?;
    let stored_result: Value = row.try_get(1).map_err(decode_err)?;
    let expected = receipt_digest(input)?;
    if !constant_time_eq(stored_digest.as_bytes(), expected.as_bytes()) {
        return Err(conflict_err(
            Some("hiring_receipt_conflict"),
            RECEIPT_DIGEST_CONFLICT_MSG,
        ));
    }
    Ok(Some(stored_result))
}

pub async fn insert_receipt_tx(
    tx: &Transaction<'_>,
    actor: &str,
    action: &str,
    mutation_id: &str,
    input: &Value,
    result: &Value,
) -> Result<(), PgRwError> {
    let digest = receipt_digest(input)?;
    tx.execute(
        INSERT_RECEIPT_SQL,
        &[&actor, &action, &mutation_id, &digest, result],
    )
    .await
    .map_err(map_hiring_pg_error)?;
    Ok(())
}

/// PostgreSQL `LIKE`/`ILIKE` 패턴 리터럴(`ESCAPE '\'`)을 이스케이프한다.
pub fn escape_like(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// `YYYY-MM-DD` 날짜를 KST(`+09:00`) 당일 `23:59:59.999` UTC 에포크 밀리초로 변환한다.
pub fn kst_deadline_end_ms(date: &str) -> Option<u64> {
    let b = date.as_bytes();
    if b.len() != 10
        || b[4] != b'-'
        || b[7] != b'-'
        || !b[0..4].iter().all(u8::is_ascii_digit)
        || !b[5..7].iter().all(u8::is_ascii_digit)
        || !b[8..10].iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    let midnight = parse_iso8601_ms(&format!("{date}T00:00:00.000Z"))?;
    if midnight < 0 || format_iso8601_utc(midnight as u64).get(0..10) != Some(date) {
        return None;
    }
    let end = parse_iso8601_ms(&format!("{date}T23:59:59.999+09:00"))?;
    (end >= 0).then_some(end as u64)
}

pub fn map_hiring_sqlstate(code: &str) -> PgRwError {
    match code {
        "23505" => conflict_err(None, "이미 처리되었거나 중복된 항목이에요."),
        "23514" => conflict_err(None, "현재 상태에서는 변경할 수 없어요."),
        "23503" => PgRwError::NotFound("연결된 대상 또는 계정을 찾을 수 없어요.".to_string()),
        "22P02" | "22P05" | "22021" | "22007" | "22008" => {
            PgRwError::BadRequest("요청 입력 형식을 확인해 주세요.".to_string())
        }
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

/// SQL 인자·DSN·이력서·연락처·드라이버 원문이 외부로 노출되지 않도록 축약 매핑한다.
pub fn map_hiring_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        return map_hiring_sqlstate(db_err.code().code());
    }
    PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
}

pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
}

pub fn api_error_to_pg_rw(err: ApiError) -> PgRwError {
    let msg = err
        .body
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or(STORE_UNAVAILABLE_MSG)
        .to_string();
    let code = err
        .body
        .get("code")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    match err.status {
        400 => PgRwError::BadRequest(msg),
        401 => PgRwError::Unauthorized(msg),
        403 => PgRwError::Forbidden(msg),
        404 => PgRwError::NotFound(msg),
        409 => PgRwError::Conflict {
            code,
            message: msg,
            details: None,
        },
        429 => PgRwError::RateLimited(msg),
        _ => PgRwError::Unavailable(msg),
    }
}

#[cfg(test)]
pub(crate) fn strip_sql_literals_and_idents(sql_text: &str) -> String {
    let mut out = String::with_capacity(sql_text.len());
    let chars: Vec<char> = sql_text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            '\'' | '"' => {
                let quote = chars[i];
                out.push(' ');
                i += 1;
                while i < chars.len() {
                    if chars[i] == quote {
                        if chars.get(i + 1) == Some(&quote) {
                            i += 2;
                            continue;
                        }
                        i += 1;
                        break;
                    }
                    i += 1;
                }
            }
            ch => {
                out.push(ch);
                i += 1;
            }
        }
    }
    out
}

#[cfg(test)]
pub(crate) fn assert_zero_ddl_and_placeholders(sql_text: &str, expected_params: usize) {
    let stripped = strip_sql_literals_and_idents(sql_text);
    let upper = stripped.to_ascii_uppercase();
    for forbidden in [
        "CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE ", "VACUUM ", "SETVAL(",
        "NEXTVAL(",
    ] {
        assert!(!upper.contains(forbidden), "DDL token {forbidden:?} in:\n{sql_text}");
    }
    let bytes = stripped.as_bytes();
    let mut nums = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() {
                end += 1;
            }
            if end > start {
                let n: usize = stripped[start..end].parse().expect("valid placeholder");
                nums.push(n);
                i = end;
                continue;
            }
        }
        i += 1;
    }
    assert!(!nums.contains(&0), "placeholder $0 in:\n{sql_text}");
    nums.sort_unstable();
    nums.dedup();
    let expected: Vec<usize> = (1..=expected_params).collect();
    assert_eq!(nums, expected, "placeholders mismatch in:\n{sql_text}");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn shared_sql_is_zero_ddl_and_preserves_statement_timeout() {
        assert!(LOCK_TIMEOUT_LOCAL_SQL.eq_ignore_ascii_case("SET LOCAL lock_timeout = '3s'"));
        assert!(!LOCK_TIMEOUT_LOCAL_SQL.to_ascii_lowercase().contains("statement_timeout"));
        for &(stmt, params) in &[
            (HIRING_READY_SQL, 0),
            (SELECT_ACTIVE_USER_SHARE_SQL, 1),
            (SELECT_USER_STATUS_SHARE_SQL, 1),
            (SELECT_OPERATOR_ROLE_SQL, 1),
            (ADVISORY_LOCK_RECEIPT_SQL, 1),
            (SELECT_RECEIPT_SQL, 3),
            (INSERT_RECEIPT_SQL, 5),
            (LOCK_POST_SQL, 1),
            (SELECT_CLOCK_NOW_SQL, 0),
        ] {
            assert_zero_ddl_and_placeholders(stmt, params);
        }
        assert!(SELECT_OPERATOR_ROLE_SQL.contains("status = 'active'"));
        assert!(!SELECT_OPERATOR_ROLE_SQL.contains("FOR SHARE"));
        assert!(!SELECT_OPERATOR_ROLE_SQL.contains("FOR UPDATE"));
    }

    #[test]
    fn kst_deadline_end_ms_handles_timezone_leap_years_and_invalid_dates() {
        let normal = kst_deadline_end_ms("2026-12-27").unwrap();
        assert_eq!(format_iso8601_utc(normal), "2026-12-27T14:59:59.999Z");
        let leap = kst_deadline_end_ms("2028-02-29").unwrap();
        assert_eq!(format_iso8601_utc(leap), "2028-02-29T14:59:59.999Z");
        assert_eq!(kst_deadline_end_ms("2026-02-29"), None);
        assert_eq!(kst_deadline_end_ms("2026-02-30"), None);
        assert_eq!(kst_deadline_end_ms("2026-13-01"), None);
        assert_eq!(kst_deadline_end_ms("1969-12-31"), None);
        assert_eq!(kst_deadline_end_ms("2026-12-7"), None);
    }

    #[test]
    fn escape_like_sort_unique_operator_digest_and_sqlstate_mapping() {
        assert_eq!(escape_like(r"a%b_c\d"), r"a\%b\_c\\d");
        assert_eq!(
            sort_unique_ids(["user-c", "user-a", "user-b", "user-a"]),
            vec!["user-a", "user-b", "user-c"]
        );
        assert!(is_operator_role(Some("admin")));
        assert!(is_operator_role(Some(" OPERATOR ")));
        assert!(!is_operator_role(Some("creator")));
        assert!(!is_operator_role(Some("user")));
        assert!(!is_operator_role(None));

        let d1 = receipt_digest(&json!({ "b": 2, "a": 1 })).unwrap();
        let d2 = receipt_digest(&json!({ "a": 1, "b": 2 })).unwrap();
        assert_eq!(d1, d2);
        assert_eq!(d1.len(), 64);

        assert!(matches!(map_hiring_sqlstate("23505"), PgRwError::Conflict { .. }));
        assert!(matches!(map_hiring_sqlstate("23514"), PgRwError::Conflict { .. }));
        assert!(matches!(map_hiring_sqlstate("23503"), PgRwError::NotFound(_)));
        assert!(matches!(map_hiring_sqlstate("22P02"), PgRwError::BadRequest(_)));
        assert_eq!(
            map_hiring_sqlstate("55P03"),
            PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
        );
        assert_eq!(
            map_hiring_sqlstate("42P01"),
            PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
        );
    }
}
