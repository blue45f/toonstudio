//! Creator-owned promotion feed, comment threads and moderator queue.
mod comments;
use super::domain_users::Profiles;
mod validation;
use super::{
    creator_studio_store::parse_json,
    domain_store::{run_ledger, Ledger},
    CoreState,
};
use crate::{
    crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms},
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    pg_rw::{promotion as pg_promo, PgRwError, PgRwPool},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Mutex;
use validation::{payload, text};

#[derive(Serialize, Deserialize, Default)]
pub(super) struct Feed {
    posts: BTreeMap<String, Post>,
}
#[derive(Serialize, Deserialize)]
struct Report {
    reason: String,
    created: u64,
}
#[derive(Serialize, Deserialize)]
struct Post {
    id: String,
    owner: String,
    created: u64,
    updated: u64,
    version: u64,
    data: Value,
    hidden: bool,
    archived: bool,
    bookmarks: BTreeSet<String>,
    comments: Vec<comments::Comment>,
    reports: BTreeMap<String, Report>,
}
impl Ledger for Feed {
    const NAME: &'static str = "promotion";
    fn valid(&self) -> bool {
        self.posts.iter().all(|(id, p)| {
            p.id == *id && !p.owner.is_empty() && p.version > 0 && payload(&p.data).is_ok()
        })
    }
}
#[derive(Clone, Copy)]
struct Viewer<'a> {
    id: &'a str,
    staff: bool,
}
fn unauthorized() -> ApiError {
    ApiError::unauthorized(None, "로그인이 필요해요.")
}
fn missing() -> ApiError {
    ApiError::not_found("게시물을 찾을 수 없어요.")
}
fn conflict(message: &str) -> ApiError {
    ApiError::new(409, json!({"message":message}))
}
fn flag(v: &Value, message: &str) -> Result<bool, ApiError> {
    v.as_bool().ok_or_else(|| ApiError::bad_request(message))
}
fn author(db: &Profiles, id: &str, fallback: &str) -> Value {
    let name = db.get(id).and_then(|u| u.name.as_ref());
    json!({"id":id,"name":name.map_or(fallback,String::as_str)})
}
// Controller quotas include failed requests and are deliberately not rolled
// back with domain mutations. Publish limits below are durable across restarts.
#[derive(Default)]
pub(super) struct Quotas(Mutex<HashMap<(&'static str, String), Vec<u64>>>);
impl Quotas {
    fn check(&self, action: &'static str, id: &str) -> Result<(), ApiError> {
        let now = unix_timestamp_ms();
        let mut buckets = self
            .0
            .lock()
            .map_err(|_| database_unavailable_503(Feed::NAME))?;
        let key = (action, id.into());
        if buckets.len() >= 10000 && !buckets.contains_key(&key) {
            let oldest = buckets
                .iter()
                .min_by_key(|(_, times)| times.last())
                .map(|(k, _)| k.clone());
            if let Some(k) = oldest {
                buckets.remove(&k);
            }
        }
        let times = buckets.entry(key).or_default();
        times.retain(|t| now.saturating_sub(*t) < 600000);
        if times.len() >= 30 {
            return Err(ApiError::new(
                429,
                json!({"message":"요청이 너무 잦아요. 잠시 후 다시 시도해 주세요."}),
            ));
        }
        times.push(now);
        Ok(())
    }
}
impl Post {
    fn visible(&self) -> bool {
        !self.archived && !self.hidden
    }
    fn accessible(&self, viewer: Viewer) -> bool {
        self.visible() || self.owner == viewer.id || viewer.staff
    }
    fn view(&self, viewer: Viewer, db: &Profiles) -> Value {
        let mut v = self.data.clone();
        v["id"] = json!(self.id);
        v["author"] = author(db, &self.owner, "작가");
        v["version"] = json!(self.version);
        v["hidden"] = json!(self.hidden);
        v["archived"] = json!(self.archived);
        v["saved"] = json!(self.bookmarks.contains(viewer.id));
        v["createdAt"] = json!(format_iso8601_utc(self.created));
        v["updatedAt"] = json!(format_iso8601_utc(self.updated));
        v
    }
    fn touch(&mut self) {
        self.updated = unix_timestamp_ms();
        self.version += 1;
    }
}
impl Feed {
    fn list(
        &self,
        viewer: Viewer,
        state: &CoreState,
        req: &HttpRequest,
    ) -> Result<Value, ApiError> {
        let mine = req.query_first("mine") == Some("true");
        let saved = req.query_first("saved") == Some("true");
        if (mine || saved) && viewer.id.is_empty() {
            return Err(unauthorized());
        }
        let filters = validation::filters(req)?;
        let q = text(&json!(req.query_first("q")));
        if q.encode_utf16().count() > 100 {
            return Err(ApiError::bad_request(
                "검색어는 100자 이내로 입력해 주세요.",
            ));
        }
        let q = q.to_lowercase();
        let cursor = req
            .query_first("cursor")
            .filter(|s| !s.is_empty())
            .map(|s| {
                validation::cursor(s)
                    .ok_or_else(|| ApiError::bad_request("페이지 정보가 올바르지 않아요."))
            })
            .transpose()?;
        let mut posts: Vec<_> = self
            .posts
            .values()
            .filter(|p| {
                let visible = if mine {
                    p.owner == viewer.id
                } else {
                    p.visible()
                };
                visible
                    && (!saved || p.bookmarks.contains(viewer.id))
                    && cursor.is_none_or(|c| (p.created, p.id.as_str()) < c)
                    && filters.iter().all(|(k, v)| p.data[*k] == *v)
                    && (q.is_empty()
                        || ["title", "seriesTitle"].iter().any(|k| {
                            p.data[*k]
                                .as_str()
                                .is_some_and(|s| s.to_lowercase().contains(&q))
                        })
                        || p.data["tags"].to_string().to_lowercase().contains(&q))
            })
            .collect();
        posts.sort_unstable_by_key(|p| std::cmp::Reverse((p.created, &p.id)));
        let more = posts.len() > 20;
        let next =
            more.then(|| format!("{}|{}", format_iso8601_utc(posts[19].created), posts[19].id));
        let profiles =
            state.domain_profiles(posts.iter().take(20).map(|p| p.owner.as_str()), false)?;
        let items: Vec<_> = posts
            .into_iter()
            .take(20)
            .map(|p| p.view(viewer, &profiles))
            .collect();
        Ok(json!({"items":items,"hasMore":more,"nextCursor":next,"canModerate":viewer.staff}))
    }
    fn create(&mut self, owner: &str, input: &Value) -> Result<Value, ApiError> {
        let data = payload(input)?;
        let now = unix_timestamp_ms();
        let mine = self.posts.values().filter(|p| p.owner == owner);
        if mine.clone().count() >= 100
            || mine
                .filter(|p| now.saturating_sub(p.created) <= 86400000)
                .count()
                >= 5
        {
            return Err(ApiError::new(
                429,
                json!({"message":"홍보는 하루 5개, 계정당 총 100개까지 등록할 수 있어요. 기존 글을 수정해 주세요."}),
            ));
        }
        let id = random_uuid_v4();
        self.posts.insert(
            id.clone(),
            Post {
                id: id.clone(),
                owner: owner.to_owned(),
                created: now,
                updated: now,
                version: 1,
                data,
                hidden: false,
                archived: false,
                bookmarks: Default::default(),
                reports: Default::default(),
                comments: vec![],
            },
        );
        Ok(json!({"id":id}))
    }
    fn edit(
        &mut self,
        id: &str,
        owner: &str,
        input: &Value,
        archive: bool,
    ) -> Result<Value, ApiError> {
        let version = input["version"]
            .as_u64()
            .filter(|v| (1..=9007199254740991).contains(v))
            .ok_or_else(|| ApiError::bad_request("수정 버전을 확인해 주세요."))?;
        let data = if archive {
            Value::Bool(flag(&input["archived"], "보관 상태를 확인해 주세요.")?)
        } else {
            payload(input)?
        };
        let post = self
            .posts
            .get_mut(id)
            .filter(|p| p.owner == owner && p.version == version)
            .ok_or_else(|| {
                conflict("다른 곳에서 변경됐거나 수정 권한이 없어요. 최신 글을 다시 열어 주세요.")
            })?;
        if archive {
            post.archived = data == true;
        } else {
            post.data = data;
        }
        post.touch();
        Ok(json!({"id":id,"version":post.version}))
    }
    fn reports(&self) -> Value {
        let mut reports: Vec<_> = self
            .posts
            .values()
            .flat_map(|p| p.reports.values().map(move |r| (p, r)))
            .collect();
        reports.sort_by_key(|(_, r)| std::cmp::Reverse(r.created));
        Value::Array(
            reports
                .into_iter()
                .take(100)
                .map(|(p, r)| {
                    json!({
                        "postId": p.id,
                        "title": p.data["title"],
                        "reason": r.reason,
                        "createdAt": format_iso8601_utc(r.created),
                        "hidden": p.hidden
                    })
                })
                .collect(),
        )
    }
    fn post(&mut self, id: &str, viewer: Viewer) -> Result<&mut Post, ApiError> {
        self.posts
            .get_mut(id)
            .filter(|p| p.accessible(viewer))
            .ok_or_else(missing)
    }
}

fn promotion_segments<'a>(lower: &'a str, orig: &'a str) -> Option<Vec<&'a str>> {
    let lp: Vec<&str> = lower.trim_end_matches('/').split('/').collect();
    if lp.len() < 4 || !lp[0].is_empty() || !lp[1].eq_ignore_ascii_case("api") || !lp[2].eq_ignore_ascii_case("promotions") {
        return None;
    }
    let op: Vec<&str> = orig.trim_end_matches('/').split('/').collect();
    let use_orig = op.len() == lp.len() && op[0].is_empty() && op[1].eq_ignore_ascii_case("api") && op[2].eq_ignore_ascii_case("promotions");
    Some(if use_orig { op[3..].to_vec() } else { lp[3..].to_vec() })
}

pub fn matches_path(path: &str) -> bool {
    let Some(segs) = promotion_segments(path, path) else { return false; };
    let eq = |s: &str, kw: &str| s.eq_ignore_ascii_case(kw);
    match segs.as_slice() {
        [seg] => eq(seg, "posts") || eq(seg, "reports"),
        [p, id] => eq(p, "posts") && !id.is_empty(),
        [p, id, tail] => eq(p, "posts") && !id.is_empty() && ["archive", "visibility", "bookmark", "reports", "comments"].iter().any(|kw| eq(tail, kw)),
        [p, id, c, cid] => eq(p, "posts") && !id.is_empty() && eq(c, "comments") && !cid.is_empty(),
        [p, id, c, cid, l] => eq(p, "posts") && !id.is_empty() && eq(c, "comments") && !cid.is_empty() && eq(l, "like"),
        _ => false,
    }
}

enum RouteAction<'a> {
    List, Detail(&'a str), Reports, Create, Update(&'a str), Archive(&'a str), Visibility(&'a str),
    Bookmark(&'a str), Report(&'a str), CreateComment(&'a str), UpdateComment(&'a str, &'a str),
    DeleteComment(&'a str, &'a str), ToggleCommentLike(&'a str, &'a str),
}

fn match_pg17_route<'a>(req: &'a HttpRequest) -> Option<RouteAction<'a>> {
    let lower = promotion_segments(&req.normalized_lower_path, &req.normalized_lower_path)?;
    let orig = promotion_segments(&req.normalized_lower_path, &req.path)?;
    let id_at = |i: usize| orig.get(i).copied().unwrap_or(lower[i]);
    use HttpMethod::{Delete, Get, Head, Patch, Post};
    match (&req.method, lower.as_slice()) {
        (Get | Head, ["posts"]) => Some(RouteAction::List),
        (Get | Head, ["posts", id]) if !id.is_empty() => Some(RouteAction::Detail(id_at(1))),
        (Get | Head, ["reports"]) => Some(RouteAction::Reports),
        (Post, ["posts"]) => Some(RouteAction::Create),
        (Patch, ["posts", id]) if !id.is_empty() => Some(RouteAction::Update(id_at(1))),
        (Patch, ["posts", id, "archive"]) if !id.is_empty() => Some(RouteAction::Archive(id_at(1))),
        (Patch, ["posts", id, "visibility"]) if !id.is_empty() => Some(RouteAction::Visibility(id_at(1))),
        (Post, ["posts", id, "bookmark"]) if !id.is_empty() => Some(RouteAction::Bookmark(id_at(1))),
        (Post, ["posts", id, "reports"]) if !id.is_empty() => Some(RouteAction::Report(id_at(1))),
        (Post, ["posts", id, "comments"]) if !id.is_empty() => Some(RouteAction::CreateComment(id_at(1))),
        (Patch, ["posts", id, "comments", cid]) if !id.is_empty() && !cid.is_empty() => Some(RouteAction::UpdateComment(id_at(1), id_at(3))),
        (Delete, ["posts", id, "comments", cid]) if !id.is_empty() && !cid.is_empty() => Some(RouteAction::DeleteComment(id_at(1), id_at(3))),
        (Post, ["posts", id, "comments", cid, "like"]) if !id.is_empty() && !cid.is_empty() => Some(RouteAction::ToggleCommentLike(id_at(1), id_at(3))),
        _ => None,
    }
}

pub fn handle_with_state(req: &HttpRequest, ctx: &RequestContext, state: &CoreState) -> Result<Option<HttpResponse>, ApiError> {
    if !state.uses_pg17_direct("promotion") {
        if state.config.is_pg17_domain_enabled("promotion") {
            if match_pg17_route(req).is_none() {
                return Ok(None);
            }
            return Err(database_unavailable_503("promotion"));
        }
        return handle(req, ctx, state);
    }
    let Some(action) = match_pg17_route(req) else { return Ok(None); };
    let Some(pool) = state.pg_rw.as_deref() else { return Err(database_unavailable_503("promotion")); };
    dispatch_pg17(req, ctx, pool, action).map(Some)
}

fn require_pg17_actor(ctx: &RequestContext, action: &str) -> Result<String, ApiError> {
    let uid = ctx.auth_user.as_ref().map(|u| u.user_id.as_str()).filter(|s| !s.is_empty()).ok_or_else(unauthorized)?;
    pg_promo::enforce_action_quota(action, uid).map_err(map_pg_rw_error)?;
    Ok(uid.to_string())
}

fn parse_version(input: &Value) -> Result<u64, ApiError> {
    input["version"].as_u64().filter(|v| (1..=9_007_199_254_740_991).contains(v)).ok_or_else(|| ApiError::bad_request("수정 버전을 확인해 주세요."))
}

fn parse_list_query(req: &HttpRequest, viewer: Option<&str>) -> Result<pg_promo::PostListQuery, ApiError> {
    let mut query = pg_promo::PostListQuery {
        mine: req.query_first("mine") == Some("true"),
        saved: req.query_first("saved") == Some("true"),
        ..Default::default()
    };
    if (query.mine || query.saved) && viewer.is_none() {
        return Err(ApiError::unauthorized(None, "로그인 후 내 게시물과 저장 목록을 볼 수 있어요."));
    }
    for (k, v) in validation::filters(req)? {
        match k { "kind" => query.kind = Some(v.into()), "stage" => query.stage = Some(v.into()), "genre" => query.genre = Some(v.into()), _ => {} }
    }
    let q = text(&json!(req.query_first("q")));
    if q.encode_utf16().count() > 100 {
        return Err(ApiError::bad_request("검색어는 100자 이내로 입력해 주세요."));
    }
    if !q.is_empty() { query.search = Some(q); }
    if let Some(raw_cursor) = req.query_first("cursor").filter(|s| !s.is_empty()) {
        let (ms, id) = validation::cursor(raw_cursor).ok_or_else(|| ApiError::bad_request("페이지 정보가 올바르지 않아요."))?;
        query.cursor = Some(pg_promo::PostCursor { created_at_iso: format_iso8601_utc(ms), id: id.to_owned() });
    }
    Ok(query)
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "code": "RATE_LIMITED", "message": m })),
        PgRwError::Unavailable(msg) | PgRwError::InvalidConfig(msg) => {
            let redacted = crate::pg_tls::redact_pg_error_text(&msg, "");
            eprintln!("{}", json!({ "level": "error", "event": "pg17_promotion_error", "message": redacted }));
            database_unavailable_503("promotion")
        }
    }
}

fn dispatch_pg17(req: &HttpRequest, ctx: &RequestContext, pool: &PgRwPool, action: RouteAction<'_>) -> Result<HttpResponse, ApiError> {
    let viewer = ctx.auth_user.as_ref().map(|u| u.user_id.as_str()).filter(|s| !s.is_empty());
    let (status, cache_private, value) = match action {
        RouteAction::List => (200, true, pg_promo::list_posts(pool, viewer, parse_list_query(req, viewer)?).map_err(map_pg_rw_error)?),
        RouteAction::Detail(id) => (200, true, pg_promo::get_post_detail(pool, id, viewer).map_err(map_pg_rw_error)?),
        RouteAction::Reports => {
            let uid = require_pg17_actor(ctx, "moderation-list")?;
            (200, true, pg_promo::list_reports(pool, &uid).map_err(map_pg_rw_error)?)
        }
        RouteAction::Create => {
            let uid = require_pg17_actor(ctx, "publish")?;
            let data = payload(&parse_json(req)?)?;
            (201, false, pg_promo::create_post(pool, &uid, data).map_err(map_pg_rw_error)?)
        }
        RouteAction::Update(id) => {
            let uid = require_pg17_actor(ctx, "edit")?;
            let input = parse_json(req)?;
            (200, false, pg_promo::update_post(pool, id, &uid, parse_version(&input)?, payload(&input)?).map_err(map_pg_rw_error)?)
        }
        RouteAction::Archive(id) => {
            let uid = require_pg17_actor(ctx, "archive")?;
            let input = parse_json(req)?;
            let archived = flag(&input["archived"], "보관 상태를 확인해 주세요.")?;
            (200, false, pg_promo::archive_post(pool, id, &uid, parse_version(&input)?, archived).map_err(map_pg_rw_error)?)
        }
        RouteAction::Visibility(id) => {
            let uid = require_pg17_actor(ctx, "moderation")?;
            let hidden = parse_json(req)?["hidden"].as_bool();
            (200, false, pg_promo::moderate_visibility(pool, id, &uid, hidden).map_err(map_pg_rw_error)?)
        }
        RouteAction::Bookmark(id) => {
            let uid = require_pg17_actor(ctx, "bookmark")?;
            let saved = flag(&parse_json(req)?["saved"], "저장 여부를 확인해 주세요.")?;
            (201, false, pg_promo::set_bookmark(pool, id, &uid, saved).map_err(map_pg_rw_error)?)
        }
        RouteAction::Report(id) => {
            let uid = require_pg17_actor(ctx, "report")?;
            let reason = text(&parse_json(req)?["reason"]);
            if !(10..=1000).contains(&reason.encode_utf16().count()) {
                return Err(ApiError::bad_request("신고 사유는 10~1000자로 입력해 주세요."));
            }
            (201, false, pg_promo::report_post(pool, id, &uid, reason).map_err(map_pg_rw_error)?)
        }
        RouteAction::CreateComment(id) => {
            let uid = require_pg17_actor(ctx, "comment")?;
            let input = parse_json(req)?;
            let parent_id = pg_promo::parse_comment_parent_id(&input["parentId"]).map_err(map_pg_rw_error)?;
            (201, false, pg_promo::add_comment(pool, id, &uid, text(&input["text"]), parent_id).map_err(map_pg_rw_error)?)
        }
        RouteAction::UpdateComment(id, cid) => {
            let uid = require_pg17_actor(ctx, "edit-comment")?;
            let body = text(&parse_json(req)?["text"]);
            (200, false, pg_promo::update_comment(pool, id, cid, &uid, body).map_err(map_pg_rw_error)?)
        }
        RouteAction::DeleteComment(id, cid) => {
            let uid = require_pg17_actor(ctx, "delete-comment")?;
            (200, false, pg_promo::delete_comment(pool, id, cid, &uid).map_err(map_pg_rw_error)?)
        }
        RouteAction::ToggleCommentLike(id, cid) => {
            let uid = require_pg17_actor(ctx, "like-comment")?;
            (201, false, pg_promo::toggle_comment_like(pool, id, cid, &uid).map_err(map_pg_rw_error)?)
        }
    };
    let mut res = HttpResponse::json(status, &value);
    if cache_private { res.set_header("Cache-Control", "private, no-store"); }
    Ok(res)
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(path) = req.normalized_lower_path.strip_prefix("/api/promotions/") else {
        return Ok(None);
    };
    let parts: Vec<_> = path.split('/').collect();
    use HttpMethod::{Delete, Get, Head, Patch, Post};
    let (action, id, comment) = match (&req.method, parts.as_slice()) {
        (Get | Head, ["posts"]) => ("list", "", ""),
        (Get | Head, ["posts", id]) => ("detail", *id, ""),
        (Get | Head, ["reports"]) => ("moderation-list", "", ""),
        (Post, ["posts"]) => ("publish", "", ""),
        (Patch, ["posts", id]) => ("edit", *id, ""),
        (Patch, ["posts", id, "archive"]) => ("archive", *id, ""),
        (Patch, ["posts", id, "visibility"]) => ("moderation", *id, ""),
        (Post, ["posts", id, "bookmark"]) => ("bookmark", *id, ""),
        (Post, ["posts", id, "reports"]) => ("report", *id, ""),
        (Post, ["posts", id, "comments"]) => ("comment", *id, ""),
        (Patch, ["posts", id, "comments", cid]) => ("edit-comment", *id, *cid),
        (Delete, ["posts", id, "comments", cid]) => ("delete-comment", *id, *cid),
        (Post, ["posts", id, "comments", cid, "like"]) => ("like-comment", *id, *cid),
        _ => return Err(ApiError::not_found("Cannot handle route")),
    };
    let db = state.storage.as_ref();
    if !db.is_ready() {
        return Err(database_unavailable_503(Feed::NAME));
    }
    let user = state.domain_actor(ctx)?;
    let viewer = Viewer {
        id: user.as_ref().map_or("", |u| u.id.as_str()),
        staff: user.as_ref().is_some_and(|u| u.staff()),
    };
    if !matches!(action, "list" | "detail") {
        if viewer.id.is_empty() {
            return Err(unauthorized());
        }
        state.promotion_quotas.check(action, viewer.id)?;
    }
    if matches!(action, "moderation" | "moderation-list") && !viewer.staff {
        return Err(ApiError::forbidden("운영자 권한이 필요해요."));
    }
    let read = req.method.is_read_only();
    let input = if read || matches!(action, "like-comment" | "delete-comment") {
        Value::Null
    } else {
        parse_json(req)?
    };
    let profiles = if matches!(action, "comment" | "edit-comment") {
        state.domain_profiles([viewer.id], false)?
    } else {
        Profiles::default()
    };
    let value = run_ledger(state, &state.promotions, read, |feed| match action {
        "list" => feed.list(viewer, state, req),
        "detail" => {
            let p = feed.post(id, viewer)?;
            let thread = p.thread();
            let profiles = state.domain_profiles(
                std::iter::once(p.owner.as_str()).chain(thread.iter().map(|c| c.owner.as_str())),
                false,
            )?;
            let comments: Vec<_> = thread
                .iter()
                .map(|c| c.view(id, viewer, &profiles))
                .collect();
            Ok(json!({
                "post": p.view(viewer,&profiles),
                "canManage": viewer.id==p.owner,
                "canModerate": viewer.staff,
                "comments": comments
            }))
        }
        "publish" => feed.create(viewer.id, &input),
        "edit" | "archive" => feed.edit(id, viewer.id, &input, action == "archive"),
        "moderation-list" => Ok(feed.reports()),
        "moderation" => {
            let hidden = flag(&input["hidden"], "공개 상태를 확인해 주세요.")?;
            let p = feed.post(id, viewer)?;
            p.hidden = hidden;
            p.touch();
            Ok(json!({"hidden":hidden}))
        }
        "bookmark" => {
            let saved = flag(&input["saved"], "저장 여부를 확인해 주세요.")?;
            let p = feed.post(id, viewer)?;
            if saved {
                p.bookmarks.insert(viewer.id.into());
            } else {
                p.bookmarks.remove(viewer.id);
            }
            Ok(json!({"saved":saved}))
        }
        "report" => {
            let reason = text(&input["reason"]);
            if !(10..=1000).contains(&reason.encode_utf16().count()) {
                return Err(ApiError::bad_request(
                    "신고 사유는 10~1000자로 입력해 주세요.",
                ));
            }
            feed.post(id, viewer)?
                .reports
                .entry(viewer.id.into())
                .or_insert_with(|| Report {
                    reason,
                    created: unix_timestamp_ms(),
                });
            Ok(json!({"reported":true}))
        }
        "comment" => feed.post(id, viewer)?.comment(viewer, &profiles, &input),
        "edit-comment" => feed
            .post(id, viewer)?
            .edit_comment(viewer, &profiles, comment, &input),
        "like-comment" => feed.post(id, viewer)?.like(viewer, comment),
        "delete-comment" => feed.post(id, viewer)?.delete(viewer, comment),
        _ => Err(ApiError::not_found("Cannot handle route")),
    })?;
    let mut res = HttpResponse::json(if req.method == Post { 201 } else { 200 }, &value);
    if read {
        res.set_header("Cache-Control", "private, no-store");
    }
    Ok(Some(res))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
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

    #[test]
    fn matches_all_thirteen_promotion_paths_with_trailing_slash_and_case_preservation() {
        for p in [
            "/api/promotions/posts", "/api/promotions/posts/", "/api/promotions/posts/p-1", "/api/promotions/posts/p-1/",
            "/api/promotions/reports", "/api/promotions/reports/", "/api/promotions/posts/p-1/archive",
            "/api/promotions/posts/p-1/visibility/", "/api/promotions/posts/p-1/bookmark", "/api/promotions/posts/p-1/reports",
            "/api/promotions/posts/p-1/comments", "/api/promotions/posts/p-1/comments/c-1/",
            "/api/promotions/posts/p-1/comments/c-1/like", "/API/Promotions/Posts/AbC-1/Comments/XyZ-2/Like/",
        ] {
            assert!(matches_path(p), "expected match for {p}");
        }
        for p in ["/api/promotions", "/api/promotions/", "/api/promotions/unknown", "/api/promotions/posts//archive", "/api/promotions/posts/p-1/extra", "/api/promotions/posts/p-1/comments/c-1/extra"] {
            assert!(!matches_path(p), "expected no match for {p}");
        }
        let req = make_req(HttpMethod::Post, "/API/Promotions/posts/AbC-1/comments/XyZ-2/like/", json!({}));
        assert!(matches!(match_pg17_route(&req), Some(RouteAction::ToggleCommentLike("AbC-1", "XyZ-2"))));
    }

    #[test]
    fn redacts_pg_errors_and_delegates_when_pg17_direct_disabled() {
        let unavail = map_pg_rw_error(PgRwError::Unavailable(concat!("postgres", "://", "u:superSecret@db:5432/app SELECT * FROM creator_promotion_post").into()));
        assert_eq!((unavail.status, unavail.body["code"].as_str(), unavail.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("promotion")));
        assert!(!unavail.body.to_string().contains("superSecret") && !unavail.body.to_string().contains("SELECT"));

        let cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("mixed".into()),
            "LEGACY_API_UPSTREAM_URL" => Some("http://127.0.0.1:49999".into()),
            _ => None,
        }).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        assert!(!state.uses_pg17_direct("promotion"));
        let anon_ctx = RequestContext { request_id: "req-anon".into(), auth_user: None, auth_source: None };
        let list_res = handle_with_state(&make_req(HttpMethod::Get, "/api/promotions/posts", json!({})), &anon_ctx, &state).unwrap().unwrap();
        assert_eq!(list_res.status, 200);
        let ResponseBody::Bytes(body) = list_res.body else { panic!("expected bytes body"); };
        assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["items"], json!([]));

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://u:hiddenPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: PgConnectionMode::Direct, extra_ca_paths: vec![], cert_sha256_pin: None,
        }).unwrap();
        let user_ctx = RequestContext { request_id: "req-u".into(), auth_user: Some(VerifiedSession { user_id: "user-1".into(), session_version: 1, expires_at_ms: u64::MAX }), auth_source: None };
        let err = dispatch_pg17(&make_req(HttpMethod::Get, "/api/promotions/posts", json!({})), &user_ctx, &pool, RouteAction::List)
            .err()
            .expect("expected 503");
        assert_eq!(err.status, 503);
        assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
        assert!(!err.body.to_string().contains("hiddenPw"));

        let mut pg_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        pg_cfg.rust_pg17_domains.insert("promotion".into());
        let no_pool_state = CoreState::with_storage(pg_cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
        assert!(handle_with_state(&make_req(HttpMethod::Get, "/api/promotions/unknown", json!({})), &anon_ctx, &no_pool_state).unwrap().is_none());
        let missing = handle_with_state(&make_req(HttpMethod::Get, "/api/promotions/posts", json!({})), &anon_ctx, &no_pool_state)
            .err().expect("must fail closed 503 when pg_rw absent");
        assert_eq!((missing.status, missing.body["code"].as_str(), missing.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("promotion")));
    }
}
