#![forbid(unsafe_code)]
//! `me` 도메인(15개 라우트) PostgreSQL 17 직접 읽기/쓰기 저장소 (런타임 DDL 금지).
//!
//! - `hydration`: `GET /api/me` 전체 하이드레이션 조회.
//! - `profile`: `PATCH /api/me/profile`, `DELETE /api/me/account`.
//! - `social`: `POST/DELETE /api/me/review`, `POST /api/me/review-like`,
//!   `POST /api/me/rating`, `POST /api/me/read`, `POST /api/me/subscription`.
//! - `collections`: `POST /api/me/collection` 및 `merge_owned_collections`.
//! - `merge`: `POST /api/me/merge` 벌크 병합.
//! - `canon_world`: `GET/PUT /api/me/canon-characters`, `GET/PUT /api/me/comic-world`.

pub mod canon_world;
pub mod collections;
pub mod hydration;
pub mod merge;
pub mod profile;
pub mod social;

pub use canon_world::{
    empty_canon_document, empty_comic_world_document, get_canon_characters, get_comic_world,
    put_canon_characters, put_comic_world,
};
pub use collections::{merge_owned_collections, mutate_collection};
pub use hydration::load_me;
pub use merge::merge_local_state;
pub use profile::{delete_my_account, update_profile, MeUpdatedProfile};
pub use social::{
    delete_review, set_rating, set_read_state, toggle_review_like, toggle_subscription,
    upsert_review,
};

use serde_json::Value;
use tokio_postgres::Error as PgError;

use crate::pg_rw::PgRwError;
use crate::routes::creator_marketplace::{
    is_market_social_reserved_id, MARKET_SOCIAL_BOUNDARY_MESSAGE,
};
use crate::routes::me_validation::{empty_creator_role_profile, parse_region_settings};

pub const MARKET_SOCIAL_THREAD_PREFIX: &str = "toonspectrum:market-package:";
pub const MARKET_SOCIAL_THREAD_PATTERN: &str = "toonspectrum:market-package:%";
pub const MARKET_SOCIAL_COMMENT_ID_PREFIX: &str = "market-comment:";
pub const MARKET_SOCIAL_REVIEW_ID_PREFIX: &str = "market-review:";
pub const MARKET_LOOKUP_BATCH_SIZE: usize = 400;

pub const VALID_READ_STATES: [&str; 6] =
    ["want", "reading", "paused", "hiatus", "done", "dropped"];

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const CANON_OWNER_LOGIN_MSG: &str = "로그인하면 캐릭터 자료실을 동기화할 수 있어요.";
pub const WORLD_OWNER_LOGIN_MSG: &str = "로그인하면 세계관 자료실을 동기화할 수 있어요.";
pub const SELF_SERVICE_DELETE_REASON: &str = "self-service account deletion";

/// SQLSTATE·DSN·원시 SQL·PII가 오류 문자열에 노출되지 않도록 `PgRwError::Unavailable`로 축약한다.
pub(crate) fn map_me_unavailable(context: &str, err: PgError) -> PgRwError {
    let reason = if err.as_db_error().is_some() {
        "database error"
    } else {
        "database unavailable"
    };
    PgRwError::Unavailable(format!("{context}: {reason}"))
}

pub(crate) fn require_user_id(raw: &str, msg: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::Unauthorized(msg.to_string()));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn is_market_social_interaction_id(value: &str) -> bool {
    value.starts_with(MARKET_SOCIAL_COMMENT_ID_PREFIX)
        || value.starts_with(MARKET_SOCIAL_REVIEW_ID_PREFIX)
}

pub(crate) fn reject_reserved_market_id(id: &str) -> Result<(), PgRwError> {
    if is_market_social_reserved_id(id) {
        return Err(PgRwError::BadRequest(
            MARKET_SOCIAL_BOUNDARY_MESSAGE.to_string(),
        ));
    }
    Ok(())
}

pub(crate) fn normalize_user_account_status(raw: Option<&str>) -> &'static str {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("suspended") => "suspended",
        Some("deleted") => "deleted",
        Some("merged") => "merged",
        _ => "active",
    }
}

pub(crate) fn normalize_role_profile_value(raw: Option<Value>) -> Value {
    match raw {
        Some(v) if v.is_object() => v,
        _ => empty_creator_role_profile(),
    }
}

pub(crate) fn parse_optional_region_settings(raw: Option<Value>) -> Value {
    raw.filter(|v| !v.is_null())
        .and_then(|v| parse_region_settings(&v, false).ok())
        .unwrap_or(Value::Null)
}

pub(crate) fn from_db_rating(value_x10: i32) -> f64 {
    f64::from(value_x10) / 10.0
}

pub(crate) fn has_non_empty_text(value: Option<&str>) -> bool {
    value.is_some_and(|s| !s.trim().is_empty())
}

#[cfg(test)]
pub(crate) fn assert_no_runtime_ddl(sql: &str) {
    let upper = sql.to_ascii_uppercase();
    for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
        assert!(!upper.contains(kw), "unexpected DDL keyword {kw} in SQL: {sql}");
    }
}

#[cfg(test)]
pub(crate) fn assert_sequential_placeholders(sql: &str, expected_count: usize) {
    for idx in 1..=expected_count {
        let needle = format!("${idx}");
        assert!(sql.contains(&needle), "missing placeholder {needle} in SQL: {sql}");
    }
    let unexpected = format!("${}", expected_count + 1);
    assert!(
        !sql.contains(&unexpected),
        "unexpected placeholder {unexpected} in SQL: {sql}"
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn shared_helpers_preserve_boundaries_and_redact_errors() {
        assert_eq!(require_user_id("  u-1  ", LOGIN_REQUIRED_MSG).unwrap(), "u-1");
        assert!(matches!(
            require_user_id("   ", LOGIN_REQUIRED_MSG),
            Err(PgRwError::Unauthorized(_))
        ));

        assert!(is_market_social_interaction_id("market-comment:1"));
        assert!(is_market_social_interaction_id("market-review:2"));
        assert!(!is_market_social_interaction_id("market-reviewer:2"));
        assert!(!is_market_social_interaction_id("rev-uuid-1"));

        assert!(reject_reserved_market_id("  toonspectrum:market-package:pkg-1 ").is_err());
        assert!(reject_reserved_market_id("  market-comment:12 ").is_err());
        assert!(reject_reserved_market_id("  market-review:34 ").is_err());
        assert!(reject_reserved_market_id("title-normal-1").is_ok());

        assert_eq!(normalize_user_account_status(None), "active");
        assert_eq!(normalize_user_account_status(Some("  ACTIVE ")), "active");
        assert_eq!(normalize_user_account_status(Some("Suspended")), "suspended");
        assert_eq!(normalize_user_account_status(Some("deleted")), "deleted");
        assert_eq!(normalize_user_account_status(Some("merged")), "merged");
        assert_eq!(normalize_user_account_status(Some("unknown")), "active");

        assert!((from_db_rating(5) - 0.5).abs() < f64::EPSILON);
        assert!((from_db_rating(45) - 4.5).abs() < f64::EPSILON);
        assert!((from_db_rating(50) - 5.0).abs() < f64::EPSILON);

        let fallback = normalize_role_profile_value(None);
        assert_eq!(fallback["version"], 1);
        let kept = normalize_role_profile_value(Some(json!({ "version": 2, "primaryRole": "story" })));
        assert_eq!(kept["version"], 2);
        assert_eq!(kept["primaryRole"], "story");

        assert_eq!(parse_optional_region_settings(None), Value::Null);
        assert_eq!(parse_optional_region_settings(Some(json!({ "bad": true }))), Value::Null);
        let region = parse_optional_region_settings(Some(json!({
            "version": 1,
            "country": "kr",
            "language": "ko-KR",
            "currency": "krw",
            "timezone": "Asia/Seoul",
            "updatedAt": "2026-12-27T01:02:03.456Z"
        })));
        assert_eq!(region["country"], "KR");
        assert_eq!(region["currency"], "KRW");

        assert!(has_non_empty_text(Some("이름")));
        assert!(!has_non_empty_text(Some("  \t ")));
        assert!(!has_non_empty_text(None));
    }
}
