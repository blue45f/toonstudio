#![forbid(unsafe_code)]
//! 외래키(FK) 런타임 강제 실행기 (`NoAction`/`Restrict`/`Cascade`/`SetNull`/`SetDefault`, 작업큐 기반 순환 참조 방지).

use crate::catalog_codec::TableSchema;
use crate::fk_constraint::{tuple_equals, ForeignKeyAction, ForeignKeyConstraint};
use crate::mvcc_txn::MvccStorageEngine;
use crate::record_codec::DbValue;
use crate::sql_eval::{coerce_value_for_column, eval_expr, EvalScope};
use crate::sql_executor::{emit_rag_hook_for_row, validate_row_constraints};
use crate::storage_traits::{HybridIndexSink, PageDevice, ToonDbError, TxnId, WalJournalStore};
use std::collections::{BTreeMap, HashSet, VecDeque};

pub fn validate_row_foreign_keys<D: PageDevice, W: WalJournalStore>(
    storage: &mut MvccStorageEngine<D, W>,
    txn_id: TxnId,
    child_schema: &TableSchema,
    row: &[DbValue],
) -> Result<(), ToonDbError> {
    for fk in &child_schema.foreign_keys {
        let child_vals = extract_col_values(child_schema, &fk.columns, row)?;
        if child_vals.iter().any(DbValue::is_null) {
            continue;
        }
        let parent_schema = storage
            .get_table(Some(txn_id), &fk.ref_table)
            .cloned()
            .ok_or_else(|| {
                ToonDbError::ConstraintViolation(format!(
                    "FOREIGN KEY 참조 대상 테이블을 찾을 수 없습니다: {}",
                    fk.ref_table
                ))
            })?;
        let ref_cols = resolve_parent_ref_columns(&parent_schema, &fk.ref_columns)?;
        if fk.ref_table.eq_ignore_ascii_case(&child_schema.name) {
            let self_vals = extract_col_values(child_schema, &ref_cols, row)?;
            if tuple_equals(&child_vals, &self_vals) {
                continue;
            }
        }
        let parent_rows = storage.scan_table_rows(Some(txn_id), &parent_schema.name)?;
        let mut found = false;
        for (_, p_row) in parent_rows {
            let p_vals = extract_col_values(&parent_schema, &ref_cols, &p_row)?;
            if tuple_equals(&child_vals, &p_vals) {
                found = true;
                break;
            }
        }
        if !found {
            let label = fk.name.as_deref().unwrap_or(&fk.ref_table);
            return Err(ToonDbError::ConstraintViolation(format!(
                "FOREIGN KEY 제약 조건 위반({}.{} -> {}): 일치하는 부모 행이 없습니다",
                child_schema.name, label, fk.ref_table
            )));
        }
    }
    Ok(())
}

pub fn enforce_parent_delete<D: PageDevice, W: WalJournalStore>(
    storage: &mut MvccStorageEngine<D, W>,
    txn_id: TxnId,
    root_schema: &TableSchema,
    initial_deletes: Vec<(Vec<u8>, Vec<DbValue>)>,
    sink: &mut Option<&mut dyn HybridIndexSink>,
    txn_ts_ms: u64,
    params: &[DbValue],
) -> Result<u64, ToonDbError> {
    if initial_deletes.is_empty() {
        return Ok(0);
    }
    let root_lower = root_schema.name.to_ascii_lowercase();
    if !has_referencing_fk(storage, txn_id, &root_lower) {
        let mut deleted = 0u64;
        let mut seen_pks: HashSet<Vec<u8>> = HashSet::with_capacity(initial_deletes.len());
        for (pk, row) in initial_deletes {
            if seen_pks.insert(pk.clone()) {
                storage.stage_row_delete(txn_id, &root_schema.name, pk)?;
                emit_rag_hook_for_row(txn_id, root_schema, &row, true, sink)?;
                deleted += 1;
            }
        }
        return Ok(deleted);
    }
    let schemas = load_all_schemas(storage, txn_id);
    let mut visited: HashSet<(String, Vec<u8>)> = HashSet::new();
    let mut queue: VecDeque<(String, Vec<DbValue>)> = VecDeque::new();

    for (pk, row) in initial_deletes {
        if visited.insert((root_lower.clone(), pk.clone())) {
            storage.stage_row_delete(txn_id, &root_schema.name, pk)?;
            emit_rag_hook_for_row(txn_id, root_schema, &row, true, sink)?;
            queue.push_back((root_lower.clone(), row));
        }
    }

    let mut total_deleted = queue.len() as u64;
    while let Some((parent_lower, parent_row)) = queue.pop_front() {
        let Some(parent_schema) = schemas.get(&parent_lower) else {
            continue;
        };
        let inbound_refs = collect_referencing_fks(&schemas, &parent_lower);
        for (child_schema, fk) in inbound_refs {
            let child_lower = child_schema.name.to_ascii_lowercase();
            let ref_cols = resolve_parent_ref_columns(parent_schema, &fk.ref_columns)?;
            let parent_vals = extract_col_values(parent_schema, &ref_cols, &parent_row)?;
            if parent_vals.iter().any(DbValue::is_null) {
                continue;
            }
            let child_rows = storage.scan_table_rows(Some(txn_id), &child_schema.name)?;
            for (child_pk, child_row) in child_rows {
                if visited.contains(&(child_lower.clone(), child_pk.clone())) {
                    continue;
                }
                let child_vals = extract_col_values(child_schema, &fk.columns, &child_row)?;
                if !tuple_equals(&child_vals, &parent_vals) {
                    continue;
                }
                match fk.on_delete {
                    ForeignKeyAction::NoAction | ForeignKeyAction::Restrict => {
                        return Err(ToonDbError::ConstraintViolation(format!(
                            "FOREIGN KEY 삭제 제한({} <- {}): 참조 중인 자식 행이 있습니다",
                            parent_schema.name, child_schema.name
                        )));
                    }
                    ForeignKeyAction::Cascade => {
                        if visited.insert((child_lower.clone(), child_pk.clone())) {
                            storage.stage_row_delete(
                                txn_id,
                                &child_schema.name,
                                child_pk,
                            )?;
                            emit_rag_hook_for_row(txn_id, child_schema, &child_row, true, sink)?;
                            total_deleted += 1;
                            queue.push_back((child_lower.clone(), child_row));
                        }
                    }
                    ForeignKeyAction::SetNull => {
                        let next_row = apply_set_null(child_schema, &fk.columns, &child_row)?;
                        validate_row_constraints(child_schema, &next_row, params, txn_ts_ms)?;
                        storage.stage_row_write(
                            txn_id,
                            &child_schema.name,
                            child_pk,
                            next_row.clone(),
                        )?;
                        emit_rag_hook_for_row(txn_id, child_schema, &next_row, false, sink)?;
                    }
                    ForeignKeyAction::SetDefault => {
                        let next_row = apply_set_default(
                            child_schema,
                            &fk.columns,
                            &child_row,
                            params,
                            txn_ts_ms,
                        )?;
                        validate_row_constraints(child_schema, &next_row, params, txn_ts_ms)?;
                        validate_row_foreign_keys(storage, txn_id, child_schema, &next_row)?;
                        storage.stage_row_write(
                            txn_id,
                            &child_schema.name,
                            child_pk,
                            next_row.clone(),
                        )?;
                        emit_rag_hook_for_row(txn_id, child_schema, &next_row, false, sink)?;
                    }
                }
            }
        }
    }
    Ok(total_deleted)
}

#[allow(clippy::too_many_arguments)]
pub fn enforce_parent_update<D: PageDevice, W: WalJournalStore>(
    storage: &mut MvccStorageEngine<D, W>,
    txn_id: TxnId,
    parent_schema: &TableSchema,
    parent_pk: &[u8],
    old_row: &[DbValue],
    new_row: &[DbValue],
    sink: &mut Option<&mut dyn HybridIndexSink>,
    txn_ts_ms: u64,
    params: &[DbValue],
) -> Result<(), ToonDbError> {
    type UpdateWorkItem = (String, Vec<u8>, Vec<DbValue>, Vec<DbValue>);
    let root_lower = parent_schema.name.to_ascii_lowercase();
    if !has_referencing_fk(storage, txn_id, &root_lower) {
        return Ok(());
    }
    let schemas = load_all_schemas(storage, txn_id);
    let mut visited: HashSet<(String, Vec<u8>)> = HashSet::new();
    let mut queue: VecDeque<UpdateWorkItem> = VecDeque::new();
    visited.insert((root_lower.clone(), parent_pk.to_vec()));
    queue.push_back((
        root_lower,
        parent_pk.to_vec(),
        old_row.to_vec(),
        new_row.to_vec(),
    ));

    while let Some((p_lower, cur_p_pk, cur_old, cur_new)) = queue.pop_front() {
        let Some(p_schema) = schemas.get(&p_lower) else {
            continue;
        };
        for (c_schema, fk) in collect_referencing_fks(&schemas, &p_lower) {
            let ref_cols = resolve_parent_ref_columns(p_schema, &fk.ref_columns)?;
            let old_vals = extract_col_values(p_schema, &ref_cols, &cur_old)?;
            let new_vals = extract_col_values(p_schema, &ref_cols, &cur_new)?;
            if old_vals.iter().any(DbValue::is_null) || tuple_equals(&old_vals, &new_vals) {
                continue;
            }
            let c_lower = c_schema.name.to_ascii_lowercase();
            let child_rows = storage.scan_table_rows(Some(txn_id), &c_schema.name)?;
            for (c_pk, c_row) in child_rows {
                let is_self_row = c_lower == p_lower && c_pk == cur_p_pk;
                let c_vals = extract_col_values(c_schema, &fk.columns, &c_row)?;
                if !tuple_equals(&c_vals, &old_vals) {
                    continue;
                }
                match fk.on_update {
                    ForeignKeyAction::NoAction | ForeignKeyAction::Restrict => {
                        return Err(ToonDbError::ConstraintViolation(format!(
                            "FOREIGN KEY 갱신 제한({} <- {}): 참조 중인 자식 행이 있습니다",
                            p_schema.name, c_schema.name
                        )));
                    }
                    ForeignKeyAction::Cascade => {
                        if !is_self_row && !visited.insert((c_lower.clone(), c_pk.clone())) {
                            continue;
                        }
                        let mut updated = c_row.clone();
                        for (col_name, new_v) in fk.columns.iter().zip(new_vals.iter()) {
                            let cidx = c_schema.col_index(col_name).ok_or_else(|| {
                                ToonDbError::UnknownColumn(format!(
                                    "{}.{}",
                                    c_schema.name, col_name
                                ))
                            })?;
                            updated[cidx] = coerce_value_for_column(
                                new_v.clone(),
                                &c_schema.columns[cidx].col_type,
                            )?;
                        }
                        validate_row_constraints(c_schema, &updated, params, txn_ts_ms)?;
                        let new_c_pk = stage_fk_row_update(
                            storage, txn_id, c_schema, &c_pk, &fk.columns, &updated, sink,
                        )?;
                        if new_c_pk != c_pk {
                            visited.insert((c_lower.clone(), new_c_pk.clone()));
                        }
                        queue.push_back((c_lower.clone(), new_c_pk, c_row, updated));
                    }
                    ForeignKeyAction::SetNull => {
                        let updated = apply_set_null(c_schema, &fk.columns, &c_row)?;
                        validate_row_constraints(c_schema, &updated, params, txn_ts_ms)?;
                        let _ = stage_fk_row_update(
                            storage, txn_id, c_schema, &c_pk, &fk.columns, &updated, sink,
                        )?;
                    }
                    ForeignKeyAction::SetDefault => {
                        let updated =
                            apply_set_default(c_schema, &fk.columns, &c_row, params, txn_ts_ms)?;
                        validate_row_constraints(c_schema, &updated, params, txn_ts_ms)?;
                        validate_row_foreign_keys(storage, txn_id, c_schema, &updated)?;
                        let _ = stage_fk_row_update(
                            storage, txn_id, c_schema, &c_pk, &fk.columns, &updated, sink,
                        )?;
                    }
                }
            }
        }
    }
    Ok(())
}

fn compute_row_pk_if_touched(
    schema: &TableSchema,
    touched_cols: &[String],
    row: &[DbValue],
) -> Result<Option<Vec<u8>>, ToonDbError> {
    if schema.primary_key.is_empty() {
        return Ok(None);
    }
    let touches_pk = touched_cols.iter().any(|col| {
        schema
            .primary_key
            .iter()
            .any(|pk_col| pk_col.eq_ignore_ascii_case(col))
    });
    if !touches_pk {
        return Ok(None);
    }
    let vals = extract_col_values(schema, &schema.primary_key, row)?;
    if vals.iter().any(DbValue::is_null) {
        return Err(ToonDbError::ConstraintViolation(
            "PRIMARY KEY 컬럼은 NULL일 수 없습니다".into(),
        ));
    }
    Ok(Some(crate::record_codec::encode_composite_key(&vals)?))
}

#[allow(clippy::too_many_arguments)]
fn stage_fk_row_update<D: PageDevice, W: WalJournalStore>(
    storage: &mut MvccStorageEngine<D, W>,
    txn_id: TxnId,
    c_schema: &TableSchema,
    c_pk: &[u8],
    touched_cols: &[String],
    updated: &[DbValue],
    sink: &mut Option<&mut dyn HybridIndexSink>,
) -> Result<Vec<u8>, ToonDbError> {
    let new_c_pk = compute_row_pk_if_touched(c_schema, touched_cols, updated)?
        .unwrap_or_else(|| c_pk.to_vec());
    if new_c_pk != c_pk {
        if storage
            .get_row(Some(txn_id), &c_schema.name, &new_c_pk)?
            .is_some()
        {
            return Err(ToonDbError::ConstraintViolation(format!(
                "FOREIGN KEY 연쇄 갱신 기본 키 충돌: {}",
                c_schema.name
            )));
        }
        storage.stage_row_delete(txn_id, &c_schema.name, c_pk.to_vec())?;
    }
    storage.stage_row_write(txn_id, &c_schema.name, new_c_pk.clone(), updated.to_vec())?;
    emit_rag_hook_for_row(txn_id, c_schema, updated, false, sink)?;
    Ok(new_c_pk)
}

fn has_referencing_fk<D: PageDevice, W: WalJournalStore>(
    storage: &MvccStorageEngine<D, W>,
    txn_id: TxnId,
    parent_lower: &str,
) -> bool {
    storage.list_table_names(Some(txn_id)).iter().any(|name| {
        storage.get_table(Some(txn_id), name).is_some_and(|schema| {
            schema
                .foreign_keys
                .iter()
                .any(|fk| fk.ref_table.eq_ignore_ascii_case(parent_lower))
        })
    })
}

fn load_all_schemas<D: PageDevice, W: WalJournalStore>(
    storage: &MvccStorageEngine<D, W>,
    txn_id: TxnId,
) -> BTreeMap<String, TableSchema> {
    let mut map = BTreeMap::new();
    for name in storage.list_table_names(Some(txn_id)) {
        if let Some(schema) = storage.get_table(Some(txn_id), &name) {
            map.insert(name.to_ascii_lowercase(), schema.clone());
        }
    }
    map
}

fn collect_referencing_fks<'a>(
    schemas: &'a BTreeMap<String, TableSchema>,
    parent_lower: &str,
) -> Vec<(&'a TableSchema, &'a ForeignKeyConstraint)> {
    let mut out = Vec::new();
    for schema in schemas.values() {
        for fk in &schema.foreign_keys {
            if fk.ref_table.eq_ignore_ascii_case(parent_lower) {
                out.push((schema, fk));
            }
        }
    }
    out
}

fn resolve_parent_ref_columns(
    parent_schema: &TableSchema,
    ref_cols: &[String],
) -> Result<Vec<String>, ToonDbError> {
    if !ref_cols.is_empty() {
        return Ok(ref_cols.to_vec());
    }
    if parent_schema.primary_key.is_empty() {
        return Err(ToonDbError::ConstraintViolation(format!(
            "FOREIGN KEY 대상 테이블 '{}'에 PRIMARY KEY가 없습니다",
            parent_schema.name
        )));
    }
    Ok(parent_schema.primary_key.clone())
}

fn extract_col_values(
    schema: &TableSchema,
    cols: &[String],
    row: &[DbValue],
) -> Result<Vec<DbValue>, ToonDbError> {
    let mut out = Vec::with_capacity(cols.len());
    for c in cols {
        let idx = schema
            .col_index(c)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, c)))?;
        out.push(row.get(idx).cloned().unwrap_or(DbValue::Null));
    }
    Ok(out)
}

fn apply_set_null(
    schema: &TableSchema,
    cols: &[String],
    row: &[DbValue],
) -> Result<Vec<DbValue>, ToonDbError> {
    let mut next = row.to_vec();
    for c in cols {
        let idx = schema
            .col_index(c)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, c)))?;
        if schema.columns[idx].not_null {
            return Err(ToonDbError::ConstraintViolation(format!(
                "ON DELETE/UPDATE SET NULL 위반: {}.{} 은 NOT NULL입니다",
                schema.name, c
            )));
        }
        next[idx] = DbValue::Null;
    }
    Ok(next)
}

fn apply_set_default(
    schema: &TableSchema,
    cols: &[String],
    row: &[DbValue],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<Vec<DbValue>, ToonDbError> {
    let mut next = row.to_vec();
    let scope = EvalScope::empty(txn_ts_ms);
    for c in cols {
        let idx = schema
            .col_index(c)
            .ok_or_else(|| ToonDbError::UnknownColumn(format!("{}.{}", schema.name, c)))?;
        let val = match &schema.columns[idx].default_expr {
            Some(expr) => eval_expr(expr, &scope, params)?,
            None => DbValue::Null,
        };
        next[idx] = coerce_value_for_column(val, &schema.columns[idx].col_type)?;
    }
    Ok(next)
}
