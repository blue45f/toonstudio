//! `RustDbStorage` 청크 업로드 세션·청크 원자적 영속화 및 손상 청크 삭제 보조 모듈.

use serde_json::Value;
use toonstudio_rust_db::{DbValue, ToonDbError, TxnId};

use crate::crypto::unix_timestamp_ms;
use crate::rust_db_adapter::upsert_kv_txn;
use crate::rust_db_hydration::{DbHandle, WriteFaultInjector};
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::{StorageError, UploadChunkRecord, UploadSessionRecord};

pub(crate) fn persist_upload_session_txn(
    db: &mut DbHandle,
    txn: TxnId,
    s: &UploadSessionRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "upload_session", &s.id, s)?;
    let now = unix_timestamp_ms() as i64;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO studio_chunk_upload_session (id, ownerUserId, fileName, contentType, totalBytes, chunkSizeBytes, totalChunks, expectedSha256, state, createdAt, updatedAt, expiresAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
        &[
            DbValue::Text(s.id.clone()),
            DbValue::Text(s.owner_user_id.clone()),
            DbValue::Text(s.file_name.clone()),
            DbValue::Text(s.content_type.clone()),
            DbValue::Int64(s.total_bytes as i64),
            DbValue::Int64(s.chunk_size_bytes as i64),
            DbValue::Int64(i64::from(s.total_chunks)),
            s.expected_sha256.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(s.state.clone()),
            DbValue::Int64(now),
            DbValue::Int64(now),
            DbValue::Int64(s.expires_at_ms as i64),
        ],
    )?;
    Ok(())
}

pub(crate) fn persist_upload_chunk_txn(
    db: &mut DbHandle,
    txn: TxnId,
    session_id: &str,
    chunk_index: u32,
    sha: &str,
    bytes: &[u8],
) -> Result<(), ToonDbError> {
    let now = unix_timestamp_ms() as i64;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO core_state_chunks (session_id, chunk_index, byte_length, sha256, payload) VALUES ($1, $2, $3, $4, $5)",
        &[
            DbValue::Text(session_id.into()),
            DbValue::Int64(i64::from(chunk_index)),
            DbValue::Int64(bytes.len() as i64),
            DbValue::Text(sha.into()),
            DbValue::Blob(bytes.to_vec()),
        ],
    )?;
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO studio_chunk_upload_part (sessionId, chunkIndex, byteLength, sha256, providerId, receivedAt) VALUES ($1, $2, $3, $4, 'cloudflare-r2', $5)",
        &[
            DbValue::Text(session_id.into()),
            DbValue::Int64(i64::from(chunk_index)),
            DbValue::Int64(bytes.len() as i64),
            DbValue::Text(sha.into()),
            DbValue::Int64(now),
        ],
    )?;
    Ok(())
}

fn remove_upload_chunks_txn(
    db: &mut DbHandle,
    txn: TxnId,
    session_id: &str,
) -> Result<(), ToonDbError> {
    db.execute_in_txn(
        txn,
        "DELETE FROM core_state_chunks WHERE session_id = $1",
        &[DbValue::Text(session_id.into())],
    )?;
    db.execute_in_txn(
        txn,
        "DELETE FROM studio_chunk_upload_part WHERE sessionId = $1",
        &[DbValue::Text(session_id.into())],
    )?;
    Ok(())
}

fn remove_single_chunk_txn(
    db: &mut DbHandle,
    txn: TxnId,
    session_id: &str,
    chunk_index: u32,
) -> Result<(), ToonDbError> {
    db.execute_in_txn(
        txn,
        "DELETE FROM core_state_chunks WHERE session_id = $1 AND chunk_index = $2",
        &[
            DbValue::Text(session_id.into()),
            DbValue::Int64(i64::from(chunk_index)),
        ],
    )?;
    db.execute_in_txn(
        txn,
        "DELETE FROM studio_chunk_upload_part WHERE sessionId = $1 AND chunkIndex = $2",
        &[
            DbValue::Text(session_id.into()),
            DbValue::Int64(i64::from(chunk_index)),
        ],
    )?;
    Ok(())
}

pub(crate) fn create_upload_session_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    session: UploadSessionRecord,
) -> Result<UploadSessionRecord, StorageError> {
    db.with_txn(fail, |h, txn| persist_upload_session_txn(h, txn, &session))?;
    cache.create_upload_session(session)
}

pub(crate) struct PutUploadChunkCmd<'a> {
    pub owner: &'a str,
    pub session_id: &'a str,
    pub chunk_index: u32,
    pub bytes: bytes::Bytes,
    pub now_ms: u64,
    pub ttl_ms: u64,
}

pub(crate) fn put_upload_chunk_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    cmd: PutUploadChunkCmd<'_>,
) -> Result<(bool, usize, u32, String), StorageError> {
    let PutUploadChunkCmd {
        owner,
        session_id,
        chunk_index,
        bytes,
        now_ms,
        ttl_ms,
    } = cmd;
    let (prev_sess, had_chunk) = {
        let g = cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock".into()))?;
        (
            g.upload_sessions.get(session_id).cloned(),
            g.upload_chunks
                .contains_key(&(session_id.to_string(), chunk_index)),
        )
    };
    let res = cache.put_upload_chunk(
        owner,
        session_id,
        chunk_index,
        bytes.clone(),
        now_ms,
        ttl_ms,
    )?;
    if res.0 {
        return Ok(res);
    }
    let updated_sess = cache
        .inner
        .read()
        .ok()
        .and_then(|g| g.upload_sessions.get(session_id).cloned());
    if let Err(err) = db.with_txn(fail, |h, txn| {
        persist_upload_chunk_txn(h, txn, session_id, chunk_index, &res.3, &bytes)?;
        if let Some(s) = &updated_sess {
            persist_upload_session_txn(h, txn, s)?;
        }
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if !had_chunk {
                g.upload_chunks
                    .remove(&(session_id.to_string(), chunk_index));
            }
            if let Some(ps) = prev_sess {
                g.upload_sessions.insert(session_id.to_string(), ps);
            }
        }
        return Err(err);
    }
    Ok(res)
}

pub(crate) fn complete_upload_session_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    owner: &str,
    session_id: &str,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let (prev_sess, prev_chunks) = {
        let g = cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock".into()))?;
        let ps = g.upload_sessions.get(session_id).cloned();
        let pcs: Vec<(u32, UploadChunkRecord)> = ps
            .as_ref()
            .map(|s| {
                (0..s.total_chunks)
                    .filter_map(|i| {
                        g.upload_chunks
                            .get(&(session_id.to_string(), i))
                            .map(|c| (i, c.clone()))
                    })
                    .collect()
            })
            .unwrap_or_default();
        (ps, pcs)
    };
    match cache.complete_upload_session(owner, session_id, now_ms) {
        Ok(out) => {
            let updated_sess = cache
                .inner
                .read()
                .ok()
                .and_then(|g| g.upload_sessions.get(session_id).cloned());
            let digest = out
                .get("digest")
                .and_then(Value::as_str)
                .map(str::to_string);
            let src_val = digest.as_deref().and_then(|d| {
                cache
                    .inner
                    .read()
                    .ok()
                    .and_then(|g| g.source_objects.get(d).cloned())
            });
            if let Err(err) = db.with_txn(fail, |h, txn| {
                if let Some(s) = &updated_sess {
                    persist_upload_session_txn(h, txn, s)?;
                }
                if let (Some(d), Some(sv)) = (&digest, &src_val) {
                    upsert_kv_txn(h, txn, "source_object", d, sv)?;
                }
                remove_upload_chunks_txn(h, txn, session_id)
            }) {
                if let Ok(mut g) = cache.inner.write() {
                    if let Some(ps) = prev_sess {
                        g.upload_sessions.insert(session_id.to_string(), ps);
                    }
                    for (idx, chunk) in prev_chunks {
                        g.upload_chunks.insert((session_id.to_string(), idx), chunk);
                    }
                    if let Some(d) = digest {
                        g.source_objects.remove(&d);
                    }
                }
                return Err(err);
            }
            Ok(out)
        }
        Err(StorageError::Conflict {
            code,
            message,
            details,
        }) if code == "chunk_corrupt" => {
            let bad_indexes: Vec<u32> = details
                .as_ref()
                .and_then(|d| d.get("missingChunkIndexes"))
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_u64().map(|n| n as u32))
                        .collect()
                })
                .unwrap_or_default();
            db.with_txn(fail, |h, txn| {
                for idx in &bad_indexes {
                    remove_single_chunk_txn(h, txn, session_id, *idx)?;
                }
                Ok(())
            })?;
            Err(StorageError::Conflict {
                code,
                message,
                details,
            })
        }
        Err(err) => Err(err),
    }
}

pub(crate) fn abort_upload_session_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    owner: &str,
    session_id: &str,
) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
    let (prev_sess, prev_chunks) = {
        let g = cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock".into()))?;
        let ps = g.upload_sessions.get(session_id).cloned();
        let pcs: Vec<(u32, UploadChunkRecord)> = ps
            .as_ref()
            .map(|s| {
                (0..s.total_chunks)
                    .filter_map(|i| {
                        g.upload_chunks
                            .get(&(session_id.to_string(), i))
                            .map(|c| (i, c.clone()))
                    })
                    .collect()
            })
            .unwrap_or_default();
        (ps, pcs)
    };
    let out = cache.abort_upload_session(owner, session_id)?;
    if let Err(err) = db.with_txn(fail, |h, txn| {
        persist_upload_session_txn(h, txn, &out.0)?;
        remove_upload_chunks_txn(h, txn, session_id)
    }) {
        if let Ok(mut g) = cache.inner.write() {
            if let Some(ps) = prev_sess {
                g.upload_sessions.insert(session_id.to_string(), ps);
            }
            for (idx, chunk) in prev_chunks {
                g.upload_chunks.insert((session_id.to_string(), idx), chunk);
            }
        }
        return Err(err);
    }
    Ok(out)
}

pub(crate) fn purge_expired_upload_sessions_db(
    db: &mut DbHandle,
    fail: &WriteFaultInjector,
    cache: &InMemoryStorage,
    now_ms: u64,
) -> Result<(Vec<String>, usize), StorageError> {
    let backup: Vec<(UploadSessionRecord, Vec<(u32, UploadChunkRecord)>)> = {
        let g = cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock".into()))?;
        g.upload_sessions
            .values()
            .filter(|s| {
                (s.state == "uploading" && s.expires_at_ms <= now_ms)
                    || (s.state == "expired"
                        && g.upload_chunks.keys().any(|(sid, _)| sid == &s.id))
            })
            .map(|s| {
                let chunks: Vec<(u32, UploadChunkRecord)> = g
                    .upload_chunks
                    .iter()
                    .filter(|((sid, _), _)| sid == &s.id)
                    .map(|((_, idx), chunk)| (*idx, chunk.clone()))
                    .collect();
                (s.clone(), chunks)
            })
            .collect()
    };
    if backup.is_empty() {
        return Ok((Vec::new(), 0));
    }
    let (purged_ids, purged_chunks) = cache.purge_expired_upload_sessions(now_ms)?;
    let updated_sessions: Vec<UploadSessionRecord> = {
        let g = cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock".into()))?;
        purged_ids
            .iter()
            .filter_map(|sid| g.upload_sessions.get(sid).cloned())
            .collect()
    };
    if let Err(err) = db.with_txn(fail, |h, txn| {
        for sess in &updated_sessions {
            persist_upload_session_txn(h, txn, sess)?;
            remove_upload_chunks_txn(h, txn, &sess.id)?;
        }
        Ok(())
    }) {
        if let Ok(mut g) = cache.inner.write() {
            for (prev_sess, prev_chunks) in backup {
                let sid = prev_sess.id.clone();
                g.upload_sessions.insert(sid.clone(), prev_sess);
                for (idx, chunk) in prev_chunks {
                    g.upload_chunks.insert((sid.clone(), idx), chunk);
                }
            }
        }
        return Err(err);
    }
    Ok((purged_ids, purged_chunks))
}

#[cfg(test)]
mod tests {
    use crate::rust_db_adapter::RustDbStorage;
    use crate::storage::CoreStorage;
    use crate::storage_types::UploadSessionRecord;

    #[test]
    fn purge_expired_upload_sessions_db_rolls_back_on_failure_and_commits_cleanly() {
        let db = RustDbStorage::open_in_memory().unwrap();
        db.create_upload_session(UploadSessionRecord {
            id: "s-exp".into(),
            owner_user_id: "u1".into(),
            file_name: "a.bin".into(),
            content_type: "application/octet-stream".into(),
            total_bytes: 4,
            chunk_size_bytes: 4,
            total_chunks: 1,
            expected_sha256: None,
            state: "uploading".into(),
            expires_at_ms: 100,
        })
        .unwrap();
        db.put_upload_chunk("u1", "s-exp", 0, bytes::Bytes::from_static(b"1234"), 50, 50)
            .unwrap();

        db.set_fail_next_writes(1);
        assert!(db.purge_expired_upload_sessions(200).is_err());
        let (rolled_back, idxs, _) = db.get_upload_session("u1", "s-exp", 90).unwrap();
        assert_eq!(rolled_back.state, "uploading");
        assert_eq!(idxs, vec![0]);

        let (ids, count) = db.purge_expired_upload_sessions(200).unwrap();
        assert_eq!(ids, vec!["s-exp".to_string()]);
        assert_eq!(count, 1);
        let (after, after_idxs, _) = db.get_upload_session("u1", "s-exp", 200).unwrap();
        assert_eq!(after.state, "expired");
        assert!(after_idxs.is_empty());
    }

    #[test]
    fn purge_expired_upload_sessions_db_cleans_lazily_expired_session_with_chunks() {
        let db = RustDbStorage::open_in_memory().unwrap();
        db.create_upload_session(UploadSessionRecord {
            id: "s-lazy".into(),
            owner_user_id: "u1".into(),
            file_name: "lazy.bin".into(),
            content_type: "application/octet-stream".into(),
            total_bytes: 4,
            chunk_size_bytes: 4,
            total_chunks: 1,
            expected_sha256: None,
            state: "uploading".into(),
            expires_at_ms: 100,
        })
        .unwrap();
        db.put_upload_chunk("u1", "s-lazy", 0, bytes::Bytes::from_static(b"abcd"), 50, 50)
            .unwrap();

        let (touched, touched_idxs, _) = db.get_upload_session("u1", "s-lazy", 200).unwrap();
        assert_eq!(touched.state, "expired");
        assert_eq!(touched_idxs, vec![0]);

        db.set_fail_next_writes(1);
        assert!(db.purge_expired_upload_sessions(200).is_err());
        let (rolled_back, rb_idxs, _) = db.get_upload_session("u1", "s-lazy", 200).unwrap();
        assert_eq!(rolled_back.state, "expired");
        assert_eq!(rb_idxs, vec![0]);

        let (ids, count) = db.purge_expired_upload_sessions(200).unwrap();
        assert_eq!(ids, vec!["s-lazy".to_string()]);
        assert_eq!(count, 1);

        let (after, after_idxs, _) = db.get_upload_session("u1", "s-lazy", 200).unwrap();
        assert_eq!(after.state, "expired");
        assert!(after_idxs.is_empty());

        let sess_rows = db
            .execute_sql(
                "SELECT state FROM studio_chunk_upload_session WHERE id = $1",
                &[super::DbValue::Text("s-lazy".into())],
            )
            .unwrap();
        assert_eq!(
            sess_rows.rows[0].first().and_then(super::DbValue::as_str),
            Some("expired")
        );
        let chunk_rows = db
            .execute_sql(
                "SELECT session_id FROM core_state_chunks WHERE session_id = $1",
                &[super::DbValue::Text("s-lazy".into())],
            )
            .unwrap();
        assert!(chunk_rows.rows.is_empty());

        assert_eq!(db.purge_expired_upload_sessions(200).unwrap(), (vec![], 0));
    }
}
