#![forbid(unsafe_code)]
//! SQL `SELECT`(JOIN · WHERE · GROUP BY · 집계 · ORDER BY · LIMIT), `UPDATE`, `DELETE` 실행기.

use crate::catalog_codec::TableSchema;
use crate::index_planner::explain_statement_detail;
use crate::record_codec::{compare_values, DbValue};
use crate::sql_ast::{DeleteStmt, SelectStmt, SqlStatement, UpdateStmt};
use crate::sql_eval::{coerce_value_for_column, eval_expr, is_db_truthy, ColMeta, EvalScope};
use crate::sql_executor::{emit_rag_hook_for_row, validate_row_constraints, SqlExecutor};
use crate::sql_join_group::{
    apply_join_step, eval_grouped_select, item_has_aggregate, project_returning_row,
    project_select_rows, returning_column_names, select_output_columns,
};
use crate::sql_pk_lookup::{
    check_inline_unique_excluding, check_unique_secondary_indexes_batch, load_base_rows_for_select,
    load_rows_for_pk_or_index_or_scan, recompute_pk_if_modified, touched_unique_secondary_indexes,
    touches_non_pk_unique_set,
};
use crate::storage_traits::{
    ExecuteOutput, HybridIndexSink, PageDevice, SqlDialectEngine, ToonDbError, TxnId,
    WalJournalStore,
};
use std::cmp::Ordering;
use std::collections::BTreeSet;

type OrderKeyEntry = (Vec<(DbValue, bool)>, usize, Vec<DbValue>);

impl<D: PageDevice, W: WalJournalStore> SqlDialectEngine for SqlExecutor<D, W> {
    fn execute_sql(&mut self, sql: &str, params: &[DbValue]) -> Result<ExecuteOutput, ToonDbError> {
        self.execute_with_sink(sql, params, None)
    }

    fn execute_batch(&mut self, sql_script: &str) -> Result<Vec<ExecuteOutput>, ToonDbError> {
        self.execute_batch_with_sink(sql_script, None)
    }
}

impl<D: PageDevice, W: WalJournalStore> SqlExecutor<D, W> {
    pub(crate) fn exec_explain(
        &self,
        txn_id: Option<TxnId>,
        stmt: SqlStatement,
        params: &[DbValue],
    ) -> Result<ExecuteOutput, ToonDbError> {
        let txn_ts_ms = self.storage.txn_begin_ts_ms(txn_id);
        let snapshot = self.storage.snapshot_for_txn(txn_id)?;
        let plan_rows = explain_statement_detail(
            &stmt,
            params,
            txn_ts_ms,
            &snapshot,
            &|id| self.storage.commit_ts_for(id),
            |tbl| self.storage.get_table(txn_id, tbl).cloned(),
        )?;
        let rows = plan_rows
            .into_iter()
            .map(|(id, parent, detail)| {
                vec![
                    DbValue::Int64(id),
                    DbValue::Int64(parent),
                    DbValue::Text(detail),
                ]
            })
            .collect();
        Ok(ExecuteOutput::rows(
            vec!["id".into(), "parent".into(), "detail".into()],
            rows,
        ))
    }

    pub(crate) fn exec_select(
        &mut self,
        txn_id: Option<TxnId>,
        sel: SelectStmt,
        params: &[DbValue],
    ) -> Result<ExecuteOutput, ToonDbError> {
        let txn_ts_ms = self.storage.txn_begin_ts_ms(txn_id);
        let snapshot = self.storage.snapshot_for_txn(txn_id)?;
        let (base_schema, base_alias, mut joined_rows) = if let Some(from) = &sel.from {
            let schema = self
                .storage
                .get_table(txn_id, &from.name)
                .cloned()
                .ok_or_else(|| ToonDbError::UnknownTable(from.name.clone()))?;
            let alias = from.alias.clone().unwrap_or_else(|| schema.name.clone());
            let base_rows = load_base_rows_for_select(
                &mut self.storage,
                txn_id,
                &schema,
                &alias,
                &sel,
                params,
                txn_ts_ms,
                &snapshot,
            )?;
            let rows: Vec<Vec<DbValue>> = base_rows.into_iter().map(|(_, row)| row).collect();
            (schema, alias, rows)
        } else {
            let empty_schema = TableSchema {
                name: String::new(),
                columns: Vec::new(),
                primary_key: Vec::new(),
                unique_sets: Vec::new(),
                table_checks: Vec::new(),
                foreign_keys: Vec::new(),
                indexes: Vec::new(),
                root_page: 0,
                next_rowid: 1,
            };
            (empty_schema, String::new(), vec![Vec::new()])
        };

        let mut join_sources = Vec::with_capacity(sel.joins.len());
        for join in &sel.joins {
            let r_schema = self
                .storage
                .get_table(txn_id, &join.table.name)
                .cloned()
                .ok_or_else(|| ToonDbError::UnknownTable(join.table.name.clone()))?;
            let r_alias = join
                .table
                .alias
                .clone()
                .unwrap_or_else(|| r_schema.name.clone());
            let r_rows = self.storage.scan_table_rows(txn_id, &r_schema.name)?;
            join_sources.push((r_alias, r_schema, r_rows));
        }

        let mut meta: Vec<ColMeta<'_>> = base_schema
            .columns
            .iter()
            .map(|c| ColMeta {
                table: Some(base_alias.as_str()),
                name: c.name.as_str(),
            })
            .collect();

        for (join, (r_alias, r_schema, r_rows)) in sel.joins.iter().zip(join_sources.iter()) {
            let l_len = meta.len();
            let mut r_meta = Vec::with_capacity(r_schema.columns.len());
            for col in &r_schema.columns {
                r_meta.push(ColMeta {
                    table: Some(r_alias.as_str()),
                    name: col.name.as_str(),
                });
            }
            meta.extend_from_slice(&r_meta);
            joined_rows = apply_join_step(
                join.kind,
                &join.on_expr,
                &meta[..l_len],
                &r_meta,
                &meta,
                joined_rows,
                r_rows,
                params,
                txn_ts_ms,
            )?;
        }

        if let Some(where_expr) = &sel.where_clause {
            let mut filtered = Vec::with_capacity(joined_rows.len());
            for row in joined_rows {
                let scope = EvalScope::new(&meta, &row, txn_ts_ms);
                if is_db_truthy(&eval_expr(where_expr, &scope, params)?) {
                    filtered.push(row);
                }
            }
            joined_rows = filtered;
        }

        let has_agg = sel.items.iter().any(item_has_aggregate) || !sel.group_by.is_empty();
        if has_agg {
            return eval_grouped_select(&sel, &meta, &joined_rows, params, txn_ts_ms);
        }

        // OFFSET / LIMIT을 정렬 전에 먼저 평가해 LIMIT 0 및 Top-K 부분 선택을 즉시 적용한다.
        let empty_scope = EvalScope::empty(txn_ts_ms);
        let offset = match &sel.offset {
            Some(e) => eval_expr(e, &empty_scope, params)?
                .as_i64()
                .unwrap_or(0)
                .max(0) as usize,
            None => 0,
        };
        let limit = match &sel.limit {
            Some(e) => Some(
                eval_expr(e, &empty_scope, params)?
                    .as_i64()
                    .unwrap_or(0)
                    .max(0) as usize,
            ),
            None => None,
        };
        if limit == Some(0) || offset >= joined_rows.len() {
            let columns = select_output_columns(&sel.items, &meta, &base_schema);
            return Ok(ExecuteOutput::rows(columns, Vec::new()));
        }

        if !sel.order_by.is_empty() {
            let mut keyed: Vec<OrderKeyEntry> = Vec::with_capacity(joined_rows.len());
            for (row_ord, row) in joined_rows.into_iter().enumerate() {
                let scope = EvalScope::new(&meta, &row, txn_ts_ms);
                let mut sort_vals = Vec::with_capacity(sel.order_by.len());
                for ord in &sel.order_by {
                    sort_vals.push((eval_expr(&ord.expr, &scope, params)?, ord.descending));
                }
                keyed.push((sort_vals, row_ord, row));
            }
            let cmp_entry = |a: &OrderKeyEntry, b: &OrderKeyEntry| {
                compare_order_keys(&a.0, &b.0).then_with(|| a.1.cmp(&b.1))
            };
            if let Some(lim) = limit {
                let keep = offset.saturating_add(lim);
                if keep > 0 && keep < keyed.len() {
                    keyed.select_nth_unstable_by(keep - 1, cmp_entry);
                    keyed.truncate(keep);
                }
            }
            keyed.sort_by(cmp_entry);
            joined_rows = keyed.into_iter().map(|(_, _, r)| r).collect();
        }

        let iter_rows = joined_rows.into_iter().skip(offset);
        let limited: Vec<_> = match limit {
            Some(l) => iter_rows.take(l).collect(),
            None => iter_rows.collect(),
        };

        project_select_rows(
            &sel.items,
            &meta,
            &limited,
            &base_schema,
            sel.distinct,
            params,
            txn_ts_ms,
        )
    }

    pub(crate) fn exec_update(
        &mut self,
        txn_id: TxnId,
        upd: UpdateStmt,
        params: &[DbValue],
        sink: &mut Option<&mut dyn HybridIndexSink>,
    ) -> Result<ExecuteOutput, ToonDbError> {
        let schema = self
            .storage
            .get_table(Some(txn_id), &upd.table)
            .cloned()
            .ok_or_else(|| ToonDbError::UnknownTable(upd.table.clone()))?;
        let txn_ts_ms = self.storage.txn_begin_ts_ms(Some(txn_id));
        let snapshot = self.storage.snapshot_for_txn(Some(txn_id))?;
        // UNIQUE 보조 인덱스는 커밋 시 `verify_commit_unique_indexes`가 원자적으로 검증한다.
        // 인라인 `unique_sets` 컬럼을 실제로 변경하는 UPDATE일 때만 전체 스캔을 수행한다.
        let check_inline_unique = touches_non_pk_unique_set(&schema, &upd.assignments);
        let touched_unique_idxs = touched_unique_secondary_indexes(&schema, &upd.assignments);
        let mut existing = if check_inline_unique {
            self.storage.scan_table_rows(Some(txn_id), &schema.name)?
        } else {
            load_rows_for_pk_or_index_or_scan(
                &mut self.storage,
                txn_id,
                &schema,
                upd.where_clause.as_ref(),
                params,
                txn_ts_ms,
                &snapshot,
            )?
        };
        let meta: Vec<ColMeta<'_>> = schema
            .columns
            .iter()
            .map(|c| ColMeta {
                table: Some(schema.name.as_str()),
                name: c.name.as_str(),
            })
            .collect();
        let mut prepared_updates: Vec<(usize, Vec<DbValue>)> = Vec::new();
        if !touched_unique_idxs.is_empty() {
            let mut matched_pks = BTreeSet::new();
            let mut next_rows = Vec::new();
            for (idx, (pk_bytes, row)) in existing.iter().enumerate() {
                let scope = EvalScope::new(&meta, row, txn_ts_ms);
                if let Some(where_expr) = &upd.where_clause {
                    if !is_db_truthy(&eval_expr(where_expr, &scope, params)?) {
                        continue;
                    }
                }
                let mut next_row = row.clone();
                for (col_name, expr) in &upd.assignments {
                    let cidx = schema.col_index(col_name).ok_or_else(|| {
                        ToonDbError::UnknownColumn(format!("{}.{}", schema.name, col_name))
                    })?;
                    let val = eval_expr(expr, &scope, params)?;
                    next_row[cidx] = coerce_value_for_column(val, &schema.columns[cidx].col_type)?;
                }
                validate_row_constraints(&schema, &next_row, params, txn_ts_ms)?;
                matched_pks.insert(pk_bytes.clone());
                next_rows.push(next_row.clone());
                prepared_updates.push((idx, next_row));
            }
            check_unique_secondary_indexes_batch(
                &mut self.storage,
                txn_id,
                &schema,
                &touched_unique_idxs,
                &matched_pks,
                &next_rows,
            )?;
        }
        let mut affected = 0u64;
        let mut returning_rows = Vec::new();

        let update_targets: Vec<(usize, Option<Vec<DbValue>>)> = if !touched_unique_idxs.is_empty() {
            prepared_updates
                .into_iter()
                .map(|(idx, next_row)| (idx, Some(next_row)))
                .collect()
        } else {
            (0..existing.len()).map(|idx| (idx, None)).collect()
        };

        for (idx, precomputed_next) in update_targets {
            let next_row = if let Some(ready) = precomputed_next {
                ready
            } else {
                let scope = EvalScope::new(&meta, &existing[idx].1, txn_ts_ms);
                if let Some(where_expr) = &upd.where_clause {
                    if !is_db_truthy(&eval_expr(where_expr, &scope, params)?) {
                        continue;
                    }
                }
                let mut next_row = existing[idx].1.clone();
                for (col_name, expr) in &upd.assignments {
                    let cidx = schema.col_index(col_name).ok_or_else(|| {
                        ToonDbError::UnknownColumn(format!("{}.{}", schema.name, col_name))
                    })?;
                    let val = eval_expr(expr, &scope, params)?;
                    next_row[cidx] = coerce_value_for_column(val, &schema.columns[cidx].col_type)?;
                }
                validate_row_constraints(&schema, &next_row, params, txn_ts_ms)?;
                next_row
            };
            let (pk_bytes, row) = existing[idx].clone();
            if check_inline_unique {
                check_inline_unique_excluding(&schema, &existing, idx, &next_row)?;
            }
            crate::foreign_key_enforce::validate_row_foreign_keys(
                &mut self.storage,
                txn_id,
                &schema,
                &next_row,
            )?;
            let new_pk_bytes = recompute_pk_if_modified(&schema, &upd.assignments, &next_row)?
                .unwrap_or_else(|| pk_bytes.clone());
            let pk_changed = new_pk_bytes != pk_bytes;
            if pk_changed
                && self
                    .storage
                    .get_row(Some(txn_id), &schema.name, &new_pk_bytes)?
                    .is_some()
            {
                return Err(ToonDbError::ConstraintViolation(format!(
                    "테이블 '{}' 기본 키 충돌",
                    schema.name
                )));
            }
            if pk_changed {
                self.storage
                    .stage_row_delete(txn_id, &schema.name, pk_bytes.clone())?;
            }
            self.storage.stage_row_write(
                txn_id,
                &schema.name,
                new_pk_bytes.clone(),
                next_row.clone(),
            )?;
            crate::foreign_key_enforce::enforce_parent_update(
                &mut self.storage,
                txn_id,
                &schema,
                &new_pk_bytes,
                &row,
                &next_row,
                sink,
                txn_ts_ms,
                params,
            )?;
            emit_rag_hook_for_row(txn_id, &schema, &next_row, false, sink)?;
            existing[idx] = (new_pk_bytes, next_row.clone());
            affected += 1;
            if !upd.returning.is_empty() {
                returning_rows.push(project_returning_row(
                    &schema,
                    &next_row,
                    &upd.returning,
                    params,
                    txn_ts_ms,
                )?);
            }
        }
        if upd.returning.is_empty() {
            Ok(ExecuteOutput::mutation(affected, self.last_insert_rowid))
        } else {
            Ok(ExecuteOutput {
                columns: returning_column_names(&schema, &upd.returning),
                rows: returning_rows,
                rows_affected: affected,
                last_insert_rowid: self.last_insert_rowid,
            })
        }
    }

    pub(crate) fn exec_delete(
        &mut self,
        txn_id: TxnId,
        del: DeleteStmt,
        params: &[DbValue],
        sink: &mut Option<&mut dyn HybridIndexSink>,
    ) -> Result<ExecuteOutput, ToonDbError> {
        let schema = self
            .storage
            .get_table(Some(txn_id), &del.table)
            .cloned()
            .ok_or_else(|| ToonDbError::UnknownTable(del.table.clone()))?;
        let txn_ts_ms = self.storage.txn_begin_ts_ms(Some(txn_id));
        let snapshot = self.storage.snapshot_for_txn(Some(txn_id))?;
        let existing = load_rows_for_pk_or_index_or_scan(
            &mut self.storage,
            txn_id,
            &schema,
            del.where_clause.as_ref(),
            params,
            txn_ts_ms,
            &snapshot,
        )?;
        let meta: Vec<ColMeta<'_>> = schema
            .columns
            .iter()
            .map(|c| ColMeta {
                table: Some(schema.name.as_str()),
                name: c.name.as_str(),
            })
            .collect();
        let mut to_delete = Vec::new();
        let mut returning_rows = Vec::new();

        for (pk_bytes, row) in existing {
            let scope = EvalScope::new(&meta, &row, txn_ts_ms);
            if let Some(where_expr) = &del.where_clause {
                if !is_db_truthy(&eval_expr(where_expr, &scope, params)?) {
                    continue;
                }
            }
            if !del.returning.is_empty() {
                returning_rows.push(project_returning_row(
                    &schema,
                    &row,
                    &del.returning,
                    params,
                    txn_ts_ms,
                )?);
            }
            to_delete.push((pk_bytes, row));
        }
        let affected = to_delete.len() as u64;
        crate::foreign_key_enforce::enforce_parent_delete(
            &mut self.storage,
            txn_id,
            &schema,
            to_delete,
            sink,
            txn_ts_ms,
            params,
        )?;
        if del.returning.is_empty() {
            Ok(ExecuteOutput::mutation(affected, self.last_insert_rowid))
        } else {
            Ok(ExecuteOutput {
                columns: returning_column_names(&schema, &del.returning),
                rows: returning_rows,
                rows_affected: affected,
                last_insert_rowid: self.last_insert_rowid,
            })
        }
    }
}

fn compare_order_keys(a: &[(DbValue, bool)], b: &[(DbValue, bool)]) -> Ordering {
    for ((va, desc), (vb, _)) in a.iter().zip(b.iter()) {
        let ord = compare_values(va, vb);
        if ord != Ordering::Equal {
            return if *desc { ord.reverse() } else { ord };
        }
    }
    Ordering::Equal
}
