#![forbid(unsafe_code)]
//! MVCC 트랜잭션 커밋 시 충돌 검증, 행 버전 갱신, 보조 인덱스 및 스키마 영속화 도우미.

use crate::btree_table_engine::PagedBTree;
use crate::catalog_codec::TableSchema;
use crate::mvcc_row_key::SmallRowKey;
use crate::mvcc_version::{
    decode_mvcc_versions, encode_mvcc_versions, select_visible_row_slice, MvccSnapshot,
    MvccVersionEntry,
};
use crate::pager_buffer::PagerBufferPool;
use crate::record_codec::{decode_row, encode_row, DbValue};
use crate::secondary_index::{
    apply_table_index_changes, backfill_pending_indexes, verify_commit_unique_indexes,
    StagedIndexRowChange,
};
use crate::storage_traits::{PageDevice, PageId, ToonDbError, TxnId};
use std::collections::{BTreeMap, BTreeSet};

pub(crate) type TableStagedRow = (Vec<u8>, Option<Vec<DbValue>>);
pub(crate) type VisibleScanRow = (Vec<u8>, Vec<DbValue>);

struct PreparedCommitRow {
    pk_bytes: Vec<u8>,
    old_row: Option<Vec<DbValue>>,
    new_row: Option<Vec<DbValue>>,
    versions: Vec<MvccVersionEntry>,
}

pub(crate) fn append_mvcc_version_bytes(
    versions: &mut Vec<MvccVersionEntry>,
    txn_id: TxnId,
    row_opt: Option<Vec<DbValue>>,
    has_concurrent_readers: bool,
) -> Result<Vec<u8>, ToonDbError> {
    if let Some(last) = versions.last_mut() {
        if last.xmax.is_none() {
            last.xmax = Some(txn_id);
        }
    }
    let new_entry = match row_opt {
        Some(row) => MvccVersionEntry {
            xmin: txn_id,
            xmax: None,
            deleted: false,
            row_bytes: encode_row(&row)?,
        },
        None => MvccVersionEntry {
            xmin: txn_id,
            xmax: None,
            deleted: true,
            row_bytes: Vec::new(),
        },
    };
    versions.push(new_entry);
    if versions.len() > 8 && !has_concurrent_readers {
        let keep_from = versions.len().saturating_sub(4);
        versions.drain(0..keep_from);
    }
    encode_mvcc_versions(versions)
}

/// 동시 트랜잭션이 존재하는 경우 스테이징된 행에 대한 쓰기-쓰기 직렬화 충돌을 검사한다.
pub(crate) fn verify_write_write_conflicts<D: PageDevice, F>(
    pager: &mut PagerBufferPool<D>,
    schemas: &BTreeMap<String, TableSchema>,
    staged_rows: &BTreeMap<(String, Vec<u8>), Option<Vec<DbValue>>>,
    txn_id: TxnId,
    snapshot: &MvccSnapshot,
    resolve_commit_ts: F,
) -> Result<(), ToonDbError>
where
    F: Fn(TxnId) -> Option<u64>,
{
    for (tbl_lower, pk_bytes) in staged_rows.keys() {
        let Some(root_page) = schemas.get(tbl_lower).map(|s| s.root_page) else {
            continue;
        };
        if root_page == 0 {
            continue;
        }
        let key = SmallRowKey::for_pk(pk_bytes);
        let Some(raw) = PagedBTree::get(pager, root_page, key.as_slice())? else {
            continue;
        };
        let versions = decode_mvcc_versions(&raw)?;
        for ver in &versions {
            if ver.xmin == txn_id {
                continue;
            }
            if let Some(ts) = resolve_commit_ts(ver.xmin) {
                if ts > snapshot.read_ts || snapshot.active_txns.contains(&ver.xmin) {
                    return Err(ToonDbError::TransactionConflict(format!(
                        "테이블 '{tbl_lower}' 쓰기-쓰기 직렬화 충돌 (txn={txn_id}, conflicting_xmin={})",
                        ver.xmin
                    )));
                }
            }
        }
    }
    Ok(())
}

/// 보조 인덱스가 없는 기존 테이블의 행 쓰기를 스키마 복제 없이 고속 반영한다.
pub(crate) fn commit_table_rows_fast_no_index<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    orig_root: PageId,
    tbl_rows: Vec<TableStagedRow>,
    txn_id: TxnId,
    has_concurrent_readers: bool,
) -> Result<PageId, ToonDbError> {
    let mut cur_root = orig_root;
    for (pk_bytes, row_opt) in tbl_rows {
        let key = SmallRowKey::for_pk(&pk_bytes);
        let mut versions = if let Some(raw) = PagedBTree::get(pager, cur_root, key.as_slice())? {
            decode_mvcc_versions(&raw)?
        } else {
            Vec::new()
        };
        let encoded =
            append_mvcc_version_bytes(&mut versions, txn_id, row_opt, has_concurrent_readers)?;
        cur_root = PagedBTree::put(pager, cur_root, key.into_vec(), &encoded)?;
    }
    Ok(cur_root)
}

/// 보조 인덱스·UNIQUE 제약·신규 테이블 백필을 포함한 행 커밋을 수행한다.
pub(crate) fn commit_table_rows_with_indexes<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    schema: &mut TableSchema,
    tbl_rows: Vec<TableStagedRow>,
    txn_id: TxnId,
    has_concurrent_readers: bool,
) -> Result<(), ToonDbError> {
    if schema.root_page == 0 {
        schema.root_page = PagedBTree::create_empty(pager)?;
    }
    let mut prepared: Vec<PreparedCommitRow> = Vec::with_capacity(tbl_rows.len());
    for (pk_bytes, row_opt) in tbl_rows {
        let key = SmallRowKey::for_pk(&pk_bytes);
        let versions =
            if let Some(raw) = PagedBTree::get(pager, schema.root_page, key.as_slice())? {
                decode_mvcc_versions(&raw)?
            } else {
                Vec::new()
            };
        let old_row = versions
            .last()
            .filter(|v| !v.deleted && v.xmax.is_none())
            .map(|v| decode_row(&v.row_bytes))
            .transpose()?;
        prepared.push(PreparedCommitRow {
            pk_bytes,
            old_row,
            new_row: row_opt,
            versions,
        });
    }
    let changes: Vec<StagedIndexRowChange> = prepared
        .iter()
        .map(|r| (r.pk_bytes.clone(), r.old_row.clone(), r.new_row.clone()))
        .collect();
    verify_commit_unique_indexes(pager, schema, &changes)?;

    for PreparedCommitRow {
        pk_bytes,
        new_row: row_opt,
        mut versions,
        ..
    } in prepared
    {
        let encoded =
            append_mvcc_version_bytes(&mut versions, txn_id, row_opt, has_concurrent_readers)?;
        let key = SmallRowKey::for_pk(&pk_bytes);
        schema.root_page = PagedBTree::put(pager, schema.root_page, key.into_vec(), &encoded)?;
    }
    apply_table_index_changes(pager, schema, &changes, txn_id, has_concurrent_readers)?;
    backfill_pending_indexes(pager, schema)?;
    Ok(())
}

pub(crate) fn apply_staged_tables_and_rows<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    schemas: &BTreeMap<String, TableSchema>,
    staged_schemas: BTreeMap<String, TableSchema>,
    staged_rows: BTreeMap<(String, Vec<u8>), Option<Vec<DbValue>>>,
    txn_id: TxnId,
    has_concurrent_readers: bool,
) -> Result<(BTreeMap<String, TableSchema>, BTreeSet<String>), ToonDbError> {
    let mut changed_schemas: BTreeMap<String, TableSchema> = BTreeMap::new();
    let mut persist_schemas: BTreeSet<String> = BTreeSet::new();

    for (tbl_lower, mut schema) in staged_schemas {
        if schema.root_page == 0 {
            schema.root_page = PagedBTree::create_empty(pager)?;
        }
        changed_schemas.insert(tbl_lower.clone(), schema);
        persist_schemas.insert(tbl_lower);
    }

    let mut rows_by_table: BTreeMap<String, Vec<TableStagedRow>> = BTreeMap::new();
    for ((tbl_lower, pk_bytes), row_opt) in staged_rows {
        rows_by_table
            .entry(tbl_lower)
            .or_default()
            .push((pk_bytes, row_opt));
    }

    for (tbl_lower, tbl_rows) in rows_by_table {
        let fast_no_index = !changed_schemas.contains_key(&tbl_lower)
            && schemas
                .get(&tbl_lower)
                .is_some_and(|s| s.root_page != 0 && s.indexes.is_empty());
        if fast_no_index {
            let orig_root = schemas[&tbl_lower].root_page;
            let cur_root = commit_table_rows_fast_no_index(
                pager,
                orig_root,
                tbl_rows,
                txn_id,
                has_concurrent_readers,
            )?;
            if cur_root != orig_root {
                let mut updated = schemas[&tbl_lower].clone();
                updated.root_page = cur_root;
                changed_schemas.insert(tbl_lower.clone(), updated);
                persist_schemas.insert(tbl_lower);
            }
            continue;
        }

        let was_staged = changed_schemas.contains_key(&tbl_lower);
        let mut schema = match changed_schemas.remove(&tbl_lower) {
            Some(s) => s,
            None => schemas
                .get(&tbl_lower)
                .cloned()
                .ok_or_else(|| ToonDbError::UnknownTable(tbl_lower.clone()))?,
        };
        commit_table_rows_with_indexes(
            pager,
            &mut schema,
            tbl_rows,
            txn_id,
            has_concurrent_readers,
        )?;
        if was_staged || schemas.get(&tbl_lower) != Some(&schema) {
            changed_schemas.insert(tbl_lower.clone(), schema);
            persist_schemas.insert(tbl_lower);
        }
    }

    Ok((changed_schemas, persist_schemas))
}

/// B+Tree 테이블 범위 스캔에 트랜잭션 스테이징 행을 병합해 가시 행 목록을 반환한다.
#[allow(clippy::too_many_arguments)]
pub(crate) fn scan_visible_table_range<D: PageDevice, F>(
    pager: &mut PagerBufferPool<D>,
    root_page: PageId,
    start_pk: Option<&[u8]>,
    end_pk_excl: Option<&[u8]>,
    snapshot: &MvccSnapshot,
    resolve: &F,
    staged_for_tbl: Vec<TableStagedRow>,
) -> Result<Vec<VisibleScanRow>, ToonDbError>
where
    F: Fn(TxnId) -> Option<u64>,
{
    let start_key = start_pk
        .map(SmallRowKey::for_pk)
        .unwrap_or_else(SmallRowKey::row_prefix);
    let end_key = end_pk_excl.map(SmallRowKey::for_pk);
    if staged_for_tbl.is_empty() {
        if root_page == 0 {
            return Ok(Vec::new());
        }
        let mut rows = Vec::new();
        PagedBTree::scan_range_lazy(
            pager,
            root_page,
            start_key.as_slice(),
            end_key.as_deref(),
            Some(b"r\x00"),
            |raw_k, raw_v| {
                if let Some(slice) = select_visible_row_slice(raw_v, snapshot, resolve)? {
                    rows.push((raw_k[2..].to_vec(), decode_row(slice)?));
                }
                Ok(true)
            },
        )?;
        return Ok(rows);
    }
    let mut merged: BTreeMap<Vec<u8>, Vec<DbValue>> = BTreeMap::new();
    if root_page != 0 {
        PagedBTree::scan_range_lazy(
            pager,
            root_page,
            start_key.as_slice(),
            end_key.as_deref(),
            Some(b"r\x00"),
            |raw_k, raw_v| {
                if let Some(slice) = select_visible_row_slice(raw_v, snapshot, resolve)? {
                    merged.insert(raw_k[2..].to_vec(), decode_row(slice)?);
                }
                Ok(true)
            },
        )?;
    }
    for (pk, row_opt) in staged_for_tbl {
        match row_opt {
            Some(row) => {
                merged.insert(pk, row);
            }
            None => {
                merged.remove(&pk);
            }
        }
    }
    Ok(merged.into_iter().collect())
}

/// 변경된 스키마 메타데이터를 카탈로그 B+Tree에 영속화한다.
pub(crate) fn persist_changed_schemas<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    catalog_root: &mut PageId,
    changed_schemas: &mut BTreeMap<String, TableSchema>,
    persist_schemas: &BTreeSet<String>,
) -> Result<(), ToonDbError> {
    for tbl_lower in persist_schemas {
        if let Some(schema) = changed_schemas.get_mut(tbl_lower) {
            backfill_pending_indexes(pager, schema)?;
            let key = SmallRowKey::from_prefix_and_bytes(b"schema/", tbl_lower.as_bytes());
            let val = schema.encode()?;
            *catalog_root = PagedBTree::put(pager, *catalog_root, key.into_vec(), &val)?;
        }
    }
    Ok(())
}
