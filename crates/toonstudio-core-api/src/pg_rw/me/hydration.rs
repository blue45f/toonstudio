#![forbid(unsafe_code)]
//! `me` 전체 하이드레이션(`GET /api/me` 및 `POST /api/me/merge` 후속 조회) PG17 직접 읽기 저장소.
//!
//! - `public."review"` / `public."collection"`의 `"createdAt"` 컬럼은 `timestamp without time zone`이므로
//!   `AT TIME ZONE 'UTC'` 없이 `to_char(col, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`로 읽는다.
//! - `public."read"`는 예약어이므로 항상 큰따옴표로 감싼다.
//! - `toonspectrum:market-package:` 스레드 및 `market-comment:`/`market-review:` 상호작용 ID를 제외한다.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::{
    from_db_rating, is_market_social_interaction_id, map_me_unavailable,
    normalize_role_profile_value, normalize_user_account_status, parse_optional_region_settings,
    require_user_id, LOGIN_REQUIRED_MSG, MARKET_LOOKUP_BATCH_SIZE, MARKET_SOCIAL_THREAD_PATTERN,
};

pub const SELECT_USER_ME_SQL: &str = r#"SELECT "id"::text,
       "name"::text,
       "image"::text,
       "avatar"::text,
       "email"::text,
       "bio"::text,
       "status"::text,
       "creatorRoleProfile",
       "regionSettings"
FROM public."user"
WHERE "id" = $1::text
LIMIT 1"#;

pub const SELECT_RATINGS_SQL: &str = r#"SELECT "titleId"::text, "value"::int4
FROM public."rating"
WHERE "userId" = $1::text
  AND "titleId" NOT LIKE $2::text"#;

pub const SELECT_READS_SQL: &str = r#"SELECT "titleId"::text, "state"::text
FROM public."read"
WHERE "userId" = $1::text
  AND "titleId" NOT LIKE $2::text"#;

pub const SELECT_SUBSCRIPTIONS_SQL: &str = r#"SELECT "titleId"::text
FROM public."subscription"
WHERE "userId" = $1::text
  AND "titleId" NOT LIKE $2::text"#;

pub const SELECT_REVIEWS_SQL: &str = r#"SELECT "titleId"::text,
       "rating"::int4,
       "text"::text,
       "tags",
       "spoiler",
       CASE
         WHEN "createdAt" IS NULL THEN NULL
         ELSE to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
       END
FROM public."review"
WHERE "userId" = $1::text
  AND "titleId" NOT LIKE $2::text"#;

pub const SELECT_REVIEW_LIKES_SQL: &str = r#"SELECT "reviewId"::text
FROM public."review_like"
WHERE "userId" = $1::text"#;

pub const SELECT_MARKET_REVIEW_IDS_SQL: &str = r#"SELECT "id"::text
FROM public."review"
WHERE "id" = ANY($1::text[])
  AND "titleId" LIKE $2::text"#;

pub const SELECT_MARKET_REPLY_IDS_SQL: &str = r#"SELECT "id"::text
FROM public."review_reply"
WHERE "id" = ANY($1::text[])
  AND "reviewId" LIKE $2::text"#;

pub const SELECT_COLLECTIONS_SQL: &str = r#"SELECT "id"::text,
       "name"::text,
       "emoji"::text,
       CASE
         WHEN "createdAt" IS NULL THEN NULL
         ELSE to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
       END
FROM public."collection"
WHERE "userId" = $1::text"#;

pub const SELECT_COLLECTION_ITEMS_SQL: &str = r#"SELECT "collectionId"::text, "titleId"::text
FROM public."collection_item"
WHERE "collectionId" = ANY($1::text[])
  AND "titleId" NOT LIKE $2::text"#;

fn empty_non_active_state(
    uid: &str,
    status: &str,
    creator_role_profile: Value,
    region_settings: Value,
) -> Value {
    json!({
        "profile": {
            "id": uid,
            "status": status,
            "creatorRoleProfile": creator_role_profile,
            "regionSettings": region_settings,
        },
        "ratings": {},
        "reads": {},
        "subscriptions": {},
        "reviews": {},
        "likedReviews": {},
        "collections": [],
    })
}

async fn find_market_social_interaction_ids(
    client: &PgRwClient<'_>,
    review_ids: &[String],
) -> Result<BTreeSet<String>, PgRwError> {
    let mut unique_ids = Vec::with_capacity(review_ids.len());
    let mut seen = BTreeSet::new();
    let mut owned = BTreeSet::new();
    for id in review_ids {
        if id.is_empty() || !seen.insert(id.as_str()) {
            continue;
        }
        if is_market_social_interaction_id(id) {
            owned.insert(id.clone());
        } else {
            unique_ids.push(id.clone());
        }
    }

    for batch in unique_ids.chunks(MARKET_LOOKUP_BATCH_SIZE) {
        let batch_vec = batch.to_vec();
        let review_rows = client
            .query(
                SELECT_MARKET_REVIEW_IDS_SQL,
                &[&batch_vec, &MARKET_SOCIAL_THREAD_PATTERN],
            )
            .await
            .map_err(|e| map_me_unavailable("me.load.market_review_filter", e))?;
        for row in review_rows {
            let id: String = row
                .try_get(0)
                .map_err(|e| map_me_unavailable("me.load.decode_market_review", e))?;
            owned.insert(id);
        }

        let reply_rows = client
            .query(
                SELECT_MARKET_REPLY_IDS_SQL,
                &[&batch_vec, &MARKET_SOCIAL_THREAD_PATTERN],
            )
            .await
            .map_err(|e| map_me_unavailable("me.load.market_reply_filter", e))?;
        for row in reply_rows {
            let id: String = row
                .try_get(0)
                .map_err(|e| map_me_unavailable("me.load.decode_market_reply", e))?;
            owned.insert(id);
        }
    }

    Ok(owned)
}

pub(crate) async fn load_me_with_client(
    client: &PgRwClient<'_>,
    uid: &str,
    now_iso: &str,
) -> Result<Value, PgRwError> {
    let user_row = client
        .query_opt(SELECT_USER_ME_SQL, &[&uid])
        .await
        .map_err(|e| map_me_unavailable("me.load.user", e))?;

    let profile = if let Some(row) = user_row {
        let ctx = "me.load.decode_user";
        let id: String = row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?;
        let name: Option<String> = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
        let image: Option<String> = row.try_get(2).map_err(|e| map_me_unavailable(ctx, e))?;
        let avatar: Option<String> = row.try_get(3).map_err(|e| map_me_unavailable(ctx, e))?;
        let email: Option<String> = row.try_get(4).map_err(|e| map_me_unavailable(ctx, e))?;
        let bio: Option<String> = row.try_get(5).map_err(|e| map_me_unavailable(ctx, e))?;
        let raw_status: Option<String> = row.try_get(6).map_err(|e| map_me_unavailable(ctx, e))?;
        let role_raw: Option<Value> = row.try_get(7).map_err(|e| map_me_unavailable(ctx, e))?;
        let region_raw: Option<Value> = row.try_get(8).map_err(|e| map_me_unavailable(ctx, e))?;

        let creator_role_profile = normalize_role_profile_value(role_raw);
        let region_settings = parse_optional_region_settings(region_raw);
        let normalized_status = normalize_user_account_status(raw_status.as_deref());
        if normalized_status != "active" {
            return Ok(empty_non_active_state(
                uid,
                normalized_status,
                creator_role_profile,
                region_settings,
            ));
        }
        json!({
            "id": id,
            "name": name,
            "image": image,
            "avatar": avatar,
            "email": email,
            "bio": bio,
            "status": raw_status,
            "creatorRoleProfile": creator_role_profile,
            "regionSettings": region_settings,
        })
    } else {
        json!({
            "id": Value::Null,
            "name": Value::Null,
            "image": Value::Null,
            "avatar": Value::Null,
            "email": Value::Null,
            "bio": Value::Null,
            "status": Value::Null,
            "creatorRoleProfile": normalize_role_profile_value(None),
            "regionSettings": Value::Null,
        })
    };

    let rating_rows = client
        .query(SELECT_RATINGS_SQL, &[&uid, &MARKET_SOCIAL_THREAD_PATTERN])
        .await
        .map_err(|e| map_me_unavailable("me.load.ratings", e))?;
    let mut ratings = Map::with_capacity(rating_rows.len());
    for row in rating_rows {
        let ctx = "me.load.decode_rating";
        let title_id: String = row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?;
        let value_x10: i32 = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
        ratings.insert(title_id, json!(from_db_rating(value_x10)));
    }

    let read_rows = client
        .query(SELECT_READS_SQL, &[&uid, &MARKET_SOCIAL_THREAD_PATTERN])
        .await
        .map_err(|e| map_me_unavailable("me.load.reads", e))?;
    let mut reads = Map::with_capacity(read_rows.len());
    for row in read_rows {
        let ctx = "me.load.decode_read";
        let title_id: String = row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?;
        let state: String = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
        reads.insert(title_id, Value::String(state));
    }

    let sub_rows = client
        .query(SELECT_SUBSCRIPTIONS_SQL, &[&uid, &MARKET_SOCIAL_THREAD_PATTERN])
        .await
        .map_err(|e| map_me_unavailable("me.load.subscriptions", e))?;
    let mut subscriptions = Map::with_capacity(sub_rows.len());
    for row in sub_rows {
        let title_id: String = row
            .try_get(0)
            .map_err(|e| map_me_unavailable("me.load.decode_subscription", e))?;
        subscriptions.insert(title_id, Value::Bool(true));
    }

    let review_rows = client
        .query(SELECT_REVIEWS_SQL, &[&uid, &MARKET_SOCIAL_THREAD_PATTERN])
        .await
        .map_err(|e| map_me_unavailable("me.load.reviews", e))?;
    let mut reviews = Map::with_capacity(review_rows.len());
    for row in review_rows {
        let ctx = "me.load.decode_review";
        let title_id: String = row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?;
        let rating_x10: i32 = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
        let text: String = row.try_get(2).map_err(|e| map_me_unavailable(ctx, e))?;
        let tags_raw: Option<Value> = row.try_get(3).map_err(|e| map_me_unavailable(ctx, e))?;
        let spoiler: bool = row.try_get(4).map_err(|e| map_me_unavailable(ctx, e))?;
        let created_at: Option<String> = row.try_get(5).map_err(|e| map_me_unavailable(ctx, e))?;
        let tags = match tags_raw {
            Some(Value::Array(arr)) => Value::Array(arr),
            _ => json!([]),
        };
        reviews.insert(
            title_id,
            json!({
                "rating": from_db_rating(rating_x10),
                "text": text,
                "tags": tags,
                "spoiler": spoiler,
                "createdAt": created_at.unwrap_or_else(|| now_iso.to_string()),
            }),
        );
    }

    let like_rows = client
        .query(SELECT_REVIEW_LIKES_SQL, &[&uid])
        .await
        .map_err(|e| map_me_unavailable("me.load.review_likes", e))?;
    let mut like_ids = Vec::with_capacity(like_rows.len());
    for row in like_rows {
        let review_id: String = row
            .try_get(0)
            .map_err(|e| map_me_unavailable("me.load.decode_review_like", e))?;
        like_ids.push(review_id);
    }
    let market_ids = find_market_social_interaction_ids(client, &like_ids).await?;
    let mut liked_reviews = Map::new();
    for review_id in like_ids {
        if !market_ids.contains(&review_id) {
            liked_reviews.insert(review_id, Value::Bool(true));
        }
    }

    let col_rows = client
        .query(SELECT_COLLECTIONS_SQL, &[&uid])
        .await
        .map_err(|e| map_me_unavailable("me.load.collections", e))?;
    let mut col_meta = Vec::with_capacity(col_rows.len());
    let mut col_ids = Vec::with_capacity(col_rows.len());
    for row in col_rows {
        let ctx = "me.load.decode_collection";
        let id: String = row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?;
        let name: String = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
        let emoji: String = row.try_get(2).map_err(|e| map_me_unavailable(ctx, e))?;
        let created_at: Option<String> = row.try_get(3).map_err(|e| map_me_unavailable(ctx, e))?;
        col_ids.push(id.clone());
        col_meta.push((id, name, emoji, created_at.unwrap_or_else(|| now_iso.to_string())));
    }

    let mut items_by_col: BTreeMap<String, Vec<String>> = BTreeMap::new();
    if !col_ids.is_empty() {
        let item_rows = client
            .query(
                SELECT_COLLECTION_ITEMS_SQL,
                &[&col_ids, &MARKET_SOCIAL_THREAD_PATTERN],
            )
            .await
            .map_err(|e| map_me_unavailable("me.load.collection_items", e))?;
        for row in item_rows {
            let ctx = "me.load.decode_collection_item";
            let col_id: String = row.try_get(0).map_err(|e| map_me_unavailable(ctx, e))?;
            let title_id: String = row.try_get(1).map_err(|e| map_me_unavailable(ctx, e))?;
            items_by_col.entry(col_id).or_default().push(title_id);
        }
    }

    let collections: Vec<Value> = col_meta
        .into_iter()
        .map(|(id, name, emoji, created_at)| {
            let title_ids = items_by_col.remove(&id).unwrap_or_default();
            json!({
                "id": id,
                "name": name,
                "emoji": emoji,
                "titleIds": title_ids,
                "createdAt": created_at,
            })
        })
        .collect();

    Ok(json!({
        "profile": profile,
        "ratings": Value::Object(ratings),
        "reads": Value::Object(reads),
        "subscriptions": Value::Object(subscriptions),
        "reviews": Value::Object(reviews),
        "likedReviews": Value::Object(liked_reviews),
        "collections": collections,
    }))
}

/// `GET /api/me` 하이드레이션 조회 (비활성 계정은 빈 상태를 반환한다).
pub fn load_me(pool: &PgRwPool, uid: &str) -> Result<Value, PgRwError> {
    let user_id = require_user_id(uid, LOGIN_REQUIRED_MSG)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    pool.with_query_client(move |client| {
        Box::pin(async move { load_me_with_client(&client, &user_id, &now_iso).await })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::me::{assert_no_runtime_ddl, assert_sequential_placeholders};

    #[test]
    fn hydration_sql_forbids_ddl_uses_timestamp_without_tz_and_excludes_market_social() {
        let queries = [
            (SELECT_USER_ME_SQL, 1),
            (SELECT_RATINGS_SQL, 2),
            (SELECT_READS_SQL, 2),
            (SELECT_SUBSCRIPTIONS_SQL, 2),
            (SELECT_REVIEWS_SQL, 2),
            (SELECT_REVIEW_LIKES_SQL, 1),
            (SELECT_MARKET_REVIEW_IDS_SQL, 2),
            (SELECT_MARKET_REPLY_IDS_SQL, 2),
            (SELECT_COLLECTIONS_SQL, 1),
            (SELECT_COLLECTION_ITEMS_SQL, 2),
        ];
        for (sql, count) in queries {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, count);
            assert!(
                !sql.contains("AT TIME ZONE 'UTC'"),
                "timestamp without tz must not shift on read: {sql}"
            );
        }
        assert!(SELECT_READS_SQL.contains(r#"public."read""#));
        for market_filtered in [
            SELECT_RATINGS_SQL,
            SELECT_READS_SQL,
            SELECT_SUBSCRIPTIONS_SQL,
            SELECT_REVIEWS_SQL,
            SELECT_COLLECTION_ITEMS_SQL,
        ] {
            assert!(market_filtered.contains("NOT LIKE $2::text"));
        }
        assert!(SELECT_MARKET_REVIEW_IDS_SQL.contains("LIKE $2::text"));
        assert!(SELECT_MARKET_REPLY_IDS_SQL.contains("LIKE $2::text"));

        let empty = empty_non_active_state("u-del", "deleted", json!({ "version": 1 }), Value::Null);
        assert_eq!(empty["profile"]["id"], "u-del");
        assert_eq!(empty["profile"]["status"], "deleted");
        assert_eq!(empty["ratings"], json!({}));
        assert_eq!(empty["reads"], json!({}));
        assert_eq!(empty["subscriptions"], json!({}));
        assert_eq!(empty["reviews"], json!({}));
        assert_eq!(empty["likedReviews"], json!({}));
        assert_eq!(empty["collections"], json!([]));
    }
}
