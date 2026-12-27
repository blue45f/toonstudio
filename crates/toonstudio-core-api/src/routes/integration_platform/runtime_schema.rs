#![forbid(unsafe_code)]
//! 외부 런타임 커넥터 엄격한 실행·영수증 조회 DTO 파서 및 스키마 검증기.

use serde_json::{Map, Value};

use super::runtime_action_types::{
    FigmaInput, GoogleBooksInput, IntegrationRuntimeAction, JiraInput, LinearInput, MessageInput,
    NaverDataLabInput, NaverKeywordGroup, NotionInput, ReceiptQuery, RuntimeExecuteInput,
    TrelloInput, WikidataInput, ZoomInput,
};
use super::{
    is_valid_https_url, is_valid_local_date, parse_json_object, parse_strict_iso8601_ms,
    validation_error,
};
use crate::http_types::HttpRequest;
use crate::pg_rw::integration_platform::is_rfc_uuid_lower;
use crate::security_middleware::ApiError;

fn check_strict_keys(
    map: &Map<String, Value>,
    allowed: &[&str],
    pfx: &str,
) -> Result<(), ApiError> {
    for key in map.keys() {
        if !allowed.contains(&key.as_str()) {
            let p = if pfx.is_empty() {
                key.clone()
            } else {
                format!("{pfx}.{key}")
            };
            return Err(validation_error(&p, &format!("Unknown key: {key}")));
        }
    }
    Ok(())
}

fn req_str(
    map: &Map<String, Value>,
    key: &str,
    min: usize,
    max: usize,
    pfx: &str,
) -> Result<String, ApiError> {
    let path = if pfx.is_empty() {
        key.to_string()
    } else {
        format!("{pfx}.{key}")
    };
    let Some(raw) = map.get(key).and_then(Value::as_str) else {
        return Err(validation_error(&path, "Expected a string."));
    };
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len < min || len > max {
        return Err(validation_error(
            &path,
            &format!("Length must be {min}..={max}."),
        ));
    }
    Ok(trimmed.to_string())
}

fn opt_str(
    map: &Map<String, Value>,
    key: &str,
    min: usize,
    max: usize,
    pfx: &str,
) -> Result<Option<String>, ApiError> {
    match map.get(key) {
        None => Ok(None),
        Some(_) => req_str(map, key, min, max, pfx).map(Some),
    }
}

fn def_str(
    map: &Map<String, Value>,
    key: &str,
    min: usize,
    max: usize,
    default: &str,
    pfx: &str,
) -> Result<String, ApiError> {
    match map.get(key) {
        None => Ok(default.to_string()),
        Some(_) => req_str(map, key, min, max, pfx),
    }
}

fn opt_local_date(
    map: &Map<String, Value>,
    key: &str,
    pfx: &str,
) -> Result<Option<String>, ApiError> {
    match map.get(key) {
        None => Ok(None),
        Some(Value::String(s)) if is_valid_local_date(s) => Ok(Some(s.clone())),
        _ => Err(validation_error(
            &format!("{pfx}.{key}"),
            "Expected YYYY-MM-DD local date.",
        )),
    }
}

fn req_int(
    map: &Map<String, Value>,
    key: &str,
    min: i64,
    max: i64,
    pfx: &str,
) -> Result<i64, ApiError> {
    let path = format!("{pfx}.{key}");
    let Some(val) = map.get(key).and_then(Value::as_i64) else {
        return Err(validation_error(&path, "Expected an integer."));
    };
    if val < min || val > max {
        return Err(validation_error(
            &path,
            &format!("Integer must be {min}..={max}."),
        ));
    }
    Ok(val)
}

fn def_bool(
    map: &Map<String, Value>,
    key: &str,
    default: bool,
    pfx: &str,
) -> Result<bool, ApiError> {
    let path = if pfx.is_empty() {
        key.to_string()
    } else {
        format!("{pfx}.{key}")
    };
    match map.get(key) {
        None => Ok(default),
        Some(Value::Bool(b)) => Ok(*b),
        _ => Err(validation_error(&path, "Expected a boolean.")),
    }
}

fn is_valid_jira_project_key(raw: &str) -> bool {
    let b = raw.as_bytes();
    !b.is_empty()
        && b[0].is_ascii_uppercase()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || *c == b'_')
}

fn is_valid_jira_issue_key(raw: &str) -> bool {
    raw.split_once('-').is_some_and(|(prefix, num)| {
        is_valid_jira_project_key(prefix)
            && !num.is_empty()
            && num.bytes().all(|b| b.is_ascii_digit())
    })
}

fn is_valid_lang_tag(raw: &str) -> bool {
    (2..=12).contains(&raw.len()) && raw.bytes().all(|b| b.is_ascii_alphabetic() || b == b'-')
}

fn validate_path_segment_id(raw: &str, field_path: &str, message: &str) -> Result<(), ApiError> {
    if raw == "."
        || raw == ".."
        || raw.contains('/')
        || raw.contains('\\')
        || raw.bytes().any(|b| b <= 0x1f || b == 0x7f)
    {
        return Err(validation_error(field_path, message));
    }
    Ok(())
}

fn parse_message_input(m: &Map<String, Value>) -> Result<MessageInput, ApiError> {
    check_strict_keys(m, &["title", "text", "url", "severity"], "request.input")?;
    let title = opt_str(m, "title", 1, 160, "request.input")?;
    let text = req_str(m, "text", 1, 4_000, "request.input")?;
    let url = match m.get("url") {
        None => None,
        Some(Value::String(s)) if is_valid_https_url(s, 2_048) => Some(s.clone()),
        _ => {
            return Err(validation_error(
                "request.input.url",
                "Only HTTPS links are allowed.",
            ))
        }
    };
    let severity = def_str(m, "severity", 1, 20, "info", "request.input")?;
    if !matches!(
        severity.as_str(),
        "info" | "success" | "warning" | "critical"
    ) {
        return Err(validation_error(
            "request.input.severity",
            "Invalid severity.",
        ));
    }
    Ok(MessageInput {
        title,
        text,
        url,
        severity,
    })
}

fn parse_naver_datalab_input(m: &Map<String, Value>) -> Result<NaverDataLabInput, ApiError> {
    let pfx = "request.input";
    check_strict_keys(
        m,
        &[
            "startDate",
            "endDate",
            "timeUnit",
            "keywordGroups",
            "device",
            "gender",
            "ages",
        ],
        pfx,
    )?;
    let start_date = opt_local_date(m, "startDate", pfx)?
        .ok_or_else(|| validation_error("request.input.startDate", "startDate is required."))?;
    let end_date = opt_local_date(m, "endDate", pfx)?
        .ok_or_else(|| validation_error("request.input.endDate", "endDate is required."))?;
    let time_unit = req_str(m, "timeUnit", 1, 16, pfx)?;
    if !matches!(time_unit.as_str(), "date" | "week" | "month") {
        return Err(validation_error(
            "request.input.timeUnit",
            "Invalid timeUnit.",
        ));
    }
    let Some(raw_groups) = m
        .get("keywordGroups")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty() && a.len() <= 5)
    else {
        return Err(validation_error(
            "request.input.keywordGroups",
            "keywordGroups must have 1..=5 items.",
        ));
    };
    let mut keyword_groups = Vec::with_capacity(raw_groups.len());
    for (gi, g) in raw_groups.iter().enumerate() {
        let gp = format!("request.input.keywordGroups.{gi}");
        let go = g
            .as_object()
            .ok_or_else(|| validation_error(&gp, "keywordGroup must be an object."))?;
        check_strict_keys(go, &["groupName", "keywords"], &gp)?;
        let group_name = req_str(go, "groupName", 1, 100, &gp)?;
        let Some(kw_arr) = go
            .get("keywords")
            .and_then(Value::as_array)
            .filter(|a| !a.is_empty() && a.len() <= 20)
        else {
            return Err(validation_error(
                &format!("{gp}.keywords"),
                "keywords must have 1..=20 items.",
            ));
        };
        let mut keywords = Vec::with_capacity(kw_arr.len());
        for (ki, kw) in kw_arr.iter().enumerate() {
            let s = kw
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 100)
                .ok_or_else(|| {
                    validation_error(&format!("{gp}.keywords.{ki}"), "Invalid keyword.")
                })?;
            keywords.push(s.to_string());
        }
        keyword_groups.push(NaverKeywordGroup {
            group_name,
            keywords,
        });
    }
    let device = opt_str(m, "device", 1, 4, pfx)?;
    if device.as_deref().is_some_and(|d| !matches!(d, "pc" | "mo")) {
        return Err(validation_error("request.input.device", "Invalid device."));
    }
    let gender = opt_str(m, "gender", 1, 4, pfx)?;
    if gender.as_deref().is_some_and(|g| !matches!(g, "m" | "f")) {
        return Err(validation_error("request.input.gender", "Invalid gender."));
    }
    let ages = match m.get("ages") {
        None => None,
        Some(Value::Array(arr)) if arr.len() <= 11 => {
            let mut out = Vec::with_capacity(arr.len());
            for (ai, item) in arr.iter().enumerate() {
                let s = item
                    .as_str()
                    .filter(|s| {
                        matches!(
                            *s,
                            "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "11"
                        )
                    })
                    .ok_or_else(|| {
                        validation_error(&format!("request.input.ages.{ai}"), "Invalid age band.")
                    })?;
                out.push(s.to_string());
            }
            Some(out)
        }
        _ => {
            return Err(validation_error(
                "request.input.ages",
                "Invalid ages array.",
            ))
        }
    };
    Ok(NaverDataLabInput {
        start_date,
        end_date,
        time_unit,
        keyword_groups,
        device,
        gender,
        ages,
    })
}

pub(super) fn parse_runtime_action(raw: &Value) -> Result<IntegrationRuntimeAction, ApiError> {
    let obj = raw
        .as_object()
        .ok_or_else(|| validation_error("request", "request must be an object."))?;
    check_strict_keys(obj, &["providerId", "action", "input"], "request")?;
    let provider_id = obj
        .get("providerId")
        .and_then(Value::as_str)
        .ok_or_else(|| validation_error("request.providerId", "Invalid providerId."))?;
    let action = obj
        .get("action")
        .and_then(Value::as_str)
        .ok_or_else(|| validation_error("request.action", "Invalid action."))?;
    let m = obj
        .get("input")
        .and_then(Value::as_object)
        .ok_or_else(|| validation_error("request.input", "request.input must be an object."))?;
    let pfx = "request.input";

    match (provider_id, action) {
        ("notion", "task.upsert") => {
            check_strict_keys(
                m,
                &[
                    "dataSourceId",
                    "pageId",
                    "title",
                    "description",
                    "descriptionProperty",
                    "titleProperty",
                    "status",
                    "statusProperty",
                    "dueDate",
                    "dueProperty",
                ],
                pfx,
            )?;
            let page_id = opt_str(m, "pageId", 1, 240, pfx)?;
            if let Some(ref pid) = page_id {
                validate_path_segment_id(pid, "request.input.pageId", "Invalid Notion pageId.")?;
            }
            Ok(IntegrationRuntimeAction::Notion(NotionInput {
                data_source_id: req_str(m, "dataSourceId", 1, 240, pfx)?,
                page_id,
                title: req_str(m, "title", 1, 240, pfx)?,
                description: def_str(m, "description", 0, 10_000, "", pfx)?,
                description_property: def_str(
                    m,
                    "descriptionProperty",
                    1,
                    120,
                    "Description",
                    pfx,
                )?,
                title_property: def_str(m, "titleProperty", 1, 120, "Name", pfx)?,
                status: opt_str(m, "status", 1, 120, pfx)?,
                status_property: def_str(m, "statusProperty", 1, 120, "Status", pfx)?,
                due_date: opt_local_date(m, "dueDate", pfx)?,
                due_property: def_str(m, "dueProperty", 1, 120, "Due", pfx)?,
            }))
        }
        ("linear", "task.upsert") => {
            check_strict_keys(
                m,
                &[
                    "teamId",
                    "issueId",
                    "title",
                    "description",
                    "stateId",
                    "assigneeId",
                    "dueDate",
                ],
                pfx,
            )?;
            Ok(IntegrationRuntimeAction::Linear(LinearInput {
                team_id: req_str(m, "teamId", 1, 240, pfx)?,
                issue_id: opt_str(m, "issueId", 1, 240, pfx)?,
                title: req_str(m, "title", 1, 240, pfx)?,
                description: def_str(m, "description", 0, 10_000, "", pfx)?,
                state_id: opt_str(m, "stateId", 1, 240, pfx)?,
                assignee_id: opt_str(m, "assigneeId", 1, 240, pfx)?,
                due_date: opt_local_date(m, "dueDate", pfx)?,
            }))
        }
        ("jira", "task.upsert") => {
            check_strict_keys(
                m,
                &[
                    "projectKey",
                    "issueKey",
                    "issueType",
                    "title",
                    "description",
                    "dueDate",
                    "assigneeAccountId",
                ],
                pfx,
            )?;
            let project_key = req_str(m, "projectKey", 1, 32, pfx)?;
            if !is_valid_jira_project_key(&project_key) {
                return Err(validation_error(
                    "request.input.projectKey",
                    "Invalid Jira projectKey.",
                ));
            }
            let issue_key = opt_str(m, "issueKey", 1, 64, pfx)?;
            if issue_key
                .as_deref()
                .is_some_and(|k| !is_valid_jira_issue_key(k))
            {
                return Err(validation_error(
                    "request.input.issueKey",
                    "Invalid Jira issueKey.",
                ));
            }
            Ok(IntegrationRuntimeAction::Jira(JiraInput {
                project_key,
                issue_key,
                issue_type: def_str(m, "issueType", 1, 80, "Task", pfx)?,
                title: req_str(m, "title", 1, 240, pfx)?,
                description: def_str(m, "description", 0, 10_000, "", pfx)?,
                due_date: opt_local_date(m, "dueDate", pfx)?,
                assignee_account_id: opt_str(m, "assigneeAccountId", 1, 240, pfx)?,
            }))
        }
        ("trello", "task.upsert") => {
            check_strict_keys(
                m,
                &["listId", "cardId", "title", "description", "dueAt"],
                pfx,
            )?;
            let due_at = match m.get("dueAt") {
                None => None,
                Some(Value::String(s)) if parse_strict_iso8601_ms(s).is_some() => Some(s.clone()),
                _ => {
                    return Err(validation_error(
                        "request.input.dueAt",
                        "Invalid ISO-8601 datetime.",
                    ))
                }
            };
            let card_id = opt_str(m, "cardId", 1, 240, pfx)?;
            if let Some(ref cid) = card_id {
                validate_path_segment_id(cid, "request.input.cardId", "Invalid Trello cardId.")?;
            }
            Ok(IntegrationRuntimeAction::Trello(TrelloInput {
                list_id: req_str(m, "listId", 1, 240, pfx)?,
                card_id,
                title: req_str(m, "title", 1, 240, pfx)?,
                description: def_str(m, "description", 0, 10_000, "", pfx)?,
                due_at,
            }))
        }
        ("slack", "message.send") => Ok(IntegrationRuntimeAction::Slack(parse_message_input(m)?)),
        ("microsoft-teams", "message.send") => Ok(IntegrationRuntimeAction::MicrosoftTeams(
            parse_message_input(m)?,
        )),
        ("figma", "design.inspect") => {
            check_strict_keys(m, &["fileKey", "nodeIds", "includeImages"], pfx)?;
            let file_key = req_str(m, "fileKey", 8, 240, pfx)?;
            if !file_key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            {
                return Err(validation_error(
                    "request.input.fileKey",
                    "Invalid Figma fileKey.",
                ));
            }
            let node_ids = match m.get("nodeIds") {
                None => Vec::new(),
                Some(Value::Array(arr)) if arr.len() <= 20 => {
                    let mut out = Vec::with_capacity(arr.len());
                    for (i, item) in arr.iter().enumerate() {
                        let s = item
                            .as_str()
                            .map(str::trim)
                            .filter(|s| !s.is_empty() && s.chars().count() <= 120)
                            .ok_or_else(|| {
                                validation_error(
                                    &format!("request.input.nodeIds.{i}"),
                                    "Invalid nodeId.",
                                )
                            })?;
                        out.push(s.to_string());
                    }
                    out
                }
                _ => {
                    return Err(validation_error(
                        "request.input.nodeIds",
                        "nodeIds may contain at most 20 items.",
                    ))
                }
            };
            Ok(IntegrationRuntimeAction::Figma(FigmaInput {
                file_key,
                node_ids,
                include_images: def_bool(m, "includeImages", false, pfx)?,
            }))
        }
        ("zoom", "meeting.create") => {
            check_strict_keys(
                m,
                &[
                    "userId",
                    "topic",
                    "startTime",
                    "durationMinutes",
                    "timezone",
                    "agenda",
                    "waitingRoom",
                ],
                pfx,
            )?;
            let start_time = m
                .get("startTime")
                .and_then(Value::as_str)
                .filter(|s| parse_strict_iso8601_ms(s).is_some())
                .ok_or_else(|| validation_error("request.input.startTime", "Invalid startTime."))?;
            let user_id = def_str(m, "userId", 1, 240, "me", pfx)?;
            validate_path_segment_id(&user_id, "request.input.userId", "Invalid Zoom userId.")?;
            Ok(IntegrationRuntimeAction::Zoom(ZoomInput {
                user_id,
                topic: req_str(m, "topic", 1, 240, pfx)?,
                start_time: start_time.to_string(),
                duration_minutes: req_int(m, "durationMinutes", 5, 1_440, pfx)?,
                timezone: def_str(m, "timezone", 1, 80, "Asia/Seoul", pfx)?,
                agenda: def_str(m, "agenda", 0, 2_000, "", pfx)?,
                waiting_room: def_bool(m, "waitingRoom", true, pfx)?,
            }))
        }
        ("naver-datalab", "trends.read") => Ok(IntegrationRuntimeAction::NaverDataLab(
            parse_naver_datalab_input(m)?,
        )),
        ("wikidata", "trends.read") => {
            check_strict_keys(m, &["query", "language", "limit"], pfx)?;
            let query = req_str(m, "query", 1, 240, pfx)?;
            let language = def_str(m, "language", 2, 12, "ko", pfx)?;
            if !is_valid_lang_tag(&language) {
                return Err(validation_error(
                    "request.input.language",
                    "Invalid language tag.",
                ));
            }
            let limit = match m.get("limit") {
                None => 10,
                Some(_) => req_int(m, "limit", 1, 20, pfx)? as usize,
            };
            Ok(IntegrationRuntimeAction::Wikidata(WikidataInput {
                query,
                language,
                limit,
            }))
        }
        ("google-books", "trends.read") => {
            check_strict_keys(m, &["query", "language", "maxResults"], pfx)?;
            let query = req_str(m, "query", 1, 240, pfx)?;
            let language = opt_str(m, "language", 2, 12, pfx)?;
            if language.as_deref().is_some_and(|l| !is_valid_lang_tag(l)) {
                return Err(validation_error(
                    "request.input.language",
                    "Invalid language tag.",
                ));
            }
            let max_results = match m.get("maxResults") {
                None => 10,
                Some(_) => req_int(m, "maxResults", 1, 20, pfx)? as usize,
            };
            Ok(IntegrationRuntimeAction::GoogleBooks(GoogleBooksInput {
                query,
                language,
                max_results,
            }))
        }
        _ => Err(validation_error(
            "request.action",
            "Provider and action combination is not supported.",
        )),
    }
}

pub(super) fn parse_execute_input(req: &HttpRequest) -> Result<RuntimeExecuteInput, ApiError> {
    let body = parse_json_object(req)?;
    check_strict_keys(
        &body,
        &["projectId", "mutationId", "dryRun", "confirm", "request"],
        "",
    )?;
    let project_id = req_str(&body, "projectId", 1, 120, "")?;
    let mutation_id = body
        .get("mutationId")
        .and_then(Value::as_str)
        .filter(|s| is_rfc_uuid_lower(s))
        .ok_or_else(|| {
            validation_error("mutationId", "mutationId must be a lowercase RFC UUID.")
        })?;
    let dry_run = def_bool(&body, "dryRun", true, "")?;
    let confirm = def_bool(&body, "confirm", false, "")?;
    if !dry_run && !confirm {
        return Err(validation_error(
            "confirm",
            "Live external execution requires explicit confirmation.",
        ));
    }
    let raw_request = body
        .get("request")
        .ok_or_else(|| validation_error("request", "request is required."))?;
    Ok(RuntimeExecuteInput {
        project_id,
        mutation_id: mutation_id.to_string(),
        dry_run,
        request: parse_runtime_action(raw_request)?,
    })
}

pub(super) fn parse_receipt_query(req: &HttpRequest) -> Result<ReceiptQuery, ApiError> {
    for (key, values) in &req.query {
        if !matches!(key.as_str(), "projectId" | "limit") {
            return Err(validation_error(
                key,
                &format!("Unknown query parameter: {key}"),
            ));
        }
        if values.len() > 1 {
            return Err(validation_error(
                key,
                "Duplicate query parameter is not allowed.",
            ));
        }
    }
    let raw_pid = req
        .query_first("projectId")
        .map(str::trim)
        .ok_or_else(|| validation_error("projectId", "projectId is required."))?;
    if raw_pid.is_empty() || raw_pid.chars().count() > 120 {
        return Err(validation_error(
            "projectId",
            "projectId length must be 1..=120.",
        ));
    }
    let limit = match req.query_first("limit").map(str::trim) {
        None => 30,
        Some(raw) => {
            let parsed = raw.parse::<i64>().map_err(|_| {
                validation_error("limit", "limit must be an integer between 1 and 100.")
            })?;
            if !(1..=100).contains(&parsed) {
                return Err(validation_error(
                    "limit",
                    "limit must be between 1 and 100.",
                ));
            }
            parsed as usize
        }
    };
    Ok(ReceiptQuery {
        project_id: raw_pid.to_string(),
        limit,
    })
}
