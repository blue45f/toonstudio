#![forbid(unsafe_code)]
//! 외부 연동 플랫폼 6개 인증 엔드포인트(카탈로그·레시피·런타임 요약·레시피 검증·게시 패키지·피드 미리보기).

use std::collections::HashMap;

use serde_json::{json, Map, Value};

use super::catalog_definitions::{
    action_capability, resolve_provider_catalog, ResolvedProvider, INTEGRATION_ACTIONS,
    INTEGRATION_CATEGORIES, INTEGRATION_EVENTS, INTEGRATION_RECIPE_TEMPLATES,
};
use super::{
    dedup_preserve_order, format_rfc2822_utc, is_valid_url, parse_json_object,
    parse_strict_iso8601_ms, private_no_store_json, require_admin_actor, require_auth_user,
    sha256_canonical, validation_error, EnvLookup,
};
use crate::crypto::format_iso8601_utc;
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn xml_escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            other => out.push(other),
        }
    }
    out
}

pub(super) fn handle_catalog(
    ctx: &RequestContext,
    env: EnvLookup<'_>,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let _ = require_auth_user(ctx)?;
    let providers: Vec<Value> = resolve_provider_catalog(env)
        .iter()
        .map(ResolvedProvider::to_json)
        .collect();
    Ok(private_no_store_json(
        200,
        &json!({
            "generatedAt": format_iso8601_utc(now_ms),
            "providers": providers,
            "categories": INTEGRATION_CATEGORIES,
        }),
    ))
}

pub(super) fn handle_recipes(ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let _ = require_auth_user(ctx)?;
    let templates: Vec<Value> = INTEGRATION_RECIPE_TEMPLATES
        .iter()
        .map(|tpl| {
            json!({
                "id": tpl.id,
                "name": tpl.name,
                "trigger": tpl.trigger,
                "actions": tpl.actions,
            })
        })
        .collect();
    Ok(private_no_store_json(
        200,
        &json!({
            "events": INTEGRATION_EVENTS,
            "actions": INTEGRATION_ACTIONS,
            "templates": templates,
        }),
    ))
}

pub(super) fn handle_runtime(
    state: &CoreState,
    ctx: &RequestContext,
    env: EnvLookup<'_>,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let _ = require_admin_actor(state, ctx)?;
    let providers = resolve_provider_catalog(env);
    let count = |status: &str| providers.iter().filter(|p| p.status == status).count();
    let summaries: Vec<Value> = providers
        .iter()
        .map(|p| {
            json!({
                "id": p.def.id,
                "name": p.def.name,
                "category": p.def.category,
                "status": p.status,
                "executable": p.executable,
                "statusReason": p.status_reason,
            })
        })
        .collect();
    Ok(private_no_store_json(
        200,
        &json!({
            "generatedAt": format_iso8601_utc(now_ms),
            "totalProviders": providers.len(),
            "ready": count("ready"),
            "manual": count("manual"),
            "configurationRequired": count("configuration-required"),
            "approvalRequired": count("approval-required"),
            "providers": summaries,
        }),
    ))
}

fn require_trimmed_string(
    map: &Map<String, Value>,
    key: &str,
    min: usize,
    max: usize,
) -> Result<String, ApiError> {
    let Some(raw) = map.get(key).and_then(Value::as_str) else {
        return Err(validation_error(key, &format!("{key} must be a string.")));
    };
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len < min || len > max {
        return Err(validation_error(
            key,
            &format!("{key} length must be between {min} and {max}."),
        ));
    }
    Ok(trimmed.to_string())
}

fn optional_trimmed_string(
    map: &Map<String, Value>,
    key: &str,
    max: usize,
) -> Result<Option<String>, ApiError> {
    match map.get(key) {
        None => Ok(None),
        Some(Value::String(raw)) => {
            let trimmed = raw.trim();
            if trimmed.chars().count() > max {
                return Err(validation_error(
                    key,
                    &format!("{key} length must be at most {max}."),
                ));
            }
            Ok(Some(trimmed.to_string()))
        }
        _ => Err(validation_error(key, &format!("{key} must be a string."))),
    }
}

fn require_url_field(map: &Map<String, Value>, key: &str, max: usize) -> Result<String, ApiError> {
    let Some(raw) = map.get(key).and_then(Value::as_str) else {
        return Err(validation_error(key, &format!("{key} must be a URL.")));
    };
    if !is_valid_url(raw, max) {
        return Err(validation_error(
            key,
            &format!("{key} must be a valid URL."),
        ));
    }
    Ok(raw.to_string())
}

pub(super) fn handle_validate_recipe(
    req: &HttpRequest,
    ctx: &RequestContext,
    env: EnvLookup<'_>,
) -> Result<HttpResponse, ApiError> {
    let _ = require_auth_user(ctx)?;
    let body = parse_json_object(req)?;
    let name = require_trimmed_string(&body, "name", 1, 120)?;
    let Some(trigger) = body.get("trigger").and_then(Value::as_str) else {
        return Err(validation_error("trigger", "Invalid trigger event."));
    };
    if !INTEGRATION_EVENTS.contains(&trigger) {
        return Err(validation_error("trigger", "Invalid trigger event."));
    }
    let Some(raw_actions) = body.get("actions").and_then(Value::as_array) else {
        return Err(validation_error(
            "actions",
            "actions must be a non-empty array.",
        ));
    };
    if raw_actions.is_empty() || raw_actions.len() > 16 {
        return Err(validation_error(
            "actions",
            "actions must contain between 1 and 16 items.",
        ));
    }
    let mut actions = Vec::with_capacity(raw_actions.len());
    for (idx, item) in raw_actions.iter().enumerate() {
        let Some(obj) = item.as_object() else {
            return Err(validation_error(
                &format!("actions.{idx}"),
                "Action entry must be an object.",
            ));
        };
        let Some(action_type) = obj.get("type").and_then(Value::as_str) else {
            return Err(validation_error(
                &format!("actions.{idx}.type"),
                "Invalid action type.",
            ));
        };
        if !INTEGRATION_ACTIONS.contains(&action_type) {
            return Err(validation_error(
                &format!("actions.{idx}.type"),
                "Invalid action type.",
            ));
        }
        let provider_id = require_trimmed_string(obj, "providerId", 1, 80)?;
        actions.push((action_type.to_string(), provider_id));
    }

    let catalog = resolve_provider_catalog(env);
    let by_id: HashMap<&str, &ResolvedProvider> =
        catalog.iter().map(|item| (item.def.id, item)).collect();
    let mut errors = Vec::new();
    let mut warnings = Vec::new();
    let mut plan = Vec::with_capacity(actions.len());
    let mut all_executable = true;

    for (idx, (action_type, provider_id)) in actions.iter().enumerate() {
        let required_capability = action_capability(action_type).unwrap_or("");
        if let Some(provider) = by_id.get(provider_id.as_str()) {
            let supports = provider.def.capabilities.contains(&required_capability);
            if !supports {
                errors.push(format!(
                    "Action {}: {} does not support {required_capability}.",
                    idx + 1,
                    provider.def.name
                ));
            } else if !provider.executable {
                warnings.push(format!(
                    "Action {}: {} is not active ({}).",
                    idx + 1,
                    provider.def.name,
                    provider.status
                ));
            }
            let step_exec = provider.executable && supports;
            all_executable &= step_exec;
            plan.push(json!({
                "type": action_type,
                "providerId": provider_id,
                "providerName": provider.def.name,
                "requiredCapability": required_capability,
                "providerStatus": provider.status,
                "executable": step_exec,
            }));
        } else {
            errors.push(format!(
                "Action {}: unknown provider {provider_id}.",
                idx + 1
            ));
            all_executable = false;
            plan.push(json!({
                "type": action_type,
                "providerId": provider_id,
                "requiredCapability": required_capability,
                "executable": false,
            }));
        }
    }

    let canonical_input = json!({
        "name": name,
        "trigger": trigger,
        "actions": actions
            .iter()
            .map(|(t, p)| json!({ "type": t, "providerId": p }))
            .collect::<Vec<_>>(),
    });
    let valid = errors.is_empty();
    Ok(private_no_store_json(
        201,
        &json!({
            "valid": valid,
            "executable": valid && all_executable,
            "errors": errors,
            "warnings": warnings,
            "plan": plan,
            "recipeDigest": sha256_canonical(&canonical_input),
        }),
    ))
}

fn parse_string_list(
    body: &Map<String, Value>,
    key: &str,
    min_items: usize,
    max_items: usize,
    max_len: usize,
    required: bool,
) -> Result<Vec<String>, ApiError> {
    let Some(raw) = body.get(key) else {
        return if required {
            Err(validation_error(key, &format!("{key} must be an array.")))
        } else {
            Ok(Vec::new())
        };
    };
    let Some(arr) = raw.as_array() else {
        return Err(validation_error(key, &format!("{key} must be an array.")));
    };
    if arr.len() < min_items || arr.len() > max_items {
        return Err(validation_error(
            key,
            &format!("{key} must contain between {min_items} and {max_items} items."),
        ));
    }
    let mut out = Vec::with_capacity(arr.len());
    for (idx, item) in arr.iter().enumerate() {
        let Some(trimmed) = item
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= max_len)
        else {
            return Err(validation_error(
                &format!("{key}.{idx}"),
                &format!("item length must be between 1 and {max_len}."),
            ));
        };
        out.push(trimmed.to_string());
    }
    Ok(out)
}

pub(super) fn handle_build_publish_package(
    req: &HttpRequest,
    ctx: &RequestContext,
    env: EnvLookup<'_>,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let _ = require_auth_user(ctx)?;
    let body = parse_json_object(req)?;
    let project_id = require_trimmed_string(&body, "projectId", 1, 120)?;
    let title = require_trimmed_string(&body, "title", 1, 200)?;
    let description = optional_trimmed_string(&body, "description", 5_000)?.unwrap_or_default();
    let canonical_url = require_url_field(&body, "canonicalUrl", 2_048)?;
    let scheduled_at = match body.get("scheduledAt") {
        None => None,
        Some(Value::String(raw)) if parse_strict_iso8601_ms(raw).is_some() => Some(raw.clone()),
        _ => {
            return Err(validation_error(
                "scheduledAt",
                "scheduledAt must be an ISO-8601 datetime with offset.",
            ))
        }
    };
    let parsed_channels = parse_string_list(&body, "channels", 1, 16, 80, true)?;
    let parsed_tags = parse_string_list(&body, "tags", 0, 30, 60, false)?;
    let content_warning = optional_trimmed_string(&body, "contentWarning", 500)?;

    let catalog = resolve_provider_catalog(env);
    let by_id: HashMap<&str, &ResolvedProvider> =
        catalog.iter().map(|item| (item.def.id, item)).collect();
    let mut channels = Vec::new();
    let mut ready = true;
    let mut directly_executable = true;

    for channel_id in dedup_preserve_order(parsed_channels) {
        if let Some(provider) = by_id
            .get(channel_id.as_str())
            .filter(|p| p.def.category == "publishing")
        {
            let manual = provider.def.capabilities.contains(&"publish.manual")
                || provider.def.connection_mode == "manual";
            directly_executable &= provider.executable;
            channels.push(json!({
                "id": provider.def.id,
                "name": provider.def.name,
                "valid": true,
                "executable": provider.executable,
                "mode": if manual { "manual-handoff" } else { "provider-api" },
                "status": provider.status,
                "reason": provider.status_reason,
            }));
        } else {
            ready = false;
            directly_executable = false;
            channels.push(json!({
                "id": channel_id,
                "valid": false,
                "executable": false,
                "mode": "unsupported",
                "reason": "The requested channel is not a registered publishing provider.",
            }));
        }
    }

    let manifest = json!({
        "schema": "toonstudio.publish-package/1",
        "createdAt": format_iso8601_utc(now_ms),
        "projectId": project_id,
        "title": title,
        "description": description,
        "canonicalUrl": canonical_url,
        "scheduledAt": scheduled_at,
        "tags": dedup_preserve_order(parsed_tags),
        "contentWarning": content_warning,
        "channels": channels,
    });
    let package_digest = sha256_canonical(&manifest);
    let mut out = manifest.as_object().cloned().unwrap_or_default();
    out.insert("packageDigest".into(), json!(package_digest));
    out.insert("ready".into(), json!(ready));
    out.insert(
        "directlyExecutable".into(),
        json!(ready && directly_executable),
    );
    out.insert(
        "notices".into(),
        json!([
            "This package does not store third-party passwords or bypass provider upload controls.",
            "Manual channels require a human confirmation receipt after upload.",
        ]),
    );
    Ok(private_no_store_json(201, &Value::Object(out)))
}

struct FeedItemInput {
    id: String,
    url: String,
    title: String,
    summary: String,
    date_published: String,
    published_ms: i64,
}

pub(super) fn handle_build_feed_preview(
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _ = require_auth_user(ctx)?;
    let body = parse_json_object(req)?;
    let title = require_trimmed_string(&body, "title", 1, 200)?;
    let home_page_url = require_url_field(&body, "homePageUrl", 2_048)?;
    let feed_url = require_url_field(&body, "feedUrl", 2_048)?;
    let description = optional_trimmed_string(&body, "description", 2_000)?.unwrap_or_default();
    let Some(raw_items) = body.get("items").and_then(Value::as_array) else {
        return Err(validation_error("items", "items must be an array."));
    };
    if raw_items.len() > 50 {
        return Err(validation_error(
            "items",
            "items may contain at most 50 entries.",
        ));
    }
    let mut items = Vec::with_capacity(raw_items.len());
    for (idx, item) in raw_items.iter().enumerate() {
        let Some(obj) = item.as_object() else {
            return Err(validation_error(
                &format!("items.{idx}"),
                "item must be an object.",
            ));
        };
        let id = require_trimmed_string(obj, "id", 1, 300)?;
        let url = require_url_field(obj, "url", 2_048)?;
        let item_title = require_trimmed_string(obj, "title", 1, 200)?;
        let summary = optional_trimmed_string(obj, "summary", 5_000)?.unwrap_or_default();
        let Some(date_published) = obj.get("datePublished").and_then(Value::as_str) else {
            return Err(validation_error(
                &format!("items.{idx}.datePublished"),
                "datePublished must be an ISO-8601 datetime with offset.",
            ));
        };
        let Some(published_ms) = parse_strict_iso8601_ms(date_published) else {
            return Err(validation_error(
                &format!("items.{idx}.datePublished"),
                "datePublished must be an ISO-8601 datetime with offset.",
            ));
        };
        items.push(FeedItemInput {
            id,
            url,
            title: item_title,
            summary,
            date_published: date_published.to_string(),
            published_ms,
        });
    }

    let json_feed = json!({
        "version": "https://jsonfeed.org/version/1.1",
        "title": title,
        "home_page_url": home_page_url,
        "feed_url": feed_url,
        "description": description,
        "items": items.iter().map(|item| json!({
            "id": item.id,
            "url": item.url,
            "title": item.title,
            "content_text": item.summary,
            "date_published": item.date_published,
        })).collect::<Vec<_>>(),
    });

    let rss_items = items
        .iter()
        .map(|item| {
            [
                "    <item>".to_string(),
                format!(
                    "      <guid isPermaLink=\"false\">{}</guid>",
                    xml_escape(&item.id)
                ),
                format!("      <link>{}</link>", xml_escape(&item.url)),
                format!("      <title>{}</title>", xml_escape(&item.title)),
                format!(
                    "      <description>{}</description>",
                    xml_escape(&item.summary)
                ),
                format!(
                    "      <pubDate>{}</pubDate>",
                    format_rfc2822_utc(item.published_ms)
                ),
                "    </item>".to_string(),
            ]
            .join("\n")
        })
        .collect::<Vec<_>>()
        .join("\n");

    let rss = [
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>".to_string(),
        "<rss version=\"2.0\">".to_string(),
        "  <channel>".to_string(),
        format!("    <title>{}</title>", xml_escape(&title)),
        format!("    <link>{}</link>", xml_escape(&home_page_url)),
        format!(
            "    <description>{}</description>",
            xml_escape(&description)
        ),
        format!(
            "    <atom:link xmlns:atom=\"http://www.w3.org/2005/Atom\" href=\"{}\" rel=\"self\" type=\"application/rss+xml\" />",
            xml_escape(&feed_url)
        ),
        rss_items,
        "  </channel>".to_string(),
        "</rss>".to_string(),
    ]
    .join("\n");

    let activity_pub: Vec<Value> = items
        .iter()
        .map(|item| {
            json!({
                "@context": "https://www.w3.org/ns/activitystreams",
                "type": "Create",
                "id": format!("{}#activity", item.url),
                "actor": home_page_url,
                "published": item.date_published,
                "object": {
                    "type": "Article",
                    "id": item.url,
                    "url": item.url,
                    "name": item.title,
                    "content": item.summary,
                },
            })
        })
        .collect();

    let digest = sha256_canonical(&json!({
        "rss": rss,
        "jsonFeed": json_feed,
        "activityPub": activity_pub,
    }));

    Ok(private_no_store_json(
        201,
        &json!({
            "rss": rss,
            "jsonFeed": json_feed,
            "activityPub": activity_pub,
            "digest": digest,
        }),
    ))
}
