//! Creator applications, review decisions and non-payment support offers.
use super::{
    creator_studio_store::{no_store_json, parse_json},
    domain_store::{run_ledger, Ledger},
    CoreState,
};
use crate::{
    crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms},
    http_types::{HttpMethod, HttpRequest, HttpResponse},
    pg_rw::creator_support as pg_support,
    pg_rw::{PgRwError, PgRwPool},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[derive(Debug, PartialEq, Eq)]
enum CreatorSupportRoute<'a> {
    PublicProjects,
    PublicProject(&'a str),
    MyApplication,
    SubmitApplication,
    SubmitOffer(&'a str),
    MyOffers,
    AdminListApplications,
    AdminReviewApplication(&'a str),
}

fn parse_creator_support_route(orig_path: &str) -> Option<CreatorSupportRoute<'_>> {
    let mut it = orig_path.trim_end_matches('/').strip_prefix('/')?.split('/');
    if !it.next()?.eq_ignore_ascii_case("api") { return None; }
    let s1 = it.next()?;
    if s1.eq_ignore_ascii_case("creator-support") {
        let (s2, s3, s4) = (it.next()?, it.next(), it.next());
        if it.next().is_some() { return None; }
        match (s3, s4) {
            (None, None) if s2.eq_ignore_ascii_case("projects") => Some(CreatorSupportRoute::PublicProjects),
            (None, None) if s2.eq_ignore_ascii_case("applications") => Some(CreatorSupportRoute::SubmitApplication),
            (Some(id), None) if s2.eq_ignore_ascii_case("projects") && !id.is_empty() => Some(CreatorSupportRoute::PublicProject(id)),
            (Some(sub), None) if s2.eq_ignore_ascii_case("me") && sub.eq_ignore_ascii_case("application") => Some(CreatorSupportRoute::MyApplication),
            (Some(sub), None) if s2.eq_ignore_ascii_case("me") && sub.eq_ignore_ascii_case("offers") => Some(CreatorSupportRoute::MyOffers),
            (Some(id), Some(sub)) if s2.eq_ignore_ascii_case("projects") && !id.is_empty() && sub.eq_ignore_ascii_case("offers") => Some(CreatorSupportRoute::SubmitOffer(id)),
            _ => None,
        }
    } else if s1.eq_ignore_ascii_case("admin") {
        if !it.next()?.eq_ignore_ascii_case("creator-support") || !it.next()?.eq_ignore_ascii_case("applications") {
            return None;
        }
        let (s4, s5) = (it.next(), it.next());
        if it.next().is_some() { return None; }
        match (s4, s5) {
            (None, None) => Some(CreatorSupportRoute::AdminListApplications),
            (Some(id), Some(sub)) if !id.is_empty() && sub.eq_ignore_ascii_case("review") => Some(CreatorSupportRoute::AdminReviewApplication(id)),
            _ => None,
        }
    } else {
        None
    }
}

fn matches_method(method: &HttpMethod, route: &CreatorSupportRoute<'_>) -> bool {
    match route {
        CreatorSupportRoute::PublicProjects
        | CreatorSupportRoute::PublicProject(_)
        | CreatorSupportRoute::MyApplication
        | CreatorSupportRoute::MyOffers
        | CreatorSupportRoute::AdminListApplications => matches!(method, HttpMethod::Get | HttpMethod::Head),
        CreatorSupportRoute::SubmitApplication
        | CreatorSupportRoute::SubmitOffer(_)
        | CreatorSupportRoute::AdminReviewApplication(_) => *method == HttpMethod::Post,
    }
}

pub fn matches_path(path: &str) -> bool {
    parse_creator_support_route(path).is_some()
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Project {
    id: String, creator_id: String, category: String, age_band: String, applicant_role: String,
    title: String, story: String, intended_use: String, support_needs: Vec<String>,
    portfolio_url: String, estimated_budget_won: u64, guardian_confirmed: bool,
    consent_version: String, status: String, review_note: String,
    reviewed_by: Option<String>, reviewed_at: Option<String>,
    monetary_support_enabled: bool, payout_status: String, created_at: String, updated_at: String,
}

#[derive(Serialize, Deserialize)]
struct Offer {
    id: String, application_id: String, supporter_id: String, kind: String,
    message: String, contact_email: String, consent_version: String, status: String, created_ms: u64,
}

#[derive(Serialize, Deserialize, Default)]
pub(super) struct Support {
    // Move updated rows to the end, including when wall timestamps tie.
    projects: Vec<Project>,
    offers: Vec<Offer>,
}

impl Ledger for Support {
    const NAME: &'static str = "creator_support";
    fn valid(&self) -> bool {
        let mut ids = HashSet::new();
        self.projects.iter().all(|p| {
            ids.insert(&p.id)
                && !p.creator_id.is_empty()
                && pg_support::CATEGORIES.contains(&p.category.as_str())
                && pg_support::STATUSES.contains(&p.status.as_str())
                && pg_support::PAYOUT_STATUSES.contains(&p.payout_status.as_str())
        }) && self.offers.iter().all(|o| ids.contains(&o.application_id) && pg_support::OFFER_TYPES.contains(&o.kind.as_str()))
    }
}

fn missing() -> ApiError { ApiError::not_found(pg_support::PROJECT_NOT_FOUND_MSG) }
fn rate_limited_error(message: &str) -> ApiError {
    ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "message": message }))
}
fn payout_not_ready_503() -> ApiError {
    ApiError::new(503, json!({ "statusCode": 503, "error": "Service Unavailable", "message": pg_support::PAYOUT_NOT_READY_MSG }))
}
fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!("{}", json!({ "level": "error", "event": "pg17_creator_support_error", "kind": kind, "message": redacted }));
}
fn map_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => rate_limited_error(&m),
        PgRwError::Unavailable(msg) => { log_pg_rw_error("unavailable", &msg); database_unavailable_503("creator-support") }
        PgRwError::InvalidConfig(msg) => { log_pg_rw_error("invalid_config", &msg); database_unavailable_503("creator-support") }
    }
}
fn require_ctx_uid(ctx: &RequestContext, operator: bool) -> Result<&str, ApiError> {
    ctx.auth_user.as_ref().map(|u| u.user_id.as_str()).ok_or_else(|| ApiError::forbidden(
        if operator { pg_support::OPERATOR_REQUIRED_MSG } else { pg_support::LOGIN_REQUIRED_MSG },
    ))
}

impl Project {
    fn from_validated(uid: &str, v: pg_support::ValidatedApplicationInput) -> Self {
        let at = format_iso8601_utc(unix_timestamp_ms());
        Self {
            id: random_uuid_v4(), creator_id: uid.to_owned(),
            category: v.category, age_band: v.age_band, applicant_role: v.applicant_role,
            title: v.title, story: v.story, intended_use: v.intended_use, support_needs: v.support_needs,
            portfolio_url: v.portfolio_url, estimated_budget_won: u64::try_from(v.estimated_budget_won.max(0)).unwrap_or(0),
            guardian_confirmed: v.guardian_confirmed, consent_version: pg_support::CONSENT_VERSION.into(),
            status: "submitted".into(), review_note: String::new(), reviewed_by: None, reviewed_at: None,
            monetary_support_enabled: false, payout_status: "not_ready".into(), created_at: at.clone(), updated_at: at,
        }
    }
    fn public(&self, db: &super::domain_users::Profiles, config: &pg_support::PayoutConfig) -> Value {
        let name = db.get(&self.creator_id).and_then(|u| u.name.as_deref())
            .map(str::trim).filter(|s| !s.is_empty()).unwrap_or("ToonStudio Creator");
        json!({
            "id": self.id, "creatorId": self.creator_id, "creatorName": name,
            "category": self.category, "title": self.title, "story": self.story,
            "intendedUse": self.intended_use, "supportNeeds": self.support_needs,
            "portfolioUrl": self.portfolio_url, "estimatedBudgetWon": self.estimated_budget_won,
            "createdAt": self.created_at,
            "monetarySupportEnabled": config.ready && self.payout_status == "ready" && self.monetary_support_enabled,
        })
    }
}

impl Support {
    fn approved(&self, id: &str) -> Result<&Project, ApiError> {
        self.projects.iter().find(|p| p.id == id && p.status == "approved").ok_or_else(missing)
    }
    fn apply(&mut self, uid: &str, b: &Value) -> Result<Value, ApiError> {
        let mut item = Project::from_validated(uid, pg_support::parse_application_input(b).map_err(map_pg_rw_error)?);
        let mut updated = false;
        if let Some(i) = self.projects.iter().rposition(|p| p.creator_id == uid) {
            match self.projects[i].status.as_str() {
                "approved" => return Err(ApiError::bad_request(pg_support::APPROVED_EXISTS_MSG)),
                "submitted" | "reviewing" | "on_hold" => {
                    let prev = self.projects.remove(i);
                    item.id = prev.id;
                    item.created_at = prev.created_at;
                    item.payout_status = prev.payout_status;
                    item.monetary_support_enabled = prev.monetary_support_enabled;
                    updated = true;
                }
                _ => (),
            }
        }
        self.projects.push(item);
        Ok(json!({ "item": self.projects.last(), "updated": updated }))
    }
    fn review(&mut self, uid: &str, id: &str, b: &Value) -> Result<Value, ApiError> {
        let parsed = pg_support::parse_review_input(b).map_err(map_pg_rw_error)?;
        if parsed.monetary_support_enabled && (parsed.payout_status != "ready" || !pg_support::PayoutConfig::resolve().ready) {
            return Err(payout_not_ready_503());
        }
        let target_id = pg_support::safe_string(id, 100);
        let i = self.projects.iter().position(|p| p.id == target_id).ok_or_else(missing)?;
        let mut item = self.projects.remove(i);
        item.status = parsed.status;
        item.payout_status = parsed.payout_status;
        item.monetary_support_enabled = parsed.monetary_support_enabled;
        item.review_note = parsed.review_note;
        item.reviewed_by = Some(uid.to_owned());
        item.updated_at = format_iso8601_utc(unix_timestamp_ms());
        item.reviewed_at = Some(item.updated_at.clone());
        self.projects.push(item);
        Ok(json!({ "item": self.projects.last() }))
    }
    fn offer(&mut self, uid: &str, id: &str, b: &Value) -> Result<Value, ApiError> {
        let pg_support::OfferParseResult::Valid(parsed) = pg_support::parse_offer_input(b).map_err(map_pg_rw_error)? else {
            return Ok(json!({ "received": true }));
        };
        let target_id = pg_support::safe_string(id, 100);
        if self.approved(&target_id)?.creator_id == uid {
            return Err(ApiError::bad_request(pg_support::SELF_OFFER_FORBIDDEN_MSG));
        }
        let now = unix_timestamp_ms();
        let cutoff = now.saturating_sub(pg_support::OFFER_RATE_WINDOW_MS);
        let threshold_idx = usize::try_from(pg_support::MAX_OFFERS_PER_PROJECT_PER_DAY - 1).unwrap_or(4);
        if self.offers.iter().filter(|o| o.application_id == target_id && o.supporter_id == uid && o.created_ms >= cutoff).nth(threshold_idx).is_some() {
            return Err(rate_limited_error(pg_support::OFFER_RATE_LIMITED_MSG));
        }
        self.offers.push(Offer {
            id: random_uuid_v4(), application_id: target_id, supporter_id: uid.into(),
            kind: parsed.offer_type, message: parsed.message, contact_email: parsed.contact_email,
            created_ms: now, consent_version: pg_support::CONSENT_VERSION.into(), status: "new".into(),
        });
        Ok(json!({ "received": true }))
    }
    fn inbox(&self, uid: &str) -> Value {
        let titles: HashMap<_, _> = self.projects.iter().filter(|p| p.creator_id == uid).map(|p| (&p.id, &p.title)).collect();
        let items: Vec<_> = self.offers.iter().rev().filter_map(|o| {
            let title = titles.get(&o.application_id)?;
            Some(json!({
                "id": o.id, "applicationId": o.application_id, "supporterId": o.supporter_id,
                "type": o.kind, "message": o.message, "contactEmail": o.contact_email,
                "status": o.status, "createdAt": format_iso8601_utc(o.created_ms), "projectTitle": title,
            }))
        }).take(200).collect();
        json!({ "items": items })
    }
    fn admin_list(&self, state: &CoreState, filter: Option<&str>) -> Result<Value, ApiError> {
        let filter = filter.filter(|s| !s.is_empty());
        if filter.is_some_and(|s| !pg_support::STATUSES.contains(&s)) {
            return Err(ApiError::bad_request("지원 프로젝트 상태를 확인해 주세요."));
        }
        let items: Vec<_> = self.projects.iter().rev().filter(|p| filter.is_none_or(|s| p.status == s)).take(300).collect();
        let profiles = state.domain_profiles(items.iter().map(|p| p.creator_id.as_str()), true)?;
        let items: Vec<_> = items.into_iter().map(|p| {
            let creator = profiles.get(&p.creator_id);
            let mut item = json!(p);
            item["creatorName"] = json!(creator.and_then(|u| u.name.as_ref()));
            item["creatorEmail"] = json!(creator.and_then(|u| u.email.as_ref()));
            item
        }).collect();
        Ok(json!({ "items": items, "payout": pg_support::PayoutConfig::resolve() }))
    }
}

pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = parse_creator_support_route(&req.path) else { return Ok(None); };
    if !matches_method(&req.method, &route) { return Ok(None); }
    if !state.uses_pg17_direct("creator-support") {
        if state.config.is_pg17_domain_enabled("creator-support") {
            return Err(database_unavailable_503("creator-support"));
        }
        return handle(req, ctx, state);
    }
    let Some(pool) = state.pg_rw.as_deref() else { return Err(database_unavailable_503("creator-support")); };
    dispatch_pg17(route, req, ctx, pool).map(Some)
}

fn dispatch_pg17(
    route: CreatorSupportRoute<'_>,
    req: &HttpRequest,
    ctx: &RequestContext,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    let (status, data) = match route {
        CreatorSupportRoute::PublicProjects => (200, pg_support::list_public_projects(pool, req.query_first("category")).map_err(map_pg_rw_error)?),
        CreatorSupportRoute::PublicProject(id) => (200, pg_support::get_public_project(pool, id).map_err(map_pg_rw_error)?),
        CreatorSupportRoute::MyApplication => (200, pg_support::get_my_application(pool, require_ctx_uid(ctx, false)?).map_err(map_pg_rw_error)?),
        CreatorSupportRoute::SubmitApplication => {
            let uid = require_ctx_uid(ctx, false)?;
            let input = pg_support::parse_application_input(&parse_json(req)?).map_err(map_pg_rw_error)?;
            (201, pg_support::submit_application(pool, uid, input).map_err(map_pg_rw_error)?)
        }
        CreatorSupportRoute::SubmitOffer(id) => {
            let uid = require_ctx_uid(ctx, false)?;
            let parsed = pg_support::parse_offer_input(&parse_json(req)?).map_err(map_pg_rw_error)?;
            (201, pg_support::submit_offer(pool, uid, id, parsed).map_err(map_pg_rw_error)?)
        }
        CreatorSupportRoute::MyOffers => (200, pg_support::list_my_offers(pool, require_ctx_uid(ctx, false)?).map_err(map_pg_rw_error)?),
        CreatorSupportRoute::AdminListApplications => {
            (200, pg_support::list_applications_for_admin(pool, require_ctx_uid(ctx, true)?, req.query_first("status")).map_err(map_pg_rw_error)?)
        }
        CreatorSupportRoute::AdminReviewApplication(id) => {
            let uid = require_ctx_uid(ctx, true)?;
            pg_support::ensure_operator(pool, uid).map_err(map_pg_rw_error)?;
            let input = pg_support::parse_review_input(&parse_json(req)?).map_err(map_pg_rw_error)?;
            match pg_support::review_application_for_admin(pool, uid, id, input).map_err(map_pg_rw_error)? {
                pg_support::AdminReviewOutcome::Updated(payload) => (201, payload),
                pg_support::AdminReviewOutcome::PayoutNotReady => return Err(payout_not_ready_503()),
            }
        }
    };
    Ok(no_store_json(status, &data))
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let lower = &req.normalized_lower_path;
    if !(lower.starts_with("/api/creator-support/") || lower.starts_with("/api/admin/creator-support/")) {
        return Ok(None);
    }
    if !state.storage.is_ready() { return Err(database_unavailable_503(Support::NAME)); }
    let user = state.domain_actor(ctx)?;
    let actor = |official: bool| {
        let user = user.as_ref().ok_or_else(|| ApiError::forbidden(
            if official { pg_support::OPERATOR_REQUIRED_MSG } else { pg_support::LOGIN_REQUIRED_MSG },
        ))?;
        if official && !user.staff() { return Err(ApiError::forbidden(pg_support::OPERATOR_REQUIRED_MSG)); }
        Ok(user.id.as_str())
    };
    let read = matches!(req.method, HttpMethod::Get | HttpMethod::Head);
    let parsed_route = parse_creator_support_route(&req.path).filter(|r| matches_method(&req.method, r));
    let data = run_ledger(state, &state.support, read, |s| match parsed_route {
        Some(CreatorSupportRoute::PublicProjects) => {
            let filter = req.query_first("category").filter(|v| pg_support::CATEGORIES.contains(v));
            let config = pg_support::PayoutConfig::resolve();
            let items: Vec<_> = s.projects.iter().rev().filter(|p| p.status == "approved" && filter.is_none_or(|c| p.category == c)).take(100).collect();
            let profiles = state.domain_profiles(items.iter().map(|p| p.creator_id.as_str()), false)?;
            Ok(json!({ "items": items.into_iter().map(|p| p.public(&profiles, &config)).collect::<Vec<_>>(), "monetarySupport": config }))
        }
        Some(CreatorSupportRoute::PublicProject(id)) => {
            let p = s.approved(&pg_support::safe_string(id, 100))?;
            let profiles = state.domain_profiles([p.creator_id.as_str()], false)?;
            Ok(p.public(&profiles, &pg_support::PayoutConfig::resolve()))
        }
        Some(CreatorSupportRoute::MyApplication) => {
            let uid = actor(false)?;
            Ok(json!({ "item": s.projects.iter().rev().find(|p| p.creator_id == uid) }))
        }
        Some(CreatorSupportRoute::SubmitApplication) => s.apply(actor(false)?, &parse_json(req)?),
        Some(CreatorSupportRoute::SubmitOffer(id)) => s.offer(actor(false)?, id, &parse_json(req)?),
        Some(CreatorSupportRoute::MyOffers) => Ok(s.inbox(actor(false)?)),
        Some(CreatorSupportRoute::AdminListApplications) => { actor(true)?; s.admin_list(state, req.query_first("status")) }
        Some(CreatorSupportRoute::AdminReviewApplication(id)) => s.review(actor(true)?, id, &parse_json(req)?),
        None => Err(ApiError::not_found("Cannot handle route")),
    })?;
    Ok(Some(no_store_json(if read { 200 } else { 201 }, &data)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::parse_request_target;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::storage::{CoreStorage, InMemoryStorage};
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use std::net::TcpListener;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method, raw_target: target.into(), path, normalized_lower_path, raw_query, query,
            headers: vec![], body: Bytes::from(serde_json::to_vec(&body).unwrap()),
        }
    }
    fn ctx_for(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-cs-test".into(),
            auth_user: uid.map(|id| VerifiedSession { user_id: id.into(), session_version: 1, expires_at_ms: u64::MAX }),
            auth_source: None,
        }
    }
    fn seed_user(storage: &InMemoryStorage, id: &str, role: &str, now: &str) {
        storage.create_user(UserRecord {
            id: id.into(), email: format!("{id}@example.com"), name: Some(id.into()),
            image: None, avatar: String::new(), role: role.into(), password_hash: None,
            email_verified_at: Some(now.into()), status: "active".into(), session_version: 1,
            linked_providers: Default::default(), created_at: now.into(),
            bio: None, creator_role_profile: None, region_settings: None, deleted_at: None,
        }).expect("seed user");
    }

    #[test]
    fn matches_all_routes_with_trailing_slash_and_mixed_case_ids() {
        for p in [
            "/api/creator-support/projects", "/api/creator-support/projects/",
            "/api/creator-support/projects/App-XYZ_123", "/api/creator-support/projects/App-XYZ_123/",
            "/api/creator-support/me/application", "/api/creator-support/me/application/",
            "/api/creator-support/applications", "/api/creator-support/applications///",
            "/api/creator-support/projects/App-XYZ_123/offers", "/api/creator-support/projects/App-XYZ_123/offers/",
            "/api/creator-support/me/offers", "/api/creator-support/me/offers/",
            "/api/admin/creator-support/applications", "/api/admin/creator-support/applications/",
            "/api/admin/creator-support/applications/App-XYZ_123/review", "/api/admin/creator-support/applications/App-XYZ_123/review/",
        ] {
            assert!(matches_path(p), "expected match for {p}");
        }
        assert_eq!(parse_creator_support_route("/api/creator-support/projects/App-XYZ_123/"), Some(CreatorSupportRoute::PublicProject("App-XYZ_123")));
        assert_eq!(parse_creator_support_route("/api/creator-support/projects/MixCaseID/offers/"), Some(CreatorSupportRoute::SubmitOffer("MixCaseID")));
        assert_eq!(parse_creator_support_route("/api/admin/creator-support/applications/Ord_99A/review/"), Some(CreatorSupportRoute::AdminReviewApplication("Ord_99A")));
        for bad in ["/api/creator-support", "/api/creator-support/projects//offers", "/api/creator-support/projects/a/extra", "/api/admin/creator-support/applications/a", "/api/admin/creator-support/applications//review"] {
            assert!(!matches_path(bad), "expected no match for {bad}");
        }
    }

    #[test]
    fn fallback_preserves_mixed_case_id_auth_and_offer_guards() {
        let storage = Arc::new(InMemoryStorage::new());
        let now = format_iso8601_utc(unix_timestamp_ms());
        for (id, role) in [("CreatorA", "user"), ("SupporterB", "user"), ("AdminC", "admin")] {
            seed_user(&storage, id, role, &now);
        }
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), storage, "in-memory-test");
        let (anon, creator, supporter, admin) = (ctx_for(None), ctx_for(Some("CreatorA")), ctx_for(Some("SupporterB")), ctx_for(Some("AdminC")));
        assert_eq!(handle_with_state(&make_req(HttpMethod::Get, "/api/creator-support/me/application", json!({})), &anon, &state).err().unwrap().status, 403);
        assert_eq!(handle_with_state(&make_req(HttpMethod::Get, "/api/admin/creator-support/applications", json!({})), &anon, &state).err().unwrap().status, 403);

        let created = handle_with_state(&make_req(HttpMethod::Post, "/api/creator-support/applications", json!({
            "category": "amateur", "ageBand": "adult", "applicantRole": "self",
            "title": "첫 장편 만화 도전",
            "story": "아마추어 작가로서 첫 장편 웹툰 파일럿 2화를 완성하고 싶습니다.",
            "intendedUse": "장비 보강과 원고 검수 비용으로 사용할 계획입니다.",
            "supportNeeds": ["mentorship"], "portfolioUrl": "", "estimatedBudgetWon": 100000,
            "guardianConfirmed": false, "consentAccepted": true,
        })), &creator, &state).unwrap().unwrap();
        assert_eq!(created.status, 201);
        let body: Value = match &created.body {
            crate::http_types::ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap(),
            _ => panic!("expected json bytes"),
        };
        let mixed_id = format!("App-Mix_{}", &body["item"]["id"].as_str().unwrap()[..8]);
        state.support.lock().unwrap().projects[0].id = mixed_id.clone();

        assert_eq!(handle_with_state(&make_req(HttpMethod::Post, &format!("/api/admin/creator-support/applications/{mixed_id}/review"), json!({ "status": "approved", "payoutStatus": "ready", "monetarySupportEnabled": true })), &admin, &state).err().unwrap().status, 503);
        assert_eq!(handle_with_state(&make_req(HttpMethod::Post, &format!("/api/admin/creator-support/applications/{mixed_id}/review/"), json!({ "status": "approved", "payoutStatus": "not_ready", "monetarySupportEnabled": false })), &admin, &state).unwrap().unwrap().status, 201);
        let fetched = handle_with_state(&make_req(HttpMethod::Get, &format!("/api/creator-support/projects/{mixed_id}"), json!({})), &anon, &state).unwrap().unwrap();
        assert_eq!(fetched.status, 200);
        assert!(fetched.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "no-store, max-age=0"));

        let offer_body = json!({ "type": "mentorship", "message": "콘티 연출 피드백을 도와드리고 싶습니다.", "contactEmail": "supporter@example.com", "consentAccepted": true, "website": "" });
        assert_eq!(handle_with_state(&make_req(HttpMethod::Post, &format!("/api/creator-support/projects/{mixed_id}/offers"), offer_body.clone()), &creator, &state).err().unwrap().status, 400);
        for _ in 0..5 {
            assert_eq!(handle_with_state(&make_req(HttpMethod::Post, &format!("/api/creator-support/projects/{mixed_id}/offers"), offer_body.clone()), &supporter, &state).unwrap().unwrap().status, 201);
        }
        assert_eq!(handle_with_state(&make_req(HttpMethod::Post, &format!("/api/creator-support/projects/{mixed_id}/offers"), offer_body), &supporter, &state).err().unwrap().status, 429);
    }

    #[test]
    fn redacts_pg17_errors_and_returns_503_database_unavailable() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("{}://cs:topS3cr3tPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: PgConnectionMode::Direct, extra_ca_paths: vec![], cert_sha256_pin: None,
        }).unwrap();
        let err = dispatch_pg17(CreatorSupportRoute::PublicProject("MixedCase-ID"), &make_req(HttpMethod::Get, "/api/creator-support/projects/MixedCase-ID", json!({})), &ctx_for(None), &pool).err().unwrap();
        assert_eq!((err.status, err.body["code"].as_str(), err.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("creator-support")));
        let serialized = err.body.to_string();
        assert!(!serialized.contains("topS3cr3tPw") && !serialized.contains("postgres://"));

        let mut pg_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        pg_cfg.rust_pg17_domains.insert("creator-support".into());
        let no_pool_state = CoreState::with_storage(pg_cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
        let missing = handle_with_state(&make_req(HttpMethod::Get, "/api/creator-support/projects", json!({})), &ctx_for(None), &no_pool_state)
            .err().expect("must fail closed 503 when pg_rw absent");
        assert_eq!((missing.status, missing.body["code"].as_str(), missing.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("creator-support")));
    }
}
