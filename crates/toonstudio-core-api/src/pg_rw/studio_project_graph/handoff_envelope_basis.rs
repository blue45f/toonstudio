#![forbid(unsafe_code)]
//! `studio-handoff-envelope` 데이터 타입·역할 범위·해시 기준·상태 판정 헬퍼.
//!
//! - 엄격 스키마 파서는 `handoff_envelope_schema`에 분리해 모든 파일을 `<= 800L`로 유지한다.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use crate::storage_graph::canonicalize_json;

use super::capture_attestation::{canonical_sha256_pg, CaptureSubjectPin};
pub use super::handoff_envelope_schema::{
    is_identity_id, is_opaque_task_id, is_sha256_hex_lower, parse_action_input,
    parse_action_record, parse_completion_receipt, parse_create_input, parse_envelope,
    parse_stored_envelope, utf16_len, StoredEnvelopeParts,
};

pub const HANDOFF_ENVELOPE_CONTRACT: &str = "studio-handoff-envelope-v1";
pub const HANDOFF_ENVELOPE_INVALIDATED_CONTRACT: &str = "studio-handoff-envelope-invalidated-v1";
pub const HANDOFF_ENVELOPE_INVALIDATED_REASON: &str = "recipient-or-brief-changed";
pub const HANDOFF_ACTION_CONTRACT: &str = "studio-handoff-envelope-action-v1";
pub const COMPLETION_RECEIPT_CONTRACT: &str = "studio-review-task-completion-v1";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnvelopeRecipient {
    pub user_id: String,
    pub role_assignment_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateEnvelopeInput {
    pub envelope_id: String,
    pub task_id: String,
    pub base_revision: i64,
    pub completion_fingerprint: String,
    pub recipient: EnvelopeRecipient,
    pub recipient_binding_digest: String,
    pub usage_conditions: String,
    pub remaining_notes: String,
}

impl CreateEnvelopeInput {
    /// Zod `studioHandoffEnvelopeCreateSchema.parse()` 결과와 동일한 정규화 JSON(트림 포함).
    pub fn to_canonical_value(&self) -> Value {
        json!({
            "envelopeId": self.envelope_id,
            "taskId": self.task_id,
            "baseRevision": self.base_revision,
            "completionFingerprint": self.completion_fingerprint,
            "recipient": {
                "userId": self.recipient.user_id,
                "roleAssignmentId": self.recipient.role_assignment_id,
            },
            "recipientBindingDigest": self.recipient_binding_digest,
            "usageConditions": self.usage_conditions,
            "remainingNotes": self.remaining_notes,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActionEnvelopeInput {
    pub request_id: String,
    pub envelope_digest: String,
    pub confirmed: bool,
}

impl ActionEnvelopeInput {
    pub fn to_canonical_value(&self, include_confirmed: bool) -> Value {
        if include_confirmed {
            json!({
                "requestId": self.request_id,
                "envelopeDigest": self.envelope_digest,
                "confirmed": self.confirmed,
            })
        } else {
            json!({
                "requestId": self.request_id,
                "envelopeDigest": self.envelope_digest,
            })
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnvelopeActionPhase {
    Open,
    Accept,
    Cancel,
}

impl EnvelopeActionPhase {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Accept => "accept",
            Self::Cancel => "cancel",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "open" => Some(Self::Open),
            "accept" => Some(Self::Accept),
            "cancel" => Some(Self::Cancel),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActionEvidence {
    pub actor_user_id: String,
    pub request_id: String,
    pub at: String,
}

impl ActionEvidence {
    pub fn to_value(&self) -> Value {
        json!({
            "actorUserId": self.actor_user_id,
            "requestId": self.request_id,
            "at": self.at,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActionRecord {
    pub work_id: String,
    pub envelope_id: String,
    pub phase: EnvelopeActionPhase,
    pub envelope_digest: String,
    pub evidence: ActionEvidence,
}

#[derive(Debug, Clone)]
pub struct StoredEnvelope {
    pub envelope: Value,
    pub id: String,
    pub work_id: String,
    pub task_id: String,
    pub task_title: String,
    pub sender_user_id: String,
    pub recipient: EnvelopeRecipient,
    pub created_at: String,
    pub replacement_artifact_id: String,
    pub replacement_revision_id: String,
    pub envelope_digest: String,
    pub recipient_binding_digest: String,
    pub completion_fingerprint: String,
}

#[derive(Debug, Clone)]
pub struct CompletionReceiptView {
    pub receipt: Value,
    pub current: bool,
}

#[derive(Debug, Clone)]
pub struct CompletionContext {
    pub task_title: String,
    pub reference_subject: CaptureSubjectPin,
    pub reference_handoff_id: String,
    pub replacement: CaptureSubjectPin,
    pub base_revision: i64,
    pub evidence: Option<CompletionReceiptView>,
}

pub type HierarchyTuple = (String, Option<String>, Option<String>, Option<String>);

pub fn parse_hierarchy_nodes(document: &Value) -> Option<Vec<HierarchyTuple>> {
    let arr = document.get("hierarchy")?.as_array()?;
    let mut out = Vec::with_capacity(arr.len());
    for node in arr {
        let id = node.get("id")?.as_str()?.to_string();
        let parent_id = match node.get("parentId") {
            Some(Value::Null) | None => None,
            Some(Value::String(s)) => Some(s.clone()),
            _ => return None,
        };
        let kind = match node.get("kind") {
            Some(Value::Null) | None => None,
            Some(Value::String(s)) => Some(s.clone()),
            _ => return None,
        };
        let page_id = match node.get("pageId") {
            Some(Value::Null) | None => None,
            Some(Value::String(s)) => Some(s.clone()),
            _ => return None,
        };
        out.push((id, parent_id, kind, page_id));
    }
    Some(out)
}

/// `studioReviewRoleAssignmentCoversTask` 동치: 중복 ID·누락·순환 시 fail-closed `false`.
pub fn role_assignment_covers_task(
    task_node_id: Option<&str>,
    role_node_id: Option<&str>,
    hierarchy: &[HierarchyTuple],
) -> bool {
    let mut nodes: BTreeMap<&str, Option<&str>> = BTreeMap::new();
    for (id, parent_id, _, _) in hierarchy {
        if nodes.insert(id.as_str(), parent_id.as_deref()).is_some() {
            return false;
        }
    }
    if task_node_id.is_some_and(|tid| !nodes.contains_key(tid))
        || role_node_id.is_some_and(|rid| !nodes.contains_key(rid))
    {
        return false;
    }
    let mut seen = BTreeSet::new();
    let mut current = task_node_id;
    let mut found = role_node_id.is_none();
    while let Some(cid) = current {
        if !seen.insert(cid) {
            return false;
        }
        let Some(&parent) = nodes.get(cid) else {
            return false;
        };
        if role_node_id == Some(cid) {
            found = true;
        }
        current = parent;
    }
    found
}

pub fn hierarchy_lineage(document: &Value, start_id: Option<&str>) -> Vec<Value> {
    let Some(hierarchy) = document.get("hierarchy").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut result = Vec::new();
    let mut visited = BTreeSet::new();
    let mut current = start_id.map(str::to_string);
    while let Some(cid) = current {
        if !visited.insert(cid.clone()) {
            break;
        }
        let node = hierarchy
            .iter()
            .find(|item| item.get("id").and_then(Value::as_str) == Some(cid.as_str()));
        let kind = node.and_then(|n| n.get("kind")).cloned().unwrap_or(Value::Null);
        let page_id = node.and_then(|n| n.get("pageId")).cloned().unwrap_or(Value::Null);
        result.push(json!({ "id": cid, "kind": kind, "pageId": page_id }));
        current = node
            .and_then(|n| n.get("parentId"))
            .and_then(Value::as_str)
            .map(str::to_string);
    }
    result
}

/// `studioHandoffRoleBasis` 동치 (`roles` 정렬, `scope` 계보 순회, 표시명/정렬 순서 제외).
pub fn handoff_role_basis(document: &Value, role_id: &str) -> Option<Value> {
    let role = document
        .get("roleAssignments")?
        .as_array()?
        .iter()
        .find(|item| item.get("id").and_then(Value::as_str) == Some(role_id))?;
    let mut roles: Vec<String> = role
        .get("roles")?
        .as_array()?
        .iter()
        .filter_map(|v| v.as_str().map(str::to_string))
        .collect();
    roles.sort();
    let member_id = role.get("memberId").cloned().unwrap_or(Value::Null);
    let node_id = role.get("hierarchyNodeId").and_then(Value::as_str);
    Some(json!({
        "id": role_id,
        "memberId": member_id,
        "roles": roles,
        "scope": hierarchy_lineage(document, node_id),
    }))
}

/// `studioHandoffChangedRoles` 동치 (`current.roleAssignments` 기준 변경·삭제된 역할 ID 추출).
pub fn handoff_changed_roles(current: &Value, next: &Value) -> Vec<String> {
    let Some(roles) = current.get("roleAssignments").and_then(Value::as_array) else {
        return Vec::new();
    };
    roles
        .iter()
        .filter_map(|role| role.get("id").and_then(Value::as_str))
        .filter(|id| {
            handoff_role_basis(current, id).map(|v| canonicalize_json(&v))
                != handoff_role_basis(next, id).map(|v| canonicalize_json(&v))
        })
        .map(str::to_string)
        .collect()
}

/// `studioHandoffBriefBasis` 동치 (`lockedFields` 정렬, `status`/`createdBy`/`assignedTo`/`updatedAt` 제외).
pub fn handoff_brief_basis(document: &Value, handoff_id: &str) -> Option<Value> {
    let brief = document
        .get("handoffs")?
        .as_array()?
        .iter()
        .find(|item| item.get("id").and_then(Value::as_str) == Some(handoff_id))?;
    let mut locked_fields: Vec<String> = brief
        .get("lockedFields")?
        .as_array()?
        .iter()
        .map(|v| v.as_str().map(str::to_string))
        .collect::<Option<_>>()?;
    locked_fields.sort();
    Some(json!({
        "id": brief.get("id")?,
        "hierarchyNodeId": brief.get("hierarchyNodeId")?,
        "fromRole": brief.get("fromRole")?,
        "toRole": brief.get("toRole")?,
        "scenePurpose": brief.get("scenePurpose")?,
        "emotionalBeat": brief.get("emotionalBeat")?,
        "mustShow": brief.get("mustShow")?,
        "continuityNotes": brief.get("continuityNotes")?,
        "lockedFields": locked_fields,
        "acceptanceCriteria": brief.get("acceptanceCriteria")?,
    }))
}

/// `studioHandoffChangedBriefs` 동치 (`current.handoffs` 기준 변경·삭제된 인계 브리프 ID 추출).
pub fn handoff_changed_briefs(current: &Value, next: &Value) -> Vec<String> {
    let Some(briefs) = current.get("handoffs").and_then(Value::as_array) else {
        return Vec::new();
    };
    briefs
        .iter()
        .filter_map(|brief| brief.get("id").and_then(Value::as_str))
        .filter(|id| {
            handoff_brief_basis(current, id).map(|v| canonicalize_json(&v))
                != handoff_brief_basis(next, id).map(|v| canonicalize_json(&v))
        })
        .map(str::to_string)
        .collect()
}

/// `studio-handoff-envelope-invalidated-v1` 영수증 정규 JSON (`studio-production.repository.ts:358-359`).
pub fn build_handoff_invalidation_receipt(
    work_id: &str,
    envelope_id: &str,
    workspace_revision: i32,
) -> Value {
    json!({
        "contract": HANDOFF_ENVELOPE_INVALIDATED_CONTRACT,
        "workId": work_id,
        "envelopeId": envelope_id,
        "workspaceRevision": workspace_revision,
        "reason": HANDOFF_ENVELOPE_INVALIDATED_REASON,
    })
}

/// `studio-handoff-envelope-invalidated-v1` 멱등 키 (`{ invalidation, actorUserId }`, 외곽 `"contract"` 없음).
pub fn compute_handoff_invalidation_key(actor_user_id: &str, invalidation: &Value) -> String {
    canonical_sha256_pg(&json!({
        "invalidation": invalidation,
        "actorUserId": actor_user_id,
    }))
}

/// `studioReviewTaskCompletionBasis` 동치.
pub fn review_task_completion_basis(document: &Value, task_id: &str) -> Option<Value> {
    let task = document
        .get("tasks")?
        .as_array()?
        .iter()
        .find(|item| item.get("id").and_then(Value::as_str) == Some(task_id))?;
    let review_ref = task.get("reviewRef").cloned().unwrap_or(Value::Null);
    let handoff_id = review_ref.get("handoffId").and_then(Value::as_str);
    let handoff = handoff_id
        .and_then(|hid| {
            document
                .get("handoffs")?
                .as_array()?
                .iter()
                .find(|item| item.get("id").and_then(Value::as_str) == Some(hid))
        })
        .map(|h| {
            json!({
                "scope": hierarchy_lineage(document, h.get("hierarchyNodeId").and_then(Value::as_str)),
                "criteria": h.get("acceptanceCriteria").cloned().unwrap_or_else(|| json!([])),
            })
        })
        .unwrap_or(Value::Null);
    Some(json!({
        "reference": review_ref,
        "scope": hierarchy_lineage(document, task.get("hierarchyNodeId").and_then(Value::as_str)),
        "handoff": handoff,
    }))
}

pub fn compute_recipient_binding_digest(
    user_id: &str,
    is_owner: bool,
    invitation_id: Option<&str>,
    sequence: &str,
    role_basis: Option<&Value>,
) -> String {
    let inv = if is_owner {
        Value::Null
    } else {
        invitation_id.map_or(Value::Null, |s| json!(s))
    };
    let role = role_basis.cloned().unwrap_or(Value::Null);
    canonical_sha256_pg(&json!({
        "userId": user_id,
        "owner": is_owner,
        "invitationId": inv,
        "sequence": sequence,
        "role": role,
    }))
}

pub fn compute_envelope_receipt_key(
    work_id: &str,
    envelope_id: &str,
    actor: &str,
    phase: &str,
    request_id: &str,
) -> String {
    canonical_sha256_pg(&json!({
        "contract": HANDOFF_ENVELOPE_CONTRACT,
        "workId": work_id,
        "envelopeId": envelope_id,
        "actor": actor,
        "phase": phase,
        "requestId": request_id,
    }))
}

pub fn resolve_envelope_status(
    cancelled: bool,
    current: bool,
    accepted: bool,
    opened: bool,
) -> &'static str {
    if cancelled {
        "cancelled"
    } else if !current {
        "changed"
    } else if accepted {
        "accepted"
    } else if opened {
        "read"
    } else {
        "delivered"
    }
}

pub fn build_envelope_view(
    stored: &StoredEnvelope,
    actions: &[ActionRecord],
    current: bool,
    actor: &str,
    can_edit: bool,
) -> Value {
    let matching = actions
        .iter()
        .filter(|a| a.envelope_digest == stored.envelope_digest);
    let opened = matching
        .clone()
        .find(|a| a.phase == EnvelopeActionPhase::Open && a.evidence.actor_user_id == stored.recipient.user_id)
        .map(|a| &a.evidence);
    let accepted = matching
        .clone()
        .find(|a| a.phase == EnvelopeActionPhase::Accept && a.evidence.actor_user_id == stored.recipient.user_id)
        .map(|a| &a.evidence);
    let cancelled = matching
        .clone()
        .find(|a| a.phase == EnvelopeActionPhase::Cancel && a.evidence.actor_user_id == stored.sender_user_id)
        .map(|a| &a.evidence);
    let status = resolve_envelope_status(cancelled.is_some(), current, accepted.is_some(), opened.is_some());
    let can_accept = actor == stored.recipient.user_id
        && current
        && cancelled.is_none()
        && accepted.is_none()
        && opened.is_some();
    let can_cancel = actor == stored.sender_user_id && can_edit && cancelled.is_none();
    json!({
        "envelope": stored.envelope,
        "envelopeDigest": stored.envelope_digest,
        "status": status,
        "opened": opened.map(ActionEvidence::to_value),
        "accepted": accepted.map(ActionEvidence::to_value),
        "cancelled": cancelled.map(ActionEvidence::to_value),
        "canAccept": can_accept,
        "canCancel": can_cancel,
    })
}

pub fn build_list_summary(stored: &StoredEnvelope, status: &str, actor: &str) -> Value {
    let direction = if stored.sender_user_id == actor { "sent" } else { "received" };
    json!({
        "id": stored.id,
        "taskTitle": stored.task_title,
        "direction": direction,
        "createdAt": stored.created_at,
        "status": status,
    })
}

#[cfg(test)]
#[path = "handoff_envelope_basis_tests.rs"]
mod tests;
