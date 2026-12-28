#![forbid(unsafe_code)]
//! 단계 합의 게이트(`0110`, 2개 라우트) 및 프레즌스 읽기 전용 멤버십 확인 PG17 직접 저장소.
//!
//! - 정본 스키마: `0110_stage_consensus_gate.sql`, `0053_production_collaboration_core.sql`.
//! - 자동 DDL 금지. 조회 경로(`list_stage_gates`, `check_presence_project_access`)는
//!   잠금 없는 순수 `SELECT`만 실행한다(`with_query_client`).
//! - 쓰기 경로(`run_stage_gate_command`)는 `SELECT pg_advisory_xact_lock(173205, 1110)`으로 직렬화하고
//!   영수증(`production_stage_gate_receipt`)과 감사 로그(`production_stage_gate_audit`)를 원자적으로 기록한다.

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};
use tokio_postgres::types::ToSql;

use crate::crypto::{constant_time_eq, format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const STAGE_GATE_ADVISORY_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(173205, 1110)";
pub const STAGE_IDS: [&str; 3] = ["plan", "storyboard", "art"];
pub const MAX_REVISION: i32 = i32::MAX - 1;
pub const MAX_ROUNDS_PER_GATE: usize = 50;
pub const MAX_DECISIONS_PER_ROUND: usize = 50;

const UNAVAILABLE_MSG: &str = "단계 합의 게이트 저장소를 일시적으로 사용할 수 없어요.";
const LOGIN_REQUIRED_MSG: &str = "유효한 로그인이 필요해요.";
const PROJECT_NOT_FOUND_MSG: &str = "접근 가능한 프로젝트가 없어요.";
const PRESENCE_PROJECT_NOT_FOUND_MSG: &str = "제작 프로젝트를 찾을 수 없어요.";
const PRESENCE_FORBIDDEN_MSG: &str = "프로젝트 접근 권한이 없어요.";
const BAD_REQ_MSG: &str = "요청 형식이 올바르지 않아요.";

const SELECT_ACTIVE_USER_RO_SQL: &str =
    r#"SELECT id::text FROM public."user" WHERE id = $1::text AND status = 'active' LIMIT 1"#;
const SELECT_ACTIVE_USER_SHARE_SQL: &str =
    r#"SELECT id::text, COALESCE(name, '구성원')::text FROM public."user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const SELECT_PROJECT_ROLE_SQL: &str = r#"SELECT CASE WHEN cw."userId" = $1::text THEN 'owner' ELSE c.role END::text
FROM public.production_project p
JOIN public.creator_work cw ON cw.id = p."workId"
LEFT JOIN public.creator_work_collaborator c ON c."workId" = cw.id AND c."userId" = $1::text AND c.status = 'active'
WHERE p.id = $2::text AND (cw."userId" = $1::text OR c."userId" IS NOT NULL)
LIMIT 1"#;
const SELECT_PRESENCE_ACCESS_SQL: &str = r#"SELECT p."workId"::text, cw."userId"::text,
  c.role::text, c.status::text, u.status::text
FROM public.production_project p
JOIN public.creator_work cw ON cw.id = p."workId"
LEFT JOIN public.creator_work_collaborator c ON c."workId" = cw.id AND c."userId" = $1::text
LEFT JOIN public."user" u ON u.id = $1::text
WHERE p.id = $2::text
LIMIT 1"#;
const SELECT_LEAD_MEMBER_NAME_SQL: &str = r#"SELECT COALESCE(u.name, '구성원')::text
FROM public."user" u
WHERE u.id = $2::text AND u.status = 'active'
  AND EXISTS (
    SELECT 1 FROM public.production_project p
    JOIN public.creator_work cw ON cw.id = p."workId"
    LEFT JOIN public.creator_work_collaborator c ON c."workId" = cw.id AND c."userId" = $2::text AND c.status = 'active'
    WHERE p.id = $1::text AND (cw."userId" = $2::text OR c."userId" IS NOT NULL)
  )
LIMIT 1"#;
const LIST_GATES_SQL: &str = r#"SELECT id::text, episode_id::text, stage_id::text,
  lead_reviewer_id::text, lead_reviewer_name::text, revision
FROM public.production_stage_gate
WHERE project_id = $1::text AND episode_id = $2::text
ORDER BY CASE stage_id WHEN 'plan' THEN 0 WHEN 'storyboard' THEN 1 ELSE 2 END"#;
const LIST_ROUNDS_BULK_SQL: &str = r#"SELECT gate_id::text, round, submitted_by_id::text, submitted_by_name::text,
  revision_ref::text,
  to_char((submitted_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_stage_gate_round
WHERE gate_id = ANY($1::text[])
ORDER BY gate_id ASC, round ASC"#;
const LIST_DECISIONS_BULK_SQL: &str = r#"SELECT gate_id::text, round, reviewer_id::text, reviewer_name::text,
  role::text, value::text, reason::text, conditions, pin_thread_ids,
  to_char((decided_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_stage_gate_decision
WHERE gate_id = ANY($1::text[])
ORDER BY gate_id ASC, round ASC, decision_index ASC"#;
const SELECT_GATE_FOR_UPDATE_SQL: &str = r#"SELECT id::text, lead_reviewer_id::text, revision
FROM public.production_stage_gate
WHERE project_id = $1::text AND episode_id = $2::text AND stage_id = $3::text
FOR UPDATE"#;
const INSERT_GATE_SQL: &str = r#"INSERT INTO public.production_stage_gate(id, project_id, episode_id, stage_id)
VALUES ($1::text, $2::text, $3::text, $4::text)"#;
const UPDATE_GATE_LEAD_SQL: &str = r#"UPDATE public.production_stage_gate
SET lead_reviewer_id = $2::text, lead_reviewer_name = $3::text
WHERE id = $1::text"#;
const BUMP_GATE_REV_SQL: &str =
    "UPDATE public.production_stage_gate SET revision = $2::integer, updated_at = now() WHERE id = $1::text";
const ROUND_STATS_SQL: &str = r#"SELECT count(*)::bigint, max(round)
FROM public.production_stage_gate_round
WHERE gate_id = $1::text"#;
const INSERT_ROUND_SQL: &str = r#"INSERT INTO public.production_stage_gate_round
  (gate_id, round, submitted_by_id, submitted_by_name, revision_ref)
VALUES ($1::text, $2::integer, $3::text, $4::text, $5::text)"#;
const ROUND_EXISTS_SQL: &str =
    "SELECT 1 FROM public.production_stage_gate_round WHERE gate_id = $1::text AND round = $2::integer LIMIT 1";
const COUNT_DECISIONS_SQL: &str =
    "SELECT count(*)::bigint FROM public.production_stage_gate_decision WHERE gate_id = $1::text AND round = $2::integer";
const INSERT_DECISION_SQL: &str = r#"INSERT INTO public.production_stage_gate_decision
  (gate_id, round, decision_index, reviewer_id, reviewer_name, role, value, reason, conditions, pin_thread_ids)
VALUES ($1::text, $2::integer, $3::integer, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::jsonb)"#;
const SELECT_RECEIPT_SQL: &str = r#"SELECT request_digest::text, response, gate_id::text
FROM public.production_stage_gate_receipt
WHERE actor_user_id = $1::text AND mutation_id = $2::text::uuid
LIMIT 1"#;
const INSERT_RECEIPT_SQL: &str = r#"INSERT INTO public.production_stage_gate_receipt
  (actor_user_id, mutation_id, gate_id, request_digest, response)
VALUES ($1::text, $2::text::uuid, $3::text, $4::text, $5::jsonb)"#;
const INSERT_AUDIT_SQL: &str = r#"INSERT INTO public.production_stage_gate_audit
  (gate_id, actor_user_id, action, target_id, revision)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::integer)"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PresenceProjectAccess {
    pub project_id: String,
    pub work_id: String,
    pub role: String,
    pub view: bool,
    pub edit: bool,
    pub manage_members: bool,
}

#[derive(Debug, Clone)]
pub enum StageGateCommandInput {
    AssignLead {
        mutation_id: String,
        expected_revision: i32,
        lead_reviewer_id: String,
    },
    SubmitRound {
        mutation_id: String,
        expected_revision: i32,
        revision_ref: Option<String>,
    },
    RecordDecision {
        mutation_id: String,
        expected_revision: i32,
        round: i32,
        value: String,
        reason: String,
        conditions: Vec<String>,
        pin_thread_ids: Vec<String>,
    },
}

fn map_pg_err(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db) = err.as_db_error() {
        return match db.code().code() {
            "22P02" | "23514" => PgRwError::BadRequest(BAD_REQ_MSG.into()),
            "23505" => PgRwError::Conflict {
                code: Some("stage_gate_conflict".into()),
                message: "같은 요청 또는 게이트 변경이 충돌했어요.".into(),
                details: None,
            },
            _ => PgRwError::Unavailable(redact_pg_error_text(UNAVAILABLE_MSG, "")),
        };
    }
    PgRwError::Unavailable(redact_pg_error_text(&err.to_string(), ""))
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MSG.into())
}

fn quota_err(resource: &str, current: i64, limit: usize) -> PgRwError {
    PgRwError::RateLimited(format!(
        "이용 한도에 도달했어요. 사용 중인 항목을 정리한 뒤 다시 시도해주세요. ({resource}: {current}/{limit})"
    ))
}

fn canonical_value(input: &Value) -> Value {
    match input {
        Value::Array(items) => Value::Array(items.iter().map(canonical_value).collect()),
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = Map::with_capacity(map.len());
            for k in keys {
                out.insert(k.clone(), canonical_value(&map[k]));
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub fn canonical_digest_hex(value: &Value) -> String {
    let serialized = serde_json::to_string(&canonical_value(value)).unwrap_or_default();
    sha256_hex(serialized.as_bytes())
}

pub fn stage_gate_record_id(episode_id: &str, stage_id: &str) -> Result<String, PgRwError> {
    let ep = episode_id.trim();
    if ep.is_empty() || ep.chars().count() > 160 || ep.contains(':') || ep.contains('\0') {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    if !STAGE_IDS.contains(&stage_id) {
        return Err(PgRwError::BadRequest("유효하지 않은 단계 ID예요.".into()));
    }
    Ok(format!("stage-gate:{ep}:{stage_id}"))
}

fn is_valid_uuid_lower(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, &c)| match i {
            8 | 13 | 18 | 23 => c == b'-',
            14 => (b'1'..=b'8').contains(&c),
            19 => matches!(c, b'8' | b'9' | b'a' | b'b'),
            _ => c.is_ascii_digit() || (b'a'..=b'f').contains(&c),
        })
}

fn trim_id(raw: &str) -> Result<String, PgRwError> {
    let t = raw.trim();
    if t.is_empty() || t.chars().count() > 160 || t.contains('\0') {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    Ok(t.to_string())
}

pub fn normalize_conditions(raw: &[String]) -> Vec<String> {
    raw.iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

pub fn validate_decision_for_storage(value: &str, reason: &str, conditions: &[String]) -> Result<(), PgRwError> {
    if matches!(value, "request-changes" | "veto") && reason.trim().is_empty() {
        return Err(PgRwError::BadRequest("reason-required: 반려하려면 이유를 적어 주세요.".into()));
    }
    if value == "approve-with-conditions" && conditions.is_empty() {
        return Err(PgRwError::BadRequest("conditions-required: 조건부 승인은 조건을 적어야 해요.".into()));
    }
    Ok(())
}

pub fn compute_stage_own_status(rounds: &[Value]) -> Option<&'static str> {
    let decisions = rounds.last()?.get("decisions")?.as_array()?;
    let latest_lead = decisions
        .iter()
        .filter(|d| d["role"].as_str() == Some("lead"))
        .max_by(|a, b| a["decidedAt"].as_str().unwrap_or("").cmp(b["decidedAt"].as_str().unwrap_or("")))?;
    match latest_lead["value"].as_str()? {
        "approve" | "approve-with-conditions" => Some("approved"),
        "request-changes" => Some("changes-requested"),
        "veto" => Some("vetoed"),
        "abstain" => Some("pending"),
        _ => None,
    }
}

fn normalize_command(
    mut cmd: StageGateCommandInput,
) -> Result<(String, i32, &'static str, Value, StageGateCommandInput), PgRwError> {
    let (mut_id, exp_rev, action, payload) = match &mut cmd {
        StageGateCommandInput::AssignLead {
            mutation_id,
            expected_revision,
            lead_reviewer_id,
        } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *lead_reviewer_id = trim_id(lead_reviewer_id)?;
            let val = json!({
                "type": "assign-lead",
                "mutationId": mutation_id,
                "expectedRevision": expected_revision,
                "leadReviewerId": lead_reviewer_id,
            });
            (mutation_id.clone(), *expected_revision, "assign-lead", val)
        }
        StageGateCommandInput::SubmitRound {
            mutation_id,
            expected_revision,
            revision_ref,
        } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            if let Some(ref mut r) = revision_ref {
                let t = r.trim().to_string();
                if t.is_empty() || t.chars().count() > 320 || t.contains('\0') {
                    return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
                }
                *r = t;
            }
            let val = json!({
                "type": "submit-round",
                "mutationId": mutation_id,
                "expectedRevision": expected_revision,
                "revisionRef": revision_ref,
            });
            (mutation_id.clone(), *expected_revision, "submit-round", val)
        }
        StageGateCommandInput::RecordDecision {
            mutation_id,
            expected_revision,
            round,
            value,
            reason,
            conditions,
            pin_thread_ids,
        } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            let valid_value = matches!(
                value.as_str(),
                "approve" | "approve-with-conditions" | "request-changes" | "veto" | "abstain"
            );
            if !(1..=MAX_ROUNDS_PER_GATE as i32).contains(round)
                || !valid_value
                || reason.chars().count() > 2_000
                || reason.contains('\0')
                || conditions.len() > 20
                || conditions.iter().any(|c| c.chars().count() > 300 || c.contains('\0'))
                || pin_thread_ids.len() > 50
            {
                return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
            }
            for p in pin_thread_ids.iter_mut() {
                *p = trim_id(p)?;
            }
            let val = json!({
                "type": "record-decision",
                "mutationId": mutation_id,
                "expectedRevision": expected_revision,
                "round": round,
                "value": value,
                "reason": reason,
                "conditions": conditions,
                "pinThreadIds": pin_thread_ids,
            });
            (mutation_id.clone(), *expected_revision, "record-decision", val)
        }
    };
    if !is_valid_uuid_lower(&mut_id) || !(0..=MAX_REVISION).contains(&exp_rev) {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    Ok((mut_id, exp_rev, action, payload, cmd))
}

/// 프레즌스 2개 라우트용 잠금 없는 읽기 전용 프로젝트 멤버십 확인.
pub fn check_presence_project_access(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
) -> Result<PresenceProjectAccess, PgRwError> {
    let actor = trim_id(actor_id)?;
    let pid = trim_id(project_id)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_PRESENCE_ACCESS_SQL, &[&actor, &pid])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::NotFound(PRESENCE_PROJECT_NOT_FOUND_MSG.into()))?;
            let work_id: String = row.try_get(0).map_err(decode_err)?;
            let owner_id: String = row.try_get(1).map_err(decode_err)?;
            let collab_role: Option<String> = row.try_get(2).map_err(decode_err)?;
            let collab_status: Option<String> = row.try_get(3).map_err(decode_err)?;
            let user_status: Option<String> = row.try_get(4).map_err(decode_err)?;
            if user_status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden(PRESENCE_FORBIDDEN_MSG.into()));
            }
            let role = if owner_id == actor {
                "owner"
            } else if collab_status.as_deref() == Some("active") {
                match collab_role.as_deref() {
                    Some("admin") => "admin",
                    Some("editor") => "editor",
                    Some("commenter") => "commenter",
                    Some("viewer") => "viewer",
                    _ => return Err(PgRwError::Forbidden(PRESENCE_FORBIDDEN_MSG.into())),
                }
            } else {
                return Err(PgRwError::Forbidden(PRESENCE_FORBIDDEN_MSG.into()));
            };
            Ok(PresenceProjectAccess {
                project_id: pid,
                work_id,
                role: role.to_string(),
                view: true,
                edit: matches!(role, "owner" | "admin" | "editor"),
                manage_members: matches!(role, "owner" | "admin"),
            })
        })
    })
}

pub fn list_stage_gates(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
    episode_id: &str,
) -> Result<Value, PgRwError> {
    let actor = trim_id(actor_id)?;
    let pid = trim_id(project_id)?;
    let eid = trim_id(episode_id)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            if client.query_opt(SELECT_ACTIVE_USER_RO_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            if client.query_opt(SELECT_PROJECT_ROLE_SQL, &[&actor, &pid]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()));
            }
            let gate_rows = client.query(LIST_GATES_SQL, &[&pid, &eid]).await.map_err(map_pg_err)?;
            let gate_ids: Vec<String> = gate_rows
                .iter()
                .map(|r| r.try_get::<_, String>(0).map_err(decode_err))
                .collect::<Result<Vec<_>, PgRwError>>()?;

            let mut decisions_by_key: BTreeMap<(String, i32), Vec<Value>> = BTreeMap::new();
            let mut rounds_by_gate: BTreeMap<String, Vec<Value>> = BTreeMap::new();
            if !gate_ids.is_empty() {
                for dr in client.query(LIST_DECISIONS_BULK_SQL, &[&gate_ids]).await.map_err(map_pg_err)? {
                    let gid: String = dr.try_get(0).map_err(decode_err)?;
                    let rnum: i32 = dr.try_get(1).map_err(decode_err)?;
                    let dec = json!({
                        "reviewerId": dr.try_get::<_, String>(2).map_err(decode_err)?,
                        "reviewerName": dr.try_get::<_, String>(3).map_err(decode_err)?,
                        "role": dr.try_get::<_, String>(4).map_err(decode_err)?,
                        "value": dr.try_get::<_, String>(5).map_err(decode_err)?,
                        "reason": dr.try_get::<_, String>(6).map_err(decode_err)?,
                        "conditions": dr.try_get::<_, Value>(7).map_err(decode_err)?,
                        "pinThreadIds": dr.try_get::<_, Value>(8).map_err(decode_err)?,
                        "decidedAt": dr.try_get::<_, String>(9).map_err(decode_err)?,
                    });
                    decisions_by_key.entry((gid, rnum)).or_default().push(dec);
                }
                for rr in client.query(LIST_ROUNDS_BULK_SQL, &[&gate_ids]).await.map_err(map_pg_err)? {
                    let gid: String = rr.try_get(0).map_err(decode_err)?;
                    let rnum: i32 = rr.try_get(1).map_err(decode_err)?;
                    let decs = decisions_by_key.remove(&(gid.clone(), rnum)).unwrap_or_default();
                    let round = json!({
                        "round": rnum,
                        "submittedById": rr.try_get::<_, String>(2).map_err(decode_err)?,
                        "submittedByName": rr.try_get::<_, String>(3).map_err(decode_err)?,
                        "revisionRef": rr.try_get::<_, Option<String>>(4).map_err(decode_err)?,
                        "submittedAt": rr.try_get::<_, String>(5).map_err(decode_err)?,
                        "decisions": decs,
                    });
                    rounds_by_gate.entry(gid).or_default().push(round);
                }
            }

            let mut by_stage: BTreeMap<String, (String, Option<String>, String, i32)> = BTreeMap::new();
            for row in gate_rows {
                let id: String = row.try_get(0).map_err(decode_err)?;
                let stage: String = row.try_get(2).map_err(decode_err)?;
                let lead_id: Option<String> = row.try_get(3).map_err(decode_err)?;
                let lead_name: String = row.try_get(4).map_err(decode_err)?;
                let rev: i32 = row.try_get(5).map_err(decode_err)?;
                by_stage.insert(stage, (id, lead_id, lead_name, rev));
            }
            let mut gates = Vec::new();
            let mut prior_approved = true;
            for stage_id in STAGE_IDS {
                if let Some((gid, lead_id, lead_name, rev)) = by_stage.remove(stage_id) {
                    let rounds = rounds_by_gate.remove(&gid).unwrap_or_default();
                    let own = compute_stage_own_status(&rounds);
                    let status = if !prior_approved && own.is_none() {
                        "locked"
                    } else {
                        own.unwrap_or("pending")
                    };
                    prior_approved = prior_approved && status == "approved";
                    gates.push(json!({
                        "id": gid,
                        "projectId": pid,
                        "episodeId": eid,
                        "stageId": stage_id,
                        "leadReviewerId": lead_id,
                        "leadReviewerName": lead_name,
                        "rounds": rounds,
                        "revision": rev,
                        "status": status,
                    }));
                } else {
                    prior_approved = false;
                }
            }
            Ok(json!({
                "projectId": pid,
                "episodeId": eid,
                "gates": gates,
                "serverTime": format_iso8601_utc(unix_timestamp_ms()),
            }))
        })
    })
}

pub fn run_stage_gate_command(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
    episode_id: &str,
    stage_id: &str,
    input: StageGateCommandInput,
) -> Result<Value, PgRwError> {
    let actor = trim_id(actor_id)?;
    let pid = trim_id(project_id)?;
    let eid = trim_id(episode_id)?;
    let gate_id = stage_gate_record_id(&eid, stage_id)?;
    let sid = stage_id.to_string();
    let (mut_id, expected_rev, action, cmd_json, cmd) = normalize_command(input)?;
    let mut digest_map = match cmd_json {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    digest_map.insert("projectId".into(), json!(pid));
    digest_map.insert("episodeId".into(), json!(eid));
    digest_map.insert("stageId".into(), json!(sid));
    let digest = canonical_digest_hex(&Value::Object(digest_map));

    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.execute(STAGE_GATE_ADVISORY_LOCK_SQL, &[]).await.map_err(map_pg_err)?;
            let user_row = tx
                .query_opt(SELECT_ACTIVE_USER_SHARE_SQL, &[&actor])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()))?;
            let actor_name: String = user_row.try_get(1).map_err(decode_err)?;
            let role: String = tx
                .query_opt(SELECT_PROJECT_ROLE_SQL, &[&actor, &pid])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()))?
                .try_get(0)
                .map_err(decode_err)?;

            if let Some(prev) = tx.query_opt(SELECT_RECEIPT_SQL, &[&actor, &mut_id]).await.map_err(map_pg_err)? {
                let stored_digest: String = prev.try_get(0).map_err(decode_err)?;
                let response: Value = prev.try_get(1).map_err(decode_err)?;
                let stored_gate: String = prev.try_get(2).map_err(decode_err)?;
                if stored_gate != gate_id || !constant_time_eq(stored_digest.as_bytes(), digest.as_bytes()) {
                    return Err(PgRwError::Conflict {
                        code: Some("idempotency_key_reuse".into()),
                        message: "같은 요청 ID의 내용이 달라요.".into(),
                        details: None,
                    });
                }
                return Ok(response);
            }

            let gate_row = tx
                .query_opt(SELECT_GATE_FOR_UPDATE_SQL, &[&pid, &eid, &sid])
                .await
                .map_err(map_pg_err)?;
            let (current_rev, lead_reviewer_id, existed) = match gate_row {
                Some(r) => (
                    r.try_get::<_, i32>(2).map_err(decode_err)?,
                    r.try_get::<_, Option<String>>(1).map_err(decode_err)?,
                    true,
                ),
                None => (0_i32, None, false),
            };
            if expected_rev != current_rev {
                return Err(PgRwError::Conflict {
                    code: Some("revision_conflict".into()),
                    message: "다른 기기에서 먼저 변경됐어요. 최신 게이트를 다시 불러온 뒤 시도해 주세요.".into(),
                    details: Some(json!({ "currentRevision": current_rev })),
                });
            }
            if !existed {
                tx.execute(INSERT_GATE_SQL, &[&gate_id, &pid, &eid, &sid])
                    .await
                    .map_err(map_pg_err)?;
            }

            match cmd {
                StageGateCommandInput::AssignLead { lead_reviewer_id: candidate, .. } => {
                    if !matches!(role.as_str(), "owner" | "admin") {
                        return Err(PgRwError::Forbidden("리드 지정은 작품 소유자나 관리자만 할 수 있어요.".into()));
                    }
                    let lead_name: String = tx
                        .query_opt(SELECT_LEAD_MEMBER_NAME_SQL, &[&pid, &candidate])
                        .await
                        .map_err(map_pg_err)?
                        .ok_or_else(|| PgRwError::BadRequest("리드 리뷰어는 이 프로젝트의 구성원이어야 해요.".into()))?
                        .try_get(0)
                        .map_err(decode_err)?;
                    tx.execute(UPDATE_GATE_LEAD_SQL, &[&gate_id, &candidate, &lead_name])
                        .await
                        .map_err(map_pg_err)?;
                }
                StageGateCommandInput::SubmitRound { revision_ref, .. } => {
                    if matches!(role.as_str(), "commenter" | "viewer") {
                        return Err(PgRwError::Forbidden("제출은 편집 권한이 있는 구성원만 할 수 있어요.".into()));
                    }
                    let stats = tx.query_one(ROUND_STATS_SQL, &[&gate_id]).await.map_err(map_pg_err)?;
                    let count: i64 = stats.try_get(0).map_err(decode_err)?;
                    let max_round: Option<i32> = stats.try_get(1).map_err(decode_err)?;
                    if count >= MAX_ROUNDS_PER_GATE as i64 {
                        return Err(quota_err("roundsPerGate", count, MAX_ROUNDS_PER_GATE));
                    }
                    let next_round = max_round.unwrap_or(0).saturating_add(1);
                    tx.execute(
                        INSERT_ROUND_SQL,
                        &[&gate_id, &next_round, &actor, &actor_name, &revision_ref],
                    )
                    .await
                    .map_err(map_pg_err)?;
                }
                StageGateCommandInput::RecordDecision {
                    round,
                    value,
                    reason,
                    conditions,
                    pin_thread_ids,
                    ..
                } => {
                    if role == "viewer" {
                        return Err(PgRwError::Forbidden("판정은 보기 전용 구성원을 제외한 구성원만 남길 수 있어요.".into()));
                    }
                    let Some(lead_id) = lead_reviewer_id.as_deref() else {
                        return Err(PgRwError::Conflict {
                            code: Some("lead_not_assigned".into()),
                            message: "아직 검수 리드가 지정되지 않았어요. 리드를 먼저 지정해 주세요.".into(),
                            details: None,
                        });
                    };
                    let norm_conds = normalize_conditions(&conditions);
                    validate_decision_for_storage(&value, &reason, &norm_conds)?;
                    if tx.query_opt(ROUND_EXISTS_SQL, &[&gate_id, &round]).await.map_err(map_pg_err)?.is_none() {
                        return Err(PgRwError::NotFound("제출된 라운드가 없어요.".into()));
                    }
                    let dec_count: i64 = tx
                        .query_one(COUNT_DECISIONS_SQL, &[&gate_id, &round])
                        .await
                        .map_err(map_pg_err)?
                        .try_get(0)
                        .map_err(decode_err)?;
                    if dec_count >= MAX_DECISIONS_PER_ROUND as i64 {
                        return Err(quota_err("decisionsPerRound", dec_count, MAX_DECISIONS_PER_ROUND));
                    }
                    let dec_role = if actor == lead_id { "lead" } else { "participant" };
                    let dec_idx = dec_count as i32;
                    let conds_json = json!(norm_conds);
                    let pins_json = json!(pin_thread_ids);
                    let params: [&(dyn ToSql + Sync); 10] = [
                        &gate_id, &round, &dec_idx, &actor, &actor_name,
                        &dec_role, &value, &reason, &conds_json, &pins_json,
                    ];
                    tx.execute(INSERT_DECISION_SQL, &params).await.map_err(map_pg_err)?;
                }
            }

            let next_rev = current_rev.checked_add(1).ok_or_else(|| PgRwError::BadRequest(BAD_REQ_MSG.into()))?;
            tx.execute(BUMP_GATE_REV_SQL, &[&gate_id, &next_rev]).await.map_err(map_pg_err)?;
            let response = json!({ "gateId": gate_id, "revision": next_rev });
            tx.execute(INSERT_RECEIPT_SQL, &[&actor, &mut_id, &gate_id, &digest, &response])
                .await
                .map_err(map_pg_err)?;
            tx.execute(INSERT_AUDIT_SQL, &[&gate_id, &actor, &action, &gate_id, &next_rev])
                .await
                .map_err(map_pg_err)?;
            Ok(response)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const READ_ONLY_SQL: &[&str] = &[
        SELECT_ACTIVE_USER_RO_SQL, SELECT_PROJECT_ROLE_SQL, SELECT_PRESENCE_ACCESS_SQL,
        LIST_GATES_SQL, LIST_ROUNDS_BULK_SQL, LIST_DECISIONS_BULK_SQL,
    ];
    const WRITE_SQL: &[&str] = &[
        STAGE_GATE_ADVISORY_LOCK_SQL, SELECT_ACTIVE_USER_SHARE_SQL, SELECT_LEAD_MEMBER_NAME_SQL,
        SELECT_GATE_FOR_UPDATE_SQL, INSERT_GATE_SQL, UPDATE_GATE_LEAD_SQL, BUMP_GATE_REV_SQL,
        ROUND_STATS_SQL, INSERT_ROUND_SQL, ROUND_EXISTS_SQL, COUNT_DECISIONS_SQL,
        INSERT_DECISION_SQL, SELECT_RECEIPT_SQL, INSERT_RECEIPT_SQL, INSERT_AUDIT_SQL,
    ];

    fn assert_sequential_placeholders(sql: &str) {
        let bytes = sql.as_bytes();
        let (mut i, mut in_str, mut max_idx, mut seen) = (0, false, 0_usize, Vec::new());
        while i < bytes.len() {
            if bytes[i] == b'\'' { in_str = !in_str; i += 1; continue; }
            if !in_str && bytes[i] == b'$' {
                let start = i + 1;
                let mut end = start;
                while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
                if end > start {
                    let n: usize = sql[start..end].parse().unwrap();
                    assert!(n >= 1, "zero placeholder in {sql}");
                    max_idx = max_idx.max(n);
                    seen.push(n);
                }
                i = end;
            } else { i += 1; }
        }
        for k in 1..=max_idx {
            assert!(seen.contains(&k), "missing placeholder ${k} in {sql}");
        }
    }

    #[test]
    fn sql_hygiene_zero_ddl_lock_free_ro_advisory_parity_and_placeholders() {
        assert_eq!(STAGE_GATE_ADVISORY_LOCK_SQL, "SELECT pg_advisory_xact_lock(173205, 1110)");
        let forbidden_ddl = ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP TRIGGER", "TRUNCATE", "REVOKE ", "GRANT "];
        for sql in READ_ONLY_SQL.iter().chain(WRITE_SQL.iter()) {
            let up = sql.to_ascii_uppercase();
            for pat in forbidden_ddl { assert!(!up.contains(pat), "DDL {pat} found in {sql}"); }
            assert_sequential_placeholders(sql);
        }
        let ro_forbidden = ["FOR UPDATE", "FOR SHARE", "PG_ADVISORY_XACT_LOCK", "INSERT ", "UPDATE ", "DELETE "];
        for sql in READ_ONLY_SQL {
            let up = sql.to_ascii_uppercase();
            for pat in ro_forbidden { assert!(!up.contains(pat), "RO query contains {pat}: {sql}"); }
        }
    }

    #[test]
    fn gate_id_validation_status_and_secret_omission() {
        assert_eq!(stage_gate_record_id("ep-1", "plan").unwrap(), "stage-gate:ep-1:plan");
        assert!(stage_gate_record_id("ep:1", "plan").is_err());
        assert!(stage_gate_record_id("ep-1", "invalid").is_err());
        assert!(validate_decision_for_storage("request-changes", "  ", &[]).is_err());
        assert!(validate_decision_for_storage("veto", "", &[]).is_err());
        assert!(validate_decision_for_storage("approve-with-conditions", "", &[]).is_err());
        assert!(validate_decision_for_storage("approve-with-conditions", "", &["선 정리".into()]).is_ok());
        assert_eq!(
            compute_stage_own_status(&[json!({
                "decisions": [
                    { "role": "participant", "value": "veto", "decidedAt": "2026-01-01T00:00:02.000Z" },
                    { "role": "lead", "value": "approve", "decidedAt": "2026-01-01T00:00:01.000Z" }
                ]
            })]),
            Some("approved")
        );
        for sql in READ_ONLY_SQL {
            let lower = sql.to_ascii_lowercase();
            assert!(!lower.contains("password") && !lower.contains("email") && !lower.contains("token"));
        }
    }
}
