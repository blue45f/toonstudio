#![forbid(unsafe_code)]
//! `me` 리뷰·리뷰 좋아요·별점·읽기 상태·구독 PG17 직접 읽기/쓰기 저장소.
//!
//! - `public."read"`는 예약어이므로 항상 큰따옴표로 감싼다.
//! - `public."rating"."updatedAt"`, `public."review"."createdAt"`는 `timestamp without time zone`.
//! - `toggle_review_like`는 `review.hidden = false`, 마켓 스레드 제외, 양방향 `member_message_block`
//!   가시성 검사를 모두 만족할 때만 토글한다.

use serde_json::Value;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::storage_domain_types::MeReviewInput;

use super::{
    map_me_unavailable, reject_reserved_market_id, require_user_id, LOGIN_REQUIRED_MSG,
    MARKET_SOCIAL_THREAD_PATTERN, VALID_READ_STATES,
};

pub const UPSERT_REVIEW_SQL: &str = r#"INSERT INTO public."review" ("id", "userId", "titleId", "rating", "text", "tags", "spoiler", "hidden", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::int4, $5::text, $6::jsonb, $7::bool, false, (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("userId", "titleId") DO UPDATE
  SET "rating" = EXCLUDED."rating",
      "text" = EXCLUDED."text",
      "tags" = EXCLUDED."tags",
      "spoiler" = EXCLUDED."spoiler""#;

pub const DELETE_REVIEW_SQL: &str = r#"DELETE FROM public."review"
WHERE "userId" = $1::text
  AND "titleId" = $2::text"#;

pub const SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL: &str = r#"SELECT r."id"::text
FROM public."review" AS r
WHERE r."id" = $1::text
  AND r."hidden" = false
  AND r."titleId" NOT LIKE $3::text
  AND NOT EXISTS (
    SELECT 1
    FROM public."member_message_block" AS b
    WHERE (b."blockerId" = $2::text AND b."blockedUserId" = r."userId")
       OR (b."blockerId" = r."userId" AND b."blockedUserId" = $2::text)
  )
LIMIT 1"#;

pub const DELETE_REVIEW_LIKE_SQL: &str = r#"DELETE FROM public."review_like"
WHERE "userId" = $1::text
  AND "reviewId" = $2::text"#;

pub const INSERT_REVIEW_LIKE_SQL: &str = r#"INSERT INTO public."review_like" ("userId", "reviewId")
VALUES ($1::text, $2::text)
ON CONFLICT ("userId", "reviewId") DO NOTHING"#;

pub const UPSERT_RATING_SQL: &str = r#"INSERT INTO public."rating" ("userId", "titleId", "value", "updatedAt")
VALUES ($1::text, $2::text, $3::int4, (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("userId", "titleId") DO UPDATE
  SET "value" = EXCLUDED."value",
      "updatedAt" = (now() AT TIME ZONE 'UTC')"#;

pub const DELETE_RATING_SQL: &str = r#"DELETE FROM public."rating"
WHERE "userId" = $1::text
  AND "titleId" = $2::text"#;

pub const UPSERT_READ_SQL: &str = r#"INSERT INTO public."read" ("userId", "titleId", "state")
VALUES ($1::text, $2::text, $3::text)
ON CONFLICT ("userId", "titleId") DO UPDATE
  SET "state" = EXCLUDED."state""#;

pub const DELETE_READ_SQL: &str = r#"DELETE FROM public."read"
WHERE "userId" = $1::text
  AND "titleId" = $2::text"#;

pub const DELETE_SUBSCRIPTION_SQL: &str = r#"DELETE FROM public."subscription"
WHERE "userId" = $1::text
  AND "titleId" = $2::text"#;

pub const INSERT_SUBSCRIPTION_SQL: &str = r#"INSERT INTO public."subscription" ("userId", "titleId")
VALUES ($1::text, $2::text)
ON CONFLICT ("userId", "titleId") DO NOTHING"#;

fn require_title_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::BadRequest("titleId 필요".to_string()));
    }
    reject_reserved_market_id(trimmed)?;
    Ok(trimmed.to_string())
}

fn require_review_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::BadRequest("reviewId 필요".to_string()));
    }
    reject_reserved_market_id(trimmed)?;
    Ok(trimmed.to_string())
}

fn validate_rating_x10(value_x10: i32) -> Result<i32, PgRwError> {
    if !(5..=50).contains(&value_x10) {
        return Err(PgRwError::BadRequest(
            "rating은 0.5~5 사이여야 해요.".to_string(),
        ));
    }
    Ok(value_x10)
}

fn normalize_read_state(raw: Option<&str>) -> Result<Option<String>, PgRwError> {
    let Some(value) = raw else {
        return Ok(None);
    };
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if !VALID_READ_STATES.contains(&trimmed) {
        return Err(PgRwError::BadRequest("잘못된 state".to_string()));
    }
    Ok(Some(trimmed.to_string()))
}

/// `POST /api/me/review`: 리뷰와 동일 평점(`rating`)을 단일 트랜잭션으로 함께 저장한다.
pub fn upsert_review(
    pool: &PgRwPool,
    uid: &str,
    input: MeReviewInput,
) -> Result<(), PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let title_id = require_title_id(&input.title_id)?;
    let rating_x10 = validate_rating_x10(input.rating_x10)?;
    let review_id = random_uuid_v4();
    let text = input.text;
    let clean_tags: Vec<Value> = input
        .tags
        .into_iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .take(5)
        .map(Value::String)
        .collect();
    let tags_json = Value::Array(clean_tags);
    let spoiler = input.spoiler;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(
                UPSERT_REVIEW_SQL,
                &[
                    &review_id,
                    &user_id,
                    &title_id,
                    &rating_x10,
                    &text,
                    &tags_json,
                    &spoiler,
                ],
            )
            .await
            .map_err(|e| map_me_unavailable("me.review.upsert", e))?;
            tx.execute(UPSERT_RATING_SQL, &[&user_id, &title_id, &rating_x10])
                .await
                .map_err(|e| map_me_unavailable("me.review.sync_rating", e))?;
            Ok(())
        })
    })
}

/// `DELETE /api/me/review`: 리뷰만 삭제하고 별점은 NestJS 계약대로 유지한다.
pub fn delete_review(pool: &PgRwPool, uid: &str, title_id: &str) -> Result<(), PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let tid = require_title_id(title_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(DELETE_REVIEW_SQL, &[&user_id, &tid])
                .await
                .map_err(|e| map_me_unavailable("me.review.delete", e))?;
            Ok(())
        })
    })
}

/// `POST /api/me/review-like`: 공개 리뷰(`hidden = false`) + 차단 미존재 검증 후 원자적 토글.
pub fn toggle_review_like(
    pool: &PgRwPool,
    uid: &str,
    review_id: &str,
) -> Result<bool, PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let rid = require_review_id(review_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let visible = tx
                .query_opt(
                    SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL,
                    &[&rid, &user_id, &MARKET_SOCIAL_THREAD_PATTERN],
                )
                .await
                .map_err(|e| map_me_unavailable("me.review_like.check_visible", e))?;
            if visible.is_none() {
                return Err(PgRwError::NotFound("리뷰를 찾을 수 없어요.".to_string()));
            }
            let deleted = tx
                .execute(DELETE_REVIEW_LIKE_SQL, &[&user_id, &rid])
                .await
                .map_err(|e| map_me_unavailable("me.review_like.delete", e))?;
            if deleted > 0 {
                return Ok(false);
            }
            tx.execute(INSERT_REVIEW_LIKE_SQL, &[&user_id, &rid])
                .await
                .map_err(|e| map_me_unavailable("me.review_like.insert", e))?;
            Ok(true)
        })
    })
}

/// `POST /api/me/rating`: `None`이면 삭제, `Some(5..=50)`이면 upsert.
pub fn set_rating(
    pool: &PgRwPool,
    uid: &str,
    title_id: &str,
    value_x10: Option<i32>,
) -> Result<(), PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let tid = require_title_id(title_id)?;
    let validated = match value_x10 {
        Some(v) => Some(validate_rating_x10(v)?),
        None => None,
    };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            match validated {
                Some(v) => {
                    tx.execute(UPSERT_RATING_SQL, &[&user_id, &tid, &v])
                        .await
                        .map_err(|e| map_me_unavailable("me.rating.upsert", e))?;
                }
                None => {
                    tx.execute(DELETE_RATING_SQL, &[&user_id, &tid])
                        .await
                        .map_err(|e| map_me_unavailable("me.rating.delete", e))?;
                }
            }
            Ok(())
        })
    })
}

/// `POST /api/me/read`: `None`/빈 문자열이면 삭제, 유효 상태면 upsert (`"read"` 인용 필수).
pub fn set_read_state(
    pool: &PgRwPool,
    uid: &str,
    title_id: &str,
    state: Option<&str>,
) -> Result<(), PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let tid = require_title_id(title_id)?;
    let normalized = normalize_read_state(state)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            match normalized {
                Some(st) => {
                    tx.execute(UPSERT_READ_SQL, &[&user_id, &tid, &st])
                        .await
                        .map_err(|e| map_me_unavailable("me.read.upsert", e))?;
                }
                None => {
                    tx.execute(DELETE_READ_SQL, &[&user_id, &tid])
                        .await
                        .map_err(|e| map_me_unavailable("me.read.delete", e))?;
                }
            }
            Ok(())
        })
    })
}

/// `POST /api/me/subscription`: 원자적 삭제 선시도 후 부재 시 `ON CONFLICT DO NOTHING` 삽입.
pub fn toggle_subscription(
    pool: &PgRwPool,
    uid: &str,
    title_id: &str,
) -> Result<bool, PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let tid = require_title_id(title_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let deleted = tx
                .execute(DELETE_SUBSCRIPTION_SQL, &[&user_id, &tid])
                .await
                .map_err(|e| map_me_unavailable("me.subscription.delete", e))?;
            if deleted > 0 {
                return Ok(false);
            }
            tx.execute(INSERT_SUBSCRIPTION_SQL, &[&user_id, &tid])
                .await
                .map_err(|e| map_me_unavailable("me.subscription.insert", e))?;
            Ok(true)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::me::{assert_no_runtime_ddl, assert_sequential_placeholders};

    #[test]
    fn social_sql_forbids_ddl_quotes_read_and_checks_visibility() {
        let queries = [
            (UPSERT_REVIEW_SQL, 7),
            (DELETE_REVIEW_SQL, 2),
            (SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL, 3),
            (DELETE_REVIEW_LIKE_SQL, 2),
            (INSERT_REVIEW_LIKE_SQL, 2),
            (UPSERT_RATING_SQL, 3),
            (DELETE_RATING_SQL, 2),
            (UPSERT_READ_SQL, 3),
            (DELETE_READ_SQL, 2),
            (DELETE_SUBSCRIPTION_SQL, 2),
            (INSERT_SUBSCRIPTION_SQL, 2),
        ];
        for (sql, count) in queries {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, count);
            assert!(!sql.contains("::timestamptz"), "must not cast to timestamptz: {sql}");
            assert!(!sql.contains(r#"("updatedAt" AT TIME ZONE"#), "timestamp without tz must not shift: {sql}");
            assert!(!sql.contains(r#"("createdAt" AT TIME ZONE"#), "timestamp without tz must not shift: {sql}");
        }
        assert!(UPSERT_REVIEW_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(UPSERT_RATING_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(UPSERT_READ_SQL.contains(r#"public."read""#));
        assert!(DELETE_READ_SQL.contains(r#"public."read""#));
        assert!(SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL.contains(r#"r."hidden" = false"#));
        assert!(SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL.contains(r#"public."member_message_block""#));
        assert!(SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL.contains(r#"r."titleId" NOT LIKE $3::text"#));
        assert!(SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL.contains(r#"b."blockerId" = $2::text"#));
        assert!(SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL.contains(r#"b."blockedUserId" = $2::text"#));
        assert!(!SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL.contains("FOR SHARE"));
        assert!(!SELECT_VISIBLE_REVIEW_FOR_LIKE_SQL.contains("FOR UPDATE"));
    }

    #[test]
    fn social_validators_reject_reserved_ids_and_invalid_bounds() {
        assert!(require_title_id("  ").is_err());
        assert!(require_title_id("toonspectrum:market-package:x").is_err());
        assert_eq!(require_title_id("  title-42 ").unwrap(), "title-42");

        assert!(require_review_id("").is_err());
        assert!(require_review_id("market-review:10").is_err());
        assert_eq!(require_review_id("  rev-1 ").unwrap(), "rev-1");

        assert!(validate_rating_x10(4).is_err());
        assert!(validate_rating_x10(51).is_err());
        assert_eq!(validate_rating_x10(5).unwrap(), 5);
        assert_eq!(validate_rating_x10(50).unwrap(), 50);

        assert_eq!(normalize_read_state(None).unwrap(), None);
        assert_eq!(normalize_read_state(Some("  ")).unwrap(), None);
        assert_eq!(normalize_read_state(Some("hiatus")).unwrap().as_deref(), Some("hiatus"));
        assert!(normalize_read_state(Some("archived")).is_err());
    }
}
