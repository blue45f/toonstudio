//! `studio-project-graph` 검수(Review)·코멘트 영속 로직 (`CoreStorage` 인메모리 구현).

use serde_json::{json, Value};
use std::sync::RwLock;

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::storage::StoreInner;
use crate::storage_types::{StorageError, StudioReviewCommentRecord, StudioReviewRecord};

fn str_field<'a>(
    obj: &'a serde_json::Map<String, Value>,
    key: &str,
) -> Result<&'a str, StorageError> {
    obj.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| StorageError::BadRequest(format!("{key} is required")))
}

fn review_summary_json(inner: &StoreInner, review: &StudioReviewRecord) -> Value {
    let open_required = inner
        .comments_by_review
        .get(&review.id)
        .into_iter()
        .flatten()
        .filter_map(|cid| inner.review_comments.get(cid))
        .filter(|c| c.severity == "required" && (c.status == "open" || c.status == "reopened"))
        .count();
    json!({
        "id": review.id,
        "artifactId": review.artifact_id,
        "revisionId": review.revision_id,
        "requestedBy": review.requested_by,
        "title": review.title,
        "status": review.status,
        "decidedAt": review.decided_at,
        "decidedBy": review.decided_by,
        "createdAt": review.created_at,
        "updatedAt": review.updated_at,
        "reviewerIds": review.reviewer_ids,
        "openRequiredCommentCount": open_required,
    })
}

pub(crate) fn list_reviews(
    lock: &RwLock<StoreInner>,
    actor: &str,
    artifact_id: &str,
) -> Result<Vec<Value>, StorageError> {
    let g = lock
        .read()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let artifact = g
        .artifacts
        .get(artifact_id)
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    Ok(g.reviews_by_artifact
        .get(artifact_id)
        .into_iter()
        .flatten()
        .filter_map(|rid| g.reviews.get(rid).map(|r| review_summary_json(&g, r)))
        .collect())
}

pub(crate) fn get_review(
    lock: &RwLock<StoreInner>,
    actor: &str,
    review_id: &str,
) -> Result<Value, StorageError> {
    let g = lock
        .read()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let review = g
        .reviews
        .get(review_id)
        .ok_or_else(|| StorageError::NotFound("review".into()))?;
    let artifact = g
        .artifacts
        .get(&review.artifact_id)
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor && !review.reviewer_ids.iter().any(|r| r == actor) {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let comments: Vec<StudioReviewCommentRecord> = g
        .comments_by_review
        .get(review_id)
        .into_iter()
        .flatten()
        .filter_map(|cid| g.review_comments.get(cid).cloned())
        .collect();
    let mut val = review_summary_json(&g, review);
    if let Some(obj) = val.as_object_mut() {
        obj.insert(
            "comments".into(),
            serde_json::to_value(comments).unwrap_or_else(|_| json!([])),
        );
    }
    Ok(val)
}

pub(crate) fn create_review(
    lock: &RwLock<StoreInner>,
    actor: &str,
    artifact_id: &str,
    input: &Value,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let artifact = g
        .artifacts
        .get(artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let obj = input
        .as_object()
        .ok_or_else(|| StorageError::BadRequest("invalid body".into()))?;
    let review_id = str_field(obj, "id")?.to_string();
    let revision_id = str_field(obj, "revisionId")?.to_string();
    if !g
        .revisions
        .get(&revision_id)
        .is_some_and(|r| r.artifact_id == artifact_id)
    {
        return Err(StorageError::NotFound("revision".into()));
    }
    let title = str_field(obj, "title")?.to_string();
    let reviewer_ids: Vec<String> = obj
        .get("reviewerIds")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .filter(|v: &Vec<String>| !v.is_empty())
        .ok_or_else(|| StorageError::BadRequest("reviewerIds is required".into()))?;
    if g.reviews.contains_key(&review_id) {
        return Err(StorageError::Conflict {
            code: "studio_project_identity_conflict".into(),
            message: "review exists".into(),
            details: None,
        });
    }
    let now = format_iso8601_utc(unix_timestamp_ms());
    let review = StudioReviewRecord {
        id: review_id.clone(),
        artifact_id: artifact_id.to_string(),
        revision_id,
        requested_by: Some(actor.to_string()),
        title,
        status: "open".into(),
        reviewer_ids,
        decided_at: None,
        decided_by: None,
        created_at: now.clone(),
        updated_at: now,
    };
    g.reviews.insert(review_id.clone(), review.clone());
    g.reviews_by_artifact
        .entry(artifact_id.to_string())
        .or_default()
        .push(review_id);
    Ok(review_summary_json(&g, &review))
}

pub(crate) fn decide_review(
    lock: &RwLock<StoreInner>,
    actor: &str,
    review_id: &str,
    status: &str,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let review = g
        .reviews
        .get(review_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("review".into()))?;
    let artifact = g
        .artifacts
        .get(&review.artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor && !review.reviewer_ids.iter().any(|r| r == actor) {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    if status == "approved" {
        let open_required = g
            .comments_by_review
            .get(review_id)
            .into_iter()
            .flatten()
            .filter_map(|cid| g.review_comments.get(cid))
            .any(|c| c.severity == "required" && (c.status == "open" || c.status == "reopened"));
        if open_required {
            return Err(StorageError::Conflict {
                code: "open_required_comments".into(),
                message: "해결되지 않은 필수 검수 코멘트가 남아 있어요.".into(),
                details: None,
            });
        }
    }
    let now = format_iso8601_utc(unix_timestamp_ms());
    if let Some(r) = g.reviews.get_mut(review_id) {
        r.status = status.to_string();
        r.decided_at = Some(now.clone());
        r.decided_by = Some(actor.to_string());
        r.updated_at = now;
    }
    let updated = g
        .reviews
        .get(review_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("review".into()))?;
    Ok(review_summary_json(&g, &updated))
}

pub(crate) fn assign_reviewers(
    lock: &RwLock<StoreInner>,
    actor: &str,
    review_id: &str,
    reviewer_ids: Vec<String>,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let review = g
        .reviews
        .get(review_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("review".into()))?;
    let artifact = g
        .artifacts
        .get(&review.artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let now = format_iso8601_utc(unix_timestamp_ms());
    if let Some(r) = g.reviews.get_mut(review_id) {
        r.reviewer_ids = reviewer_ids;
        r.updated_at = now;
    }
    let updated = g
        .reviews
        .get(review_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("review".into()))?;
    Ok(review_summary_json(&g, &updated))
}

pub(crate) fn create_review_comment(
    lock: &RwLock<StoreInner>,
    actor: &str,
    review_id: &str,
    input: &Value,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let review = g
        .reviews
        .get(review_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("review".into()))?;
    let artifact = g
        .artifacts
        .get(&review.artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor && !review.reviewer_ids.iter().any(|r| r == actor) {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let obj = input
        .as_object()
        .ok_or_else(|| StorageError::BadRequest("invalid body".into()))?;
    let comment_id = str_field(obj, "id")?.to_string();
    let body = str_field(obj, "body")?.to_string();
    let severity = str_field(obj, "severity")?.to_string();
    let anchor = obj.get("anchor").cloned().unwrap_or_else(crate::http_types::json_empty_object);
    let assignee_ids: Vec<String> = obj
        .get("assigneeIds")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let now = format_iso8601_utc(unix_timestamp_ms());
    let comment = StudioReviewCommentRecord {
        id: comment_id.clone(),
        review_id: review_id.to_string(),
        artifact_id: review.artifact_id,
        anchor,
        author_id: actor.to_string(),
        body,
        severity,
        status: "open".into(),
        assignee_ids,
        created_at: now.clone(),
        updated_at: now,
        due_at: obj.get("dueAt").and_then(Value::as_str).map(str::to_string),
        resolution_revision_id: None,
        resolved_by: None,
    };
    g.review_comments
        .insert(comment_id.clone(), comment.clone());
    g.comments_by_review
        .entry(review_id.to_string())
        .or_default()
        .push(comment_id);
    Ok(serde_json::to_value(comment).unwrap_or_else(|_| crate::http_types::json_empty_object()))
}

pub(crate) fn resolve_review_comment(
    lock: &RwLock<StoreInner>,
    actor: &str,
    comment_id: &str,
    resolution_revision_id: &str,
    status: &str,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let existing = g
        .review_comments
        .get(comment_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("comment".into()))?;
    let artifact = g
        .artifacts
        .get(&existing.artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let now = format_iso8601_utc(unix_timestamp_ms());
    if let Some(c) = g.review_comments.get_mut(comment_id) {
        c.status = status.to_string();
        c.resolution_revision_id = Some(resolution_revision_id.to_string());
        c.resolved_by = Some(actor.to_string());
        c.updated_at = now;
    }
    let updated = g
        .review_comments
        .get(comment_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("comment".into()))?;
    Ok(serde_json::to_value(updated).unwrap_or_else(|_| crate::http_types::json_empty_object()))
}

pub(crate) fn reopen_review_comment(
    lock: &RwLock<StoreInner>,
    actor: &str,
    comment_id: &str,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let existing = g
        .review_comments
        .get(comment_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("comment".into()))?;
    let artifact = g
        .artifacts
        .get(&existing.artifact_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("artifact".into()))?;
    let proj = g
        .projects
        .get(&artifact.project_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("project".into()))?;
    if proj.owner_user_id != actor {
        return Err(StorageError::Forbidden("studio_project_forbidden".into()));
    }
    let now = format_iso8601_utc(unix_timestamp_ms());
    if let Some(c) = g.review_comments.get_mut(comment_id) {
        c.status = "reopened".into();
        c.resolution_revision_id = None;
        c.resolved_by = None;
        c.updated_at = now;
    }
    let updated = g
        .review_comments
        .get(comment_id)
        .cloned()
        .ok_or_else(|| StorageError::NotFound("comment".into()))?;
    Ok(serde_json::to_value(updated).unwrap_or_else(|_| crate::http_types::json_empty_object()))
}
