#![forbid(unsafe_code)]
//! 조직 세계관 생성·변경 커맨드(`0140`) 쓰기 경로 — `pg_advisory_xact_lock(173205, 1103)` 직렬화.

use serde_json::{json, Map, Value};

use crate::crypto::{constant_time_eq, random_uuid_v4};
use crate::pg_rw::production_collaboration::worldviews::{
    canonical_digest_hex, decode_err, is_valid_uuid_lower, map_pg_err, normalize_perm,
    org_role_permission, perm_at_least, quota_err, resolve_worldview_permission, trim_bounded,
    WorldviewCommandInput, BAD_REQ_MSG, LIMIT_CHARS_PER_WORLDVIEW, LIMIT_LINKS_PER_WORLDVIEW,
    LIMIT_WORLDVIEWS_PER_ORG, LOGIN_REQUIRED_MSG, ORG_NOT_FOUND_MSG, SELECT_ORG_ROLE_SQL,
    SELECT_OWNED_WORK_PERM_SQL, WORLDVIEW_ADVISORY_LOCK_SQL, WORLDVIEW_NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub(crate) const SELECT_ACTIVE_USER_SHARE_SQL: &str =
    r#"SELECT id::text FROM public."user" WHERE id = $1::text AND status = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL FOR SHARE"#;
pub(crate) const SELECT_WORK_OWNER_FOR_SHARE_SQL: &str =
    r#"SELECT "userId"::text, COALESCE(title, '작품')::text FROM public.creator_work WHERE id = $1::text AND "deletedAt" IS NULL LIMIT 1 FOR SHARE"#;
const SELECT_WORLDVIEW_LOCK_SQL: &str = r#"SELECT w.id::text, w.revision
FROM public.org_worldview w
WHERE w.id = $1::text AND w.organization_id = $2::text
FOR UPDATE OF w"#;
const COUNT_WORLDVIEWS_SQL: &str =
    "SELECT count(*)::bigint FROM public.org_worldview WHERE organization_id = $1::text";
const INSERT_WORLDVIEW_SQL: &str = r#"INSERT INTO public.org_worldview(id, organization_id, title, summary, created_by)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text)"#;
const UPDATE_WORLDVIEW_META_SQL: &str =
    "UPDATE public.org_worldview SET title = $2::text, summary = $3::text WHERE id = $1::text";
const BUMP_WORLDVIEW_REV_SQL: &str =
    "UPDATE public.org_worldview SET revision = $2::integer, updated_at = now() WHERE id = $1::text";
const COUNT_CHARACTERS_SQL: &str =
    "SELECT count(*)::bigint FROM public.org_worldview_character WHERE worldview_id = $1::text";
const INSERT_CHARACTER_SQL: &str = r#"INSERT INTO public.org_worldview_character
  (id, worldview_id, name, role_title, faction, description, created_by)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text)"#;
const UPDATE_CHARACTER_SQL: &str = r#"UPDATE public.org_worldview_character
SET name = $2::text, role_title = $3::text, faction = $4::text, description = $5::text,
    revision = revision + 1, updated_at = now()
WHERE id = $1::text AND worldview_id = $6::text"#;
const DELETE_CHARACTER_SQL: &str =
    "DELETE FROM public.org_worldview_character WHERE id = $1::text AND worldview_id = $2::text RETURNING name::text";
const SELECT_WORK_LINK_EXISTS_SQL: &str =
    "SELECT 1 FROM public.org_worldview_work_link WHERE worldview_id = $1::text AND work_id = $2::text LIMIT 1";
const COUNT_WORK_LINKS_SQL: &str =
    "SELECT count(*)::bigint FROM public.org_worldview_work_link WHERE worldview_id = $1::text";
const INSERT_WORK_LINK_SQL: &str = r#"INSERT INTO public.org_worldview_work_link(worldview_id, work_id, permission, linked_by)
VALUES ($1::text, $2::text, $3::text, $4::text)"#;
const UPDATE_WORK_LINK_PERM_SQL: &str =
    "UPDATE public.org_worldview_work_link SET permission = $3::text WHERE worldview_id = $1::text AND work_id = $2::text";
const DELETE_WORK_LINK_SQL: &str =
    "DELETE FROM public.org_worldview_work_link WHERE worldview_id = $1::text AND work_id = $2::text RETURNING work_id::text";
const SELECT_CHANGE_APPROVAL_SQL: &str =
    "SELECT (approved_at IS NOT NULL) FROM public.org_worldview_change WHERE id = $1::text AND worldview_id = $2::text LIMIT 1";
const APPROVE_CHANGE_SQL: &str =
    "UPDATE public.org_worldview_change SET approved_by = $2::text, approved_at = now() WHERE id = $1::text";
const INSERT_CHANGE_SQL: &str = r#"INSERT INTO public.org_worldview_change(id, worldview_id, actor_user_id, action, summary)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text)"#;
const SELECT_RECEIPT_SQL: &str = r#"SELECT request_digest::text, response, organization_id::text
FROM public.production_organization_receipt
WHERE actor_user_id = $1::text AND mutation_id = $2::text::uuid
LIMIT 1"#;
const INSERT_RECEIPT_SQL: &str = r#"INSERT INTO public.production_organization_receipt
  (actor_user_id, mutation_id, organization_id, request_digest, response)
VALUES ($1::text, $2::text::uuid, $3::text, $4::text, $5::jsonb)"#;
const INSERT_AUDIT_SQL: &str = r#"INSERT INTO public.production_organization_audit
  (organization_id, actor_user_id, action, target_id, revision)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::integer)"#;

fn normalize_command(
    mut cmd: WorldviewCommandInput,
) -> Result<(String, i32, Value, &'static str, WorldviewCommandInput), PgRwError> {
    let (mut_id, rev, need, payload) = match &mut cmd {
        WorldviewCommandInput::UpdateWorldview { mutation_id, expected_revision, title, summary } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *title = trim_bounded(title, 1, 60)?;
            *summary = trim_bounded(summary, 0, 1_000)?;
            let val = json!({ "type": "update-worldview", "mutationId": mutation_id, "expectedRevision": expected_revision, "title": title, "summary": summary });
            (mutation_id.clone(), *expected_revision, "edit", val)
        }
        WorldviewCommandInput::AddCharacter { mutation_id, expected_revision, name, role_title, faction, description } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *name = trim_bounded(name, 1, 60)?;
            *role_title = trim_bounded(role_title, 0, 60)?;
            *faction = trim_bounded(faction, 0, 60)?;
            *description = trim_bounded(description, 0, 2_000)?;
            let val = json!({ "type": "add-character", "mutationId": mutation_id, "expectedRevision": expected_revision, "name": name, "roleTitle": role_title, "faction": faction, "description": description });
            (mutation_id.clone(), *expected_revision, "edit", val)
        }
        WorldviewCommandInput::UpdateCharacter { mutation_id, expected_revision, character_id, name, role_title, faction, description } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *character_id = trim_bounded(character_id, 1, 160)?;
            *name = trim_bounded(name, 1, 60)?;
            *role_title = trim_bounded(role_title, 0, 60)?;
            *faction = trim_bounded(faction, 0, 60)?;
            *description = trim_bounded(description, 0, 2_000)?;
            let val = json!({ "type": "update-character", "mutationId": mutation_id, "expectedRevision": expected_revision, "characterId": character_id, "name": name, "roleTitle": role_title, "faction": faction, "description": description });
            (mutation_id.clone(), *expected_revision, "edit", val)
        }
        WorldviewCommandInput::RemoveCharacter { mutation_id, expected_revision, character_id } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *character_id = trim_bounded(character_id, 1, 160)?;
            let val = json!({ "type": "remove-character", "mutationId": mutation_id, "expectedRevision": expected_revision, "characterId": character_id });
            (mutation_id.clone(), *expected_revision, "edit", val)
        }
        WorldviewCommandInput::LinkWork { mutation_id, expected_revision, work_id, permission } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *work_id = trim_bounded(work_id, 1, 160)?;
            *permission = normalize_perm(permission).ok_or_else(|| PgRwError::BadRequest(BAD_REQ_MSG.into()))?.into();
            let val = json!({ "type": "link-work", "mutationId": mutation_id, "expectedRevision": expected_revision, "workId": work_id, "permission": permission });
            (mutation_id.clone(), *expected_revision, "approve", val)
        }
        WorldviewCommandInput::UnlinkWork { mutation_id, expected_revision, work_id } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *work_id = trim_bounded(work_id, 1, 160)?;
            let val = json!({ "type": "unlink-work", "mutationId": mutation_id, "expectedRevision": expected_revision, "workId": work_id });
            (mutation_id.clone(), *expected_revision, "approve", val)
        }
        WorldviewCommandInput::SetWorkPermission { mutation_id, expected_revision, work_id, permission } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *work_id = trim_bounded(work_id, 1, 160)?;
            *permission = normalize_perm(permission).ok_or_else(|| PgRwError::BadRequest(BAD_REQ_MSG.into()))?.into();
            let val = json!({ "type": "set-work-permission", "mutationId": mutation_id, "expectedRevision": expected_revision, "workId": work_id, "permission": permission });
            (mutation_id.clone(), *expected_revision, "approve", val)
        }
        WorldviewCommandInput::ApproveChange { mutation_id, expected_revision, change_id } => {
            *mutation_id = mutation_id.trim().to_ascii_lowercase();
            *change_id = trim_bounded(change_id, 1, 160)?;
            let val = json!({ "type": "approve-change", "mutationId": mutation_id, "expectedRevision": expected_revision, "changeId": change_id });
            (mutation_id.clone(), *expected_revision, "approve", val)
        }
    };
    if !is_valid_uuid_lower(&mut_id) || rev < 0 {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    Ok((mut_id, rev, payload, need, cmd))
}

fn flat_request_value(org_id: &str, worldview_id: Option<&str>, cmd: Value) -> Value {
    let mut map = match cmd {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    map.insert("organizationId".into(), json!(org_id));
    if let Some(wv_id) = worldview_id {
        map.insert("worldviewId".into(), json!(wv_id));
    }
    Value::Object(map)
}

pub fn create_worldview(
    pool: &PgRwPool,
    actor_id: &str,
    org_id: &str,
    mutation_id: &str,
    title: &str,
    summary: &str,
) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    let org = trim_bounded(org_id, 1, 160)?;
    let mut_id = mutation_id.trim().to_ascii_lowercase();
    if !is_valid_uuid_lower(&mut_id) {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let clean_title = trim_bounded(title, 1, 60)?;
    let clean_summary = trim_bounded(summary, 0, 1_000)?;
    let digest = canonical_digest_hex(&json!({
        "type": "create-worldview",
        "organizationId": org,
        "title": clean_title,
        "summary": clean_summary,
        "mutationId": mut_id,
    }));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.execute(WORLDVIEW_ADVISORY_LOCK_SQL, &[]).await.map_err(map_pg_err)?;
            if tx.query_opt(SELECT_ACTIVE_USER_SHARE_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            let role: String = tx
                .query_opt(SELECT_ORG_ROLE_SQL, &[&org, &actor])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::NotFound(ORG_NOT_FOUND_MSG.into()))?
                .try_get(0)
                .map_err(decode_err)?;
            if !perm_at_least(org_role_permission(&role), "edit") {
                return Err(PgRwError::Forbidden("세계관을 만들 권한이 없습니다.".into()));
            }
            if let Some(r) = tx.query_opt(SELECT_RECEIPT_SQL, &[&actor, &mut_id]).await.map_err(map_pg_err)? {
                let stored_digest: String = r.try_get(0).map_err(decode_err)?;
                let response: Value = r.try_get(1).map_err(decode_err)?;
                let receipt_org: String = r.try_get(2).map_err(decode_err)?;
                if tx.query_opt(SELECT_ORG_ROLE_SQL, &[&receipt_org, &actor]).await.map_err(map_pg_err)?.is_none() {
                    return Err(PgRwError::NotFound(ORG_NOT_FOUND_MSG.into()));
                }
                if !constant_time_eq(stored_digest.as_bytes(), digest.as_bytes()) {
                    return Err(PgRwError::Conflict {
                        code: Some("idempotency_key_reuse".into()),
                        message: "같은 요청 ID의 내용이 다릅니다.".into(),
                        details: None,
                    });
                }
                return Ok(response);
            }
            let count: i64 = tx.query_one(COUNT_WORLDVIEWS_SQL, &[&org]).await.map_err(map_pg_err)?.try_get(0).map_err(decode_err)?;
            if count >= LIMIT_WORLDVIEWS_PER_ORG as i64 {
                return Err(quota_err("worldviews", count, LIMIT_WORLDVIEWS_PER_ORG));
            }
            let wv_id = random_uuid_v4();
            let change_id = random_uuid_v4();
            let change_summary = format!("세계관 “{clean_title}”을(를) 만들었어요.");
            tx.execute(INSERT_WORLDVIEW_SQL, &[&wv_id, &org, &clean_title, &clean_summary, &actor]).await.map_err(map_pg_err)?;
            tx.execute(INSERT_CHANGE_SQL, &[&change_id, &wv_id, &actor, &"worldview-created", &change_summary]).await.map_err(map_pg_err)?;
            let result = json!({ "organizationId": org, "worldviewId": wv_id, "revision": 0, "changeId": change_id });
            tx.execute(INSERT_RECEIPT_SQL, &[&actor, &mut_id, &org, &digest, &result]).await.map_err(map_pg_err)?;
            tx.execute(INSERT_AUDIT_SQL, &[&org, &actor, &"org-worldview.created", &wv_id, &0_i32]).await.map_err(map_pg_err)?;
            Ok(result)
        })
    })
}

pub fn run_worldview_command(
    pool: &PgRwPool,
    actor_id: &str,
    org_id: &str,
    worldview_id: &str,
    input: WorldviewCommandInput,
) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    let org = trim_bounded(org_id, 1, 160)?;
    let wv_id = trim_bounded(worldview_id, 1, 160)?;
    let (mut_id, expected_rev, cmd_json, need, cmd) = normalize_command(input)?;
    let digest = canonical_digest_hex(&flat_request_value(&org, Some(&wv_id), cmd_json));
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.execute(WORLDVIEW_ADVISORY_LOCK_SQL, &[]).await.map_err(map_pg_err)?;
            if tx.query_opt(SELECT_ACTIVE_USER_SHARE_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            let role: Option<String> = tx.query_opt(SELECT_ORG_ROLE_SQL, &[&org, &actor]).await.map_err(map_pg_err)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?;
            let work_perm: Option<String> = tx.query_opt(SELECT_OWNED_WORK_PERM_SQL, &[&wv_id, &actor]).await.map_err(map_pg_err)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?;
            let perm = resolve_worldview_permission(role.as_deref(), work_perm.as_deref()).ok_or_else(|| PgRwError::NotFound(WORLDVIEW_NOT_FOUND_MSG.into()))?;
            if !perm_at_least(Some(perm), need) {
                return Err(PgRwError::Forbidden("세계관 권한이 부족합니다.".into()));
            }
            let wv_row = tx.query_opt(SELECT_WORLDVIEW_LOCK_SQL, &[&wv_id, &org]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(WORLDVIEW_NOT_FOUND_MSG.into()))?;
            let current_rev: i32 = wv_row.try_get(1).map_err(decode_err)?;
            if let Some(r) = tx.query_opt(SELECT_RECEIPT_SQL, &[&actor, &mut_id]).await.map_err(map_pg_err)? {
                let stored_digest: String = r.try_get(0).map_err(decode_err)?;
                let response: Value = r.try_get(1).map_err(decode_err)?;
                let receipt_org: String = r.try_get(2).map_err(decode_err)?;
                if tx.query_opt(SELECT_ORG_ROLE_SQL, &[&receipt_org, &actor]).await.map_err(map_pg_err)?.is_none() {
                    return Err(PgRwError::NotFound(ORG_NOT_FOUND_MSG.into()));
                }
                if !constant_time_eq(stored_digest.as_bytes(), digest.as_bytes()) {
                    return Err(PgRwError::Conflict { code: Some("idempotency_key_reuse".into()), message: "같은 요청 ID의 내용이 다릅니다.".into(), details: None });
                }
                return Ok(response);
            }
            if current_rev != expected_rev {
                return Err(PgRwError::Conflict {
                    code: Some("org_worldview_revision_conflict".into()),
                    message: "다른 변경이 있습니다. 새로고침 후 다시 확인해주세요.".into(),
                    details: Some(json!({ "currentRevision": current_rev })),
                });
            }
            let mut char_id_out: Option<String> = None;
            let (action, summary, audit_action, target_id) = match cmd {
                WorldviewCommandInput::UpdateWorldview { title, summary, .. } => {
                    tx.execute(UPDATE_WORLDVIEW_META_SQL, &[&wv_id, &title, &summary]).await.map_err(map_pg_err)?;
                    ("worldview-updated", format!("세계관 제목·설명을 “{title}”(으)로 바꿨어요."), "org-worldview.update-worldview", wv_id.clone())
                }
                WorldviewCommandInput::AddCharacter { name, role_title, faction, description, .. } => {
                    let count: i64 = tx.query_one(COUNT_CHARACTERS_SQL, &[&wv_id]).await.map_err(map_pg_err)?.try_get(0).map_err(decode_err)?;
                    if count >= LIMIT_CHARS_PER_WORLDVIEW as i64 { return Err(quota_err("characters", count, LIMIT_CHARS_PER_WORLDVIEW)); }
                    let cid = random_uuid_v4();
                    tx.execute(INSERT_CHARACTER_SQL, &[&cid, &wv_id, &name, &role_title, &faction, &description, &actor]).await.map_err(map_pg_err)?;
                    char_id_out = Some(cid.clone());
                    ("character-added", format!("캐릭터 “{name}”을(를) 추가했어요."), "org-worldview.add-character", cid)
                }
                WorldviewCommandInput::UpdateCharacter { character_id, name, role_title, faction, description, .. } => {
                    if tx.execute(UPDATE_CHARACTER_SQL, &[&character_id, &name, &role_title, &faction, &description, &wv_id]).await.map_err(map_pg_err)? == 0 {
                        return Err(PgRwError::NotFound("캐릭터를 찾을 수 없습니다.".into()));
                    }
                    ("character-updated", format!("캐릭터 “{name}”을(를) 고쳤어요."), "org-worldview.update-character", character_id)
                }
                WorldviewCommandInput::RemoveCharacter { character_id, .. } => {
                    let removed = tx.query_opt(DELETE_CHARACTER_SQL, &[&character_id, &wv_id]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound("캐릭터를 찾을 수 없습니다.".into()))?;
                    let rname: String = removed.try_get(0).map_err(decode_err)?;
                    ("character-removed", format!("캐릭터 “{rname}”을(를) 지웠어요."), "org-worldview.remove-character", character_id)
                }
                WorldviewCommandInput::LinkWork { work_id, permission, .. } => {
                    let work = tx.query_opt(SELECT_WORK_OWNER_FOR_SHARE_SQL, &[&work_id]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound("작품을 찾을 수 없습니다.".into()))?;
                    let owner: String = work.try_get(0).map_err(decode_err)?;
                    let work_title: String = work.try_get(1).map_err(decode_err)?;
                    if owner != actor && !matches!(role.as_deref(), Some("owner" | "admin")) {
                        return Err(PgRwError::Forbidden("본인 작품만 연결할 수 있습니다.".into()));
                    }
                    if tx.query_opt(SELECT_WORK_LINK_EXISTS_SQL, &[&wv_id, &work_id]).await.map_err(map_pg_err)?.is_none() {
                        let count: i64 = tx.query_one(COUNT_WORK_LINKS_SQL, &[&wv_id]).await.map_err(map_pg_err)?.try_get(0).map_err(decode_err)?;
                        if count >= LIMIT_LINKS_PER_WORLDVIEW as i64 { return Err(quota_err("workLinks", count, LIMIT_LINKS_PER_WORLDVIEW)); }
                        tx.execute(INSERT_WORK_LINK_SQL, &[&wv_id, &work_id, &permission, &actor]).await.map_err(map_pg_err)?;
                    } else {
                        tx.execute(UPDATE_WORK_LINK_PERM_SQL, &[&wv_id, &work_id, &permission]).await.map_err(map_pg_err)?;
                    }
                    ("work-linked", format!("작품 “{work_title}”을(를) 연결했어요."), "org-worldview.link-work", work_id)
                }
                WorldviewCommandInput::UnlinkWork { work_id, .. } => {
                    if tx.query_opt(DELETE_WORK_LINK_SQL, &[&wv_id, &work_id]).await.map_err(map_pg_err)?.is_none() {
                        return Err(PgRwError::NotFound("연결된 작품을 찾을 수 없습니다.".into()));
                    }
                    ("work-unlinked", "작품 연결을 해제했어요.".into(), "org-worldview.unlink-work", work_id)
                }
                WorldviewCommandInput::SetWorkPermission { work_id, permission, .. } => {
                    if tx.execute(UPDATE_WORK_LINK_PERM_SQL, &[&wv_id, &work_id, &permission]).await.map_err(map_pg_err)? == 0 {
                        return Err(PgRwError::NotFound("연결된 작품을 찾을 수 없습니다.".into()));
                    }
                    let label = match permission.as_str() { "read" => "읽기", "edit" => "편집", _ => "승인" };
                    ("work-permission-changed", format!("작품 권한을 {label}(으)로 바꿨어요."), "org-worldview.set-work-permission", work_id)
                }
                WorldviewCommandInput::ApproveChange { change_id, .. } => {
                    let ch = tx.query_opt(SELECT_CHANGE_APPROVAL_SQL, &[&change_id, &wv_id]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound("변경 내역을 찾을 수 없습니다.".into()))?;
                    let approved: bool = ch.try_get(0).map_err(decode_err)?;
                    if approved {
                        return Err(PgRwError::Conflict { code: Some("already_approved".into()), message: "이미 승인된 변경입니다.".into(), details: None });
                    }
                    tx.execute(APPROVE_CHANGE_SQL, &[&change_id, &actor]).await.map_err(map_pg_err)?;
                    ("change-approved", "변경 내용을 승인했어요.".into(), "org-worldview.approve-change", change_id)
                }
            };
            let next_rev = current_rev.checked_add(1).ok_or_else(|| PgRwError::BadRequest(BAD_REQ_MSG.into()))?;
            tx.execute(BUMP_WORLDVIEW_REV_SQL, &[&wv_id, &next_rev]).await.map_err(map_pg_err)?;
            let change_id = random_uuid_v4();
            tx.execute(INSERT_CHANGE_SQL, &[&change_id, &wv_id, &actor, &action, &summary]).await.map_err(map_pg_err)?;
            let mut out = Map::new();
            out.insert("organizationId".into(), json!(org));
            out.insert("worldviewId".into(), json!(wv_id));
            out.insert("revision".into(), json!(next_rev));
            out.insert("changeId".into(), json!(change_id));
            if let Some(cid) = char_id_out { out.insert("characterId".into(), json!(cid)); }
            let result = Value::Object(out);
            tx.execute(INSERT_RECEIPT_SQL, &[&actor, &mut_id, &org, &digest, &result]).await.map_err(map_pg_err)?;
            tx.execute(INSERT_AUDIT_SQL, &[&org, &actor, &audit_action, &target_id, &next_rev]).await.map_err(map_pg_err)?;
            Ok(result)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::production_collaboration::worldviews::assert_sequential_placeholders;

    const WRITE_SQL: &[&str] = &[
        WORLDVIEW_ADVISORY_LOCK_SQL, SELECT_ACTIVE_USER_SHARE_SQL, SELECT_WORK_OWNER_FOR_SHARE_SQL,
        SELECT_WORLDVIEW_LOCK_SQL,
        COUNT_WORLDVIEWS_SQL, INSERT_WORLDVIEW_SQL, UPDATE_WORLDVIEW_META_SQL,
        BUMP_WORLDVIEW_REV_SQL, COUNT_CHARACTERS_SQL, INSERT_CHARACTER_SQL,
        UPDATE_CHARACTER_SQL, DELETE_CHARACTER_SQL, SELECT_WORK_LINK_EXISTS_SQL,
        COUNT_WORK_LINKS_SQL, INSERT_WORK_LINK_SQL, UPDATE_WORK_LINK_PERM_SQL,
        DELETE_WORK_LINK_SQL, SELECT_CHANGE_APPROVAL_SQL, APPROVE_CHANGE_SQL,
        INSERT_CHANGE_SQL, SELECT_RECEIPT_SQL, INSERT_RECEIPT_SQL, INSERT_AUDIT_SQL,
    ];

    #[test]
    fn write_sql_hygiene_advisory_lock_parity_and_placeholders() {
        assert_eq!(WORLDVIEW_ADVISORY_LOCK_SQL, "SELECT pg_advisory_xact_lock(173205, 1103)");
        let forbidden_ddl = ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP TRIGGER", "TRUNCATE", "REVOKE ", "GRANT "];
        for sql in WRITE_SQL {
            let up = sql.to_ascii_uppercase();
            for pat in forbidden_ddl { assert!(!up.contains(pat), "DDL {pat} found in {sql}"); }
            assert_sequential_placeholders(sql);
        }
        let flat = flat_request_value("org-1", Some("wv-1"), json!({"type": "update-worldview", "title": "t"}));
        assert_eq!(flat["organizationId"], "org-1");
        assert_eq!(flat["worldviewId"], "wv-1");
        assert_eq!(flat["type"], "update-worldview");
    }
}
