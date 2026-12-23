#![forbid(unsafe_code)]
//! 외부 런타임 읽기·조회 공급자(Figma, Naver DataLab, Wikidata, Google Books) 실행기.

use serde_json::{json, Map, Value};
use url::Url;

use super::runtime_action_types::{FigmaInput, GoogleBooksInput, NaverDataLabInput, WikidataInput};
use super::runtime_transport::{
    as_object, non_empty_text, opt_public_url, request_external, require_env, ExternalHttpRequest,
    ProviderError, ProviderExecutionResult, DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_TIMEOUT_MS,
};
use super::{env_non_empty, EnvLookup};
use crate::http_types::percent_encode_component;
use crate::outbound_http::OutboundHttpClient;

fn summarize_figma_node(value: &Value) -> Option<Value> {
    let node = value.as_object()?;
    let document = node
        .get("document")
        .and_then(Value::as_object)
        .unwrap_or(node);
    let id = non_empty_text(document.get("id"));
    let name = non_empty_text(document.get("name"));
    let kind = non_empty_text(document.get("type"));
    if id.is_none() && name.is_none() && kind.is_none() {
        return None;
    }
    Some(json!({ "id": id, "name": name, "type": kind }))
}

pub(super) fn execute_figma(
    input: &FigmaInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let token = require_env(env, "FIGMA_ACCESS_TOKEN", "figma")?;
    let encoded_key = percent_encode_component(&input.file_key);
    let joined_ids = input.node_ids.join(",");
    let endpoint = if !input.node_ids.is_empty() {
        format!(
            "https://api.figma.com/v1/files/{encoded_key}/nodes?ids={}&depth=1",
            percent_encode_component(&joined_ids)
        )
    } else {
        format!("https://api.figma.com/v1/files/{encoded_key}?depth=2")
    };
    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: &endpoint,
            method: "GET",
            allowed_hosts: &["api.figma.com"],
            headers: vec![("X-Figma-Token".into(), token.clone())],
            body: None,
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let payload = as_object(&resp.body, "figma_response_invalid", resp.status)?;
    let nodes: Vec<Value> = if !input.node_ids.is_empty() {
        payload
            .get("nodes")
            .and_then(Value::as_object)
            .map(|m| m.values().filter_map(summarize_figma_node).collect())
            .unwrap_or_default()
    } else {
        payload
            .get("document")
            .and_then(Value::as_object)
            .and_then(|d| d.get("children"))
            .and_then(Value::as_array)
            .map(|arr| arr.iter().filter_map(summarize_figma_node).collect())
            .unwrap_or_default()
    };

    let mut images_map: Option<Map<String, Value>> = None;
    let mut image_ready_node_ids: Vec<String> = Vec::new();
    if input.include_images && !input.node_ids.is_empty() {
        let img_url = format!(
            "https://api.figma.com/v1/images/{encoded_key}?ids={}&format=png&scale=1",
            percent_encode_component(&joined_ids)
        );
        let img_resp = request_external(
            outbound,
            ExternalHttpRequest {
                url: &img_url,
                method: "GET",
                allowed_hosts: &["api.figma.com"],
                headers: vec![("X-Figma-Token".into(), token)],
                body: None,
                timeout_ms: DEFAULT_TIMEOUT_MS,
                max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
            },
        )?;
        let img_payload = as_object(
            &img_resp.body,
            "figma_image_response_invalid",
            img_resp.status,
        )?;
        let mut sanitized = Map::new();
        if let Some(raw_imgs) = img_payload.get("images").and_then(Value::as_object) {
            for (node_id, raw_url) in raw_imgs {
                let safe = opt_public_url(Some(raw_url));
                if safe.is_some() {
                    image_ready_node_ids.push(node_id.clone());
                }
                sanitized.insert(node_id.clone(), json!(safe));
            }
        }
        images_map = Some(sanitized);
    }

    let images_transient = images_map.is_some();
    let name = non_empty_text(payload.get("name"));
    let version = non_empty_text(payload.get("version"));
    let last_modified = non_empty_text(payload.get("lastModified"));
    let node_count = nodes.len();

    let response = json!({
        "providerId": "figma",
        "action": "design.inspect",
        "fileKey": input.file_key,
        "name": name,
        "version": version,
        "lastModified": last_modified,
        "nodeCount": node_count,
        "nodes": nodes,
        "images": images_map.map(Value::Object),
        "imagesTransient": images_transient,
    });
    let receipt_response = json!({
        "providerId": "figma",
        "action": "design.inspect",
        "fileKey": input.file_key,
        "name": name,
        "version": version,
        "lastModified": last_modified,
        "nodeCount": node_count,
        "nodes": nodes,
        "imageReadyNodeIds": image_ready_node_ids,
        "imagesTransient": images_transient,
        "transientValuesPersisted": false,
    });
    Ok(ProviderExecutionResult {
        external_id: Some(input.file_key.clone()),
        response,
        receipt_response: Some(receipt_response),
    })
}

pub(super) fn execute_naver_datalab(
    input: &NaverDataLabInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let client_id = require_env(env, "NAVER_CLIENT_ID", "naver-datalab")?;
    let client_secret = require_env(env, "NAVER_CLIENT_SECRET", "naver-datalab")?;
    let mut body = Map::new();
    body.insert("startDate".into(), json!(input.start_date));
    body.insert("endDate".into(), json!(input.end_date));
    body.insert("timeUnit".into(), json!(input.time_unit));
    body.insert(
        "keywordGroups".into(),
        json!(input
            .keyword_groups
            .iter()
            .map(|g| json!({ "groupName": g.group_name, "keywords": g.keywords }))
            .collect::<Vec<_>>()),
    );
    if let Some(device) = &input.device {
        body.insert("device".into(), json!(device));
    }
    if let Some(gender) = &input.gender {
        body.insert("gender".into(), json!(gender));
    }
    if let Some(ages) = &input.ages {
        body.insert("ages".into(), json!(ages));
    }
    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: "https://openapi.naver.com/v1/datalab/search",
            method: "POST",
            allowed_hosts: &["openapi.naver.com"],
            headers: vec![
                ("X-Naver-Client-Id".into(), client_id),
                ("X-Naver-Client-Secret".into(), client_secret),
            ],
            body: Some(Value::Object(body).to_string()),
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let payload = as_object(&resp.body, "naver_datalab_response_invalid", resp.status)?;
    let results: Vec<Value> = payload
        .get("results")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().take(5).cloned().collect())
        .unwrap_or_default();
    Ok(ProviderExecutionResult {
        external_id: None,
        response: json!({
            "providerId": "naver-datalab",
            "action": "trends.read",
            "startDate": non_empty_text(payload.get("startDate")).unwrap_or_else(|| input.start_date.clone()),
            "endDate": non_empty_text(payload.get("endDate")).unwrap_or_else(|| input.end_date.clone()),
            "timeUnit": non_empty_text(payload.get("timeUnit")).unwrap_or_else(|| input.time_unit.clone()),
            "results": results,
            "source": "Naver DataLab",
        }),
        receipt_response: None,
    })
}

pub(super) fn execute_wikidata(
    input: &WikidataInput,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let mut url = Url::parse("https://www.wikidata.org/w/api.php")
        .map_err(|_| ProviderError::external("external_url_invalid", None, false))?;
    url.query_pairs_mut()
        .append_pair("action", "wbsearchentities")
        .append_pair("format", "json")
        .append_pair("search", &input.query)
        .append_pair("language", &input.language)
        .append_pair("uselang", &input.language)
        .append_pair("type", "item")
        .append_pair("limit", &input.limit.to_string());
    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: url.as_str(),
            method: "GET",
            allowed_hosts: &["www.wikidata.org"],
            headers: Vec::new(),
            body: None,
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let payload = as_object(&resp.body, "wikidata_response_invalid", resp.status)?;
    let results: Vec<Value> = payload
        .get("search")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .take(input.limit)
                .map(|item| {
                    let entity = item.as_object();
                    let id = entity.and_then(|e| non_empty_text(e.get("id")));
                    let wiki_url = id.as_deref().map(|eid| {
                        format!(
                            "https://www.wikidata.org/wiki/{}",
                            percent_encode_component(eid)
                        )
                    });
                    json!({
                        "id": id,
                        "label": entity.and_then(|e| non_empty_text(e.get("label"))),
                        "description": entity.and_then(|e| non_empty_text(e.get("description"))),
                        "url": wiki_url,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(ProviderExecutionResult {
        external_id: None,
        response: json!({
            "providerId": "wikidata",
            "action": "trends.read",
            "query": input.query,
            "language": input.language,
            "results": results,
            "source": "Wikidata",
        }),
        receipt_response: None,
    })
}

pub(super) fn execute_google_books(
    input: &GoogleBooksInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let mut url = Url::parse("https://www.googleapis.com/books/v1/volumes")
        .map_err(|_| ProviderError::external("external_url_invalid", None, false))?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("q", &input.query);
        pairs.append_pair("maxResults", &input.max_results.to_string());
        if let Some(lang) = &input.language {
            pairs.append_pair("langRestrict", lang);
        }
        if let Some(api_key) = env_non_empty(env, "GOOGLE_BOOKS_API_KEY") {
            pairs.append_pair("key", &api_key);
        }
    }
    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: url.as_str(),
            method: "GET",
            allowed_hosts: &["www.googleapis.com"],
            headers: Vec::new(),
            body: None,
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let payload = as_object(&resp.body, "google_books_response_invalid", resp.status)?;
    let results: Vec<Value> = payload
        .get("items")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .take(input.max_results)
                .map(|item| {
                    let volume = item.as_object();
                    let info = volume
                        .and_then(|v| v.get("volumeInfo"))
                        .and_then(Value::as_object);
                    let authors: Vec<String> = info
                        .and_then(|i| i.get("authors"))
                        .and_then(Value::as_array)
                        .map(|a| {
                            a.iter()
                                .filter_map(Value::as_str)
                                .take(20)
                                .map(str::to_string)
                                .collect()
                        })
                        .unwrap_or_default();
                    json!({
                        "id": volume.and_then(|v| non_empty_text(v.get("id"))),
                        "title": info.and_then(|i| non_empty_text(i.get("title"))),
                        "subtitle": info.and_then(|i| non_empty_text(i.get("subtitle"))),
                        "authors": authors,
                        "publishedDate": info.and_then(|i| non_empty_text(i.get("publishedDate"))),
                        "publisher": info.and_then(|i| non_empty_text(i.get("publisher"))),
                        "language": info.and_then(|i| non_empty_text(i.get("language"))),
                        "infoUrl": opt_public_url(info.and_then(|i| i.get("infoLink"))),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let total_items = payload
        .get("totalItems")
        .and_then(Value::as_u64)
        .unwrap_or(results.len() as u64);
    Ok(ProviderExecutionResult {
        external_id: None,
        response: json!({
            "providerId": "google-books",
            "action": "trends.read",
            "query": input.query,
            "totalItems": total_items,
            "results": results,
            "source": "Google Books",
        }),
        receipt_response: None,
    })
}
