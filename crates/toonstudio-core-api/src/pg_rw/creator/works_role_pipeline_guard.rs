#![forbid(unsafe_code)]
//! `PATCH /api/creator/works/:id` 저장 경로의 출시 권한 보존, 임시 공동 작업실 상태 잠금, 역할 파이프라인 문서 검사.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::pg_rw::creator::bg3d_bundles_auth::{
    authorize_locked_scoped_write_tx, lock_scoped_work_tx,
};
use crate::pg_rw::creator::scoped_write_effects::{
    admit_scoped_write_effects, project_scoped_authoring_document, ScopedWriteContextData,
    ScopedWriteDeniedCode,
};
use crate::pg_rw::creator::scoped_write_receipts::persist_scoped_creations_tx;
use crate::pg_rw::creator::works_and_revisions::WorkPayload;
use crate::pg_rw::creator::{decode_err, map_creator_pg_error};
use crate::pg_rw::PgRwError;
use crate::realtime::sio::pg17_crdt_scoped_write::load_scoped_crdt_authority_tx;

pub const DRAFT_COLLAB_STATUS_LOCKED_CODE: &str = "creator_draft_collaboration_status_locked";
const CHECK_SCOPED_POLICY_TABLE_SQL: &str =
    r#"SELECT to_regclass('public.creator_work_scoped_write_policy') IS NOT NULL AS available"#;
const SELECT_ROLE_PIPELINE_ENABLED_SQL: &str = r#"SELECT COALESCE((to_jsonb(p)->'rolePipeline'->>'enabled') = 'true', false) FROM public."creator_work_scoped_write_policy" AS p WHERE "workId" = $1::text LIMIT 1"#;
const SELECT_ACTIVE_DRAFT_ROOM_SQL: &str = r#"SELECT "status"::text FROM public."creator_draft_collaboration_room" WHERE "workId" = $1::text AND "status" = 'active' LIMIT 1"#;
const SELECT_PUBLICATION_AUTH_SQL: &str = r#"SELECT "state"::text, "visibility"::text, to_char(("scheduledAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("publishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "canonicalSlug"::text FROM public."creator_work_publication" WHERE "workId" = $1::text LIMIT 1"#;
const CHECK_PUBLICATION_TABLE_SQL: &str =
    r#"SELECT to_regclass('public.creator_work_publication') IS NOT NULL AS available"#;

pub(crate) async fn assert_draft_collab_status_mutation_allowed_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    locked_hidden: bool,
    status_provided: bool,
    requested_status: &str,
) -> Result<(), PgRwError> {
    if !status_provided || !locked_hidden || requested_status == "draft" {
        return Ok(());
    }
    let row = tx
        .query_opt(SELECT_ACTIVE_DRAFT_ROOM_SQL, &[&work_id])
        .await
        .map_err(map_creator_pg_error)?;
    if row.is_some() {
        return Err(PgRwError::Conflict {
            code: Some(DRAFT_COLLAB_STATUS_LOCKED_CODE.to_string()),
            message: DRAFT_COLLAB_STATUS_LOCKED_CODE.to_string(),
            details: None,
        });
    }
    Ok(())
}

pub(crate) async fn preserve_release_authority_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    payload: &mut WorkPayload,
    doc_provided: bool,
    status_provided: bool,
    locked_doc: &Value,
    allow_status_repair: bool,
) -> Result<bool, PgRwError> {
    if !doc_provided && !status_provided {
        return Ok(false);
    }
    let has_table: bool = tx
        .query_one(CHECK_PUBLICATION_TABLE_SQL, &[])
        .await
        .map_err(map_creator_pg_error)?
        .try_get(0)
        .map_err(decode_err)?;
    if !has_table {
        return Ok(false);
    }
    let Some(pub_row) = tx
        .query_opt(SELECT_PUBLICATION_AUTH_SQL, &[&work_id])
        .await
        .map_err(map_creator_pg_error)?
    else {
        return Ok(false);
    };
    let state: String = pub_row.try_get(0).map_err(decode_err)?;
    let visibility: String = pub_row.try_get(1).map_err(decode_err)?;
    let scheduled_at: Option<String> = pub_row.try_get(2).map_err(decode_err)?;
    let published_at: Option<String> = pub_row.try_get(3).map_err(decode_err)?;
    let canonical_slug: Option<String> = pub_row.try_get(4).map_err(decode_err)?;

    let base_doc = if doc_provided { &payload.doc } else { locked_doc };
    let mut doc_obj = base_doc
        .as_object()
        .cloned()
        .ok_or_else(|| PgRwError::BadRequest("원고 문서가 올바르지 않아요.".to_string()))?;
    let published = state == "published";
    let unpublished = state == "unpublished";
    let eff_scheduled = if unpublished { None } else { scheduled_at };
    let eff_visibility = if unpublished {
        "private"
    } else if matches!(visibility.as_str(), "public" | "unlisted") {
        visibility.as_str()
    } else {
        "private"
    };
    if status_provided || allow_status_repair {
        payload.status = if published {
            "published".to_string()
        } else {
            "draft".to_string()
        };
    }
    let mut directive = doc_obj
        .get("publication")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    directive.insert(
        "mode".into(),
        json!(if eff_scheduled.is_some() { "scheduled" } else { "immediate" }),
    );
    directive.insert("visibility".into(), json!(eff_visibility));
    directive.insert("scheduledAt".into(), json!(eff_scheduled));
    directive.insert(
        "publishedAt".into(),
        json!(if published { published_at } else { None }),
    );
    directive.insert(
        "canonicalSlug".into(),
        json!(canonical_slug.unwrap_or_default()),
    );
    doc_obj.insert("publication".into(), Value::Object(directive));
    payload.doc = Value::Object(doc_obj);
    Ok(true)
}

/// 호출자는 이미 work advisory lock과 `creator_work FOR UPDATE`를 보유해야 한다.
pub(crate) async fn admit_role_pipeline_full_document_tx(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    work_id: &str,
    candidate_doc: &Value,
) -> Result<(), PgRwError> {
    let available: bool = tx
        .query_one(CHECK_SCOPED_POLICY_TABLE_SQL, &[])
        .await
        .map_err(map_creator_pg_error)?
        .try_get(0)
        .map_err(decode_err)?;
    if !available {
        return Ok(());
    }
    let enabled = tx
        .query_opt(SELECT_ROLE_PIPELINE_ENABLED_SQL, &[&work_id])
        .await
        .map_err(map_creator_pg_error)?
        .map(|r| r.try_get::<_, bool>(0))
        .transpose()
        .map_err(decode_err)?
        .unwrap_or(false);
    if !enabled {
        return Ok(());
    }
    // 정책이 꺼진 소유자 저장에는 협업방 만료 조건 등 신규 협업 정책을 적용하지 않는다.
    let work = lock_scoped_work_tx(tx, actor_user_id, work_id, true).await?;
    let auth = authorize_locked_scoped_write_tx(tx, actor_user_id, work_id, work, None, true).await?;
    if auth.mapped_full.is_none() {
        return Ok(());
    }
    let current_authoring = load_scoped_crdt_authority_tx(tx, work_id, &auth.work.work_doc).await?;
    let before = project_scoped_authoring_document(&current_authoring)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let after = project_scoped_authoring_document(candidate_doc)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let ctx_data = ScopedWriteContextData {
        policy_version: auth.policy.version,
        grant_ids: Vec::new(),
        creations: Vec::new(),
        restorations: Vec::new(),
    };
    let controlled = auth.parsed_controlled_targets();
    let admission = admit_scoped_write_effects(
        &before,
        &after,
        &ctx_data,
        &[],
        &auth.policy.ownership,
        controlled.as_deref(),
    )
    .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    persist_scoped_creations_tx(tx, work_id, &auth, &admission.created).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
    };

    #[test]
    fn guard_sql_is_safe() {
        for (sql, n) in [
            (CHECK_SCOPED_POLICY_TABLE_SQL, 0),
            (SELECT_ROLE_PIPELINE_ENABLED_SQL, 1),
            (SELECT_ACTIVE_DRAFT_ROOM_SQL, 1),
            (CHECK_PUBLICATION_TABLE_SQL, 0),
            (SELECT_PUBLICATION_AUTH_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, n);
            assert_no_bare_for_update_on_join(sql);
        }
    }
}
