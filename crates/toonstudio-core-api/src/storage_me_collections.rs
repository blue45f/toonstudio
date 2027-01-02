#![forbid(unsafe_code)]
//! `me` 컬렉션 변경 및 게스트 데이터 병합 연산 (`storage_me` 하위 모듈).

use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::RwLock;

use super::{get_me_snapshot, lock_write};
use crate::crypto::random_uuid_v4;
use crate::storage_domain_types::{
    CollectionMutationCommand, MeCollectionRecord, MeMergeInput, MeRatingRecord, MeReadRecord,
    MeReviewRecord,
};
use crate::storage_inner::StoreInner;
use crate::storage_types::StorageError;

pub(crate) struct MergeTouched {
    pub ratings: Vec<MeRatingRecord>,
    pub reads: Vec<MeReadRecord>,
    pub subscriptions: Vec<String>,
    pub reviews: Vec<MeReviewRecord>,
    pub liked_reviews: Vec<String>,
    pub collections: Vec<MeCollectionRecord>,
}

pub(crate) fn mutate_me_collection(
    inner: &RwLock<StoreInner>,
    uid: &str,
    cmd: CollectionMutationCommand,
    now_iso: &str,
) -> Result<(Value, Option<MeCollectionRecord>, Option<String>), StorageError> {
    let mut g = lock_write(inner)?;
    match cmd {
        CollectionMutationCommand::Create {
            client_id,
            name,
            emoji,
        } => {
            let cid = client_id.unwrap_or_else(random_uuid_v4);
            if let Some(existing) = g.me_collections.get(&cid) {
                if existing.user_id == uid && existing.name == name && existing.emoji == emoji {
                    return Ok((
                        json!({ "ok": true, "id": cid, "created": false }),
                        None,
                        None,
                    ));
                }
                return Err(StorageError::Conflict {
                    code: "COLLECTION_CONFLICT".into(),
                    message: "컬렉션 생성 요청이 기존 데이터와 충돌해요.".into(),
                    details: None,
                });
            }
            let rec = MeCollectionRecord {
                id: cid.clone(),
                user_id: uid.to_string(),
                name,
                emoji,
                title_ids: Vec::new(),
                created_at: now_iso.to_string(),
            };
            g.me_collections.insert(cid.clone(), rec.clone());
            Ok((
                json!({ "ok": true, "id": cid, "created": true }),
                Some(rec),
                None,
            ))
        }
        CollectionMutationCommand::Rename { id, name } => {
            let up = if let Some(col) = g.me_collections.get_mut(&id).filter(|c| c.user_id == uid) {
                col.name = name;
                Some(col.clone())
            } else {
                None
            };
            Ok((json!({ "ok": true, "id": id }), up, None))
        }
        CollectionMutationCommand::Delete { id } => {
            let deleted = if g.me_collections.get(&id).is_some_and(|c| c.user_id == uid) {
                g.me_collections.remove(&id).map(|c| c.id)
            } else {
                None
            };
            Ok((json!({ "ok": true, "id": id }), None, deleted))
        }
        CollectionMutationCommand::SetItem {
            id,
            title_id,
            included,
        } => {
            let Some(col) = g.me_collections.get_mut(&id).filter(|c| c.user_id == uid) else {
                return Err(StorageError::BadRequest("권한 없음".into()));
            };
            if included {
                if !col.title_ids.contains(&title_id) {
                    col.title_ids.push(title_id.clone());
                }
            } else {
                col.title_ids.retain(|t| t != &title_id);
            }
            let snap = col.clone();
            Ok((
                json!({ "ok": true, "id": id, "titleId": title_id, "included": included }),
                Some(snap),
                None,
            ))
        }
        CollectionMutationCommand::Toggle { id, title_id } => {
            let Some(col) = g.me_collections.get_mut(&id).filter(|c| c.user_id == uid) else {
                return Err(StorageError::BadRequest("권한 없음".into()));
            };
            let included = if col.title_ids.contains(&title_id) {
                col.title_ids.retain(|t| t != &title_id);
                false
            } else {
                col.title_ids.push(title_id.clone());
                true
            };
            let snap = col.clone();
            Ok((
                json!({ "ok": true, "id": id, "titleId": title_id, "included": included }),
                Some(snap),
                None,
            ))
        }
    }
}

pub(crate) fn merge_me_data(
    inner: &RwLock<StoreInner>,
    uid: &str,
    input: MeMergeInput,
    now_iso: &str,
) -> Result<(Value, MergeTouched), StorageError> {
    let mut touched = MergeTouched {
        ratings: Vec::new(),
        reads: Vec::new(),
        subscriptions: Vec::new(),
        reviews: Vec::new(),
        liked_reviews: Vec::new(),
        collections: Vec::new(),
    };
    let mut col_id_map = Map::new();
    {
        let mut g = lock_write(inner)?;
        for (tid, val) in input.ratings {
            let key = (uid.to_string(), tid.clone());
            if let std::collections::hash_map::Entry::Vacant(e) = g.me_ratings.entry(key) {
                let rec = MeRatingRecord {
                    user_id: uid.to_string(),
                    title_id: tid,
                    value_x10: val,
                    updated_at: now_iso.to_string(),
                };
                e.insert(rec.clone());
                touched.ratings.push(rec);
            }
        }
        for (tid, state) in input.reads {
            let key = (uid.to_string(), tid.clone());
            if let std::collections::hash_map::Entry::Vacant(e) = g.me_reads.entry(key) {
                let rec = MeReadRecord {
                    user_id: uid.to_string(),
                    title_id: tid,
                    state,
                };
                e.insert(rec.clone());
                touched.reads.push(rec);
            }
        }
        for tid in input.subscriptions {
            let key = (uid.to_string(), tid.clone());
            if let std::collections::hash_map::Entry::Vacant(e) = g.me_subscriptions.entry(key) {
                e.insert("subscribed".into());
                touched.subscriptions.push(tid);
            }
        }
        for rv in input.reviews {
            let key = (uid.to_string(), rv.title_id.clone());
            if let std::collections::hash_map::Entry::Vacant(e) = g.me_reviews.entry(key) {
                let rid = random_uuid_v4();
                let rec = MeReviewRecord {
                    id: rid.clone(),
                    user_id: uid.to_string(),
                    title_id: rv.title_id,
                    rating_x10: rv.rating_x10,
                    text: rv.text,
                    tags: rv.tags,
                    spoiler: rv.spoiler,
                    hidden: false,
                    created_at: rv.created_at,
                };
                let idx_key = e.key().clone();
                e.insert(rec.clone());
                g.me_review_id_index.insert(rid, idx_key);
                touched.reviews.push(rec);
            }
        }
        for rid in input.liked_reviews {
            let visible = g
                .me_review_id_index
                .get(&rid)
                .and_then(|k| g.me_reviews.get(k))
                .is_some_and(|rv| !rv.hidden);
            if visible {
                let key = (uid.to_string(), rid.clone());
                if let std::collections::hash_map::Entry::Vacant(e) = g.me_review_likes.entry(key) {
                    e.insert("liked".into());
                    touched.liked_reviews.push(rid);
                }
            }
        }
        let mut by_name: HashMap<String, String> = HashMap::new();
        let mut owned_ids: HashSet<String> = HashSet::new();
        for c in g.me_collections.values().filter(|c| c.user_id == uid) {
            by_name.insert(c.name.clone(), c.id.clone());
            owned_ids.insert(c.id.clone());
        }
        let mut updated_col_ids = HashSet::new();
        for item in input.collections {
            let resolved_id = match item.client_id {
                Some(cid) => {
                    let resolved = if owned_ids.contains(&cid) {
                        cid.clone()
                    } else if g.me_collections.contains_key(&cid) {
                        random_uuid_v4()
                    } else {
                        cid.clone()
                    };
                    col_id_map.insert(cid, Value::String(resolved.clone()));
                    resolved
                }
                None => by_name
                    .get(&item.name)
                    .cloned()
                    .unwrap_or_else(random_uuid_v4),
            };
            if !owned_ids.contains(&resolved_id) {
                let rec = MeCollectionRecord {
                    id: resolved_id.clone(),
                    user_id: uid.to_string(),
                    name: item.name.clone(),
                    emoji: item.emoji,
                    title_ids: item.title_ids,
                    created_at: now_iso.to_string(),
                };
                g.me_collections.insert(resolved_id.clone(), rec);
                by_name.insert(item.name, resolved_id.clone());
                owned_ids.insert(resolved_id.clone());
            } else if let Some(col) = g.me_collections.get_mut(&resolved_id) {
                for tid in item.title_ids {
                    if !col.title_ids.contains(&tid) {
                        col.title_ids.push(tid);
                    }
                }
            }
            updated_col_ids.insert(resolved_id);
        }
        for cid in updated_col_ids {
            if let Some(col) = g.me_collections.get(&cid) {
                touched.collections.push(col.clone());
            }
        }
    }
    let mut snapshot = get_me_snapshot(inner, uid)?;
    if let Some(obj) = snapshot.as_object_mut() {
        obj.insert("collectionIdMap".into(), Value::Object(col_id_map));
    }
    Ok((snapshot, touched))
}
