#![forbid(unsafe_code)]
//! 관리자 콘텐츠 가시성·커뮤니티 게시글·댓글/리뷰/금칙어·통합 신고 큐 PG17 R/W 저장소 (12개 라우트).
//!
//! 시간 컬럼 계약:
//! - `0043` (`admin_audit_logs`, `admin_banned_words`, `admin_content_reports`),
//!   `fan_post`, `fan_post_reply`, `fan_post_report`, `review`, `creator_work_comment`,
//!   `feedback_post`, `creator_work`: naive UTC `timestamp without time zone`.
//!   쓰기는 `timezone('UTC', now())`, 읽기는 `AT TIME ZONE` 없는 `to_char(col, ...)`를 사용한다.
//! - `0059` (`member_message_report`) 및 `0164` (`community_post_attachment`):
//!   `timestamptz` / `timestamptz(3)`. 쓰기는 `now()`, 읽기는 `to_char((col AT TIME ZONE 'UTC'), ...)`.
//! - 런타임 DDL 금지. 조회 6개는 `with_query_client` 비잠금 SQL, 변경 6개는 `with_rw_tx`.
//! - DB 오류 원문(SQLSTATE·DSN·SQL 값)은 반환하지 않고 고정 문구만 `redact_pg_error_text`로 정제한다.

use serde_json::{json, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const DEFAULT_LIMIT: i64 = 50;
const MAX_LIMIT: i64 = 200;
const MAX_CATEGORY_CHARS: usize = 40;
const MAX_RESOLUTION_NOTE_CHARS: usize = 500;
const MAX_ACTOR_UTF16_LEN: usize = 256;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const STAFF_ONLY_MSG: &str = "관리자 전용 페이지예요.";
const TARGET_MISSING_MSG: &str = "대상 게시물을 찾을 수 없어요.";
const INVALID_REPORT_ID_MSG: &str = "신고 식별자가 올바르지 않아요.";
const REPORT_PROCESSED_MSG: &str = "신고가 이미 처리되었습니다. 최신 목록을 확인해 주세요.";

// ── 인증·감사 (`admin_audit_logs` = `0043` naive UTC) ─────────────────────────
const REQUIRE_STAFF_CLIENT_SQL: &str = r#"SELECT LOWER("role")::text, "email"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1"#;
const REQUIRE_STAFF_FOR_SHARE_SQL: &str = r#"SELECT LOWER("role")::text, "email"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1 FOR SHARE"#;
const INSERT_AUDIT_LOG_SQL: &str = r#"INSERT INTO public.admin_audit_logs (id, "adminId", "adminEmail", action, "targetType", "targetId", details, "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text::jsonb, timezone('UTC', now()))"#;

// ── 1. 콘텐츠 가시성 (naive UTC) ──────────────────────────────────────────────
const SET_REVIEW_VISIBILITY_SQL: &str = r#"UPDATE public."review" SET "hidden" = $1::bool WHERE "id" = $2::text RETURNING "id"::text"#;
const SET_FAN_POST_VISIBILITY_SQL: &str = r#"UPDATE public."fan_post" SET "hidden" = $1::bool WHERE "id" = $2::text RETURNING "id"::text"#;
const SET_FEEDBACK_POST_VISIBILITY_SQL: &str = r#"UPDATE public."feedback_post" SET "hidden" = $1::bool WHERE "id" = $2::text RETURNING "id"::text"#;
const SET_CREATOR_WORK_VISIBILITY_SQL: &str = r#"UPDATE public."creator_work" SET "hidden" = $1::bool WHERE "id" = $2::text RETURNING "id"::text"#;
const SET_WORK_COMMENT_VISIBILITY_SQL: &str = r#"UPDATE public."creator_work_comment" SET "hidden" = $1::bool, "updatedAt" = timezone('UTC', now()) WHERE "id" = $2::text RETURNING "id"::text"#;

// ── 2. 커뮤니티 게시글 (`fan_post` naive UTC, `community_post_attachment` timestamptz(3)) ──
const LIST_COMMUNITY_POSTS_SQL: &str = r#"SELECT p."id"::text, p."scope"::text, p."targetId"::text, p."targetLabel"::text, p."kind"::text, p."title"::text, left(p."text", 160)::text, COALESCE(CASE WHEN jsonb_typeof(p."images") = 'array' THEN jsonb_array_length(p."images") ELSE 0 END, 0)::int4, p."hidden"::bool, CASE WHEN p."createdAt" IS NULL THEN NULL ELSE to_char(p."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, u."id"::text, u."name"::text, u."email"::text, (SELECT count(*)::int8 FROM public."fan_post_reply" AS r WHERE r."postId" = p."id")::int8 FROM public."fan_post" AS p INNER JOIN public."user" AS u ON u."id" = p."userId" WHERE ($1::text IS NULL OR p."scope" = $1::text) AND ($2::text = 'all' OR ($2::text = 'hidden' AND p."hidden" = true) OR ($2::text = 'visible' AND p."hidden" = false)) AND ($3::text IS NULL OR lower(p."title") LIKE $3::text ESCAPE '\' OR lower(p."text") LIKE $3::text ESCAPE '\' OR lower(p."targetLabel") LIKE $3::text ESCAPE '\' OR lower(COALESCE(u."name", '')) LIKE $3::text ESCAPE '\') ORDER BY p."createdAt" DESC NULLS LAST, p."id" DESC LIMIT $4::int8"#;
const LOCK_POST_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text FROM public."fan_post" WHERE "id" = $1::text FOR UPDATE"#;
const DETACH_POST_ATTACHMENTS_SQL: &str = r#"UPDATE public.community_post_attachment SET "postId" = NULL, "state" = 'deleting', "leaseToken" = NULL, "cleanupAt" = GREATEST(COALESCE("leaseExpiresAt", now()), now()) + interval '60 seconds', "updatedAt" = now() WHERE "postId" = $1::text"#;
const DELETE_COMMUNITY_POST_SQL: &str = r#"DELETE FROM public."fan_post" WHERE "id" = $1::text RETURNING "id"::text"#;
const CLEAR_COMMUNITY_POST_IMAGES_SQL: &str = r#"UPDATE public."fan_post" SET "images" = '[]'::jsonb WHERE "id" = $1::text RETURNING "id"::text"#;

// ── 3. 모더레이션 댓글·리뷰·금칙어 (naive UTC) ─────────────────────────────────
const LIST_MODERATION_COMMENTS_SQL: &str = r#"SELECT r."id"::text, r."postId"::text, r."userId"::text, r."text"::text, CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, u."name"::text, u."email"::text FROM public."fan_post_reply" AS r LEFT JOIN public."user" AS u ON u."id" = r."userId" WHERE ($1::text IS NULL OR lower(r."text") LIKE $1::text ESCAPE '\') ORDER BY r."createdAt" DESC NULLS LAST, r."id" DESC LIMIT $2::int8"#;
const LIST_MODERATION_REVIEWS_SQL: &str = r#"SELECT r."id"::text, r."titleId"::text, r."userId"::text, r."text"::text, r."hidden"::bool, CASE WHEN r."createdAt" IS NULL THEN NULL ELSE to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, u."name"::text, u."email"::text FROM public."review" AS r LEFT JOIN public."user" AS u ON u."id" = r."userId" WHERE ($1::text IS NULL OR lower(r."text") LIKE $1::text ESCAPE '\') ORDER BY r."createdAt" DESC NULLS LAST, r."id" DESC LIMIT $2::int8"#;
const LIST_BANNED_WORDS_SQL: &str = r#"SELECT id::text, word::text, category::text, "createdBy"::text, to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_banned_words ORDER BY "createdAt" DESC, id DESC"#;
const INSERT_BANNED_WORD_SQL: &str = r#"INSERT INTO public.admin_banned_words (id, word, category, "createdBy", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, timezone('UTC', now())) ON CONFLICT (word) DO NOTHING RETURNING id::text, category::text"#;
const SELECT_BANNED_WORD_BY_WORD_SQL: &str = r#"SELECT id::text, category::text FROM public.admin_banned_words WHERE word = $1::text LIMIT 1"#;
const DELETE_BANNED_WORD_SQL: &str = r#"DELETE FROM public.admin_banned_words WHERE id = $1::text"#;

// ── 4. 통합 신고 큐 (`0043`·`0105` naive UTC / `0059` timestamptz) ─────────────
const REPORT_TABLES_READY_SQL: &str = r#"SELECT to_regclass('public.admin_content_reports') IS NOT NULL, to_regclass('public.member_message_report') IS NOT NULL, to_regclass('public.fan_post_report') IS NOT NULL"#;
const LIST_CONTENT_REPORTS_LEGACY_SQL: &str = r#"SELECT r.id::text, r."reporterId"::text, u."name"::text, u."email"::text, r."targetType"::text, r."targetId"::text, r.reason::text, r.status::text, COALESCE(r."resolutionNote", '')::text, to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_content_reports AS r LEFT JOIN public."user" AS u ON u."id" = r."reporterId" WHERE ($1::text = 'all' OR r.status = $1::text) ORDER BY r."createdAt" DESC, r.id DESC LIMIT $2::int8"#;
const LIST_CONTENT_REPORTS_MESSAGE_SQL: &str = r#"SELECT r.id::text, r."reporterId"::text, reporter."name"::text, reporter."email"::text, r."messageId"::text, r.reason::text, COALESCE(r.details, '')::text, r.status::text, COALESCE(r."resolutionNote", '')::text, COALESCE(r."evidenceSnapshot"::text, '{}'), to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."member_message_report" AS r LEFT JOIN public."user" AS reporter ON reporter."id" = r."reporterId" WHERE ($1::text = 'all' OR ($1::text = 'pending' AND r.status IN ('open', 'reviewing')) OR r.status = $1::text) ORDER BY r."createdAt" DESC, r.id DESC LIMIT $2::int8"#;
const LIST_CONTENT_REPORTS_FANPOST_SQL: &str = r#"SELECT r."postId"::text, r."userId"::text, reporter."name"::text, reporter."email"::text, p."title"::text, p."targetLabel"::text, r.reason::text, r.status::text, COALESCE(r."resolutionNote", '')::text, to_char(r."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."fan_post_report" AS r LEFT JOIN public."user" AS reporter ON reporter."id" = r."userId" LEFT JOIN public."fan_post" AS p ON p."id" = r."postId" WHERE ($1::text = 'all' OR r.status = $1::text) ORDER BY r."createdAt" DESC, r."postId" DESC, r."userId" DESC LIMIT $2::int8"#;
const RESOLVE_FANPOST_REPORT_SQL: &str = r#"UPDATE public."fan_post_report" SET status = $1::text, "resolvedBy" = $2::text, "resolvedAt" = timezone('UTC', now()), "resolutionNote" = $3::text WHERE "postId" = $4::text AND "userId" = $5::text AND status = 'pending' RETURNING "postId"::text"#;
const CHECK_FANPOST_REPORT_SQL: &str = r#"SELECT 1 FROM public."fan_post_report" WHERE "postId" = $1::text AND "userId" = $2::text LIMIT 1"#;
const RESOLVE_MESSAGE_REPORT_SQL: &str = r#"UPDATE public."member_message_report" SET status = $1::text, "reviewedBy" = $2::text, "reviewedAt" = now(), "resolutionNote" = $3::text WHERE id = $4::text AND status IN ('open', 'reviewing') RETURNING id::text"#;
const CHECK_MESSAGE_REPORT_SQL: &str = r#"SELECT 1 FROM public."member_message_report" WHERE id = $1::text LIMIT 1"#;
const RESOLVE_LEGACY_REPORT_SQL: &str = r#"UPDATE public.admin_content_reports SET status = $1::text, "resolvedBy" = $2::text, "resolvedAt" = timezone('UTC', now()), "resolutionNote" = $3::text WHERE id = $4::text AND status = 'pending' RETURNING id::text"#;
const CHECK_LEGACY_REPORT_SQL: &str = r#"SELECT 1 FROM public.admin_content_reports WHERE id = $1::text LIMIT 1"#;

#[derive(Debug, Clone, Default)]
pub struct CommunityPostsQuery {
    pub scope: Option<String>,
    pub q: Option<String>,
    pub visibility: Option<String>,
    pub limit: Option<usize>,
}

struct StaffActor {
    id: String,
    email: Option<String>,
}

fn format_unavailable(context: &str, is_db_error: bool) -> PgRwError {
    let reason = if is_db_error { "database error" } else { "database unavailable" };
    PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: {reason}"), ""))
}

fn map_pg_err(context: &str, err: PgError) -> PgRwError {
    format_unavailable(context, err.as_db_error().is_some())
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_err(ctx, e))
}

fn validate_actor_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.encode_utf16().count() > MAX_ACTOR_UTF16_LEN || trimmed.contains('\0') {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(trimmed.to_string())
}

async fn require_staff(client: &PgRwClient<'_>, actor_id: &str, lock_for_share: bool) -> Result<StaffActor, PgRwError> {
    let sql = if lock_for_share { REQUIRE_STAFF_FOR_SHARE_SQL } else { REQUIRE_STAFF_CLIENT_SQL };
    let Some(row) = client.query_opt(sql, &[&actor_id]).await.map_err(|e| map_pg_err("admin.moderation.auth", e))? else {
        return Err(PgRwError::Forbidden(STAFF_ONLY_MSG.into()));
    };
    let role: String = col(&row, 0, "admin.moderation.auth.role")?;
    if !matches!(role.as_str(), "admin" | "operator") {
        return Err(PgRwError::Forbidden(STAFF_ONLY_MSG.into()));
    }
    let email: Option<String> = col(&row, 1, "admin.moderation.auth.email")?;
    Ok(StaffActor { id: actor_id.to_string(), email })
}

async fn insert_audit(
    client: &PgRwClient<'_>,
    actor: &StaffActor,
    action: &str,
    target_type: &str,
    target_id: Option<&str>,
    details: &Value,
) -> Result<(), PgRwError> {
    let audit_id = random_uuid_v4();
    let details_json = serde_json::to_string(details).unwrap_or_else(|_| "{}".to_string());
    client
        .execute(INSERT_AUDIT_LOG_SQL, &[&audit_id, &actor.id, &actor.email, &action, &target_type, &target_id, &details_json])
        .await
        .map_err(|e| map_pg_err("admin.moderation.audit", e))?;
    Ok(())
}

fn clamp_limit(limit: Option<usize>) -> i64 {
    limit.map_or(DEFAULT_LIMIT, |n| i64::try_from(n).unwrap_or(MAX_LIMIT).clamp(1, MAX_LIMIT))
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

fn visibility_update_sql(content_type: &str) -> Result<&'static str, PgRwError> {
    match content_type {
        "review" => Ok(SET_REVIEW_VISIBILITY_SQL),
        "fan_post" => Ok(SET_FAN_POST_VISIBILITY_SQL),
        "feedback_post" => Ok(SET_FEEDBACK_POST_VISIBILITY_SQL),
        "creator_work" => Ok(SET_CREATOR_WORK_VISIBILITY_SQL),
        "creator_work_comment" => Ok(SET_WORK_COMMENT_VISIBILITY_SQL),
        _ => Err(PgRwError::BadRequest("지원하지 않는 콘텐츠 타입이에요.".into())),
    }
}

fn parse_fanpost_report_key(rest: &str) -> Result<(String, String), PgRwError> {
    let Some((post_id, reporter_id)) = rest.rsplit_once(':') else {
        return Err(PgRwError::BadRequest(INVALID_REPORT_ID_MSG.into()));
    };
    if post_id.is_empty() || reporter_id.is_empty() {
        return Err(PgRwError::BadRequest(INVALID_REPORT_ID_MSG.into()));
    }
    Ok((post_id.to_string(), reporter_id.to_string()))
}

fn report_already_processed() -> PgRwError {
    PgRwError::Conflict { code: Some("report_already_processed".into()), message: REPORT_PROCESSED_MSG.into(), details: None }
}

/// 1. `POST /api/admin/content/:type/:id/visibility`
pub fn set_content_visibility(
    pool: &PgRwPool,
    actor_id: &str,
    content_type: &str,
    content_id: &str,
    hidden: bool,
) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let update_sql = visibility_update_sql(content_type)?;
    let cid = content_id.trim().to_string();
    if cid.is_empty() {
        return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
    }
    let ctype = content_type.to_string();
    let is_work = content_type == "creator_work";
    let cid_inv = cid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_staff(&client, &actor_uid, true).await?;
            if client.query_opt(update_sql, &[&hidden, &cid]).await.map_err(|e| map_pg_err("admin.content.visibility", e))?.is_none() {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            insert_audit(&client, &actor, "CONTENT_VISIBILITY_CHANGE", &ctype, Some(&cid), &json!({ "hidden": hidden })).await?;
            Ok(json!({ "ok": true, "id": cid, "hidden": hidden }))
        })
    });
    if is_work && res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&cid_inv);
    }
    res
}

/// 2. `GET /api/admin/community/posts` (비잠금 RO 조회)
pub fn list_community_posts(pool: &PgRwPool, actor_id: &str, query: &CommunityPostsQuery) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let lim = clamp_limit(query.limit);
    let scope_filter = query.scope.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all").map(str::to_string);
    let scope_meta = scope_filter.clone().unwrap_or_else(|| "all".to_string());
    let vis = normalize_visibility(query.visibility.as_deref()).to_string();
    let search = normalize_like_query(query.q.as_deref());
    let generated_at = format_iso8601_utc(unix_timestamp_ms());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff(&client, &actor_uid, false).await?;
            let rows = client
                .query(LIST_COMMUNITY_POSTS_SQL, &[&scope_filter, &vis, &search, &lim])
                .await
                .map_err(|e| map_pg_err("admin.community.list_posts", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(json!({
                    "id": col::<String>(row, 0, "adm.p.id")?,
                    "scope": col::<String>(row, 1, "adm.p.sc")?,
                    "targetId": col::<String>(row, 2, "adm.p.ti")?,
                    "targetLabel": col::<String>(row, 3, "adm.p.tl")?,
                    "kind": col::<String>(row, 4, "adm.p.kd")?,
                    "title": col::<String>(row, 5, "adm.p.tt")?,
                    "excerpt": col::<String>(row, 6, "adm.p.ex")?,
                    "imageCount": col::<i32>(row, 7, "adm.p.ic")?,
                    "hidden": col::<bool>(row, 8, "adm.p.hd")?,
                    "createdAt": col::<Option<String>>(row, 9, "adm.p.ca")?,
                    "author": { "id": col::<String>(row, 10, "adm.p.ai")?, "name": col::<Option<String>>(row, 11, "adm.p.an")?, "email": col::<Option<String>>(row, 12, "adm.p.ae")? },
                    "replyCount": col::<i64>(row, 13, "adm.p.rc")?,
                }));
            }
            Ok(json!({ "items": items, "meta": { "limit": lim, "visibility": vis, "scope": scope_meta, "generatedAt": generated_at } }))
        })
    })
}

/// 3. `DELETE /api/admin/community/posts/:id` (첨부파일 분리 후 글 삭제)
pub fn delete_community_post(pool: &PgRwPool, actor_id: &str, post_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let pid = post_id.trim().to_string();
    if pid.is_empty() {
        return Err(PgRwError::BadRequest("postId가 필요해요.".into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_staff(&client, &actor_uid, true).await?;
            if client.query_opt(LOCK_POST_FOR_UPDATE_SQL, &[&pid]).await.map_err(|e| map_pg_err("admin.community.delete.lock", e))?.is_none() {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            client.execute(DETACH_POST_ATTACHMENTS_SQL, &[&pid]).await.map_err(|e| map_pg_err("admin.community.delete.detach", e))?;
            if client.query_opt(DELETE_COMMUNITY_POST_SQL, &[&pid]).await.map_err(|e| map_pg_err("admin.community.delete.del", e))?.is_none() {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            insert_audit(&client, &actor, "COMMUNITY_POST_DELETE", "fan_post", Some(&pid), &crate::http_types::json_empty_object()).await?;
            Ok(json!({ "ok": true, "id": pid }))
        })
    })
}

/// 4. `POST /api/admin/community/posts/:id/attachments/clear`
pub fn clear_community_post_attachments(pool: &PgRwPool, actor_id: &str, post_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let pid = post_id.trim().to_string();
    if pid.is_empty() {
        return Err(PgRwError::BadRequest("postId가 필요해요.".into()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_staff(&client, &actor_uid, true).await?;
            if client.query_opt(LOCK_POST_FOR_UPDATE_SQL, &[&pid]).await.map_err(|e| map_pg_err("admin.community.clear.lock", e))?.is_none() {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            client.execute(DETACH_POST_ATTACHMENTS_SQL, &[&pid]).await.map_err(|e| map_pg_err("admin.community.clear.detach", e))?;
            if client.query_opt(CLEAR_COMMUNITY_POST_IMAGES_SQL, &[&pid]).await.map_err(|e| map_pg_err("admin.community.clear.images", e))?.is_none() {
                return Err(PgRwError::BadRequest(TARGET_MISSING_MSG.into()));
            }
            insert_audit(&client, &actor, "COMMUNITY_POST_ATTACHMENTS_CLEAR", "fan_post", Some(&pid), &crate::http_types::json_empty_object()).await?;
            Ok(json!({ "ok": true, "id": pid, "imageCount": 0 }))
        })
    })
}

/// 5. `GET /api/admin/moderation/comments` (비잠금 RO 조회)
pub fn list_moderation_comments(pool: &PgRwPool, actor_id: &str, q: Option<&str>, limit: Option<usize>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let lim = clamp_limit(limit);
    let search = normalize_like_query(q);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff(&client, &actor_uid, false).await?;
            let rows = client.query(LIST_MODERATION_COMMENTS_SQL, &[&search, &lim]).await.map_err(|e| map_pg_err("admin.moderation.comments", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(json!({
                    "id": col::<String>(row, 0, "adm.c.id")?,
                    "postId": col::<String>(row, 1, "adm.c.pi")?,
                    "userId": col::<String>(row, 2, "adm.c.ui")?,
                    "text": col::<String>(row, 3, "adm.c.tx")?,
                    "createdAt": col::<Option<String>>(row, 4, "adm.c.ca")?,
                    "authorName": col::<Option<String>>(row, 5, "adm.c.an")?,
                    "authorEmail": col::<Option<String>>(row, 6, "adm.c.ae")?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 6. `GET /api/admin/moderation/reviews` (비잠금 RO 조회)
pub fn list_moderation_reviews(pool: &PgRwPool, actor_id: &str, q: Option<&str>, limit: Option<usize>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let lim = clamp_limit(limit);
    let search = normalize_like_query(q);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff(&client, &actor_uid, false).await?;
            let rows = client.query(LIST_MODERATION_REVIEWS_SQL, &[&search, &lim]).await.map_err(|e| map_pg_err("admin.moderation.reviews", e))?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(json!({
                    "id": col::<String>(row, 0, "adm.rv.id")?,
                    "titleId": col::<String>(row, 1, "adm.rv.ti")?,
                    "userId": col::<String>(row, 2, "adm.rv.ui")?,
                    "text": col::<String>(row, 3, "adm.rv.tx")?,
                    "hidden": col::<bool>(row, 4, "adm.rv.hd")?,
                    "createdAt": col::<Option<String>>(row, 5, "adm.rv.ca")?,
                    "authorName": col::<Option<String>>(row, 6, "adm.rv.an")?,
                    "authorEmail": col::<Option<String>>(row, 7, "adm.rv.ae")?,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

async fn load_banned_words(client: &PgRwClient<'_>) -> Result<Vec<Value>, PgRwError> {
    let rows = client.query(LIST_BANNED_WORDS_SQL, &[]).await.map_err(|e| map_pg_err("admin.moderation.banned_words.list", e))?;
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows {
        items.push(json!({
            "id": col::<String>(row, 0, "adm.bw.id")?,
            "word": col::<String>(row, 1, "adm.bw.wd")?,
            "category": col::<String>(row, 2, "adm.bw.ct")?,
            "createdBy": col::<Option<String>>(row, 3, "adm.bw.cb")?,
            "createdAt": col::<String>(row, 4, "adm.bw.ca")?,
        }));
    }
    Ok(items)
}

/// 7. `GET /api/admin/moderation/banned-words` (비잠금 RO 조회)
pub fn get_banned_words(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff(&client, &actor_uid, false).await?;
            Ok(json!({ "items": load_banned_words(&client).await? }))
        })
    })
}

/// 8. `POST /api/admin/moderation/banned-words`
pub fn add_banned_word(pool: &PgRwPool, actor_id: &str, word: &str, category: Option<&str>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let trimmed = word.trim().to_string();
    if trimmed.is_empty() {
        return Err(PgRwError::BadRequest("금칙어를 입력해 주세요.".into()));
    }
    let safe_category: String = category
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map_or_else(|| "general".to_string(), |s| s.chars().take(MAX_CATEGORY_CHARS).collect());
    let new_id = random_uuid_v4();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_staff(&client, &actor_uid, true).await?;
            let saved = match client
                .query_opt(INSERT_BANNED_WORD_SQL, &[&new_id, &trimmed, &safe_category, &actor.id])
                .await
                .map_err(|e| map_pg_err("admin.moderation.banned_words.add", e))?
            {
                Some(row) => Some(row),
                None => client
                    .query_opt(SELECT_BANNED_WORD_BY_WORD_SQL, &[&trimmed])
                    .await
                    .map_err(|e| map_pg_err("admin.moderation.banned_words.find", e))?,
            };
            let Some(row) = saved else {
                return Err(PgRwError::BadRequest("저장된 금칙어를 확인할 수 없어요. 다시 시도해 주세요.".into()));
            };
            let (saved_id, saved_cat): (String, String) = (col(&row, 0, "adm.bw.sid")?, col(&row, 1, "adm.bw.sct")?);
            insert_audit(&client, &actor, "BANNED_WORD_ADD", "moderation", Some(&saved_id), &json!({ "word": trimmed, "category": saved_cat })).await?;
            Ok(json!({ "ok": true, "id": saved_id, "word": trimmed }))
        })
    })
}

/// 9. `DELETE /api/admin/moderation/banned-words/:id`
pub fn delete_banned_word(pool: &PgRwPool, actor_id: &str, word_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let wid = word_id.trim().to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_staff(&client, &actor_uid, true).await?;
            let affected = client.execute(DELETE_BANNED_WORD_SQL, &[&wid]).await.map_err(|e| map_pg_err("admin.moderation.banned_words.del", e))?;
            if affected == 0 {
                return Err(PgRwError::NotFound("금칙어를 찾을 수 없어요.".into()));
            }
            insert_audit(&client, &actor, "BANNED_WORD_DELETE", "moderation", Some(&wid), &crate::http_types::json_empty_object()).await?;
            Ok(json!({ "ok": true, "id": wid }))
        })
    })
}

/// 10. `POST /api/admin/moderation/banned-words/test` (비잠금 RO 조회)
pub fn test_banned_words(pool: &PgRwPool, actor_id: &str, text: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let sample = text.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff(&client, &actor_uid, false).await?;
            let matched: Vec<String> = load_banned_words(&client)
                .await?
                .into_iter()
                .filter_map(|item| item.get("word").and_then(Value::as_str).map(str::to_string))
                .filter(|w| !w.is_empty() && sample.contains(w.as_str()))
                .collect();
            Ok(json!({ "containsBannedWords": !matched.is_empty(), "matchedWords": matched }))
        })
    })
}

/// 11. `GET /api/admin/reports` (비잠금 RO 통합 조회: `admin_content_reports` + `member_message_report` + `fan_post_report`)
pub fn get_content_reports(pool: &PgRwPool, actor_id: &str, status: Option<&str>, limit: Option<usize>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let lim = clamp_limit(limit);
    let status_filter = normalize_report_status(status).to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _actor = require_staff(&client, &actor_uid, false).await?;
            let probe = client.query_opt(REPORT_TABLES_READY_SQL, &[]).await.map_err(|e| map_pg_err("admin.reports.probe", e))?;
            let (has_legacy, has_msg, has_fanpost) = match probe {
                Some(row) => (col::<bool>(&row, 0, "adm.rp.lg")?, col::<bool>(&row, 1, "adm.rp.ms")?, col::<bool>(&row, 2, "adm.rp.fp")?),
                None => (false, false, false),
            };
            let mut merged: Vec<(i64, String, Value)> = Vec::new();
            if has_legacy {
                for row in &client.query(LIST_CONTENT_REPORTS_LEGACY_SQL, &[&status_filter, &lim]).await.map_err(|e| map_pg_err("admin.reports.legacy", e))? {
                    let (id, created_at): (String, String) = (col(row, 0, "adm.rl.id")?, col(row, 9, "adm.rl.ca")?);
                    merged.push((parse_iso8601_ms(&created_at).unwrap_or(0), id.clone(), json!({
                        "id": id, "reporterId": col::<String>(row, 1, "adm.rl.ri")?,
                        "reporterName": col::<Option<String>>(row, 2, "adm.rl.rn")?, "reporterEmail": col::<Option<String>>(row, 3, "adm.rl.re")?,
                        "targetType": col::<String>(row, 4, "adm.rl.tt")?, "targetId": col::<String>(row, 5, "adm.rl.ti")?,
                        "reason": col::<String>(row, 6, "adm.rl.rs")?, "status": col::<String>(row, 7, "adm.rl.st")?,
                        "resolutionNote": col::<String>(row, 8, "adm.rl.nt")?, "createdAt": created_at,
                    })));
                }
            }
            if has_msg {
                for row in &client.query(LIST_CONTENT_REPORTS_MESSAGE_SQL, &[&status_filter, &lim]).await.map_err(|e| map_pg_err("admin.reports.message", e))? {
                    let id = format!("message:{}", col::<String>(row, 0, "adm.rm.id")?);
                    let raw_status: String = col(row, 7, "adm.rm.st")?;
                    let mapped_status = if matches!(raw_status.as_str(), "open" | "reviewing") { "pending" } else { raw_status.as_str() };
                    let evidence: Value = serde_json::from_str(&col::<String>(row, 9, "adm.rm.ev")?).unwrap_or_else(|_| crate::http_types::json_empty_object());
                    let created_at: String = col(row, 10, "adm.rm.ca")?;
                    merged.push((parse_iso8601_ms(&created_at).unwrap_or(0), id.clone(), json!({
                        "id": id, "reporterId": col::<String>(row, 1, "adm.rm.ri")?,
                        "reporterName": col::<Option<String>>(row, 2, "adm.rm.rn")?, "reporterEmail": col::<Option<String>>(row, 3, "adm.rm.re")?,
                        "targetType": "member_message", "targetId": col::<String>(row, 4, "adm.rm.mi")?,
                        "reason": col::<String>(row, 5, "adm.rm.rs")?, "details": col::<String>(row, 6, "adm.rm.dt")?,
                        "status": mapped_status, "resolutionNote": col::<String>(row, 8, "adm.rm.nt")?,
                        "evidenceSnapshot": evidence, "createdAt": created_at,
                    })));
                }
            }
            if has_fanpost {
                for row in &client.query(LIST_CONTENT_REPORTS_FANPOST_SQL, &[&status_filter, &lim]).await.map_err(|e| map_pg_err("admin.reports.fanpost", e))? {
                    let (post_id, reporter_id): (String, String) = (col(row, 0, "adm.rf.pi")?, col(row, 1, "adm.rf.ri")?);
                    let id = format!("fanpost:{post_id}:{reporter_id}");
                    let (pt, pl): (Option<String>, Option<String>) = (col(row, 4, "adm.rf.pt")?, col(row, 5, "adm.rf.pl")?);
                    let parts: Vec<&str> = [pt.as_deref(), pl.as_deref()].into_iter().flatten().filter(|s| !s.is_empty()).collect();
                    let details = (!parts.is_empty()).then(|| parts.join(" · "));
                    let created_at: String = col(row, 9, "adm.rf.ca")?;
                    merged.push((parse_iso8601_ms(&created_at).unwrap_or(0), id.clone(), json!({
                        "id": id, "reporterId": reporter_id,
                        "reporterName": col::<Option<String>>(row, 2, "adm.rf.rn")?, "reporterEmail": col::<Option<String>>(row, 3, "adm.rf.re")?,
                        "targetType": "fan_post", "targetId": post_id,
                        "reason": col::<String>(row, 6, "adm.rf.rs")?, "details": details,
                        "status": col::<String>(row, 7, "adm.rf.st")?, "resolutionNote": col::<String>(row, 8, "adm.rf.nt")?,
                        "createdAt": created_at,
                    })));
                }
            }
            merged.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
            let items: Vec<Value> = merged.into_iter().take(usize::try_from(lim).unwrap_or(MAX_LIMIT as usize)).map(|(_, _, val)| val).collect();
            Ok(json!({ "items": items }))
        })
    })
}

/// 12. `POST /api/admin/reports/:id/resolve`
pub fn resolve_content_report(pool: &PgRwPool, actor_id: &str, report_id: &str, action: &str, note: Option<&str>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id)?;
    let next_status = match action {
        "resolve" => "resolved",
        "dismiss" => "dismissed",
        _ => return Err(PgRwError::BadRequest("신고 처리 동작은 resolve 또는 dismiss여야 해요.".into())),
    }
    .to_string();
    let rid = report_id.to_string();
    let normalized_note: String = note.unwrap_or("").trim().chars().take(MAX_RESOLUTION_NOTE_CHARS).collect();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let actor = require_staff(&client, &actor_uid, true).await?;
            let (audit_action, audit_target_type, audit_target_id) = if let Some(rest) = rid.strip_prefix("fanpost:") {
                let (post_id, reporter_id) = parse_fanpost_report_key(rest)?;
                if client.query_opt(RESOLVE_FANPOST_REPORT_SQL, &[&next_status, &actor.id, &normalized_note, &post_id, &reporter_id]).await.map_err(|e| map_pg_err("admin.reports.resolve.fanpost", e))?.is_none() {
                    let exists = client.query_opt(CHECK_FANPOST_REPORT_SQL, &[&post_id, &reporter_id]).await.map_err(|e| map_pg_err("admin.reports.check.fanpost", e))?.is_some();
                    return Err(if exists { report_already_processed() } else { PgRwError::BadRequest("게시글 신고를 찾을 수 없어요.".into()) });
                }
                ("FAN_POST_REPORT_RESOLVE", "fan_post_report", format!("{post_id}:{reporter_id}"))
            } else if let Some(raw_msg_id) = rid.strip_prefix("message:") {
                let msg_id = raw_msg_id.trim();
                if msg_id.is_empty() {
                    return Err(PgRwError::BadRequest(INVALID_REPORT_ID_MSG.into()));
                }
                if client.query_opt(RESOLVE_MESSAGE_REPORT_SQL, &[&next_status, &actor.id, &normalized_note, &msg_id]).await.map_err(|e| map_pg_err("admin.reports.resolve.message", e))?.is_none() {
                    let exists = client.query_opt(CHECK_MESSAGE_REPORT_SQL, &[&msg_id]).await.map_err(|e| map_pg_err("admin.reports.check.message", e))?.is_some();
                    return Err(if exists { report_already_processed() } else { PgRwError::BadRequest("메시지 신고를 찾을 수 없어요.".into()) });
                }
                ("MESSAGE_REPORT_RESOLVE", "message_report", msg_id.to_string())
            } else {
                if client.query_opt(RESOLVE_LEGACY_REPORT_SQL, &[&next_status, &actor.id, &normalized_note, &rid]).await.map_err(|e| map_pg_err("admin.reports.resolve.legacy", e))?.is_none() {
                    let exists = client.query_opt(CHECK_LEGACY_REPORT_SQL, &[&rid]).await.map_err(|e| map_pg_err("admin.reports.check.legacy", e))?.is_some();
                    return Err(if exists { report_already_processed() } else { PgRwError::BadRequest("콘텐츠 신고를 찾을 수 없습니다.".into()) });
                }
                ("CONTENT_REPORT_RESOLVE", "report", rid.clone())
            };
            insert_audit(&client, &actor, audit_action, audit_target_type, Some(&audit_target_id), &json!({ "status": next_status, "note": normalized_note })).await?;
            Ok(json!({ "ok": true, "reportId": rid, "status": next_status }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: &[&str] = &[
        REQUIRE_STAFF_CLIENT_SQL, REQUIRE_STAFF_FOR_SHARE_SQL, INSERT_AUDIT_LOG_SQL,
        SET_REVIEW_VISIBILITY_SQL, SET_FAN_POST_VISIBILITY_SQL, SET_FEEDBACK_POST_VISIBILITY_SQL,
        SET_CREATOR_WORK_VISIBILITY_SQL, SET_WORK_COMMENT_VISIBILITY_SQL, LIST_COMMUNITY_POSTS_SQL,
        LOCK_POST_FOR_UPDATE_SQL, DETACH_POST_ATTACHMENTS_SQL, DELETE_COMMUNITY_POST_SQL,
        CLEAR_COMMUNITY_POST_IMAGES_SQL, LIST_MODERATION_COMMENTS_SQL, LIST_MODERATION_REVIEWS_SQL,
        LIST_BANNED_WORDS_SQL, INSERT_BANNED_WORD_SQL, SELECT_BANNED_WORD_BY_WORD_SQL,
        DELETE_BANNED_WORD_SQL, REPORT_TABLES_READY_SQL, LIST_CONTENT_REPORTS_LEGACY_SQL,
        LIST_CONTENT_REPORTS_MESSAGE_SQL, LIST_CONTENT_REPORTS_FANPOST_SQL,
        RESOLVE_FANPOST_REPORT_SQL, CHECK_FANPOST_REPORT_SQL, RESOLVE_MESSAGE_REPORT_SQL,
        CHECK_MESSAGE_REPORT_SQL, RESOLVE_LEGACY_REPORT_SQL, CHECK_LEGACY_REPORT_SQL,
    ];

    #[test]
    fn sql_constants_are_ddl_free_and_ro_queries_are_lock_free() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for ddl in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
                assert!(!upper.contains(ddl), "DDL {ddl} in {sql}");
            }
        }
        for ro_sql in [
            REQUIRE_STAFF_CLIENT_SQL, LIST_COMMUNITY_POSTS_SQL, LIST_MODERATION_COMMENTS_SQL,
            LIST_MODERATION_REVIEWS_SQL, LIST_BANNED_WORDS_SQL, SELECT_BANNED_WORD_BY_WORD_SQL,
            REPORT_TABLES_READY_SQL, LIST_CONTENT_REPORTS_LEGACY_SQL,
            LIST_CONTENT_REPORTS_MESSAGE_SQL, LIST_CONTENT_REPORTS_FANPOST_SQL,
        ] {
            let upper = ro_sql.to_ascii_uppercase();
            for lock in ["FOR SHARE", "FOR UPDATE", "INSERT ", "UPDATE ", "DELETE "] {
                assert!(!upper.contains(lock), "lock/write {lock} in RO SQL: {ro_sql}");
            }
        }
    }

    #[test]
    fn timestamp_semantics_separate_naive_utc_from_timestamptz() {
        for naive_sql in [
            INSERT_AUDIT_LOG_SQL, SET_WORK_COMMENT_VISIBILITY_SQL, LIST_COMMUNITY_POSTS_SQL,
            LIST_MODERATION_COMMENTS_SQL, LIST_MODERATION_REVIEWS_SQL, LIST_BANNED_WORDS_SQL,
            INSERT_BANNED_WORD_SQL, LIST_CONTENT_REPORTS_LEGACY_SQL,
            LIST_CONTENT_REPORTS_FANPOST_SQL, RESOLVE_FANPOST_REPORT_SQL, RESOLVE_LEGACY_REPORT_SQL,
        ] {
            assert!(!naive_sql.contains("AT TIME ZONE"), "unexpected AT TIME ZONE in {naive_sql}");
        }
        for now_utc_sql in [INSERT_AUDIT_LOG_SQL, SET_WORK_COMMENT_VISIBILITY_SQL, RESOLVE_FANPOST_REPORT_SQL, RESOLVE_LEGACY_REPORT_SQL] {
            assert!(now_utc_sql.contains("timezone('UTC', now())"));
        }
        assert!(LIST_CONTENT_REPORTS_MESSAGE_SQL.contains(r#"(r."createdAt" AT TIME ZONE 'UTC')"#));
        assert!(RESOLVE_MESSAGE_REPORT_SQL.contains(r#""reviewedAt" = now()"#));
        assert!(!RESOLVE_MESSAGE_REPORT_SQL.contains("timezone('UTC'"));
        assert!(DETACH_POST_ATTACHMENTS_SQL.contains(r#""cleanupAt" = GREATEST(COALESCE("leaseExpiresAt", now()), now()) + interval '60 seconds'"#));
        assert!(DETACH_POST_ATTACHMENTS_SQL.contains(r#""updatedAt" = now()"#));
    }

    #[test]
    fn helpers_and_error_redaction_behave_safely() {
        assert_eq!(escape_like_pattern("100%_test\\x"), r"%100\%\_test\\x%");
        assert_eq!(parse_fanpost_report_key("post:part:user-1").unwrap(), ("post:part".into(), "user-1".into()));
        assert!(parse_fanpost_report_key("missing").is_err() && parse_fanpost_report_key(":u").is_err() && parse_fanpost_report_key("p:").is_err());
        assert!(visibility_update_sql("review").is_ok() && visibility_update_sql("unknown").is_err());
        assert!(validate_actor_id("").is_err() && validate_actor_id("u\0bad").is_err());
        assert_eq!((clamp_limit(Some(0)), clamp_limit(Some(999)), clamp_limit(None)), (1, 200, 50));
        assert_eq!(format_unavailable("admin.reports", true).to_string(), "postgres rw unavailable: admin.reports: database error");
        assert!(!format_unavailable(concat!("postgres", "://", "u:s3cr3t@h/db"), false).to_string().contains("s3cr3t"));
    }
}
