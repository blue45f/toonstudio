#![forbid(unsafe_code)]
//! `studio-handoff-envelope` 엄격 입력·저장 스키마 검증기.
//!
//! - `packages/studio-project-model/src/graph/handoff-envelope.ts` 및
//!   `review-task-completion.ts`의 strict/superRefine 규칙을 외부 크레이트 없이 구현한다.

use std::collections::BTreeSet;

use serde_json::Value;

use super::capture_attestation::{canonical_sha256_pg, CaptureSubjectPin};
use super::handoff_envelope_basis::{
    ActionEnvelopeInput, ActionEvidence, ActionRecord, CreateEnvelopeInput, EnvelopeActionPhase,
    EnvelopeRecipient, StoredEnvelope, COMPLETION_RECEIPT_CONTRACT, HANDOFF_ACTION_CONTRACT,
    HANDOFF_ENVELOPE_CONTRACT,
};
use super::{has_control_chars, json_has_exact_keys};
use crate::crypto::parse_iso8601_ms;

#[inline]
pub fn utf16_len(raw: &str) -> usize {
    raw.encode_utf16().count()
}

/// `^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$` (`studioReviewTaskReferenceSchema.shape.commentId`).
pub fn is_identity_id(raw: &str) -> bool {
    let b = raw.as_bytes();
    (1..=160).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[1..].iter().all(|&c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'-'))
}

/// `studioReviewCompletionTaskIdSchema`: 1..=160 UTF-16, trimmed, no backslash, no control chars.
pub fn is_opaque_task_id(raw: &str) -> bool {
    let len = utf16_len(raw);
    (1..=160).contains(&len) && raw.trim() == raw && !raw.contains('\\') && !has_control_chars(raw)
}

pub fn is_sha256_hex_lower(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_nonneg_int_in(value: &Value, max: i64) -> Option<i64> {
    value.as_i64().filter(|&v| v >= 0 && v <= max)
}

fn parse_pin(value: &Value) -> Option<CaptureSubjectPin> {
    if !json_has_exact_keys(
        value,
        &["schemaVersion", "projectId", "workId", "artifactId", "reviewId", "revisionId", "rootGraphHash"],
    ) {
        return None;
    }
    let obj = value.as_object()?;
    if obj.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return None;
    }
    let id = |k: &str| obj.get(k).and_then(Value::as_str).filter(|s| is_identity_id(s)).map(str::to_string);
    let root_graph_hash = obj.get("rootGraphHash").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s))?.to_string();
    Some(CaptureSubjectPin {
        schema_version: 1,
        project_id: id("projectId")?,
        work_id: id("workId")?,
        artifact_id: id("artifactId")?,
        review_id: id("reviewId")?,
        revision_id: id("revisionId")?,
        root_graph_hash,
    })
}

fn parse_reference(value: &Value) -> Option<(CaptureSubjectPin, String, Option<String>)> {
    if !json_has_exact_keys(value, &["subject", "commentId", "handoffId"]) {
        return None;
    }
    let obj = value.as_object()?;
    let subject = parse_pin(obj.get("subject")?)?;
    let comment_id = obj.get("commentId").and_then(Value::as_str).filter(|s| is_identity_id(s))?.to_string();
    let handoff_id = match obj.get("handoffId")? {
        Value::Null => None,
        Value::String(s) if is_identity_id(s) => Some(s.clone()),
        _ => return None,
    };
    Some((subject, comment_id, handoff_id))
}

fn parse_string_list(value: &Value, min_items: usize, max_items: usize, min_utf16: usize, max_utf16: usize) -> Option<Vec<String>> {
    let arr = value.as_array()?;
    if arr.len() < min_items || arr.len() > max_items {
        return None;
    }
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item.as_str()?;
        let len = utf16_len(s);
        if len < min_utf16 || len > max_utf16 {
            return None;
        }
        out.push(s.to_string());
    }
    Some(out)
}

pub fn parse_create_input(raw: &Value) -> Result<CreateEnvelopeInput, &'static str> {
    const KEYS: [&str; 8] = [
        "envelopeId", "taskId", "baseRevision", "completionFingerprint",
        "recipient", "recipientBindingDigest", "usageConditions", "remainingNotes",
    ];
    if !json_has_exact_keys(raw, &KEYS) {
        return Err("invalid");
    }
    let obj = raw.as_object().ok_or("invalid")?;
    let envelope_id = obj.get("envelopeId").and_then(Value::as_str).filter(|s| is_identity_id(s)).ok_or("invalid")?.to_string();
    let task_id = obj.get("taskId").and_then(Value::as_str).filter(|s| is_opaque_task_id(s)).ok_or("invalid")?.to_string();
    let base_revision = obj.get("baseRevision").and_then(|v| is_nonneg_int_in(v, i32::MAX as i64)).ok_or("invalid")?;
    let completion_fingerprint = obj.get("completionFingerprint").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s)).ok_or("invalid")?.to_string();
    let rec_val = obj.get("recipient").ok_or("invalid")?;
    if !json_has_exact_keys(rec_val, &["userId", "roleAssignmentId"]) {
        return Err("invalid");
    }
    let rec_obj = rec_val.as_object().ok_or("invalid")?;
    let rec_user = rec_obj.get("userId").and_then(Value::as_str).filter(|s| is_identity_id(s)).ok_or("invalid")?.to_string();
    let rec_role = rec_obj.get("roleAssignmentId").and_then(Value::as_str).filter(|s| is_opaque_task_id(s)).ok_or("invalid")?.to_string();
    let recipient_binding_digest = obj.get("recipientBindingDigest").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s)).ok_or("invalid")?.to_string();
    let usage_conditions = obj.get("usageConditions").and_then(Value::as_str).map(str::trim).ok_or("invalid")?;
    let remaining_notes = obj.get("remainingNotes").and_then(Value::as_str).map(str::trim).ok_or("invalid")?;
    if !(1..=4_000).contains(&utf16_len(usage_conditions)) || utf16_len(remaining_notes) > 4_000 {
        return Err("invalid");
    }
    Ok(CreateEnvelopeInput {
        envelope_id,
        task_id,
        base_revision,
        completion_fingerprint,
        recipient: EnvelopeRecipient { user_id: rec_user, role_assignment_id: rec_role },
        recipient_binding_digest,
        usage_conditions: usage_conditions.to_string(),
        remaining_notes: remaining_notes.to_string(),
    })
}

pub fn parse_action_input(raw: &Value, require_confirmed: bool) -> Result<ActionEnvelopeInput, &'static str> {
    let expected: &[&str] = if require_confirmed {
        &["requestId", "envelopeDigest", "confirmed"]
    } else {
        &["requestId", "envelopeDigest"]
    };
    if !json_has_exact_keys(raw, expected) {
        return Err("invalid");
    }
    let obj = raw.as_object().ok_or("invalid")?;
    let request_id = obj.get("requestId").and_then(Value::as_str).filter(|s| is_identity_id(s)).ok_or("invalid")?.to_string();
    let envelope_digest = obj.get("envelopeDigest").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s)).ok_or("invalid")?.to_string();
    let confirmed = if require_confirmed {
        if obj.get("confirmed") != Some(&Value::Bool(true)) {
            return Err("invalid");
        }
        true
    } else {
        false
    };
    Ok(ActionEnvelopeInput { request_id, envelope_digest, confirmed })
}

pub struct CompletionReceiptParts {
    pub work_id: String,
    pub task_id: String,
    pub handoff_id: Option<String>,
    pub replacement: CaptureSubjectPin,
    pub criteria: Vec<String>,
}

pub fn parse_completion_receipt(raw: &Value) -> Option<CompletionReceiptParts> {
    const KEYS: [&str; 12] = [
        "contract", "workId", "taskId", "requestId", "reference", "replacement",
        "criteria", "resolution", "proofDigest", "workspaceRevision", "completedBy", "completedAt",
    ];
    if !json_has_exact_keys(raw, &KEYS) {
        return None;
    }
    let obj = raw.as_object()?;
    if obj.get("contract").and_then(Value::as_str) != Some(COMPLETION_RECEIPT_CONTRACT) {
        return None;
    }
    let work_id = obj.get("workId").and_then(Value::as_str).filter(|s| is_identity_id(s))?.to_string();
    let task_id = obj.get("taskId").and_then(Value::as_str).filter(|s| is_opaque_task_id(s))?.to_string();
    let _ = obj.get("requestId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let _ = obj.get("completedBy").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let _ = obj.get("completedAt").and_then(Value::as_str).filter(|s| parse_iso8601_ms(s).is_some())?;
    let _ = obj.get("proofDigest").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s))?;
    let _ = is_nonneg_int_in(obj.get("workspaceRevision")?, i32::MAX as i64)?;
    let (_, _, handoff_id) = parse_reference(obj.get("reference")?)?;
    let replacement = parse_pin(obj.get("replacement")?)?;
    let criteria = parse_string_list(obj.get("criteria")?, 1, 128, 1, 600)?;
    let res = obj.get("resolution")?;
    if !json_has_exact_keys(res, &["revisionId", "resolvedBy", "updatedAt"]) {
        return None;
    }
    let ro = res.as_object()?;
    let _ = ro.get("revisionId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let _ = ro.get("resolvedBy").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
    let _ = ro.get("updatedAt").and_then(Value::as_str).filter(|s| parse_iso8601_ms(s).is_some())?;
    Some(CompletionReceiptParts {
        work_id,
        task_id,
        handoff_id,
        replacement,
        criteria,
    })
}

fn parse_brief(raw: &Value) -> Option<(String, Vec<String>)> {
    const KEYS: [&str; 9] = [
        "id", "fromRole", "toRole", "scenePurpose", "emotionalBeat",
        "mustShow", "continuityNotes", "lockedFields", "acceptanceCriteria",
    ];
    if !json_has_exact_keys(raw, &KEYS) {
        return None;
    }
    let o = raw.as_object()?;
    let id = o.get("id").and_then(Value::as_str).filter(|s| is_opaque_task_id(s))?.to_string();
    if utf16_len(o.get("fromRole")?.as_str()?) > 80 || utf16_len(o.get("toRole")?.as_str()?) > 80 {
        return None;
    }
    let scene_purpose = o.get("scenePurpose")?.as_str()?;
    let emotional_beat = o.get("emotionalBeat")?.as_str()?;
    if scene_purpose.trim() != scene_purpose || utf16_len(scene_purpose) > 4_000
        || emotional_beat.trim() != emotional_beat || utf16_len(emotional_beat) > 4_000
    {
        return None;
    }
    let _ = parse_string_list(o.get("mustShow")?, 0, 128, 0, 600)?;
    let _ = parse_string_list(o.get("continuityNotes")?, 0, 128, 0, 600)?;
    let _ = parse_string_list(o.get("lockedFields")?, 0, 6, 0, 80)?;
    let criteria = parse_string_list(o.get("acceptanceCriteria")?, 1, 128, 0, 600)?;
    Some((id, criteria))
}

fn parse_remaining_issues(
    raw: &Value,
    subject_pin: &CaptureSubjectPin,
    replacement_pin: &CaptureSubjectPin,
) -> Option<()> {
    let arr = raw.as_array()?;
    let mut seen = BTreeSet::new();
    for item in arr {
        if !json_has_exact_keys(item, &["commentId", "reviewId", "revisionId", "body", "severity", "status", "updatedAt"]) {
            return None;
        }
        let o = item.as_object()?;
        let comment_id = o.get("commentId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
        let review_id = o.get("reviewId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
        let revision_id = o.get("revisionId").and_then(Value::as_str).filter(|s| is_identity_id(s))?;
        let body = o.get("body")?.as_str()?;
        let severity = o.get("severity")?.as_str()?;
        let status = o.get("status")?.as_str()?;
        let updated_at = o.get("updatedAt")?.as_str()?;
        if utf16_len(body) > 20_000
            || !matches!(severity, "required" | "recommended" | "note")
            || !matches!(status, "open" | "reopened")
            || parse_iso8601_ms(updated_at).is_none()
            || !seen.insert(comment_id)
        {
            return None;
        }
        let matches_subject = review_id == subject_pin.review_id && revision_id == subject_pin.revision_id;
        let matches_replacement = review_id == replacement_pin.review_id && revision_id == replacement_pin.revision_id;
        if !matches_subject && !matches_replacement {
            return None;
        }
    }
    Some(())
}

pub struct StoredEnvelopeParts {
    pub id: String,
    pub work_id: String,
    pub task_id: String,
    pub task_title: String,
    pub sender_user_id: String,
    pub recipient: EnvelopeRecipient,
    pub created_at: String,
    pub replacement_artifact_id: String,
    pub replacement_revision_id: String,
}

pub fn parse_envelope(raw: &Value) -> Option<StoredEnvelopeParts> {
    const KEYS: [&str; 13] = [
        "contract", "id", "workId", "taskId", "taskTitle", "senderUserId", "recipient",
        "createdAt", "completion", "brief", "remainingIssues", "usageConditions", "remainingNotes",
    ];
    if !json_has_exact_keys(raw, &KEYS) {
        return None;
    }
    let o = raw.as_object()?;
    if o.get("contract").and_then(Value::as_str) != Some(HANDOFF_ENVELOPE_CONTRACT) {
        return None;
    }
    let id = o.get("id").and_then(Value::as_str).filter(|s| is_identity_id(s))?.to_string();
    let work_id = o.get("workId").and_then(Value::as_str).filter(|s| is_identity_id(s))?.to_string();
    let task_id = o.get("taskId").and_then(Value::as_str).filter(|s| is_opaque_task_id(s))?.to_string();
    let task_title = o.get("taskTitle")?.as_str()?;
    if utf16_len(task_title) > 240 {
        return None;
    }
    let sender_user_id = o.get("senderUserId").and_then(Value::as_str).filter(|s| is_identity_id(s))?.to_string();
    let rec_val = o.get("recipient")?;
    if !json_has_exact_keys(rec_val, &["userId", "roleAssignmentId"]) {
        return None;
    }
    let rec_o = rec_val.as_object()?;
    let rec_uid = rec_o.get("userId").and_then(Value::as_str).filter(|s| is_identity_id(s))?.to_string();
    let rec_role = rec_o.get("roleAssignmentId").and_then(Value::as_str).filter(|s| is_opaque_task_id(s))?.to_string();
    let created_at = o.get("createdAt").and_then(Value::as_str).filter(|s| parse_iso8601_ms(s).is_some())?.to_string();
    let usage = o.get("usageConditions")?.as_str()?;
    let notes = o.get("remainingNotes")?.as_str()?;
    if usage.trim() != usage || !(1..=4_000).contains(&utf16_len(usage))
        || notes.trim() != notes || utf16_len(notes) > 4_000
    {
        return None;
    }
    let completion = o.get("completion")?;
    let comp = parse_completion_receipt(completion)?;
    let (subject_pin, _, _) = parse_reference(completion.get("reference")?)?;
    let (brief_id, brief_criteria) = parse_brief(o.get("brief")?)?;
    if sender_user_id == rec_uid
        || comp.work_id != work_id
        || comp.task_id != task_id
        || comp.handoff_id.as_deref() != Some(brief_id.as_str())
        || comp.criteria != brief_criteria
    {
        return None;
    }
    parse_remaining_issues(o.get("remainingIssues")?, &subject_pin, &comp.replacement)?;
    Some(StoredEnvelopeParts {
        id,
        work_id,
        task_id,
        task_title: task_title.to_string(),
        sender_user_id,
        recipient: EnvelopeRecipient { user_id: rec_uid, role_assignment_id: rec_role },
        created_at,
        replacement_artifact_id: comp.replacement.artifact_id,
        replacement_revision_id: comp.replacement.revision_id,
    })
}

pub fn parse_stored_envelope(raw: &Value) -> Result<StoredEnvelope, &'static str> {
    const KEYS: [&str; 5] = ["contract", "envelope", "envelopeDigest", "recipientBindingDigest", "completionFingerprint"];
    if !json_has_exact_keys(raw, &KEYS) {
        return Err("unavailable");
    }
    let o = raw.as_object().ok_or("unavailable")?;
    if o.get("contract").and_then(Value::as_str) != Some(HANDOFF_ENVELOPE_CONTRACT) {
        return Err("unavailable");
    }
    let envelope = o.get("envelope").ok_or("unavailable")?.clone();
    let envelope_digest = o.get("envelopeDigest").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s)).ok_or("unavailable")?.to_string();
    let recipient_binding_digest = o.get("recipientBindingDigest").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s)).ok_or("unavailable")?.to_string();
    let completion_fingerprint = o.get("completionFingerprint").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s)).ok_or("unavailable")?.to_string();
    let parts = parse_envelope(&envelope).ok_or("unavailable")?;
    let completion = envelope.get("completion").ok_or("unavailable")?;
    if canonical_sha256_pg(&envelope) != envelope_digest
        || canonical_sha256_pg(completion) != completion_fingerprint
    {
        return Err("unavailable");
    }
    Ok(StoredEnvelope {
        envelope,
        id: parts.id,
        work_id: parts.work_id,
        task_id: parts.task_id,
        task_title: parts.task_title,
        sender_user_id: parts.sender_user_id,
        recipient: parts.recipient,
        created_at: parts.created_at,
        replacement_artifact_id: parts.replacement_artifact_id,
        replacement_revision_id: parts.replacement_revision_id,
        envelope_digest,
        recipient_binding_digest,
        completion_fingerprint,
    })
}

pub fn parse_action_record(raw: &Value) -> Option<ActionRecord> {
    const KEYS: [&str; 6] = ["contract", "workId", "envelopeId", "phase", "envelopeDigest", "evidence"];
    if !json_has_exact_keys(raw, &KEYS) {
        return None;
    }
    let o = raw.as_object()?;
    if o.get("contract").and_then(Value::as_str) != Some(HANDOFF_ACTION_CONTRACT) {
        return None;
    }
    let work_id = o.get("workId")?.as_str()?.to_string();
    let envelope_id = o.get("envelopeId")?.as_str()?.to_string();
    let phase = EnvelopeActionPhase::parse(o.get("phase")?.as_str()?)?;
    let envelope_digest = o.get("envelopeDigest").and_then(Value::as_str).filter(|s| is_sha256_hex_lower(s))?.to_string();
    let ev = o.get("evidence")?;
    if !json_has_exact_keys(ev, &["actorUserId", "requestId", "at"]) {
        return None;
    }
    let evo = ev.as_object()?;
    let actor_user_id = evo.get("actorUserId").and_then(Value::as_str).filter(|s| is_identity_id(s))?.to_string();
    let request_id = evo.get("requestId").and_then(Value::as_str).filter(|s| is_identity_id(s))?.to_string();
    let at = evo.get("at").and_then(Value::as_str).filter(|s| parse_iso8601_ms(s).is_some())?.to_string();
    Some(ActionRecord { work_id, envelope_id, phase, envelope_digest, evidence: ActionEvidence { actor_user_id, request_id, at } })
}
