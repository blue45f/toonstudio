//! `feedback` 모듈 핸들러 (`/api/feedback/posts*`).

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::feedback as pg_feedback;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::{
    FeedbackListFilter, FeedbackProgressUpdateInput, NewFeedbackPostInput, NewFeedbackReplyInput,
};
use crate::storage_types::StorageError;

const FEEDBACK_POSTS_PATH: &str = "/api/feedback/posts";
const FEEDBACK_POSTS_PREFIX: &str = "/api/feedback/posts/";

enum FeedbackRoute<'a> {
    Collection,
    Post(&'a str),
    Replies(&'a str),
    Vote(&'a str),
    Progress(&'a str),
}

fn parse_feedback_route(orig_path: &str) -> Option<FeedbackRoute<'_>> {
    let trimmed = orig_path.trim_end_matches('/');
    if trimmed.eq_ignore_ascii_case(FEEDBACK_POSTS_PATH) {
        return Some(FeedbackRoute::Collection);
    }
    if trimmed.len() <= FEEDBACK_POSTS_PREFIX.len()
        || !trimmed.get(..FEEDBACK_POSTS_PREFIX.len())?.eq_ignore_ascii_case(FEEDBACK_POSTS_PREFIX)
    {
        return None;
    }
    let rest = trimmed.get(FEEDBACK_POSTS_PREFIX.len()..)?;
    if rest.is_empty() { return None; }
    if let Some((post_id, sub)) = rest.split_once('/') {
        if post_id.is_empty() || sub.contains('/') { return None; }
        if sub.eq_ignore_ascii_case("replies") { Some(FeedbackRoute::Replies(post_id)) }
        else if sub.eq_ignore_ascii_case("vote") { Some(FeedbackRoute::Vote(post_id)) }
        else if sub.eq_ignore_ascii_case("progress") { Some(FeedbackRoute::Progress(post_id)) }
        else { None }
    } else {
        Some(FeedbackRoute::Post(rest))
    }
}

fn matches_method_for_route(method: &HttpMethod, route: &FeedbackRoute<'_>) -> bool {
    match route {
        FeedbackRoute::Collection | FeedbackRoute::Replies(_) => {
            matches!(method, HttpMethod::Get | HttpMethod::Head | HttpMethod::Post)
        }
        FeedbackRoute::Post(_) => matches!(method, HttpMethod::Get | HttpMethod::Head),
        FeedbackRoute::Vote(_) | FeedbackRoute::Progress(_) => *method == HttpMethod::Post,
    }
}

pub fn matches_path(path: &str) -> bool {
    parse_feedback_route(path).is_some()
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = parse_feedback_route(&req.path) else { return Ok(None); };
    if !matches_method_for_route(&req.method, &route) { return Ok(None); }
    match (route, &req.method) {
        (FeedbackRoute::Collection, HttpMethod::Get | HttpMethod::Head) => list_posts(req, ctx, storage).map(Some),
        (FeedbackRoute::Collection, HttpMethod::Post) => create_post(req, ctx, storage).map(Some),
        (FeedbackRoute::Post(post_id), HttpMethod::Get | HttpMethod::Head) => get_post(post_id, ctx, storage).map(Some),
        (FeedbackRoute::Replies(post_id), HttpMethod::Get | HttpMethod::Head) => list_replies(post_id, storage).map(Some),
        (FeedbackRoute::Replies(post_id), HttpMethod::Post) => create_reply(post_id, req, ctx, storage).map(Some),
        (FeedbackRoute::Vote(post_id), HttpMethod::Post) => vote_post(post_id, req, ctx, storage).map(Some),
        (FeedbackRoute::Progress(post_id), HttpMethod::Post) => change_progress(post_id, req, ctx, storage).map(Some),
        _ => Ok(None),
    }
}

pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = parse_feedback_route(&req.path) else { return Ok(None); };
    if !matches_method_for_route(&req.method, &route) { return Ok(None); }
    if !state.uses_pg17_direct("feedback") {
        if state.config.is_pg17_domain_enabled("feedback") {
            return Err(database_unavailable_503("feedback"));
        }
        return handle(req, ctx, state.storage.as_ref());
    }
    let Some(pool) = state.pg_rw.as_deref() else { return Err(database_unavailable_503("feedback")); };
    dispatch_pg17(route, req, ctx, pool).map(Some)
}

fn dispatch_pg17(
    route: FeedbackRoute<'_>,
    req: &HttpRequest,
    ctx: &RequestContext,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    match (route, &req.method) {
        (FeedbackRoute::Collection, HttpMethod::Get | HttpMethod::Head) => {
            let page = pg_feedback::list_feedback_posts(pool, parse_list_filter(req, ctx)?).map_err(map_pg_rw_error)?;
            Ok(no_store_private(200, &page))
        }
        (FeedbackRoute::Post(post_id), HttpMethod::Get | HttpMethod::Head) => {
            let viewer_id = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
            let post = pg_feedback::get_feedback_post(pool, post_id, viewer_id).map_err(map_pg_rw_error)?;
            Ok(no_store_private(200, &post))
        }
        (FeedbackRoute::Collection, HttpMethod::Post) => {
            let uid = require_uid(ctx)?;
            pg_feedback::enforce_rate_limit("post", uid, pg_feedback::POST_RATE_LIMIT, unix_timestamp_ms()).map_err(map_pg_rw_error)?;
            let entry = pg_feedback::create_feedback_post_checked(pool, uid, parse_new_post_body(&req.body)?).map_err(map_pg_rw_error)?;
            Ok(no_store_public(201, &entry))
        }
        (FeedbackRoute::Replies(post_id), HttpMethod::Get | HttpMethod::Head) => {
            let tree = pg_feedback::list_feedback_replies(pool, post_id).map_err(map_pg_rw_error)?;
            Ok(no_store_public(200, &Value::Array(tree)))
        }
        (FeedbackRoute::Replies(post_id), HttpMethod::Post) => {
            let uid = require_uid(ctx)?;
            pg_feedback::enforce_rate_limit("reply", uid, pg_feedback::REPLY_RATE_LIMIT, unix_timestamp_ms()).map_err(map_pg_rw_error)?;
            let created = pg_feedback::create_feedback_reply_checked(pool, parse_new_reply_body(post_id, uid, &req.body)?).map_err(map_pg_rw_error)?;
            Ok(no_store_public(201, &created))
        }
        (FeedbackRoute::Vote(post_id), HttpMethod::Post) => {
            let uid = require_uid(ctx)?;
            pg_feedback::enforce_rate_limit("vote", uid, pg_feedback::VOTE_RATE_LIMIT, unix_timestamp_ms()).map_err(map_pg_rw_error)?;
            let (out_voted, vote_count) = pg_feedback::set_feedback_vote_checked(pool, post_id, uid, parse_vote_body(&req.body)?).map_err(map_pg_rw_error)?;
            Ok(no_store_public(201, &json!({ "voted": out_voted, "voteCount": vote_count })))
        }
        (FeedbackRoute::Progress(post_id), HttpMethod::Post) => {
            let uid = require_uid(ctx)?;
            pg_feedback::enforce_rate_limit("progress", uid, pg_feedback::PROGRESS_RATE_LIMIT, unix_timestamp_ms()).map_err(map_pg_rw_error)?;
            let updated = pg_feedback::update_feedback_progress_checked(pool, parse_progress_body(post_id, uid, &req.body)?).map_err(map_pg_rw_error)?;
            Ok(no_store_public(201, &updated))
        }
        _ => Err(ApiError::not_found("Not Found")),
    }
}

fn no_store_private(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

fn no_store_public(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn require_uid(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user.as_ref().map(|u| u.user_id.as_str()).ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn rate_limited_error(message: &str) -> ApiError {
    ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "message": message }))
}

fn enforce_user_rate_limit(storage: &dyn CoreStorage, prefix: &str, uid: &str, limit: usize) -> Result<(), ApiError> {
    let key = format!("fb:{prefix}:{uid}");
    if !storage.check_rate_limit(&key, limit, 10 * 60_000, unix_timestamp_ms()) {
        return Err(rate_limited_error("요청이 너무 잦아요. 잠시 후 다시 시도해 주세요."));
    }
    Ok(())
}

fn map_storage_error(err: StorageError) -> ApiError {
    match err {
        StorageError::NotFound(m) => ApiError::not_found(&m),
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        StorageError::Conflict { code, message, details } => ApiError::conflict(&code, &message, details),
        StorageError::Unavailable(m) => ApiError::new(503, json!({ "error": m })),
        other => ApiError::new(500, json!({ "error": other.to_string() })),
    }
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => {
            ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details)
        }
        PgRwError::RateLimited(m) => rate_limited_error(&m),
        PgRwError::Unavailable(msg) => { log_pg_rw_error("unavailable", &msg); database_unavailable_503("feedback") }
        PgRwError::InvalidConfig(msg) => { log_pg_rw_error("invalid_config", &msg); database_unavailable_503("feedback") }
    }
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!("{}", json!({ "level": "error", "event": "pg17_feedback_error", "kind": kind, "message": redacted }));
}

fn clean_text(raw: Option<&Value>) -> String {
    let Some(s) = raw.and_then(Value::as_str) else { return String::new(); };
    let unified = s.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = unified.trim();
    let (mut out, mut run) = (String::with_capacity(trimmed.len()), 0_u8);
    for ch in trimmed.chars() {
        if ch == '\n' { run += 1; if run <= 2 { out.push('\n'); } }
        else { run = 0; out.push(ch); }
    }
    out
}

fn parse_list_filter(req: &HttpRequest, ctx: &RequestContext) -> Result<FeedbackListFilter, ApiError> {
    let mine = req.query_first("mine") == Some("true");
    let viewer_id = ctx.auth_user.as_ref().map(|u| u.user_id.clone());
    if mine && viewer_id.is_none() { return Err(ApiError::unauthorized(None, "내 제보를 보려면 로그인해 주세요.")); }
    let category = match req.query_first("category") { Some(c @ ("bug" | "idea" | "request" | "question")) => c.to_string(), _ => "all".to_string() };
    let status = match req.query_first("status") { Some(s @ ("open" | "answered")) => s.to_string(), _ => "all".to_string() };
    let progress = match req.query_first("progress") { Some(p) if pg_feedback::is_valid_progress(p) => p.to_string(), _ => "all".to_string() };
    let limit = match req.query_first("limit") {
        Some(s) if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) => s.parse::<usize>().map(|n| if n > 0 { n.clamp(1, 50) } else { 20 }).unwrap_or(20),
        _ => 20,
    };
    let (cursor_ms, cursor_id) = match req.query_first("cursor") {
        None | Some("") => (None, None),
        Some(raw) => {
            let (ms, id) = pg_feedback::parse_cursor(raw).ok_or_else(|| ApiError::bad_request("페이지 정보가 만료되었어요. 목록을 새로고침해 주세요."))?;
            (Some(ms), Some(id))
        }
    };
    let raw_tag = req.query_first("tag").unwrap_or("").trim();
    let tag = pg_feedback::take_utf16_chars(&raw_tag.strip_prefix('#').unwrap_or(raw_tag).to_lowercase(), 20);
    let query = pg_feedback::take_utf16_chars(&req.query_first("q").unwrap_or("").trim().to_lowercase(), 200);
    Ok(FeedbackListFilter { category, status, progress, query, tag, cursor_ms, cursor_id, limit, viewer_id, mine, id: None })
}

fn parse_new_post_body(body_bytes: &[u8]) -> Result<NewFeedbackPostInput, ApiError> {
    let body: Value = serde_json::from_slice(body_bytes).map_err(|_| ApiError::bad_request("제보 내용을 확인해 주세요."))?;
    let obj = body.as_object().ok_or_else(|| ApiError::bad_request("제보 내용을 확인해 주세요."))?;
    let category = match obj.get("category") {
        None => "question",
        Some(Value::String(s)) if matches!(s.as_str(), "bug" | "idea" | "request" | "question") => s.as_str(),
        _ => return Err(ApiError::bad_request("올바른 제보 유형을 선택해 주세요.")),
    };
    let Some(raw_title) = obj.get("title").and_then(Value::as_str) else { return Err(ApiError::bad_request("제목과 내용을 입력해 주세요.")); };
    if obj.get("text").and_then(Value::as_str).is_none() { return Err(ApiError::bad_request("제목과 내용을 입력해 주세요.")); }
    let title: String = raw_title.split_whitespace().collect::<Vec<_>>().join(" ");
    let text = clean_text(obj.get("text"));
    if pg_feedback::utf16_len(raw_title.trim()) > 100 { return Err(ApiError::bad_request("제목은 100자 이하로 입력해 주세요.")); }
    if pg_feedback::utf16_len(&text) > 2000 { return Err(ApiError::bad_request("본문은 2000자 이하로 입력해 주세요.")); }
    if pg_feedback::utf16_len(&title) < 2 { return Err(ApiError::bad_request("제목은 2자 이상 입력해 주세요.")); }
    if pg_feedback::utf16_len(&text) < 5 { return Err(ApiError::bad_request("내용은 5자 이상 입력해 주세요.")); }
    let metadata = parse_feedback_metadata(obj.get("metadata"))?;
    let tags = pg_feedback::clean_feedback_tags(obj.get("tags"));
    Ok(NewFeedbackPostInput { category: category.to_string(), title, text, tags, metadata })
}

fn parse_feedback_metadata(raw: Option<&Value>) -> Result<Value, ApiError> {
    let Some(val) = raw else { return Ok(json!({})); };
    let map = val.as_object().ok_or_else(|| ApiError::bad_request("추가 정보를 확인해 주세요."))?;
    let mut out = serde_json::Map::new();
    if let Some(area) = map.get("area") {
        let Some(a) = area.as_str().filter(|s| matches!(*s, "studio" | "drawing" | "3d" | "assets" | "ai" | "account" | "other")) else {
            return Err(ApiError::bad_request("관련 기능을 선택해 주세요."));
        };
        out.insert("area".into(), Value::String(a.to_string()));
    }
    for key in ["steps", "expected", "actual"] {
        if let Some(v) = map.get(key) {
            if !v.is_string() { return Err(ApiError::bad_request("재현 정보를 텍스트로 입력해 주세요.")); }
            let cleaned = clean_text(Some(v));
            if pg_feedback::utf16_len(&cleaned) > 1200 { return Err(ApiError::bad_request("재현 정보는 항목당 1200자 이하로 입력해 주세요.")); }
            if !cleaned.is_empty() { out.insert(key.into(), Value::String(cleaned)); }
        }
    }
    if let Some(p) = map.get("path").and_then(Value::as_str).and_then(safe_feedback_path) {
        out.insert("path".into(), Value::String(p));
    }
    Ok(Value::Object(out))
}

fn safe_feedback_path(raw: &str) -> Option<String> {
    if pg_feedback::utf16_len(raw) > 1000 || !raw.starts_with('/') || raw.starts_with("//") || raw.contains('\\') { return None; }
    let path = raw.split(['?', '#']).next().unwrap_or("");
    let trimmed = path.strip_suffix('/').unwrap_or(path);
    matches!(
        trimmed,
        "" | "/studio" | "/studio/brushes" | "/studio/assets" | "/studio/templates" | "/studio/video"
            | "/studio/music" | "/brush-studio" | "/community" | "/feedback" | "/marketplace"
            | "/assets" | "/templates" | "/account" | "/login"
    ).then(|| path.to_string())
}

fn parse_new_reply_body(post_id: &str, uid: &str, body_bytes: &[u8]) -> Result<NewFeedbackReplyInput, ApiError> {
    let body: Value = serde_json::from_slice(body_bytes).map_err(|_| ApiError::bad_request("답변 내용을 입력해 주세요."))?;
    let obj = body.as_object().ok_or_else(|| ApiError::bad_request("답변 내용을 입력해 주세요."))?;
    let text = clean_text(obj.get("text"));
    if text.is_empty() { return Err(ApiError::bad_request("답변 내용을 입력해 주세요.")); }
    if pg_feedback::utf16_len(&text) > 1500 { return Err(ApiError::bad_request("답변은 1500자 이하로 입력해 주세요.")); }
    let parent_id = match obj.get("parentId") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if !s.is_empty() && s.len() <= 80 && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("상위 답변을 확인해 주세요.")),
    };
    Ok(NewFeedbackReplyInput { post_id: post_id.to_string(), parent_id, user_id: uid.to_string(), text })
}

fn parse_vote_body(body_bytes: &[u8]) -> Result<bool, ApiError> {
    let body: Value = serde_json::from_slice(body_bytes).map_err(|_| ApiError::bad_request("공감 여부를 확인해 주세요."))?;
    body.get("voted").and_then(Value::as_bool).ok_or_else(|| ApiError::bad_request("공감 여부를 확인해 주세요."))
}

fn parse_progress_body(post_id: &str, uid: &str, body_bytes: &[u8]) -> Result<FeedbackProgressUpdateInput, ApiError> {
    let body: Value = serde_json::from_slice(body_bytes).map_err(|_| ApiError::bad_request("처리 상태를 확인해 주세요."))?;
    let obj = body.as_object().ok_or_else(|| ApiError::bad_request("처리 상태를 확인해 주세요."))?;
    let Some(progress) = obj.get("progress").and_then(Value::as_str).filter(|p| pg_feedback::is_valid_progress(p)) else {
        return Err(ApiError::bad_request("처리 상태를 확인해 주세요."));
    };
    let Some(expected) = obj.get("expectedProgress").and_then(Value::as_str).filter(|p| pg_feedback::is_valid_progress(p)) else {
        return Err(ApiError::bad_request("처리 상태를 확인해 주세요."));
    };
    let note = clean_text(obj.get("note"));
    if !(2..=1000).contains(&pg_feedback::utf16_len(&note)) { return Err(ApiError::bad_request("처리 안내를 2~1000자로 입력해 주세요.")); }
    Ok(FeedbackProgressUpdateInput { post_id: post_id.to_string(), user_id: uid.to_string(), progress: progress.to_string(), note, expected_progress: expected.to_string() })
}

fn list_posts(req: &HttpRequest, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    Ok(no_store_private(200, &storage.list_feedback_posts(parse_list_filter(req, ctx)?).map_err(map_storage_error)?))
}

fn get_post(post_id: &str, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let viewer_id = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    Ok(no_store_private(200, &storage.get_feedback_post(post_id, viewer_id).map_err(map_storage_error)?))
}

fn create_post(req: &HttpRequest, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    enforce_user_rate_limit(storage, "post", uid, pg_feedback::POST_RATE_LIMIT)?;
    let entry = storage.create_feedback_post(uid, parse_new_post_body(&req.body)?, &format_iso8601_utc(unix_timestamp_ms())).map_err(map_storage_error)?;
    Ok(no_store_public(201, &entry))
}

fn list_replies(post_id: &str, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    Ok(no_store_public(200, &Value::Array(storage.list_feedback_replies(post_id).map_err(map_storage_error)?)))
}

fn create_reply(post_id: &str, req: &HttpRequest, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    enforce_user_rate_limit(storage, "reply", uid, pg_feedback::REPLY_RATE_LIMIT)?;
    let created = storage.create_feedback_reply(parse_new_reply_body(post_id, uid, &req.body)?, &format_iso8601_utc(unix_timestamp_ms())).map_err(map_storage_error)?;
    Ok(no_store_public(201, &created))
}

fn vote_post(post_id: &str, req: &HttpRequest, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    enforce_user_rate_limit(storage, "vote", uid, pg_feedback::VOTE_RATE_LIMIT)?;
    let (out_voted, vote_count) = storage.set_feedback_vote(post_id, uid, parse_vote_body(&req.body)?).map_err(map_storage_error)?;
    Ok(no_store_public(201, &json!({ "voted": out_voted, "voteCount": vote_count })))
}

fn change_progress(post_id: &str, req: &HttpRequest, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    enforce_user_rate_limit(storage, "progress", uid, pg_feedback::PROGRESS_RATE_LIMIT)?;
    let updated = storage.update_feedback_progress(parse_progress_body(post_id, uid, &req.body)?, &format_iso8601_utc(unix_timestamp_ms())).map_err(map_storage_error)?;
    Ok(no_store_public(201, &updated))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::parse_request_target;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::net::TcpListener;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest { method, raw_target: target.into(), path, normalized_lower_path, raw_query, query, headers: vec![], body: Bytes::from(serde_json::to_vec(&body).unwrap()) }
    }

    fn ctx_for(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-fb-test".into(),
            auth_user: uid.map(|id| VerifiedSession { user_id: id.into(), session_version: 1, expires_at_ms: u64::MAX }),
            auth_source: None,
        }
    }

    #[test]
    fn matches_all_feedback_paths_with_trailing_slash_trimming() {
        for p in [
            "/api/feedback/posts", "/api/feedback/posts/", "/api/feedback/posts///",
            "/api/feedback/posts/abc-123", "/api/feedback/posts/abc-123/",
            "/api/feedback/posts/abc-123/replies", "/api/feedback/posts/abc-123/replies/",
            "/api/feedback/posts/abc-123/vote", "/api/feedback/posts/abc-123/vote/",
            "/api/feedback/posts/abc-123/progress", "/api/feedback/posts/abc-123/progress///",
        ] {
            assert!(matches_path(p), "expected match for {p}");
        }
        for p in ["/api/feedback", "/api/feedback/post", "/api/feedback/posts/abc/other", "/api/feedback/posts/abc/replies/extra", "/api/feedback/posts//replies"] {
            assert!(!matches_path(p), "expected no match for {p}");
        }
    }

    #[test]
    fn maps_pg_rw_errors_and_redacts_database_unavailable() {
        let conflict = map_pg_rw_error(PgRwError::Conflict { code: Some(pg_feedback::PROGRESS_CONFLICT_CODE.into()), message: "충돌".into(), details: None });
        assert_eq!((conflict.status, conflict.body["code"].as_str()), (409, Some("PROGRESS_CONFLICT")));
        let unavail = map_pg_rw_error(PgRwError::Unavailable(concat!("postgres", "://", "fb:superSecret@db:5432/app SELECT * FROM feedback_post").into()));
        assert_eq!((unavail.status, unavail.body["code"].as_str(), unavail.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("feedback")));
        let text = unavail.body.to_string();
        assert!(!text.contains("superSecret") && !text.contains("SELECT"));
    }

    #[test]
    fn handles_fallback_and_pg17_closed_port_redaction() {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test");
        let (anon, user) = (ctx_for(None), ctx_for(Some("u-1")));
        assert_eq!(handle_with_state(&make_req(HttpMethod::Get, "/api/feedback/posts?mine=true", json!({})), &anon, &state).err().unwrap().status, 401);
        assert_eq!(handle_with_state(&make_req(HttpMethod::Get, "/api/feedback/posts/", json!({})), &anon, &state).unwrap().unwrap().status, 200);

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://fb:hiddenPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: PgConnectionMode::Direct, extra_ca_paths: vec![], cert_sha256_pin: None,
        }).unwrap();
        let err = dispatch_pg17(FeedbackRoute::Collection, &make_req(HttpMethod::Get, "/api/feedback/posts", json!({})), &user, &pool).err().unwrap();
        assert_eq!((err.status, err.body["code"].as_str(), err.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("feedback")));
        assert!(!err.body.to_string().contains("hiddenPw"));

        let mut pg_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        pg_cfg.rust_pg17_domains.insert("feedback".into());
        let no_pool_state = CoreState::with_storage(pg_cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
        let missing = handle_with_state(&make_req(HttpMethod::Get, "/api/feedback/posts", json!({})), &anon, &no_pool_state)
            .err().expect("must fail closed 503 when pg_rw absent");
        assert_eq!((missing.status, missing.body["code"].as_str(), missing.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("feedback")));
    }

    #[test]
    fn treats_empty_cursor_as_none_and_uses_utf16_length_boundaries() {
        let anon = ctx_for(None);
        let filter = parse_list_filter(&make_req(HttpMethod::Get, "/api/feedback/posts?cursor=", json!({})), &anon).unwrap();
        assert_eq!((filter.cursor_ms, filter.cursor_id), (None, None));
        assert_eq!(parse_list_filter(&make_req(HttpMethod::Get, "/api/feedback/posts?cursor=%20", json!({})), &anon).err().unwrap().status, 400);
        let over_title = format!("{}😀", "a".repeat(99));
        let ok_title = format!("{}😀", "a".repeat(98));
        assert_eq!(parse_new_post_body(&serde_json::to_vec(&json!({ "title": over_title, "text": "hello" })).unwrap()).err().unwrap().status, 400);
        assert!(parse_new_post_body(&serde_json::to_vec(&json!({ "title": ok_title, "text": "hello" })).unwrap()).is_ok());
        assert!(parse_new_post_body(&serde_json::to_vec(&json!({ "title": "😀", "text": "hello" })).unwrap()).is_ok());
        let over_text = format!("{}😀", "a".repeat(1999));
        assert_eq!(parse_new_post_body(&serde_json::to_vec(&json!({ "title": "제목", "text": over_text })).unwrap()).err().unwrap().status, 400);
        let over_note = format!("{}😀", "a".repeat(999));
        assert_eq!(parse_progress_body("p1", "u1", &serde_json::to_vec(&json!({ "progress": "planned", "expectedProgress": "received", "note": over_note })).unwrap()).err().unwrap().status, 400);
        assert!(parse_progress_body("p1", "u1", &serde_json::to_vec(&json!({ "progress": "planned", "expectedProgress": "received", "note": "😀" })).unwrap()).is_ok());
    }
}
