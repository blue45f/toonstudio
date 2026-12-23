#![forbid(unsafe_code)]
//! 외부 런타임 커넥터 11종 입력 구조체, 액션 열거형 및 정규 JSON 직렬화.

use serde_json::{json, Map, Value};

#[derive(Debug, Clone)]
pub(super) struct NotionInput {
    pub data_source_id: String,
    pub page_id: Option<String>,
    pub title: String,
    pub description: String,
    pub description_property: String,
    pub title_property: String,
    pub status: Option<String>,
    pub status_property: String,
    pub due_date: Option<String>,
    pub due_property: String,
}

#[derive(Debug, Clone)]
pub(super) struct LinearInput {
    pub team_id: String,
    pub issue_id: Option<String>,
    pub title: String,
    pub description: String,
    pub state_id: Option<String>,
    pub assignee_id: Option<String>,
    pub due_date: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct JiraInput {
    pub project_key: String,
    pub issue_key: Option<String>,
    pub issue_type: String,
    pub title: String,
    pub description: String,
    pub due_date: Option<String>,
    pub assignee_account_id: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct TrelloInput {
    pub list_id: String,
    pub card_id: Option<String>,
    pub title: String,
    pub description: String,
    pub due_at: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct MessageInput {
    pub title: Option<String>,
    pub text: String,
    pub url: Option<String>,
    pub severity: String,
}

#[derive(Debug, Clone)]
pub(super) struct FigmaInput {
    pub file_key: String,
    pub node_ids: Vec<String>,
    pub include_images: bool,
}

#[derive(Debug, Clone)]
pub(super) struct ZoomInput {
    pub user_id: String,
    pub topic: String,
    pub start_time: String,
    pub duration_minutes: i64,
    pub timezone: String,
    pub agenda: String,
    pub waiting_room: bool,
}

#[derive(Debug, Clone)]
pub(super) struct NaverKeywordGroup {
    pub group_name: String,
    pub keywords: Vec<String>,
}

#[derive(Debug, Clone)]
pub(super) struct NaverDataLabInput {
    pub start_date: String,
    pub end_date: String,
    pub time_unit: String,
    pub keyword_groups: Vec<NaverKeywordGroup>,
    pub device: Option<String>,
    pub gender: Option<String>,
    pub ages: Option<Vec<String>>,
}

#[derive(Debug, Clone)]
pub(super) struct WikidataInput {
    pub query: String,
    pub language: String,
    pub limit: usize,
}

#[derive(Debug, Clone)]
pub(super) struct GoogleBooksInput {
    pub query: String,
    pub language: Option<String>,
    pub max_results: usize,
}

#[derive(Debug, Clone)]
pub(super) enum IntegrationRuntimeAction {
    Notion(NotionInput),
    Linear(LinearInput),
    Jira(JiraInput),
    Trello(TrelloInput),
    Slack(MessageInput),
    MicrosoftTeams(MessageInput),
    Figma(FigmaInput),
    Zoom(ZoomInput),
    NaverDataLab(NaverDataLabInput),
    Wikidata(WikidataInput),
    GoogleBooks(GoogleBooksInput),
}

impl IntegrationRuntimeAction {
    pub(super) fn provider_id(&self) -> &'static str {
        match self {
            Self::Notion(_) => "notion",
            Self::Linear(_) => "linear",
            Self::Jira(_) => "jira",
            Self::Trello(_) => "trello",
            Self::Slack(_) => "slack",
            Self::MicrosoftTeams(_) => "microsoft-teams",
            Self::Figma(_) => "figma",
            Self::Zoom(_) => "zoom",
            Self::NaverDataLab(_) => "naver-datalab",
            Self::Wikidata(_) => "wikidata",
            Self::GoogleBooks(_) => "google-books",
        }
    }

    pub(super) fn action_name(&self) -> &'static str {
        match self {
            Self::Notion(_) | Self::Linear(_) | Self::Jira(_) | Self::Trello(_) => "task.upsert",
            Self::Slack(_) | Self::MicrosoftTeams(_) => "message.send",
            Self::Figma(_) => "design.inspect",
            Self::Zoom(_) => "meeting.create",
            Self::NaverDataLab(_) | Self::Wikidata(_) | Self::GoogleBooks(_) => "trends.read",
        }
    }

    pub(super) fn to_canonical_value(&self) -> Value {
        fn put_opt(input: &mut Map<String, Value>, k: &str, v: &Option<String>) {
            if let Some(s) = v {
                input.insert(k.into(), json!(s));
            }
        }
        let mut input = Map::new();
        match self {
            Self::Notion(v) => {
                input.insert("dataSourceId".into(), json!(v.data_source_id));
                put_opt(&mut input, "pageId", &v.page_id);
                input.insert("title".into(), json!(v.title));
                input.insert("description".into(), json!(v.description));
                input.insert("descriptionProperty".into(), json!(v.description_property));
                input.insert("titleProperty".into(), json!(v.title_property));
                put_opt(&mut input, "status", &v.status);
                input.insert("statusProperty".into(), json!(v.status_property));
                put_opt(&mut input, "dueDate", &v.due_date);
                input.insert("dueProperty".into(), json!(v.due_property));
            }
            Self::Linear(v) => {
                input.insert("teamId".into(), json!(v.team_id));
                put_opt(&mut input, "issueId", &v.issue_id);
                input.insert("title".into(), json!(v.title));
                input.insert("description".into(), json!(v.description));
                put_opt(&mut input, "stateId", &v.state_id);
                put_opt(&mut input, "assigneeId", &v.assignee_id);
                put_opt(&mut input, "dueDate", &v.due_date);
            }
            Self::Jira(v) => {
                input.insert("projectKey".into(), json!(v.project_key));
                put_opt(&mut input, "issueKey", &v.issue_key);
                input.insert("issueType".into(), json!(v.issue_type));
                input.insert("title".into(), json!(v.title));
                input.insert("description".into(), json!(v.description));
                put_opt(&mut input, "dueDate", &v.due_date);
                put_opt(&mut input, "assigneeAccountId", &v.assignee_account_id);
            }
            Self::Trello(v) => {
                input.insert("listId".into(), json!(v.list_id));
                put_opt(&mut input, "cardId", &v.card_id);
                input.insert("title".into(), json!(v.title));
                input.insert("description".into(), json!(v.description));
                put_opt(&mut input, "dueAt", &v.due_at);
            }
            Self::Slack(v) | Self::MicrosoftTeams(v) => {
                put_opt(&mut input, "title", &v.title);
                input.insert("text".into(), json!(v.text));
                put_opt(&mut input, "url", &v.url);
                input.insert("severity".into(), json!(v.severity));
            }
            Self::Figma(v) => {
                input.insert("fileKey".into(), json!(v.file_key));
                input.insert("nodeIds".into(), json!(v.node_ids));
                input.insert("includeImages".into(), json!(v.include_images));
            }
            Self::Zoom(v) => {
                input.insert("userId".into(), json!(v.user_id));
                input.insert("topic".into(), json!(v.topic));
                input.insert("startTime".into(), json!(v.start_time));
                input.insert("durationMinutes".into(), json!(v.duration_minutes));
                input.insert("timezone".into(), json!(v.timezone));
                input.insert("agenda".into(), json!(v.agenda));
                input.insert("waitingRoom".into(), json!(v.waiting_room));
            }
            Self::NaverDataLab(v) => {
                input.insert("startDate".into(), json!(v.start_date));
                input.insert("endDate".into(), json!(v.end_date));
                input.insert("timeUnit".into(), json!(v.time_unit));
                input.insert(
                    "keywordGroups".into(),
                    json!(v
                        .keyword_groups
                        .iter()
                        .map(|g| json!({ "groupName": g.group_name, "keywords": g.keywords }))
                        .collect::<Vec<_>>()),
                );
                put_opt(&mut input, "device", &v.device);
                put_opt(&mut input, "gender", &v.gender);
                if let Some(a) = &v.ages {
                    input.insert("ages".into(), json!(a));
                }
            }
            Self::Wikidata(v) => {
                input.insert("query".into(), json!(v.query));
                input.insert("language".into(), json!(v.language));
                input.insert("limit".into(), json!(v.limit));
            }
            Self::GoogleBooks(v) => {
                input.insert("query".into(), json!(v.query));
                put_opt(&mut input, "language", &v.language);
                input.insert("maxResults".into(), json!(v.max_results));
            }
        }
        json!({
            "providerId": self.provider_id(),
            "action": self.action_name(),
            "input": Value::Object(input),
        })
    }
}

#[derive(Debug, Clone)]
pub(super) struct RuntimeExecuteInput {
    pub project_id: String,
    pub mutation_id: String,
    pub dry_run: bool,
    pub request: IntegrationRuntimeAction,
}

#[derive(Debug, Clone)]
pub(super) struct ReceiptQuery {
    pub project_id: String,
    pub limit: usize,
}
