#![forbid(unsafe_code)]
//! Cloudflare R2 불변 스냅샷 아카이브 인코드/디코드(CRC32 + SHA-256 무결성 검증) 및 `SnapshotTransport` 연동.

use crate::checksum_crypto::{
    bytes_to_hex, crc32_ieee, sha256, sha256_hex, sign_r2_sigv4, SigV4Request, SigV4SignedHeaders,
};
use crate::pager_buffer::{DbFileHeader, PagerBufferPool};
use crate::storage_traits::{
    PageDevice, SnapshotObjectMeta, SnapshotTransport, ToonDbError, PAGE_SIZE,
};
use std::collections::BTreeMap;

pub const SNAPSHOT_MAGIC: &[u8; 8] = b"TSSNAP_A";
pub const SNAPSHOT_HEADER_SIZE: usize = 64;
pub const SNAPSHOT_TRAILER_SIZE: usize = 32;
const SNAPSHOT_FORMAT_NUM: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SnapshotArchiveHeader {
    pub page_size: u32,
    pub page_count: u32,
    pub snapshot_lsn: u64,
    pub created_at_ms: u64,
    pub metadata_len: u32,
    pub payload_crc32: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedSnapshotArchive {
    pub header: SnapshotArchiveHeader,
    pub metadata: String,
    pub pages: Vec<[u8; PAGE_SIZE]>,
    pub sha256_hex: String,
}
/// R2 스냅샷 업로드 완료 매니페스트.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SnapshotManifest {
    pub key: String,
    pub sha256_hex: String,
    pub payload_crc32: u32,
    pub page_count: u32,
    pub snapshot_lsn: u64,
    pub created_at_ms: u64,
    pub byte_len: usize,
}

/// DB 뮤텍스 밖에서 아카이브 인코딩·체크섬을 수행하기 위한 일관 원시 스냅샷 버퍼.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawConsistentSnapshot {
    pub timeline_id: [u8; 16],
    pub snapshot_lsn: u64,
    pub created_at_ms: u64,
    pub page_count: u32,
    pub metadata: String,
    pub raw_pages: Vec<u8>,
}

/// 스냅샷 복원 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SnapshotRestoreStats {
    pub page_count: u32,
    pub snapshot_lsn: u64,
    pub verified_bytes: usize,
}

pub fn encode_snapshot_archive(
    pages: &[[u8; PAGE_SIZE]],
    snapshot_lsn: u64,
    created_at_ms: u64,
    metadata: &str,
) -> Result<(Vec<u8>, String, u32), ToonDbError> {
    if pages.is_empty() {
        return Err(ToonDbError::SnapshotIntegrity(
            "빈 데이터베이스 페이지는 스냅샷으로 인코드할 수 없습니다".into(),
        ));
    }
    let meta_bytes = metadata.as_bytes();
    let payload_len = meta_bytes.len() + pages.len() * PAGE_SIZE;
    let total_len = SNAPSHOT_HEADER_SIZE + payload_len + SNAPSHOT_TRAILER_SIZE;
    let mut out = Vec::with_capacity(total_len);
    out.resize(SNAPSHOT_HEADER_SIZE, 0);
    out.extend_from_slice(meta_bytes);
    for page in pages {
        out.extend_from_slice(page);
    }
    let payload_crc32 = crc32_ieee(&out[SNAPSHOT_HEADER_SIZE..]);
    write_snapshot_header(
        &mut out[0..SNAPSHOT_HEADER_SIZE],
        pages.len() as u32,
        snapshot_lsn,
        created_at_ms,
        meta_bytes.len() as u32,
        payload_crc32,
    );
    let digest = sha256(&out);
    out.extend_from_slice(&digest);
    let sha_hex = bytes_to_hex(&digest);
    Ok((out, sha_hex, payload_crc32))
}

pub fn encode_snapshot_archive_raw(
    raw_pages: &[u8],
    snapshot_lsn: u64,
    created_at_ms: u64,
    metadata: &str,
) -> Result<(Vec<u8>, String, u32), ToonDbError> {
    if raw_pages.is_empty() || !raw_pages.len().is_multiple_of(PAGE_SIZE) {
        return Err(ToonDbError::SnapshotIntegrity(
            "유효하지 않은 스냅샷 원시 페이지 버퍼 길이입니다".into(),
        ));
    }
    let page_count = u32::try_from(raw_pages.len() / PAGE_SIZE)
        .map_err(|_| ToonDbError::SnapshotIntegrity("스냅샷 페이지 수 오버플로".into()))?;
    let meta_bytes = metadata.as_bytes();
    let total_len = SNAPSHOT_HEADER_SIZE
        .checked_add(meta_bytes.len())
        .and_then(|v| v.checked_add(raw_pages.len()))
        .and_then(|v| v.checked_add(SNAPSHOT_TRAILER_SIZE))
        .ok_or_else(|| ToonDbError::SnapshotIntegrity("스냅샷 크기 계산 오버플로".into()))?;
    let mut out = Vec::with_capacity(total_len);
    out.resize(SNAPSHOT_HEADER_SIZE, 0);
    out.extend_from_slice(meta_bytes);
    out.extend_from_slice(raw_pages);
    let payload_crc32 = crc32_ieee(&out[SNAPSHOT_HEADER_SIZE..]);
    write_snapshot_header(
        &mut out[0..SNAPSHOT_HEADER_SIZE],
        page_count,
        snapshot_lsn,
        created_at_ms,
        meta_bytes.len() as u32,
        payload_crc32,
    );
    let digest = sha256(&out);
    out.extend_from_slice(&digest);
    let sha_hex = bytes_to_hex(&digest);
    Ok((out, sha_hex, payload_crc32))
}

pub fn capture_raw_consistent_snapshot<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    snapshot_lsn: u64,
    created_at_ms: u64,
    metadata: &str,
) -> Result<RawConsistentSnapshot, ToonDbError> {
    pager.flush_all()?;
    let hdr = pager.header();
    let page_count = pager.device().page_count()?;
    if page_count == 0 {
        return Err(ToonDbError::SnapshotIntegrity(
            "빈 데이터베이스 페이지는 스냅샷으로 캡처할 수 없습니다".into(),
        ));
    }
    let total_bytes = (page_count as usize)
        .checked_mul(PAGE_SIZE)
        .ok_or_else(|| ToonDbError::SnapshotIntegrity("스냅샷 크기 계산 오버플로".into()))?;
    let mut raw_pages = vec![0u8; total_bytes];
    let mut page_buf = [0u8; PAGE_SIZE];
    for pid in 0..page_count {
        pager.device().read_page(pid, &mut page_buf)?;
        let off = (pid as usize) * PAGE_SIZE;
        raw_pages[off..off + PAGE_SIZE].copy_from_slice(&page_buf);
    }
    Ok(RawConsistentSnapshot {
        timeline_id: hdr.timeline_id,
        snapshot_lsn,
        created_at_ms,
        page_count,
        metadata: metadata.to_string(),
        raw_pages,
    })
}

pub fn encode_raw_snapshot(
    snapshot: &RawConsistentSnapshot,
    key_prefix: &str,
) -> Result<(SnapshotManifest, Vec<u8>), ToonDbError> {
    let (archive, sha256_hex, payload_crc32) = encode_snapshot_archive_raw(
        &snapshot.raw_pages,
        snapshot.snapshot_lsn,
        snapshot.created_at_ms,
        &snapshot.metadata,
    )?;
    let prefix = key_prefix.trim_end_matches('/');
    let key = format!(
        "{prefix}/lsn-{:012}-{}.tssnap",
        snapshot.snapshot_lsn,
        &sha256_hex[..16]
    );
    let manifest = SnapshotManifest {
        key,
        sha256_hex,
        payload_crc32,
        page_count: snapshot.page_count,
        snapshot_lsn: snapshot.snapshot_lsn,
        created_at_ms: snapshot.created_at_ms,
        byte_len: archive.len(),
    };
    Ok((manifest, archive))
}
fn write_snapshot_header(
    hdr: &mut [u8],
    page_count: u32,
    snapshot_lsn: u64,
    created_at_ms: u64,
    metadata_len: u32,
    payload_crc32: u32,
) {
    hdr[0..8].copy_from_slice(SNAPSHOT_MAGIC);
    hdr[8..12].copy_from_slice(&SNAPSHOT_FORMAT_NUM.to_le_bytes());
    hdr[12..16].copy_from_slice(&(PAGE_SIZE as u32).to_le_bytes());
    hdr[16..20].copy_from_slice(&page_count.to_le_bytes());
    hdr[20..28].copy_from_slice(&snapshot_lsn.to_le_bytes());
    hdr[28..36].copy_from_slice(&created_at_ms.to_le_bytes());
    hdr[36..40].copy_from_slice(&metadata_len.to_le_bytes());
    hdr[40..44].copy_from_slice(&payload_crc32.to_le_bytes());
    let hdr_crc = crc32_ieee(&hdr[0..44]);
    hdr[44..48].copy_from_slice(&hdr_crc.to_le_bytes());
}

pub fn decode_snapshot_archive(bytes: &[u8]) -> Result<DecodedSnapshotArchive, ToonDbError> {
    if bytes.len() < SNAPSHOT_HEADER_SIZE + SNAPSHOT_TRAILER_SIZE {
        return Err(ToonDbError::SnapshotIntegrity(
            "스냅샷 아카이브 길이가 최소 헤더/트레일러보다 짧습니다".into(),
        ));
    }
    if &bytes[0..8] != SNAPSHOT_MAGIC {
        return Err(ToonDbError::SnapshotIntegrity(
            "유효하지 않은 스냅샷 매직".into(),
        ));
    }
    let expected_hdr_crc = u32::from_le_bytes([bytes[44], bytes[45], bytes[46], bytes[47]]);
    let actual_hdr_crc = crc32_ieee(&bytes[0..44]);
    if expected_hdr_crc != actual_hdr_crc {
        return Err(ToonDbError::ChecksumMismatch {
            expected: expected_hdr_crc,
            actual: actual_hdr_crc,
        });
    }
    let page_size = u32::from_le_bytes([bytes[12], bytes[13], bytes[14], bytes[15]]);
    let page_count = u32::from_le_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let snapshot_lsn = u64::from_le_bytes([
        bytes[20], bytes[21], bytes[22], bytes[23], bytes[24], bytes[25], bytes[26], bytes[27],
    ]);
    let created_at_ms = u64::from_le_bytes([
        bytes[28], bytes[29], bytes[30], bytes[31], bytes[32], bytes[33], bytes[34], bytes[35],
    ]);
    let metadata_len = u32::from_le_bytes([bytes[36], bytes[37], bytes[38], bytes[39]]);
    let expected_payload_crc = u32::from_le_bytes([bytes[40], bytes[41], bytes[42], bytes[43]]);
    if page_size as usize != PAGE_SIZE || page_count == 0 {
        return Err(ToonDbError::SnapshotIntegrity(
            "잘못된 페이지 크기 또는 페이지 수".into(),
        ));
    }
    let pages_bytes = (page_count as usize)
        .checked_mul(PAGE_SIZE)
        .ok_or_else(|| ToonDbError::SnapshotIntegrity("스냅샷 페이지 크기 계산 오버플로".into()))?;
    let expected_total = SNAPSHOT_HEADER_SIZE
        .checked_add(metadata_len as usize)
        .and_then(|v| v.checked_add(pages_bytes))
        .and_then(|v| v.checked_add(SNAPSHOT_TRAILER_SIZE))
        .ok_or_else(|| ToonDbError::SnapshotIntegrity("스냅샷 크기 계산 오버플로".into()))?;
    if bytes.len() != expected_total {
        return Err(ToonDbError::SnapshotIntegrity(format!(
            "아카이브 길이 불일치: 기대 {expected_total}, 실제 {}",
            bytes.len()
        )));
    }
    let body_end = bytes.len() - SNAPSHOT_TRAILER_SIZE;
    let actual_payload_crc = crc32_ieee(&bytes[SNAPSHOT_HEADER_SIZE..body_end]);
    if expected_payload_crc != actual_payload_crc {
        return Err(ToonDbError::ChecksumMismatch {
            expected: expected_payload_crc,
            actual: actual_payload_crc,
        });
    }
    let computed_sha = sha256(&bytes[..body_end]);
    if computed_sha.as_slice() != &bytes[body_end..] {
        return Err(ToonDbError::SnapshotIntegrity(
            "스냅샷 전체 SHA-256 다이제스트 불일치".into(),
        ));
    }
    let meta_end = SNAPSHOT_HEADER_SIZE + metadata_len as usize;
    let metadata = std::str::from_utf8(&bytes[SNAPSHOT_HEADER_SIZE..meta_end])
        .map_err(|e| ToonDbError::SnapshotIntegrity(format!("메타데이터 UTF-8 오류: {e}")))?
        .to_string();
    let mut pages = Vec::with_capacity(page_count as usize);
    for chunk in bytes[meta_end..body_end].as_chunks::<PAGE_SIZE>().0 {
        pages.push(*chunk);
    }
    let sha256_hex = sha256_hex(&bytes[..body_end]);
    Ok(DecodedSnapshotArchive {
        header: SnapshotArchiveHeader {
            page_size,
            page_count,
            snapshot_lsn,
            created_at_ms,
            metadata_len,
            payload_crc32: expected_payload_crc,
        },
        metadata,
        pages,
        sha256_hex,
    })
}
/// 테스트 및 인메모리 검증용 R2 스냅샷 `SnapshotTransport` 더블.
#[derive(Debug, Default)]
pub struct InMemorySnapshotTransport {
    objects: BTreeMap<String, (Vec<u8>, SnapshotObjectMeta)>,
    fail_next_put: bool,
    corrupt_next_get_byte: bool,
}

impl InMemorySnapshotTransport {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_fail_next_put(&mut self, fail: bool) {
        self.fail_next_put = fail;
    }

    pub fn set_corrupt_next_get_byte(&mut self, corrupt: bool) {
        self.corrupt_next_get_byte = corrupt;
    }

    pub fn tamper_stored_byte(&mut self, key: &str, offset: usize) -> bool {
        if let Some((data, _)) = self.objects.get_mut(key) {
            if let Some(slot) = data.get_mut(offset) {
                *slot ^= 0xFF;
                return true;
            }
        }
        false
    }

    pub fn build_r2_sigv4_put_headers(
        host: &str,
        bucket: &str,
        key: &str,
        amz_date: &str,
        payload_sha256_hex: &str,
        access_key_id: &str,
        secret_access_key: &str,
    ) -> Result<SigV4SignedHeaders, ToonDbError> {
        let uri = format!(
            "/{}/{}",
            bucket.trim_matches('/'),
            key.trim_start_matches('/')
        );
        sign_r2_sigv4(&SigV4Request {
            method: "PUT",
            host,
            canonical_uri: &uri,
            canonical_query: "",
            region: "auto",
            service: "s3",
            amz_date,
            payload_sha256_hex,
            access_key_id,
            secret_access_key,
        })
    }
}
impl SnapshotTransport for InMemorySnapshotTransport {
    fn put_snapshot(
        &mut self,
        key: &str,
        data: &[u8],
        sha256_hex: &str,
        crc32: u32,
        created_at_ms: u64,
    ) -> Result<SnapshotObjectMeta, ToonDbError> {
        if self.fail_next_put {
            self.fail_next_put = false;
            return Err(ToonDbError::Io(
                "시뮬레이션된 R2 업로드 네트워크 오류".into(),
            ));
        }
        let meta = SnapshotObjectMeta {
            key: key.to_string(),
            byte_len: data.len(),
            sha256_hex: sha256_hex.to_string(),
            crc32,
            created_at_ms,
        };
        self.objects
            .insert(key.to_string(), (data.to_vec(), meta.clone()));
        Ok(meta)
    }

    fn get_snapshot(&self, key: &str) -> Result<Option<Vec<u8>>, ToonDbError> {
        let Some((bytes, _)) = self.objects.get(key) else {
            return Ok(None);
        };
        let mut out = bytes.clone();
        if self.corrupt_next_get_byte && !out.is_empty() {
            let last = out.len() / 2;
            out[last] ^= 0x5A;
        }
        Ok(Some(out))
    }

    fn head_snapshot(&self, key: &str) -> Result<Option<SnapshotObjectMeta>, ToonDbError> {
        Ok(self.objects.get(key).map(|(_, meta)| meta.clone()))
    }

    fn list_snapshots(&self, prefix: &str) -> Result<Vec<SnapshotObjectMeta>, ToonDbError> {
        Ok(self
            .objects
            .iter()
            .filter(|(k, _)| k.starts_with(prefix))
            .map(|(_, (_, meta))| meta.clone())
            .collect())
    }
}
pub fn export_pager_snapshot<D: PageDevice, T: SnapshotTransport>(
    pager: &mut PagerBufferPool<D>,
    transport: &mut T,
    key_prefix: &str,
    snapshot_lsn: u64,
    created_at_ms: u64,
    metadata: &str,
) -> Result<SnapshotManifest, ToonDbError> {
    let raw = capture_raw_consistent_snapshot(pager, snapshot_lsn, created_at_ms, metadata)?;
    let (manifest, archive) = encode_raw_snapshot(&raw, key_prefix)?;
    transport.put_snapshot(
        &manifest.key,
        &archive,
        &manifest.sha256_hex,
        manifest.payload_crc32,
        manifest.created_at_ms,
    )?;
    Ok(manifest)
}

pub fn restore_pager_snapshot<D: PageDevice, T: SnapshotTransport>(
    pager: &mut PagerBufferPool<D>,
    transport: &T,
    key: &str,
) -> Result<SnapshotRestoreStats, ToonDbError> {
    let raw = transport.get_snapshot(key)?.ok_or_else(|| {
        ToonDbError::SnapshotIntegrity(format!("스냅샷 키를 찾을 수 없습니다: {key}"))
    })?;
    let decoded = decode_snapshot_archive(&raw)?;
    let _hdr = DbFileHeader::decode_page(&decoded.pages[0])?;
    let dev = pager.device_mut();
    dev.truncate_pages(decoded.pages.len() as u32)?;
    for (idx, page) in decoded.pages.iter().enumerate() {
        dev.write_page(idx as u32, page)?;
    }
    dev.sync()?;
    pager.reset_cache_and_reload()?;
    Ok(SnapshotRestoreStats {
        page_count: decoded.header.page_count,
        snapshot_lsn: decoded.header.snapshot_lsn,
        verified_bytes: raw.len(),
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::pager_buffer::InMemoryPageDevice;

    #[test]
    fn snapshot_archive_roundtrip_and_tamper_fail_closed() {
        let dev = InMemoryPageDevice::new();
        let mut pool = PagerBufferPool::new(dev, 8).unwrap();
        let p1 = pool.allocate_page().unwrap();
        let mut page = [0u8; PAGE_SIZE];
        page[0..10].copy_from_slice(b"TOONSTUDIO");
        pool.write_page(p1, &page).unwrap();

        let mut transport = InMemorySnapshotTransport::new();
        let manifest = export_pager_snapshot(
            &mut pool,
            &mut transport,
            "tenants/creator-a/db",
            42,
            1_735_000_000_000,
            r#"{"db":"toonstudio"}"#,
        )
        .unwrap();
        assert_eq!(manifest.page_count, 2);
        assert!(transport.head_snapshot(&manifest.key).unwrap().is_some());

        let restored_dev = InMemoryPageDevice::new();
        let mut restored_pool = PagerBufferPool::new(restored_dev, 8).unwrap();
        let stats = restore_pager_snapshot(&mut restored_pool, &transport, &manifest.key).unwrap();
        assert_eq!(stats.snapshot_lsn, 42);
        let got_page = restored_pool.read_page(p1).unwrap();
        assert_eq!(&got_page[0..10], b"TOONSTUDIO");

        assert!(transport.tamper_stored_byte(&manifest.key, SNAPSHOT_HEADER_SIZE + 30));
        let err =
            restore_pager_snapshot(&mut restored_pool, &transport, &manifest.key).unwrap_err();
        assert!(matches!(
            err,
            ToonDbError::ChecksumMismatch { .. } | ToonDbError::SnapshotIntegrity(_)
        ));
    }
}
