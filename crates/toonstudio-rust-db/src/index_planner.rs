#![forbid(unsafe_code)]
//! 보조 인덱스 선택 플래너, 범위 바운드 컴파일 및 `EXPLAIN` 출력 생성.

use crate::catalog_codec::TableSchema;
use crate::key_codec::{
    encode_db_value_key, encode_index_prefix, non_null_asc_start, non_null_desc_end,
    prefix_upper_bound,
};
use crate::mvcc_version::MvccSnapshot;
use crate::record_codec::{compare_values, ColumnType, DbValue};
use crate::secondary_index::is_index_visible_to_snapshot;
use crate::sql_ast::{BinaryOp, DeleteStmt, SelectStmt, SqlExpr, SqlStatement, UpdateStmt};
use crate::sql_eval::{eval_expr, EvalScope};
use crate::storage_traits::{ToonDbError, TxnId};
use std::cmp::Ordering;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BoundOp {
    Lt,
    Le,
    Gt,
    Ge,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RangeConstraint {
    pub col_name: String,
    pub low: Option<(BoundOp, DbValue)>,
    pub high: Option<(BoundOp, DbValue)>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct IndexScanPlan {
    pub index_idx: usize,
    pub index_name: String,
    pub unique: bool,
    pub eq_cols: Vec<(String, DbValue)>,
    pub range: Option<RangeConstraint>,
    pub desc_flags: Vec<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScanBounds {
    Empty,
    Range {
        start: Vec<u8>,
        end_excl: Option<Vec<u8>>,
    },
}

pub fn plan_where_index(
    schema: &TableSchema,
    alias: &str,
    where_clause: Option<&SqlExpr>,
    params: &[DbValue],
    txn_ts_ms: u64,
    snapshot: &MvccSnapshot,
    resolve_ts: &dyn Fn(TxnId) -> Option<u64>,
) -> Result<Option<IndexScanPlan>, ToonDbError> {
    if schema.indexes.is_empty() {
        return Ok(None);
    }
    let Some(where_expr) = where_clause else {
        return Ok(None);
    };
    let preds = collect_column_predicates(schema, alias, where_expr, params, txn_ts_ms)?;
    if preds.is_empty() {
        return Ok(None);
    }
    let mut best: Option<(usize, IndexScanPlan)> = None;
    for (idx_pos, idx) in schema.indexes.iter().enumerate() {
        if !is_index_visible_to_snapshot(idx, snapshot, resolve_ts) {
            continue;
        }
        let mut eq_cols = Vec::new();
        for col in &idx.columns {
            if let Some(val) = preds.eq.get(&col.to_ascii_lowercase()) {
                eq_cols.push((col.clone(), val.clone()));
            } else {
                break;
            }
        }
        let range = if eq_cols.len() < idx.columns.len() {
            let next_col = &idx.columns[eq_cols.len()];
            let lower = next_col.to_ascii_lowercase();
            let lo = preds.low.get(&lower).cloned();
            let hi = preds.high.get(&lower).cloned();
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
            continue;
        }
        let full_unique =
            usize::from(idx.unique && eq_cols.len() == idx.columns.len() && range.is_none());
        let score = full_unique * 1_000
            + eq_cols.len() * 10
            + usize::from(range.is_some()) * 4
            + usize::from(idx.unique);
        let candidate = IndexScanPlan {
            index_idx: idx_pos,
            index_name: idx.name.clone(),
            unique: idx.unique,
            eq_cols,
            range,
            desc_flags: idx.descending.clone(),
        };
        let replace = match &best {
            None => true,
            Some((best_score, best_plan)) => {
                score > *best_score
                    || (score == *best_score && candidate.index_name < best_plan.index_name)
            }
        };
        if replace {
            best = Some((score, candidate));
        }
    }
    Ok(best.map(|(_, plan)| plan))
}

pub fn plan_select_index(
    schema: &TableSchema,
    alias: &str,
    sel: &SelectStmt,
    params: &[DbValue],
    txn_ts_ms: u64,
    snapshot: &MvccSnapshot,
    resolve_ts: &dyn Fn(TxnId) -> Option<u64>,
) -> Result<Option<IndexScanPlan>, ToonDbError> {
    if !sel.joins.is_empty() {
        return Ok(None);
    }
    plan_where_index(
        schema,
        alias,
        sel.where_clause.as_ref(),
        params,
        txn_ts_ms,
        snapshot,
        resolve_ts,
    )
}

#[derive(Default)]
pub(crate) struct ExtractedPredicates {
    pub(crate) eq: BTreeMap<String, DbValue>,
    pub(crate) low: BTreeMap<String, (BoundOp, DbValue)>,
    pub(crate) high: BTreeMap<String, (BoundOp, DbValue)>,
}

impl ExtractedPredicates {
    pub(crate) fn is_empty(&self) -> bool {
        self.eq.is_empty() && self.low.is_empty() && self.high.is_empty()
    }
}

pub(crate) fn collect_column_predicates(
    schema: &TableSchema,
    alias: &str,
    expr: &SqlExpr,
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<ExtractedPredicates, ToonDbError> {
    let mut out = ExtractedPredicates::default();
    let mut stack = vec![expr];
    let const_scope = EvalScope::empty(txn_ts_ms);
    while let Some(node) = stack.pop() {
        match node {
            SqlExpr::Binary {
                left,
                op: BinaryOp::And,
                right,
            } => {
                stack.push(right);
                stack.push(left);
            }
            SqlExpr::Binary { left, op, right }
                if matches!(
                    op,
                    BinaryOp::Eq | BinaryOp::Lt | BinaryOp::Le | BinaryOp::Gt | BinaryOp::Ge
                ) =>
            {
                if let Some((col_idx, col_lower)) = resolve_target_col(schema, alias, left) {
                    if is_column_free(right) {
                        let raw = eval_expr(right, &const_scope, params)?;
                        record_pred(
                            &mut out,
                            &col_lower,
                            &schema.columns[col_idx].col_type,
                            *op,
                            raw,
                        );
                    }
                } else if let Some((col_idx, col_lower)) = resolve_target_col(schema, alias, right)
                {
                    if is_column_free(left) {
                        let raw = eval_expr(left, &const_scope, params)?;
                        let flipped = flip_cmp_op(*op);
                        record_pred(
                            &mut out,
                            &col_lower,
                            &schema.columns[col_idx].col_type,
                            flipped,
                            raw,
                        );
                    }
                }
            }
            SqlExpr::Between {
                expr: target,
                low,
                high,
                negated: false,
            } => {
                if let Some((col_idx, col_lower)) = resolve_target_col(schema, alias, target) {
                    let col_type = &schema.columns[col_idx].col_type;
                    if is_column_free(low) {
                        let lo = eval_expr(low, &const_scope, params)?;
                        record_pred(&mut out, &col_lower, col_type, BinaryOp::Ge, lo);
                    }
                    if is_column_free(high) {
                        let hi = eval_expr(high, &const_scope, params)?;
                        record_pred(&mut out, &col_lower, col_type, BinaryOp::Le, hi);
                    }
                }
            }
            _ => {}
        }
    }
    Ok(out)
}

fn resolve_target_col(
    schema: &TableSchema,
    alias: &str,
    expr: &SqlExpr,
) -> Option<(usize, String)> {
    let SqlExpr::Column { table, name } = expr else {
        return None;
    };
    if let Some(tbl) = table {
        if !tbl.eq_ignore_ascii_case(&schema.name) && !tbl.eq_ignore_ascii_case(alias) {
            return None;
        }
    }
    let idx = schema.col_index(name)?;
    Some((idx, name.to_ascii_lowercase()))
}

fn is_column_free(expr: &SqlExpr) -> bool {
    match expr {
        SqlExpr::Literal(_) | SqlExpr::Param(_) => true,
        SqlExpr::Column { .. } => false,
        SqlExpr::Unary { expr, .. } => is_column_free(expr),
        SqlExpr::Binary { left, right, .. } => is_column_free(left) && is_column_free(right),
        SqlExpr::IsNull { expr, .. } => is_column_free(expr),
        SqlExpr::InList { expr, list, .. } => {
            is_column_free(expr) && list.iter().all(is_column_free)
        }
        SqlExpr::Between {
            expr, low, high, ..
        } => is_column_free(expr) && is_column_free(low) && is_column_free(high),
        SqlExpr::Like { expr, pattern, .. } => is_column_free(expr) && is_column_free(pattern),
        SqlExpr::Function { args, .. } => args.iter().all(is_column_free),
        SqlExpr::Cast { expr, .. } => is_column_free(expr),
    }
}

fn flip_cmp_op(op: BinaryOp) -> BinaryOp {
    match op {
        BinaryOp::Lt => BinaryOp::Gt,
        BinaryOp::Le => BinaryOp::Ge,
        BinaryOp::Gt => BinaryOp::Lt,
        BinaryOp::Ge => BinaryOp::Le,
        other => other,
    }
}

fn normalize_bound_val(val: DbValue, col_type: &ColumnType) -> Option<DbValue> {
    if val.is_null() {
        return None;
    }
    match col_type {
        ColumnType::Integer => match val {
            DbValue::Int64(v) => Some(DbValue::Int64(v)),
            DbValue::Float64(f) if f.is_finite() && (f as i64) as f64 == f => {
                Some(DbValue::Int64(f as i64))
            }
            _ => None,
        },
        ColumnType::Real => match val {
            DbValue::Float64(f) => Some(DbValue::Float64(f)),
            DbValue::Int64(v) => Some(DbValue::Float64(v as f64)),
            _ => None,
        },
        ColumnType::Text | ColumnType::Jsonb => match val {
            DbValue::Text(s) => Some(DbValue::Text(s)),
            _ => None,
        },
        ColumnType::Decimal(_) => None,
        ColumnType::Blob => match val {
            DbValue::Blob(b) => Some(DbValue::Blob(b)),
            _ => None,
        },
        ColumnType::F32Vec(_) => None,
    }
}

fn record_pred(
    out: &mut ExtractedPredicates,
    col_lower: &str,
    col_type: &ColumnType,
    op: BinaryOp,
    raw_val: DbValue,
) {
    let Some(val) = normalize_bound_val(raw_val, col_type) else {
        return;
    };
    match op {
        BinaryOp::Eq => {
            out.eq.entry(col_lower.to_string()).or_insert(val);
        }
        BinaryOp::Gt => tighten_low(&mut out.low, col_lower, BoundOp::Gt, val),
        BinaryOp::Ge => tighten_low(&mut out.low, col_lower, BoundOp::Ge, val),
        BinaryOp::Lt => tighten_high(&mut out.high, col_lower, BoundOp::Lt, val),
        BinaryOp::Le => tighten_high(&mut out.high, col_lower, BoundOp::Le, val),
        _ => {}
    }
}

fn tighten_low(
    map: &mut BTreeMap<String, (BoundOp, DbValue)>,
    col_lower: &str,
    op: BoundOp,
    val: DbValue,
) {
    match map.get(col_lower) {
        None => {
            map.insert(col_lower.to_string(), (op, val));
        }
        Some((cur_op, cur_val)) => {
            let ord = compare_values(&val, cur_val);
            if ord == Ordering::Greater
                || (ord == Ordering::Equal && op == BoundOp::Gt && *cur_op == BoundOp::Ge)
            {
                map.insert(col_lower.to_string(), (op, val));
            }
        }
    }
}

fn tighten_high(
    map: &mut BTreeMap<String, (BoundOp, DbValue)>,
    col_lower: &str,
    op: BoundOp,
    val: DbValue,
) {
    match map.get(col_lower) {
        None => {
            map.insert(col_lower.to_string(), (op, val));
        }
        Some((cur_op, cur_val)) => {
            let ord = compare_values(&val, cur_val);
            if ord == Ordering::Less
                || (ord == Ordering::Equal && op == BoundOp::Lt && *cur_op == BoundOp::Le)
            {
                map.insert(col_lower.to_string(), (op, val));
            }
        }
    }
}

pub fn compute_scan_bounds(plan: &IndexScanPlan) -> Result<ScanBounds, ToonDbError> {
    let eq_vals: Vec<DbValue> = plan.eq_cols.iter().map(|(_, v)| v.clone()).collect();
    let eq_len = eq_vals.len();
    let eq_prefix = encode_index_prefix(&eq_vals, &plan.desc_flags[..eq_len])?;
    let Some(range) = &plan.range else {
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
    let desc = plan.desc_flags.get(eq_len).copied().unwrap_or(false);
    if let (Some((lo_op, lo_v)), Some((hi_op, hi_v))) = (&range.low, &range.high) {
        let ord = compare_values(lo_v, hi_v);
        if ord == Ordering::Greater
            || (ord == Ordering::Equal && (*lo_op == BoundOp::Gt || *hi_op == BoundOp::Lt))
        {
            return Ok(ScanBounds::Empty);
        }
    }
    let encode_col = |v: &DbValue| -> Result<Vec<u8>, ToonDbError> {
        let mut buf = eq_prefix.clone();
        encode_db_value_key(v, desc, &mut buf)?;
        Ok(buf)
    };
    let (start, end_excl) = if !desc {
        let start = match &range.low {
            Some((BoundOp::Ge, v)) => encode_col(v)?,
            Some((BoundOp::Gt, v)) => {
                let k = encode_col(v)?;
                let Some(up) = prefix_upper_bound(&k) else {
                    return Ok(ScanBounds::Empty);
                };
                up
            }
            Some((BoundOp::Lt | BoundOp::Le, _)) => return Ok(ScanBounds::Empty),
            None => non_null_asc_start(&eq_prefix),
        };
        let end_excl = match &range.high {
            Some((BoundOp::Lt, v)) => Some(encode_col(v)?),
            Some((BoundOp::Le, v)) => prefix_upper_bound(&encode_col(v)?),
            Some((BoundOp::Gt | BoundOp::Ge, _)) => return Ok(ScanBounds::Empty),
            None => prefix_upper_bound(&eq_prefix),
        };
        (start, end_excl)
    } else {
        let start = match &range.high {
            Some((BoundOp::Le, v)) => encode_col(v)?,
            Some((BoundOp::Lt, v)) => {
                let k = encode_col(v)?;
                let Some(up) = prefix_upper_bound(&k) else {
                    return Ok(ScanBounds::Empty);
                };
                up
            }
            Some((BoundOp::Gt | BoundOp::Ge, _)) => return Ok(ScanBounds::Empty),
            None => eq_prefix.clone(),
        };
        let end_excl = match &range.low {
            Some((BoundOp::Gt, v)) => Some(encode_col(v)?),
            Some((BoundOp::Ge, v)) => prefix_upper_bound(&encode_col(v)?),
            Some((BoundOp::Lt | BoundOp::Le, _)) => return Ok(ScanBounds::Empty),
            None => Some(non_null_desc_end(&eq_prefix)),
        };
        (start, end_excl)
    };
    if let Some(ref end) = end_excl {
        if &start >= end {
            return Ok(ScanBounds::Empty);
        }
    }
    Ok(ScanBounds::Range { start, end_excl })
}

pub fn format_explain_detail(table_name: &str, plan: Option<&IndexScanPlan>) -> String {
    let Some(plan) = plan else {
        return format!("SCAN TABLE {table_name}");
    };
    let mut parts = Vec::new();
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
    let kind = if plan.unique && plan.range.is_none() && plan.eq_cols.len() == plan.desc_flags.len()
    {
        "UNIQUE INDEX"
    } else {
        "INDEX"
    };
    format!(
        "SEARCH TABLE {table_name} USING {kind} {} ({})",
        plan.index_name,
        parts.join(" AND ")
    )
}

pub fn explain_statement_detail<F>(
    stmt: &SqlStatement,
    params: &[DbValue],
    txn_ts_ms: u64,
    snapshot: &MvccSnapshot,
    resolve_ts: &dyn Fn(TxnId) -> Option<u64>,
    get_schema: F,
) -> Result<Vec<(i64, i64, String)>, ToonDbError>
where
    F: Fn(&str) -> Option<TableSchema>,
{
    match stmt {
        SqlStatement::Select(sel) => {
            let Some(from) = &sel.from else {
                return Ok(vec![(0, 0, "SCAN CONSTANT ROW".to_string())]);
            };
            let schema = get_schema(&from.name)
                .ok_or_else(|| ToonDbError::UnknownTable(from.name.clone()))?;
            let alias = from.alias.as_deref().unwrap_or(&schema.name);
            let sec_plan =
                plan_select_index(&schema, alias, sel, params, txn_ts_ms, snapshot, resolve_ts)?;
            let detail = if sel.joins.is_empty() {
                let pk_plan = crate::sql_pk_lookup::plan_pk_scan(
                    &schema,
                    alias,
                    sel.where_clause.as_ref(),
                    params,
                    txn_ts_ms,
                )?;
                if let Some(ref pk) = pk_plan {
                    if pk.is_exact_point {
                        crate::sql_pk_lookup::format_pk_explain_detail(&schema.name, pk)
                    } else if sec_plan.is_some() {
                        format_explain_detail(&schema.name, sec_plan.as_ref())
                    } else {
                        crate::sql_pk_lookup::format_pk_explain_detail(&schema.name, pk)
                    }
                } else {
                    format_explain_detail(&schema.name, sec_plan.as_ref())
                }
            } else {
                format_explain_detail(&schema.name, sec_plan.as_ref())
            };
            let mut details = vec![(0, 0, detail)];
            for (idx, j) in sel.joins.iter().enumerate() {
                let j_schema = get_schema(&j.table.name)
                    .ok_or_else(|| ToonDbError::UnknownTable(j.table.name.clone()))?;
                details.push(((idx + 1) as i64, 0, format!("SCAN TABLE {}", j_schema.name)));
            }
            Ok(details)
        }
        SqlStatement::Update(UpdateStmt {
            table,
            where_clause,
            ..
        })
        | SqlStatement::Delete(DeleteStmt {
            table,
            where_clause,
            ..
        }) => {
            if let Some(schema) = get_schema(table) {
                let pk_plan = crate::sql_pk_lookup::plan_pk_scan(
                    &schema,
                    &schema.name,
                    where_clause.as_ref(),
                    params,
                    txn_ts_ms,
                )?;
                let sec_plan = plan_where_index(
                    &schema,
                    &schema.name,
                    where_clause.as_ref(),
                    params,
                    txn_ts_ms,
                    snapshot,
                    resolve_ts,
                )?;
                let detail = if let Some(ref pk) = pk_plan {
                    if pk.is_exact_point {
                        crate::sql_pk_lookup::format_pk_explain_detail(&schema.name, pk)
                    } else if sec_plan.is_some() {
                        format_explain_detail(&schema.name, sec_plan.as_ref())
                    } else {
                        crate::sql_pk_lookup::format_pk_explain_detail(&schema.name, pk)
                    }
                } else {
                    format_explain_detail(&schema.name, sec_plan.as_ref())
                };
                return Ok(vec![(0, 0, detail)]);
            }
            Ok(vec![(0, 0, format!("SCAN TABLE {table}"))])
        }
        _ => Ok(vec![(0, 0, "EXECUTE DDL/CONTROL".to_string())]),
    }
}
