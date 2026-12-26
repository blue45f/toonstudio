#![forbid(unsafe_code)]
//! SQL JOIN(`O(N + M)` Hash Equi-Join), GROUP BY/집계, 무할당 투영(`O(N)` DISTINCT), RETURNING 헬퍼.

use crate::catalog_codec::TableSchema;
use crate::mvcc_txn::TableScanRow;
use crate::record_codec::{compare_values, encode_composite_key, DbValue};
use crate::sql_ast::{BinaryOp, JoinKind, SelectItem, SelectStmt, SqlExpr};
use crate::sql_eval::{eval_expr, is_db_truthy, ColMeta, EvalScope};
use crate::storage_traits::{ExecuteOutput, ToonDbError};
use std::cmp::Ordering;
use std::collections::hash_map::RandomState;
use std::collections::{BTreeMap, HashMap};
use std::hash::{BuildHasher, Hash, Hasher};

/// `compare_values`와 동치 관계를 맞추는 무할당 해시 키 래퍼.
#[derive(Clone, Copy)]
pub(crate) struct HashDbValue<'a>(pub(crate) &'a DbValue);

impl PartialEq for HashDbValue<'_> {
    fn eq(&self, other: &Self) -> bool {
        compare_values(self.0, other.0) == Ordering::Equal
    }
}

impl Eq for HashDbValue<'_> {}

impl Hash for HashDbValue<'_> {
    fn hash<H: Hasher>(&self, state: &mut H) {
        match self.0 {
            DbValue::Null => 0u8.hash(state),
            DbValue::Int64(x) => {
                1u8.hash(state);
                (*x as f64).to_bits().hash(state);
            }
            DbValue::Float64(y) => {
                1u8.hash(state);
                y.to_bits().hash(state);
            }
            DbValue::Text(s) => {
                2u8.hash(state);
                s.hash(state);
            }
            DbValue::Blob(b) => {
                3u8.hash(state);
                b.hash(state);
            }
            DbValue::F32Vec(v) => {
                4u8.hash(state);
                v.len().hash(state);
                for &f in v {
                    f.to_bits().hash(state);
                }
            }
        }
    }
}

fn hash_row(state_builder: &RandomState, row: &[DbValue]) -> u64 {
    let mut hasher = state_builder.build_hasher();
    row.len().hash(&mut hasher);
    for v in row {
        HashDbValue(v).hash(&mut hasher);
    }
    hasher.finish()
}

fn rows_equal(a: &[DbValue], b: &[DbValue]) -> bool {
    a.len() == b.len()
        && a.iter()
            .zip(b.iter())
            .all(|(va, vb)| compare_values(va, vb) == Ordering::Equal)
}

fn resolve_unique_col_idx(
    meta: &[ColMeta<'_>],
    table: Option<&str>,
    name: &str,
) -> Option<usize> {
    if let Some(tbl) = table {
        meta.iter().position(|m| {
            m.table.is_some_and(|x| x.eq_ignore_ascii_case(tbl))
                && m.name.eq_ignore_ascii_case(name)
        })
    } else {
        meta.iter().position(|m| m.name.eq_ignore_ascii_case(name))
    }
}

fn try_extract_equi_join_cols(
    on_expr: &SqlExpr,
    l_meta: &[ColMeta<'_>],
    r_meta: &[ColMeta<'_>],
) -> Option<(usize, usize)> {
    let SqlExpr::Binary {
        left,
        op: BinaryOp::Eq,
        right,
    } = on_expr
    else {
        return None;
    };
    let (
        SqlExpr::Column {
            table: lt,
            name: ln,
        },
        SqlExpr::Column {
            table: rt,
            name: rn,
        },
    ) = (left.as_ref(), right.as_ref())
    else {
        return None;
    };
    let l_in_l = resolve_unique_col_idx(l_meta, lt.as_deref(), ln);
    let l_in_r = resolve_unique_col_idx(r_meta, lt.as_deref(), ln);
    let r_in_l = resolve_unique_col_idx(l_meta, rt.as_deref(), rn);
    let r_in_r = resolve_unique_col_idx(r_meta, rt.as_deref(), rn);
    match (l_in_l, l_in_r, r_in_l, r_in_r) {
        (Some(li), None, None, Some(ri)) => Some((li, ri)),
        (None, Some(ri), Some(li), None) => Some((li, ri)),
        _ => None,
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn apply_join_step(
    kind: JoinKind,
    on_expr: &SqlExpr,
    l_meta: &[ColMeta<'_>],
    r_meta: &[ColMeta<'_>],
    combined_meta: &[ColMeta<'_>],
    joined_rows: Vec<Vec<DbValue>>,
    r_rows: &[TableScanRow],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<Vec<Vec<DbValue>>, ToonDbError> {
    let r_width = r_meta.len();
    if matches!(kind, JoinKind::Inner | JoinKind::Left) {
        if let Some((l_col_idx, r_col_idx)) = try_extract_equi_join_cols(on_expr, l_meta, r_meta) {
            let mut right_buckets: HashMap<HashDbValue<'_>, Vec<usize>> =
                HashMap::with_capacity(r_rows.len());
            for (r_idx, (_, r_vals)) in r_rows.iter().enumerate() {
                let key_val = &r_vals[r_col_idx];
                // SQL 3치 논리: NULL은 어떠한 등호 조인에서도 매칭되지 않는다.
                if key_val.is_null() {
                    continue;
                }
                right_buckets
                    .entry(HashDbValue(key_val))
                    .or_default()
                    .push(r_idx);
            }
            let mut next_rows = Vec::with_capacity(joined_rows.len());
            for l_row in &joined_rows {
                let probe = &l_row[l_col_idx];
                if !probe.is_null() {
                    if let Some(matches) = right_buckets.get(&HashDbValue(probe)) {
                        for &r_idx in matches {
                            let mut combined = Vec::with_capacity(l_row.len() + r_width);
                            combined.extend_from_slice(l_row);
                            combined.extend_from_slice(&r_rows[r_idx].1);
                            next_rows.push(combined);
                        }
                        continue;
                    }
                }
                if kind == JoinKind::Left {
                    let mut combined = Vec::with_capacity(l_row.len() + r_width);
                    combined.extend_from_slice(l_row);
                    combined.resize(l_row.len() + r_width, DbValue::Null);
                    next_rows.push(combined);
                }
            }
            return Ok(next_rows);
        }
    }

    let mut next_rows = Vec::new();
    let mut scratch = Vec::with_capacity(combined_meta.len());
    for l_row in &joined_rows {
        let mut matched_any = false;
        for (_, r_vals) in r_rows {
            scratch.clear();
            scratch.extend_from_slice(l_row);
            scratch.extend_from_slice(r_vals);
            let scope = EvalScope::new(combined_meta, &scratch, txn_ts_ms);
            if is_db_truthy(&eval_expr(on_expr, &scope, params)?) {
                matched_any = true;
                next_rows.push(scratch.clone());
            }
        }
        if !matched_any && kind == JoinKind::Left {
            let mut combined = Vec::with_capacity(l_row.len() + r_width);
            combined.extend_from_slice(l_row);
            combined.resize(l_row.len() + r_width, DbValue::Null);
            next_rows.push(combined);
        }
    }
    Ok(next_rows)
}

pub(crate) fn item_has_aggregate(item: &SelectItem) -> bool {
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

pub(crate) fn eval_grouped_select(
    sel: &SelectStmt,
    meta: &[ColMeta<'_>],
    rows: &[Vec<DbValue>],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<ExecuteOutput, ToonDbError> {
    let mut groups: BTreeMap<Vec<u8>, Vec<&[DbValue]>> = BTreeMap::new();
    if sel.group_by.is_empty() {
        groups.insert(Vec::new(), rows.iter().map(Vec::as_slice).collect());
    } else {
        for row in rows {
            let scope = EvalScope::new(meta, row, txn_ts_ms);
            let mut key_vals = Vec::with_capacity(sel.group_by.len());
            for g in &sel.group_by {
                key_vals.push(eval_expr(g, &scope, params)?);
            }
            let key_bytes = encode_composite_key(&key_vals)?;
            groups.entry(key_bytes).or_default().push(row.as_slice());
        }
    }
    let mut columns = Vec::with_capacity(sel.items.len());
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
                    out_row.push(eval_aggregate_expr(
                        expr, meta, &grp_rows, params, txn_ts_ms,
                    )?);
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
    meta: &[ColMeta<'_>],
    grp_rows: &[&[DbValue]],
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<DbValue, ToonDbError> {
    if let SqlExpr::Function { name, args, star } = expr {
        let upper = name.to_ascii_uppercase();
        if matches!(upper.as_str(), "COUNT" | "SUM" | "AVG" | "MIN" | "MAX") {
            return eval_single_aggregate(&upper, args, *star, meta, grp_rows, params, txn_ts_ms);
        }
    }
    if let Some(first_row) = grp_rows.first() {
        let scope = EvalScope::new(meta, first_row, txn_ts_ms);
        eval_expr(expr, &scope, params)
    } else {
        Ok(DbValue::Null)
    }
}

fn eval_single_aggregate(
    func: &str,
    args: &[SqlExpr],
    star: bool,
    meta: &[ColMeta<'_>],
    grp_rows: &[&[DbValue]],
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
        let scope = EvalScope::new(meta, row, txn_ts_ms);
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

pub(crate) fn select_output_columns(
    items: &[SelectItem],
    meta: &[ColMeta<'_>],
    base_schema: &TableSchema,
) -> Vec<String> {
    let mut columns = Vec::new();
    for (idx, item) in items.iter().enumerate() {
        match item {
            SelectItem::Wildcard => {
                if !meta.is_empty() {
                    columns.extend(meta.iter().map(|m| m.name.to_string()));
                } else {
                    columns.extend(base_schema.columns.iter().map(|c| c.name.clone()));
                }
            }
            SelectItem::QualifiedWildcard(tbl) => {
                for m in meta {
                    if m.table.is_some_and(|x| x.eq_ignore_ascii_case(tbl)) {
                        columns.push(m.name.to_string());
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
    columns
}

pub(crate) fn project_select_rows(
    items: &[SelectItem],
    meta: &[ColMeta<'_>],
    rows: &[Vec<DbValue>],
    base_schema: &TableSchema,
    distinct: bool,
    params: &[DbValue],
    txn_ts_ms: u64,
) -> Result<ExecuteOutput, ToonDbError> {
    let columns = select_output_columns(items, meta, base_schema);
    let mut projected: Vec<Vec<DbValue>> = Vec::with_capacity(rows.len());
    let hasher_builder = distinct.then(RandomState::new);
    let mut seen_buckets: HashMap<u64, Vec<usize>> = if distinct {
        HashMap::with_capacity(rows.len())
    } else {
        HashMap::new()
    };
    for row in rows {
        let scope = EvalScope::new(meta, row, txn_ts_ms);
        let mut out_row = Vec::with_capacity(columns.len());
        for item in items {
            match item {
                SelectItem::Wildcard => out_row.extend(row.iter().cloned()),
                SelectItem::QualifiedWildcard(tbl) => {
                    for (m, v) in meta.iter().zip(row.iter()) {
                        if m.table.is_some_and(|x| x.eq_ignore_ascii_case(tbl)) {
                            out_row.push(v.clone());
                        }
                    }
                }
                SelectItem::Expr { expr, .. } => {
                    out_row.push(eval_expr(expr, &scope, params)?);
                }
            }
        }
        if let Some(ref builder) = hasher_builder {
            let h = hash_row(builder, &out_row);
            let bucket = seen_buckets.entry(h).or_default();
            if bucket.iter().any(|&idx| rows_equal(&projected[idx], &out_row)) {
                continue;
            }
            bucket.push(projected.len());
        }
        projected.push(out_row);
    }
    Ok(ExecuteOutput::rows(columns, projected))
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
    let meta: Vec<ColMeta<'_>> = schema
        .columns
        .iter()
        .map(|c| ColMeta {
            table: Some(schema.name.as_str()),
            name: c.name.as_str(),
        })
        .collect();
    let scope = EvalScope::new(&meta, row, txn_ts_ms);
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
