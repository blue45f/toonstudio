//! Creator applications, review decisions and non-payment support offers.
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
use std::collections::HashSet;
use url::Url;

const CONSENT: &str = "creator-support-2026-09-18";
const CATEGORIES: &[&str] = &["student", "amateur", "emerging"];
const STATES: &[&str] = &["submitted", "reviewing", "approved", "rejected", "on_hold"];
const NEEDS: &[&str] = &[
    "operating_cost",
    "materials_equipment",
    "software_license",
    "mentorship",
    "portfolio_feedback",
    "collaboration",
    "opportunity",
    "sponsorship",
];
const TYPES: &[&str] = &[
    "mentorship",
    "equipment",
    "software_license",
    "portfolio_feedback",
    "collaboration",
    "opportunity",
    "sponsorship",
];
const PAYOUTS: &[&str] = &[
    "not_ready",
    "contract_required",
    "kyc_required",
    "ready",
    "blocked",
];

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Project {
    id: String,
    creator_id: String,
    category: String,
    age_band: String,
    applicant_role: String,
    title: String,
    story: String,
    intended_use: String,
    support_needs: Vec<String>,
    portfolio_url: String,
    estimated_budget_won: u64,
    guardian_confirmed: bool,
    consent_version: String,
    status: String,
    review_note: String,
    reviewed_by: Option<String>,
    reviewed_at: Option<String>,
    monetary_support_enabled: bool,
    payout_status: String,
    created_at: String,
    updated_at: String,
}
#[derive(Serialize, Deserialize)]
struct Offer {
    id: String,
    application_id: String,
    supporter_id: String,
    kind: String,
    message: String,
    contact_email: String,
    consent_version: String,
    status: String,
    created_ms: u64,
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
                && CATEGORIES.contains(&p.category.as_str())
                && STATES.contains(&p.status.as_str())
                && PAYOUTS.contains(&p.payout_status.as_str())
        }) && self
            .offers
            .iter()
            .all(|o| ids.contains(&o.application_id) && TYPES.contains(&o.kind.as_str()))
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Payout {
    requested: bool,
    ready: bool,
    disabled_reason: Option<&'static str>,
}
impl Payout {
    fn resolve() -> Self {
        let env = |k: &str| std::env::var(k).unwrap_or_default();
        let requested = env("CREATOR_SUPPORT_PAYOUTS_ENABLED")
            .trim()
            .eq_ignore_ascii_case("true");
        let disabled_reason = if !requested {
            Some("disabled")
        } else if env("TOSS_PAYMENTS_SECRET_KEY").trim().is_empty() {
            Some("missing-payment-secret")
        } else if !valid_security_key(env("TOSS_PAYOUTS_SECURITY_KEY").trim()) {
            Some("missing-security-key")
        } else if env("PRODUCTION_INTEGRATION_COST_POLICY") != "explicit-cost-enabled" {
            Some("cost-policy-disabled")
        } else {
            None
        };
        Self {
            requested,
            ready: disabled_reason.is_none(),
            disabled_reason,
        }
    }
}
fn valid_security_key(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}
fn clip(s: &str, max: usize) -> String {
    let mut used = 0;
    s.chars()
        .take_while(|c| {
            used += c.len_utf16();
            used <= max
        })
        .collect()
}
fn clean(v: &Value, max: usize) -> String {
    let s = v.as_str().unwrap_or_default();
    clip(
        &s.split_whitespace().take(max).collect::<Vec<_>>().join(" "),
        max,
    )
}
fn field<'a>(v: &'a Value, choices: &[&str], message: &str) -> Result<&'a str, ApiError> {
    v.as_str()
        .filter(|s| choices.contains(s))
        .ok_or_else(|| ApiError::bad_request(message))
}
fn status(v: &Value) -> Result<&str, ApiError> {
    field(v, STATES, "지원 프로젝트 상태를 확인해 주세요.")
}
fn missing() -> ApiError {
    ApiError::not_found("지원 프로젝트를 찾을 수 없어요.")
}
impl Project {
    fn parse(uid: &str, b: &Value) -> Result<Self, ApiError> {
        let category = field(&b["category"], CATEGORIES, "창작자 유형을 확인해 주세요.")?;
        let age = field(
            &b["ageBand"],
            &["adult", "youth_14_18", "under14_guardian"],
            "연령 구분을 확인해 주세요.",
        )?;
        let guardian = b["applicantRole"] == "guardian";
        let confirmed = b["guardianConfirmed"] == true;
        if age == "under14_guardian" && !(guardian && confirmed) {
            return Err(ApiError::bad_request(
                "만 14세 미만 신청은 법정대리인이 직접 신청하고 동의해야 해요.",
            ));
        }
        if age == "youth_14_18" && !confirmed {
            return Err(ApiError::bad_request(
                "미성년 창작자 지원은 보호자 확인이 필요해요.",
            ));
        }
        if b["consentAccepted"] != true {
            return Err(ApiError::bad_request(
                "지원 프로그램 운영 및 연락 안내에 동의해 주세요.",
            ));
        }
        let title = clean(&b["title"], 120);
        let story = clean(&b["story"], 3000);
        let intended_use = clean(&b["intendedUse"], 2000);
        if title.encode_utf16().count() < 3
            || story.encode_utf16().count() < 20
            || intended_use.encode_utf16().count() < 10
        {
            return Err(ApiError::bad_request(
                "프로젝트 제목과 소개, 필요한 지원 설명을 충분히 입력해 주세요.",
            ));
        }
        let mut seen = HashSet::new();
        let support_needs: Vec<String> = b["supportNeeds"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .filter(|s| NEEDS.contains(s) && seen.insert(*s))
            .map(String::from)
            .collect();
        if support_needs.is_empty() {
            return Err(ApiError::bad_request(
                "필요한 지원 유형을 하나 이상 선택해 주세요.",
            ));
        }
        let budget = match &b["estimatedBudgetWon"] {
            Value::Null => Some(0.0),
            Value::String(s) if s.trim().is_empty() => Some(0.0),
            Value::String(s) => s.trim().parse::<f64>().ok(),
            v => v.as_f64(),
        }
        .filter(|v| (0.0..=100_000_000.0).contains(v) && v.fract() == 0.0)
        .ok_or_else(|| ApiError::bad_request("예상 필요 비용을 확인해 주세요."))?;
        let raw = clean(&b["portfolioUrl"], 500);
        let portfolio_url = if raw.is_empty() {
            raw
        } else {
            Url::parse(&raw)
                .ok()
                .filter(|u| {
                    u.scheme() == "https" && u.username().is_empty() && u.password().is_none()
                })
                .ok_or_else(|| {
                    ApiError::bad_request("포트폴리오 주소는 안전한 HTTPS 주소만 사용할 수 있어요.")
                })?
                .to_string()
        };
        let at = format_iso8601_utc(unix_timestamp_ms());
        Ok(Self {
            id: random_uuid_v4(),
            creator_id: uid.to_owned(),
            category: category.into(),
            age_band: age.into(),
            applicant_role: if guardian { "guardian" } else { "self" }.into(),
            title,
            story,
            intended_use,
            support_needs,
            portfolio_url,
            estimated_budget_won: budget as u64,
            guardian_confirmed: confirmed,
            consent_version: CONSENT.into(),
            status: "submitted".into(),
            review_note: String::new(),
            reviewed_by: None,
            reviewed_at: None,
            monetary_support_enabled: false,
            payout_status: "not_ready".into(),
            created_at: at.clone(),
            updated_at: at,
        })
    }
    fn public(&self, db: &super::domain_users::Profiles, config: &Payout) -> Value {
        let name = db.get(&self.creator_id).and_then(|u| u.name.as_deref());
        let name = name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("ToonStudio Creator");
        json!({
            "id": self.id,
            "creatorId": self.creator_id,
            "creatorName": name,
            "category": self.category,
            "title": self.title,
            "story": self.story,
            "intendedUse": self.intended_use,
            "supportNeeds": self.support_needs,
            "portfolioUrl": self.portfolio_url,
            "estimatedBudgetWon": self.estimated_budget_won,
            "createdAt": self.created_at,
            "monetarySupportEnabled": config.ready && self.payout_status=="ready" && self.monetary_support_enabled
        })
    }
}
impl Support {
    fn approved(&self, id: &str) -> Result<&Project, ApiError> {
        self.projects
            .iter()
            .find(|p| p.id == id && p.status == "approved")
            .ok_or_else(missing)
    }
    fn apply(&mut self, uid: &str, b: &Value) -> Result<Value, ApiError> {
        let mut item = Project::parse(uid, b)?;
        let mut updated = false;
        if let Some(i) = self.projects.iter().rposition(|p| p.creator_id == uid) {
            match self.projects[i].status.as_str() {
                "approved" => return Err(ApiError::bad_request(
                    "이미 승인된 지원 프로젝트가 있어요. 변경이 필요하면 운영자에게 문의해 주세요.",
                )),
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
        Ok(json!({"item":self.projects.last(),"updated":updated}))
    }
    fn review(&mut self, uid: &str, id: &str, b: &Value) -> Result<Value, ApiError> {
        let status = status(&b["status"])?;
        let payout = b["payoutStatus"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("not_ready");
        if !PAYOUTS.contains(&payout) {
            return Err(ApiError::bad_request("정산 준비 상태를 확인해 주세요."));
        }
        let money = b["monetarySupportEnabled"] == true;
        if money && (payout != "ready" || !Payout::resolve().ready) {
            return Err(ApiError::new(
                503,
                json!({"message":"금전 후원은 지급대행 계약·보안키·KYC 준비가 모두 확인된 뒤에만 열 수 있어요."}),
            ));
        }
        let i = self
            .projects
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(missing)?;
        let mut item = self.projects.remove(i);
        item.status = status.into();
        item.payout_status = payout.into();
        item.monetary_support_enabled = money;
        item.review_note = clip(b["reviewNote"].as_str().unwrap_or_default().trim(), 1000);
        item.reviewed_by = Some(uid.to_owned());
        item.updated_at = format_iso8601_utc(unix_timestamp_ms());
        item.reviewed_at = Some(item.updated_at.clone());
        self.projects.push(item);
        Ok(json!({"item":self.projects.last()}))
    }
    fn offer(&mut self, uid: &str, id: &str, b: &Value) -> Result<Value, ApiError> {
        if !clean(&b["website"], 300).is_empty() {
            return Ok(json!({"received":true}));
        }
        let kind = field(&b["type"], TYPES, "지원 제안 유형을 확인해 주세요.")?;
        let message = clean(&b["message"], 2000);
        if message.encode_utf16().count() < 10 {
            return Err(ApiError::bad_request(
                "지원 제안 내용을 10자 이상 입력해 주세요.",
            ));
        }
        let contact_email = clean(&b["contactEmail"], 254).to_lowercase();
        if !contact_email.split_once('@').is_some_and(|(a, d)| {
            !a.is_empty()
                && !d.contains('@')
                && d.match_indices('.').any(|(i, _)| i > 0 && i + 1 < d.len())
        }) || contact_email.contains(char::is_whitespace)
        {
            return Err(ApiError::bad_request("연락받을 이메일을 확인해 주세요."));
        }
        if b["consentAccepted"] != true {
            return Err(ApiError::bad_request(
                "연락 정보 전달 안내에 동의해 주세요.",
            ));
        }
        if self.approved(id)?.creator_id == uid {
            return Err(ApiError::bad_request(
                "자신의 프로젝트에는 지원 제안을 보낼 수 없어요.",
            ));
        }
        let now = unix_timestamp_ms();
        if self
            .offers
            .iter()
            .filter(|o| {
                o.application_id == id
                    && o.supporter_id == uid
                    && o.created_ms >= now.saturating_sub(86400000)
            })
            .nth(4)
            .is_some()
        {
            return Err(ApiError::new(
                429,
                json!({"message":"같은 프로젝트에 지원 제안을 너무 자주 보내고 있어요. 내일 다시 시도해 주세요."}),
            ));
        }
        self.offers.push(Offer {
            id: random_uuid_v4(),
            application_id: id.into(),
            supporter_id: uid.into(),
            kind: kind.into(),
            message,
            contact_email,
            created_ms: now,
            consent_version: CONSENT.into(),
            status: "new".into(),
        });
        Ok(json!({"received":true}))
    }
    fn inbox(&self, uid: &str) -> Value {
        let titles: std::collections::HashMap<_, _> = self
            .projects
            .iter()
            .filter(|p| p.creator_id == uid)
            .map(|p| (&p.id, &p.title))
            .collect();
        let items: Vec<_> = self
            .offers
            .iter()
            .rev()
            .filter_map(|o| {
                let title = titles.get(&o.application_id)?;
                Some(json!({
                    "id": o.id,
                    "applicationId": o.application_id,
                    "supporterId": o.supporter_id,
                    "type": o.kind,
                    "message": o.message,
                    "contactEmail": o.contact_email,
                    "status": o.status,
                    "createdAt": format_iso8601_utc(o.created_ms),
                    "projectTitle": title
                }))
            })
            .take(200)
            .collect();
        json!({"items":items})
    }
    fn admin_list(&self, state: &CoreState, filter: Option<&str>) -> Result<Value, ApiError> {
        let filter = filter.filter(|s| !s.is_empty());
        if filter.is_some_and(|s| !STATES.contains(&s)) {
            return Err(ApiError::bad_request("지원 프로젝트 상태를 확인해 주세요."));
        }
        let items: Vec<_> = self
            .projects
            .iter()
            .rev()
            .filter(|p| filter.is_none_or(|s| p.status == s))
            .take(300)
            .collect();
        let profiles = state.domain_profiles(items.iter().map(|p| p.creator_id.as_str()), true)?;
        let items: Vec<_> = items
            .into_iter()
            .map(|p| {
                let creator = profiles.get(&p.creator_id);
                let mut item = json!(p);
                item["creatorName"] = json!(creator.and_then(|u| u.name.as_ref()));
                item["creatorEmail"] = json!(creator.and_then(|u| u.email.as_ref()));
                item
            })
            .collect();
        Ok(json!({"items":items,"payout":Payout::resolve()}))
    }
}
pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = &req.normalized_lower_path;
    if !(path.starts_with("/api/creator-support/")
        || path.starts_with("/api/admin/creator-support/"))
    {
        return Ok(None);
    }
    let db = state.storage.as_ref();
    if !db.is_ready() {
        return Err(database_unavailable_503(Support::NAME));
    }
    let user = state.domain_actor(ctx)?;
    let actor = |official: bool| {
        let user = user
            .as_ref()
            .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
        if official && !user.staff() {
            return Err(ApiError::forbidden("운영자 권한이 필요해요."));
        }
        Ok(user.id.as_str())
    };
    let read = matches!(req.method, HttpMethod::Get | HttpMethod::Head);
    let post = req.method == HttpMethod::Post;
    let segments: Vec<_> = path.trim_start_matches('/').split('/').collect();
    let data = run_ledger(state, &state.support, read, |s| match segments.as_slice() {
        ["api", "creator-support", "projects"] if read => {
            let filter = req
                .query_first("category")
                .filter(|v| CATEGORIES.contains(v));
            let config = Payout::resolve();
            let items: Vec<_> = s
                .projects
                .iter()
                .rev()
                .filter(|p| p.status == "approved" && filter.is_none_or(|c| p.category == c))
                .take(100)
                .collect();
            let profiles =
                state.domain_profiles(items.iter().map(|p| p.creator_id.as_str()), false)?;
            let items: Vec<_> = items
                .into_iter()
                .map(|p| p.public(&profiles, &config))
                .collect();
            Ok(json!({"items":items,"monetarySupport":config}))
        }
        ["api", "creator-support", "projects", id] if read => {
            let p = s.approved(id)?;
            let profiles = state.domain_profiles([p.creator_id.as_str()], false)?;
            Ok(p.public(&profiles, &Payout::resolve()))
        }
        ["api", "creator-support", "me", "application"] if read => {
            let uid = actor(false)?;
            Ok(json!({"item":s.projects.iter().rev().find(|p|p.creator_id==uid)}))
        }
        ["api", "creator-support", "applications"] if post => {
            s.apply(actor(false)?, &parse_json(req)?)
        }
        ["api", "creator-support", "projects", id, "offers"] if post => {
            s.offer(actor(false)?, id, &parse_json(req)?)
        }
        ["api", "creator-support", "me", "offers"] if read => Ok(s.inbox(actor(false)?)),
        ["api", "admin", "creator-support", "applications"] if read => {
            actor(true)?;
            s.admin_list(state, req.query_first("status"))
        }
        ["api", "admin", "creator-support", "applications", id, "review"] if post => {
            s.review(actor(true)?, id, &parse_json(req)?)
        }
        _ => Err(ApiError::not_found("Cannot handle route")),
    })?;
    Ok(Some(no_store_json(if read { 200 } else { 201 }, &data)))
}
