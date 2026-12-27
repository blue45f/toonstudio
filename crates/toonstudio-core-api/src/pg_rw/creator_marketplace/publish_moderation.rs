#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 게시·수명주기·신고·검수 7개 라우트 PG17 직접 구현.
//!
//! 1. `publish_resource` (`POST /creator/marketplace/resources`)
//! 2. `delete_owned_resource` (`DELETE /creator/marketplace/resources/:id`)
//! 3. `relist_owned_resource` (`POST /creator/marketplace/resources/:id/relist`)
//! 4. `report_resource` (`POST /creator/marketplace/resources/:id/report`)
//! 5. `list_moderation_queue` (`GET /creator/marketplace/resources/moderation`)
//! 6. `moderate_resource` (`PATCH /creator/marketplace/resources/:id/moderation`)
//! 7. `dismiss_orphan_report` (`PATCH /creator/marketplace/resources/moderation/reports/:id`)
//!
//! - 전역 락 순서(교착 방지): `ADVISORY_LOCK_RELEASE_SQL` -> `package_moderation(FOR UPDATE)`
//!   -> `resource(FOR UPDATE)` -> `head(FOR UPDATE)` -> `source_report(FOR UPDATE)`.

use std::cmp::Ordering;

use serde_json::{json, Value};

use crate::crypto::{base64url_encode, random_bytes, random_uuid_v4, sha256, sha256_hex};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_validation::is_valid_uuid;

use super::catalog::{project_db_record, DbResourceBase};
use super::sql;
use super::{
    bad_request_code, canonicalize_json, compare_semver, conflict_code, decode_err,
    is_valid_hex64_lower, is_valid_package_id, map_market_pg_error, normalize_legacy_semver,
    not_found_code, parse_limit_clamped, parse_semver_parts, require_active_actor,
    require_active_actor_tx, require_staff_actor, require_staff_actor_tx, require_user_id_403,
    CREATOR_MARKETPLACE_KINDS, CREATOR_MARKETPLACE_LICENSES, MAX_MANIFEST_BYTES,
    MAX_MODERATION_OFFSET, MAX_MODERATION_PAGE_SIZE, MAX_RELEASE_ORDINAL, MODERATION_ACTIONS,
    PROVENANCE_ORIGINS, PUBLISH_GATE_CLEANUP_BATCH_SIZE, PUBLISH_GATE_RETENTION_MS,
    PUBLISH_LEASE_MS, PUBLISH_RATE_LIMIT, REPORT_GATE_CLEANUP_BATCH_SIZE, REPORT_GATE_RETENTION_MS,
    REPORT_RATE_LIMIT, REPORT_REASONS, REPORT_STATUSES,
};

#[derive(Debug, Clone)]
pub struct PublishResourceInput {
    pub package_id: String,
    pub name: String,
    pub description: String,
    pub tags: Vec<String>,
    pub kind: String,
    pub resource_version: String,
    pub minimum_studio_version: String,
    pub license: String,
    pub provenance_origin: String,
    pub manifest: Value,
    pub manifest_hash: String,
    pub manifest_byte_size: usize,
}

#[derive(Debug, Clone)]
pub struct ReportResourceInput {
    pub resource_id: String,
    pub reason: String,
    pub details: String,
}

#[derive(Debug, Clone)]
pub struct ModerationQueueQuery {
    pub status: Option<String>,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
}

#[derive(Debug, Clone)]
pub struct ModerateResourceInput {
    pub resource_id: String,
    pub action: String,
    pub note: String,
    pub source_report_id: Option<String>,
}

struct PublishLease {
    key_hash: [u8; 32],
    token_hash: [u8; 32],
    fence: i64,
}

fn validate_publish_input(input: &PublishResourceInput) -> Result<(), PgRwError> {
    if !is_valid_package_id(&input.package_id)
        || input.name.trim().is_empty()
        || input.name.trim().chars().count() > 80
        || input.description.trim().chars().count() > 1_000
        || input.tags.len() > 8
        || !CREATOR_MARKETPLACE_KINDS.contains(&input.kind.as_str())
        || !CREATOR_MARKETPLACE_LICENSES.contains(&input.license.as_str())
        || !PROVENANCE_ORIGINS.contains(&input.provenance_origin.as_str())
        || parse_semver_parts(&input.resource_version).is_none()
        || parse_semver_parts(&input.minimum_studio_version).is_none()
        || !is_valid_hex64_lower(&input.manifest_hash)
        || !(1..=MAX_MANIFEST_BYTES).contains(&input.manifest_byte_size)
    {
        return Err(bad_request_code("creator_marketplace_manifest_invalid", "공유 리소스 manifest가 올바르지 않아요."));
    }
    let Some(obj) = input.manifest.as_object() else {
        return Err(bad_request_code("creator_marketplace_manifest_invalid", "공유 리소스 manifest는 객체여야 해요."));
    };
    if obj.get("schemaVersion").and_then(Value::as_u64) != Some(1)
        || obj.get("packageId").and_then(Value::as_str) != Some(input.package_id.as_str())
        || obj.get("kind").and_then(Value::as_str) != Some(input.kind.as_str())
        || obj.get("resourceVersion").and_then(Value::as_str) != Some(input.resource_version.as_str())
        || obj.get("minimumStudioVersion").and_then(Value::as_str) != Some(input.minimum_studio_version.as_str())
        || obj.get("license").and_then(Value::as_str) != Some(input.license.as_str())
        || obj.get("provenance").and_then(|p| p.get("origin")).and_then(Value::as_str) != Some(input.provenance_origin.as_str())
        || obj.get("rightsConfirmed").and_then(Value::as_bool) != Some(true)
        || obj.get("entries").and_then(Value::as_array).is_none_or(|a| !(1..=32).contains(&a.len()))
    {
        return Err(bad_request_code("creator_marketplace_manifest_invalid", "공유 리소스 manifest 계약 필드가 일치하지 않아요."));
    }
    let canonical = canonicalize_json(&input.manifest)
        .map_err(|_| bad_request_code("creator_marketplace_manifest_invalid", "공유 manifest를 정규화할 수 없어요."))?;
    if canonical.len() != input.manifest_byte_size || sha256_hex(canonical.as_bytes()) != input.manifest_hash {
        return Err(bad_request_code("creator_marketplace_manifest_invalid", "공유 manifest 해시 또는 크기가 일치하지 않아요."));
    }
    Ok(())
}

fn acquire_publish_lease(pool: &PgRwPool, publisher_id: &str) -> Result<PublishLease, PgRwError> {
    let key_hash = sql::publish_gate_key_hash(publisher_id);
    let raw_token = random_bytes(32)
        .map(|b| base64url_encode(&b))
        .unwrap_or_else(|_| random_uuid_v4().replace('-', ""));
    let token_hash = sha256(raw_token.as_bytes());
    let key_slice = key_hash;
    let tok_slice = token_hash;
    let fence = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let key_bytes: &[u8] = &key_slice;
            let tok_bytes: &[u8] = &tok_slice;
            let row = tx
                .query_opt(
                    sql::ACQUIRE_PUBLISH_LEASE_SQL,
                    &[
                        &key_bytes,
                        &tok_bytes,
                        &PUBLISH_RATE_LIMIT,
                        &PUBLISH_LEASE_MS,
                        &PUBLISH_GATE_RETENTION_MS,
                        &PUBLISH_GATE_CLEANUP_BATCH_SIZE,
                    ],
                )
                .await
                .map_err(map_market_pg_error)?;
            let Some(row) = row else {
                return Err(PgRwError::RateLimited("공유 패키지를 너무 자주 게시하고 있어요. 잠시 후 다시 시도해 주세요.".into()));
            };
            let fence_str: String = row.try_get(0).map_err(decode_err)?;
            fence_str.parse::<i64>().map_err(|_| PgRwError::Unavailable("publish gate fence decode error".into()))
        })
    })?;
    Ok(PublishLease { key_hash, token_hash, fence })
}

fn release_publish_lease_best_effort(pool: &PgRwPool, lease: &PublishLease) {
    let key_hash = lease.key_hash;
    let token_hash = lease.token_hash;
    let fence = lease.fence;
    let _ = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let key_bytes: &[u8] = &key_hash;
            let tok_bytes: &[u8] = &token_hash;
            let _ = tx
                .query_opt(
                    sql::RELEASE_PUBLISH_LEASE_SQL,
                    &[&key_bytes, &tok_bytes, &fence],
                )
                .await;
            Ok(())
        })
    });
}

/// 1. `POST /creator/marketplace/resources` — `publish_gate` 임대 + 패키지 advisory lock + 불변 릴리스 삽입.
pub fn publish_resource(pool: &PgRwPool, actor_id: &str, input: &PublishResourceInput) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    validate_publish_input(input)?;
    let actor_check = actor.clone();
    pool.with_query_client(move |client| Box::pin(async move { require_active_actor(&client, &actor_check).await }))?;

    let lease = acquire_publish_lease(pool, &actor)?;
    let data = input.clone();
    let result = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(sql::ADVISORY_LOCK_RELEASE_SQL, &[&actor, &data.package_id]).await.map_err(map_market_pg_error)?;
            tx.execute(sql::UPSERT_PACKAGE_MODERATION_ACTIVE_SQL, &[&actor, &data.package_id]).await.map_err(map_market_pg_error)?;
            let mod_row = tx.query_opt(sql::LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL, &[&actor, &data.package_id]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| conflict_code("creator_marketplace_package_moderation_conflict", "패키지 검수 상태를 확인할 수 없어요."))?;
            let mod_state: String = mod_row.try_get(0).map_err(decode_err)?;
            require_active_actor_tx(tx, &actor).await?;

            let latest = tx.query_opt(sql::SELECT_LATEST_RELEASE_HEAD_SQL, &[&actor, &data.package_id]).await.map_err(map_market_pg_error)?;
            let next_ordinal = if let Some(ref prev) = latest {
                let prev_kind: String = prev.try_get(1).map_err(decode_err)?;
                let prev_ver: String = prev.try_get(2).map_err(decode_err)?;
                let prev_ord: i32 = prev.try_get(3).map_err(decode_err)?;
                if mod_state != "active" {
                    return Err(conflict_code("creator_marketplace_package_moderated", &format!("관리자 숨김 상태인 최신 버전 {prev_ver}을 먼저 검토해 주세요.")));
                }
                if prev_kind != data.kind {
                    return Err(bad_request_code("creator_marketplace_resource_kind_immutable", "같은 패키지의 판올림에서는 소재 종류를 바꿀 수 없어요."));
                }
                if prev_ord == MAX_RELEASE_ORDINAL {
                    return Err(conflict_code("creator_marketplace_resource_duplicate", "릴리스 순번 상한에 도달했어요."));
                }
                let norm_prev = normalize_legacy_semver(&prev_ver)
                    .ok_or_else(|| PgRwError::Unavailable("creator marketplace latest semver invalid".into()))?;
                match compare_semver(&data.resource_version, &norm_prev) {
                    Ok(Ordering::Greater) => prev_ord + 1,
                    Ok(Ordering::Equal) => return Err(conflict_code("creator_marketplace_resource_version_equivocation", &format!("현재 최신 버전 {prev_ver}과 SemVer 우선순위가 같은 릴리스는 다시 게시할 수 없어요."))),
                    Ok(Ordering::Less) => return Err(conflict_code("creator_marketplace_resource_version_downgrade", &format!("현재 최신 버전 {prev_ver}보다 높은 SemVer로 게시해 주세요."))),
                    Err(_) => return Err(bad_request_code("creator_marketplace_manifest_invalid", "버전은 엄격한 SemVer 2.0 형식이어야 해요.")),
                }
            } else {
                if mod_state != "active" {
                    return Err(conflict_code("creator_marketplace_package_moderated", "관리자 숨김 상태인 패키지는 게시할 수 없어요."));
                }
                1
            };

            let id = random_uuid_v4();
            let tags_json = Value::Array(data.tags.iter().cloned().map(Value::String).collect());
            let byte_size_i32 = data.manifest_byte_size as i32;
            let trimmed_name = data.name.trim();
            let trimmed_desc = data.description.trim();
            let inserted = tx.query_opt(
                sql::INSERT_RESOURCE_RELEASE_SQL,
                &[
                    &id, &actor, &data.package_id, &trimmed_name, &trimmed_desc,
                    &tags_json, &data.kind, &data.resource_version, &next_ordinal,
                    &data.minimum_studio_version, &data.license, &data.provenance_origin,
                    &data.manifest, &data.manifest_hash, &byte_size_i32,
                ],
            ).await.map_err(map_market_pg_error)?
            .ok_or_else(|| conflict_code("creator_marketplace_resource_duplicate", "같은 패키지 버전 또는 동일한 manifest를 이미 공유했어요."))?;

            let prof_row = tx.query_opt(sql::SELECT_USER_PROFILE_CLIENT_SQL, &[&actor]).await.map_err(map_market_pg_error)?;
            let (pub_name, pub_avatar) = match prof_row {
                Some(r) => (r.try_get::<_, Option<String>>(1).map_err(decode_err)?, r.try_get::<_, Option<String>>(2).map_err(decode_err)?),
                None => (None, None),
            };
            project_db_record(
                DbResourceBase {
                    id: inserted.try_get(0).map_err(decode_err)?,
                    pub_id: inserted.try_get(1).map_err(decode_err)?,
                    pub_name,
                    pub_avatar,
                    manifest: inserted.try_get(2).map_err(decode_err)?,
                    manifest_hash: inserted.try_get(3).map_err(decode_err)?,
                    manifest_byte_size: inserted.try_get(4).map_err(decode_err)?,
                    created_at: inserted.try_get(5).map_err(decode_err)?,
                    updated_at: inserted.try_get(6).map_err(decode_err)?,
                },
                Some(&actor),
                None,
            )
        })
    });
    // 커밋된 게시 응답이 임대 해제 장애로 모호한 실패로 뒤집히지 않도록 best-effort 해제.
    release_publish_lease_best_effort(pool, &lease);
    result
}

/// 2. `DELETE /creator/marketplace/resources/:id` — 소유자 최신 헤드 내림 (`delistedAt`).
pub fn delete_owned_resource(pool: &PgRwPool, actor_id: &str, resource_id: &str) -> Result<bool, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let rid = resource_id.trim().to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(obs) = tx.query_opt(sql::OBSERVE_OWNED_RELEASE_ANCHOR_SQL, &[&rid, &actor]).await.map_err(map_market_pg_error)? else {
                return Ok(false);
            };
            let pkg_id: String = obs.try_get(0).map_err(decode_err)?;
            tx.execute(sql::ADVISORY_LOCK_RELEASE_SQL, &[&actor, &pkg_id]).await.map_err(map_market_pg_error)?;
            if tx.query_opt(sql::LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL, &[&actor, &pkg_id]).await.map_err(map_market_pg_error)?.is_none() {
                return Ok(false);
            }
            require_active_actor_tx(tx, &actor).await?;
            let Some(head) = tx.query_opt(sql::LOCK_LATEST_RELEASE_HEAD_FOR_UPDATE_SQL, &[&actor, &pkg_id]).await.map_err(map_market_pg_error)? else {
                return Ok(false);
            };
            let head_id: String = head.try_get(0).map_err(decode_err)?;
            if head_id != rid {
                return Ok(false);
            }
            let updated = tx.query_opt(sql::DELIST_OWNED_HEAD_SQL, &[&rid, &actor, &pkg_id]).await.map_err(map_market_pg_error)?;
            Ok(updated.is_some())
        })
    })
}

/// 3. `POST /creator/marketplace/resources/:id/relist` — 비숨김 최신 헤드 재등록.
pub fn relist_owned_resource(pool: &PgRwPool, actor_id: &str, resource_id: &str) -> Result<Option<Value>, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let rid = resource_id.trim().to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(obs) = tx.query_opt(sql::OBSERVE_OWNED_RELEASE_ANCHOR_SQL, &[&rid, &actor]).await.map_err(map_market_pg_error)? else {
                return Ok(None);
            };
            let pkg_id: String = obs.try_get(0).map_err(decode_err)?;
            tx.execute(sql::ADVISORY_LOCK_RELEASE_SQL, &[&actor, &pkg_id]).await.map_err(map_market_pg_error)?;
            let Some(mod_row) = tx.query_opt(sql::LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL, &[&actor, &pkg_id]).await.map_err(map_market_pg_error)? else {
                return Ok(None);
            };
            let state: String = mod_row.try_get(0).map_err(decode_err)?;
            require_active_actor_tx(tx, &actor).await?;
            if state == "hidden" {
                return Err(conflict_code("creator_marketplace_relist_moderated", "관리자가 숨긴 릴리스는 소유자가 다시 등록할 수 없어요."));
            }
            let head = tx.query_opt(sql::LOCK_LATEST_RELEASE_HEAD_FOR_UPDATE_SQL, &[&actor, &pkg_id]).await.map_err(map_market_pg_error)?;
            let Some(head_row) = head else {
                return Err(conflict_code("creator_marketplace_relist_non_head", "최신 패키지 릴리스만 다시 등록할 수 있어요."));
            };
            let head_id: String = head_row.try_get(0).map_err(decode_err)?;
            let delisted_at: Option<String> = head_row.try_get(9).map_err(decode_err)?;
            if head_id != rid {
                return Err(conflict_code("creator_marketplace_relist_non_head", "최신 패키지 릴리스만 다시 등록할 수 있어요."));
            }
            if delisted_at.is_none() {
                return Ok(Some(json!({ "relisted": true, "changed": false, "id": rid, "delistedAt": null })));
            }
            let updated = tx.query_opt(sql::RELIST_OWNED_HEAD_SQL, &[&rid, &actor, &pkg_id]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| conflict_code("creator_marketplace_lifecycle_conflict", "릴리스 재등록 상태가 변경되었어요."))?;
            let id: String = updated.try_get(0).map_err(decode_err)?;
            Ok(Some(json!({ "relisted": true, "changed": true, "id": id, "delistedAt": null })))
        })
    })
}

/// 4. `POST /creator/marketplace/resources/:id/report` — `report_gate` + v3 증거 스냅샷 신고.
pub fn report_resource(pool: &PgRwPool, actor_id: &str, input: &ReportResourceInput) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let details = input.details.trim().to_string();
    if !is_valid_uuid(&input.resource_id)
        || !REPORT_REASONS.contains(&input.reason.as_str())
        || details.chars().count() > 500
    {
        return Err(PgRwError::BadRequest("신고 요청 입력 내용을 확인해 주세요.".into()));
    }
    let rid = input.resource_id.clone();
    let reason = input.reason.clone();
    let reporter_hash = sql::report_gate_key_hash(&actor);
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let obs = tx.query_opt(sql::OBSERVE_RELEASE_ANCHOR_SQL, &[&rid]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| not_found_code("creator_marketplace_report_target_not_found", "신고할 수 있는 공개 마켓 리소스를 찾지 못했어요."))?;
            let pub_id: String = obs.try_get(0).map_err(decode_err)?;
            let pkg_id: String = obs.try_get(1).map_err(decode_err)?;
            tx.execute(sql::ADVISORY_LOCK_RELEASE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?;
            let mod_row = tx.query_opt(sql::LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?;
            require_active_actor_tx(tx, &actor).await?;
            let Some(mod_row) = mod_row else {
                return Err(not_found_code("creator_marketplace_report_target_not_found", "신고할 수 있는 공개 마켓 리소스를 찾지 못했어요."));
            };
            let mod_state: String = mod_row.try_get(0).map_err(decode_err)?;
            let mod_rev: i32 = mod_row.try_get(1).map_err(decode_err)?;
            let res_row = tx.query_opt(sql::LOCK_RELEASE_BY_ID_FOR_UPDATE_SQL, &[&rid]).await.map_err(map_market_pg_error)?;
            let Some(res_row) = res_row else {
                return Err(not_found_code("creator_marketplace_report_target_not_found", "신고할 수 있는 공개 마켓 리소스를 찾지 못했어요."));
            };
            let r_pub: String = res_row.try_get(1).map_err(decode_err)?;
            let r_pkg: String = res_row.try_get(2).map_err(decode_err)?;
            if r_pub != pub_id || r_pkg != pkg_id || mod_state != "active" {
                return Err(not_found_code("creator_marketplace_report_target_not_found", "신고할 수 있는 공개 마켓 리소스를 찾지 못했어요."));
            }
            let head = tx.query_opt(sql::LOCK_LATEST_RELEASE_HEAD_FOR_UPDATE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| not_found_code("creator_marketplace_report_target_not_found", "신고할 수 있는 공개 마켓 리소스를 찾지 못했어요."))?;
            let report_epoch: i32 = head.try_get(7).map_err(decode_err)?;
            if r_pub == actor {
                return Err(bad_request_code("creator_marketplace_self_report_forbidden", "자신이 배포한 마켓 리소스는 신고할 수 없어요."));
            }

            let reporter_bytes: &[u8] = &reporter_hash;
            let admitted = tx.query_opt(
                sql::ACQUIRE_REPORT_GATE_SQL,
                &[&reporter_bytes, &REPORT_RATE_LIMIT, &REPORT_GATE_RETENTION_MS, &REPORT_GATE_CLEANUP_BATCH_SIZE],
            ).await.map_err(map_market_pg_error)?;
            if admitted.is_none() {
                return Err(PgRwError::RateLimited("오늘 제출할 수 있는 마켓 신고 수를 초과했어요.".into()));
            }

            let evidence = json!({
                "schemaVersion": 3,
                "resourceId": res_row.try_get::<_, String>(0).map_err(decode_err)?,
                "publisherId": r_pub,
                "packageId": r_pkg,
                "packageModerationRevision": mod_rev,
                "packageReportEpoch": report_epoch,
                "name": res_row.try_get::<_, String>(3).map_err(decode_err)?,
                "kind": res_row.try_get::<_, String>(4).map_err(decode_err)?,
                "resourceVersion": res_row.try_get::<_, String>(5).map_err(decode_err)?,
                "license": res_row.try_get::<_, String>(8).map_err(decode_err)?,
                "manifestHash": res_row.try_get::<_, String>(9).map_err(decode_err)?,
                "manifestByteSize": res_row.try_get::<_, i32>(10).map_err(decode_err)?,
                "releaseCreatedAt": res_row.try_get::<_, String>(12).map_err(decode_err)?,
            });
            let report_id = random_uuid_v4();
            let inserted = tx.query_opt(
                sql::INSERT_RESOURCE_REPORT_V3_SQL,
                &[&report_id, &rid, &pub_id, &pkg_id, &mod_rev, &report_epoch, &actor, &reporter_bytes, &reason, &details, &evidence],
            ).await.map_err(map_market_pg_error)?;
            let Some(inserted) = inserted else {
                // 오류 반환으로 트랜잭션이 롤백되어 중복 신고가 일일 한도를 차감하지 않는다.
                return Err(conflict_code("creator_marketplace_report_duplicate", "현재 패키지 릴리스 주기에서 이미 신고했어요."));
            };
            let saved_id: String = inserted.try_get(0).map_err(decode_err)?;
            Ok(json!({ "reported": true, "reportId": saved_id, "status": "open" }))
        })
    })
}

/// 5. `GET /creator/marketplace/resources/moderation` — 운영 검수 큐 조회 (비잠금 읽기).
pub fn list_moderation_queue(pool: &PgRwPool, actor_id: &str, query: &ModerationQueueQuery) -> Result<Value, PgRwError> {
    let status = query.status.as_deref().unwrap_or("open").to_string();
    if !REPORT_STATUSES.contains(&status.as_str()) {
        return Err(PgRwError::BadRequest("올바르지 않은 신고 상태예요.".into()));
    }
    let limit = parse_limit_clamped(query.limit, MAX_MODERATION_PAGE_SIZE, MAX_MODERATION_PAGE_SIZE);
    let offset = query.offset.unwrap_or(0);
    if offset > MAX_MODERATION_OFFSET {
        return Err(PgRwError::BadRequest("offset은 0~1000000 정수여야 해요.".into()));
    }
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_staff_actor(&client, &actor).await?;
            let fetch = (limit + 1) as i32;
            let offset_i32 = offset as i32;
            let rows = client.query(sql::LIST_MODERATION_QUEUE_SQL, &[&status, &fetch, &offset_i32]).await.map_err(map_market_pg_error)?;
            let next_offset = offset.saturating_add(limit);
            let has_more = rows.len() > limit && next_offset <= MAX_MODERATION_OFFSET;
            let mut items = Vec::with_capacity(limit);
            for row in rows.into_iter().take(limit) {
                let reporter_id: Option<String> = row.try_get(5).map_err(decode_err)?;
                let reporter_name: Option<String> = row.try_get(6).map_err(decode_err)?;
                let cur_res_id: Option<String> = row.try_get(11).map_err(decode_err)?;
                let cur_res_delisted: Option<String> = row.try_get(12).map_err(decode_err)?;
                let pkg_pub: Option<String> = row.try_get(13).map_err(decode_err)?;
                let pkg_id: Option<String> = row.try_get(14).map_err(decode_err)?;
                let pkg_state: Option<String> = row.try_get(15).map_err(decode_err)?;
                let pkg_rev: Option<i32> = row.try_get(16).map_err(decode_err)?;
                let pkg_hidden_at: Option<String> = row.try_get(17).map_err(decode_err)?;
                let head_id: Option<String> = row.try_get(18).map_err(decode_err)?;
                let head_delisted: Option<bool> = row.try_get(19).map_err(decode_err)?;
                let pub_status: Option<String> = row.try_get(20).map_err(decode_err)?;
                let cur_res = cur_res_id.map(|id| json!({
                    "id": id,
                    "hidden": pkg_state.as_deref() == Some("hidden"),
                    "delistedAt": cur_res_delisted,
                }));
                let cur_pkg = match (pkg_pub, pkg_id, head_id, pkg_state, pkg_rev) {
                    (Some(pp), Some(pi), Some(hi), Some(ps), Some(pr)) => {
                        let availability = if ps == "hidden" {
                            json!({ "state": "unavailable", "reason": "moderated" })
                        } else if pub_status.as_deref() != Some("active") {
                            json!({ "state": "unavailable", "reason": "publisher-unavailable" })
                        } else if head_delisted != Some(false) {
                            json!({ "state": "unavailable", "reason": "owner-delisted" })
                        } else {
                            json!({ "state": "available", "currentHead": { "id": hi } })
                        };
                        Some(json!({
                            "publisherId": pp, "packageId": pi, "moderationTargetId": hi,
                            "moderation": { "state": ps, "revision": pr, "hiddenAt": pkg_hidden_at },
                            "availability": availability,
                        }))
                    }
                    _ => None,
                };
                let rname = reporter_name.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("탈퇴한 신고 회원");
                items.push(json!({
                    "reportId": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "reason": row.try_get::<_, String>(1).map_err(decode_err)?,
                    "details": row.try_get::<_, String>(2).map_err(decode_err)?,
                    "status": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "resolutionNote": row.try_get::<_, String>(4).map_err(decode_err)?,
                    "reporter": { "id": reporter_id, "name": rname },
                    "reviewedBy": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                    "reviewedAt": row.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                    "createdAt": row.try_get::<_, String>(9).map_err(decode_err)?,
                    "evidence": row.try_get::<_, Value>(10).map_err(decode_err)?,
                    "currentResource": cur_res,
                    "currentPackage": cur_pkg,
                }));
            }
            Ok(json!({
                "items": items, "status": status, "limit": limit, "offset": offset,
                "hasMore": has_more, "nextOffset": has_more.then_some(next_offset),
            }))
        })
    })
}

/// 6. `PATCH /creator/marketplace/resources/:id/moderation` — 패키지 단위 숨김·복원·기각 (`0034` deferred coupling).
pub fn moderate_resource(pool: &PgRwPool, actor_id: &str, input: &ModerateResourceInput) -> Result<Option<Value>, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let note = input.note.trim().to_string();
    if !is_valid_uuid(&input.resource_id)
        || !MODERATION_ACTIONS.contains(&input.action.as_str())
        || note.is_empty()
        || note.chars().count() > 500
        || input.source_report_id.as_deref().is_some_and(|s| !is_valid_uuid(s))
    {
        return Err(PgRwError::BadRequest("모더레이션 요청 입력 내용을 확인해 주세요.".into()));
    }
    let data = input.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(obs) = tx.query_opt(sql::OBSERVE_RELEASE_ANCHOR_SQL, &[&data.resource_id]).await.map_err(map_market_pg_error)? else {
                return Ok(None);
            };
            let pub_id: String = obs.try_get(0).map_err(decode_err)?;
            let pkg_id: String = obs.try_get(1).map_err(decode_err)?;
            tx.execute(sql::ADVISORY_LOCK_RELEASE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?;
            let mod_row = tx.query_opt(sql::LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?;
            require_staff_actor_tx(tx, &actor).await?;
            let Some(mod_row) = mod_row else {
                return Ok(None);
            };
            let Some(res_row) = tx.query_opt(sql::LOCK_RELEASE_BY_ID_FOR_UPDATE_SQL, &[&data.resource_id]).await.map_err(map_market_pg_error)? else {
                return Ok(None);
            };
            if res_row.try_get::<_, String>(1).map_err(decode_err)? != pub_id
                || res_row.try_get::<_, String>(2).map_err(decode_err)? != pkg_id
            {
                return Ok(None);
            }
            let Some(head_row) = tx.query_opt(sql::LOCK_LATEST_RELEASE_HEAD_FOR_UPDATE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)? else {
                return Ok(None);
            };
            let head_delisted = head_row.try_get::<_, Option<String>>(9).map_err(decode_err)?.is_some();
            if let Some(ref src_id) = data.source_report_id {
                if tx.query_opt(sql::LOCK_OPEN_SOURCE_REPORT_FOR_UPDATE_SQL, &[src_id, &pub_id, &pkg_id]).await.map_err(map_market_pg_error)?.is_none() {
                    return Err(conflict_code("creator_marketplace_moderation_source_report_invalid", "검수 기준 신고가 이 패키지의 열린 신고와 일치하지 않아요."));
                }
            }

            let mut pkg_state: String = mod_row.try_get(0).map_err(decode_err)?;
            let mut pkg_rev: i32 = mod_row.try_get(1).map_err(decode_err)?;
            let mut pkg_hidden_at: Option<String> = mod_row.try_get(2).map_err(decode_err)?;
            let mut changed = false;
            let mut decision_id: Option<String> = None;
            let target_state = match data.action.as_str() {
                "hide" => Some("hidden"),
                "restore" => Some("active"),
                _ => None,
            };
            if let Some(next_state) = target_state {
                if next_state != pkg_state {
                    let dec_id = random_uuid_v4();
                    let next_rev = pkg_rev + 1;
                    tx.execute(
                        sql::INSERT_PACKAGE_MODERATION_DECISION_SQL,
                        &[&dec_id, &pub_id, &pkg_id, &next_rev, &data.action, &actor, &note, &data.resource_id, &data.source_report_id],
                    ).await.map_err(map_market_pg_error)?;
                    let updated = tx.query_opt(
                        sql::UPDATE_PACKAGE_MODERATION_STATE_SQL,
                        &[&pub_id, &pkg_id, &next_state, &next_rev, &dec_id, &pkg_rev, &pkg_state],
                    ).await.map_err(map_market_pg_error)?
                    .ok_or_else(|| conflict_code("creator_marketplace_package_moderation_conflict", "패키지 검수 상태가 동시 요청과 충돌했어요."))?;
                    pkg_state = updated.try_get(0).map_err(decode_err)?;
                    pkg_rev = updated.try_get(1).map_err(decode_err)?;
                    pkg_hidden_at = updated.try_get(2).map_err(decode_err)?;
                    decision_id = Some(dec_id);
                    changed = true;
                }
            }
            let report_status = if data.action == "hide" { "resolved" } else { "dismissed" };
            let closed = tx.query(sql::CLOSE_OPEN_PACKAGE_REPORTS_SQL, &[&pub_id, &pkg_id, &report_status, &note, &actor]).await.map_err(map_market_pg_error)?;
            Ok(Some(json!({
                "moderated": true, "scope": "package", "action": data.action,
                "changed": changed, "hidden": pkg_state == "hidden", "delisted": head_delisted,
                "reviewedReportCount": closed.len(), "decisionId": decision_id,
                "package": {
                    "publisherId": pub_id, "packageId": pkg_id,
                    "moderation": { "state": pkg_state, "revision": pkg_rev, "hiddenAt": pkg_hidden_at },
                },
            })))
        })
    })
}

/// 7. `PATCH /creator/marketplace/resources/moderation/reports/:id` — 고아 신고 그룹 종결.
pub fn dismiss_orphan_report(pool: &PgRwPool, actor_id: &str, report_id: &str, note: &str) -> Result<Option<Value>, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let trimmed_note = note.trim().to_string();
    if !is_valid_uuid(report_id) || trimmed_note.is_empty() || trimmed_note.chars().count() > 500 {
        return Err(PgRwError::BadRequest("고아 신고 종결 입력 내용을 확인해 주세요.".into()));
    }
    let rid = report_id.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(obs) = tx.query_opt(sql::OBSERVE_REPORT_SNAPSHOT_SQL, &[&rid]).await.map_err(map_market_pg_error)? else {
                return Ok(None);
            };
            let snapshot_id: String = obs.try_get(0).map_err(decode_err)?;
            tx.execute(sql::ADVISORY_LOCK_ORPHAN_DISMISS_SQL, &[&snapshot_id]).await.map_err(map_market_pg_error)?;
            require_staff_actor_tx(tx, &actor).await?;
            let Some(rep) = tx.query_opt(sql::LOCK_REPORT_FOR_DISMISS_FOR_UPDATE_SQL, &[&rid]).await.map_err(map_market_pg_error)? else {
                return Ok(None);
            };
            let resource_id: Option<String> = rep.try_get(1).map_err(decode_err)?;
            let status: String = rep.try_get(2).map_err(decode_err)?;
            if resource_id.is_some() {
                return Err(conflict_code("creator_marketplace_orphan_report_still_attached", "리소스가 남아 있는 신고는 리소스 중재 경로에서 처리해야 해요."));
            }
            if status != "open" {
                return Err(conflict_code("creator_marketplace_orphan_report_already_closed", "이미 종결된 신고는 다시 변경할 수 없어요."));
            }
            let dismissed = tx.query(sql::DISMISS_ORPHAN_REPORTS_SQL, &[&snapshot_id, &trimmed_note, &actor]).await.map_err(map_market_pg_error)?;
            if dismissed.is_empty() {
                return Err(conflict_code("creator_marketplace_orphan_report_already_closed", "이미 종결된 신고는 다시 변경할 수 없어요."));
            }
            Ok(Some(json!({ "dismissed": true, "reportId": rid, "dismissedReportCount": dismissed.len() })))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator_marketplace::{assert_lock_free_read_sql, assert_no_runtime_ddl};

    #[test]
    fn publish_and_report_gates_use_skip_locked_and_moderation_queue_is_lock_free() {
        assert_no_runtime_ddl(sql::ACQUIRE_PUBLISH_LEASE_SQL);
        assert_no_runtime_ddl(sql::ACQUIRE_REPORT_GATE_SQL);
        assert!(sql::ACQUIRE_PUBLISH_LEASE_SQL.contains("FOR UPDATE SKIP LOCKED"));
        assert!(sql::ACQUIRE_REPORT_GATE_SQL.contains("FOR UPDATE SKIP LOCKED"));
        assert_lock_free_read_sql(sql::LIST_MODERATION_QUEUE_SQL);
        assert!(sql::ADVISORY_LOCK_RELEASE_SQL.contains("toonspectrum:creator-marketplace-release:v1:"));
        assert!(sql::ADVISORY_LOCK_ORPHAN_DISMISS_SQL.contains("toonspectrum:creator-marketplace:orphan-dismiss:v1:"));
    }

    #[test]
    fn validate_publish_input_accepts_toonstudio_standard_and_rejects_hash_mismatch() {
        let manifest = json!({
            "schemaVersion": 1,
            "packageId": "ink-pen-pack",
            "name": "거친 잉크 펜",
            "kind": "brush",
            "resourceVersion": "1.0.0",
            "minimumStudioVersion": "1.0.0",
            "license": "toonstudio-standard",
            "rightsConfirmed": true,
            "provenance": { "origin": "original", "authoredByPublisher": true },
            "entries": [{ "id": "e1", "kind": "brush", "name": "펜", "delivery": { "mode": "portable-json" } }],
        });
        let canon = canonicalize_json(&manifest).unwrap();
        let valid = PublishResourceInput {
            package_id: "ink-pen-pack".into(),
            name: "거친 잉크 펜".into(),
            description: String::new(),
            tags: vec![],
            kind: "brush".into(),
            resource_version: "1.0.0".into(),
            minimum_studio_version: "1.0.0".into(),
            license: "toonstudio-standard".into(),
            provenance_origin: "original".into(),
            manifest: manifest.clone(),
            manifest_hash: sha256_hex(canon.as_bytes()),
            manifest_byte_size: canon.len(),
        };
        assert!(validate_publish_input(&valid).is_ok());
        let mut tampered = valid;
        tampered.manifest_hash = "0".repeat(64);
        assert!(validate_publish_input(&tampered).is_err());
    }
}
