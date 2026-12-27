#![forbid(unsafe_code)]
//! `me` 로컬 상태 병합(`POST /api/me/merge`) PG17 벌크 저장소.
//!
//! - `ratings`/`"read"`/`subscription`/`review`/`review_like`를 `UNNEST ... ON CONFLICT DO NOTHING`
//!   개별 트랜잭션으로 적재하며 일시 장애·시간 초과는 오류로 전파한다.
//! - 컬렉션 병합은 `collections::merge_owned_collections`의 `pg_advisory_xact_lock`에 위임하고
//!   최신 `hydration::load_me` 결과에 `collectionIdMap`을 병합해 반환한다.

use serde_json::{json, Value};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::storage_domain_types::MeMergeInput;

use super::collections::merge_owned_collections;
use super::hydration::load_me;
use super::{
    map_me_unavailable, reject_reserved_market_id, require_user_id, LOGIN_REQUIRED_MSG,
    VALID_READ_STATES,
};

pub const BULK_INSERT_RATINGS_SQL: &str = r#"INSERT INTO public."rating" ("userId", "titleId", "value", "updatedAt")
SELECT $1::text, t.title_id, t.val, (now() AT TIME ZONE 'UTC')
FROM UNNEST($2::text[], $3::int4[]) AS t(title_id, val)
ON CONFLICT ("userId", "titleId") DO NOTHING"#;

pub const BULK_INSERT_READS_SQL: &str = r#"INSERT INTO public."read" ("userId", "titleId", "state")
SELECT $1::text, t.title_id, t.state
FROM UNNEST($2::text[], $3::text[]) AS t(title_id, state)
ON CONFLICT ("userId", "titleId") DO NOTHING"#;

pub const BULK_INSERT_SUBSCRIPTIONS_SQL: &str = r#"INSERT INTO public."subscription" ("userId", "titleId")
SELECT $1::text, t.title_id
FROM UNNEST($2::text[]) AS t(title_id)
ON CONFLICT ("userId", "titleId") DO NOTHING"#;

pub const BULK_INSERT_REVIEWS_SQL: &str = r#"INSERT INTO public."review" ("id", "userId", "titleId", "rating", "text", "tags", "spoiler", "hidden", "createdAt")
SELECT t.id, $1::text, t.title_id, t.rating, t.body, t.tags::jsonb, t.spoiler, false, (now() AT TIME ZONE 'UTC')
FROM UNNEST($2::text[], $3::text[], $4::int4[], $5::text[], $6::text[], $7::bool[])
  AS t(id, title_id, rating, body, tags, spoiler)
ON CONFLICT ("userId", "titleId") DO NOTHING"#;

pub const BULK_INSERT_REVIEW_LIKES_SQL: &str = r#"INSERT INTO public."review_like" ("userId", "reviewId")
SELECT $1::text, t.review_id
FROM UNNEST($2::text[]) AS t(review_id)
ON CONFLICT ("userId", "reviewId") DO NOTHING"#;

fn validate_merge_boundaries(input: &MeMergeInput) -> Result<(), PgRwError> {
    for tid in input
        .ratings
        .iter()
        .map(|(id, _)| id.as_str())
        .chain(input.reads.iter().map(|(id, _)| id.as_str()))
        .chain(input.subscriptions.iter().map(String::as_str))
        .chain(input.reviews.iter().map(|r| r.title_id.as_str()))
        .chain(input.liked_reviews.iter().map(String::as_str))
        .chain(
            input
                .collections
                .iter()
                .flat_map(|c| c.title_ids.iter().map(String::as_str)),
        )
    {
        reject_reserved_market_id(tid)?;
    }
    Ok(())
}

/// `POST /api/me/merge`: 로컬 상태 일괄 `ON CONFLICT DO NOTHING` 병합 후 최신 `load_me` + `collectionIdMap` 반환.
pub fn merge_local_state(
    pool: &PgRwPool,
    uid: &str,
    input: MeMergeInput,
) -> Result<Value, PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    validate_merge_boundaries(&input)?;

    if !input.ratings.is_empty() {
        let mut title_ids = Vec::with_capacity(input.ratings.len());
        let mut values = Vec::with_capacity(input.ratings.len());
        for (tid, val) in input.ratings {
            let trimmed = tid.trim();
            if !trimmed.is_empty() {
                title_ids.push(trimmed.to_string());
                values.push(val.clamp(5, 50));
            }
        }
        if !title_ids.is_empty() {
            let u = user_id.clone();
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    tx.execute(BULK_INSERT_RATINGS_SQL, &[&u, &title_ids, &values])
                        .await
                        .map_err(|e| map_me_unavailable("me.merge.ratings", e))?;
                    Ok(())
                })
            })?;
        }
    }

    if !input.reads.is_empty() {
        let mut title_ids = Vec::with_capacity(input.reads.len());
        let mut states = Vec::with_capacity(input.reads.len());
        for (tid, st) in input.reads {
            let t = tid.trim();
            let s = st.trim();
            if !t.is_empty() && VALID_READ_STATES.contains(&s) {
                title_ids.push(t.to_string());
                states.push(s.to_string());
            }
        }
        if !title_ids.is_empty() {
            let u = user_id.clone();
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    tx.execute(BULK_INSERT_READS_SQL, &[&u, &title_ids, &states])
                        .await
                        .map_err(|e| map_me_unavailable("me.merge.reads", e))?;
                    Ok(())
                })
            })?;
        }
    }

    if !input.subscriptions.is_empty() {
        let title_ids: Vec<String> = input
            .subscriptions
            .into_iter()
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect();
        if !title_ids.is_empty() {
            let u = user_id.clone();
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    tx.execute(BULK_INSERT_SUBSCRIPTIONS_SQL, &[&u, &title_ids])
                        .await
                        .map_err(|e| map_me_unavailable("me.merge.subscriptions", e))?;
                    Ok(())
                })
            })?;
        }
    }

    if !input.reviews.is_empty() {
        let mut ids = Vec::with_capacity(input.reviews.len());
        let mut title_ids = Vec::with_capacity(input.reviews.len());
        let mut ratings = Vec::with_capacity(input.reviews.len());
        let mut bodies = Vec::with_capacity(input.reviews.len());
        let mut tags_json = Vec::with_capacity(input.reviews.len());
        let mut spoilers = Vec::with_capacity(input.reviews.len());
        for rv in input.reviews {
            let t = rv.title_id.trim();
            if t.is_empty() {
                continue;
            }
            let clean_tags: Vec<String> = rv
                .tags
                .into_iter()
                .map(|tag| tag.trim().to_string())
                .filter(|tag| !tag.is_empty())
                .take(5)
                .collect();
            let serialized_tags =
                serde_json::to_string(&clean_tags).unwrap_or_else(|_| "[]".to_string());
            ids.push(random_uuid_v4());
            title_ids.push(t.to_string());
            ratings.push(rv.rating_x10.clamp(5, 50));
            bodies.push(rv.text);
            tags_json.push(serialized_tags);
            spoilers.push(rv.spoiler);
        }
        if !title_ids.is_empty() {
            let u = user_id.clone();
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    tx.execute(
                        BULK_INSERT_REVIEWS_SQL,
                        &[
                            &u,
                            &ids,
                            &title_ids,
                            &ratings,
                            &bodies,
                            &tags_json,
                            &spoilers,
                        ],
                    )
                    .await
                    .map_err(|e| map_me_unavailable("me.merge.reviews", e))?;
                    Ok(())
                })
            })?;
        }
    }

    if !input.liked_reviews.is_empty() {
        let review_ids: Vec<String> = input
            .liked_reviews
            .into_iter()
            .map(|r| r.trim().to_string())
            .filter(|r| !r.is_empty())
            .collect();
        if !review_ids.is_empty() {
            let u = user_id.clone();
            pool.with_rw_tx(move |tx| {
                Box::pin(async move {
                    tx.execute(BULK_INSERT_REVIEW_LIKES_SQL, &[&u, &review_ids])
                        .await
                        .map_err(|e| map_me_unavailable("me.merge.review_likes", e))?;
                    Ok(())
                })
            })?;
        }
    }

    let collection_id_map = merge_owned_collections(pool, &user_id, &input.collections)?;
    let mut hydrated = load_me(pool, &user_id)?;
    if let Some(obj) = hydrated.as_object_mut() {
        obj.insert("collectionIdMap".to_string(), json!(collection_id_map));
    }
    Ok(hydrated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::me::{assert_no_runtime_ddl, assert_sequential_placeholders};
    use crate::storage_domain_types::{MeMergeCollectionInput, MeReviewInput};

    #[test]
    fn bulk_merge_sql_forbids_ddl_quotes_read_and_uses_on_conflict_do_nothing() {
        let queries = [
            (BULK_INSERT_RATINGS_SQL, 3),
            (BULK_INSERT_READS_SQL, 3),
            (BULK_INSERT_SUBSCRIPTIONS_SQL, 2),
            (BULK_INSERT_REVIEWS_SQL, 7),
            (BULK_INSERT_REVIEW_LIKES_SQL, 2),
        ];
        for (sql, count) in queries {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, count);
            assert!(sql.contains("ON CONFLICT"));
            assert!(sql.contains("DO NOTHING"));
            assert!(!sql.contains("::timestamptz"), "must not cast to timestamptz: {sql}");
            assert!(!sql.contains(r#"("updatedAt" AT TIME ZONE"#), "timestamp without tz must not shift: {sql}");
            assert!(!sql.contains(r#"("createdAt" AT TIME ZONE"#), "timestamp without tz must not shift: {sql}");
        }
        assert!(BULK_INSERT_RATINGS_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(BULK_INSERT_REVIEWS_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(BULK_INSERT_REVIEWS_SQL.contains("t.tags::jsonb"));
        assert!(BULK_INSERT_READS_SQL.contains(r#"public."read""#));
    }

    #[test]
    fn merge_boundary_validator_blocks_every_market_social_field() {
        let ok = MeMergeInput {
            ratings: vec![("title-1".into(), 40)],
            reads: vec![("title-2".into(), "reading".into())],
            subscriptions: vec!["title-3".into()],
            reviews: vec![MeReviewInput {
                title_id: "title-4".into(),
                rating_x10: 45,
                text: "좋아요".into(),
                tags: vec!["액션".into()],
                spoiler: false,
                created_at: "2026-12-27T00:00:00.000Z".into(),
            }],
            liked_reviews: vec!["rev-1".into()],
            collections: vec![MeMergeCollectionInput {
                client_id: None,
                name: "즐겨찾기".into(),
                emoji: "📚".into(),
                title_ids: vec!["title-5".into()],
            }],
        };
        assert!(validate_merge_boundaries(&ok).is_ok());

        let mut bad_col = ok.clone();
        bad_col.collections[0]
            .title_ids
            .push("  toonspectrum:market-package:abc ".into());
        assert!(validate_merge_boundaries(&bad_col).is_err());

        let mut bad_like = ok;
        bad_like.liked_reviews.push("market-review:99".into());
        assert!(validate_merge_boundaries(&bad_like).is_err());
    }
}
