#![forbid(unsafe_code)]
//! 공개 리뷰 피드·리뷰 답글 PG17 직접 읽기/쓰기 저장소(런타임 DDL 금지, 4개 라우트).
//! `review."createdAt"`, `review_reply."createdAt"/"deletedAt"`은 naive UTC `timestamp`다:
//! 쓰기는 `(now() AT TIME ZONE 'UTC')`, 읽기는 `AT TIME ZONE` 없는 `to_char(col, ...)`만 쓴다.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::creator_marketplace::{
    is_market_social_reserved_id, MARKET_SOCIAL_BOUNDARY_MESSAGE,
};

pub const MARKET_SOCIAL_THREAD_PATTERN: &str = "toonspectrum:market-package:%";
pub const REVIEWS_DEFAULT_LIMIT: usize = 30;
pub const REVIEWS_MAX_LIMIT: usize = 100;
pub const REVIEW_FEED_SCAN_MAX_LIMIT: i64 = 5_000;
pub const REVIEW_REPLY_LIST_MAX_LIMIT: i64 = 1_000;
pub const MAX_REPLY_DEPTH: usize = 4;
pub const MAX_REPLY_TEXT_CHARS: usize = 700;
pub const MAX_REPLY_PARENT_ID_CHARS: usize = 80;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const REVIEW_NOT_FOUND_MSG: &str = "리뷰를 찾을 수 없어요.";
const DEFAULT_AUTHOR_NAME: &str = "익명";
const DEFAULT_AUTHOR_AVATAR: &str = "#7c5cfc";
const DELETED_AUTHOR_NAME: &str = "삭제됨";
const DELETED_AUTHOR_AVATAR: &str = "#5b5751";

/// `GET /api/reviews`: 마켓 예약 ID·숨김·양방향 `member_message_block` 제외 + 차단 제외 좋아요 집계.
pub const SELECT_REVIEWS_SQL: &str = r#"WITH visible_reviews AS (
  SELECT r."id", r."titleId", r."userId", r."rating", r."text", r."tags", r."spoiler", r."createdAt",
    COALESCE(u."name", '익명') AS "author", COALESCE(u."avatar", '#7c5cfc') AS "avatar"
  FROM public."review" AS r
  INNER JOIN public."user" AS u ON u."id" = r."userId"
  WHERE lower(btrim(r."titleId")) NOT LIKE $2::text
    AND lower(btrim(r."titleId")) NOT LIKE 'market-comment:%'
    AND lower(btrim(r."titleId")) NOT LIKE 'market-review%'
    AND ($3::bool OR r."hidden" = false)
    AND ($4::text IS NULL OR r."userId" = $4::text)
    AND ($5::bool = false OR r."spoiler" = false)
    AND ($6::text IS NULL
      OR ($6::text = 'high' AND r."rating" >= 40)
      OR ($6::text = 'low' AND r."rating" <= 30))
    AND ($1::text IS NULL OR NOT EXISTS (
      SELECT 1 FROM public."member_message_block" AS b
      WHERE (b."blockerId" = $1::text AND b."blockedUserId" = r."userId")
         OR (b."blockerId" = r."userId" AND b."blockedUserId" = $1::text)))
),
counted AS (
  SELECT vr.*, COALESCE((
    SELECT count(*)::int8 FROM public."review_like" AS rl
    WHERE rl."reviewId" = vr."id"
      AND ($1::text IS NULL OR NOT EXISTS (
        SELECT 1 FROM public."member_message_block" AS b
        WHERE (b."blockerId" = $1::text AND b."blockedUserId" = rl."userId")
           OR (b."blockerId" = rl."userId" AND b."blockedUserId" = $1::text)))
  ), 0)::int8 AS "likeCount"
  FROM visible_reviews AS vr
)
SELECT c."id"::text, c."titleId"::text, c."userId"::text, c."author"::text, c."avatar"::text,
  c."rating"::int4, c."text"::text, COALESCE(c."tags", '[]'::jsonb), c."spoiler"::bool, c."likeCount"::int8,
  CASE WHEN c."createdAt" IS NULL THEN NULL ELSE to_char(c."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
FROM counted AS c
ORDER BY
  CASE WHEN $7::text = 'likes' THEN c."likeCount" END DESC NULLS LAST,
  CASE WHEN $7::text = 'high' THEN c."rating" END DESC NULLS LAST,
  CASE WHEN $7::text = 'low' THEN c."rating" END ASC NULLS LAST,
  c."createdAt" DESC NULLS LAST, c."id" DESC
LIMIT $8::int8 OFFSET $9::int8"#;

pub const SELECT_VISIBLE_REVIEW_SQL: &str = r#"SELECT r."id"::text, r."titleId"::text
FROM public."review" AS r
WHERE r."id" = $1::text AND r."hidden" = false
  AND lower(btrim(r."titleId")) NOT LIKE $3::text
  AND lower(btrim(r."titleId")) NOT LIKE 'market-comment:%'
  AND lower(btrim(r."titleId")) NOT LIKE 'market-review%'
  AND ($2::text IS NULL OR NOT EXISTS (
    SELECT 1 FROM public."member_message_block" AS b
    WHERE (b."blockerId" = $2::text AND b."blockedUserId" = r."userId")
       OR (b."blockerId" = r."userId" AND b."blockedUserId" = $2::text)))
LIMIT 1"#;

pub const SELECT_REVIEW_TITLE_ID_SQL: &str =
    r#"SELECT r."titleId"::text FROM public."review" AS r WHERE r."id" = $1::text LIMIT 1"#;

pub const SELECT_REVIEW_REPLIES_SQL: &str = r#"SELECT
  rr."id"::text, rr."reviewId"::text, rr."parentId"::text, rr."userId"::text,
  COALESCE(u."name", '익명')::text, COALESCE(u."avatar", '#7c5cfc')::text,
  rr."text"::text, rr."spoiler"::bool, (rr."deletedAt" IS NOT NULL)::bool,
  CASE WHEN rr."createdAt" IS NULL THEN NULL ELSE to_char(rr."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
FROM public."review_reply" AS rr
INNER JOIN public."user" AS u ON u."id" = rr."userId"
WHERE rr."reviewId" = $1::text
  AND ($2::text IS NULL OR NOT EXISTS (
    SELECT 1 FROM public."member_message_block" AS b
    WHERE (b."blockerId" = $2::text AND b."blockedUserId" = rr."userId")
       OR (b."blockerId" = rr."userId" AND b."blockedUserId" = $2::text)))
ORDER BY rr."createdAt" ASC NULLS LAST, rr."id" ASC
LIMIT $3::int8"#;

pub const SELECT_REVIEW_REPLY_PARENT_SQL: &str = r#"SELECT rr."id"::text, rr."parentId"::text, rr."userId"::text
FROM public."review_reply" AS rr
WHERE rr."id" = $1::text AND rr."reviewId" = $2::text
  AND ($3::bool = false OR $4::text IS NULL OR NOT EXISTS (
    SELECT 1 FROM public."member_message_block" AS b
    WHERE (b."blockerId" = $4::text AND b."blockedUserId" = rr."userId")
       OR (b."blockerId" = rr."userId" AND b."blockedUserId" = $4::text)))
LIMIT 1"#;

pub const INSERT_REVIEW_REPLY_SQL: &str = r#"INSERT INTO public."review_reply"
  ("id", "reviewId", "parentId", "userId", "text", "spoiler", "deletedAt", "createdAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::bool, NULL, (now() AT TIME ZONE 'UTC'))
RETURNING to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const SELECT_USER_AUTHOR_SQL: &str = r#"SELECT COALESCE("name", '익명')::text, COALESCE("avatar", '#7c5cfc')::text
FROM public."user" WHERE "id" = $1::text LIMIT 1"#;

pub const LOCK_REVIEW_REPLY_FOR_DELETE_SQL: &str = r#"SELECT rr."userId"::text
FROM public."review_reply" AS rr WHERE rr."id" = $1::text AND rr."reviewId" = $2::text FOR UPDATE"#;

pub const SELECT_REVIEW_REPLY_HAS_CHILD_SQL: &str = r#"SELECT 1
FROM public."review_reply" AS rr WHERE rr."parentId" = $1::text AND rr."reviewId" = $2::text LIMIT 1"#;

pub const SOFT_DELETE_REVIEW_REPLY_SQL: &str = r#"UPDATE public."review_reply"
SET "deletedAt" = COALESCE("deletedAt", (now() AT TIME ZONE 'UTC')), "text" = ''
WHERE "id" = $1::text AND "reviewId" = $2::text"#;

pub const HARD_DELETE_REVIEW_REPLY_SQL: &str =
    r#"DELETE FROM public."review_reply" WHERE "id" = $1::text AND "reviewId" = $2::text"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewFeedQuery {
    pub sort: String,
    pub spoiler_hide: bool,
    pub rating_filter: Option<String>,
    pub user_id: Option<String>,
    pub viewer_id: Option<String>,
    pub include_hidden: bool,
    pub limit: i64,
    pub offset: i64,
}

impl Default for ReviewFeedQuery {
    fn default() -> Self {
        Self {
            sort: "recent".to_string(),
            spoiler_hide: false,
            rating_filter: None,
            user_id: None,
            viewer_id: None,
            include_hidden: false,
            limit: REVIEW_FEED_SCAN_MAX_LIMIT,
            offset: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewFeedRow {
    pub id: String,
    pub title_id: String,
    pub user_id: String,
    pub author: String,
    pub avatar: String,
    pub rating_x10: i32,
    pub text: String,
    pub tags: Vec<String>,
    pub spoiler: bool,
    pub likes: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateReviewReplyInput {
    pub review_id: String,
    pub user_id: String,
    pub parent_id: Option<String>,
    pub text: String,
    pub spoiler: bool,
}

struct FlatReplyRow {
    id: String,
    parent_id: Option<String>,
    deleted: bool,
    base_json: Map<String, Value>,
}

fn map_pg_unavailable(context: &str, err: PgError) -> PgRwError {
    let reason = if err.as_db_error().is_some() { "database error" } else { "database unavailable" };
    PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: {reason}"), ""))
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_unavailable(ctx, e))
}

fn normalize_non_empty(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

fn require_user_id(raw: &str) -> Result<String, PgRwError> {
    normalize_non_empty(Some(raw)).ok_or_else(|| PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into()))
}

pub fn reject_reserved_market_review_id(id: &str) -> Result<(), PgRwError> {
    if is_market_social_reserved_id(id) {
        return Err(PgRwError::BadRequest(MARKET_SOCIAL_BOUNDARY_MESSAGE.to_string()));
    }
    Ok(())
}

pub fn parse_reviews_limit(raw: Option<&str>) -> usize {
    let Some(text) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return REVIEWS_DEFAULT_LIMIT;
    };
    let Ok(parsed) = text.parse::<f64>() else {
        return REVIEWS_DEFAULT_LIMIT;
    };
    if !parsed.is_finite() || parsed < 1.0 {
        return REVIEWS_DEFAULT_LIMIT;
    }
    parsed.floor().min(REVIEWS_MAX_LIMIT as f64) as usize
}

pub fn parse_reviews_offset(raw: Option<&str>) -> usize {
    let Some(text) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return 0;
    };
    let Ok(parsed) = text.parse::<f64>() else {
        return 0;
    };
    if !parsed.is_finite() || parsed < 0.0 {
        return 0;
    }
    parsed.floor().min(usize::MAX as f64) as usize
}

pub fn normalize_review_sort(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("likes") => "likes",
        Some("high") => "high",
        Some("low") => "low",
        _ => "recent",
    }
}

pub fn normalize_review_rating_filter(raw: Option<&str>) -> Option<&'static str> {
    match raw.map(str::trim) {
        Some("high") => Some("high"),
        Some("low") => Some("low"),
        _ => None,
    }
}

fn normalize_multiline(raw: &str) -> String {
    let replaced = raw.replace("\r\n", "\n");
    let mut out = String::with_capacity(replaced.len());
    let mut newline_run = 0_usize;
    for ch in replaced.trim().chars() {
        if ch == '\n' {
            newline_run += 1;
            if newline_run <= 2 {
                out.push(ch);
            }
        } else {
            newline_run = 0;
            out.push(ch);
        }
    }
    out
}

pub fn validate_reply_text(raw: &str) -> Result<String, PgRwError> {
    let text: String = normalize_multiline(raw).chars().take(MAX_REPLY_TEXT_CHARS).collect();
    if text.is_empty() {
        return Err(PgRwError::BadRequest("답글 내용을 입력해 주세요.".into()));
    }
    Ok(text)
}

fn normalize_parent_id(raw: Option<&str>) -> Option<String> {
    let cleaned: String = raw.unwrap_or("").trim().chars().take(MAX_REPLY_PARENT_ID_CHARS).collect();
    (!cleaned.is_empty()).then_some(cleaned)
}

fn decode_tags(raw: Value) -> Vec<String> {
    match raw {
        Value::Array(items) => items.into_iter().filter_map(|v| v.as_str().map(str::to_string)).collect(),
        _ => Vec::new(),
    }
}

fn build_reply_tree_values(rows: Vec<FlatReplyRow>) -> Vec<Value> {
    let visible_ids: HashSet<&str> = rows.iter().map(|r| r.id.as_str()).collect();
    let mut children_map: HashMap<String, Vec<usize>> = HashMap::new();
    let mut root_indices: Vec<usize> = Vec::new();
    for (idx, row) in rows.iter().enumerate() {
        if let Some(pid) = row
            .parent_id
            .as_deref()
            .filter(|pid| visible_ids.contains(*pid) && *pid != row.id)
        {
            children_map.entry(pid.to_string()).or_default().push(idx);
        } else {
            root_indices.push(idx);
        }
    }

    fn materialize(
        idx: usize,
        rows: &[FlatReplyRow],
        children_map: &HashMap<String, Vec<usize>>,
        visited: &mut HashSet<usize>,
    ) -> Value {
        let row = &rows[idx];
        let mut obj = row.base_json.clone();
        if row.deleted {
            obj.insert("deleted".into(), json!(true));
            obj.insert("text".into(), json!(""));
            obj.insert("author".into(), json!({ "name": DELETED_AUTHOR_NAME, "avatar": DELETED_AUTHOR_AVATAR }));
        } else {
            obj.insert("deleted".into(), json!(false));
        }
        let mut children = Vec::new();
        if let Some(child_indices) = children_map.get(&row.id) {
            for &c_idx in child_indices {
                if visited.insert(c_idx) {
                    children.push(materialize(c_idx, rows, children_map, visited));
                }
            }
        }
        obj.insert("children".into(), Value::Array(children));
        Value::Object(obj)
    }

    let mut visited = HashSet::new();
    let mut roots = Vec::with_capacity(root_indices.len());
    for r_idx in root_indices {
        if visited.insert(r_idx) {
            roots.push(materialize(r_idx, &rows, &children_map, &mut visited));
        }
    }
    roots
}

/// `GET /api/reviews`: 필터·정렬·차단 제외를 SQL에서 처리한 리뷰 행 목록을 반환한다.
pub fn list_reviews(pool: &PgRwPool, query: &ReviewFeedQuery) -> Result<Vec<ReviewFeedRow>, PgRwError> {
    let viewer_id = normalize_non_empty(query.viewer_id.as_deref());
    let user_id = normalize_non_empty(query.user_id.as_deref());
    let rating_filter = normalize_review_rating_filter(query.rating_filter.as_deref()).map(str::to_string);
    let sort = normalize_review_sort(Some(query.sort.as_str())).to_string();
    let (include_hidden, spoiler_hide) = (query.include_hidden, query.spoiler_hide);
    let (limit, offset) = (query.limit.clamp(1, REVIEW_FEED_SCAN_MAX_LIMIT), query.offset.max(0));
    let market_pattern = MARKET_SOCIAL_THREAD_PATTERN.to_string();

    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(
                    SELECT_REVIEWS_SQL,
                    &[&viewer_id, &market_pattern, &include_hidden, &user_id, &spoiler_hide, &rating_filter, &sort, &limit, &offset],
                )
                .await
                .map_err(|e| map_pg_unavailable("community.reviews.list", e))?;
            let mut out = Vec::with_capacity(rows.len());
            for row in rows {
                let title_id: String = col(&row, 1, "community.reviews.list.title")?;
                if is_market_social_reserved_id(&title_id) {
                    continue;
                }
                let tags_val: Value = col(&row, 7, "community.reviews.list.tags")?;
                let created_at: Option<String> = col(&row, 10, "community.reviews.list.created")?;
                out.push(ReviewFeedRow {
                    id: col(&row, 0, "community.reviews.list.id")?,
                    title_id,
                    user_id: col(&row, 2, "community.reviews.list.user")?,
                    author: col(&row, 3, "community.reviews.list.author")?,
                    avatar: col(&row, 4, "community.reviews.list.avatar")?,
                    rating_x10: col(&row, 5, "community.reviews.list.rating")?,
                    text: col(&row, 6, "community.reviews.list.text")?,
                    tags: decode_tags(tags_val),
                    spoiler: col(&row, 8, "community.reviews.list.spoiler")?,
                    likes: col(&row, 9, "community.reviews.list.likes")?,
                    created_at: created_at.unwrap_or_default(),
                });
            }
            Ok(out)
        })
    })
}

/// `GET /api/reviews/:id/replies`: 가시성·차단·마켓 경계 검사 후 답글 트리를 반환한다.
pub fn list_review_replies(pool: &PgRwPool, review_id: &str, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let rid = normalize_non_empty(Some(review_id)).ok_or_else(|| PgRwError::BadRequest("reviewId 필요".into()))?;
    reject_reserved_market_review_id(&rid)?;
    let viewer = normalize_non_empty(viewer_id);
    let market_pattern = MARKET_SOCIAL_THREAD_PATTERN.to_string();
    let reply_limit = REVIEW_REPLY_LIST_MAX_LIMIT;

    pool.with_query_client(move |client| {
        Box::pin(async move {
            let visible = client
                .query_opt(SELECT_VISIBLE_REVIEW_SQL, &[&rid, &viewer, &market_pattern])
                .await
                .map_err(|e| map_pg_unavailable("community.review_replies.visible", e))?;
            let Some(review_row) = visible else {
                return Err(PgRwError::NotFound(REVIEW_NOT_FOUND_MSG.into()));
            };
            let title_id: String = col(&review_row, 1, "community.review_replies.title")?;
            if is_market_social_reserved_id(&title_id) {
                return Err(PgRwError::NotFound(REVIEW_NOT_FOUND_MSG.into()));
            }
            let rows = client
                .query(SELECT_REVIEW_REPLIES_SQL, &[&rid, &viewer, &reply_limit])
                .await
                .map_err(|e| map_pg_unavailable("community.review_replies.list", e))?;
            let mut flat = Vec::with_capacity(rows.len());
            for row in rows {
                let id: String = col(&row, 0, "community.review_replies.id")?;
                let parent_id: Option<String> = col(&row, 2, "community.review_replies.parent_id")?;
                let author_id: String = col(&row, 3, "community.review_replies.user_id")?;
                let author_name: String = col(&row, 4, "community.review_replies.author")?;
                let author_avatar: String = col(&row, 5, "community.review_replies.avatar")?;
                let created_at: Option<String> = col(&row, 9, "community.review_replies.created")?;
                let mut obj = Map::new();
                obj.insert("id".into(), json!(id));
                obj.insert("reviewId".into(), json!(col::<String>(&row, 1, "community.review_replies.review_id")?));
                obj.insert("parentId".into(), json!(parent_id));
                obj.insert("author".into(), json!({ "id": author_id, "name": author_name, "avatar": author_avatar }));
                obj.insert("text".into(), json!(col::<String>(&row, 6, "community.review_replies.text")?));
                obj.insert("spoiler".into(), json!(col::<bool>(&row, 7, "community.review_replies.spoiler")?));
                obj.insert("createdAt".into(), json!(created_at.unwrap_or_default()));
                flat.push(FlatReplyRow { id, parent_id, deleted: col(&row, 8, "community.review_replies.deleted")?, base_json: obj });
            }
            Ok(Value::Array(build_reply_tree_values(flat)))
        })
    })
}

/// `POST /api/reviews/:id/replies`: 최대 깊이 4·순환·깊이 0 부모 차단 검사를 포함해 답글을 저장한다.
pub fn create_review_reply(pool: &PgRwPool, input: &CreateReviewReplyInput) -> Result<Value, PgRwError> {
    let user_id = require_user_id(&input.user_id)?;
    let review_id = normalize_non_empty(Some(&input.review_id)).ok_or_else(|| PgRwError::BadRequest("reviewId 필요".into()))?;
    reject_reserved_market_review_id(&review_id)?;
    let text = validate_reply_text(&input.text)?;
    let parent_id = normalize_parent_id(input.parent_id.as_deref());
    let (spoiler, reply_id) = (input.spoiler, random_uuid_v4());
    let market_pattern = MARKET_SOCIAL_THREAD_PATTERN.to_string();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let viewer_opt = Some(user_id.clone());
            let visible = tx
                .query_opt(SELECT_VISIBLE_REVIEW_SQL, &[&review_id, &viewer_opt, &market_pattern])
                .await
                .map_err(|e| map_pg_unavailable("community.review_replies.create.visible", e))?;
            let Some(review_row) = visible else {
                return Err(PgRwError::NotFound(REVIEW_NOT_FOUND_MSG.into()));
            };
            let title_id: String = col(&review_row, 1, "community.review_replies.create.title")?;
            if is_market_social_reserved_id(&title_id) {
                return Err(PgRwError::NotFound(REVIEW_NOT_FOUND_MSG.into()));
            }
            let mut seen = HashSet::new();
            let mut current = parent_id.clone();
            let mut depth = 0_usize;
            while let Some(cid) = current {
                if depth >= MAX_REPLY_DEPTH {
                    return Err(PgRwError::BadRequest("답글은 최대 4단계까지만 작성할 수 있어요.".into()));
                }
                if !seen.insert(cid.clone()) {
                    return Err(PgRwError::BadRequest("답글 관계에 순환이 감지되어 처리할 수 없어요.".into()));
                }
                let check_block = depth == 0;
                let parent_row = tx
                    .query_opt(SELECT_REVIEW_REPLY_PARENT_SQL, &[&cid, &review_id, &check_block, &viewer_opt])
                    .await
                    .map_err(|e| map_pg_unavailable("community.review_replies.create.parent", e))?;
                let Some(prow) = parent_row else {
                    return Err(PgRwError::NotFound("답글의 상위 항목을 찾을 수 없어요.".into()));
                };
                let next_parent: Option<String> = col(&prow, 1, "community.review_replies.create.parent_id")?;
                if next_parent.as_deref().is_some_and(|np| seen.contains(np)) {
                    return Err(PgRwError::BadRequest("답글 관계에 순환이 감지되어 처리할 수 없어요.".into()));
                }
                current = next_parent;
                depth += 1;
            }
            let created_row = tx
                .query_opt(INSERT_REVIEW_REPLY_SQL, &[&reply_id, &review_id, &parent_id, &user_id, &text, &spoiler])
                .await
                .map_err(|e| map_pg_unavailable("community.review_replies.create.insert", e))?;
            let created_at = created_row.and_then(|r| r.try_get::<_, String>(0).ok()).unwrap_or_default();
            let author_row = tx
                .query_opt(SELECT_USER_AUTHOR_SQL, &[&user_id])
                .await
                .map_err(|e| map_pg_unavailable("community.review_replies.create.author", e))?;
            let (author_name, author_avatar) = author_row.map_or_else(
                || (DEFAULT_AUTHOR_NAME.to_string(), DEFAULT_AUTHOR_AVATAR.to_string()),
                |r| (
                    r.try_get::<_, String>(0).unwrap_or_else(|_| DEFAULT_AUTHOR_NAME.to_string()),
                    r.try_get::<_, String>(1).unwrap_or_else(|_| DEFAULT_AUTHOR_AVATAR.to_string()),
                ),
            );
            Ok(json!({
                "id": reply_id, "reviewId": review_id, "parentId": parent_id,
                "author": { "id": user_id, "name": author_name, "avatar": author_avatar },
                "text": text, "spoiler": spoiler, "createdAt": created_at,
            }))
        })
    })
}

/// `DELETE /api/reviews/:id/replies/:replyId`: 하위 답글이 있으면 소프트 삭제, 없으면 행 삭제.
/// 작성자가 아니면 같은 트랜잭션 안에서 `SELECT_ACTIVE_STAFF_FOR_SHARE_SQL`로 활성 스태프 권한을 재검증한다.
pub fn delete_review_reply(
    pool: &PgRwPool,
    user_id: &str,
    review_id: &str,
    reply_id: &str,
) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    let rid = normalize_non_empty(Some(review_id)).ok_or_else(|| PgRwError::BadRequest("reviewId/replyId 필요".into()))?;
    let rep_id = normalize_non_empty(Some(reply_id)).ok_or_else(|| PgRwError::BadRequest("reviewId/replyId 필요".into()))?;
    reject_reserved_market_review_id(&rid)?;
    reject_reserved_market_review_id(&rep_id)?;

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if let Some(review_row) = tx
                .query_opt(SELECT_REVIEW_TITLE_ID_SQL, &[&rid])
                .await
                .map_err(|e| map_pg_unavailable("community.review_replies.delete.review", e))?
            {
                let title_id: String = col(&review_row, 0, "community.review_replies.delete.title")?;
                if is_market_social_reserved_id(&title_id) {
                    return Err(PgRwError::NotFound(REVIEW_NOT_FOUND_MSG.into()));
                }
            }
            let target = tx
                .query_opt(LOCK_REVIEW_REPLY_FOR_DELETE_SQL, &[&rep_id, &rid])
                .await
                .map_err(|e| map_pg_unavailable("community.review_replies.delete.lock", e))?;
            let Some(row) = target else {
                return Ok(crate::http_types::json_deleted_soft_false());
            };
            let owner_id: String = col(&row, 0, "community.review_replies.delete.owner")?;
            if owner_id != uid {
                let staff_row = tx
                    .query_opt(super::sql::SELECT_ACTIVE_STAFF_FOR_SHARE_SQL, &[&uid])
                    .await
                    .map_err(|e| map_pg_unavailable("community.review_replies.delete.staff", e))?;
                let role = match staff_row {
                    Some(r) => col::<Option<String>>(&r, 0, "community.review_replies.delete.staff_role")?,
                    None => None,
                };
                if !matches!(role.as_deref(), Some("admin" | "operator")) {
                    return Err(PgRwError::Forbidden("작성자만 삭제할 수 있어요.".into()));
                }
            }
            let has_child = tx
                .query_opt(SELECT_REVIEW_REPLY_HAS_CHILD_SQL, &[&rep_id, &rid])
                .await
                .map_err(|e| map_pg_unavailable("community.review_replies.delete.child", e))?
                .is_some();
            if has_child {
                tx.execute(SOFT_DELETE_REVIEW_REPLY_SQL, &[&rep_id, &rid]).await
                    .map_err(|e| map_pg_unavailable("community.review_replies.delete.soft", e))?;
            } else {
                tx.execute(HARD_DELETE_REVIEW_REPLY_SQL, &[&rep_id, &rid]).await
                    .map_err(|e| map_pg_unavailable("community.review_replies.delete.hard", e))?;
            }
            Ok(json!({ "deleted": true, "soft": has_child }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_no_ddl_and_sequential_params(sql: &str, expected: usize) {
        let upper = sql.to_ascii_uppercase();
        for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
            assert!(!upper.contains(kw), "runtime DDL forbidden ({kw}): {sql}");
        }
        let mut seen = HashSet::new();
        let bytes = sql.as_bytes();
        let mut i = 0_usize;
        while i < bytes.len() {
            if bytes[i] == b'$' {
                let mut end = i + 1;
                while end < bytes.len() && bytes[end].is_ascii_digit() {
                    end += 1;
                }
                if end > i + 1 {
                    seen.insert(sql[i + 1..end].parse::<usize>().expect("placeholder int"));
                    i = end;
                    continue;
                }
            }
            i += 1;
        }
        assert_eq!(seen.len(), expected, "placeholder mismatch: {sql}");
        for idx in 1..=expected {
            assert!(seen.contains(&idx), "missing ${idx}: {sql}");
        }
    }

    #[test]
    fn reviews_sql_uses_naive_utc_no_ddl_and_lock_free_reads() {
        for (sql, count) in [
            (SELECT_REVIEWS_SQL, 9),
            (SELECT_VISIBLE_REVIEW_SQL, 3),
            (SELECT_REVIEW_TITLE_ID_SQL, 1),
            (SELECT_REVIEW_REPLIES_SQL, 3),
            (SELECT_REVIEW_REPLY_PARENT_SQL, 4),
            (INSERT_REVIEW_REPLY_SQL, 6),
            (SELECT_USER_AUTHOR_SQL, 1),
            (LOCK_REVIEW_REPLY_FOR_DELETE_SQL, 2),
            (SELECT_REVIEW_REPLY_HAS_CHILD_SQL, 2),
            (SOFT_DELETE_REVIEW_REPLY_SQL, 2),
            (HARD_DELETE_REVIEW_REPLY_SQL, 2),
        ] {
            assert_no_ddl_and_sequential_params(sql, count);
            assert!(!sql.contains("::timestamptz"), "naive timestamp only: {sql}");
            assert!(!sql.contains(r#"("createdAt" AT TIME ZONE"#), "no tz shift: {sql}");
            assert!(!sql.contains(r#"("deletedAt" AT TIME ZONE"#), "no tz shift: {sql}");
        }
        for ro in [
            SELECT_REVIEWS_SQL,
            SELECT_VISIBLE_REVIEW_SQL,
            SELECT_REVIEW_TITLE_ID_SQL,
            SELECT_REVIEW_REPLIES_SQL,
            SELECT_REVIEW_REPLY_PARENT_SQL,
            SELECT_USER_AUTHOR_SQL,
            SELECT_REVIEW_REPLY_HAS_CHILD_SQL,
        ] {
            assert!(!ro.contains("FOR UPDATE") && !ro.contains("FOR SHARE"), "lock-free RO required: {ro}");
        }
        assert!(INSERT_REVIEW_REPLY_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(SOFT_DELETE_REVIEW_REPLY_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        for sql in [SELECT_REVIEWS_SQL, SELECT_VISIBLE_REVIEW_SQL, SELECT_REVIEW_REPLIES_SQL, SELECT_REVIEW_REPLY_PARENT_SQL] {
            assert!(sql.contains(r#"public."member_message_block""#));
        }
        for sql in [SELECT_REVIEWS_SQL, SELECT_VISIBLE_REVIEW_SQL] {
            assert!(sql.contains("market-comment:%") && sql.contains("market-review%"));
        }
    }

    #[test]
    fn reviews_boundary_parsers_and_reply_tree_work() {
        assert!(reject_reserved_market_review_id("toonspectrum:market-package:abc").is_err());
        assert!(reject_reserved_market_review_id("  Market-Comment:99 ").is_err());
        assert!(reject_reserved_market_review_id("MARKET-REVIEW:rv-1").is_err());
        assert!(reject_reserved_market_review_id("title-123").is_ok());
        assert_eq!(parse_reviews_limit(None), REVIEWS_DEFAULT_LIMIT);
        assert_eq!(parse_reviews_limit(Some("0")), REVIEWS_DEFAULT_LIMIT);
        assert_eq!(parse_reviews_limit(Some("999")), REVIEWS_MAX_LIMIT);
        assert_eq!(parse_reviews_limit(Some("12.9")), 12);
        assert_eq!(parse_reviews_offset(Some("-5")), 0);
        assert_eq!(parse_reviews_offset(Some("24.8")), 24);
        assert_eq!(normalize_review_sort(Some("likes")), "likes");
        assert_eq!(normalize_review_sort(Some("unknown")), "recent");
        assert_eq!(normalize_review_rating_filter(Some("high")), Some("high"));
        assert_eq!(normalize_review_rating_filter(Some("mid")), None);
        assert_eq!(validate_reply_text("  첫 줄\r\n\r\n\r\n둘째 줄  ").unwrap(), "첫 줄\n\n둘째 줄");
        assert!(validate_reply_text("   ").is_err());

        let mk = |id: &str, text: &str, uid: &str| {
            let mut m = Map::new();
            m.insert("id".into(), json!(id));
            m.insert("text".into(), json!(text));
            m.insert("author".into(), json!({ "id": uid, "name": "회원", "avatar": "#fff" }));
            m
        };
        let tree = build_reply_tree_values(vec![
            FlatReplyRow { id: "r-1".into(), parent_id: None, deleted: true, base_json: mk("r-1", "secret", "u-1") },
            FlatReplyRow { id: "r-2".into(), parent_id: Some("r-1".into()), deleted: false, base_json: mk("r-2", "답글", "u-2") },
            FlatReplyRow { id: "r-3".into(), parent_id: Some("blocked".into()), deleted: false, base_json: mk("r-3", "고아", "u-3") },
        ]);
        assert_eq!(tree.len(), 2);
        assert_eq!(tree[0]["deleted"], true);
        assert_eq!(tree[0]["text"], "");
        assert_eq!(tree[0]["author"]["name"], DELETED_AUTHOR_NAME);
        assert!(tree[0]["author"].get("id").is_none());
        assert_eq!(tree[0]["children"][0]["id"], "r-2");
        assert_eq!(tree[1]["id"], "r-3");
    }
}
