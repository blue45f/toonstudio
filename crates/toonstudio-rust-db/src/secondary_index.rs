#![forbid(unsafe_code)]
//! B+Tree 보조 인덱스(`CREATE [UNIQUE] INDEX`), MVCC 버전 관리, 커밋 백필 및 인덱스 룩업.

use crate::btree_table_engine::{PageBTreeCursor, PagedBTree};
use crate::catalog_codec::{TableColumnSchema, TableIndexSchema, TableSchema};
use crate::index_planner::ScanBounds;
use crate::key_codec::{encode_index_prefix, encode_secondary_index_key, prefix_upper_bound};
use crate::mvcc_version::{decode_mvcc_versions, MvccSnapshot};
use crate::pager_buffer::PagerBufferPool;
use crate::record_codec::{decode_row, DbValue};
use crate::storage_traits::{BTreeCursor, PageDevice, PageId, ToonDbError, TxnId};
use std::collections::BTreeSet;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IndexVersionEntry {
    pub xmin: TxnId,
    pub xmax: Option<TxnId>,
    pub pk_bytes: Vec<u8>,
}

pub fn encode_index_versions(versions: &[IndexVersionEntry]) -> Result<Vec<u8>, ToonDbError> {
    let count = u16::try_from(versions.len())
        .map_err(|_| ToonDbError::Serialization("인덱스 버전 수 초과".into()))?;
    let mut out = Vec::with_capacity(2 + versions.len() * 24);
    out.extend_from_slice(&count.to_le_bytes());
    for v in versions {
        out.extend_from_slice(&v.xmin.to_le_bytes());
        match v.xmax {
            Some(xm) => {
                out.push(1);
                out.extend_from_slice(&xm.to_le_bytes());
            }
            None => {
                out.push(0);
                out.extend_from_slice(&0u64.to_le_bytes());
            }
        }
        let pk_len = u16::try_from(v.pk_bytes.len())
            .map_err(|_| ToonDbError::Serialization("PK 길이 초과".into()))?;
        out.extend_from_slice(&pk_len.to_le_bytes());
        out.extend_from_slice(&v.pk_bytes);
    }
    Ok(out)
}

pub fn decode_index_versions(raw: &[u8]) -> Result<Vec<IndexVersionEntry>, ToonDbError> {
    if raw.len() < 2 {
        return Err(ToonDbError::Corrupted {
            context: "인덱스 엔트리 헤더 손상".into(),
        });
    }
    let count = u16::from_le_bytes([raw[0], raw[1]]) as usize;
    let mut pos = 2usize;
    let mut out = Vec::with_capacity(count);
    for _ in 0..count {
        if pos + 19 > raw.len() {
            return Err(ToonDbError::Corrupted {
                context: "인덱스 버전 레코드 길이 부족".into(),
            });
        }
        let xmin_bytes: [u8; 8] =
            raw[pos..pos + 8]
                .try_into()
                .map_err(|_| ToonDbError::Corrupted {
                    context: "인덱스 xmin 바이트 손상".into(),
                })?;
        let xmin = u64::from_le_bytes(xmin_bytes);
        let has_xmax = raw[pos + 8] != 0;
        let xmax_bytes: [u8; 8] =
            raw[pos + 9..pos + 17]
                .try_into()
                .map_err(|_| ToonDbError::Corrupted {
                    context: "인덱스 xmax 바이트 손상".into(),
                })?;
        let xmax_val = u64::from_le_bytes(xmax_bytes);
        let pk_len = u16::from_le_bytes([raw[pos + 17], raw[pos + 18]]) as usize;
        pos += 19;
        if pos + pk_len > raw.len() {
            return Err(ToonDbError::Corrupted {
                context: "인덱스 PK 바이트 초과".into(),
            });
        }
        out.push(IndexVersionEntry {
            xmin,
            xmax: has_xmax.then_some(xmax_val),
            pk_bytes: raw[pos..pos + pk_len].to_vec(),
        });
        pos += pk_len;
    }
    Ok(out)
}

fn is_txn_committed_for(
    txn: TxnId,
    snapshot: &MvccSnapshot,
    resolve_ts: &dyn Fn(TxnId) -> Option<u64>,
) -> bool {
    if txn == snapshot.txn_id {
        return true;
    }
    if snapshot.active_txns.contains(&txn) {
        return false;
    }
    resolve_ts(txn).is_some_and(|ts| ts <= snapshot.read_ts)
}

pub fn visible_index_pk(
    versions: &[IndexVersionEntry],
    snapshot: &MvccSnapshot,
    resolve_ts: &dyn Fn(TxnId) -> Option<u64>,
) -> Option<Vec<u8>> {
    for v in versions.iter().rev() {
        if !is_txn_committed_for(v.xmin, snapshot, resolve_ts) {
            continue;
        }
        if let Some(xm) = v.xmax {
            if is_txn_committed_for(xm, snapshot, resolve_ts) {
                continue;
            }
        }
        return Some(v.pk_bytes.clone());
    }
    None
}

/// 스냅샷 시점(`snapshot`)에서 보조 인덱스 정의가 이미 커밋·구축되어 사용 가능한지 판정한다.
pub fn is_index_visible_to_snapshot(
    idx: &TableIndexSchema,
    snapshot: &MvccSnapshot,
    resolve_ts: &dyn Fn(TxnId) -> Option<u64>,
) -> bool {
    idx.root_page != 0
        && idx.created_txn_id <= snapshot.txn_id
        && is_txn_committed_for(idx.created_txn_id, snapshot, resolve_ts)
}

pub fn extract_index_values(
    schema: &TableSchema,
    idx: &TableIndexSchema,
    row: &[DbValue],
) -> Result<Vec<DbValue>, ToonDbError> {
    extract_index_vals_inner(&schema.name, &schema.columns, idx, row)
}

fn extract_index_vals_inner(
    table_name: &str,
    columns: &[TableColumnSchema],
    idx: &TableIndexSchema,
    row: &[DbValue],
) -> Result<Vec<DbValue>, ToonDbError> {
    let mut vals = Vec::with_capacity(idx.columns.len());
    for cname in &idx.columns {
        let pos = columns
            .iter()
            .position(|c| c.name.eq_ignore_ascii_case(cname))
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{table_name}.{cname}")))?;
        vals.push(row[pos].clone());
    }
    Ok(vals)
}

pub type StagedIndexRowChange = (Vec<u8>, Option<Vec<DbValue>>, Option<Vec<DbValue>>);

/// 커밋 단계에서 `UNIQUE` 보조 인덱스의 동시 트랜잭션 간 중복 충돌을 검증한다.
pub fn verify_commit_unique_indexes<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    schema: &TableSchema,
    changes: &[StagedIndexRowChange],
) -> Result<(), ToonDbError> {
    let mut overwritten_pks: BTreeSet<&[u8]> = BTreeSet::new();
    for (pk, _, _) in changes {
        overwritten_pks.insert(pk.as_slice());
    }
    for idx in &schema.indexes {
        if !idx.unique {
            continue;
        }
        let mut seen_prefixes: BTreeSet<Vec<u8>> = BTreeSet::new();
        for (pk, _, new_opt) in changes {
            let Some(new_row) = new_opt.as_ref() else {
                continue;
            };
            let vals = extract_index_values(schema, idx, new_row)?;
            if vals.iter().any(DbValue::is_null) {
                continue;
            }
            let prefix = encode_index_prefix(&vals, &idx.descending)?;
            if !seen_prefixes.insert(prefix.clone()) {
                return Err(ToonDbError::ConstraintViolation(format!(
                    "UNIQUE 인덱스 '{}' 위반: 테이블 '{}'",
                    idx.name, schema.name
                )));
            }
            if idx.root_page == 0 {
                continue;
            }
            let end_excl = prefix_upper_bound(&prefix);
            let mut cursor =
                PageBTreeCursor::open_range(pager, idx.root_page, &prefix, end_excl.as_deref())?;
            if cursor.seek_first()? {
                loop {
                    if let Some((_, raw_val)) = cursor.current() {
                        let versions = decode_index_versions(raw_val)?;
                        let live_other = versions.iter().any(|v| {
                            v.xmax.is_none() && !overwritten_pks.contains(v.pk_bytes.as_slice())
                        });
                        if live_other {
                            return Err(ToonDbError::ConstraintViolation(format!(
                                "UNIQUE 인덱스 '{}' 위반: 테이블 '{}' (pk={:?})",
                                idx.name, schema.name, pk
                            )));
                        }
                    }
                    if !cursor.next()? {
                        break;
                    }
                }
            }
        }
    }
    Ok(())
}

/// 커밋 시 기존/신규 행 변경을 각 보조 인덱스 B+Tree에 반영한다.
pub fn apply_table_index_changes<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    schema: &mut TableSchema,
    changes: &[StagedIndexRowChange],
    txn_id: TxnId,
    has_concurrent_readers: bool,
) -> Result<(), ToonDbError> {
    for idx in &mut schema.indexes {
        if idx.root_page == 0 {
            continue;
        }
        for (pk_bytes, old_opt, new_opt) in changes {
            let old_vals = match old_opt {
                Some(r) => Some(extract_index_vals_inner(
                    &schema.name,
                    &schema.columns,
                    idx,
                    r,
                )?),
                None => None,
            };
            let new_vals = match new_opt {
                Some(r) => Some(extract_index_vals_inner(
                    &schema.name,
                    &schema.columns,
                    idx,
                    r,
                )?),
                None => None,
            };
            if old_vals == new_vals {
                continue;
            }
            if let Some(ov) = old_vals {
                let old_key = encode_secondary_index_key(&ov, &idx.descending, pk_bytes)?;
                mark_or_delete_index_entry(
                    pager,
                    &mut idx.root_page,
                    &old_key,
                    txn_id,
                    has_concurrent_readers,
                )?;
            }
        }
        for (pk_bytes, old_opt, new_opt) in changes {
            let old_vals = match old_opt {
                Some(r) => Some(extract_index_vals_inner(
                    &schema.name,
                    &schema.columns,
                    idx,
                    r,
                )?),
                None => None,
            };
            let new_vals = match new_opt {
                Some(r) => Some(extract_index_vals_inner(
                    &schema.name,
                    &schema.columns,
                    idx,
                    r,
                )?),
                None => None,
            };
            if old_vals == new_vals {
                continue;
            }
            if let Some(nv) = new_vals {
                let new_key = encode_secondary_index_key(&nv, &idx.descending, pk_bytes)?;
                insert_index_entry(
                    pager,
                    &mut idx.root_page,
                    new_key,
                    txn_id,
                    pk_bytes,
                    has_concurrent_readers,
                )?;
            }
        }
    }
    Ok(())
}

fn mark_or_delete_index_entry<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    root_page: &mut PageId,
    key: &[u8],
    txn_id: TxnId,
    has_concurrent_readers: bool,
) -> Result<(), ToonDbError> {
    let Some(raw) = PagedBTree::get(pager, *root_page, key)? else {
        return Ok(());
    };
    if !has_concurrent_readers {
        let _ = PagedBTree::delete(pager, *root_page, key)?;
        return Ok(());
    }
    let mut versions = decode_index_versions(&raw)?;
    if let Some(last) = versions.last_mut() {
        if last.xmax.is_none() {
            last.xmax = Some(txn_id);
        }
    }
    let encoded = encode_index_versions(&versions)?;
    *root_page = PagedBTree::put(pager, *root_page, key.to_vec(), &encoded)?;
    Ok(())
}

fn insert_index_entry<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    root_page: &mut PageId,
    key: Vec<u8>,
    txn_id: TxnId,
    pk_bytes: &[u8],
    has_concurrent_readers: bool,
) -> Result<(), ToonDbError> {
    let mut versions = if has_concurrent_readers {
        match PagedBTree::get(pager, *root_page, &key)? {
            Some(raw) => decode_index_versions(&raw)?,
            None => Vec::new(),
        }
    } else {
        Vec::new()
    };
    versions.push(IndexVersionEntry {
        xmin: txn_id,
        xmax: None,
        pk_bytes: pk_bytes.to_vec(),
    });
    let encoded = encode_index_versions(&versions)?;
    *root_page = PagedBTree::put(pager, *root_page, key, &encoded)?;
    Ok(())
}

/// 신규 `CREATE INDEX` 커밋 시 `root_page == 0`인 보조 인덱스를 생성하고 기존 커밋 행으로 백필한다.
pub fn backfill_pending_indexes<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    schema: &mut TableSchema,
) -> Result<(), ToonDbError> {
    let pending_indices: Vec<usize> = schema
        .indexes
        .iter()
        .enumerate()
        .filter(|(_, idx)| idx.root_page == 0)
        .map(|(i, _)| i)
        .collect();
    if pending_indices.is_empty() {
        return Ok(());
    }
    let mut live_rows: Vec<(Vec<u8>, TxnId, Vec<DbValue>)> = Vec::new();
    if schema.root_page != 0 {
        let mut cursor = PageBTreeCursor::open_prefix(pager, schema.root_page, b"r\x00")?;
        if cursor.seek_first()? {
            loop {
                if let Some((raw_k, raw_v)) = cursor.current() {
                    let versions = decode_mvcc_versions(raw_v)?;
                    if let Some(ver) = versions.last() {
                        if !ver.deleted && ver.xmax.is_none() {
                            live_rows.push((
                                raw_k[2..].to_vec(),
                                ver.xmin,
                                decode_row(&ver.row_bytes)?,
                            ));
                        }
                    }
                }
                if !cursor.next()? {
                    break;
                }
            }
        }
    }
    for i in pending_indices {
        let mut root = PagedBTree::create_empty(pager)?;
        let (name, unique, cols, desc) = {
            let idx = &schema.indexes[i];
            (
                idx.name.clone(),
                idx.unique,
                idx.columns.clone(),
                idx.descending.clone(),
            )
        };
        let mut seen_unique: BTreeSet<Vec<u8>> = BTreeSet::new();
        for (pk_bytes, xmin, row) in &live_rows {
            let mut vals = Vec::with_capacity(cols.len());
            for cname in &cols {
                let cidx = schema.col_index(cname).ok_or_else(|| {
                    ToonDbError::UnknownColumn(format!("{}.{}", schema.name, cname))
                })?;
                vals.push(row[cidx].clone());
            }
            if unique && !vals.iter().any(DbValue::is_null) {
                let prefix = encode_index_prefix(&vals, &desc)?;
                if !seen_unique.insert(prefix) {
                    return Err(ToonDbError::ConstraintViolation(format!(
                        "UNIQUE 인덱스 '{name}' 백필 충돌: 테이블 '{}'",
                        schema.name
                    )));
                }
            }
            let key = encode_secondary_index_key(&vals, &desc, pk_bytes)?;
            let encoded = encode_index_versions(&[IndexVersionEntry {
                xmin: *xmin,
                xmax: None,
                pk_bytes: pk_bytes.clone(),
            }])?;
            root = PagedBTree::put(pager, root, key, &encoded)?;
        }
        schema.indexes[i].root_page = root;
    }
    Ok(())
}

/// 보조 인덱스 B+Tree 범위 조회 + 현재 트랜잭션 `staged_rows` 오버레이로 후보 PK 목록을 수집한다.
pub fn lookup_pks_in_index<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    schema: &TableSchema,
    idx: &TableIndexSchema,
    bounds: &ScanBounds,
    snapshot: &MvccSnapshot,
    resolve_ts: &dyn Fn(TxnId) -> Option<u64>,
    staged_for_tbl: &[(Vec<u8>, Option<Vec<DbValue>>)],
) -> Result<Vec<Vec<u8>>, ToonDbError> {
    let ScanBounds::Range { start, end_excl } = bounds else {
        return Ok(Vec::new());
    };
    let mut staged_pks: BTreeSet<Vec<u8>> = BTreeSet::new();
    for (pk, _) in staged_for_tbl {
        staged_pks.insert(pk.clone());
    }
    let mut result_pks = Vec::new();
    let mut seen = BTreeSet::new();
    if idx.root_page != 0 {
        let mut cursor =
            PageBTreeCursor::open_range(pager, idx.root_page, start, end_excl.as_deref())?;
        if cursor.seek_first()? {
            loop {
                if let Some((_, raw_val)) = cursor.current() {
                    let versions = decode_index_versions(raw_val)?;
                    if let Some(pk) = visible_index_pk(&versions, snapshot, resolve_ts) {
                        if !staged_pks.contains(&pk) && seen.insert(pk.clone()) {
                            result_pks.push(pk);
                        }
                    }
                }
                if !cursor.next()? {
                    break;
                }
            }
        }
    }
    for (pk, row_opt) in staged_for_tbl {
        let Some(row) = row_opt.as_ref() else {
            continue;
        };
        let vals = extract_index_values(schema, idx, row)?;
        let candidate_key = encode_secondary_index_key(&vals, &idx.descending, pk)?;
        if candidate_key.as_slice() >= start.as_slice()
            && end_excl
                .as_ref()
                .is_none_or(|e| candidate_key.as_slice() < e.as_slice())
            && seen.insert(pk.clone())
        {
            result_pks.push(pk.clone());
        }
    }
    Ok(result_pks)
}
