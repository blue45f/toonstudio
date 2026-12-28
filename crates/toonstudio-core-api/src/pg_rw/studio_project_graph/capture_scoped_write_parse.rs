#![forbid(unsafe_code)]
//! `studio-project-graph` 검수 캡처 제한 편집(`writeContext`) 순수 스키마·계약 파서.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::pg_rw::studio_project_graph::{
    require_sha256_hex, require_uuid_any, CollaborationAccess,
};
use crate::pg_rw::studio_project_library::parse_iso8601_offset_ms;

const MAX_LIST_LEN: usize = 100_000;
const MAX_POLICY_VERSION: i64 = 2_147_483_647;
const MAX_SAFE_INT: i64 = 9_007_199_254_740_991;


const PRODUCTION_SCOPE_KINDS: [(&str, u8); 9] = [
    ("project", 0), ("season", 1), ("episode", 2), ("scene", 3),
    ("scroll-segment", 4), ("cut", 5), ("layer-group", 6), ("asset", 6), ("deliverable", 6),
];
pub(super) const TERMINAL_TASK_STATUSES: [&str; 5] = [
    "conditionally-approved", "approved", "done", "cancelled", "out-of-scope",
];
const PIPELINE_STAGES: [(&str, &[&str]); 8] = [
    ("story-script", &["story-notes", "dialogue-draft"]),
    ("storyboard-conte", &["storyboard", "panel-frame", "camera-guide"]),
    ("bg3d-spatial", &["background-3d", "background-line", "background-tone"]),
    ("line-art-ink", &["main-lineart", "assistant-line"]),
    ("flat-color-mask", &["flat-color", "color-mask"]),
    ("shading-fx-post", &["shading", "fx-overlay"]),
    ("lettering-sfx", &["balloon", "dialogue-text", "sfx-typography"]),
    ("pd-editorial-review", &["review-annotation"]),
];
const ALL_PIPELINE_GROUPS: [&str; 18] = [
    "story-notes", "dialogue-draft", "storyboard", "panel-frame", "camera-guide",
    "background-3d", "background-line", "background-tone", "main-lineart", "assistant-line",
    "flat-color", "color-mask", "shading", "fx-overlay", "balloon", "dialogue-text",
    "sfx-typography", "review-annotation",
];
const PIPELINE_ROLES: [(&str, &[&str]); 15] = [
    ("story", &["story-notes", "dialogue-draft", "review-annotation"]),
    ("adaptation", &["story-notes", "dialogue-draft", "storyboard", "panel-frame"]),
    ("associate-writer", &["story-notes", "dialogue-draft"]),
    ("storyboard", &["storyboard", "panel-frame", "camera-guide", "dialogue-draft", "balloon"]),
    ("background", &["background-3d", "background-line", "background-tone", "camera-guide"]),
    ("background-assistant", &["background-3d", "background-line", "background-tone"]),
    ("line-art", &["main-lineart", "assistant-line", "storyboard"]),
    ("line-assistant", &["assistant-line"]),
    ("flat-color-assistant", &["flat-color", "color-mask"]),
    ("shading-assistant", &["shading"]),
    ("effect-assistant", &["fx-overlay", "sfx-typography"]),
    ("lettering", &["balloon", "dialogue-text", "sfx-typography"]),
    ("lettering-assistant", &["balloon", "sfx-typography"]),
    ("editor", &["review-annotation", "dialogue-draft", "dialogue-text"]),
    ("creator", &ALL_PIPELINE_GROUPS),
];


#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopeRef {
    pub kind: String,
    pub id: String,
    pub ancestors: Vec<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopedWriteContext {
    pub policy_version: i64,
    pub grant_ids: Vec<String>,
    pub has_creations: bool,
    pub has_restorations: bool,
}

#[derive(Debug, Clone)]
pub struct ScopedTarget {
    pub id: String,
    pub production_project_id: String,
    pub scope: ScopeRef,
    pub page_id: String,
    pub revoked_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ScopedGrant {
    pub id: String,
    pub actor_user_id: String,
    pub assignment_id: String,
    pub task_id: String,
    pub production_project_id: String,
    pub target_ids: Vec<String>,
    pub starts_at_ms: i64,
    pub ends_at_ms: Option<i64>,
    pub revoked_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RolePipelineState {
    pub enabled: bool,
    pub production_project_id: String,
    pub role_bindings: Vec<(String, String)>,
    pub group_mappings: Vec<(String, Vec<String>)>,
    pub stage_tasks: BTreeMap<String, String>,
    pub active_stage_id: String,
    pub frozen_stage_ids: BTreeSet<String>,
    pub approved_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct StoredScopedPolicy {
    pub policy_version: i64,
    pub targets: Vec<ScopedTarget>,
    pub grants: Vec<ScopedGrant>,
    pub role_pipeline: Option<RolePipelineState>,
}

#[derive(Debug, Clone)]
pub struct ProductionParty {
    pub id: String,
    pub account_user_id: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone)]
pub struct ProductionAssignment {
    pub id: String,
    pub project_id: String,
    pub party_id: String,
    pub scope: ScopeRef,
    pub starts_at_ms: i64,
    pub ends_at_ms: Option<i64>,
    pub status: String,
}

#[derive(Debug, Clone)]
pub struct ProductionTask {
    pub id: String,
    pub project_id: String,
    pub scope: ScopeRef,
    pub status: String,
    pub assignment_ids: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct ProductionAggregate {
    pub project_id: String,
    pub work_id: String,
    pub revision: i64,
    pub parties: Vec<ProductionParty>,
    pub assignments: Vec<ProductionAssignment>,
    pub tasks: Vec<ProductionTask>,
}

#[derive(Debug, Clone)]
pub struct AuthorizedCaptureSource {
    pub owner_user_id: String,
    pub revision: i32,
    pub doc: Value,
    pub access: CollaborationAccess,
}

#[derive(Debug, Clone)]
pub struct DraftRoomState {
    pub status: String,
    pub owner_user_id: String,
    pub expires_at_ms: Option<i64>,
}

fn is_ascii_id(s: &str, allow_slash_at: bool) -> bool {
    let b = s.as_bytes();
    if b.is_empty() || b.len() > 160 || !b[0].is_ascii_alphanumeric() {
        return false;
    }
    b.iter().all(|&c| {
        c.is_ascii_alphanumeric()
            || matches!(c, b'.' | b'_' | b':' | b'-')
            || (allow_slash_at && matches!(c, b'@' | b'/'))
    })
}

pub(crate) fn is_identity(s: &str) -> bool {
    is_ascii_id(s, true)
}

fn is_production_identity(s: &str) -> bool {
    is_ascii_id(s, false)
}

fn exact_keys(obj: &serde_json::Map<String, Value>, keys: &[&str]) -> bool {
    obj.len() == keys.len() && keys.iter().all(|k| obj.contains_key(*k))
}

fn int_in(v: Option<&Value>, min: i64, max: i64) -> Option<i64> {
    v.and_then(Value::as_i64).filter(|&n| (min..=max).contains(&n))
}

fn opt_offset_ts(v: Option<&Value>) -> Option<Option<String>> {
    match v {
        Some(Value::Null) => Some(None),
        Some(Value::String(s)) => parse_iso8601_offset_ms(s).map(|_| Some(s.clone())),
        _ => None,
    }
}

fn scope_order(kind: &str) -> Option<u8> {
    PRODUCTION_SCOPE_KINDS.iter().find(|(k, _)| *k == kind).map(|(_, o)| *o)
}

pub(super) fn stage_for_group(group_id: &str) -> Option<&'static str> {
    PIPELINE_STAGES.iter().find(|(_, groups)| groups.contains(&group_id)).map(|(s, _)| *s)
}

pub(super) fn groups_for_role(role_id: &str) -> Option<&'static [&'static str]> {
    PIPELINE_ROLES.iter().find(|(r, _)| *r == role_id).map(|(_, g)| *g)
}

pub fn parse_scope_ref(v: &Value) -> Option<ScopeRef> {
    let o = v.as_object()?;
    if !exact_keys(o, &["kind", "id", "ancestors"]) {
        return None;
    }
    let kind = o.get("kind")?.as_str()?;
    let self_order = scope_order(kind)?;
    let id = o.get("id")?.as_str()?;
    if !is_production_identity(id) {
        return None;
    }
    let anc_arr = o.get("ancestors")?.as_array()?;
    if anc_arr.len() > 8 {
        return None;
    }
    let mut ancestors = Vec::with_capacity(anc_arr.len());
    let mut seen = BTreeSet::new();
    let mut prev_order: i16 = -1;
    for item in anc_arr {
        let ao = item.as_object()?;
        if !exact_keys(ao, &["kind", "id"]) {
            return None;
        }
        let ak = ao.get("kind")?.as_str()?;
        let aid = ao.get("id")?.as_str()?;
        if ak == "deliverable" || !is_production_identity(aid) {
            return None;
        }
        let a_order = i16::from(scope_order(ak)?);
        if !seen.insert((ak, aid)) || a_order <= prev_order || a_order >= i16::from(self_order) {
            return None;
        }
        prev_order = a_order;
        ancestors.push((ak.to_string(), aid.to_string()));
    }
    Some(ScopeRef { kind: kind.to_string(), id: id.to_string(), ancestors })
}

pub fn scope_contains(container: &ScopeRef, candidate: &ScopeRef) -> bool {
    (container.kind == candidate.kind && container.id == candidate.id)
        || candidate.ancestors.iter().any(|(k, id)| k == &container.kind && id == &container.id)
}

pub(super) fn project_scope(project_id: &str) -> Option<ScopeRef> {
    is_production_identity(project_id).then(|| ScopeRef {
        kind: "project".into(),
        id: project_id.into(),
        ancestors: Vec::new(),
    })
}

fn parse_entity_list(v: &Value, with_target: bool) -> Option<usize> {
    let arr = v.as_array()?;
    if arr.len() > MAX_LIST_LEN {
        return None;
    }
    let mut seen = BTreeSet::new();
    for item in arr {
        let o = item.as_object()?;
        let expected: &[&str] = if with_target { &["kind", "id", "targetId"] } else { &["kind", "id"] };
        if !exact_keys(o, expected) {
            return None;
        }
        let kind = o.get("kind")?.as_str()?;
        if !matches!(kind, "element" | "stroke" | "group" | "surface") {
            return None;
        }
        let id = o.get("id")?.as_str()?;
        if !is_identity(id) {
            return None;
        }
        let tid = if with_target {
            let t = o.get("targetId")?.as_str()?;
            if !is_identity(t) {
                return None;
            }
            if kind == "group" { t } else { "" }
        } else {
            ""
        };
        if !seen.insert((kind, id, tid)) {
            return None;
        }
    }
    Some(arr.len())
}

fn parse_unique_ids(v: &Value, min_len: usize, max_len: usize) -> Option<Vec<String>> {
    let arr = v.as_array()?;
    if arr.len() < min_len || arr.len() > max_len {
        return None;
    }
    let mut out = Vec::with_capacity(arr.len());
    let mut seen = BTreeSet::new();
    for item in arr {
        let s = item.as_str()?;
        if !is_identity(s) || !seen.insert(s) {
            return None;
        }
        out.push(s.to_string());
    }
    Some(out)
}

/// `StudioScopedWriteContextSchema` 정본 검증기.
pub fn parse_write_context(v: &Value) -> Option<ScopedWriteContext> {
    let o = v.as_object()?;
    if !exact_keys(o, &["version", "policyVersion", "grantIds", "creations", "restorations"]) {
        return None;
    }
    if int_in(o.get("version"), 1, 1)? != 1 {
        return None;
    }
    let policy_version = int_in(o.get("policyVersion"), 1, MAX_POLICY_VERSION)?;
    let grant_ids = parse_unique_ids(o.get("grantIds")?, 1, MAX_LIST_LEN)?;
    let creations_len = parse_entity_list(o.get("creations")?, true)?;
    let restorations_len = parse_entity_list(o.get("restorations")?, true)?;
    Some(ScopedWriteContext {
        policy_version,
        grant_ids,
        has_creations: creations_len > 0,
        has_restorations: restorations_len > 0,
    })
}

pub(super) fn valid_scoped_entity_key(key: &str, target_page_id: &str) -> bool {
    let Some((kind, encoded)) = key.split_once(':') else { return false };
    if matches!(kind, "element" | "stroke" | "surface") {
        return is_identity(encoded);
    }
    if kind != "group" {
        return false;
    }
    let Some((plen_s, after_p)) = encoded.split_once(':') else { return false };
    let Ok(plen) = plen_s.parse::<usize>() else { return false };
    if plen_s != plen.to_string() || !(1..=160).contains(&plen) || after_p.len() <= plen {
        return false;
    }
    let Some(page_id) = after_p.get(..plen) else { return false };
    let Some(rest) = after_p.get(plen..) else { return false };
    let Some((ilen_s, id)) = rest.split_once(':') else { return false };
    let Ok(ilen) = ilen_s.parse::<usize>() else { return false };
    ilen_s == ilen.to_string()
        && ilen == id.len()
        && is_identity(page_id)
        && is_identity(id)
        && id != "page-root"
        && page_id == target_page_id
}

fn parse_role_pipeline(v: &Value) -> Option<RolePipelineState> {
    let o = v.as_object()?;
    if !exact_keys(
        o,
        &[
            "version", "enabled", "productionProjectId", "roleBindings",
            "groupMappings", "stageTasks", "activeStageId", "frozenStageIds",
            "approvedAt", "history",
        ],
    ) {
        return None;
    }
    if int_in(o.get("version"), 1, 1)? != 1 {
        return None;
    }
    let enabled = o.get("enabled")?.as_bool()?;
    let production_project_id = o.get("productionProjectId")?.as_str()?;
    if !is_identity(production_project_id) {
        return None;
    }
    let bindings_arr = o.get("roleBindings")?.as_array()?;
    if bindings_arr.is_empty() || bindings_arr.len() > 1_000 {
        return None;
    }
    let mut role_bindings = Vec::with_capacity(bindings_arr.len());
    let mut seen_bindings = BTreeSet::new();
    for item in bindings_arr {
        let bo = item.as_object()?;
        if !exact_keys(bo, &["roleId", "assignmentId"]) {
            return None;
        }
        let role_id = bo.get("roleId")?.as_str()?;
        let assignment_id = bo.get("assignmentId")?.as_str()?;
        if groups_for_role(role_id).is_none()
            || !is_identity(assignment_id)
            || !seen_bindings.insert((role_id, assignment_id))
        {
            return None;
        }
        role_bindings.push((role_id.to_string(), assignment_id.to_string()));
    }
    let mappings_arr = o.get("groupMappings")?.as_array()?;
    if mappings_arr.is_empty() || mappings_arr.len() > 18 {
        return None;
    }
    let mut group_mappings = Vec::with_capacity(mappings_arr.len());
    let mut seen_groups = BTreeSet::new();
    let mut seen_targets = BTreeSet::new();
    for item in mappings_arr {
        let mo = item.as_object()?;
        if !exact_keys(mo, &["groupId", "targetIds"]) {
            return None;
        }
        let group_id = mo.get("groupId")?.as_str()?;
        if stage_for_group(group_id).is_none() || !seen_groups.insert(group_id) {
            return None;
        }
        let target_ids = parse_unique_ids(mo.get("targetIds")?, 1, 1_000)?;
        for tid in &target_ids {
            if !seen_targets.insert(tid.clone()) {
                return None;
            }
        }
        group_mappings.push((group_id.to_string(), target_ids));
    }
    let st_arr = o.get("stageTasks")?.as_array()?;
    if st_arr.len() != 8 {
        return None;
    }
    let mut stage_tasks = BTreeMap::new();
    let mut seen_task_ids = BTreeSet::new();
    for item in st_arr {
        let so = item.as_object()?;
        if !exact_keys(so, &["stageId", "taskId"]) {
            return None;
        }
        let stage_id = so.get("stageId")?.as_str()?;
        let task_id = so.get("taskId")?.as_str()?;
        if !PIPELINE_STAGES.iter().any(|(s, _)| *s == stage_id)
            || !is_identity(task_id)
            || stage_tasks.contains_key(stage_id)
            || !seen_task_ids.insert(task_id)
        {
            return None;
        }
        stage_tasks.insert(stage_id.to_string(), task_id.to_string());
    }
    let active_stage_id = o.get("activeStageId")?.as_str()?;
    if !PIPELINE_STAGES.iter().any(|(s, _)| *s == active_stage_id) {
        return None;
    }
    let frozen_arr = o.get("frozenStageIds")?.as_array()?;
    if frozen_arr.len() > 8 {
        return None;
    }
    let mut frozen_stage_ids = BTreeSet::new();
    for item in frozen_arr {
        let s = item.as_str()?;
        if !PIPELINE_STAGES.iter().any(|(st, _)| *st == s) || !frozen_stage_ids.insert(s.to_string()) {
            return None;
        }
    }
    let approved_at = opt_offset_ts(o.get("approvedAt"))?;
    let hist_arr = o.get("history")?.as_array()?;
    if hist_arr.len() > 1_000 {
        return None;
    }
    for item in hist_arr {
        let ho = item.as_object()?;
        if !exact_keys(ho, &["kind", "mutationId", "actorUserId", "fromStageId", "toStageId", "submissionId", "createdAt"]) {
            return None;
        }
        let kind = ho.get("kind")?.as_str()?;
        let mut_id = ho.get("mutationId")?.as_str()?;
        let actor = ho.get("actorUserId")?.as_str()?;
        let from_s = ho.get("fromStageId")?.as_str()?;
        let sub_id = ho.get("submissionId")?.as_str()?;
        let created = ho.get("createdAt")?.as_str()?;
        let to_ok = match ho.get("toStageId")? {
            Value::Null => true,
            Value::String(s) => PIPELINE_STAGES.iter().any(|(st, _)| *st == s.as_str()),
            _ => false,
        };
        if !matches!(kind, "handoff" | "restart")
            || require_uuid_any(mut_id).is_err()
            || !is_identity(actor)
            || !PIPELINE_STAGES.iter().any(|(st, _)| *st == from_s)
            || !to_ok
            || !is_identity(sub_id)
            || parse_iso8601_offset_ms(created).is_none()
        {
            return None;
        }
    }
    Some(RolePipelineState {
        enabled,
        production_project_id: production_project_id.to_string(),
        role_bindings,
        group_mappings,
        stage_tasks,
        active_stage_id: active_stage_id.to_string(),
        frozen_stage_ids,
        approved_at,
    })
}

fn parse_target(v: &Value) -> Option<ScopedTarget> {
    let o = v.as_object()?;
    if !exact_keys(o, &["definition", "sourceServerRevision", "captureSequence", "createdBy", "createdAt", "revokedAt"]) {
        return None;
    }
    let _ = int_in(o.get("sourceServerRevision"), 1, MAX_POLICY_VERSION)?;
    let _ = int_in(o.get("captureSequence"), 1, MAX_SAFE_INT)?;
    if !is_identity(o.get("createdBy")?.as_str()?) {
        return None;
    }
    let _ = parse_iso8601_offset_ms(o.get("createdAt")?.as_str()?)?;
    let revoked_at = opt_offset_ts(o.get("revokedAt"))?;
    let d = o.get("definition")?.as_object()?;
    if !exact_keys(d, &["id", "productionProjectId", "taskId", "scope", "pageId", "frameId", "layerId", "entities", "source"]) {
        return None;
    }
    let id = d.get("id")?.as_str()?;
    let production_project_id = d.get("productionProjectId")?.as_str()?;
    let task_id = d.get("taskId")?.as_str()?;
    let page_id = d.get("pageId")?.as_str()?;
    let frame_ok = match d.get("frameId")? {
        Value::Null => true,
        Value::String(s) => is_identity(s),
        _ => false,
    };
    let layer_ok = match d.get("layerId")? {
        Value::Null => true,
        Value::String(s) => is_identity(s),
        _ => false,
    };
    let scope = parse_scope_ref(d.get("scope")?)?;
    if !is_identity(id)
        || !is_production_identity(production_project_id)
        || !is_production_identity(task_id)
        || !is_identity(page_id)
        || !frame_ok
        || !layer_ok
        || (scope.kind == "cut" && d.get("frameId")?.is_null())
    {
        return None;
    }
    let _ = parse_entity_list(d.get("entities")?, false)?;
    let src = d.get("source")?.as_object()?;
    if !exact_keys(src, &["schemaVersion", "workId", "projectId", "artifactId", "reviewId", "revisionId", "rootGraphHash"])
        || int_in(src.get("schemaVersion"), 1, 1)? != 1
        || ["workId", "projectId", "artifactId", "reviewId", "revisionId"]
            .iter()
            .any(|k| !src.get(*k).and_then(Value::as_str).is_some_and(is_identity))
        || src.get("rootGraphHash").and_then(Value::as_str).is_none_or(|h| require_sha256_hex(h).is_err())
    {
        return None;
    }
    Some(ScopedTarget {
        id: id.to_string(),
        production_project_id: production_project_id.to_string(),
        scope,
        page_id: page_id.to_string(),
        revoked_at,
    })
}

fn parse_grant(v: &Value) -> Option<ScopedGrant> {
    let o = v.as_object()?;
    if !exact_keys(
        o,
        &["id", "actorUserId", "assignmentId", "taskId", "productionProjectId", "targetIds", "startsAt", "endsAt", "createdBy", "createdAt", "revokedAt"],
    ) {
        return None;
    }
    let id = o.get("id")?.as_str()?;
    let actor_user_id = o.get("actorUserId")?.as_str()?;
    let assignment_id = o.get("assignmentId")?.as_str()?;
    let task_id = o.get("taskId")?.as_str()?;
    let production_project_id = o.get("productionProjectId")?.as_str()?;
    let created_by = o.get("createdBy")?.as_str()?;
    if !is_identity(id)
        || !is_identity(actor_user_id)
        || !is_identity(created_by)
        || !is_production_identity(assignment_id)
        || !is_production_identity(task_id)
        || !is_production_identity(production_project_id)
    {
        return None;
    }
    let target_ids = parse_unique_ids(o.get("targetIds")?, 1, MAX_LIST_LEN)?;
    let starts_at_ms = parse_iso8601_offset_ms(o.get("startsAt")?.as_str()?)?;
    let ends_at_ms = match o.get("endsAt")? {
        Value::Null => None,
        Value::String(s) => Some(parse_iso8601_offset_ms(s)?),
        _ => return None,
    };
    let _ = parse_iso8601_offset_ms(o.get("createdAt")?.as_str()?)?;
    let revoked_at = opt_offset_ts(o.get("revokedAt"))?;
    Some(ScopedGrant {
        id: id.to_string(),
        actor_user_id: actor_user_id.to_string(),
        assignment_id: assignment_id.to_string(),
        task_id: task_id.to_string(),
        production_project_id: production_project_id.to_string(),
        target_ids,
        starts_at_ms,
        ends_at_ms,
        revoked_at,
    })
}

pub fn parse_stored_policy(
    policy_version: i32,
    targets_v: &Value,
    grants_v: &Value,
    ownership_v: &Value,
    role_pipeline_v: Option<&Value>,
) -> Option<StoredScopedPolicy> {
    if policy_version <= 0 {
        return None;
    }
    let t_arr = targets_v.as_array()?;
    let g_arr = grants_v.as_array()?;
    let own_obj = ownership_v.as_object()?;
    if t_arr.len() > MAX_LIST_LEN || g_arr.len() > MAX_LIST_LEN {
        return None;
    }
    let mut targets = Vec::with_capacity(t_arr.len());
    let mut target_pages: BTreeMap<String, String> = BTreeMap::new();
    for tv in t_arr {
        let t = parse_target(tv)?;
        if target_pages.insert(t.id.clone(), t.page_id.clone()).is_some() {
            return None;
        }
        targets.push(t);
    }
    let mut grants = Vec::with_capacity(g_arr.len());
    let mut seen_grants = BTreeSet::new();
    for gv in g_arr {
        let g = parse_grant(gv)?;
        if !seen_grants.insert(g.id.clone()) {
            return None;
        }
        grants.push(g);
    }
    for (k, v) in own_obj {
        let tid = v.as_str()?;
        let page_id = target_pages.get(tid)?;
        if !valid_scoped_entity_key(k, page_id) {
            return None;
        }
    }
    let role_pipeline = match role_pipeline_v {
        None | Some(Value::Null) => None,
        Some(rp) => Some(parse_role_pipeline(rp)?),
    };
    Some(StoredScopedPolicy { policy_version: i64::from(policy_version), targets, grants, role_pipeline })
}

pub fn parse_production_aggregate(
    expected_project_id: &str,
    expected_work_id: &str,
    expected_revision: i32,
    raw: &Value,
) -> Option<ProductionAggregate> {
    let o = raw.as_object()?;
    let model_version = match o.get("modelVersion") {
        None | Some(Value::Null) => 1,
        Some(v) => v.as_i64()?,
    };
    if model_version != 1 && model_version != 2 {
        return None;
    }
    let project_id = o.get("projectId")?.as_str()?;
    let work_id = o.get("workId")?.as_str()?;
    let revision = o.get("revision")?.as_i64()?;
    if project_id != expected_project_id || work_id != expected_work_id || revision != i64::from(expected_revision) {
        return None;
    }
    let parties = o
        .get("parties")?
        .as_array()?
        .iter()
        .map(|p| {
            let po = p.as_object()?;
            let account_user_id = match po.get("accountUserId") {
                None | Some(Value::Null) => None,
                Some(Value::String(s)) => Some(s.clone()),
                _ => return None,
            };
            Some(ProductionParty {
                id: po.get("id")?.as_str()?.to_string(),
                account_user_id,
                status: po.get("status")?.as_str()?.to_string(),
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let assignments = o
        .get("assignments")?
        .as_array()?
        .iter()
        .map(|a| {
            let ao = a.as_object()?;
            let starts_at_ms = parse_iso8601_offset_ms(ao.get("startsAt")?.as_str()?)?;
            let ends_at_ms = match ao.get("endsAt")? {
                Value::Null => None,
                Value::String(s) => Some(parse_iso8601_offset_ms(s)?),
                _ => return None,
            };
            Some(ProductionAssignment {
                id: ao.get("id")?.as_str()?.to_string(),
                project_id: ao.get("projectId")?.as_str()?.to_string(),
                party_id: ao.get("partyId")?.as_str()?.to_string(),
                scope: parse_scope_ref(ao.get("scope")?)?,
                starts_at_ms,
                ends_at_ms,
                status: ao.get("status")?.as_str()?.to_string(),
            })
        })
        .collect::<Option<Vec<_>>>()?;
    let tasks = o
        .get("tasks")?
        .as_array()?
        .iter()
        .map(|t| {
            let to = t.as_object()?;
            let assignment_ids = to
                .get("assignmentIds")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .map(|v| v.as_str().map(str::to_string))
                        .collect::<Option<Vec<_>>>()
                })
                .unwrap_or(Some(Vec::new()))?;
            Some(ProductionTask {
                id: to.get("id")?.as_str()?.to_string(),
                project_id: to.get("projectId")?.as_str()?.to_string(),
                scope: parse_scope_ref(to.get("scope")?)?,
                status: to.get("status")?.as_str()?.to_string(),
                assignment_ids,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    Some(ProductionAggregate {
        project_id: project_id.to_string(),
        work_id: work_id.to_string(),
        revision,
        parties,
        assignments,
        tasks,
    })
}
