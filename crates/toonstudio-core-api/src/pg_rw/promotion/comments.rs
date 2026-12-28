//! `public.creator_promotion_comment*` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `promotion-comments` 패리티).

use std::collections::HashSet;

use serde_json::{json, Value};
use tokio_postgres::Row;

use super::{
    author_json, conflict, decode_err, ensure_post_accessible_tx, map_pg_error, require_user_id,
    PgErrorContext, COMMENT_AUTHOR_FALLBACK,
};
use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const MAX_COMMENT_UTF16_LEN: usize = 1000;
pub const MAX_THREADED_COMMENT_REPLY_DEPTH: usize = 4;

const LIST_COMMENTS_SQL: &str = r#"
SELECT
  c."id",
  c."postId",
  c."parentId",
  c."text",
  c."deletedAt" IS NOT NULL,
  c."userId",
  u."name",
  (SELECT count(*)::int4 FROM "creator_promotion_comment_like" l WHERE l."commentId" = c."id"),
  CASE
    WHEN $2::text IS NOT NULL THEN EXISTS (
      SELECT 1 FROM "creator_promotion_comment_like" vl
      WHERE vl."commentId" = c."id" AND vl."userId" = $2::text
    )
    ELSE false
  END,
  to_char((c."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((c."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "creator_promotion_comment" c
INNER JOIN "user" u ON u."id" = c."userId"
WHERE c."postId" = $1::text
ORDER BY c."createdAt" ASC, c."id" ASC
LIMIT 500
"#;

const SELECT_COMMENT_BY_ID_SQL: &str = r#"
SELECT
  c."id",
  c."postId",
  c."parentId",
  c."text",
  c."deletedAt" IS NOT NULL,
  c."userId",
  u."name",
  (SELECT count(*)::int4 FROM "creator_promotion_comment_like" l WHERE l."commentId" = c."id"),
  CASE
    WHEN $3::text IS NOT NULL THEN EXISTS (
      SELECT 1 FROM "creator_promotion_comment_like" vl
      WHERE vl."commentId" = c."id" AND vl."userId" = $3::text
    )
    ELSE false
  END,
  to_char((c."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((c."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "creator_promotion_comment" c
INNER JOIN "user" u ON u."id" = c."userId"
WHERE c."postId" = $1::text AND c."id" = $2::text
LIMIT 1
"#;

const SELECT_PARENT_FOR_SHARE_SQL: &str = r#"
SELECT "id", "parentId", "deletedAt" IS NOT NULL
FROM "creator_promotion_comment"
WHERE "postId" = $1::text AND "id" = $2::text
LIMIT 1
FOR SHARE
"#;

const INSERT_COMMENT_SQL: &str = r#"
INSERT INTO "creator_promotion_comment" (
  "id", "postId", "userId", "parentId", "text", "createdAt", "updatedAt"
)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, NOW(), NOW())
"#;

const UPDATE_COMMENT_SQL: &str = r#"
UPDATE "creator_promotion_comment"
SET "text" = $4::text,
    "updatedAt" = NOW()
WHERE "postId" = $1::text
  AND "id" = $2::text
  AND "userId" = $3::text
  AND "deletedAt" IS NULL
RETURNING "id"
"#;

const SELECT_COMMENT_FOR_UPDATE_SQL: &str = r#"
SELECT "id", "userId", "parentId", "deletedAt" IS NOT NULL
FROM "creator_promotion_comment"
WHERE "postId" = $1::text AND "id" = $2::text
LIMIT 1
FOR UPDATE
"#;

const SELECT_ANCESTOR_FOR_UPDATE_SQL: &str = r#"
SELECT "id", "parentId", "deletedAt" IS NOT NULL
FROM "creator_promotion_comment"
WHERE "postId" = $1::text AND "id" = $2::text
LIMIT 1
FOR UPDATE
"#;

const SELECT_CHILD_IN_POST_SQL: &str = r#"
SELECT "id"
FROM "creator_promotion_comment"
WHERE "postId" = $1::text AND "parentId" = $2::text
LIMIT 1
"#;

const SELECT_ANY_CHILD_SQL: &str = r#"
SELECT "id"
FROM "creator_promotion_comment"
WHERE "parentId" = $1::text
LIMIT 1
"#;

const SOFT_DELETE_COMMENT_SQL: &str = r#"
UPDATE "creator_promotion_comment"
SET "text" = '', "deletedAt" = NOW(), "updatedAt" = NOW()
WHERE "id" = $1::text
"#;

const HARD_DELETE_COMMENT_SQL: &str = r#"
DELETE FROM "creator_promotion_comment"
WHERE "id" = $1::text
"#;

const SELECT_COMMENT_FOR_LIKE_SQL: &str = r#"
SELECT "id", "deletedAt" IS NOT NULL
FROM "creator_promotion_comment"
WHERE "postId" = $1::text AND "id" = $2::text
LIMIT 1
FOR SHARE
"#;

const DELETE_COMMENT_LIKE_SQL: &str = r#"
DELETE FROM "creator_promotion_comment_like"
WHERE "commentId" = $1::text AND "userId" = $2::text
RETURNING "commentId"
"#;

const INSERT_COMMENT_LIKE_SQL: &str = r#"
INSERT INTO "creator_promotion_comment_like" ("commentId", "userId")
VALUES ($1::text, $2::text)
ON CONFLICT DO NOTHING
"#;

const COUNT_COMMENT_LIKES_SQL: &str = r#"
SELECT count(*)::int4
FROM "creator_promotion_comment_like"
WHERE "commentId" = $1::text
"#;

/// 조상 개수가 4개(깊이 4 대댓글)까지는 허용하고 5단계부터 거부한다.
pub fn exceed_reply_depth_limit(ancestor_count: usize) -> bool {
    ancestor_count > MAX_THREADED_COMMENT_REPLY_DEPTH
}

pub fn parse_comment_parent_id(value: &Value) -> Result<Option<String>, PgRwError> {
    match value {
        Value::Null => Ok(None),
        Value::String(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return Ok(None);
            }
            let valid = trimmed.len() <= 80
                && trimmed
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'));
            if !valid {
                return Err(PgRwError::BadRequest("상위 댓글을 확인해 주세요.".into()));
            }
            Ok(Some(trimmed.to_string()))
        }
        _ => Err(PgRwError::BadRequest("상위 댓글을 확인해 주세요.".into())),
    }
}

fn validate_comment_text(text: &str) -> Result<(), PgRwError> {
    if !(1..=MAX_COMMENT_UTF16_LEN).contains(&text.encode_utf16().count()) {
        return Err(PgRwError::BadRequest(
            "댓글은 1~1000자로 입력해 주세요.".into(),
        ));
    }
    Ok(())
}

struct CommentRow {
    id: String,
    post_id: String,
    parent_id: Option<String>,
    text: String,
    deleted: bool,
    user_id: String,
    author_name: Option<String>,
    likes: i32,
    viewer_liked: bool,
    created_at: String,
    updated_at: String,
}

impl CommentRow {
    fn into_json(self) -> Value {
        json!({
            "id": self.id,
            "postId": self.post_id,
            "parentId": self.parent_id,
            "text": if self.deleted { "" } else { self.text.as_str() },
            "author": author_json(&self.user_id, self.author_name.as_deref(), COMMENT_AUTHOR_FALLBACK),
            "deleted": self.deleted,
            "likes": if self.deleted { 0 } else { self.likes.max(0) },
            "viewerLiked": if self.deleted { false } else { self.viewer_liked },
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
        })
    }
}

fn comment_from_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(CommentRow {
        id: row.try_get(0).map_err(decode_err)?,
        post_id: row.try_get(1).map_err(decode_err)?,
        parent_id: row.try_get(2).map_err(decode_err)?,
        text: row.try_get(3).map_err(decode_err)?,
        deleted: row.try_get(4).map_err(decode_err)?,
        user_id: row.try_get(5).map_err(decode_err)?,
        author_name: row.try_get(6).map_err(decode_err)?,
        likes: row.try_get(7).map_err(decode_err)?,
        viewer_liked: row.try_get(8).map_err(decode_err)?,
        created_at: row.try_get(9).map_err(decode_err)?,
        updated_at: row.try_get(10).map_err(decode_err)?,
    }
    .into_json())
}

pub(crate) async fn list_comments_client(
    client: &PgRwClient<'_>,
    post_id: &str,
    viewer_id: Option<&str>,
) -> Result<Vec<Value>, PgRwError> {
    let rows = client
        .query(LIST_COMMENTS_SQL, &[&post_id, &viewer_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    let mut out = Vec::with_capacity(rows.len());
    for row in &rows {
        out.push(comment_from_row(row)?);
    }
    Ok(out)
}

async fn comment_by_id_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    post_id: &str,
    comment_id: &str,
    viewer_id: Option<&str>,
) -> Result<Option<Value>, PgRwError> {
    let row = tx
        .query_opt(SELECT_COMMENT_BY_ID_SQL, &[&post_id, &comment_id, &viewer_id])
        .await
        .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
    row.as_ref().map(comment_from_row).transpose()
}

async fn assert_reply_parent_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    post_id: &str,
    parent_id: Option<&str>,
) -> Result<(), PgRwError> {
    let mut cursor = parent_id.map(str::to_string);
    let mut visited = HashSet::new();
    while let Some(cid) = cursor {
        if !visited.insert(cid.clone()) {
            return Err(PgRwError::BadRequest("댓글 연결 구조를 확인해 주세요.".into()));
        }
        if exceed_reply_depth_limit(visited.len()) {
            return Err(PgRwError::BadRequest(format!(
                "대댓글은 {MAX_THREADED_COMMENT_REPLY_DEPTH}단계까지 작성할 수 있어요."
            )));
        }
        let row = tx
            .query_opt(SELECT_PARENT_FOR_SHARE_SQL, &[&post_id, &cid])
            .await
            .map_err(|e| map_pg_error(e, PgErrorContext::AddComment))?
            .ok_or_else(|| PgRwError::BadRequest("답글을 남길 댓글을 찾을 수 없어요.".into()))?;
        let next_parent: Option<String> = row.try_get(1).map_err(decode_err)?;
        let deleted: bool = row.try_get(2).map_err(decode_err)?;
        if deleted {
            return Err(PgRwError::BadRequest("답글을 남길 댓글을 찾을 수 없어요.".into()));
        }
        cursor = next_parent;
    }
    Ok(())
}

pub fn add_comment(
    pool: &PgRwPool,
    post_id: &str,
    user_id: &str,
    text: String,
    parent_id: Option<String>,
) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    validate_comment_text(&text)?;
    let pid = post_id.to_string();
    let comment_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = ensure_post_accessible_tx(tx, &pid, &uid).await?;
            if access.hidden || access.archived {
                return Err(conflict("비공개 게시물에는 댓글을 작성할 수 없어요."));
            }
            assert_reply_parent_tx(tx, &pid, parent_id.as_deref()).await?;
            let parent_param = parent_id.as_deref();
            tx.execute(
                INSERT_COMMENT_SQL,
                &[&comment_id, &pid, &uid, &parent_param, &text],
            )
            .await
            .map_err(|e| map_pg_error(e, PgErrorContext::AddComment))?;
            comment_by_id_tx(tx, &pid, &comment_id, Some(&uid))
                .await?
                .ok_or_else(|| PgRwError::BadRequest("작성한 댓글을 불러오지 못했어요.".into()))
        })
    })
}

pub fn update_comment(
    pool: &PgRwPool,
    post_id: &str,
    comment_id: &str,
    user_id: &str,
    text: String,
) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    validate_comment_text(&text)?;
    let pid = post_id.to_string();
    let cid = comment_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = ensure_post_accessible_tx(tx, &pid, &uid).await?;
            if access.hidden || access.archived {
                return Err(conflict("비공개 게시물의 댓글은 수정할 수 없어요."));
            }
            let row = tx
                .query_opt(UPDATE_COMMENT_SQL, &[&pid, &cid, &uid, &text])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            if row.is_none() {
                return Err(PgRwError::BadRequest(
                    "수정할 수 있는 댓글을 찾지 못했어요.".into(),
                ));
            }
            comment_by_id_tx(tx, &pid, &cid, Some(&uid))
                .await?
                .ok_or_else(|| PgRwError::BadRequest("수정한 댓글을 불러오지 못했어요.".into()))
        })
    })
}

/// NestJS 패리티: 없는 댓글은 403, 자식이 있으면 soft delete, 리프 삭제 시 고아 soft-deleted 조상을 연쇄 제거한다.
pub fn delete_comment(
    pool: &PgRwPool,
    post_id: &str,
    comment_id: &str,
    user_id: &str,
) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    let pid = post_id.to_string();
    let cid = comment_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = ensure_post_accessible_tx(tx, &pid, &uid).await?;
            let row = tx
                .query_opt(SELECT_COMMENT_FOR_UPDATE_SQL, &[&pid, &cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                .ok_or_else(|| PgRwError::Forbidden("댓글을 찾을 수 없어요.".into()))?;
            let owner_id: String = row.try_get(1).map_err(decode_err)?;
            let parent_id: Option<String> = row.try_get(2).map_err(decode_err)?;
            let deleted: bool = row.try_get(3).map_err(decode_err)?;
            if !access.can_moderate && owner_id != uid {
                return Err(PgRwError::Forbidden("본인 댓글만 삭제할 수 있어요.".into()));
            }
            if deleted {
                return Ok(json!({ "deleted": true, "soft": true, "removedIds": [] }));
            }
            let has_child = tx
                .query_opt(SELECT_CHILD_IN_POST_SQL, &[&pid, &cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                .is_some();
            if has_child {
                tx.execute(SOFT_DELETE_COMMENT_SQL, &[&cid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
                return Ok(json!({ "deleted": true, "soft": true, "removedIds": [] }));
            }

            let mut removed_ids = vec![cid.clone()];
            tx.execute(HARD_DELETE_COMMENT_SQL, &[&cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;

            let mut visited = HashSet::new();
            visited.insert(cid);
            let mut ancestor_id = parent_id;
            while let Some(aid) = ancestor_id {
                if !visited.insert(aid.clone()) {
                    break;
                }
                let Some(ancestor) = tx
                    .query_opt(SELECT_ANCESTOR_FOR_UPDATE_SQL, &[&pid, &aid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                else {
                    break;
                };
                let next_parent: Option<String> = ancestor.try_get(1).map_err(decode_err)?;
                let ancestor_deleted: bool = ancestor.try_get(2).map_err(decode_err)?;
                if !ancestor_deleted {
                    break;
                }
                let has_remaining_child = tx
                    .query_opt(SELECT_ANY_CHILD_SQL, &[&aid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                    .is_some();
                if has_remaining_child {
                    break;
                }
                tx.execute(HARD_DELETE_COMMENT_SQL, &[&aid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
                removed_ids.push(aid);
                ancestor_id = next_parent;
            }
            Ok(json!({ "deleted": true, "soft": false, "removedIds": removed_ids }))
        })
    })
}

pub fn toggle_comment_like(
    pool: &PgRwPool,
    post_id: &str,
    comment_id: &str,
    user_id: &str,
) -> Result<Value, PgRwError> {
    let uid = require_user_id(user_id)?;
    let pid = post_id.to_string();
    let cid = comment_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let access = ensure_post_accessible_tx(tx, &pid, &uid).await?;
            if access.hidden || access.archived {
                return Err(conflict("비공개 게시물의 댓글에는 반응할 수 없어요."));
            }
            let row = tx
                .query_opt(SELECT_COMMENT_FOR_LIKE_SQL, &[&pid, &cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?
                .ok_or_else(|| {
                    PgRwError::BadRequest("반응할 수 있는 댓글을 찾지 못했어요.".into())
                })?;
            let deleted: bool = row.try_get(1).map_err(decode_err)?;
            if deleted {
                return Err(PgRwError::BadRequest(
                    "반응할 수 있는 댓글을 찾지 못했어요.".into(),
                ));
            }
            let removed = tx
                .query_opt(DELETE_COMMENT_LIKE_SQL, &[&cid, &uid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let liked = removed.is_none();
            if liked {
                tx.execute(INSERT_COMMENT_LIKE_SQL, &[&cid, &uid])
                    .await
                    .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            }
            let count_row = tx
                .query_one(COUNT_COMMENT_LIKES_SQL, &[&cid])
                .await
                .map_err(|e| map_pg_error(e, PgErrorContext::General))?;
            let likes: i32 = count_row.try_get(0).map_err(decode_err)?;
            Ok(json!({ "liked": liked, "likes": likes.max(0) }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_COMMENT_SQL: [&str; 14] = [
        LIST_COMMENTS_SQL,
        SELECT_COMMENT_BY_ID_SQL,
        SELECT_PARENT_FOR_SHARE_SQL,
        INSERT_COMMENT_SQL,
        UPDATE_COMMENT_SQL,
        SELECT_COMMENT_FOR_UPDATE_SQL,
        SELECT_ANCESTOR_FOR_UPDATE_SQL,
        SELECT_CHILD_IN_POST_SQL,
        SELECT_ANY_CHILD_SQL,
        SOFT_DELETE_COMMENT_SQL,
        HARD_DELETE_COMMENT_SQL,
        SELECT_COMMENT_FOR_LIKE_SQL,
        DELETE_COMMENT_LIKE_SQL,
        INSERT_COMMENT_LIKE_SQL,
    ];

    /// 순수 삭제·조상 정리 규칙 시뮬레이션 (SQL 트랜잭션과 동일 조건 검증).
    fn simulate_delete_chain(
        nodes: &mut Vec<(String, Option<String>, bool)>,
        target_id: &str,
    ) -> (bool, Vec<String>) {
        let Some(idx) = nodes.iter().position(|(id, _, _)| id == target_id) else {
            return (true, vec![]);
        };
        if nodes[idx].2 {
            return (true, vec![]);
        }
        if nodes.iter().any(|(_, p, _)| p.as_deref() == Some(target_id)) {
            nodes[idx].2 = true;
            return (true, vec![]);
        }
        let mut removed = vec![target_id.to_string()];
        let mut cursor = nodes.remove(idx).1;
        while let Some(aid) = cursor {
            let Some(aidx) = nodes.iter().position(|(id, _, del)| id == &aid && *del) else {
                break;
            };
            if nodes.iter().any(|(_, p, _)| p.as_deref() == Some(aid.as_str())) {
                break;
            }
            removed.push(aid);
            cursor = nodes.remove(aidx).1;
        }
        (false, removed)
    }

    #[test]
    fn enforces_zero_runtime_ddl_and_comment_sql_contracts() {
        for sql in ALL_COMMENT_SQL.into_iter().chain([COUNT_COMMENT_LIKES_SQL]) {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE TABLE") && !upper.contains("ALTER TABLE"));
            assert!(!upper.contains("DROP TABLE") && !upper.contains("TRUNCATE "));
        }
        assert!(LIST_COMMENTS_SQL.contains("LIMIT 500"));
        assert!(SELECT_PARENT_FOR_SHARE_SQL.contains("FOR SHARE"));
        assert!(SELECT_COMMENT_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(SELECT_ANCESTOR_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(INSERT_COMMENT_LIKE_SQL.contains("ON CONFLICT DO NOTHING"));
        assert!(DELETE_COMMENT_LIKE_SQL.contains("RETURNING"));
        assert!(UPDATE_COMMENT_SQL.contains(r#""deletedAt" IS NULL"#));
    }

    #[test]
    fn enforces_reply_depth_limit_parent_id_and_deleted_masking() {
        assert!(!exceed_reply_depth_limit(0));
        assert!(!exceed_reply_depth_limit(4));
        assert!(exceed_reply_depth_limit(5));

        assert_eq!(parse_comment_parent_id(&Value::Null).unwrap(), None);
        assert_eq!(parse_comment_parent_id(&json!("   ")).unwrap(), None);
        assert_eq!(
            parse_comment_parent_id(&json!(" abc_123-XYZ ")).unwrap().as_deref(),
            Some("abc_123-XYZ")
        );
        assert!(parse_comment_parent_id(&json!("bad/id")).is_err());
        assert!(parse_comment_parent_id(&json!("a".repeat(81))).is_err());
        assert!(parse_comment_parent_id(&json!(42)).is_err());

        let masked = CommentRow {
            id: "c1".into(),
            post_id: "p1".into(),
            parent_id: None,
            text: "원문".into(),
            deleted: true,
            user_id: "u1".into(),
            author_name: None,
            likes: 9,
            viewer_liked: true,
            created_at: "2026-12-27T00:00:00.000Z".into(),
            updated_at: "2026-12-27T00:00:01.000Z".into(),
        }
        .into_json();
        assert_eq!(masked["text"], "");
        assert_eq!(masked["likes"], 0);
        assert_eq!(masked["viewerLiked"], false);
        assert_eq!(masked["deleted"], true);
        assert_eq!(masked["author"]["name"], "독자");
    }

    #[test]
    fn simulates_soft_delete_hard_delete_and_orphan_ancestor_pruning() {
        let mut nodes = vec![
            ("c1".into(), None, false),
            ("c2".into(), Some("c1".into()), false),
            ("c3".into(), Some("c2".into()), false),
            ("c4".into(), Some("c1".into()), false),
        ];
        // Soft-delete parents with live children.
        assert_eq!(simulate_delete_chain(&mut nodes, "c1"), (true, vec![]));
        assert_eq!(simulate_delete_chain(&mut nodes, "c2"), (true, vec![]));
        // Hard-deleting c3 prunes orphaned soft-deleted c2, stops at c1 because c4 remains.
        assert_eq!(
            simulate_delete_chain(&mut nodes, "c3"),
            (false, vec!["c3".into(), "c2".into()])
        );
        // Hard-deleting last child c4 also prunes orphaned soft-deleted c1.
        assert_eq!(
            simulate_delete_chain(&mut nodes, "c4"),
            (false, vec!["c4".into(), "c1".into()])
        );
        assert!(nodes.is_empty());
    }
}
