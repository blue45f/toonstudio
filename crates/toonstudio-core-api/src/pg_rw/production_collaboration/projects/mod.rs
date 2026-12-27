#![forbid(unsafe_code)]
//! `0053` 제작 프로젝트 핵심 저장소(`production_project`, `production_project_event`,
//! `production_project_mutation_receipt`) 8개 라우트 PG17 직접 읽기/쓰기 계층.

pub mod external_reviews;
pub mod projections;

pub use external_reviews::*;
pub use projections::*;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::unix_timestamp_ms;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::production_collaboration::ledger::WorkAccess;
use crate::routes::production_collaboration::project_aggregate::{
    i64_f, opt_str, project_access_json, str_f,
};

use super::sql;
use super::{
    conflict_err, decode_err, is_valid_fnv1a64_digest, map_prod_pg_error, require_actor,
    require_identity, require_receipt_uuid, set_lock_timeout_tx, INVALID_INPUT_MSG,
    MAX_PROJECT_REVISION,
};

pub const WORK_NOT_FOUND_MSG: &str = "연결할 작품을 찾을 수 없어요.";
pub const PROJECT_NOT_FOUND_MSG: &str = "제작 프로젝트를 찾을 수 없어요.";
pub const CREATE_FORBIDDEN_MSG: &str = "작품 소유자만 제작 프로젝트를 만들 수 있어요.";
pub const VIEW_FORBIDDEN_MSG: &str = "이 제작 프로젝트를 볼 권한이 없어요.";
pub const EDIT_FORBIDDEN_MSG: &str = "이 제작 프로젝트를 변경할 권한이 없어요.";
pub const MANAGE_FORBIDDEN_MSG: &str = "프로젝트 운영 권한이 필요해요.";
pub const REVISION_CONFLICT_MSG: &str = "제작 프로젝트가 다른 사용자에 의해 변경됐어요.";
pub const MUTATION_CONFLICT_MSG: &str = "같은 명령 식별자가 다른 내용에 이미 사용됐어요.";
pub const WORK_ALREADY_LINKED_MSG: &str = "이 작품에는 이미 제작 프로젝트가 연결되어 있어요.";
pub const PROJECT_EXISTS_MSG: &str = "같은 제작 프로젝트 식별자가 이미 사용 중이에요.";
pub const INCONSISTENT_AGGREGATE_MSG: &str = "production project aggregate row is inconsistent";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProductionProjectAccess {
    pub view: bool,
    pub comment: bool,
    pub edit: bool,
    pub manage: bool,
    pub owner: bool,
    pub role: Option<&'static str>,
}

impl ProductionProjectAccess {
    pub fn to_work_access(self) -> Option<WorkAccess> {
        Some(WorkAccess {
            role: self.role?,
            view: self.view,
            comment: self.comment,
            edit: self.edit,
            manage_members: self.manage,
        })
    }

    pub fn to_json(self) -> Value {
        if let Some(wa) = self.to_work_access() {
            project_access_json(wa)
        } else {
            json!({
                "role": Value::Null,
                "view": self.view,
                "comment": self.comment,
                "edit": self.edit,
                "manage": self.manage,
                "manageMembers": self.manage,
                "owner": self.owner,
            })
        }
    }
}

#[derive(Debug, Clone)]
pub struct ProductionProjectRow {
    pub id: String,
    pub work_id: String,
    pub model_version: i32,
    pub revision: i32,
    pub aggregate: Value,
}

#[derive(Debug, Clone)]
pub struct ProductionProjectRecord {
    pub aggregate: Value,
    pub access: ProductionProjectAccess,
}

impl ProductionProjectRecord {
    pub fn to_json(&self) -> Value {
        json!({
            "aggregate": redact_project_aggregate(&self.aggregate),
            "access": self.access.to_json(),
        })
    }
}

#[derive(Debug, Clone)]
pub struct ProductionMutationResponse {
    pub aggregate: Value,
    pub derived: Option<Value>,
}

impl ProductionMutationResponse {
    pub fn to_json(&self) -> Value {
        let safe_agg = redact_project_aggregate(&self.aggregate);
        match &self.derived {
            Some(derived) => json!({ "aggregate": safe_agg, "derived": derived }),
            None => json!({ "aggregate": safe_agg }),
        }
    }

    pub fn from_json(value: Value) -> Result<Self, PgRwError> {
        let aggregate = value
            .get("aggregate")
            .filter(|v| v.is_object())
            .cloned()
            .ok_or_else(|| PgRwError::Unavailable(INCONSISTENT_AGGREGATE_MSG.to_string()))?;
        let derived = value.get("derived").cloned();
        Ok(Self { aggregate, derived })
    }
}

#[derive(Debug, Clone)]
pub struct CreateProjectInput {
    pub actor_user_id: String,
    pub aggregate: Value,
    pub mutation_id: String,
    pub request_digest: String,
}

#[derive(Debug, Clone)]
pub struct MutateProjectInput {
    pub actor_user_id: String,
    pub project_id: String,
    pub expected_revision: i64,
    pub mutation_id: String,
    pub request_digest: String,
    pub required_capability: String,
}

pub fn access_projection(
    actor_user_id: &str,
    owner_user_id: &str,
    membership_role: Option<&str>,
    membership_status: Option<&str>,
) -> ProductionProjectAccess {
    if actor_user_id == owner_user_id {
        return ProductionProjectAccess {
            view: true,
            comment: true,
            edit: true,
            manage: true,
            owner: true,
            role: Some("owner"),
        };
    }
    let role = if matches!(membership_status, Some("active")) {
        match membership_role {
            Some("admin") => Some("admin"),
            Some("editor") => Some("editor"),
            Some("commenter") => Some("commenter"),
            Some("viewer") => Some("viewer"),
            _ => None,
        }
    } else {
        None
    };
    match role {
        Some("admin") => ProductionProjectAccess {
            view: true, comment: true, edit: true, manage: true, owner: false, role: Some("admin"),
        },
        Some("editor") => ProductionProjectAccess {
            view: true, comment: true, edit: true, manage: false, owner: false, role: Some("editor"),
        },
        Some("commenter") => ProductionProjectAccess {
            view: true, comment: true, edit: false, manage: false, owner: false, role: Some("commenter"),
        },
        Some("viewer") => ProductionProjectAccess {
            view: true, comment: false, edit: false, manage: false, owner: false, role: Some("viewer"),
        },
        _ => ProductionProjectAccess {
            view: false, comment: false, edit: false, manage: false, owner: false, role: None,
        },
    }
}

pub fn assert_aggregate_row(row: &ProductionProjectRow) -> Result<(), PgRwError> {
    let agg = &row.aggregate;
    let ok = matches!(row.model_version, 1 | 2)
        && agg.is_object()
        && str_f(agg, "projectId") == row.id
        && str_f(agg, "workId") == row.work_id
        && i64_f(agg, "modelVersion") == Some(i64::from(row.model_version))
        && i64_f(agg, "revision") == Some(i64::from(row.revision))
        && agg.get("parties").is_some_and(Value::is_array)
        && agg.get("assignments").is_some_and(Value::is_array)
        && agg.get("auditEvents").is_some_and(Value::is_array);
    if ok {
        Ok(())
    } else {
        Err(PgRwError::Unavailable(INCONSISTENT_AGGREGATE_MSG.to_string()))
    }
}

pub(super) fn parse_project_row(row: &Row) -> Result<ProductionProjectRow, PgRwError> {
    Ok(ProductionProjectRow {
        id: row.try_get(0).map_err(decode_err)?,
        work_id: row.try_get(1).map_err(decode_err)?,
        model_version: row.try_get(2).map_err(decode_err)?,
        revision: row.try_get(3).map_err(decode_err)?,
        aggregate: row.try_get(4).map_err(decode_err)?,
    })
}

fn parse_access_row(row: &Row, actor_user_id: &str) -> Result<ProductionProjectAccess, PgRwError> {
    let owner_user_id: String = row.try_get(0).map_err(decode_err)?;
    let role: Option<String> = row.try_get(1).map_err(decode_err)?;
    let status: Option<String> = row.try_get(2).map_err(decode_err)?;
    Ok(access_projection(
        actor_user_id,
        &owner_user_id,
        role.as_deref(),
        status.as_deref(),
    ))
}

fn event_field_opt<'a>(event: &'a Value, key: &str) -> Option<&'a str> {
    event
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

pub(super) async fn insert_event_tx(
    tx: &Transaction<'_>,
    event: &Value,
    actor_user_id: Option<&str>,
) -> Result<(), PgRwError> {
    let id = str_f(event, "id");
    let project_id = str_f(event, "projectId");
    let agg_rev = i32::try_from(i64_f(event, "aggregateRevision").unwrap_or(0))
        .ok()
        .filter(|&r| r >= 1)
        .ok_or_else(|| PgRwError::Unavailable(INCONSISTENT_AGGREGATE_MSG.to_string()))?;
    let actor_party_id = event_field_opt(event, "actorPartyId");
    let action = str_f(event, "action");
    let target_type = str_f(event, "targetType");
    let target_id = str_f(event, "targetId");
    let before_digest = event_field_opt(event, "beforeDigest");
    let after_digest = event_field_opt(event, "afterDigest");
    let reason = event_field_opt(event, "reason");
    let occurred_at = str_f(event, "occurredAt");
    tx.execute(
        sql::INSERT_PROJECT_EVENT_SQL,
        &[
            &id, &project_id, &agg_rev, &actor_user_id, &actor_party_id, &action,
            &target_type, &target_id, &before_digest, &after_digest, &reason, &occurred_at,
        ],
    )
    .await
    .map_err(map_prod_pg_error)?;
    Ok(())
}

async fn insert_receipt_tx(
    tx: &Transaction<'_>,
    project_id: &str,
    actor_user_id: &str,
    mutation_id: &str,
    request_digest: &str,
    result_revision: i32,
    response: &Value,
) -> Result<(), PgRwError> {
    tx.execute(
        sql::INSERT_PROJECT_RECEIPT_SQL,
        &[&project_id, &actor_user_id, &mutation_id, &request_digest, &result_revision, response],
    )
    .await
    .map_err(map_prod_pg_error)?;
    Ok(())
}

// ── 비잠금 읽기 API (`with_query_client`) ────────────────────────────────────

pub fn get_project(
    pool: &PgRwPool,
    actor_user_id: &str,
    project_id: &str,
) -> Result<ProductionProjectRecord, PgRwError> {
    let actor = require_actor(actor_user_id)?;
    let pid = require_identity(project_id, INVALID_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user_client(&client, &actor).await?;
            let row = client
                .query_opt(sql::SELECT_PROJECT_CLIENT_SQL, &[&pid])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.to_string()))?;
            let proj = parse_project_row(&row)?;
            assert_aggregate_row(&proj)?;
            let access_row = client
                .query_opt(sql::SELECT_WORK_ACCESS_CLIENT_SQL, &[&proj.work_id, &actor])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::Forbidden(VIEW_FORBIDDEN_MSG.to_string()))?;
            let access = parse_access_row(&access_row, &actor)?;
            if !access.view {
                return Err(PgRwError::Forbidden(VIEW_FORBIDDEN_MSG.to_string()));
            }
            Ok(ProductionProjectRecord { aggregate: redact_project_aggregate(&proj.aggregate), access })
        })
    })
}

pub fn get_project_by_work(
    pool: &PgRwPool,
    actor_user_id: &str,
    work_id: &str,
) -> Result<ProductionProjectRecord, PgRwError> {
    let actor = require_actor(actor_user_id)?;
    let wid = require_identity(work_id, INVALID_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user_client(&client, &actor).await?;
            let row = client
                .query_opt(sql::SELECT_PROJECT_BY_WORK_CLIENT_SQL, &[&wid])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.to_string()))?;
            let proj = parse_project_row(&row)?;
            assert_aggregate_row(&proj)?;
            let access_row = client
                .query_opt(sql::SELECT_WORK_ACCESS_CLIENT_SQL, &[&wid, &actor])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::Forbidden(VIEW_FORBIDDEN_MSG.to_string()))?;
            let access = parse_access_row(&access_row, &actor)?;
            if !access.view {
                return Err(PgRwError::Forbidden(VIEW_FORBIDDEN_MSG.to_string()));
            }
            Ok(ProductionProjectRecord { aggregate: redact_project_aggregate(&proj.aggregate), access })
        })
    })
}

pub fn list_project_records(
    pool: &PgRwPool,
    actor_user_id: &str,
) -> Result<Vec<ProductionProjectRecord>, PgRwError> {
    let actor = require_actor(actor_user_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user_client(&client, &actor).await?;
            let rows = client
                .query(sql::LIST_PROJECTS_CLIENT_SQL, &[&actor])
                .await
                .map_err(map_prod_pg_error)?;
            let mut records = Vec::with_capacity(rows.len());
            for row in rows {
                let proj = parse_project_row(&row)?;
                assert_aggregate_row(&proj)?;
                let owner_user_id: String = row.try_get(5).map_err(decode_err)?;
                let role: Option<String> = row.try_get(6).map_err(decode_err)?;
                let status: Option<String> = row.try_get(7).map_err(decode_err)?;
                let access =
                    access_projection(&actor, &owner_user_id, role.as_deref(), status.as_deref());
                if access.view {
                    records.push(ProductionProjectRecord { aggregate: redact_project_aggregate(&proj.aggregate), access });
                }
            }
            Ok(records)
        })
    })
}

pub fn list_projects(pool: &PgRwPool, actor_user_id: &str) -> Result<Value, PgRwError> {
    let records = list_project_records(pool, actor_user_id)?;
    Ok(project_collaboration_summaries(&records, unix_timestamp_ms()))
}

pub fn get_personal_inbox(pool: &PgRwPool, actor_user_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_user_id)?;
    let records = list_project_records(pool, &actor)?;
    Ok(derive_actor_personal_inbox(&records, &actor, unix_timestamp_ms()))
}

/// 외부 검수 토큰 검증 전용 내부 원본 애그리게이트 조회(`external_review_projection`을 거쳐 반환).
pub(super) fn get_public_project(pool: &PgRwPool, project_id: &str) -> Result<Value, PgRwError> {
    let pid = require_identity(project_id, INVALID_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(sql::SELECT_PROJECT_CLIENT_SQL, &[&pid])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.to_string()))?;
            let proj = parse_project_row(&row)?;
            assert_aggregate_row(&proj)?;
            Ok(proj.aggregate)
        })
    })
}

pub fn find_work_cover_image_url(
    pool: &PgRwPool,
    actor_user_id: &str,
    work_id: &str,
) -> Result<Option<String>, PgRwError> {
    let actor = require_actor(actor_user_id)?;
    let wid = require_identity(work_id, INVALID_INPUT_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_user_client(&client, &actor).await?;
            let row = client
                .query_opt(sql::SELECT_WORK_COVER_CLIENT_SQL, &[&wid])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()))?;
            let owner_user_id: String = row.try_get(0).map_err(decode_err)?;
            if owner_user_id != actor { return Err(PgRwError::Forbidden(CREATE_FORBIDDEN_MSG.to_string())); }
            let cover: Option<String> = row.try_get(1).map_err(decode_err)?;
            Ok(cover.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
        })
    })
}

// ── 트랜잭션 쓰기 API (`with_rw_tx`) ─────────────────────────────────────────

pub fn create_project(
    pool: &PgRwPool,
    input: CreateProjectInput,
) -> Result<ProductionMutationResponse, PgRwError> {
    let actor = require_actor(&input.actor_user_id)?;
    let mutation_id = require_receipt_uuid(&input.mutation_id, INVALID_INPUT_MSG)?;
    if !is_valid_fnv1a64_digest(&input.request_digest) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let project_id = require_identity(str_f(&input.aggregate, "projectId"), INVALID_INPUT_MSG)?;
    let work_id = require_identity(str_f(&input.aggregate, "workId"), INVALID_INPUT_MSG)?;
    let model_version = i32::try_from(i64_f(&input.aggregate, "modelVersion").unwrap_or(2))
        .ok()
        .filter(|&v| matches!(v, 1 | 2))
        .ok_or_else(|| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
    let revision = i32::try_from(i64_f(&input.aggregate, "revision").unwrap_or(0))
        .ok()
        .filter(|&r| r >= 1)
        .ok_or_else(|| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
    let event = input
        .aggregate
        .get("auditEvents")
        .and_then(Value::as_array)
        .and_then(|arr| arr.last())
        .filter(|ev| i64_f(ev, "aggregateRevision") == Some(i64::from(revision)))
        .cloned()
        .ok_or_else(|| PgRwError::BadRequest("생성 감사 이벤트가 필요해요.".to_string()))?;
    let org_id = opt_str(&input.aggregate, "organizationId")
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let title = str_f(&input.aggregate, "title").to_string();
    let collaboration_model = str_f(&input.aggregate, "collaborationModel").to_string();
    let created_at = str_f(&input.aggregate, "createdAt").to_string();
    let updated_at = str_f(&input.aggregate, "updatedAt").to_string();
    let digest = input.request_digest;
    let aggregate = input.aggregate;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            require_active_user_tx(tx, &actor).await?;
            let work_row = tx
                .query_opt(sql::LOCK_WORK_FOR_UPDATE_SQL, &[&work_id])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()))?;
            let owner_user_id: String = work_row.try_get(0).map_err(decode_err)?;
            if owner_user_id != actor {
                return Err(PgRwError::Forbidden(CREATE_FORBIDDEN_MSG.to_string()));
            }
            if let Some(rcpt) = tx
                .query_opt(sql::SELECT_PROJECT_RECEIPT_SQL, &[&project_id, &actor, &mutation_id])
                .await
                .map_err(map_prod_pg_error)?
            {
                let saved_digest: String = rcpt.try_get(0).map_err(decode_err)?;
                let saved_response: Value = rcpt.try_get(1).map_err(decode_err)?;
                if saved_digest != digest {
                    return Err(conflict_err(None, MUTATION_CONFLICT_MSG, None));
                }
                return ProductionMutationResponse::from_json(saved_response);
            }
            if tx
                .query_opt(sql::SELECT_PROJECT_FOR_UPDATE_SQL, &[&project_id])
                .await
                .map_err(map_prod_pg_error)?
                .is_some()
            {
                return Err(conflict_err(Some("project_exists"), PROJECT_EXISTS_MSG, None));
            }
            if tx
                .query_opt(sql::SELECT_PROJECT_ID_BY_WORK_FOR_UPDATE_SQL, &[&work_id])
                .await
                .map_err(map_prod_pg_error)?
                .is_some()
            {
                return Err(conflict_err(Some("work_already_linked"), WORK_ALREADY_LINKED_MSG, None));
            }
            tx.execute(
                sql::INSERT_PROJECT_SQL,
                &[
                    &project_id, &work_id, &org_id, &title, &collaboration_model, &model_version,
                    &revision, &aggregate, &actor, &created_at, &updated_at,
                ],
            )
            .await
            .map_err(map_prod_pg_error)?;
            insert_event_tx(tx, &event, Some(&actor)).await?;
            let safe_agg = redact_project_aggregate(&aggregate);
            let response_json = json!({ "aggregate": &safe_agg });
            insert_receipt_tx(
                tx, &project_id, &actor, &mutation_id, &digest, revision, &response_json,
            )
            .await?;
            Ok(ProductionMutationResponse { aggregate: safe_agg, derived: None })
        })
    })
}

/// 낙관적 리비전·멱등성 영수증·작품→협업자→프로젝트 잠금 순서를 보장하는 쓰기 트랜잭션 래퍼.
pub fn mutate_project<G, F>(
    pool: &PgRwPool,
    input: MutateProjectInput,
    batch_cas_ok: G,
    mutate_fn: F,
) -> Result<ProductionMutationResponse, PgRwError>
where
    G: FnOnce(&Value) -> bool + 'static,
    F: FnOnce(&Value, &ProductionProjectAccess) -> Result<ProductionMutationResponse, PgRwError>
        + 'static,
{
    let actor = require_actor(&input.actor_user_id)?;
    let project_id = require_identity(&input.project_id, INVALID_INPUT_MSG)?;
    let mutation_id = require_receipt_uuid(&input.mutation_id, INVALID_INPUT_MSG)?;
    if !is_valid_fnv1a64_digest(&input.request_digest)
        || !(0..=MAX_PROJECT_REVISION).contains(&input.expected_revision)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let digest = input.request_digest;
    let required_capability = input.required_capability;
    let expected_revision = input.expected_revision;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            set_lock_timeout_tx(tx).await?;
            let hint_row = tx
                .query_opt(sql::SELECT_PROJECT_CLIENT_SQL, &[&project_id])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.to_string()))?;
            let hint_work_id: String = hint_row.try_get(1).map_err(decode_err)?;
            require_active_user_tx(tx, &actor).await?;
            tx.query_opt(sql::LOCK_WORK_FOR_SHARE_SQL, &[&hint_work_id])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()))?;
            tx.query_opt(sql::LOCK_WORK_COLLABORATOR_FOR_SHARE_SQL, &[&hint_work_id, &actor])
                .await
                .map_err(map_prod_pg_error)?;
            let row = tx
                .query_opt(sql::SELECT_PROJECT_FOR_UPDATE_SQL, &[&project_id])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.to_string()))?;
            let proj = parse_project_row(&row)?;
            if proj.work_id != hint_work_id {
                return Err(conflict_err(
                    Some("production_revision_conflict"),
                    REVISION_CONFLICT_MSG,
                    Some(json!({ "currentRevision": proj.revision })),
                ));
            }
            assert_aggregate_row(&proj)?;
            let access_row = tx
                .query_opt(sql::SELECT_WORK_ACCESS_CLIENT_SQL, &[&proj.work_id, &actor])
                .await
                .map_err(map_prod_pg_error)?
                .ok_or_else(|| PgRwError::Forbidden(EDIT_FORBIDDEN_MSG.to_string()))?;
            let access = parse_access_row(&access_row, &actor)?;
            if !access.view
                || (required_capability == "comment" && !access.comment)
                || (required_capability == "edit" && !access.edit)
            {
                return Err(PgRwError::Forbidden(EDIT_FORBIDDEN_MSG.to_string()));
            }
            if required_capability == "manage" && !access.manage {
                return Err(PgRwError::Forbidden(MANAGE_FORBIDDEN_MSG.to_string()));
            }
            if let Some(rcpt) = tx
                .query_opt(sql::SELECT_PROJECT_RECEIPT_SQL, &[&project_id, &actor, &mutation_id])
                .await
                .map_err(map_prod_pg_error)?
            {
                let saved_digest: String = rcpt.try_get(0).map_err(decode_err)?;
                let saved_response: Value = rcpt.try_get(1).map_err(decode_err)?;
                if saved_digest != digest {
                    return Err(conflict_err(None, MUTATION_CONFLICT_MSG, None));
                }
                return ProductionMutationResponse::from_json(saved_response);
            }
            let current_rev = i64::from(proj.revision);
            if current_rev != expected_revision
                && (expected_revision > current_rev || !batch_cas_ok(&proj.aggregate))
            {
                return Err(conflict_err(
                    Some("production_revision_conflict"),
                    REVISION_CONFLICT_MSG,
                    Some(json!({ "currentRevision": proj.revision })),
                ));
            }
            let response = mutate_fn(&proj.aggregate, &access)?;
            let next_model = i32::try_from(i64_f(&response.aggregate, "modelVersion").unwrap_or(0))
                .unwrap_or(0);
            let next_rev = i32::try_from(i64_f(&response.aggregate, "revision").unwrap_or(0))
                .unwrap_or(0);
            if str_f(&response.aggregate, "projectId") != proj.id
                || str_f(&response.aggregate, "workId") != proj.work_id
                || next_model != 2
                || next_rev != proj.revision.saturating_add(1)
            {
                return Err(PgRwError::Unavailable(INCONSISTENT_AGGREGATE_MSG.to_string()));
            }
            let event = response
                .aggregate
                .get("auditEvents")
                .and_then(Value::as_array)
                .and_then(|arr| arr.last())
                .filter(|ev| i64_f(ev, "aggregateRevision") == Some(i64::from(next_rev)))
                .ok_or_else(|| PgRwError::Unavailable(INCONSISTENT_AGGREGATE_MSG.to_string()))?;
            let title = str_f(&response.aggregate, "title").to_string();
            let org_id = opt_str(&response.aggregate, "organizationId")
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned);
            let collaboration_model = str_f(&response.aggregate, "collaborationModel").to_string();
            let updated_at = str_f(&response.aggregate, "updatedAt").to_string();
            let updated = tx
                .query_opt(
                    sql::UPDATE_PROJECT_OPTIMISTIC_SQL,
                    &[
                        &proj.id, &proj.revision, &title, &org_id, &collaboration_model,
                        &next_model, &next_rev, &response.aggregate, &updated_at,
                    ],
                )
                .await
                .map_err(map_prod_pg_error)?;
            let updated_rev: Option<i32> = match updated {
                Some(r) => Some(r.try_get(0).map_err(decode_err)?),
                None => None,
            };
            if updated_rev != Some(next_rev) {
                return Err(conflict_err(
                    Some("production_revision_conflict"),
                    REVISION_CONFLICT_MSG,
                    Some(json!({ "currentRevision": proj.revision })),
                ));
            }
            insert_event_tx(tx, event, Some(&actor)).await?;
            let safe_response = ProductionMutationResponse { aggregate: redact_project_aggregate(&response.aggregate), derived: response.derived };
            let response_json = safe_response.to_json();
            insert_receipt_tx(tx, &project_id, &actor, &mutation_id, &digest, next_rev, &response_json).await?;
            Ok(safe_response)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::{
        assert_lock_free_read_sql, assert_no_naive_timestamp_cast, assert_no_runtime_ddl,
        assert_no_token_hash_projection,
    };
    use super::*;
    use crate::crypto::{parse_iso8601_ms, sha256_hex};

    fn sample_aggregate() -> Value {
        let token = "A".repeat(43);
        let digest = format!("sha256:{}", sha256_hex(token.as_bytes()));
        json!({
            "modelVersion": 2,
            "projectId": "proj-1",
            "workId": "work-1",
            "title": "테스트 작품",
            "revision": 1,
            "parties": [{ "id": "p-1", "accountUserId": "u-1" }],
            "assignments": [{ "id": "a-1", "partyId": "p-1", "status": "active" }],
            "tasks": [{
                "id": "t-1", "title": "콘티 작업", "processKey": "storyboard",
                "status": "in-progress", "assignmentIds": ["a-1"],
                "reviewerAssignmentIds": [], "dependencyTaskIds": [],
                "dueAt": "2026-12-27T12:00:00.000Z"
            }],
            "deliverables": [{ "id": "d-1", "type": "cut", "expectedFormat": "png", "completionCriteria": "ok" }],
            "submissions": [{ "id": "s-1", "deliverableId": "d-1", "status": "in-review", "submittedAt": "2026-12-27T01:00:00.000Z", "revisionRef": {}, "evidenceRefs": ["r2://ev-1"] }],
            "externalReviewAccesses": [{
                "id": "rev-1", "label": "외부 검수", "status": "active",
                "watermark": "CONFIDENTIAL", "permissions": ["view", "comment", "approve"],
                "submissionIds": ["s-1"], "expiresAt": "2099-01-01T00:00:00.000Z",
                "tokenDigest": digest, "responses": []
            }],
            "auditEvents": [{ "id": "ev-1", "aggregateRevision": 1 }]
        })
    }

    #[test]
    fn access_aggregate_inbox_and_external_review_hold() {
        let owner = access_projection("u-1", "u-1", None, None);
        assert!(owner.owner && owner.manage && owner.edit && owner.comment && owner.view);
        assert!(!access_projection("u-2", "u-1", Some("editor"), Some("pending")).view);
        let editor = access_projection("u-2", "u-1", Some("editor"), Some("active"));
        assert!(editor.view && editor.edit && !editor.manage);

        let agg = sample_aggregate();
        let row = ProductionProjectRow {
            id: "proj-1".into(), work_id: "work-1".into(), model_version: 2, revision: 1,
            aggregate: agg.clone(),
        };
        assert!(assert_aggregate_row(&row).is_ok());
        assert!(assert_aggregate_row(&ProductionProjectRow { model_version: 3, ..row }).is_err());

        let now_ms = parse_iso8601_ms("2026-12-27T10:00:00.000Z").unwrap() as u64;
        let inbox = derive_actor_personal_inbox(
            &[ProductionProjectRecord { aggregate: agg.clone(), access: owner }],
            "u-1", now_ms,
        );
        assert_eq!(inbox["counts"]["dueToday"], json!(1));
        assert_eq!(inbox["counts"]["inProgress"], json!(1));

        let token = "A".repeat(43);
        assert!(extract_external_review_token(&["Bearer bad"], Some(&token)).is_err());
        let input = PublicReviewSubmitInput {
            project_id: "proj-1".into(), review_id: "rev-1".into(),
            response_id: "550e8400-e29b-41d4-a716-446655440000".into(),
            token, reviewer_name: "편집자".into(), decision: "comment".into(),
            note: "1컷 구도 확인".into(),
        };
        let (resp1, derived1) = apply_external_review_response(&agg, &input, now_ms).unwrap();
        assert_eq!(resp1.aggregate["revision"], json!(2));
        assert!(!derived1.to_string().contains("tokenDigest"));
        assert_eq!(derived1["submissions"][0]["protectedEvidenceCount"], json!(1));
        let (resp2, _) = apply_external_review_response(&resp1.aggregate, &input, now_ms).unwrap();
        assert_eq!(resp2.aggregate["revision"], json!(2));
        assert!(matches!(
            apply_external_review_response(&resp1.aggregate, &PublicReviewSubmitInput { note: "변경".into(), ..input }, now_ms),
            Err(PgRwError::Conflict { .. })
        ));
    }

    #[test]
    fn project_sql_constants_are_clean_and_reads_are_lock_free() {
        for ro in [
            sql::SELECT_PROJECT_CLIENT_SQL,
            sql::SELECT_PROJECT_BY_WORK_CLIENT_SQL,
            sql::LIST_PROJECTS_CLIENT_SQL,
            sql::SELECT_WORK_ACCESS_CLIENT_SQL,
            sql::SELECT_WORK_COVER_CLIENT_SQL,
        ] {
            assert_no_runtime_ddl(ro);
            assert_lock_free_read_sql(ro);
            assert_no_naive_timestamp_cast(ro);
            assert_no_token_hash_projection(ro);
        }
        for rw in [
            sql::SELECT_PROJECT_FOR_UPDATE_SQL,
            sql::SELECT_PROJECT_ID_BY_WORK_FOR_UPDATE_SQL,
            sql::LOCK_WORK_FOR_UPDATE_SQL,
            sql::LOCK_WORK_FOR_SHARE_SQL,
            sql::LOCK_WORK_COLLABORATOR_FOR_SHARE_SQL,
            sql::SELECT_PROJECT_RECEIPT_SQL,
            sql::INSERT_PROJECT_SQL,
            sql::UPDATE_PROJECT_OPTIMISTIC_SQL,
            sql::INSERT_PROJECT_EVENT_SQL,
            sql::INSERT_PROJECT_RECEIPT_SQL,
        ] {
            assert_no_runtime_ddl(rw);
            assert_no_naive_timestamp_cast(rw);
            assert_no_token_hash_projection(rw);
        }
    }
}
