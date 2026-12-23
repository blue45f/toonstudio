#![forbid(unsafe_code)]
//! 외부 런타임 쓰기·커뮤니케이션 공급자(Notion, Linear, Jira, Trello, Slack, Microsoft Teams, Zoom) 실행기 및 디스패처.

use serde_json::{json, Map, Value};
use url::Url;

use super::runtime_action_types::{
    IntegrationRuntimeAction, JiraInput, LinearInput, MessageInput, NotionInput, TrelloInput,
    ZoomInput,
};
use super::runtime_read_providers::{
    execute_figma, execute_google_books, execute_naver_datalab, execute_wikidata,
};
use super::runtime_transport::{
    as_object, non_empty_text, number_or_string, opt_public_url, request_external, require_env,
    ExternalHttpRequest, ProviderError, ProviderExecutionResult, COMPACT_MAX_RESPONSE_BYTES,
    DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_TIMEOUT_MS,
};
use super::{env_non_empty, EnvLookup};
use crate::crypto::base64_encode;
use crate::http_types::percent_encode_component;
use crate::outbound_http::OutboundHttpClient;

pub(super) fn execute_provider(
    action: &IntegrationRuntimeAction,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    match action {
        IntegrationRuntimeAction::Notion(input) => execute_notion(input, env, outbound),
        IntegrationRuntimeAction::Linear(input) => execute_linear(input, env, outbound),
        IntegrationRuntimeAction::Jira(input) => execute_jira(input, env, outbound),
        IntegrationRuntimeAction::Trello(input) => execute_trello(input, env, outbound),
        IntegrationRuntimeAction::Slack(input) => execute_slack(input, env, outbound),
        IntegrationRuntimeAction::MicrosoftTeams(input) => execute_teams(input, env, outbound),
        IntegrationRuntimeAction::Figma(input) => execute_figma(input, env, outbound),
        IntegrationRuntimeAction::Zoom(input) => execute_zoom(input, env, outbound),
        IntegrationRuntimeAction::NaverDataLab(input) => {
            execute_naver_datalab(input, env, outbound)
        }
        IntegrationRuntimeAction::Wikidata(input) => execute_wikidata(input, outbound),
        IntegrationRuntimeAction::GoogleBooks(input) => execute_google_books(input, env, outbound),
    }
}

fn execute_notion(
    input: &NotionInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let token = require_env(env, "NOTION_API_TOKEN", "notion")?;
    let version = env_non_empty(env, "NOTION_API_VERSION").unwrap_or_else(|| "2026-03-11".into());
    let updating = input.page_id.is_some();
    let url = match &input.page_id {
        Some(page_id) => format!(
            "https://api.notion.com/v1/pages/{}",
            percent_encode_component(page_id)
        ),
        None => "https://api.notion.com/v1/pages".to_string(),
    };

    let mut properties = Map::new();
    properties.insert(
        input.title_property.clone(),
        json!({
            "type": "title",
            "title": [{ "type": "text", "text": { "content": input.title } }],
        }),
    );
    if !input.description.is_empty() {
        properties.insert(
            input.description_property.clone(),
            json!({
                "type": "rich_text",
                "rich_text": [{ "type": "text", "text": { "content": input.description } }],
            }),
        );
    }
    if let Some(status) = &input.status {
        properties.insert(
            input.status_property.clone(),
            json!({ "type": "status", "status": { "name": status } }),
        );
    }
    if let Some(due_date) = &input.due_date {
        properties.insert(
            input.due_property.clone(),
            json!({ "type": "date", "date": { "start": due_date } }),
        );
    }

    let mut body = Map::new();
    if !updating {
        body.insert(
            "parent".into(),
            json!({ "type": "data_source_id", "data_source_id": input.data_source_id }),
        );
    }
    body.insert("properties".into(), Value::Object(properties));

    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: &url,
            method: if updating { "PATCH" } else { "POST" },
            allowed_hosts: &["api.notion.com"],
            headers: vec![
                ("Authorization".into(), format!("Bearer {token}")),
                ("Notion-Version".into(), version),
            ],
            body: Some(Value::Object(body).to_string()),
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let payload = as_object(&resp.body, "external_response_invalid", resp.status)?;
    let Some(id) = non_empty_text(payload.get("id")) else {
        return Err(ProviderError::external(
            "notion_response_invalid",
            Some(resp.status),
            true,
        ));
    };
    Ok(ProviderExecutionResult {
        external_id: Some(id.clone()),
        response: json!({
            "providerId": "notion",
            "action": "task.upsert",
            "mode": if updating { "updated" } else { "created" },
            "id": id,
            "url": opt_public_url(payload.get("url")),
            "lastEditedTime": non_empty_text(payload.get("last_edited_time")),
        }),
        receipt_response: None,
    })
}

fn execute_linear(
    input: &LinearInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let token = require_env(env, "LINEAR_API_TOKEN", "linear")?;
    let updating = input.issue_id.is_some();
    let query = if updating {
        "mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success issue { id identifier title url updatedAt } } }"
    } else {
        "mutation IssueCreate($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id identifier title url updatedAt } } }"
    };
    let mut gql_input = Map::new();
    if !updating {
        gql_input.insert("teamId".into(), json!(input.team_id));
    }
    gql_input.insert("title".into(), json!(input.title));
    if !input.description.is_empty() {
        gql_input.insert("description".into(), json!(input.description));
    }
    if let Some(state_id) = &input.state_id {
        gql_input.insert("stateId".into(), json!(state_id));
    }
    if let Some(assignee_id) = &input.assignee_id {
        gql_input.insert("assigneeId".into(), json!(assignee_id));
    }
    if let Some(due_date) = &input.due_date {
        gql_input.insert("dueDate".into(), json!(due_date));
    }
    let variables = if let Some(issue_id) = &input.issue_id {
        json!({ "id": issue_id, "input": Value::Object(gql_input) })
    } else {
        json!({ "input": Value::Object(gql_input) })
    };

    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: "https://api.linear.app/graphql",
            method: "POST",
            allowed_hosts: &["api.linear.app"],
            headers: vec![("Authorization".into(), token)],
            body: Some(json!({ "query": query, "variables": variables }).to_string()),
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let payload = as_object(&resp.body, "external_response_invalid", resp.status)?;
    if payload
        .get("errors")
        .and_then(Value::as_array)
        .is_some_and(|arr| !arr.is_empty())
    {
        return Err(ProviderError::external(
            "linear_graphql_error",
            Some(resp.status),
            false,
        ));
    }
    let invalid = || ProviderError::external("linear_response_invalid", Some(resp.status), true);
    let data = payload
        .get("data")
        .and_then(Value::as_object)
        .ok_or_else(invalid)?;
    let op_key = if updating {
        "issueUpdate"
    } else {
        "issueCreate"
    };
    let operation = data
        .get(op_key)
        .and_then(Value::as_object)
        .ok_or_else(invalid)?;
    if operation.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(ProviderError::external(
            "linear_operation_failed",
            Some(resp.status),
            false,
        ));
    }
    let issue = operation
        .get("issue")
        .and_then(Value::as_object)
        .ok_or_else(invalid)?;
    let id = non_empty_text(issue.get("id")).ok_or_else(invalid)?;
    Ok(ProviderExecutionResult {
        external_id: Some(id.clone()),
        response: json!({
            "providerId": "linear",
            "action": "task.upsert",
            "mode": if updating { "updated" } else { "created" },
            "id": id,
            "identifier": non_empty_text(issue.get("identifier")),
            "title": non_empty_text(issue.get("title")),
            "url": opt_public_url(issue.get("url")),
            "updatedAt": non_empty_text(issue.get("updatedAt")),
        }),
        receipt_response: None,
    })
}

fn execute_jira(
    input: &JiraInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let raw_base = require_env(env, "JIRA_BASE_URL", "jira")?;
    let base = Url::parse(&raw_base).map_err(|_| ProviderError::Configuration {
        provider_id: "jira",
    })?;
    let valid_host = base.host_str().is_some_and(|h| {
        h.to_ascii_lowercase().ends_with(".atlassian.net") && h.len() > ".atlassian.net".len()
    });
    if base.scheme() != "https" || !valid_host {
        return Err(ProviderError::Configuration {
            provider_id: "jira",
        });
    }
    let email = require_env(env, "JIRA_EMAIL", "jira")?;
    let token = require_env(env, "JIRA_API_TOKEN", "jira")?;
    let updating = input.issue_key.is_some();

    let mut fields = Map::new();
    fields.insert("summary".into(), json!(input.title));
    if !updating {
        fields.insert("project".into(), json!({ "key": input.project_key }));
        fields.insert("issuetype".into(), json!({ "name": input.issue_type }));
    }
    if !input.description.is_empty() {
        fields.insert(
            "description".into(),
            json!({
                "version": 1,
                "type": "doc",
                "content": [{
                    "type": "paragraph",
                    "content": [{ "type": "text", "text": input.description }],
                }],
            }),
        );
    }
    if let Some(due_date) = &input.due_date {
        fields.insert("duedate".into(), json!(due_date));
    }
    if let Some(assignee) = &input.assignee_account_id {
        fields.insert("assignee".into(), json!({ "accountId": assignee }));
    }

    let endpoint_path = match &input.issue_key {
        Some(key) => format!("/rest/api/3/issue/{}", percent_encode_component(key)),
        None => "/rest/api/3/issue".to_string(),
    };
    let endpoint = base
        .join(&endpoint_path)
        .map_err(|_| ProviderError::Configuration {
            provider_id: "jira",
        })?;
    let auth_header = format!(
        "Basic {}",
        base64_encode(format!("{email}:{token}").as_bytes())
    );

    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: endpoint.as_str(),
            method: if updating { "PUT" } else { "POST" },
            allowed_hosts: &[".atlassian.net"],
            headers: vec![("Authorization".into(), auth_header)],
            body: Some(json!({ "fields": Value::Object(fields) }).to_string()),
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let empty_map = Map::new();
    let payload = resp.body.as_object().unwrap_or(&empty_map);
    let key = match &input.issue_key {
        Some(existing) => existing.clone(),
        None => non_empty_text(payload.get("key")).ok_or_else(|| {
            ProviderError::external("jira_response_invalid", Some(resp.status), true)
        })?,
    };
    let browse_url = base
        .join(&format!("/browse/{}", percent_encode_component(&key)))
        .map(|u| u.as_str().to_string())
        .unwrap_or_default();
    Ok(ProviderExecutionResult {
        external_id: Some(key.clone()),
        response: json!({
            "providerId": "jira",
            "action": "task.upsert",
            "mode": if updating { "updated" } else { "created" },
            "id": non_empty_text(payload.get("id")),
            "key": key,
            "url": browse_url,
        }),
        receipt_response: None,
    })
}

fn execute_trello(
    input: &TrelloInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let bearer = env_non_empty(env, "TRELLO_ACCESS_TOKEN");
    let api_key = env_non_empty(env, "TRELLO_API_KEY");
    let token = env_non_empty(env, "TRELLO_TOKEN");
    if bearer.is_none() && (api_key.is_none() || token.is_none()) {
        return Err(ProviderError::Configuration {
            provider_id: "trello",
        });
    }
    let updating = input.card_id.is_some();
    let base_url = match &input.card_id {
        Some(card_id) => format!(
            "https://api.trello.com/1/cards/{}",
            percent_encode_component(card_id)
        ),
        None => "https://api.trello.com/1/cards".to_string(),
    };
    let mut url = Url::parse(&base_url)
        .map_err(|_| ProviderError::external("external_url_invalid", None, false))?;
    let mut headers = Vec::new();
    if let Some(bearer_tok) = bearer {
        headers.push(("Authorization".into(), format!("Bearer {bearer_tok}")));
    } else if let (Some(k), Some(t)) = (api_key, token) {
        url.query_pairs_mut()
            .append_pair("key", &k)
            .append_pair("token", &t);
    }

    let mut body = Map::new();
    body.insert("name".into(), json!(input.title));
    body.insert("desc".into(), json!(input.description));
    body.insert("idList".into(), json!(input.list_id));
    if let Some(due_at) = &input.due_at {
        body.insert("due".into(), json!(due_at));
    }

    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: url.as_str(),
            method: if updating { "PUT" } else { "POST" },
            allowed_hosts: &["api.trello.com"],
            headers,
            body: Some(Value::Object(body).to_string()),
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let payload = as_object(&resp.body, "trello_response_invalid", resp.status)?;
    let Some(id) = non_empty_text(payload.get("id")) else {
        return Err(ProviderError::external(
            "trello_response_invalid",
            Some(resp.status),
            true,
        ));
    };
    let card_url =
        opt_public_url(payload.get("url")).or_else(|| opt_public_url(payload.get("shortUrl")));
    Ok(ProviderExecutionResult {
        external_id: Some(id.clone()),
        response: json!({
            "providerId": "trello",
            "action": "task.upsert",
            "mode": if updating { "updated" } else { "created" },
            "id": id,
            "name": non_empty_text(payload.get("name")),
            "url": card_url,
            "due": non_empty_text(payload.get("due")),
        }),
        receipt_response: None,
    })
}

fn format_message_text(input: &MessageInput) -> String {
    let mut parts = Vec::with_capacity(3);
    if let Some(title) = &input.title {
        parts.push(format!("*{title}*"));
    }
    parts.push(input.text.clone());
    if let Some(url) = &input.url {
        parts.push(url.clone());
    }
    parts.join("\n")
}

fn execute_slack(
    input: &MessageInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let webhook = require_env(env, "SLACK_WEBHOOK_URL", "slack")?;
    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: &webhook,
            method: "POST",
            allowed_hosts: &["hooks.slack.com", "hooks.slack-gov.com"],
            headers: Vec::new(),
            body: Some(
                json!({
                    "text": format_message_text(input),
                    "unfurl_links": false,
                    "unfurl_media": false,
                })
                .to_string(),
            ),
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: COMPACT_MAX_RESPONSE_BYTES,
        },
    )?;
    let accepted = resp.body.is_null() || resp.body.as_str() == Some("ok") || resp.body.is_object();
    if !accepted {
        return Err(ProviderError::external(
            "slack_response_invalid",
            Some(resp.status),
            true,
        ));
    }
    Ok(ProviderExecutionResult {
        external_id: None,
        response: json!({
            "providerId": "slack",
            "action": "message.send",
            "delivered": true,
            "severity": input.severity,
            "status": resp.status,
        }),
        receipt_response: None,
    })
}

fn execute_teams(
    input: &MessageInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let webhook = require_env(env, "MICROSOFT_TEAMS_WEBHOOK_URL", "microsoft-teams")?;
    let color = match input.severity.as_str() {
        "success" => "good",
        "warning" => "warning",
        "critical" => "attention",
        _ => "accent",
    };
    let mut card_body = Vec::new();
    if let Some(title) = &input.title {
        card_body.push(json!({
            "type": "TextBlock",
            "text": title,
            "weight": "Bolder",
            "size": "Medium",
            "color": color,
        }));
    }
    card_body.push(json!({ "type": "TextBlock", "text": input.text, "wrap": true }));
    let actions = match &input.url {
        Some(url) => json!([{ "type": "Action.OpenUrl", "title": "Open ToonStudio", "url": url }]),
        None => json!([]),
    };
    let payload = json!({
        "type": "message",
        "attachments": [{
            "contentType": "application/vnd.microsoft.card.adaptive",
            "contentUrl": Value::Null,
            "content": {
                "$schema": "https://adaptivecards.io/schemas/adaptive-card.json",
                "type": "AdaptiveCard",
                "version": "1.5",
                "body": card_body,
                "actions": actions,
            },
        }],
    });
    let resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: &webhook,
            method: "POST",
            allowed_hosts: &[
                ".logic.azure.com",
                ".api.powerplatform.com",
                ".webhook.office.com",
                ".webhook.office365.com",
                "outlook.office.com",
            ],
            headers: Vec::new(),
            body: Some(payload.to_string()),
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: COMPACT_MAX_RESPONSE_BYTES,
        },
    )?;
    Ok(ProviderExecutionResult {
        external_id: None,
        response: json!({
            "providerId": "microsoft-teams",
            "action": "message.send",
            "delivered": true,
            "severity": input.severity,
            "status": resp.status,
        }),
        receipt_response: None,
    })
}

fn execute_zoom(
    input: &ZoomInput,
    env: EnvLookup<'_>,
    outbound: &dyn OutboundHttpClient,
) -> Result<ProviderExecutionResult, ProviderError> {
    let account_id = require_env(env, "ZOOM_ACCOUNT_ID", "zoom")?;
    let client_id = require_env(env, "ZOOM_CLIENT_ID", "zoom")?;
    let client_secret = require_env(env, "ZOOM_CLIENT_SECRET", "zoom")?;

    let mut token_url = Url::parse("https://zoom.us/oauth/token")
        .map_err(|_| ProviderError::external("external_url_invalid", None, false))?;
    token_url
        .query_pairs_mut()
        .append_pair("grant_type", "account_credentials")
        .append_pair("account_id", &account_id);
    let basic = format!(
        "Basic {}",
        base64_encode(format!("{client_id}:{client_secret}").as_bytes())
    );
    let token_resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: token_url.as_str(),
            method: "POST",
            allowed_hosts: &["zoom.us"],
            headers: vec![
                ("Authorization".into(), basic),
                (
                    "Content-Type".into(),
                    "application/x-www-form-urlencoded".into(),
                ),
            ],
            body: None,
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: COMPACT_MAX_RESPONSE_BYTES,
        },
    )?;
    let token_payload = as_object(
        &token_resp.body,
        "zoom_token_response_invalid",
        token_resp.status,
    )?;
    let Some(access_token) = non_empty_text(token_payload.get("access_token")) else {
        return Err(ProviderError::external(
            "zoom_token_response_invalid",
            Some(token_resp.status),
            false,
        ));
    };

    let meeting_url = format!(
        "https://api.zoom.us/v2/users/{}/meetings",
        percent_encode_component(&input.user_id)
    );
    let meeting_resp = request_external(
        outbound,
        ExternalHttpRequest {
            url: &meeting_url,
            method: "POST",
            allowed_hosts: &["api.zoom.us"],
            headers: vec![("Authorization".into(), format!("Bearer {access_token}"))],
            body: Some(
                json!({
                    "topic": input.topic,
                    "type": 2,
                    "start_time": input.start_time,
                    "duration": input.duration_minutes,
                    "timezone": input.timezone,
                    "agenda": input.agenda,
                    "settings": {
                        "waiting_room": input.waiting_room,
                        "join_before_host": false,
                        "mute_upon_entry": true,
                    },
                })
                .to_string(),
            ),
            timeout_ms: DEFAULT_TIMEOUT_MS,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
        },
    )?;
    let payload = as_object(
        &meeting_resp.body,
        "zoom_response_invalid",
        meeting_resp.status,
    )?;
    let Some(id) = number_or_string(payload.get("id")) else {
        return Err(ProviderError::external(
            "zoom_response_invalid",
            Some(meeting_resp.status),
            true,
        ));
    };
    let duration_minutes = payload
        .get("duration")
        .and_then(|v| {
            v.as_i64()
                .or_else(|| v.as_f64().filter(|f| f.is_finite()).map(|f| f as i64))
        })
        .unwrap_or(input.duration_minutes);
    Ok(ProviderExecutionResult {
        external_id: Some(id.clone()),
        response: json!({
            "providerId": "zoom",
            "action": "meeting.create",
            "id": id,
            "uuid": non_empty_text(payload.get("uuid")),
            "topic": non_empty_text(payload.get("topic")),
            "joinUrl": opt_public_url(payload.get("join_url")),
            "startTime": non_empty_text(payload.get("start_time")),
            "timezone": non_empty_text(payload.get("timezone")),
            "durationMinutes": duration_minutes,
        }),
        receipt_response: None,
    })
}
