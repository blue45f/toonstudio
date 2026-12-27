#![forbid(unsafe_code)]
//! 제작 협업 외부 연동 — Web Push 구독·발송(P-256 ECDH + ES256 VAPID + RFC 8291),
//! 알림 채널(Webhook/Discord/ntfy), Documenso 전자서명 봉투, Toss 결제 검증 (5개 라우트).

use std::net::IpAddr;
use std::sync::Mutex;
use bytes::Bytes;
use memchr::memmem;
use serde_json::{json, Value};
use url::{Host, Url};

use super::integrations_artifacts_oauth::{
    auth_project, env_bounded_u64, env_trim, external_fetch_json, is_valid_email,
    load_integration_config, load_project_with_access, run_fenced, sha256_prefixed,
    ExternalCallError, IntegrationConfig,
};
use super::ledger::{
    canonical_json_string, is_valid_identity, no_store_json, now_ms, parse_json_object,
    require_identity, require_uuid, stable_production_fingerprint, ProductionCollaborationLedger,
    WebPushSubscriptionRecord,
};
use super::web_push_crypto::{decode_b64_flex, encrypt_web_push_aes128gcm, vapid_es256_jwt};
use crate::crypto::{
    base64_encode, base64url_encode, format_iso8601_utc, hex_encode, hmac_sha256, random_uuid_v4,
    sha256_hex,
};
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundRequest;
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

const DEFAULT_PUSH_HOSTS: [&str; 4] = [
    "fcm.googleapis.com", "web.push.apple.com", ".push.services.mozilla.com", ".notify.windows.com",
];
const INTERNAL_SUFFIXES: [&str; 9] = [
    ".internal", ".localhost", ".local", ".localdomain", ".home", ".lan", ".test", ".invalid", ".example",
];
const DOCUMENSO_META_MAX_BYTES: usize = 50_000;
pub(super) const DOCUMENSO_PDF_MAX_BYTES: usize = 20 * 1_024 * 1_024;
pub(super) const WEB_PUSH_TIMEOUT_MS: u64 = 10_000;

pub(super) struct WebPushPolicy { pub allowed_hosts: Vec<String>, pub max_per_project: usize, pub max_per_user: usize }

fn is_valid_dns_label(label: &str, alpha_start: bool) -> bool {
    let b = label.as_bytes();
    if b.is_empty() || b.len() > 63 { return false; }
    let first_ok = if alpha_start { b[0].is_ascii_lowercase() && b.len() >= 2 } else { b[0].is_ascii_lowercase() || b[0].is_ascii_digit() };
    first_ok && (b[b.len() - 1].is_ascii_lowercase() || b[b.len() - 1].is_ascii_digit())
        && b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn is_internal_host(host: &str) -> bool { host == "localhost" || INTERNAL_SUFFIXES.iter().any(|s| host.ends_with(s)) }

pub(super) fn load_web_push_policy() -> WebPushPolicy {
    let mut allowed: Vec<String> = DEFAULT_PUSH_HOSTS.iter().map(|s| (*s).to_string()).collect();
    if let Some(raw) = env_trim("PRODUCTION_WEB_PUSH_EXTRA_ALLOWED_HOSTS") {
        for part in raw.split(|c: char| c.is_whitespace() || c == ',' || c == ';') {
            let cand = part.trim().to_ascii_lowercase();
            let cand = cand.strip_suffix('.').unwrap_or(&cand);
            if cand.is_empty() || cand == "*" { continue; }
            let suffix = cand.starts_with("*.") || cand.starts_with('.');
            let clean = cand.strip_prefix("*.").or_else(|| cand.strip_prefix('.')).unwrap_or(cand);
            if clean.parse::<IpAddr>().is_ok() || is_internal_host(clean) { continue; }
            let labels: Vec<&str> = clean.split('.').collect();
            if (suffix && labels.len() < 3) || labels.len() < 2 { continue; }
            let ok = labels[..labels.len() - 1].iter().all(|l| is_valid_dns_label(l, false)) && is_valid_dns_label(labels[labels.len() - 1], true);
            if !ok { continue; }
            let entry = if suffix { format!(".{clean}") } else { clean.to_string() };
            if !allowed.contains(&entry) { allowed.push(entry); }
        }
    }
    WebPushPolicy {
        allowed_hosts: allowed,
        max_per_project: env_bounded_u64("PRODUCTION_WEB_PUSH_MAX_SUBSCRIPTIONS_PER_PROJECT", 200, 1, 1_000) as usize,
        max_per_user: env_bounded_u64("PRODUCTION_WEB_PUSH_MAX_SUBSCRIPTIONS_PER_USER", 10, 1, 100) as usize,
    }
}

pub(super) enum EndpointVerdict { Accepted(Url), HostNotAllowed, Rejected }

pub(super) fn classify_push_endpoint(raw: &str, allowed_hosts: &[String]) -> EndpointVerdict {
    if raw.is_empty() || raw.len() > 4_096 || raw.bytes().any(|b| b <= 0x20 || b == 0x7f || b == b'\\') {
        return EndpointVerdict::Rejected;
    }
    let Ok(url) = Url::parse(raw) else { return EndpointVerdict::Rejected; };
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() || url.port().is_some_and(|p| p != 443) {
        return EndpointVerdict::Rejected;
    }
    let Some(Host::Domain(dom)) = url.host() else { return EndpointVerdict::Rejected; };
    let host = dom.trim_end_matches('.').to_ascii_lowercase();
    if host.is_empty() || host.parse::<IpAddr>().is_ok() || !host.contains('.') || is_internal_host(&host) {
        return EndpointVerdict::Rejected;
    }
    if allowed_hosts.iter().any(|e| if e.starts_with('.') { host.ends_with(e) && host.len() > e.len() } else { host == *e }) {
        EndpointVerdict::Accepted(url)
    } else {
        EndpointVerdict::HostNotAllowed
    }
}

pub(crate) fn handle(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if segs.len() < 4 || segs[0] != "projects" || segs[2] != "integrations" { return Ok(None); }
    let project_id = require_identity(segs[1], "projectId")?;
    match (&req.method, &segs[3..]) {
        (HttpMethod::Post, ["push", "subscriptions"]) => handle_push_subscribe(state, ledger, req, ctx, &project_id).map(Some),
        (HttpMethod::Delete, ["push", "subscriptions"]) => handle_push_unsubscribe(state, ledger, req, ctx, &project_id).map(Some),
        (HttpMethod::Post, ["notifications"]) => handle_send_notification(state, ledger, req, ctx, &project_id).map(Some),
        (HttpMethod::Post, ["documenso", "envelopes"]) => handle_documenso_envelope(state, ledger, req, ctx, &project_id).map(Some),
        (HttpMethod::Post, ["toss", "confirm"]) => handle_toss_confirm(state, ledger, req, ctx, &project_id).map(Some),
        _ => Ok(None),
    }
}

// --- Route 15 & 16: Web Push 구독 · 해제 ---

fn handle_push_subscribe(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, _) = auth_project(state, ledger, ctx, project_id, "view")?;
    let map = parse_json_object(req)?;
    if map.keys().any(|k| !matches!(k.as_str(), "endpoint" | "expirationTime" | "keys")) {
        return Err(ApiError::bad_request("허용되지 않은 필드가 포함되어 있어요."));
    }
    let endpoint = map.get("endpoint").and_then(Value::as_str)
        .ok_or_else(|| ApiError::bad_request("Push endpoint must be a public HTTPS URL on an allowed push service host"))?;
    let policy = load_web_push_policy();
    if !matches!(classify_push_endpoint(endpoint, &policy.allowed_hosts), EndpointVerdict::Accepted(_)) {
        return Err(ApiError::bad_request("Push endpoint must be a public HTTPS URL on an allowed push service host"));
    }
    let expiration_time = match map.get("expirationTime") {
        None | Some(Value::Null) => None,
        Some(v) => Some(v.as_i64().filter(|n| *n >= 0).ok_or_else(|| ApiError::bad_request("expirationTime은 0 이상의 정수여야 해요."))?),
    };
    let keys = map.get("keys").and_then(Value::as_object).ok_or_else(|| ApiError::bad_request("웹 푸시 암호화 키(keys)가 필요해요."))?;
    if keys.keys().any(|k| !matches!(k.as_str(), "p256dh" | "auth")) { return Err(ApiError::bad_request("허용되지 않은 키 필드가 포함되어 있어요.")); }
    let p256dh = keys.get("p256dh").and_then(Value::as_str).filter(|s| (32..=512).contains(&s.len())).ok_or_else(|| ApiError::bad_request("p256dh 키 형식이 올바르지 않아요."))?.to_string();
    let auth = keys.get("auth").and_then(Value::as_str).filter(|s| (8..=256).contains(&s.len())).ok_or_else(|| ApiError::bad_request("auth 키 형식이 올바르지 않아요."))?.to_string();
    let (endpoint_hash, now) = (sha256_prefixed(endpoint.as_bytes()), now_ms());
    let (sub_key, now_iso) = (format!("{project_id}:{endpoint_hash}"), format_iso8601_utc(now));

    run_ledger(state, ledger, false, |g| {
        let already = g.push_subscriptions.get(&sub_key).is_some_and(|r| r.user_id == actor.id);
        let project_count = g.push_subscriptions.values().filter(|r| r.project_id == project_id).count();
        let user_count = g.push_subscriptions.values().filter(|r| r.project_id == project_id && r.user_id == actor.id).count();
        if !already {
            if user_count >= policy.max_per_user {
                let oldest = g.push_subscriptions.iter().filter(|(_, r)| r.project_id == project_id && r.user_id == actor.id)
                    .min_by(|(_, a), (_, b)| a.created_at_ms.cmp(&b.created_at_ms).then_with(|| a.endpoint_hash.cmp(&b.endpoint_hash)))
                    .map(|(k, _)| k.clone());
                if let Some(k) = oldest { g.push_subscriptions.remove(&k); }
            } else if project_count >= policy.max_per_project {
                return Err(ApiError::conflict("production_push_subscription_limit",
                    &format!("이 프로젝트에 등록할 수 있는 알림 기기가 가득 찼어요(최대 {}대). 쓰지 않는 기기의 알림이 정리된 뒤 다시 시도해 주세요.", policy.max_per_project),
                    Some(json!({ "scope": "project", "limit": policy.max_per_project }))));
            }
        }
        g.push_subscriptions.insert(sub_key, WebPushSubscriptionRecord {
            endpoint_hash: endpoint_hash.clone(), project_id: project_id.into(), user_id: actor.id.clone(),
            endpoint: endpoint.into(), expiration_time, p256dh, auth, created_at: now_iso, created_at_ms: now,
        });
        Ok(Value::Null)
    })?;
    Ok(no_store_json(201, &json!({ "subscribed": true, "endpointHash": endpoint_hash })))
}

fn handle_push_unsubscribe(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, _) = auth_project(state, ledger, ctx, project_id, "view")?;
    let map = parse_json_object(req)?;
    if map.keys().any(|k| k != "endpoint") { return Err(ApiError::bad_request("허용되지 않은 필드가 포함되어 있어요.")); }
    let endpoint = map.get("endpoint").and_then(Value::as_str).filter(|s| s.len() <= 4_096 && Url::parse(s).is_ok_and(|u| u.scheme() == "https"))
        .ok_or_else(|| ApiError::bad_request("Push endpoint must use HTTPS"))?;
    let endpoint_hash = sha256_prefixed(endpoint.as_bytes());
    run_ledger(state, ledger, false, |g| {
        g.push_subscriptions.retain(|_, r| !(r.project_id == project_id && r.user_id == actor.id && r.endpoint_hash == endpoint_hash));
        Ok(Value::Null)
    })?;
    Ok(no_store_json(200, &json!({ "unsubscribed": true })))
}

// --- Route 17: 알림 발송 (web-push / generic-webhook / discord / ntfy) ---

pub(super) fn safe_notification_url(raw: Option<&str>, public_origin: Option<&str>) -> Result<Option<String>, ApiError> {
    let Some(val) = raw else { return Ok(None); };
    if val.len() > 2_048 || val.bytes().any(|b| b <= 0x1f || b == 0x7f) || val.contains('\\') {
        return Err(ApiError::bad_request("알림 URL이 올바르지 않아요."));
    }
    if (val == "/production" || val.starts_with("/production/")) && !val.starts_with("//") {
        let normalized = Url::parse(&format!("https://toonstudio.invalid{val}"))
            .map_err(|_| ApiError::bad_request("알림 URL이 올바르지 않아요."))?;
        if normalized.path() == "/production" || normalized.path().starts_with("/production/") {
            return Ok(Some(val.to_string()));
        }
        return Err(ApiError::bad_request("알림 URL은 제작 화면 내부 경로여야 해요."));
    }
    let origin = public_origin.ok_or_else(|| ApiError::bad_request("알림 URL은 제작 화면 내부 경로여야 해요."))?;
    let parsed = Url::parse(val).map_err(|_| ApiError::bad_request("알림 URL이 올바르지 않아요."))?;
    let path_ok = parsed.path() == "/production" || parsed.path().starts_with("/production/");
    if parsed.origin().ascii_serialization() != origin || !path_ok {
        return Err(ApiError::bad_request("알림 URL은 제작 화면 내부 경로여야 해요."));
    }
    Ok(Some(parsed.to_string()))
}

pub(super) fn ntfy_title_header(title: &str) -> String {
    if title.bytes().all(|b| (0x20..=0x7e).contains(&b)) { return title.to_string(); }
    let (mut words, mut cur) = (Vec::new(), String::new());
    for ch in title.chars() {
        if cur.len() + ch.len_utf8() > 45 { words.push(format!("=?UTF-8?B?{}?=", base64_encode(cur.as_bytes()))); cur.clear(); }
        cur.push(ch);
    }
    if !cur.is_empty() { words.push(format!("=?UTF-8?B?{}?=", base64_encode(cur.as_bytes()))); }
    words.join(" ")
}

#[allow(clippy::too_many_arguments)]
fn send_web_push_batch(
    state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, cfg: &IntegrationConfig,
    policy: &WebPushPolicy, project_id: &str, title: &str, body: &str, url: Option<&str>,
) -> Result<(usize, usize, Value), ExternalCallError> {
    let (Some(subject), Some(pub_b64), Some(priv_b64)) = (&cfg.vapid_subject, &cfg.vapid_public_key, &cfg.vapid_private_key) else {
        return Err(ExternalCallError::deterministic("web_push_not_configured"));
    };
    let vapid_pub: [u8; 65] = decode_b64_flex(pub_b64).and_then(|b| b.try_into().ok()).ok_or_else(|| ExternalCallError::deterministic("web_push_not_configured"))?;
    let vapid_priv: [u8; 32] = decode_b64_flex(priv_b64).and_then(|b| b.try_into().ok()).ok_or_else(|| ExternalCallError::deterministic("web_push_not_configured"))?;
    let vapid_pub_url = base64url_encode(&vapid_pub);
    let mut subs = Vec::new();
    let _ = run_ledger(state, ledger, true, |g| { subs = g.push_subscriptions.values().filter(|r| r.project_id == project_id).cloned().collect(); Ok(Value::Null) });
    subs.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
    let omitted = subs.len().saturating_sub(policy.max_per_project);
    subs.truncate(policy.max_per_project);

    let push_payload = json!({ "title": title, "body": body, "url": url.unwrap_or("/production"), "tag": "toonstudio-production" }).to_string();
    let exp = (now_ms() / 1_000).saturating_add(12 * 3_600);
    let (mut sent, mut skipped_host, mut removed) = (0_usize, 0_usize, Vec::new());
    for sub in &subs {
        let target = match classify_push_endpoint(&sub.endpoint, &policy.allowed_hosts) {
            EndpointVerdict::Rejected => { removed.push(sub.endpoint_hash.clone()); continue; }
            EndpointVerdict::HostNotAllowed => { skipped_host += 1; continue; }
            EndpointVerdict::Accepted(u) => u,
        };
        let (Some(p256dh), Some(auth)) = (decode_b64_flex(&sub.p256dh), decode_b64_flex(&sub.auth)) else { removed.push(sub.endpoint_hash.clone()); continue; };
        let Ok(enc) = encrypt_web_push_aes128gcm(&p256dh, &auth, push_payload.as_bytes()) else { continue; };
        let Ok(jwt) = vapid_es256_jwt(&vapid_priv, &vapid_pub, &target.origin().ascii_serialization(), subject, exp) else { continue; };
        if let Ok(res) = state.outbound.execute(&OutboundRequest {
            method: "POST".into(), url: target.to_string(),
            headers: vec![
                ("Content-Type".into(), "application/octet-stream".into()), ("Content-Encoding".into(), "aes128gcm".into()),
                ("TTL".into(), "86400".into()), ("Urgency".into(), "normal".into()),
                ("Authorization".into(), format!("vapid t={jwt}, k={vapid_pub_url}")),
            ],
            body: Some(Bytes::from(enc)), timeout_ms: WEB_PUSH_TIMEOUT_MS, max_response_bytes: 65_536,
        }) {
            if (200..300).contains(&res.status) { sent += 1; } else if res.status == 404 || res.status == 410 { removed.push(sub.endpoint_hash.clone()); }
        }
    }
    if !removed.is_empty() {
        let _ = run_ledger(state, ledger, false, |g| { g.push_subscriptions.retain(|_, r| !removed.contains(&r.endpoint_hash)); Ok(Value::Null) });
    }
    if !subs.is_empty() && sent == 0 { return Err(ExternalCallError::deterministic("web_push_all_deliveries_failed")); }
    Ok((sent, removed.len(), json!({ "attempted": subs.len(), "sent": sent, "expired": removed.len(), "skippedHostNotAllowed": skipped_host, "truncated": omitted > 0, "omitted": omitted })))
}

fn handle_send_notification(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, agg) = auth_project(state, ledger, ctx, project_id, "edit")?;
    let map = parse_json_object(req)?;
    if map.keys().any(|k| !matches!(k.as_str(), "mutationId" | "channel" | "title" | "body" | "url")) {
        return Err(ApiError::bad_request("허용되지 않은 필드가 포함되어 있어요."));
    }
    let mutation_id = require_uuid(map.get("mutationId"), "mutationId")?;
    let channel = map.get("channel").and_then(Value::as_str).filter(|c| matches!(*c, "web-push" | "generic-webhook" | "discord" | "ntfy"))
        .ok_or_else(|| ApiError::bad_request("지원하지 않는 알림 채널이에요."))?;
    let title = map.get("title").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 120)
        .ok_or_else(|| ApiError::bad_request("알림 제목은 1~120자여야 해요."))?.to_string();
    let body = map.get("body").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 2_000)
        .ok_or_else(|| ApiError::bad_request("알림 본문은 1~2,000자여야 해요."))?.to_string();
    let cfg = load_integration_config(state);
    let raw_url = match map.get("url") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => Some(s.as_str()),
        _ => return Err(ApiError::bad_request("알림 URL이 올바르지 않아요.")),
    };
    let safe_url = safe_notification_url(raw_url, cfg.public_origin.as_deref())?;
    match channel {
        "web-push" => {
            let ok = cfg.vapid_subject.is_some()
                && cfg.vapid_public_key.as_deref().and_then(decode_b64_flex).is_some_and(|b| b.len() == 65)
                && cfg.vapid_private_key.as_deref().and_then(decode_b64_flex).is_some_and(|b| b.len() == 32);
            if !ok { return Err(ApiError::bad_request("web_push_not_configured")); }
        }
        "generic-webhook" if cfg.generic_webhook_url.is_none() || cfg.generic_webhook_secret.is_none() => {
            return Err(ApiError::bad_request("generic_webhook_not_configured"));
        }
        "discord" if cfg.discord_webhook_url.is_none() => {
            return Err(ApiError::bad_request("discord_webhook_not_configured"));
        }
        "ntfy" if cfg.ntfy_base_url.is_none() || cfg.ntfy_topic.is_none() => {
            return Err(ApiError::bad_request("ntfy_not_configured"));
        }
        _ => {}
    }
    let req_val = json!({ "mutationId": mutation_id, "channel": channel, "title": title, "body": body, "url": safe_url });
    let project_title = agg.get("title").and_then(Value::as_str).unwrap_or("").to_string();
    let policy = load_web_push_policy();

    let res = run_fenced(state, ledger, project_id, &actor.id, &mutation_id, &req_val, Some(("send-notification", cfg.daily_limits.notifications)), || {
        if let Err(err) = load_project_with_access(state, ledger, &actor.id, project_id, "edit") {
            return Err(ExternalCallError { uncertain: false, code: "forbidden".into(), external_id: None, http_status: Some(err.status), preflight_err: Some(err) });
        }
        let (sent, removed_cnt, pr) = match channel {
            "web-push" => send_web_push_batch(state, ledger, &cfg, &policy, project_id, &title, &body, safe_url.as_deref())?,
            "generic-webhook" => {
                let (Some(wh_url), Some(secret)) = (&cfg.generic_webhook_url, &cfg.generic_webhook_secret) else {
                    return Err(ExternalCallError::deterministic("generic_webhook_not_configured"));
                };
                let serialized = canonical_json_string(&json!({
                    "version": 1, "type": "production.notification", "projectId": project_id,
                    "projectTitle": project_title, "title": title, "body": body, "url": safe_url, "emittedAt": format_iso8601_utc(now_ms()),
                }));
                let delivery_id = sha256_prefixed(canonical_json_string(&json!([project_id, mutation_id])).as_bytes());
                let ts = (now_ms() / 1_000).to_string();
                let sig = format!("sha256={}", hex_encode(&hmac_sha256(secret.as_bytes(), serialized.as_bytes())));
                let dsig = format!("sha256={}", hex_encode(&hmac_sha256(secret.as_bytes(), format!("{ts}\n{delivery_id}\n{serialized}").as_bytes())));
                let pr = external_fetch_json(state, "POST", wh_url, vec![
                    ("Content-Type".into(), "application/json".into()), ("X-ToonStudio-Signature".into(), sig),
                    ("X-ToonStudio-Delivery-Id".into(), delivery_id), ("X-ToonStudio-Delivery-Timestamp".into(), ts),
                    ("X-ToonStudio-Delivery-Signature".into(), dsig),
                ], Some(Bytes::from(serialized)), cfg.timeout_ms)?;
                (1, 0, pr)
            }
            "discord" => {
                let Some(d_url) = &cfg.discord_webhook_url else { return Err(ExternalCallError::deterministic("discord_webhook_not_configured")); };
                let content: String = format!("**{title}**\n{body}").chars().take(2_000).collect();
                let embeds = safe_url.as_ref().map_or_else(|| json!([]), |u| json!([{ "title": "ToonStudio에서 열기", "url": u }]));
                let pr = external_fetch_json(state, "POST", d_url, vec![("Content-Type".into(), "application/json".into())],
                    Some(Bytes::from(json!({ "content": content, "allowed_mentions": { "parse": [] }, "embeds": embeds }).to_string())), cfg.timeout_ms)?;
                (1, 0, pr)
            }
            _ => {
                let (Some(base), Some(topic)) = (&cfg.ntfy_base_url, &cfg.ntfy_topic) else { return Err(ExternalCallError::deterministic("ntfy_not_configured")); };
                let mut hdrs = vec![("Title".into(), ntfy_title_header(&title)), ("Priority".into(), "default".into()), ("Tags".into(), "art,calendar".into())];
                if let Some(ref u) = safe_url { hdrs.push(("Click".into(), u.clone())); }
                if let Some(ref tok) = cfg.ntfy_token { hdrs.push(("Authorization".into(), format!("Bearer {tok}"))); }
                let pr = external_fetch_json(state, "POST", &format!("{base}/{}", percent_encode_component(topic)), hdrs, Some(Bytes::from(body.clone())), cfg.timeout_ms)?;
                (1, 0, pr)
            }
        };
        Ok((json!({ "channel": channel, "sent": sent, "removedExpired": removed_cnt, "cleanupPending": 0, "providerResponse": pr }), None))
    })?;
    Ok(no_store_json(201, &res))
}

// --- Route 18: Documenso 전자서명 봉투 (multipart PDF + metadata) ---

pub(super) struct ParsedMultipartPdf { pub metadata_raw: String, pub file_bytes: Bytes, pub file_mime: String, pub file_name: String }

fn extract_quoted_param(header_value: &str, param_name: &str) -> Option<String> {
    for seg in header_value.split(';').skip(1) {
        if let Some((pk, pv)) = seg.trim().split_once('=') {
            if pk.trim().eq_ignore_ascii_case(param_name) {
                let trimmed = pv.trim();
                let unquoted = trimmed.strip_prefix('"').and_then(|s| s.strip_suffix('"')).unwrap_or(trimmed);
                return Some(unquoted.to_string());
            }
        }
    }
    None
}

pub(super) fn parse_documenso_multipart(req: &HttpRequest) -> Result<ParsedMultipartPdf, ApiError> {
    let ct = req.single_header("content-type").unwrap_or("");
    if !ct.to_ascii_lowercase().starts_with("multipart/form-data") { return Err(ApiError::bad_request("multipart/form-data 요청이 필요해요.")); }
    let boundary = ct.split(';').find_map(|p| {
        let t = p.trim();
        t.strip_prefix("boundary=").or_else(|| t.strip_prefix("BOUNDARY=")).map(|b| b.trim_matches('"'))
    }).filter(|b| !b.is_empty()).ok_or_else(|| ApiError::bad_request("multipart boundary가 없어요."))?;

    let (delim, hdr_end_finder, body) = (format!("--{boundary}"), memmem::Finder::new(b"\r\n\r\n"), &req.body);
    let finder = memmem::Finder::new(delim.as_bytes());
    let (mut cursor, mut part_count, mut meta_raw, mut file_part) = (0_usize, 0_usize, None::<String>, None::<(Bytes, String, String)>);
    while let Some(rel) = finder.find(&body[cursor..]) {
        let after = cursor + rel + delim.len();
        if body.get(after..after + 2) == Some(b"--") { break; }
        part_count += 1;
        if part_count > 3 { return Err(ApiError::bad_request("허용된 multipart 파트 수를 초과했어요.")); }
        let hdr_start = if body.get(after..after + 2) == Some(b"\r\n") { after + 2 } else { after };
        let hdr_rel = hdr_end_finder.find(&body[hdr_start..]).ok_or_else(|| ApiError::bad_request("잘못된 multipart 헤더예요."))?;
        let hdr_str = std::str::from_utf8(&body[hdr_start..hdr_start + hdr_rel]).map_err(|_| ApiError::bad_request("잘못된 multipart 헤더예요."))?;
        let data_start = hdr_start + hdr_rel + 4;
        let next_rel = finder.find(&body[data_start..]).ok_or_else(|| ApiError::bad_request("닫히지 않은 multipart 본문이에요."))?;
        let mut data_end = data_start + next_rel;
        if data_end >= data_start + 2 && &body[data_end - 2..data_end] == b"\r\n" { data_end -= 2; }
        cursor = data_start + next_rel;

        let (mut field_name, mut file_name, mut content_type) = (None, "production-agreement.pdf".to_string(), String::new());
        for line in hdr_str.split("\r\n") {
            let Some((hk, hv)) = line.split_once(':') else { continue; };
            if hk.trim().eq_ignore_ascii_case("content-disposition") {
                field_name = extract_quoted_param(hv, "name");
                if let Some(fnm) = extract_quoted_param(hv, "filename").filter(|s| !s.is_empty()) { file_name = fnm; }
            } else if hk.trim().eq_ignore_ascii_case("content-type") {
                content_type = hv.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
            }
        }
        let name = field_name.filter(|n| !n.is_empty() && n.len() <= 64).ok_or_else(|| ApiError::bad_request("multipart 필드 이름이 올바르지 않아요."))?;
        let slice = body.slice(data_start..data_end);
        match name.as_str() {
            "metadata" => {
                if meta_raw.is_some() || slice.len() > DOCUMENSO_META_MAX_BYTES { return Err(ApiError::bad_request("서명 요청 metadata가 필요해요.")); }
                let text = std::str::from_utf8(&slice).map_err(|_| ApiError::bad_request("서명 요청 metadata가 올바르지 않아요."))?;
                if text.chars().count() > DOCUMENSO_META_MAX_BYTES { return Err(ApiError::bad_request("서명 요청 metadata가 필요해요.")); }
                meta_raw = Some(text.to_string());
            }
            "file" => {
                if file_part.is_some() || slice.len() > DOCUMENSO_PDF_MAX_BYTES { return Err(ApiError::bad_request("invalid_pdf_upload")); }
                file_part = Some((slice, content_type, file_name));
            }
            _ => return Err(ApiError::bad_request("허용되지 않은 multipart 필드예요.")),
        }
    }
    let metadata_raw = meta_raw.ok_or_else(|| ApiError::bad_request("서명 요청 metadata가 필요해요."))?;
    let (file_bytes, file_mime, file_name) = file_part.ok_or_else(|| ApiError::bad_request("서명할 PDF 파일이 필요해요."))?;
    Ok(ParsedMultipartPdf { metadata_raw, file_bytes, file_mime, file_name })
}

pub(super) fn validate_documenso_metadata(raw: &str) -> Result<(String, String, bool, Vec<Value>), ApiError> {
    let bad = || ApiError::bad_request("서명 요청 metadata가 올바르지 않아요.");
    let val: Value = serde_json::from_str(raw).map_err(|_| bad())?;
    let map = val.as_object().ok_or_else(bad)?;
    if map.keys().any(|k| !matches!(k.as_str(), "mutationId" | "title" | "distribute" | "recipients")) { return Err(bad()); }
    let mutation_id = require_uuid(map.get("mutationId"), "mutationId")?;
    let title = map.get("title").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 200).ok_or_else(bad)?.to_string();
    let distribute = match map.get("distribute") { None => false, Some(Value::Bool(b)) => *b, _ => return Err(bad()) };
    let recs = map.get("recipients").and_then(Value::as_array).filter(|a| !a.is_empty() && a.len() <= 20).ok_or_else(bad)?;
    let mut normalized = Vec::with_capacity(recs.len());
    for rec in recs {
        let rm = rec.as_object().ok_or_else(bad)?;
        if rm.keys().any(|k| !matches!(k.as_str(), "email" | "name" | "role" | "fields")) { return Err(bad()); }
        let email = rm.get("email").and_then(Value::as_str).filter(|s| is_valid_email(s)).ok_or_else(bad)?;
        let name = rm.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 120).ok_or_else(bad)?;
        let role = rm.get("role").and_then(Value::as_str).filter(|r| matches!(*r, "SIGNER" | "APPROVER" | "CC" | "VIEWER")).ok_or_else(bad)?;
        let mut fields_out = Vec::new();
        if let Some(fv) = rm.get("fields") {
            let fa = fv.as_array().filter(|a| a.len() <= 30).ok_or_else(bad)?;
            for f in fa {
                let fm = f.as_object().ok_or_else(bad)?;
                let ft = fm.get("type").and_then(Value::as_str).filter(|t| matches!(*t, "SIGNATURE" | "NAME" | "DATE" | "INITIALS")).ok_or_else(bad)?;
                let pg = fm.get("page").and_then(Value::as_i64).filter(|p| (1..=10_000).contains(p)).ok_or_else(bad)?;
                let px = fm.get("positionX").and_then(Value::as_f64).filter(|v| (0.0..=100.0).contains(v)).ok_or_else(bad)?;
                let py = fm.get("positionY").and_then(Value::as_f64).filter(|v| (0.0..=100.0).contains(v)).ok_or_else(bad)?;
                let w = fm.get("width").and_then(Value::as_f64).filter(|v| *v > 0.0 && *v <= 100.0).ok_or_else(bad)?;
                let h = fm.get("height").and_then(Value::as_f64).filter(|v| *v > 0.0 && *v <= 100.0).ok_or_else(bad)?;
                fields_out.push(json!({ "type": ft, "page": pg, "positionX": px, "positionY": py, "width": w, "height": h }));
            }
        }
        normalized.push(json!({ "email": email, "name": name, "role": role, "fields": fields_out }));
    }
    Ok((mutation_id, title, distribute, normalized))
}

fn handle_documenso_envelope(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, _) = auth_project(state, ledger, ctx, project_id, "manage")?;
    let parsed = parse_documenso_multipart(req)?;
    let (mutation_id, title, distribute, recipients) = validate_documenso_metadata(&parsed.metadata_raw)?;
    if parsed.file_mime != "application/pdf"
        || parsed.file_bytes.len() < 5
        || parsed.file_bytes.len() > DOCUMENSO_PDF_MAX_BYTES
        || &parsed.file_bytes[..5] != b"%PDF-"
    {
        return Err(ApiError::bad_request("invalid_pdf_upload"));
    }
    let cfg = load_integration_config(state);
    let (Some(base), Some(token)) = (
        cfg.documenso_base_url.as_deref().filter(|_| cfg.documenso_configured),
        cfg.documenso_api_token.as_deref(),
    ) else {
        return Err(ApiError::bad_request("documenso_not_configured"));
    };
    let req_val = json!({
        "metadata": { "mutationId": mutation_id, "title": title, "distribute": distribute, "recipients": recipients },
        "file": { "name": parsed.file_name, "size": parsed.file_bytes.len(), "digest": sha256_prefixed(&parsed.file_bytes) },
    });
    let res = run_fenced(state, ledger, project_id, &actor.id, &mutation_id, &req_val, Some(("create-envelope", cfg.daily_limits.documenso_envelopes)), || {
        let default_fields = json!([
            { "identifier": 0, "type": "NAME", "page": 1, "positionX": 10, "positionY": 74, "width": 30, "height": 3 },
            { "identifier": 0, "type": "SIGNATURE", "page": 1, "positionX": 10, "positionY": 80, "width": 30, "height": 5 },
            { "identifier": 0, "type": "DATE", "page": 1, "positionX": 50, "positionY": 80, "width": 20, "height": 3 },
        ]);
        let doc_recs: Vec<Value> = recipients.iter().map(|r| {
            let fs = r["fields"].as_array().filter(|a| !a.is_empty()).map_or_else(|| default_fields.clone(), |a| {
                Value::Array(a.iter().map(|f| { let mut o = f.as_object().cloned().unwrap_or_default(); o.insert("identifier".into(), json!(0)); Value::Object(o) }).collect())
            });
            json!({ "email": r["email"], "name": r["name"], "role": r["role"], "fields": fs })
        }).collect();
        let payload_json = json!({ "type": "DOCUMENT", "title": title, "recipients": doc_recs }).to_string();
        let boundary = format!("toonstudio_doc_{}", &sha256_hex(mutation_id.as_bytes())[..20]);
        let safe_fn: String = parsed.file_name.chars().filter(|c| !matches!(*c, '\r' | '\n' | '"')).collect();
        let safe_fn = if safe_fn.is_empty() { "production-agreement.pdf".into() } else { safe_fn };
        let mut body = Vec::with_capacity(payload_json.len() + parsed.file_bytes.len() + 512);
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"payload\"\r\n\r\n{payload_json}\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"{safe_fn}\"\r\nContent-Type: application/pdf\r\n\r\n").as_bytes());
        body.extend_from_slice(&parsed.file_bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let env = external_fetch_json(state, "POST", &format!("{base}/envelope/create"),
            vec![("Authorization".into(), token.into()), ("Content-Type".into(), format!("multipart/form-data; boundary={boundary}"))],
            Some(Bytes::from(body)), cfg.timeout_ms)?;
        let env_id = env.get("id").and_then(Value::as_str).filter(|s| !s.is_empty())
            .ok_or_else(|| ExternalCallError::deterministic("invalid_documenso_response"))?.to_string();
        if distribute {
            if let Err(err) = external_fetch_json(state, "POST", &format!("{base}/envelope/{}/distribute", percent_encode_component(&env_id)),
                vec![("Authorization".into(), token.into()), ("Content-Type".into(), "application/json".into())], None, cfg.timeout_ms)
            {
                return Err(ExternalCallError::uncertain(err.code, Some(env_id)));
            }
        }
        let status = env.get("status").and_then(Value::as_str).unwrap_or(if distribute { "PENDING" } else { "DRAFT" });
        Ok((json!({ "envelopeId": env_id, "status": status, "distributed": distribute, "selfHosted": cfg.documenso_self_hosted }), Some(env_id)))
    })?;
    Ok(no_store_json(201, &res))
}

// --- Route 19: Toss 결제 승인 및 프로젝트 verified-paid 상업 지급 기록 커밋 ---

pub(super) fn find_active_verifier_assignment(agg: &Value, actor_id: &str) -> Result<(String, String), ApiError> {
    let err = || ApiError::forbidden("활성 역할 배정이 있는 프로젝트 구성원만 결제를 검증할 수 있어요.");
    let party_id = agg.get("parties").and_then(Value::as_array)
        .and_then(|a| a.iter().find(|p| p["accountUserId"].as_str() == Some(actor_id)))
        .and_then(|p| p["id"].as_str()).ok_or_else(err)?;
    let asgn_id = agg.get("assignments").and_then(Value::as_array)
        .and_then(|a| a.iter().find(|e| e["partyId"].as_str() == Some(party_id) && e["status"].as_str() == Some("active")))
        .and_then(|e| e["id"].as_str()).ok_or_else(err)?;
    Ok((party_id.into(), asgn_id.into()))
}

fn handle_toss_confirm(state: &CoreState, ledger: &Mutex<ProductionCollaborationLedger>, req: &HttpRequest, ctx: &RequestContext, project_id: &str) -> Result<HttpResponse, ApiError> {
    let (actor, agg) = auth_project(state, ledger, ctx, project_id, "manage")?;
    // The native provider confirmation is not yet bound to an invoice-scoped
    // reservation or globally unique provider payment key. Never start a new
    // production provider charge until durable settlement is implemented.
    if state.config.is_production() {
        return Err(ApiError::new(503, json!({
            "statusCode": 503,
            "code": super::integrations_artifacts_oauth::NATIVE_TOSS_DISABLED_CODE,
            "message": "안전한 제작 결제 정산 전환을 준비 중이에요. 기존 지급 기록은 확인할 수 있어요."
        })));
    }
    let map = parse_json_object(req)?;
    if map.keys().any(|k| !matches!(k.as_str(), "mutationId" | "paymentKey" | "orderId" | "amount" | "invoiceId")) {
        return Err(ApiError::bad_request("허용되지 않은 필드가 포함되어 있어요."));
    }
    let mutation_id = require_uuid(map.get("mutationId"), "mutationId")?;
    let payment_key = map.get("paymentKey").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.len() <= 200).ok_or_else(|| ApiError::bad_request("paymentKey가 올바르지 않아요."))?.to_string();
    let order_id = map.get("orderId").and_then(Value::as_str).filter(|s| (6..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')).ok_or_else(|| ApiError::bad_request("orderId 형식이 올바르지 않아요."))?.to_string();
    let amount = map.get("amount").and_then(Value::as_i64).filter(|a| *a > 0 && *a <= 9_007_199_254_740_991).ok_or_else(|| ApiError::bad_request("amount는 양의 정수여야 해요."))?;
    let invoice_id = map.get("invoiceId").and_then(Value::as_str).map(str::trim).filter(|s| is_valid_identity(s)).ok_or_else(|| ApiError::bad_request("invoiceId 형식이 올바르지 않아요."))?.to_string();

    let inv = agg.get("invoices").and_then(Value::as_array).and_then(|a| a.iter().find(|i| i["id"].as_str() == Some(invoice_id.as_str())))
        .ok_or_else(|| ApiError::bad_request("청구서를 찾을 수 없어요."))?;
    let inv_cur = inv["currency"].as_str().unwrap_or("");
    if inv_cur != "KRW" || inv["amountMinor"].as_i64().unwrap_or(-1) != amount {
        return Err(ApiError::bad_request("결제 승인 금액과 청구서의 금액·통화가 일치하지 않아요."));
    }
    if !matches!(inv["status"].as_str().unwrap_or(""), "issued" | "verified" | "disputed") {
        return Err(ApiError::bad_request("현재 상태의 청구서는 결제할 수 없어요."));
    }
    find_active_verifier_assignment(&agg, &actor.id)?;
    let cfg = load_integration_config(state);
    let secret_key = cfg.toss_secret_key.as_deref()
        .ok_or_else(|| ApiError::bad_request("toss_payments_not_configured"))?;
    if !secret_key.starts_with("test_") && !cfg.toss_live_allowed {
        return Err(ApiError::bad_request("toss_live_payment_disabled"));
    }
    let req_val = json!({ "paymentKey": payment_key, "orderId": order_id, "amount": amount, "invoiceId": invoice_id, "testMode": cfg.toss_test_mode });

    let res = run_fenced(state, ledger, project_id, &actor.id, &mutation_id, &req_val, None, || {
        let pay = external_fetch_json(
            state, "POST", &format!("{}/v1/payments/confirm", cfg.toss_api_base_url),
            vec![("Authorization".into(), format!("Basic {}", base64_encode(format!("{secret_key}:").as_bytes()))), ("Content-Type".into(), "application/json".into())],
            Some(Bytes::from(json!({ "paymentKey": payment_key, "orderId": order_id, "amount": amount }).to_string())), cfg.timeout_ms,
        )?;
        let (st, pk, oid, total, cur) = (pay["status"].as_str().unwrap_or(""), pay["paymentKey"].as_str().unwrap_or(""), pay["orderId"].as_str().unwrap_or(""), pay["totalAmount"].as_i64().unwrap_or(-1), pay["currency"].as_str().unwrap_or(""));
        if st != "DONE" || pk != payment_key || oid != order_id || total != amount { return Err(ExternalCallError::deterministic("toss_payment_response_mismatch")); }
        if cur != inv_cur { return Err(ExternalCallError::deterministic("toss_payment_currency_mismatch")); }
        let approved_at = pay.get("approvedAt").and_then(Value::as_str).map(str::to_string);
        let receipt_url = pay.get("receipt").and_then(|r| r.get("url")).and_then(Value::as_str).map(str::to_string);
        let provider = if cfg.toss_test_mode { "toss-payments-test" } else { "toss-payments-live" };
        let payment_id = format!("payment:toss:{}", &sha256_hex(payment_key.as_bytes())[..24]);
        let now_iso = format_iso8601_utc(now_ms());

        let rev = run_ledger(state, ledger, false, |g| {
            let proj = g.projects.get_mut(project_id).ok_or_else(|| ApiError::not_found("제작 프로젝트를 찾을 수 없어요."))?;
            let (party_id, asgn_id) = find_active_verifier_assignment(proj, &actor.id)?;
            let inv_now = proj.get("invoices").and_then(Value::as_array).and_then(|a| a.iter().find(|i| i["id"].as_str() == Some(invoice_id.as_str()))).cloned().ok_or_else(|| ApiError::bad_request("청구서를 찾을 수 없어요."))?;
            let before_digest = stable_production_fingerprint(proj);
            let record = json!({
                "id": payment_id, "projectId": project_id, "agreementId": inv_now["agreementId"], "invoiceId": invoice_id,
                "payerPartyId": inv_now["recipientPartyId"], "payeePartyId": inv_now["issuerPartyId"],
                "amountMinor": total, "currency": cur, "status": "verified-paid", "provider": provider,
                "externalPaymentRef": payment_key, "evidenceRefs": receipt_url.as_ref().map_or_else(|| json!([]), |u| json!([u])),
                "verifiedByAssignmentId": asgn_id, "paidAt": approved_at.clone().unwrap_or_else(|| now_iso.clone()), "createdAt": now_iso,
            });
            if let Some(arr) = proj.as_object_mut().and_then(|o| o.entry("paymentRecords").or_insert_with(|| json!([])).as_array_mut()) {
                if let Some(slot) = arr.iter_mut().find(|r| r["id"].as_str() == Some(payment_id.as_str())) { *slot = record; } else { arr.push(record); }
            }
            let after_digest = stable_production_fingerprint(proj);
            let next_rev = proj["revision"].as_i64().unwrap_or(0) + 1;
            if let Some(obj) = proj.as_object_mut() {
                obj.insert("revision".into(), json!(next_rev));
                obj.insert("updatedAt".into(), json!(now_iso));
                if let Some(ev) = obj.entry("auditEvents").or_insert_with(|| json!([])).as_array_mut() {
                    ev.push(json!({ "id": random_uuid_v4(), "projectId": project_id, "aggregateRevision": next_rev, "actorPartyId": party_id,
                        "action": "upsert-commercial-record", "targetType": "payment", "targetId": payment_id,
                        "beforeDigest": before_digest, "afterDigest": after_digest, "reason": Value::Null, "occurredAt": now_iso }));
                }
            }
            Ok(json!(next_rev))
        }).map_err(|_| ExternalCallError::uncertain("toss_payment_record_commit_failed", Some(payment_key.clone())))?;

        Ok((json!({ "paymentKey": payment_key, "orderId": order_id, "status": st, "currency": cur, "totalAmount": total,
            "approvedAt": approved_at, "receiptUrl": receipt_url, "testMode": cfg.toss_test_mode, "aggregateRevision": rev }), Some(payment_key.clone())))
    })?;
    Ok(no_store_json(201, &res))
}
