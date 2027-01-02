#![forbid(unsafe_code)]
//! 창작자 채용 캠페인·초대(5)·자동화(3) PostgreSQL 17 직접 읽기/쓰기 모듈 (8개 엔드포인트).
//! - 전역 잠금 순서: `"user" FOR SHARE` -> `creator_collab_post FOR UPDATE` -> advisory lock -> `slot`/`campaign`/`job` `FOR UPDATE` -> `creator_hiring_capacity FOR UPDATE` (계정 ID 오름차순) -> `creator_hiring_invitation FOR UPDATE` (id 오름차순).
//! - `claim_token`은 SQL 프로젝션과 모든 응답 DTO에서 절대 노출하지 않는다.
//! - `CREATOR_HIRING_AUTOMATION != "in-app-v1"`일 때 `start_automation`은 503 fail-closed로 거절하며, `get_automation`과 `stop_automation`은 계속 동작한다.

#[path = "campaigns_guards.rs"]
mod campaigns_guards;
#[path = "campaigns_sql.rs"]
mod campaigns_sql;

use serde_json::{json, Value};

use campaigns_guards::*;
use campaigns_sql::*;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const CAMPAIGN_ROUNDS: [usize; 2] = [5, 10];
const SECOND_ROUND_DELAY_MS: i64 = 5 * 60_000;
const CANDIDATE_DAILY_LIMIT: i32 = 5;
const RECRUITER_DAILY_LIMIT: i32 = 100;
const POST_TOTAL_LIMIT: i32 = 15;
const STORE_UNAVAILABLE_MSG: &str = "저장소 응답을 확인하지 못했어요. 완료로 처리하지 않았어요.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HiringAutomationConfig { pub enabled: bool, pub supported: bool }

impl HiringAutomationConfig {
    pub fn from_env() -> Self {
        Self::for_mode(std::env::var("CREATOR_HIRING_AUTOMATION").ok().as_deref())
    }
    pub fn for_mode(mode: Option<&str>) -> Self {
        match mode {
            Some("in-app-v1") => Self { enabled: true, supported: true },
            None | Some("") | Some("off") => Self { enabled: false, supported: true },
            Some(_) => Self { enabled: false, supported: false },
        }
    }
}

#[derive(Debug, Clone)]
pub struct StartAutomationInput {
    pub mutation_id: String,
    pub expected_revision: i32,
    pub expected_post_version: i32,
    pub mode: String,
}

/// 1. `GET /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign`
pub fn get_campaign(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str) -> Result<Value, PgRwError> {
    let (post_id, slot_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        expire_holds(&client, &post_id).await?;
        let Some(r) = client.query_opt(SELECT_CAMPAIGN_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)? else { return Ok(Value::Null) };
        let state: String = r.try_get(1).map_err(decode_err)?;
        let next_at: Option<String> = if state == "active" { Some(r.try_get(2).map_err(decode_err)?) } else { None };
        Ok(json!({
            "slotId": slot_id, "round": r.try_get::<_, i32>(0).map_err(decode_err)?,
            "state": state, "nextDispatchAt": next_at,
            "invitedCount": r.try_get::<_, i32>(3).map_err(decode_err)?, "automaticDispatchEnabled": false,
        }))
    }))
}

/// 2. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/dispatch`
pub fn dispatch_campaign(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str, mutation_id: &str) -> Result<Value, PgRwError> {
    let post_id = check_uuid(post_id)?.to_string();
    let slot_id = check_uuid(slot_id)?.to_string();
    let mutation_id = check_uuid(mutation_id)?.to_string();
    let action = format!("campaign:{slot_id}");
    let digest = canonical_digest(&json!({ "slotId": slot_id }));
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        // 전역 잠금 순서: user FOR SHARE -> post FOR UPDATE -> advisory -> slot/campaign FOR UPDATE -> capacity (ID 오름차순) -> invitation (id 오름차순).
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        advisory_lock(&client, &format!("hiring-receipt:{actor}:{action}:{mutation_id}")).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        ensure_open(&post.status, post.hidden, post.past_deadline)?;
        expire_holds_range(&client, &post_id, &[0, 1, 2, 3, 7, 8]).await?;
        advisory_lock(&client, &format!("hiring-campaign:{actor}")).await?;
        let sr = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| conflict_code("hiring_campaign_slot_closed", "초대 가능한 모집 자리가 아니에요."))?;
        let slot_state: String = sr.try_get(1).map_err(decode_err)?;
        if !matches!(slot_state.as_str(), "open" | "matching") {
            return Err(conflict_code("hiring_campaign_slot_closed", "초대 가능한 모집 자리가 아니에요."));
        }
        let terms = extract_slot_terms(&sr.try_get::<_, Value>(2).map_err(decode_err)?)?;
        ensure_current_open(&client, &post_id, terms.due_ms).await?;
        client.execute(ENSURE_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        let cr = client.query_opt(LOCK_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?;
        let round: i32 = cr.try_get(0).map_err(decode_err)?;
        let camp_state: String = cr.try_get(1).map_err(decode_err)?;
        let next_ms = parse_ms(&cr.try_get::<_, String>(2).map_err(decode_err)?)?;
        let now_ms = parse_ms(&cr.try_get::<_, String>(3).map_err(decode_err)?)?;
        if camp_state != "active" || !(0..2).contains(&round) || next_ms > now_ms {
            return Err(conflict_code("hiring_campaign_not_ready", "다음 초대 시간이 아니거나 캠페인이 종료되었어요."));
        }
        let (roles_j, tools_j, formats_j) = (json!([terms.role]), Value::from(terms.tools.clone()), Value::from(terms.formats.clone()));
        let rows = client.query(CAMPAIGN_CANDIDATES_SQL, &[&actor, &roles_j, &tools_j, &formats_j, &terms.starts_at, &terms.due_at, &terms.max_rate, &terms.rate_unit, &post_id]).await.map_err(map_pg_error)?;
        let mut cands: Vec<(String, String)> = Vec::with_capacity(rows.len());
        for row in rows {
            cands.push((row.try_get(0).map_err(decode_err)?, row.try_get(1).map_err(decode_err)?));
        }
        cands.sort_unstable_by(|a, b| a.0.as_bytes().cmp(b.0.as_bytes()));
        let cand_ids: Vec<String> = cands.iter().map(|(id, _)| id.clone()).collect();
        lock_capacities(&client, &cand_ids).await?;
        expire_holds_range(&client, &post_id, &[4, 5, 6]).await?;

        let round_cap = CAMPAIGN_ROUNDS[round as usize];
        let mut sent = 0_usize;
        for (cand_id, cand_exp_iso) in cands {
            if sent >= round_cap { break; }
            if !is_eligible(&client, &actor, &cand_id, &terms).await? { continue; }
            let cnt = client.query_opt(INVITE_COUNTS_SQL, &[&cand_id, &actor, &post_id]).await.map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?;
            let (cand_d, rec_d, post_t, dup): (i32, i32, i32, i32) = (cnt.try_get(0).map_err(decode_err)?, cnt.try_get(1).map_err(decode_err)?, cnt.try_get(2).map_err(decode_err)?, cnt.try_get(3).map_err(decode_err)?);
            if rec_d >= RECRUITER_DAILY_LIMIT || post_t >= POST_TOTAL_LIMIT { break; }
            if cand_d >= CANDIDATE_DAILY_LIMIT || dup > 0 { continue; }
            ensure_current_open(&client, &post_id, terms.due_ms).await?;
            client.execute(INSERT_INVITATION_SQL, &[&new_uuid_v4(), &slot_id, &cand_id, &actor, &cand_exp_iso, &terms.due_at]).await.map_err(map_pg_error)?;
            sent += 1;
        }
        ensure_current_open(&client, &post_id, terms.due_ms).await?;
        let next_round = round + 1;
        let next_state = if next_round >= 2 { "completed" } else { "active" };
        client.execute(UPDATE_CAMPAIGN_AFTER_ROUND_SQL, &[&slot_id, &next_round, &next_state, &SECOND_ROUND_DELAY_MS]).await.map_err(map_pg_error)?;
        let result = json!({ "sent": sent, "round": next_round, "state": next_state, "automaticDispatchEnabled": false });
        client.execute(INSERT_RECEIPT_SQL, &[&actor, &action, &mutation_id, &digest, &result]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

/// 3. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/stop`
pub fn stop_campaign(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str) -> Result<Value, PgRwError> {
    let (post_id, slot_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        if client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?.is_none() {
            return Err(PgRwError::NotFound("모집 자리를 찾을 수 없어요.".into()));
        }
        client.execute(STOP_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        client.query(LOCK_SLOT_INVITATIONS_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        client.execute(CANCEL_SLOT_INVITATIONS_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        Ok(crate::http_types::json_ok())
    }))
}

/// 4. `GET /api/collaborations/hiring/invitations`
pub fn list_invitations(pool: &PgRwPool, actor: &str) -> Result<Value, PgRwError> {
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let rows = client.query(LIST_INVITATIONS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for r in rows {
            let raw_state: String = r.try_get(5).map_err(decode_err)?;
            let exp_iso: String = r.try_get(6).map_err(decode_err)?;
            let now_ms = parse_ms(&r.try_get::<_, String>(8).map_err(decode_err)?)?;
            let due_ms = parse_ms(&r.try_get::<_, String>(9).map_err(decode_err)?)?;
            let unavailable: bool = r.try_get(10).map_err(decode_err)?;
            let exp_ms = parse_ms(&exp_iso)?;
            let eff_state = if matches!(raw_state.as_str(), "unread" | "read" | "interested") {
                if unavailable { "cancelled" } else if exp_ms <= now_ms || due_ms <= now_ms { "expired" } else { raw_state.as_str() }
            } else {
                raw_state.as_str()
            };
            items.push(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?, "slotId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "postId": r.try_get::<_, String>(2).map_err(decode_err)?, "title": r.try_get::<_, String>(3).map_err(decode_err)?,
                "role": r.try_get::<_, String>(4).map_err(decode_err)?, "state": eff_state,
                "expiresAt": exp_iso, "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
            }));
        }
        Ok(Value::Array(items))
    }))
}

/// 5. `PATCH /api/collaborations/hiring/invitations/:id`
pub fn respond_invitation(pool: &PgRwPool, actor: &str, invitation_id: &str, action: &str) -> Result<Value, PgRwError> {
    let inv_id = check_uuid(invitation_id)?.to_string();
    if !matches!(action, "read" | "interested" | "declined" | "stop") { return Err(bad_input()); }
    let (actor, action) = (actor.to_string(), action.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let Some(ref_r) = client.query_opt(SELECT_INVITATION_REF_SQL, &[&inv_id]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound("내 초대를 찾을 수 없어요.".into()));
        };
        let (post_id, cand_id, slot_id): (String, String, String) = (ref_r.try_get(0).map_err(decode_err)?, ref_r.try_get(1).map_err(decode_err)?, ref_r.try_get(2).map_err(decode_err)?);
        if cand_id != actor { return Err(PgRwError::NotFound("내 초대를 찾을 수 없어요.".into())); }
        let post = lock_post(&client, &post_id).await?;
        lock_capacities(&client, std::slice::from_ref(&actor)).await?;
        let slot_opt = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        if action == "stop" {
            let locked = client.query(LOCK_CANDIDATE_INVITATIONS_SQL, &[&inv_id, &actor]).await.map_err(map_pg_error)?;
            let mut found = false;
            for r in locked { found |= r.try_get::<_, String>(0).map_err(decode_err)? == inv_id; }
            if !found { return Err(conflict_code("hiring_invitation_closed", "만료되었거나 종료된 초대예요.")); }
            client.execute(OPT_OUT_AVAILABILITY_SQL, &[&actor]).await.map_err(map_pg_error)?;
            client.execute(CANCEL_ALL_USER_INVITATIONS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        } else {
            let inv_r = client.query_opt(LOCK_INVITATION_SQL, &[&inv_id, &actor]).await.map_err(map_pg_error)?
                .ok_or_else(|| conflict_code("hiring_invitation_closed", "만료되었거나 종료된 초대예요."))?;
            let cur_state: String = inv_r.try_get(0).map_err(decode_err)?;
            let exp_ms = parse_ms(&inv_r.try_get::<_, String>(1).map_err(decode_err)?)?;
            let now_ms = parse_ms(&inv_r.try_get::<_, String>(2).map_err(decode_err)?)?;
            if exp_ms <= now_ms || !matches!(cur_state.as_str(), "unread" | "read" | "interested") {
                return Err(conflict_code("hiring_invitation_closed", "만료되었거나 종료된 초대예요."));
            }
            if action != "declined" {
                ensure_open(&post.status, post.hidden, post.past_deadline)?;
                let eligible = match slot_opt {
                    Some(sr) => {
                        let st: String = sr.try_get(1).map_err(decode_err)?;
                        matches!(st.as_str(), "open" | "matching")
                            && is_eligible(&client, &post.owner_id, &actor, &extract_slot_terms(&sr.try_get::<_, Value>(2).map_err(decode_err)?)?).await?
                    }
                    None => false,
                };
                if !eligible { return Err(PgRwError::Forbidden("초대 동의 또는 현재 조건을 확인해 주세요.".into())); }
            }
            let next_state = if action == "read" && cur_state == "interested" { "interested" } else { action.as_str() };
            client.execute(UPDATE_INVITATION_STATE_SQL, &[&inv_id, &next_state]).await.map_err(map_pg_error)?;
        }
        Ok(json!({ "ok": true, "termsAccepted": false, "documentAccessGranted": false }))
    }))
}

/// 6. `GET /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/automation`
///
/// 자동화가 꺼져 있어도 기존 작업 상태 조회·중지를 허용한다 (`claim_token` 미노출).
pub fn get_automation(
    pool: &PgRwPool,
    actor: &str,
    post_id: &str,
    slot_id: &str,
    config: HiringAutomationConfig,
) -> Result<Value, PgRwError> {
    let (post_id, slot_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        let installed: bool = client.query_opt(CHECK_AUTO_INSTALLED_SQL, &[]).await.map_err(map_pg_error)?
            .map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(false);
        if !installed {
            return Ok(json!({ "enabled": false, "supported": config.supported, "job": Value::Null }));
        }
        client.query_opt(REQUIRE_AUTO_READY_SQL, &[]).await.map_err(map_pg_error)?;
        client.execute(RECONCILE_JOBS_SQL, &[&post_id]).await.map_err(map_pg_error)?;
        let job_json = match client.query_opt(SELECT_JOB_PUBLIC_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)? {
            Some(r) => json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "generation": r.try_get::<_, i32>(1).map_err(decode_err)?,
                "termsRevision": r.try_get::<_, i32>(2).map_err(decode_err)?,
                "mode": r.try_get::<_, String>(3).map_err(decode_err)?,
                "status": r.try_get::<_, String>(4).map_err(decode_err)?,
                "attempts": r.try_get::<_, i32>(5).map_err(decode_err)?,
                "nextExecutionAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                "leaseUntil": r.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                "terminalReason": r.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(9).map_err(decode_err)?,
            }),
            None => Value::Null,
        };
        Ok(json!({ "enabled": config.enabled && config.supported, "supported": config.supported, "job": job_json }))
    }))
}

/// 7. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/automation/start`
///
/// `CREATOR_HIRING_AUTOMATION != "in-app-v1"`이면 DB 진입 전 503 fail-closed로 거절한다.
pub fn start_automation(
    pool: &PgRwPool,
    actor: &str,
    post_id: &str,
    slot_id: &str,
    input: StartAutomationInput,
    config: HiringAutomationConfig,
) -> Result<Value, PgRwError> {
    if !config.enabled || !config.supported { return Err(automation_disabled_err()); }
    let post_id = check_uuid(post_id)?.to_string();
    let slot_id = check_uuid(slot_id)?.to_string();
    let mutation_id = check_uuid(&input.mutation_id)?.to_string();
    if input.mode != "automatic" || !(0..=2_147_483_646).contains(&input.expected_revision) || !(0..=2_147_483_646).contains(&input.expected_post_version) {
        return Err(bad_input());
    }
    let action = format!("auto-start:{slot_id}");
    let digest = canonical_digest(&json!({
        "mutationId": mutation_id, "expectedRevision": input.expected_revision,
        "expectedPostVersion": input.expected_post_version, "mode": "automatic",
    }));
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, true).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        ensure_open(&post.status, post.hidden, post.past_deadline)?;
        advisory_lock(&client, &format!("hiring-receipt:{actor}:{action}:{mutation_id}")).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        let sr = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| conflict_code("hiring_auto_terms_changed", "모집 조건이 변경되었어요. 새 조건을 확인하고 다시 동의해 주세요."))?;
        let (slot_rev, slot_state): (i32, String) = (sr.try_get(0).map_err(decode_err)?, sr.try_get(1).map_err(decode_err)?);
        let due_ms = parse_ms(&sr.try_get::<_, String>(4).map_err(decode_err)?)?;
        if slot_rev != input.expected_revision || post.version != input.expected_post_version || !matches!(slot_state.as_str(), "open" | "matching") {
            return Err(conflict_code("hiring_auto_terms_changed", "모집 조건이 변경되었어요. 새 조건을 확인하고 다시 동의해 주세요."));
        }
        ensure_current_open(&client, &post_id, due_ms).await?;
        client.execute(ENSURE_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        let cr = client.query_opt(LOCK_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?;
        let (camp_round, next_exec_iso): (i32, String) = (cr.try_get(0).map_err(decode_err)?, cr.try_get(2).map_err(decode_err)?);
        if camp_round >= 2 { return Err(conflict_code("hiring_auto_completed", "두 차례 초대를 모두 실행했어요.")); }
        let existing = client.query_opt(LOCK_JOB_STATUS_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        let job_id = match existing {
            Some(jr) => {
                let st: String = jr.try_get(1).map_err(decode_err)?;
                if matches!(st.as_str(), "queued" | "processing") {
                    return Err(conflict_code("hiring_auto_running", "자동 초대가 이미 진행 중이에요."));
                }
                jr.try_get(0).map_err(decode_err)?
            }
            None => new_uuid_v4(),
        };
        client.execute(ACTIVATE_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        client.execute(UPSERT_JOB_SQL, &[&job_id, &slot_id, &post_id, &actor, &slot_rev, &post.version, &camp_round, &next_exec_iso]).await.map_err(map_pg_error)?;
        let result = json!({ "id": job_id });
        client.execute(INSERT_RECEIPT_SQL, &[&actor, &action, &mutation_id, &digest, &result]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

/// 8. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/automation/stop`
///
/// 자동화가 꺼져 있어도 진행 중인 작업 중지를 항상 허용한다.
pub fn stop_automation(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str) -> Result<Value, PgRwError> {
    let (post_id, slot_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, true).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        client.execute(STOP_JOB_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        client.execute(STOP_CAMPAIGN_IF_POST_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        client.query(LOCK_SLOT_INVITATIONS_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        client.execute(CANCEL_INVITATIONS_IF_POST_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        Ok(crate::http_types::json_ok())
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_exposes_claim_token_and_has_zero_runtime_ddl() {
        assert!(!SELECT_JOB_PUBLIC_SQL.contains("claim_token"));
        assert!(LOCK_CAPACITIES_SQL.contains(r#"ORDER BY user_id COLLATE "C" FOR UPDATE"#));
        assert!(CAMPAIGN_CANDIDATES_SQL.contains("WHERE m.capacity > COALESCE(pk.peak, 0)"));
        assert!(CAMPAIGN_CANDIDATES_SQL.find("WHERE m.capacity > COALESCE(pk.peak, 0)").unwrap() < CAMPAIGN_CANDIDATES_SQL.find("LIMIT 30").unwrap());
        assert!(STOP_JOB_SQL.contains("claim_token = NULL"));
        assert!(RECONCILE_JOBS_SQL.contains("claim_token = NULL"));
        for sql in [
            SELECT_CAMPAIGN_SQL, LOCK_SLOT_SQL, ENSURE_CAMPAIGN_SQL, LOCK_CAMPAIGN_SQL,
            CAMPAIGN_CANDIDATES_SQL, ELIGIBLE_CHECK_SQL, INSERT_INVITATION_SQL,
            SELECT_JOB_PUBLIC_SQL, RECONCILE_JOBS_SQL, UPSERT_JOB_SQL, STOP_JOB_SQL,
            LOCK_INVITATION_SQL, LOCK_POST_INVITATIONS_SQL, LOCK_SLOT_INVITATIONS_SQL, LOCK_CANDIDATE_INVITATIONS_SQL,
        ].into_iter().chain(EXPIRE_HOLDS_SQLS) {
            let s = sql.to_ascii_uppercase();
            for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE "] { assert!(!s.contains(kw), "DDL {kw} in {sql}"); }
        }
    }

    #[test]
    fn automation_mode_fails_closed_unless_in_app_v1() {
        assert_eq!(HiringAutomationConfig::for_mode(Some("in-app-v1")), HiringAutomationConfig { enabled: true, supported: true });
        assert_eq!(HiringAutomationConfig::for_mode(None), HiringAutomationConfig { enabled: false, supported: true });
        assert_eq!(HiringAutomationConfig::for_mode(Some("")), HiringAutomationConfig { enabled: false, supported: true });
        assert_eq!(HiringAutomationConfig::for_mode(Some("off")), HiringAutomationConfig { enabled: false, supported: true });
        assert_eq!(HiringAutomationConfig::for_mode(Some("external-smtp")), HiringAutomationConfig { enabled: false, supported: false });
    }

    #[test]
    fn deadlock_lock_order_and_retryable_sqlstates() {
        for c in ["40P01", "40001", "55P03"] { assert!(matches!(map_pg_sqlstate(c), Some(PgRwError::Conflict { code: Some(k), .. }) if k == "CONCURRENT_MODIFICATION")); }
        assert!(map_pg_sqlstate("42P01").is_none() && LOCK_INVITATION_SQL.contains("AND candidate_id = $2::text"));
        for sql in [LOCK_POST_INVITATIONS_SQL, LOCK_SLOT_INVITATIONS_SQL, LOCK_CANDIDATE_INVITATIONS_SQL] { assert!(sql.contains("ORDER BY") && sql.contains(r#"COLLATE "C" FOR UPDATE"#)); }
        let src = include_str!("campaigns.rs"); let slice = |s: &str, e: &str| src.split(s).nth(1).unwrap().split(e).next().unwrap();
        for f in [slice("pub fn get_campaign(", "pub fn dispatch_campaign("), slice("pub fn dispatch_campaign(", "pub fn stop_campaign("), slice("pub fn stop_campaign(", "pub fn list_invitations(")] { assert!(f.find("require_active(").unwrap() < f.find("lock_post(").unwrap()); }
        let (d, r) = (slice("pub fn dispatch_campaign(", "pub fn stop_campaign("), slice("pub fn respond_invitation(", "pub fn get_automation("));
        assert!(d.find("&[0, 1, 2, 3, 7, 8]").unwrap() < d.find("lock_capacities(").unwrap() && d.find("lock_capacities(").unwrap() < d.find("&[4, 5, 6]").unwrap());
        let cap = r.find("lock_capacities(").unwrap();
        assert!(cap < r.find("LOCK_SLOT_SQL").unwrap() && cap < r.find("LOCK_CANDIDATE_INVITATIONS_SQL").unwrap() && cap < r.find("LOCK_INVITATION_SQL").unwrap());
    }
}
