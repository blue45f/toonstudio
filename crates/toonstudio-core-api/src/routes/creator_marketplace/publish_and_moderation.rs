#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 출시(publish)·소유자 내리기(delete)·재등록(relist) 핸들러.

use std::cmp::Ordering;
use std::sync::Mutex;

use serde_json::json;

pub use super::moderation_ops::{
    handle_dismiss_orphan_report, handle_list_moderation, handle_moderate_resource, handle_report,
};
use super::commerce_and_projection::project_resource_record;
use super::manifest_validation::validate_publish_manifest;
use super::resources_catalog::is_package_active;
use super::semver_and_canon::compare_semver;
use super::types::{
    bad_request_code, not_found_code, package_key, too_many_requests_code, PackageModerationRecord,
    ResourceReleaseRecord, MAX_RELEASE_ORDINAL, PUBLISH_RATE_LIMIT, PUBLISH_WINDOW_MS,
};
use super::{
    parse_strict_json_object, private_no_store_json, require_active_actor,
    CreatorMarketplaceLedger,
};
use crate::crypto::{random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn publisher_gate_key(publisher_id: &str) -> String {
    sha256_hex(format!("toonspectrum:creator-marketplace:publish:v1\0{publisher_id}").as_bytes())
}

pub fn handle_publish(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let body = parse_strict_json_object(req)?;
    let validated = validate_publish_manifest(&body)?;
    let now_ms = unix_timestamp_ms();
    let gate_key = publisher_gate_key(&actor.id);

    let val = run_ledger(state, ledger, false, |d| {
        let events = d.publish_events.entry(gate_key.clone()).or_default();
        let cutoff = now_ms.saturating_sub(PUBLISH_WINDOW_MS);
        events.retain(|&ts| ts > cutoff);
        if events.len() >= PUBLISH_RATE_LIMIT {
            return Err(too_many_requests_code(
                "creator_marketplace_publish_rate_limited",
                "공유 패키지를 너무 자주 게시하고 있어요. 잠시 후 다시 시도해 주세요.",
            ));
        }

        let pkey = package_key(&actor.id, &validated.package_id);
        let latest = d
            .resources
            .values()
            .filter(|r| r.publisher_id == actor.id && r.package_id == validated.package_id)
            .max_by_key(|r| r.release_ordinal);

        if let Some(mod_rec) = d.package_moderation.get(&pkey) {
            if mod_rec.state != "active" {
                let latest_ver = latest
                    .map(|r| r.resource_version.as_str())
                    .unwrap_or(&validated.resource_version);
                return Err(ApiError::conflict(
                    "creator_marketplace_package_moderated",
                    &format!("관리자 숨김 상태인 최신 버전 {latest_ver}을 먼저 검토해 주세요."),
                    None,
                ));
            }
        }

        if let Some(prev) = latest {
            if validated.kind != prev.kind {
                return Err(bad_request_code(
                    "creator_marketplace_resource_kind_immutable",
                    "같은 패키지의 판올림에서는 소재 종류를 바꿀 수 없어요.",
                ));
            }
            if prev.release_ordinal >= MAX_RELEASE_ORDINAL {
                return Err(ApiError::conflict(
                    "creator_marketplace_resource_duplicate",
                    "릴리스 순번 상한에 도달했어요.",
                    None,
                ));
            }
            match compare_semver(&validated.resource_version, &prev.resource_version) {
                Ok(Ordering::Less) => {
                    return Err(ApiError::conflict(
                        "creator_marketplace_resource_version_downgrade",
                        &format!(
                            "현재 최신 버전 {}보다 높은 SemVer로 게시해 주세요.",
                            prev.resource_version
                        ),
                        None,
                    ));
                }
                Ok(Ordering::Equal) => {
                    return Err(ApiError::conflict(
                        "creator_marketplace_resource_version_equivocation",
                        &format!(
                            "현재 최신 버전 {}과 SemVer 우선순위가 같은 릴리스는 다시 게시할 수 없어요.",
                            prev.resource_version
                        ),
                        None,
                    ));
                }
                Ok(Ordering::Greater) => {}
                Err(_) => {
                    return Err(ApiError::bad_request(
                        "버전은 엄격한 SemVer 2.0 형식이어야 해요.",
                    ));
                }
            }
        }

        let duplicate = d.resources.values().any(|r| {
            r.manifest_hash == validated.manifest_hash
                || (r.publisher_id == actor.id
                    && r.package_id == validated.package_id
                    && r.resource_version == validated.resource_version)
        });
        if duplicate {
            return Err(ApiError::conflict(
                "creator_marketplace_resource_duplicate",
                "같은 패키지 버전 또는 동일한 manifest를 이미 공유했어요.",
                None,
            ));
        }

        let next_ordinal = latest.map_or(1, |r| r.release_ordinal + 1);
        let id = random_uuid_v4();
        let rec = ResourceReleaseRecord {
            id: id.clone(),
            publisher_id: actor.id.clone(),
            package_id: validated.package_id,
            name: validated.name,
            description: validated.description,
            kind: validated.kind,
            resource_version: validated.resource_version,
            minimum_studio_version: validated.minimum_studio_version,
            release_ordinal: next_ordinal,
            tags: validated.tags,
            license: validated.license,
            contains_ai: validated.contains_ai,
            engines: validated.engines,
            provenance_origin: validated.provenance_origin,
            manifest: validated.manifest,
            manifest_hash: validated.manifest_hash,
            manifest_byte_size: validated.manifest_byte_size,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
            delisted_at_ms: None,
        };
        d.package_moderation
            .entry(pkey)
            .or_insert_with(|| PackageModerationRecord {
                publisher_id: rec.publisher_id.clone(),
                package_id: rec.package_id.clone(),
                state: "active".into(),
                revision: 0,
                hidden_at_ms: None,
                current_decision_id: None,
                updated_at_ms: now_ms,
            });
        d.publish_events.entry(gate_key).or_default().push(now_ms);
        d.resources.insert(id, rec.clone());
        let profiles = state.domain_profiles([actor.id.as_str()], false)?;
        Ok(project_resource_record(&rec, &profiles, Some(&actor.id), None))
    })?;
    Ok(private_no_store_json(201, &val))
}

pub fn handle_delete_owned(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    ctx: &RequestContext,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |d| {
        let Some(pkg_id) = d
            .resources
            .get(id)
            .filter(|r| r.publisher_id == actor.id)
            .map(|r| r.package_id.clone())
        else {
            return Err(ApiError::not_found(
                "목록에서 내릴 공유 리소스를 찾을 수 없어요.",
            ));
        };
        let head_id = d
            .resources
            .values()
            .filter(|r| r.publisher_id == actor.id && r.package_id == pkg_id)
            .max_by_key(|r| r.release_ordinal)
            .map(|r| r.id.clone());
        if head_id.as_deref() != Some(id) {
            return Err(ApiError::not_found(
                "목록에서 내릴 공유 리소스를 찾을 수 없어요.",
            ));
        }
        let rec = d
            .resources
            .get_mut(id)
            .ok_or_else(|| ApiError::not_found("목록에서 내릴 공유 리소스를 찾을 수 없어요."))?;
        if rec.delisted_at_ms.is_some() {
            return Err(ApiError::not_found(
                "목록에서 내릴 공유 리소스를 찾을 수 없어요.",
            ));
        }
        rec.delisted_at_ms = Some(now_ms);
        rec.updated_at_ms = now_ms.max(rec.updated_at_ms.saturating_add(1));
        Ok(json!({ "delisted": true }))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_relist_owned(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    ctx: &RequestContext,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, false, |d| {
        let Some(pkg_id) = d
            .resources
            .get(id)
            .filter(|r| r.publisher_id == actor.id)
            .map(|r| r.package_id.clone())
        else {
            return Err(not_found_code(
                "creator_marketplace_relist_target_not_found",
                "다시 등록할 내 마켓 리소스를 찾지 못했어요.",
            ));
        };
        if !is_package_active(d, &actor.id, &pkg_id) {
            return Err(ApiError::conflict(
                "creator_marketplace_relist_moderated",
                "관리자가 숨긴 릴리스는 소유자가 다시 등록할 수 없어요.",
                None,
            ));
        }
        let head_id = d
            .resources
            .values()
            .filter(|r| r.publisher_id == actor.id && r.package_id == pkg_id)
            .max_by_key(|r| r.release_ordinal)
            .map(|r| r.id.clone());
        if head_id.as_deref() != Some(id) {
            return Err(ApiError::conflict(
                "creator_marketplace_relist_non_head",
                "최신 패키지 릴리스만 다시 등록할 수 있어요.",
                None,
            ));
        }
        let rec = d.resources.get_mut(id).ok_or_else(|| {
            not_found_code(
                "creator_marketplace_relist_target_not_found",
                "다시 등록할 내 마켓 리소스를 찾지 못했어요.",
            )
        })?;
        let changed = if rec.delisted_at_ms.is_some() {
            rec.delisted_at_ms = None;
            rec.updated_at_ms = now_ms.max(rec.updated_at_ms.saturating_add(1));
            true
        } else {
            false
        };
        Ok(json!({ "relisted": true, "changed": changed, "id": id, "delistedAt": null }))
    })?;
    Ok(private_no_store_json(200, &val))
}
