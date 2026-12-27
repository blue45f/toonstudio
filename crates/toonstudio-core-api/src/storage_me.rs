//! `me` / `canon-characters` / `comic-world` 인메모리 저장소 연산.

use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::RwLock;

use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::routes::me_canon_world::normalize_comic_world_document;
use crate::routes::me_validation::empty_creator_role_profile;
use crate::storage_domain_types::{
    CanonSnapshotRecord, CollectionMutationCommand, ComicWorldSnapshotRecord, MeCollectionRecord,
    MeMergeInput, MeRatingRecord, MeReadRecord, MeReviewInput, MeReviewRecord, UserProfilePatch,
};
use crate::storage_inner::StoreInner;
use crate::storage_types::{StorageError, UserRecord};

const MARKET_THREAD_PREFIX: &str = "toonspectrum:market-package:";

fn lock_write(
    inner: &RwLock<StoreInner>,
) -> Result<std::sync::RwLockWriteGuard<'_, StoreInner>, StorageError> {
    inner
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))
}

fn lock_read(
    inner: &RwLock<StoreInner>,
) -> Result<std::sync::RwLockReadGuard<'_, StoreInner>, StorageError> {
    inner
        .read()
        .map_err(|_| StorageError::Unavailable("lock".into()))
}

fn creator_role_profile_or_empty<'a>(
    opt: &'a Option<Value>,
    fallback: &'a mut Option<Value>,
) -> &'a Value {
    match opt {
        Some(p) => p,
        None => fallback.get_or_insert_with(empty_creator_role_profile),
    }
}

pub(crate) fn get_me_snapshot(
    inner: &RwLock<StoreInner>,
    uid: &str,
) -> Result<Value, StorageError> {
    let g = lock_read(inner)?;
    let me = g.users_by_id.get(uid);
    if let Some(u) = me {
        if u.status != "active" {
            let mut empty_profile = None;
            let creator_role_profile =
                creator_role_profile_or_empty(&u.creator_role_profile, &mut empty_profile);
            return Ok(json!({
                "profile": {
                    "id": uid,
                    "status": u.status,
                    "creatorRoleProfile": creator_role_profile,
                    "regionSettings": u.region_settings,
                },
                "ratings": {},
                "reads": {},
                "subscriptions": {},
                "reviews": {},
                "likedReviews": {},
                "collections": [],
            }));
        }
    }
    let mut ratings = Map::new();
    for ((u, tid), r) in &g.me_ratings {
        if u == uid && !tid.starts_with(MARKET_THREAD_PREFIX) { ratings.insert(tid.clone(), json!(f64::from(r.value_x10) / 10.0)); }
    }
    let mut reads = Map::new();
    for ((u, tid), r) in &g.me_reads {
        if u == uid && !tid.starts_with(MARKET_THREAD_PREFIX) { reads.insert(tid.clone(), json!(r.state)); }
    }
    let mut subscriptions = Map::new();
    for (u, tid) in g.me_subscriptions.keys() {
        if u == uid && !tid.starts_with(MARKET_THREAD_PREFIX) { subscriptions.insert(tid.clone(), Value::Bool(true)); }
    }
    let mut reviews = Map::new();
    for ((u, tid), rv) in &g.me_reviews {
        if u == uid && !tid.starts_with(MARKET_THREAD_PREFIX) {
            reviews.insert(
                tid.clone(),
                json!({
                    "rating": f64::from(rv.rating_x10) / 10.0,
                    "text": rv.text,
                    "tags": rv.tags,
                    "spoiler": rv.spoiler,
                    "createdAt": rv.created_at,
                }),
            );
        }
    }
    let mut liked_reviews = Map::new();
    for (u, rid) in g.me_review_likes.keys() {
        if u == uid {
            liked_reviews.insert(rid.clone(), Value::Bool(true));
        }
    }
    let mut cols: Vec<&MeCollectionRecord> = g
        .me_collections
        .values()
        .filter(|c| c.user_id == uid)
        .collect();
    cols.sort_by(|a, b| {
        a.created_at
            .cmp(&b.created_at)
            .then_with(|| a.id.cmp(&b.id))
    });
    let col_json: Vec<Value> = cols
        .into_iter()
        .map(|c| {
            let tids: Vec<&String> = c
                .title_ids
                .iter()
                .filter(|t| !t.starts_with(MARKET_THREAD_PREFIX))
                .collect();
            json!({
                "id": c.id,
                "name": c.name,
                "emoji": c.emoji,
                "titleIds": tids,
                "createdAt": c.created_at,
            })
        })
        .collect();
    let profile = if let Some(u) = me {
        let mut empty_profile = None;
        let creator_role_profile =
            creator_role_profile_or_empty(&u.creator_role_profile, &mut empty_profile);
        json!({
            "id": u.id,
            "name": u.name,
            "image": u.image,
            "avatar": u.avatar,
            "email": u.email,
            "bio": u.bio,
            "status": u.status,
            "creatorRoleProfile": creator_role_profile,
            "regionSettings": u.region_settings,
        })
    } else {
        json!({
            "id": Value::Null,
            "name": Value::Null,
            "image": Value::Null,
            "avatar": Value::Null,
            "email": Value::Null,
            "bio": Value::Null,
            "status": Value::Null,
            "creatorRoleProfile": empty_creator_role_profile(),
            "regionSettings": Value::Null,
        })
    };
    Ok(json!({
        "profile": profile,
        "ratings": ratings,
        "reads": reads,
        "subscriptions": subscriptions,
        "reviews": reviews,
        "likedReviews": liked_reviews,
        "collections": col_json,
    }))
}
pub(crate) fn update_user_profile(
    inner: &RwLock<StoreInner>,
    uid: &str,
    patch: UserProfilePatch,
) -> Result<UserRecord, StorageError> {
    let mut g = lock_write(inner)?;
    let Some(u) = g.users_by_id.get_mut(uid) else {
        return Err(StorageError::BadRequest("사용자를 찾을 수 없어요.".into()));
    };
    if let Some(name) = patch.name {
        u.name = Some(name);
    }
    if let Some(bio_opt) = patch.bio {
        u.bio = bio_opt;
    }
    if let Some(img_opt) = patch.image {
        u.image = img_opt;
    }
    if let Some(role_prof) = patch.creator_role_profile {
        u.creator_role_profile = Some(role_prof);
    }
    if let Some(reg) = patch.region_settings {
        u.region_settings = Some(reg);
    }
    Ok(u.clone())
}

pub(crate) fn soft_delete_user_inner(
    inner: &RwLock<StoreInner>,
    uid: &str,
    now_iso: &str,
) -> Result<(String, UserRecord), StorageError> {
    let mut g = lock_write(inner)?;
    let (old_email, anon_email, updated) = {
        let Some(existing) = g.users_by_id.get_mut(uid) else {
            return Err(StorageError::BadRequest("사용자를 찾을 수 없어요.".into()));
        };
        if existing.status == "merged" {
            return Err(StorageError::BadRequest("사용자를 찾을 수 없어요.".into()));
        }
        let old_email = existing.email.clone();
        let digest = sha256_hex(uid.as_bytes());
        let suffix = &digest[..16.min(digest.len())];
        let anon_email = format!("deleted-{suffix}@deleted.toonstudio.invalid");
        existing.email.clone_from(&anon_email);
        existing.name = Some("탈퇴한 사용자".into());
        existing.image = None;
        existing.avatar = "#5b5751".into();
        existing.bio = None;
        existing.password_hash = None;
        existing.status = "deleted".into();
        existing.session_version += 1;
        existing.creator_role_profile = Some(empty_creator_role_profile());
        existing.region_settings = None;
        existing.deleted_at = Some(now_iso.to_string());
        existing.linked_providers.clear();
        (old_email, anon_email, existing.clone())
    };
    g.user_id_by_email.remove(&old_email);
    g.user_id_by_email.insert(anon_email, uid.to_string());
    Ok((old_email, updated))
}

pub(crate) fn upsert_me_review(
    inner: &RwLock<StoreInner>,
    uid: &str,
    input: MeReviewInput,
) -> Result<(MeReviewRecord, MeRatingRecord), StorageError> {
    let mut g = lock_write(inner)?;
    let key = (uid.to_string(), input.title_id.clone());
    let review_id = g
        .me_reviews
        .get(&key)
        .map(|r| r.id.clone())
        .unwrap_or_else(random_uuid_v4);
    let rev = MeReviewRecord {
        id: review_id.clone(),
        user_id: uid.to_string(),
        title_id: input.title_id.clone(),
        rating_x10: input.rating_x10,
        text: input.text,
        tags: input.tags,
        spoiler: input.spoiler,
        hidden: false,
        created_at: input.created_at.clone(),
    };
    let rate = MeRatingRecord {
        user_id: uid.to_string(),
        title_id: input.title_id,
        value_x10: input.rating_x10,
        updated_at: input.created_at,
    };
    g.me_review_id_index.insert(review_id, key.clone());
    g.me_reviews.insert(key.clone(), rev.clone());
    g.me_ratings.insert(key, rate.clone());
    Ok((rev, rate))
}

pub(crate) fn delete_me_review(
    inner: &RwLock<StoreInner>,
    uid: &str,
    title_id: &str,
) -> Result<(), StorageError> {
    let mut g = lock_write(inner)?;
    if let Some(old) = g
        .me_reviews
        .remove(&(uid.to_string(), title_id.to_string()))
    {
        g.me_review_id_index.remove(&old.id);
    }
    Ok(())
}

pub(crate) fn toggle_me_review_like(
    inner: &RwLock<StoreInner>,
    uid: &str,
    review_id: &str,
) -> Result<bool, StorageError> {
    if review_id.starts_with("market-comment:") || review_id.starts_with("market-review:") {
        return Err(StorageError::NotFound("리뷰를 찾을 수 없어요.".into()));
    }
    let mut g = lock_write(inner)?;
    let visible = g
        .me_review_id_index
        .get(review_id)
        .and_then(|k| g.me_reviews.get(k))
        .is_some_and(|rv| {
            !rv.hidden
                && g.users_by_id
                    .get(&rv.user_id)
                    .is_some_and(|author| author.status == "active" || rv.user_id == uid)
        });
    if !visible {
        return Err(StorageError::NotFound("리뷰를 찾을 수 없어요.".into()));
    }
    let key = (uid.to_string(), review_id.to_string());
    if g.me_review_likes.remove(&key).is_some() {
        Ok(false)
    } else {
        g.me_review_likes.insert(key, "liked".into());
        Ok(true)
    }
}

pub(crate) fn list_me_reviews_for_title(
    inner: &RwLock<StoreInner>,
    title_id: &str,
) -> Vec<(MeReviewRecord, Vec<String>)> {
    if title_id.trim().starts_with(MARKET_THREAD_PREFIX) {
        return Vec::new();
    }
    let Ok(g) = inner.read() else {
        return Vec::new();
    };
    let reviews: Vec<&MeReviewRecord> = g
        .me_reviews
        .values()
        .filter(|rv| {
            rv.title_id == title_id
                && !rv.hidden
                && !rv.title_id.trim().starts_with(MARKET_THREAD_PREFIX)
        })
        .collect();
    if reviews.is_empty() {
        return Vec::new();
    }
    let mut likers_by_review: HashMap<&str, Vec<String>> = HashMap::with_capacity(reviews.len());
    for rv in &reviews {
        likers_by_review.insert(rv.id.as_str(), Vec::new());
    }
    for (liker_id, review_id) in g.me_review_likes.keys() {
        if let Some(likers) = likers_by_review.get_mut(review_id.as_str()) {
            likers.push(liker_id.clone());
        }
    }
    let mut out = Vec::with_capacity(reviews.len());
    for rv in reviews {
        let likers = likers_by_review.remove(rv.id.as_str()).unwrap_or_default();
        out.push((rv.clone(), likers));
    }
    out
}

pub(crate) fn list_public_me_review_ids(inner: &RwLock<StoreInner>) -> Vec<String> {
    let Ok(g) = inner.read() else {
        return Vec::new();
    };
    g.me_reviews
        .values()
        .filter(|rv| !rv.hidden && !rv.title_id.trim().starts_with(MARKET_THREAD_PREFIX))
        .map(|rv| rv.id.clone())
        .collect()
}

pub(crate) fn upsert_me_rating(
    inner: &RwLock<StoreInner>,
    uid: &str,
    title_id: &str,
    value_x10: Option<i32>,
    now_iso: &str,
) -> Result<Option<MeRatingRecord>, StorageError> {
    let mut g = lock_write(inner)?;
    let key = (uid.to_string(), title_id.to_string());
    let Some(val) = value_x10 else {
        g.me_ratings.remove(&key);
        return Ok(None);
    };
    let rec = MeRatingRecord {
        user_id: uid.to_string(),
        title_id: title_id.to_string(),
        value_x10: val,
        updated_at: now_iso.to_string(),
    };
    g.me_ratings.insert(key, rec.clone());
    Ok(Some(rec))
}

pub(crate) fn upsert_me_read(
    inner: &RwLock<StoreInner>,
    uid: &str,
    title_id: &str,
    state: Option<String>,
) -> Result<Option<MeReadRecord>, StorageError> {
    let mut g = lock_write(inner)?;
    let key = (uid.to_string(), title_id.to_string());
    let Some(st) = state else {
        g.me_reads.remove(&key);
        return Ok(None);
    };
    let rec = MeReadRecord {
        user_id: uid.to_string(),
        title_id: title_id.to_string(),
        state: st,
    };
    g.me_reads.insert(key, rec.clone());
    Ok(Some(rec))
}

pub(crate) fn toggle_me_subscription(
    inner: &RwLock<StoreInner>,
    uid: &str,
    title_id: &str,
) -> Result<bool, StorageError> {
    let mut g = lock_write(inner)?;
    let key = (uid.to_string(), title_id.to_string());
    if g.me_subscriptions.remove(&key).is_some() {
        Ok(false)
    } else {
        g.me_subscriptions.insert(key, "subscribed".into());
        Ok(true)
    }
}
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
