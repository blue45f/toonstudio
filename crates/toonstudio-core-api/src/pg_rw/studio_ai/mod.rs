#![forbid(unsafe_code)]
//! Studio AI 도메인(`0001`/`0014`/`0018`/`0019`/`0028`/`0052`/`0056`/`0060`/`0114`/`0115`/`0135`/`0153`/`0155`/`0156`/`0171`)
//! PostgreSQL 17 직접 읽기/쓰기 저장소 계층.
//!
//! 핵심 불변식:
//! - 런타임 DDL(`CREATE`/`ALTER`/`DROP`/`TRUNCATE`/`GRANT`/`REVOKE`) 금지.
//! - `with_query_client` 읽기 경로는 `FOR SHARE`/`FOR UPDATE`·advisory lock·쓰기 없이 비잠금 유지.
//! - 외부 LLM/3D/ComfyUI HTTP 호출 동안 DB 트랜잭션이나 커넥션을 절대 점유하지 않음.
//! - `claim_token`, `sealed_identity`, `leaseTokenHash`, 원본 `Idempotency-Key`, DSN, 원시 SQLSTATE 노출 금지.

pub mod comic_director;
pub mod cost_ledger;
pub mod layered_stage;
pub mod monthly_credits;
pub mod quota_admission;
pub mod scenario_projects;
pub mod three_d_jobs;

use serde_json::Value;

use crate::pg_rw::PgRwError;

pub const MAX_ID_LEN: usize = 256;

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const INVALID_INPUT_MSG: &str = "AI 요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 잠시 확인한 뒤 다시 시도해 주세요.";
pub const NOT_FOUND_MSG: &str = "요청한 AI 작업 기록을 찾을 수 없어요.";
pub const RATE_LIMITED_MSG: &str = "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.";
pub const SCHEMA_UNAVAILABLE_MSG: &str =
    "AI 저장소 스키마를 준비하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub const STORE_UNAVAILABLE_MSG: &str =
    "AI 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.";
pub const ROW_DECODE_ERR_MSG: &str = "studio ai row decode error";

/// 행 디코딩 실패를 원시 컬럼·값·DSN 없이 고정 메시지로 축약한다.
pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.to_string())
}

pub fn conflict_err(code: Option<&str>, message: &str) -> PgRwError {
    PgRwError::Conflict {
        code: code.map(str::to_string),
        message: message.to_string(),
        details: None,
    }
}

pub fn map_ai_sqlstate(code: &str) -> PgRwError {
    match code {
        "23505" => conflict_err(None, CONFLICT_MSG),
        "40001" | "40P01" | "55P03" => conflict_err(Some("retryable_conflict"), CONFLICT_MSG),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" | "23502" | "23503"
        | "23514" => PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()),
        "42P01" | "42703" | "42501" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

/// PostgreSQL 오류에서 DSN·SQLSTATE·원시 DETAIL을 제거해 안전한 도메인 오류로 변환한다.
pub fn map_ai_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error() {
        Some(db_err) => map_ai_sqlstate(db_err.code().code()),
        None => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

pub fn unique_violation_constraint(err: &tokio_postgres::Error) -> Option<&str> {
    let db_err = err.as_db_error()?;
    (db_err.code().code() == "23505")
        .then(|| db_err.constraint())
        .flatten()
}

/// 미인증·공백·제어문자 포함·과장된 사용자 ID를 `401`로 거부한다.
pub fn require_user_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || raw.len() > MAX_ID_LEN
        || raw.chars().any(|ch| ch.is_control())
    {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn require_non_empty_id(raw: &str, label: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_ID_LEN
        || raw.chars().any(|ch| ch.is_control())
    {
        return Err(PgRwError::BadRequest(format!("{label} 값이 올바르지 않아요.")));
    }
    Ok(trimmed.to_string())
}

pub fn is_lower_hex_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn is_utc_month_key(value: &str) -> bool {
    let b = value.as_bytes();
    if b.len() != 7 || b[4] != b'-' {
        return false;
    }
    if !b[0..4].iter().all(u8::is_ascii_digit) || !b[5..7].iter().all(u8::is_ascii_digit) {
        return false;
    }
    let Ok(month) = value[5..7].parse::<u8>() else {
        return false;
    };
    (1..=12).contains(&month)
}

pub fn is_utc_day_key(value: &str) -> bool {
    let b = value.as_bytes();
    if b.len() != 10 || b[7] != b'-' || !is_utc_month_key(&value[0..7]) {
        return false;
    }
    if !b[8..10].iter().all(u8::is_ascii_digit) {
        return false;
    }
    let (Ok(year), Ok(month), Ok(day)) = (
        value[0..4].parse::<u16>(),
        value[5..7].parse::<u8>(),
        value[8..10].parse::<u8>(),
    ) else {
        return false;
    };
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            let leap = (year.is_multiple_of(4) && !year.is_multiple_of(100))
                || year.is_multiple_of(400);
            if leap { 29 } else { 28 }
        }
        _ => return false,
    };
    (1..=max_day).contains(&day)
}

pub fn require_json_object(
    value: &Value,
    max_bytes: usize,
    label: &str,
) -> Result<Value, PgRwError> {
    if !value.is_object() {
        return Err(PgRwError::BadRequest(format!(
            "{label} 데이터는 JSON 객체여야 해요."
        )));
    }
    let encoded = serde_json::to_vec(value)
        .map_err(|_| PgRwError::BadRequest(format!("{label} JSON 직렬화에 실패했어요.")))?;
    if encoded.len() > max_bytes {
        return Err(PgRwError::BadRequest(format!(
            "{label} 크기가 허용 한도({max_bytes} bytes)를 초과했어요."
        )));
    }
    Ok(value.clone())
}

#[cfg(test)]
pub(crate) fn normalize_sql_upper(sql_text: &str) -> String {
    let mut out = String::with_capacity(sql_text.len());
    let mut prev_space = false;
    for ch in sql_text.chars() {
        if ch.is_whitespace() {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch.to_ascii_uppercase());
            prev_space = false;
        }
    }
    out
}

#[cfg(test)]
pub fn assert_no_runtime_ddl(sql_text: &str) {
    let upper = normalize_sql_upper(sql_text);
    for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
        assert!(
            !upper.contains(kw),
            "unexpected DDL keyword {kw} in SQL: {sql_text}"
        );
    }
}

#[cfg(test)]
pub fn assert_lock_free_read_sql(sql_text: &str) {
    let upper = normalize_sql_upper(sql_text);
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
pub fn assert_sequential_placeholders(sql_text: &str, expected_count: usize) {
    let mut found = std::collections::BTreeSet::new();
    let bytes = sql_text.as_bytes();
    let (mut in_single, mut i) = (false, 0_usize);
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            if in_single && bytes.get(i + 1) == Some(&b'\'') {
                i += 2;
                continue;
            }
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
pub(crate) fn assert_no_column_in_projections(sql_text: &str, forbidden_cols: &[&str]) {
    let lower = normalize_sql_upper(sql_text).to_ascii_lowercase();
    if let Some(select_pos) = lower.find("select ") {
        let after = &lower[select_pos + "select ".len()..];
        let bytes = after.as_bytes();
        let mut depth = 0_usize;
        let mut from_idx = after.len();
        for i in 0..bytes.len() {
            match bytes[i] {
                b'(' => depth += 1,
                b')' => depth = depth.saturating_sub(1),
                _ if depth == 0 && after[i..].starts_with(" from ") => {
                    from_idx = i;
                    break;
                }
                _ => {}
            }
        }
        let proj = &after[..from_idx];
        for col in forbidden_cols {
            assert!(
                !proj.contains(&col.to_ascii_lowercase()),
                "forbidden column {col} leaked in SELECT projection: {sql_text}"
            );
        }
    }
    if let Some(ret_pos) = lower.find(" returning ") {
        let ret = &lower[ret_pos..];
        for col in forbidden_cols {
            assert!(
                !ret.contains(&col.to_ascii_lowercase()),
                "forbidden column {col} leaked in RETURNING projection: {sql_text}"
            );
        }
    }
}

#[cfg(test)]
pub(crate) fn assert_no_secret_fields_in_json(value: &Value, forbidden: &[&str]) {
    match value {
        Value::Object(map) => {
            for (k, v) in map {
                for bad in forbidden {
                    assert_ne!(
                        k, bad,
                        "forbidden secret field {bad} present in serialized DTO"
                    );
                }
                assert_no_secret_fields_in_json(v, forbidden);
            }
        }
        Value::Array(items) => {
            for item in items {
                assert_no_secret_fields_in_json(item, forbidden);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_ids_dates_hashes_and_redacts_errors() {
        assert_eq!(require_user_id("  u-123  ").unwrap(), "u-123");
        assert!(matches!(require_user_id(""), Err(PgRwError::Unauthorized(_))));
        assert!(matches!(
            require_user_id("u-1\0x"),
            Err(PgRwError::Unauthorized(_))
        ));
        assert!(matches!(
            require_non_empty_id("   ", "sessionId"),
            Err(PgRwError::BadRequest(_))
        ));
        assert!(is_lower_hex_sha256(&"a".repeat(64)));
        assert!(!is_lower_hex_sha256(&"A".repeat(64)));
        assert!(!is_lower_hex_sha256(&"a".repeat(63)));
        assert!(is_utc_month_key("2026-12"));
        assert!(!is_utc_month_key("2026-13"));
        assert!(!is_utc_month_key("2026-00"));
        assert!(is_utc_day_key("2024-02-29"));
        assert!(!is_utc_day_key("2026-02-29"));
        assert!(!is_utc_day_key("2026-04-31"));
        assert_eq!(map_ai_sqlstate("23505"), conflict_err(None, CONFLICT_MSG));
        assert_eq!(
            map_ai_sqlstate("23514"),
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        );
        assert_eq!(
            map_ai_sqlstate("42P01"),
            PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string())
        );
        for msg in [
            ROW_DECODE_ERR_MSG,
            SCHEMA_UNAVAILABLE_MSG,
            STORE_UNAVAILABLE_MSG,
            INVALID_INPUT_MSG,
            CONFLICT_MSG,
        ] {
            for leaked in ["postgres://", "SQLSTATE", "DETAIL", "Key (", "claim_token", "sealed_identity"] {
                assert!(!msg.contains(leaked), "leaked {leaked:?} in {msg:?}");
            }
        }
        assert_no_runtime_ddl("SELECT \"createdAt\" FROM studio_ai_daily_quota WHERE \"usageDay\" = $1::text::date");
        assert_lock_free_read_sql("SELECT \"userId\" FROM studio_ai_daily_quota WHERE \"userId\" = $1::text");
        assert_sequential_placeholders("SELECT '$99' AS lit, $1::text, $2::integer", 2);
        assert_no_secret_fields_in_json(&json!({ "id": "j1", "status": "ready" }), &["claim_token", "sealed_identity"]);
    }
}
