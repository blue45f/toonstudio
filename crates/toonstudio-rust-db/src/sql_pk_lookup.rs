#![forbid(unsafe_code)]
//! 기본 키(PK) `O(log N)` 포인트·프리픽스 범위 조회 플래너 및 PK/UNIQUE 충돌 검증 헬퍼.

use crate::catalog_codec::{TableIndexSchema, TableSchema};
use crate::index_planner::{
    collect_column_predicates, BoundOp, RangeConstraint, ScanBounds,
};
use crate::key_codec::{encode_index_prefix, prefix_upper_bound};
use crate::mvcc_txn::{MvccStorageEngine, TableScanRow};
use crate::record_codec::{compare_values, encode_composite_key, encode_sort_key, DbValue};
use crate::sql_ast::{SelectStmt, SqlExpr};
use crate::storage_traits::{PageDevice, ToonDbError, TxnId, WalJournalStore};
use std::cmp::Ordering;
use std::collections::BTreeSet;

/// 기본 키 B+Tree 직접 조회 실행 계획 (`r\0` + `encode_composite_key`).
#[derive(Debug, Clone, PartialEq)]
pub struct PkScanPlan {
    pub eq_cols: Vec<(String, DbValue)>,
    pub range: Option<RangeConstraint>,
    pub is_exact_point: bool,
}

impl PkScanPlan {
    pub fn exact_pk_bytes(&self) -> Result<Option<Vec<u8>>, ToonDbError> {
        if !self.is_exact_point {
            return Ok(None);
        }
        let vals: Vec<DbValue> = self.eq_cols.iter().map(|(_, v)| v.clone()).collect();
        Ok(Some(encode_composite_key(&vals)?))
    }

    pub fn to_scan_bounds(&self) -> Result<ScanBounds, ToonDbError> {
        let eq_vals: Vec<DbValue> = self.eq_cols.iter().map(|(_, v)| v.clone()).collect();
        let eq_prefix = encode_composite_key(&eq_vals)?;
        let Some(range) = &self.range else {
            let end_excl = if eq_prefix.is_empty() {
                None
            } else {
                prefix_upper_bound(&eq_prefix)
            };
            return Ok(ScanBounds::Range {
                start: eq_prefix,
                end_excl,
            });
        };
        if let (Some((lo_op, lo_v)), Some((hi_op, hi_v))) = (&range.low, &range.high) {
            let ord = compare_values(lo_v, hi_v);
            if ord == Ordering::Greater
                || (ord == Ordering::Equal && (*lo_op == BoundOp::Gt || *hi_op == BoundOp::Lt))
            {
                return Ok(ScanBounds::Empty);
            }
        }
        let encode_bound = |v: &DbValue| -> Result<Vec<u8>, ToonDbError> {
            let mut buf = eq_prefix.clone();
            buf.extend_from_slice(&encode_sort_key(v)?);
            Ok(buf)
        };
        let start = match &range.low {
            Some((BoundOp::Ge, v)) => encode_bound(v)?,
            Some((BoundOp::Gt, v)) => {
                let k = encode_bound(v)?;
                let Some(up) = prefix_upper_bound(&k) else {
                    return Ok(ScanBounds::Empty);
                };
                up
            }
            Some((BoundOp::Lt | BoundOp::Le, _)) => return Ok(ScanBounds::Empty),
            None => eq_prefix.clone(),
        };
        let end_excl = match &range.high {
            Some((BoundOp::Lt, v)) => Some(encode_bound(v)?),
            Some((BoundOp::Le, v)) => prefix_upper_bound(&encode_bound(v)?),
            Some((BoundOp::Gt | BoundOp::Ge, _)) => return Ok(ScanBounds::Empty),
            None => {
                if eq_prefix.is_empty() {
                    None
                } else {
                    prefix_upper_bound(&eq_prefix)
                }
            }
        };
        if let Some(ref end) = end_excl {
            if start.as_slice() >= end.as_slice() {
                return Ok(ScanBounds::Empty);
            }
        }
        Ok(ScanBounds::Range { start, end_excl })
    }
}

fn is_safe_pk_key_val(val: &DbValue) -> bool {
    match val {
        DbValue::Null | DbValue::F32Vec(_) => false,
        DbValue::Float64(f) => f.is_finite() && *f != 0.0,
        DbValue::Int64(_) | DbValue::Text(_) | DbValue::Blob(_) => true,
    }
}

/// `WHERE` 절에서 `schema.primary_key` 선두 등호/범위 조건을 추출한다.
pub fn plan_pk_scan(
    schema: &TableSchema,
    alias: &str,
    where_clause: Option<&SqlExpr>,
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<Option<PkScanPlan>, ToonDbError> {
    if schema.primary_key.is_empty() {
        return Ok(None);
    }
    let Some(where_expr) = where_clause else {
        return Ok(None);
    };
    let preds = collect_column_predicates(schema, alias, where_expr, params, txn_ts_ms)?;
    if preds.is_empty() {
        return Ok(None);
    }
    let mut eq_cols = Vec::new();
    for col in &schema.primary_key {
        let lower = col.to_ascii_lowercase();
        if let Some(val) = preds.eq.get(&lower) {
            if is_safe_pk_key_val(val) {
                eq_cols.push((col.clone(), val.clone()));
                continue;
            }
        }
        break;
    }
    let range = if eq_cols.len() < schema.primary_key.len() {
        let next_col = &schema.primary_key[eq_cols.len()];
        let lower = next_col.to_ascii_lowercase();
        let lo = preds
            .low
            .get(&lower)
            .filter(|(_, v)| is_safe_pk_key_val(v))
            .cloned();
        let hi = preds
            .high
            .get(&lower)
            .filter(|(_, v)| is_safe_pk_key_val(v))
            .cloned();
        if lo.is_some() || hi.is_some() {
            Some(RangeConstraint {
                col_name: next_col.clone(),
                low: lo,
                high: hi,
            })
        } else {
            None
        }
    } else {
        None
    };
    if eq_cols.is_empty() && range.is_none() {
        return Ok(None);
    }
    let is_exact_point = eq_cols.len() == schema.primary_key.len() && range.is_none();
    Ok(Some(PkScanPlan {
        eq_cols,
        range,
        is_exact_point,
    }))
}

pub fn format_pk_explain_detail(table_name: &str, plan: &PkScanPlan) -> String {
    let mut parts = Vec::with_capacity(plan.eq_cols.len() + 2);
    for (col, _) in &plan.eq_cols {
        parts.push(format!("{col}=?"));
    }
    if let Some(r) = &plan.range {
        if let Some((op, _)) = &r.low {
            let sym = match op {
                BoundOp::Gt => ">",
                BoundOp::Ge => ">=",
                _ => "?",
            };
            parts.push(format!("{}{sym}?", r.col_name));
        }
        if let Some((op, _)) = &r.high {
            let sym = match op {
                BoundOp::Lt => "<",
                BoundOp::Le => "<=",
                _ => "?",
            };
            parts.push(format!("{}{sym}?", r.col_name));
        }
    }
    let kind = if plan.is_exact_point {
        "PRIMARY KEY"
    } else {
        "PRIMARY KEY RANGE"
    };
    format!("SEARCH TABLE {table_name} USING {kind} ({})", parts.join(" AND "))
}

pub(crate) fn compute_pk_bytes(
    schema: &mut TableSchema,
    row: &[DbValue],
) -> Result<Vec<u8>, ToonDbError> {
    if schema.primary_key.is_empty() {
        let id = schema.next_rowid;
        schema.next_rowid += 1;
        return encode_composite_key(&[DbValue::Int64(id)]);
    }
    let mut vals = Vec::with_capacity(schema.primary_key.len());
    for pk_col in &schema.primary_key {
        let idx = schema
            .col_index(pk_col)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, pk_col)))?;
        if row[idx].is_null() {
            return Err(ToonDbError::ConstraintViolation(format!(
                "PRIMARY KEY 컬럼 '{pk_col}'은 NULL일 수 없습니다"
            )));
        }
        vals.push(row[idx].clone());
    }
    encode_composite_key(&vals)
}

/// 할당 대상에 PK 컬럼이 포함된 경우에만 새 PK 바이트를 재계산한다.
pub(crate) fn recompute_pk_if_modified(
    schema: &TableSchema,
    assignments: &[(String, SqlExpr)],
    row: &[DbValue],
) -> Result<Option<Vec<u8>>, ToonDbError> {
    if schema.primary_key.is_empty() {
        return Ok(None);
    }
    let touches_pk = assignments.iter().any(|(col, _)| {
        schema
            .primary_key
            .iter()
            .any(|pk_col| pk_col.eq_ignore_ascii_case(col))
    });
    if !touches_pk {
        return Ok(None);
    }
    let mut vals = Vec::with_capacity(schema.primary_key.len());
    for pk_col in &schema.primary_key {
        let idx = schema
            .col_index(pk_col)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, pk_col)))?;
        if row[idx].is_null() {
            return Err(ToonDbError::ConstraintViolation(format!(
                "PRIMARY KEY 컬럼 '{pk_col}'은 NULL일 수 없습니다"
            )));
        }
        vals.push(row[idx].clone());
    }
    Ok(Some(encode_composite_key(&vals)?))
}

/// 기본 키 외에 인라인 `UNIQUE` 제약(`schema.unique_sets`)이 존재하는지 검사한다.
pub fn has_non_pk_unique_set(schema: &TableSchema) -> bool {
    if schema.unique_sets.is_empty() {
        return false;
    }
    let pk_set: BTreeSet<usize> = schema
        .primary_key
        .iter()
        .filter_map(|c| schema.col_index(c))
        .collect();
    for ucols in &schema.unique_sets {
        let idxs: BTreeSet<usize> = ucols.iter().filter_map(|c| schema.col_index(c)).collect();
        if idxs.len() == ucols.len() && !idxs.is_empty() && idxs != pk_set {
            return true;
        }
    }
    false
}

/// `UPDATE` 할당이 비-PK `schema.unique_sets` 컬럼을 변경할 때만 true를 반환한다.
pub(crate) fn touches_non_pk_unique_set(
    schema: &TableSchema,
    assignments: &[(String, SqlExpr)],
) -> bool {
    if schema.unique_sets.is_empty() {
        return false;
    }
    let pk_set: BTreeSet<usize> = schema
        .primary_key
        .iter()
        .filter_map(|c| schema.col_index(c))
        .collect();
    for ucols in &schema.unique_sets {
        let idxs: BTreeSet<usize> = ucols.iter().filter_map(|c| schema.col_index(c)).collect();
        if idxs.len() != ucols.len() || idxs.is_empty() || idxs == pk_set {
            continue;
        }
        if assignments
            .iter()
            .any(|(col, _)| ucols.iter().any(|u| u.eq_ignore_ascii_case(col)))
        {
            return true;
        }
    }
    false
}

/// `UPDATE` 할당 컬럼과 겹치는 `UNIQUE` 보조 인덱스 위치 목록을 반환한다.
pub(crate) fn touched_unique_secondary_indexes(
    schema: &TableSchema,
    assignments: &[(String, SqlExpr)],
) -> Vec<usize> {
    schema
        .indexes
        .iter()
        .enumerate()
        .filter_map(|(pos, idx)| {
            if !idx.unique {
                return None;
            }
            let touched = assignments
                .iter()
                .any(|(col, _)| idx.columns.iter().any(|ic| ic.eq_ignore_ascii_case(col)));
            touched.then_some(pos)
        })
        .collect()
}

fn unique_index_values_equal(
    schema: &TableSchema,
    idx: &TableIndexSchema,
    target_vals: &[DbValue],
    other_row: &[DbValue],
) -> Result<bool, ToonDbError> {
    for (cname, target_val) in idx.columns.iter().zip(target_vals.iter()) {
        let cidx = schema
            .col_index(cname)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, cname)))?;
        if other_row[cidx].is_null() || compare_values(&other_row[cidx], target_val) != Ordering::Equal {
            return Ok(false);
        }
    }
    Ok(true)
}

/// 문장 단위로 변경 대상 `UNIQUE` 보조 인덱스를 `O(log N)` 프로빙해 스테이징 전 중복을 차단한다.
pub(crate) fn check_unique_secondary_indexes_batch<D: PageDevice, W: WalJournalStore>(
    storage: &mut MvccStorageEngine<D, W>,
    txn_id: TxnId,
    schema: &TableSchema,
    touched_index_positions: &[usize],
    matched_pks: &BTreeSet<Vec<u8>>,
    candidates: &[Vec<DbValue>],
) -> Result<(), ToonDbError> {
    for &idx_pos in touched_index_positions {
        let idx = &schema.indexes[idx_pos];
        let mut seen_prefixes: BTreeSet<Vec<u8>> = BTreeSet::new();
        for next_row in candidates {
            let vals = crate::secondary_index::extract_index_values(schema, idx, next_row)?;
            if vals.iter().any(DbValue::is_null) {
                continue;
            }
            let prefix = encode_index_prefix(&vals, &idx.descending)?;
            if !seen_prefixes.insert(prefix.clone()) {
                return Err(ToonDbError::ConstraintViolation(format!(
                    "테이블 '{}' UNIQUE 인덱스 '{}' 제약 조건 위반",
                    schema.name, idx.name
                )));
            }
            let end_excl = prefix_upper_bound(&prefix);
            let bounds = ScanBounds::Range {
                start: prefix,
                end_excl,
            };
            let hits = storage.scan_table_via_index(Some(txn_id), &schema.name, idx_pos, &bounds)?;
            for (other_pk, other_row) in hits {
                if !matched_pks.contains(&other_pk)
                    && unique_index_values_equal(schema, idx, &vals, &other_row)?
                {
                    return Err(ToonDbError::ConstraintViolation(format!(
                        "테이블 '{}' UNIQUE 인덱스 '{}' 제약 조건 위반",
                        schema.name, idx.name
                    )));
                }
            }
        }
    }
    Ok(())
}

/// 기본 키 외에 별도의 `UNIQUE` 제약/인덱스가 존재하는지 검사한다.
pub fn has_non_pk_unique(schema: &TableSchema) -> bool {
    schema.indexes.iter().any(|idx| idx.unique) || has_non_pk_unique_set(schema)
}

fn collect_inline_unique_sets(schema: &TableSchema) -> Vec<Vec<usize>> {
    let mut sets = Vec::new();
    for ucols in &schema.unique_sets {
        let idxs: Vec<usize> = ucols.iter().filter_map(|c| schema.col_index(c)).collect();
        if idxs.len() == ucols.len() && !idxs.is_empty() {
            sets.push(idxs);
        }
    }
    sets
}

pub(crate) fn collect_unique_sets(schema: &TableSchema) -> Vec<Vec<usize>> {
    let mut sets = collect_inline_unique_sets(schema);
    for idx in &schema.indexes {
        if idx.unique {
            let idxs: Vec<usize> = idx
                .columns
                .iter()
                .filter_map(|c| schema.col_index(c))
                .collect();
            if idxs.len() == idx.columns.len() && !idxs.is_empty() {
                sets.push(idxs);
            }
        }
    }
    sets
}

pub(crate) fn find_conflict_row(
    schema: &TableSchema,
    existing: &[(Vec<u8>, Vec<DbValue>)],
    pk_bytes: &[u8],
    new_row: &[DbValue],
) -> Result<Option<(usize, Vec<u8>)>, ToonDbError> {
    for (idx, (existing_pk, _)) in existing.iter().enumerate() {
        if existing_pk.as_slice() == pk_bytes {
            return Ok(Some((idx, existing_pk.clone())));
        }
    }
    let unique_sets = collect_unique_sets(schema);
    for (idx, (existing_pk, existing_row)) in existing.iter().enumerate() {
        if rows_match_any_unique(&unique_sets, existing_row, new_row) {
            return Ok(Some((idx, existing_pk.clone())));
        }
    }
    Ok(None)
}

pub(crate) fn check_unique_excluding(
    schema: &TableSchema,
    existing: &[(Vec<u8>, Vec<DbValue>)],
    skip_idx: usize,
    row: &[DbValue],
) -> Result<(), ToonDbError> {
    let unique_sets = collect_unique_sets(schema);
    check_unique_sets_against(&schema.name, &unique_sets, existing, skip_idx, row)
}

pub(crate) fn check_inline_unique_excluding(
    schema: &TableSchema,
    existing: &[(Vec<u8>, Vec<DbValue>)],
    skip_idx: usize,
    row: &[DbValue],
) -> Result<(), ToonDbError> {
    let unique_sets = collect_inline_unique_sets(schema);
    check_unique_sets_against(&schema.name, &unique_sets, existing, skip_idx, row)
}

fn check_unique_sets_against(
    table_name: &str,
    unique_sets: &[Vec<usize>],
    existing: &[(Vec<u8>, Vec<DbValue>)],
    skip_idx: usize,
    row: &[DbValue],
) -> Result<(), ToonDbError> {
    for (idx, (_, existing_row)) in existing.iter().enumerate() {
        if idx != skip_idx && rows_match_any_unique(unique_sets, existing_row, row) {
            return Err(ToonDbError::ConstraintViolation(format!(
                "테이블 '{table_name}' UNIQUE 제약 조건 위반"
            )));
        }
    }
    Ok(())
}

fn rows_match_any_unique(unique_sets: &[Vec<usize>], a: &[DbValue], b: &[DbValue]) -> bool {
    for col_idxs in unique_sets {
        let mut all_non_null = true;
        let mut all_eq = true;
        for &cidx in col_idxs {
            if a[cidx].is_null() || b[cidx].is_null() {
                all_non_null = false;
                break;
            }
            if compare_values(&a[cidx], &b[cidx]) != Ordering::Equal {
                all_eq = false;
                break;
            }
        }
        if all_non_null && all_eq {
            return true;
        }
    }
    false
}

pub(crate) fn check_unique_tuple_slice(
    schema: &TableSchema,
    cols: &[String],
    rows: &[(Vec<u8>, Vec<DbValue>)],
) -> Result<(), ToonDbError> {
    let idxs: Vec<usize> = cols.iter().filter_map(|c| schema.col_index(c)).collect();
    let mut seen = BTreeSet::new();
    for (_, row) in rows {
        let vals: Vec<DbValue> = idxs.iter().map(|&i| row[i].clone()).collect();
        if vals.iter().any(DbValue::is_null) {
            continue;
        }
        if !seen.insert(encode_composite_key(&vals)?) {
            return Err(ToonDbError::ConstraintViolation(format!(
                "테이블 '{}' UNIQUE 인덱스 기존 데이터 중복",
                schema.name
            )));
        }
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn load_rows_with_planner<D: PageDevice, W: WalJournalStore>(
    storage: &mut MvccStorageEngine<D, W>,
    txn_id: Option<TxnId>,
    schema: &TableSchema,
    alias: &str,
    where_clause: Option<&SqlExpr>,
    params: &[DbValue],
    txn_ts_ms: u64,
    snapshot: &crate::MvccSnapshot,
) -> Result<Vec<TableScanRow>, ToonDbError> {
    let pk_plan = plan_pk_scan(schema, alias, where_clause, params, txn_ts_ms)?;
    if let Some(ref pk) = pk_plan {
        if let Some(pk_bytes) = pk.exact_pk_bytes()? {
            return Ok(match storage.get_row(txn_id, &schema.name, &pk_bytes)? {
                Some(row) => vec![(pk_bytes, row)],
                None => Vec::new(),
            });
        }
    }
    if let Some(plan) = crate::index_planner::plan_where_index(
        schema,
        alias,
        where_clause,
        params,
        txn_ts_ms,
        snapshot,
        &|id| storage.commit_ts_for(id),
    )? {
        let bounds = crate::index_planner::compute_scan_bounds(&plan)?;
        return storage.scan_table_via_index(txn_id, &schema.name, plan.index_idx, &bounds);
    }
    if let Some(pk) = pk_plan {
        return match pk.to_scan_bounds()? {
            ScanBounds::Empty => Ok(Vec::new()),
            ScanBounds::Range { start, end_excl } => {
                storage.scan_table_pk_range(txn_id, &schema.name, &start, end_excl.as_deref())
            }
        };
    }
    storage.scan_table_rows(txn_id, &schema.name)
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn load_base_rows_for_select<D: PageDevice, W: WalJournalStore>(
    storage: &mut MvccStorageEngine<D, W>,
    txn_id: Option<TxnId>,
    schema: &TableSchema,
    alias: &str,
    sel: &SelectStmt,
    params: &[DbValue],
    txn_ts_ms: u64,
    snapshot: &crate::MvccSnapshot,
) -> Result<Vec<TableScanRow>, ToonDbError> {
    if !sel.joins.is_empty() {
        return storage.scan_table_rows(txn_id, &schema.name);
    }
    load_rows_with_planner(
        storage,
        txn_id,
        schema,
        alias,
        sel.where_clause.as_ref(),
        params,
        txn_ts_ms,
        snapshot,
    )
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn load_rows_for_pk_or_index_or_scan<D: PageDevice, W: WalJournalStore>(
    storage: &mut MvccStorageEngine<D, W>,
    txn_id: TxnId,
    schema: &TableSchema,
    where_clause: Option<&SqlExpr>,
    params: &[DbValue],
    txn_ts_ms: u64,
    snapshot: &crate::MvccSnapshot,
) -> Result<Vec<TableScanRow>, ToonDbError> {
    load_rows_with_planner(
        storage,
        Some(txn_id),
        schema,
        &schema.name,
        where_clause,
        params,
        txn_ts_ms,
        snapshot,
    )
}
