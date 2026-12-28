#![forbid(unsafe_code)]
//! 오프라인 소유자 영수증(1) · 실시간 소켓 인증 티켓(1) · 음성/화면공유 ICE 정책(2).

use serde_json::{json, Value};
use std::collections::HashSet;

use super::super::CoreState;
use super::pg17_shared::{
    map_pg_rw_err, require_pg_pool, with_no_store_err, CREATOR_DOMAIN,
};
use super::{
    load_work_access, load_work_full_snapshot, parse_json_body, private_no_store_json,
    require_auth_forbidden,
};
use crate::crypto::{
    base64url_encode, format_iso8601_utc, hmac_sha256, parse_iso8601_ms, random_uuid_v4,
    unix_timestamp_ms, Sha256Hasher,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::creator::{draft_rooms as pg_draft, works_and_revisions as pg_works};
use crate::pg_rw::PgRwError;
use crate::realtime::ws::handshake::{base64_std_encode, sha1_digest};
use crate::routes::shared_rate_limit::{RateLimitDecision, RateLimitGroup, RateLimitPolicy};
use crate::routes::studio_stroke_access;
use crate::security_middleware::{session_cookie_name, ApiError, AuthSource, RequestContext};

const MAX_OWNER_RECEIPT_AGE_MS: u64 = 5 * 60 * 1_000;
const STUDIO_LIVE_AUTH_TICKET_TTL_MS: u64 = 60_000;
const STUDIO_VOICE_DEFAULT_STUN_URL: &str = "stun:stun.cloudflare.com:3478";
const TURN_MONTHLY_FREE_TIER_GB: f64 = 1_000.0;
const TURN_DEFAULT_FREE_CAP_GB: f64 = 800.0;
const TURN_MAX_FREE_CAP_GB: f64 = 950.0;
const TURN_MIN_TTL_SECS: u64 = 60;
const TURN_DEFAULT_TTL_SECS: u64 = 600;
const TURN_MAX_TTL_SECS: u64 = 900;
const BYTES_PER_GB: f64 = 1_000_000_000.0;

pub(super) fn issue_offline_owner_receipt(
    state: &CoreState,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let vary = "Cookie, Authorization, X-Api-Key, X-User-Id, X-Studio-Reader-Capabilities";
    let with_guard_headers = |mut err: ApiError| {
        err.headers
            .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control") && !k.eq_ignore_ascii_case("vary"));
        err.headers.push((
            "Cache-Control".into(),
            "private, no-store, max-age=0".into(),
        ));
        err.headers.push(("Vary".into(), vary.into()));
        err
    };
    let cookie_name = session_cookie_name(&state.config);
    if ctx.auth_source != Some(AuthSource::Cookie)
        || req.cookie_value(cookie_name).is_none()
        || req.has_header("authorization")
        || req.has_header("x-api-key")
    {
        return Err(with_guard_headers(ApiError::unauthorized(
            None,
            "로그인한 기기에서만 원고 사본을 열 수 있어요.",
        )));
    }
    if let Some(raw_caps) = req.single_header("x-studio-reader-capabilities") {
        if raw_caps.len() > 4_096 {
            return Err(with_guard_headers(ApiError::bad_request(
                "문서 reader capability 요청이 올바르지 않아요.",
            )));
        }
        let trimmed = raw_caps.trim();
        let caps: Vec<String> = if trimmed.starts_with('[') {
            serde_json::from_str::<Vec<String>>(trimmed).map_err(|_| {
                with_guard_headers(ApiError::bad_request(
                    "문서 reader capability 요청이 올바르지 않아요.",
                ))
            })?
        } else {
            trimmed
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        };
        if caps.len() > 32 || caps.iter().any(|c| c.is_empty() || c.len() > 96) {
            return Err(with_guard_headers(ApiError::bad_request(
                "문서 reader capability 요청이 올바르지 않아요.",
            )));
        }
    }
    let principal = ctx.auth_user.as_ref().ok_or_else(|| {
        with_guard_headers(ApiError::unauthorized(None, "로그인 세션을 확인해 주세요."))
    })?;
    let (owner_id, revision, draft_expires_at_ms) =
        if state.config.is_pg17_domain_enabled(CREATOR_DOMAIN) {
            let pool = require_pg_pool(state).map_err(with_guard_headers)?;
            let work = pg_works::get_work_detail(pool, work_id, Some(&principal.user_id))
                .map_err(|err| with_guard_headers(map_pg_rw_err(err)))?;
            if work.get("deletedAt").is_some_and(|v| !v.is_null()) {
                return Err(with_guard_headers(ApiError::not_found(
                    "작품을 찾을 수 없어요.",
                )));
            }
            let owner = work
                .get("userId")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            if owner != principal.user_id {
                return Err(with_guard_headers(ApiError::forbidden(
                    "원고 소유자만 기기 사본을 열 수 있어요.",
                )));
            }
            let rev = work
                .get("revision")
                .and_then(Value::as_u64)
                .unwrap_or(1);
            let draft_exp = match pg_draft::get_draft_room_by_work(pool, &principal.user_id, work_id)
            {
                Ok(room) => {
                    if room.get("status").and_then(Value::as_str) == Some("promoted") {
                        None
                    } else {
                        room.get("expiresAt")
                            .and_then(Value::as_str)
                            .and_then(parse_iso8601_ms)
                            .filter(|&ms| ms > 0)
                            .map(|ms| ms as u64)
                            .or(Some(0))
                    }
                }
                Err(PgRwError::NotFound(_)) => None,
                Err(err) => return Err(with_guard_headers(map_pg_rw_err(err))),
            };
            (owner, rev, draft_exp)
        } else {
            let work = load_work_full_snapshot(state, work_id, Some(&principal.user_id))?
                .ok_or_else(|| with_guard_headers(ApiError::not_found("작품을 찾을 수 없어요.")))?;
            if work.owner_id != principal.user_id || work.access.role != Some("owner") {
                return Err(with_guard_headers(ApiError::forbidden(
                    "원고 소유자만 기기 사본을 열 수 있어요.",
                )));
            }
            (
                work.owner_id,
                work.team_doc_revision.max(work.current_revision),
                work.draft_expires_at_ms,
            )
        };
    let now_ms = unix_timestamp_ms();
    if principal.expires_at_ms <= now_ms {
        return Err(with_guard_headers(ApiError::unauthorized(
            None,
            "로그인 세션이 만료됐어요.",
        )));
    }
    let cap_ms = now_ms
        .saturating_add(MAX_OWNER_RECEIPT_AGE_MS)
        .min(principal.expires_at_ms)
        .min(draft_expires_at_ms.unwrap_or(u64::MAX));
    if cap_ms <= now_ms || owner_id != principal.user_id {
        return Err(with_guard_headers(ApiError::forbidden(
            "원고 열람 시간이 만료됐어요.",
        )));
    }
    let max_age_secs = (cap_ms - now_ms) / 1_000;
    let body = json!({
        "userId": principal.user_id,
        "workId": work_id,
        "revision": revision,
        "expiresAt": cap_ms,
    });
    let mut res = HttpResponse::json(200, &body);
    res.set_header(
        "Cache-Control",
        &format!("private, max-age={max_age_secs}, must-revalidate"),
    );
    res.set_header("Vary", vary);
    res.set_header("x-studio-required-reader-capabilities", "[]");
    Ok(res)
}

pub(super) fn issue_studio_live_auth_ticket(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    if ctx.auth_source != Some(AuthSource::Cookie) {
        return Err(with_no_store_err(ApiError::unauthorized(
            None,
            "로그인이 필요해요.",
        )));
    }
    let principal = ctx
        .auth_user
        .as_ref()
        .ok_or_else(|| with_no_store_err(ApiError::unauthorized(None, "로그인이 필요해요.")))?;
    let parsed = parse_json_body(req).map_err(with_no_store_err)?;
    let obj = parsed.as_object().ok_or_else(|| {
        with_no_store_err(ApiError::bad_request("티켓 요청 형식을 확인해 주세요."))
    })?;
    if obj.len() != 1 || obj.get("version").and_then(Value::as_i64) != Some(1) {
        return Err(with_no_store_err(ApiError::bad_request(
            "지원하지 않는 티켓 버전이에요.",
        )));
    }
    let now_ms = unix_timestamp_ms();
    let unavailable = || {
        with_no_store_err(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "message": "실시간 팀 연결 정보를 발급할 수 없어요.",
            }),
        ))
    };
    if principal.user_id.is_empty()
        || principal.user_id.len() > 512
        || principal.session_version < 1
        || principal.expires_at_ms <= now_ms.saturating_add(1_000)
    {
        return Err(unavailable());
    }
    let iat = now_ms / 1_000;
    let sexp = principal.expires_at_ms / 1_000;
    let exp = sexp.min(now_ms.saturating_add(STUDIO_LIVE_AUTH_TICKET_TTL_MS) / 1_000);
    if exp <= iat {
        return Err(unavailable());
    }
    let header_b64 = base64url_encode(br#"{"alg":"HS256","typ":"JWT"}"#);
    let payload_json = json!({
        "sub": principal.user_id,
        "sv": principal.session_version,
        "iss": "toonstudio",
        "aud": "toonstudio-studio-live",
        "iat": iat,
        "exp": exp,
        "sexp": sexp,
        "jti": random_uuid_v4(),
    });
    let payload_b64 = base64url_encode(payload_json.to_string().as_bytes());
    let signing_input = format!("{header_b64}.{payload_b64}");
    let mac = hmac_sha256(
        state.config.auth_session_secret.as_bytes(),
        signing_input.as_bytes(),
    );
    let ticket = format!("{signing_input}.{}", base64url_encode(&mac));
    let mut res = private_no_store_json(
        200,
        &json!({
            "version": 1,
            "ticket": ticket,
            "issuedAt": format_iso8601_utc(iat * 1_000),
            "expiresAt": format_iso8601_utc(exp * 1_000),
        }),
    );
    res.set_header("Pragma", "no-cache");
    res.set_header("Referrer-Policy", "no-referrer");
    Ok(res)
}

fn hmac_sha1(key: &[u8], data: &[u8]) -> [u8; 20] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = sha1_digest(key);
        k_block[..20].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }
    let mut inner = Vec::with_capacity(64 + data.len());
    for b in k_block {
        inner.push(b ^ 0x36);
    }
    inner.extend_from_slice(data);
    let inner_digest = sha1_digest(&inner);
    let mut outer = Vec::with_capacity(84);
    for b in k_block {
        outer.push(b ^ 0x5c);
    }
    outer.extend_from_slice(&inner_digest);
    sha1_digest(&outer)
}

fn split_ice_urls(raw: Option<String>, allowed_schemes: &[&str]) -> Option<Vec<String>> {
    let Some(s) = raw.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) else {
        return Some(Vec::new());
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for part in s
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter(|p| !p.is_empty())
    {
        if part.len() > 2_048 || part.contains('@') || part.contains('#') {
            return None;
        }
        let lower = part.to_ascii_lowercase();
        if !allowed_schemes.iter().any(|sc| lower.starts_with(sc)) {
            return None;
        }
        if seen.insert(part.to_string()) {
            out.push(part.to_string());
        }
    }
    if out.is_empty() || out.len() > 8 {
        return None;
    }
    Some(out)
}

pub(super) fn build_ice_policy_with_env<F: Fn(&str) -> Option<String>>(
    user_id: &str,
    work_id: &str,
    media_kind: &str,
    now_ms: u64,
    get_env: F,
) -> Value {
    let stun_urls = split_ice_urls(get_env("STUDIO_VOICE_STUN_URLS"), &["stun:", "stuns:"])
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| vec![STUDIO_VOICE_DEFAULT_STUN_URL.to_string()]);
    let raw_turn_urls = get_env("STUDIO_VOICE_TURN_URLS").filter(|v| !v.trim().is_empty());
    let raw_secret = get_env("STUDIO_VOICE_TURN_SHARED_SECRET").filter(|v| !v.trim().is_empty());
    let turn_attempted = raw_turn_urls.is_some() || raw_secret.is_some();
    let turn_urls = split_ice_urls(raw_turn_urls, &["turn:", "turns:"]);
    let valid_secret = raw_secret
        .as_deref()
        .map(str::trim)
        .filter(|s| s.len() >= 32);
    let turn_valid = turn_attempted
        && turn_urls.as_ref().is_some_and(|v| !v.is_empty())
        && valid_secret.is_some();
    let free_tier_only = get_env("STUDIO_VOICE_TURN_FREE_TIER_ONLY")
        .map(|v| !v.trim().eq_ignore_ascii_case("false"))
        .unwrap_or(true);
    let safety_cap_gb = match get_env("STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        None => TURN_DEFAULT_FREE_CAP_GB,
        Some(raw) => match raw.parse::<f64>() {
            Ok(v) if v.is_finite() && v >= 0.0 => v.min(TURN_MAX_FREE_CAP_GB),
            _ => 0.0,
        },
    };
    let tracked_gb = get_env("STUDIO_VOICE_TURN_MONTHLY_USED_BYTES")
        .and_then(|s| s.trim().parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|b| b.ceil() / BYTES_PER_GB)
        .or_else(|| {
            get_env("STUDIO_VOICE_TURN_MONTHLY_USED_GB")
                .and_then(|s| s.trim().parse::<f64>().ok())
                .filter(|v| v.is_finite() && *v >= 0.0)
        });
    let ttl_secs = get_env("STUDIO_VOICE_TURN_TTL_SECONDS")
        .and_then(|s| s.trim().parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0)
        .map(|v| (v.floor() as u64).clamp(TURN_MIN_TTL_SECS, TURN_MAX_TTL_SECS))
        .unwrap_or(TURN_DEFAULT_TTL_SECS);
    let util_ratio = tracked_gb
        .map(|g| ((g / TURN_MONTHLY_FREE_TIER_GB).min(1.0) * 10_000.0).round() / 10_000.0);
    let (turn_allowed, downgraded, eff_ttl, reason) = if !turn_attempted {
        (false, false, 0u64, "stun-only-default")
    } else if media_kind == "screen-share" {
        (false, true, 0u64, "turn-downgraded-heavy-media")
    } else if !turn_valid {
        (false, true, 0u64, "turn-downgraded-invalid-config")
    } else if safety_cap_gb <= 0.0 {
        (false, true, 0u64, "turn-downgraded-budget-ceiling")
    } else if let Some(used) = tracked_gb {
        if used < safety_cap_gb {
            (true, false, ttl_secs, "turn-within-free-tier")
        } else {
            (false, true, 0u64, "turn-downgraded-budget-ceiling")
        }
    } else {
        (false, true, 0u64, "turn-downgraded-budget-unknown")
    };
    let issued_secs = now_ms / 1_000;
    let issued_at = format_iso8601_utc(issued_secs * 1_000);
    let guard = json!({
        "freeTierOnly": free_tier_only,
        "monthlyFreeTierLimitGb": TURN_MONTHLY_FREE_TIER_GB,
        "safetyCeilingGb": safety_cap_gb,
        "trackedMonthlyUsedGb": tracked_gb,
        "utilizationRatio": util_ratio,
        "turnAllowed": turn_allowed,
        "downgradedToStun": downgraded,
        "ttlClampedSeconds": eff_ttl,
        "reason": reason,
        "guaranteedOverageUsd": 0,
    });
    if !turn_allowed {
        return json!({
            "version": 1,
            "mode": "stun",
            "transportPolicy": "all",
            "iceServers": [{ "urls": stun_urls }],
            "issuedAt": issued_at,
            "expiresAt": Value::Null,
            "ttlSeconds": 0,
            "turnQuotaGuard": guard,
        });
    }
    let Some(secret) = valid_secret else {
        let mut fallback_guard = guard;
        fallback_guard["turnAllowed"] = json!(false);
        fallback_guard["downgradedToStun"] = json!(true);
        fallback_guard["ttlClampedSeconds"] = json!(0);
        fallback_guard["reason"] = json!("turn-downgraded-invalid-config");
        return json!({
            "version": 1,
            "mode": "stun",
            "transportPolicy": "all",
            "iceServers": [{ "urls": stun_urls }],
            "issuedAt": issued_at,
            "expiresAt": Value::Null,
            "ttlSeconds": 0,
            "turnQuotaGuard": fallback_guard,
        });
    };
    let expires_secs = issued_secs + eff_ttl;
    let scope_mac = hmac_sha256(
        secret.as_bytes(),
        format!("studio-voice-ice:v1:{work_id}:{user_id}:{issued_secs}").as_bytes(),
    );
    let opaque_scope: String = base64url_encode(&scope_mac).chars().take(24).collect();
    let username = format!("{expires_secs}:{opaque_scope}");
    let cred = base64_std_encode(&hmac_sha1(secret.as_bytes(), username.as_bytes()));
    json!({
        "version": 1,
        "mode": "turn",
        "transportPolicy": "all",
        "iceServers": [
            { "urls": stun_urls },
            {
                "urls": turn_urls.unwrap_or_default(),
                "username": username,
                "credential": cred,
                "credentialType": "password",
            }
        ],
        "issuedAt": issued_at,
        "expiresAt": format_iso8601_utc(expires_secs * 1_000),
        "ttlSeconds": eff_ttl,
        "turnQuotaGuard": guard,
    })
}

pub(super) fn issue_ice_policy(
    state: &CoreState,
    work_id: &str,
    media_kind: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let user_id = require_auth_forbidden(ctx).map_err(with_no_store_err)?;
    let now_ms = unix_timestamp_ms();
    let prefix = if media_kind == "screen-share" {
        "studio-screen-ice"
    } else {
        "studio-voice-ice"
    };
    let pg17_active = studio_stroke_access::is_pg17_stroke_access_active(&state.config);
    let rate_ok = if pg17_active {
        let hash_bucket = |raw: &str| {
            let mut h = Sha256Hasher::new();
            h.update(b"creator-ice-rl:");
            h.update(raw.as_bytes());
            h.finalize()
        };
        let user_ok = matches!(
            state.rate_limiter.check_prepared(
                RateLimitPolicy {
                    group: RateLimitGroup::Read,
                    limit: 60,
                },
                hash_bucket(&format!("{prefix}:user:{user_id}")),
                now_ms,
            ),
            RateLimitDecision::Allowed
        );
        let work_ok = matches!(
            state.rate_limiter.check_prepared(
                RateLimitPolicy {
                    group: RateLimitGroup::Read,
                    limit: 12,
                },
                hash_bucket(&format!("{prefix}:work:{user_id}:{work_id}")),
                now_ms,
            ),
            RateLimitDecision::Allowed
        );
        user_ok && work_ok
    } else {
        state
            .storage
            .check_rate_limit(&format!("{prefix}:user:{user_id}"), 60, 3_600_000, now_ms)
            && state.storage.check_rate_limit(
                &format!("{prefix}:work:{user_id}:{work_id}"),
                12,
                60_000,
                now_ms,
            )
    };
    if !rate_ok {
        return Err(with_no_store_err(ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": "연결 설정 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.",
            }),
        )));
    }
    if pg17_active {
        studio_stroke_access::require_access_for_state(state, user_id, work_id, false).map_err(
            |err| {
                if err.status == 403 {
                    let msg = if media_kind == "screen-share" {
                        "이 작품의 화면 공유를 볼 권한이 없어요."
                    } else {
                        "이 작품의 음성 대화에 참여할 권한이 없어요."
                    };
                    with_no_store_err(ApiError::forbidden(msg))
                } else {
                    with_no_store_err(err)
                }
            },
        )?;
    } else {
        let work = load_work_access(state, work_id, Some(user_id))
            .map_err(with_no_store_err)?
            .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
        if !work.access.view {
            let msg = if media_kind == "screen-share" {
                "이 작품의 화면 공유를 볼 권한이 없어요."
            } else {
                "이 작품의 음성 대화에 참여할 권한이 없어요."
            };
            return Err(with_no_store_err(ApiError::forbidden(msg)));
        }
    }
    let policy = build_ice_policy_with_env(user_id, work_id, media_kind, now_ms, |k| {
        std::env::var(k).ok()
    });
    Ok(private_no_store_json(200, &policy))
}
