//! 기업 인증과 제안 권한 검사는 같은 원장 트랜잭션에서 수행한다.
mod dto;
mod holdings;
mod pg17;
use super::{
    creator_studio_store::{no_store_json, parse_json},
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
use std::{collections::HashSet, net::IpAddr};

fn bad(msg: &str) -> ApiError {
    ApiError::bad_request(msg)
}
const REVIEW: &[&str] = &["draft", "pending", "verified", "rejected"];
const STATUS: &[&str] = &["new", "reviewing", "accepted", "declined", "withdrawn"];
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Ecosystem {
    // 갱신 순으로 저장한다. 제안만 생성 순서를 유지한다.
    preferences: Vec<Value>,
    profiles: Vec<Value>,
    proposals: Vec<Value>,
    books: Vec<Value>,
}
impl Ledger for Ecosystem {
    const NAME: &'static str = "creator_ecosystem";
    fn valid(&self) -> bool {
        fn unique(rows: &[Value], key: &str) -> bool {
            let mut seen = HashSet::new();
            rows.iter().all(|r| {
                r[key]
                    .as_str()
                    .is_some_and(|id| !id.is_empty() && seen.insert(id))
                    && r["createdAt"].is_string()
                    && r["updatedAt"].is_string()
            })
        }
        unique(&self.preferences, "userId")
            && unique(&self.profiles, "userId")
            && unique(&self.proposals, "id")
            && unique(&self.books, "id")
            && self.books.iter().all(|r| r["userId"].is_string())
            && self.profiles.iter().all(|r| {
                r["verificationStatus"]
                    .as_str()
                    .is_some_and(|s| REVIEW.contains(&s))
            })
            && self.proposals.iter().all(|r| {
                r["senderId"].is_string()
                    && r["targetCreatorId"].is_string()
                    && r["status"].as_str().is_some_and(|s| STATUS.contains(&s))
            })
    }
}
fn stamp() -> String {
    format_iso8601_utc(unix_timestamp_ms())
}
fn push(rows: &mut Vec<Value>, mut item: Value, uid: &str, old: Option<&Value>) -> Value {
    let now = json!(stamp());
    item["userId"] = json!(uid);
    item["createdAt"] = old.map_or_else(|| now.clone(), |r| r["createdAt"].clone());
    item["updatedAt"] = now;
    rows.push(item.clone());
    json!({"item":item})
}
fn take(rows: &mut Vec<Value>, uid: &str) -> Option<Value> {
    rows.iter()
        .position(|r| r["userId"] == uid)
        .map(|i| rows.remove(i))
}
fn reset_review(p: &mut Value, status: &str) {
    p["verificationStatus"] = json!(status);
    p["reviewNote"] = json!("");
    p["reviewedAt"] = Value::Null;
    p["reviewedBy"] = Value::Null;
}
impl Ecosystem {
    fn directory(&self, state: &CoreState) -> Result<Value, ApiError> {
        let rows: Vec<_> = self
            .preferences
            .iter()
            .rev()
            .filter(|p| p["discoverable"] == true)
            .collect();
        let profiles =
            state.domain_profiles(rows.iter().filter_map(|p| p["userId"].as_str()), false)?;
        let items: Vec<_> = rows.into_iter().filter_map(|p| {
            let user = profiles.get(p["userId"].as_str()?).filter(|u| u.active)?;
            Some((p, user))
        }).take(100).filter(|(p,_)|p["acceptedTypes"].as_array().is_some_and(|a|!a.is_empty())).map(|(p,u)| {
            let name=u.name.as_deref().map(str::trim).filter(|s|!s.is_empty()).unwrap_or("ToonStudio Creator");
            json!({
                "userId":p["userId"], "name":name, "avatar":u.avatar,
                "acceptedTypes":p["acceptedTypes"], "acceptUnverified":p["acceptUnverified"], "note":p["note"]
            })
        }).collect();
        Ok(json!({"items":items}))
    }
    fn queue(&self, state: &CoreState, filter: &str) -> Result<Value, ApiError> {
        if !filter.is_empty() && !REVIEW.contains(&filter) {
            return Err(bad("기업 인증 상태를 확인해 주세요."));
        }
        let rows: Vec<_> = self
            .profiles
            .iter()
            .rev()
            .filter(|p| filter.is_empty() || p["verificationStatus"] == filter)
            .collect();
        let people =
            state.domain_profiles(rows.iter().filter_map(|r| r["userId"].as_str()), true)?;
        let items: Vec<_> = rows
            .into_iter()
            .filter_map(|r| {
                let u = people.get(r["userId"].as_str()?)?;
                Some(json!({"profile":r,"userName":u.name,"userEmail":u.email}))
            })
            .take(300)
            .collect();
        Ok(json!({"items":items}))
    }
    fn save_profile(&mut self, uid: &str, body: &Value) -> Result<Value, ApiError> {
        let mut profile = dto::business(body)?;
        let old = take(&mut self.profiles, uid);
        if let Some(row) = old.as_ref().filter(|r| {
            ["organization", "website", "contactEmail", "evidenceNote"]
                .iter()
                .all(|k| r[k] == profile[k])
        }) {
            profile = row.clone()
        } else {
            reset_review(&mut profile, "draft")
        }
        Ok(push(&mut self.profiles, profile, uid, old.as_ref()))
    }
    fn submit(&mut self, uid: &str) -> Result<Value, ApiError> {
        let i = self
            .profiles
            .iter()
            .position(|p| p["userId"] == uid)
            .ok_or_else(|| bad("먼저 기업 정보를 저장해 주세요."))?;
        if matches!(
            self.profiles[i]["verificationStatus"].as_str(),
            Some("pending" | "verified")
        ) {
            return Ok(json!({"item":self.profiles[i]}));
        }
        let mut p = self.profiles.remove(i);
        reset_review(&mut p, "pending");
        p["updatedAt"] = json!(stamp());
        self.profiles.push(p);
        Ok(json!({"item":self.profiles.last()}))
    }
    fn review(&mut self, uid: &str, target: &str, v: &Value) -> Result<Value, ApiError> {
        if !matches!(v["status"].as_str(), Some("verified" | "rejected")) {
            return Err(bad("기업 인증 결과를 확인해 주세요."));
        }
        let mut p = take(&mut self.profiles, target)
            .ok_or_else(|| ApiError::not_found("기업 프로필을 찾을 수 없어요."))?;
        p["verificationStatus"] = v["status"].clone();
        p["reviewNote"] = json!(dto::line(
            v["reviewNote"].as_str().unwrap_or_default(),
            1000
        ));
        p["reviewedBy"] = json!(uid);
        p["reviewedAt"] = json!(stamp());
        p["updatedAt"] = p["reviewedAt"].clone();
        self.profiles.push(p);
        Ok(json!({"item":self.profiles.last()}))
    }
    fn propose(&mut self, state: &CoreState, uid: &str, body: &Value) -> Result<Value, ApiError> {
        let mut p = dto::proposal(body)?;
        let target = p["targetCreatorId"].as_str().unwrap_or_default();
        if target == uid {
            return Err(bad("자신에게 협업 제안을 보낼 수 없어요."));
        }
        if !state
            .domain_profiles([target], false)?
            .get(target)
            .is_some_and(|u| u.active)
        {
            return Err(ApiError::not_found("제안을 받을 작가를 찾을 수 없어요."));
        }
        let pref = self
            .preferences
            .iter()
            .find(|r| {
                r["userId"] == target
                    && r["acceptedTypes"]
                        .as_array()
                        .is_some_and(|a| a.contains(&p["type"]))
            })
            .ok_or_else(|| bad("이 작가는 현재 해당 유형의 제안을 받고 있지 않아요."))?;
        let business = self
            .profiles
            .iter()
            .find(|r| r["userId"] == uid)
            .ok_or_else(|| bad("제안을 보내기 전에 기업·단체 정보를 등록해 주세요."))?;
        if business["verificationStatus"] != "verified" && pref["acceptUnverified"] != true {
            return Err(ApiError::forbidden(
                "이 작가는 인증된 기업·단체의 제안만 받고 있어요.",
            ));
        }
        let now = unix_timestamp_ms();
        let cutoff = format_iso8601_utc(now.saturating_sub(86_400_000));
        if self
            .proposals
            .iter()
            .filter(|r| {
                r["senderId"] == uid
                    && r["targetCreatorId"] == target
                    && r["createdAt"].as_str() >= Some(cutoff.as_str())
            })
            .nth(4)
            .is_some()
        {
            return Err(ApiError::new(
                429,
                json!({"message":"같은 작가에게 보낼 수 있는 하루 제안 수를 초과했어요."}),
            ));
        }
        p["id"] = json!(random_uuid_v4());
        p["senderId"] = json!(uid);
        p["organization"] = business["organization"].clone();
        p["contactEmail"] = business["contactEmail"].clone();
        p["senderVerificationStatus"] = business["verificationStatus"].clone();
        p["status"] = json!("new");
        p["createdAt"] = json!(format_iso8601_utc(now));
        p["updatedAt"] = p["createdAt"].clone();
        self.proposals.push(p);
        Ok(json!({"item":self.proposals.last()}))
    }
    fn mailbox(&self, state: &CoreState, uid: &str, inbox: bool) -> Result<Value, ApiError> {
        let (owner, other, key) = if inbox {
            ("targetCreatorId", "senderId", "sender")
        } else {
            ("senderId", "targetCreatorId", "targetCreator")
        };
        let rows: Vec<_> = self
            .proposals
            .iter()
            .rev()
            .filter(|r| r[owner] == uid)
            .take(200)
            .collect();
        let people = state.domain_profiles(rows.iter().filter_map(|r| r[other].as_str()), false)?;
        let items: Vec<_> = rows
            .into_iter()
            .map(|r| {
                let mut p = r.clone();
                let id = r[other].as_str().unwrap_or_default();
                p[key] = json!(people
                    .get(id)
                    .map(|u| json!({"id":id,"name":u.name,"avatar":u.avatar})));
                p
            })
            .collect();
        Ok(json!({"items":items}))
    }
    fn transition(&mut self, uid: &str, id: &str, body: &Value) -> Result<Value, ApiError> {
        let status = body["status"]
            .as_str()
            .filter(|s| STATUS.contains(s))
            .ok_or_else(|| bad("제안 상태를 확인해 주세요."))?;
        let p = self
            .proposals
            .iter_mut()
            .find(|p| p["id"] == id)
            .ok_or_else(|| ApiError::not_found("협업 제안을 찾을 수 없어요."))?;
        let open = matches!(p["status"].as_str(), Some("new" | "reviewing"));
        if p["senderId"] == uid {
            if !open || status != "withdrawn" {
                return Err(ApiError::forbidden(
                    "보낸 제안은 검토 중일 때만 철회할 수 있어요.",
                ));
            }
        } else if p["targetCreatorId"] != uid
            || !open
            || !matches!(status, "reviewing" | "accepted" | "declined")
        {
            return Err(ApiError::forbidden(
                "현재 상태에서는 해당 변경을 할 수 없어요.",
            ));
        }
        p["status"] = json!(status);
        p["updatedAt"] = json!(stamp());
        Ok(json!({"item":p}))
    }
    fn collection(
        &mut self,
        uid: &str,
        id: Option<&str>,
        body: Option<Value>,
    ) -> Result<Value, ApiError> {
        let index = id
            .map(|id| {
                self.books
                    .iter()
                    .position(|b| b["userId"] == uid && b["id"] == id)
                    .ok_or_else(|| ApiError::not_found("서재 항목을 찾을 수 없어요."))
            })
            .transpose()?;
        let Some(body) = body else {
            if let Some(i) = index {
                self.books.remove(i);
                return Ok(crate::http_types::json_deleted(true));
            }
            let items: Vec<_> = self
                .books
                .iter()
                .rev()
                .filter(|r| r["userId"] == uid)
                .take(1000)
                .collect();
            return Ok(json!({"items":items}));
        };
        let mut book = if let Some(i) = index {
            let mut merged = self.books[i].clone();
            if let Value::Object(map) = body {
                for (k, v) in map {
                    merged[k] = v
                }
            }
            dto::book(&merged)?
        } else {
            dto::book(&body)?
        };
        if index.is_none()
            && book["isbn13"] != ""
            && self.books.iter().any(|b| {
                b["userId"] == uid
                    && b["isbn13"] == book["isbn13"]
                    && b["volumeLabel"] == book["volumeLabel"]
            })
        {
            return Err(bad("이미 같은 ISBN·권차를 서재에 저장했어요."));
        }
        let old = index.map(|i| self.books.remove(i));
        book["id"] = old
            .as_ref()
            .map_or_else(|| json!(random_uuid_v4()), |r| r["id"].clone());
        Ok(push(&mut self.books, book, uid, old.as_ref()))
    }
}
pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    if state.config.is_pg17_domain_enabled("creator-ecosystem") {
        return pg17::handle(req, ctx, state, peer);
    }
    use HttpMethod::*;
    let path = &req.normalized_lower_path;
    let admin = path.starts_with("/api/admin/creator-ecosystem/");
    if !admin && !path.starts_with("/api/creator-ecosystem/") {
        return Ok(None);
    }
    let read = matches!(req.method, Get | Head);
    if read && path == "/api/creator-ecosystem/library/holdings" {
        return holdings::fetch(req, state, peer).map(Some);
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(Ecosystem::NAME));
    }
    let public = read && path == "/api/creator-ecosystem/collaboration/creators";
    let actor = state.domain_actor(ctx)?;
    if !public && actor.is_none() {
        return Err(ApiError::forbidden("로그인이 필요해요."));
    }
    if admin && !actor.as_ref().is_some_and(|u| u.staff()) {
        return Err(ApiError::forbidden("운영자 권한이 필요해요."));
    }
    let uid = actor.as_ref().map_or("", |a| a.id.as_str());
    let parts: Vec<_> = path.split('/').skip(if admin { 4 } else { 3 }).collect();
    let param = |n| {
        dto::line(
            req.path.rsplit('/').nth(n).unwrap_or_default(),
            if admin { 200 } else { 100 },
        )
    };
    let data = run_ledger(state, &state.ecosystem, read, |s| {
        match (admin, &req.method, parts.as_slice()) {
            (true, Get | Head, ["business-verifications"]) => s.queue(
                state,
                &dto::line(req.query_first("status").unwrap_or_default(), 20),
            ),
            (true, Patch, ["business-verifications", _]) => {
                s.review(uid, &param(0), &parse_json(req)?)
            }
            (false, _, _) if public => s.directory(state),
            (false, Get | Head, ["collaboration", "me", "preferences"]) => {
                let item=s.preferences.iter().find(|p|p["userId"]==uid).cloned().unwrap_or_else(||json!({
                    "userId":uid, "discoverable":false, "acceptedTypes":[], "acceptUnverified":false, "note":""
                }));
                Ok(json!({"item":item}))
            }
            (false, Put, ["collaboration", "me", "preferences"]) => {
                let p = dto::preferences(&parse_json(req)?)?;
                let old = take(&mut s.preferences, uid);
                Ok(push(&mut s.preferences, p, uid, old.as_ref()))
            }
            (false, Get | Head, ["collaboration", "me", "business-profile"]) => {
                Ok(json!({"item":s.profiles.iter().find(|p|p["userId"]==uid)}))
            }
            (false, Put, ["collaboration", "me", "business-profile"]) => {
                s.save_profile(uid, &parse_json(req)?)
            }
            (false, Post, ["collaboration", "me", "business-profile", "submit-verification"]) => {
                s.submit(uid)
            }
            (false, Post, ["collaboration", "proposals"]) => {
                s.propose(state, uid, &parse_json(req)?)
            }
            (false, Get | Head, ["collaboration", "me", folder @ ("inbox" | "sent")]) => {
                s.mailbox(state, uid, *folder == "inbox")
            }
            (false, Patch, ["collaboration", "proposals", _, "status"]) => {
                s.transition(uid, &param(1), &parse_json(req)?)
            }
            (false, Get | Head, ["library", "me"]) => s.collection(uid, None, None),
            (false, Post, ["library", "me", "items"]) => {
                s.collection(uid, None, Some(parse_json(req)?))
            }
            (false, Patch, ["library", "me", "items", _]) => {
                s.collection(uid, Some(&param(0)), Some(parse_json(req)?))
            }
            (false, Delete, ["library", "me", "items", _]) => {
                s.collection(uid, Some(&param(0)), None)
            }
            _ => Err(ApiError::not_found("Cannot handle route")),
        }
    })?;
    Ok(Some(no_store_json(
        if req.method == Post { 201 } else { 200 },
        &data,
    )))
}
