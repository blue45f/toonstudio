#![forbid(unsafe_code)]
//! `canon-characters` / `comic-world` 인메모리 저장소 연산 (`storage_me` 하위 모듈).

use serde_json::{json, Value};
use std::sync::RwLock;

use super::{lock_read, lock_write};
use crate::routes::me_canon_world::normalize_comic_world_document;
use crate::storage_domain_types::{CanonSnapshotRecord, ComicWorldSnapshotRecord};
use crate::storage_inner::StoreInner;
use crate::storage_types::StorageError;

pub(crate) fn get_canon_characters(
    inner: &RwLock<StoreInner>,
    owner_id: &str,
) -> Result<CanonSnapshotRecord, StorageError> {
    let g = lock_read(inner)?;
    Ok(g.canon_characters
        .get(owner_id)
        .cloned()
        .unwrap_or_else(|| CanonSnapshotRecord {
            owner_id: owner_id.to_string(),
            revision: 0,
            document: json!({ "version": 1, "sheets": [], "usage": [] }),
            updated_at: None,
        }))
}

fn canon_conflict(latest: &impl serde::Serialize) -> StorageError {
    StorageError::Conflict {
        code: "canon_revision_conflict".into(),
        message: "다른 화면에서 캐릭터 자료실이 변경됐어요. 보관할 버전을 선택해 주세요.".into(),
        details: Some(json!({ "latest": latest })),
    }
}

pub(crate) fn save_canon_characters(
    inner: &RwLock<StoreInner>,
    owner_id: &str,
    base_rev: i64,
    doc: Value,
    now_iso: &str,
) -> Result<CanonSnapshotRecord, StorageError> {
    let mut g = lock_write(inner)?;
    if let Some(slot) = g.canon_characters.get_mut(owner_id) {
        if slot.revision != base_rev {
            return Err(canon_conflict(&*slot));
        }
        slot.revision += 1;
        slot.document = doc;
        slot.updated_at = Some(now_iso.to_string());
        return Ok(slot.clone());
    }
    if base_rev != 0 {
        return Err(canon_conflict(&CanonSnapshotRecord {
            owner_id: owner_id.to_string(),
            revision: 0,
            document: json!({ "version": 1, "sheets": [], "usage": [] }),
            updated_at: None,
        }));
    }
    let next = CanonSnapshotRecord {
        owner_id: owner_id.to_string(),
        revision: 1,
        document: doc,
        updated_at: Some(now_iso.to_string()),
    };
    g.canon_characters.insert(owner_id.to_string(), next.clone());
    Ok(next)
}

pub(crate) fn get_comic_world(
    inner: &RwLock<StoreInner>,
    owner_id: &str,
) -> Result<ComicWorldSnapshotRecord, StorageError> {
    let g = lock_read(inner)?;
    Ok(g.comic_worlds
        .get(owner_id)
        .cloned()
        .unwrap_or_else(|| ComicWorldSnapshotRecord {
            owner_id: owner_id.to_string(),
            revision: 0,
            document: json!({ "version": 1, "places": [], "rules": [] }),
            updated_at: None,
        }))
}

fn world_conflict(latest: &impl serde::Serialize) -> StorageError {
    StorageError::Conflict {
        code: "world_revision_conflict".into(),
        message: "다른 화면에서 세계관 자료실이 변경됐어요. 보관할 버전을 선택해 주세요.".into(),
        details: Some(json!({ "latest": latest })),
    }
}

pub(crate) fn save_comic_world(
    inner: &RwLock<StoreInner>,
    owner_id: &str,
    base_rev: i64,
    doc: Value,
    now_iso: &str,
) -> Result<ComicWorldSnapshotRecord, StorageError> {
    let mut g = lock_write(inner)?;
    if let Some(slot) = g.comic_worlds.get_mut(owner_id) {
        if slot.revision != base_rev {
            return Err(world_conflict(&*slot));
        }
        let normalized = normalize_comic_world_document(&doc, &slot.document, now_iso)?;
        slot.revision += 1;
        slot.document = normalized;
        slot.updated_at = Some(now_iso.to_string());
        return Ok(slot.clone());
    }
    let empty_doc = json!({ "version": 1, "places": [], "rules": [] });
    if base_rev != 0 {
        return Err(world_conflict(&ComicWorldSnapshotRecord {
            owner_id: owner_id.to_string(),
            revision: 0,
            document: empty_doc,
            updated_at: None,
        }));
    }
    let normalized = normalize_comic_world_document(&doc, &empty_doc, now_iso)?;
    let next = ComicWorldSnapshotRecord {
        owner_id: owner_id.to_string(),
        revision: 1,
        document: normalized,
        updated_at: Some(now_iso.to_string()),
    };
    g.comic_worlds.insert(owner_id.to_string(), next.clone());
    Ok(next)
}
