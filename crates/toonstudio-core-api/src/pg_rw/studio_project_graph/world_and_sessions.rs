#![forbid(unsafe_code)]
//! `0131` 공간 팀 투표(`studio_space_poll`, `studio_space_poll_vote`) 저장소.
//! `0064` 재사용 가상 월드 발행·음향 도어/세션/대화 API는 `world_acoustic`에서 재수출한다.
//!
//! - `studio_space_poll.id`·`studio_space_poll_vote."pollId"`는 PostgreSQL `uuid`이므로
//!   `$n::text::uuid` / `id::text`로 바인드·조회한다.
//! - 익명 투표는 `voterName = NULL` 저장 및 집계 시 `array_agg` 미투영으로 신원을 보호한다.

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};

pub use super::world_acoustic_ops::{
    change_acoustic_door, close_acoustic_session, get_acoustic_door_with_access_ro,
    ChangeAcousticDoorInput, ChangeAcousticDoorResult,
};
pub use super::world_acoustic::{
    get_acoustic_door_ro, get_current_world_publication, invalidate_acoustic_zone_leases,
    lock_acoustic_work_tx, open_acoustic_session, publish_world, world_artifact_id_for,
    OpenAcousticSessionInput, OpenAcousticSessionResult, PublishWorldInput,
    WorldPublicationSummary, ACOUSTIC_CONVERSATION_DEVICE, ACOUSTIC_DOOR_DEVICE, ADVISORY_LOCK_WORLD_ACOUSTIC_SQL,
    LOCK_WORK_FOR_ACOUSTIC_SQL, STUDIO_ACOUSTIC_INVITATION_MS, STUDIO_ACOUSTIC_MAX_CONVERSATIONS,
    STUDIO_ACOUSTIC_MAX_SESSIONS, STUDIO_ACOUSTIC_RESOURCE_PREFIX, STUDIO_ACOUSTIC_SESSION_MS,
    STUDIO_WORLD_ACOUSTIC_ADVISORY_NAMESPACE, WORLD_ACOUSTIC_DOOR_COMMAND,
    WORLD_CONVERSATION_COMMAND, WORLD_DEVICE, WORLD_PUBLISH_COMMAND,
};
use super::{
    conflict, decode_err, map_graph_pg_error, require_bounded_text, require_id,
    require_sha256_hex, require_user_401, require_uuid_any, resolve_collaboration_access,
    CollaborationAccess, FORBIDDEN_MSG, INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

pub(crate) const SELECT_WORK_MEMBER_RO_SQL: &str =
    r#"SELECT w."userId"::text, m.role::text, m.status::text, u.status::text, u.name::text, u."sessionVersion"::integer FROM creator_work w JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE w.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;
pub(crate) const LOCK_WORK_FOR_UPDATE_SQL: &str =
    r#"SELECT "userId"::text FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
pub(crate) const LOCK_USER_FOR_SHARE_SQL: &str =
    r#"SELECT status::text, name::text FROM "user" WHERE id = $1::text AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL FOR SHARE"#;
pub(crate) const LOCK_COLLAB_FOR_SHARE_SQL: &str =
    r#"SELECT role::text, status::text FROM creator_work_collaborator WHERE "workId" = $1::text AND "userId" = $2::text FOR SHARE"#;
const SELECT_CURRENT_POLL_RO_SQL: &str =
    r#"SELECT id::text, "createdBy"::text, "creatorName"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((deadline AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), question::text, options, anonymous, closed, COALESCE(deadline <= clock_timestamp(), false) FROM studio_space_poll WHERE "workId" = $1::text AND world = $2::text ORDER BY "createdAt" DESC, id DESC LIMIT 1"#;
const SELECT_POLL_VOTES_RO_SQL: &str =
    r#"SELECT "optionIndex"::smallint, count(*)::bigint, bool_or("voterId" = $2::text), CASE WHEN $3::boolean THEN NULL ELSE array_agg("voterName" ORDER BY "voterName") END FROM studio_space_poll_vote WHERE "pollId" = $1::text::uuid GROUP BY "optionIndex""#;
const CHECK_EXISTING_POLL_SQL: &str =
    r#"SELECT ("workId" = $2::text AND world = $3::text AND "createdBy" = $4::text AND "requestHash" = $5::text) FROM studio_space_poll WHERE id = $1::text::uuid LIMIT 1"#;
const INSERT_SPACE_POLL_SQL: &str =
    r#"INSERT INTO studio_space_poll (id, "workId", world, question, options, anonymous, "createdBy", "creatorName", "requestHash", deadline) VALUES ($1::text::uuid, $2::text, $3::text, $4::text, $5::text[], $6::boolean, $7::text, $8::text, $9::text, clock_timestamp() + ($10::bigint::double precision * interval '1 millisecond')) ON CONFLICT (id) DO NOTHING"#;
const CLOSE_SPACE_POLL_SQL: &str =
    r#"UPDATE studio_space_poll SET closed = true WHERE id = $1::text::uuid AND NOT closed"#;
const SELECT_EXISTING_VOTE_SQL: &str =
    r#"SELECT "optionIndex"::smallint FROM studio_space_poll_vote WHERE "pollId" = $1::text::uuid AND "voterId" = $2::text LIMIT 1"#;
const INSERT_SPACE_POLL_VOTE_SQL: &str =
    r#"INSERT INTO studio_space_poll_vote ("pollId", "voterId", "optionIndex", "voterName") SELECT id, $2::text, $3::smallint, $4::text FROM studio_space_poll WHERE id = $1::text::uuid AND NOT closed AND (deadline IS NULL OR deadline > clock_timestamp())"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpacePollOptionView {
    pub text: String,
    pub count: i64,
    pub voters: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpacePollSnapshot {
    pub can_create: bool,
    pub can_vote: bool,
    pub can_close: bool,
    pub did_vote: bool,
    pub poll_id: Option<String>,
    pub anonymous: bool,
    pub closed: bool,
    pub expired: bool,
    pub creator_name: Option<String>,
    pub created_at: Option<String>,
    pub deadline: Option<String>,
    pub question: Option<String>,
    pub options: Vec<SpacePollOptionView>,
}

pub struct CreateSpacePollInput {
    pub poll_id: String,
    pub work_id: String,
    pub world: String,
    pub question: String,
    pub options: Vec<String>,
    pub anonymous: bool,
    pub previous_id: Option<String>,
    pub request_hash: String,
    pub closes_in_ms: i64,
}

pub(crate) async fn check_work_member_ro(
    client: &PgRwClient<'_>,
    actor_id: &str,
    work_id: &str,
) -> Result<(CollaborationAccess, String), PgRwError> {
    let row = client
        .query_opt(SELECT_WORK_MEMBER_RO_SQL, &[&work_id, &actor_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
    let owner: String = row.try_get(0).map_err(decode_err)?;
    let role: Option<String> = row.try_get(1).map_err(decode_err)?;
    let status: Option<String> = row.try_get(2).map_err(decode_err)?;
    let user_status: String = row.try_get(3).map_err(decode_err)?;
    let name: Option<String> = row.try_get(4).map_err(decode_err)?;
    let access = resolve_collaboration_access(actor_id, &owner, role.as_deref(), status.as_deref());
    if user_status != "active" || !access.view {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let display = name
        .map(|n| n.trim().chars().take(80).collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "팀원".to_string());
    Ok((access, display))
}

pub(crate) async fn lock_work_member_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
) -> Result<(CollaborationAccess, String, String), PgRwError> {
    // 정규 잠금 순서: "user" FOR SHARE -> creator_work FOR UPDATE -> creator_work_collaborator FOR SHARE.
    let user = tx
        .query_opt(LOCK_USER_FOR_SHARE_SQL, &[&actor_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
    if user.try_get::<_, String>(0).map_err(decode_err)? != "active" {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let name: Option<String> = user.try_get(1).map_err(decode_err)?;
    let work = tx
        .query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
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
    let access = resolve_collaboration_access(actor_id, &owner, role.as_deref(), status.as_deref());
    if !access.view {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let display = name
        .map(|n| n.trim().chars().take(80).collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "팀원".to_string());
    Ok((access, display, owner))
}

pub fn get_current_space_poll(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    world: &str,
) -> Result<SpacePollSnapshot, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let world_name = require_bounded_text(world, 1, 256)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let (access, _) = check_work_member_ro(&client, &actor, &wid).await?;
            let Some(poll) = client.query_opt(SELECT_CURRENT_POLL_RO_SQL, &[&wid, &world_name]).await.map_err(map_graph_pg_error)? else {
                return Ok(SpacePollSnapshot {
                    can_create: access.edit,
                    can_vote: false,
                    can_close: false,
                    did_vote: false,
                    poll_id: None,
                    anonymous: false,
                    closed: false,
                    expired: false,
                    creator_name: None,
                    created_at: None,
                    deadline: None,
                    question: None,
                    options: Vec::new(),
                });
            };
            let poll_id: String = poll.try_get(0).map_err(decode_err)?;
            let created_by: Option<String> = poll.try_get(1).map_err(decode_err)?;
            let option_texts: Vec<String> = poll.try_get(6).map_err(decode_err)?;
            let anonymous: bool = poll.try_get(7).map_err(decode_err)?;
            let closed: bool = poll.try_get(8).map_err(decode_err)?;
            let expired: bool = poll.try_get(9).map_err(decode_err)?;
            let votes = client.query(SELECT_POLL_VOTES_RO_SQL, &[&poll_id, &actor, &anonymous]).await.map_err(map_graph_pg_error)?;
            let mut options: Vec<SpacePollOptionView> = option_texts
                .into_iter()
                .map(|text| SpacePollOptionView { text, count: 0, voters: Vec::new() })
                .collect();
            let mut did_vote = false;
            for v in &votes {
                let idx: i16 = v.try_get(0).map_err(decode_err)?;
                let count: i64 = v.try_get(1).map_err(decode_err)?;
                if v.try_get::<_, bool>(2).map_err(decode_err)? {
                    did_vote = true;
                }
                let names: Option<Vec<String>> = v.try_get(3).map_err(decode_err)?;
                if let Ok(ui) = usize::try_from(idx) {
                    if let Some(slot) = options.get_mut(ui) {
                        slot.count = count;
                        slot.voters = if anonymous { Vec::new() } else { names.unwrap_or_default() };
                    }
                }
            }
            let open = !closed && !expired;
            Ok(SpacePollSnapshot {
                can_create: access.edit,
                can_vote: access.comment && open && !did_vote,
                can_close: open && (access.manage_members || (access.edit && created_by.as_deref() == Some(actor.as_str()))),
                did_vote,
                poll_id: Some(poll_id),
                anonymous,
                closed,
                expired,
                creator_name: Some(poll.try_get(2).map_err(decode_err)?),
                created_at: Some(poll.try_get(3).map_err(decode_err)?),
                deadline: poll.try_get(4).map_err(decode_err)?,
                question: Some(poll.try_get(5).map_err(decode_err)?),
                options,
            })
        })
    })
}

pub fn create_space_poll(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateSpacePollInput,
) -> Result<bool, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let poll_id = require_uuid_any(&input.poll_id)?;
    let wid = require_id(&input.work_id, MAX_IDENTIFIER_CHARS)?;
    let world = require_bounded_text(&input.world, 1, 256)?;
    let question = require_bounded_text(&input.question, 1, 200)?;
    let req_hash = require_sha256_hex(&input.request_hash)?;
    if !(2..=6).contains(&input.options.len()) || input.closes_in_ms <= 0 {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let options: Vec<String> = input
        .options
        .iter()
        .map(|o| require_bounded_text(o, 1, 120))
        .collect::<Result<Vec<_>, _>>()?;
    let prev_id = match input.previous_id.as_deref() {
        Some(p) => Some(require_uuid_any(p)?),
        None => None,
    };
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (access, display, _) = lock_work_member_tx(tx, &actor, &wid).await?;
            if !access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(prev) = tx.query_opt(CHECK_EXISTING_POLL_SQL, &[&poll_id, &wid, &world, &actor, &req_hash]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, bool>(0).map_err(decode_err)? {
                    return Ok(true);
                }
                return Err(conflict("studio_idempotency_conflict", "같은 투표 ID가 다른 내용으로 이미 있어요."));
            }
            if let Some(cur) = tx.query_opt(SELECT_CURRENT_POLL_RO_SQL, &[&wid, &world]).await.map_err(map_graph_pg_error)? {
                let cur_id: String = cur.try_get(0).map_err(decode_err)?;
                let closed: bool = cur.try_get(8).map_err(decode_err)?;
                let expired: bool = cur.try_get(9).map_err(decode_err)?;
                if prev_id.as_deref() != Some(cur_id.as_str()) || (!closed && !expired) {
                    return Err(conflict("studio_space_poll_conflict", "진행 중인 투표가 이미 있어요."));
                }
            } else if prev_id.is_some() {
                return Err(conflict("studio_space_poll_conflict", "이전 투표 상태가 달라요."));
            }
            let affected = tx.execute(
                INSERT_SPACE_POLL_SQL,
                &[&poll_id, &wid, &world, &question, &options, &input.anonymous, &actor, &display, &req_hash, &input.closes_in_ms],
            ).await.map_err(map_graph_pg_error)?;
            if affected == 0 {
                return Err(conflict("studio_space_poll_conflict", "투표를 생성하지 못했어요."));
            }
            Ok(false)
        })
    })
}

pub fn vote_space_poll(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    world: &str,
    poll_id: &str,
    option_index: i16,
) -> Result<bool, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let world_name = require_bounded_text(world, 1, 256)?;
    let pid = require_uuid_any(poll_id)?;
    if !(0..=5).contains(&option_index) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (access, display, _) = lock_work_member_tx(tx, &actor, &wid).await?;
            if !access.comment {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let cur = tx.query_opt(SELECT_CURRENT_POLL_RO_SQL, &[&wid, &world_name]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_space_poll_conflict", "진행 중인 투표가 없어요."))?;
            let cur_id: String = cur.try_get(0).map_err(decode_err)?;
            let options: Vec<String> = cur.try_get(6).map_err(decode_err)?;
            let anonymous: bool = cur.try_get(7).map_err(decode_err)?;
            let closed: bool = cur.try_get(8).map_err(decode_err)?;
            let expired: bool = cur.try_get(9).map_err(decode_err)?;
            if cur_id != pid {
                return Err(conflict("studio_space_poll_conflict", "최신 투표가 바뀌었어요."));
            }
            if usize::try_from(option_index).map_or(true, |idx| idx >= options.len()) {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            }
            if let Some(prev) = tx.query_opt(SELECT_EXISTING_VOTE_SQL, &[&pid, &actor]).await.map_err(map_graph_pg_error)? {
                if prev.try_get::<_, i16>(0).map_err(decode_err)? == option_index {
                    return Ok(true);
                }
                return Err(conflict("studio_space_poll_conflict", "이미 다른 항목에 투표했어요."));
            }
            if closed || expired {
                return Err(conflict("studio_space_poll_conflict", "이미 마감된 투표예요."));
            }
            let voter_name: Option<String> = if anonymous { None } else { Some(display) };
            let affected = tx.execute(INSERT_SPACE_POLL_VOTE_SQL, &[&pid, &actor, &option_index, &voter_name])
                .await
                .map_err(map_graph_pg_error)?;
            if affected == 0 {
                return Err(conflict("studio_space_poll_conflict", "투표가 이미 마감됐어요."));
            }
            Ok(false)
        })
    })
}

pub fn close_space_poll(
    pool: &PgRwPool,
    actor_id: &str,
    work_id: &str,
    world: &str,
    poll_id: &str,
) -> Result<(), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let world_name = require_bounded_text(world, 1, 256)?;
    let pid = require_uuid_any(poll_id)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (access, _, _) = lock_work_member_tx(tx, &actor, &wid).await?;
            let cur = tx.query_opt(SELECT_CURRENT_POLL_RO_SQL, &[&wid, &world_name]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_space_poll_conflict", "닫을 투표가 없어요."))?;
            let cur_id: String = cur.try_get(0).map_err(decode_err)?;
            let created_by: Option<String> = cur.try_get(1).map_err(decode_err)?;
            if cur_id != pid {
                return Err(conflict("studio_space_poll_conflict", "최신 투표가 바뀌었어요."));
            }
            if !access.manage_members && (!access.edit || created_by.as_deref() != Some(actor.as_str())) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            tx.execute(CLOSE_SPACE_POLL_SQL, &[&pid]).await.map_err(map_graph_pg_error)?;
            Ok(())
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
    fn enforces_space_poll_uuid_anonymity_and_no_ddl() {
        assert!(SELECT_POLL_VOTES_RO_SQL.contains(r#"CASE WHEN $3::boolean THEN NULL ELSE array_agg("voterName""#));
        assert!(INSERT_SPACE_POLL_SQL.contains("$1::text::uuid"));
        assert!(SELECT_CURRENT_POLL_RO_SQL.contains("id::text"));
        for (sql, n) in [
            (SELECT_WORK_MEMBER_RO_SQL, 2),
            (SELECT_CURRENT_POLL_RO_SQL, 2),
            (SELECT_POLL_VOTES_RO_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert_no_secret_projection(SELECT_CURRENT_POLL_RO_SQL, &["requestHash"]);
        for (sql, n) in [
            (INSERT_SPACE_POLL_SQL, 10),
            (CLOSE_SPACE_POLL_SQL, 1),
            (INSERT_SPACE_POLL_VOTE_SQL, 4),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
    }
}
