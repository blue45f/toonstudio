#![forbid(unsafe_code)]
//! SQL `SELECT`(JOIN · WHERE · GROUP BY · 집계 · ORDER BY · LIMIT), `UPDATE`, `DELETE` 실행기.

use crate::catalog_codec::TableSchema;
use crate::index_planner::explain_statement_detail;
use crate::record_codec::{compare_values, encode_composite_key, DbValue};
use crate::sql_ast::{
    DeleteStmt, JoinKind, SelectItem, SelectStmt, SqlExpr, SqlStatement, UpdateStmt,
};
use crate::sql_eval::{coerce_value_for_column, eval_expr, is_db_truthy, EvalScope};
use crate::sql_executor::{
    check_unique_excluding, emit_rag_hook_for_row, validate_row_constraints, SqlExecutor,
};
use crate::sql_pk_lookup::{
    has_non_pk_unique, load_base_rows_for_select, load_rows_for_pk_or_scan,
    recompute_pk_if_modified,
};
use crate::storage_traits::{
    ExecuteOutput, HybridIndexSink, PageDevice, SqlDialectEngine, ToonDbError, TxnId,
    WalJournalStore,
};
use std::cmp::Ordering;
use std::collections::BTreeMap;

type ScopedRow = Vec<(Option<String>, String, DbValue)>;
type OrderKeyEntry = (Vec<(DbValue, bool)>, ScopedRow);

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
        let (base_schema, mut joined_rows) = if let Some(from) = &sel.from {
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
            let rows: Vec<ScopedRow> = base_rows
                .into_iter()
                .map(|(_, row)| {
                    schema
                        .columns
                        .iter()
                        .zip(row)
                        .map(|(c, v)| (Some(alias.clone()), c.name.clone(), v))
                        .collect()
                })
                .collect();
            (schema, rows)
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
            (empty_schema, vec![Vec::new()])
        };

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
            let mut next_rows = Vec::new();
            for l_row in &joined_rows {
                let mut matched_any = false;
                for (_, r_vals) in &r_rows {
                    let mut combined = l_row.clone();
                    for (col, val) in r_schema.columns.iter().zip(r_vals.iter()) {
                        combined.push((Some(r_alias.clone()), col.name.clone(), val.clone()));
                    }
                    let scope = EvalScope {
                        columns: &combined,
                        excluded: None,
                        txn_ts_ms,
                    };
                    if is_db_truthy(&eval_expr(&join.on_expr, &scope, params)?) {
                        matched_any = true;
                        next_rows.push(combined);
                    }
                }
                if !matched_any && join.kind == JoinKind::Left {
                    let mut combined = l_row.clone();
                    for col in &r_schema.columns {
                        combined.push((Some(r_alias.clone()), col.name.clone(), DbValue::Null));
                    }
                    next_rows.push(combined);
                }
            }
            joined_rows = next_rows;
        }

        if let Some(where_expr) = &sel.where_clause {
            let mut filtered = Vec::new();
            for row in joined_rows {
                let scope = EvalScope {
                    columns: &row,
                    excluded: None,
                    txn_ts_ms,
                };
                if is_db_truthy(&eval_expr(where_expr, &scope, params)?) {
                    filtered.push(row);
                }
            }
            joined_rows = filtered;
        }

        let has_agg = sel.items.iter().any(item_has_aggregate) || !sel.group_by.is_empty();
        if has_agg {
            return eval_grouped_select(&sel, &joined_rows, params, txn_ts_ms);
        }

        if !sel.order_by.is_empty() {
            let mut keyed: Vec<OrderKeyEntry> = Vec::with_capacity(joined_rows.len());
            for row in joined_rows {
                let scope = EvalScope {
                    columns: &row,
                    excluded: None,
                    txn_ts_ms,
                };
                let mut sort_vals = Vec::with_capacity(sel.order_by.len());
                for ord in &sel.order_by {
                    sort_vals.push((eval_expr(&ord.expr, &scope, params)?, ord.descending));
                }
                keyed.push((sort_vals, row));
            }
            keyed.sort_by(|(ka, _), (kb, _)| compare_order_keys(ka, kb));
            joined_rows = keyed.into_iter().map(|(_, r)| r).collect();
        }

        let offset = match &sel.offset {
            Some(e) => eval_expr(
                e,
                &EvalScope {
                    columns: &[],
                    excluded: None,
                    txn_ts_ms,
                },
                params,
            )?
            .as_i64()
            .unwrap_or(0)
            .max(0) as usize,
            None => 0,
        };
        let limit = match &sel.limit {
            Some(e) => Some(
                eval_expr(
                    e,
                    &EvalScope {
                        columns: &[],
                        excluded: None,
                        txn_ts_ms,
                    },
                    params,
                )?
                .as_i64()
                .unwrap_or(0)
                .max(0) as usize,
            ),
            None => None,
        };

        let iter_rows = joined_rows.into_iter().skip(offset);
        let limited: Vec<_> = match limit {
            Some(l) => iter_rows.take(l).collect(),
            None => iter_rows.collect(),
        };

        project_select_rows(
            &sel.items,
            &limited,
            &base_schema,
            sel.distinct,
            params,
            txn_ts_ms,
        )
    }
}
impl<D: PageDevice, W: WalJournalStore> SqlExecutor<D, W> {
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
        let check_unique = has_non_pk_unique(&schema);
        let mut existing = if check_unique {
            self.storage.scan_table_rows(Some(txn_id), &schema.name)?
        } else {
            load_rows_for_pk_or_scan(
                &mut self.storage,
                txn_id,
                &schema,
                upd.where_clause.as_ref(),
                params,
                txn_ts_ms,
            )?
        };
        let mut affected = 0u64;
        let mut returning_rows = Vec::new();

        for idx in 0..existing.len() {
            let (pk_bytes, row) = existing[idx].clone();
            let named: Vec<(Option<String>, String, DbValue)> = schema
                .columns
                .iter()
                .zip(row.iter())
                .map(|(c, v)| (Some(schema.name.clone()), c.name.clone(), v.clone()))
                .collect();
            let scope = EvalScope {
                columns: &named,
                excluded: None,
                txn_ts_ms,
            };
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
            if check_unique {
                check_unique_excluding(&schema, &existing, idx, &next_row)?;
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
        let existing = load_rows_for_pk_or_scan(
            &mut self.storage,
            txn_id,
            &schema,
            del.where_clause.as_ref(),
            params,
            txn_ts_ms,
        )?;
        let mut to_delete = Vec::new();
        let mut returning_rows = Vec::new();

        for (pk_bytes, row) in existing {
            let named: Vec<(Option<String>, String, DbValue)> = schema
                .columns
                .iter()
                .zip(row.iter())
                .map(|(c, v)| (Some(schema.name.clone()), c.name.clone(), v.clone()))
                .collect();
            let scope = EvalScope {
                columns: &named,
                excluded: None,
                txn_ts_ms,
            };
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
fn item_has_aggregate(item: &SelectItem) -> bool {
    match item {
        SelectItem::Expr { expr, .. } => expr_has_aggregate(expr),
        _ => false,
    }
}

fn expr_has_aggregate(expr: &SqlExpr) -> bool {
    match expr {
        SqlExpr::Function { name, args, .. } => {
            matches!(
                name.to_ascii_uppercase().as_str(),
                "COUNT" | "SUM" | "AVG" | "MIN" | "MAX"
            ) || args.iter().any(expr_has_aggregate)
        }
        SqlExpr::Unary { expr, .. } | SqlExpr::IsNull { expr, .. } | SqlExpr::Cast { expr, .. } => {
            expr_has_aggregate(expr)
        }
        SqlExpr::Binary { left, right, .. } => {
            expr_has_aggregate(left) || expr_has_aggregate(right)
        }
        _ => false,
    }
}

fn eval_grouped_select(
    sel: &SelectStmt,
    rows: &[ScopedRow],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<ExecuteOutput, ToonDbError> {
    let mut groups: BTreeMap<Vec<u8>, Vec<&ScopedRow>> = BTreeMap::new();
    if sel.group_by.is_empty() {
        groups.insert(Vec::new(), rows.iter().collect());
    } else {
        for row in rows {
            let scope = EvalScope {
                columns: row,
                excluded: None,
                txn_ts_ms,
            };
            let mut key_vals = Vec::with_capacity(sel.group_by.len());
            for g in &sel.group_by {
                key_vals.push(eval_expr(g, &scope, params)?);
            }
            let key_bytes = encode_composite_key(&key_vals)?;
            groups.entry(key_bytes).or_default().push(row);
        }
    }
    let mut columns = Vec::new();
    for (idx, item) in sel.items.iter().enumerate() {
        match item {
            SelectItem::Expr { expr, alias } => {
                columns.push(
                    alias
                        .clone()
                        .unwrap_or_else(|| expr_default_name(expr, idx)),
                );
            }
            SelectItem::Wildcard | SelectItem::QualifiedWildcard(_) => {
                columns.push(format!("col_{idx}"));
            }
        }
    }
    let mut out_rows = Vec::with_capacity(groups.len());
    for (_, grp_rows) in groups {
        let mut out_row = Vec::with_capacity(sel.items.len());
        for item in &sel.items {
            match item {
                SelectItem::Expr { expr, .. } => {
                    out_row.push(eval_aggregate_expr(expr, &grp_rows, params, txn_ts_ms)?);
                }
                SelectItem::Wildcard | SelectItem::QualifiedWildcard(_) => {
                    out_row.push(DbValue::Null);
                }
            }
        }
        out_rows.push(out_row);
    }
    Ok(ExecuteOutput::rows(columns, out_rows))
}

fn eval_aggregate_expr(
    expr: &SqlExpr,
    grp_rows: &[&Vec<(Option<String>, String, DbValue)>],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<DbValue, ToonDbError> {
    if let SqlExpr::Function { name, args, star } = expr {
        let upper = name.to_ascii_uppercase();
        if matches!(upper.as_str(), "COUNT" | "SUM" | "AVG" | "MIN" | "MAX") {
            return eval_single_aggregate(&upper, args, *star, grp_rows, params, txn_ts_ms);
        }
    }
    if let Some(first_row) = grp_rows.first() {
        let scope = EvalScope {
            columns: first_row,
            excluded: None,
            txn_ts_ms,
        };
        eval_expr(expr, &scope, params)
    } else {
        Ok(DbValue::Null)
    }
}

fn eval_single_aggregate(
    func: &str,
    args: &[SqlExpr],
    star: bool,
    grp_rows: &[&Vec<(Option<String>, String, DbValue)>],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<DbValue, ToonDbError> {
    if func == "COUNT" && star {
        return Ok(DbValue::Int64(grp_rows.len() as i64));
    }
    let arg = args
        .first()
        .ok_or_else(|| ToonDbError::SqlSyntax(format!("{func} 함수에는 인자가 필요합니다")))?;
    let mut vals = Vec::new();
    for row in grp_rows {
        let scope = EvalScope {
            columns: row,
            excluded: None,
            txn_ts_ms,
        };
        let v = eval_expr(arg, &scope, params)?;
        if !v.is_null() {
            vals.push(v);
        }
    }
    match func {
        "COUNT" => Ok(DbValue::Int64(vals.len() as i64)),
        "SUM" => {
            if vals.is_empty() {
                return Ok(DbValue::Null);
            }
            let all_int = vals.iter().all(|v| matches!(v, DbValue::Int64(_)));
            if all_int {
                let sum = vals
                    .iter()
                    .filter_map(DbValue::as_i64)
                    .try_fold(0i64, |acc, v| {
                        acc.checked_add(v).ok_or_else(|| {
                            ToonDbError::ConstraintViolation("SUM 정수 합산 오버플로".into())
                        })
                    })?;
                Ok(DbValue::Int64(sum))
            } else {
                let sum: f64 = vals.iter().filter_map(DbValue::as_f64).sum();
                Ok(DbValue::Float64(sum))
            }
        }
        "AVG" => {
            if vals.is_empty() {
                return Ok(DbValue::Null);
            }
            let sum: f64 = vals.iter().filter_map(DbValue::as_f64).sum();
            Ok(DbValue::Float64(sum / (vals.len() as f64)))
        }
        "MIN" => Ok(vals
            .into_iter()
            .min_by(compare_values)
            .unwrap_or(DbValue::Null)),
        "MAX" => Ok(vals
            .into_iter()
            .max_by(compare_values)
            .unwrap_or(DbValue::Null)),
        _ => Ok(DbValue::Null),
    }
}
fn project_select_rows(
    items: &[SelectItem],
    rows: &[Vec<(Option<String>, String, DbValue)>],
    base_schema: &TableSchema,
    distinct: bool,
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<ExecuteOutput, ToonDbError> {
    let mut columns = Vec::new();
    let sample = rows.first();
    for (idx, item) in items.iter().enumerate() {
        match item {
            SelectItem::Wildcard => {
                if let Some(first) = sample {
                    columns.extend(first.iter().map(|(_, c, _)| c.clone()));
                } else {
                    columns.extend(base_schema.columns.iter().map(|c| c.name.clone()));
                }
            }
            SelectItem::QualifiedWildcard(tbl) => {
                if let Some(first) = sample {
                    for (t, c, _) in first {
                        if t.as_deref().is_some_and(|x| x.eq_ignore_ascii_case(tbl)) {
                            columns.push(c.clone());
                        }
                    }
                }
            }
            SelectItem::Expr { expr, alias } => {
                columns.push(
                    alias
                        .clone()
                        .unwrap_or_else(|| expr_default_name(expr, idx)),
                );
            }
        }
    }
    let mut projected = Vec::with_capacity(rows.len());
    for row in rows {
        let scope = EvalScope {
            columns: row,
            excluded: None,
            txn_ts_ms,
        };
        let mut out_row = Vec::with_capacity(columns.len());
        for item in items {
            match item {
                SelectItem::Wildcard => out_row.extend(row.iter().map(|(_, _, v)| v.clone())),
                SelectItem::QualifiedWildcard(tbl) => {
                    for (t, _, v) in row {
                        if t.as_deref().is_some_and(|x| x.eq_ignore_ascii_case(tbl)) {
                            out_row.push(v.clone());
                        }
                    }
                }
                SelectItem::Expr { expr, .. } => {
                    out_row.push(eval_expr(expr, &scope, params)?);
                }
            }
        }
        if !distinct || !projected.contains(&out_row) {
            projected.push(out_row);
        }
    }
    Ok(ExecuteOutput::rows(columns, projected))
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

fn expr_default_name(expr: &SqlExpr, idx: usize) -> String {
    match expr {
        SqlExpr::Column { name, .. } => name.clone(),
        SqlExpr::Function { name, .. } => name.to_ascii_lowercase(),
        _ => format!("col_{idx}"),
    }
}

pub(crate) fn returning_column_names(schema: &TableSchema, items: &[SelectItem]) -> Vec<String> {
    let mut cols = Vec::new();
    for item in items {
        match item {
            SelectItem::Wildcard | SelectItem::QualifiedWildcard(_) => {
                cols.extend(schema.columns.iter().map(|c| c.name.clone()));
            }
            SelectItem::Expr { expr, alias } => {
                if let Some(a) = alias {
                    cols.push(a.clone());
                } else if let SqlExpr::Column { name, .. } = expr {
                    cols.push(name.clone());
                } else {
                    cols.push("expr".into());
                }
            }
        }
    }
    cols
}
pub(crate) fn project_returning_row(
    schema: &TableSchema,
    row: &[DbValue],
    items: &[SelectItem],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<Vec<DbValue>, ToonDbError> {
    let named: Vec<(Option<String>, String, DbValue)> = schema
        .columns
        .iter()
        .zip(row.iter())
        .map(|(c, v)| (Some(schema.name.clone()), c.name.clone(), v.clone()))
        .collect();
    let scope = EvalScope {
        columns: &named,
        excluded: None,
        txn_ts_ms,
    };
    let mut out = Vec::new();
    for item in items {
        match item {
            SelectItem::Wildcard | SelectItem::QualifiedWildcard(_) => {
                out.extend(row.iter().cloned());
            }
            SelectItem::Expr { expr, .. } => {
                out.push(eval_expr(expr, &scope, params)?);
            }
        }
    }
    Ok(out)
}
