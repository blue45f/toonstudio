#![forbid(unsafe_code)]
//! 작품 인수인계 봉투(`studio-handoff-envelope`, 7개 라우트) PG17 순수 저장소.
//!
//! - 별도 테이블이나 오브젝트 스토리지 없이 기존 `studio_mutation_receipt`에
//!   `studio-handoff-envelope-v1` / `studio-handoff-envelope-action-v1` 영수증을 기록한다.
//! - 교착 방지를 위해 항상 `"user" FOR SHARE` -> `creator_work FOR UPDATE` ->
//!   `creator_work_collaborator FOR SHARE` 순서로 잠근다.
//! - DB/인프라 오류(`HandoffEnvelopeError::Pg`)는 절대 `changed`/`unavailable`로 삼키지 않고
//!   즉시 트랜잭션을 롤백해 `503`으로 전파한다.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::capture_attestation::{canonical_sha256_pg, load_resolution_captures_on_client, CaptureSubjectPin};
use super::handoff_envelope_basis::{
    build_envelope_view, build_list_summary, compute_envelope_receipt_key,
    compute_recipient_binding_digest, handoff_role_basis, parse_action_record,
    parse_completion_receipt, parse_envelope, parse_hierarchy_nodes, parse_stored_envelope,
    review_task_completion_basis, role_assignment_covers_task, ActionEnvelopeInput, ActionRecord,
    CompletionContext, CompletionReceiptView, CreateEnvelopeInput, EnvelopeActionPhase,
    StoredEnvelope, HANDOFF_ACTION_CONTRACT, HANDOFF_ENVELOPE_CONTRACT,
};
use super::world_and_sessions::{LOCK_USER_FOR_SHARE_SQL, LOCK_WORK_FOR_UPDATE_SQL};
use super::{decode_err, map_graph_pg_error, resolve_collaboration_access, CollaborationAccess};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const NOW_UTC_US_SQL: &str = r#"SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')"#;
const LOCK_MEMBER_WITH_INVITE_SQL: &str = r#"SELECT "userId"::text, role::text, status::text, "invitationId"::text FROM creator_work_collaborator WHERE "workId" = $1::text AND "userId" = $2::text FOR SHARE"#;
const SELECT_TARGET_COLLAB_SEQ_SQL: &str = r#"SELECT COALESCE(MAX(sequence), 0)::text FROM creator_work_collaboration_event WHERE "workId" = $1::text AND "targetUserId" = $2::text"#;
pub(crate) const SELECT_PRODUCTION_WS_SQL: &str = r#"SELECT revision::bigint, document FROM creator_work_production_workspace WHERE "workId" = $1::text"#;
pub(crate) const LOCK_REVIEW_FOR_SHARE_SQL: &str = r#"SELECT review.id::text FROM studio_review review JOIN studio_revision revision ON revision.id = review."revisionId" JOIN studio_artifact artifact ON artifact.id = review."artifactId" JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE review.id = $1::text AND review."artifactId" = $2::text AND revision.id = $3::text AND revision."artifactId" = artifact.id AND revision.kind = 'review-snapshot' AND revision."rootGraphHash" = $4::text AND project.id = $5::text AND project."workId" = $6::text FOR SHARE OF review"#;
pub(crate) const LOCK_REVIEW_COMMENT_FOR_SHARE_SQL: &str = r#"SELECT body::text, status::text, "resolutionRevisionId"::text, "resolvedBy"::text, to_char("updatedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM studio_review_comment WHERE id = $1::text AND "reviewId" = $2::text AND anchor->>'artifactId' = $3::text AND anchor->>'revisionId' = $4::text FOR SHARE"#;
pub(crate) const SELECT_REPLACEMENT_REVIEWS_SQL: &str = r#"SELECT review.id::text FROM studio_review review JOIN studio_revision_parent edge ON edge."revisionId" = review."revisionId" WHERE review."artifactId" = $1::text AND edge."parentRevisionId" = $2::text"#;
pub(crate) const SELECT_LATEST_COMPLETION_SQL: &str = r#"SELECT response FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND response->>'contract' = 'studio-review-task-completion-v1' AND response->>'workId' = $2::text AND response->>'taskId' = $3::text ORDER BY (response->>'workspaceRevision')::bigint DESC, "createdAt" DESC, "idempotencyKeyHash" DESC LIMIT 1"#;
pub(crate) const CHECK_COMPLETION_INVALIDATED_SQL: &str = r#"SELECT 1 FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND response->>'contract' = 'studio-review-task-completion-invalidated-v1' AND response->>'completionFingerprint' = $2::text LIMIT 1"#;
const CHECK_ENVELOPE_INVALIDATED_SQL: &str = r#"SELECT 1 FROM studio_mutation_receipt WHERE "artifactId" = $3::text AND response->>'contract' = 'studio-handoff-envelope-invalidated-v1' AND response->>'workId' = $1::text AND response->>'envelopeId' = $2::text LIMIT 1"#;
const SELECT_ENVELOPE_SQL: &str = r#"SELECT receipt.response FROM studio_mutation_receipt receipt JOIN studio_artifact artifact ON artifact.id = receipt."artifactId" JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text AND receipt.response->>'contract' = 'studio-handoff-envelope-v1' AND receipt.response->'envelope'->>'workId' = $1::text AND receipt.response->'envelope'->>'id' = $2::text"#;
const SELECT_ENVELOPE_REQ_HASHES_SQL: &str = r#"SELECT receipt."requestHash"::text FROM studio_mutation_receipt receipt JOIN studio_artifact artifact ON artifact.id = receipt."artifactId" JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text AND receipt.response->>'contract' = 'studio-handoff-envelope-v1' AND receipt.response->'envelope'->>'workId' = $1::text AND receipt.response->'envelope'->>'id' = $2::text"#;
const SELECT_ENVELOPE_ACTIONS_SQL: &str = r#"SELECT receipt.response FROM studio_mutation_receipt receipt JOIN studio_artifact artifact ON artifact.id = receipt."artifactId" JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text AND receipt.response->>'contract' = 'studio-handoff-envelope-action-v1' AND receipt.response->>'workId' = $1::text AND receipt.response->>'envelopeId' = $2::text ORDER BY receipt."createdAt" ASC"#;
const LIST_ENVELOPES_SQL: &str = r#"SELECT receipt.response FROM studio_mutation_receipt receipt JOIN studio_artifact artifact ON artifact.id = receipt."artifactId" JOIN studio_project_graph project ON project.id = artifact."projectId" WHERE project."workId" = $1::text AND receipt.response->>'contract' = 'studio-handoff-envelope-v1' AND receipt.response->'envelope'->>'workId' = $1::text AND (receipt.response->'envelope'->>'senderUserId' = $2::text OR receipt.response->'envelope'->'recipient'->>'userId' = $2::text) AND ($3::text IS NULL OR receipt.response->'envelope'->>'id' > $3::text) ORDER BY receipt.response->'envelope'->>'id' ASC LIMIT 26"#;
const SELECT_REMAINING_ISSUES_SQL: &str = r#"SELECT comment.id::text, review.id::text, review."revisionId"::text, comment.body::text, comment.severity::text, comment.status::text, to_char(comment."updatedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM studio_review_comment comment JOIN studio_review review ON review.id = comment."reviewId" WHERE ((review.id = $1::text AND review."revisionId" = $2::text) OR (review.id = $3::text AND review."revisionId" = $4::text)) AND review."artifactId" = $5::text AND comment.status IN ('open', 'reopened') AND comment.anchor->>'artifactId' = $5::text AND comment.anchor->>'revisionId' = review."revisionId" ORDER BY review.id, comment.id FOR SHARE OF review, comment"#;
const INSERT_ENVELOPE_RECEIPT_SQL: &str = r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb)"#;

#[derive(Debug)]
pub enum HandoffEnvelopeError {
    Domain(&'static str),
    Pg(PgRwError),
}

impl From<PgRwError> for HandoffEnvelopeError {
    fn from(err: PgRwError) -> Self {
        Self::Pg(err)
    }
}

struct LockedAuthority {
    access: CollaborationAccess,
    owner_user_id: String,
}

struct BindingInfo {
    digest: String,
    display_name: String,
}

fn domain(code: &'static str) -> HandoffEnvelopeError {
    HandoffEnvelopeError::Domain(code)
}

async fn now_utc_us(tx: &Transaction<'_>) -> Result<String, HandoffEnvelopeError> {
    let row = tx.query_one(NOW_UTC_US_SQL, &[]).await.map_err(map_graph_pg_error)?;
    Ok(row.try_get(0).map_err(decode_err)?)
}

async fn lock_access(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
) -> Result<LockedAuthority, HandoffEnvelopeError> {
    // 교착 방지: "user" FOR SHARE -> creator_work FOR UPDATE -> creator_work_collaborator FOR SHARE.
    let user = tx.query_opt(LOCK_USER_FOR_SHARE_SQL, &[&actor]).await.map_err(map_graph_pg_error)?;
    let Some(user_row) = user else {
        return Err(domain("forbidden"));
    };
    if user_row.try_get::<_, String>(0).map_err(decode_err)? != "active" {
        return Err(domain("forbidden"));
    }
    let work = tx.query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id]).await.map_err(map_graph_pg_error)?;
    let Some(work_row) = work else {
        return Err(domain("forbidden"));
    };
    let owner_user_id: String = work_row.try_get(0).map_err(decode_err)?;
    let mem = tx.query_opt(LOCK_MEMBER_WITH_INVITE_SQL, &[&work_id, &actor]).await.map_err(map_graph_pg_error)?;
    let (role, status) = match mem {
        Some(r) => (Some(r.try_get::<_, String>(1).map_err(decode_err)?), Some(r.try_get::<_, String>(2).map_err(decode_err)?)),
        None => (None, None),
    };
    let access = resolve_collaboration_access(actor, &owner_user_id, role.as_deref(), status.as_deref());
    if !access.view {
        return Err(domain("forbidden"));
    }
    Ok(LockedAuthority { access, owner_user_id })
}

async fn resolve_recipient_binding(
    tx: &Transaction<'_>,
    document: &Value,
    work_id: &str,
    owner_id: &str,
    role_id: &str,
    user_id: &str,
) -> Result<Option<BindingInfo>, HandoffEnvelopeError> {
    let role = document.get("roleAssignments").and_then(Value::as_array)
        .and_then(|arr| arr.iter().find(|r| r.get("id").and_then(Value::as_str) == Some(role_id)));
    if role.and_then(|r| r.get("memberId")).and_then(Value::as_str) != Some(user_id) {
        return Ok(None);
    }
    let user = tx.query_opt(LOCK_USER_FOR_SHARE_SQL, &[&user_id]).await.map_err(map_graph_pg_error)?;
    let Some(user_row) = user else { return Ok(None); };
    if user_row.try_get::<_, String>(0).map_err(decode_err)? != "active" {
        return Ok(None);
    }
    let user_name: Option<String> = user_row.try_get(1).map_err(decode_err)?;
    let mem = tx.query_opt(LOCK_MEMBER_WITH_INVITE_SQL, &[&work_id, &user_id]).await.map_err(map_graph_pg_error)?;
    let (role_str, status_str, invitation_id) = match mem {
        Some(r) => (
            Some(r.try_get::<_, String>(1).map_err(decode_err)?),
            Some(r.try_get::<_, String>(2).map_err(decode_err)?),
            r.try_get::<_, Option<String>>(3).map_err(decode_err)?,
        ),
        None => (None, None, None),
    };
    if !resolve_collaboration_access(user_id, owner_id, role_str.as_deref(), status_str.as_deref()).view {
        return Ok(None);
    }
    let seq_row = tx.query_one(SELECT_TARGET_COLLAB_SEQ_SQL, &[&work_id, &user_id]).await.map_err(map_graph_pg_error)?;
    let sequence: String = seq_row.try_get(0).map_err(decode_err)?;
    let basis = handoff_role_basis(document, role_id);
    let digest = compute_recipient_binding_digest(
        user_id,
        owner_id == user_id,
        invitation_id.as_deref(),
        &sequence,
        basis.as_ref(),
    );
    let display_name = user_name.as_deref().map(str::trim)
        .filter(|s| !s.is_empty() && *s != user_id)
        .map(|s| s.chars().take(240).collect::<String>())
        .unwrap_or_else(|| "이름 확인이 필요한 담당자".to_string());
    Ok(Some(BindingInfo { digest, display_name }))
}

fn parse_pin_from_ref(reference: &Value) -> Option<(CaptureSubjectPin, String, String)> {
    let sub = reference.get("subject")?.as_object()?;
    let comment_id = reference.get("commentId")?.as_str()?.to_string();
    let handoff_id = reference.get("handoffId")?.as_str()?.to_string();
    Some((
        CaptureSubjectPin {
            schema_version: sub.get("schemaVersion")?.as_u64()?,
            work_id: sub.get("workId")?.as_str()?.to_string(),
            project_id: sub.get("projectId")?.as_str()?.to_string(),
            artifact_id: sub.get("artifactId")?.as_str()?.to_string(),
            review_id: sub.get("reviewId")?.as_str()?.to_string(),
            revision_id: sub.get("revisionId")?.as_str()?.to_string(),
            root_graph_hash: sub.get("rootGraphHash")?.as_str()?.to_string(),
        },
        comment_id,
        handoff_id,
    ))
}

async fn inspect_completion_on_tx(
    tx: &Transaction<'_>,
    authority: &LockedAuthority,
    work_id: &str,
    task_id: &str,
    require_edit: bool,
) -> Result<(CompletionContext, Value), HandoffEnvelopeError> {
    let allowed = if require_edit { authority.access.edit } else { authority.access.view };
    if !allowed {
        return Err(domain("forbidden"));
    }
    let ws = tx.query_opt(SELECT_PRODUCTION_WS_SQL, &[&work_id]).await.map_err(map_graph_pg_error)?;
    let Some(ws_row) = ws else { return Err(domain("not-found")); };
    let base_revision: i64 = ws_row.try_get(0).map_err(decode_err)?;
    let document: Value = ws_row.try_get(1).map_err(decode_err)?;
    if document.get("schemaVersion").and_then(Value::as_i64) != Some(3)
        || document.get("scopeKey").and_then(Value::as_str) != Some(format!("work:{work_id}").as_str())
    {
        return Err(PgRwError::Unavailable("invalid production workspace document".into()).into());
    }
    let task = document.get("tasks").and_then(Value::as_array)
        .and_then(|arr| arr.iter().find(|t| t.get("id").and_then(Value::as_str) == Some(task_id)));
    let Some(task) = task else { return Err(domain("not-found")); };
    let Some(reference) = task.get("reviewRef") else { return Err(domain("not-found")); };
    if reference.pointer("/subject/workId").and_then(Value::as_str) != Some(work_id) {
        return Err(domain("not-found"));
    }
    let Some((pin, comment_id, handoff_id)) = parse_pin_from_ref(reference) else {
        return Err(domain("criteria"));
    };
    let handoff = document.get("handoffs").and_then(Value::as_array)
        .and_then(|arr| arr.iter().find(|h| h.get("id").and_then(Value::as_str) == Some(handoff_id.as_str())));
    let Some(handoff) = handoff else { return Err(domain("criteria")); };
    let criteria: Vec<String> = handoff.get("acceptanceCriteria").and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(|v| v.as_str().map(str::to_string)).collect())
        .unwrap_or_default();
    if handoff.get("hierarchyNodeId") != task.get("hierarchyNodeId") || criteria.is_empty() {
        return Err(domain("criteria"));
    }
    let rev_lock = tx.query_opt(
        LOCK_REVIEW_FOR_SHARE_SQL,
        &[&pin.review_id, &pin.artifact_id, &pin.revision_id, &pin.root_graph_hash, &pin.project_id, &work_id],
    ).await.map_err(map_graph_pg_error)?;
    if rev_lock.is_none() {
        return Err(domain("source"));
    }
    let c_row = tx.query_opt(
        LOCK_REVIEW_COMMENT_FOR_SHARE_SQL,
        &[&comment_id, &pin.review_id, &pin.artifact_id, &pin.revision_id],
    ).await.map_err(map_graph_pg_error)?;
    let Some(c_row) = c_row else { return Err(domain("unresolved")); };
    let c_status: String = c_row.try_get(1).map_err(decode_err)?;
    let resolution_rev_id: Option<String> = c_row.try_get(2).map_err(decode_err)?;
    let resolved_by: Option<String> = c_row.try_get(3).map_err(decode_err)?;
    let updated_at: String = c_row.try_get(4).map_err(decode_err)?;
    if c_status != "resolved" {
        return Err(domain("unresolved"));
    }
    let (Some(resolution_rev_id), Some(resolved_by)) = (resolution_rev_id, resolved_by) else {
        return Err(domain("unresolved"));
    };
    let repl_rows = tx.query(SELECT_REPLACEMENT_REVIEWS_SQL, &[&pin.artifact_id, &resolution_rev_id])
        .await.map_err(map_graph_pg_error)?;
    if repl_rows.len() != 1 {
        return Err(domain("source"));
    }
    let repl_review_id: String = repl_rows[0].try_get(0).map_err(decode_err)?;
    let tx_client = PgRwClient::Tx(tx);
    let captures = load_resolution_captures_on_client(
        &tx_client,
        &pin.artifact_id,
        &[pin.review_id.clone(), repl_review_id.clone()],
    ).await?;
    let original = captures.iter().find(|c| c.subject.review_id == pin.review_id);
    let replacement = captures.iter().find(|c| c.subject.review_id == repl_review_id);
    let (Some(original), Some(replacement)) = (original, replacement) else {
        return Err(domain("source"));
    };
    if captures.len() != 2
        || original.subject != pin
        || replacement.subject.work_id != work_id
        || replacement.subject.project_id != pin.project_id
        || replacement.submission_id != resolution_rev_id
        || replacement.source_server_revision <= original.source_server_revision
        || replacement.sequence <= original.sequence
    {
        return Err(domain("source"));
    }
    let resolution = json!({
        "revisionId": resolution_rev_id,
        "resolvedBy": resolved_by,
        "updatedAt": updated_at,
    });
    let obligation = review_task_completion_basis(&document, task_id).unwrap_or(Value::Null);
    let proof_digest = canonical_sha256_pg(&json!({
        "taskId": task_id,
        "obligation": obligation,
        "replacement": replacement.subject,
        "resolution": resolution,
    }));
    let prev = tx.query_opt(SELECT_LATEST_COMPLETION_SQL, &[&pin.artifact_id, &work_id, &task_id])
        .await.map_err(map_graph_pg_error)?;
    let mut evidence = None;
    if let Some(prev_row) = prev {
        let receipt_val: Value = prev_row.try_get(0).map_err(decode_err)?;
        if parse_completion_receipt(&receipt_val).is_some() {
            let fingerprint = canonical_sha256_pg(&receipt_val);
            let invalidated = tx.query_opt(CHECK_COMPLETION_INVALIDATED_SQL, &[&pin.artifact_id, &fingerprint])
                .await.map_err(map_graph_pg_error)?.is_some();
            let receipt_proof_matches =
                receipt_val.get("proofDigest").and_then(Value::as_str) == Some(proof_digest.as_str());
            let done = task.get("status").and_then(Value::as_str) == Some("done")
                && task.get("progress").and_then(Value::as_f64) == Some(100.0);
            evidence = Some(CompletionReceiptView {
                receipt: receipt_val,
                current: receipt_proof_matches && !invalidated && done,
            });
        }
    }
    let task_title = task.get("title").and_then(Value::as_str).unwrap_or("").to_string();
    Ok((
        CompletionContext {
            task_title,
            reference_subject: pin,
            reference_handoff_id: handoff_id,
            replacement: replacement.subject.clone(),
            base_revision,
            evidence,
        },
        document,
    ))
}

async fn load_stored(tx: &Transaction<'_>, work_id: &str, envelope_id: &str) -> Result<StoredEnvelope, HandoffEnvelopeError> {
    let rows = tx.query(SELECT_ENVELOPE_SQL, &[&work_id, &envelope_id]).await.map_err(map_graph_pg_error)?;
    if rows.len() != 1 {
        return Err(domain("unavailable"));
    }
    let raw: Value = rows[0].try_get(0).map_err(decode_err)?;
    parse_stored_envelope(&raw).map_err(domain)
}

async fn load_actions(tx: &Transaction<'_>, work_id: &str, envelope_id: &str) -> Result<Vec<ActionRecord>, HandoffEnvelopeError> {
    let rows = tx.query(SELECT_ENVELOPE_ACTIONS_SQL, &[&work_id, &envelope_id]).await.map_err(map_graph_pg_error)?;
    let mut out = Vec::with_capacity(rows.len());
    for row in &rows {
        let raw: Value = row.try_get(0).map_err(decode_err)?;
        let parsed = parse_action_record(&raw)
            .ok_or_else(|| HandoffEnvelopeError::Pg(PgRwError::Unavailable("invalid envelope action record".into())))?;
        out.push(parsed);
    }
    Ok(out)
}

async fn append_receipt(
    tx: &Transaction<'_>,
    actor: &str,
    stored: &StoredEnvelope,
    phase: &str,
    request_id: &str,
    request_hash: &str,
    response: &Value,
) -> Result<(), HandoffEnvelopeError> {
    let key = compute_envelope_receipt_key(&stored.work_id, &stored.id, actor, phase, request_id);
    tx.execute(
        INSERT_ENVELOPE_RECEIPT_SQL,
        &[&stored.replacement_artifact_id, &actor, &key, &request_hash, &stored.replacement_revision_id, response],
    ).await.map_err(map_graph_pg_error)?;
    Ok(())
}

async fn compute_view(
    tx: &Transaction<'_>,
    actor: &str,
    stored: &StoredEnvelope,
    authority: &LockedAuthority,
) -> Result<(Value, String), HandoffEnvelopeError> {
    if actor != stored.sender_user_id && actor != stored.recipient.user_id {
        return Err(domain("forbidden"));
    }
    let actions = load_actions(tx, &stored.work_id, &stored.id).await?;
    let mut current = false;
    match inspect_completion_on_tx(tx, authority, &stored.work_id, &stored.task_id, false).await {
        Ok((ctx, doc)) => {
            let binding = resolve_recipient_binding(
                tx, &doc, &stored.work_id, &authority.owner_user_id,
                &stored.recipient.role_assignment_id, &stored.recipient.user_id,
            ).await?;
            let invalidated = tx.query_opt(
                CHECK_ENVELOPE_INVALIDATED_SQL,
                &[&stored.work_id, &stored.id, &stored.replacement_artifact_id],
            ).await.map_err(map_graph_pg_error)?.is_some();
            current = !invalidated
                && binding.as_ref().is_some_and(|b| b.digest == stored.recipient_binding_digest)
                && ctx.evidence.as_ref().is_some_and(|ev| {
                    ev.current && canonical_sha256_pg(&ev.receipt) == stored.completion_fingerprint
                });
        }
        Err(HandoffEnvelopeError::Domain("forbidden")) => return Err(domain("forbidden")),
        Err(HandoffEnvelopeError::Domain(_)) => {
            // 삭제·재개설된 작업은 과거 이력으로 열람만 가능하며 인수할 수 없다.
        }
        Err(HandoffEnvelopeError::Pg(err)) => return Err(HandoffEnvelopeError::Pg(err)),
    }
    let view = build_envelope_view(stored, &actions, current, actor, authority.access.edit);
    let status = view.get("status").and_then(Value::as_str).unwrap_or("changed").to_string();
    Ok((view, status))
}

pub const HANDOFF_DOMAIN_ERR_PREFIX: &str = "studio_handoff_envelope_";

fn into_pg_err(err: HandoffEnvelopeError) -> PgRwError {
    match err {
        HandoffEnvelopeError::Domain(code) => PgRwError::Conflict {
            code: Some(format!("{HANDOFF_DOMAIN_ERR_PREFIX}{code}")),
            message: "현재 권한과 인수인계 근거를 다시 확인해 주세요.".to_string(),
            details: None,
        },
        HandoffEnvelopeError::Pg(pg_err) => pg_err,
    }
}

pub fn prepare_handoff_envelope(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    task_id: &str,
) -> Result<Value, PgRwError> {
    let (actor, wid, tid) = (actor_id.to_string(), work_id.to_string(), task_id.to_string());
    run_handoff_tx(pool, move |tx| Box::pin(async move {
        let authority = lock_access(tx, &actor, &wid).await?;
        if !authority.access.edit { return Err(domain("forbidden")); }
        let (ctx, doc) = inspect_completion_on_tx(tx, &authority, &wid, &tid, true).await?;
        let Some(ev) = ctx.evidence.as_ref().filter(|e| e.current) else {
            return Err(domain("changed"));
        };
        let handoff = doc.get("handoffs").and_then(Value::as_array)
            .and_then(|arr| arr.iter().find(|h| h.get("id").and_then(Value::as_str) == Some(ctx.reference_handoff_id.as_str())))
            .ok_or_else(|| domain("criteria"))?;
        let to_role = handoff.get("toRole").and_then(Value::as_str).unwrap_or("");
        let task = doc.get("tasks").and_then(Value::as_array)
            .and_then(|arr| arr.iter().find(|t| t.get("id").and_then(Value::as_str) == Some(tid.as_str())))
            .ok_or_else(|| domain("not-found"))?;
        let task_node = task.get("hierarchyNodeId").and_then(Value::as_str);
        let hierarchy = parse_hierarchy_nodes(&doc).unwrap_or_default();
        let mut recipients = Vec::new();
        if let Some(roles) = doc.get("roleAssignments").and_then(Value::as_array) {
            for role in roles {
                let Some(member_id) = role.get("memberId").and_then(Value::as_str) else { continue };
                let Some(role_id) = role.get("id").and_then(Value::as_str) else { continue };
                let covers_role = role.get("roles").and_then(Value::as_array)
                    .is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some(to_role)));
                let role_node = role.get("hierarchyNodeId").and_then(Value::as_str);
                if member_id == actor || !covers_role || !role_assignment_covers_task(task_node, role_node, &hierarchy) {
                    continue;
                }
                if let Some(binding) = resolve_recipient_binding(tx, &doc, &wid, &authority.owner_user_id, role_id, member_id).await? {
                    let role_label = role.get("displayName").and_then(Value::as_str).unwrap_or("").chars().take(240).collect::<String>();
                    recipients.push(json!({
                        "userId": member_id,
                        "roleAssignmentId": role_id,
                        "displayName": binding.display_name,
                        "roleLabel": role_label,
                        "bindingDigest": binding.digest,
                    }));
                }
            }
        }
        Ok(json!({
            "workId": wid,
            "taskId": tid,
            "taskTitle": ctx.task_title,
            "baseRevision": ctx.base_revision,
            "completionFingerprint": canonical_sha256_pg(&ev.receipt),
            "recipients": recipients,
        }))
    }))
}

pub fn list_handoff_envelopes(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    cursor: Option<&str>,
) -> Result<Value, PgRwError> {
    let (actor, wid, cur) = (actor_id.to_string(), work_id.to_string(), cursor.map(str::to_string));
    run_handoff_tx(pool, move |tx| Box::pin(async move {
        let authority = lock_access(tx, &actor, &wid).await?;
        let rows = tx.query(LIST_ENVELOPES_SQL, &[&wid, &actor, &cur]).await.map_err(map_graph_pg_error)?;
        let has_more = rows.len() > 25;
        let mut items = Vec::with_capacity(rows.len().min(25));
        for row in rows.iter().take(25) {
            let raw: Value = row.try_get(0).map_err(decode_err)?;
            let stored = parse_stored_envelope(&raw).map_err(domain)?;
            let (_, status) = compute_view(tx, &actor, &stored, &authority).await?;
            items.push(build_list_summary(&stored, &status, &actor));
        }
        let next_cursor = if has_more {
            items.last().and_then(|v| v.get("id")).and_then(Value::as_str).map(str::to_string)
        } else {
            None
        };
        Ok(json!({ "items": items, "nextCursor": next_cursor }))
    }))
}

pub fn read_handoff_envelope(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    envelope_id: &str,
) -> Result<Value, PgRwError> {
    let (actor, wid, eid) = (actor_id.to_string(), work_id.to_string(), envelope_id.to_string());
    run_handoff_tx(pool, move |tx| Box::pin(async move {
        let authority = lock_access(tx, &actor, &wid).await?;
        let stored = load_stored(tx, &wid, &eid).await?;
        let (view, _) = compute_view(tx, &actor, &stored, &authority).await?;
        Ok(view)
    }))
}

pub fn create_handoff_envelope(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    input: CreateEnvelopeInput,
) -> Result<Value, PgRwError> {
    let (actor, wid) = (actor_id.to_string(), work_id.to_string());
    let req_hash = canonical_sha256_pg(&input.to_canonical_value());
    run_handoff_tx(pool, move |tx| Box::pin(async move {
        let authority = lock_access(tx, &actor, &wid).await?;
        if !authority.access.edit { return Err(domain("forbidden")); }
        let existing = tx.query(SELECT_ENVELOPE_REQ_HASHES_SQL, &[&wid, &input.envelope_id])
            .await.map_err(map_graph_pg_error)?;
        if !existing.is_empty() {
            let stored = load_stored(tx, &wid, &input.envelope_id).await?;
            let saved_hash: String = existing[0].try_get(0).map_err(decode_err)?;
            if stored.sender_user_id != actor || existing.len() != 1 || saved_hash != req_hash {
                return Err(domain("idempotency"));
            }
            let (view, _) = compute_view(tx, &actor, &stored, &authority).await?;
            return Ok(view);
        }
        let (ctx, doc) = inspect_completion_on_tx(tx, &authority, &wid, &input.task_id, true).await?;
        let Some(ev) = ctx.evidence.as_ref().filter(|e| e.current) else {
            return Err(domain("conflict"));
        };
        if canonical_sha256_pg(&ev.receipt) != input.completion_fingerprint || ctx.base_revision != input.base_revision {
            return Err(domain("conflict"));
        }
        let handoff = doc.get("handoffs").and_then(Value::as_array)
            .and_then(|arr| arr.iter().find(|h| h.get("id").and_then(Value::as_str) == Some(ctx.reference_handoff_id.as_str())))
            .ok_or_else(|| domain("criteria"))?;
        let to_role = handoff.get("toRole").and_then(Value::as_str).unwrap_or("");
        let role = doc.get("roleAssignments").and_then(Value::as_array)
            .and_then(|arr| arr.iter().find(|r| r.get("id").and_then(Value::as_str) == Some(input.recipient.role_assignment_id.as_str())));
        let task = doc.get("tasks").and_then(Value::as_array)
            .and_then(|arr| arr.iter().find(|t| t.get("id").and_then(Value::as_str) == Some(input.task_id.as_str())))
            .ok_or_else(|| domain("not-found"))?;
        let binding = resolve_recipient_binding(
            tx, &doc, &wid, &authority.owner_user_id,
            &input.recipient.role_assignment_id, &input.recipient.user_id,
        ).await?;
        let hierarchy = parse_hierarchy_nodes(&doc).unwrap_or_default();
        let covers_role = role.and_then(|r| r.get("roles")).and_then(Value::as_array)
            .is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some(to_role)));
        let role_node = role.and_then(|r| r.get("hierarchyNodeId")).and_then(Value::as_str);
        let task_node = task.get("hierarchyNodeId").and_then(Value::as_str);
        if input.recipient.user_id == actor
            || !covers_role
            || !role_assignment_covers_task(task_node, role_node, &hierarchy)
            || binding.as_ref().is_none_or(|b| b.digest != input.recipient_binding_digest)
        {
            return Err(domain("changed"));
        }
        let binding_digest = binding.map(|b| b.digest).ok_or_else(|| domain("changed"))?;
        let issue_rows = tx.query(
            SELECT_REMAINING_ISSUES_SQL,
            &[
                &ctx.reference_subject.review_id, &ctx.reference_subject.revision_id,
                &ctx.replacement.review_id, &ctx.replacement.revision_id,
                &ctx.reference_subject.artifact_id,
            ],
        ).await.map_err(map_graph_pg_error)?;
        let mut remaining_issues = Vec::with_capacity(issue_rows.len());
        for row in &issue_rows {
            remaining_issues.push(json!({
                "commentId": row.try_get::<_, String>(0).map_err(decode_err)?,
                "reviewId": row.try_get::<_, String>(1).map_err(decode_err)?,
                "revisionId": row.try_get::<_, String>(2).map_err(decode_err)?,
                "body": row.try_get::<_, String>(3).map_err(decode_err)?,
                "severity": row.try_get::<_, String>(4).map_err(decode_err)?,
                "status": row.try_get::<_, String>(5).map_err(decode_err)?,
                "updatedAt": row.try_get::<_, String>(6).map_err(decode_err)?,
            }));
        }
        let created_at = now_utc_us(tx).await?;
        let envelope = json!({
            "contract": HANDOFF_ENVELOPE_CONTRACT,
            "id": input.envelope_id,
            "workId": wid,
            "taskId": input.task_id,
            "taskTitle": ctx.task_title,
            "senderUserId": actor,
            "recipient": {
                "userId": input.recipient.user_id,
                "roleAssignmentId": input.recipient.role_assignment_id,
            },
            "createdAt": created_at,
            "completion": ev.receipt,
            "brief": {
                "id": handoff.get("id").cloned().unwrap_or(Value::Null),
                "fromRole": handoff.get("fromRole").cloned().unwrap_or(Value::Null),
                "toRole": handoff.get("toRole").cloned().unwrap_or(Value::Null),
                "scenePurpose": handoff.get("scenePurpose").cloned().unwrap_or_else(|| json!("")),
                "emotionalBeat": handoff.get("emotionalBeat").cloned().unwrap_or_else(|| json!("")),
                "mustShow": handoff.get("mustShow").cloned().unwrap_or_else(|| json!([])),
                "continuityNotes": handoff.get("continuityNotes").cloned().unwrap_or_else(|| json!([])),
                "lockedFields": handoff.get("lockedFields").cloned().unwrap_or_else(|| json!([])),
                "acceptanceCriteria": handoff.get("acceptanceCriteria").cloned().unwrap_or_else(|| json!([])),
            },
            "remainingIssues": remaining_issues,
            "usageConditions": input.usage_conditions,
            "remainingNotes": input.remaining_notes,
        });
        if parse_envelope(&envelope).is_none() {
            return Err(PgRwError::Unavailable("invalid generated handoff envelope".into()).into());
        }
        let stored_val = json!({
            "contract": HANDOFF_ENVELOPE_CONTRACT,
            "envelope": envelope,
            "envelopeDigest": canonical_sha256_pg(&envelope),
            "recipientBindingDigest": binding_digest,
            "completionFingerprint": input.completion_fingerprint,
        });
        let stored = parse_stored_envelope(&stored_val).map_err(domain)?;
        append_receipt(tx, &actor, &stored, "create", &input.envelope_id, &req_hash, &stored_val).await?;
        let (view, _) = compute_view(tx, &actor, &stored, &authority).await?;
        Ok(view)
    }))
}

pub fn act_handoff_envelope(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    envelope_id: &str,
    phase: EnvelopeActionPhase,
    input: ActionEnvelopeInput,
) -> Result<Value, PgRwError> {
    let (actor, wid, eid) = (actor_id.to_string(), work_id.to_string(), envelope_id.to_string());
    let req_hash = canonical_sha256_pg(&input.to_canonical_value(phase == EnvelopeActionPhase::Accept));
    run_handoff_tx(pool, move |tx| Box::pin(async move {
        let authority = lock_access(tx, &actor, &wid).await?;
        let stored = load_stored(tx, &wid, &eid).await?;
        let (current, status) = compute_view(tx, &actor, &stored, &authority).await?;
        if input.envelope_digest != stored.envelope_digest {
            return Err(domain("conflict"));
        }
        let allowed = match phase {
            EnvelopeActionPhase::Cancel => actor == stored.sender_user_id && authority.access.edit,
            EnvelopeActionPhase::Open | EnvelopeActionPhase::Accept => actor == stored.recipient.user_id,
        };
        if !allowed {
            return Err(domain("forbidden"));
        }
        let prior_key = match phase {
            EnvelopeActionPhase::Open => "opened",
            EnvelopeActionPhase::Accept => "accepted",
            EnvelopeActionPhase::Cancel => "cancelled",
        };
        if current.get(prior_key).is_some_and(|v| !v.is_null()) {
            return Ok(current);
        }
        if phase == EnvelopeActionPhase::Accept && current.get("canAccept") != Some(&Value::Bool(true)) {
            let opened = current.get("opened").is_some_and(|v| !v.is_null());
            return Err(domain(if opened { "changed" } else { "not-opened" }));
        }
        if phase == EnvelopeActionPhase::Open && status == "cancelled" {
            return Ok(current);
        }
        let at = now_utc_us(tx).await?;
        let record = json!({
            "contract": HANDOFF_ACTION_CONTRACT,
            "workId": wid,
            "envelopeId": eid,
            "envelopeDigest": stored.envelope_digest,
            "phase": phase.as_str(),
            "evidence": { "actorUserId": actor, "requestId": input.request_id, "at": at },
        });
        append_receipt(tx, &actor, &stored, phase.as_str(), &input.request_id, &req_hash, &record).await?;
        let (view, _) = compute_view(tx, &actor, &stored, &authority).await?;
        Ok(view)
    }))
}

fn run_handoff_tx<F>(pool: &PgRwPool, op: F) -> Result<Value, PgRwError>
where
    F: for<'tx> FnOnce(
            &'tx Transaction<'tx>,
        ) -> std::pin::Pin<
            Box<dyn std::future::Future<Output = Result<Value, HandoffEnvelopeError>> + 'tx>,
        > + 'static,
{
    pool.with_rw_tx(move |tx| Box::pin(async move { op(tx).await.map_err(into_pg_err) }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_no_runtime_ddl, assert_naive_utc_join_safe, assert_sequential_placeholders,
    };

    #[test]
    fn enforces_handoff_sql_hygiene_and_placeholders() {
        for (sql, n) in [
            (NOW_UTC_US_SQL, 0),
            (LOCK_MEMBER_WITH_INVITE_SQL, 2),
            (SELECT_TARGET_COLLAB_SEQ_SQL, 2),
            (SELECT_PRODUCTION_WS_SQL, 1),
            (LOCK_REVIEW_FOR_SHARE_SQL, 6),
            (LOCK_REVIEW_COMMENT_FOR_SHARE_SQL, 4),
            (SELECT_REPLACEMENT_REVIEWS_SQL, 2),
            (SELECT_LATEST_COMPLETION_SQL, 3),
            (CHECK_COMPLETION_INVALIDATED_SQL, 2),
            (CHECK_ENVELOPE_INVALIDATED_SQL, 3),
            (SELECT_ENVELOPE_SQL, 2),
            (SELECT_ENVELOPE_REQ_HASHES_SQL, 2),
            (SELECT_ENVELOPE_ACTIONS_SQL, 2),
            (LIST_ENVELOPES_SQL, 3),
            (SELECT_REMAINING_ISSUES_SQL, 5),
            (INSERT_ENVELOPE_RECEIPT_SQL, 6),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(SELECT_TARGET_COLLAB_SEQ_SQL.contains(r#""targetUserId" = $2::text"#));
        assert!(LIST_ENVELOPES_SQL.contains("LIMIT 26"));
    }
}
