#![forbid(unsafe_code)]
//! MVCC 행 버전 직렬화 및 스냅샷 가시성(`xmin`/`xmax`) 판정.

use crate::storage_traits::{ToonDbError, TxnId};
use std::collections::BTreeSet;

/// MVCC 행 버전 엔트리 (`xmin`/`xmax` 스냅샷 가시성 기준).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MvccVersionEntry {
    pub xmin: TxnId,
    pub xmax: Option<TxnId>,
    pub deleted: bool,
    pub row_bytes: Vec<u8>,
}

/// 트랜잭션 시작 시 고정되는 MVCC 스냅샷.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MvccSnapshot {
    pub txn_id: TxnId,
    pub read_ts: u64,
    pub active_txns: BTreeSet<TxnId>,
}

pub fn encode_mvcc_versions(versions: &[MvccVersionEntry]) -> Result<Vec<u8>, ToonDbError> {
    let mut out = Vec::with_capacity(versions.len() * 32 + 2);
    out.extend_from_slice(&(versions.len() as u16).to_le_bytes());
    for ver in versions {
        out.extend_from_slice(&ver.xmin.to_le_bytes());
        match ver.xmax {
            Some(xmax) => {
                out.push(1);
                out.extend_from_slice(&xmax.to_le_bytes());
            }
            None => {
                out.push(0);
                out.extend_from_slice(&0u64.to_le_bytes());
            }
        }
        out.push(u8::from(ver.deleted));
        out.extend_from_slice(&(ver.row_bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(&ver.row_bytes);
    }
    Ok(out)
}
pub fn decode_mvcc_versions(raw: &[u8]) -> Result<Vec<MvccVersionEntry>, ToonDbError> {
    if raw.len() < 2 {
        return Err(ToonDbError::Corrupted {
            context: "MVCC 버전 리스트 헤더 손상".into(),
        });
    }
    let count = u16::from_le_bytes([raw[0], raw[1]]) as usize;
    let mut cursor = 2usize;
    let mut out = Vec::with_capacity(count);
    for _ in 0..count {
        if cursor + 22 > raw.len() {
            return Err(ToonDbError::Corrupted {
                context: "MVCC 버전 엔트리 헤더 잘림".into(),
            });
        }
        let xmin = u64::from_le_bytes([
            raw[cursor],
            raw[cursor + 1],
            raw[cursor + 2],
            raw[cursor + 3],
            raw[cursor + 4],
            raw[cursor + 5],
            raw[cursor + 6],
            raw[cursor + 7],
        ]);
        let has_xmax = raw[cursor + 8] != 0;
        let xmax_val = u64::from_le_bytes([
            raw[cursor + 9],
            raw[cursor + 10],
            raw[cursor + 11],
            raw[cursor + 12],
            raw[cursor + 13],
            raw[cursor + 14],
            raw[cursor + 15],
            raw[cursor + 16],
        ]);
        let deleted = raw[cursor + 17] != 0;
        let len = u32::from_le_bytes([
            raw[cursor + 18],
            raw[cursor + 19],
            raw[cursor + 20],
            raw[cursor + 21],
        ]) as usize;
        cursor += 22;
        if cursor + len > raw.len() {
            return Err(ToonDbError::Corrupted {
                context: "MVCC 행 데이터 잘림".into(),
            });
        }
        let row_bytes = raw[cursor..cursor + len].to_vec();
        cursor += len;
        out.push(MvccVersionEntry {
            xmin,
            xmax: if has_xmax { Some(xmax_val) } else { None },
            deleted,
            row_bytes,
        });
    }
    Ok(out)
}

#[inline]
fn is_mvcc_header_visible<F>(
    xmin: TxnId,
    xmax: Option<TxnId>,
    snapshot: &MvccSnapshot,
    commit_ts_of: &F,
) -> bool
where
    F: Fn(TxnId) -> Option<u64>,
{
    let xmin_visible = if xmin == snapshot.txn_id {
        true
    } else if snapshot.active_txns.contains(&xmin) {
        false
    } else {
        match commit_ts_of(xmin) {
            Some(ts) => ts <= snapshot.read_ts,
            None => false,
        }
    };
    if !xmin_visible {
        return false;
    }
    let Some(xmax) = xmax else {
        return true;
    };
    if xmax == snapshot.txn_id {
        return false;
    }
    if snapshot.active_txns.contains(&xmax) {
        return true;
    }
    match commit_ts_of(xmax) {
        Some(ts) => ts > snapshot.read_ts,
        None => true,
    }
}

pub fn is_mvcc_version_visible<F>(
    ver: &MvccVersionEntry,
    snapshot: &MvccSnapshot,
    commit_ts_of: &F,
) -> bool
where
    F: Fn(TxnId) -> Option<u64>,
{
    is_mvcc_header_visible(ver.xmin, ver.xmax, snapshot, commit_ts_of)
}

pub fn select_visible_version<'a, F>(
    versions: &'a [MvccVersionEntry],
    snapshot: &MvccSnapshot,
    commit_ts_of: &F,
) -> Option<&'a MvccVersionEntry>
where
    F: Fn(TxnId) -> Option<u64>,
{
    for ver in versions.iter().rev() {
        if is_mvcc_version_visible(ver, snapshot, commit_ts_of) {
            return if ver.deleted { None } else { Some(ver) };
        }
    }
    None
}

/// 인코딩된 MVCC 버전 버퍼에서 힙 할당·행 복제 없이 스냅샷에 가시적인 최신 행 슬라이스만 직접 반환한다.
pub fn select_visible_row_slice<'a, F>(
    raw: &'a [u8],
    snapshot: &MvccSnapshot,
    commit_ts_of: &F,
) -> Result<Option<&'a [u8]>, ToonDbError>
where
    F: Fn(TxnId) -> Option<u64>,
{
    if raw.len() < 2 {
        return Err(ToonDbError::Corrupted {
            context: "MVCC 버전 리스트 헤더 손상".into(),
        });
    }
    let count = u16::from_le_bytes([raw[0], raw[1]]) as usize;
    let mut cursor = 2usize;
    let mut latest_visible: Option<(bool, &'a [u8])> = None;
    for _ in 0..count {
        if cursor + 22 > raw.len() {
            return Err(ToonDbError::Corrupted {
                context: "MVCC 버전 엔트리 헤더 잘림".into(),
            });
        }
        let xmin = u64::from_le_bytes([
            raw[cursor],
            raw[cursor + 1],
            raw[cursor + 2],
            raw[cursor + 3],
            raw[cursor + 4],
            raw[cursor + 5],
            raw[cursor + 6],
            raw[cursor + 7],
        ]);
        let has_xmax = raw[cursor + 8] != 0;
        let xmax = if has_xmax {
            Some(u64::from_le_bytes([
                raw[cursor + 9],
                raw[cursor + 10],
                raw[cursor + 11],
                raw[cursor + 12],
                raw[cursor + 13],
                raw[cursor + 14],
                raw[cursor + 15],
                raw[cursor + 16],
            ]))
        } else {
            None
        };
        let deleted = raw[cursor + 17] != 0;
        let len = u32::from_le_bytes([
            raw[cursor + 18],
            raw[cursor + 19],
            raw[cursor + 20],
            raw[cursor + 21],
        ]) as usize;
        cursor += 22;
        if cursor + len > raw.len() {
            return Err(ToonDbError::Corrupted {
                context: "MVCC 행 데이터 잘림".into(),
            });
        }
        if is_mvcc_header_visible(xmin, xmax, snapshot, commit_ts_of) {
            latest_visible = Some((deleted, &raw[cursor..cursor + len]));
        }
        cursor += len;
    }
    match latest_visible {
        Some((false, slice)) => Ok(Some(slice)),
        Some((true, _)) | None => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn mvcc_version_visibility_isolates_concurrent_snapshots() {
        let mut commits = BTreeMap::new();
        commits.insert(1u64, 10u64);
        commits.insert(3u64, 20u64);
        let versions = vec![
            MvccVersionEntry {
                xmin: 1,
                xmax: Some(3),
                deleted: false,
                row_bytes: b"initial".to_vec(),
            },
            MvccVersionEntry {
                xmin: 3,
                xmax: None,
                deleted: false,
                row_bytes: b"updated".to_vec(),
            },
        ];
        let snap_before_t3 = MvccSnapshot {
            txn_id: 2,
            read_ts: 15,
            active_txns: BTreeSet::from([3]),
        };
        let got_old =
            select_visible_version(&versions, &snap_before_t3, &|t| commits.get(&t).copied())
                .unwrap();
        assert_eq!(got_old.row_bytes, b"initial");

        let snap_after_t3 = MvccSnapshot {
            txn_id: 4,
            read_ts: 25,
            active_txns: BTreeSet::new(),
        };
        let got_new =
            select_visible_version(&versions, &snap_after_t3, &|t| commits.get(&t).copied())
                .unwrap();
        assert_eq!(got_new.row_bytes, b"updated");

        let encoded = encode_mvcc_versions(&versions).unwrap();
        assert_eq!(
            select_visible_row_slice(&encoded, &snap_before_t3, &|t| commits.get(&t).copied())
                .unwrap(),
            Some(b"initial".as_slice())
        );
        assert_eq!(
            select_visible_row_slice(&encoded, &snap_after_t3, &|t| commits.get(&t).copied())
                .unwrap(),
            Some(b"updated".as_slice())
        );
    }
}
