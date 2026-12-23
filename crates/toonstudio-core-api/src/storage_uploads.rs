//! 청크 업로드 세션 및 청크 저장소 무결성 영속 로직.

use serde_json::{json, Value};
use std::sync::RwLock;

use crate::crypto::sha256_hex;
use crate::storage::{summarize_upload_chunks, StoreInner};
use crate::storage_types::{StorageError, UploadChunkRecord, UploadSessionRecord};

pub(crate) fn create_upload_session(
    lock: &RwLock<StoreInner>,
    session: UploadSessionRecord,
) -> Result<UploadSessionRecord, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    g.upload_sessions
        .insert(session.id.clone(), session.clone());
    Ok(session)
}

pub(crate) fn get_upload_session(
    lock: &RwLock<StoreInner>,
    owner: &str,
    session_id: &str,
    now_ms: u64,
) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let sess = g
        .upload_sessions
        .get_mut(session_id)
        .ok_or_else(|| StorageError::NotFound("업로드 세션을 찾을 수 없습니다.".into()))?;
    if sess.owner_user_id != owner {
        return Err(StorageError::Forbidden(
            "본인의 업로드 세션만 이용할 수 있어요.".into(),
        ));
    }
    if sess.state == "uploading" && sess.expires_at_ms <= now_ms {
        sess.state = "expired".to_string();
    }
    let sess_clone = sess.clone();
    let (indexes, bytes) = summarize_upload_chunks(&g, &sess_clone);
    Ok((sess_clone, indexes, bytes))
}
pub(crate) fn put_upload_chunk(
    lock: &RwLock<StoreInner>,
    owner: &str,
    session_id: &str,
    chunk_index: u32,
    bytes: bytes::Bytes,
    now_ms: u64,
    ttl_ms: u64,
) -> Result<(bool, usize, u32, String), StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let guard = &mut *g;
    let sess = guard
        .upload_sessions
        .get_mut(session_id)
        .ok_or_else(|| StorageError::NotFound("업로드 세션을 찾을 수 없습니다.".into()))?;
    if sess.owner_user_id != owner {
        return Err(StorageError::Forbidden(
            "본인의 업로드 세션만 이용할 수 있어요.".into(),
        ));
    }
    if sess.state == "uploading" && sess.expires_at_ms <= now_ms {
        sess.state = "expired".to_string();
    }
    if sess.state == "expired" {
        return Err(StorageError::Conflict {
            code: "session_expired".into(),
            message: "업로드 세션이 만료됐어요. 새로 만들어 다시 올려주세요.".into(),
            details: None,
        });
    }
    if sess.state != "uploading" {
        return Err(StorageError::Conflict {
            code: "session_not_uploading".into(),
            message: "이미 완료·중단된 업로드 세션이에요. 새로 만들어 다시 올려주세요.".into(),
            details: None,
        });
    }
    if chunk_index >= sess.total_chunks {
        return Err(StorageError::BadRequest(
            "청크 번호가 올바르지 않아요.".into(),
        ));
    }
    let expected_len = if chunk_index == sess.total_chunks - 1 {
        (sess.total_bytes - (u64::from(chunk_index) * sess.chunk_size_bytes)) as usize
    } else {
        sess.chunk_size_bytes as usize
    };
    if bytes.len() != expected_len {
        return Err(StorageError::BadRequest(format!(
            "청크 {chunk_index}번 크기가 올바르지 않아요. {expected_len}바이트여야 해요."
        )));
    }
    let total_chunks = sess.total_chunks;
    let hash = sha256_hex(&bytes);
    let key = (session_id.to_string(), chunk_index);
    if let Some(existing) = guard.upload_chunks.get(&key) {
        let existing_hash = existing.sha256.clone();
        let count = (0..total_chunks)
            .filter(|i| {
                guard
                    .upload_chunks
                    .contains_key(&(session_id.to_string(), *i))
            })
            .count();
        return Ok((true, count, total_chunks, existing_hash));
    }
    sess.expires_at_ms = now_ms + ttl_ms;
    guard.upload_chunks.insert(
        key,
        UploadChunkRecord {
            session_id: session_id.to_string(),
            chunk_index,
            byte_length: bytes.len(),
            sha256: hash.clone(),
            bytes,
        },
    );
    let count = (0..total_chunks)
        .filter(|i| {
            guard
                .upload_chunks
                .contains_key(&(session_id.to_string(), *i))
        })
        .count();
    Ok((false, count, total_chunks, hash))
}
pub(crate) fn complete_upload_session(
    lock: &RwLock<StoreInner>,
    owner: &str,
    session_id: &str,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let sess = g
        .upload_sessions
        .get_mut(session_id)
        .ok_or_else(|| StorageError::NotFound("업로드 세션을 찾을 수 없습니다.".into()))?;
    if sess.owner_user_id != owner {
        return Err(StorageError::Forbidden(
            "본인의 업로드 세션만 이용할 수 있어요.".into(),
        ));
    }
    if sess.state == "uploading" && sess.expires_at_ms <= now_ms {
        sess.state = "expired".to_string();
    }
    if sess.state != "uploading" {
        let msg = if sess.state == "expired" {
            "업로드 세션이 만료됐어요. 새로 만들어 다시 올려주세요."
        } else {
            "이미 완료·중단된 업로드 세션이에요. 새로 만들어 다시 올려주세요."
        };
        return Err(StorageError::Conflict {
            code: "invalid_state".into(),
            message: msg.into(),
            details: None,
        });
    }
    let sess_snap = sess.clone();
    let missing: Vec<u32> = (0..sess_snap.total_chunks)
        .filter(|i| !g.upload_chunks.contains_key(&(session_id.to_string(), *i)))
        .collect();
    if !missing.is_empty() {
        let joined = missing
            .iter()
            .map(|i| i.to_string())
            .collect::<Vec<_>>()
            .join(", ");
        return Err(StorageError::Conflict {
            code: "chunks_missing".into(),
            message: format!("아직 안 받은 청크가 있어요. {joined}번 청크를 먼저 올려주세요."),
            details: Some(json!({ "missingChunkIndexes": missing })),
        });
    }
    let mut assembled = Vec::with_capacity(sess_snap.total_bytes as usize);
    for idx in 0..sess_snap.total_chunks {
        let key = (session_id.to_string(), idx);
        let chunk = g
            .upload_chunks
            .get(&key)
            .cloned()
            .ok_or_else(|| StorageError::Unavailable("chunk disappeared".into()))?;
        if sha256_hex(&chunk.bytes) != chunk.sha256 {
            g.upload_chunks.remove(&key);
            return Err(StorageError::Conflict {
                code: "chunk_corrupt".into(),
                message: format!(
                    "{idx}번 청크가 손상돼 기록을 지웠어요. 해당 청크를 다시 올려주세요."
                ),
                details: Some(json!({ "missingChunkIndexes": [idx] })),
            });
        }
        assembled.extend_from_slice(&chunk.bytes);
    }
    if assembled.len() as u64 != sess_snap.total_bytes {
        return Err(StorageError::Unavailable(
            "조립한 파일 크기가 세션 기록과 달라요.".into(),
        ));
    }
    let final_digest = format!("sha256:{}", sha256_hex(&assembled));
    if let Some(expected) = &sess_snap.expected_sha256 {
        if expected != &final_digest {
            return Err(StorageError::Conflict {
                    code: "digest_mismatch".into(),
                    message: "조립한 파일 해시가 세션 생성 시 알린 해시와 달라요. 파일을 확인한 뒤 다시 올려주세요.".into(),
                    details: Some(json!({ "expectedSha256": expected, "actualSha256": final_digest })),
                });
        }
    }
    g.source_objects.insert(
        final_digest.clone(),
        json!({
            "purpose": "source",
            "digest": final_digest,
            "byteLength": sess_snap.total_bytes,
            "contentType": sess_snap.content_type,
        }),
    );
    if let Some(s) = g.upload_sessions.get_mut(session_id) {
        s.state = "completed".to_string();
    }
    for idx in 0..sess_snap.total_chunks {
        g.upload_chunks.remove(&(session_id.to_string(), idx));
    }
    Ok(json!({
        "sessionId": session_id,
        "fileName": sess_snap.file_name,
        "contentType": sess_snap.content_type,
        "digest": final_digest,
        "byteLength": sess_snap.total_bytes,
    }))
}
pub(crate) fn abort_upload_session(
    lock: &RwLock<StoreInner>,
    owner: &str,
    session_id: &str,
) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let sess = g
        .upload_sessions
        .get_mut(session_id)
        .ok_or_else(|| StorageError::NotFound("업로드 세션을 찾을 수 없습니다.".into()))?;
    if sess.owner_user_id != owner {
        return Err(StorageError::Forbidden(
            "본인의 업로드 세션만 이용할 수 있어요.".into(),
        ));
    }
    if sess.state == "completed" {
        return Err(StorageError::Conflict {
            code: "already_completed".into(),
            message: "이미 완료된 업로드 세션은 중단할 수 없어요.".into(),
            details: None,
        });
    }
    if sess.state == "expired" {
        return Err(StorageError::Conflict {
            code: "already_expired".into(),
            message: "이미 만료된 업로드 세션이에요.".into(),
            details: None,
        });
    }
    if sess.state != "aborted" {
        sess.state = "aborted".to_string();
    }
    let total = sess.total_chunks;
    let sess_clone = sess.clone();
    for idx in 0..total {
        g.upload_chunks.remove(&(session_id.to_string(), idx));
    }
    Ok((sess_clone, Vec::new(), 0))
}

pub(crate) fn purge_expired_upload_sessions(
    lock: &RwLock<StoreInner>,
    now_ms: u64,
) -> Result<(Vec<String>, usize), StorageError> {
    let mut g = lock
        .write()
        .map_err(|_| StorageError::Unavailable("lock".into()))?;
    let mut expired: Vec<(u64, String)> = g
        .upload_sessions
        .values()
        .filter(|s| {
            (s.state == "uploading" && s.expires_at_ms <= now_ms)
                || (s.state == "expired" && g.upload_chunks.keys().any(|(sid, _)| sid == &s.id))
        })
        .map(|s| (s.expires_at_ms, s.id.clone()))
        .collect();
    expired.sort_unstable_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));

    let mut purged_ids = Vec::with_capacity(expired.len());
    let mut purged_chunks = 0_usize;
    for (_, sid) in expired {
        if let Some(sess) = g.upload_sessions.get_mut(&sid) {
            sess.state = "expired".to_string();
        }
        let chunk_keys: Vec<(String, u32)> = g
            .upload_chunks
            .keys()
            .filter(|(s, _)| s == &sid)
            .cloned()
            .collect();
        for key in chunk_keys {
            if g.upload_chunks.remove(&key).is_some() {
                purged_chunks += 1;
            }
        }
        purged_ids.push(sid);
    }
    Ok((purged_ids, purged_chunks))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::{CoreStorage, InMemoryStorage};

    fn make_session(id: &str, expires_at_ms: u64, state: &str) -> UploadSessionRecord {
        UploadSessionRecord {
            id: id.into(),
            owner_user_id: "u1".into(),
            file_name: "f.png".into(),
            content_type: "image/png".into(),
            total_bytes: 4,
            chunk_size_bytes: 4,
            total_chunks: 1,
            expected_sha256: None,
            state: state.into(),
            expires_at_ms,
        }
    }

    #[test]
    fn purge_expired_upload_sessions_removes_only_expired_uploading() {
        let store = InMemoryStorage::new();
        store.create_upload_session(make_session("s-late", 200, "uploading")).unwrap();
        store.create_upload_session(make_session("s-early", 100, "uploading")).unwrap();
        store.create_upload_session(make_session("s-live", 500, "uploading")).unwrap();
        store.create_upload_session(make_session("s-done", 50, "completed")).unwrap();
        store
            .put_upload_chunk("u1", "s-early", 0, bytes::Bytes::from_static(b"abcd"), 50, 50)
            .unwrap();
        store
            .put_upload_chunk("u1", "s-late", 0, bytes::Bytes::from_static(b"efgh"), 100, 100)
            .unwrap();
        store
            .put_upload_chunk("u1", "s-live", 0, bytes::Bytes::from_static(b"ijkl"), 100, 400)
            .unwrap();

        let (ids, chunks) = store.purge_expired_upload_sessions(250).unwrap();
        assert_eq!(ids, vec!["s-early".to_string(), "s-late".to_string()]);
        assert_eq!(chunks, 2);

        let (live, live_idx, _) = store.get_upload_session("u1", "s-live", 250).unwrap();
        assert_eq!(live.state, "uploading");
        assert_eq!(live_idx, vec![0]);

        let (expired, exp_idx, _) = store.get_upload_session("u1", "s-early", 250).unwrap();
        assert_eq!(expired.state, "expired");
        assert!(exp_idx.is_empty());

        assert_eq!(store.purge_expired_upload_sessions(250).unwrap(), (vec![], 0));
    }

    #[test]
    fn purge_expired_upload_sessions_cleans_lazily_expired_session_with_chunks() {
        let store = InMemoryStorage::new();
        store
            .create_upload_session(make_session("s-lazy", 100, "uploading"))
            .unwrap();
        store
            .put_upload_chunk("u1", "s-lazy", 0, bytes::Bytes::from_static(b"abcd"), 50, 50)
            .unwrap();

        let (touched, touched_idx, _) = store.get_upload_session("u1", "s-lazy", 200).unwrap();
        assert_eq!(touched.state, "expired");
        assert_eq!(touched_idx, vec![0]);

        let (ids, chunks) = store.purge_expired_upload_sessions(200).unwrap();
        assert_eq!(ids, vec!["s-lazy".to_string()]);
        assert_eq!(chunks, 1);

        let (after, after_idx, _) = store.get_upload_session("u1", "s-lazy", 200).unwrap();
        assert_eq!(after.state, "expired");
        assert!(after_idx.is_empty());

        assert_eq!(
            store.purge_expired_upload_sessions(200).unwrap(),
            (vec![], 0)
        );
    }
}
