//! `feedback`, `community-participation`, `operation-policy`, `business-inquiry` 용 WAL 트랜잭션 및 롤백 헬퍼.

use serde_json::{json, Value};
use toonstudio_rust_db::{DbValue, ToonDbError, TxnId};

use crate::crypto::sha256_hex;
use crate::rust_db_adapter::upsert_kv_txn;
use crate::rust_db_hydration::{DbHandle, WriteFaultInjector};
use crate::storage::InMemoryStorage;
use crate::storage_domain_types::{
    BusinessInquiryRecord, FeedbackPostRecord, FeedbackProgressUpdateInput, FeedbackReplyRecord,
    NewBusinessInquiryInput, NewFeedbackPostInput, NewFeedbackReplyInput,
    OperationPolicyApplyInput, OperationPolicyAuditRecord, OperationPolicyReceiptRecord,
    OperationPolicyStateRecord, ParticipationRecord,
};
use crate::storage_types::StorageError;

fn pair_key(a: &str, b: &str) -> String {
    let mut buf = String::with_capacity(a.len() + 1 + b.len());
    buf.push_str(a);
    buf.push('\n');
    buf.push_str(b);
    sha256_hex(buf.as_bytes())
}

fn delete_kv_txn(db: &mut DbHandle, txn: TxnId, ns: &str, key: &str) -> Result<(), ToonDbError> {
    db.execute_in_txn(
        txn,
        "DELETE FROM core_state_kv WHERE ns = $1 AND k = $2",
        &[DbValue::Text(ns.into()), DbValue::Text(key.into())],
    )?;
    Ok(())
}

fn persist_feedback_post_txn(
    db: &mut DbHandle,
    txn: TxnId,
    p: &FeedbackPostRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "feedback_post", &p.id, p)?;
    let tags_json = serde_json::to_string(&p.tags).unwrap_or_else(|_| "[]".into());
    let meta_json = serde_json::to_string(&p.metadata).unwrap_or_else(|_| "{}".into());
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO feedback_post (id, userId, category, title, text, tagsJson, hidden, progress, metadataJson, status, answeredAt, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
        &[
            DbValue::Text(p.id.clone()),
            DbValue::Text(p.user_id.clone()),
            DbValue::Text(p.category.clone()),
            DbValue::Text(p.title.clone()),
            DbValue::Text(p.text.clone()),
            DbValue::Text(tags_json),
            DbValue::Int64(i64::from(p.hidden)),
            DbValue::Text(p.progress.clone()),
            DbValue::Text(meta_json),
            DbValue::Text(p.status.clone()),
            p.answered_at.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(p.created_at.clone()),
        ],
    )?;
    Ok(())
}

fn persist_feedback_reply_txn(
    db: &mut DbHandle,
    txn: TxnId,
    r: &FeedbackReplyRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "feedback_reply", &r.id, r)?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO feedback_reply (id, postId, parentId, userId, text, isOfficial, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        &[
            DbValue::Text(r.id.clone()),
            DbValue::Text(r.post_id.clone()),
            r.parent_id.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(r.user_id.clone()),
            DbValue::Text(r.text.clone()),
            DbValue::Int64(i64::from(r.is_official)),
            DbValue::Text(r.created_at.clone()),
        ],
    )?;
    Ok(())
}

pub(crate) fn create_feedback_post_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    input: NewFeedbackPostInput,
    now_iso: &str,
) -> Result<Value, StorageError> {
    let (rec, view) =
        crate::storage_community_ops::create_feedback_post(&cache.inner, uid, input, now_iso)?;
    if let Err(err) = db.with_txn(fail, |h, txn| persist_feedback_post_txn(h, txn, &rec)) {
        if let Ok(mut g) = cache.inner.write() {
            g.feedback_posts.remove(&rec.id);
        }
        return Err(err);
    }
    Ok(view)
}

pub(crate) fn create_feedback_reply_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    input: NewFeedbackReplyInput,
    now_iso: &str,
) -> Result<Value, StorageError> {
    let prev_post = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.feedback_posts.get(&input.post_id).cloned());
    let (reply, updated_post, view) =
        crate::storage_community_ops::create_feedback_reply(&cache.inner, input, now_iso)?;
    if let Err(err) = db.with_txn(fail, |h, txn| {
        persist_feedback_reply_txn(h, txn, &reply)?;
        if let Some(p) = &updated_post {
            persist_feedback_post_txn(h, txn, p)?;
        }
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            g.feedback_replies.remove(&reply.id);
            if let Some(p) = prev_post {
                g.feedback_posts.insert(p.id.clone(), p);
            }
        }
        return Err(err);
    }
    Ok(view)
}

pub(crate) fn set_feedback_vote_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    post_id: &str,
    uid: &str,
    voted: bool,
) -> Result<(bool, usize), StorageError> {
    let key = (post_id.to_string(), uid.to_string());
    let prev = cache
        .inner
        .read()
        .ok()
        .is_some_and(|g| g.feedback_votes.contains_key(&key));
    let out = crate::storage_community_ops::set_feedback_vote(&cache.inner, post_id, uid, voted)?;
    if let Err(err) = db.with_txn(fail, |h, txn| {
        if voted {
            let payload = json!({ "postId": post_id, "userId": uid });
            upsert_kv_txn(h, txn, "feedback_vote", &pair_key(post_id, uid), &payload)?;
            h.execute_in_txn(
                txn,
                "INSERT OR REPLACE INTO feedback_vote (postId, userId) VALUES ($1, $2)",
                &[DbValue::Text(post_id.into()), DbValue::Text(uid.into())],
            )?;
        } else {
            delete_kv_txn(h, txn, "feedback_vote", &pair_key(post_id, uid))?;
            h.execute_in_txn(
                txn,
                "DELETE FROM feedback_vote WHERE postId = $1 AND userId = $2",
                &[DbValue::Text(post_id.into()), DbValue::Text(uid.into())],
            )?;
        }
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if prev {
                g.feedback_votes.insert(key, "1".into());
            } else {
                g.feedback_votes.remove(&key);
            }
        }
        return Err(err);
    }
    Ok(out)
}

pub(crate) fn update_feedback_progress_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    input: FeedbackProgressUpdateInput,
    now_iso: &str,
) -> Result<Value, StorageError> {
    let prev_post = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.feedback_posts.get(&input.post_id).cloned());
    let (up_post, up_reply, view) =
        crate::storage_community_ops::update_feedback_progress(&cache.inner, input, now_iso)?;
    if up_post.is_none() && up_reply.is_none() {
        return Ok(view);
    }
    if let Err(err) = db.with_txn(fail, |h, txn| {
        if let Some(p) = &up_post {
            persist_feedback_post_txn(h, txn, p)?;
        }
        if let Some(r) = &up_reply {
            persist_feedback_reply_txn(h, txn, r)?;
        }
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if let Some(p) = prev_post {
                g.feedback_posts.insert(p.id.clone(), p);
            }
            if let Some(r) = up_reply {
                g.feedback_replies.remove(&r.id);
            }
        }
        return Err(err);
    }
    Ok(view)
}

pub(crate) fn accept_participation_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    rec: ParticipationRecord,
) -> Result<bool, StorageError> {
    let (accepted, wrote) =
        crate::storage_community_ops::accept_participation(&cache.inner, rec.clone())?;
    if !accepted || !wrote {
        return Ok(accepted);
    }
    if let Err(err) = db.with_txn(fail, |h, txn| {
        upsert_kv_txn(h, txn, "participation", &rec.receipt_id, &rec)?;
        let pjson = serde_json::to_string(&rec.payload).unwrap_or_else(|_| "{}".into());
        h.execute_in_txn(
            txn,
            "INSERT OR REPLACE INTO community_participation_receipt (receiptId, role, ageGroup, requestHash, withdrawalHash, payloadJson, createdAt, expiresAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
            &[
                DbValue::Text(rec.receipt_id.clone()),
                DbValue::Text(rec.role.clone()),
                DbValue::Text(rec.age_group.clone()),
                DbValue::Text(rec.request_hash.clone()),
                DbValue::Text(rec.withdrawal_hash.clone()),
                DbValue::Text(pjson),
                DbValue::Text(rec.created_at.clone()),
                DbValue::Text(rec.expires_at.clone()),
            ],
        )?;
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            g.participation_records.remove(&rec.receipt_id);
        }
        return Err(err);
    }
    Ok(true)
}

pub(crate) fn withdraw_participation_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    submission_id: &str,
    withdrawal_hash: &str,
    now_ms: u64,
) -> Result<bool, StorageError> {
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.participation_records.get(submission_id).cloned());
    let withdrawn = crate::storage_community_ops::withdraw_participation(
        &cache.inner,
        submission_id,
        withdrawal_hash,
        now_ms,
    )?;
    if !withdrawn {
        return Ok(false);
    }
    if let Err(err) = db.with_txn(fail, |h, txn| {
        delete_kv_txn(h, txn, "participation", submission_id)?;
        h.execute_in_txn(
            txn,
            "DELETE FROM community_participation_receipt WHERE receiptId = $1",
            &[DbValue::Text(submission_id.into())],
        )?;
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if let Some(p) = prev {
                g.participation_records.insert(p.receipt_id.clone(), p);
            }
        }
        return Err(err);
    }
    Ok(true)
}

fn persist_op_policy_txn(
    db: &mut DbHandle,
    txn: TxnId,
    st: &OperationPolicyStateRecord,
    audit: &OperationPolicyAuditRecord,
    receipt: &OperationPolicyReceiptRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "op_policy_state", "singleton", st)?;
    upsert_kv_txn(
        db,
        txn,
        "op_policy_audit",
        &format!("{:010}", audit.revision),
        audit,
    )?;
    upsert_kv_txn(
        db,
        txn,
        "op_policy_receipt",
        &pair_key(&receipt.actor_user_id, &receipt.mutation_id),
        receipt,
    )?;
    let pjson = serde_json::to_string(&st.draft).unwrap_or_else(|_| "{}".into());
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO production_operation_policy (id, revision, payloadJson, updatedAt) VALUES (1, $1, $2, $3)",
        &[DbValue::Int64(st.revision), DbValue::Text(pjson), DbValue::Text(st.updated_at.clone())],
    )?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO production_operation_policy_audit (revision, actorUserId, reason, beforeDigest, afterDigest, occurredAt) VALUES ($1, $2, $3, $4, $5, $6)",
        &[
            DbValue::Int64(audit.revision),
            DbValue::Text(audit.actor_user_id.clone()),
            DbValue::Text(audit.reason.clone()),
            DbValue::Text(audit.before_digest.clone()),
            DbValue::Text(audit.after_digest.clone()),
            DbValue::Text(audit.occurred_at.clone()),
        ],
    )?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO production_operation_policy_receipt (actorUserId, mutationId, requestDigest, acceptedRevision) VALUES ($1, $2, $3, $4)",
        &[
            DbValue::Text(receipt.actor_user_id.clone()),
            DbValue::Text(receipt.mutation_id.clone()),
            DbValue::Text(receipt.request_digest.clone()),
            DbValue::Int64(receipt.accepted_revision),
        ],
    )?;
    Ok(())
}

pub(crate) fn apply_operation_policy_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    input: OperationPolicyApplyInput,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let (prev_pol, prev_audits_len) = cache
        .inner
        .read()
        .ok()
        .map(|g| (g.operation_policy.clone(), g.operation_policy_audits.len()))
        .unwrap_or((None, 0));
    let actor = input.actor_user_id.clone();
    let mid = input.mutation_id.clone();
    let (out, persisted) = crate::storage_community_ops::apply_operation_policy(
        &cache.inner,
        input,
        fingerprint,
        now_ms,
    )?;
    let Some((st, audit, receipt)) = persisted else {
        return Ok(out);
    };
    if let Err(err) = db.with_txn(fail, |h, txn| {
        persist_op_policy_txn(h, txn, &st, &audit, &receipt)
    }) {
        if let Ok(mut g) = cache.inner.write() {
            g.operation_policy = prev_pol;
            g.operation_policy_audits.truncate(prev_audits_len);
            g.operation_policy_receipts.remove(&(actor, mid));
        }
        return Err(err);
    }
    Ok(out)
}

fn persist_business_inquiry_txn(
    db: &mut DbHandle,
    txn: TxnId,
    b: &BusinessInquiryRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "business_inquiry", &b.id, b)?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO business_inquiry (id, inquiryType, organization, contactName, email, website, message, sourcePath, consentVersion, fingerprint, status, createdAt, updatedAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)",
        &[
            DbValue::Text(b.id.clone()),
            DbValue::Text(b.inquiry_type.clone()),
            DbValue::Text(b.organization.clone()),
            DbValue::Text(b.contact_name.clone()),
            DbValue::Text(b.email.clone()),
            DbValue::Text(b.website.clone()),
            DbValue::Text(b.message.clone()),
            DbValue::Text(b.source_path.clone()),
            DbValue::Text(b.consent_version.clone()),
            DbValue::Text(b.fingerprint.clone()),
            DbValue::Text(b.status.clone()),
            DbValue::Text(b.created_at.clone()),
            DbValue::Text(b.updated_at.clone()),
        ],
    )?;
    Ok(())
}

pub(crate) fn create_business_inquiry_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    input: NewBusinessInquiryInput,
    now_ms: u64,
    now_iso: &str,
) -> Result<(), StorageError> {
    let created = crate::storage_community_ops::create_business_inquiry(
        &cache.inner,
        input,
        now_ms,
        now_iso,
    )?;
    let Some(rec) = created else {
        return Ok(());
    };
    if let Err(err) = db.with_txn(fail, |h, txn| persist_business_inquiry_txn(h, txn, &rec)) {
        if let Ok(mut g) = cache.inner.write() {
            g.business_inquiries.remove(&rec.id);
        }
        return Err(err);
    }
    Ok(())
}

pub(crate) fn set_business_inquiry_status_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    actor_id: &str,
    inquiry_id: &str,
    status: &str,
    now_iso: &str,
) -> Result<Value, StorageError> {
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.business_inquiries.get(inquiry_id).cloned());
    let (updated, view) = crate::storage_community_ops::set_business_inquiry_status(
        &cache.inner,
        actor_id,
        inquiry_id,
        status,
        now_iso,
    )?;
    if let Err(err) = db.with_txn(fail, |h, txn| {
        persist_business_inquiry_txn(h, txn, &updated)
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if let Some(p) = prev {
                g.business_inquiries.insert(p.id.clone(), p);
            }
        }
        return Err(err);
    }
    Ok(view)
}
