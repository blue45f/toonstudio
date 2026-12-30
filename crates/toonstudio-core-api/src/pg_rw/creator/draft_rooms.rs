#![forbid(unsafe_code)]
//! 저장 전 임시 협업방(`creator_draft_collaboration_room`) PostgreSQL 17 직접 R/W 저장소 (`0020`, `0026`, `0027`).
//!
//! - 모든 시각 컬럼은 `timestamptz`다. 승격 시 `creator_work."updatedAt"`은 naive UTC `timezone('UTC', now())`를 사용한다.

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::creator::works_and_revisions::{
    is_valid_work_status, INSERT_REVISION_SQL, INSERT_WORK_SQL, MAX_WORK_TITLE_CHARS,
    REVISION_CONFLICT_MSG,
};
use crate::pg_rw::creator::{
    conflict_with_code, decode_err, is_uuid_v1_to_v8, lock_user_then_work_tx,
    map_creator_pg_error, normalize_id, normalize_non_empty_text,
    require_active_user_for_share_tx, require_actor_id, require_iso8601_utc,
    unique_violation_constraint, CONFLICT_MSG, ERR_CODE_DUPLICATE_CONFLICT,
    ERR_CODE_IDEMPOTENCY_CONFLICT, ERR_CODE_REVISION_CONFLICT, FORBIDDEN_MSG, INVALID_INPUT_MSG,
    MAX_ID_UTF16_LEN, MAX_MUTATION_ID_UTF16_LEN, WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const MAX_DRAFT_SNAPSHOT_BYTES: i32 = 16_777_216;
pub const DRAFT_ROOM_TTL_HOURS_DEFAULT: i64 = 72;

const DRAFT_ROOM_NOT_FOUND_MSG: &str = "임시 협업방을 찾을 수 없어요.";
const IDEMPOTENCY_CONFLICT_MSG: &str = "같은 요청 식별자로 다른 내용이 전송되었어요.";

const SELECT_DRAFT_ROOM_BY_OWNER_DRAFT_SQL: &str = r#"SELECT "roomId"::text, "draftDocumentId"::text, "ownerUserId"::text, "workId"::text, "status"::text, "graphRevision"::int4, "initialSnapshotByteLength"::int4, "provisionIntent"::text, "provisionMutationId"::text, "promotionMutationId"::text, "promotionExpectedWorkRevision"::int4, "promotionFinalStatus"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastActivityAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("promotedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_draft_collaboration_room" WHERE "ownerUserId" = $1::text AND "draftDocumentId" = $2::text LIMIT 1"#;
const SELECT_DRAFT_ROOM_BY_WORK_CLIENT_SQL: &str = r#"SELECT d."roomId"::text, d."draftDocumentId"::text, d."ownerUserId"::text, d."workId"::text, d."status"::text, d."graphRevision"::int4, d."initialSnapshotByteLength"::int4, d."provisionIntent"::text, d."provisionMutationId"::text, d."promotionMutationId"::text, d."promotionExpectedWorkRevision"::int4, d."promotionFinalStatus"::text, to_char((d."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."lastActivityAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."promotedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_draft_collaboration_room" AS d INNER JOIN public."creator_work" AS w ON w."id" = d."workId" WHERE d."workId" = $1::text AND d."ownerUserId" = $2::text AND w."deletedAt" IS NULL LIMIT 1"#;
const SELECT_DRAFT_ROOM_BY_ROOM_ID_CLIENT_SQL: &str = r#"SELECT d."roomId"::text, d."draftDocumentId"::text, d."ownerUserId"::text, d."workId"::text, d."status"::text, d."graphRevision"::int4, d."initialSnapshotByteLength"::int4, d."provisionIntent"::text, d."provisionMutationId"::text, d."promotionMutationId"::text, d."promotionExpectedWorkRevision"::int4, d."promotionFinalStatus"::text, to_char((d."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."lastActivityAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."promotedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((d."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_draft_collaboration_room" AS d INNER JOIN public."creator_work" AS w ON w."id" = d."workId" WHERE d."roomId" = $1::text AND d."ownerUserId" = $2::text AND w."deletedAt" IS NULL LIMIT 1"#;
const LOCK_DRAFT_ROOM_BY_WORK_FOR_UPDATE_SQL: &str = r#"SELECT "roomId"::text, "draftDocumentId"::text, "ownerUserId"::text, "workId"::text, "status"::text, "graphRevision"::int4, "initialSnapshotByteLength"::int4, "provisionIntent"::text, "provisionMutationId"::text, "promotionMutationId"::text, "promotionExpectedWorkRevision"::int4, "promotionFinalStatus"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastActivityAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("promotedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_draft_collaboration_room" WHERE "workId" = $1::text LIMIT 1 FOR UPDATE"#;
const INSERT_DRAFT_ROOM_SQL: &str = r#"INSERT INTO public."creator_draft_collaboration_room" ("roomId", "draftDocumentId", "ownerUserId", "workId", "status", "graphRevision", "initialSnapshotByteLength", "provisionIntent", "provisionMutationId", "createdAt", "lastActivityAt", "expiresAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, 'active', 0, $5::int4, $6::text, $7::text, now(), now(), $8::text::timestamptz, now()) RETURNING "roomId"::text, "draftDocumentId"::text, "ownerUserId"::text, "workId"::text, "status"::text, "graphRevision"::int4, "initialSnapshotByteLength"::int4, "provisionIntent"::text, "provisionMutationId"::text, "promotionMutationId"::text, "promotionExpectedWorkRevision"::int4, "promotionFinalStatus"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastActivityAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("promotedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const PROMOTE_DRAFT_ROOM_SQL: &str = r#"UPDATE public."creator_draft_collaboration_room" SET "status" = 'promoted', "graphRevision" = $2::int4, "promotionMutationId" = $3::text, "promotionExpectedWorkRevision" = $4::int4, "promotionFinalStatus" = $5::text, "promotedAt" = now(), "lastActivityAt" = GREATEST("lastActivityAt", now()), "expiresAt" = GREATEST("expiresAt", now() + interval '1 second'), "updatedAt" = now() WHERE "roomId" = $1::text AND "status" = 'active' RETURNING "roomId"::text, "draftDocumentId"::text, "ownerUserId"::text, "workId"::text, "status"::text, "graphRevision"::int4, "initialSnapshotByteLength"::int4, "provisionIntent"::text, "provisionMutationId"::text, "promotionMutationId"::text, "promotionExpectedWorkRevision"::int4, "promotionFinalStatus"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("lastActivityAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("promotedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const PROMOTE_WORK_VISIBILITY_SQL: &str = r#"UPDATE public."creator_work" SET "status" = $2::text, "hidden" = false, "revision" = "revision" + 1, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "deletedAt" IS NULL AND "revision" = $3::int4 RETURNING "revision"::int4, to_char("updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone)]
pub struct ProvisionDraftRoomInput {
    pub room_id: String,
    pub draft_document_id: String,
    pub title: String,
    pub initial_snapshot_byte_length: i32,
    pub provision_intent: String,
    pub provision_mutation_id: String,
    pub expires_at_iso: String,
}

#[derive(Debug, Clone)]
pub struct PromoteDraftRoomInput {
    pub work_id: String,
    pub graph_revision: i32,
    pub promotion_mutation_id: String,
    pub expected_work_revision: i32,
    pub final_status: String,
}

pub fn is_valid_provision_intent(raw: &str) -> bool {
    matches!(raw, "share-link" | "invite-member" | "cloud-save")
}

pub fn is_valid_draft_room_id(raw: &str) -> bool {
    raw.strip_prefix("draft-room_").is_some_and(is_uuid_v1_to_v8)
}

pub fn is_valid_draft_document_id(raw: &str) -> bool {
    raw.strip_prefix("draft_").is_some_and(is_uuid_v1_to_v8)
}

fn decode_draft_room_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "roomId": row.try_get::<_, String>(0).map_err(decode_err)?,
        "draftDocumentId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "ownerUserId": row.try_get::<_, String>(2).map_err(decode_err)?,
        "workId": row.try_get::<_, String>(3).map_err(decode_err)?,
        "status": row.try_get::<_, String>(4).map_err(decode_err)?,
        "graphRevision": row.try_get::<_, i32>(5).map_err(decode_err)?,
        "initialSnapshotByteLength": row.try_get::<_, i32>(6).map_err(decode_err)?,
        "provisionIntent": row.try_get::<_, String>(7).map_err(decode_err)?,
        "provisionMutationId": row.try_get::<_, String>(8).map_err(decode_err)?,
        "promotionMutationId": row.try_get::<_, Option<String>>(9).map_err(decode_err)?,
        "promotionExpectedWorkRevision": row.try_get::<_, Option<i32>>(10).map_err(decode_err)?,
        "promotionFinalStatus": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(12).map_err(decode_err)?,
        "lastActivityAt": row.try_get::<_, String>(13).map_err(decode_err)?,
        "expiresAt": row.try_get::<_, String>(14).map_err(decode_err)?,
        "promotedAt": row.try_get::<_, Option<String>>(15).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(16).map_err(decode_err)?,
    }))
}

pub fn provision_draft_room(
    pool: &PgRwPool,
    actor_id: &str,
    input: ProvisionDraftRoomInput,
) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let title = normalize_non_empty_text(&input.title, MAX_WORK_TITLE_CHARS, INVALID_INPUT_MSG)?;
    let expires_at = require_iso8601_utc(&input.expires_at_iso, INVALID_INPUT_MSG)?;
    if !is_valid_draft_room_id(&input.room_id)
        || !is_valid_draft_document_id(&input.draft_document_id)
        || !is_valid_provision_intent(&input.provision_intent)
        || !is_uuid_v1_to_v8(&input.provision_mutation_id)
        || !(0..=MAX_DRAFT_SNAPSHOT_BYTES).contains(&input.initial_snapshot_byte_length)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let work_id = random_uuid_v4();
    let empty_arr = json!([]);
    let empty_obj = crate::http_types::json_empty_object();
    let baseline_snap = json!({
        "titleId": Value::Null, "title": title, "description": "", "cover": "",
        "tags": [], "format": "cuttoon", "pages": [], "doc": {}, "status": "draft",
        "seriesId": Value::Null, "episodeNo": Value::Null, "challengeId": Value::Null, "remixFromId": Value::Null,
    });
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            if let Some(existing) = tx
                .query_opt(SELECT_DRAFT_ROOM_BY_OWNER_DRAFT_SQL, &[&actor, &input.draft_document_id])
                .await
                .map_err(map_creator_pg_error)?
            {
                let prev_mut: String = existing.try_get(8).map_err(decode_err)?;
                let prev_intent: String = existing.try_get(7).map_err(decode_err)?;
                if prev_mut == input.provision_mutation_id && prev_intent == input.provision_intent {
                    return decode_draft_room_row(&existing);
                }
                return Err(conflict_with_code(ERR_CODE_IDEMPOTENCY_CONFLICT, IDEMPOTENCY_CONFLICT_MSG));
            }
            let _ = tx.query_one(INSERT_WORK_SQL, &[
                &work_id, &actor, &Option::<String>::None, &title, &"", &"", &empty_arr,
                &"cuttoon", &empty_arr, &empty_obj, &"draft", &true, &Option::<String>::None,
                &Option::<i32>::None, &Option::<String>::None, &Option::<String>::None,
            ]).await.map_err(map_creator_pg_error)?;
            tx.execute(INSERT_REVISION_SQL, &[&work_id, &1_i32, &baseline_snap, &Option::<i32>::None])
                .await.map_err(map_creator_pg_error)?;
            let row = tx.query_one(INSERT_DRAFT_ROOM_SQL, &[
                &input.room_id, &input.draft_document_id, &actor, &work_id,
                &input.initial_snapshot_byte_length, &input.provision_intent,
                &input.provision_mutation_id, &expires_at,
            ]).await.map_err(|err| {
                if unique_violation_constraint(&err).is_some() {
                    conflict_with_code(ERR_CODE_DUPLICATE_CONFLICT, CONFLICT_MSG)
                } else {
                    map_creator_pg_error(err)
                }
            })?;
            decode_draft_room_row(&row)
        })
    });
    if let Ok(ref val) = res {
        if let Some(created_wid) = val.get("workId").and_then(Value::as_str) {
            crate::routes::studio_stroke_access::invalidate_work_access(created_wid);
        }
    }
    res
}

pub fn get_draft_room_by_work(pool: &PgRwPool, actor_id: &str, work_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, DRAFT_ROOM_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(SELECT_DRAFT_ROOM_BY_WORK_CLIENT_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(DRAFT_ROOM_NOT_FOUND_MSG.to_string()));
            };
            decode_draft_room_row(&row)
        })
    })
}

pub fn get_draft_room_by_room_id(pool: &PgRwPool, actor_id: &str, room_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let rid = normalize_id(room_id, MAX_ID_UTF16_LEN, DRAFT_ROOM_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(SELECT_DRAFT_ROOM_BY_ROOM_ID_CLIENT_SQL, &[&rid, &actor]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(DRAFT_ROOM_NOT_FOUND_MSG.to_string()));
            };
            decode_draft_room_row(&row)
        })
    })
}

pub fn promote_draft_room(pool: &PgRwPool, actor_id: &str, input: PromoteDraftRoomInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, DRAFT_ROOM_NOT_FOUND_MSG)?;
    let mut_id = normalize_id(&input.promotion_mutation_id, MAX_MUTATION_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if !is_uuid_v1_to_v8(&mut_id)
        || input.graph_revision < 1
        || input.expected_work_revision < 1
        || !is_valid_work_status(&input.final_status)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let wid_inv = wid.clone();
    let res = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let Some(room_row) = tx.query_opt(LOCK_DRAFT_ROOM_BY_WORK_FOR_UPDATE_SQL, &[&wid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(DRAFT_ROOM_NOT_FOUND_MSG.to_string()));
            };
            let status: String = room_row.try_get(4).map_err(decode_err)?;
            if status == "promoted" {
                let prev_mut: Option<String> = room_row.try_get(9).map_err(decode_err)?;
                let prev_rev: Option<i32> = room_row.try_get(10).map_err(decode_err)?;
                let prev_final: Option<String> = room_row.try_get(11).map_err(decode_err)?;
                if prev_mut.as_deref() == Some(mut_id.as_str())
                    && prev_rev == Some(input.expected_work_revision)
                    && prev_final.as_deref() == Some(input.final_status.as_str())
                {
                    return decode_draft_room_row(&room_row);
                }
                return Err(conflict_with_code(ERR_CODE_IDEMPOTENCY_CONFLICT, IDEMPOTENCY_CONFLICT_MSG));
            }
            if work.revision != input.expected_work_revision || work.is_deleted {
                return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG));
            }
            let room_id: String = room_row.try_get(0).map_err(decode_err)?;
            if tx.query_opt(PROMOTE_WORK_VISIBILITY_SQL, &[&wid, &input.final_status, &input.expected_work_revision]).await.map_err(map_creator_pg_error)?.is_none() {
                return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG));
            }
            let promoted = tx.query_one(PROMOTE_DRAFT_ROOM_SQL, &[
                &room_id, &input.graph_revision, &mut_id, &input.expected_work_revision, &input.final_status,
            ]).await.map_err(map_creator_pg_error)?;
            decode_draft_room_row(&promoted)
        })
    });
    if res.is_ok() {
        crate::routes::studio_stroke_access::invalidate_work_access(&wid_inv);
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_lock_free_read_sql, assert_naive_utc_sql, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
        assert_tz_utc_to_char,
    };

    const ALL_SQL: [(&str, usize); 7] = [
        (SELECT_DRAFT_ROOM_BY_OWNER_DRAFT_SQL, 2),
        (SELECT_DRAFT_ROOM_BY_WORK_CLIENT_SQL, 2),
        (SELECT_DRAFT_ROOM_BY_ROOM_ID_CLIENT_SQL, 2),
        (LOCK_DRAFT_ROOM_BY_WORK_FOR_UPDATE_SQL, 1),
        (INSERT_DRAFT_ROOM_SQL, 8),
        (PROMOTE_DRAFT_ROOM_SQL, 5),
        (PROMOTE_WORK_VISIBILITY_SQL, 3),
    ];

    #[test]
    fn enforces_zero_ddl_timestamp_separation_and_draft_id_rules() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        assert_lock_free_read_sql(SELECT_DRAFT_ROOM_BY_WORK_CLIENT_SQL);
        assert_lock_free_read_sql(SELECT_DRAFT_ROOM_BY_ROOM_ID_CLIENT_SQL);
        assert_tz_utc_to_char(SELECT_DRAFT_ROOM_BY_WORK_CLIENT_SQL, r#""expiresAt""#);
        assert_tz_utc_to_char(SELECT_DRAFT_ROOM_BY_ROOM_ID_CLIENT_SQL, r#""expiresAt""#);
        assert_tz_utc_to_char(PROMOTE_DRAFT_ROOM_SQL, r#""promotedAt""#);
        assert_naive_utc_sql(PROMOTE_WORK_VISIBILITY_SQL);
        assert!(is_valid_draft_room_id(&format!("draft-room_{}", random_uuid_v4())));
        assert!(!is_valid_draft_room_id("room_bad"));
        assert!(is_valid_draft_document_id(&format!("draft_{}", random_uuid_v4())));
        assert!(!is_valid_draft_document_id("draft-room_123"));
        assert!(is_valid_provision_intent("cloud-save"));
        assert!(!is_valid_provision_intent("unknown"));
    }
}
