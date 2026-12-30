#![forbid(unsafe_code)]
//! `membership_wallet` 크레딧 지출 · 꾸미기 · 크레딧 팩 · 마켓 체크아웃 PG17 직접 읽기/쓰기.
//!
//! - 진입 게이트 우선순위: 모든 경로는 `paid_operations_enabled == false`일 때
//!   인증·상품 조회·운영 가드보다 먼저 `403 PAID_OPERATIONS_DISABLED`로 차단한다 (저장소 장애 시 `503`).
//! - `PgRwError::Forbidden`/`BadRequest`/`NotFound`/`Unavailable`는 코드 필드가 없으므로
//!   `"{code}: {한국어 메시지}"` 형식으로 직렬화하고, `Conflict`는 `code` 필드에 원문을 담는다.
//! - 런타임 DDL·외부 PG(HTTP/SDK) 호출·미지원 원장 엔트리 유형은 절대 사용하지 않는다.
//! - 실제 `super::ledger::*` 시그니처와 일치:
//!   - `GrantLotInput<'a>`, `grant_lot_tx(tx, GrantLotInput)`
//!   - `ensure_beta_founder_tx`, `release_expired_reservations_tx`, `expire_available_lots_tx`, `ensure_monthly_membership_credits_tx`
//!   - `reserve_studio_credits_tx(tx, user_id, feature_key, units, amount, idempotency_key, free_cooldown_secs, daily_limit, now_ms, metadata)`
//!   - `settle_reservation_tx(tx, user_id, reservation_id, capture_amount, reason, metadata)`
//!   - `get_overview(pool, user_id) -> Result<WalletOverview, PgRwError>`

use std::collections::BTreeMap;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::{
    decode_err, ledger, map_pg_error, read_app_setting_json_tx, read_paid_operations_enabled, sql,
    validate_actor_id, WalletReservationRecord,
};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const PAID_OPERATIONS_DISABLED: &str = "PAID_OPERATIONS_DISABLED";
pub const CREDIT_PURCHASES_ENABLED: bool = false;
pub const NATIVE_PURCHASE_DISABLED_CODE: &str = "commerce_native_purchase_unavailable";
const NATIVE_PURCHASE_DISABLED_MSG: &str =
    "안전한 결제 정산 전환을 준비 중이에요. 현재 새 유료 구매를 시작할 수 없어요.";
const DEFAULT_MARKET_PRICE_KRW: u64 = 4_900;
const KRW_PER_CREDIT: u64 = 10;
const FREE_COOLDOWN_SECS: u64 = 30;
const MARKETPLACE_FEE_NUMERATOR: u64 = 20;
const MARKETPLACE_FEE_DENOMINATOR: u64 = 100;
const MARKET_PRODUCT_TYPE: &str = "market-resource";
const MAX_SPEND_PRICE: u64 = 1_000_000_000;
const MAX_MARKET_CREDITS: u64 = 1_000_000;
const DECORATION_IDEM_PREFIX: &str = "decoration-credit:";
const MAX_DECORATION_REQ_ID_BYTES: usize = 200 - DECORATION_IDEM_PREFIX.len();

/// `(feature_key, base, min, max)` — `market.purchase` 제외 고정 단가 11종.
const SPEND_CREDIT_COSTS: [(&str, u64, u64, u64); 11] = [
    ("ai.text.generate", 1, 1, 20), ("ai.translation", 2, 2, 40),
    ("ai.image.analyze", 2, 2, 20), ("ai.image.removeBackground", 2, 2, 10),
    ("ai.image.upscale", 4, 4, 40), ("ai.image.generate", 8, 5, 80),
    ("ai.storyboard.generate", 10, 5, 100), ("ai.voice.generate", 12, 4, 240),
    ("ai.video.generate", 80, 30, 500), ("ai.3d.generate", 20, 10, 200),
    ("render.server", 5, 1, 200),
];
const DECORATION_CATALOG: [(&str, u64); 3] = [
    ("decoration.sample.potted-plant", 50),
    ("decoration.sample.neon-sign", 120),
    ("decoration.sample.floor-rug", 80),
];

fn bad_req(code: &str, msg: &str) -> PgRwError { PgRwError::BadRequest(format!("{code}: {msg}")) }
fn forbidden(code: &str, msg: &str) -> PgRwError { PgRwError::Forbidden(format!("{code}: {msg}")) }
fn not_found(code: &str, msg: &str) -> PgRwError { PgRwError::NotFound(format!("{code}: {msg}")) }
fn unavail(code: &str, msg: &str) -> PgRwError { PgRwError::Unavailable(format!("{code}: {msg}")) }
fn conflict(code: &str, msg: &str, details: Option<Value>) -> PgRwError {
    PgRwError::Conflict { code: Some(code.into()), message: msg.into(), details }
}
fn bounded_str(raw: &str, max_chars: usize) -> String { raw.trim().chars().take(max_chars).collect() }
fn check_paid_ops_gate(enabled: bool, msg: &str) -> Result<(), PgRwError> {
    if !enabled { Err(forbidden(PAID_OPERATIONS_DISABLED, msg)) } else { Ok(()) }
}
async fn require_paid_ops_tx(tx: &Transaction<'_>, msg: &str) -> Result<(), PgRwError> {
    check_paid_ops_gate(read_paid_operations_enabled(&PgRwClient::Tx(tx), true).await?, msg)
}
fn check_credit_pack_gate(paid_ops: bool) -> Result<(), PgRwError> {
    check_paid_ops_gate(paid_ops, "유료 운영이 비활성화되어 있어 크레딧 구매를 실행할 수 없어요.")?;
    if !CREDIT_PURCHASES_ENABLED {
        return Err(forbidden("credit_purchase_disabled", "크레딧 구매가 아직 열려 있지 않아요. 실제 과금은 사업자등록·PG 심사 후 활성화돼요."));
    }
    Ok(())
}
fn require_new_native_purchase(is_production: bool) -> Result<(), PgRwError> {
    if is_production { Err(unavail(NATIVE_PURCHASE_DISABLED_CODE, NATIVE_PURCHASE_DISABLED_MSG)) } else { Ok(()) }
}
fn find_decoration_item(item_id: &str) -> Option<(&'static str, u64)> {
    DECORATION_CATALOG.iter().copied().find(|(id, _)| *id == item_id.trim())
}
fn parse_override_u64(val: Option<&Value>, fallback: u64, lo: i64, hi: i64) -> u64 {
    let parsed = match val {
        Some(Value::Number(n)) => n.as_i64().or_else(|| {
            n.as_f64().filter(|f| f.is_finite() && f.fract() == 0.0 && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(f)).map(|f| f as i64)
        }),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
        _ => None,
    };
    parsed.filter(|&n| (lo..=hi).contains(&n)).map_or(fallback, |n| n as u64)
}
fn estimate_spend_credits(feature_key: &str, overrides: &BTreeMap<String, Value>) -> Option<u64> {
    if feature_key == "market.purchase" { return None; }
    let (_, mut base, mut min, mut max) = SPEND_CREDIT_COSTS.iter().copied().find(|(k, ..)| *k == feature_key)?;
    if let Some(obj) = overrides.get(&format!("credit:{feature_key}")).and_then(Value::as_object) {
        min = parse_override_u64(obj.get("minimumCredits"), min, 1, 1_000_000);
        max = min.max(parse_override_u64(obj.get("maximumCredits"), max, 1, 1_000_000));
        base = parse_override_u64(obj.get("baseCredits"), base, 1, 1_000_000).clamp(min, max);
    }
    Some(base.clamp(min, max))
}
fn credits_for_krw(krw: u64) -> u64 { if krw == 0 { 0 } else { krw.div_ceil(KRW_PER_CREDIT) } }
fn marketplace_fee_credits(price: u64) -> u64 { price.saturating_mul(MARKETPLACE_FEE_NUMERATOR) / MARKETPLACE_FEE_DENOMINATOR }
fn marketplace_seller_credits(price: u64) -> u64 { price.saturating_sub(marketplace_fee_credits(price)) }
fn plan_defaults(plan_id: &str) -> (u8, u64, u64) {
    match plan_id {
        "creator" => (1, 2_000, 500), "pro" => (2, 5_000, 1_500),
        "team" => (3, 20_000, 5_000), _ => (0, 500, 150),
    }
}

async fn prepare_credit_reserve_tx(
    tx: &Transaction<'_>, user_id: &str, now_ms: u64,
) -> Result<(u64, u64, BTreeMap<String, Value>), PgRwError> {
    let (cycle_key, _, _) = super::kst_month_bounds(now_ms);
    tx.execute(sql::ADVISORY_LOCK_MEMBERSHIP_CREDIT_SQL, &[&user_id, &cycle_key]).await.map_err(map_pg_error)?;
    tx.execute(sql::ADVISORY_LOCK_WALLET_RESERVATION_SQL, &[&user_id, &"studio_credit"]).await.map_err(map_pg_error)?;
    let now_iso = format_iso8601_utc(now_ms);
    ledger::ensure_beta_founder_tx(tx, user_id, now_ms).await?;
    ledger::release_expired_reservations_tx(tx, "", user_id, &now_iso).await?;
    ledger::expire_available_lots_tx(tx, "", user_id, "studio_credit", &now_iso).await?;
    let mut best_plan: &'static str = "free";
    for row in tx.query(sql::LIST_ACTIVE_MEMBERSHIP_GRANTS_SQL, &[&user_id]).await.map_err(map_pg_error)? {
        let pid: String = row.try_get(1).map_err(decode_err)?;
        let candidate = match pid.as_str() { "creator" => "creator", "pro" => "pro", "team" => "team", _ => "free" };
        if plan_defaults(candidate).0 > plan_defaults(best_plan).0 { best_plan = candidate; }
    }
    let mut overrides = BTreeMap::new();
    for row in tx.query(sql::SELECT_ACTIVE_POLICY_OVERRIDES_SQL, &[]).await.map_err(map_pg_error)? {
        overrides.insert(row.try_get::<_, String>(0).map_err(decode_err)?, row.try_get::<_, Value>(1).map_err(decode_err)?);
    }
    let (_, mut monthly, mut daily) = plan_defaults(best_plan);
    if let Some(ent) = overrides.get(&format!("plan:{best_plan}")).and_then(|v| v.get("entitlements")).and_then(Value::as_object) {
        monthly = parse_override_u64(ent.get("credit.monthlyIncluded"), monthly, 0, 10_000_000);
        daily = parse_override_u64(ent.get("credit.dailyLimit"), daily, 1, 10_000_000);
    }
    ledger::ensure_monthly_membership_credits_tx(tx, user_id, best_plan, monthly, now_ms).await?;
    Ok((if best_plan == "free" { FREE_COOLDOWN_SECS } else { 0 }, daily, overrides))
}

fn validate_spend_request(
    paid_ops: bool, user_id: &str, feature_key: &str, point_price: u64, request_id: &str,
) -> Result<(String, String, String), PgRwError> {
    check_paid_ops_gate(paid_ops, "유료 운영이 비활성화되어 있어 크레딧 지출을 실행할 수 없어요.")?;
    let actor = validate_actor_id(user_id, "spend_login_required: 로그인이 필요해요.")?;
    let feature = bounded_str(feature_key, 200);
    if feature.is_empty() { return Err(bad_req("spend_invalid_input", "지출 대상 식별자가 필요해요.")); }
    if !(1..=MAX_SPEND_PRICE).contains(&point_price) { return Err(bad_req("spend_invalid_input", "지출 가격 값이 올바르지 않아요.")); }
    let req_id = request_id.trim();
    if req_id.is_empty() || req_id.contains('\0') || req_id.len() > 200 {
        return Err(bad_req("spend_invalid_input", "지출 요청 식별자가 필요하거나 너무 길어요."));
    }
    if feature == "market.purchase" || !SPEND_CREDIT_COSTS.iter().any(|(k, ..)| *k == feature) {
        return Err(bad_req("spend_resource_not_priced", "아직 크레딧 단가가 정해지지 않은 지출 대상이에요."));
    }
    Ok((actor, feature, req_id.to_string()))
}
fn validate_decoration_request(
    paid_ops: bool, user_id: &str, item_id: &str, request_id: &str,
) -> Result<(String, &'static str, u64, String), PgRwError> {
    check_paid_ops_gate(paid_ops, "유료 운영이 비활성화되어 있어 꾸미기 아이템 결제를 실행할 수 없어요.")?;
    let actor = validate_actor_id(user_id, "decoration_login_required: 로그인이 필요해요.")?;
    let (bounded_item, req_id) = (bounded_str(item_id, 200), request_id.trim());
    if bounded_item.is_empty() { return Err(bad_req("decoration_invalid_input", "꾸미기 아이템 식별자가 필요해요.")); }
    if req_id.is_empty() || req_id.contains('\0') || req_id.len() > MAX_DECORATION_REQ_ID_BYTES {
        return Err(bad_req("decoration_invalid_input", "구매 요청 식별자 길이가 올바르지 않아요."));
    }
    let (id, price) = find_decoration_item(&bounded_item)
        .ok_or_else(|| bad_req("decoration_free_item", "이 아이템은 유료 카탈로그 상품이 아니에요. 무료 배치 경로를 이용하세요."))?;
    Ok((actor, id, price, req_id.to_string()))
}
fn validate_marketplace_request(
    paid_ops: bool, is_production: bool, user_id: &str, release_id: &str, request_id: &str,
) -> Result<(String, String, String), PgRwError> {
    check_paid_ops_gate(paid_ops, "유료 운영이 비활성화되어 있어 마켓 크레딧 결제를 실행할 수 없어요.")?;
    require_new_native_purchase(is_production)?;
    let buyer = validate_actor_id(user_id, "로그인이 필요해요.")?;
    let (rel, req_id) = (bounded_str(release_id, 200), request_id.trim());
    if rel.is_empty() || req_id.is_empty() || req_id.contains('\0') || req_id.len() > 180 {
        return Err(bad_req("marketplace_checkout_invalid_input", "구매자·상품·요청 식별자가 필요하거나 너무 길어요."));
    }
    Ok((buyer, rel, req_id.to_string()))
}
fn verify_reservation_matches(
    res: &WalletReservationRecord, expected_feature: &str, expected_amount: u64,
    mismatch_code: &str, mismatch_msg: &str,
) -> Result<(), PgRwError> {
    if res.feature_key.as_deref() != Some(expected_feature) || res.requested_amount != expected_amount {
        return Err(conflict(mismatch_code, mismatch_msg, None));
    }
    Ok(())
}
struct FinishReservationSpec<'a> {
    reason: &'a str,
    meta: &'a Value,
    settle_code: &'a str,
    settle_msg: &'a str,
    reused_code: &'a str,
    reused_msg: &'a str,
}
async fn finish_reservation_tx(
    tx: &Transaction<'_>, user_id: &str, res: WalletReservationRecord, spec: FinishReservationSpec<'_>,
) -> Result<WalletReservationRecord, PgRwError> {
    match res.status.as_str() {
        "captured" => Ok(res),
        "reserved" => {
            let settled = ledger::settle_reservation_tx(tx, user_id, &res.id, res.requested_amount, spec.reason, spec.meta).await?;
            if settled.status != "captured" { return Err(conflict(spec.settle_code, spec.settle_msg, None)); }
            Ok(settled)
        }
        _ => Err(conflict(spec.reused_code, spec.reused_msg, None)),
    }
}

/// 고정 단가 크레딧 기능 지출 (`market.purchase` 제외, 서버 단가 검증 + 예약·확정 + 개요 반환).
pub fn spend_credits(
    pool: &PgRwPool, user_id: &str, feature_key: &str, point_price: u64, request_id: &str,
) -> Result<Value, PgRwError> {
    let (user_id, feature_key, request_id) = (user_id.to_string(), feature_key.to_string(), request_id.to_string());
    let now_ms = unix_timestamp_ms();
    let (event_id, actor) = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let enabled = read_paid_operations_enabled(&PgRwClient::Tx(tx), true).await?;
            let (actor, feature, req_id) = validate_spend_request(enabled, &user_id, &feature_key, point_price, &request_id)?;
            let (cooldown, daily, overrides) = prepare_credit_reserve_tx(tx, &actor, now_ms).await?;
            let expected = estimate_spend_credits(&feature, &overrides)
                .ok_or_else(|| bad_req("spend_resource_not_priced", "아직 크레딧 단가가 정해지지 않은 지출 대상이에요."))?;
            if expected != point_price { return Err(bad_req("spend_price_mismatch", "지출 가격이 서버 단가와 일치하지 않아요.")); }
            let meta = json!({ "resourceId": feature, "spendRequestId": req_id });
            let res = ledger::reserve_studio_credits_tx(tx, &actor, &feature, 1, expected, &req_id, cooldown, daily, now_ms, &meta).await?;
            verify_reservation_matches(
                &res, &feature, expected, "spend_request_mismatch",
                "다른 기능이나 금액의 지출 요청 식별자는 재사용할 수 없어요.",
            )?;
            let settled = finish_reservation_tx(
                tx, &actor, res,
                FinishReservationSpec {
                    reason: &feature, meta: &meta,
                    settle_code: "spend_settlement_failed", settle_msg: "크레딧 지출 확정에 실패했어요.",
                    reused_code: "spend_request_reused_after_release", reused_msg: "이미 종료된 지출 요청 식별자예요. 새 요청 식별자로 다시 요청하세요.",
                },
            ).await?;
            Ok((settled.id, actor))
        })
    })?;
    let overview = ledger::get_overview(pool, &actor)?;
    Ok(json!({ "spendEventId": event_id, "balance": overview.studio_credits, "overview": overview }))
}

/// 스튜디오 꾸미기 유료 카탈로그(3종) 크레딧 구매 (`market.purchase`, `units = price`).
pub fn purchase_decoration_credits(
    pool: &PgRwPool, user_id: &str, item_id: &str, request_id: &str,
) -> Result<Value, PgRwError> {
    let (user_id, item_id, request_id) = (user_id.to_string(), item_id.to_string(), request_id.to_string());
    let now_ms = unix_timestamp_ms();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let enabled = read_paid_operations_enabled(&PgRwClient::Tx(tx), true).await?;
            let (actor, id, price, req_id) = validate_decoration_request(enabled, &user_id, &item_id, &request_id)?;
            let (cooldown, daily, _) = prepare_credit_reserve_tx(tx, &actor, now_ms).await?;
            let meta = json!({ "itemId": id, "decorationPurchaseRequestId": req_id, "purchaseKind": "studio-decoration", "decorationItemId": id, "decorationPriceCredits": price });
            let res = ledger::reserve_studio_credits_tx(tx, &actor, "market.purchase", price, price, &format!("{DECORATION_IDEM_PREFIX}{req_id}"), cooldown, daily, now_ms, &meta).await?;
            verify_reservation_matches(
                &res, "market.purchase", price, "decoration_request_mismatch",
                "다른 상품이나 금액의 구매 요청 식별자는 재사용할 수 없어요.",
            )?;
            let settled = finish_reservation_tx(
                tx, &actor, res,
                FinishReservationSpec {
                    reason: "market.purchase", meta: &meta,
                    settle_code: "decoration_settlement_failed", settle_msg: "꾸미기 아이템 결제 확정에 실패했어요.",
                    reused_code: "decoration_request_reused_after_release", reused_msg: "이미 종료된 구매 요청 식별자예요. 새 요청 식별자로 다시 요청하세요.",
                },
            ).await?;
            Ok(json!({ "purchaseId": settled.id, "itemId": id, "priceCredits": price, "charged": true }))
        })
    })
}

/// 크레딧 팩 유료 충전 (`CREDIT_PURCHASES_ENABLED = false` 정책에 따라 항상 `403` 차단).
pub fn purchase_credit_pack(
    pool: &PgRwPool, user_id: &str, pack_id: &str, request_id: &str, payment_confirmation_id: Option<&str>,
) -> Result<Value, PgRwError> {
    let _ = (user_id, pack_id, request_id, payment_confirmation_id);
    let enabled = pool.with_query_client(|c| Box::pin(async move { read_paid_operations_enabled(&c, true).await }))?;
    check_credit_pack_gate(enabled)?;
    Err(forbidden("credit_purchase_disabled", "크레딧 구매가 아직 열려 있지 않아요. 실제 과금은 사업자등록·PG 심사 후 활성화돼요."))
}

/// 마켓 리소스 크레딧 체크아웃 (운영 환경은 환불 원장 추가 마이그레이션 전까지 `503` 차단).
pub fn checkout_marketplace_credits(
    pool: &PgRwPool, user_id: &str, release_id: &str, request_id: &str, is_production: bool,
) -> Result<Value, PgRwError> {
    let (user_id, release_id, request_id) = (user_id.to_string(), release_id.to_string(), request_id.to_string());
    let now_ms = unix_timestamp_ms();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_paid_ops_tx(tx, "유료 운영이 비활성화되어 있어 마켓 크레딧 결제를 실행할 수 없어요.").await?;
            let (buyer_id, rel_id, req_id) = validate_marketplace_request(true, is_production, &user_id, &release_id, &request_id)?;
            let row = tx.query_opt(sql::SELECT_MARKETPLACE_RELEASE_SQL, &[&rel_id]).await.map_err(map_pg_error)?
                .ok_or_else(|| not_found("commerce_market_resource_unavailable", "구매할 수 있는 마켓 리소스를 찾을 수 없어요."))?;
            let (publisher_id, package_id, hidden, delisted): (String, String, bool, bool) = (
                row.try_get(1).map_err(decode_err)?, row.try_get(2).map_err(decode_err)?,
                row.try_get(4).map_err(decode_err)?, row.try_get(5).map_err(decode_err)?,
            );
            if hidden || delisted { return Err(not_found("commerce_market_resource_unavailable", "구매할 수 있는 마켓 리소스를 찾을 수 없어요.")); }
            let head_id: Option<String> = tx.query_opt(sql::SELECT_MARKETPLACE_HEAD_ID_SQL, &[&publisher_id, &package_id])
                .await.map_err(map_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?;
            if head_id.as_deref() != Some(rel_id.as_str()) {
                return Err(conflict("commerce_market_current_release_required", "현재 공개된 최신 버전에서 결제를 시작해 주세요.", Some(json!({ "currentReleaseId": head_id }))));
            }
            if buyer_id == publisher_id { return Err(bad_req("marketplace_self_purchase", "본인 상품은 크레딧 결제로 획득할 수 없어요.")); }
            let cfg = read_app_setting_json_tx(tx, "commerce_config").await?.unwrap_or_else(crate::http_types::json_empty_object);
            if cfg.get("operationMode").and_then(Value::as_str).unwrap_or("free") != "paid" {
                return Err(bad_req("marketplace_free_item", "이 상품은 무료 획득 경로를 이용하세요. 크레딧 결제가 필요하지 않아요."));
            }
            let product_id = format!("{publisher_id}/{package_id}");
            let has_ent = tx.query_opt(sql::SELECT_COMMERCE_ENTITLEMENT_SQL, &[&buyer_id, &MARKET_PRODUCT_TYPE, &product_id]).await.map_err(map_pg_error)?.is_some();
            let has_legacy = !has_ent && tx.query_opt(sql::SELECT_LEGACY_LIBRARY_ITEM_SQL, &[&buyer_id, &publisher_id, &package_id]).await.map_err(map_pg_error)?.is_some();
            if has_ent || has_legacy {
                return Err(conflict("marketplace_already_entitled", "이미 이용권을 보유한 상품이에요. 다시 결제하지 않아요.", None));
            }
            let default_krw = cfg.get("defaultMarketPriceKrw").and_then(Value::as_u64).filter(|&v| v <= 10_000_000).unwrap_or(DEFAULT_MARKET_PRICE_KRW);
            let price_krw = tx.query_opt(sql::SELECT_COMMERCE_PRICE_OVERRIDE_SQL, &[&product_id]).await.map_err(map_pg_error)?
                .map(|r| r.try_get::<_, i32>(0).map_err(decode_err)).transpose()?.filter(|&v| v >= 0).map_or(default_krw, |v| v as u64);
            if price_krw == 0 { return Err(bad_req("marketplace_free_item", "이 상품은 무료 획득 경로를 이용하세요. 크레딧 결제가 필요하지 않아요.")); }
            let price_credits = credits_for_krw(price_krw);
            if price_credits == 0 || price_credits > MAX_MARKET_CREDITS { return Err(bad_req("marketplace_invalid_input", "마켓 가격 값이 올바르지 않아요.")); }
            let (fee_credits, seller_credits) = (marketplace_fee_credits(price_credits), marketplace_seller_credits(price_credits));
            let (cycle_key, _, _) = super::kst_month_bounds(now_ms);
            tx.execute(sql::ADVISORY_LOCK_MEMBERSHIP_CREDIT_SQL, &[&buyer_id, &cycle_key]).await.map_err(map_pg_error)?;
            super::lock_wallet_reservation_pair_tx(tx, (&buyer_id, "studio_credit"), (&publisher_id, "studio_credit")).await?;
            for uid in super::sorted_user_id_pair(&buyer_id, &publisher_id) {
                tx.query_opt(sql::LOCK_WALLET_ACCOUNT_SQL, &[&uid, &"studio_credit"]).await.map_err(map_pg_error)?;
            }
            let (cooldown, daily, _) = prepare_credit_reserve_tx(tx, &buyer_id, now_ms).await?;
            let buyer_meta = json!({ "releaseId": rel_id, "productId": product_id, "marketplaceRequestId": req_id, "krwAmount": price_krw });
            let res = ledger::reserve_studio_credits_tx(tx, &buyer_id, "market.purchase", price_credits, price_credits, &format!("marketplace-credit:{req_id}"), cooldown, daily, now_ms, &buyer_meta).await?;
            match res.status.as_str() {
                "captured" => return Err(conflict("marketplace_settlement_ambiguous", "이미 확정된 결제 요청 식별자예요. 대조 후 새 요청 식별자로 다시 요청하세요.", None)),
                "reserved" => {}
                _ => return Err(conflict("marketplace_request_reused_after_release", "이미 종료된 결제 요청 식별자예요. 새 요청 식별자로 다시 요청하세요.", None)),
            }
            verify_reservation_matches(
                &res, "market.purchase", price_credits, "marketplace_request_mismatch",
                "다른 상품이나 크레딧 작업의 요청 식별자는 재사용할 수 없어요.",
            )?;
            let settled = ledger::settle_reservation_tx(tx, &buyer_id, &res.id, price_credits, "market.purchase", &buyer_meta).await?;
            if settled.status != "captured" { return Err(conflict("marketplace_settlement_failed", "마켓 크레딧 결제 확정에 실패했어요.", None)); }
            let sale_key = format!("marketplace-credit-sale:{}", settled.id);
            let sale_meta = json!({
                "releaseId": rel_id, "productId": product_id, "buyerId": buyer_id, "priceCredits": price_credits,
                "sellerCredits": seller_credits, "platformFeeCredits": fee_credits, "marketplaceRequestId": req_id, "buyerPaymentId": settled.id,
            });
            let grant = ledger::grant_lot_tx(tx, ledger::GrantLotInput {
                user_id: &publisher_id, asset: "studio_credit", amount: seller_credits, source: "marketplace",
                source_key: &sale_key, source_ref: Some(sale_key.as_str()), expires_at: None,
                reason: "마켓 크레딧 판매자 정산", metadata: &sale_meta, entry_type: None,
            }).await?;
            if !grant.granted { return Err(conflict("marketplace_seller_credit_failed", "판매자 크레딧 적립에 실패했어요. 관리자 대조가 필요해요.", None)); }
            let ent_id = random_uuid_v4();
            let granted = tx.query_opt(sql::UPSERT_COMMERCE_ENTITLEMENT_SQL, &[&ent_id, &buyer_id, &MARKET_PRODUCT_TYPE, &product_id]).await.map_err(map_pg_error)?.is_some()
                || tx.query_opt(sql::SELECT_COMMERCE_ENTITLEMENT_SQL, &[&buyer_id, &MARKET_PRODUCT_TYPE, &product_id]).await.map_err(map_pg_error)?.is_some();
            if !granted { return Err(conflict("marketplace_entitlement_failed", "마켓 이용권 부여에 실패했어요. 관리자 대조가 필요해요.", None)); }
            Ok(json!({
                "buyerPaymentId": settled.id, "buyerId": buyer_id, "sellerId": publisher_id, "releaseId": rel_id,
                "priceCredits": price_credits, "sellerCredits": seller_credits, "platformFeeCredits": fee_credits,
                "entitled": true, "productId": product_id, "krwAmount": price_krw,
            }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_paid_ops_gate_before_auth_and_item_checks() {
        assert!(matches!(validate_spend_request(false, "", "market.purchase", 0, ""), Err(PgRwError::Forbidden(ref m)) if m.starts_with("PAID_OPERATIONS_DISABLED:")));
        assert!(matches!(validate_spend_request(true, "u1", "market.purchase", 1, "r1"), Err(PgRwError::BadRequest(ref m)) if m.starts_with("spend_resource_not_priced:")));
        assert!(matches!(validate_decoration_request(false, "", "free.unknown", ""), Err(PgRwError::Forbidden(ref m)) if m.starts_with("PAID_OPERATIONS_DISABLED:")));
        assert!(matches!(validate_marketplace_request(false, true, "", "", ""), Err(PgRwError::Forbidden(ref m)) if m.starts_with("PAID_OPERATIONS_DISABLED:")));
        assert!(matches!(validate_decoration_request(true, "", "decoration.sample.potted-plant", "r1"), Err(PgRwError::Forbidden(ref m)) if m.starts_with("decoration_login_required:")));
        assert!(matches!(validate_decoration_request(true, "u1", "free.chair", "r1"), Err(PgRwError::BadRequest(ref m)) if m.starts_with("decoration_free_item:")));
        assert_eq!(validate_decoration_request(true, "u1", "decoration.sample.neon-sign", "r1").unwrap().2, 120);
        assert_eq!(estimate_spend_credits("market.purchase", &BTreeMap::new()), None);
        assert_eq!(estimate_spend_credits("ai.image.generate", &BTreeMap::new()), Some(8));
        let mut overrides = BTreeMap::new();
        overrides.insert("credit:ai.image.generate".into(), json!({ "baseCredits": 12, "minimumCredits": 10, "maximumCredits": 20 }));
        assert_eq!(estimate_spend_credits("ai.image.generate", &overrides), Some(12));
    }

    #[test]
    fn enforces_credit_pack_disabled_production_guard_and_seller_fee_math() {
        const { assert!(!CREDIT_PURCHASES_ENABLED); }
        assert!(matches!(check_credit_pack_gate(false), Err(PgRwError::Forbidden(ref m)) if m.starts_with("PAID_OPERATIONS_DISABLED:")));
        assert!(matches!(check_credit_pack_gate(true), Err(PgRwError::Forbidden(ref m)) if m.starts_with("credit_purchase_disabled:")));
        assert!(require_new_native_purchase(false).is_ok());
        assert!(matches!(require_new_native_purchase(true), Err(PgRwError::Unavailable(ref m)) if m.starts_with("commerce_native_purchase_unavailable:")));
        assert!(matches!(validate_marketplace_request(true, true, "buyer", "rel", "req"), Err(PgRwError::Unavailable(ref m)) if m.starts_with("commerce_native_purchase_unavailable:")));
        for price in [1_u64, 4, 5, 9, 49, 99, 100, 490, 999] {
            let (fee, seller) = (marketplace_fee_credits(price), marketplace_seller_credits(price));
            assert_eq!(fee, (price * 20) / 100);
            assert_eq!(fee + seller, price);
        }
        assert_eq!((credits_for_krw(0), credits_for_krw(1), credits_for_krw(10), credits_for_krw(4_900), credits_for_krw(4_901)), (0, 1, 1, 490, 491));
        assert!(validate_decoration_request(true, "u1", "decoration.sample.neon-sign", &"r".repeat(182)).is_ok());
        assert!(matches!(validate_decoration_request(true, "u1", "decoration.sample.neon-sign", &"r".repeat(183)), Err(PgRwError::BadRequest(ref m)) if m.starts_with("decoration_invalid_input:")));
        assert!(matches!(validate_spend_request(true, "u1", "ai.image.generate", 8, &"r".repeat(201)), Err(PgRwError::BadRequest(ref m)) if m.starts_with("spend_invalid_input:")));
        assert!(matches!(validate_marketplace_request(true, false, "b1", "rel", &"r".repeat(181)), Err(PgRwError::BadRequest(ref m)) if m.starts_with("marketplace_checkout_invalid_input:")));
        let sample = WalletReservationRecord {
            id: "res-1".into(), account_id: "acc-1".into(), user_id: "u1".into(),
            feature_key: Some("ai.image.generate".into()), requested_amount: 8, captured_amount: 0,
            idempotency_key: "k1".into(), status: "reserved".into(), expires_at: "2026-12-27T10:00:00.000Z".into(),
        };
        assert!(verify_reservation_matches(&sample, "ai.image.generate", 8, "c", "m").is_ok());
        assert!(matches!(verify_reservation_matches(&sample, "market.purchase", 8, "c", "m"), Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "c"));
        assert!(matches!(verify_reservation_matches(&sample, "ai.image.generate", 12, "c", "m"), Err(PgRwError::Conflict { .. })));
    }
}
