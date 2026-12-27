//! 확장 이관 도메인용 `RustDbStorage` WAL 트랜잭션·SQL 영속화 및 실패 롤백 헬퍼.

use serde_json::{json, Value};
use std::collections::HashMap;
use toonstudio_rust_db::{DbValue, ToonDbError, TxnId};

use crate::crypto::sha256_hex;
use crate::rust_db_adapter::{persist_user_txn, upsert_kv_txn};
use crate::rust_db_hydration::{DbHandle, WriteFaultInjector};
use crate::storage::InMemoryStorage;
use crate::storage_domain_types::{
    CanonSnapshotRecord, CollectionMutationCommand, ComicWorldSnapshotRecord, MeCollectionRecord,
    MeMergeInput, MeRatingRecord, MeReadRecord, MeReviewInput, MeReviewRecord, UserProfilePatch,
};
use crate::storage_types::{StorageError, UserRecord};

fn pair_key(a: &str, b: &str) -> String {
    let mut buf = String::with_capacity(a.len() + 1 + b.len());
    buf.push_str(a);
    buf.push('\n');
    buf.push_str(b);
    sha256_hex(buf.as_bytes())
}

fn delete_kv_txn(db: &mut DbHandle, txn: TxnId, ns: &str, key: &str) -> Result<(), ToonDbError> {
    db.execute_in_txn(
        txn,
        "DELETE FROM core_state_kv WHERE ns = $1 AND k = $2",
        &[DbValue::Text(ns.into()), DbValue::Text(key.into())],
    )?;
    Ok(())
}
fn persist_rating_txn(
    db: &mut DbHandle,
    txn: TxnId,
    r: &MeRatingRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "me_rating", &pair_key(&r.user_id, &r.title_id), r)?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO me_rating (userId, titleId, valueX10, updatedAt) VALUES ($1, $2, $3, $4)",
        &[
            DbValue::Text(r.user_id.clone()),
            DbValue::Text(r.title_id.clone()),
            DbValue::Int64(i64::from(r.value_x10)),
            DbValue::Text(r.updated_at.clone()),
        ],
    )?;
    Ok(())
}

fn persist_read_txn(db: &mut DbHandle, txn: TxnId, r: &MeReadRecord) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "me_read", &pair_key(&r.user_id, &r.title_id), r)?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO me_read (userId, titleId, state) VALUES ($1, $2, $3)",
        &[
            DbValue::Text(r.user_id.clone()),
            DbValue::Text(r.title_id.clone()),
            DbValue::Text(r.state.clone()),
        ],
    )?;
    Ok(())
}

fn persist_sub_txn(
    db: &mut DbHandle,
    txn: TxnId,
    uid: &str,
    title_id: &str,
) -> Result<(), ToonDbError> {
    let payload = json!({ "userId": uid, "titleId": title_id });
    upsert_kv_txn(db, txn, "me_sub", &pair_key(uid, title_id), &payload)?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO me_subscription (userId, titleId) VALUES ($1, $2)",
        &[DbValue::Text(uid.into()), DbValue::Text(title_id.into())],
    )?;
    Ok(())
}

fn persist_review_txn(
    db: &mut DbHandle,
    txn: TxnId,
    rv: &MeReviewRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(
        db,
        txn,
        "me_review",
        &pair_key(&rv.user_id, &rv.title_id),
        rv,
    )?;
    let tags_json = serde_json::to_string(&rv.tags).unwrap_or_else(|_| "[]".into());
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO me_review (id, userId, titleId, ratingX10, text, tagsJson, spoiler, hidden, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        &[
            DbValue::Text(rv.id.clone()),
            DbValue::Text(rv.user_id.clone()),
            DbValue::Text(rv.title_id.clone()),
            DbValue::Int64(i64::from(rv.rating_x10)),
            DbValue::Text(rv.text.clone()),
            DbValue::Text(tags_json),
            DbValue::Int64(i64::from(rv.spoiler)),
            DbValue::Int64(i64::from(rv.hidden)),
            DbValue::Text(rv.created_at.clone()),
        ],
    )?;
    Ok(())
}

fn persist_collection_txn(
    db: &mut DbHandle,
    txn: TxnId,
    c: &MeCollectionRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "me_collection", &c.id, c)?;
    let tids_json = serde_json::to_string(&c.title_ids).unwrap_or_else(|_| "[]".into());
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO me_collection (id, userId, name, emoji, titleIdsJson, createdAt) VALUES ($1, $2, $3, $4, $5, $6)",
        &[
            DbValue::Text(c.id.clone()),
            DbValue::Text(c.user_id.clone()),
            DbValue::Text(c.name.clone()),
            DbValue::Text(c.emoji.clone()),
            DbValue::Text(tids_json),
            DbValue::Text(c.created_at.clone()),
        ],
    )?;
    Ok(())
}

pub(crate) fn update_user_profile_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    patch: UserProfilePatch,
) -> Result<UserRecord, StorageError> {
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.users_by_id.get(uid).cloned());
    let updated = crate::storage_me::update_user_profile(&cache.inner, uid, patch)?;
    if let Err(err) = db.with_txn(fail, |h, txn| persist_user_txn(h, txn, &updated)) {
        if let Ok(mut g) = cache.inner.write() {
            if let Some(p) = prev {
                g.users_by_id.insert(uid.to_string(), p);
            }
        }
        return Err(err);
    }
    Ok(updated)
}

pub(crate) fn soft_delete_user_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    now_iso: &str,
) -> Result<String, StorageError> {
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.users_by_id.get(uid).cloned());
    let (old_email, updated) =
        crate::storage_me::soft_delete_user_inner(&cache.inner, uid, now_iso)?;
    if let Err(err) = db.with_txn(fail, |h, txn| persist_user_txn(h, txn, &updated)) {
        if let Ok(mut g) = cache.inner.write() {
            g.user_id_by_email.remove(&updated.email);
            if let Some(p) = prev {
                g.user_id_by_email.insert(old_email, uid.to_string());
                g.users_by_id.insert(uid.to_string(), p);
            }
        }
        return Err(err);
    }
    Ok(updated.deleted_at.unwrap_or_else(|| now_iso.to_string()))
}

pub(crate) fn upsert_me_review_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    input: MeReviewInput,
) -> Result<(), StorageError> {
    let key = (uid.to_string(), input.title_id.clone());
    let (prev_rv, prev_rt) = cache
        .inner
        .read()
        .ok()
        .map(|g| {
            (
                g.me_reviews.get(&key).cloned(),
                g.me_ratings.get(&key).cloned(),
            )
        })
        .unwrap_or((None, None));
    let (rev, rate) = crate::storage_me::upsert_me_review(&cache.inner, uid, input)?;
    if let Err(err) = db.with_txn(fail, |h, txn| {
        persist_review_txn(h, txn, &rev)?;
        persist_rating_txn(h, txn, &rate)
    }) {
        if let Ok(mut g) = cache.inner.write() {
            match prev_rv {
                Some(p) => {
                    g.me_review_id_index.insert(p.id.clone(), key.clone());
                    g.me_reviews.insert(key.clone(), p);
                }
                None => {
                    g.me_reviews.remove(&key);
                    g.me_review_id_index.remove(&rev.id);
                }
            }
            match prev_rt {
                Some(r) => {
                    g.me_ratings.insert(key, r);
                }
                None => {
                    g.me_ratings.remove(&key);
                }
            }
        }
        return Err(err);
    }
    Ok(())
}

pub(crate) fn delete_me_review_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    title_id: &str,
) -> Result<(), StorageError> {
    let key = (uid.to_string(), title_id.to_string());
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.me_reviews.get(&key).cloned());
    crate::storage_me::delete_me_review(&cache.inner, uid, title_id)?;
    let Some(old_id) = prev.as_ref().map(|p| p.id.as_str()) else {
        return Ok(());
    };
    if let Err(err) = db.with_txn(fail, |h, txn| {
        delete_kv_txn(h, txn, "me_review", &pair_key(uid, title_id))?;
        h.execute_in_txn(
            txn,
            "DELETE FROM me_review WHERE id = $1",
            &[DbValue::Text(old_id.to_string())],
        )?;
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if let Some(p) = prev {
                g.me_review_id_index.insert(p.id.clone(), key.clone());
                g.me_reviews.insert(key, p);
            }
        }
        return Err(err);
    }
    Ok(())
}

pub(crate) fn toggle_me_review_like_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    review_id: &str,
) -> Result<bool, StorageError> {
    let key = (uid.to_string(), review_id.to_string());
    let prev = cache
        .inner
        .read()
        .ok()
        .is_some_and(|g| g.me_review_likes.contains_key(&key));
    let liked = crate::storage_me::toggle_me_review_like(&cache.inner, uid, review_id)?;
    if let Err(err) = db.with_txn(fail, |h, txn| {
        if liked {
            let payload = json!({ "userId": uid, "reviewId": review_id });
            upsert_kv_txn(
                h,
                txn,
                "me_review_like",
                &pair_key(uid, review_id),
                &payload,
            )?;
            h.execute_in_txn(
                txn,
                "INSERT OR REPLACE INTO me_review_like (userId, reviewId) VALUES ($1, $2)",
                &[DbValue::Text(uid.into()), DbValue::Text(review_id.into())],
            )?;
        } else {
            delete_kv_txn(h, txn, "me_review_like", &pair_key(uid, review_id))?;
            h.execute_in_txn(
                txn,
                "DELETE FROM me_review_like WHERE userId = $1 AND reviewId = $2",
                &[DbValue::Text(uid.into()), DbValue::Text(review_id.into())],
            )?;
        }
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if prev {
                g.me_review_likes.insert(key, "liked".into());
            } else {
                g.me_review_likes.remove(&key);
            }
        }
        return Err(err);
    }
    Ok(liked)
}

pub(crate) fn upsert_me_rating_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    title_id: &str,
    value_x10: Option<i32>,
    now_iso: &str,
) -> Result<(), StorageError> {
    let key = (uid.to_string(), title_id.to_string());
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.me_ratings.get(&key).cloned());
    let next =
        crate::storage_me::upsert_me_rating(&cache.inner, uid, title_id, value_x10, now_iso)?;
    if let Err(err) = db.with_txn(fail, |h, txn| match &next {
        Some(r) => persist_rating_txn(h, txn, r),
        None => {
            delete_kv_txn(h, txn, "me_rating", &pair_key(uid, title_id))?;
            h.execute_in_txn(
                txn,
                "DELETE FROM me_rating WHERE userId = $1 AND titleId = $2",
                &[DbValue::Text(uid.into()), DbValue::Text(title_id.into())],
            )?;
            Ok(())
        }
    }) {
        if let Ok(mut g) = cache.inner.write() {
            match prev {
                Some(p) => {
                    g.me_ratings.insert(key, p);
                }
                None => {
                    g.me_ratings.remove(&key);
                }
            }
        }
        return Err(err);
    }
    Ok(())
}

pub(crate) fn upsert_me_read_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    title_id: &str,
    state: Option<String>,
) -> Result<(), StorageError> {
    let key = (uid.to_string(), title_id.to_string());
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.me_reads.get(&key).cloned());
    let next = crate::storage_me::upsert_me_read(&cache.inner, uid, title_id, state)?;
    if let Err(err) = db.with_txn(fail, |h, txn| match &next {
        Some(r) => persist_read_txn(h, txn, r),
        None => {
            delete_kv_txn(h, txn, "me_read", &pair_key(uid, title_id))?;
            h.execute_in_txn(
                txn,
                "DELETE FROM me_read WHERE userId = $1 AND titleId = $2",
                &[DbValue::Text(uid.into()), DbValue::Text(title_id.into())],
            )?;
            Ok(())
        }
    }) {
        if let Ok(mut g) = cache.inner.write() {
            match prev {
                Some(p) => {
                    g.me_reads.insert(key, p);
                }
                None => {
                    g.me_reads.remove(&key);
                }
            }
        }
        return Err(err);
    }
    Ok(())
}

pub(crate) fn toggle_me_subscription_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    title_id: &str,
) -> Result<bool, StorageError> {
    let key = (uid.to_string(), title_id.to_string());
    let prev = cache
        .inner
        .read()
        .ok()
        .is_some_and(|g| g.me_subscriptions.contains_key(&key));
    let subscribed = crate::storage_me::toggle_me_subscription(&cache.inner, uid, title_id)?;
    if let Err(err) = db.with_txn(fail, |h, txn| {
        if subscribed {
            persist_sub_txn(h, txn, uid, title_id)
        } else {
            delete_kv_txn(h, txn, "me_sub", &pair_key(uid, title_id))?;
            h.execute_in_txn(
                txn,
                "DELETE FROM me_subscription WHERE userId = $1 AND titleId = $2",
                &[DbValue::Text(uid.into()), DbValue::Text(title_id.into())],
            )?;
            Ok(())
        }
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if prev {
                g.me_subscriptions.insert(key, "subscribed".into());
            } else {
                g.me_subscriptions.remove(&key);
            }
        }
        return Err(err);
    }
    Ok(subscribed)
}

pub(crate) fn mutate_me_collection_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    cmd: CollectionMutationCommand,
    now_iso: &str,
) -> Result<Value, StorageError> {
    let target_id: Option<&str> = match &cmd {
        CollectionMutationCommand::Create { client_id, .. } => client_id.as_deref(),
        CollectionMutationCommand::Rename { id, .. }
        | CollectionMutationCommand::Delete { id }
        | CollectionMutationCommand::SetItem { id, .. }
        | CollectionMutationCommand::Toggle { id, .. } => Some(id.as_str()),
    };
    let prev_col = target_id.and_then(|id| {
        cache
            .inner
            .read()
            .ok()
            .and_then(|g| g.me_collections.get(id).cloned())
    });
    let (out, up_opt, del_opt) =
        crate::storage_me::mutate_me_collection(&cache.inner, uid, cmd, now_iso)?;
    if up_opt.is_none() && del_opt.is_none() {
        return Ok(out);
    }
    if let Err(err) = db.with_txn(fail, |h, txn| {
        if let Some(c) = &up_opt {
            persist_collection_txn(h, txn, c)?;
        }
        if let Some(del_id) = &del_opt {
            delete_kv_txn(h, txn, "me_collection", del_id)?;
            h.execute_in_txn(
                txn,
                "DELETE FROM me_collection WHERE id = $1",
                &[DbValue::Text(del_id.clone())],
            )?;
        }
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if let Some(c) = &up_opt {
                match prev_col {
                    Some(p) => {
                        g.me_collections.insert(c.id.clone(), p);
                    }
                    None => {
                        g.me_collections.remove(&c.id);
                    }
                }
            } else if let Some(p) = prev_col {
                g.me_collections.insert(p.id.clone(), p);
            }
        }
        return Err(err);
    }
    Ok(out)
}
fn persist_canon_txn(
    db: &mut DbHandle,
    txn: TxnId,
    c: &CanonSnapshotRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "canon_characters", &c.owner_id, c)?;
    let doc_json = serde_json::to_string(&c.document).unwrap_or_else(|_| "{}".into());
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO studio_character_canon (ownerId, revision, documentJson, updatedAt) VALUES ($1, $2, $3, $4)",
        &[
            DbValue::Text(c.owner_id.clone()),
            DbValue::Int64(c.revision),
            DbValue::Text(doc_json),
            c.updated_at.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
        ],
    )?;
    Ok(())
}

fn persist_world_txn(
    db: &mut DbHandle,
    txn: TxnId,
    c: &ComicWorldSnapshotRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "comic_world", &c.owner_id, c)?;
    let doc_json = serde_json::to_string(&c.document).unwrap_or_else(|_| "{}".into());
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO studio_comic_world (ownerId, revision, documentJson, updatedAt) VALUES ($1, $2, $3, $4)",
        &[
            DbValue::Text(c.owner_id.clone()),
            DbValue::Int64(c.revision),
            DbValue::Text(doc_json),
            c.updated_at.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
        ],
    )?;
    Ok(())
}

struct MeUserBackup {
    ratings: HashMap<(String, String), MeRatingRecord>,
    reads: HashMap<(String, String), MeReadRecord>,
    subs: HashMap<(String, String), String>,
    reviews: HashMap<(String, String), MeReviewRecord>,
    likes: HashMap<(String, String), String>,
    cols: HashMap<String, MeCollectionRecord>,
}

pub(crate) fn merge_me_data_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    uid: &str,
    input: MeMergeInput,
    now_iso: &str,
) -> Result<Value, StorageError> {
    let backup = {
        let g = cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("lock".into()))?;
        MeUserBackup {
            ratings: g
                .me_ratings
                .iter()
                .filter(|((u, _), _)| u == uid)
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
            reads: g
                .me_reads
                .iter()
                .filter(|((u, _), _)| u == uid)
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
            subs: g
                .me_subscriptions
                .iter()
                .filter(|((u, _), _)| u == uid)
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
            reviews: g
                .me_reviews
                .iter()
                .filter(|((u, _), _)| u == uid)
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
            likes: g
                .me_review_likes
                .iter()
                .filter(|((u, _), _)| u == uid)
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
            cols: g
                .me_collections
                .iter()
                .filter(|(_, c)| c.user_id == uid)
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
        }
    };
    let (res, touched) = crate::storage_me::merge_me_data(&cache.inner, uid, input, now_iso)?;
    if let Err(err) = db.with_txn(fail, |h, txn| {
        for r in &touched.ratings {
            persist_rating_txn(h, txn, r)?;
        }
        for r in &touched.reads {
            persist_read_txn(h, txn, r)?;
        }
        for tid in &touched.subscriptions {
            persist_sub_txn(h, txn, uid, tid)?;
        }
        for rv in &touched.reviews {
            persist_review_txn(h, txn, rv)?;
        }
        for rid in &touched.liked_reviews {
            let payload = json!({ "userId": uid, "reviewId": rid });
            upsert_kv_txn(h, txn, "me_review_like", &pair_key(uid, rid), &payload)?;
            h.execute_in_txn(
                txn,
                "INSERT OR REPLACE INTO me_review_like (userId, reviewId) VALUES ($1, $2)",
                &[DbValue::Text(uid.into()), DbValue::Text(rid.clone())],
            )?;
        }
        for c in &touched.collections {
            persist_collection_txn(h, txn, c)?;
        }
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            g.me_ratings.retain(|(u, _), _| u != uid);
            g.me_ratings.extend(backup.ratings);
            g.me_reads.retain(|(u, _), _| u != uid);
            g.me_reads.extend(backup.reads);
            g.me_subscriptions.retain(|(u, _), _| u != uid);
            g.me_subscriptions.extend(backup.subs);
            let old_rev_ids: Vec<String> = g
                .me_reviews
                .iter()
                .filter(|((u, _), _)| u == uid)
                .map(|(_, rv)| rv.id.clone())
                .collect();
            for rid in old_rev_ids {
                g.me_review_id_index.remove(&rid);
            }
            g.me_reviews.retain(|(u, _), _| u != uid);
            for (k, rv) in backup.reviews {
                g.me_review_id_index.insert(rv.id.clone(), k.clone());
                g.me_reviews.insert(k, rv);
            }
            g.me_review_likes.retain(|(u, _), _| u != uid);
            g.me_review_likes.extend(backup.likes);
            g.me_collections.retain(|_, c| c.user_id != uid);
            g.me_collections.extend(backup.cols);
        }
        return Err(err);
    }
    Ok(res)
}

pub(crate) fn save_canon_characters_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    owner_id: &str,
    base_rev: i64,
    doc: Value,
    now_iso: &str,
) -> Result<CanonSnapshotRecord, StorageError> {
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.canon_characters.get(owner_id).cloned());
    let next =
        crate::storage_me::save_canon_characters(&cache.inner, owner_id, base_rev, doc, now_iso)?;
    if let Err(err) = db.with_txn(fail, |h, txn| persist_canon_txn(h, txn, &next)) {
        if let Ok(mut g) = cache.inner.write() {
            match prev {
                Some(p) => {
                    g.canon_characters.insert(owner_id.to_string(), p);
                }
                None => {
                    g.canon_characters.remove(owner_id);
                }
            }
        }
        return Err(err);
    }
    Ok(next)
}

pub(crate) fn save_comic_world_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    owner_id: &str,
    base_rev: i64,
    doc: Value,
    now_iso: &str,
) -> Result<ComicWorldSnapshotRecord, StorageError> {
    let prev = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.comic_worlds.get(owner_id).cloned());
    let next = crate::storage_me::save_comic_world(&cache.inner, owner_id, base_rev, doc, now_iso)?;
    if let Err(err) = db.with_txn(fail, |h, txn| persist_world_txn(h, txn, &next)) {
        if let Ok(mut g) = cache.inner.write() {
            match prev {
                Some(p) => {
                    g.comic_worlds.insert(owner_id.to_string(), p);
                }
                None => {
                    g.comic_worlds.remove(owner_id);
                }
            }
        }
        return Err(err);
    }
    Ok(next)
}
