#![forbid(unsafe_code)]
//! 외부 런타임 커넥터의 프로젝트 권한 조회 및 혼동된 대리인(CWE-441/862) 방지 운영자 허용 목록 정책.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Value};

use super::runtime_action_types::IntegrationRuntimeAction;
use super::runtime_connectors::{is_runtime_provider_id, RuntimeConnectorStatus};
use super::{
    is_pg17_enabled, is_valid_project_id, map_pg_rw_error, private_no_store_err, require_pg_rw,
    unavailable, validation_error, EnvLookup, IntegrationPlatformLedger,
};
use crate::pg_rw::{integration_platform as pg_ip, PgRwError};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) const INTEGRATION_RUNTIME_OPERATOR_GRANTS_ENV: &str =
    "INTEGRATION_RUNTIME_OPERATOR_GRANTS";
const MAXIMUM_GRANTS_BYTES: usize = 65_536;
const MAXIMUM_GRANT_ENTRIES: usize = 500;
const MAXIMUM_TARGETS_PER_GRANT: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct OperatorGrant {
    pub project_id: String,
    pub provider_id: String,
    pub targets: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct ParsedOperatorGrants {
    pub grants: Vec<OperatorGrant>,
    pub issue: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum OperatorAccessDecision {
    Allowed { basis: &'static str },
    Denied { code: &'static str, message: String },
}

fn rejected(issue: impl Into<String>) -> ParsedOperatorGrants {
    ParsedOperatorGrants {
        grants: Vec::new(),
        issue: Some(issue.into()),
    }
}

fn format_issue_with_path(path: &str) -> String {
    if path.is_empty() {
        "항목 형식이 올바르지 않습니다. 배열의 각 항목은 projectId, providerId, targets 만 가질 수 있습니다.".to_string()
    } else {
        format!("항목 형식이 올바르지 않습니다 ({path}). 배열의 각 항목은 projectId, providerId, targets 만 가질 수 있습니다.")
    }
}

/// `INTEGRATION_RUNTIME_OPERATOR_GRANTS` 환경 변수를 파싱한다.
/// 어떤 오류라도 모든 항목을 버려(fail-closed) 관리자 전용 상태로 닫는다.
pub(super) fn parse_operator_grants(raw: Option<&str>) -> ParsedOperatorGrants {
    let Some(raw) = raw else {
        return ParsedOperatorGrants {
            grants: Vec::new(),
            issue: None,
        };
    };
    if raw.trim().is_empty() {
        return ParsedOperatorGrants {
            grants: Vec::new(),
            issue: None,
        };
    }
    if raw.len() > MAXIMUM_GRANTS_BYTES {
        return rejected("값이 64KB 를 넘습니다.");
    }
    let Ok(value) = serde_json::from_str::<Value>(raw) else {
        return rejected("JSON 형식이 아닙니다.");
    };
    let Some(items) = value.as_array() else {
        return rejected(format_issue_with_path(""));
    };
    if items.len() > MAXIMUM_GRANT_ENTRIES {
        return rejected(format_issue_with_path(""));
    }

    let mut order: Vec<(String, String)> = Vec::new();
    let mut merged: HashMap<(String, String), Vec<String>> = HashMap::new();

    for (idx, item) in items.iter().enumerate() {
        let Some(obj) = item.as_object() else {
            return rejected(format_issue_with_path(&idx.to_string()));
        };
        for key in obj.keys() {
            if !matches!(key.as_str(), "projectId" | "providerId" | "targets") {
                return rejected(format_issue_with_path(&format!("{idx}.{key}")));
            }
        }
        let Some(project_id) = obj
            .get("projectId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 120)
        else {
            return rejected(format_issue_with_path(&format!("{idx}.projectId")));
        };
        let Some(provider_id) = obj
            .get("providerId")
            .and_then(Value::as_str)
            .filter(|s| is_runtime_provider_id(s))
        else {
            return rejected(format_issue_with_path(&format!("{idx}.providerId")));
        };
        let mut parsed_targets = Vec::new();
        if let Some(raw_targets) = obj.get("targets") {
            let Some(arr) = raw_targets.as_array() else {
                return rejected(format_issue_with_path(&format!("{idx}.targets")));
            };
            if arr.len() > MAXIMUM_TARGETS_PER_GRANT {
                return rejected(format_issue_with_path(&format!("{idx}.targets")));
            }
            for (t_idx, raw_target) in arr.iter().enumerate() {
                let Some(t) = raw_target
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && s.chars().count() <= 240)
                else {
                    return rejected(format_issue_with_path(&format!("{idx}.targets.{t_idx}")));
                };
                parsed_targets.push(t.to_string());
            }
        }

        let key = (project_id.to_string(), provider_id.to_string());
        if !merged.contains_key(&key) {
            order.push(key.clone());
        }
        let entry = merged.entry(key).or_default();
        for target in parsed_targets {
            if !entry.contains(&target) {
                entry.push(target);
            }
        }
    }

    let grants = order
        .into_iter()
        .map(|key| {
            let targets = merged.remove(&key).unwrap_or_default();
            OperatorGrant {
                project_id: key.0,
                provider_id: key.1,
                targets,
            }
        })
        .collect();
    ParsedOperatorGrants {
        grants,
        issue: None,
    }
}

fn is_uuid_like(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() == 32 {
        return bytes.iter().all(u8::is_ascii_hexdigit);
    }
    if bytes.len() == 36 {
        return bytes.iter().enumerate().all(|(idx, &b)| {
            if matches!(idx, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        });
    }
    // Also accept partial optional hyphens matching /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i
    let mut pos = 0_usize;
    for (group_idx, group_len) in [8_usize, 4, 4, 4, 12].into_iter().enumerate() {
        if group_idx > 0 && bytes.get(pos) == Some(&b'-') {
            pos += 1;
        }
        let Some(slice) = bytes.get(pos..pos + group_len) else {
            return false;
        };
        if !slice.iter().all(u8::is_ascii_hexdigit) {
            return false;
        }
        pos += group_len;
    }
    pos == bytes.len()
}

/// Notion·Linear UUID 는 하이픈 유무와 대소문자가 달라도 같은 객체로 정규화한다.
/// 그 외 ID(Figma 파일 키, Zoom 사용자 ID 등)는 대소문자를 그대로 구분한다.
fn normalize_target(provider_id: &str, value: &str) -> String {
    if matches!(provider_id, "notion" | "linear") && is_uuid_like(value) {
        value
            .chars()
            .filter(|&c| c != '-')
            .map(|c| c.to_ascii_lowercase())
            .collect()
    } else {
        value.to_string()
    }
}

struct OperatorTargetSelection<'a> {
    label: Option<&'static str>,
    values: Vec<&'a str>,
    updates_existing_object: bool,
}

fn select_operator_targets(request: &IntegrationRuntimeAction) -> OperatorTargetSelection<'_> {
    match request {
        IntegrationRuntimeAction::Notion(input) => OperatorTargetSelection {
            label: Some("데이터 소스"),
            values: vec![input.data_source_id.as_str()],
            updates_existing_object: input.page_id.is_some(),
        },
        IntegrationRuntimeAction::Linear(input) => OperatorTargetSelection {
            label: Some("팀"),
            values: vec![input.team_id.as_str()],
            updates_existing_object: input.issue_id.is_some(),
        },
        IntegrationRuntimeAction::Jira(input) => OperatorTargetSelection {
            label: Some("프로젝트 키"),
            values: vec![input.project_key.as_str()],
            updates_existing_object: input.issue_key.is_some(),
        },
        IntegrationRuntimeAction::Trello(input) => OperatorTargetSelection {
            label: Some("리스트"),
            values: vec![input.list_id.as_str()],
            updates_existing_object: input.card_id.is_some(),
        },
        IntegrationRuntimeAction::Figma(input) => OperatorTargetSelection {
            label: Some("파일"),
            values: vec![input.file_key.as_str()],
            updates_existing_object: false,
        },
        IntegrationRuntimeAction::Zoom(input) => OperatorTargetSelection {
            label: Some("사용자"),
            values: vec![input.user_id.as_str()],
            updates_existing_object: false,
        },
        IntegrationRuntimeAction::Slack(_)
        | IntegrationRuntimeAction::MicrosoftTeams(_)
        | IntegrationRuntimeAction::NaverDataLab(_)
        | IntegrationRuntimeAction::Wikidata(_)
        | IntegrationRuntimeAction::GoogleBooks(_) => OperatorTargetSelection {
            label: None,
            values: Vec::new(),
            updates_existing_object: false,
        },
    }
}

pub(super) struct IntegrationRuntimeAccessPolicy {
    grant_index: HashMap<String, HashMap<String, HashSet<String>>>,
    #[allow(dead_code)]
    pub configuration_issue: Option<String>,
}

impl IntegrationRuntimeAccessPolicy {
    pub(super) fn from_env(env: EnvLookup<'_>) -> Self {
        let raw = env(INTEGRATION_RUNTIME_OPERATOR_GRANTS_ENV);
        let parsed = parse_operator_grants(raw.as_deref());
        let mut grant_index: HashMap<String, HashMap<String, HashSet<String>>> = HashMap::new();
        for grant in parsed.grants {
            let providers = grant_index.entry(grant.project_id).or_default();
            let targets = providers.entry(grant.provider_id.clone()).or_default();
            for target in grant.targets {
                targets.insert(normalize_target(&grant.provider_id, &target));
            }
        }
        Self {
            grant_index,
            configuration_issue: parsed.issue,
        }
    }

    pub(super) fn authorize(
        &self,
        project_id: &str,
        request: &IntegrationRuntimeAction,
        connector: &RuntimeConnectorStatus,
        check_admin: impl FnOnce() -> bool,
    ) -> OperatorAccessDecision {
        if connector.execution_mode == "public-protocol" {
            return OperatorAccessDecision::Allowed {
                basis: "not-required",
            };
        }
        if check_admin() {
            return OperatorAccessDecision::Allowed {
                basis: "administrator",
            };
        }

        let name = connector.name;
        if self.grant_index.is_empty() {
            return OperatorAccessDecision::Denied {
                code: "operator_connector_admin_only",
                message: format!(
                    "{name} 연동은 운영자 계정의 인증 정보로 실행돼요. 관리자만 사용할 수 있고, 일반 프로젝트는 운영자가 허용 목록에 연결한 뒤에 사용할 수 있어요."
                ),
            };
        }
        let Some(allowed_targets) = self
            .grant_index
            .get(project_id)
            .and_then(|providers| providers.get(connector.provider_id))
        else {
            return OperatorAccessDecision::Denied {
                code: "operator_connector_project_not_allowed",
                message: format!(
                    "이 프로젝트는 {name} 연동 허용 목록에 연결되어 있지 않아요. 운영자에게 프로젝트 연결을 요청해 주세요."
                ),
            };
        };

        let selection = select_operator_targets(request);
        if selection.updates_existing_object {
            return OperatorAccessDecision::Denied {
                code: "operator_connector_object_update_admin_only",
                message: format!(
                    "{name}의 기존 항목을 ID로 수정하는 요청은 관리자만 실행할 수 있어요. 허용 목록으로 연결된 프로젝트에서는 새 항목 만들기만 쓸 수 있어요."
                ),
            };
        }
        for value in selection.values {
            if !allowed_targets.contains(&normalize_target(connector.provider_id, value)) {
                let label = selection.label.unwrap_or("대상");
                return OperatorAccessDecision::Denied {
                    code: "operator_connector_target_not_allowed",
                    message: format!(
                        "{name} 연동은 운영자가 이 프로젝트에 허용한 {label}만 사용할 수 있어요. 허용 목록에 없는 {label}에는 실행할 수 없어요."
                    ),
                };
            }
        }
        OperatorAccessDecision::Allowed {
            basis: "operator-grant",
        }
    }
}

fn map_operator_decision(
    decision: OperatorAccessDecision,
    provider_id: &str,
) -> Result<(), ApiError> {
    match decision {
        OperatorAccessDecision::Allowed { .. } => Ok(()),
        OperatorAccessDecision::Denied { code, message } => Err(private_no_store_err(ApiError::new(
            403,
            json!({
                "statusCode": 403,
                "error": "Forbidden",
                "code": code,
                "message": message,
                "providerId": provider_id,
            }),
        ))),
    }
}

pub(super) fn require_operator_credential_access_for_mode(
    state: &CoreState,
    ctx: &RequestContext,
    env: EnvLookup<'_>,
    project_id: &str,
    request: &IntegrationRuntimeAction,
    connector: &RuntimeConnectorStatus,
    pg17_enabled: bool,
) -> Result<(), ApiError> {
    let policy = IntegrationRuntimeAccessPolicy::from_env(env);
    if pg17_enabled && connector.execution_mode != "public-protocol" {
        let pool = require_pg_rw(state)?;
        let actor_user_id = ctx
            .auth_user
            .as_ref()
            .map(|s| s.user_id.as_str())
            .filter(|id| !id.is_empty())
            .ok_or_else(|| {
                private_no_store_err(ApiError::unauthorized(None, "로그인이 필요해요."))
            })?;
        let is_staff = match pg_ip::require_staff_role(pool, actor_user_id) {
            Ok(_) => true,
            Err(PgRwError::Forbidden(_)) => false,
            Err(err) => return Err(map_pg_rw_error(err)),
        };
        let decision = policy.authorize(project_id, request, connector, || is_staff);
        return map_operator_decision(decision, connector.provider_id);
    }
    let decision = policy.authorize(project_id, request, connector, || {
        // 관리자 조회 실패 시 관리자가 아닌 것으로 본다(fail-closed).
        state
            .domain_actor(ctx)
            .ok()
            .flatten()
            .is_some_and(|actor| actor.staff())
    });
    map_operator_decision(decision, connector.provider_id)
}

pub(super) fn require_operator_credential_access(
    state: &CoreState,
    ctx: &RequestContext,
    env: EnvLookup<'_>,
    project_id: &str,
    request: &IntegrationRuntimeAction,
    connector: &RuntimeConnectorStatus,
) -> Result<(), ApiError> {
    require_operator_credential_access_for_mode(
        state,
        ctx,
        env,
        project_id,
        request,
        connector,
        is_pg17_enabled(state),
    )
}

#[derive(Debug, Clone, Copy)]
struct ProjectAccessFlags {
    view: bool,
    edit: bool,
}

fn evaluate_access(
    actor_user_id: &str,
    owner_user_id: &str,
    member_role: Option<&str>,
    member_status: Option<&str>,
    accept_accepted_status: bool,
) -> ProjectAccessFlags {
    if actor_user_id.is_empty() || owner_user_id.is_empty() {
        return ProjectAccessFlags {
            view: false,
            edit: false,
        };
    }
    if actor_user_id == owner_user_id {
        return ProjectAccessFlags {
            view: true,
            edit: true,
        };
    }
    let active = match member_status {
        Some("active") => true,
        Some("accepted") if accept_accepted_status => true,
        _ => false,
    };
    if !active {
        return ProjectAccessFlags {
            view: false,
            edit: false,
        };
    }
    match member_role {
        Some("owner" | "admin" | "editor") => ProjectAccessFlags {
            view: true,
            edit: true,
        },
        Some("commenter" | "viewer") => ProjectAccessFlags {
            view: true,
            edit: false,
        },
        _ => ProjectAccessFlags {
            view: false,
            edit: false,
        },
    }
}

pub(super) fn require_project_access_for_mode(
    state: &CoreState,
    ledger: &Mutex<IntegrationPlatformLedger>,
    actor_user_id: &str,
    project_id: &str,
    write: bool,
    pg17_enabled: bool,
) -> Result<(), ApiError> {
    if pg17_enabled {
        let pool = require_pg_rw(state)?;
        if !is_valid_project_id(project_id) {
            return Err(private_no_store_err(validation_error(
                "projectId",
                "제작 프로젝트 식별자 형식이 올바르지 않아요.",
            )));
        }
        let access =
            pg_ip::check_project_access(pool, actor_user_id, project_id).map_err(map_pg_rw_error)?;
        if !access.view {
            return Err(private_no_store_err(ApiError::forbidden(
                "이 제작 프로젝트를 볼 권한이 없어요.",
            )));
        }
        if write && !access.edit {
            return Err(private_no_store_err(ApiError::forbidden(
                "프로젝트 편집 권한이 필요해요.",
            )));
        }
        return Ok(());
    }

    if !is_valid_project_id(project_id) {
        return Err(private_no_store_err(validation_error(
            "projectId",
            "제작 프로젝트 식별자 형식이 올바르지 않아요.",
        )));
    }

    let access = if let Some(pg) = &state.pg_read {
        let row = pg
            .query_opt(
                r#"
                SELECT
                  p."workId"::text,
                  w."userId"::text,
                  c."role"::text,
                  c."status"::text
                FROM public.production_project AS p
                LEFT JOIN public.creator_work AS w ON w."id" = p."workId"
                LEFT JOIN public.creator_work_collaborator AS c
                  ON c."workId" = w."id" AND c."userId" = $2
                WHERE p."id" = $1
                LIMIT 1
                "#,
                &[&project_id, &actor_user_id],
            )
            .map_err(|_| unavailable())?;
        let Some(row) = row else {
            return Err(ApiError::not_found("제작 프로젝트를 찾을 수 없어요."));
        };
        let owner_user_id: Option<String> = row.try_get(1).map_err(|_| unavailable())?;
        let member_role: Option<String> = row.try_get(2).map_err(|_| unavailable())?;
        let member_status: Option<String> = row.try_get(3).map_err(|_| unavailable())?;
        match owner_user_id.as_deref() {
            Some(owner) => evaluate_access(
                actor_user_id,
                owner,
                member_role.as_deref(),
                member_status.as_deref(),
                false,
            ),
            None => ProjectAccessFlags {
                view: false,
                edit: false,
            },
        }
    } else {
        let (linked_work_id, standalone_reg) = {
            let snapshot = run_ledger(state, ledger, true, |data| {
                let link = data.project_work_links.get(project_id).cloned();
                let reg = data.standalone_projects.get(project_id).cloned();
                Ok(json!({ "link": link, "reg": reg }))
            })?;
            let link = snapshot
                .get("link")
                .and_then(Value::as_str)
                .map(str::to_string);
            let reg = snapshot
                .get("reg")
                .filter(|v| !v.is_null())
                .and_then(|v| serde_json::from_value(v.clone()).ok());
            (link, reg)
        };

        let target_work_id = linked_work_id
            .as_deref()
            .or_else(|| {
                standalone_reg
                    .as_ref()
                    .map(|r: &super::StandaloneProjectRegistration| r.work_id.as_str())
            })
            .unwrap_or(project_id);

        let work_access = {
            let guard = state
                .creator_studio
                .inner
                .read()
                .map_err(|_| unavailable())?;
            guard.works.get(target_work_id).map(|work| {
                let member = guard
                    .team_members
                    .get(&work.id)
                    .and_then(|list| list.iter().find(|m| m.user_id == actor_user_id));
                evaluate_access(
                    actor_user_id,
                    &work.author_id,
                    member.map(|m| m.role.as_str()),
                    member.map(|m| m.status.as_str()),
                    true,
                )
            })
        };

        match work_access {
            Some(flags) => flags,
            None => match standalone_reg {
                Some(reg) => {
                    let member = reg.members.get(actor_user_id);
                    evaluate_access(
                        actor_user_id,
                        &reg.owner_user_id,
                        member.map(|m| m.role.as_str()),
                        member.map(|m| m.status.as_str()),
                        true,
                    )
                }
                None => return Err(ApiError::not_found("제작 프로젝트를 찾을 수 없어요.")),
            },
        }
    };

    if !access.view {
        return Err(private_no_store_err(ApiError::forbidden(
            "이 제작 프로젝트를 볼 권한이 없어요.",
        )));
    }
    if write && !access.edit {
        return Err(private_no_store_err(ApiError::forbidden(
            "프로젝트 편집 권한이 필요해요.",
        )));
    }
    Ok(())
}

pub(super) fn require_project_access(
    state: &CoreState,
    ledger: &Mutex<IntegrationPlatformLedger>,
    actor_user_id: &str,
    project_id: &str,
    write: bool,
) -> Result<(), ApiError> {
    require_project_access_for_mode(
        state,
        ledger,
        actor_user_id,
        project_id,
        write,
        is_pg17_enabled(state),
    )
}
