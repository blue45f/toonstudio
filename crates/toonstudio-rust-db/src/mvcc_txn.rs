#![forbid(unsafe_code)]
//! MVCC 스냅샷 격리(`xmin`/`xmax`), 트랜잭션 관리자, 스키마 카탈로그 영속화.

use crate::btree_table_engine::PagedBTree;
use crate::catalog_codec::{TableIndexSchema, TableSchema};
use crate::index_planner::ScanBounds;
use crate::mvcc_version::{
    decode_mvcc_versions, encode_mvcc_versions, select_visible_row_slice, MvccSnapshot,
    MvccVersionEntry,
};
use crate::pager_buffer::PagerBufferPool;
use crate::record_codec::{decode_row, encode_row, DbValue};
use crate::secondary_index::{
    apply_table_index_changes, backfill_pending_indexes, is_index_visible_to_snapshot,
    lookup_pks_in_index, verify_commit_unique_indexes, StagedIndexRowChange,
};
use crate::storage_traits::{PageDevice, PageId, ToonDbError, TxnId, WalJournalStore};
use crate::txn_clock::TxnClock;
use std::collections::{BTreeMap, BTreeSet};

pub type TableScanRow = (Vec<u8>, Vec<DbValue>);
type StagedTableRowList = Vec<(Vec<u8>, Option<Vec<DbValue>>)>;

#[derive(Debug, Clone)]
pub struct ActiveTxn {
    pub snapshot: MvccSnapshot,
    pub begin_ts_ms: u64,
    pub staged_rows: BTreeMap<(String, Vec<u8>), Option<Vec<DbValue>>>,
    pub staged_schemas: BTreeMap<String, TableSchema>,
}

/// 페이지 B+Tree + WAL + MVCC 스냅샷 격리를 결합한 테이블 스토리지 엔진.
pub struct MvccStorageEngine<D: PageDevice, W: WalJournalStore> {
    pager: PagerBufferPool<D>,
    wal: W,
    catalog_root: PageId,
    schemas: BTreeMap<String, TableSchema>,
    commit_timestamps: BTreeMap<TxnId, u64>,
    base_committed_txn_ceiling: TxnId,
    next_txn_id: TxnId,
    last_commit_ts: u64,
    clock: TxnClock,
    checkpoint_seq: u64,
    active_txns: BTreeMap<TxnId, ActiveTxn>,
}
impl<D: PageDevice, W: WalJournalStore> MvccStorageEngine<D, W> {
    pub fn open(mut pager: PagerBufferPool<D>, wal: W) -> Result<Self, ToonDbError> {
        let hdr = pager.header();
        let catalog_root = if hdr.catalog_root_page == 0 {
            let root = PagedBTree::create_empty(&mut pager)?;
            let mut updated = hdr;
            updated.catalog_root_page = root;
            if updated.timeline_id == [0u8; 16] {
                updated.timeline_id = generate_timeline_id();
            }
            pager.set_header(updated)?;
            root
        } else {
            hdr.catalog_root_page
        };
        let mut engine = Self {
            pager,
            wal,
            catalog_root,
            schemas: BTreeMap::new(),
            commit_timestamps: BTreeMap::new(),
            base_committed_txn_ceiling: hdr.next_txn_id.max(1),
            next_txn_id: hdr.next_txn_id.max(1),
            last_commit_ts: hdr.last_commit_ts,
            clock: TxnClock::new(hdr.last_clock_ms),
            checkpoint_seq: hdr.checkpoint_seq.max(1),
            active_txns: BTreeMap::new(),
        };
        engine.reload_catalog_from_btree()?;
        Ok(engine)
    }

    pub fn reload_catalog_from_btree(&mut self) -> Result<(), ToonDbError> {
        self.schemas.clear();
        let schemas = &mut self.schemas;
        PagedBTree::scan_range_lazy(
            &mut self.pager,
            self.catalog_root,
            b"schema/",
            None,
            Some(b"schema/"),
            |_, val| {
                let schema = TableSchema::decode(val)?;
                schemas.insert(schema.name.to_ascii_lowercase(), schema);
                Ok(true)
            },
        )
    }

    pub fn reset_after_snapshot_restore(&mut self) -> Result<(), ToonDbError> {
        let hdr = self.pager.header();
        self.catalog_root = hdr.catalog_root_page;
        self.base_committed_txn_ceiling = hdr.next_txn_id.max(1);
        self.next_txn_id = hdr.next_txn_id.max(1);
        self.last_commit_ts = hdr.last_commit_ts;
        self.clock.set_persisted_floor(hdr.last_clock_ms);
        self.commit_timestamps.clear();
        self.active_txns.clear();
        self.reload_catalog_from_btree()
    }

    pub fn set_clock_override_ms(&mut self, wall_ms: Option<u64>) {
        self.clock.set_override_wall_ms(wall_ms);
    }

    pub fn current_clock_ms(&self) -> u64 {
        self.clock.last_issued_ms()
    }

    pub fn txn_begin_ts_ms(&self, txn_id: Option<TxnId>) -> u64 {
        if let Some(tid) = txn_id {
            if let Some(active) = self.active_txns.get(&tid) {
                return active.begin_ts_ms;
            }
        }
        self.clock
            .last_issued_ms()
            .max(crate::txn_clock::current_wall_epoch_ms())
    }

    pub fn pager(&self) -> &PagerBufferPool<D> {
        &self.pager
    }

    pub fn pager_mut(&mut self) -> &mut PagerBufferPool<D> {
        &mut self.pager
    }

    pub fn wal(&self) -> &W {
        &self.wal
    }

    pub fn wal_mut(&mut self) -> &mut W {
        &mut self.wal
    }
}
impl<D: PageDevice, W: WalJournalStore> MvccStorageEngine<D, W> {
    pub fn begin_txn(&mut self) -> Result<TxnId, ToonDbError> {
        let txn_id = self.next_txn_id;
        self.next_txn_id += 1;
        let begin_ts_ms = self.clock.next_begin_ts_ms();
        let active_txns: BTreeSet<TxnId> = self.active_txns.keys().copied().collect();
        let snapshot = MvccSnapshot {
            txn_id,
            read_ts: self.last_commit_ts,
            active_txns,
        };
        self.active_txns.insert(
            txn_id,
            ActiveTxn {
                snapshot,
                begin_ts_ms,
                staged_rows: BTreeMap::new(),
                staged_schemas: BTreeMap::new(),
            },
        );
        Ok(txn_id)
    }

    pub fn rollback_txn(&mut self, txn_id: TxnId) -> Result<(), ToonDbError> {
        if self.active_txns.remove(&txn_id).is_none() {
            return Err(ToonDbError::NoActiveTransaction);
        }
        self.wal.append_rollback(txn_id)?;
        self.gc_commit_timestamps();
        Ok(())
    }

    fn gc_commit_timestamps(&mut self) {
        if self.active_txns.is_empty() {
            self.base_committed_txn_ceiling = self.base_committed_txn_ceiling.max(self.next_txn_id);
            self.commit_timestamps.clear();
        } else if let Some(&min_active) = self.active_txns.keys().next() {
            if min_active > self.base_committed_txn_ceiling {
                self.base_committed_txn_ceiling = min_active;
            }
            let ceil = self.base_committed_txn_ceiling;
            self.commit_timestamps.retain(|&id, _| id >= ceil);
        }
    }

    fn resolve_commit_ts(&self, txn_id: TxnId) -> Option<u64> {
        if let Some(&ts) = self.commit_timestamps.get(&txn_id) {
            Some(ts)
        } else if txn_id < self.base_committed_txn_ceiling {
            Some(0)
        } else {
            None
        }
    }

    pub fn commit_ts_for(&self, txn_id: TxnId) -> Option<u64> {
        self.resolve_commit_ts(txn_id)
    }

    pub fn snapshot_for_txn(&self, txn_id: Option<TxnId>) -> Result<MvccSnapshot, ToonDbError> {
        if let Some(tid) = txn_id {
            let active = self
                .active_txns
                .get(&tid)
                .ok_or(ToonDbError::NoActiveTransaction)?;
            Ok(active.snapshot.clone())
        } else {
            Ok(MvccSnapshot {
                txn_id: self.next_txn_id,
                read_ts: self.last_commit_ts,
                active_txns: self.active_txns.keys().copied().collect(),
            })
        }
    }

    pub fn is_index_visible_for_txn(&self, txn_id: Option<TxnId>, idx: &TableIndexSchema) -> bool {
        let Ok(snapshot) = self.snapshot_for_txn(txn_id) else {
            return false;
        };
        is_index_visible_to_snapshot(idx, &snapshot, &|id| self.resolve_commit_ts(id))
    }

    pub fn get_table(&self, txn_id: Option<TxnId>, name: &str) -> Option<&TableSchema> {
        let key = name.to_ascii_lowercase();
        if let Some(tid) = txn_id {
            if let Some(active) = self.active_txns.get(&tid) {
                if let Some(s) = active.staged_schemas.get(&key) {
                    return Some(s);
                }
            }
        }
        self.schemas.get(&key)
    }

    pub fn list_table_names(&self, txn_id: Option<TxnId>) -> Vec<String> {
        let mut names: BTreeSet<String> = self.schemas.keys().cloned().collect();
        if let Some(tid) = txn_id {
            if let Some(active) = self.active_txns.get(&tid) {
                names.extend(active.staged_schemas.keys().cloned());
            }
        }
        names.into_iter().collect()
    }
}
fn make_row_key(pk_bytes: &[u8]) -> Vec<u8> {
    let mut k = Vec::with_capacity(2 + pk_bytes.len());
    k.extend_from_slice(b"r\x00");
    k.extend_from_slice(pk_bytes);
    k
}

impl<D: PageDevice, W: WalJournalStore> MvccStorageEngine<D, W> {
    pub fn put_table(&mut self, txn_id: TxnId, schema: TableSchema) -> Result<(), ToonDbError> {
        let active = self
            .active_txns
            .get_mut(&txn_id)
            .ok_or(ToonDbError::NoActiveTransaction)?;
        active
            .staged_schemas
            .insert(schema.name.to_ascii_lowercase(), schema);
        Ok(())
    }

    pub fn stage_row_write(
        &mut self,
        txn_id: TxnId,
        table: &str,
        pk_bytes: Vec<u8>,
        row: Vec<DbValue>,
    ) -> Result<(), ToonDbError> {
        let active = self
            .active_txns
            .get_mut(&txn_id)
            .ok_or(ToonDbError::NoActiveTransaction)?;
        active
            .staged_rows
            .insert((table.to_ascii_lowercase(), pk_bytes), Some(row));
        Ok(())
    }

    pub fn stage_row_delete(
        &mut self,
        txn_id: TxnId,
        table: &str,
        pk_bytes: Vec<u8>,
    ) -> Result<(), ToonDbError> {
        let active = self
            .active_txns
            .get_mut(&txn_id)
            .ok_or(ToonDbError::NoActiveTransaction)?;
        active
            .staged_rows
            .insert((table.to_ascii_lowercase(), pk_bytes), None);
        Ok(())
    }
}
impl<D: PageDevice, W: WalJournalStore> MvccStorageEngine<D, W> {
    pub fn get_row(
        &mut self,
        txn_id: Option<TxnId>,
        table: &str,
        pk_bytes: &[u8],
    ) -> Result<Option<Vec<DbValue>>, ToonDbError> {
        let tbl_lower = table.to_ascii_lowercase();
        let snapshot = if let Some(tid) = txn_id {
            let active = self
                .active_txns
                .get(&tid)
                .ok_or(ToonDbError::NoActiveTransaction)?;
            if !active.staged_rows.is_empty() {
                if let Some(staged) = active
                    .staged_rows
                    .get(&(tbl_lower.clone(), pk_bytes.to_vec()))
                {
                    return Ok(staged.clone());
                }
            }
            active.snapshot.clone()
        } else {
            MvccSnapshot {
                txn_id: 0,
                read_ts: self.last_commit_ts,
                active_txns: self.active_txns.keys().copied().collect(),
            }
        };
        let Some(root_page) = self.schemas.get(&tbl_lower).map(|s| s.root_page) else {
            return Ok(None);
        };
        if root_page == 0 {
            return Ok(None);
        }
        let key = make_row_key(pk_bytes);
        let Some(raw) = PagedBTree::get(&mut self.pager, root_page, &key)? else {
            return Ok(None);
        };
        let commit_ts = &self.commit_timestamps;
        let base_ceil = self.base_committed_txn_ceiling;
        let visible = select_visible_row_slice(&raw, &snapshot, &|id| {
            commit_ts
                .get(&id)
                .copied()
                .or(if id < base_ceil { Some(0) } else { None })
        })?;
        match visible {
            Some(row_slice) => Ok(Some(decode_row(row_slice)?)),
            None => Ok(None),
        }
    }

    pub fn scan_table_rows(
        &mut self,
        txn_id: Option<TxnId>,
        table: &str,
    ) -> Result<Vec<TableScanRow>, ToonDbError> {
        self.scan_table_range_inner(txn_id, table, None, None)
    }

    /// 기본 키 범위(`[start_pk, end_pk_excl)`)에 해당하는 가시 행만 B+Tree 리프 스트리밍으로 조회한다.
    pub fn scan_table_pk_range(
        &mut self,
        txn_id: Option<TxnId>,
        table: &str,
        start_pk: &[u8],
        end_pk_excl: Option<&[u8]>,
    ) -> Result<Vec<TableScanRow>, ToonDbError> {
        self.scan_table_range_inner(txn_id, table, Some(start_pk), end_pk_excl)
    }

    fn snapshot_and_staged_for_table(
        &self,
        txn_id: Option<TxnId>,
        tbl_lower: &str,
        start_pk: Option<&[u8]>,
        end_pk_excl: Option<&[u8]>,
    ) -> Result<(MvccSnapshot, StagedTableRowList), ToonDbError> {
        let Some(tid) = txn_id else {
            return Ok((
                MvccSnapshot {
                    txn_id: 0,
                    read_ts: self.last_commit_ts,
                    active_txns: self.active_txns.keys().copied().collect(),
                },
                Vec::new(),
            ));
        };
        let active = self
            .active_txns
            .get(&tid)
            .ok_or(ToonDbError::NoActiveTransaction)?;
        let staged = active
            .staged_rows
            .iter()
            .filter(|((t, pk), _)| {
                t == tbl_lower
                    && start_pk.is_none_or(|s| pk.as_slice() >= s)
                    && end_pk_excl.is_none_or(|e| pk.as_slice() < e)
            })
            .map(|((_, pk), val)| (pk.clone(), val.clone()))
            .collect();
        Ok((active.snapshot.clone(), staged))
    }

    fn scan_table_range_inner(
        &mut self,
        txn_id: Option<TxnId>,
        table: &str,
        start_pk: Option<&[u8]>,
        end_pk_excl: Option<&[u8]>,
    ) -> Result<Vec<TableScanRow>, ToonDbError> {
        let tbl_lower = table.to_ascii_lowercase();
        let (snapshot, staged_for_tbl) =
            self.snapshot_and_staged_for_table(txn_id, &tbl_lower, start_pk, end_pk_excl)?;
        let root_page = self.schemas.get(&tbl_lower).map(|s| s.root_page).unwrap_or(0);
        let commit_ts = &self.commit_timestamps;
        let base_ceil = self.base_committed_txn_ceiling;
        let resolve = |id: TxnId| -> Option<u64> {
            commit_ts.get(&id).copied().or((id < base_ceil).then_some(0))
        };
        let start_key = start_pk.map(make_row_key).unwrap_or_else(|| b"r\x00".to_vec());
        let end_key = end_pk_excl.map(make_row_key);
        let mut merged: BTreeMap<Vec<u8>, Vec<DbValue>> = BTreeMap::new();
        if staged_for_tbl.is_empty() {
            if root_page == 0 {
                return Ok(Vec::new());
            }
            let mut rows = Vec::new();
            PagedBTree::scan_range_lazy(
                &mut self.pager, root_page, &start_key, end_key.as_deref(), Some(b"r\x00"),
                |raw_k, raw_v| {
                    if let Some(slice) = select_visible_row_slice(raw_v, &snapshot, &resolve)? {
                        rows.push((raw_k[2..].to_vec(), decode_row(slice)?));
                    }
                    Ok(true)
                },
            )?;
            return Ok(rows);
        }
        if root_page != 0 {
            PagedBTree::scan_range_lazy(
                &mut self.pager, root_page, &start_key, end_key.as_deref(), Some(b"r\x00"),
                |raw_k, raw_v| {
                    if let Some(slice) = select_visible_row_slice(raw_v, &snapshot, &resolve)? {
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

    pub fn scan_table_via_index(
        &mut self,
        txn_id: Option<TxnId>,
        table: &str,
        index_idx: usize,
        bounds: &ScanBounds,
    ) -> Result<Vec<TableScanRow>, ToonDbError> {
        let Some(schema) = self.get_table(txn_id, table).cloned() else {
            return Ok(Vec::new());
        };
        let Some(idx_schema) = schema.indexes.get(index_idx).cloned() else {
            return self.scan_table_rows(txn_id, table);
        };
        if idx_schema.root_page == 0 || !self.is_index_visible_for_txn(txn_id, &idx_schema) {
            return self.scan_table_rows(txn_id, table);
        }
        let tbl_lower = table.to_ascii_lowercase();
        let (snapshot, staged_for_tbl) =
            self.snapshot_and_staged_for_table(txn_id, &tbl_lower, None, None)?;
        let candidate_pks = {
            let commit_ts = &self.commit_timestamps;
            let base_ceil = self.base_committed_txn_ceiling;
            let resolve = |id: TxnId| -> Option<u64> {
                commit_ts
                    .get(&id)
                    .copied()
                    .or(if id < base_ceil { Some(0) } else { None })
            };
            lookup_pks_in_index(
                &mut self.pager,
                &schema,
                &idx_schema,
                bounds,
                &snapshot,
                &resolve,
                &staged_for_tbl,
            )?
        };
        let mut rows = Vec::with_capacity(candidate_pks.len());
        for pk in candidate_pks {
            if let Some(row) = self.get_row(txn_id, table, &pk)? {
                rows.push((pk, row));
            }
        }
        Ok(rows)
    }
}
fn append_mvcc_version_bytes(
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

impl<D: PageDevice, W: WalJournalStore> MvccStorageEngine<D, W> {
    pub fn commit_txn(&mut self, txn_id: TxnId) -> Result<u64, ToonDbError> {
        let active = self
            .active_txns
            .remove(&txn_id)
            .ok_or(ToonDbError::NoActiveTransaction)?;

        // 쓰기 변경이 없는 읽기 전용 트랜잭션은 WAL/Page0/fsync 없이 즉시 반환한다.
        if active.staged_rows.is_empty() && active.staged_schemas.is_empty() {
            self.gc_commit_timestamps();
            return Ok(self.last_commit_ts);
        }

        // 단일 직렬화 경로(스냅샷 이후 커밋·동시 활성 트랜잭션 없음)에서는 중복 충돌 조회를 생략한다.
        if active.snapshot.read_ts != self.last_commit_ts || !active.snapshot.active_txns.is_empty()
        {
            for (tbl_lower, pk_bytes) in active.staged_rows.keys() {
                if let Some(root_page) = self.schemas.get(tbl_lower).map(|s| s.root_page) {
                    if root_page != 0 {
                        let key = make_row_key(pk_bytes);
                        if let Some(raw) = PagedBTree::get(&mut self.pager, root_page, &key)? {
                            let versions = decode_mvcc_versions(&raw)?;
                            for ver in &versions {
                                if ver.xmin == txn_id {
                                    continue;
                                }
                                if let Some(ts) = self.resolve_commit_ts(ver.xmin) {
                                    if ts > active.snapshot.read_ts
                                        || active.snapshot.active_txns.contains(&ver.xmin)
                                    {
                                        return Err(ToonDbError::TransactionConflict(format!(
                                            "테이블 '{tbl_lower}' 쓰기-쓰기 직렬화 충돌 (txn={txn_id}, conflicting_xmin={})",
                                            ver.xmin
                                        )));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        let prev_commit_ts = self.last_commit_ts;
        let prev_catalog_root = self.catalog_root;
        self.pager.begin_commit_undo()?;
        self.last_commit_ts += 1;
        let commit_ts = self.last_commit_ts;
        match self.apply_commit_and_wal(txn_id, active) {
            Ok(changed_schemas) => {
                self.pager.finish_commit_undo();
                self.schemas.extend(changed_schemas);
                self.commit_timestamps.insert(txn_id, commit_ts);
                self.gc_commit_timestamps();
                Ok(commit_ts)
            }
            Err(err) => {
                self.wal.discard_pending();
                self.last_commit_ts = prev_commit_ts;
                self.catalog_root = prev_catalog_root;
                let rollback_res = self.pager.rollback_commit_undo();
                self.gc_commit_timestamps();
                if let Err(rb_err) = rollback_res {
                    return Err(ToonDbError::Io(format!("{err}; commit_undo 롤백 실패: {rb_err}")));
                }
                Err(err)
            }
        }
    }

    fn apply_commit_and_wal(
        &mut self,
        txn_id: TxnId,
        active: ActiveTxn,
    ) -> Result<BTreeMap<String, TableSchema>, ToonDbError> {
        let mut changed_schemas: BTreeMap<String, TableSchema> = BTreeMap::new();
        let mut persist_schemas: BTreeSet<String> = BTreeSet::new();
        let active_clock_ms = active.begin_ts_ms;
        let has_concurrent_readers = !self.active_txns.is_empty();

        for (tbl_lower, mut schema) in active.staged_schemas {
            if schema.root_page == 0 {
                schema.root_page = PagedBTree::create_empty(&mut self.pager)?;
            }
            changed_schemas.insert(tbl_lower.clone(), schema);
            persist_schemas.insert(tbl_lower);
        }

        type TableStagedRow = (Vec<u8>, Option<Vec<DbValue>>);
        struct PreparedCommitRow {
            pk_bytes: Vec<u8>,
            old_row: Option<Vec<DbValue>>,
            new_row: Option<Vec<DbValue>>,
            versions: Vec<MvccVersionEntry>,
        }

        let mut rows_by_table: BTreeMap<String, Vec<TableStagedRow>> = BTreeMap::new();
        for ((tbl_lower, pk_bytes), row_opt) in active.staged_rows {
            rows_by_table
                .entry(tbl_lower)
                .or_default()
                .push((pk_bytes, row_opt));
        }

        for (tbl_lower, tbl_rows) in rows_by_table {
            let fast_no_index = !changed_schemas.contains_key(&tbl_lower)
                && self
                    .schemas
                    .get(&tbl_lower)
                    .is_some_and(|s| s.root_page != 0 && s.indexes.is_empty());
            if fast_no_index {
                let orig_root = self.schemas[&tbl_lower].root_page;
                let mut cur_root = orig_root;
                for (pk_bytes, row_opt) in tbl_rows {
                    let key = make_row_key(&pk_bytes);
                    let mut versions =
                        if let Some(raw) = PagedBTree::get(&mut self.pager, cur_root, &key)? {
                            decode_mvcc_versions(&raw)?
                        } else {
                            Vec::new()
                        };
                    let encoded = append_mvcc_version_bytes(
                        &mut versions,
                        txn_id,
                        row_opt,
                        has_concurrent_readers,
                    )?;
                    cur_root = PagedBTree::put(&mut self.pager, cur_root, key, &encoded)?;
                }
                if cur_root != orig_root {
                    let mut updated = self.schemas[&tbl_lower].clone();
                    updated.root_page = cur_root;
                    changed_schemas.insert(tbl_lower.clone(), updated);
                    persist_schemas.insert(tbl_lower);
                }
                continue;
            }

            let was_staged = changed_schemas.contains_key(&tbl_lower);
            let mut schema = match changed_schemas.remove(&tbl_lower) {
                Some(s) => s,
                None => self
                    .schemas
                    .get(&tbl_lower)
                    .cloned()
                    .ok_or_else(|| ToonDbError::UnknownTable(tbl_lower.clone()))?,
            };
            if schema.root_page == 0 {
                schema.root_page = PagedBTree::create_empty(&mut self.pager)?;
            }
            let mut prepared: Vec<PreparedCommitRow> = Vec::with_capacity(tbl_rows.len());
            for (pk_bytes, row_opt) in tbl_rows {
                let key = make_row_key(&pk_bytes);
                let versions =
                    if let Some(raw) = PagedBTree::get(&mut self.pager, schema.root_page, &key)? {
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
            verify_commit_unique_indexes(&mut self.pager, &schema, &changes)?;

            for PreparedCommitRow {
                pk_bytes,
                new_row: row_opt,
                mut versions,
                ..
            } in prepared
            {
                let encoded = append_mvcc_version_bytes(
                    &mut versions,
                    txn_id,
                    row_opt,
                    has_concurrent_readers,
                )?;
                let key = make_row_key(&pk_bytes);
                schema.root_page =
                    PagedBTree::put(&mut self.pager, schema.root_page, key, &encoded)?;
            }
            apply_table_index_changes(
                &mut self.pager,
                &mut schema,
                &changes,
                txn_id,
                has_concurrent_readers,
            )?;
            backfill_pending_indexes(&mut self.pager, &mut schema)?;
            if was_staged || self.schemas.get(&tbl_lower) != Some(&schema) {
                changed_schemas.insert(tbl_lower.clone(), schema);
                persist_schemas.insert(tbl_lower);
            }
        }

        for tbl_lower in persist_schemas {
            if let Some(schema) = changed_schemas.get_mut(&tbl_lower) {
                backfill_pending_indexes(&mut self.pager, schema)?;
                let mut key = b"schema/".to_vec();
                key.extend_from_slice(tbl_lower.as_bytes());
                let val = schema.encode()?;
                self.catalog_root = PagedBTree::put(&mut self.pager, self.catalog_root, key, &val)?;
            }
        }

        let _ = self.pager.persist_freelist_trunks_if_dirty()?;
        let mut hdr = self.pager.header();
        hdr.catalog_root_page = self.catalog_root;
        hdr.next_txn_id = self.next_txn_id;
        hdr.last_commit_ts = self.last_commit_ts;
        hdr.last_clock_ms = hdr
            .last_clock_ms
            .max(active_clock_ms)
            .max(self.clock.last_issued_ms());
        self.pager.set_header(hdr)?;

        self.pager.for_each_txn_dirty_page(|pid, data| {
            self.wal.append_frame(txn_id, pid, data)?;
            Ok(())
        })?;
        self.wal.append_commit(txn_id)?;
        self.wal.group_commit_sync()?;
        self.pager.clear_txn_dirty_pages();

        Ok(changed_schemas)
    }

    pub fn checkpoint(&mut self) -> Result<(u64, usize), ToonDbError> {
        self.checkpoint_seq += 1;
        let mut hdr = self.pager.header();
        if hdr.timeline_id == [0u8; 16] {
            hdr.timeline_id = generate_timeline_id();
        }
        hdr.checkpoint_seq = self.checkpoint_seq;
        hdr.checkpoint_lsn = self.wal.current_lsn();
        self.pager.set_header(hdr)?;
        let flushed = self.pager.flush_all()?;
        self.wal.truncate_checkpoint(self.checkpoint_seq)?;
        Ok((self.checkpoint_seq, flushed))
    }
}

pub use crate::mvcc_timeline::generate_timeline_id;
