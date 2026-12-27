#![forbid(unsafe_code)]
//! 시나리오 노드 프로젝트·외부 제출 영수증 저장소 (`0156`).
//!
//! - `public.studio_scenario_project`: PK `(user_id, project_id)`, `revision bigint >= 1`, `graph jsonb`.
//! - `public.studio_scenario_dispatch`: UNIQUE `(user_id, key_hash)`, FK `(user_id, project_id)`,
//!   `state IN ('submitting', 'accepted', 'unknown')`.
//! - advisory lock: `'scenario-project:' || userId`, `'scenario-dispatch:' || userId`.
//! - 모든 트랜잭션은 외부 ComfyUI/런타임 HTTP 호출 전 커밋됨.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_postgres::Row;

use crate::crypto::sha256_hex;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::{
    conflict_err, decode_err, is_lower_hex_sha256, map_ai_pg_error, require_json_object,
    require_non_empty_id, require_user_id,
};

pub const SCENARIO_PROJECT_LOCK_PREFIX: &str = "scenario-project:";
pub const SCENARIO_DISPATCH_LOCK_PREFIX: &str = "scenario-dispatch:";
pub const ALLOWED_DISPATCH_STATES: [&str; 3] = ["submitting", "accepted", "unknown"];
pub const MAX_PROJECTS_PER_USER: i64 = 100;
pub const MAX_DISPATCHES_PER_HOUR: i64 = 10;
pub const MAX_GRAPH_BYTES: usize = 2 * 1024 * 1024;
pub const LIST_LIMIT_MAX: i64 = 100;

const ADVISORY_LOCK_USER_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtext($1::text))"#;

const CHECK_READY_SQL: &str = r#"SELECT
  to_regclass('public.studio_scenario_project')::text,
  to_regclass('public.studio_scenario_dispatch')::text"#;

const GET_PROJECT_SQL: &str = r#"SELECT project_id::text, graph, revision::bigint, graph_hash::text,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.studio_scenario_project
WHERE user_id = $1::text AND project_id = $2::text
LIMIT 1"#;

const LIST_PROJECTS_SQL: &str = r#"SELECT project_id::text, COALESCE(graph->>'title', '')::text,
  revision::bigint, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.studio_scenario_project
WHERE user_id = $1::text
ORDER BY updated_at DESC, project_id ASC
LIMIT $2::bigint"#;

const LOCK_PROJECT_SQL: &str = r#"SELECT project_id::text, graph, revision::bigint, graph_hash::text,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.studio_scenario_project
WHERE user_id = $1::text AND project_id = $2::text
FOR UPDATE"#;

const LOCK_PROJECT_REVISION_SHARE_SQL: &str = r#"SELECT revision::bigint
FROM public.studio_scenario_project
WHERE user_id = $1::text AND project_id = $2::text
FOR SHARE"#;

const COUNT_PROJECTS_SQL: &str = r#"SELECT count(*)::bigint
FROM public.studio_scenario_project
WHERE user_id = $1::text"#;

const INSERT_PROJECT_SQL: &str = r#"INSERT INTO public.studio_scenario_project (
  user_id, project_id, revision, graph, graph_hash
)
VALUES ($1::text, $2::text, 1, $3::jsonb, $4::text)
RETURNING project_id::text, graph, revision::bigint, graph_hash::text,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const UPDATE_PROJECT_SQL: &str = r#"UPDATE public.studio_scenario_project
SET graph = $3::jsonb, graph_hash = $4::text, revision = revision + 1, updated_at = clock_timestamp()
WHERE user_id = $1::text AND project_id = $2::text
RETURNING project_id::text, graph, revision::bigint, graph_hash::text,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const LOCK_DISPATCH_BY_KEY_SQL: &str = r#"SELECT id::text, request_hash::text,
  CASE WHEN state = 'submitting' AND created_at < clock_timestamp() - interval '60 seconds'
    THEN 'unknown' ELSE state END::text AS state,
  prompt_id::text, origin::text
FROM public.studio_scenario_dispatch
WHERE user_id = $1::text AND key_hash = $2::text
FOR UPDATE"#;

const COUNT_DISPATCH_BUDGET_SQL: &str = r#"SELECT
  count(*) FILTER (WHERE state = 'submitting' AND created_at > clock_timestamp() - interval '60 seconds')::bigint AS active,
  count(*)::bigint AS recent
FROM public.studio_scenario_dispatch
WHERE user_id = $1::text AND created_at > clock_timestamp() - interval '1 hour'"#;

const INSERT_DISPATCH_SQL: &str = r#"INSERT INTO public.studio_scenario_dispatch (
  id, user_id, project_id, project_revision, key_hash, request_hash, state
)
VALUES ($1::text, $2::text, $3::text, $4::bigint, $5::text, $6::text, 'submitting')
RETURNING id::text, request_hash::text, state::text, prompt_id::text, origin::text"#;

const COMPLETE_DISPATCH_SQL: &str = r#"UPDATE public.studio_scenario_dispatch
SET state = $3::text, prompt_id = $4::text, origin = $5::text, updated_at = clock_timestamp()
WHERE user_id = $1::text AND id = $2::text AND state = 'submitting'
RETURNING id::text, request_hash::text, state::text, prompt_id::text, origin::text"#;

const GET_DISPATCH_SQL: &str = r#"SELECT id::text, request_hash::text,
  CASE WHEN state = 'submitting' AND created_at < clock_timestamp() - interval '60 seconds'
    THEN 'unknown' ELSE state END::text AS state,
  prompt_id::text, origin::text
FROM public.studio_scenario_dispatch
WHERE user_id = $1::text AND id = $2::text
LIMIT 1"#;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioProjectRecord {
    pub project_id: String,
    pub graph: Value,
    pub revision: i64,
    pub graph_hash: String,
    pub updated_at_iso: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioProjectSummary {
    pub project_id: String,
    pub title: String,
    pub revision: i64,
    pub updated_at_iso: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioDispatchRecord {
    pub request_id: String,
    pub state: String,
    pub prompt_id: Option<String>,
    pub origin: Option<String>,
    pub replayed: bool,
    pub receipt_stored: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SaveScenarioProjectInput {
    pub user_id: String,
    pub project_id: String,
    pub graph: Value,
    pub expected_revision: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClaimScenarioDispatchInput {
    pub user_id: String,
    pub project_id: String,
    pub revision: i64,
    pub key_hash: String,
    pub request_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompleteScenarioDispatchInput {
    pub user_id: String,
    pub dispatch_id: String,
    pub prompt_id: Option<String>,
    pub origin: Option<String>,
}

fn require_sha256_hex(raw: &str, label: &str) -> Result<String, PgRwError> {
    if !is_lower_hex_sha256(raw) {
        return Err(PgRwError::BadRequest(format!(
            "{label} 값은 소문자 SHA-256 64자리 hex여야 해요."
        )));
    }
    Ok(raw.to_string())
}

fn decode_project(row: &Row) -> Result<ScenarioProjectRecord, PgRwError> {
    Ok(ScenarioProjectRecord {
        project_id: row.try_get(0).map_err(decode_err)?,
        graph: row.try_get(1).map_err(decode_err)?,
        revision: row.try_get(2).map_err(decode_err)?,
        graph_hash: row.try_get(3).map_err(decode_err)?,
        updated_at_iso: row.try_get(4).map_err(decode_err)?,
    })
}

fn decode_summary(row: &Row) -> Result<ScenarioProjectSummary, PgRwError> {
    Ok(ScenarioProjectSummary {
        project_id: row.try_get(0).map_err(decode_err)?,
        title: row.try_get(1).map_err(decode_err)?,
        revision: row.try_get(2).map_err(decode_err)?,
        updated_at_iso: row.try_get(3).map_err(decode_err)?,
    })
}

fn decode_dispatch(row: &Row, replayed: bool) -> Result<ScenarioDispatchRecord, PgRwError> {
    Ok(ScenarioDispatchRecord {
        request_id: row.try_get(0).map_err(decode_err)?,
        state: row.try_get(2).map_err(decode_err)?,
        prompt_id: row.try_get(3).map_err(decode_err)?,
        origin: row.try_get(4).map_err(decode_err)?,
        replayed,
        receipt_stored: true,
    })
}

pub fn check_ready(pool: &PgRwPool) -> Result<bool, PgRwError> {
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client
                .query_opt(CHECK_READY_SQL, &[])
                .await
                .map_err(map_ai_pg_error)?;
            let Some(row) = row else {
                return Ok(false);
            };
            let proj: Option<String> = row.try_get(0).map_err(decode_err)?;
            let disp: Option<String> = row.try_get(1).map_err(decode_err)?;
            Ok(proj.is_some() && disp.is_some())
        })
    })
}

pub fn get_project(
    pool: &PgRwPool,
    user_id: &str,
    project_id: &str,
) -> Result<Option<ScenarioProjectRecord>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let pid = require_non_empty_id(project_id, "projectId")?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(GET_PROJECT_SQL, &[&uid, &pid])
                .await
                .map_err(map_ai_pg_error)?;
            row.as_ref().map(decode_project).transpose()
        })
    })
}

pub fn list_projects(
    pool: &PgRwPool,
    user_id: &str,
    limit: i64,
) -> Result<Vec<ScenarioProjectSummary>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let clamped = limit.clamp(1, LIST_LIMIT_MAX);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(LIST_PROJECTS_SQL, &[&uid, &clamped])
                .await
                .map_err(map_ai_pg_error)?;
            rows.iter().map(decode_summary).collect()
        })
    })
}

pub fn save_project(
    pool: &PgRwPool,
    input: SaveScenarioProjectInput,
) -> Result<ScenarioProjectRecord, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let pid = require_non_empty_id(&input.project_id, "projectId")?;
    if input.expected_revision < 0 {
        return Err(PgRwError::BadRequest(
            "expectedRevision 값은 0 이상이어야 해요.".into(),
        ));
    }
    let graph = require_json_object(&input.graph, MAX_GRAPH_BYTES, "graph")?;
    let serialized = serde_json::to_string(&graph)
        .map_err(|_| PgRwError::BadRequest("시나리오 그래프 직렬화에 실패했어요.".into()))?;
    let hash = sha256_hex(serialized.as_bytes());
    let lock_key = format!("{SCENARIO_PROJECT_LOCK_PREFIX}{uid}");
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_USER_SQL, &[&lock_key])
                .await
                .map_err(map_ai_pg_error)?;
            if let Some(cur_row) = tx
                .query_opt(LOCK_PROJECT_SQL, &[&uid, &pid])
                .await
                .map_err(map_ai_pg_error)?
            {
                let cur = decode_project(&cur_row)?;
                if cur.revision == input.expected_revision.saturating_add(1)
                    && cur.graph_hash == hash
                {
                    return Ok(cur);
                }
                if cur.revision != input.expected_revision {
                    return Err(conflict_err(
                        Some("revision-conflict"),
                        "시나리오 프로젝트 버전이 충돌했어요. 최신본을 다시 불러와 주세요.",
                    ));
                }
                let saved = tx
                    .query_opt(UPDATE_PROJECT_SQL, &[&uid, &pid, &graph, &hash])
                    .await
                    .map_err(map_ai_pg_error)?
                    .ok_or_else(|| PgRwError::Unavailable("scenario-save-unavailable".into()))?;
                return decode_project(&saved);
            }
            if input.expected_revision != 0 {
                return Err(conflict_err(
                    Some("project-missing"),
                    "수정할 시나리오 프로젝트를 찾을 수 없어요.",
                ));
            }
            let count_row = tx
                .query_opt(COUNT_PROJECTS_SQL, &[&uid])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("scenario-count-unavailable".into()))?;
            let count: i64 = count_row.try_get(0).map_err(decode_err)?;
            if count >= MAX_PROJECTS_PER_USER {
                return Err(conflict_err(
                    Some("project-limit"),
                    "계정당 저장할 수 있는 시나리오 프로젝트 상한에 도달했어요.",
                ));
            }
            let saved = tx
                .query_opt(INSERT_PROJECT_SQL, &[&uid, &pid, &graph, &hash])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("scenario-save-unavailable".into()))?;
            decode_project(&saved)
        })
    })
}

pub fn claim_dispatch(
    pool: &PgRwPool,
    input: ClaimScenarioDispatchInput,
) -> Result<ScenarioDispatchRecord, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let pid = require_non_empty_id(&input.project_id, "projectId")?;
    if input.revision < 1 {
        return Err(PgRwError::BadRequest("revision 값은 1 이상이어야 해요.".into()));
    }
    let key_hash = require_sha256_hex(&input.key_hash, "keyHash")?;
    let req_hash = require_sha256_hex(&input.request_hash, "requestHash")?;
    let lock_key = format!("{SCENARIO_DISPATCH_LOCK_PREFIX}{uid}");
    let dispatch_id = format!("sn_{}", sha256_hex(format!("{uid}:{key_hash}").as_bytes()));
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(ADVISORY_LOCK_USER_SQL, &[&lock_key])
                .await
                .map_err(map_ai_pg_error)?;
            if let Some(prev) = tx
                .query_opt(LOCK_DISPATCH_BY_KEY_SQL, &[&uid, &key_hash])
                .await
                .map_err(map_ai_pg_error)?
            {
                let old_req_hash: String = prev.try_get(1).map_err(decode_err)?;
                if old_req_hash != req_hash {
                    return Err(conflict_err(
                        Some("key-reused"),
                        "같은 제출 키가 다른 요청 본문에 이미 사용됐어요.",
                    ));
                }
                return decode_dispatch(&prev, true);
            }
            let Some(proj_row) = tx
                .query_opt(LOCK_PROJECT_REVISION_SHARE_SQL, &[&uid, &pid])
                .await
                .map_err(map_ai_pg_error)?
            else {
                return Err(conflict_err(
                    Some("project-missing"),
                    "시나리오 프로젝트를 찾을 수 없어요.",
                ));
            };
            let current_rev: i64 = proj_row.try_get(0).map_err(decode_err)?;
            if current_rev != input.revision {
                return Err(conflict_err(
                    Some("revision-conflict"),
                    "제출 시점의 프로젝트 버전이 최신과 달라요.",
                ));
            }
            let budget_row = tx
                .query_opt(COUNT_DISPATCH_BUDGET_SQL, &[&uid])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("scenario-budget-unavailable".into()))?;
            let active: i64 = budget_row.try_get(0).map_err(decode_err)?;
            let recent: i64 = budget_row.try_get(1).map_err(decode_err)?;
            if active > 0 {
                return Err(conflict_err(
                    Some("dispatch-busy"),
                    "진행 중인 시나리오 실행 요청이 있어요.",
                ));
            }
            if recent >= MAX_DISPATCHES_PER_HOUR {
                return Err(conflict_err(
                    Some("dispatch-limit"),
                    "시간당 시나리오 실행 요청 한도에 도달했어요.",
                ));
            }
            let inserted = tx
                .query_opt(
                    INSERT_DISPATCH_SQL,
                    &[&dispatch_id, &uid, &pid, &input.revision, &key_hash, &req_hash],
                )
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("scenario-dispatch-unavailable".into()))?;
            decode_dispatch(&inserted, false)
        })
    })
}

pub fn complete_dispatch(
    pool: &PgRwPool,
    input: CompleteScenarioDispatchInput,
) -> Result<ScenarioDispatchRecord, PgRwError> {
    let uid = require_user_id(&input.user_id)?;
    let id = require_non_empty_id(&input.dispatch_id, "dispatchId")?;
    let next_state = if input.prompt_id.is_some() && input.origin.is_some() {
        "accepted"
    } else {
        "unknown"
    };
    let (prompt_id, origin) = if next_state == "accepted" {
        (input.prompt_id, input.origin)
    } else {
        (None, None)
    };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            if let Some(row) = tx
                .query_opt(
                    COMPLETE_DISPATCH_SQL,
                    &[&uid, &id, &next_state, &prompt_id, &origin],
                )
                .await
                .map_err(map_ai_pg_error)?
            {
                return decode_dispatch(&row, false);
            }
            let existing = tx
                .query_opt(GET_DISPATCH_SQL, &[&uid, &id])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("시나리오 실행 영수증을 찾을 수 없어요.".into()))?;
            decode_dispatch(&existing, true)
        })
    })
}

pub fn get_dispatch(
    pool: &PgRwPool,
    user_id: &str,
    dispatch_id: &str,
) -> Result<Option<ScenarioDispatchRecord>, PgRwError> {
    let uid = require_user_id(user_id)?;
    let id = require_non_empty_id(dispatch_id, "dispatchId")?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(GET_DISPATCH_SQL, &[&uid, &id])
                .await
                .map_err(map_ai_pg_error)?;
            row.as_ref().map(|r| decode_dispatch(r, true)).transpose()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_ai::{
        assert_lock_free_read_sql, assert_no_runtime_ddl, assert_sequential_placeholders,
    };

    #[test]
    fn validates_scenario_sql_locks_and_dispatch_states() {
        for (sql, params) in [
            (CHECK_READY_SQL, 0),
            (GET_PROJECT_SQL, 2),
            (LIST_PROJECTS_SQL, 2),
            (GET_DISPATCH_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_sequential_placeholders(sql, params);
        }
        for (sql, params) in [
            (ADVISORY_LOCK_USER_SQL, 1),
            (LOCK_PROJECT_SQL, 2),
            (LOCK_PROJECT_REVISION_SHARE_SQL, 2),
            (COUNT_PROJECTS_SQL, 1),
            (INSERT_PROJECT_SQL, 4),
            (UPDATE_PROJECT_SQL, 4),
            (LOCK_DISPATCH_BY_KEY_SQL, 2),
            (COUNT_DISPATCH_BUDGET_SQL, 1),
            (INSERT_DISPATCH_SQL, 6),
            (COMPLETE_DISPATCH_SQL, 5),
        ] {
            assert_no_runtime_ddl(sql);
            assert_sequential_placeholders(sql, params);
        }
        assert_eq!(SCENARIO_PROJECT_LOCK_PREFIX, "scenario-project:");
        assert_eq!(SCENARIO_DISPATCH_LOCK_PREFIX, "scenario-dispatch:");
        assert_eq!(ALLOWED_DISPATCH_STATES, ["submitting", "accepted", "unknown"]);
        assert!(require_sha256_hex(&"c".repeat(64), "keyHash").is_ok());
        assert!(require_sha256_hex("not-a-hash", "requestHash").is_err());
    }
}
