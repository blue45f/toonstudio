#![forbid(unsafe_code)]
//! 멤버십 지갑 · 크레딧 과금 모드 · 지출 · 마켓/꾸미기 크레딧 결제 통합 도메인 모듈 (26개 라우트).
//! `/api/membership/operations/*`, `/api/admin/membership/operations/*`는 기존 `membership_operations`가 소유한다.

mod billing_and_quotas;
pub(crate) mod catalog_and_pricing;
mod credit_checkout;
pub(crate) mod credit_refund;
mod pg17;
mod wallet_and_admin;
pub(super) use wallet_and_admin::grant_fortune_use;
mod wallet_ledger;

#[cfg(test)]
pub(crate) use wallet_ledger::GrantLotInput;

#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::domain_store::Ledger;
use super::domain_users::Actor;
use super::CoreState;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, unix_timestamp_ms, utc_day_key};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

use catalog_and_pricing::{
    decoration_catalog_json, evaluate_growth_milestones_json, is_creator_level,
    is_membership_plan_id, is_seller_level, is_trust_level, is_valid_policy_key,
    policy_catalog_json,
};

pub(crate) const PUBLIC_SHARED_CACHE_CONTROL: &str =
    "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=604800";
pub(crate) const PRIVATE_NO_STORE_CACHE_CONTROL: &str = "private, no-store, max-age=0";
pub(crate) const NO_STORE_CACHE_CONTROL: &str = "no-store, max-age=0";

pub(crate) const KST_OFFSET_MS: u64 = 9 * 60 * 60 * 1_000;
pub(crate) const DAY_MS: u64 = 86_400_000;
pub(crate) const RESERVATION_TTL_MS: u64 = 10 * 60 * 1_000;
pub(crate) const WAITLIST_CAP: usize = 500;
pub(crate) const REFERRAL_CLAIM_CAP: usize = 1_000;
pub(crate) const TEAM_QUOTA_CAP: usize = 500;
pub(crate) const PAID_OPERATIONS_DISABLED: &str = "PAID_OPERATIONS_DISABLED";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PolicyOverrideRecord {
    pub value: Value,
    pub active: bool,
    pub updated_by: Option<String>,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WalletAccountRecord {
    pub id: String,
    pub user_id: String,
    pub asset: String,
    pub available_amount: u64,
    pub reserved_amount: u64,
    pub lifetime_granted: u64,
    pub lifetime_spent: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WalletLotRecord {
    pub id: String,
    pub account_id: String,
    pub user_id: String,
    pub asset: String,
    pub source: String,
    pub source_key: String,
    pub source_ref: Option<String>,
    pub granted_amount: u64,
    pub remaining_amount: u64,
    pub reserved_amount: u64,
    pub spend_priority: u32,
    pub expires_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub metadata: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WalletReservationAllocationRecord {
    pub id: String,
    pub lot_id: String,
    pub allocated_amount: u64,
    pub captured_amount: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WalletReservationRecord {
    pub id: String,
    pub account_id: String,
    pub user_id: String,
    pub feature_key: Option<String>,
    pub requested_amount: u64,
    pub captured_amount: u64,
    pub idempotency_key: String,
    pub status: String,
    pub expires_at_ms: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub metadata: Value,
    #[serde(default)]
    pub allocations: Vec<WalletReservationAllocationRecord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WalletLedgerEntryRecord {
    pub id: String,
    pub account_id: String,
    pub user_id: String,
    pub asset: String,
    pub lot_id: Option<String>,
    pub reservation_id: Option<String>,
    pub entry_type: String,
    pub amount: u64,
    pub delta_available: i64,
    pub delta_reserved: i64,
    pub reason: String,
    pub reference_key: Option<String>,
    pub idempotency_key: String,
    pub metadata: Value,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MembershipGrantRecord {
    pub id: String,
    pub user_id: String,
    pub plan_id: String,
    pub source: String,
    pub grant_key: String,
    pub source_ref: Option<String>,
    pub status: String,
    pub starts_at_ms: u64,
    pub ends_at_ms: Option<u64>,
    pub auto_renew: bool,
    pub created_by: Option<String>,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemberLevelRecord {
    pub user_id: String,
    pub creator_level: String,
    pub trust_level: String,
    pub seller_level: String,
    pub trust_score: u64,
    pub updated_by: Option<String>,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WaitlistIntentRecord {
    pub user_id: String,
    pub target_type: String,
    pub target_id: String,
    pub recorded_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReferralClaimRecord {
    pub invitee_user_id: String,
    pub inviter_user_id: String,
    pub claimed_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TeamAssistantQuotaRecord {
    pub allocation_id: String,
    pub owner_user_id: String,
    pub workspace_id: String,
    pub assistant_user_id: String,
    pub assistant_nickname: String,
    pub role_ko: String,
    pub limit_credits: u64,
    pub used_credits: u64,
    pub remaining_credits: u64,
    pub status: String,
    pub created_at_ms: u64,
    pub revoked_at_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MarketReleaseRecord {
    pub release_id: String,
    pub publisher_id: String,
    pub package_id: String,
    pub product_id: String,
    pub product_name: String,
    pub price_krw: u64,
    #[serde(default = "default_paid_mode")]
    pub operation_mode: String,
    #[serde(default = "default_true")]
    pub active_head: bool,
    #[serde(default)]
    pub hidden_or_delisted: bool,
}

fn default_paid_mode() -> String {
    "paid".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MarketplaceEntitlementRecord {
    pub id: String,
    pub user_id: String,
    pub product_type: String,
    pub product_id: String,
    pub granted_at_ms: u64,
    pub revoked_at_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MarketplaceCreditRefundRecord {
    pub reservation_id: String,
    pub buyer_user_id: String,
    pub seller_user_id: String,
    pub product_id: String,
    pub refunded_credits: u64,
    pub refunded_krw_amount: u64,
    pub seller_clawback_credits: u64,
    pub seller_shortfall_credits: u64,
    pub reason: String,
    pub actor_id: String,
    pub actor_kind: String,
    pub refunded_at_ms: u64,
}

#[derive(Debug, Default, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MembershipWalletLedger {
    #[serde(default)]
    pub paid_operations_enabled: bool,
    #[serde(default)]
    pub policy_overrides: BTreeMap<String, PolicyOverrideRecord>,
    #[serde(default)]
    pub accounts: BTreeMap<String, WalletAccountRecord>,
    #[serde(default)]
    pub lots: Vec<WalletLotRecord>,
    #[serde(default)]
    pub reservations: Vec<WalletReservationRecord>,
    #[serde(default)]
    pub ledger_entries: Vec<WalletLedgerEntryRecord>,
    #[serde(default)]
    pub membership_grants: Vec<MembershipGrantRecord>,
    #[serde(default)]
    pub member_levels: BTreeMap<String, MemberLevelRecord>,
    #[serde(default)]
    pub waitlist_entries: Vec<WaitlistIntentRecord>,
    #[serde(default)]
    pub referral_claims: Vec<ReferralClaimRecord>,
    #[serde(default)]
    pub team_quotas: Vec<TeamAssistantQuotaRecord>,
    #[serde(default)]
    pub market_releases: BTreeMap<String, MarketReleaseRecord>,
    #[serde(default)]
    pub entitlements: Vec<MarketplaceEntitlementRecord>,
    #[serde(default)]
    pub marketplace_credit_refunds: BTreeMap<String, MarketplaceCreditRefundRecord>,
    #[serde(default)]
    pub seller_credit_debts: BTreeMap<String, u64>,
}

impl Ledger for MembershipWalletLedger {
    const NAME: &'static str = "membership_wallet";

    fn valid(&self) -> bool {
        let mut account_ids = BTreeSet::new();
        let accounts_ok = self.accounts.iter().all(|(k, a)| {
            !a.id.is_empty()
                && !a.user_id.is_empty()
                && matches!(a.asset.as_str(), "reward_point" | "studio_credit")
                && *k == account_map_key(&a.user_id, &a.asset)
                && account_ids.insert(&a.id)
        });

        let mut lot_keys = BTreeSet::new();
        let lots_ok = self.lots.iter().all(|l| {
            !l.id.is_empty()
                && !l.account_id.is_empty()
                && !l.user_id.is_empty()
                && matches!(l.asset.as_str(), "reward_point" | "studio_credit")
                && !l.source_key.is_empty()
                && l.remaining_amount.saturating_add(l.reserved_amount) <= l.granted_amount
                && lot_keys.insert((&l.account_id, &l.source_key))
        });

        let mut res_keys = BTreeSet::new();
        let reservations_ok = self.reservations.iter().all(|r| {
            !r.id.is_empty()
                && !r.user_id.is_empty()
                && !r.idempotency_key.is_empty()
                && matches!(
                    r.status.as_str(),
                    "reserved" | "captured" | "released" | "expired"
                )
                && r.captured_amount <= r.requested_amount
                && res_keys.insert((&r.user_id, &r.idempotency_key))
        });

        let mut grant_keys = BTreeSet::new();
        let grants_ok = self.membership_grants.iter().all(|g| {
            !g.id.is_empty()
                && !g.user_id.is_empty()
                && is_membership_plan_id(&g.plan_id)
                && !g.grant_key.is_empty()
                && matches!(g.status.as_str(), "active" | "cancelled" | "expired")
                && grant_keys.insert((&g.user_id, &g.grant_key))
        });

        let levels_ok = self.member_levels.iter().all(|(uid, l)| {
            l.user_id == *uid
                && is_creator_level(&l.creator_level)
                && is_trust_level(&l.trust_level)
                && is_seller_level(&l.seller_level)
                && l.trust_score <= 1_000
        });

        let overrides_ok = self
            .policy_overrides
            .iter()
            .all(|(k, v)| is_valid_policy_key(k) && v.value.is_object());

        let waitlist_ok = self.waitlist_entries.len() <= WAITLIST_CAP
            && self.waitlist_entries.iter().all(|w| {
                !w.user_id.is_empty()
                    && !w.target_id.is_empty()
                    && matches!(w.target_type.as_str(), "plan" | "credit-pack")
            });

        let referral_ok = self.referral_claims.len() <= REFERRAL_CLAIM_CAP
            && self.referral_claims.iter().all(|r| {
                !r.invitee_user_id.is_empty()
                    && !r.inviter_user_id.is_empty()
                    && r.invitee_user_id != r.inviter_user_id
            });

        let quotas_ok = self.team_quotas.len() <= TEAM_QUOTA_CAP
            && self.team_quotas.iter().all(|q| {
                !q.allocation_id.is_empty()
                    && !q.owner_user_id.is_empty()
                    && !q.assistant_user_id.is_empty()
                    && q.owner_user_id != q.assistant_user_id
                    && matches!(q.status.as_str(), "active" | "revoked")
                    && (10..=20_000).contains(&q.limit_credits)
                    && q.used_credits <= q.limit_credits
            });

        let refunds_ok = self.marketplace_credit_refunds.iter().all(|(k, r)| {
            r.reservation_id == *k
                && !r.reservation_id.is_empty()
                && !r.buyer_user_id.is_empty()
                && r.refunded_credits > 0
                && matches!(r.actor_kind.as_str(), "admin" | "buyer")
        });

        let debts_ok = self
            .seller_credit_debts
            .iter()
            .all(|(uid, &amt)| !uid.is_empty() && amt > 0);

        accounts_ok
            && lots_ok
            && reservations_ok
            && grants_ok
            && levels_ok
            && overrides_ok
            && waitlist_ok
            && referral_ok
            && quotas_ok
            && refunds_ok
            && debts_ok
    }
}

pub(crate) fn account_map_key(user_id: &str, asset: &str) -> String {
    format!("{user_id}:{asset}")
}

fn matches_prefix(path: &str, prefix: &str) -> bool {
    path == prefix || path.strip_prefix(prefix).is_some_and(|r| r.starts_with('/'))
}

pub(crate) fn matches_path(lower_path: &str) -> bool {
    let collapsed = crate::routes::native_dispatch::collapsed_lower_path(lower_path);
    let trimmed = collapsed.trim_end_matches('/');
    if matches_prefix(trimmed, "/api/membership/operations")
        || matches_prefix(trimmed, "/api/admin/membership/operations")
    {
        return false;
    }
    matches_prefix(trimmed, "/api/membership") || matches_prefix(trimmed, "/api/admin/membership")
}

pub(crate) fn has_auth_headers(req: &HttpRequest) -> bool {
    req.headers.iter().any(|(k, _)| {
        k.eq_ignore_ascii_case("cookie")
            || k.eq_ignore_ascii_case("authorization")
            || k.eq_ignore_ascii_case("x-user-id")
    })
}

pub(crate) fn is_anonymous_public_request(req: &HttpRequest, ctx: &RequestContext) -> bool {
    ctx.auth_user.is_none() && !has_auth_headers(req)
}

pub(crate) fn catalog_cache_json(
    req: &HttpRequest,
    ctx: &RequestContext,
    value: &Value,
) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    let cache_control = if is_anonymous_public_request(req, ctx) {
        PUBLIC_SHARED_CACHE_CONTROL
    } else {
        PRIVATE_NO_STORE_CACHE_CONTROL
    };
    res.set_header("Cache-Control", cache_control);
    res
}

pub(crate) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", NO_STORE_CACHE_CONTROL);
    res
}

/// 혼합 모드 및 비인증 공개 요청용 무상태 카탈로그 패스트패스.
pub(crate) fn handle_public_stateless_catalog(
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Option<HttpResponse> {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        return None;
    }
    let lower = req.normalized_lower_path.trim_end_matches('/');
    match lower {
        "/api/membership/decorations/catalog" if is_anonymous_public_request(req, ctx) => {
            Some(catalog_cache_json(req, ctx, &decoration_catalog_json()))
        }
        "/api/membership/growth-milestones" if is_anonymous_public_request(req, ctx) => {
            Some(catalog_cache_json(
                req,
                ctx,
                &evaluate_growth_milestones_json(false, None),
            ))
        }
        "/api/membership/catalog" if is_anonymous_public_request(req, ctx) => {
            let empty_overrides = BTreeMap::new();
            Some(catalog_cache_json(
                req,
                ctx,
                &policy_catalog_json(&empty_overrides),
            ))
        }
        _ => None,
    }
}

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<MembershipWalletLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled("membership-wallet") {
        let Some(pool) = state.pg_rw.as_deref() else {
            return Err(pg17::unavailable_503());
        };
        return pg17::handle(state, pool, req, ctx);
    }
    let (lower, orig) = route_segments(req);
    let now_ms = unix_timestamp_ms();
    if let Some(res) = wallet_and_admin::handle(state, ledger, req, ctx, &lower, &orig, now_ms)? {
        return Ok(Some(res));
    }
    if let Some(res) = billing_and_quotas::handle(state, ledger, req, ctx, &lower, &orig, now_ms)? {
        return Ok(Some(res));
    }
    credit_checkout::handle(state, ledger, req, ctx, &lower, now_ms)
}

pub(crate) fn route_segments(req: &HttpRequest) -> (Vec<&str>, Vec<&str>) {
    let lower: Vec<&str> = req
        .normalized_lower_path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    (lower, orig)
}

pub(crate) fn parse_body_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    if req.body.is_empty() {
        return Ok(Map::new());
    }
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    Ok(match val {
        Value::Object(map) => map,
        _ => Map::new(),
    })
}

pub(crate) fn coded_error(
    status: u16,
    code: &str,
    message: &str,
    details: Option<Value>,
) -> ApiError {
    let err_label = crate::http_types::reason_phrase(status);
    let mut map = Map::new();
    map.insert("statusCode".into(), json!(status));
    map.insert("error".into(), json!(err_label));
    map.insert("code".into(), json!(code));
    map.insert("message".into(), json!(message));
    if let Some(det) = details {
        map.insert("details".into(), det);
    }
    ApiError::new(status, Value::Object(map))
}

fn require_user_actor(state: &CoreState, ctx: &RequestContext) -> Result<Actor, ApiError> {
    state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

fn require_user_actor_coded(
    state: &CoreState,
    ctx: &RequestContext,
    missing_code: &str,
) -> Result<Actor, ApiError> {
    state
        .domain_actor(ctx)?
        .ok_or_else(|| coded_error(403, missing_code, "로그인이 필요해요.", None))
}

fn require_admin_read(state: &CoreState, ctx: &RequestContext) -> Result<Actor, ApiError> {
    let actor = require_user_actor(state, ctx)?;
    if !actor.staff() {
        return Err(ApiError::forbidden("관리자 권한이 필요해요."));
    }
    Ok(actor)
}

fn require_admin_mutation(state: &CoreState, ctx: &RequestContext) -> Result<Actor, ApiError> {
    let actor = require_user_actor(state, ctx)?;
    if !actor.staff() {
        return Err(ApiError::forbidden("관리자 권한이 필요해요."));
    }
    if actor.role != "admin" {
        return Err(ApiError::new(
            403,
            json!({ "error": "이 고위험 변경은 관리자만 실행할 수 있어요." }),
        ));
    }
    Ok(actor)
}

pub(crate) fn bounded_str(raw: &str, max_chars: usize) -> String {
    raw.trim().chars().take(max_chars).collect()
}

pub(crate) fn bounded_text(val: Option<&Value>, max_chars: usize) -> String {
    match val.and_then(Value::as_str) {
        Some(raw) => bounded_str(raw, max_chars),
        None => String::new(),
    }
}

pub(crate) fn parse_safe_i64(val: Option<&Value>) -> Option<i64> {
    match val? {
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                return Some(i);
            }
            let f = n.as_f64()?;
            if f.is_finite()
                && f.fract() == 0.0
                && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&f)
            {
                Some(f as i64)
            } else {
                None
            }
        }
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return None;
            }
            trimmed.parse::<i64>().ok()
        }
        _ => None,
    }
}

pub(crate) fn parse_trunc_i64(val: Option<&Value>) -> Option<i64> {
    match val? {
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                return Some(i);
            }
            let f = n.as_f64()?;
            if f.is_finite() && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&f) {
                Some(f.trunc() as i64)
            } else {
                None
            }
        }
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return None;
            }
            let f = trimmed.parse::<f64>().ok()?;
            if f.is_finite() && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&f) {
                Some(f.trunc() as i64)
            } else {
                None
            }
        }
        _ => None,
    }
}

pub(crate) fn positive_u64(val: Option<&Value>, label: &str, max: u64) -> Result<u64, ApiError> {
    let parsed = parse_safe_i64(val)
        .filter(|&n| n >= 1 && (n as u64) <= max)
        .ok_or_else(|| ApiError::bad_request(&format!("{label} 값이 올바르지 않아요.")))?;
    Ok(parsed as u64)
}

pub(crate) fn non_negative_u64(val: Option<&Value>, label: &str, max: u64) -> Result<u64, ApiError> {
    let parsed = parse_safe_i64(val)
        .filter(|&n| n >= 0 && (n as u64) <= max)
        .ok_or_else(|| ApiError::bad_request(&format!("{label} 값이 올바르지 않아요.")))?;
    Ok(parsed as u64)
}

pub(crate) fn signed_non_zero_i64(
    val: Option<&Value>,
    label: &str,
    max: i64,
) -> Result<i64, ApiError> {
    let parsed = parse_safe_i64(val)
        .filter(|&n| n != 0 && n.abs() <= max)
        .ok_or_else(|| ApiError::bad_request(&format!("{label} 값이 올바르지 않아요.")))?;
    Ok(parsed)
}

pub(crate) fn source_priority(source: &str) -> u32 {
    if matches!(source, "promotion" | "event" | "compensation") {
        10
    } else if source == "refund" {
        15
    } else if source.starts_with("activity:") {
        20
    } else if source == "membership" {
        30
    } else if source == "admin" {
        40
    } else if source == "purchase" {
        900
    } else {
        100
    }
}

pub(crate) fn kst_day_bounds(now_ms: u64) -> (String, u64, u64) {
    let shifted = now_ms.saturating_add(KST_OFFSET_MS);
    let day_key = utc_day_key(shifted);
    let start_ms = ((shifted / DAY_MS) * DAY_MS).saturating_sub(KST_OFFSET_MS);
    (day_key, start_ms, start_ms.saturating_add(DAY_MS))
}

pub(crate) fn kst_month_bounds(now_ms: u64) -> (String, u64, u64) {
    let shifted = now_ms.saturating_add(KST_OFFSET_MS);
    let iso = format_iso8601_utc(shifted);
    let year: i64 = iso[0..4].parse().unwrap_or(2026);
    let month: u32 = iso[5..7].parse().unwrap_or(1);
    let cycle_key = format!("{year:04}-{month:02}");
    let (next_year, next_month) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let start_ms = parse_iso8601_ms(&format!("{year:04}-{month:02}-01T00:00:00.000+09:00"))
        .and_then(|v| u64::try_from(v).ok())
        .unwrap_or(0);
    let end_ms = parse_iso8601_ms(&format!(
        "{next_year:04}-{next_month:02}-01T00:00:00.000+09:00"
    ))
    .and_then(|v| u64::try_from(v).ok())
    .unwrap_or_else(|| start_ms.saturating_add(31 * DAY_MS));
    (cycle_key, start_ms, end_ms)
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            let leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
            if leap {
                29
            } else {
                28
            }
        }
        _ => 30,
    }
}

pub(crate) fn add_utc_months_ms(ms: u64, months: u32) -> u64 {
    let iso = format_iso8601_utc(ms);
    let year: i64 = iso[0..4].parse().unwrap_or(2026);
    let month: u32 = iso[5..7].parse().unwrap_or(1);
    let day: u32 = iso[8..10].parse().unwrap_or(1);
    let total = year * 12 + i64::from(month - 1) + i64::from(months);
    let ny = total.div_euclid(12);
    let nm = (total.rem_euclid(12) + 1) as u32;
    let nd = day.min(days_in_month(ny, nm));
    let time_part = &iso[10..];
    parse_iso8601_ms(&format!("{ny:04}-{nm:02}-{nd:02}{time_part}"))
        .and_then(|v| u64::try_from(v).ok())
        .unwrap_or_else(|| ms.saturating_add(u64::from(months) * 30 * DAY_MS))
}

#[cfg(test)]
mod path_match_tests {
    use super::matches_path;

    #[test]
    fn matches_path_collapses_double_slashes_and_excludes_operations() {
        assert!(matches_path("/api/membership//catalog"));
        assert!(matches_path("/api//admin//membership/catalog/"));
        assert!(!matches_path("/api/admin//membership/operations"));
        assert!(!matches_path("/api/membership//operations/overview"));
        assert!(!matches_path("/api/membership-other"));
    }
}
