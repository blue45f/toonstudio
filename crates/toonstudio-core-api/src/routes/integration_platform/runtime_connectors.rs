#![forbid(unsafe_code)]
//! 외부 런타임 커넥터(11종) 식별자·메타데이터·환경 구성 상태 및 예제 입력 정의.

use serde_json::{json, Value};

use super::{env_non_empty, EnvLookup};

pub(super) const INTEGRATION_RUNTIME_PROVIDER_IDS: [&str; 11] = [
    "notion",
    "linear",
    "jira",
    "trello",
    "slack",
    "microsoft-teams",
    "figma",
    "zoom",
    "naver-datalab",
    "wikidata",
    "google-books",
];

pub(super) fn is_runtime_provider_id(id: &str) -> bool {
    INTEGRATION_RUNTIME_PROVIDER_IDS.contains(&id)
}

#[derive(Debug, Clone)]
pub(super) struct RuntimeConnectorStatus {
    pub provider_id: &'static str,
    pub name: &'static str,
    pub action: &'static str,
    pub category: &'static str,
    pub configured: bool,
    pub missing_configuration_count: usize,
    pub writes_external_state: bool,
    pub execution_mode: &'static str,
    pub summary: &'static str,
    pub example_input: Value,
}

impl RuntimeConnectorStatus {
    pub(super) fn to_json(&self) -> Value {
        json!({
            "providerId": self.provider_id,
            "name": self.name,
            "action": self.action,
            "category": self.category,
            "configured": self.configured,
            "missingConfigurationCount": self.missing_configuration_count,
            "writesExternalState": self.writes_external_state,
            "executionMode": self.execution_mode,
            "summary": self.summary,
            "exampleInput": self.example_input,
        })
    }
}

struct ConnectorMeta {
    provider_id: &'static str,
    name: &'static str,
    action: &'static str,
    category: &'static str,
    writes_external_state: bool,
    execution_mode: &'static str,
    requirements: &'static [&'static [&'static str]],
    summary: &'static str,
}

const CONNECTOR_METAS: [ConnectorMeta; 11] = [
    ConnectorMeta {
        provider_id: "notion",
        name: "Notion",
        action: "task.upsert",
        category: "work-management",
        writes_external_state: true,
        execution_mode: "operator-token",
        requirements: &[&["NOTION_API_TOKEN"]],
        summary: "Create or update a task page in an explicitly shared Notion data source.",
    },
    ConnectorMeta {
        provider_id: "linear",
        name: "Linear",
        action: "task.upsert",
        category: "work-management",
        writes_external_state: true,
        execution_mode: "operator-token",
        requirements: &[&["LINEAR_API_TOKEN"]],
        summary: "Create or update a production issue in a selected Linear team.",
    },
    ConnectorMeta {
        provider_id: "jira",
        name: "Jira Cloud",
        action: "task.upsert",
        category: "work-management",
        writes_external_state: true,
        execution_mode: "operator-token",
        requirements: &[&["JIRA_BASE_URL"], &["JIRA_EMAIL"], &["JIRA_API_TOKEN"]],
        summary: "Create or update a Jira Cloud issue using an API token, never a password.",
    },
    ConnectorMeta {
        provider_id: "trello",
        name: "Trello",
        action: "task.upsert",
        category: "work-management",
        writes_external_state: true,
        execution_mode: "operator-token",
        requirements: &[
            &["TRELLO_ACCESS_TOKEN", "TRELLO_API_KEY"],
            &["TRELLO_ACCESS_TOKEN", "TRELLO_TOKEN"],
        ],
        summary: "Create or update a production card in an approved Trello list.",
    },
    ConnectorMeta {
        provider_id: "slack",
        name: "Slack",
        action: "message.send",
        category: "communication",
        writes_external_state: true,
        execution_mode: "operator-webhook",
        requirements: &[&["SLACK_WEBHOOK_URL"]],
        summary: "Send a bounded project notification through an app-based incoming webhook.",
    },
    ConnectorMeta {
        provider_id: "microsoft-teams",
        name: "Microsoft Teams",
        action: "message.send",
        category: "communication",
        writes_external_state: true,
        execution_mode: "operator-webhook",
        requirements: &[&["MICROSOFT_TEAMS_WEBHOOK_URL"]],
        summary:
            "Send a bounded Adaptive Card through an operator-configured Teams workflow webhook.",
    },
    ConnectorMeta {
        provider_id: "figma",
        name: "Figma",
        action: "design.inspect",
        category: "creation",
        writes_external_state: false,
        execution_mode: "operator-token",
        requirements: &[&["FIGMA_ACCESS_TOKEN"]],
        summary: "Read a file or selected nodes and return a source-preserving handoff summary.",
    },
    ConnectorMeta {
        provider_id: "zoom",
        name: "Zoom",
        action: "meeting.create",
        category: "communication",
        writes_external_state: true,
        execution_mode: "operator-token",
        requirements: &[
            &["ZOOM_ACCOUNT_ID"],
            &["ZOOM_CLIENT_ID"],
            &["ZOOM_CLIENT_SECRET"],
        ],
        summary: "Create a scheduled review meeting with server-to-server OAuth and return only the attendee URL.",
    },
    ConnectorMeta {
        provider_id: "naver-datalab",
        name: "Naver DataLab",
        action: "trends.read",
        category: "data",
        writes_external_state: false,
        execution_mode: "operator-token",
        requirements: &[&["NAVER_CLIENT_ID"], &["NAVER_CLIENT_SECRET"]],
        summary: "Read dated search-interest ratios as a separate, attributed insight signal.",
    },
    ConnectorMeta {
        provider_id: "wikidata",
        name: "Wikidata",
        action: "trends.read",
        category: "data",
        writes_external_state: false,
        execution_mode: "public-protocol",
        requirements: &[],
        summary: "Search public entities for attributed adaptation and creator metadata candidates.",
    },
    ConnectorMeta {
        provider_id: "google-books",
        name: "Google Books",
        action: "trends.read",
        category: "data",
        writes_external_state: false,
        execution_mode: "public-protocol",
        requirements: &[],
        summary:
            "Search public book metadata without treating it as an authoritative rights record.",
    },
];

fn example_input_for(provider_id: &str) -> Value {
    match provider_id {
        "notion" => json!({
            "dataSourceId": "replace-with-data-source-id",
            "title": "Episode 12 lettering review",
            "description": "Review the approved lettering revision.",
            "titleProperty": "Name",
            "descriptionProperty": "Description",
            "status": "In progress",
            "statusProperty": "Status",
            "dueDate": "2026-10-02",
            "dueProperty": "Due",
        }),
        "linear" => json!({
            "teamId": "replace-with-team-id",
            "title": "Episode 12 final QA",
            "description": "Validate export, credits and publish package.",
            "dueDate": "2026-10-02",
        }),
        "jira" => json!({
            "projectKey": "WEBTOON",
            "issueType": "Task",
            "title": "Episode 12 final QA",
            "description": "Validate export, credits and publish package.",
            "dueDate": "2026-10-02",
        }),
        "trello" => json!({
            "listId": "replace-with-list-id",
            "title": "Episode 12 final QA",
            "description": "Validate export, credits and publish package.",
            "dueAt": "2026-10-02T18:00:00+09:00",
        }),
        "slack" | "microsoft-teams" => json!({
            "title": "Review requested",
            "text": "Episode 12 is ready for review.",
            "url": "https://www.toonstudio.cloud/production",
            "severity": "info",
        }),
        "figma" => json!({
            "fileKey": "replace-with-file-key",
            "nodeIds": [],
            "includeImages": false,
        }),
        "zoom" => json!({
            "userId": "me",
            "topic": "Episode 12 review",
            "startTime": "2026-10-02T14:00:00+09:00",
            "durationMinutes": 60,
            "timezone": "Asia/Seoul",
            "agenda": "Review lettering, tone and publish readiness.",
            "waitingRoom": true,
        }),
        "naver-datalab" => json!({
            "startDate": "2026-09-01",
            "endDate": "2026-09-25",
            "timeUnit": "date",
            "keywordGroups": [{ "groupName": "작품명", "keywords": ["작품명", "작품명 웹툰"] }],
        }),
        "wikidata" => json!({ "query": "나 혼자만 레벨업", "language": "ko", "limit": 10 }),
        "google-books" => {
            json!({ "query": "나 혼자만 레벨업", "language": "ko", "maxResults": 10 })
        }
        _ => crate::http_types::json_empty_object(),
    }
}

pub(super) fn connector_statuses(env: EnvLookup<'_>) -> Vec<RuntimeConnectorStatus> {
    CONNECTOR_METAS
        .iter()
        .map(|meta| {
            let missing = meta
                .requirements
                .iter()
                .filter(|group| !group.iter().any(|key| env_non_empty(env, key).is_some()))
                .count();
            RuntimeConnectorStatus {
                provider_id: meta.provider_id,
                name: meta.name,
                action: meta.action,
                category: meta.category,
                configured: missing == 0,
                missing_configuration_count: missing,
                writes_external_state: meta.writes_external_state,
                execution_mode: meta.execution_mode,
                summary: meta.summary,
                example_input: example_input_for(meta.provider_id),
            }
        })
        .collect()
}

pub(super) fn connector_status(
    provider_id: &str,
    env: EnvLookup<'_>,
) -> Option<RuntimeConnectorStatus> {
    connector_statuses(env)
        .into_iter()
        .find(|item| item.provider_id == provider_id)
}
