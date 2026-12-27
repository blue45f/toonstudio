#![forbid(unsafe_code)]
//! `0143` 교육 기관·반·초대 코드·구성원 관리 13개 엔드포인트 PG17 직접 읽기/쓰기 구현.
//!
//! - 교착 방지 락 순서: `education_class (SHARE)` -> `education_institution (SHARE)`
//!   -> `education_class_member (SHARE/UPDATE)` / `education_class_invite (UPDATE)`.
//! - 초대 사용 횟수 차감은 `usedCount < maxUses` 조건부 원자 `UPDATE`로 보호한다.
//! - 모든 응답 보기에서 `invite.codeHash`는 절대 반환하지 않는다.

use std::collections::HashSet;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};

use super::sql;
use super::{
    class_role_label, conflict_err, create_invite_code, decode_err, hash_invite_code,
    is_class_role, is_classroom_template_id, is_institution_kind, is_usable_id, map_edu_pg_error,
    nfkc_normalize, normalize_education_name, parse_canonical_iso_ms, require_class_access_client,
    require_class_client, require_class_instructor_client, require_class_instructor_tx,
    require_class_tx, require_institution_client, require_institution_tx, require_user_id_403,
    strict_js_int, ClassMemberRow, ClassRow, InstitutionRow, INSTITUTION_OWNER_ONLY_MSG,
    INVITE_DEFAULT_MAX_USES, INVITE_TTL_MS,
};

fn invite_view_from_row(row: &Row) -> Result<Value, PgRwError> {
    let id: String = row.try_get(0).map_err(decode_err)?;
    let class_id: String = row.try_get(1).map_err(decode_err)?;
    let role: String = row.try_get(2).map_err(decode_err)?;
    let expires_at: String = row.try_get(3).map_err(decode_err)?;
    let max_uses: i32 = row.try_get(4).map_err(decode_err)?;
    let used_count: i32 = row.try_get(5).map_err(decode_err)?;
    let revoked_at: Option<String> = row.try_get(6).map_err(decode_err)?;
    let created_at: String = row.try_get(7).map_err(decode_err)?;
    Ok(json!({
        "id": id,
        "classId": class_id,
        "role": role,
        "roleLabel": class_role_label(&role),
        "expiresAt": expires_at,
        "maxUses": max_uses,
        "usedCount": used_count,
        "revokedAt": revoked_at,
        "createdAt": created_at,
    }))
}

fn invite_expiry_iso(now_ms: u64) -> String {
    let ttl = u64::try_from(INVITE_TTL_MS).unwrap_or(30 * 24 * 60 * 60 * 1_000);
    format_iso8601_utc(now_ms.saturating_add(ttl))
}

async fn insert_unique_invite_tx(
    tx: &Transaction<'_>,
    class_id: &str,
    role: &str,
    actor_id: &str,
    expires_at_iso: &str,
    max_uses: i32,
    pending_hashes: &mut HashSet<String>,
) -> Result<(Value, String), PgRwError> {
    for _ in 0..32 {
        let code = create_invite_code();
        let code_hash = hash_invite_code(&code);
        if pending_hashes.contains(&code_hash) {
            continue;
        }
        let id = random_uuid_v4();
        let row = tx
            .query_opt(
                sql::INSERT_CLASS_INVITE_SQL,
                &[
                    &id,
                    &class_id,
                    &role,
                    &code_hash,
                    &actor_id,
                    &expires_at_iso,
                    &max_uses,
                ],
            )
            .await
            .map_err(map_edu_pg_error)?;
        if let Some(created) = row {
            pending_hashes.insert(code_hash);
            return Ok((invite_view_from_row(&created)?, code));
        }
    }
    Err(conflict_err("초대 코드를 발급하지 못했어요. 다시 시도해 주세요."))
}

/// 1. `POST /api/education/institutions` (HTTP 201)
pub fn create_institution(
    pool: &PgRwPool,
    actor_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let Some(map) = body.as_object() else {
        return Err(PgRwError::BadRequest("기관 정보가 올바르지 않아요.".into()));
    };
    let Some(name) = normalize_education_name(map.get("name")) else {
        return Err(PgRwError::BadRequest("기관 이름이 비어 있거나 너무 길어요.".into()));
    };
    let Some(kind) = map
        .get("kind")
        .and_then(Value::as_str)
        .filter(|k| is_institution_kind(k))
        .map(str::to_string)
    else {
        return Err(PgRwError::BadRequest("기관 종류가 올바르지 않아요.".into()));
    };
    let region: String = map
        .get("region")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().filter(|&c| c != '\0').take(40).collect())
        .unwrap_or_default();
    let contact_email: String = map
        .get("contactEmail")
        .and_then(Value::as_str)
        .map(|s| s.trim().chars().filter(|&c| c != '\0').take(160).collect())
        .unwrap_or_default();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let id = random_uuid_v4();
            let row = tx
                .query_one(
                    sql::INSERT_INSTITUTION_SQL,
                    &[&id, &name, &kind, &region, &contact_email, &actor],
                )
                .await
                .map_err(map_edu_pg_error)?;
            let institution = InstitutionRow::from_row(&row)?;
            Ok(json!({ "institution": institution.to_view() }))
        })
    })
}

/// 2. `GET /api/education/institutions` (HTTP 200, private no-store)
pub fn list_my_institutions(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let rows = client
                .query(sql::LIST_INSTITUTIONS_BY_OWNER_SQL, &[&actor])
                .await
                .map_err(map_edu_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(InstitutionRow::from_row(row)?.to_view());
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 3. `POST /api/education/institutions/:institutionId/classes` (HTTP 201)
pub fn create_class(
    pool: &PgRwPool,
    actor_id: &str,
    institution_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let inst_id = institution_id.to_string();
    let payload = body.clone();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let institution = require_institution_tx(tx, &inst_id).await?;
            if institution.owner_id != actor {
                return Err(PgRwError::Forbidden(INSTITUTION_OWNER_ONLY_MSG.into()));
            }
            if institution.status != "active" {
                return Err(conflict_err("이용이 정지된 기관이에요."));
            }
            let Some(map) = payload.as_object() else {
                return Err(PgRwError::BadRequest("반 정보가 올바르지 않아요.".into()));
            };
            let Some(name) = normalize_education_name(map.get("name")) else {
                return Err(PgRwError::BadRequest("반 이름이 비어 있거나 너무 길어요.".into()));
            };
            let template_id = map
                .get("templateId")
                .and_then(Value::as_str)
                .filter(|t| is_classroom_template_id(t))
                .unwrap_or("webtoon-foundation")
                .to_string();
            let description: String = map
                .get("description")
                .and_then(Value::as_str)
                .map(|s| s.trim().chars().filter(|&c| c != '\0').take(1200).collect())
                .unwrap_or_default();
            let id = random_uuid_v4();
            let row = tx
                .query_one(
                    sql::INSERT_CLASS_SQL,
                    &[
                        &id,
                        &institution.id,
                        &name,
                        &template_id,
                        &description,
                        &actor,
                    ],
                )
                .await
                .map_err(map_edu_pg_error)?;
            Ok(json!({ "class": ClassRow::from_row(&row)?.to_view() }))
        })
    })
}

/// 4. `GET /api/education/institutions/:institutionId/classes` (HTTP 200, private no-store)
pub fn list_classes(
    pool: &PgRwPool,
    actor_id: &str,
    institution_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let inst_id = institution_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let institution = require_institution_client(&client, &inst_id).await?;
            let rows = if institution.owner_id == actor {
                client
                    .query(sql::LIST_CLASSES_BY_INSTITUTION_OWNER_SQL, &[&institution.id])
                    .await
                    .map_err(map_edu_pg_error)?
            } else {
                client
                    .query(
                        sql::LIST_CLASSES_BY_INSTITUTION_MEMBER_SQL,
                        &[&institution.id, &actor],
                    )
                    .await
                    .map_err(map_edu_pg_error)?
            };
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(ClassRow::from_row(row)?.to_view());
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 5. `GET /api/education/classes/me` (HTTP 200, private no-store)
pub fn list_my_classes(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let rows = client
                .query(sql::LIST_MY_CLASSES_SQL, &[&actor])
                .await
                .map_err(map_edu_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let class_row = ClassRow::from_row(row)?;
                let institution_name: String = row.try_get(9).map_err(decode_err)?;
                let role: String = row.try_get(10).map_err(decode_err)?;
                items.push(json!({
                    "class": class_row.to_view(),
                    "institutionName": institution_name,
                    "role": role,
                }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 6. `POST /api/education/classes/:classId/invites` (HTTP 201, private no-store)
pub fn create_invite(
    pool: &PgRwPool,
    actor_id: &str,
    class_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let cid = class_id.to_string();
    let payload = body.clone();
    let expires_at_iso = invite_expiry_iso(unix_timestamp_ms());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let class_row = require_class_tx(tx, &cid).await?;
            require_class_instructor_tx(tx, &actor, &class_row).await?;
            if class_row.status != "active" {
                return Err(conflict_err("보관된 반에는 초대할 수 없어요."));
            }
            let role = payload
                .as_object()
                .and_then(|m| m.get("role"))
                .and_then(Value::as_str)
                .filter(|r| is_class_role(r))
                .unwrap_or("student")
                .to_string();
            let max_uses = payload
                .as_object()
                .and_then(|m| m.get("maxUses"))
                .and_then(strict_js_int)
                .filter(|&v| v > 0)
                .map(|v| v.min(1000) as i32)
                .unwrap_or(INVITE_DEFAULT_MAX_USES);
            let mut pending = HashSet::with_capacity(1);
            let (invite, code) = insert_unique_invite_tx(
                tx,
                &class_row.id,
                &role,
                &actor,
                &expires_at_iso,
                max_uses,
                &mut pending,
            )
            .await?;
            Ok(json!({ "invite": invite, "code": code }))
        })
    })
}

/// 7. `POST /api/education/classes/:classId/invites/students` (HTTP 201, private no-store)
pub fn create_student_invites(
    pool: &PgRwPool,
    actor_id: &str,
    class_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let cid = class_id.to_string();
    let payload = body.clone();
    let expires_at_iso = invite_expiry_iso(unix_timestamp_ms());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let class_row = require_class_tx(tx, &cid).await?;
            let (institution, _) = require_class_instructor_tx(tx, &actor, &class_row).await?;
            if class_row.status != "active" || institution.status != "active" {
                return Err(conflict_err("운영 중인 기관과 반에만 초대할 수 있어요."));
            }
            let count = payload
                .as_object()
                .filter(|m| m.len() == 1)
                .and_then(|m| m.get("count"))
                .and_then(strict_js_int)
                .filter(|&c| (1..=50).contains(&c))
                .ok_or_else(|| {
                    PgRwError::BadRequest(
                        "학생 수를 1명부터 50명 사이의 정수로 입력해 주세요.".into(),
                    )
                })? as usize;
            let mut pending = HashSet::with_capacity(count);
            let mut items = Vec::with_capacity(count);
            for _ in 0..count {
                let (invite, code) = insert_unique_invite_tx(
                    tx,
                    &class_row.id,
                    "student",
                    &actor,
                    &expires_at_iso,
                    1,
                    &mut pending,
                )
                .await?;
                items.push(json!({ "invite": invite, "code": code }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 8. `POST /api/education/classes/:classId/invites/:inviteId/revoke` (HTTP 200, private no-store)
pub fn revoke_invite(
    pool: &PgRwPool,
    actor_id: &str,
    class_id: &str,
    invite_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let cid = class_id.to_string();
    let inv_id = invite_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let class_row = require_class_tx(tx, &cid).await?;
            let (institution, _) = require_class_instructor_tx(tx, &actor, &class_row).await?;
            if class_row.status != "active" || institution.status != "active" || !is_usable_id(&inv_id) {
                return Err(PgRwError::NotFound("이 반의 초대 코드를 찾을 수 없어요.".into()));
            }
            let Some(row) = tx
                .query_opt(sql::REVOKE_CLASS_INVITE_SQL, &[&class_row.id, &inv_id])
                .await
                .map_err(map_edu_pg_error)?
            else {
                return Err(PgRwError::NotFound("이 반의 초대 코드를 찾을 수 없어요.".into()));
            };
            Ok(json!({ "invite": invite_view_from_row(&row)? }))
        })
    })
}

/// 9. `GET /api/education/classes/:classId/invites` (HTTP 200, private no-store)
pub fn list_invites(
    pool: &PgRwPool,
    actor_id: &str,
    class_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let cid = class_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let class_row = require_class_client(&client, &cid).await?;
            require_class_instructor_client(&client, &actor, &class_row).await?;
            let rows = client
                .query(sql::LIST_CLASS_INVITES_SQL, &[&class_row.id])
                .await
                .map_err(map_edu_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(invite_view_from_row(row)?);
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 10. `POST /api/education/classes/join` (HTTP 200, 원자적 `usedCount < maxUses` 차감)
pub fn join_class_with_invite(
    pool: &PgRwPool,
    actor_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let raw_code = body
        .as_object()
        .and_then(|m| m.get("code"))
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| PgRwError::BadRequest("초대 코드를 입력해 주세요.".into()))?;
    let normalized = nfkc_normalize(raw_code).trim().to_uppercase();
    let code_hash = hash_invite_code(&normalized);
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let Some(invite_row) = tx
                .query_opt(sql::SELECT_INVITE_BY_HASH_SQL, &[&code_hash])
                .await
                .map_err(map_edu_pg_error)?
            else {
                return Err(PgRwError::NotFound("초대 코드를 찾을 수 없어요.".into()));
            };
            let inv_id: String = invite_row.try_get(0).map_err(decode_err)?;
            let inv_class_id: String = invite_row.try_get(1).map_err(decode_err)?;
            let revoked: bool = invite_row.try_get(3).map_err(decode_err)?;
            let expired_lt: bool = invite_row.try_get(4).map_err(decode_err)?;
            let used_count: i32 = invite_row.try_get(5).map_err(decode_err)?;
            let max_uses: i32 = invite_row.try_get(6).map_err(decode_err)?;
            if revoked {
                return Err(conflict_err("취소된 초대 코드예요."));
            }
            if expired_lt {
                return Err(conflict_err("만료된 초대 코드예요."));
            }
            if used_count >= max_uses {
                return Err(conflict_err("사용 횟수를 다 쓴 초대 코드예요."));
            }

            // 전역 락 순서: class(SHARE) -> institution(SHARE) -> invite(UPDATE) -> member(UPSERT)
            let class_row = require_class_tx(tx, &inv_class_id).await?;
            if class_row.status != "active" {
                return Err(conflict_err("보관된 반에는 들어갈 수 없어요."));
            }
            if tx
                .query_opt(
                    sql::SELECT_ACTIVE_INSTITUTION_FOR_SHARE_SQL,
                    &[&class_row.institution_id],
                )
                .await
                .map_err(map_edu_pg_error)?
                .is_none()
            {
                return Err(conflict_err("이 초대 코드를 더 이상 사용할 수 없어요."));
            }
            let Some(locked_inv) = tx
                .query_opt(
                    sql::LOCK_INVITE_FOR_REDEEM_SQL,
                    &[&inv_id, &class_row.id, &code_hash],
                )
                .await
                .map_err(map_edu_pg_error)?
            else {
                return Err(conflict_err("이 초대 코드를 더 이상 사용할 수 없어요."));
            };
            let locked_role: String = locked_inv.try_get(2).map_err(decode_err)?;
            let locked_revoked: bool = locked_inv.try_get(3).map_err(decode_err)?;
            let locked_expired_le: bool = locked_inv.try_get(4).map_err(decode_err)?;
            let locked_used: i32 = locked_inv.try_get(5).map_err(decode_err)?;
            let locked_max: i32 = locked_inv.try_get(6).map_err(decode_err)?;
            if locked_revoked || locked_expired_le || locked_used >= locked_max {
                return Err(conflict_err("이 초대 코드를 더 이상 사용할 수 없어요."));
            }

            let new_member_id = random_uuid_v4();
            let member = if let Some(joined_row) = tx
                .query_opt(
                    sql::UPSERT_REDEEM_CLASS_MEMBER_SQL,
                    &[&new_member_id, &class_row.id, &actor, &locked_role],
                )
                .await
                .map_err(map_edu_pg_error)?
            {
                if tx
                    .query_opt(
                        sql::CONSUME_CLASS_INVITE_SQL,
                        &[&inv_id, &class_row.id, &code_hash],
                    )
                    .await
                    .map_err(map_edu_pg_error)?
                    .is_none()
                {
                    return Err(conflict_err("이 초대 코드를 더 이상 사용할 수 없어요."));
                }
                ClassMemberRow::from_row(&joined_row)?
            } else {
                let Some(existing_row) = tx
                    .query_opt(
                        sql::SELECT_CLASS_MEMBER_FOR_SHARE_SQL,
                        &[&class_row.id, &actor],
                    )
                    .await
                    .map_err(map_edu_pg_error)?
                else {
                    return Err(conflict_err("이 초대 코드를 더 이상 사용할 수 없어요."));
                };
                let existing = ClassMemberRow::from_row(&existing_row)?;
                if existing.status != "active" {
                    return Err(conflict_err("이 초대 코드를 더 이상 사용할 수 없어요."));
                }
                existing
            };

            if member.role == "student" {
                let open_rows = tx
                    .query(sql::LIST_OPEN_ASSIGNMENT_IDS_SQL, &[&class_row.id])
                    .await
                    .map_err(map_edu_pg_error)?;
                for open_row in &open_rows {
                    let assignment_id: String = open_row.try_get(0).map_err(decode_err)?;
                    let sub_id = random_uuid_v4();
                    tx.execute(
                        sql::INSERT_ASSIGNED_SUBMISSION_SQL,
                        &[&sub_id, &assignment_id, &actor],
                    )
                    .await
                    .map_err(map_edu_pg_error)?;
                }
            }
            Ok(json!({
                "class": class_row.to_view(),
                "member": member.to_view(),
            }))
        })
    })
}

/// 11. `GET /api/education/institutions/:institutionId/enrollment` (HTTP 200, private no-store)
pub fn enrollment(
    pool: &PgRwPool,
    actor_id: &str,
    institution_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let inst_id = institution_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let institution = require_institution_client(&client, &inst_id).await?;
            if institution.owner_id != actor {
                return Err(PgRwError::Forbidden(INSTITUTION_OWNER_ONLY_MSG.into()));
            }
            let Some(summary) = client
                .query_opt(sql::SELECT_INSTITUTION_ENROLLMENT_SQL, &[&institution.id, &actor])
                .await
                .map_err(map_edu_pg_error)?
            else {
                return Err(conflict_err("기관 운영 상태와 권한을 다시 확인해 주세요."));
            };
            let students: i64 = summary.try_get(0).map_err(decode_err)?;
            let memberships: i64 = summary.try_get(1).map_err(decode_err)?;
            let recorded_seats: i64 = summary.try_get(2).map_err(decode_err)?;
            Ok(json!({
                "institutionId": institution.id,
                "students": students,
                "memberships": memberships,
                "recordedSeats": recorded_seats,
            }))
        })
    })
}

/// 12. `POST /api/education/classes/:classId/members/:memberId/remove` (HTTP 200, private no-store)
pub fn remove_student(
    pool: &PgRwPool,
    actor_id: &str,
    class_id: &str,
    member_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let cid = class_id.to_string();
    let mid = member_id.to_string();
    let payload = body.clone();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let class_row = require_class_tx(tx, &cid).await?;
            let (institution, _) = require_class_instructor_tx(tx, &actor, &class_row).await?;
            let Some(map) = payload.as_object().filter(|m| m.len() == 2) else {
                return Err(PgRwError::BadRequest(
                    "제외할 학생과 참여 시각을 확인해 주세요.".into(),
                ));
            };
            let Some(student_id) = map
                .get("studentId")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty() && !s.contains('\0'))
            else {
                return Err(PgRwError::BadRequest(
                    "제외할 학생과 참여 시각을 확인해 주세요.".into(),
                ));
            };
            let Some(joined_at_iso) = map
                .get("joinedAt")
                .and_then(Value::as_str)
                .filter(|s| parse_canonical_iso_ms(s).is_some())
            else {
                return Err(PgRwError::BadRequest(
                    "제외할 학생과 참여 시각을 확인해 주세요.".into(),
                ));
            };
            if class_row.status != "active"
                || institution.status != "active"
                || !is_usable_id(&mid)
                || student_id == actor
                || institution.owner_id == student_id
            {
                return Err(conflict_err(
                    "반 구성원이나 권한이 바뀌었어요. 목록을 다시 확인해 주세요.",
                ));
            }
            let Some(updated) = tx
                .query_opt(
                    sql::REMOVE_STUDENT_MEMBER_SQL,
                    &[&class_row.id, &mid, &student_id, &joined_at_iso],
                )
                .await
                .map_err(map_edu_pg_error)?
            else {
                return Err(conflict_err(
                    "반 구성원이나 권한이 바뀌었어요. 목록을 다시 확인해 주세요.",
                ));
            };
            Ok(json!({ "member": ClassMemberRow::from_row(&updated)?.to_view() }))
        })
    })
}

/// 13. `GET /api/education/classes/:classId/members` (HTTP 200, private no-store)
pub fn list_class_members(
    pool: &PgRwPool,
    actor_id: &str,
    class_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let cid = class_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let class_row = require_class_client(&client, &cid).await?;
            let (institution, member) =
                require_class_access_client(&client, &actor, &class_row).await?;
            let manager =
                institution.owner_id == actor || member.as_ref().is_some_and(|m| m.role == "instructor");
            let active_pair = institution.status == "active" && class_row.status == "active";
            let rows = client
                .query(sql::LIST_CLASS_MEMBERS_SQL, &[&class_row.id])
                .await
                .map_err(map_edu_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let m = ClassMemberRow::from_row(row)?;
                if !manager && m.status != "active" {
                    continue;
                }
                let mut val = m.to_view();
                let can_remove = manager
                    && active_pair
                    && m.status == "active"
                    && m.role == "student"
                    && m.user_id != actor
                    && m.user_id != institution.owner_id;
                if let Value::Object(ref mut obj) = val {
                    obj.insert("canRemove".to_string(), json!(can_remove));
                }
                items.push(val);
            }
            Ok(json!({ "items": items }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guards_missing_auth_with_403_and_rejects_bad_class_id_sentinel() {
        assert_eq!(
            list_my_institutions_err(""),
            PgRwError::Forbidden("로그인이 필요해요.".into())
        );
        assert!(!is_usable_id(""));
        assert!(!is_usable_id("cls-1\0bad"));
        assert!(is_usable_id("cls-1"));
        assert_eq!(invite_expiry_iso(0), "1970-01-31T00:00:00.000Z");
    }

    fn list_my_institutions_err(actor_id: &str) -> PgRwError {
        require_user_id_403(actor_id).unwrap_err()
    }
}
