#![forbid(unsafe_code)]
//! 캡처 원장 용량 상한·외부 스냅샷 로드·교차 테이블 참조 카운팅·FIFO/연대순 축출 가드.

use std::io::{self, Write};
use std::sync::Mutex;

use serde_json::Value;

use crate::crypto::{parse_iso8601_ms, sha256_hex, unix_timestamp_ms};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

use super::pinned_shares::share_err;
use super::work_session_reducer::session_err;
use super::{
    err_code, is_sha256_hex, resolve_live_review_approval, with_ledger, AttestedCaptureRecord,
    StudioProjectGraphCapturesLedger,
};

pub(super) const MAX_CAPTURES_LEDGER_BYTES: usize = 8 * 1024 * 1024;
pub(super) const MAX_SOURCE_SNAPSHOT_BYTES: usize = 8 * 1024 * 1024;

pub(super) const MAX_PREPARED_CAPTURES: usize = 1_000;
pub(super) const MAX_ATTESTED_CAPTURES: usize = 500;
pub(super) const MAX_STORED_BOOTH_RECORDS: usize = 2_000;
pub(super) const MAX_BOOTH_OP_INDEX: usize = 4_000;
pub(super) const MAX_STORED_VOICE_RECORDS: usize = 2_000;
pub(super) const MAX_VOICE_OP_INDEX: usize = 4_000;
pub(super) const MAX_STORED_SHARES: usize = 2_000;
pub(super) const MAX_SHARE_INDEX: usize = 4_000;
pub(super) const MAX_STORED_DELIVERIES: usize = 2_000;
pub(super) const MAX_DELIVERY_EVENTS: usize = 4_000;
pub(super) const MAX_STORED_SESSIONS: usize = 2_000;
pub(super) const MAX_SESSION_OP_INDEX: usize = 8_000;

pub(super) fn work_scoped_key(work_id: &str, id: &str) -> String {
    format!("{work_id}:{id}")
}

struct BoundedByteCounter {
    count: usize,
    limit: usize,
}

impl Write for BoundedByteCounter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let next = self.count.saturating_add(buf.len());
        if next > self.limit {
            return Err(io::Error::new(
                io::ErrorKind::WriteZero,
                "ledger byte limit exceeded",
            ));
        }
        self.count = next;
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub(super) fn within_ledger_byte_ceiling(data: &StudioProjectGraphCapturesLedger) -> bool {
    let mut counter = BoundedByteCounter {
        count: 0,
        limit: MAX_CAPTURES_LEDGER_BYTES,
    };
    serde_json::to_writer(&mut counter, data).is_ok()
}

fn non_empty_str<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Value::as_str).filter(|s| !s.is_empty())
}

pub(super) fn same_object_locator(a: &Value, b: &Value) -> bool {
    let Some(ap) = non_empty_str(a, "providerId") else {
        return false;
    };
    let Some(apu) = non_empty_str(a, "purpose") else {
        return false;
    };
    let Some(ao) = non_empty_str(a, "objectPath") else {
        return false;
    };
    let Some(ad) = non_empty_str(a, "digest") else {
        return false;
    };
    non_empty_str(b, "providerId") == Some(ap)
        && non_empty_str(b, "purpose") == Some(apu)
        && non_empty_str(b, "objectPath") == Some(ao)
        && non_empty_str(b, "digest") == Some(ad)
}

/// 4개 테이블 전체(`recording_booth_assets`, `review_voice_notes`, `prepared_captures`, `attested_captures`)에서
/// 해당 오브젝트가 여전히 활성 참조 중인지 확인한다.
pub(super) fn is_object_referenced(
    data: &StudioProjectGraphCapturesLedger,
    object_ref: &Value,
    now_ms: i64,
) -> bool {
    if data
        .recording_booth_assets
        .values()
        .any(|r| r.deleted_at.is_none() && same_object_locator(&r.object_ref, object_ref))
    {
        return true;
    }
    if data.review_voice_notes.values().any(|r| {
        r.deleted_at.is_none()
            && parse_iso8601_ms(&r.expires_at).is_some_and(|exp| exp > now_ms)
            && same_object_locator(&r.object_ref, object_ref)
    }) {
        return true;
    }
    if data.prepared_captures.values().any(|c| {
        c.status != "cancelled"
            && c.pages
                .values()
                .any(|p| same_object_locator(&p.object_ref, object_ref))
    }) {
        return true;
    }
    data.attested_captures.values().any(|c| {
        same_object_locator(&c.source_snapshot_ref, object_ref)
            || c.page_rasters
                .iter()
                .any(|p| same_object_locator(&p.object_ref, object_ref))
    })
}

pub(super) fn delete_object_if_unreferenced(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    storage: &CaptureStorageBackend,
    object_ref: &Value,
) -> Result<(), ApiError> {
    let now_ms = unix_timestamp_ms() as i64;
    let referenced = with_ledger(state, ledger, true, |data| {
        Ok(is_object_referenced(data, object_ref, now_ms))
    })
    .unwrap_or(true);
    if !referenced {
        storage.delete_object(state, object_ref)?;
    }
    Ok(())
}

/// WAL 외부 오브젝트 저장소에서 증명 캡처의 정규 원고 스냅샷을 불러와 SHA-256을 검증한다.
pub(super) fn load_attested_source_snapshot(
    state: &CoreState,
    rec: &AttestedCaptureRecord,
) -> Result<Value, ApiError> {
    let snap_err = || {
        err_code(
            503,
            "studio_capture_snapshot_unavailable",
            "검수 원고 스냅샷을 불러올 수 없어요.",
        )
    };
    if rec.source_snapshot_byte_length == 0
        || rec.source_snapshot_byte_length > MAX_SOURCE_SNAPSHOT_BYTES
        || !is_sha256_hex(&rec.source_snapshot_sha256)
    {
        return Err(snap_err());
    }
    let storage = CaptureStorageBackend::from_env().ok_or_else(snap_err)?;
    let bytes = storage
        .fetch_signed_object(
            state,
            &rec.source_snapshot_ref,
            "application/json",
            rec.source_snapshot_byte_length,
            &rec.source_snapshot_sha256,
            MAX_SOURCE_SNAPSHOT_BYTES,
        )
        .map_err(|_| snap_err())?;
    if sha256_hex(&bytes) != rec.source_snapshot_sha256 {
        return Err(snap_err());
    }
    serde_json::from_slice(&bytes).map_err(|_| snap_err())
}

pub(super) fn evict_booth_asset_slot(
    data: &mut StudioProjectGraphCapturesLedger,
) -> Result<(), ApiError> {
    while data.recording_booth_assets.len() >= MAX_STORED_BOOTH_RECORDS {
        let victim = data
            .recording_booth_assets
            .iter()
            .filter(|(_, r)| r.deleted_at.is_some())
            .min_by(|(ka, a), (kb, b)| {
                a.created_at
                    .cmp(&b.created_at)
                    .then_with(|| a.seq.cmp(&b.seq))
                    .then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(key) = victim else {
            return Err(err_code(
                429,
                "studio_recording_booth_asset_capacity",
                "녹음부스 에셋 저장 한도에 도달했어요.",
            ));
        };
        data.recording_booth_assets.remove(&key);
        data.recording_booth_op_index.retain(|_, v| v != &key);
    }
    Ok(())
}

pub(super) fn prune_booth_op_index(data: &mut StudioProjectGraphCapturesLedger) {
    if data.recording_booth_op_index.len() < MAX_BOOTH_OP_INDEX {
        return;
    }
    data.recording_booth_op_index
        .retain(|_, v| data.recording_booth_assets.contains_key(v));
    while data.recording_booth_op_index.len() >= MAX_BOOTH_OP_INDEX {
        fn booth_rank(r: Option<&super::recording_booth::BoothAssetRecord>) -> (bool, &str, u64) {
            r.map(|x| (x.deleted_at.is_none(), x.created_at.as_str(), x.seq))
                .unwrap_or((false, "", 0))
        }
        let victim = data
            .recording_booth_op_index
            .iter()
            .min_by(|(ka, va), (kb, vb)| {
                let ra = data.recording_booth_assets.get(*va);
                let rb = data.recording_booth_assets.get(*vb);
                booth_rank(ra).cmp(&booth_rank(rb)).then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(k) = victim else { break };
        data.recording_booth_op_index.remove(&k);
    }
}

pub(super) fn evict_voice_note_slot(
    data: &mut StudioProjectGraphCapturesLedger,
    now_ms: i64,
) -> Result<(), ApiError> {
    while data.review_voice_notes.len() >= MAX_STORED_VOICE_RECORDS {
        let victim = data
            .review_voice_notes
            .iter()
            .filter(|(_, r)| {
                r.deleted_at.is_some()
                    || parse_iso8601_ms(&r.expires_at).is_none_or(|exp| exp <= now_ms)
            })
            .min_by(|(ka, a), (kb, b)| {
                a.created_at
                    .cmp(&b.created_at)
                    .then_with(|| a.seq.cmp(&b.seq))
                    .then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(key) = victim else {
            return Err(err_code(
                429,
                "studio_review_voice_note_capacity",
                "음성 메모 저장 한도에 도달했어요.",
            ));
        };
        data.review_voice_notes.remove(&key);
        data.review_voice_note_op_index.retain(|_, v| v != &key);
    }
    Ok(())
}

pub(super) fn prune_voice_op_index(data: &mut StudioProjectGraphCapturesLedger, now_ms: i64) {
    if data.review_voice_note_op_index.len() < MAX_VOICE_OP_INDEX {
        return;
    }
    data.review_voice_note_op_index
        .retain(|_, v| data.review_voice_notes.contains_key(v));
    while data.review_voice_note_op_index.len() >= MAX_VOICE_OP_INDEX {
        let victim = data
            .review_voice_note_op_index
            .iter()
            .min_by(|(ka, va), (kb, vb)| {
                let rank = |v: &str| {
                    data.review_voice_notes
                        .get(v)
                        .map(|x| {
                            let active = x.deleted_at.is_none()
                                && parse_iso8601_ms(&x.expires_at).is_some_and(|e| e > now_ms);
                            (active, x.created_at.as_str(), x.seq)
                        })
                        .unwrap_or((false, "", 0))
                };
                rank(va).cmp(&rank(vb)).then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(k) = victim else { break };
        data.review_voice_note_op_index.remove(&k);
    }
}

pub(super) fn evict_prepared_capture_slot(
    data: &mut StudioProjectGraphCapturesLedger,
) -> Result<(), ApiError> {
    while data.prepared_captures.len() >= MAX_PREPARED_CAPTURES {
        let victim = data
            .prepared_captures
            .iter()
            .filter(|(_, c)| c.status != "pending")
            .min_by(|(ka, a), (kb, b)| a.seq.cmp(&b.seq).then_with(|| ka.cmp(kb)))
            .map(|(k, _)| k.clone());
        let Some(key) = victim else {
            return Err(err_code(
                503,
                "preview-capacity-exceeded",
                "진행 중인 검수 캡처 한도에 도달했어요.",
            ));
        };
        data.prepared_captures.remove(&key);
    }
    Ok(())
}

fn is_attested_capture_active_or_referenced(
    state: &CoreState,
    data: &StudioProjectGraphCapturesLedger,
    review_id: &str,
    cap: &AttestedCaptureRecord,
    now_ms: i64,
) -> bool {
    if data.review_voice_notes.values().any(|r| {
        r.subject.review_id == review_id
            && r.deleted_at.is_none()
            && parse_iso8601_ms(&r.expires_at).is_some_and(|e| e > now_ms)
    }) {
        return true;
    }
    if data.pinned_shares.values().any(|s| {
        s.review_id == review_id
            && s.revoked_at.is_none()
            && parse_iso8601_ms(&s.expires_at).is_some_and(|e| e > now_ms)
    }) {
        return true;
    }
    if data
        .review_deliveries
        .values()
        .any(|d| d.review_id == review_id && d.state != "cancelled")
    {
        return true;
    }
    if data.work_sessions.values().any(|s| {
        s.session["input"]["reviewId"].as_str() == Some(review_id)
            && !matches!(s.session["status"].as_str(), Some("closed" | "cancelled"))
    }) {
        return true;
    }
    !matches!(
        resolve_live_review_approval(state, &cap.subject, &cap.owner_user_id),
        Ok(Some(live)) if live.status == "cancelled"
    )
}

pub(super) fn evict_attested_capture_slot(
    state: &CoreState,
    data: &mut StudioProjectGraphCapturesLedger,
    now_ms: i64,
) -> Result<(), ApiError> {
    while data.attested_captures.len() >= MAX_ATTESTED_CAPTURES {
        let victim = data
            .attested_captures
            .iter()
            .filter(|(rid, cap)| {
                !is_attested_capture_active_or_referenced(state, data, rid, cap, now_ms)
            })
            .min_by(|(ka, a), (kb, b)| {
                a.created_at
                    .cmp(&b.created_at)
                    .then_with(|| a.seq.cmp(&b.seq))
                    .then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(rid) = victim else {
            return Err(err_code(
                503,
                "preview-capacity-exceeded",
                "활성 검수 캡처 저장 한도에 도달했어요.",
            ));
        };
        data.attested_captures.remove(&rid);
    }
    Ok(())
}

pub(super) fn evict_pinned_share_slot(
    data: &mut StudioProjectGraphCapturesLedger,
    now_ms: i64,
) -> Result<(), ApiError> {
    while data.pinned_shares.len() >= MAX_STORED_SHARES {
        let victim = data
            .pinned_shares
            .iter()
            .filter(|(_, s)| {
                s.revoked_at.is_some()
                    || parse_iso8601_ms(&s.expires_at).is_none_or(|e| e <= now_ms)
            })
            .min_by(|(ka, a), (kb, b)| {
                a.created_at
                    .cmp(&b.created_at)
                    .then_with(|| a.seq.cmp(&b.seq))
                    .then_with(|| ka.cmp(kb))
            })
            .map(|(k, s)| (k.clone(), s.token_hash.clone()));
        let Some((share_id, tok_hash)) = victim else {
            return Err(share_err("quota"));
        };
        data.pinned_shares.remove(&share_id);
        data.pinned_share_token_index
            .retain(|k, v| k != &tok_hash && v != &share_id);
        data.pinned_share_op_index.retain(|_, v| v != &share_id);
    }
    Ok(())
}

pub(super) fn prune_pinned_share_indexes(
    data: &mut StudioProjectGraphCapturesLedger,
) -> Result<(), ApiError> {
    if data.pinned_share_op_index.len() >= MAX_SHARE_INDEX {
        data.pinned_share_op_index
            .retain(|_, v| data.pinned_shares.contains_key(v));
        if data.pinned_share_op_index.len() >= MAX_SHARE_INDEX {
            return Err(share_err("quota"));
        }
    }
    if data.pinned_share_token_index.len() >= MAX_SHARE_INDEX {
        data.pinned_share_token_index
            .retain(|_, v| data.pinned_shares.contains_key(v));
        if data.pinned_share_token_index.len() >= MAX_SHARE_INDEX {
            return Err(share_err("quota"));
        }
    }
    Ok(())
}

pub(super) fn evict_delivery_slot(
    data: &mut StudioProjectGraphCapturesLedger,
) -> Result<(), ApiError> {
    while data.review_deliveries.len() >= MAX_STORED_DELIVERIES {
        let victim = data
            .review_deliveries
            .iter()
            .filter(|(_, d)| matches!(d.state.as_str(), "cancelled" | "accepted"))
            .min_by(|(ka, a), (kb, b)| {
                a.created_at
                    .cmp(&b.created_at)
                    .then_with(|| a.seq.cmp(&b.seq))
                    .then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(dkey) = victim else {
            return Err(err_code(
                429,
                "studio_review_delivery_capacity",
                "납품 저장 한도에 도달했어요.",
            ));
        };
        data.review_deliveries.remove(&dkey);
        data.review_delivery_events
            .retain(|_, ev| ev.delivery_key != dkey);
    }
    Ok(())
}

pub(super) fn prune_delivery_events(data: &mut StudioProjectGraphCapturesLedger) {
    if data.review_delivery_events.len() < MAX_DELIVERY_EVENTS {
        return;
    }
    data.review_delivery_events
        .retain(|_, ev| data.review_deliveries.contains_key(&ev.delivery_key));
    while data.review_delivery_events.len() >= MAX_DELIVERY_EVENTS {
        let victim = data
            .review_delivery_events
            .iter()
            .min_by(|(ka, a), (kb, b)| {
                a.created_at
                    .cmp(&b.created_at)
                    .then_with(|| a.seq.cmp(&b.seq))
                    .then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(k) = victim else { break };
        data.review_delivery_events.remove(&k);
    }
}

pub(super) fn evict_work_session_slot(
    data: &mut StudioProjectGraphCapturesLedger,
) -> Result<(), ApiError> {
    while data.work_sessions.len() >= MAX_STORED_SESSIONS {
        let victim = data
            .work_sessions
            .iter()
            .filter(|(_, s)| matches!(s.session["status"].as_str(), Some("closed" | "cancelled")))
            .min_by(|(ka, a), (kb, b)| {
                let ca = a.session["createdAt"].as_str().unwrap_or("");
                let cb = b.session["createdAt"].as_str().unwrap_or("");
                ca.cmp(cb).then_with(|| a.seq.cmp(&b.seq)).then_with(|| ka.cmp(kb))
            })
            .map(|(k, _)| k.clone());
        let Some(skey) = victim else {
            return Err(session_err("capacity"));
        };
        data.work_sessions.remove(&skey);
        let prefix = format!("{skey}\0");
        data.work_session_op_index
            .retain(|k, _| !k.starts_with(&prefix));
    }
    Ok(())
}

pub(super) fn prune_work_session_op_index(data: &mut StudioProjectGraphCapturesLedger) {
    if data.work_session_op_index.len() < MAX_SESSION_OP_INDEX {
        return;
    }
    data.work_session_op_index.retain(|k, _| {
        let mut parts = k.splitn(3, '\0');
        match (parts.next(), parts.next()) {
            (Some(w), Some(s)) => data.work_sessions.contains_key(&format!("{w}\0{s}")),
            _ => false,
        }
    });
    while data.work_session_op_index.len() >= MAX_SESSION_OP_INDEX {
        let victim = data
            .work_session_op_index
            .iter()
            .min_by(|(ka, a), (kb, b)| a.seq.cmp(&b.seq).then_with(|| ka.cmp(kb)))
            .map(|(k, _)| k.clone());
        let Some(k) = victim else { break };
        data.work_session_op_index.remove(&k);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::{format_iso8601_utc, random_uuid_v4};
    use crate::routes::studio_project_graph_captures::{
        pinned_shares::PinnedShareRecord, recording_booth::BoothAssetRecord, CaptureSubject,
        PageRasterRecord,
    };
    use serde_json::json;

    fn sample_ref(hex: &str) -> Value {
        json!({
            "contractVersion": "toonspectrum.private-object-storage.v2",
            "providerId": "cloudflare-r2",
            "purpose": "derived",
            "digest": format!("sha256:{hex}"),
            "objectPath": format!("sha256/{}/{hex}", &hex[..2]),
            "byteLength": 16,
            "contentType": "application/json",
        })
    }

    #[test]
    fn cross_table_refcount_tracks_snapshot_and_active_shares_never_evicted() {
        let now_ms = unix_timestamp_ms();
        let hex = "a".repeat(64);
        let obj = sample_ref(&hex);
        let mut ledger = StudioProjectGraphCapturesLedger::default();
        assert!(!is_object_referenced(&ledger, &obj, now_ms as i64));

        // Attested capture source_snapshot_ref keeps object referenced
        ledger.attested_captures.insert(
            "rev-1".into(),
            AttestedCaptureRecord {
                subject: CaptureSubject {
                    schema_version: 1,
                    project_id: "p1".into(),
                    work_id: "w1".into(),
                    artifact_id: "a1".into(),
                    review_id: "rev-1".into(),
                    revision_id: "r1".into(),
                    root_graph_hash: hex.clone(),
                },
                owner_user_id: "u1".into(),
                source_server_revision: 1,
                source_snapshot_ref: obj.clone(),
                source_snapshot_sha256: hex.clone(),
                source_snapshot_byte_length: 16,
                page_rasters: vec![PageRasterRecord {
                    ordinal: 0,
                    sha256: "b".repeat(64),
                    byte_length: 16,
                    media_type: "image/png".into(),
                    width: 8,
                    height: 8,
                    object_ref: sample_ref(&"b".repeat(64)),
                }],
                created_by: "u1".into(),
                created_at: format_iso8601_utc(now_ms),
                source_revision: None,
                source_revision_scope: None,
                seq: 1,
            },
        );
        assert!(is_object_referenced(&ledger, &obj, now_ms as i64));

        // Active booth asset in another table also protects object
        let b_key = work_scoped_key("w1", "b1");
        ledger.recording_booth_assets.insert(
            b_key,
            BoothAssetRecord {
                id: "b1".into(),
                work_id: "w1".into(),
                author_user_id: "u1".into(),
                name: "n".into(),
                booth_id: "br".into(),
                duration_ms: 1000,
                content_type: "audio/webm".into(),
                byte_length: 16,
                sha256: hex.clone(),
                object_ref: obj.clone(),
                request_hash: hex.clone(),
                operation_id: "op".into(),
                created_at: format_iso8601_utc(now_ms),
                deleted_at: None,
                delete_operation_id: None,
                seq: 2,
            },
        );
        ledger.attested_captures.clear();
        assert!(is_object_referenced(&ledger, &obj, now_ms as i64));

        // Active unrevoked pinned_shares must fail closed with 429 when full, and evict only revoked/expired with index cleanup
        let future = format_iso8601_utc(now_ms + 3_600_000);
        let mk_share = |id: &str, tok: &str, revoked: Option<String>, seq: u64| PinnedShareRecord {
            id: id.into(),
            work_id: "w1".into(),
            review_id: "rev-1".into(),
            created_by: "u1".into(),
            operation_id: id.into(),
            request_hash: hex.clone(),
            token_hash: tok.into(),
            input: json!({}),
            pages: vec![json!({ "ordinal": 0 })],
            manager_digest: hex.clone(),
            approval_digest: None,
            created_at: format_iso8601_utc(now_ms + seq),
            expires_at: future.clone(),
            revoked_at: revoked,
            feedback: vec![],
            decisions: vec![],
            seq,
        };
        let mut active_only = StudioProjectGraphCapturesLedger::default();
        for i in 0..MAX_STORED_SHARES {
            let sid = random_uuid_v4();
            let th = format!("{i:064x}");
            active_only.pinned_share_token_index.insert(th.clone(), sid.clone());
            active_only.pinned_share_op_index.insert(format!("u1\0{sid}"), sid.clone());
            active_only.pinned_shares.insert(sid.clone(), mk_share(&sid, &th, None, i as u64 + 1));
        }
        assert_eq!(
            evict_pinned_share_slot(&mut active_only, now_ms as i64).err().unwrap().status,
            429
        );
        // Revoking the oldest allows FIFO eviction + index cleanup
        let oldest_id = active_only
            .pinned_shares
            .iter()
            .min_by_key(|(_, s)| s.seq)
            .map(|(k, _)| k.clone())
            .unwrap();
        let oldest_tok = active_only.pinned_shares[&oldest_id].token_hash.clone();
        active_only.pinned_shares.get_mut(&oldest_id).unwrap().revoked_at =
            Some(format_iso8601_utc(now_ms));
        assert!(evict_pinned_share_slot(&mut active_only, now_ms as i64).is_ok());
        assert!(!active_only.pinned_shares.contains_key(&oldest_id));
        assert!(!active_only.pinned_share_token_index.contains_key(&oldest_tok));
        assert!(!active_only.pinned_share_op_index.values().any(|v| v == &oldest_id));
    }
}
