#![forbid(unsafe_code)]
//! `GET /api/creator/works/:id/writer-room-captures/:reviewId` PostgreSQL 17 트랜잭션 조회기.

use serde_json::Value;

use super::WriterRoomCaptureRequest;
use crate::pg_rw::studio_live::ADVISORY_LOCK_CRDT_SQL;
use crate::pg_rw::studio_project_graph::capture_attestation::{
    load_resolution_captures_on_client, CaptureSubjectPin, VerifiedCaptureRow,
};
use crate::pg_rw::studio_project_graph::{
    decode_err, map_graph_pg_error, resolve_collaboration_access, STATEMENT_TIMEOUT_LOCAL_SQL,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub const LOCK_WORK_FOR_SHARE_SQL: &str = r#"SELECT w.id::text, w."userId"::text, w.revision::int4, w.status::text, w.hidden, owner.status::text FROM public."creator_work" AS w JOIN "user" AS owner ON owner.id = w."userId" WHERE w.id = $1::text AND w."deletedAt" IS NULL FOR SHARE OF w FOR SHARE OF owner"#;
pub const LOCK_COLLABORATOR_FOR_SHARE_SQL: &str = r#"SELECT "userId"::text, role::text, status::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text FOR SHARE"#;
pub const LOCK_DRAFT_ROOM_FOR_SHARE_SQL: &str = r#"SELECT status::text, "ownerUserId"::text, CASE WHEN "expiresAt" IS NOT NULL THEN ("expiresAt" > clock_timestamp()) ELSE NULL END FROM public."creator_draft_collaboration_room" WHERE "workId" = $1::text FOR SHARE"#;
pub const LOCK_ACTOR_STATUS_FOR_SHARE_SQL: &str =
    r#"SELECT status::text FROM "user" WHERE id = $1::text FOR SHARE"#;
pub const LOCK_PRODUCTION_PROJECT_FOR_SHARE_SQL: &str = r#"SELECT id::text, "workId"::text, revision::int4, aggregate FROM public."production_project" WHERE id = $1::text AND "workId" = $2::text FOR SHARE"#;
pub const SELECT_REVIEW_STATUS_SQL: &str = r#"SELECT status::text FROM studio_review WHERE id = $1::text AND "artifactId" = $2::text AND "revisionId" = $3::text"#;

const ACCESS_DENIED_MSG: &str = "이 원고에 접근할 수 없어요.";

pub struct LoadedCaptureContext {
    pub work_revision: i64,
    pub can_view: bool,
    pub production_row: Option<(String, String, i64, Value)>,
    pub captures: Vec<VerifiedCaptureRow>,
    pub review_statuses: Vec<String>,
}

pub fn load_capture_context_pg17(
    pool: &PgRwPool,
    actor_user_id: &str,
    req: &WriterRoomCaptureRequest,
) -> Result<LoadedCaptureContext, PgRwError> {
    let uses_tx_pooler = pool.parsed_dsn().uses_transaction_pooler;
    let actor = actor_user_id.to_string();
    let work_id = req.work_id.clone();
    let prod_id = req.production_project_id.clone();
    let artifact_id = req.artifact_id.clone();
    let review_id = req.review_id.clone();
    let revision_id = req.revision_id.clone();

    pool.with_client(move |mut client| async move {
        let tx = client
            .transaction()
            .await
            .map_err(map_graph_pg_error)?;
        if uses_tx_pooler {
            tx.batch_execute(STATEMENT_TIMEOUT_LOCAL_SQL)
                .await
                .map_err(map_graph_pg_error)?;
        }
        // 1) 공통 work advisory lock (`toonspectrum:creator-work-crdt:v1:<workId>`)
        tx.execute(ADVISORY_LOCK_CRDT_SQL, &[&work_id])
            .await
            .map_err(map_graph_pg_error)?;

        // 2) lockStudioScopedWork: work + owner + membership + draft room + non-editor actor status
        let work_rows = tx
            .query(LOCK_WORK_FOR_SHARE_SQL, &[&work_id])
            .await
            .map_err(map_graph_pg_error)?;
        if work_rows.len() != 1 {
            let _ = tx.rollback().await;
            return Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()));
        }
        let row = &work_rows[0];
        let db_work_id: String = row.try_get(0).map_err(decode_err)?;
        let owner_user_id: String = row.try_get(1).map_err(decode_err)?;
        let work_revision: i32 = row.try_get(2).map_err(decode_err)?;
        let work_status: String = row.try_get(3).map_err(decode_err)?;
        let work_hidden: bool = row.try_get(4).map_err(decode_err)?;
        let owner_status: String = row.try_get(5).map_err(decode_err)?;
        if db_work_id != work_id || work_revision < 1 {
            let _ = tx.rollback().await;
            return Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()));
        }

        let (member_role, member_status) = if actor == owner_user_id {
            (None, None)
        } else {
            let mrows = tx
                .query(LOCK_COLLABORATOR_FOR_SHARE_SQL, &[&work_id, &actor])
                .await
                .map_err(map_graph_pg_error)?;
            if mrows.len() > 1 {
                let _ = tx.rollback().await;
                return Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()));
            }
            if let Some(m) = mrows.first() {
                let m_uid: String = m.try_get(0).map_err(decode_err)?;
                if m_uid != actor {
                    let _ = tx.rollback().await;
                    return Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()));
                }
                (
                    Some(m.try_get::<_, String>(1).map_err(decode_err)?),
                    Some(m.try_get::<_, String>(2).map_err(decode_err)?),
                )
            } else {
                (None, None)
            }
        };

        let access = resolve_collaboration_access(
            &actor,
            &owner_user_id,
            member_role.as_deref(),
            member_status.as_deref(),
        );
        if !access.view || (actor != owner_user_id && owner_status != "active") {
            let _ = tx.rollback().await;
            return Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()));
        }

        let rooms = tx
            .query(LOCK_DRAFT_ROOM_FOR_SHARE_SQL, &[&work_id])
            .await
            .map_err(map_graph_pg_error)?;
        if rooms.len() > 1 {
            let _ = tx.rollback().await;
            return Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()));
        }
        if let Some(room) = rooms.first() {
            let room_status: String = room.try_get(0).map_err(decode_err)?;
            let room_owner: String = room.try_get(1).map_err(decode_err)?;
            let not_expired: Option<bool> = room.try_get(2).map_err(decode_err)?;
            let active_valid = room_status == "active"
                && work_status == "draft"
                && work_hidden
                && not_expired == Some(true);
            if room_owner != owner_user_id || (room_status != "promoted" && !active_valid) {
                let _ = tx.rollback().await;
                return Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()));
            }
        }

        if !access.edit {
            let actors = tx
                .query(LOCK_ACTOR_STATUS_FOR_SHARE_SQL, &[&actor])
                .await
                .map_err(map_graph_pg_error)?;
            let status_ok = actors
                .first()
                .filter(|_| actors.len() == 1)
                .and_then(|r| r.try_get::<_, String>(0).ok())
                .is_some_and(|s| s == "active");
            if !status_ok {
                let _ = tx.rollback().await;
                return Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()));
            }
        }

        // 3) loadStudioScopedProduction
        let prod_rows = tx
            .query(LOCK_PRODUCTION_PROJECT_FOR_SHARE_SQL, &[&prod_id, &work_id])
            .await
            .map_err(map_graph_pg_error)?;
        let production_row = if prod_rows.len() == 1 {
            let p = &prod_rows[0];
            Some((
                p.try_get::<_, String>(0).map_err(decode_err)?,
                p.try_get::<_, String>(1).map_err(decode_err)?,
                i64::from(p.try_get::<_, i32>(2).map_err(decode_err)?),
                p.try_get::<_, Value>(3).map_err(decode_err)?,
            ))
        } else {
            None
        };

        // 4) 불변 캡처 증명 로드 (기존 capture_attestation::load_resolution_captures_on_client 재사용)
        let tx_client = PgRwClient::Tx(&tx);
        let captures = load_resolution_captures_on_client(
            &tx_client,
            &artifact_id,
            std::slice::from_ref(&review_id),
        )
        .await?;

        // 5) 현재 검수 상태 조회
        let rrows = tx
            .query(SELECT_REVIEW_STATUS_SQL, &[&review_id, &artifact_id, &revision_id])
            .await
            .map_err(map_graph_pg_error)?;
        let mut review_statuses = Vec::with_capacity(rrows.len());
        for rr in &rrows {
            review_statuses.push(rr.try_get::<_, String>(0).map_err(decode_err)?);
        }

        tx.commit().await.map_err(map_graph_pg_error)?;
        Ok(LoadedCaptureContext {
            work_revision: i64::from(work_revision),
            can_view: access.view,
            production_row,
            captures,
            review_statuses,
        })
    })
}

pub fn request_pin(req: &WriterRoomCaptureRequest) -> CaptureSubjectPin {
    CaptureSubjectPin {
        schema_version: 1,
        work_id: req.work_id.clone(),
        project_id: req.project_id.clone(),
        artifact_id: req.artifact_id.clone(),
        review_id: req.review_id.clone(),
        revision_id: req.revision_id.clone(),
        root_graph_hash: req.root_graph_hash.clone(),
    }
}
