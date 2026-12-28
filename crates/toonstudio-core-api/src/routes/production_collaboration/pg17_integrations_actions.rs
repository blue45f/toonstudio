#![forbid(unsafe_code)]
//! PG17 직접 연동: Web Push 구독/해제 · 알림 채널 · Documenso 전자서명 (4개 라우트 + Toss 위임).
//!
//! - 모든 외부 HTTP 발송(Push/Webhook/Discord/ntfy/Documenso)은 DB 트랜잭션 바깥에서 수행한다.

use bytes::Bytes;
use serde_json::{json, Value};
use url::Url;

use crate::crypto::{base64url_encode, format_iso8601_utc, hex_encode, hmac_sha256, sha256_hex};
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundRequest;
use crate::pg_rw::production_collaboration::integrations_store::push_subscriptions::{
    self as pg_push, PushSubscriptionLimits, PushSubscriptionRecord,
};
use crate::pg_rw::PgRwPool;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::integrations_artifacts_oauth::{
    external_fetch_json, load_integration_config, sha256_prefixed, ExternalCallError,
    IntegrationConfig,
};
use super::integrations_notify_sign_pay::{
    classify_push_endpoint, load_web_push_policy, ntfy_title_header, parse_documenso_multipart,
    safe_notification_url, validate_documenso_metadata, EndpointVerdict, WebPushPolicy,
    DOCUMENSO_PDF_MAX_BYTES, WEB_PUSH_TIMEOUT_MS,
};
use super::ledger::{canonical_json_string, now_ms};
use super::pg17::{
    map_pg_rw_err, parse_json_object_pg, private_no_store_err, private_no_store_json,
    require_id_pg, require_pg_pool, require_uuid_pg,
};
use super::pg17_integrations_artifacts::{auth_project_pg, run_fenced_pg};
use super::pg17_integrations_toss::handle_toss_confirm;
use super::web_push_crypto::{decode_b64_flex, encrypt_web_push_aes128gcm, vapid_es256_jwt};

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if segs.len() < 4
        || !segs[0].eq_ignore_ascii_case("projects")
        || !segs[2].eq_ignore_ascii_case("integrations")
    {
        return Ok(None);
    }
    match (&req.method, &segs[3..]) {
        (HttpMethod::Post, [a, b])
            if a.eq_ignore_ascii_case("push") && b.eq_ignore_ascii_case("subscriptions") =>
        {
            handle_push_subscribe(state, req, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Delete, [a, b])
            if a.eq_ignore_ascii_case("push") && b.eq_ignore_ascii_case("subscriptions") =>
        {
            handle_push_unsubscribe(state, req, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Post, [a]) if a.eq_ignore_ascii_case("notifications") => {
            handle_send_notification(state, req, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Post, [a, b])
            if a.eq_ignore_ascii_case("documenso") && b.eq_ignore_ascii_case("envelopes") =>
        {
            handle_documenso_envelope(state, req, ctx, segs[1]).map(Some)
        }
        (HttpMethod::Post, [a, b])
            if a.eq_ignore_ascii_case("toss") && b.eq_ignore_ascii_case("confirm") =>
        {
            handle_toss_confirm(state, req, ctx, segs[1]).map(Some)
        }
        _ => Ok(None),
    }
}

fn handle_push_subscribe(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, _) = auth_project_pg(pool, ctx, &project_id, "view")?;
    let map = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    if map
        .keys()
        .any(|k| !matches!(k.as_str(), "endpoint" | "expirationTime" | "keys"))
    {
        return Err(private_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let endpoint = map
        .get("endpoint")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request(
                "Push endpoint must be a public HTTPS URL on an allowed push service host",
            ))
        })?;
    let policy = load_web_push_policy();
    if !matches!(
        classify_push_endpoint(endpoint, &policy.allowed_hosts),
        EndpointVerdict::Accepted(_)
    ) {
        return Err(private_no_store_err(ApiError::bad_request(
            "Push endpoint must be a public HTTPS URL on an allowed push service host",
        )));
    }
    let expiration_time = match map.get("expirationTime") {
        None | Some(Value::Null) => None,
        Some(v) => Some(v.as_i64().filter(|n| *n >= 0).ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("expirationTime은 0 이상의 정수여야 해요."))
        })?),
    };
    let keys = map
        .get("keys")
        .and_then(Value::as_object)
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("웹 푸시 암호화 키(keys)가 필요해요."))
        })?;
    if keys.keys().any(|k| !matches!(k.as_str(), "p256dh" | "auth")) {
        return Err(private_no_store_err(ApiError::bad_request(
            "허용되지 않은 키 필드가 포함되어 있어요.",
        )));
    }
    let p256dh = keys
        .get("p256dh")
        .and_then(Value::as_str)
        .filter(|s| (32..=512).contains(&s.len()))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("p256dh 키 형식이 올바르지 않아요."))
        })?
        .to_string();
    let auth = keys
        .get("auth")
        .and_then(Value::as_str)
        .filter(|s| (8..=256).contains(&s.len()))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("auth 키 형식이 올바르지 않아요."))
        })?
        .to_string();
    let endpoint_hash = sha256_prefixed(endpoint.as_bytes());
    pg_push::upsert_push_subscription(
        pool,
        PushSubscriptionRecord {
            project_id,
            actor_user_id: actor_id,
            endpoint_hash: endpoint_hash.clone(),
            endpoint: endpoint.to_string(),
            p256dh,
            auth,
            expiration_time,
        },
        PushSubscriptionLimits {
            max_per_project: policy.max_per_project as i64,
            max_per_user: policy.max_per_user as i64,
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(
        201,
        &json!({ "subscribed": true, "endpointHash": endpoint_hash }),
    ))
}

fn handle_push_unsubscribe(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, _) = auth_project_pg(pool, ctx, &project_id, "view")?;
    let map = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    if map.keys().any(|k| k != "endpoint") {
        return Err(private_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let endpoint = map
        .get("endpoint")
        .and_then(Value::as_str)
        .filter(|s| s.len() <= 4_096 && Url::parse(s).is_ok_and(|u| u.scheme() == "https"))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("Push endpoint must use HTTPS"))
        })?;
    let endpoint_hash = sha256_prefixed(endpoint.as_bytes());
    let _ = pg_push::delete_push_subscription(pool, &project_id, &actor_id, &endpoint_hash)
        .map_err(map_pg_rw_err)?;
    Ok(private_no_store_json(200, &json!({ "unsubscribed": true })))
}

#[allow(clippy::too_many_arguments)]
fn send_web_push_batch_pg(
    state: &CoreState,
    pool: &PgRwPool,
    cfg: &IntegrationConfig,
    policy: &WebPushPolicy,
    project_id: &str,
    title: &str,
    body: &str,
    url: Option<&str>,
) -> Result<(usize, usize, Value), ExternalCallError> {
    let (Some(subject), Some(pub_b64), Some(priv_b64)) =
        (&cfg.vapid_subject, &cfg.vapid_public_key, &cfg.vapid_private_key)
    else {
        return Err(ExternalCallError::deterministic("web_push_not_configured"));
    };
    let vapid_pub: [u8; 65] = decode_b64_flex(pub_b64)
        .and_then(|b| b.try_into().ok())
        .ok_or_else(|| ExternalCallError::deterministic("web_push_not_configured"))?;
    let vapid_priv: [u8; 32] = decode_b64_flex(priv_b64)
        .and_then(|b| b.try_into().ok())
        .ok_or_else(|| ExternalCallError::deterministic("web_push_not_configured"))?;
    let vapid_pub_url = base64url_encode(&vapid_pub);
    let batch = pg_push::list_push_subscriptions(pool, project_id, policy.max_per_project as i64)
        .map_err(|_| ExternalCallError::uncertain("store_unavailable", None))?;
    let push_payload = json!({
        "title": title, "body": body,
        "url": url.unwrap_or("/production"), "tag": "toonstudio-production",
    })
    .to_string();
    let exp = (now_ms() / 1_000).saturating_add(12 * 3_600);
    let (mut sent, mut skipped_host, mut removed) = (0_usize, 0_usize, Vec::new());
    for sub in &batch.subscriptions {
        let target = match classify_push_endpoint(&sub.endpoint, &policy.allowed_hosts) {
            EndpointVerdict::Rejected => {
                removed.push(sub.endpoint_hash.clone());
                continue;
            }
            EndpointVerdict::HostNotAllowed => {
                skipped_host += 1;
                continue;
            }
            EndpointVerdict::Accepted(u) => u,
        };
        let (Some(p256dh), Some(auth)) = (decode_b64_flex(&sub.p256dh), decode_b64_flex(&sub.auth))
        else {
            removed.push(sub.endpoint_hash.clone());
            continue;
        };
        let Ok(enc) = encrypt_web_push_aes128gcm(&p256dh, &auth, push_payload.as_bytes()) else {
            continue;
        };
        let Ok(jwt) = vapid_es256_jwt(
            &vapid_priv,
            &vapid_pub,
            &target.origin().ascii_serialization(),
            subject,
            exp,
        ) else {
            continue;
        };
        if let Ok(res) = state.outbound.execute(&OutboundRequest {
            method: "POST".into(),
            url: target.to_string(),
            headers: vec![
                ("Content-Type".into(), "application/octet-stream".into()),
                ("Content-Encoding".into(), "aes128gcm".into()),
                ("TTL".into(), "86400".into()),
                ("Urgency".into(), "normal".into()),
                ("Authorization".into(), format!("vapid t={jwt}, k={vapid_pub_url}")),
            ],
            body: Some(Bytes::from(enc)),
            timeout_ms: WEB_PUSH_TIMEOUT_MS,
            max_response_bytes: 65_536,
        }) {
            if (200..300).contains(&res.status) {
                sent += 1;
            } else if res.status == 404 || res.status == 410 {
                removed.push(sub.endpoint_hash.clone());
            }
        }
    }
    let mut cleanup_pending = 0_usize;
    for hash in &removed {
        if pg_push::delete_push_subscription_by_hash(pool, hash).is_err() {
            cleanup_pending += 1;
        }
    }
    if !batch.subscriptions.is_empty() && sent == 0 {
        return Err(ExternalCallError::deterministic("web_push_all_deliveries_failed"));
    }
    Ok((
        sent,
        removed.len().saturating_sub(cleanup_pending),
        json!({
            "attempted": batch.subscriptions.len(),
            "sent": sent,
            "expired": removed.len(),
            "skippedHostNotAllowed": skipped_host,
            "cleanupPending": cleanup_pending,
            "truncated": batch.omitted > 0,
            "omitted": batch.omitted,
        }),
    ))
}

fn handle_send_notification(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, agg) = auth_project_pg(pool, ctx, &project_id, "edit")?;
    let map = parse_json_object_pg(req, "요청 본문은 JSON 객체여야 해요.")?;
    if map
        .keys()
        .any(|k| !matches!(k.as_str(), "mutationId" | "channel" | "title" | "body" | "url"))
    {
        return Err(private_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let mutation_id = require_uuid_pg(map.get("mutationId"), "mutationId")?;
    let channel = map
        .get("channel")
        .and_then(Value::as_str)
        .filter(|c| matches!(*c, "web-push" | "generic-webhook" | "discord" | "ntfy"))
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("지원하지 않는 알림 채널이에요."))
        })?;
    let title = map
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 120)
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("알림 제목은 1~120자여야 해요."))
        })?
        .to_string();
    let body = map
        .get("body")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 2_000)
        .ok_or_else(|| {
            private_no_store_err(ApiError::bad_request("알림 본문은 1~2,000자여야 해요."))
        })?
        .to_string();
    let cfg = load_integration_config(state);
    let raw_url = match map.get("url") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => Some(s.as_str()),
        _ => {
            return Err(private_no_store_err(ApiError::bad_request(
                "알림 URL이 올바르지 않아요.",
            )))
        }
    };
    let safe_url = safe_notification_url(raw_url, cfg.public_origin.as_deref())
        .map_err(private_no_store_err)?;
    match channel {
        "web-push" => {
            let ok = cfg.vapid_subject.is_some()
                && cfg.vapid_public_key.as_deref().and_then(decode_b64_flex).is_some_and(|b| b.len() == 65)
                && cfg.vapid_private_key.as_deref().and_then(decode_b64_flex).is_some_and(|b| b.len() == 32);
            if !ok {
                return Err(private_no_store_err(ApiError::bad_request("web_push_not_configured")));
            }
        }
        "generic-webhook" if cfg.generic_webhook_url.is_none() || cfg.generic_webhook_secret.is_none() => {
            return Err(private_no_store_err(ApiError::bad_request("generic_webhook_not_configured")));
        }
        "discord" if cfg.discord_webhook_url.is_none() => {
            return Err(private_no_store_err(ApiError::bad_request("discord_webhook_not_configured")));
        }
        "ntfy" if cfg.ntfy_base_url.is_none() || cfg.ntfy_topic.is_none() => {
            return Err(private_no_store_err(ApiError::bad_request("ntfy_not_configured")));
        }
        _ => {}
    }
    let req_val = json!({ "mutationId": mutation_id, "channel": channel, "title": title, "body": body, "url": safe_url });
    let project_title = agg.get("title").and_then(Value::as_str).unwrap_or("").to_string();
    let policy = load_web_push_policy();
    let res = run_fenced_pg(
        pool,
        &project_id,
        &actor_id,
        &mutation_id,
        channel,
        "send-notification",
        &req_val,
        Some(cfg.daily_limits.notifications),
        || {
            let (sent, removed_cnt, pr) = match channel {
                "web-push" => send_web_push_batch_pg(
                    state,
                    pool,
                    &cfg,
                    &policy,
                    &project_id,
                    &title,
                    &body,
                    safe_url.as_deref(),
                )?,
                "generic-webhook" => {
                    let (Some(wh_url), Some(secret)) = (&cfg.generic_webhook_url, &cfg.generic_webhook_secret) else {
                        return Err(ExternalCallError::deterministic("generic_webhook_not_configured"));
                    };
                    let serialized = canonical_json_string(&json!({
                        "version": 1, "type": "production.notification", "projectId": project_id,
                        "projectTitle": project_title, "title": title, "body": body, "url": safe_url,
                        "emittedAt": format_iso8601_utc(now_ms()),
                    }));
                    let delivery_id = sha256_prefixed(canonical_json_string(&json!([project_id, mutation_id])).as_bytes());
                    let ts = (now_ms() / 1_000).to_string();
                    let sig = format!("sha256={}", hex_encode(&hmac_sha256(secret.as_bytes(), serialized.as_bytes())));
                    let dsig = format!("sha256={}", hex_encode(&hmac_sha256(secret.as_bytes(), format!("{ts}\n{delivery_id}\n{serialized}").as_bytes())));
                    let pr = external_fetch_json(
                        state,
                        "POST",
                        wh_url,
                        vec![
                            ("Content-Type".into(), "application/json".into()),
                            ("X-ToonStudio-Signature".into(), sig),
                            ("X-ToonStudio-Delivery-Id".into(), delivery_id),
                            ("X-ToonStudio-Delivery-Timestamp".into(), ts),
                            ("X-ToonStudio-Delivery-Signature".into(), dsig),
                        ],
                        Some(Bytes::from(serialized)),
                        cfg.timeout_ms,
                    )?;
                    (1, 0, pr)
                }
                "discord" => {
                    let Some(d_url) = &cfg.discord_webhook_url else {
                        return Err(ExternalCallError::deterministic("discord_webhook_not_configured"));
                    };
                    let content: String = format!("**{title}**\n{body}").chars().take(2_000).collect();
                    let embeds = safe_url.as_ref().map_or_else(
                        || json!([]),
                        |u| json!([{ "title": "ToonStudio에서 열기", "url": u }]),
                    );
                    let pr = external_fetch_json(
                        state,
                        "POST",
                        d_url,
                        vec![("Content-Type".into(), "application/json".into())],
                        Some(Bytes::from(json!({ "content": content, "allowed_mentions": { "parse": [] }, "embeds": embeds }).to_string())),
                        cfg.timeout_ms,
                    )?;
                    (1, 0, pr)
                }
                _ => {
                    let (Some(base), Some(topic)) = (&cfg.ntfy_base_url, &cfg.ntfy_topic) else {
                        return Err(ExternalCallError::deterministic("ntfy_not_configured"));
                    };
                    let mut hdrs = vec![
                        ("Title".into(), ntfy_title_header(&title)),
                        ("Priority".into(), "default".into()),
                        ("Tags".into(), "art,calendar".into()),
                    ];
                    if let Some(ref u) = safe_url {
                        hdrs.push(("Click".into(), u.clone()));
                    }
                    if let Some(ref tok) = cfg.ntfy_token {
                        hdrs.push(("Authorization".into(), format!("Bearer {tok}")));
                    }
                    let pr = external_fetch_json(
                        state,
                        "POST",
                        &format!("{base}/{}", percent_encode_component(topic)),
                        hdrs,
                        Some(Bytes::from(body.clone())),
                        cfg.timeout_ms,
                    )?;
                    (1, 0, pr)
                }
            };
            let cleanup_pending = pr.get("cleanupPending").and_then(Value::as_u64).unwrap_or(0);
            Ok((
                json!({
                    "channel": channel, "sent": sent, "removedExpired": removed_cnt,
                    "cleanupPending": cleanup_pending, "providerResponse": pr,
                }),
                None,
            ))
        },
    )?;
    Ok(private_no_store_json(201, &res))
}

fn handle_documenso_envelope(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_pid: &str,
) -> Result<HttpResponse, ApiError> {
    let pool = require_pg_pool(state)?;
    let project_id = require_id_pg(raw_pid, "projectId")?;
    let (actor_id, _) = auth_project_pg(pool, ctx, &project_id, "manage")?;
    let parsed = parse_documenso_multipart(req).map_err(private_no_store_err)?;
    let (mutation_id, title, distribute, recipients) =
        validate_documenso_metadata(&parsed.metadata_raw).map_err(private_no_store_err)?;
    if parsed.file_mime != "application/pdf"
        || parsed.file_bytes.len() < 5
        || parsed.file_bytes.len() > DOCUMENSO_PDF_MAX_BYTES
        || &parsed.file_bytes[..5] != b"%PDF-"
    {
        return Err(private_no_store_err(ApiError::bad_request("invalid_pdf_upload")));
    }
    let cfg = load_integration_config(state);
    let (Some(base), Some(token)) = (
        cfg.documenso_base_url.as_deref().filter(|_| cfg.documenso_configured),
        cfg.documenso_api_token.as_deref(),
    ) else {
        return Err(private_no_store_err(ApiError::bad_request("documenso_not_configured")));
    };
    let req_val = json!({
        "metadata": { "mutationId": mutation_id, "title": title, "distribute": distribute, "recipients": recipients },
        "file": { "name": parsed.file_name, "size": parsed.file_bytes.len(), "digest": sha256_prefixed(&parsed.file_bytes) },
    });
    let res = run_fenced_pg(
        pool,
        &project_id,
        &actor_id,
        &mutation_id,
        "documenso",
        "create-envelope",
        &req_val,
        Some(cfg.daily_limits.documenso_envelopes),
        || {
            let default_fields = json!([
                { "identifier": 0, "type": "NAME", "page": 1, "positionX": 10, "positionY": 74, "width": 30, "height": 3 },
                { "identifier": 0, "type": "SIGNATURE", "page": 1, "positionX": 10, "positionY": 80, "width": 30, "height": 5 },
                { "identifier": 0, "type": "DATE", "page": 1, "positionX": 50, "positionY": 80, "width": 20, "height": 3 },
            ]);
            let doc_recs: Vec<Value> = recipients
                .iter()
                .map(|r| {
                    let fs = r["fields"].as_array().filter(|a| !a.is_empty()).map_or_else(
                        || default_fields.clone(),
                        |a| {
                            Value::Array(
                                a.iter()
                                    .map(|f| {
                                        let mut o = f.as_object().cloned().unwrap_or_default();
                                        o.insert("identifier".into(), json!(0));
                                        Value::Object(o)
                                    })
                                    .collect(),
                            )
                        },
                    );
                    json!({ "email": r["email"], "name": r["name"], "role": r["role"], "fields": fs })
                })
                .collect();
            let payload_json =
                json!({ "type": "DOCUMENT", "title": title, "recipients": doc_recs }).to_string();
            let boundary = format!("toonstudio_doc_{}", &sha256_hex(mutation_id.as_bytes())[..20]);
            let safe_fn: String = parsed
                .file_name
                .chars()
                .filter(|c| !matches!(*c, '\r' | '\n' | '"'))
                .collect();
            let safe_fn = if safe_fn.is_empty() {
                "production-agreement.pdf".into()
            } else {
                safe_fn
            };
            let mut body = Vec::with_capacity(payload_json.len() + parsed.file_bytes.len() + 512);
            body.extend_from_slice(
                format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"payload\"\r\n\r\n{payload_json}\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"{safe_fn}\"\r\nContent-Type: application/pdf\r\n\r\n"
                )
                .as_bytes(),
            );
            body.extend_from_slice(&parsed.file_bytes);
            body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
            let env = external_fetch_json(
                state,
                "POST",
                &format!("{base}/envelope/create"),
                vec![
                    ("Authorization".into(), token.into()),
                    ("Content-Type".into(), format!("multipart/form-data; boundary={boundary}")),
                ],
                Some(Bytes::from(body)),
                cfg.timeout_ms,
            )?;
            let env_id = env
                .get("id")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| ExternalCallError::deterministic("invalid_documenso_response"))?
                .to_string();
            if distribute {
                if let Err(err) = external_fetch_json(
                    state,
                    "POST",
                    &format!("{base}/envelope/{}/distribute", percent_encode_component(&env_id)),
                    vec![
                        ("Authorization".into(), token.into()),
                        ("Content-Type".into(), "application/json".into()),
                    ],
                    None,
                    cfg.timeout_ms,
                ) {
                    return Err(ExternalCallError::uncertain(err.code, Some(env_id)));
                }
            }
            let status = env
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or(if distribute { "PENDING" } else { "DRAFT" });
            Ok((
                json!({
                    "envelopeId": env_id, "status": status,
                    "distributed": distribute, "selfHosted": cfg.documenso_self_hosted,
                }),
                Some(env_id),
            ))
        },
    )?;
    Ok(private_no_store_json(201, &res))
}

