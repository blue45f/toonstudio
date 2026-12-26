#![forbid(unsafe_code)]
//! R2 WAL 아카이브 전송 트레이트, 매니페스트 계약 및 인메모리 테스트 더블.

use crate::checksum_crypto::sha256_hex;
use crate::storage_traits::{Lsn, ToonDbError, TxnId};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ArchivePutMode {
    Unconditional,
    IfNoneMatchStar,
    IfMatch(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchivePutResult {
    pub etag: String,
    pub sha256_hex: String,
    pub byte_len: u64,
}

pub trait WalArchiveTransport {
    fn put_object(
        &mut self,
        key: &str,
        data: &[u8],
        mode: ArchivePutMode,
    ) -> Result<ArchivePutResult, ToonDbError>;

    fn get_object_with_etag(&self, key: &str) -> Result<Option<(Vec<u8>, String)>, ToonDbError>;

    fn head_object_etag(&self, key: &str) -> Result<Option<String>, ToonDbError>;

    fn list_objects(&self, prefix: &str) -> Result<Vec<String>, ToonDbError>;
}

#[derive(Debug, Clone)]
struct StoredArchiveObject {
    data: Vec<u8>,
    etag: String,
}

#[derive(Debug, Default)]
pub struct InMemoryWalArchiveTransport {
    objects: BTreeMap<String, StoredArchiveObject>,
    fail_next_puts: usize,
    put_counter: u64,
}

impl InMemoryWalArchiveTransport {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_fail_next_puts(&mut self, count: usize) {
        self.fail_next_puts = count;
    }

    pub fn object_count(&self) -> usize {
        self.objects.len()
    }
}

impl WalArchiveTransport for InMemoryWalArchiveTransport {
    fn put_object(
        &mut self,
        key: &str,
        data: &[u8],
        mode: ArchivePutMode,
    ) -> Result<ArchivePutResult, ToonDbError> {
        if self.fail_next_puts > 0 {
            self.fail_next_puts -= 1;
            return Err(ToonDbError::Io("시뮬레이션된 R2 업로드 실패".into()));
        }
        match &mode {
            ArchivePutMode::Unconditional => {}
            ArchivePutMode::IfNoneMatchStar => {
                if self.objects.contains_key(key) {
                    return Err(ToonDbError::TransactionConflict(format!(
                        "R2 CAS If-None-Match 충돌: {key}"
                    )));
                }
            }
            ArchivePutMode::IfMatch(expected_etag) => match self.objects.get(key) {
                Some(existing) if &existing.etag == expected_etag => {}
                _ => {
                    return Err(ToonDbError::TransactionConflict(format!(
                        "R2 CAS If-Match ETag 불일치: {key}"
                    )));
                }
            },
        }
        self.put_counter += 1;
        let digest = sha256_hex(data);
        let etag = format!("\"{}-{}\"", &digest[..16], self.put_counter);
        let byte_len = data.len() as u64;
        self.objects.insert(
            key.to_string(),
            StoredArchiveObject {
                data: data.to_vec(),
                etag: etag.clone(),
            },
        );
        Ok(ArchivePutResult {
            etag,
            sha256_hex: digest,
            byte_len,
        })
    }

    fn get_object_with_etag(&self, key: &str) -> Result<Option<(Vec<u8>, String)>, ToonDbError> {
        Ok(self
            .objects
            .get(key)
            .map(|o| (o.data.clone(), o.etag.clone())))
    }

    fn head_object_etag(&self, key: &str) -> Result<Option<String>, ToonDbError> {
        Ok(self.objects.get(key).map(|o| o.etag.clone()))
    }

    fn list_objects(&self, prefix: &str) -> Result<Vec<String>, ToonDbError> {
        Ok(self
            .objects
            .keys()
            .filter(|k| k.starts_with(prefix))
            .cloned()
            .collect())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveSegmentEntry {
    pub seq: u64,
    pub key: String,
    pub first_lsn: Lsn,
    pub last_lsn: Lsn,
    pub first_txn_id: TxnId,
    pub last_txn_id: TxnId,
    pub min_clock_ms: u64,
    pub max_clock_ms: u64,
    pub sha256_hex: String,
    pub crc32: u32,
    pub byte_len: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveManifest {
    pub format: String,
    pub timeline_id_hex: String,
    #[serde(default)]
    pub parent_timeline_id_hex: Option<String>,
    #[serde(default)]
    pub branch_lsn: Option<Lsn>,
    #[serde(default)]
    pub base_snapshot_key: Option<String>,
    #[serde(default)]
    pub base_snapshot_lsn: Lsn,
    pub confirmed_shipped_lsn: Lsn,
    pub next_segment_seq: u64,
    pub segments: Vec<ArchiveSegmentEntry>,
}

impl ArchiveManifest {
    pub fn new(timeline_id_hex: String) -> Self {
        Self {
            format: "TSARCH_A".into(),
            timeline_id_hex,
            parent_timeline_id_hex: None,
            branch_lsn: None,
            base_snapshot_key: None,
            base_snapshot_lsn: 0,
            confirmed_shipped_lsn: 0,
            next_segment_seq: 1,
            segments: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WalShipperState {
    pub timeline_id_hex: String,
    pub confirmed_shipped_lsn: Lsn,
    pub next_segment_seq: u64,
    pub manifest_etag: Option<String>,
    pub last_snapshot_key: Option<String>,
    pub last_shipped_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShipReport {
    pub shipped_frames: usize,
    pub segment_key: Option<String>,
    pub confirmed_shipped_lsn: Lsn,
    pub manifest_etag: Option<String>,
}
