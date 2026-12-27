#![forbid(unsafe_code)]
//! `commerce` 설정(`app_setting['commerce_config']`)·관리자 주문 조회·상품 가격 override 모듈.
//! - 조회(`staff_read`): 활성 `admin`/`operator` (`FOR SHARE` — `with_rw_tx`).
//! - 변경(`admin` 전용): 활성 `admin` 단독 (`FOR SHARE`) + `timezone('UTC', now())` 감사 기록.

use serde_json::{json, Value};

use super::sql;
use super::{
    bad_req_code, bounded_chars, is_valid_provider, is_valid_status, log_admin_audit_utc_tx,
    map_commerce_pg_error, write_app_setting_utc_tx, AdminOrderFilters, AdminPriceUpdateResult,
    CommerceConfig, CommerceOrderPublicEntry, CommerceOrderRow, COMMERCE_CONFIG_KEY,
    COMMERCE_CURRENCY, COMMERCE_PAYMENT_METHODS, MARKET_PRODUCT_TYPE, MAX_MARKET_PRICE_KRW,
};
use crate::crypto::random_uuid_v4;
use crate::pg_rw::membership_wallet::{
    decode_err, read_app_setting_json_tx, require_admin_mutation_tx, require_staff_read_tx,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

fn bounded_fallback(raw: Option<&Value>, fallback: &str, max_chars: usize) -> String {
    match raw.and_then(Value::as_str) {
        Some(s) if !s.contains('\0') => {
            let trimmed = bounded_chars(s, max_chars);
            if trimmed.is_empty() { fallback.to_string() } else { trimmed }
        }
        _ => fallback.to_string(),
    }
}

pub(crate) fn sanitize_commerce_config_lenient(raw: Option<&Value>) -> CommerceConfig {
    let base = CommerceConfig::default();
    let Some(obj) = raw.and_then(Value::as_object) else {
        return base;
    };
    let operation_mode = match obj.get("operationMode").and_then(Value::as_str) {
        Some("paid") => "paid".into(),
        Some("free") => "free".into(),
        _ => base.operation_mode,
    };
    let provider = match obj.get("provider").and_then(Value::as_str) {
        Some("mock") => "mock".into(),
        Some("toss") => "toss".into(),
        _ => base.provider,
    };
    let default_market_price_krw = obj
        .get("defaultMarketPriceKrw")
        .and_then(Value::as_i64)
        .filter(|&v| (0..=i64::from(MAX_MARKET_PRICE_KRW)).contains(&v))
        .map_or(base.default_market_price_krw, |v| v as i32);
    let payment_methods = match obj.get("paymentMethods").and_then(Value::as_array) {
        Some(arr) => {
            let mut out = Vec::with_capacity(arr.len());
            for entry in arr {
                if let Some(m) = entry.as_str().filter(|s| COMMERCE_PAYMENT_METHODS.contains(s)) {
                    if !out.iter().any(|existing: &String| existing == m) {
                        out.push(m.to_string());
                    }
                }
            }
            if out.is_empty() { base.payment_methods } else { out }
        }
        None => base.payment_methods,
    };
    CommerceConfig {
        operation_mode,
        provider,
        default_market_price_krw,
        payment_methods,
        free_policy_notice: bounded_fallback(
            obj.get("freePolicyNotice"),
            &base.free_policy_notice,
            1_000,
        ),
        paid_policy_notice: bounded_fallback(
            obj.get("paidPolicyNotice"),
            &base.paid_policy_notice,
            1_000,
        ),
        terms_version: bounded_fallback(obj.get("termsVersion"), &base.terms_version, 100),
    }
}

pub(crate) fn apply_commerce_config_patch(
    base: &CommerceConfig,
    patch: &Value,
) -> Result<CommerceConfig, PgRwError> {
    let obj = patch
        .as_object()
        .ok_or_else(|| bad_req_code("commerce_settings_invalid", "결제 설정은 JSON 객체여야 해요."))?;
    let mut next = base.clone();
    if let Some(v) = obj.get("operationMode").filter(|v| !v.is_null()) {
        let mode = v.as_str().map(str::trim).ok_or_else(|| {
            bad_req_code("commerce_settings_invalid", "지원하지 않는 operationMode 값이에요.")
        })?;
        if !matches!(mode, "free" | "paid") {
            return Err(bad_req_code(
                "commerce_settings_invalid",
                "지원하지 않는 operationMode 값이에요.",
            ));
        }
        next.operation_mode = mode.to_string();
    }
    if let Some(v) = obj.get("provider").filter(|v| !v.is_null()) {
        let provider = v.as_str().map(str::trim).ok_or_else(|| {
            bad_req_code("commerce_settings_invalid", "지원하지 않는 결제 공급자예요.")
        })?;
        if !is_valid_provider(provider) {
            return Err(bad_req_code(
                "commerce_settings_invalid",
                "지원하지 않는 결제 공급자예요.",
            ));
        }
        next.provider = provider.to_string();
    }
    if let Some(v) = obj.get("defaultMarketPriceKrw").filter(|v| !v.is_null()) {
        let price = v
            .as_i64()
            .filter(|&n| (0..=i64::from(MAX_MARKET_PRICE_KRW)).contains(&n))
            .ok_or_else(|| {
                bad_req_code(
                    "commerce_settings_invalid",
                    "기본 가격은 0원 이상 10,000,000원 이하 정수여야 해요.",
                )
            })?;
        next.default_market_price_krw = price as i32;
    }
    if let Some(v) = obj.get("paymentMethods").filter(|v| !v.is_null()) {
        let arr = v.as_array().ok_or_else(|| {
            bad_req_code("commerce_settings_invalid", "결제 수단 형식이 올바르지 않아요.")
        })?;
        if arr.is_empty() {
            return Err(bad_req_code(
                "commerce_settings_invalid",
                "결제 수단은 최소 1개 이상 선택해야 해요.",
            ));
        }
        let mut methods = Vec::with_capacity(arr.len());
        for entry in arr {
            let m = entry.as_str().map(str::trim).ok_or_else(|| {
                bad_req_code("commerce_settings_invalid", "지원하지 않는 결제 수단이에요.")
            })?;
            if !COMMERCE_PAYMENT_METHODS.contains(&m) {
                return Err(bad_req_code(
                    "commerce_settings_invalid",
                    "지원하지 않는 결제 수단이에요.",
                ));
            }
            if !methods.iter().any(|existing: &String| existing == m) {
                methods.push(m.to_string());
            }
        }
        next.payment_methods = methods;
    }
    if let Some(v) = obj.get("freePolicyNotice").filter(|v| !v.is_null()) {
        let s = v.as_str().filter(|s| !s.contains('\0')).ok_or_else(|| {
            bad_req_code("commerce_settings_invalid", "무료 운영 안내 문구가 올바르지 않아요.")
        })?;
        let trimmed = bounded_chars(s, 1_000);
        if !trimmed.is_empty() {
            next.free_policy_notice = trimmed;
        }
    }
    if let Some(v) = obj.get("paidPolicyNotice").filter(|v| !v.is_null()) {
        let s = v.as_str().filter(|s| !s.contains('\0')).ok_or_else(|| {
            bad_req_code("commerce_settings_invalid", "유료 운영 안내 문구가 올바르지 않아요.")
        })?;
        let trimmed = bounded_chars(s, 1_000);
        if !trimmed.is_empty() {
            next.paid_policy_notice = trimmed;
        }
    }
    if let Some(v) = obj.get("termsVersion").filter(|v| !v.is_null()) {
        let s = v.as_str().filter(|s| !s.contains('\0')).ok_or_else(|| {
            bad_req_code("commerce_settings_invalid", "약관 버전 형식이 올바르지 않아요.")
        })?;
        let trimmed = bounded_chars(s, 100);
        if !trimmed.is_empty() {
            next.terms_version = trimmed;
        }
    }
    Ok(next)
}

pub(crate) async fn read_commerce_config_client(
    client: &PgRwClient<'_>,
) -> Result<CommerceConfig, PgRwError> {
    let key = COMMERCE_CONFIG_KEY;
    let row = client
        .query_opt(sql::SELECT_APP_SETTING_SQL, &[&key])
        .await
        .map_err(map_commerce_pg_error)?;
    let raw: Option<Value> = match row {
        Some(r) => r.try_get(0).map_err(decode_err)?,
        None => None,
    };
    Ok(sanitize_commerce_config_lenient(raw.as_ref()))
}

/// `app_setting['commerce_config']` 읽기 전용 조회 (행 잠금 0건).
pub fn get_commerce_config_setting(pool: &PgRwPool) -> Result<CommerceConfig, PgRwError> {
    pool.with_query_client(move |client| {
        Box::pin(async move { read_commerce_config_client(&client).await })
    })
}

/// `app_setting['commerce_config']` 관리자 수정 (`admin` 단독 `FOR SHARE` + advisory lock + UTC 감사).
pub fn set_commerce_config_setting(
    pool: &PgRwPool,
    actor_id: &str,
    patch: &Value,
) -> Result<CommerceConfig, PgRwError> {
    let actor = actor_id.to_string();
    let patch = patch.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_mutation_tx(tx, &actor).await?;
            let key = COMMERCE_CONFIG_KEY;
            tx.execute(sql::ADVISORY_LOCK_APP_SETTING_SQL, &[&key])
                .await
                .map_err(map_commerce_pg_error)?;
            let current_raw = read_app_setting_json_tx(tx, key).await?;
            let current = sanitize_commerce_config_lenient(current_raw.as_ref());
            let next = apply_commerce_config_patch(&current, &patch)?;
            let next_value = serde_json::to_value(&next)
                .map_err(|_| PgRwError::Unavailable("commerce_config_serialize_failed".into()))?;
            write_app_setting_utc_tx(tx, key, &next_value).await?;
            let audit_details = json!({
                "operationMode": next.operation_mode,
                "provider": next.provider,
                "defaultMarketPriceKrw": next.default_market_price_krw,
                "paymentMethods": next.payment_methods,
                "termsVersion": next.terms_version,
            });
            log_admin_audit_utc_tx(
                tx,
                &actor,
                "COMMERCE_SETTINGS_UPDATE",
                "system",
                None,
                &audit_details,
            )
            .await?;
            Ok(next)
        })
    })
}

pub(crate) fn validate_admin_filters(
    filters: &AdminOrderFilters,
) -> Result<(String, String, String, String, i32), PgRwError> {
    let status = match filters.status.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) if is_valid_status(s) => s.to_string(),
        Some(_) => {
            return Err(bad_req_code(
                "commerce_filter_invalid",
                "지원하지 않는 주문 상태 필터예요.",
            ));
        }
        None => String::new(),
    };
    let provider = match filters.provider.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) if is_valid_provider(p) => p.to_string(),
        Some(_) => {
            return Err(bad_req_code(
                "commerce_filter_invalid",
                "지원하지 않는 결제 공급자 필터예요.",
            ));
        }
        None => String::new(),
    };
    let clean_opt = |raw: Option<&str>, max: usize| -> Result<String, PgRwError> {
        match raw {
            Some(s) if s.contains('\0') => {
                Err(bad_req_code("commerce_filter_invalid", "주문 필터 값이 올바르지 않아요."))
            }
            Some(s) => Ok(bounded_chars(s, max)),
            None => Ok(String::new()),
        }
    };
    let user_id = clean_opt(filters.user_id.as_deref(), 200)?;
    let product_id = clean_opt(filters.product_id.as_deref(), 300)?;
    let limit = filters.limit.unwrap_or(200).clamp(1, 200) as i32;
    Ok((status, provider, user_id, product_id, limit))
}

/// 관리자 주문 목록 조회 (`admin`/`operator` 활성 계정 `FOR SHARE` 검증).
pub fn list_admin_orders(
    pool: &PgRwPool,
    actor_id: &str,
    filters: &AdminOrderFilters,
) -> Result<Vec<CommerceOrderPublicEntry>, PgRwError> {
    let actor = actor_id.to_string();
    let (status, provider, user_id, product_id, limit) = validate_admin_filters(filters)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _role = require_staff_read_tx(tx, &actor).await?;
            let rows = tx
                .query(
                    sql::LIST_ADMIN_ORDERS_SQL,
                    &[&status, &provider, &user_id, &product_id, &limit],
                )
                .await
                .map_err(map_commerce_pg_error)?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                out.push(CommerceOrderRow::from_row(row)?.to_public_entry(None));
            }
            Ok(out)
        })
    })
}

pub(crate) fn parse_canonical_product_id(raw: &str) -> Result<String, PgRwError> {
    if raw.contains('\0') {
        return Err(bad_req_code(
            "commerce_product_id_invalid",
            "상품 식별자는 배급자/패키지 형식이어야 해요.",
        ));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 300 {
        return Err(bad_req_code(
            "commerce_product_id_invalid",
            "상품 식별자는 1자 이상 300자 이하여야 해요.",
        ));
    }
    let Some((publisher_id, package_id)) = trimmed.split_once('/') else {
        return Err(bad_req_code(
            "commerce_product_id_invalid",
            "상품 식별자는 배급자/패키지 형식이어야 해요.",
        ));
    };
    if publisher_id.is_empty()
        || publisher_id.chars().any(char::is_whitespace)
        || package_id.is_empty()
        || package_id.starts_with('/')
        || package_id.len() > 160
        || package_id.chars().any(char::is_whitespace)
    {
        return Err(bad_req_code(
            "commerce_product_id_invalid",
            "상품 식별자는 배급자/패키지 형식이어야 해요.",
        ));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn validate_price_amount(amount: i32) -> Result<i32, PgRwError> {
    if !(0..=MAX_MARKET_PRICE_KRW).contains(&amount) {
        return Err(bad_req_code(
            "commerce_price_invalid",
            "가격은 0원 이상 10,000,000원 이하 정수여야 해요.",
        ));
    }
    Ok(amount)
}

/// 마켓 상품 가격 override 설정 (`admin` 단독 `FOR SHARE`, `0..=10_000_000`, `publisherId/packageId`, UTC 감사).
pub fn set_marketplace_price(
    pool: &PgRwPool,
    actor_id: &str,
    product_id: &str,
    amount: i32,
    active: bool,
) -> Result<AdminPriceUpdateResult, PgRwError> {
    let actor = actor_id.to_string();
    let canonical_product_id = parse_canonical_product_id(product_id)?;
    let valid_amount = validate_price_amount(amount)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_mutation_tx(tx, &actor).await?;
            let id = random_uuid_v4();
            tx.execute(
                sql::UPSERT_COMMERCE_PRODUCT_PRICE_SQL,
                &[
                    &id,
                    &MARKET_PRODUCT_TYPE,
                    &canonical_product_id,
                    &valid_amount,
                    &active,
                    &actor,
                ],
            )
            .await
            .map_err(map_commerce_pg_error)?;
            let details = json!({
                "productId": canonical_product_id,
                "amount": valid_amount,
                "active": active,
            });
            log_admin_audit_utc_tx(
                tx,
                &actor,
                "COMMERCE_MARKET_PRICE_UPDATE",
                "market-resource",
                Some(&canonical_product_id),
                &details,
            )
            .await?;
            Ok(AdminPriceUpdateResult {
                ok: true,
                product_id: canonical_product_id,
                amount: valid_amount,
                active,
                currency: COMMERCE_CURRENCY.into(),
            })
        })
    })
}
