#![forbid(unsafe_code)]
//! 공식·CC0·GPT25·절차형 스타터 마켓플레이스 카탈로그 정적 시드 로더 및 원장 실체화기.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;
use serde_json::{json, Value};

use super::types::{package_key, PackageModerationRecord, ResourceReleaseRecord};
use super::CreatorMarketplaceLedger;
use crate::crypto::format_iso8601_utc;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;
use crate::storage_types::UserRecord;

const STARTER_CATALOG_SEED_JSON: &str = include_str!("starter_catalog_seed.json");

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawStarterSeed {
    id: String,
    publisher_id: String,
    publisher_name: String,
    publisher_avatar: Option<String>,
    package_id: String,
    kind: String,
    resource_version: String,
    minimum_studio_version: String,
    name: String,
    description: String,
    license: String,
    tags: Vec<String>,
    manifest: Value,
    manifest_hash: String,
    manifest_byte_size: usize,
    created_at_ms: u64,
    updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StarterPublisherProfile {
    pub id: String,
    pub name: String,
    pub avatar: Option<String>,
}

struct StarterCatalog {
    records: Vec<ResourceReleaseRecord>,
    by_id: HashMap<String, usize>,
    publishers: HashMap<String, StarterPublisherProfile>,
}

static STARTER_CATALOG: OnceLock<StarterCatalog> = OnceLock::new();

fn load_catalog() -> &'static StarterCatalog {
    STARTER_CATALOG.get_or_init(|| {
        let raw_items: Vec<RawStarterSeed> = serde_json::from_str(STARTER_CATALOG_SEED_JSON)
            .expect("starter_catalog_seed.json must be valid starter catalog JSON");
        let mut records = Vec::with_capacity(raw_items.len());
        let mut by_id = HashMap::with_capacity(raw_items.len());
        let mut publishers: HashMap<String, StarterPublisherProfile> = HashMap::new();

        for raw in raw_items {
            let contains_ai = raw
                .manifest
                .get("containsAi")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let engines = raw
                .manifest
                .get("compatibility")
                .and_then(|c| c.get("engines"))
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let provenance_origin = raw
                .manifest
                .get("provenance")
                .and_then(|p| p.get("origin"))
                .and_then(Value::as_str)
                .unwrap_or("original")
                .to_string();

            let idx = records.len();
            let id_key = raw.id.to_ascii_lowercase();
            publishers
                .entry(raw.publisher_id.clone())
                .or_insert_with(|| StarterPublisherProfile {
                    id: raw.publisher_id.clone(),
                    name: raw.publisher_name.clone(),
                    avatar: raw.publisher_avatar.clone(),
                });
            records.push(ResourceReleaseRecord {
                id: raw.id,
                publisher_id: raw.publisher_id,
                package_id: raw.package_id,
                name: raw.name,
                description: raw.description,
                kind: raw.kind,
                resource_version: raw.resource_version,
                minimum_studio_version: raw.minimum_studio_version,
                release_ordinal: 1,
                tags: raw.tags,
                license: raw.license,
                contains_ai,
                engines,
                provenance_origin,
                manifest: raw.manifest,
                manifest_hash: raw.manifest_hash,
                manifest_byte_size: raw.manifest_byte_size,
                created_at_ms: raw.created_at_ms,
                updated_at_ms: raw.updated_at_ms,
                delisted_at_ms: None,
            });
            by_id.insert(id_key, idx);
        }

        StarterCatalog {
            records,
            by_id,
            publishers,
        }
    })
}

pub fn all_starters() -> &'static [ResourceReleaseRecord] {
    &load_catalog().records
}

pub fn find_starter_by_id(id: &str) -> Option<&'static ResourceReleaseRecord> {
    let catalog = load_catalog();
    let idx = catalog.by_id.get(&id.trim().to_ascii_lowercase()).copied()?;
    catalog.records.get(idx)
}

pub fn starter_publisher_profile(publisher_id: &str) -> Option<&'static StarterPublisherProfile> {
    load_catalog().publishers.get(publisher_id)
}

pub fn starter_publisher_ids() -> impl Iterator<Item = &'static str> {
    load_catalog().publishers.keys().map(String::as_str)
}

/// 공식·CC0·GPT25·절차형 스타터를 최초 획득/설치 확인 시 원장과 사용자 저장소에 1회 실체화한다.
pub fn materialize_starter_into_ledger(
    state: &CoreState,
    ledger: &mut CreatorMarketplaceLedger,
    release_id: &str,
) -> Result<Option<ResourceReleaseRecord>, ApiError> {
    if let Some(existing) = ledger.resources.get(release_id) {
        return Ok(Some(existing.clone()));
    }
    let Some(starter) = find_starter_by_id(release_id) else {
        return Ok(None);
    };

    if state.storage.find_user_by_id(&starter.publisher_id).is_none() {
        let profile = starter_publisher_profile(&starter.publisher_id);
        let name = profile
            .map(|p| p.name.clone())
            .unwrap_or_else(|| "ToonStudio 공식".to_string());
        let avatar = profile
            .and_then(|p| p.avatar.clone())
            .unwrap_or_default();
        let created_iso = format_iso8601_utc(starter.created_at_ms);
        state
            .storage
            .create_user(UserRecord {
                id: starter.publisher_id.clone(),
                email: format!("starter-{}@system.toonstudio.invalid", starter.publisher_id),
                name: Some(name),
                image: None,
                avatar,
                role: "user".into(),
                password_hash: None,
                email_verified_at: Some(created_iso.clone()),
                status: "active".into(),
                session_version: 1,
                linked_providers: Default::default(),
                created_at: created_iso,
                bio: None,
                creator_role_profile: None,
                region_settings: None,
                deleted_at: None,
            })
            .map_err(|err| {
                ApiError::new(
                    503,
                    json!({
                        "statusCode": 503,
                        "error": "Service Unavailable",
                        "message": err.to_string(),
                    }),
                )
            })?;
    }

    ledger
        .resources
        .entry(starter.id.clone())
        .or_insert_with(|| starter.clone());

    let pkey = package_key(&starter.publisher_id, &starter.package_id);
    ledger
        .package_moderation
        .entry(pkey)
        .or_insert_with(|| PackageModerationRecord {
            publisher_id: starter.publisher_id.clone(),
            package_id: starter.package_id.clone(),
            state: "active".into(),
            revision: 0,
            hidden_at_ms: None,
            current_decision_id: None,
            updated_at_ms: starter.updated_at_ms,
        });

    Ok(ledger.resources.get(&starter.id).cloned())
}
