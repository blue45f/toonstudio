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
