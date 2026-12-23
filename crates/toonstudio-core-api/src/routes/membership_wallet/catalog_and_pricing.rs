#![forbid(unsafe_code)]
//! 멤버십 정책 카탈로그 · 단가 · 크레딧 팩 · 꾸미기 카탈로그 · 성장 마일스톤 · 메타데이터 정제.

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};

use super::{parse_safe_i64, PolicyOverrideRecord, DAY_MS};

pub(crate) const PUBLIC_WALLET_ASSET: &str = "reward_point";
pub(crate) const POINT_EXPIRY_DAYS: u64 = 365;
pub(crate) const ACTIVITY_REWARD_EXPIRY_DAYS: u64 = 90;
pub(crate) const MONTHLY_ACTIVITY_CREDIT_POOL_CAP: u64 = 50_000;
pub(crate) const REFERRAL_BONUS_CREDITS: u64 = 100;
pub(crate) const KRW_PER_CREDIT: u64 = 10;
pub(crate) const MARKETPLACE_FEE_RATE_NUMERATOR: u64 = 20;
pub(crate) const MARKETPLACE_FEE_RATE_DENOMINATOR: u64 = 100;
pub(crate) const CREDIT_PURCHASES_ENABLED: bool = false;
pub(crate) const FREE_ENTRY_GENERATION_COOLDOWN_SECS: u64 = 30;

pub(crate) const ACTIVITY_CLAIM_METADATA_MAX_KEYS: usize = 8;
pub(crate) const ACTIVITY_CLAIM_METADATA_MAX_KEY_LEN: usize = 40;
pub(crate) const ACTIVITY_CLAIM_METADATA_MAX_VAL_LEN: usize = 120;

const MB: u64 = 1_000_000;
const GB: u64 = 1_000 * MB;

pub(crate) const MEMBERSHIP_PLAN_IDS: [&str; 4] = ["free", "creator", "pro", "team"];

pub(crate) const ACTIVITY_POINT_KEYS: [&str; 6] = [
    "creator.work.created",
    "creator.work.published",
    "community.post.created",
    "community.comment.created",
    "fortune.used",
    "playground.used",
];

pub(crate) const CREDIT_FEATURE_KEYS: [&str; 12] = [
    "ai.text.generate",
    "ai.translation",
    "ai.image.analyze",
    "ai.image.removeBackground",
    "ai.image.upscale",
    "ai.image.generate",
    "ai.storyboard.generate",
    "ai.voice.generate",
    "ai.video.generate",
    "ai.3d.generate",
    "market.purchase",
    "render.server",
];

pub(crate) const MEMBERSHIP_ENTITLEMENT_KEYS: [&str; 22] = [
    "storage.bytes",
    "storage.warningRatio",
    "upload.file.maxBytes",
    "upload.daily.maxBytes",
    "upload.concurrent",
    "canvas.maxHeightPx",
    "render.concurrent",
    "retention.versionsDays",
    "retention.trashDays",
    "collaboration.members",
    "collaboration.viewers",
    "collaboration.videoPeers",
    "collaboration.canvasPeers",
    "ai.monthlyTokens",
    "credit.monthlyIncluded",
    "credit.dailyLimit",
    "market.sell",
    "market.bulkUpload",
    "export.highResolution",
    "feature.webgpuExport",
    "feature.cmykSoftProof",
    "feature.customPlugins",
];

pub(crate) fn is_membership_plan_id(v: &str) -> bool {
    MEMBERSHIP_PLAN_IDS.contains(&v)
}

pub(crate) fn is_activity_point_key(v: &str) -> bool {
    ACTIVITY_POINT_KEYS.contains(&v)
}

pub(crate) fn is_credit_feature_key(v: &str) -> bool {
    CREDIT_FEATURE_KEYS.contains(&v)
}

pub(crate) fn is_creator_level(v: &str) -> bool {
    matches!(v, "new" | "verified" | "active" | "trusted" | "professional" | "partner")
}

pub(crate) fn is_trust_level(v: &str) -> bool {
    matches!(v, "new" | "verified" | "trusted" | "restricted")
}

pub(crate) fn is_seller_level(v: &str) -> bool {
    matches!(v, "none" | "starter" | "verified" | "professional")
}

pub(crate) fn is_valid_policy_key(key: &str) -> bool {
    key.strip_prefix("plan:").is_some_and(is_membership_plan_id)
        || key.strip_prefix("activity:").is_some_and(is_activity_point_key)
        || key.strip_prefix("credit:").is_some_and(is_credit_feature_key)
}

pub(crate) fn plan_rank(plan_id: &str) -> u8 {
    match plan_id {
        "creator" => 1,
        "pro" => 2,
        "team" => 3,
        _ => 0,
    }
}

pub(crate) fn is_free_entry_generation_feature(feature: &str) -> bool {
    !matches!(feature, "ai.text.generate" | "ai.translation" | "market.purchase")
}

pub(crate) fn automatic_creator_level(
    verified_creator: bool,
    published_works: u64,
    activity_points: u64,
) -> &'static str {
    if !verified_creator {
        return "new";
    }
    if published_works >= 20 && activity_points >= 5_000 {
        return "professional";
    }
    if published_works >= 5 && activity_points >= 1_500 {
        return "trusted";
    }
    if published_works >= 1 && activity_points >= 300 {
        return "active";
    }
    "verified"
}

pub(crate) fn reward_point_expiry_ms(now_ms: u64) -> u64 {
    now_ms.saturating_add(POINT_EXPIRY_DAYS * DAY_MS)
}

pub(crate) fn activity_reward_expiry_ms(now_ms: u64) -> u64 {
    now_ms.saturating_add(ACTIVITY_REWARD_EXPIRY_DAYS * DAY_MS)
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct ActivityPointPolicy {
    pub key: &'static str,
    pub label: &'static str,
    pub points: u64,
    pub daily_grant_limit: u64,
    pub cooldown_seconds: u64,
    pub claim_mode: &'static str,
}

const BASE_ACTIVITY_POLICIES: [ActivityPointPolicy; 6] = [
    ActivityPointPolicy { key: "creator.work.created", label: "새 작품 만들기", points: 20, daily_grant_limit: 3, cooldown_seconds: 60, claim_mode: "server" },
    ActivityPointPolicy { key: "creator.work.published", label: "작품 공개", points: 100, daily_grant_limit: 2, cooldown_seconds: 300, claim_mode: "server" },
    ActivityPointPolicy { key: "community.post.created", label: "커뮤니티 글 작성", points: 15, daily_grant_limit: 5, cooldown_seconds: 60, claim_mode: "server" },
    ActivityPointPolicy { key: "community.comment.created", label: "댓글 작성", points: 3, daily_grant_limit: 10, cooldown_seconds: 20, claim_mode: "server" },
    ActivityPointPolicy { key: "fortune.used", label: "운세 이용", points: 2, daily_grant_limit: 3, cooldown_seconds: 60, claim_mode: "server" },
    ActivityPointPolicy { key: "playground.used", label: "놀이터 이용", points: 3, daily_grant_limit: 5, cooldown_seconds: 120, claim_mode: "client" },
];

pub(crate) fn base_activity_policy(key: &str) -> Option<ActivityPointPolicy> {
    BASE_ACTIVITY_POLICIES.iter().copied().find(|p| p.key == key)
}

pub(crate) fn effective_activity_policy(
    key: &str,
    overrides: &BTreeMap<String, PolicyOverrideRecord>,
) -> Option<ActivityPointPolicy> {
    let mut base = base_activity_policy(key)?;
    if let Some(obj) = overrides
        .get(&format!("activity:{key}"))
        .filter(|o| o.active)
        .and_then(|o| o.value.as_object())
    {
        let safe = |field: &str, fallback: u64, max: u64| -> u64 {
            parse_safe_i64(obj.get(field))
                .filter(|&n| n >= 0 && (n as u64) <= max)
                .map_or(fallback, |n| n as u64)
        };
        base.points = safe("points", base.points, 100_000);
        base.daily_grant_limit = safe("dailyGrantLimit", base.daily_grant_limit, 1_000);
        base.cooldown_seconds = safe("cooldownSeconds", base.cooldown_seconds, 86_400);
    }
    Some(base)
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct CreditCostPolicy {
    pub key: &'static str,
    pub base_credits: u64,
    pub minimum_credits: u64,
    pub maximum_credits: u64,
}

const BASE_CREDIT_COSTS: [CreditCostPolicy; 12] = [
    CreditCostPolicy { key: "ai.text.generate", base_credits: 1, minimum_credits: 1, maximum_credits: 20 },
    CreditCostPolicy { key: "ai.translation", base_credits: 2, minimum_credits: 2, maximum_credits: 40 },
    CreditCostPolicy { key: "ai.image.analyze", base_credits: 2, minimum_credits: 2, maximum_credits: 20 },
    CreditCostPolicy { key: "ai.image.removeBackground", base_credits: 2, minimum_credits: 2, maximum_credits: 10 },
    CreditCostPolicy { key: "ai.image.upscale", base_credits: 4, minimum_credits: 4, maximum_credits: 40 },
    CreditCostPolicy { key: "ai.image.generate", base_credits: 8, minimum_credits: 5, maximum_credits: 80 },
    CreditCostPolicy { key: "ai.storyboard.generate", base_credits: 10, minimum_credits: 5, maximum_credits: 100 },
    CreditCostPolicy { key: "ai.voice.generate", base_credits: 12, minimum_credits: 4, maximum_credits: 240 },
    CreditCostPolicy { key: "ai.video.generate", base_credits: 80, minimum_credits: 30, maximum_credits: 500 },
    CreditCostPolicy { key: "ai.3d.generate", base_credits: 20, minimum_credits: 10, maximum_credits: 200 },
    CreditCostPolicy { key: "market.purchase", base_credits: 1, minimum_credits: 1, maximum_credits: 1_000_000 },
    CreditCostPolicy { key: "render.server", base_credits: 5, minimum_credits: 1, maximum_credits: 200 },
];

pub(crate) fn effective_credit_cost(
    feature: &str,
    overrides: &BTreeMap<String, PolicyOverrideRecord>,
) -> Option<CreditCostPolicy> {
    let mut policy = BASE_CREDIT_COSTS.iter().copied().find(|c| c.key == feature)?;
    if let Some(obj) = overrides
        .get(&format!("credit:{feature}"))
        .filter(|o| o.active)
        .and_then(|o| o.value.as_object())
    {
        let safe = |field: &str, fallback: u64| -> u64 {
            parse_safe_i64(obj.get(field))
                .filter(|&n| (1..=1_000_000).contains(&n))
                .map_or(fallback, |n| n as u64)
        };
        let lower = safe("minimumCredits", policy.minimum_credits);
        let upper = lower.max(safe("maximumCredits", policy.maximum_credits));
        policy.minimum_credits = lower;
        policy.maximum_credits = upper;
        policy.base_credits = safe("baseCredits", policy.base_credits).clamp(lower, upper);
    }
    Some(policy)
}

pub(crate) fn estimate_credits(
    feature: &str,
    units: u64,
    overrides: &BTreeMap<String, PolicyOverrideRecord>,
) -> Option<(u64, CreditCostPolicy)> {
    let policy = effective_credit_cost(feature, overrides)?;
    let raw = policy.base_credits.saturating_mul(units);
    Some((raw.clamp(policy.minimum_credits, policy.maximum_credits), policy))
}

struct PlanSpec {
    id: &'static str,
    label: &'static str,
    description: &'static str,
    storage_bytes: u64,
    file_max: u64,
    daily_upload: u64,
    concurrent_upload: u64,
    canvas_max_h: u64,
    render_concurrent: u64,
    versions_days: u64,
    trash_days: u64,
    collab_members: u64,
    collab_viewers: u64,
    video_peers: u64,
    canvas_peers: u64,
    ai_monthly_tokens: u64,
    credit_monthly: u64,
    credit_daily: u64,
    market_sell: bool,
    market_bulk: bool,
    pro_features: bool,
}

const PLAN_SPECS: [PlanSpec; 4] = [
    PlanSpec {
        id: "free", label: "Free",
        description: "기본 창작·커뮤니티 기능과 개인 작업을 위한 시작 등급",
        storage_bytes: 10 * GB, file_max: 250 * MB, daily_upload: 2 * GB, concurrent_upload: 3,
        canvas_max_h: 10_000, render_concurrent: 1, versions_days: 30, trash_days: 30,
        collab_members: 3, collab_viewers: 20, video_peers: 4, canvas_peers: 10,
        ai_monthly_tokens: 100, credit_monthly: 500, credit_daily: 150,
        market_sell: false, market_bulk: false, pro_features: false,
    },
    PlanSpec {
        id: "creator", label: "Creator",
        description: "꾸준히 작품을 제작·공개하는 개인 창작자를 위한 운영 등급",
        storage_bytes: 100 * GB, file_max: GB, daily_upload: 10 * GB, concurrent_upload: 5,
        canvas_max_h: 50_000, render_concurrent: 2, versions_days: 90, trash_days: 30,
        collab_members: 8, collab_viewers: 100, video_peers: 6, canvas_peers: 25,
        ai_monthly_tokens: 2_000, credit_monthly: 2_000, credit_daily: 500,
        market_sell: true, market_bulk: false, pro_features: true,
    },
    PlanSpec {
        id: "pro", label: "Pro",
        description: "고용량 제작·배포와 고급 협업을 위한 전문 창작자 등급",
        storage_bytes: 500 * GB, file_max: 2 * GB, daily_upload: 30 * GB, concurrent_upload: 10,
        canvas_max_h: 200_000, render_concurrent: 4, versions_days: 365, trash_days: 30,
        collab_members: 20, collab_viewers: 500, video_peers: 10, canvas_peers: 50,
        ai_monthly_tokens: 10_000, credit_monthly: 5_000, credit_daily: 1_500,
        market_sell: true, market_bulk: true, pro_features: true,
    },
    PlanSpec {
        id: "team", label: "Team",
        description: "스튜디오·팀 단위 장기 제작과 다인 협업을 위한 최상위 운영 등급",
        storage_bytes: 1_000 * GB, file_max: 5 * GB, daily_upload: 100 * GB, concurrent_upload: 20,
        canvas_max_h: 1_000_000, render_concurrent: 8, versions_days: 730, trash_days: 60,
        collab_members: 100, collab_viewers: 2_000, video_peers: 12, canvas_peers: 100,
        ai_monthly_tokens: 50_000, credit_monthly: 20_000, credit_daily: 5_000,
        market_sell: true, market_bulk: true, pro_features: true,
    },
];

fn plan_entitlements_map(spec: &PlanSpec) -> Map<String, Value> {
    let mut m = Map::new();
    m.insert("storage.bytes".into(), json!(spec.storage_bytes));
    m.insert("storage.warningRatio".into(), json!(0.8));
    m.insert("upload.file.maxBytes".into(), json!(spec.file_max));
    m.insert("upload.daily.maxBytes".into(), json!(spec.daily_upload));
    m.insert("upload.concurrent".into(), json!(spec.concurrent_upload));
    m.insert("canvas.maxHeightPx".into(), json!(spec.canvas_max_h));
    m.insert("render.concurrent".into(), json!(spec.render_concurrent));
    m.insert("retention.versionsDays".into(), json!(spec.versions_days));
    m.insert("retention.trashDays".into(), json!(spec.trash_days));
    m.insert("collaboration.members".into(), json!(spec.collab_members));
    m.insert("collaboration.viewers".into(), json!(spec.collab_viewers));
    m.insert("collaboration.videoPeers".into(), json!(spec.video_peers));
    m.insert("collaboration.canvasPeers".into(), json!(spec.canvas_peers));
    m.insert("ai.monthlyTokens".into(), json!(spec.ai_monthly_tokens));
    m.insert("credit.monthlyIncluded".into(), json!(spec.credit_monthly));
    m.insert("credit.dailyLimit".into(), json!(spec.credit_daily));
    m.insert("market.sell".into(), json!(spec.market_sell));
    m.insert("market.bulkUpload".into(), json!(spec.market_bulk));
    m.insert("export.highResolution".into(), json!(spec.pro_features));
    m.insert("feature.webgpuExport".into(), json!(spec.pro_features));
    m.insert("feature.cmykSoftProof".into(), json!(spec.pro_features));
    m.insert("feature.customPlugins".into(), json!(spec.pro_features));
    m
}

pub(crate) fn effective_plan_policy_json(
    plan_id: &str,
    overrides: &BTreeMap<String, PolicyOverrideRecord>,
) -> Value {
    let spec = PLAN_SPECS
        .iter()
        .find(|p| p.id == plan_id)
        .unwrap_or(&PLAN_SPECS[0]);
    let mut entitlements = plan_entitlements_map(spec);
    if let Some(raw_ent) = overrides
        .get(&format!("plan:{}", spec.id))
        .filter(|o| o.active)
        .and_then(|o| o.value.get("entitlements"))
        .and_then(Value::as_object)
    {
        for (k, v) in raw_ent {
            if !MEMBERSHIP_ENTITLEMENT_KEYS.contains(&k.as_str()) {
                continue;
            }
            let Some(expected) = entitlements.get(k) else {
                continue;
            };
            if expected.is_boolean() {
                if let Some(b) = v.as_bool() {
                    entitlements.insert(k.clone(), json!(b));
                }
            } else if expected.is_number() {
                let parsed = match v {
                    Value::Number(n) => n.as_f64(),
                    Value::String(s) => s.trim().parse::<f64>().ok(),
                    _ => None,
                };
                if let Some(num) = parsed.filter(|n| n.is_finite() && *n >= 0.0) {
                    let is_credit_int = k == "credit.monthlyIncluded" || k == "credit.dailyLimit";
                    if k == "credit.dailyLimit" && num < 1.0 {
                        continue;
                    }
                    if is_credit_int {
                        if num.fract() == 0.0 && num <= 10_000_000.0 {
                            entitlements.insert(k.clone(), json!(num as u64));
                        }
                    } else if num.fract() == 0.0 && num <= (u64::MAX as f64) && k != "storage.warningRatio" {
                        entitlements.insert(k.clone(), json!(num as u64));
                    } else {
                        entitlements.insert(k.clone(), json!(num));
                    }
                }
            }
        }
    }
    json!({
        "id": spec.id,
        "label": spec.label,
        "description": spec.description,
        "entitlements": Value::Object(entitlements),
    })
}

pub(crate) fn economy_policy_json() -> Value {
    json!({
        "mode": "dual-wallet-beta",
        "paymentsEnabled": false,
        "studioCreditsEnabled": true,
        "membershipCreditsEnabled": true,
        "creditPurchasesEnabled": CREDIT_PURCHASES_ENABLED,
        "publicAsset": PUBLIC_WALLET_ASSET,
        "pointExpiryDays": POINT_EXPIRY_DAYS,
        "purchasedCreditExpiryDays": Value::Null,
        "fairUseLimitsApplyDuringBeta": true,
    })
}

pub(crate) fn reward_milestones_json() -> Value {
    json!({
        "welcome": { "points": 100, "label": "신규 가입 웰컴" },
        "profile-complete": { "points": 100, "label": "크리에이터 프로필 완성" },
        "first-public-work": { "points": 300, "label": "첫 작품 공개" },
        "beta-feedback-accepted": { "points": 150, "label": "채택된 베타 피드백" },
        "bug-report-accepted": { "points": 100, "label": "채택된 버그 제보" },
    })
}

pub(crate) fn growth_milestones_list_json() -> Vec<Value> {
    vec![
        json!({
            "id": "first-work",
            "titleKey": "growth.milestone.firstWork.title",
            "descriptionKey": "growth.milestone.firstWork.description",
            "reward": { "category": "serialization", "activityKey": "creator.work.published", "status": "linked" },
        }),
        json!({
            "id": "first-episode",
            "titleKey": "growth.milestone.firstEpisode.title",
            "descriptionKey": "growth.milestone.firstEpisode.description",
            "reward": { "category": "serialization", "activityKey": "creator.work.published", "status": "linked" },
        }),
        json!({
            "id": "first-market-listing",
            "titleKey": "growth.milestone.firstMarketListing.title",
            "descriptionKey": "growth.milestone.firstMarketListing.description",
            "reward": { "category": "event", "activityKey": Value::Null, "status": "reward-key-pending" },
        }),
    ]
}

pub(crate) fn evaluate_growth_milestones_json(
    authenticated: bool,
    counts: Option<(u64, u64, u64)>,
) -> Value {
    let (works, episodes, listings) = counts.unwrap_or((0, 0, 0));
    let milestones = growth_milestones_list_json();
    let evidence = [works, episodes, listings];
    let resolved = [
        json!({ "category": "serialization", "activityKey": "creator.work.published" }),
        json!({ "category": "serialization", "activityKey": "creator.work.published" }),
        Value::Null,
    ];
    let evaluation: Vec<Value> = milestones
        .iter()
        .enumerate()
        .map(|(i, m)| {
            json!({
                "milestone": m,
                "completed": evidence[i] >= 1,
                "evidenceCount": evidence[i],
                "resolvedReward": resolved[i],
            })
        })
        .collect();
    let mut out = Map::new();
    out.insert("authenticated".into(), json!(authenticated));
    out.insert("milestones".into(), Value::Array(milestones));
    if authenticated {
        out.insert("counts".into(), json!({
            "publishedWorkCount": works,
            "publishedEpisodeCount": episodes,
            "marketListingCount": listings,
        }));
    }
    out.insert("evaluation".into(), Value::Array(evaluation));
    out.insert("rewardLinksValid".into(), json!(true));
    out.insert("rewardLinkProblems".into(), json!([]));
    Value::Object(out)
}

pub(crate) fn policy_catalog_json(overrides: &BTreeMap<String, PolicyOverrideRecord>) -> Value {
    let plans: Vec<Value> = MEMBERSHIP_PLAN_IDS
        .iter()
        .map(|pid| effective_plan_policy_json(pid, overrides))
        .collect();
    let activity_rewards: Vec<Value> = ACTIVITY_POINT_KEYS
        .iter()
        .filter_map(|key| effective_activity_policy(key, overrides))
        .map(|p| json!({
            "key": p.key, "label": p.label, "points": p.points,
            "dailyGrantLimit": p.daily_grant_limit, "cooldownSeconds": p.cooldown_seconds,
            "claimMode": p.claim_mode,
        }))
        .collect();
    json!({
        "economy": economy_policy_json(),
        "plans": plans,
        "activityRewards": activity_rewards,
        "rewardMilestones": reward_milestones_json(),
        "growthMilestones": growth_milestones_list_json(),
        "policyNotes": {
            "paymentsEnabled": false,
            "pointsAreCashEquivalent": false,
            "fairUseLimitsApplyDuringBeta": true,
        },
    })
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct CreditPack {
    pub id: &'static str,
    pub credits: u64,
    pub krw_price: u64,
}

pub(crate) const CREDIT_PACK_CATALOG: [CreditPack; 4] = [
    CreditPack { id: "credit-pack-100", credits: 100, krw_price: 1_000 },
    CreditPack { id: "credit-pack-500", credits: 500, krw_price: 5_000 },
    CreditPack { id: "credit-pack-1000", credits: 1_000, krw_price: 10_000 },
    CreditPack { id: "credit-pack-5000", credits: 5_000, krw_price: 50_000 },
];

pub(crate) fn find_credit_pack(pack_id: &str) -> Option<CreditPack> {
    let trimmed = pack_id.trim();
    CREDIT_PACK_CATALOG
        .iter()
        .copied()
        .find(|p| p.id == trimmed && p.credits > 0 && p.krw_price == p.credits * KRW_PER_CREDIT)
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct DecorationCreditItem {
    pub id: &'static str,
    pub price_credits: u64,
    pub note: &'static str,
}

pub(crate) const DECORATION_CREDIT_CATALOG: [DecorationCreditItem; 3] = [
    DecorationCreditItem { id: "decoration.sample.potted-plant", price_credits: 50, note: "샘플: 화분 장식 (구조 정의만, 콘텐츠 없음)" },
    DecorationCreditItem { id: "decoration.sample.neon-sign", price_credits: 120, note: "샘플: 네온 간판 장식 (구조 정의만, 콘텐츠 없음)" },
    DecorationCreditItem { id: "decoration.sample.floor-rug", price_credits: 80, note: "샘플: 바닥 러그 장식 (구조 정의만, 콘텐츠 없음)" },
];

pub(crate) fn find_decoration_credit_item(item_id: &str) -> Option<DecorationCreditItem> {
    let trimmed = item_id.trim();
    DECORATION_CREDIT_CATALOG.iter().copied().find(|i| i.id == trimmed)
}

pub(crate) fn decoration_catalog_json() -> Value {
    Value::Array(
        DECORATION_CREDIT_CATALOG
            .iter()
            .map(|i| json!({ "id": i.id, "priceCredits": i.price_credits, "note": i.note }))
            .collect(),
    )
}

pub(crate) fn billing_mode_catalog_json(paid_operations_enabled: bool) -> Value {
    let credit_packs: Vec<Value> = CREDIT_PACK_CATALOG
        .iter()
        .map(|p| json!({ "id": p.id, "credits": p.credits, "krwPrice": p.krw_price }))
        .collect();
    json!({
        "paidOperationsEnabled": paid_operations_enabled,
        "mode": if paid_operations_enabled { "paid-credit-active" } else { "free-activity-beta" },
        "subscriptionsEnabled": paid_operations_enabled,
        "creditPurchasesEnabled": paid_operations_enabled && CREDIT_PURCHASES_ENABLED,
        "krwPerCredit": KRW_PER_CREDIT,
        "activityRewardExpiryDays": ACTIVITY_REWARD_EXPIRY_DAYS,
        "monthlyActivityCreditPoolCap": MONTHLY_ACTIVITY_CREDIT_POOL_CAP,
        "creditPacks": credit_packs,
        "subscriptionPlans": [
            { "planId": "creator", "label": "Creator", "monthlyIncludedCredits": 2_000, "monthlyPriceKrw": 9_900, "targetRoleKo": "개인 연재·일러스트 창작자" },
            { "planId": "pro", "label": "Pro", "monthlyIncludedCredits": 5_000, "monthlyPriceKrw": 19_900, "targetRoleKo": "전문 작가·고해상도 원고 제작" },
            { "planId": "team", "label": "Team", "monthlyIncludedCredits": 20_000, "monthlyPriceKrw": 29_000, "targetRoleKo": "소규모 웹툰 제작팀(PD 결재·비교 검수·승인본 인계)" },
        ],
        "activityCreditRewards": [
            { "id": "webtoon", "category": "serialization", "activityKey": "creator.work.published", "labelKo": "웹툰 작품·회차 공개 업로드", "labelEn": "Publish a webtoon episode or short", "amountCredits": 50, "dailyCapPerAccount": 1, "expiryDays": 90 },
            { "id": "illustration", "category": "serialization", "activityKey": "creator.work.published", "labelKo": "그림·일러스트·작화 업로드", "labelEn": "Upload an illustration or artwork", "amountCredits": 30, "dailyCapPerAccount": 1, "expiryDays": 90 },
            { "id": "workspace", "category": "serialization", "activityKey": "creator.work.created", "labelKo": "새 공유 검수·파티 작업방 개설", "labelEn": "Create a shared review or party workspace", "amountCredits": 20, "dailyCapPerAccount": 1, "expiryDays": 90 },
            { "id": "post", "category": "contribution", "activityKey": "community.post.created", "labelKo": "커뮤니티 창작글·작업기 게시", "labelEn": "Publish a community creative post", "amountCredits": 10, "dailyCapPerAccount": 1, "expiryDays": 90 },
            { "id": "comment", "category": "contribution", "activityKey": "community.comment.created", "labelKo": "작품 감상·피드백 댓글 작성", "labelEn": "Leave a constructive comment", "amountCredits": 5, "dailyCapPerAccount": 1, "expiryDays": 90 },
        ],
        "milestoneCreditRewards": [
            { "id": "welcome", "labelKo": "신규 가입 첫 시작 보너스", "labelEn": "Welcome starter bonus", "amountCredits": 50, "capRuleKo": "계정당 1회", "capRuleEn": "Once per account", "expiryDays": 90 },
            { "id": "first-public-work", "labelKo": "첫 작품·회차 공개 달성", "labelEn": "First public release milestone", "amountCredits": 100, "capRuleKo": "계정당 1회", "capRuleEn": "Once per account", "expiryDays": 90 },
            { "id": "referral-invite", "labelKo": "동료 작가·어시 초대 합류 (양방향)", "labelEn": "Teammate referral bonus (both sides)", "amountCredits": REFERRAL_BONUS_CREDITS, "capRuleKo": "피초대 계정당 1회", "capRuleEn": "Once per invited account", "expiryDays": 90 },
            { "id": "beta-feedback-accepted", "labelKo": "베타 안정성·검수 피드백 채택", "labelEn": "Accepted stability feedback reward", "amountCredits": 100, "capRuleKo": "운영 검토 채택 건별", "capRuleEn": "Per accepted feedback", "expiryDays": 90 },
            { "id": "bug-report-accepted", "labelKo": "저장·복구 버그 제보 채택", "labelEn": "Accepted recovery bug report reward", "amountCredits": 100, "capRuleKo": "운영 검토 채택 건별", "capRuleEn": "Per accepted report", "expiryDays": 90 },
        ],
    })
}

pub(crate) fn credits_for_krw(krw_amount: u64) -> u64 {
    if krw_amount == 0 {
        0
    } else {
        krw_amount.div_ceil(KRW_PER_CREDIT)
    }
}

pub(crate) fn marketplace_fee_credits(price_credits: u64) -> u64 {
    price_credits.saturating_mul(MARKETPLACE_FEE_RATE_NUMERATOR) / MARKETPLACE_FEE_RATE_DENOMINATOR
}

pub(crate) fn marketplace_seller_credits(price_credits: u64) -> u64 {
    price_credits.saturating_sub(marketplace_fee_credits(price_credits))
}

pub(crate) fn sanitize_activity_claim_metadata(raw: Option<&Value>) -> Map<String, Value> {
    let mut out = Map::new();
    let Some(Value::Object(obj)) = raw else {
        return out;
    };
    for (k, v) in obj {
        if out.len() >= ACTIVITY_CLAIM_METADATA_MAX_KEYS {
            break;
        }
        let k_len = k.chars().count();
        if k_len == 0 || k_len > ACTIVITY_CLAIM_METADATA_MAX_KEY_LEN {
            continue;
        }
        match v {
            Value::String(s) => {
                let truncated: String = s.chars().take(ACTIVITY_CLAIM_METADATA_MAX_VAL_LEN).collect();
                out.insert(k.clone(), Value::String(truncated));
            }
            Value::Number(n) if n.as_f64().is_some_and(f64::is_finite) => {
                out.insert(k.clone(), Value::Number(n.clone()));
            }
            Value::Bool(b) => {
                out.insert(k.clone(), Value::Bool(*b));
            }
            _ => {}
        }
    }
    out
}
