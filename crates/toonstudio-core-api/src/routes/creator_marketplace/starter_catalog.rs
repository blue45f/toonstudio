#![forbid(unsafe_code)]
//! `@toonstudio/contracts` 정본에서 동기화된 394종 공식·CC0·절차형 스타터 카탈로그 로더.
//!
//! 런타임 영속 원장(`CreatorMarketplaceLedger`)에 정적 스타터 394종을 복사하지 않고
//! 읽기 시 병합 투영해 WAL 크기 팽창 없이 카탈로그·상세·이력·라이브러리·소셜·추천을 제공한다.

use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde::Deserialize;
use serde_json::Value;

use super::types::ResourceReleaseRecord;
use super::CreatorMarketplaceLedger;
use crate::routes::domain_users::{Profile, Profiles};
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

pub const OFFICIAL_STARTER_ACCOUNT_ID: &str =
    concat!("00000000", "-0000-4000-8000-", "000000000001");
pub const VERIFIED_CC0_STARTER_ACCOUNT_ID: &str =
    concat!("00000000", "-0000-4000-8000-", "0000000000c0");

const STARTER_CATALOG_JSON: &str = include_str!("starter_catalog.json");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmbeddedStarterRecord {
    id: String,
    starter_channel: String,
    package_id: String,
    name: String,
    description: String,
    kind: String,
    resource_version: String,
    minimum_studio_version: String,
    release_ordinal: u32,
    tags: Vec<String>,
    license: String,
    contains_ai: bool,
    engines: Vec<String>,
    provenance_origin: String,
    manifest: Value,
    manifest_hash: String,
    manifest_byte_size: usize,
    created_at_ms: u64,
    updated_at_ms: u64,
    delisted_at_ms: Option<u64>,
}

static STARTER_RECORDS: OnceLock<BTreeMap<String, ResourceReleaseRecord>> = OnceLock::new();

pub fn starter_records() -> &'static BTreeMap<String, ResourceReleaseRecord> {
    STARTER_RECORDS.get_or_init(|| {
        let rows: Vec<EmbeddedStarterRecord> = serde_json::from_str(STARTER_CATALOG_JSON)
            .expect("embedded creator_marketplace starter_catalog.json must be valid");
        let mut map = BTreeMap::new();
        for row in rows {
            let publisher_id = match row.starter_channel.as_str() {
                "official" => OFFICIAL_STARTER_ACCOUNT_ID.to_string(),
                "verified-cc0" => VERIFIED_CC0_STARTER_ACCOUNT_ID.to_string(),
                other => panic!("unknown starter channel in starter_catalog.json: {other}"),
            };
            map.insert(
                row.id.clone(),
                ResourceReleaseRecord {
                    id: row.id,
                    publisher_id,
                    package_id: row.package_id,
                    name: row.name,
                    description: row.description,
                    kind: row.kind,
                    resource_version: row.resource_version,
                    minimum_studio_version: row.minimum_studio_version,
                    release_ordinal: row.release_ordinal,
                    tags: row.tags,
                    license: row.license,
                    contains_ai: row.contains_ai,
                    engines: row.engines,
                    provenance_origin: row.provenance_origin,
                    manifest: row.manifest,
                    manifest_hash: row.manifest_hash,
                    manifest_byte_size: row.manifest_byte_size,
                    created_at_ms: row.created_at_ms,
                    updated_at_ms: row.updated_at_ms,
                    delisted_at_ms: row.delisted_at_ms,
                },
            );
        }
        map
    })
}

pub fn is_starter_system_account(account_id: &str) -> bool {
    account_id == OFFICIAL_STARTER_ACCOUNT_ID || account_id == VERIFIED_CC0_STARTER_ACCOUNT_ID
}

pub(super) fn starter_system_profile(account_id: &str) -> Option<Profile> {
    if account_id == OFFICIAL_STARTER_ACCOUNT_ID {
        return Some(Profile {
            name: Some("ToonStudio 공식".to_string()),
            email: None,
            avatar: Some("#b4532a".to_string()),
            active: true,
            role: "user".to_string(),
        });
    }
    if account_id == VERIFIED_CC0_STARTER_ACCOUNT_ID {
        return Some(Profile {
            name: Some("ToonStudio 검수 CC0".to_string()),
            email: None,
            avatar: Some("#3b82f6".to_string()),
            active: true,
            role: "user".to_string(),
        });
    }
    None
}

pub(super) fn load_marketplace_profiles<'a>(
    state: &CoreState,
    ids: impl IntoIterator<Item = &'a str>,
    include_email: bool,
) -> Result<Profiles, ApiError> {
    let collected: Vec<&'a str> = ids.into_iter().collect();
    let mut profiles = state.domain_profiles(collected.iter().copied(), include_email)?;
    for id in collected {
        if profiles.get(id).is_none() {
            if let Some(starter_prof) = starter_system_profile(id) {
                profiles.insert_if_absent(id.to_string(), starter_prof);
            }
        }
    }
    Ok(profiles)
}

pub fn starter_catalog_enabled(ledger: &CreatorMarketplaceLedger) -> bool {
    !ledger.disable_starter_catalog
}

pub fn effective_resource<'a>(
    ledger: &'a CreatorMarketplaceLedger,
    id: &str,
) -> Option<&'a ResourceReleaseRecord> {
    if let Some(rec) = ledger.resources.get(id) {
        return Some(rec);
    }
    if starter_catalog_enabled(ledger) {
        return starter_records().get(id);
    }
    None
}

pub fn effective_package_releases<'a>(
    ledger: &'a CreatorMarketplaceLedger,
    publisher_id: &str,
    package_id: &str,
) -> Vec<&'a ResourceReleaseRecord> {
    let mut rows: Vec<&'a ResourceReleaseRecord> = ledger
        .resources
        .values()
        .filter(|r| r.publisher_id == publisher_id && r.package_id == package_id)
        .collect();
    if starter_catalog_enabled(ledger) {
        for rec in starter_records().values() {
            if rec.publisher_id == publisher_id
                && rec.package_id == package_id
                && !ledger.resources.contains_key(&rec.id)
            {
                rows.push(rec);
            }
        }
    }
    rows
}
