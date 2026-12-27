#![forbid(unsafe_code)]
//! 법인 결제·세금계산서(13개) 및 법인 견적서(10개) PG17 직접 읽기/쓰기 라우트 디스패치.

use serde_json::{json, Value};

use super::{
    bad_request_code, parse_body_object, parse_limit, private_no_store_json, unavailable,
};
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{corporate_b2b as pg_cb, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const BILLING_DOMAIN: &str = "corporate-billing";
const QUOTATION_DOMAIN: &str = "corporate-quotation";
const NO_STORE_HEADER: &str = "private, no-store, max-age=0";

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), NO_STORE_HEADER.into()));
    err
}

fn log_pg_rw_error(domain: &str, kind: &str, message: &str) {
    let redacted = redact_pg_error_text(message, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_corporate_b2b_error",
            "domain": domain,
            "kind": kind,
            "message": redacted,
        })
    );
}

fn map_pg_rw_error(
    domain: &str,
    err: PgRwError,
    code_fn: fn(&str) -> Option<&'static str>,
) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) if m == pg_cb::ADMIN_MUTATION_REQUIRED_MSG => {
            ApiError::new(403, json!({ "error": m }))
        }
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => match code_fn(&m) {
            Some(code) => bad_request_code(code, &m),
            None => ApiError::bad_request(&m),
        },
        PgRwError::Conflict {
            code,
            message,
            details,
        } => match code {
            Some(c) => ApiError::conflict(&c, &message, details),
            None => {
                let mut body = json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": message,
                });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                    for (k, v) in extra {
                        map.insert(k, v);
                    }
                }
                ApiError::new(409, body)
            }
        },
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(msg) => {
            log_pg_rw_error(domain, "unavailable", &msg);
            unavailable()
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error(domain, "invalid_config", &msg);
            unavailable()
        }
    };
    private_no_store_err(mapped)
}

fn require_actor_id<'a>(ctx: &'a RequestContext, login_msg: &str) -> Result<&'a str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| private_no_store_err(ApiError::forbidden(login_msg)))
}

fn parse_body_value(req: &HttpRequest) -> Result<Value, ApiError> {
    parse_body_object(req)
        .map(Value::Object)
        .map_err(private_no_store_err)
}

fn query_opt_str<'a>(req: &'a HttpRequest, key: &str) -> Option<&'a str> {
    req.query
        .get(key)
        .map(|vals| vals.first().map_or("", String::as_str))
}

fn require_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| private_no_store_err(unavailable()))
}

fn billing_err(err: PgRwError) -> ApiError {
    map_pg_rw_error(BILLING_DOMAIN, err, pg_cb::billing_bad_request_code)
}

fn quotation_err(err: PgRwError) -> ApiError {
    map_pg_rw_error(QUOTATION_DOMAIN, err, pg_cb::quotation_bad_request_code)
}

fn collapse_segments<'a>(segs: &[&'a str]) -> Vec<&'a str> {
    segs.iter().copied().filter(|s| !s.is_empty()).collect()
}

fn is_billing_route(method: &HttpMethod, lower: &[&str]) -> bool {
    use HttpMethod::{Get, Head, Post};
    matches!(
        (method, lower),
        (
            Get | Head,
            ["api", "admin", "corporate-billing", "tax-invoices"]
        ) | (
            Post,
            ["api", "admin", "corporate-billing", "tax-invoices", _, "cancel"]
        ) | (Get | Head, ["api", "admin", "corporate-billing", "payments"])
            | (
                Post,
                [
                    "api",
                    "admin",
                    "corporate-billing",
                    "payments",
                    _,
                    "confirm" | "fail" | "cancel"
                ]
            )
            | (
                Get | Head,
                ["api", "organizations", _, "corporate-billing", "report"]
            )
            | (Get | Head | Post, ["api", "organizations", _, "tax-invoices"])
            | (Get | Head, ["api", "organizations", _, "tax-invoices", _])
            | (
                Get | Head | Post,
                ["api", "organizations", _, "corporate-payments"]
            )
            | (
                Get | Head,
                ["api", "organizations", _, "corporate-payments", _]
            )
    )
}

fn is_quotation_route(method: &HttpMethod, lower: &[&str]) -> bool {
    use HttpMethod::{Get, Head, Post};
    matches!(
        (method, lower),
        (Get | Head, ["api", "admin", "corporate-quotations"])
            | (Post, ["api", "admin", "corporate-quotations", _, "cancel"])
            | (Get | Head | Post, ["api", "organizations", _, "quotations"])
            | (Get | Head, ["api", "organizations", _, "quotations", _])
            | (
                Post,
                [
                    "api",
                    "organizations",
                    _,
                    "quotations",
                    _,
                    "update" | "issue" | "accept" | "cancel" | "convert"
                ]
            )
    )
}

pub(super) fn try_handle_billing(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if !state.config.is_pg17_domain_enabled(BILLING_DOMAIN) {
        return Ok(None);
    }
    let lower_owned;
    let lower = if lower.contains(&"") {
        lower_owned = collapse_segments(lower);
        lower_owned.as_slice()
    } else {
        lower
    };
    let orig_owned;
    let orig = if orig.contains(&"") {
        orig_owned = collapse_segments(orig);
        orig_owned.as_slice()
    } else {
        orig
    };
    if !is_billing_route(&req.method, lower) {
        return Ok(None);
    }
    let pool = require_pool(state)?;
    let (status_code, body) = dispatch_billing(pool, req, ctx, lower, orig)?;
    Ok(Some(private_no_store_json(status_code, &body)))
}

fn dispatch_billing(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
) -> Result<(u16, Value), ApiError> {
    use pg_cb::billing as pg_b;
    use HttpMethod::{Get, Head, Post};
    let raw_org = || orig.get(2).copied().unwrap_or(lower[2]);
    let item_id = || orig.get(4).copied().unwrap_or_else(|| lower[4]);
    match (&req.method, lower) {
        (Get | Head, ["api", "admin", "corporate-billing", "tax-invoices"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let org_filter = query_opt_str(req, "organizationId");
            let status = req.query_first("status");
            let limit = parse_limit(req.query_first("limit"));
            let val = pg_b::list_admin_tax_invoices(pool, actor, org_filter, status, limit)
                .map_err(billing_err)?;
            Ok((200, val))
        }
        (Post, ["api", "admin", "corporate-billing", "tax-invoices", _, "cancel"]) => {
            let actor = require_actor_id(ctx, pg_cb::ADMIN_LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_admin_mutation(pool, actor).map_err(billing_err)?;
            let input = parse_body_value(req)?;
            let val =
                pg_b::cancel_tax_invoice(pool, actor, item_id(), &input, unix_timestamp_ms())
                    .map_err(billing_err)?;
            Ok((201, val))
        }
        (Get | Head, ["api", "admin", "corporate-billing", "payments"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let org_filter = query_opt_str(req, "organizationId");
            let status = req.query_first("status");
            let period = query_opt_str(req, "period");
            let limit = parse_limit(req.query_first("limit"));
            let val = pg_b::list_admin_payments(
                pool,
                actor,
                org_filter,
                status,
                period,
                limit,
                unix_timestamp_ms(),
            )
            .map_err(billing_err)?;
            Ok((200, val))
        }
        (
            Post,
            ["api", "admin", "corporate-billing", "payments", _, action @ ("confirm" | "fail" | "cancel")],
        ) => {
            let actor = require_actor_id(ctx, pg_cb::ADMIN_LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_admin_mutation(pool, actor).map_err(billing_err)?;
            let input = parse_body_value(req)?;
            let now_ms = unix_timestamp_ms();
            let id = item_id();
            let res = match *action {
                "confirm" => pg_b::confirm_corporate_payment(pool, actor, id, &input, now_ms),
                "fail" => pg_b::fail_corporate_payment(pool, actor, id, &input, now_ms),
                _ => pg_b::cancel_corporate_payment(pool, actor, id, &input, now_ms),
            };
            Ok((201, res.map_err(billing_err)?))
        }
        (Get | Head, ["api", "organizations", _, "corporate-billing", "report"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let period = query_opt_str(req, "period");
            let val =
                pg_b::get_billing_report(pool, actor, raw_org(), period, unix_timestamp_ms())
                    .map_err(billing_err)?;
            Ok((200, val))
        }
        (Get | Head, ["api", "organizations", _, "tax-invoices"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let status = req.query_first("status");
            let limit = parse_limit(req.query_first("limit"));
            let val = pg_b::list_org_tax_invoices(pool, actor, raw_org(), status, limit)
                .map_err(billing_err)?;
            Ok((200, val))
        }
        (Post, ["api", "organizations", _, "tax-invoices"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_org_writer(pool, actor, raw_org(), pg_cb::BILLING_WRITE_DENIED_MSG)
                .map_err(billing_err)?;
            let input = parse_body_value(req)?;
            let val = pg_b::issue_tax_invoice(pool, actor, raw_org(), &input, unix_timestamp_ms())
                .map_err(billing_err)?;
            Ok((200, val))
        }
        (Get | Head, ["api", "organizations", _, "tax-invoices", _]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let val = pg_b::get_org_tax_invoice(pool, actor, raw_org(), item_id())
                .map_err(billing_err)?;
            Ok((200, val))
        }
        (Get | Head, ["api", "organizations", _, "corporate-payments"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let status = req.query_first("status");
            let period = query_opt_str(req, "period");
            let limit = parse_limit(req.query_first("limit"));
            let val = pg_b::list_org_payments(
                pool,
                actor,
                raw_org(),
                status,
                period,
                limit,
                unix_timestamp_ms(),
            )
            .map_err(billing_err)?;
            Ok((200, val))
        }
        (Post, ["api", "organizations", _, "corporate-payments"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_org_writer(pool, actor, raw_org(), pg_cb::BILLING_WRITE_DENIED_MSG)
                .map_err(billing_err)?;
            let input = parse_body_value(req)?;
            let val =
                pg_b::create_corporate_payment(pool, actor, raw_org(), &input, unix_timestamp_ms())
                    .map_err(billing_err)?;
            Ok((200, val))
        }
        (Get | Head, ["api", "organizations", _, "corporate-payments", _]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let val = pg_b::get_org_payment(pool, actor, raw_org(), item_id(), unix_timestamp_ms())
                .map_err(billing_err)?;
            Ok((200, val))
        }
        _ => unreachable!("billing route matched above"),
    }
}

pub(super) fn try_handle_quotations(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if !state.config.is_pg17_domain_enabled(QUOTATION_DOMAIN) {
        return Ok(None);
    }
    let lower_owned;
    let lower = if lower.contains(&"") {
        lower_owned = collapse_segments(lower);
        lower_owned.as_slice()
    } else {
        lower
    };
    let orig_owned;
    let orig = if orig.contains(&"") {
        orig_owned = collapse_segments(orig);
        orig_owned.as_slice()
    } else {
        orig
    };
    if !is_quotation_route(&req.method, lower) {
        return Ok(None);
    }
    let pool = require_pool(state)?;
    let (status_code, body) = dispatch_quotations(pool, req, ctx, lower, orig)?;
    Ok(Some(private_no_store_json(status_code, &body)))
}

fn dispatch_quotations(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    lower: &[&str],
    orig: &[&str],
) -> Result<(u16, Value), ApiError> {
    use pg_cb::quotations as pg_q;
    use HttpMethod::{Get, Head, Post};
    let raw_org = || orig.get(2).copied().unwrap_or(lower[2]);
    let org_item_id = || orig.get(4).copied().unwrap_or_else(|| lower[4]);
    let admin_item_id = || orig.get(3).copied().unwrap_or(lower[3]);
    match (&req.method, lower) {
        (Get | Head, ["api", "admin", "corporate-quotations"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let org_filter = query_opt_str(req, "organizationId");
            let status = req.query_first("status");
            let limit = parse_limit(req.query_first("limit"));
            let val = pg_q::list_admin_quotations(
                pool,
                actor,
                org_filter,
                status,
                limit,
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((200, val))
        }
        (Post, ["api", "admin", "corporate-quotations", _, "cancel"]) => {
            let actor = require_actor_id(ctx, pg_cb::ADMIN_LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_admin_mutation(pool, actor).map_err(quotation_err)?;
            let input = parse_body_value(req)?;
            let val = pg_q::cancel_admin_quotation(
                pool,
                actor,
                admin_item_id(),
                &input,
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((201, val))
        }
        (Get | Head, ["api", "organizations", _, "quotations"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let status = req.query_first("status");
            let limit = parse_limit(req.query_first("limit"));
            let val = pg_q::list_org_quotations(
                pool,
                actor,
                raw_org(),
                status,
                limit,
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((200, val))
        }
        (Post, ["api", "organizations", _, "quotations"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_org_writer(pool, actor, raw_org(), pg_cb::QUOTATION_WRITE_DENIED_MSG)
                .map_err(quotation_err)?;
            let input = parse_body_value(req)?;
            let val = pg_q::create_quotation(pool, actor, raw_org(), &input, unix_timestamp_ms())
                .map_err(quotation_err)?;
            Ok((200, val))
        }
        (Get | Head, ["api", "organizations", _, "quotations", _]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let val = pg_q::get_org_quotation(
                pool,
                actor,
                raw_org(),
                org_item_id(),
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((200, val))
        }
        (Post, ["api", "organizations", _, "quotations", _, "update"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_org_writer(pool, actor, raw_org(), pg_cb::QUOTATION_WRITE_DENIED_MSG)
                .map_err(quotation_err)?;
            let input = parse_body_value(req)?;
            let val = pg_q::update_quotation(
                pool,
                actor,
                raw_org(),
                org_item_id(),
                &input,
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((200, val))
        }
        (Post, ["api", "organizations", _, "quotations", _, "issue"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let val = pg_q::issue_quotation(
                pool,
                actor,
                raw_org(),
                org_item_id(),
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((200, val))
        }
        (Post, ["api", "organizations", _, "quotations", _, "accept"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            let val = pg_q::accept_quotation(
                pool,
                actor,
                raw_org(),
                org_item_id(),
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((200, val))
        }
        (Post, ["api", "organizations", _, "quotations", _, "cancel"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_org_writer(pool, actor, raw_org(), pg_cb::QUOTATION_WRITE_DENIED_MSG)
                .map_err(quotation_err)?;
            let input = parse_body_value(req)?;
            let val = pg_q::cancel_org_quotation(
                pool,
                actor,
                raw_org(),
                org_item_id(),
                &input,
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((200, val))
        }
        (Post, ["api", "organizations", _, "quotations", _, "convert"]) => {
            let actor = require_actor_id(ctx, pg_cb::LOGIN_REQUIRED_MSG)?;
            pg_cb::preflight_org_writer(pool, actor, raw_org(), pg_cb::QUOTATION_WRITE_DENIED_MSG)
                .map_err(quotation_err)?;
            let input = parse_body_value(req)?;
            let val = pg_q::convert_quotation(
                pool,
                actor,
                raw_org(),
                org_item_id(),
                &input,
                unix_timestamp_ms(),
            )
            .map_err(quotation_err)?;
            Ok((200, val))
        }
        _ => unreachable!("quotation route matched above"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn has_private_no_store(err: &ApiError) -> bool {
        err.headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == NO_STORE_HEADER)
    }

    #[test]
    fn maps_corporate_b2b_pg_rw_errors_with_codes_shapes_and_no_store() {
        let period_err = billing_err(PgRwError::BadRequest(
            "보고 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.".into(),
        ));
        assert_eq!(period_err.status, 400);
        assert_eq!(
            period_err.body["code"],
            json!("corporate_billing_period_invalid")
        );
        assert!(has_private_no_store(&period_err));

        let quo_err = quotation_err(PgRwError::BadRequest(
            "견적서 취소 사유를 입력해 주세요.".into(),
        ));
        assert_eq!(quo_err.status, 400);
        assert_eq!(
            quo_err.body["code"],
            json!("corporate_quotation_cancel_reason_required")
        );
        assert!(has_private_no_store(&quo_err));

        let admin_err = billing_err(PgRwError::Forbidden(
            pg_cb::ADMIN_MUTATION_REQUIRED_MSG.into(),
        ));
        assert_eq!(admin_err.status, 403);
        assert_eq!(
            admin_err.body,
            json!({ "error": pg_cb::ADMIN_MUTATION_REQUIRED_MSG })
        );
        assert!(has_private_no_store(&admin_err));

        let conflict_err = quotation_err(PgRwError::Conflict {
            code: Some("corporate_quotation_conversion_target_not_confirmed".into()),
            message: "확인된 법인 결제만 전환할 수 있어요.".into(),
            details: Some(json!({ "paymentStatus": "pending" })),
        });
        assert_eq!(conflict_err.status, 409);
        assert_eq!(
            conflict_err.body["code"],
            json!("corporate_quotation_conversion_target_not_confirmed")
        );
        assert_eq!(conflict_err.body["paymentStatus"], json!("pending"));
        assert!(has_private_no_store(&conflict_err));

        let unavail = billing_err(PgRwError::Unavailable("postgres://secret".into()));
        assert_eq!(unavail.status, 503);
        assert_eq!(unavail.body["code"], json!("DATABASE_UNAVAILABLE"));
        assert!(!unavail.body.to_string().contains("secret"));
        assert!(has_private_no_store(&unavail));
    }

    #[test]
    fn collapses_double_slash_segments_and_preserves_case_sensitive_ids() {
        let req = HttpRequest {
            method: HttpMethod::Post,
            raw_target: String::new(),
            path: "/api//organizations//OrgAbC//quotations//QuoXyZ/update".into(),
            normalized_lower_path: "/api//organizations//orgabc//quotations//quoxyz/update".into(),
            raw_query: String::new(),
            query: std::collections::HashMap::new(),
            headers: Vec::new(),
            body: bytes::Bytes::new(),
        };
        let (lower, orig) = crate::routes::corporate_b2b::route_segments(&req);
        assert!(is_quotation_route(&req.method, &lower));
        assert_eq!(orig[2], "OrgAbC");
        assert_eq!(orig[4], "QuoXyZ");

        let bill_lower = collapse_segments(&[
            "api", "", "admin", "", "corporate-billing", "", "payments", "payid", "confirm",
        ]);
        let bill_orig = collapse_segments(&[
            "api", "", "admin", "", "corporate-billing", "", "payments", "PayID", "confirm",
        ]);
        assert!(is_billing_route(&HttpMethod::Post, &bill_lower));
        assert_eq!(bill_orig[4], "PayID");

        let quo_lower = collapse_segments(&[
            "api", "admin", "", "corporate-quotations", "quoid", "cancel",
        ]);
        let quo_orig = collapse_segments(&[
            "api", "admin", "", "corporate-quotations", "QuoID", "cancel",
        ]);
        assert!(is_quotation_route(&HttpMethod::Post, &quo_lower));
        assert_eq!(quo_orig[3], "QuoID");
    }
}
