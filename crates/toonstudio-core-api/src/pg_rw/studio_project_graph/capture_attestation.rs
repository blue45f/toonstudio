#![forbid(unsafe_code)]
//! 불변 검수 캡처(`review.snapshot-create`) 체인 증명 저장소 (`studio-review-capture-attestation.ts` 동치).
//!
//! - `sourceSnapshot` 원본은 별도 오브젝트 스토어가 아니라 PostgreSQL `studio_operation.operation->'payload'->'sourceSnapshot'`에
//!   저장된다. 이 모듈은 단일 `REPEATABLE READ READ ONLY` 스냅샷에서 `snapshot -> submission -> checkpoint -> base`
//!   부모 체인, `operationFirst`/`operationLast`/`sequence`, `canonical_json` SHA-256 해시를 모두 재검증한다.
//! - 공개 오류·응답에는 `objectKey`·`objectPath`·`encryptionMetadata`·원시 SQL 오류를 포함하지 않는다.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_postgres::{IsolationLevel, Row};

use super::shares::SELECT_SHARE_WORK_ACCESS_RO_SQL;
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_sha256_hex, require_user_401,
    resolve_collaboration_access, FORBIDDEN_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
    STATEMENT_TIMEOUT_LOCAL_SQL,
};
use crate::crypto::{parse_iso8601_ms, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::storage_graph::canonicalize_json;

const MAX_CAPTURE_PAGES: usize = 100_000;
const PINNED_SOURCE_PAGE_SIZE: usize = 32;

const SELECT_RESOLUTION_CAPTURES_RO_SQL: &str = r#"SELECT jsonb_build_object('schemaVersion', 1, 'workId', project."workId", 'projectId', artifact."projectId", 'artifactId', artifact.id, 'reviewId', review.id, 'revisionId', snapshot.id, 'rootGraphHash', snapshot."rootGraphHash"), to_jsonb(snapshot), to_jsonb(submission), to_jsonb(checkpoint), to_jsonb(base), to_jsonb(capture), to_jsonb(receipt), (SELECT jsonb_agg(edge ORDER BY edge.ordinal) FROM studio_revision_parent edge WHERE edge."revisionId" = snapshot.id), (SELECT jsonb_agg(edge ORDER BY edge.ordinal) FROM studio_revision_parent edge WHERE edge."revisionId" = submission.id), (SELECT jsonb_agg(edge ORDER BY edge.ordinal) FROM studio_revision_parent edge WHERE edge."revisionId" = checkpoint.id) FROM studio_review review JOIN studio_artifact artifact ON artifact.id = review."artifactId" JOIN studio_project_graph project ON project.id = artifact."projectId" JOIN studio_revision snapshot ON snapshot.id = review."revisionId" AND snapshot."artifactId" = artifact.id JOIN studio_operation capture ON capture."artifactId" = artifact.id AND capture."resultRevisionId" = snapshot.id AND capture.sequence = snapshot."operationLast" AND capture."commandType" = 'review.snapshot-create' JOIN studio_mutation_receipt receipt ON receipt."artifactId" = artifact.id AND receipt."resultRevisionId" = snapshot.id AND receipt.response->>'status' = 'completed' AND receipt.response->'subject'->>'reviewId' = review.id LEFT JOIN studio_revision_parent snapshot_edge ON snapshot_edge."revisionId" = snapshot.id AND snapshot_edge.ordinal = 0 LEFT JOIN studio_revision submission ON submission.id = snapshot_edge."parentRevisionId" LEFT JOIN studio_revision_parent submission_edge ON submission_edge."revisionId" = submission.id AND submission_edge.ordinal = 0 LEFT JOIN studio_revision checkpoint ON checkpoint.id = submission_edge."parentRevisionId" LEFT JOIN studio_revision base ON base.id = capture."baseRevisionId" WHERE artifact.id = $1::text AND review.id = ANY($2::text[])"#;

const SELECT_CAPTURE_REVIEW_STATUS_RO_SQL: &str = r#"SELECT r.status::text, r."decidedBy"::text, to_char((r."decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_review r JOIN studio_artifact a ON a.id = r."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE r.id = $1::text AND r."artifactId" = $2::text AND r."revisionId" = $3::text LIMIT 1"#;

const SELECT_PINNED_PREVIEW_BLOBS_RO_SQL: &str = r#"SELECT b.hash::text, ref.ordinal::integer, b.size::bigint, b."mediaType"::text, b."malwareStatus"::text, b."formatStatus"::text, EXISTS (SELECT 1 FROM creator_work_asset_storage_reference own JOIN creator_asset_storage_object obj ON obj.purpose = own.purpose AND obj.digest = own."objectDigest" WHERE own."workId" = $3::text AND own.purpose = 'derived' AND own."objectDigest" = 'sha256:' || b.hash AND own.state = 'active' AND obj.state = 'active') FROM studio_revision_blob ref JOIN studio_blob b ON b.hash = ref."blobHash" WHERE ref."revisionId" = $1::text AND ref.role = 'preview' AND ref.ordinal = ANY($2::integer[]) ORDER BY ref.ordinal ASC, b.hash ASC"#;

const SELECT_ARTIFACT_WORK_ACCESS_RO_SQL: &str = r#"SELECT p."workId"::text, p.id::text, w."userId"::text, m.role::text, m.status::text, u.status::text FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE a.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSubjectPin {
    pub schema_version: u64,
    pub work_id: String,
    pub project_id: String,
    pub artifact_id: String,
    pub review_id: String,
    pub revision_id: String,
    pub root_graph_hash: String,
}

#[derive(Debug, Clone)]
pub struct VerifiedCaptureRow {
    pub subject: CaptureSubjectPin,
    pub submission_id: String,
    pub source_server_revision: u64,
    pub sequence: i64,
    pub source_snapshot: Value,
    pub page_rasters: Vec<PageRasterMeta>,
    pub operation: Value,
    pub receipt: Value,
}

#[derive(Debug, Clone)]
pub struct PageRasterMeta {
    pub ordinal: usize,
    pub sha256: String,
    pub width: u64,
    pub height: u64,
}

#[derive(Debug, Clone)]
pub struct ApprovedCutVerifiedPair {
    pub before_snapshot: Value,
    pub after_snapshot: Value,
    pub decided_at: String,
}

#[derive(Debug, Clone)]
pub struct PinnedShareSourcesPage {
    pub pages: Vec<Value>,
    pub next_offset: Option<usize>,
    pub approved: bool,
}

pub(crate) fn canonical_sha256_pg(value: &Value) -> String {
    let serialized = serde_json::to_string(&canonicalize_json(value)).unwrap_or_default();
    sha256_hex(serialized.as_bytes())
}

fn is_hex64(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn parse_pin_json(v: &Value) -> Option<CaptureSubjectPin> {
    let o = v.as_object()?;
    if o.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return None;
    }
    let root_graph_hash = o.get("rootGraphHash").and_then(Value::as_str)?.to_string();
    if !is_hex64(&root_graph_hash) {
        return None;
    }
    Some(CaptureSubjectPin {
        schema_version: 1,
        work_id: o.get("workId").and_then(Value::as_str)?.to_string(),
        project_id: o.get("projectId").and_then(Value::as_str)?.to_string(),
        artifact_id: o.get("artifactId").and_then(Value::as_str)?.to_string(),
        review_id: o.get("reviewId").and_then(Value::as_str)?.to_string(),
        revision_id: o.get("revisionId").and_then(Value::as_str)?.to_string(),
        root_graph_hash,
    })
}

struct RevisionNodeExpectation<'a> {
    kind: &'a str,
    id: &'a str,
    artifact_id: &'a str,
    root_hash: &'a str,
    seq: i64,
    actor: &'a str,
    device: &'a str,
    parents: &'a Value,
    parent_id: &'a str,
}

fn verify_revision_node(rev_val: &Value, expected: RevisionNodeExpectation<'_>) -> bool {
    let RevisionNodeExpectation {
        kind: expected_kind,
        id: expected_id,
        artifact_id: expected_artifact_id,
        root_hash: expected_root_hash,
        seq: expected_seq,
        actor: expected_actor,
        device: expected_device,
        parents: parents_val,
        parent_id: expected_parent_id,
    } = expected;
    let Some(rev) = rev_val.as_object() else { return false };
    let Some(parents) = parents_val.as_array() else { return false };
    rev.get("id").and_then(Value::as_str) == Some(expected_id)
        && rev.get("kind").and_then(Value::as_str) == Some(expected_kind)
        && rev.get("artifactId").and_then(Value::as_str) == Some(expected_artifact_id)
        && rev.get("rootGraphHash").and_then(Value::as_str) == Some(expected_root_hash)
        && rev.get("operationFirst").and_then(Value::as_i64) == Some(expected_seq)
        && rev.get("operationLast").and_then(Value::as_i64) == Some(expected_seq)
        && rev.get("createdBy").and_then(Value::as_str) == Some(expected_actor)
        && rev.get("deviceId").and_then(Value::as_str) == Some(expected_device)
        && parents.len() == 1
        && parents[0].get("ordinal").and_then(Value::as_i64) == Some(0)
        && parents[0].get("parentRevisionId").and_then(Value::as_str) == Some(expected_parent_id)
}

fn parse_page_rasters(payload: &Value) -> Option<Vec<PageRasterMeta>> {
    let arr = payload.get("pageRasters")?.as_array()?;
    if arr.is_empty() || arr.len() > MAX_CAPTURE_PAGES {
        return None;
    }
    let mut out = Vec::with_capacity(arr.len());
    for (idx, item) in arr.iter().enumerate() {
        let o = item.as_object()?;
        if o.len() != 4 {
            return None;
        }
        let ordinal = o.get("ordinal")?.as_u64()? as usize;
        let sha256 = o.get("sha256")?.as_str()?;
        let width = o.get("width")?.as_u64()?;
        let height = o.get("height")?.as_u64()?;
        if ordinal != idx || !is_hex64(sha256) || width == 0 || height == 0 {
            return None;
        }
        out.push(PageRasterMeta {
            ordinal,
            sha256: sha256.to_string(),
            width,
            height,
        });
    }
    Some(out)
}

fn validate_capture_row(row: &Row) -> Option<VerifiedCaptureRow> {
    let pin_val: Value = row.try_get(0).ok()?;
    let snapshot: Value = row.try_get(1).ok()?;
    let submission: Value = row.try_get::<_, Option<Value>>(2).ok()??;
    let checkpoint: Value = row.try_get::<_, Option<Value>>(3).ok()??;
    let base: Value = row.try_get::<_, Option<Value>>(4).ok()??;
    let capture: Value = row.try_get(5).ok()?;
    let receipt: Value = row.try_get(6).ok()?;
    let snap_parents: Value = row.try_get::<_, Option<Value>>(7).ok()??;
    let sub_parents: Value = row.try_get::<_, Option<Value>>(8).ok()??;
    let cp_parents: Value = row.try_get::<_, Option<Value>>(9).ok()??;

    let pin = parse_pin_json(&pin_val)?;
    let cap_obj = capture.as_object()?;
    let rc_obj = receipt.as_object()?;
    let op_obj = cap_obj.get("operation")?.as_object()?;
    let payload = op_obj.get("payload")?;
    let payload_obj = payload.as_object()?;
    let intent = payload_obj.get("intent")?;
    let intent_obj = intent.as_object()?;
    let response = rc_obj.get("response")?.as_object()?;
    let subject = response.get("subject")?;
    let subject_pin = parse_pin_json(subject)?;

    let actor_user_id = rc_obj.get("actorUserId")?.as_str()?;
    let key = rc_obj.get("idempotencyKeyHash")?.as_str()?;
    let intent_id = intent_obj.get("intentId")?.as_str()?;
    let device_id = intent_obj.get("deviceId")?.as_str()?;
    let expected_head = intent_obj.get("expectedHeadRevisionId")?.as_str()?;
    let expected_head_hash = intent_obj.get("expectedHeadRootGraphHash")?.as_str()?;
    let source_server_rev = intent_obj.get("sourceServerRevision")?.as_u64()?;
    let page_count = intent_obj.get("pageCount")?.as_u64()? as usize;
    let source_digest = intent_obj.get("sourceContentDigest")?.as_str()?;
    let created_at = intent_obj.get("createdAt")?.as_str()?;
    if source_server_rev == 0
        || source_server_rev > i32::MAX as u64
        || page_count == 0
        || page_count > MAX_CAPTURE_PAGES
        || parse_iso8601_ms(created_at).is_none()
        || !is_hex64(source_digest)
        || !is_hex64(expected_head_hash)
    {
        return None;
    }

    let expected_key = canonical_sha256_pg(&json!({
        "actorUserId": actor_user_id,
        "workId": intent_obj.get("workId")?.as_str()?,
        "intentId": intent_id,
    }));
    let expected_cmd_id = format!("review-capture-{key}");
    if subject_pin != pin
        || intent_obj.get("workId").and_then(Value::as_str) != Some(pin.work_id.as_str())
        || intent_obj.get("projectId").and_then(Value::as_str) != Some(pin.project_id.as_str())
        || intent_obj.get("artifactId").and_then(Value::as_str) != Some(pin.artifact_id.as_str())
        || source_digest != pin.root_graph_hash
        || response.get("status").and_then(Value::as_str) != Some("completed")
        || response.get("fingerprint").and_then(Value::as_str)
            != Some(canonical_sha256_pg(intent).as_str())
        || key != expected_key
        || op_obj.get("commandId").and_then(Value::as_str) != Some(expected_cmd_id.as_str())
    {
        return None;
    }

    let source_snapshot = payload_obj.get("sourceSnapshot")?.clone();
    if canonical_sha256_pg(&source_snapshot) != pin.root_graph_hash {
        return None;
    }

    let previews = payload_obj.get("previews")?.as_array()?;
    if previews.len() != page_count {
        return None;
    }
    let mut seen_hashes = BTreeSet::new();
    for (idx, p) in previews.iter().enumerate() {
        let po = p.as_object()?;
        if po.len() != 2 || po.get("ordinal").and_then(Value::as_u64) != Some(idx as u64) {
            return None;
        }
        let h = po.get("sha256")?.as_str()?;
        if !is_hex64(h) || !seen_hashes.insert(h) {
            return None;
        }
    }

    let sequence = cap_obj.get("sequence")?.as_i64()?;
    let complete_digest = canonical_sha256_pg(&json!({
        "intent": intent,
        "pages": payload_obj.get("previews")?,
    }));
    if sequence < 1
        || cap_obj.get("artifactId").and_then(Value::as_str) != Some(pin.artifact_id.as_str())
        || cap_obj.get("resultRevisionId").and_then(Value::as_str) != Some(pin.revision_id.as_str())
        || cap_obj.get("commandType").and_then(Value::as_str) != Some("review.snapshot-create")
        || op_obj.get("type").and_then(Value::as_str) != Some("review.snapshot-create")
        || cap_obj.get("actorUserId").and_then(Value::as_str) != Some(actor_user_id)
        || cap_obj.get("deviceId").and_then(Value::as_str) != Some(device_id)
        || cap_obj.get("commandId").and_then(Value::as_str) != Some(expected_cmd_id.as_str())
        || cap_obj.get("baseRevisionId").and_then(Value::as_str) != Some(expected_head)
        || cap_obj.get("payloadHash").and_then(Value::as_str)
            != Some(canonical_sha256_pg(payload).as_str())
        || rc_obj.get("artifactId").and_then(Value::as_str) != Some(pin.artifact_id.as_str())
        || rc_obj.get("resultRevisionId").and_then(Value::as_str) != Some(pin.revision_id.as_str())
        || rc_obj.get("requestHash").and_then(Value::as_str) != Some(complete_digest.as_str())
        || pin.review_id != format!("review-{key}")
        || pin.revision_id != format!("review-snapshot-{key}")
    {
        return None;
    }

    let submission_id = format!("review-submission-{key}");
    let checkpoint_id = format!("review-checkpoint-{key}");
    if !verify_revision_node(
        &snapshot,
        RevisionNodeExpectation {
            kind: "review-snapshot",
            id: &pin.revision_id,
            artifact_id: &pin.artifact_id,
            root_hash: &pin.root_graph_hash,
            seq: sequence,
            actor: actor_user_id,
            device: device_id,
            parents: &snap_parents,
            parent_id: &submission_id,
        },
    ) || !verify_revision_node(
        &submission,
        RevisionNodeExpectation {
            kind: "submission",
            id: &submission_id,
            artifact_id: &pin.artifact_id,
            root_hash: &pin.root_graph_hash,
            seq: sequence,
            actor: actor_user_id,
            device: device_id,
            parents: &sub_parents,
            parent_id: &checkpoint_id,
        },
    ) || !verify_revision_node(
        &checkpoint,
        RevisionNodeExpectation {
            kind: "checkpoint",
            id: &checkpoint_id,
            artifact_id: &pin.artifact_id,
            root_hash: &pin.root_graph_hash,
            seq: sequence,
            actor: actor_user_id,
            device: device_id,
            parents: &cp_parents,
            parent_id: expected_head,
        },
    ) {
        return None;
    }

    let base_obj = base.as_object()?;
    if base_obj.get("id").and_then(Value::as_str) != Some(expected_head)
        || base_obj.get("artifactId").and_then(Value::as_str) != Some(pin.artifact_id.as_str())
        || base_obj.get("rootGraphHash").and_then(Value::as_str) != Some(expected_head_hash)
    {
        return None;
    }

    let page_rasters = parse_page_rasters(payload).unwrap_or_default();
    Some(VerifiedCaptureRow {
        subject: pin,
        submission_id,
        source_server_revision: source_server_rev,
        sequence,
        source_snapshot,
        page_rasters,
        operation: cap_obj.get("operation")?.clone(),
        receipt,
    })
}

pub(crate) async fn load_resolution_captures_on_client(
    client: &PgRwClient<'_>,
    artifact_id: &str,
    review_ids: &[String],
) -> Result<Vec<VerifiedCaptureRow>, PgRwError> {
    if review_ids.is_empty() {
        return Ok(Vec::new());
    }
    let rows = client
        .query(SELECT_RESOLUTION_CAPTURES_RO_SQL, &[&artifact_id, &review_ids])
        .await
        .map_err(map_graph_pg_error)?;
    Ok(rows.iter().filter_map(validate_capture_row).collect())
}

fn comparison_unavailable() -> PgRwError {
    conflict(
        "studio_approved_cut_comparison_unavailable",
        "승인본과 현재 검수본을 비교할 수 없어요.",
    )
}

fn pinned_invalid_source() -> PgRwError {
    conflict(
        "studio_pinned_share_invalid-source",
        "고정 공유본의 원본 캡처를 확인할 수 없어요.",
    )
}

pub(crate) fn validate_pin_input(pin: &CaptureSubjectPin) -> Result<CaptureSubjectPin, PgRwError> {
    if pin.schema_version != 1 {
        return Err(comparison_unavailable());
    }
    Ok(CaptureSubjectPin {
        schema_version: 1,
        work_id: require_id(&pin.work_id, MAX_IDENTIFIER_CHARS)?,
        project_id: require_id(&pin.project_id, MAX_IDENTIFIER_CHARS)?,
        artifact_id: require_id(&pin.artifact_id, MAX_IDENTIFIER_CHARS)?,
        review_id: require_id(&pin.review_id, MAX_IDENTIFIER_CHARS)?,
        revision_id: require_id(&pin.revision_id, MAX_IDENTIFIER_CHARS)?,
        root_graph_hash: require_sha256_hex(&pin.root_graph_hash)?,
    })
}

pub(crate) async fn check_artifact_view_on_client(
    client: &PgRwClient<'_>,
    actor: &str,
    pin: &CaptureSubjectPin,
) -> Result<(), PgRwError> {
    let row = client
        .query_opt(SELECT_ARTIFACT_WORK_ACCESS_RO_SQL, &[&pin.artifact_id, &actor])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let work_id: String = row.try_get(0).map_err(decode_err)?;
    let project_id: String = row.try_get(1).map_err(decode_err)?;
    let owner_id: String = row.try_get(2).map_err(decode_err)?;
    let role: Option<String> = row.try_get(3).map_err(decode_err)?;
    let status: Option<String> = row.try_get(4).map_err(decode_err)?;
    let user_status: String = row.try_get(5).map_err(decode_err)?;
    if work_id != pin.work_id || project_id != pin.project_id {
        return Err(PgRwError::NotFound(NOT_FOUND_MSG.to_string()));
    }
    if user_status != "active"
        || !resolve_collaboration_access(actor, &owner_id, role.as_deref(), status.as_deref()).view
    {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(())
}

/// 동일 `REPEATABLE READ READ ONLY` 스냅샷에서 두 고정 검수 캡처의 체인 증명과 `sourceSnapshot`을 검증·반환한다.
pub fn read_approved_cut_captures_pair(
    pool: &PgRwPool,
    actor_id: &str,
    approved: CaptureSubjectPin,
    current: CaptureSubjectPin,
) -> Result<ApprovedCutVerifiedPair, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let before_pin = validate_pin_input(&approved)?;
    let after_pin = validate_pin_input(&current)?;
    if before_pin.work_id != after_pin.work_id
        || before_pin.project_id != after_pin.project_id
        || before_pin.review_id == after_pin.review_id
    {
        return Err(comparison_unavailable());
    }
    let uses_tx_pooler = pool.parsed_dsn().uses_transaction_pooler;
    pool.with_client(|mut client| async move {
        let tx = client
            .build_transaction()
            .isolation_level(IsolationLevel::RepeatableRead)
            .read_only(true)
            .start()
            .await
            .map_err(map_graph_pg_error)?;
        if uses_tx_pooler {
            tx.batch_execute(STATEMENT_TIMEOUT_LOCAL_SQL)
                .await
                .map_err(map_graph_pg_error)?;
        }
        let tx_client = PgRwClient::Tx(&tx);
        check_artifact_view_on_client(&tx_client, &actor, &before_pin).await?;
        let before_caps = load_resolution_captures_on_client(
            &tx_client,
            &before_pin.artifact_id,
            std::slice::from_ref(&before_pin.review_id),
        )
        .await?;
        let Some(before_cap) = before_caps.into_iter().find(|c| c.subject == before_pin) else {
            let _ = tx.rollback().await;
            return Err(comparison_unavailable());
        };
        if before_cap.page_rasters.is_empty() {
            let _ = tx.rollback().await;
            return Err(comparison_unavailable());
        }
        let before_rev = tx_client
            .query_opt(
                SELECT_CAPTURE_REVIEW_STATUS_RO_SQL,
                &[&before_pin.review_id, &before_pin.artifact_id, &before_pin.revision_id],
            )
            .await
            .map_err(map_graph_pg_error)?
            .ok_or_else(comparison_unavailable)?;
        let b_status: String = before_rev.try_get(0).map_err(decode_err)?;
        let b_decided_by: Option<String> = before_rev.try_get(1).map_err(decode_err)?;
        let b_decided_at: Option<String> = before_rev.try_get(2).map_err(decode_err)?;
        if b_status != "approved" || b_decided_by.is_none() || b_decided_at.is_none() {
            let _ = tx.rollback().await;
            return Err(comparison_unavailable());
        }
        let decided_at = b_decided_at.ok_or_else(comparison_unavailable)?;

        check_artifact_view_on_client(&tx_client, &actor, &after_pin).await?;
        let after_caps = load_resolution_captures_on_client(
            &tx_client,
            &after_pin.artifact_id,
            std::slice::from_ref(&after_pin.review_id),
        )
        .await?;
        let Some(after_cap) = after_caps.into_iter().find(|c| c.subject == after_pin) else {
            let _ = tx.rollback().await;
            return Err(comparison_unavailable());
        };
        if after_cap.page_rasters.is_empty() {
            let _ = tx.rollback().await;
            return Err(comparison_unavailable());
        }
        let after_rev = tx_client
            .query_opt(
                SELECT_CAPTURE_REVIEW_STATUS_RO_SQL,
                &[&after_pin.review_id, &after_pin.artifact_id, &after_pin.revision_id],
            )
            .await
            .map_err(map_graph_pg_error)?
            .ok_or_else(comparison_unavailable)?;
        let a_status: String = after_rev.try_get(0).map_err(decode_err)?;
        if a_status == "cancelled"
            || before_cap.source_server_revision > after_cap.source_server_revision
        {
            let _ = tx.rollback().await;
            return Err(comparison_unavailable());
        }
        tx.commit().await.map_err(map_graph_pg_error)?;
        Ok(ApprovedCutVerifiedPair {
            before_snapshot: before_cap.source_snapshot,
            after_snapshot: after_cap.source_snapshot,
            decided_at,
        })
    })
}

/// 고정 검수 공유 생성용 페이지 목록을 PG17에서 검증해 반환한다 (`objectPath` 비노출).
pub fn read_pinned_share_sources(
    pool: &PgRwPool,
    actor_id: &str,
    subject: CaptureSubjectPin,
    offset: usize,
) -> Result<PinnedShareSourcesPage, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pin = validate_pin_input(&subject)?;
    if offset > 99_999 {
        return Err(pinned_invalid_source());
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let acc = client
                .query_opt(SELECT_SHARE_WORK_ACCESS_RO_SQL, &[&pin.work_id, &actor])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
            let owner: String = acc.try_get(0).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(1).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let user_status: String = acc.try_get(3).map_err(decode_err)?;
            if user_status != "active"
                || !resolve_collaboration_access(&actor, &owner, role.as_deref(), status.as_deref())
                    .manage_members
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().find(|c| c.subject == pin) else {
                return Err(pinned_invalid_source());
            };
            if cap.page_rasters.is_empty() {
                return Err(pinned_invalid_source());
            }
            let rev_row = client
                .query_opt(
                    SELECT_CAPTURE_REVIEW_STATUS_RO_SQL,
                    &[&pin.review_id, &pin.artifact_id, &pin.revision_id],
                )
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(pinned_invalid_source)?;
            let rev_status: String = rev_row.try_get(0).map_err(decode_err)?;
            let decided_by: Option<String> = rev_row.try_get(1).map_err(decode_err)?;
            let decided_at: Option<String> = rev_row.try_get(2).map_err(decode_err)?;
            if rev_status == "cancelled" {
                return Err(pinned_invalid_source());
            }
            let approved =
                rev_status == "approved" && decided_by.is_some() && decided_at.is_some();

            let slice = cap
                .page_rasters
                .get(offset..cap.page_rasters.len().min(offset + PINNED_SOURCE_PAGE_SIZE))
                .unwrap_or(&[]);
            let next_offset = (offset + PINNED_SOURCE_PAGE_SIZE < cap.page_rasters.len())
                .then_some(offset + PINNED_SOURCE_PAGE_SIZE);
            if slice.is_empty() {
                return Ok(PinnedShareSourcesPage {
                    pages: Vec::new(),
                    next_offset,
                    approved,
                });
            }
            let ordinals: Vec<i32> = slice
                .iter()
                .filter_map(|r| i32::try_from(r.ordinal).ok())
                .collect();
            if ordinals.len() != slice.len() {
                return Err(pinned_invalid_source());
            }
            let rows = client
                .query(
                    SELECT_PINNED_PREVIEW_BLOBS_RO_SQL,
                    &[&pin.revision_id, &ordinals, &pin.work_id],
                )
                .await
                .map_err(map_graph_pg_error)?;
            if rows.len() != slice.len() {
                return Err(pinned_invalid_source());
            }
            let mut pages = Vec::with_capacity(rows.len());
            for (row, raster) in rows.iter().zip(slice.iter()) {
                let hash: String = row.try_get(0).map_err(decode_err)?;
                let ordinal: i32 = row.try_get(1).map_err(decode_err)?;
                let byte_len: i64 = row.try_get(2).map_err(decode_err)?;
                let media_type: String = row.try_get(3).map_err(decode_err)?;
                let malware: String = row.try_get(4).map_err(decode_err)?;
                let format: String = row.try_get(5).map_err(decode_err)?;
                let owned: bool = row.try_get(6).map_err(decode_err)?;
                if ordinal as usize != raster.ordinal || hash != raster.sha256 || byte_len <= 0 {
                    return Err(pinned_invalid_source());
                }
                if malware != "clean" || format != "valid" || !owned {
                    return Err(conflict(
                        "studio_pinned_share_unavailable",
                        "고정 공유본의 미리보기 이미지를 확인할 수 없어요.",
                    ));
                }
                pages.push(json!({
                    "ordinal": raster.ordinal,
                    "sha256": hash,
                    "byteLength": byte_len,
                    "mediaType": media_type,
                    "width": raster.width,
                    "height": raster.height,
                }));
            }
            Ok(PinnedShareSourcesPage {
                pages,
                next_offset,
                approved,
            })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_no_secret_projection, assert_sequential_placeholders,
    };

    #[test]
    fn enforces_capture_attestation_sql_hygiene() {
        for (sql, n) in [
            (SELECT_RESOLUTION_CAPTURES_RO_SQL, 2),
            (SELECT_CAPTURE_REVIEW_STATUS_RO_SQL, 3),
            (SELECT_PINNED_PREVIEW_BLOBS_RO_SQL, 3),
            (SELECT_ARTIFACT_WORK_ACCESS_RO_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert_no_secret_projection(
            SELECT_PINNED_PREVIEW_BLOBS_RO_SQL,
            &["objectKey", "objectPath", "encryptionMetadata"],
        );
    }
}
