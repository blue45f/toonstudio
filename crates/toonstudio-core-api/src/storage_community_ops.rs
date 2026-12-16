//! `feedback`, `community-participation`, `operation-policy`, `business-inquiry` 인메모리 저장소 연산.

use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use std::sync::RwLock;

use crate::crypto::{parse_iso8601_ms, random_uuid_v4};
use crate::operation_policy_logic::{
    build_operation_policy_preview, initial_operation_policy, operation_transition_blockers,
    policy_digest, resolve_operation_policy,
};
use crate::storage_domain_types::{
    BusinessInquiryRecord, FeedbackListFilter, FeedbackPostRecord, FeedbackProgressUpdateInput,
    FeedbackReplyRecord, NewBusinessInquiryInput, NewFeedbackPostInput, NewFeedbackReplyInput,
    OperationPolicyApplyInput, OperationPolicyAuditRecord, OperationPolicyReceiptRecord,
    OperationPolicyStateRecord, ParticipationRecord,
};
use crate::storage_inner::StoreInner;
use crate::storage_types::StorageError;

fn lock_write(
    inner: &RwLock<StoreInner>,
) -> Result<std::sync::RwLockWriteGuard<'_, StoreInner>, StorageError> {
    inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))
}

fn lock_read(
    inner: &RwLock<StoreInner>,
) -> Result<std::sync::RwLockReadGuard<'_, StoreInner>, StorageError> {
    inner
        .read()
        .map_err(|_| StorageError::Unavailable("lock".into()))
}

fn is_official_role(g: &StoreInner, uid: &str) -> bool {
    g.users_by_id
        .get(uid)
        .is_some_and(|u| u.status == "active" && matches!(u.role.as_str(), "admin" | "operator"))
}

fn is_active_admin_only(g: &StoreInner, uid: &str) -> bool {
    g.users_by_id
        .get(uid)
        .is_some_and(|u| u.status == "active" && u.role == "admin")
}

fn progress_label(p: &str) -> &'static str {
    match p {
        "reviewing" => "검토 중",
        "planned" => "예정",
        "in_progress" => "진행 중",
        "completed" => "반영 완료",
        "not_planned" => "보류",
        _ => "접수",
    }
}

pub(crate) fn check_rate_limit(
    inner: &RwLock<StoreInner>,
    key: &str,
    limit: usize,
    window_ms: u64,
    now_ms: u64,
) -> bool {
    let Ok(mut g) = inner.write() else {
        return false;
    };
    let cutoff = now_ms.saturating_sub(window_ms);
    let recent = g
        .rate_limits
        .get(key)
        .map(|v| {
            v.iter()
                .copied()
                .filter(|&t| t > cutoff)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if recent.len() >= limit {
        return false;
    }
    let mut updated = recent;
    updated.push(now_ms);
    if g.rate_limits.len() >= 10_000 && !g.rate_limits.contains_key(key) {
        if let Some(oldest) = g.rate_limits.keys().next().cloned() {
            g.rate_limits.remove(&oldest);
        }
    }
    g.rate_limits.insert(key.to_string(), updated);
    true
}

fn author_json(g: &StoreInner, uid: &str) -> Value {
    if let Some(u) = g.users_by_id.get(uid) {
        json!({
            "id": u.id,
            "name": u.name.clone().unwrap_or_else(|| "익명".into()),
            "avatar": u.avatar,
        })
    } else {
        json!({ "id": uid, "name": "익명", "avatar": "" })
    }
}

fn build_post_view(g: &StoreInner, post: &FeedbackPostRecord, viewer_id: Option<&str>) -> Value {
    let reply_count = g
        .feedback_replies
        .values()
        .filter(|r| r.post_id == post.id)
        .count();
    let vote_count = g
        .feedback_votes
        .keys()
        .filter(|(pid, _)| pid == &post.id)
        .count();
    let viewer_voted = viewer_id.is_some_and(|v| {
        g.feedback_votes
            .contains_key(&(post.id.clone(), v.to_string()))
    });
    json!({
        "id": post.id,
        "category": post.category,
        "title": post.title,
        "text": post.text,
        "tags": post.tags,
        "status": post.status,
        "progress": post.progress,
        "metadata": post.metadata,
        "answeredAt": post.answered_at,
        "createdAt": post.created_at,
        "author": author_json(g, &post.user_id),
        "replyCount": reply_count,
        "voteCount": vote_count,
        "viewerVoted": viewer_voted,
    })
}
pub(crate) fn list_feedback_posts(
    inner: &RwLock<StoreInner>,
    f: &FeedbackListFilter,
) -> Result<Value, StorageError> {
    let g = lock_read(inner)?;
    let mut matched: Vec<&FeedbackPostRecord> = g
        .feedback_posts
        .values()
        .filter(|p| !p.hidden)
        .filter(|p| f.id.as_deref().is_none_or(|id| p.id == id))
        .filter(|p| f.category == "all" || p.category == f.category)
        .filter(|p| f.status == "all" || p.status == f.status)
        .filter(|p| f.progress == "all" || p.progress == f.progress)
        .filter(|p| !f.mine || f.viewer_id.as_deref() == Some(p.user_id.as_str()))
        .filter(|p| {
            f.query.is_empty()
                || p.title.to_ascii_lowercase().contains(&f.query)
                || p.text.to_ascii_lowercase().contains(&f.query)
        })
        .filter(|p| f.tag.is_empty() || p.tags.iter().any(|t| t.to_ascii_lowercase() == f.tag))
        .collect();
    matched.sort_by(|a, b| {
        let ta = parse_iso8601_ms(&a.created_at).unwrap_or(0);
        let tb = parse_iso8601_ms(&b.created_at).unwrap_or(0);
        tb.cmp(&ta).then_with(|| b.id.cmp(&a.id))
    });
    let filtered: Vec<&FeedbackPostRecord> = matched
        .into_iter()
        .filter(|p| match (f.cursor_ms, f.cursor_id.as_deref()) {
            (Some(cms), Some(cid)) => {
                let ts = parse_iso8601_ms(&p.created_at).unwrap_or(0);
                let cms_i = i64::try_from(cms).unwrap_or(i64::MAX);
                ts < cms_i || (ts == cms_i && p.id.as_str() < cid)
            }
            _ => true,
        })
        .collect();
    let has_more = filtered.len() > f.limit;
    let page: Vec<&FeedbackPostRecord> = filtered.into_iter().take(f.limit).collect();
    let next_cursor = if has_more {
        page.last().map(|last| {
            let ms = parse_iso8601_ms(&last.created_at).unwrap_or(0);
            format!("{ms}:{}", last.id)
        })
    } else {
        None
    };
    let viewer = f.viewer_id.as_deref();
    let items: Vec<Value> = page
        .iter()
        .map(|p| build_post_view(&g, p, viewer))
        .collect();
    let can_manage = viewer.is_some_and(|v| is_official_role(&g, v));
    Ok(json!({
        "contractVersion": 2,
        "items": items,
        "nextCursor": next_cursor,
        "hasMore": has_more,
        "canManage": can_manage,
    }))
}

pub(crate) fn get_feedback_post(
    inner: &RwLock<StoreInner>,
    post_id: &str,
    viewer_id: Option<&str>,
) -> Result<Value, StorageError> {
    let g = lock_read(inner)?;
    let Some(post) = g.feedback_posts.get(post_id).filter(|p| !p.hidden) else {
        return Err(StorageError::NotFound(
            "게시글을 찾을 수 없거나 비공개 처리되었어요.".into(),
        ));
    };
    Ok(build_post_view(&g, post, viewer_id))
}

pub(crate) fn create_feedback_post(
    inner: &RwLock<StoreInner>,
    uid: &str,
    input: NewFeedbackPostInput,
    now_iso: &str,
) -> Result<(FeedbackPostRecord, Value), StorageError> {
    let mut g = lock_write(inner)?;
    let id = random_uuid_v4();
    let rec = FeedbackPostRecord {
        id: id.clone(),
        user_id: uid.to_string(),
        category: input.category,
        title: input.title,
        text: input.text,
        tags: input.tags,
        hidden: false,
        progress: "received".into(),
        metadata: input.metadata,
        status: "open".into(),
        answered_at: None,
        created_at: now_iso.to_string(),
    };
    g.feedback_posts.insert(id, rec.clone());
    let view = build_post_view(&g, &rec, Some(uid));
    Ok((rec, view))
}

pub(crate) fn list_feedback_replies(
    inner: &RwLock<StoreInner>,
    post_id: &str,
) -> Result<Vec<Value>, StorageError> {
    let g = lock_read(inner)?;
    if g.feedback_posts.get(post_id).is_none_or(|p| p.hidden) {
        return Err(StorageError::NotFound(
            "게시글을 찾을 수 없거나 비공개 처리되었어요.".into(),
        ));
    }
    let mut flat: Vec<&FeedbackReplyRecord> = g
        .feedback_replies
        .values()
        .filter(|r| r.post_id == post_id)
        .collect();
    flat.sort_by(|a, b| {
        a.created_at
            .cmp(&b.created_at)
            .then_with(|| a.id.cmp(&b.id))
    });
    Ok(build_reply_tree(&g, &flat, None))
}

fn build_reply_tree(
    g: &StoreInner,
    rows: &[&FeedbackReplyRecord],
    parent: Option<&str>,
) -> Vec<Value> {
    rows.iter()
        .filter(|r| r.parent_id.as_deref() == parent)
        .map(|r| {
            let children = build_reply_tree(g, rows, Some(&r.id));
            json!({
                "id": r.id,
                "postId": r.post_id,
                "parentId": r.parent_id,
                "author": author_json(g, &r.user_id),
                "text": r.text,
                "isOfficial": r.is_official,
                "createdAt": r.created_at,
                "children": children,
            })
        })
        .collect()
}

pub(crate) fn create_feedback_reply(
    inner: &RwLock<StoreInner>,
    input: NewFeedbackReplyInput,
    now_iso: &str,
) -> Result<(FeedbackReplyRecord, Option<FeedbackPostRecord>, Value), StorageError> {
    let mut g = lock_write(inner)?;
    let Some(post_status) = g
        .feedback_posts
        .get(&input.post_id)
        .filter(|p| !p.hidden)
        .map(|p| p.status.clone())
    else {
        return Err(StorageError::NotFound(
            "답변할 게시글을 찾을 수 없어요.".into(),
        ));
    };
    let mut seen = HashSet::new();
    let mut cur_parent = input.parent_id.clone();
    while let Some(pid) = cur_parent {
        if seen.len() >= 4 || !seen.insert(pid.clone()) {
            return Err(StorageError::BadRequest(
                "답변은 최대 4단계까지만 작성할 수 있어요.".into(),
            ));
        }
        let Some(p) = g
            .feedback_replies
            .get(&pid)
            .filter(|r| r.post_id == input.post_id)
        else {
            return Err(StorageError::BadRequest(
                "답변의 상위 항목을 찾을 수 없어요.".into(),
            ));
        };
        cur_parent = p.parent_id.clone();
    }
    let is_official = is_official_role(&g, &input.user_id);
    let reply = FeedbackReplyRecord {
        id: random_uuid_v4(),
        post_id: input.post_id.clone(),
        parent_id: input.parent_id,
        user_id: input.user_id.clone(),
        text: input.text,
        is_official,
        created_at: now_iso.to_string(),
    };
    g.feedback_replies.insert(reply.id.clone(), reply.clone());
    let updated_post = if is_official && post_status != "answered" {
        if let Some(p) = g.feedback_posts.get_mut(&input.post_id) {
            p.status = "answered".into();
            p.answered_at = Some(now_iso.to_string());
            Some(p.clone())
        } else {
            None
        }
    } else {
        None
    };
    let view = json!({
        "id": reply.id,
        "postId": reply.post_id,
        "parentId": reply.parent_id,
        "text": reply.text,
        "isOfficial": reply.is_official,
        "author": author_json(&g, &reply.user_id),
        "createdAt": reply.created_at,
    });
    Ok((reply, updated_post, view))
}
pub(crate) fn set_feedback_vote(
    inner: &RwLock<StoreInner>,
    post_id: &str,
    uid: &str,
    voted: bool,
) -> Result<(bool, usize), StorageError> {
    let mut g = lock_write(inner)?;
    if g.feedback_posts.get(post_id).is_none_or(|p| p.hidden) {
        return Err(StorageError::NotFound(
            "공감할 게시글을 찾을 수 없어요.".into(),
        ));
    }
    let key = (post_id.to_string(), uid.to_string());
    if voted {
        g.feedback_votes.insert(key, "1".into());
    } else {
        g.feedback_votes.remove(&key);
    }
    let count = g
        .feedback_votes
        .keys()
        .filter(|(pid, _)| pid == post_id)
        .count();
    Ok((voted, count))
}

pub(crate) fn update_feedback_progress(
    inner: &RwLock<StoreInner>,
    input: FeedbackProgressUpdateInput,
    now_iso: &str,
) -> Result<
    (
        Option<FeedbackPostRecord>,
        Option<FeedbackReplyRecord>,
        Value,
    ),
    StorageError,
> {
    let mut g = lock_write(inner)?;
    if !is_official_role(&g, &input.user_id) {
        return Err(StorageError::Forbidden(
            "운영자만 처리 상태를 변경할 수 있어요.".into(),
        ));
    }
    let Some(current_progress) = g
        .feedback_posts
        .get(&input.post_id)
        .filter(|p| !p.hidden)
        .map(|p| p.progress.clone())
    else {
        return Err(StorageError::NotFound("게시글을 찾을 수 없어요.".into()));
    };
    if current_progress != input.expected_progress {
        return Err(StorageError::Conflict {
            code: "PROGRESS_CONFLICT".into(),
            message: "처리 상태가 변경되었어요. 새로고침 후 다시 확인해 주세요.".into(),
            details: None,
        });
    }
    if current_progress == input.progress {
        let post = g.feedback_posts.get(&input.post_id).expect("exists");
        let view = build_post_view(&g, post, Some(&input.user_id));
        return Ok((None, None, view));
    }
    let updated_post = {
        let post = g.feedback_posts.get_mut(&input.post_id).expect("exists");
        post.progress = input.progress.clone();
        post.status = "answered".into();
        post.answered_at = Some(now_iso.to_string());
        post.clone()
    };
    let reply = FeedbackReplyRecord {
        id: random_uuid_v4(),
        post_id: input.post_id.clone(),
        parent_id: None,
        user_id: input.user_id.clone(),
        text: format!(
            "[처리 상태: {}]\n{}",
            progress_label(&input.progress),
            input.note
        ),
        is_official: true,
        created_at: now_iso.to_string(),
    };
    g.feedback_replies.insert(reply.id.clone(), reply.clone());
    let view = build_post_view(&g, &updated_post, Some(&input.user_id));
    Ok((Some(updated_post), Some(reply), view))
}

pub(crate) fn accept_participation(
    inner: &RwLock<StoreInner>,
    rec: ParticipationRecord,
) -> Result<(bool, bool), StorageError> {
    let mut g = lock_write(inner)?;
    g.participation_records
        .retain(|_, r| r.expires_at_ms > rec.created_at_ms);
    if let Some(existing) = g.participation_records.get(&rec.receipt_id) {
        return Ok((existing.request_hash == rec.request_hash, false));
    }
    g.participation_records.insert(rec.receipt_id.clone(), rec);
    Ok((true, true))
}

pub(crate) fn withdraw_participation(
    inner: &RwLock<StoreInner>,
    submission_id: &str,
    withdrawal_hash: &str,
    now_ms: u64,
) -> Result<bool, StorageError> {
    let mut g = lock_write(inner)?;
    let valid = g
        .participation_records
        .get(submission_id)
        .is_some_and(|r| r.expires_at_ms > now_ms && r.withdrawal_hash == withdrawal_hash);
    if !valid {
        return Ok(false);
    }
    g.participation_records.remove(submission_id);
    Ok(true)
}

fn inc_bucket(map: &mut BTreeMap<String, usize>, key: Option<&str>) {
    if let Some(k) = key {
        if let Some(slot) = map.get_mut(k) {
            *slot += 1;
        }
    }
}

pub(crate) fn summarize_participation(
    inner: &RwLock<StoreInner>,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let g = lock_read(inner)?;
    let valid_creators: Vec<&ParticipationRecord> = g
        .participation_records
        .values()
        .filter(|r| r.expires_at_ms > now_ms && r.role == "creator")
        .collect();
    let total = valid_creators.len();
    let breakdown_available = total >= 5;
    if !breakdown_available {
        return Ok(json!({
            "source": "self-reported-survey",
            "totalResponses": total,
            "minCohortForBreakdown": 5,
            "breakdownAvailable": false,
            "teamSizeCounts": Value::Null,
            "collaborationToolCounts": Value::Null,
            "collaborationPainCounts": Value::Null,
            "handoffWaitCounts": Value::Null,
            "collaborationIntentCounts": Value::Null,
            "updatedAt": crate::crypto::format_iso8601_utc(now_ms),
        }));
    }
    let mut team_size: BTreeMap<String, usize> =
        ["solo", "2-3", "4-6", "7-10", "11-plus", "forming"]
            .into_iter()
            .map(|k| (k.to_string(), 0))
            .collect();
    let mut tools: BTreeMap<String, usize> = [
        "chat",
        "email",
        "shared-drive",
        "spreadsheet",
        "project-tool",
        "in-person",
        "none",
    ]
    .into_iter()
    .map(|k| (k.to_string(), 0))
    .collect();
    let mut pains: BTreeMap<String, usize> = [
        "version-confusion",
        "unclear-feedback",
        "approval-delay",
        "handoff-context",
        "role-ownership",
        "none",
        "unsure",
    ]
    .into_iter()
    .map(|k| (k.to_string(), 0))
    .collect();
    let mut waits: BTreeMap<String, usize> = [
        "under-hour",
        "same-day",
        "one-two-days",
        "three-plus-days",
        "unknown",
        "not-applicable",
    ]
    .into_iter()
    .map(|k| (k.to_string(), 0))
    .collect();
    let mut intent: BTreeMap<String, usize> = ["yes", "maybe", "no"]
        .into_iter()
        .map(|k| (k.to_string(), 0))
        .collect();
    for rec in valid_creators {
        let Some(ans) = rec.payload.get("answers").and_then(Value::as_object) else {
            continue;
        };
        inc_bucket(&mut team_size, ans.get("teamSize").and_then(Value::as_str));
        if let Some(arr) = ans.get("collaborationTools").and_then(Value::as_array) {
            for t in arr {
                inc_bucket(&mut tools, t.as_str());
            }
        }
        inc_bucket(
            &mut pains,
            ans.get("collaborationPain").and_then(Value::as_str),
        );
        inc_bucket(&mut waits, ans.get("handoffWait").and_then(Value::as_str));
        inc_bucket(
            &mut intent,
            ans.get("collaborationIntent").and_then(Value::as_str),
        );
    }
    Ok(json!({
        "source": "self-reported-survey",
        "totalResponses": total,
        "minCohortForBreakdown": 5,
        "breakdownAvailable": true,
        "teamSizeCounts": team_size,
        "collaborationToolCounts": tools,
        "collaborationPainCounts": pains,
        "handoffWaitCounts": waits,
        "collaborationIntentCounts": intent,
        "updatedAt": crate::crypto::format_iso8601_utc(now_ms),
    }))
}

pub(crate) fn list_participation_admin(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    limit: usize,
    before: Option<&str>,
    now_ms: u64,
) -> Result<Vec<Value>, StorageError> {
    let g = lock_read(inner)?;
    if !is_official_role(&g, actor_id) {
        return Err(StorageError::Forbidden(
            "관리자만 참여 응답을 조회할 수 있어요.".into(),
        ));
    }
    let before_anchor = before
        .and_then(|id| g.participation_records.get(id))
        .map(|r| (r.created_at_ms, r.receipt_id.clone()));
    let mut rows: Vec<&ParticipationRecord> = g
        .participation_records
        .values()
        .filter(|r| r.expires_at_ms > now_ms)
        .filter(|r| match &before_anchor {
            Some((ms, bid)) => {
                r.created_at_ms < *ms || (r.created_at_ms == *ms && &r.receipt_id < bid)
            }
            None => true,
        })
        .collect();
    rows.sort_by(|a, b| {
        b.created_at_ms
            .cmp(&a.created_at_ms)
            .then_with(|| b.receipt_id.cmp(&a.receipt_id))
    });
    Ok(rows
        .into_iter()
        .take(limit)
        .map(|r| {
            json!({
                "receiptId": r.receipt_id,
                "payload": r.payload,
                "createdAt": r.created_at,
                "expiresAt": r.expires_at,
            })
        })
        .collect())
}

fn ensure_op_policy_mut(g: &mut StoreInner, now_iso: &str) -> OperationPolicyStateRecord {
    g.operation_policy
        .get_or_insert_with(|| OperationPolicyStateRecord {
            revision: 0,
            draft: initial_operation_policy(),
            updated_at: now_iso.to_string(),
        })
        .clone()
}

pub(crate) fn get_operation_policy_public(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    let mut g = lock_write(inner)?;
    let active = g
        .users_by_id
        .get(actor_id)
        .is_some_and(|u| u.status == "active");
    if !active {
        return Err(StorageError::Forbidden("로그인이 필요해요.".into()));
    }
    let rec = ensure_op_policy_mut(&mut g, &now_iso);
    Ok(resolve_operation_policy(&rec, fingerprint, now_ms))
}

pub(crate) fn get_operation_policy_admin(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    let mut g = lock_write(inner)?;
    if !is_active_admin_only(&g, actor_id) {
        return Err(StorageError::Forbidden(
            "운영 모드는 서비스 관리자만 관리할 수 있어요.".into(),
        ));
    }
    let policy = ensure_op_policy_mut(&mut g, &now_iso);
    let effective = resolve_operation_policy(&policy, fingerprint, now_ms);
    let mut audits: Vec<&OperationPolicyAuditRecord> = g.operation_policy_audits.iter().collect();
    audits.sort_by_key(|a| std::cmp::Reverse(a.revision));
    let audit_json: Vec<Value> = audits
        .into_iter()
        .take(30)
        .map(|a| {
            json!({
                "revision": a.revision,
                "actorUserId": a.actor_user_id,
                "reason": a.reason,
                "occurredAt": a.occurred_at,
            })
        })
        .collect();
    Ok(json!({
        "policy": policy,
        "effective": effective,
        "runtimeFingerprint": fingerprint,
        "audit": audit_json,
    }))
}

pub(crate) fn preview_operation_policy(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    expected_rev: i64,
    draft: Value,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    let mut g = lock_write(inner)?;
    if !is_active_admin_only(&g, actor_id) {
        return Err(StorageError::Forbidden(
            "운영 모드는 서비스 관리자만 관리할 수 있어요.".into(),
        ));
    }
    let rec = ensure_op_policy_mut(&mut g, &now_iso);
    if rec.revision != expected_rev {
        return Err(StorageError::Conflict {
            code: "operation_policy_conflict".into(),
            message: "다른 관리자가 설정을 변경했어요. 최신 내용을 다시 확인해주세요.".into(),
            details: Some(json!({ "currentRevision": rec.revision })),
        });
    }
    Ok(build_operation_policy_preview(
        &rec,
        &draft,
        fingerprint,
        now_ms,
    ))
}

pub(crate) type OperationPolicyAppliedBundle = (
    OperationPolicyStateRecord,
    OperationPolicyAuditRecord,
    OperationPolicyReceiptRecord,
);

pub(crate) fn apply_operation_policy(
    inner: &RwLock<StoreInner>,
    input: OperationPolicyApplyInput,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<(Value, Option<OperationPolicyAppliedBundle>), StorageError> {
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    let mut g = lock_write(inner)?;
    if !is_active_admin_only(&g, &input.actor_user_id) {
        return Err(StorageError::Forbidden(
            "운영 모드는 서비스 관리자만 관리할 수 있어요.".into(),
        ));
    }
    let rec = ensure_op_policy_mut(&mut g, &now_iso);
    if let Some(prev) = g
        .operation_policy_receipts
        .get(&(input.actor_user_id.clone(), input.mutation_id.clone()))
    {
        if prev.request_digest != input.request_digest {
            return Err(StorageError::Conflict {
                code: "MUTATION_ID_CONFLICT".into(),
                message: "같은 요청 ID의 내용이 달라요.".into(),
                details: None,
            });
        }
        return Ok((json!({ "acceptedRevision": prev.accepted_revision }), None));
    }
    if rec.revision != input.expected_revision {
        return Err(StorageError::Conflict {
            code: "operation_policy_conflict".into(),
            message: "다른 관리자가 설정을 변경했어요. 최신 내용을 다시 확인해주세요.".into(),
            details: Some(json!({ "currentRevision": rec.revision })),
        });
    }
    let preview = build_operation_policy_preview(&rec, &input.draft, fingerprint, now_ms);
    let blockers = operation_transition_blockers(&input.draft, fingerprint, now_ms);
    if !blockers.is_empty() {
        return Err(StorageError::Conflict {
            code: "license_review_required".into(),
            message: blockers.join(" "),
            details: None,
        });
    }
    if preview.get("digest").and_then(Value::as_str) != Some(input.preview_digest.as_str()) {
        return Err(StorageError::Conflict {
            code: "DIGEST_MISMATCH".into(),
            message: "변경 내용을 다시 미리 확인해주세요.".into(),
            details: None,
        });
    }
    let new_rev = rec.revision + 1;
    let next_state = OperationPolicyStateRecord {
        revision: new_rev,
        draft: input.draft.clone(),
        updated_at: now_iso.clone(),
    };
    let audit = OperationPolicyAuditRecord {
        revision: new_rev,
        actor_user_id: input.actor_user_id.clone(),
        reason: input.reason,
        before_digest: policy_digest(&rec.draft),
        after_digest: policy_digest(&input.draft),
        occurred_at: now_iso,
    };
    let receipt = OperationPolicyReceiptRecord {
        actor_user_id: input.actor_user_id.clone(),
        mutation_id: input.mutation_id.clone(),
        request_digest: input.request_digest,
        accepted_revision: new_rev,
    };
    g.operation_policy = Some(next_state.clone());
    g.operation_policy_audits.push(audit.clone());
    g.operation_policy_receipts
        .insert((input.actor_user_id, input.mutation_id), receipt.clone());
    Ok((
        json!({ "acceptedRevision": new_rev }),
        Some((next_state, audit, receipt)),
    ))
}

pub(crate) fn create_business_inquiry(
    inner: &RwLock<StoreInner>,
    input: NewBusinessInquiryInput,
    now_ms: u64,
    now_iso: &str,
) -> Result<Option<BusinessInquiryRecord>, StorageError> {
    let mut g = lock_write(inner)?;
    let dup_cutoff = now_ms.saturating_sub(12 * 60 * 60 * 1000);
    if g.business_inquiries
        .values()
        .any(|b| b.fingerprint == input.fingerprint && b.created_at_ms >= dup_cutoff)
    {
        return Ok(None);
    }
    let rate_cutoff = now_ms.saturating_sub(60 * 60 * 1000);
    let recent_count = g
        .business_inquiries
        .values()
        .filter(|b| b.email == input.email && b.created_at_ms >= rate_cutoff)
        .count();
    if recent_count >= 4 {
        return Err(StorageError::Conflict {
            code: "RATE_LIMITED".into(),
            message: "문의가 연속으로 접수됐어요. 잠시 후 다시 시도해 주세요.".into(),
            details: None,
        });
    }
    let rec = BusinessInquiryRecord {
        id: random_uuid_v4(),
        inquiry_type: input.inquiry_type,
        organization: input.organization,
        contact_name: input.contact_name,
        email: input.email,
        website: input.website,
        message: input.message,
        source_path: input.source_path,
        consent_version: input.consent_version,
        fingerprint: input.fingerprint,
        status: "new".into(),
        created_at: now_iso.to_string(),
        created_at_ms: now_ms,
        updated_at: now_iso.to_string(),
    };
    g.business_inquiries.insert(rec.id.clone(), rec.clone());
    Ok(Some(rec))
}

fn inquiry_json(b: &BusinessInquiryRecord) -> Value {
    json!({
        "id": b.id,
        "type": b.inquiry_type,
        "organization": b.organization,
        "contactName": b.contact_name,
        "email": b.email,
        "website": b.website,
        "message": b.message,
        "sourcePath": b.source_path,
        "status": b.status,
        "createdAt": b.created_at,
        "updatedAt": b.updated_at,
    })
}

pub(crate) fn list_business_inquiries_admin(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    status: Option<&str>,
    limit: usize,
) -> Result<Value, StorageError> {
    let g = lock_read(inner)?;
    if !is_official_role(&g, actor_id) {
        return Err(StorageError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    let mut rows: Vec<&BusinessInquiryRecord> = g
        .business_inquiries
        .values()
        .filter(|b| status.is_none_or(|st| b.status == st))
        .collect();
    rows.sort_by(|a, b| {
        b.created_at_ms
            .cmp(&a.created_at_ms)
            .then_with(|| b.id.cmp(&a.id))
    });
    let total = rows.len();
    let items: Vec<Value> = rows.into_iter().take(limit).map(inquiry_json).collect();
    Ok(json!({ "items": items, "total": total }))
}

pub(crate) fn set_business_inquiry_status(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    inquiry_id: &str,
    status: &str,
    now_iso: &str,
) -> Result<(BusinessInquiryRecord, Value), StorageError> {
    let mut g = lock_write(inner)?;
    if !is_official_role(&g, actor_id) {
        return Err(StorageError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    let Some(rec) = g.business_inquiries.get_mut(inquiry_id) else {
        return Err(StorageError::NotFound("문의를 찾을 수 없어요.".into()));
    };
    rec.status = status.to_string();
    rec.updated_at = now_iso.to_string();
    let snap = rec.clone();
    Ok((snap.clone(), inquiry_json(&snap)))
}
