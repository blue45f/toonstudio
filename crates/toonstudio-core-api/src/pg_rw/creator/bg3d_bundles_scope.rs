#![forbid(unsafe_code)]
//! `studio-bg3d-bundle` 제한 편집(`studio_scoped_write`) 순수 범위·공정·권한 평가 헬퍼.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use crate::crypto::parse_iso8601_ms;

fn scope_order(kind: &str) -> Option<u8> {
    match kind {
        "project" => Some(0),
        "season" => Some(1),
        "episode" => Some(2),
        "scene" => Some(3),
        "scroll-segment" => Some(4),
        "cut" => Some(5),
        "layer-group" | "asset" | "deliverable" => Some(6),
        _ => None,
    }
}

pub(crate) fn scope_contains(container: &Value, candidate: &Value) -> bool {
    let (Some(ck), Some(cid)) = (
        container.get("kind").and_then(Value::as_str),
        container.get("id").and_then(Value::as_str),
    ) else {
        return false;
    };
    let (Some(tk), Some(tid)) = (
        candidate.get("kind").and_then(Value::as_str),
        candidate.get("id").and_then(Value::as_str),
    ) else {
        return false;
    };
    if scope_order(ck).is_none() || scope_order(tk).is_none() {
        return false;
    }
    if ck == tk && cid == tid {
        return true;
    }
    candidate
        .get("ancestors")
        .and_then(Value::as_array)
        .is_some_and(|anc| {
            anc.iter().any(|a| {
                a.get("kind").and_then(Value::as_str) == Some(ck)
                    && a.get("id").and_then(Value::as_str) == Some(cid)
            })
        })
}

fn role_group_ids(role_id: &str) -> &'static [&'static str] {
    match role_id {
        "story" => &["story-notes", "dialogue-draft", "review-annotation"],
        "adaptation" => &["story-notes", "dialogue-draft", "storyboard", "panel-frame"],
        "associate-writer" => &["story-notes", "dialogue-draft"],
        "storyboard" => &[
            "storyboard",
            "panel-frame",
            "camera-guide",
            "dialogue-draft",
            "balloon",
        ],
        "background" => &["background-3d", "background-line", "background-tone", "camera-guide"],
        "background-assistant" => &["background-3d", "background-line", "background-tone"],
        "line-art" => &["main-lineart", "assistant-line", "storyboard"],
        "line-assistant" => &["assistant-line"],
        "flat-color-assistant" => &["flat-color", "color-mask"],
        "shading-assistant" => &["shading"],
        "effect-assistant" => &["fx-overlay", "sfx-typography"],
        "lettering" => &["balloon", "dialogue-text", "sfx-typography"],
        "lettering-assistant" => &["balloon", "sfx-typography"],
        "editor" => &["review-annotation", "dialogue-draft", "dialogue-text"],
        "creator" => &[
            "story-notes",
            "dialogue-draft",
            "storyboard",
            "panel-frame",
            "camera-guide",
            "background-3d",
            "background-line",
            "background-tone",
            "main-lineart",
            "assistant-line",
            "flat-color",
            "color-mask",
            "shading",
            "fx-overlay",
            "balloon",
            "dialogue-text",
            "sfx-typography",
            "review-annotation",
        ],
        _ => &[],
    }
}

fn group_stage_id(group_id: &str) -> Option<&'static str> {
    match group_id {
        "story-notes" | "dialogue-draft" => Some("story-script"),
        "storyboard" | "panel-frame" | "camera-guide" => Some("storyboard-conte"),
        "background-3d" | "background-line" | "background-tone" => Some("bg3d-spatial"),
        "main-lineart" | "assistant-line" => Some("line-art-ink"),
        "flat-color" | "color-mask" => Some("flat-color-mask"),
        "shading" | "fx-overlay" => Some("shading-fx-post"),
        "balloon" | "dialogue-text" | "sfx-typography" => Some("lettering-sfx"),
        "review-annotation" => Some("pd-editorial-review"),
        _ => None,
    }
}

fn is_terminal_task_status(status: &str) -> bool {
    matches!(
        status,
        "conditionally-approved" | "approved" | "done" | "cancelled" | "out-of-scope"
    )
}

pub(crate) fn controlled_target_ids(pipeline: Option<&Value>) -> BTreeSet<String> {
    let mut set = BTreeSet::new();
    let Some(p) = pipeline.filter(|v| v.get("enabled").and_then(Value::as_bool) == Some(true))
    else {
        return set;
    };
    if let Some(mappings) = p.get("groupMappings").and_then(Value::as_array) {
        for m in mappings {
            if let Some(ids) = m.get("targetIds").and_then(Value::as_array) {
                for id in ids.iter().filter_map(Value::as_str) {
                    set.insert(id.to_string());
                }
            }
        }
    }
    set
}

fn frozen_target_ids(pipeline: &Value, aggregate: &Value) -> BTreeSet<String> {
    let mut frozen = BTreeSet::new();
    if pipeline.get("enabled").and_then(Value::as_bool) != Some(true) {
        return frozen;
    }
    let approved = pipeline.get("approvedAt").is_some_and(|v| !v.is_null());
    let frozen_stages: BTreeSet<&str> = pipeline
        .get("frozenStageIds")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let stage_tasks: BTreeMap<&str, &str> = pipeline
        .get("stageTasks")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|e| {
                    Some((
                        e.get("stageId").and_then(Value::as_str)?,
                        e.get("taskId").and_then(Value::as_str)?,
                    ))
                })
                .collect()
        })
        .unwrap_or_default();
    let task_status: BTreeMap<&str, &str> = aggregate
        .get("tasks")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|t| {
                    Some((
                        t.get("id").and_then(Value::as_str)?,
                        t.get("status").and_then(Value::as_str)?,
                    ))
                })
                .collect()
        })
        .unwrap_or_default();
    if let Some(mappings) = pipeline.get("groupMappings").and_then(Value::as_array) {
        for m in mappings {
            let Some(gid) = m.get("groupId").and_then(Value::as_str) else {
                continue;
            };
            let stage = group_stage_id(gid);
            let stage_frozen = approved || stage.is_some_and(|s| frozen_stages.contains(s));
            let task_terminal = stage
                .and_then(|s| stage_tasks.get(s))
                .and_then(|tid| task_status.get(tid))
                .is_none_or(|st| is_terminal_task_status(st));
            if stage_frozen || task_terminal {
                if let Some(ids) = m.get("targetIds").and_then(Value::as_array) {
                    for id in ids.iter().filter_map(Value::as_str) {
                        frozen.insert(id.to_string());
                    }
                }
            }
        }
    }
    if stage_tasks
        .get("pd-editorial-review")
        .and_then(|tid| task_status.get(tid))
        .is_some_and(|st| matches!(*st, "approved" | "done"))
    {
        frozen.extend(controlled_target_ids(Some(pipeline)));
    }
    frozen
}

pub(crate) fn grant_is_current(
    grant: &Value,
    targets: &[Value],
    aggregate: &Value,
    actor_id: &str,
    now_ms: i64,
) -> bool {
    if !grant.get("revokedAt").is_none_or(Value::is_null)
        || grant.get("actorUserId").and_then(Value::as_str) != Some(actor_id)
    {
        return false;
    }
    let Some(project_id) = aggregate.get("projectId").and_then(Value::as_str) else {
        return false;
    };
    if grant.get("productionProjectId").and_then(Value::as_str) != Some(project_id) {
        return false;
    }
    let window_ok = |item: &Value| -> bool {
        let starts_ok = item
            .get("startsAt")
            .and_then(Value::as_str)
            .and_then(parse_iso8601_ms)
            .is_some_and(|s| s <= now_ms);
        let ends_ok = match item.get("endsAt") {
            None | Some(Value::Null) => true,
            Some(Value::String(s)) => parse_iso8601_ms(s).is_some_and(|e| e > now_ms),
            _ => false,
        };
        starts_ok && ends_ok
    };
    if !window_ok(grant) {
        return false;
    }
    let assignment_id = grant.get("assignmentId").and_then(Value::as_str).unwrap_or("");
    let task_id = grant.get("taskId").and_then(Value::as_str).unwrap_or("");
    let roles: Vec<&Value> = aggregate
        .get("assignments")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter(|r| r.get("id").and_then(Value::as_str) == Some(assignment_id))
                .collect()
        })
        .unwrap_or_default();
    if roles.len() != 1 {
        return false;
    }
    let role = roles[0];
    if role.get("projectId").and_then(Value::as_str) != Some(project_id)
        || role.get("status").and_then(Value::as_str) != Some("active")
        || !window_ok(role)
    {
        return false;
    }
    let party_id = role.get("partyId").and_then(Value::as_str).unwrap_or("");
    let party_ok = aggregate
        .get("parties")
        .and_then(Value::as_array)
        .is_some_and(|arr| {
            arr.iter().any(|p| {
                p.get("id").and_then(Value::as_str) == Some(party_id)
                    && p.get("status").and_then(Value::as_str) == Some("active")
                    && p.get("accountUserId").and_then(Value::as_str) == Some(actor_id)
            })
        });
    if !party_ok {
        return false;
    }
    let tasks: Vec<&Value> = aggregate
        .get("tasks")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter(|t| t.get("id").and_then(Value::as_str) == Some(task_id))
                .collect()
        })
        .unwrap_or_default();
    if tasks.len() != 1 {
        return false;
    }
    let task = tasks[0];
    if task.get("projectId").and_then(Value::as_str) != Some(project_id)
        || task
            .get("status")
            .and_then(Value::as_str)
            .is_none_or(is_terminal_task_status)
    {
        return false;
    }
    let proj_scope = json!({ "kind": "project", "id": project_id, "ancestors": [] });
    let (Some(task_scope), Some(role_scope)) = (task.get("scope"), role.get("scope")) else {
        return false;
    };
    let Some(tids) = grant.get("targetIds").and_then(Value::as_array) else {
        return false;
    };
    !tids.is_empty()
        && tids.iter().all(|tid_val| {
            let Some(tid) = tid_val.as_str() else {
                return false;
            };
            let matches: Vec<&Value> = targets
                .iter()
                .filter(|t| t.pointer("/definition/id").and_then(Value::as_str) == Some(tid))
                .collect();
            if matches.len() != 1 {
                return false;
            }
            let target = matches[0];
            let Some(scope) = target.pointer("/definition/scope") else {
                return false;
            };
            target.get("revokedAt").is_none_or(Value::is_null)
                && target
                    .pointer("/definition/productionProjectId")
                    .and_then(Value::as_str)
                    == Some(project_id)
                && scope_contains(&proj_scope, scope)
                && scope_contains(task_scope, scope)
                && scope_contains(role_scope, scope)
        })
}

pub(crate) fn permitted_grant_target_ids(
    pipeline: Option<&Value>,
    grant: &Value,
    aggregate: &Value,
) -> Vec<String> {
    let raw_ids: Vec<String> = grant
        .get("targetIds")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect())
        .unwrap_or_default();
    let Some(p) = pipeline.filter(|v| v.get("enabled").and_then(Value::as_bool) == Some(true))
    else {
        return raw_ids;
    };
    let controlled = controlled_target_ids(Some(p));
    let frozen = frozen_target_ids(p, aggregate);
    let active_stage = p.get("activeStageId").and_then(Value::as_str).unwrap_or("");
    let approved = p.get("approvedAt").is_some_and(|v| !v.is_null());
    let stage_is_frozen = p
        .get("frozenStageIds")
        .and_then(Value::as_array)
        .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(active_stage)));
    let current_task_id = p
        .get("stageTasks")
        .and_then(Value::as_array)
        .and_then(|a| {
            a.iter().find_map(|st| {
                (st.get("stageId").and_then(Value::as_str) == Some(active_stage))
                    .then(|| st.get("taskId").and_then(Value::as_str))
                    .flatten()
            })
        })
        .unwrap_or("");
    let grant_task = grant.get("taskId").and_then(Value::as_str).unwrap_or("");
    let grant_assign = grant.get("assignmentId").and_then(Value::as_str).unwrap_or("");
    let current_assignment = aggregate
        .get("tasks")
        .and_then(Value::as_array)
        .and_then(|a| a.iter().find(|t| t.get("id").and_then(Value::as_str) == Some(current_task_id)))
        .and_then(|t| t.get("assignmentIds").and_then(Value::as_array))
        .is_some_and(|ids| ids.iter().any(|v| v.as_str() == Some(grant_assign)));
    let allowed_groups: BTreeSet<&str> = p
        .get("roleBindings")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter(|b| b.get("assignmentId").and_then(Value::as_str) == Some(grant_assign))
                .filter_map(|b| b.get("roleId").and_then(Value::as_str))
                .flat_map(role_group_ids)
                .copied()
                .collect()
        })
        .unwrap_or_default();
    let mut pipeline_ok = BTreeSet::new();
    if !approved && !stage_is_frozen && grant_task == current_task_id {
        if let Some(mappings) = p.get("groupMappings").and_then(Value::as_array) {
            for m in mappings {
                let Some(gid) = m.get("groupId").and_then(Value::as_str) else {
                    continue;
                };
                if allowed_groups.contains(gid) && group_stage_id(gid) == Some(active_stage) {
                    if let Some(ids) = m.get("targetIds").and_then(Value::as_array) {
                        for id in ids.iter().filter_map(Value::as_str) {
                            pipeline_ok.insert(id);
                        }
                    }
                }
            }
        }
    }
    raw_ids
        .into_iter()
        .filter(|id| {
            !controlled.contains(id)
                || (current_assignment && pipeline_ok.contains(id.as_str()) && !frozen.contains(id))
        })
        .collect()
}
