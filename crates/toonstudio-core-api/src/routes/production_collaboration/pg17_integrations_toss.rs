#![forbid(unsafe_code)]
//! PG17 직접 연동: Toss 결제 승인 검증 및 상업 지급 기록 커밋 (1개 라우트).
//!
//! - 운영 환경(`is_production()`) 신규 승인 요청은 본문 파싱 전에 `503 production_native_toss_unavailable`로 차단한다.

use bytes::Bytes;
use serde_json::{json, Value};

use crate::crypto::{base64_encode, format_iso8601_utc, random_uuid_v4, sha256_hex};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::production_collaboration::map_api_error_to_pg_rw;
use crate::pg_rw::production_collaboration::projects::{
    self as pg_projects, MutateProjectInput, ProductionMutationResponse,
};
use crate::pg_rw::PgRwError;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::integrations_artifacts_oauth::{
    external_fetch_json, load_integration_config, ExternalCallError, NATIVE_TOSS_DISABLED_CODE,
};
use super::integrations_notify_sign_pay::find_active_verifier_assignment;
use super::ledger::{is_valid_identity, now_ms, stable_production_fingerprint};
use super::pg17::{
    parse_json_object_pg, private_no_store_err, private_no_store_json, require_id_pg,
    require_pg_pool, require_uuid_pg,
};
use super::pg17_integrations_artifacts::{auth_project_pg, run_fenced_pg};
use super::project_aggregate::commit_production_aggregate;

pub(super) fn handle_toss_confirm(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, agg) = auth_project_pg(pool, ctx, &project_id, "manage")?;
    if state.config.is_production() {
        return Err(private_no_store_err(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "code": NATIVE_TOSS_DISABLED_CODE,
                "message": "안전한 제작 결제 정산 전환을 준비 중이에요. 기존 지급 기록은 확인할 수 있어요.",
            }),
        )));
    }
    let map = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    if map
        .keys()
        .any(|k| !matches!(k.as_str(), "mutationId" | "paymentKey" | "orderId" | "amount" | "invoiceId"))
    {
        return Err(private_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let mutation_id = require_uuid_pg(map.get("mutationId"), "mutationId")?;
    let payment_key = map
        .get("paymentKey")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 200)
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("paymentKey가 올바르지 않아요."))
        })?
        .to_string();
    let order_id = map
        .get("orderId")
        .and_then(Value::as_str)
        .filter(|s| (6..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("orderId 형식이 올바르지 않아요."))
        })?
        .to_string();
    let amount = map
        .get("amount")
        .and_then(Value::as_i64)
        .filter(|a| *a > 0 && *a <= 9_007_199_254_740_991)
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("amount는 양의 정수여야 해요."))
        })?;
    let invoice_id = map
        .get("invoiceId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| is_valid_identity(s))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("invoiceId 형식이 올바르지 않아요."))
        })?
        .to_string();
    let inv = agg
        .get("invoices")
        .and_then(Value::as_array)
        .and_then(|a| a.iter().find(|i| i["id"].as_str() == Some(invoice_id.as_str())))
        .ok_or_else(|| private_no_store_err(ApiError::bad_request("청구서를 찾을 수 없어요.")))?;
    let inv_cur = inv["currency"].as_str().unwrap_or("").to_string();
    if inv_cur != "KRW" || inv["amountMinor"].as_i64().unwrap_or(-1) != amount {
        return Err(private_no_store_err(ApiError::bad_request(
            "결제 승인 금액과 청구서의 금액·통화가 일치하지 않아요.",
        )));
    }
    if !matches!(inv["status"].as_str().unwrap_or(""), "issued" | "verified" | "disputed") {
        return Err(private_no_store_err(ApiError::bad_request(
            "현재 상태의 청구서는 결제할 수 없어요.",
        )));
    }
    find_active_verifier_assignment(&agg, &actor_id).map_err(private_no_store_err)?;
    let cfg = load_integration_config(state);
    let secret_key = cfg.toss_secret_key.as_deref().ok_or_else(|| {
        private_no_store_err(ApiError::bad_request("toss_payments_not_configured"))
    })?;
    if !secret_key.starts_with("test_") && !cfg.toss_live_allowed {
        return Err(private_no_store_err(ApiError::bad_request(
            "toss_live_payment_disabled",
        )));
    }
    let req_val = json!({
        "paymentKey": payment_key, "orderId": order_id, "amount": amount,
        "invoiceId": invoice_id, "testMode": cfg.toss_test_mode,
    });
    let expected_rev = agg["revision"].as_i64().unwrap_or(0);
    let req_digest = stable_production_fingerprint(&req_val);
    let res = run_fenced_pg(
        pool,
        &project_id,
        &actor_id,
        &mutation_id,
        "toss-payments",
        "confirm-payment",
        &req_val,
        None,
        || {
            let pay = external_fetch_json(
                state,
                "POST",
                &format!("{}/v1/payments/confirm", cfg.toss_api_base_url),
                vec![
                    ("Authorization".into(), format!("Basic {}", base64_encode(format!("{secret_key}:").as_bytes()))),
                    ("Content-Type".into(), "application/json".into()),
                ],
                Some(Bytes::from(json!({ "paymentKey": payment_key, "orderId": order_id, "amount": amount }).to_string())),
                cfg.timeout_ms,
            )?;
            let (st, pk, oid, total, cur) = (
                pay["status"].as_str().unwrap_or(""),
                pay["paymentKey"].as_str().unwrap_or(""),
                pay["orderId"].as_str().unwrap_or(""),
                pay["totalAmount"].as_i64().unwrap_or(-1),
                pay["currency"].as_str().unwrap_or(""),
            );
            if st != "DONE" || pk != payment_key || oid != order_id || total != amount {
                return Err(ExternalCallError::deterministic("toss_payment_response_mismatch"));
            }
            if cur != inv_cur {
                return Err(ExternalCallError::deterministic("toss_payment_currency_mismatch"));
            }
            let approved_at = pay.get("approvedAt").and_then(Value::as_str).map(str::to_string);
            let receipt_url = pay.get("receipt").and_then(|r| r.get("url")).and_then(Value::as_str).map(str::to_string);
            let provider = if cfg.toss_test_mode { "toss-payments-test" } else { "toss-payments-live" };
            let payment_id = format!("payment:toss:{}", &sha256_hex(payment_key.as_bytes())[..24]);
            let now_iso = format_iso8601_utc(now_ms());
            let (actor_c, pid_c, inv_c, pk_c, cur_c, pay_id_c, prov_c, app_c, rec_c, now_c) = (
                actor_id.clone(), project_id.clone(), invoice_id.clone(), payment_key.clone(),
                cur.to_string(), payment_id.clone(), provider.to_string(), approved_at.clone(),
                receipt_url.clone(), now_iso,
            );
            let committed = pg_projects::mutate_project(
                pool,
                MutateProjectInput {
                    actor_user_id: actor_c.clone(),
                    project_id: pid_c.clone(),
                    expected_revision: expected_rev,
                    mutation_id: mutation_id.clone(),
                    request_digest: req_digest.clone(),
                    required_capability: "manage".into(),
                },
                |_| false,
                move |current, _access| {
                    let (party_id, asgn_id) =
                        find_active_verifier_assignment(current, &actor_c)
                            .map_err(map_api_error_to_pg_rw)?;
                    let inv_now = current
                        .get("invoices")
                        .and_then(Value::as_array)
                        .and_then(|a| a.iter().find(|i| i["id"].as_str() == Some(inv_c.as_str())))
                        .cloned()
                        .ok_or_else(|| PgRwError::BadRequest("청구서를 찾을 수 없어요.".into()))?;
                    let before_digest = stable_production_fingerprint(current);
                    let mut next = current.clone();
                    let record = json!({
                        "id": pay_id_c, "projectId": pid_c, "agreementId": inv_now["agreementId"],
                        "invoiceId": inv_c, "payerPartyId": inv_now["recipientPartyId"],
                        "payeePartyId": inv_now["issuerPartyId"], "amountMinor": total,
                        "currency": cur_c, "status": "verified-paid", "provider": prov_c,
                        // raw externalPaymentRef는 내부 애그리게이트에만 보관하며 get_project / to_json() 공개 응답에서 제거된다.
                        "externalPaymentRef": pk_c,
                        "evidenceRefs": rec_c.as_ref().map_or_else(|| json!([]), |u| json!([u])),
                        "verifiedByAssignmentId": asgn_id,
                        "paidAt": app_c.unwrap_or_else(|| now_c.clone()),
                        "createdAt": now_c,
                    });
                    if let Some(arr) = next.as_object_mut().and_then(|o| o.entry("paymentRecords").or_insert_with(|| json!([])).as_array_mut()) {
                        if let Some(slot) = arr.iter_mut().find(|r| r["id"].as_str() == Some(pay_id_c.as_str())) {
                            *slot = record;
                        } else {
                            arr.push(record);
                        }
                    }
                    let after_digest = stable_production_fingerprint(&next);
                    let cur_r = current["revision"].as_i64().unwrap_or(0);
                    let committed = commit_production_aggregate(
                        current,
                        cur_r,
                        Some(&party_id),
                        "upsert-commercial-record",
                        "payment",
                        &pay_id_c,
                        Some(&before_digest),
                        Some(&after_digest),
                        &now_c,
                        &random_uuid_v4(),
                        next,
                    )
                    .map_err(map_api_error_to_pg_rw)?;
                    Ok(ProductionMutationResponse { aggregate: committed, derived: None })
                },
            )
            .map_err(|_| ExternalCallError::uncertain("toss_payment_record_commit_failed", Some(payment_key.clone())))?;
            let next_rev = committed.aggregate["revision"].as_i64().unwrap_or(0);
            Ok((
                json!({
                    "paymentKey": payment_key, "orderId": order_id, "status": st, "currency": cur,
                    "totalAmount": total, "approvedAt": approved_at, "receiptUrl": receipt_url,
                    "testMode": cfg.toss_test_mode, "aggregateRevision": next_rev,
                }),
                Some(payment_key),
            ))
        },
    )?;
    Ok(private_no_store_json(201, &res))
}
