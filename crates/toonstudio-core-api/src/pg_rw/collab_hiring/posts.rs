#![forbid(unsafe_code)]
//! 창작자 협업 게시판(`0047`, `0092`) 14개 라우트 PostgreSQL 17 직접 읽기/쓰기 저장소.
//! 읽기 4개(`list_posts`, `get_post`, `list_applications`, `list_reports`)는 `with_query_client` 전용(잠금 금지).
//! 쓰기 10개는 `with_rw_tx` + `SET LOCAL lock_timeout = '3s'` 안에서 `user -> post -> child` 순으로 잠근다.

use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::collab_hiring::collab_validation::{
    collab_text, validate_collab_application, validate_collab_input, COLLAB_MODES, COLLAB_PAY,
    COLLAB_ROLES, COLLAB_STATUS, COLLAB_TYPES,
};
use crate::routes::collab_hiring::hiring_validation::parse_strict_instant_ms;
use crate::routes::me_validation::is_valid_uuid;

use super::{
    active_user_tx, api_error_to_pg_rw, conflict_err, decode_err, display_name, escape_like,
    is_operator_client, is_operator_tx, lock_post_tx, map_hiring_pg_error,
    require_non_empty_actor, require_uuid, set_lock_timeout_tx, HiringPostRow,
    POST_CLOSED_MSG, POST_NOT_FOUND_MSG,
};

pub const POST_PAGE_SIZE: usize = 24;
pub const MAX_DAILY_POSTS: i32 = 5;
pub const MAX_ACTIVE_POSTS: i32 = 100;
pub const MAX_ACTIVE_APPLICATIONS: i32 = 200;
pub const REVIEWABLE_APPLICATION_STATUSES: &[&str] =
    &["submitted", "shortlisted", "selected", "declined"];

const INVALID_ID_MSG: &str = "올바른 공고·지원서 주소가 아니에요.";
const INVALID_CURSOR_MSG: &str = "페이지 주소를 확인해 주세요.";
const INVALID_FILTER_MSG: &str = "검색 조건을 확인해 주세요.";
const INVALID_VIEW_MSG: &str = "목록 범위를 확인해 주세요.";
const INVALID_VERSION_MSG: &str = "수정 버전을 확인해 주세요.";
const OWNER_EDIT_FORBIDDEN_MSG: &str = "공고 작성자만 변경할 수 있어요.";
const VERSION_CONFLICT_MSG: &str = "다른 화면에서 공고가 변경되었어요. 새로 불러온 뒤 다시 수정해 주세요.";
const POST_READ_NOT_FOUND_MSG: &str = "삭제되었거나 공개되지 않은 공고예요.";
const POST_QUOTA_MSG: &str = "공고는 최근 24시간 5개, 계정당 보관 공고 100개까지 등록할 수 있어요.";
const POST_EXPIRED_REOPEN_MSG: &str = "마감일을 수정한 뒤 모집을 재개해 주세요.";
const APPLY_OWN_FORBIDDEN_MSG: &str = "내 공고에는 지원할 수 없어요.";
const APPLY_DUPLICATE_MSG: &str = "이미 지원했어요. 기존 지원 현황을 확인해 주세요.";
const APPLY_CAPACITY_MSG: &str = "이 공고의 지원 정원 200명에 도달했어요.";
const APPLICATIONS_FORBIDDEN_MSG: &str = "지원서는 공고 작성자만 볼 수 있어요.";
const APPLICATION_NOT_FOUND_MSG: &str = "내 지원서를 찾을 수 없어요.";
const APPLICATION_UNAVAILABLE_MSG: &str = "철회되었거나 존재하지 않는 지원서예요.";
const BOOKMARK_NOT_FOUND_MSG: &str = "저장할 공고를 찾을 수 없어요.";
const REPORTS_FORBIDDEN_MSG: &str = "운영자만 신고를 볼 수 있어요.";
const MODERATE_FORBIDDEN_MSG: &str = "운영자만 공개 여부를 변경할 수 있어요.";

// ── Read-lane SQL (`with_query_client` 전용: 행 잠금·자문 잠금·쓰기 금지) ──
const LIST_POSTS_SQL: &str = r#"SELECT
  p.id::text, p."userId"::text, u.name::text, p."type"::text, p."role"::text,
  p.title, p."payType"::text, p."workMode"::text, p.details, p.status::text, p.version, p.hidden,
  EXISTS (SELECT 1 FROM public.creator_collab_bookmark b WHERE b."postId" = p.id AND b."userId" = $1::text) AS saved,
  to_char((p."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((p."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  COALESCE(p."deadlineAt" < now(), false) AS expired
FROM public.creator_collab_post p
JOIN public."user" u ON u.id = p."userId"
WHERE p."deletedAt" IS NULL
  AND ($2::text = 'mine' OR NOT p.hidden)
  AND ($3::text = 'all' OR p."type" = $3::text)
  AND ($4::text = 'all' OR p."role" = $4::text)
  AND ($5::text = 'all' OR p."payType" = $5::text)
  AND ($6::text = 'all' OR p."workMode" = $6::text)
  AND ($7::text = 'all'
    OR ($7::text = 'open' AND p.status = 'open' AND (p."deadlineAt" IS NULL OR p."deadlineAt" >= now()))
    OR ($7::text = 'closed' AND (p.status = 'closed' OR (p.status = 'open' AND p."deadlineAt" < now())))
    OR ($7::text NOT IN ('all', 'open', 'closed') AND p.status = $7::text))
  AND ($8::text IS NULL OR (p.title ILIKE $8::text ESCAPE '\' OR p.details->>'description' ILIKE $8::text ESCAPE '\'))
  AND ($2::text = 'all'
    OR ($2::text = 'mine' AND p."userId" = $1::text)
    OR ($2::text = 'saved' AND EXISTS (SELECT 1 FROM public.creator_collab_bookmark b WHERE b."postId" = p.id AND b."userId" = $1::text))
    OR ($2::text = 'applied' AND EXISTS (SELECT 1 FROM public.creator_collab_application a WHERE a."postId" = p.id AND a."userId" = $1::text AND a.status <> 'withdrawn')))
  AND ($9::text IS NULL OR (p."createdAt", p.id) < ($9::timestamptz, $10::text))
ORDER BY p."createdAt" DESC, p.id DESC
LIMIT 25"#;

const GET_POST_SQL: &str = r#"SELECT
  p.id::text, p."userId"::text, u.name::text, p."type"::text, p."role"::text,
  p.title, p."payType"::text, p."workMode"::text, p.details, p.status::text, p.version, p.hidden,
  EXISTS (SELECT 1 FROM public.creator_collab_bookmark b WHERE b."postId" = p.id AND b."userId" = $1::text) AS saved,
  to_char((p."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((p."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  COALESCE(p."deadlineAt" < now(), false) AS expired
FROM public.creator_collab_post p
JOIN public."user" u ON u.id = p."userId"
WHERE p.id = $2::text AND p."deletedAt" IS NULL AND (NOT p.hidden OR p."userId" = $1::text OR $3::bool)"#;

const SELECT_OWN_APPLICATION_SQL: &str = r#"SELECT
  a.id::text, a."postId"::text, a."userId"::text, u.name::text, a.message, a.contact, a."portfolioUrl", a.status::text,
  to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_collab_application a JOIN public."user" u ON u.id = a."userId"
WHERE a."postId" = $1::text AND a."userId" = $2::text"#;

const LIST_APPLICATIONS_SQL: &str = r#"SELECT
  a.id::text, a."postId"::text, a."userId"::text, u.name::text, a.message, a.contact, a."portfolioUrl", a.status::text,
  to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_collab_application a JOIN public."user" u ON u.id = a."userId"
WHERE a."postId" = $1::text ORDER BY (a.status = 'withdrawn') ASC, a."createdAt" DESC LIMIT 200"#;

const LIST_REPORTS_SQL: &str = r#"SELECT
  r."postId"::text, p.title, p.hidden, r.reason,
  to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_collab_report r JOIN public.creator_collab_post p ON p.id = r."postId"
WHERE p."deletedAt" IS NULL ORDER BY r."createdAt" DESC LIMIT 100"#;

// ── Write-tx SQL (`with_rw_tx` 전용) ──
const ADVISORY_LOCK_CREATE_POST_SQL: &str =
    "SELECT pg_advisory_xact_lock(hashtext('collaboration:' || $1::text))";
const COUNT_POST_QUOTA_SQL: &str = r#"SELECT
  count(*) FILTER (WHERE "createdAt" >= now() - interval '24 hours')::int4 AS daily,
  count(*) FILTER (WHERE "deletedAt" IS NULL)::int4 AS active
FROM public.creator_collab_post WHERE "userId" = $1::text"#;
const INSERT_POST_SQL: &str = r#"INSERT INTO public.creator_collab_post
  (id, "userId", "type", "role", title, "payType", "workMode", details, "deadlineAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::jsonb, $9::text::timestamptz)"#;
const UPDATE_POST_SQL: &str = r#"UPDATE public.creator_collab_post
SET "type" = $2::text, "role" = $3::text, title = $4::text, "payType" = $5::text, "workMode" = $6::text,
    details = $7::jsonb, "deadlineAt" = $8::text::timestamptz, version = version + 1, "updatedAt" = now()
WHERE id = $1::text"#;
const UPDATE_POST_STATUS_SQL: &str = r#"UPDATE public.creator_collab_post SET status = $2::text, version = version + 1, "updatedAt" = now() WHERE id = $1::text"#;
const SOFT_DELETE_POST_SQL: &str = r#"UPDATE public.creator_collab_post SET "deletedAt" = now(), version = version + 1, "updatedAt" = now() WHERE id = $1::text"#;
const WITHDRAW_POST_APPLICATIONS_SQL: &str = r#"UPDATE public.creator_collab_application SET status = 'withdrawn', message = '', contact = '', "portfolioUrl" = '', "updatedAt" = now() WHERE "postId" = $1::text"#;
const DELETE_POST_BOOKMARKS_SQL: &str = r#"DELETE FROM public.creator_collab_bookmark WHERE "postId" = $1::text"#;
const SELECT_EXISTING_APPLICATION_STATUS_SQL: &str = r#"SELECT status::text FROM public.creator_collab_application WHERE "postId" = $1::text AND "userId" = $2::text"#;
const COUNT_ACTIVE_APPLICATIONS_SQL: &str = r#"SELECT count(*)::int4 FROM public.creator_collab_application WHERE "postId" = $1::text AND status <> 'withdrawn'"#;
const UPSERT_APPLICATION_SQL: &str = r#"INSERT INTO public.creator_collab_application (id, "postId", "userId", message, contact, "portfolioUrl")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text)
ON CONFLICT ("postId", "userId") DO UPDATE
  SET message = EXCLUDED.message, contact = EXCLUDED.contact, "portfolioUrl" = EXCLUDED."portfolioUrl",
      status = 'submitted', "createdAt" = now(), "updatedAt" = now()
WHERE creator_collab_application.status = 'withdrawn' RETURNING id::text"#;
const LOCK_POST_ANY_SQL: &str = r#"SELECT id::text FROM public.creator_collab_post WHERE id = $1::text FOR UPDATE"#;
const WITHDRAW_MY_APPLICATION_SQL: &str = r#"UPDATE public.creator_collab_application SET status = 'withdrawn', message = '', contact = '', "portfolioUrl" = '', "updatedAt" = now() WHERE "postId" = $1::text AND "userId" = $2::text RETURNING id::text"#;
const UPDATE_APPLICATION_STATUS_SQL: &str = r#"UPDATE public.creator_collab_application SET status = $3::text, "updatedAt" = now() WHERE id = $1::text AND "postId" = $2::text AND status <> 'withdrawn' RETURNING id::text"#;
const DELETE_BOOKMARK_SQL: &str = r#"DELETE FROM public.creator_collab_bookmark WHERE "postId" = $1::text AND "userId" = $2::text"#;
const INSERT_BOOKMARK_SQL: &str = r#"INSERT INTO public.creator_collab_bookmark ("postId", "userId") VALUES ($1::text, $2::text) ON CONFLICT ("postId", "userId") DO NOTHING"#;
const LOCK_READABLE_POST_SHARE_SQL: &str = r#"SELECT p.id::text FROM public.creator_collab_post p WHERE p.id = $2::text AND p."deletedAt" IS NULL AND (NOT p.hidden OR p."userId" = $1::text OR $3::bool) FOR SHARE"#;
const UPSERT_REPORT_SQL: &str = r#"INSERT INTO public.creator_collab_report ("postId", "userId", reason) VALUES ($1::text, $2::text, $3::text) ON CONFLICT ("postId", "userId") DO UPDATE SET reason = EXCLUDED.reason, "createdAt" = now()"#;
const UPDATE_POST_VISIBILITY_SQL: &str = r#"UPDATE public.creator_collab_post SET hidden = $2::bool, version = version + 1, "updatedAt" = now() WHERE id = $1::text"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostCursor {
    pub created_at: String,
    pub id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostListParams {
    pub view: String,
    pub post_type: String,
    pub role: String,
    pub pay_type: String,
    pub work_mode: String,
    pub status: String,
    pub q: String,
    pub cursor: Option<PostCursor>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ValidatedPostPayload {
    post_type: String,
    role: String,
    title: String,
    pay_type: String,
    work_mode: String,
    details: Value,
    deadline_iso: Option<String>,
}

pub fn format_post_cursor(created_at: &str, id: &str) -> String {
    format!("{created_at}|{id}")
}

pub fn parse_post_cursor(raw: &str) -> Result<PostCursor, PgRwError> {
    if raw.encode_utf16().count() > 100 {
        return Err(PgRwError::BadRequest(INVALID_CURSOR_MSG.to_string()));
    }
    let Some((ts, id)) = raw.split_once('|') else {
        return Err(PgRwError::BadRequest(INVALID_CURSOR_MSG.to_string()));
    };
    if id.contains('|') || !is_valid_uuid(id) {
        return Err(PgRwError::BadRequest(INVALID_CURSOR_MSG.to_string()));
    }
    let ms = parse_strict_instant_ms(ts)
        .map_err(|_| PgRwError::BadRequest(INVALID_CURSOR_MSG.to_string()))?;
    Ok(PostCursor { created_at: format_iso8601_utc(ms), id: id.to_string() })
}

fn validate_filter_value(value: &str, allowed: &[&str]) -> Result<String, PgRwError> {
    if value == "all" || allowed.contains(&value) {
        Ok(value.to_string())
    } else {
        Err(PgRwError::BadRequest(INVALID_FILTER_MSG.to_string()))
    }
}

pub fn validate_list_params(
    params: &PostListParams,
    viewer_id: Option<&str>,
) -> Result<PostListParams, PgRwError> {
    if !matches!(params.view.as_str(), "all" | "mine" | "saved" | "applied") {
        return Err(PgRwError::BadRequest(INVALID_VIEW_MSG.to_string()));
    }
    if params.view != "all" && viewer_id.is_none() {
        return Err(PgRwError::Unauthorized("로그인이 필요해요.".to_string()));
    }
    if params.q.encode_utf16().count() > 100 {
        return Err(PgRwError::BadRequest("검색어는 100자 이내로 입력해 주세요.".to_string()));
    }
    let cursor = params
        .cursor
        .as_ref()
        .map(|c| parse_post_cursor(&format_post_cursor(&c.created_at, &c.id)))
        .transpose()?;
    Ok(PostListParams {
        view: params.view.clone(),
        post_type: validate_filter_value(&params.post_type, COLLAB_TYPES)?,
        role: validate_filter_value(&params.role, COLLAB_ROLES)?,
        pay_type: validate_filter_value(&params.pay_type, COLLAB_PAY)?,
        work_mode: validate_filter_value(&params.work_mode, COLLAB_MODES)?,
        status: validate_filter_value(&params.status, COLLAB_STATUS)?,
        q: collab_text(Some(&Value::String(params.q.clone()))),
        cursor,
    })
}

pub fn parse_review_application_status(raw: &str) -> Result<&'static str, PgRwError> {
    match raw {
        "submitted" => Ok("submitted"),
        "shortlisted" => Ok("shortlisted"),
        "selected" => Ok("selected"),
        "declined" => Ok("declined"),
        _ => Err(PgRwError::BadRequest("지원 처리 상태를 확인해 주세요.".to_string())),
    }
}

fn validate_post_status(raw: &str) -> Result<String, PgRwError> {
    if COLLAB_STATUS.contains(&raw) {
        Ok(raw.to_string())
    } else {
        Err(PgRwError::BadRequest("모집 상태를 확인해 주세요.".to_string()))
    }
}

fn validate_version(version: i32) -> Result<i32, PgRwError> {
    if version >= 1 {
        Ok(version)
    } else {
        Err(PgRwError::BadRequest(INVALID_VERSION_MSG.to_string()))
    }
}

fn validate_post_payload(
    obj: &Map<String, Value>,
    now_ms: u64,
) -> Result<ValidatedPostPayload, PgRwError> {
    let parsed = validate_collab_input(obj, now_ms).map_err(api_error_to_pg_rw)?;
    let details = serde_json::to_value(&parsed.details)
        .map_err(|_| PgRwError::BadRequest("공고 상세 정보를 확인해 주세요.".to_string()))?;
    Ok(ValidatedPostPayload {
        post_type: parsed.post_type,
        role: parsed.role,
        title: parsed.title,
        pay_type: parsed.pay_type,
        work_mode: parsed.work_mode,
        details,
        deadline_iso: parsed.deadline_at_ms.map(format_iso8601_utc),
    })
}

fn check_owner(post: &HiringPostRow, actor: &str, expected: Option<i32>) -> Result<(), PgRwError> {
    if post.user_id != actor {
        return Err(PgRwError::Forbidden(OWNER_EDIT_FORBIDDEN_MSG.to_string()));
    }
    if expected.is_some_and(|v| post.version != v) {
        return Err(conflict_err(Some("collab_post_version_conflict"), VERSION_CONFLICT_MSG));
    }
    Ok(())
}

fn decode_post_row(row: &Row) -> Result<(String, Value), PgRwError> {
    let created_at: String = row.try_get(13).map_err(decode_err)?;
    let author_name: Option<String> = row.try_get(2).map_err(decode_err)?;
    let value = json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "author": { "id": row.try_get::<_, String>(1).map_err(decode_err)?, "name": display_name(author_name.as_deref()) },
        "type": row.try_get::<_, String>(3).map_err(decode_err)?,
        "role": row.try_get::<_, String>(4).map_err(decode_err)?,
        "title": row.try_get::<_, String>(5).map_err(decode_err)?,
        "payType": row.try_get::<_, String>(6).map_err(decode_err)?,
        "workMode": row.try_get::<_, String>(7).map_err(decode_err)?,
        "details": row.try_get::<_, Value>(8).map_err(decode_err)?,
        "status": row.try_get::<_, String>(9).map_err(decode_err)?,
        "version": row.try_get::<_, i32>(10).map_err(decode_err)?,
        "hidden": row.try_get::<_, bool>(11).map_err(decode_err)?,
        "saved": row.try_get::<_, bool>(12).map_err(decode_err)?,
        "createdAt": created_at,
        "updatedAt": row.try_get::<_, String>(14).map_err(decode_err)?,
        "expired": row.try_get::<_, bool>(15).map_err(decode_err)?,
    });
    Ok((created_at, value))
}

fn decode_application_row(row: &Row) -> Result<Value, PgRwError> {
    let applicant_name: Option<String> = row.try_get(3).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "postId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "userId": row.try_get::<_, String>(2).map_err(decode_err)?,
        "applicantName": display_name(applicant_name.as_deref()),
        "message": row.try_get::<_, String>(4).map_err(decode_err)?,
        "contact": row.try_get::<_, String>(5).map_err(decode_err)?,
        "portfolioUrl": row.try_get::<_, String>(6).map_err(decode_err)?,
        "status": row.try_get::<_, String>(7).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(8).map_err(decode_err)?,
    }))
}

fn normalize_viewer(viewer_id: Option<&str>) -> Option<String> {
    viewer_id.map(str::trim).filter(|s| !s.is_empty()).map(ToOwned::to_owned)
}

/// 1. `GET /api/collaborations/posts` (읽기 레인, 잠금 없음)
pub fn list_posts(
    pool: &PgRwPool,
    params: &PostListParams,
    viewer_id: Option<&str>,
) -> Result<Value, PgRwError> {
    let viewer = normalize_viewer(viewer_id);
    let q_params = validate_list_params(params, viewer.as_deref())?;
    let like_pattern = (!q_params.q.is_empty()).then(|| format!("%{}%", escape_like(&q_params.q)));
    let cursor_ts = q_params.cursor.as_ref().map(|c| c.created_at.clone());
    let cursor_id = q_params.cursor.as_ref().map(|c| c.id.clone());

    pool.with_query_client(|client| {
        Box::pin(async move {
            let can_moderate = is_operator_client(&client, viewer.as_deref()).await?;
            let rows = client
                .query(
                    LIST_POSTS_SQL,
                    &[
                        &viewer, &q_params.view, &q_params.post_type, &q_params.role,
                        &q_params.pay_type, &q_params.work_mode, &q_params.status,
                        &like_pattern, &cursor_ts, &cursor_id,
                    ],
                )
                .await
                .map_err(map_hiring_pg_error)?;
            let has_more = rows.len() > POST_PAGE_SIZE;
            let mut items = Vec::with_capacity(rows.len().min(POST_PAGE_SIZE));
            let mut last_cursor = None;
            for row in rows.iter().take(POST_PAGE_SIZE) {
                let (created_at, item) = decode_post_row(row)?;
                if let Some(id) = item.get("id").and_then(Value::as_str) {
                    last_cursor = Some(format_post_cursor(&created_at, id));
                }
                items.push(item);
            }
            Ok(json!({
                "items": items,
                "nextCursor": if has_more { last_cursor } else { None },
                "hasMore": has_more,
                "canModerate": can_moderate,
            }))
        })
    })
}

/// 2. `GET /api/collaborations/posts/:id` (읽기 레인, 잠금 없음)
pub fn get_post(
    pool: &PgRwPool,
    raw_post_id: &str,
    viewer_id: Option<&str>,
) -> Result<Value, PgRwError> {
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    let viewer = normalize_viewer(viewer_id);
    pool.with_query_client(|client| {
        Box::pin(async move {
            let can_moderate = is_operator_client(&client, viewer.as_deref()).await?;
            let row = client
                .query_opt(GET_POST_SQL, &[&viewer, &post_id, &can_moderate])
                .await
                .map_err(map_hiring_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(POST_READ_NOT_FOUND_MSG.to_string()))?;
            let (_, post) = decode_post_row(&row)?;
            let author_id = post.get("author").and_then(|a| a.get("id")).and_then(Value::as_str).unwrap_or("");
            let can_manage = viewer.as_deref() == Some(author_id);
            let application = match &viewer {
                Some(uid) => client
                    .query_opt(SELECT_OWN_APPLICATION_SQL, &[&post_id, uid])
                    .await
                    .map_err(map_hiring_pg_error)?
                    .map(|r| decode_application_row(&r))
                    .transpose()?
                    .unwrap_or(Value::Null),
                None => Value::Null,
            };
            Ok(json!({
                "post": post, "application": application,
                "canManage": can_manage, "canModerate": can_moderate,
            }))
        })
    })
}

/// 3. `POST /api/collaborations/posts`
pub fn create_post(pool: &PgRwPool, raw_actor_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let p = validate_post_payload(body, unix_timestamp_ms())?;
    let id = random_uuid_v4();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            tx.execute(ADVISORY_LOCK_CREATE_POST_SQL, &[&actor]).await.map_err(map_hiring_pg_error)?;
            let counts = tx.query_one(COUNT_POST_QUOTA_SQL, &[&actor]).await.map_err(map_hiring_pg_error)?;
            let (daily, active): (i32, i32) = (counts.try_get(0).map_err(decode_err)?, counts.try_get(1).map_err(decode_err)?);
            if daily >= MAX_DAILY_POSTS || active >= MAX_ACTIVE_POSTS {
                return Err(PgRwError::RateLimited(POST_QUOTA_MSG.to_string()));
            }
            tx.execute(INSERT_POST_SQL, &[&id, &actor, &p.post_type, &p.role, &p.title, &p.pay_type, &p.work_mode, &p.details, &p.deadline_iso])
                .await
                .map_err(map_hiring_pg_error)?;
            Ok(json!({ "id": id }))
        })
    })
}

/// 4. `PATCH /api/collaborations/posts/:id`
pub fn update_post(
    pool: &PgRwPool,
    raw_actor_id: &str,
    raw_post_id: &str,
    version: i32,
    body: &Map<String, Value>,
) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    let expected = validate_version(version)?;
    let p = validate_post_payload(body, unix_timestamp_ms())?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            let post = lock_post_tx(tx, &post_id).await?;
            check_owner(&post, &actor, Some(expected))?;
            tx.execute(UPDATE_POST_SQL, &[&post_id, &p.post_type, &p.role, &p.title, &p.pay_type, &p.work_mode, &p.details, &p.deadline_iso])
                .await
                .map_err(map_hiring_pg_error)?;
            Ok(crate::http_types::json_ok())
        })
    })
}

/// 5. `PATCH /api/collaborations/posts/:id/status`
pub fn set_post_status(
    pool: &PgRwPool,
    raw_actor_id: &str,
    raw_post_id: &str,
    raw_status: &str,
    version: i32,
) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    let expected = validate_version(version)?;
    let status = validate_post_status(raw_status)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            let post = lock_post_tx(tx, &post_id).await?;
            check_owner(&post, &actor, Some(expected))?;
            if status == "open" && post.expired {
                return Err(conflict_err(Some("collab_post_expired"), POST_EXPIRED_REOPEN_MSG));
            }
            tx.execute(UPDATE_POST_STATUS_SQL, &[&post_id, &status]).await.map_err(map_hiring_pg_error)?;
            Ok(crate::http_types::json_ok())
        })
    })
}

/// 6. `DELETE /api/collaborations/posts/:id`
pub fn delete_post(pool: &PgRwPool, raw_actor_id: &str, raw_post_id: &str) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            let post = lock_post_tx(tx, &post_id).await?;
            check_owner(&post, &actor, None)?;
            tx.execute(SOFT_DELETE_POST_SQL, &[&post_id]).await.map_err(map_hiring_pg_error)?;
            tx.execute(WITHDRAW_POST_APPLICATIONS_SQL, &[&post_id]).await.map_err(map_hiring_pg_error)?;
            tx.execute(DELETE_POST_BOOKMARKS_SQL, &[&post_id]).await.map_err(map_hiring_pg_error)?;
            Ok(crate::http_types::json_ok())
        })
    })
}

/// 7. `POST /api/collaborations/posts/:id/applications`
pub fn apply_to_post(
    pool: &PgRwPool,
    raw_actor_id: &str,
    raw_post_id: &str,
    body: &Map<String, Value>,
) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    let (message, contact, portfolio_url) = validate_collab_application(body).map_err(api_error_to_pg_rw)?;
    let app_id = random_uuid_v4();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            let post = lock_post_tx(tx, &post_id).await?;
            if post.hidden {
                return Err(PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()));
            }
            if post.user_id == actor {
                return Err(PgRwError::Forbidden(APPLY_OWN_FORBIDDEN_MSG.to_string()));
            }
            if post.status != "open" || post.expired {
                return Err(conflict_err(Some("collab_post_closed"), POST_CLOSED_MSG));
            }
            if let Some(existing) = tx.query_opt(SELECT_EXISTING_APPLICATION_STATUS_SQL, &[&post_id, &actor]).await.map_err(map_hiring_pg_error)? {
                let st: String = existing.try_get(0).map_err(decode_err)?;
                if st != "withdrawn" {
                    return Err(conflict_err(Some("collab_already_applied"), APPLY_DUPLICATE_MSG));
                }
            }
            let count_row = tx.query_one(COUNT_ACTIVE_APPLICATIONS_SQL, &[&post_id]).await.map_err(map_hiring_pg_error)?;
            if count_row.try_get::<_, i32>(0).map_err(decode_err)? >= MAX_ACTIVE_APPLICATIONS {
                return Err(PgRwError::RateLimited(APPLY_CAPACITY_MSG.to_string()));
            }
            let upserted = tx
                .query_opt(UPSERT_APPLICATION_SQL, &[&app_id, &post_id, &actor, &message, &contact, &portfolio_url])
                .await
                .map_err(map_hiring_pg_error)?;
            if upserted.is_none() {
                return Err(conflict_err(Some("collab_already_applied"), APPLY_DUPLICATE_MSG));
            }
            Ok(crate::http_types::json_ok())
        })
    })
}

/// 8. `GET /api/collaborations/posts/:id/applications` (읽기 레인, 잠금 없음)
pub fn list_applications(pool: &PgRwPool, raw_actor_id: &str, raw_post_id: &str) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let can_moderate = is_operator_client(&client, Some(&actor)).await?;
            let viewer = Some(actor.clone());
            let post_row = client
                .query_opt(GET_POST_SQL, &[&viewer, &post_id, &can_moderate])
                .await
                .map_err(map_hiring_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(POST_READ_NOT_FOUND_MSG.to_string()))?;
            if post_row.try_get::<_, String>(1).map_err(decode_err)? != actor {
                return Err(PgRwError::Forbidden(APPLICATIONS_FORBIDDEN_MSG.to_string()));
            }
            let rows = client.query(LIST_APPLICATIONS_SQL, &[&post_id]).await.map_err(map_hiring_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(decode_application_row(row)?);
            }
            Ok(Value::Array(items))
        })
    })
}

/// 9. `DELETE /api/collaborations/posts/:id/applications/me`
pub fn withdraw_application(pool: &PgRwPool, raw_actor_id: &str, raw_post_id: &str) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            // 숨김·삭제 공고에서도 지원 철회가 가능하도록 삭제 여부 조건 없이 부모 행을 잠근다.
            let _ = tx.query_opt(LOCK_POST_ANY_SQL, &[&post_id]).await.map_err(map_hiring_pg_error)?;
            let row = tx.query_opt(WITHDRAW_MY_APPLICATION_SQL, &[&post_id, &actor]).await.map_err(map_hiring_pg_error)?;
            if row.is_none() {
                return Err(PgRwError::NotFound(APPLICATION_NOT_FOUND_MSG.to_string()));
            }
            Ok(crate::http_types::json_ok())
        })
    })
}

/// 10. `PATCH /api/collaborations/posts/:id/applications/:applicationId` (`'withdrawn'` 제외)
pub fn set_application_status(
    pool: &PgRwPool,
    raw_actor_id: &str,
    raw_post_id: &str,
    raw_application_id: &str,
    raw_status: &str,
) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    let application_id = require_uuid(raw_application_id, INVALID_ID_MSG)?;
    let status = parse_review_application_status(raw_status)?.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            let post = lock_post_tx(tx, &post_id).await?;
            check_owner(&post, &actor, None)?;
            let updated = tx
                .query_opt(UPDATE_APPLICATION_STATUS_SQL, &[&application_id, &post_id, &status])
                .await
                .map_err(map_hiring_pg_error)?;
            if updated.is_none() {
                return Err(conflict_err(Some("collab_application_unavailable"), APPLICATION_UNAVAILABLE_MSG));
            }
            Ok(crate::http_types::json_ok())
        })
    })
}

/// 11. `POST /api/collaborations/posts/:id/bookmark`
pub fn set_bookmark(pool: &PgRwPool, raw_actor_id: &str, raw_post_id: &str, saved: bool) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            if !saved {
                tx.execute(DELETE_BOOKMARK_SQL, &[&post_id, &actor]).await.map_err(map_hiring_pg_error)?;
                return Ok(crate::http_types::json_ok());
            }
            let post = lock_post_tx(tx, &post_id).await?;
            if post.hidden {
                return Err(PgRwError::NotFound(BOOKMARK_NOT_FOUND_MSG.to_string()));
            }
            tx.execute(INSERT_BOOKMARK_SQL, &[&post_id, &actor]).await.map_err(map_hiring_pg_error)?;
            Ok(crate::http_types::json_ok())
        })
    })
}

/// 12. `POST /api/collaborations/posts/:id/reports`
pub fn create_report(pool: &PgRwPool, raw_actor_id: &str, raw_post_id: &str, raw_reason: &str) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    let reason = collab_text(Some(&Value::String(raw_reason.to_string())));
    if !(10..=1000).contains(&reason.encode_utf16().count()) {
        return Err(PgRwError::BadRequest("신고 사유를 10~1000자로 입력해 주세요.".to_string()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            let can_moderate = is_operator_tx(tx, Some(&actor)).await?;
            let readable = tx
                .query_opt(LOCK_READABLE_POST_SHARE_SQL, &[&actor, &post_id, &can_moderate])
                .await
                .map_err(map_hiring_pg_error)?;
            if readable.is_none() {
                return Err(PgRwError::NotFound(POST_READ_NOT_FOUND_MSG.to_string()));
            }
            tx.execute(UPSERT_REPORT_SQL, &[&post_id, &actor, &reason]).await.map_err(map_hiring_pg_error)?;
            Ok(crate::http_types::json_ok())
        })
    })
}

/// 13. `GET /api/collaborations/reports` (활성 `admin`/`operator` 전용, 읽기 레인)
pub fn list_reports(pool: &PgRwPool, raw_actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            if !is_operator_client(&client, Some(&actor)).await? {
                return Err(PgRwError::Forbidden(REPORTS_FORBIDDEN_MSG.to_string()));
            }
            let rows = client.query(LIST_REPORTS_SQL, &[]).await.map_err(map_hiring_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(json!({
                    "postId": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "title": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "hidden": row.try_get::<_, bool>(2).map_err(decode_err)?,
                    "reason": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "createdAt": row.try_get::<_, String>(4).map_err(decode_err)?,
                }));
            }
            Ok(Value::Array(items))
        })
    })
}

/// 14. `PATCH /api/collaborations/posts/:id/visibility` (활성 `admin`/`operator` 전용)
pub fn moderate_post(pool: &PgRwPool, raw_actor_id: &str, raw_post_id: &str, hidden: bool) -> Result<Value, PgRwError> {
    let actor = require_non_empty_actor(raw_actor_id)?;
    let post_id = require_uuid(raw_post_id, INVALID_ID_MSG)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            active_user_tx(tx, &actor).await?;
            if !is_operator_tx(tx, Some(&actor)).await? {
                return Err(PgRwError::Forbidden(MODERATE_FORBIDDEN_MSG.to_string()));
            }
            let _ = lock_post_tx(tx, &post_id).await?;
            tx.execute(UPDATE_POST_VISIBILITY_SQL, &[&post_id, &hidden]).await.map_err(map_hiring_pg_error)?;
            Ok(crate::http_types::json_ok())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::{assert_zero_ddl_and_placeholders, kst_deadline_end_ms};
    use super::*;

    const READ_SQL: &[(&str, usize)] = &[
        (LIST_POSTS_SQL, 10), (GET_POST_SQL, 3), (SELECT_OWN_APPLICATION_SQL, 2),
        (LIST_APPLICATIONS_SQL, 1), (LIST_REPORTS_SQL, 0),
    ];
    const WRITE_TX_SQL: &[(&str, usize)] = &[
        (ADVISORY_LOCK_CREATE_POST_SQL, 1), (COUNT_POST_QUOTA_SQL, 1), (INSERT_POST_SQL, 9),
        (UPDATE_POST_SQL, 8), (UPDATE_POST_STATUS_SQL, 2), (SOFT_DELETE_POST_SQL, 1),
        (WITHDRAW_POST_APPLICATIONS_SQL, 1), (DELETE_POST_BOOKMARKS_SQL, 1),
        (SELECT_EXISTING_APPLICATION_STATUS_SQL, 2), (COUNT_ACTIVE_APPLICATIONS_SQL, 1),
        (UPSERT_APPLICATION_SQL, 6), (LOCK_POST_ANY_SQL, 1), (WITHDRAW_MY_APPLICATION_SQL, 2),
        (UPDATE_APPLICATION_STATUS_SQL, 3), (DELETE_BOOKMARK_SQL, 2), (INSERT_BOOKMARK_SQL, 2),
        (LOCK_READABLE_POST_SHARE_SQL, 3), (UPSERT_REPORT_SQL, 3), (UPDATE_POST_VISIBILITY_SQL, 2),
    ];

    #[test]
    fn posts_sql_enforces_zero_ddl_and_lock_free_reads() {
        for &(stmt, params) in READ_SQL {
            assert_zero_ddl_and_placeholders(stmt, params);
            let upper = stmt.to_ascii_uppercase();
            for forbidden in ["FOR SHARE", "FOR UPDATE", "PG_ADVISORY_XACT_LOCK", "INSERT ", "UPDATE ", "DELETE "] {
                assert!(!upper.contains(forbidden), "read SQL contains {forbidden:?}:\n{stmt}");
            }
        }
        for &(stmt, params) in WRITE_TX_SQL {
            assert_zero_ddl_and_placeholders(stmt, params);
        }
        assert!(ADVISORY_LOCK_CREATE_POST_SQL.contains("hashtext('collaboration:' || $1::text)"));
        assert!(LIST_POSTS_SQL.contains("ESCAPE '\\'"));
        assert!(UPDATE_APPLICATION_STATUS_SQL.contains("status <> 'withdrawn'"));
    }

    #[test]
    fn cursor_roundtrip_and_review_status_exclude_withdrawn() {
        let id = "11111111-2222-4333-8444-555555555555";
        let parsed = parse_post_cursor(&format_post_cursor("2026-12-27T11:00:00.123Z", id)).unwrap();
        assert_eq!((parsed.created_at.as_str(), parsed.id.as_str()), ("2026-12-27T11:00:00.123Z", id));
        assert_eq!(parse_post_cursor(&format!("2026-12-27T20:00:00.123+09:00|{id}")).unwrap().created_at, "2026-12-27T11:00:00.123Z");
        for bad in ["not-a-cursor", "2026-02-29T00:00:00.000Z|11111111-2222-4333-8444-555555555555", "2026-12-27T11:00:00.000Z|not-uuid"] {
            assert!(parse_post_cursor(bad).is_err(), "{bad} should fail");
        }
        assert!(parse_post_cursor(&format!("2026-12-27T11:00:00.000Z|{id}|extra")).is_err());
        for allowed in ["submitted", "shortlisted", "selected", "declined"] {
            assert_eq!(parse_review_application_status(allowed).unwrap(), allowed);
        }
        assert!(parse_review_application_status("withdrawn").is_err());
        assert!(!REVIEWABLE_APPLICATION_STATUSES.contains(&"withdrawn"));
    }

    #[test]
    fn post_payload_converts_deadline_to_kst_end_of_day() {
        let now_ms = parse_strict_instant_ms("2026-12-27T00:00:00.000Z").unwrap();
        let body = json!({
            "type": "commission", "role": "ink", "title": "웹툰 1화 선화 어시스턴트 모집",
            "payType": "paid", "workMode": "remote",
            "details": {
                "description": "주간 연재 웹툰 1화당 60컷 기준 선화 작업을 함께할 창작자를 찾고 있습니다.",
                "deliverables": "회차당 PSD 원본 60컷", "terms": "저작권은 원작자 귀속, 크레딧 표기",
                "compensation": "세금 포함 컷당 지급", "budgetMin": 15000, "budgetMax": 25000,
                "budgetUnit": "cut", "deadline": "2026-12-31", "location": "", "genre": "판타지",
                "tools": ["Clip Studio Paint"], "portfolioUrl": "https://example.com/portfolio"
            }
        });
        let validated = validate_post_payload(body.as_object().unwrap(), now_ms).unwrap();
        assert_eq!(validated.deadline_iso.as_deref(), Some("2026-12-31T14:59:59.999Z"));
        assert_eq!(kst_deadline_end_ms("2026-12-31").map(format_iso8601_utc), validated.deadline_iso);
        assert!(validated.details.is_object());
        assert!(validate_list_params(&PostListParams {
            view: "mine".into(), post_type: "all".into(), role: "all".into(), pay_type: "all".into(),
            work_mode: "all".into(), status: "all".into(), q: String::new(), cursor: None,
        }, None).is_err());
    }
}
