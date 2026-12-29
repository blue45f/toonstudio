#![forbid(unsafe_code)]
//! `admin_console` 연동용 커뮤니티 모더레이션 PG17 직접 읽기/쓰기 브리지(8개 함수).
//!
//! 시간 컬럼 계약:
//! - `fan_post`, `fan_post_reply`, `fan_post_report`, `review`, `creator_work_comment`,
//!   `feedback_post`의 시각 컬럼은 naive UTC `timestamp`다(`(now() AT TIME ZONE 'UTC')` 쓰기,
//!   `AT TIME ZONE` 없는 `to_char(col, ...)` 읽기).
//! - `public.community_post_attachment`는 `timestamptz(3)`이므로 `now()` / `now() + interval '60 seconds'`를 쓴다.

use serde_json::{json, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const DEFAULT_ADMIN_LIMIT: i64 = 50;
const MAX_ADMIN_LIMIT: i64 = 200;
const MAX_RESOLUTION_NOTE_CHARS: usize = 500;
const TARGET_MISSING_MSG: &str = "대상 게시물을 찾을 수 없어요.";

/// 대용량 base64 `images` 본문 전송을 피하고 `jsonb_array_length`로 개수만 집계한다.
pub const ADMIN_LIST_POSTS_SQL: &str = r#"SELECT
  p."id"::text, p."scope"::text, p."targetId"::text, p."targetLabel"::text,
  p."kind"::text, p."title"::text, left(p."text", 160)::text,
  COALESCE(CASE WHEN jsonb_typeof(p."images") = 'array' THEN jsonb_array_length(p."images") ELSE 0 END, 0)::int4,
  p."hidden"::bool,
  CASE WHEN p."createdAt" IS NULL THEN NULL ELSE to_char(p."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u."id"::text, u."name"::text, u."email"::text,
  (SELECT count(*)::int8 FROM public."fan_post_reply" AS r WHERE r."postId" = p."id")::int8
FROM public."fan_post" AS p
INNER JOIN public."user" AS u ON u."id" = p."userId"
WHERE ($1::text IS NULL OR p."scope" = $1::text)
  AND ($2::text = 'all' OR ($2::text = 'hidden' AND p."hidden" = true) OR ($2::text = 'visible' AND p."hidden" = false))
  AND ($3::text IS NULL
    OR lower(p."title") LIKE $3::text ESCAPE '\'
    OR lower(p."text") LIKE $3::text ESCAPE '\'
    OR lower(p."targetLabel") LIKE $3::text ESCAPE '\'
    OR lower(COALESCE(u."name", '')) LIKE $3::text ESCAPE '\')
ORDER BY p."createdAt" DESC NULLS LAST, p."id" DESC
LIMIT $4::int8"#;

pub const ADMIN_LOCK_POST_FOR_DELETE_SQL: &str =
    r#"SELECT "id"::text FROM public."fan_post" WHERE "id" = $1::text FOR UPDATE"#;

/// 글 삭제·첨부 초기화 시 `postKey`와 객체 위치 컬럼을 보존해 재결합 차단 및 R2 정리 연계를 유지한다.
pub const ADMIN_DETACH_POST_ATTACHMENTS_SQL: &str = r#"UPDATE public.community_post_attachment
SET "postId" = NULL, "state" = 'deleting', "leaseToken" = NULL,
    "cleanupAt" = GREATEST(COALESCE("leaseExpiresAt", now()), now()) + interval '60 seconds',
    "updatedAt" = now()
WHERE "postId" = $1::text"#;

pub const ADMIN_DELETE_POST_SQL: &str =
    r#"DELETE FROM public."fan_post" WHERE "id" = $1::text RETURNING "id"::text"#;

pub const ADMIN_CLEAR_POST_IMAGES_SQL: &str = r#"UPDATE public."fan_post"
SET "images" = '[]'::jsonb WHERE "id" = $1::text RETURNING "id"::text"#;

pub const ADMIN_LIST_REPORTS_SQL: &str = r#"SELECT
  r."postId"::text, r."userId"::text, reporter."name"::text, reporter."email"::text,
  p."title"::text, p."targetLabel"::text, r."reason"::text, r."status"::text, r."resolutionNote"::text,
  CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
FROM public."fan_post_report" AS r
LEFT JOIN public."user" AS reporter ON reporter."id" = r."userId"
LEFT JOIN public."fan_post" AS p ON p."id" = r."postId"
WHERE ($1::text = 'all' OR r."status" = $1::text)
ORDER BY r."createdAt" DESC NULLS LAST, r."postId" DESC, r."userId" DESC
LIMIT $2::int8"#;

pub const ADMIN_RESOLVE_REPORT_SQL: &str = r#"UPDATE public."fan_post_report"
SET "status" = $1::text, "resolvedBy" = $2::text, "resolvedAt" = (now() AT TIME ZONE 'UTC'), "resolutionNote" = $3::text
WHERE "postId" = $4::text AND "userId" = $5::text AND "status" = 'pending'
RETURNING "postId"::text"#;

pub const ADMIN_CHECK_REPORT_EXISTS_SQL: &str = r#"SELECT 1
FROM public."fan_post_report" WHERE "postId" = $1::text AND "userId" = $2::text LIMIT 1"#;

pub const ADMIN_LIST_MODERATION_COMMENTS_SQL: &str = r#"SELECT
  r."id"::text, r."postId"::text, r."userId"::text, r."text"::text,
  CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u."name"::text, u."email"::text
FROM public."fan_post_reply" AS r
LEFT JOIN public."user" AS u ON u."id" = r."userId"
WHERE ($1::text IS NULL OR lower(r."text") LIKE $1::text ESCAPE '\')
ORDER BY r."createdAt" DESC NULLS LAST, r."id" DESC
LIMIT $2::int8"#;

pub const ADMIN_LIST_MODERATION_REVIEWS_SQL: &str = r#"SELECT
  r."id"::text, r."titleId"::text, r."userId"::text, r."text"::text, r."hidden"::bool,
  CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  u."name"::text, u."email"::text
FROM public."review" AS r
LEFT JOIN public."user" AS u ON u."id" = r."userId"
WHERE ($1::text IS NULL OR lower(r."text") LIKE $1::text ESCAPE '\')
ORDER BY r."createdAt" DESC NULLS LAST, r."id" DESC
LIMIT $2::int8"#;

pub const ADMIN_SET_FAN_POST_VISIBILITY_SQL: &str =
    r#"UPDATE public."fan_post" SET "hidden" = $1::bool WHERE "id" = $2::text RETURNING "id"::text"#;
pub const ADMIN_SET_REVIEW_VISIBILITY_SQL: &str =
    r#"UPDATE public."review" SET "hidden" = $1::bool WHERE "id" = $2::text RETURNING "id"::text"#;
pub const ADMIN_SET_WORK_COMMENT_VISIBILITY_SQL: &str = r#"UPDATE public."creator_work_comment"
SET "hidden" = $1::bool, "updatedAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = $2::text RETURNING "id"::text"#;
pub const ADMIN_SET_FEEDBACK_POST_VISIBILITY_SQL: &str =
    r#"UPDATE public."feedback_post" SET "hidden" = $1::bool WHERE "id" = $2::text RETURNING "id"::text"#;
pub const ADMIN_SET_CREATOR_WORK_VISIBILITY_SQL: &str =
    r#"UPDATE public."creator_work" SET "hidden" = $1::bool WHERE "id" = $2::text RETURNING "id"::text"#;

fn map_pg_unavailable(context: &str, err: PgError) -> PgRwError {
    let reason = if err.as_db_error().is_some() { "database error" } else { "database unavailable" };
    PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: {reason}"), ""))
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_unavailable(ctx, e))
}

fn clamp_admin_limit(limit: Option<usize>) -> i64 {
    limit.map_or(DEFAULT_ADMIN_LIMIT, |n| i64::try_from(n).unwrap_or(MAX_ADMIN_LIMIT).clamp(1, MAX_ADMIN_LIMIT))
}

fn escape_like_pattern(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 2);
    out.push('%');
    for ch in raw.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out.push('%');
    out
}

fn normalize_like_query(q: Option<&str>) -> Option<String> {
    let trimmed = q.unwrap_or("").trim();
    (!trimmed.is_empty()).then(|| escape_like_pattern(&trimmed.to_lowercase()))
}

fn normalize_visibility(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("hidden") => "hidden",
        Some("visible") => "visible",
        _ => "all",
    }
}

fn normalize_report_status(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("resolved") => "resolved",
        Some("dismissed") => "dismissed",
        Some("all") => "all",
        _ => "pending",
    }
}

fn parse_fanpost_report_id(report_id: &str) -> Result<(String, String), PgRwError> {
    let rest = report_id.strip_prefix("fanpost:").unwrap_or(report_id);
    let Some((post_id, reporter_id)) = rest.rsplit_once(':') else {
        return Err(PgRwError::BadRequest("신고 식별자가 올바르지 않아요.".into()));
    };
    if post_id.is_empty() || reporter_id.is_empty() {
        return Err(PgRwError::BadRequest("신고 식별자가 올바르지 않아요.".into()));
    }
    Ok((post_id.to_string(), reporter_id.to_string()))
}

fn visibility_update_sql(target_type: &str) -> Result<&'static str, PgRwError> {
    match target_type {
        "fan_post" => Ok(ADMIN_SET_FAN_POST_VISIBILITY_SQL),
        "review" => Ok(ADMIN_SET_REVIEW_VISIBILITY_SQL),
        "creator_work_comment" => Ok(ADMIN_SET_WORK_COMMENT_VISIBILITY_SQL),
        "feedback_post" => Ok(ADMIN_SET_FEEDBACK_POST_VISIBILITY_SQL),
        "creator_work" => Ok(ADMIN_SET_CREATOR_WORK_VISIBILITY_SQL),
        _ => Err(PgRwError::BadRequest("지원하지 않는 콘텐츠 타입이에요.".into())),
    }
}

pub fn admin_list_posts(
    pool: &PgRwPool,
    scope: Option<&str>,
    q: Option<&str>,
    visibility: Option<&str>,
    limit: Option<usize>,
) -> Result<Value, PgRwError> {
    let lim = clamp_admin_limit(limit);
    let scope_filter = scope.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    let scope_meta = scope_filter.clone().unwrap_or_else(|| "all".to_string());
    let vis = normalize_visibility(visibility).to_string();
    let search = normalize_like_query(q);
    let generated_at = format_iso8601_utc(unix_timestamp_ms());

    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(ADMIN_LIST_POSTS_SQL, &[&scope_filter, &vis, &search, &lim])
                .await
                .map_err(|e| map_pg_unavailable("community.admin.list_posts", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                items.push(json!({
                    "id": col::<String>(&row, 0, "adm.p.id")?,
                    "scope": col::<String>(&row, 1, "adm.p.sc")?,
                    "targetId": col::<String>(&row, 2, "adm.p.ti")?,
                    "targetLabel": col::<String>(&row, 3, "adm.p.tl")?,
                    "kind": col::<String>(&row, 4, "adm.p.kd")?,
                    "title": col::<String>(&row, 5, "adm.p.tt")?,
                    "excerpt": col::<String>(&row, 6, "adm.p.ex")?,
                    "imageCount": col::<i32>(&row, 7, "adm.p.ic")?,
                    "hidden": col::<bool>(&row, 8, "adm.p.hd")?,
                    "createdAt": col::<Option<String>>(&row, 9, "adm.p.ca")?,
                    "author": {
                        "id": col::<String>(&row, 10, "adm.p.ai")?,
                        "name": col::<Option<String>>(&row, 11, "adm.p.an")?,
                        "email": col::<Option<String>>(&row, 12, "adm.p.ae")?,
                    },
                    "replyCount": col::<i64>(&row, 13, "adm.p.rc")?,
                }));
            }
            Ok(json!({
                "items": items,
                "meta": { "limit": lim, "visibility": vis, "scope": scope_meta, "generatedAt": generated_at },
            }))
        })
    })
}

pub fn admin_delete_post(pool: &PgRwPool, post_id: &str) -> Result<Value, PgRwError> {
    let pid = post_id.trim().to_string();
    if pid.is_empty() {
        return Err(PgRwError::BadRequest("postId가 필요해요.".into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if tx.query_opt(ADMIN_LOCK_POST_FOR_DELETE_SQL, &[&pid]).await
                .map_err(|e| map_pg_unavailable("community.admin.delete_post.lock", e))?.is_none()
            {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            tx.execute(ADMIN_DETACH_POST_ATTACHMENTS_SQL, &[&pid]).await
                .map_err(|e| map_pg_unavailable("community.admin.delete_post.detach", e))?;
            if tx.query_opt(ADMIN_DELETE_POST_SQL, &[&pid]).await
                .map_err(|e| map_pg_unavailable("community.admin.delete_post.del", e))?.is_none()
            {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            Ok(json!({ "ok": true, "id": pid }))
        })
    })
}

pub fn admin_clear_post_attachments(pool: &PgRwPool, post_id: &str) -> Result<Value, PgRwError> {
    let pid = post_id.trim().to_string();
    if pid.is_empty() {
        return Err(PgRwError::BadRequest("postId가 필요해요.".into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if tx.query_opt(ADMIN_CLEAR_POST_IMAGES_SQL, &[&pid]).await
                .map_err(|e| map_pg_unavailable("community.admin.clear_attachments.img", e))?.is_none()
            {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            tx.execute(ADMIN_DETACH_POST_ATTACHMENTS_SQL, &[&pid]).await
                .map_err(|e| map_pg_unavailable("community.admin.clear_attachments.detach", e))?;
            Ok(json!({ "ok": true, "id": pid, "imageCount": 0 }))
        })
    })
}

pub fn admin_list_reports(pool: &PgRwPool, status: Option<&str>, limit: Option<usize>) -> Result<Value, PgRwError> {
    let lim = clamp_admin_limit(limit);
    let status_filter = normalize_report_status(status).to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(ADMIN_LIST_REPORTS_SQL, &[&status_filter, &lim]).await
                .map_err(|e| map_pg_unavailable("community.admin.list_reports", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                let post_id: String = col(&row, 0, "adm.r.pid")?;
                let reporter_id: String = col(&row, 1, "adm.r.uid")?;
                let post_title: Option<String> = col(&row, 4, "adm.r.pt")?;
                let post_label: Option<String> = col(&row, 5, "adm.r.pl")?;
                let parts: Vec<&str> = [post_title.as_deref(), post_label.as_deref()]
                    .into_iter().flatten().filter(|s| !s.is_empty()).collect();
                let details = (!parts.is_empty()).then(|| parts.join(" · "));
                items.push(json!({
                    "id": format!("fanpost:{post_id}:{reporter_id}"),
                    "reporterId": reporter_id,
                    "reporterName": col::<Option<String>>(&row, 2, "adm.r.rn")?,
                    "reporterEmail": col::<Option<String>>(&row, 3, "adm.r.re")?,
                    "targetType": "fan_post",
                    "targetId": post_id,
                    "reason": col::<String>(&row, 6, "adm.r.rs")?,
                    "details": details,
                    "status": col::<String>(&row, 7, "adm.r.st")?,
                    "resolutionNote": col::<String>(&row, 8, "adm.r.nt")?,
                    "createdAt": col::<Option<String>>(&row, 9, "adm.r.ca")?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn admin_resolve_report(
    pool: &PgRwPool,
    actor_id: &str,
    report_id: &str,
    action: &str,
    note: Option<&str>,
) -> Result<Value, PgRwError> {
    let actor = actor_id.trim().to_string();
    if actor.is_empty() {
        return Err(PgRwError::Unauthorized("로그인이 필요해요.".into()));
    }
    let next_status = match action {
        "resolve" => "resolved",
        "dismiss" => "dismissed",
        _ => return Err(PgRwError::BadRequest("신고 처리 동작은 resolve 또는 dismiss여야 해요.".into())),
    }.to_string();
    let (post_id, reporter_id) = parse_fanpost_report_id(report_id)?;
    let normalized_note: String = note.unwrap_or("").trim().chars().take(MAX_RESOLUTION_NOTE_CHARS).collect();
    let report_id_owned = report_id.to_string();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let updated = tx.query_opt(
                ADMIN_RESOLVE_REPORT_SQL,
                &[&next_status, &actor, &normalized_note, &post_id, &reporter_id],
            ).await.map_err(|e| map_pg_unavailable("community.admin.resolve_report", e))?;
            if updated.is_none() {
                let exists = tx.query_opt(ADMIN_CHECK_REPORT_EXISTS_SQL, &[&post_id, &reporter_id]).await
                    .map_err(|e| map_pg_unavailable("community.admin.resolve_report.check", e))?.is_some();
                if !exists {
                    return Err(PgRwError::BadRequest("게시글 신고를 찾을 수 없어요.".into()));
                }
                return Err(PgRwError::Conflict {
                    code: Some("report_already_processed".into()),
                    message: "신고가 이미 처리되었습니다. 최신 목록을 확인해 주세요.".into(),
                    details: None,
                });
            }
            Ok(json!({ "ok": true, "reportId": report_id_owned, "status": next_status }))
        })
    })
}

pub fn admin_list_moderation_comments(pool: &PgRwPool, q: Option<&str>, limit: Option<usize>) -> Result<Value, PgRwError> {
    let (lim, search) = (clamp_admin_limit(limit), normalize_like_query(q));
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(ADMIN_LIST_MODERATION_COMMENTS_SQL, &[&search, &lim]).await
                .map_err(|e| map_pg_unavailable("community.admin.list_comments", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                items.push(json!({
                    "id": col::<String>(&row, 0, "adm.c.id")?,
                    "postId": col::<String>(&row, 1, "adm.c.pid")?,
                    "userId": col::<String>(&row, 2, "adm.c.uid")?,
                    "text": col::<String>(&row, 3, "adm.c.txt")?,
                    "createdAt": col::<Option<String>>(&row, 4, "adm.c.ca")?,
                    "authorName": col::<Option<String>>(&row, 5, "adm.c.an")?,
                    "authorEmail": col::<Option<String>>(&row, 6, "adm.c.ae")?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn admin_list_moderation_reviews(pool: &PgRwPool, q: Option<&str>, limit: Option<usize>) -> Result<Value, PgRwError> {
    let (lim, search) = (clamp_admin_limit(limit), normalize_like_query(q));
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(ADMIN_LIST_MODERATION_REVIEWS_SQL, &[&search, &lim]).await
                .map_err(|e| map_pg_unavailable("community.admin.list_reviews", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                items.push(json!({
                    "id": col::<String>(&row, 0, "adm.rv.id")?,
                    "titleId": col::<String>(&row, 1, "adm.rv.ti")?,
                    "userId": col::<String>(&row, 2, "adm.rv.ui")?,
                    "text": col::<String>(&row, 3, "adm.rv.tx")?,
                    "hidden": col::<bool>(&row, 4, "adm.rv.hd")?,
                    "createdAt": col::<Option<String>>(&row, 5, "adm.rv.ca")?,
                    "authorName": col::<Option<String>>(&row, 6, "adm.rv.an")?,
                    "authorEmail": col::<Option<String>>(&row, 7, "adm.rv.ae")?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn admin_set_content_visibility(
    pool: &PgRwPool,
    target_type: &str,
    target_id: &str,
    hidden: bool,
) -> Result<Value, PgRwError> {
    let sql = visibility_update_sql(target_type)?;
    let tid = target_id.trim().to_string();
    if tid.is_empty() {
        return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
    }
    let is_work = target_type == "creator_work";
    let tid_inv = tid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if tx.query_opt(sql, &[&hidden, &tid]).await
                .map_err(|e| map_pg_unavailable("community.admin.set_visibility", e))?.is_none()
            {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            Ok(json!({ "ok": true, "id": tid, "hidden": hidden }))
        })
    });
    if is_work && res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&tid_inv);
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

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
    fn admin_bridge_sql_distinguishes_naive_utc_from_timestamptz_and_avoids_ddl() {
        for (sql, count) in [
            (ADMIN_LIST_POSTS_SQL, 4),
            (ADMIN_LOCK_POST_FOR_DELETE_SQL, 1),
            (ADMIN_DETACH_POST_ATTACHMENTS_SQL, 1),
            (ADMIN_DELETE_POST_SQL, 1),
            (ADMIN_CLEAR_POST_IMAGES_SQL, 1),
            (ADMIN_LIST_REPORTS_SQL, 2),
            (ADMIN_RESOLVE_REPORT_SQL, 5),
            (ADMIN_CHECK_REPORT_EXISTS_SQL, 2),
            (ADMIN_LIST_MODERATION_COMMENTS_SQL, 2),
            (ADMIN_LIST_MODERATION_REVIEWS_SQL, 2),
            (ADMIN_SET_FAN_POST_VISIBILITY_SQL, 2),
            (ADMIN_SET_REVIEW_VISIBILITY_SQL, 2),
            (ADMIN_SET_WORK_COMMENT_VISIBILITY_SQL, 2),
            (ADMIN_SET_FEEDBACK_POST_VISIBILITY_SQL, 2),
            (ADMIN_SET_CREATOR_WORK_VISIBILITY_SQL, 2),
        ] {
            assert_no_ddl_and_sequential_params(sql, count);
            assert!(!sql.contains("::timestamptz"), "no timestamptz cast: {sql}");
        }
        for ro in [
            ADMIN_LIST_POSTS_SQL,
            ADMIN_LIST_REPORTS_SQL,
            ADMIN_CHECK_REPORT_EXISTS_SQL,
            ADMIN_LIST_MODERATION_COMMENTS_SQL,
            ADMIN_LIST_MODERATION_REVIEWS_SQL,
        ] {
            assert!(!ro.contains("FOR UPDATE") && !ro.contains("FOR SHARE"), "lock-free RO required: {ro}");
            assert!(!ro.contains(r#"("createdAt" AT TIME ZONE"#), "naive UTC read must not shift: {ro}");
        }
        assert!(ADMIN_RESOLVE_REPORT_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(ADMIN_SET_WORK_COMMENT_VISIBILITY_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(ADMIN_DETACH_POST_ATTACHMENTS_SQL.contains("interval '60 seconds'"));
        assert!(!ADMIN_DETACH_POST_ATTACHMENTS_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(ADMIN_DETACH_POST_ATTACHMENTS_SQL.contains(r#""postId" = NULL"#));
        assert!(!ADMIN_DETACH_POST_ATTACHMENTS_SQL.contains(r#""postKey" = NULL"#));
        assert!(ADMIN_LIST_POSTS_SQL.contains("jsonb_array_length"));
        for secret in ["objectPath", "providerId", "bucket", "leaseToken"] {
            assert!(!ADMIN_LIST_POSTS_SQL.contains(secret));
        }
    }

    #[test]
    fn admin_bridge_helpers_escape_like_parse_report_ids_and_validate_types() {
        assert_eq!(escape_like_pattern(r"a%b_c\d"), r"%a\%b\_c\\d%");
        assert_eq!(normalize_like_query(Some("   ")), None);
        assert_eq!(normalize_like_query(Some(" Ab_C ")), Some(r"%ab\_c%".into()));
        assert_eq!(clamp_admin_limit(None), 50);
        assert_eq!(clamp_admin_limit(Some(0)), 1);
        assert_eq!(clamp_admin_limit(Some(999)), 200);
        assert_eq!(normalize_visibility(Some("hidden")), "hidden");
        assert_eq!(normalize_visibility(Some("other")), "all");
        assert_eq!(normalize_report_status(Some("dismissed")), "dismissed");
        assert_eq!(normalize_report_status(None), "pending");
        assert_eq!(parse_fanpost_report_id("fanpost:post-1:user-9").unwrap(), ("post-1".into(), "user-9".into()));
        assert_eq!(parse_fanpost_report_id("fanpost:p:1:user-9").unwrap(), ("p:1".into(), "user-9".into()));
        assert!(parse_fanpost_report_id("fanpost::user-9").is_err() && parse_fanpost_report_id("invalid").is_err());
        for t in ["fan_post", "review", "creator_work_comment", "feedback_post", "creator_work"] {
            assert!(visibility_update_sql(t).is_ok());
        }
        assert!(visibility_update_sql("unknown_table").is_err());
    }
}
