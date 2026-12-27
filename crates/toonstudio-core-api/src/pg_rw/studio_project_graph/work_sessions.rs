#![forbid(unsafe_code)]
//! `0064` 작업 세션(`/api/creator/works/:workId/work-sessions*`, 7개 라우트) PG17 이벤트 저장소.
//!
//! - NestJS `studio-work-session.repository.ts`와 달리 교착 방지를 위해 항상
//!   `"user" FOR SHARE` -> `creator_work` -> `creator_work_collaborator FOR SHARE` 순서로 잠근다.
//! - 상태 리듀서/좌표 매핑/증빙 투영은 `routes::studio_project_graph_captures`가 담당하고
//!   이 모듈은 순수 SQL 영속화·검증만 수행한다(역의존 없음).

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use super::capture_attestation::{
    canonical_sha256_pg, load_resolution_captures_on_client, CaptureSubjectPin, VerifiedCaptureRow,
};
use super::world_and_sessions::{LOCK_COLLAB_FOR_SHARE_SQL, LOCK_USER_FOR_SHARE_SQL};
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_optional_id, require_user_401,
    resolve_collaboration_access, MAX_IDENTIFIER_CHARS, STUDIO_WORK_SESSION_ARTIFACT_PREFIX,
};
use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const WORK_SESSION_DEVICE: &str = "studio-work-session-authority-v1";
pub const WORK_SESSION_EVENT_CONTRACT: &str = "studio-work-session-event-v1";
pub const WORK_SESSION_RECEIPT_CONTRACT: &str = "studio-work-session-receipt-v1";
pub const MAX_WORK_SESSIONS_PER_WORK: i64 = 1_000;

const LOCK_WORK_FOR_SHARE_SQL: &str = r#"SELECT "userId"::text FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR SHARE"#;
const LOCK_WORK_FOR_UPDATE_SQL: &str = r#"SELECT "userId"::text FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
const VERIFY_SESSION_PIN_SQL: &str = r#"SELECT rv.id::text FROM studio_review rv JOIN studio_artifact a ON a.id = rv."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL JOIN studio_revision v ON v.id = rv."revisionId" AND v."artifactId" = a.id WHERE p."workId" = $1::text AND p.id = $2::text AND a.id = $3::text AND rv.id = $4::text AND v.id = $5::text AND v."rootGraphHash" = $6::text AND v.kind = 'review-snapshot' FOR SHARE OF rv, a, p, v"#;
const CHECK_INVITEES_SQL: &str = r#"SELECT u.id::text FROM "user" u JOIN creator_work w ON w.id = $1::text AND w."deletedAt" IS NULL LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = u.id WHERE u.id = ANY($2::text[]) AND u.status = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND (w."userId" = u.id OR m.status = 'active')"#;
const SELECT_SESSION_META_SQL: &str = r#"SELECT a."projectId"::text, a."headRevisionId"::text, a.kind::text, a.scope, p."workId"::text FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE a.id = $1::text LIMIT 1"#;
const SELECT_SESSION_EVENTS_SQL: &str = r#"SELECT o.sequence::bigint, o."commandType"::text, o."deviceId"::text, o."actorUserId"::text, o."baseRevisionId"::text, o."resultRevisionId"::text, o."payloadHash"::text, o.scope, o.operation, to_char((o."issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), v."rootGraphHash"::text, v.kind::text, v."deviceId"::text, v."createdBy"::text, to_char((v."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), v."operationFirst"::bigint, v."operationLast"::bigint, (SELECT rp."parentRevisionId"::text FROM studio_revision_parent rp WHERE rp."revisionId" = v.id AND rp.ordinal = 0 LIMIT 1), (SELECT count(*)::bigint FROM studio_revision_parent rp WHERE rp."revisionId" = v.id), rc.response, rc."requestHash"::text, rc."actorUserId"::text FROM studio_operation o JOIN studio_revision v ON v.id = o."resultRevisionId" AND v."artifactId" = o."artifactId" LEFT JOIN studio_mutation_receipt rc ON rc."artifactId" = o."artifactId" AND rc."resultRevisionId" = o."resultRevisionId" AND rc."actorUserId" = o."actorUserId" AND rc."idempotencyKeyHash" = o.operation->>'idempotencyKeyHash' WHERE o."artifactId" = $1::text ORDER BY o.sequence ASC LIMIT 130"#;
const SELECT_SESSION_PRIOR_RECEIPT_SQL: &str = r#"SELECT "requestHash"::text, response FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND "actorUserId" = $2::text AND "idempotencyKeyHash" = $3::text LIMIT 1"#;
const LIST_SESSION_IDS_SQL: &str = r#"SELECT o.operation->>'sessionId' FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL JOIN studio_operation o ON o."artifactId" = a.id AND o.sequence = 1 WHERE p."workId" = $1::text AND starts_with(a.id, $2::text) AND o."commandType" = 'studio.work-session.create' AND (o.operation->'actor'->>'userId' = $4::text OR o.operation->'input'->'invitedUserIds' @> $5::jsonb) AND ($3::text IS NULL OR o.operation->>'sessionId' > $3::text) ORDER BY o.operation->>'sessionId' ASC LIMIT 26"#;
const COUNT_WORK_SESSIONS_SQL: &str = r#"SELECT count(*)::bigint FROM studio_artifact a JOIN studio_project_graph p ON p.id = a."projectId" WHERE p."workId" = $1::text AND starts_with(a.id, $2::text)"#;
const CHECK_ARTIFACT_EXISTS_SQL: &str = r#"SELECT id::text FROM studio_artifact WHERE id = $1::text LIMIT 1"#;
const INSERT_SESSION_ARTIFACT_SQL: &str = r#"INSERT INTO studio_artifact (id, "projectId", kind, title, scope, "headRevisionId", "ownerWorkspaceId") VALUES ($1::text, $2::text, 'asset', $3::text, $4::jsonb, $5::text, $6::text)"#;
const INSERT_SESSION_ORIGIN_REV_SQL: &str = r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "createdBy", "deviceId", "createdAt") VALUES ($1::text, $2::text, 'checkpoint', $3::text, $4::text, $5::text, $6::text::timestamptz)"#;
const INSERT_SESSION_REV_SQL: &str = r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast", "createdBy", "deviceId", "createdAt") VALUES ($1::text, $2::text, 'checkpoint', $3::text, $4::bigint, $4::bigint, $5::text, $6::text, $7::text::timestamptz)"#;
const INSERT_SESSION_PARENT_SQL: &str = r#"INSERT INTO studio_revision_parent ("revisionId", "parentRevisionId", ordinal) VALUES ($1::text, $2::text, 0)"#;
const INSERT_SESSION_OP_SQL: &str = r#"INSERT INTO studio_operation ("artifactId", sequence, "commandId", "baseRevisionId", "resultRevisionId", "actorUserId", "deviceId", "commandType", scope, "payloadHash", operation, "issuedAt") VALUES ($1::text, $2::bigint, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::text, $11::jsonb, $12::text::timestamptz)"#;
const INSERT_SESSION_RECEIPT_SQL: &str = r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb)"#;
const UPDATE_SESSION_ARTIFACT_HEAD_SQL: &str = r#"UPDATE studio_artifact SET "headRevisionId" = $2::text, "updatedAt" = GREATEST("createdAt", "updatedAt", statement_timestamp()) WHERE id = $1::text"#;
const TOUCH_PROJECT_GRAPH_SQL: &str = r#"UPDATE studio_project_graph SET "updatedAt" = GREATEST("createdAt", "updatedAt", statement_timestamp()) WHERE id = $1::text"#;
const CHECK_TASK_TARGET_SQL: &str = r#"SELECT item->>'id' FROM creator_work_production_workspace ws, LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ws.document->'tasks') = 'array' THEN ws.document->'tasks' ELSE '[]'::jsonb END) item WHERE ws."workId" = $1::text AND item->>'id' = $2::text LIMIT 1"#;
const CHECK_HANDOFF_TARGET_SQL: &str = r#"SELECT rc."resultRevisionId"::text FROM studio_mutation_receipt rc JOIN studio_artifact a ON a.id = rc."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" WHERE p."workId" = $1::text AND rc.response->>'contract' = 'studio-handoff-envelope-v1' AND rc.response->'envelope'->>'workId' = $1::text AND rc.response->'envelope'->>'id' = $2::text AND (rc.response->'envelope'->>'senderUserId' = $3::text OR rc.response->'envelope'->'recipient'->>'userId' = $3::text) LIMIT 1"#;
const CHECK_MATERIAL_ASSET_SQL: &str = r#"SELECT sha256::text, "elementType"::text FROM creator_work_asset WHERE "workId" = $1::text AND "assetId" = $2::text LIMIT 1 FOR SHARE"#;
const LIST_WORK_MATERIAL_ASSETS_RO_SQL: &str = r#"SELECT "assetId"::text, "elementType"::text, sha256::text, LEFT(COALESCE(NULLIF(BTRIM(descriptor->'element'->>'name'), ''), "assetId"), 160) FROM creator_work_asset WHERE "workId" = $1::text ORDER BY "createdAt" ASC, "assetId" ASC LIMIT 250"#;

#[derive(Debug, Clone)]
pub struct WorkSessionActorPerm {
    pub user_id: String,
    pub can_edit: bool,
    pub can_comment: bool,
}

#[derive(Debug, Clone)]
pub struct WorkSessionEventRow {
    pub sequence: i64,
    pub command_type: String,
    pub device_id: String,
    pub actor_user_id: Option<String>,
    pub base_revision_id: String,
    pub result_revision_id: String,
    pub payload_hash: String,
    pub scope: Value,
    pub operation: Value,
    pub issued_at: String,
    pub root_graph_hash: String,
    pub revision_kind: String,
    pub revision_device: String,
    pub created_by: Option<String>,
    pub created_at: String,
    pub operation_first: Option<i64>,
    pub operation_last: Option<i64>,
    pub parent_revision_id: Option<String>,
    pub parent_count: i64,
    pub receipt_response: Option<Value>,
    pub receipt_request_hash: Option<String>,
    pub receipt_actor: Option<String>,
}

pub struct LoadedWorkSessionRaw {
    pub project_id: String,
    pub head_revision_id: String,
    pub events: Vec<WorkSessionEventRow>,
}

pub struct SessionMutationTarget {
    pub result_type: Option<String>,
    pub result_id: Option<String>,
    pub result_review_pin: Option<CaptureSubjectPin>,
    pub material_asset: Option<(String, String, String)>,
    pub assigned_user_id: Option<String>,
    pub agenda_source: Option<Value>,
}

pub fn session_artifact_id_for(work_id: &str, session_id: &str) -> String {
    format!(
        "{STUDIO_WORK_SESSION_ARTIFACT_PREFIX}{}",
        canonical_sha256_pg(&json!({ "workId": work_id, "sessionId": session_id }))
    )
}

pub fn session_receipt_key_for(work_id: &str, session_id: &str, actor: &str, op_id: &str) -> String {
    canonical_sha256_pg(&json!({
        "contract": WORK_SESSION_EVENT_CONTRACT,
        "workId": work_id,
        "sessionId": session_id,
        "actor": actor,
        "operationId": op_id,
    }))
}

fn ws_err(code: &'static str) -> PgRwError {
    conflict(code, "현재 작업 세션의 권한, 입력본과 버전을 다시 확인하세요.")
}

fn ws_forbidden() -> PgRwError {
    PgRwError::Forbidden("studio_work_session_forbidden".to_string())
}

fn ws_not_found() -> PgRwError {
    PgRwError::NotFound("studio_work_session_not-found".to_string())
}

async fn lock_session_work_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
    write: bool,
) -> Result<WorkSessionActorPerm, PgRwError> {
    // 교착 방지: 항상 "user" FOR SHARE -> creator_work -> creator_work_collaborator 순서.
    let user = tx
        .query_opt(LOCK_USER_FOR_SHARE_SQL, &[&actor_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(ws_forbidden)?;
    if user.try_get::<_, String>(0).map_err(decode_err)? != "active" {
        return Err(ws_forbidden());
    }
    let work_sql = if write { LOCK_WORK_FOR_UPDATE_SQL } else { LOCK_WORK_FOR_SHARE_SQL };
    let work = tx
        .query_opt(work_sql, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(ws_forbidden)?;
    let owner: String = work.try_get(0).map_err(decode_err)?;
    let mem = tx
        .query_opt(LOCK_COLLAB_FOR_SHARE_SQL, &[&work_id, &actor_id])
        .await
        .map_err(map_graph_pg_error)?;
    let (role, status) = match mem {
        Some(r) => (
            Some(r.try_get::<_, String>(0).map_err(decode_err)?),
            Some(r.try_get::<_, String>(1).map_err(decode_err)?),
        ),
        None => (None, None),
    };
    let acc = resolve_collaboration_access(actor_id, &owner, role.as_deref(), status.as_deref());
    if !acc.view {
        return Err(ws_forbidden());
    }
    Ok(WorkSessionActorPerm {
        user_id: actor_id.to_string(),
        can_edit: acc.edit,
        can_comment: acc.comment,
    })
}

async fn verify_pin_tx(tx: &Transaction<'_>, work_id: &str, pin: &CaptureSubjectPin) -> Result<(), PgRwError> {
    if pin.work_id != work_id {
        return Err(ws_err("studio_work_session_invalid-target"));
    }
    let found = tx
        .query_opt(
            VERIFY_SESSION_PIN_SQL,
            &[&work_id, &pin.project_id, &pin.artifact_id, &pin.review_id, &pin.revision_id, &pin.root_graph_hash],
        )
        .await
        .map_err(map_graph_pg_error)?;
    if found.is_none() {
        return Err(ws_err("studio_work_session_invalid-target"));
    }
    Ok(())
}

async fn load_raw_session_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    session_id: &str,
) -> Result<LoadedWorkSessionRaw, PgRwError> {
    let aid = session_artifact_id_for(work_id, session_id);
    let meta = tx
        .query_opt(SELECT_SESSION_META_SQL, &[&aid])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(ws_not_found)?;
    let project_id: String = meta.try_get(0).map_err(decode_err)?;
    let head_revision_id: String = meta.try_get(1).map_err(decode_err)?;
    let kind: String = meta.try_get(2).map_err(decode_err)?;
    let scope: Value = meta.try_get(3).map_err(decode_err)?;
    let m_work_id: String = meta.try_get(4).map_err(decode_err)?;
    if m_work_id != work_id
        || kind != "asset"
        || canonical_sha256_pg(&scope) != canonical_sha256_pg(&json!({ "projectId": project_id }))
    {
        return Err(PgRwError::Unavailable("studio_work_session_unavailable".to_string()));
    }
    let rows = tx
        .query(SELECT_SESSION_EVENTS_SQL, &[&aid])
        .await
        .map_err(map_graph_pg_error)?;
    if rows.is_empty() || rows.len() > 129 {
        return Err(PgRwError::Unavailable("studio_work_session_unavailable".to_string()));
    }
    let mut events = Vec::with_capacity(rows.len());
    for r in &rows {
        events.push(WorkSessionEventRow {
            sequence: r.try_get(0).map_err(decode_err)?,
            command_type: r.try_get(1).map_err(decode_err)?,
            device_id: r.try_get(2).map_err(decode_err)?,
            actor_user_id: r.try_get(3).map_err(decode_err)?,
            base_revision_id: r.try_get(4).map_err(decode_err)?,
            result_revision_id: r.try_get(5).map_err(decode_err)?,
            payload_hash: r.try_get(6).map_err(decode_err)?,
            scope: r.try_get(7).map_err(decode_err)?,
            operation: r.try_get(8).map_err(decode_err)?,
            issued_at: r.try_get(9).map_err(decode_err)?,
            root_graph_hash: r.try_get(10).map_err(decode_err)?,
            revision_kind: r.try_get(11).map_err(decode_err)?,
            revision_device: r.try_get(12).map_err(decode_err)?,
            created_by: r.try_get(13).map_err(decode_err)?,
            created_at: r.try_get(14).map_err(decode_err)?,
            operation_first: r.try_get(15).map_err(decode_err)?,
            operation_last: r.try_get(16).map_err(decode_err)?,
            parent_revision_id: r.try_get(17).map_err(decode_err)?,
            parent_count: r.try_get(18).map_err(decode_err)?,
            receipt_response: r.try_get(19).map_err(decode_err)?,
            receipt_request_hash: r.try_get(20).map_err(decode_err)?,
            receipt_actor: r.try_get(21).map_err(decode_err)?,
        });
    }
    if events.last().map(|e| e.result_revision_id.as_str()) != Some(head_revision_id.as_str()) {
        return Err(PgRwError::Unavailable("studio_work_session_unavailable".to_string()));
    }
    Ok(LoadedWorkSessionRaw {
        project_id,
        head_revision_id,
        events,
    })
}

struct SessionEventWrite<'a> {
    work_id: &'a str,
    project_id: &'a str,
    session_id: &'a str,
    version: i64,
    base_rev_id: &'a str,
    event_type: &'a str,
    actor: &'a str,
    op_id: &'a str,
    req_hash: &'a str,
    state_hash: &'a str,
    payload_hash: &'a str,
    event_json: &'a Value,
    at: &'a str,
}

pub struct CreateWorkSessionInput<'a> {
    pub actor_id: &'a str,
    pub work_id: &'a str,
    pub session_id: &'a str,
    pub op_id: &'a str,
    pub title: &'a str,
    pub pin: &'a CaptureSubjectPin,
    pub invitees: &'a [String],
    pub input_json: &'a Value,
    pub req_hash: &'a str,
    pub at: &'a str,
}

pub struct RunWorkSessionCommandInput<'a> {
    pub actor_id: &'a str,
    pub work_id: &'a str,
    pub session_id: &'a str,
    pub op_id: &'a str,
    pub cmd_json: &'a Value,
    pub req_hash: &'a str,
    pub at: &'a str,
}

async fn append_session_event_tx(
    tx: &Transaction<'_>,
    ev: SessionEventWrite<'_>,
) -> Result<Value, PgRwError> {
    let SessionEventWrite {
        work_id,
        project_id,
        session_id,
        version,
        base_rev_id,
        event_type,
        actor,
        op_id,
        req_hash,
        state_hash,
        payload_hash,
        event_json,
        at,
    } = ev;
    let aid = session_artifact_id_for(work_id, session_id);
    let rev_id = format!("work-session-revision-{}", random_uuid_v4());
    let cmd_id = format!("work-session-command-{}", random_uuid_v4());
    let cmd_type = format!("studio.work-session.{event_type}");
    let key_hash = session_receipt_key_for(work_id, session_id, actor, op_id);
    let scope = json!({ "projectId": project_id });
    let receipt = json!({
        "contract": WORK_SESSION_RECEIPT_CONTRACT,
        "actorUserId": actor,
        "operationId": op_id,
        "workId": work_id,
        "sessionId": session_id,
        "previousVersion": version - 1,
        "resultVersion": version,
        "requestHash": req_hash,
        "stateHash": state_hash,
    });
    tx.execute(INSERT_SESSION_REV_SQL, &[&rev_id, &aid, &state_hash, &version, &actor, &WORK_SESSION_DEVICE, &at])
        .await.map_err(map_graph_pg_error)?;
    tx.execute(INSERT_SESSION_PARENT_SQL, &[&rev_id, &base_rev_id])
        .await.map_err(map_graph_pg_error)?;
    tx.execute(
        INSERT_SESSION_OP_SQL,
        &[&aid, &version, &cmd_id, &base_rev_id, &rev_id, &actor, &WORK_SESSION_DEVICE, &cmd_type, &scope, &payload_hash, event_json, &at],
    ).await.map_err(map_graph_pg_error)?;
    tx.execute(INSERT_SESSION_RECEIPT_SQL, &[&aid, &actor, &key_hash, &req_hash, &rev_id, &receipt])
        .await.map_err(map_graph_pg_error)?;
    tx.execute(UPDATE_SESSION_ARTIFACT_HEAD_SQL, &[&aid, &rev_id]).await.map_err(map_graph_pg_error)?;
    tx.execute(TOUCH_PROJECT_GRAPH_SQL, &[&project_id]).await.map_err(map_graph_pg_error)?;
    Ok(receipt)
}

pub fn list_work_sessions_raw(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    cursor: Option<&str>,
) -> Result<(WorkSessionActorPerm, Vec<LoadedWorkSessionRaw>, Option<String>), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let cur = require_optional_id(cursor, MAX_IDENTIFIER_CHARS)?;
    let invited_json = json!([actor]);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let perm = lock_session_work_tx(tx, &actor, &wid, false).await?;
            let rows = tx
                .query(LIST_SESSION_IDS_SQL, &[&wid, &STUDIO_WORK_SESSION_ARTIFACT_PREFIX, &cur, &actor, &invited_json])
                .await
                .map_err(map_graph_pg_error)?;
            let mut ids = Vec::with_capacity(rows.len());
            for r in &rows {
                if let Some(sid) = r.try_get::<_, Option<String>>(0).map_err(decode_err)? {
                    ids.push(sid);
                }
            }
            let has_more = ids.len() > 25;
            let page_ids: Vec<String> = ids.into_iter().take(25).collect();
            let next_cursor = if has_more { page_ids.last().cloned() } else { None };
            let mut bundles = Vec::with_capacity(page_ids.len());
            for sid in &page_ids {
                bundles.push(load_raw_session_tx(tx, &wid, sid).await?);
            }
            Ok((perm, bundles, next_cursor))
        })
    })
}

pub fn load_work_session_raw(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    session_id: &str,
) -> Result<(WorkSessionActorPerm, LoadedWorkSessionRaw), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(session_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let perm = lock_session_work_tx(tx, &actor, &wid, false).await?;
            let raw = load_raw_session_tx(tx, &wid, &sid).await?;
            Ok((perm, raw))
        })
    })
}

pub fn load_session_capture_and_assets_ro(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    session_id: &str,
    pin: &CaptureSubjectPin,
    include_assets: bool,
) -> Result<(WorkSessionActorPerm, LoadedWorkSessionRaw, Option<VerifiedCaptureRow>, Vec<Value>), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(session_id, MAX_IDENTIFIER_CHARS)?;
    let pin_owned = pin.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let perm = lock_session_work_tx(tx, &actor, &wid, false).await?;
            let raw = load_raw_session_tx(tx, &wid, &sid).await?;
            verify_pin_tx(tx, &wid, &pin_owned).await?;
            let tx_client = PgRwClient::Tx(tx);
            let caps = load_resolution_captures_on_client(
                &tx_client,
                &pin_owned.artifact_id,
                std::slice::from_ref(&pin_owned.review_id),
            )
            .await?;
            let cap = caps.into_iter().find(|c| c.subject == pin_owned);
            let mut assets = Vec::new();
            if include_assets {
                let rows = tx.query(LIST_WORK_MATERIAL_ASSETS_RO_SQL, &[&wid]).await.map_err(map_graph_pg_error)?;
                for r in &rows {
                    assets.push(json!({
                        "assetId": r.try_get::<_, String>(0).map_err(decode_err)?,
                        "elementType": r.try_get::<_, String>(1).map_err(decode_err)?,
                        "sha256": r.try_get::<_, String>(2).map_err(decode_err)?,
                        "title": r.try_get::<_, String>(3).map_err(decode_err)?,
                    }));
                }
            }
            Ok((perm, raw, cap, assets))
        })
    })
}

pub fn create_work_session_tx<F>(
    pool: &PgRwPool,
    input: CreateWorkSessionInput<'_>,
    build_state: F,
) -> Result<(WorkSessionActorPerm, Option<LoadedWorkSessionRaw>, Value), PgRwError>
where
    F: FnOnce(&WorkSessionActorPerm) -> Result<Value, PgRwError> + 'static,
{
    let CreateWorkSessionInput {
        actor_id,
        work_id,
        session_id,
        op_id,
        title,
        pin,
        invitees,
        input_json,
        req_hash,
        at,
    } = input;
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(session_id, MAX_IDENTIFIER_CHARS)?;
    let oid = require_id(op_id, MAX_IDENTIFIER_CHARS)?;
    let title_s = title.to_string();
    let pin_owned = pin.clone();
    let inv = invitees.to_vec();
    let inp = input_json.clone();
    let rhash = req_hash.to_string();
    let at_s = at.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let perm = lock_session_work_tx(tx, &actor, &wid, true).await?;
            if !perm.can_edit {
                return Err(ws_forbidden());
            }
            verify_pin_tx(tx, &wid, &pin_owned).await?;
            let aid = session_artifact_id_for(&wid, &sid);
            let key_hash = session_receipt_key_for(&wid, &sid, &actor, &oid);
            if let Some(prev) = tx.query_opt(SELECT_SESSION_PRIOR_RECEIPT_SQL, &[&aid, &actor, &key_hash]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, String>(0).map_err(decode_err)? != rhash {
                    return Err(ws_err("studio_work_session_idempotency"));
                }
                let raw = load_raw_session_tx(tx, &wid, &sid).await?;
                return Ok((perm, Some(raw), prev.try_get(1).map_err(decode_err)?));
            }
            if !inv.is_empty() {
                let valid = tx.query(CHECK_INVITEES_SQL, &[&wid, &inv]).await.map_err(map_graph_pg_error)?;
                if valid.len() != inv.len() {
                    return Err(ws_err("studio_work_session_invalid-target"));
                }
            }
            if tx.query_opt(CHECK_ARTIFACT_EXISTS_SQL, &[&aid]).await.map_err(map_graph_pg_error)?.is_some() {
                return Err(ws_err("studio_work_session_idempotency"));
            }
            let total: i64 = tx.query_opt(COUNT_WORK_SESSIONS_SQL, &[&wid, &STUDIO_WORK_SESSION_ARTIFACT_PREFIX]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("studio_work_session_unavailable".to_string()))?
                .try_get(0).map_err(decode_err)?;
            if total >= MAX_WORK_SESSIONS_PER_WORK {
                return Err(ws_err("studio_work_session_capacity"));
            }
            let state = build_state(&perm)?;
            let state_hash = canonical_sha256_pg(&state);
            let payload_hash = canonical_sha256_pg(&inp);
            let origin = format!("work-session-origin-{}", random_uuid_v4());
            let scope = json!({ "projectId": pin_owned.project_id });
            let ws_id = format!("work-session-workspace-{}", random_uuid_v4());
            let origin_hash = canonical_sha256_pg(&json!({ "contract": "studio-work-session-origin-v1", "workId": wid, "sessionId": sid }));
            tx.execute(INSERT_SESSION_ARTIFACT_SQL, &[&aid, &pin_owned.project_id, &title_s, &scope, &origin, &ws_id]).await.map_err(map_graph_pg_error)?;
            tx.execute(INSERT_SESSION_ORIGIN_REV_SQL, &[&origin, &aid, &origin_hash, &actor, &WORK_SESSION_DEVICE, &at_s]).await.map_err(map_graph_pg_error)?;
            let event = json!({
                "contract": WORK_SESSION_EVENT_CONTRACT, "type": "create", "workId": wid, "sessionId": sid,
                "actor": { "userId": perm.user_id, "canEdit": perm.can_edit, "canComment": perm.can_comment },
                "at": at_s, "input": inp, "idempotencyKeyHash": key_hash,
            });
            let receipt = append_session_event_tx(
                tx,
                SessionEventWrite {
                    work_id: &wid,
                    project_id: &pin_owned.project_id,
                    session_id: &sid,
                    version: 1,
                    base_rev_id: &origin,
                    event_type: "create",
                    actor: &actor,
                    op_id: &oid,
                    req_hash: &rhash,
                    state_hash: &state_hash,
                    payload_hash: &payload_hash,
                    event_json: &event,
                    at: &at_s,
                },
            ).await?;
            Ok((perm, None, json!({ "state": state, "receipt": receipt })))
        })
    })
}

pub fn run_work_session_command_tx<F>(
    pool: &PgRwPool,
    input: RunWorkSessionCommandInput<'_>,
    reduce_fn: F,
) -> Result<(WorkSessionActorPerm, Value, Value), PgRwError>
where
    F: FnOnce(&WorkSessionActorPerm, &LoadedWorkSessionRaw, bool) -> Result<(CaptureSubjectPin, Value, SessionMutationTarget), PgRwError> + 'static,
{
    let RunWorkSessionCommandInput {
        actor_id,
        work_id,
        session_id,
        op_id,
        cmd_json,
        req_hash,
        at,
    } = input;
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let sid = require_id(session_id, MAX_IDENTIFIER_CHARS)?;
    let oid = require_id(op_id, MAX_IDENTIFIER_CHARS)?;
    let cmd = cmd_json.clone();
    let rhash = req_hash.to_string();
    let at_s = at.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let perm = lock_session_work_tx(tx, &actor, &wid, true).await?;
            let raw = load_raw_session_tx(tx, &wid, &sid).await?;
            let aid = session_artifact_id_for(&wid, &sid);
            let key_hash = session_receipt_key_for(&wid, &sid, &actor, &oid);
            if let Some(prev) = tx.query_opt(SELECT_SESSION_PRIOR_RECEIPT_SQL, &[&aid, &actor, &key_hash]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, String>(0).map_err(decode_err)? != rhash {
                    return Err(ws_err("studio_work_session_idempotency"));
                }
                let rcpt: Value = prev.try_get(1).map_err(decode_err)?;
                let (pin, replay_state, _) = reduce_fn(&perm, &raw, true)?;
                verify_pin_tx(tx, &wid, &pin).await?;
                return Ok((perm, replay_state, rcpt));
            }
            let (pin, next_state, targets) = reduce_fn(&perm, &raw, false)?;
            verify_pin_tx(tx, &wid, &pin).await?;
            if let Some(ref src) = targets.agenda_source {
                let ord = src.get("pageOrdinal").and_then(Value::as_u64).unwrap_or(u64::MAX) as usize;
                let tx_client = PgRwClient::Tx(tx);
                let caps = load_resolution_captures_on_client(
                    &tx_client,
                    &pin.artifact_id,
                    std::slice::from_ref(&pin.review_id),
                )
                .await?;
                let ok = caps.iter().find(|c| c.subject == pin).is_some_and(|cap| {
                    cap.page_rasters.get(ord).is_some()
                        && src.get("sourceServerRevision").and_then(Value::as_u64) == Some(cap.source_server_revision)
                        && src.get("sourceContentDigest").and_then(Value::as_str) == Some(pin.root_graph_hash.as_str())
                        && cap.source_snapshot.get("pagesList").and_then(Value::as_array)
                            .and_then(|pages| pages.get(ord))
                            .and_then(|pg| pg.get("id"))
                            .and_then(Value::as_str) == src.get("pageId").and_then(Value::as_str)
                });
                if !ok {
                    return Err(ws_err("studio_work_session_invalid-target"));
                }
            }
            if let Some(ref rt) = targets.result_type {
                match rt.as_str() {
                    "review" => {
                        let rpin = targets.result_review_pin.as_ref().ok_or_else(|| ws_err("studio_work_session_invalid-target"))?;
                        verify_pin_tx(tx, &wid, rpin).await?;
                    }
                    "task" => {
                        let tid = targets.result_id.as_deref().ok_or_else(|| ws_err("studio_work_session_invalid-target"))?;
                        if tx.query_opt(CHECK_TASK_TARGET_SQL, &[&wid, &tid]).await.map_err(map_graph_pg_error)?.is_none() {
                            return Err(ws_err("studio_work_session_invalid-target"));
                        }
                    }
                    "handoff" => {
                        let hid = targets.result_id.as_deref().ok_or_else(|| ws_err("studio_work_session_invalid-target"))?;
                        if tx.query_opt(CHECK_HANDOFF_TARGET_SQL, &[&wid, &hid, &actor]).await.map_err(map_graph_pg_error)?.is_none() {
                            return Err(ws_err("studio_work_session_invalid-target"));
                        }
                    }
                    _ => return Err(ws_err("studio_work_session_invalid-target")),
                }
            }
            if let Some((ref asset_id, ref sha, ref et)) = targets.material_asset {
                let row = tx.query_opt(CHECK_MATERIAL_ASSET_SQL, &[&wid, asset_id]).await.map_err(map_graph_pg_error)?
                    .ok_or_else(|| ws_err("studio_work_session_invalid-target"))?;
                if row.try_get::<_, String>(0).map_err(decode_err)? != *sha
                    || row.try_get::<_, String>(1).map_err(decode_err)? != *et
                {
                    return Err(ws_err("studio_work_session_invalid-target"));
                }
            }
            if let Some(ref uid) = targets.assigned_user_id {
                let single = vec![uid.clone()];
                let ok = tx.query(CHECK_INVITEES_SQL, &[&wid, &single]).await.map_err(map_graph_pg_error)?;
                if ok.len() != 1 {
                    return Err(ws_err("studio_work_session_invalid-target"));
                }
            }
            let version = next_state.get("version").and_then(Value::as_i64)
                .ok_or_else(|| PgRwError::Unavailable("studio_work_session_unavailable".to_string()))?;
            let state_hash = canonical_sha256_pg(&next_state);
            let payload_hash = canonical_sha256_pg(&cmd);
            let event = json!({
                "contract": WORK_SESSION_EVENT_CONTRACT, "type": "command", "workId": wid, "sessionId": sid,
                "actor": { "userId": perm.user_id, "canEdit": perm.can_edit, "canComment": perm.can_comment },
                "at": at_s, "input": cmd, "idempotencyKeyHash": key_hash,
            });
            let receipt = append_session_event_tx(
                tx,
                SessionEventWrite {
                    work_id: &wid,
                    project_id: &raw.project_id,
                    session_id: &sid,
                    version,
                    base_rev_id: &raw.head_revision_id,
                    event_type: "command",
                    actor: &actor,
                    op_id: &oid,
                    req_hash: &rhash,
                    state_hash: &state_hash,
                    payload_hash: &payload_hash,
                    event_json: &event,
                    at: &at_s,
                },
            ).await?;
            Ok((perm, next_state, receipt))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn enforces_work_sessions_sql_hygiene_and_user_first_lock() {
        for (sql, n) in [
            (CHECK_INVITEES_SQL, 2),
            (SELECT_SESSION_META_SQL, 1),
            (SELECT_SESSION_EVENTS_SQL, 1),
            (SELECT_SESSION_PRIOR_RECEIPT_SQL, 3),
            (LIST_SESSION_IDS_SQL, 5),
            (COUNT_WORK_SESSIONS_SQL, 2),
            (CHECK_ARTIFACT_EXISTS_SQL, 1),
            (CHECK_TASK_TARGET_SQL, 2),
            (CHECK_HANDOFF_TARGET_SQL, 3),
            (LIST_WORK_MATERIAL_ASSETS_RO_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (LOCK_WORK_FOR_SHARE_SQL, 1),
            (LOCK_WORK_FOR_UPDATE_SQL, 1),
            (VERIFY_SESSION_PIN_SQL, 6),
            (INSERT_SESSION_ARTIFACT_SQL, 6),
            (INSERT_SESSION_ORIGIN_REV_SQL, 6),
            (INSERT_SESSION_REV_SQL, 7),
            (INSERT_SESSION_PARENT_SQL, 2),
            (INSERT_SESSION_OP_SQL, 12),
            (INSERT_SESSION_RECEIPT_SQL, 6),
            (UPDATE_SESSION_ARTIFACT_HEAD_SQL, 2),
            (TOUCH_PROJECT_GRAPH_SQL, 1),
            (CHECK_MATERIAL_ASSET_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(session_artifact_id_for("w1", "s1").starts_with(STUDIO_WORK_SESSION_ARTIFACT_PREFIX));
    }
}
