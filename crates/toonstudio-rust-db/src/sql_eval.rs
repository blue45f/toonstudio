#![forbid(unsafe_code)]
//! SQL 표현식 평가기, 리터럴·파라미터 바인딩, 타입 강제, 스칼라 함수(`json_extract`, `vector_distance_cos`).

use crate::record_codec::{
    compare_values, json_extract_path, json_is_valid, json_typeof, parse_vector_text,
    vector_distance_cos, ColumnType, DbValue,
};
use crate::sql_ast::{BinaryOp, LiteralValue, SqlExpr, UnaryOp};
use crate::storage_traits::ToonDbError;
use crate::txn_clock::{format_strftime, format_utc_iso8601_ms, parse_utc_iso8601_ms};
use std::cmp::Ordering;

/// 쿼리당 1회 생성해 모든 행이 공유하는 무할당 컬럼 메타데이터.
#[derive(Debug, Clone, Copy)]
pub struct ColMeta<'a> {
    pub table: Option<&'a str>,
    pub name: &'a str,
}

pub struct EvalScope<'a> {
    pub meta: &'a [ColMeta<'a>],
    pub values: &'a [DbValue],
    pub excluded_meta: Option<&'a [ColMeta<'a>]>,
    pub excluded_values: Option<&'a [DbValue]>,
    pub txn_ts_ms: u64,
}

impl<'a> EvalScope<'a> {
    pub const fn empty(txn_ts_ms: u64) -> Self {
        Self {
            meta: &[],
            values: &[],
            excluded_meta: None,
            excluded_values: None,
            txn_ts_ms,
        }
    }

    pub const fn new(meta: &'a [ColMeta<'a>], values: &'a [DbValue], txn_ts_ms: u64) -> Self {
        Self {
            meta,
            values,
            excluded_meta: None,
            excluded_values: None,
            txn_ts_ms,
        }
    }

    pub fn resolve(&self, table: Option<&str>, name: &str) -> Option<DbValue> {
        if let Some(tbl) = table {
            if tbl.eq_ignore_ascii_case("excluded") {
                if let (Some(em), Some(ev)) = (self.excluded_meta, self.excluded_values) {
                    for (m, val) in em.iter().zip(ev.iter()) {
                        if m.name.eq_ignore_ascii_case(name) {
                            return Some(val.clone());
                        }
                    }
                }
                return None;
            }
            for (m, val) in self.meta.iter().zip(self.values.iter()) {
                if m.table.is_some_and(|x| x.eq_ignore_ascii_case(tbl))
                    && m.name.eq_ignore_ascii_case(name)
                {
                    return Some(val.clone());
                }
            }
            return None;
        }
        for (m, val) in self.meta.iter().zip(self.values.iter()) {
            if m.name.eq_ignore_ascii_case(name) {
                return Some(val.clone());
            }
        }
        None
    }
}
pub fn is_db_truthy(val: &DbValue) -> bool {
    match val {
        DbValue::Null => false,
        DbValue::Int64(v) => *v != 0,
        DbValue::Float64(v) => *v != 0.0 && !v.is_nan(),
        DbValue::Text(s) => !s.is_empty() && !s.eq_ignore_ascii_case("false") && s != "0",
        DbValue::Blob(b) => !b.is_empty(),
        DbValue::F32Vec(v) => !v.is_empty(),
    }
}

pub fn eval_expr(
    expr: &SqlExpr,
    scope: &EvalScope<'_>,
    params: &[DbValue],
) -> Result<DbValue, ToonDbError> {
    match expr {
        SqlExpr::Literal(lit) => Ok(eval_literal(lit, scope.txn_ts_ms)),
        SqlExpr::Param(idx) => params.get(idx.saturating_sub(1)).cloned().ok_or_else(|| {
            ToonDbError::SqlSyntax(format!("바인딩 파라미터 ${idx}가 누락되었습니다"))
        }),
        SqlExpr::Column { table, name } => Ok(scope
            .resolve(table.as_deref(), name)
            .unwrap_or(DbValue::Null)),
        SqlExpr::Unary { op, expr } => {
            let val = eval_expr(expr, scope, params)?;
            match op {
                UnaryOp::Not => Ok(DbValue::Int64(i64::from(!is_db_truthy(&val)))),
                UnaryOp::Neg => match val {
                    DbValue::Int64(v) => v.checked_neg().map(DbValue::Int64).ok_or_else(|| {
                        ToonDbError::ConstraintViolation(
                            "64비트 정수 부호 반전 오버플로(i64::MIN)".into(),
                        )
                    }),
                    DbValue::Float64(v) => Ok(DbValue::Float64(-v)),
                    DbValue::Null => Ok(DbValue::Null),
                    _ => Err(ToonDbError::TypeMismatch(
                        "단항 '-' 연산은 숫자에만 적용됩니다".into(),
                    )),
                },
            }
        }
        SqlExpr::Binary { left, op, right } => eval_binary_expr(left, *op, right, scope, params),
        SqlExpr::IsNull { expr, negated } => {
            let val = eval_expr(expr, scope, params)?;
            let matched = if *negated {
                !val.is_null()
            } else {
                val.is_null()
            };
            Ok(DbValue::Int64(i64::from(matched)))
        }
        SqlExpr::InList {
            expr,
            list,
            negated,
        } => {
            let lhs = eval_expr(expr, scope, params)?;
            if lhs.is_null() {
                return Ok(DbValue::Null);
            }
            let mut found = false;
            for item in list {
                let rhs = eval_expr(item, scope, params)?;
                if !rhs.is_null() && compare_values(&lhs, &rhs) == Ordering::Equal {
                    found = true;
                    break;
                }
            }
            let res = if *negated { !found } else { found };
            Ok(DbValue::Int64(i64::from(res)))
        }
        SqlExpr::Between {
            expr,
            low,
            high,
            negated,
        } => {
            let val = eval_expr(expr, scope, params)?;
            let lo = eval_expr(low, scope, params)?;
            let hi = eval_expr(high, scope, params)?;
            if val.is_null() || lo.is_null() || hi.is_null() {
                return Ok(DbValue::Null);
            }
            let inside = compare_values(&val, &lo) != Ordering::Less
                && compare_values(&val, &hi) != Ordering::Greater;
            let res = if *negated { !inside } else { inside };
            Ok(DbValue::Int64(i64::from(res)))
        }
        SqlExpr::Like {
            expr,
            pattern,
            negated,
            case_sensitive,
        } => {
            let val = eval_expr(expr, scope, params)?;
            let pat = eval_expr(pattern, scope, params)?;
            match (val, pat) {
                (DbValue::Text(text), DbValue::Text(p)) => {
                    let matched = if *case_sensitive {
                        match_glob(&p, &text)
                    } else {
                        match_like(&p, &text)
                    };
                    let res = if *negated { !matched } else { matched };
                    Ok(DbValue::Int64(i64::from(res)))
                }
                (DbValue::Null, _) | (_, DbValue::Null) => Ok(DbValue::Null),
                _ => Ok(DbValue::Int64(0)),
            }
        }
        SqlExpr::Function { name, args, star } => {
            eval_scalar_function(name, args, *star, scope, params)
        }
        SqlExpr::Cast { expr, target_type } => {
            let val = eval_expr(expr, scope, params)?;
            crate::sql_runtime_builtins::eval_type_cast(val, target_type)
        }
    }
}
fn eval_literal(lit: &LiteralValue, txn_ts_ms: u64) -> DbValue {
    match lit {
        LiteralValue::Null => DbValue::Null,
        LiteralValue::Bool(b) => DbValue::Int64(i64::from(*b)),
        LiteralValue::Int(v) => DbValue::Int64(*v),
        LiteralValue::Float(v) => DbValue::Float64(*v),
        LiteralValue::Text(s) => DbValue::Text(s.clone()),
        LiteralValue::Blob(b) => DbValue::Blob(b.clone()),
        LiteralValue::CurrentTimestamp => DbValue::Text(format_utc_iso8601_ms(txn_ts_ms)),
    }
}

fn eval_binary_expr(
    left: &SqlExpr,
    op: BinaryOp,
    right: &SqlExpr,
    scope: &EvalScope<'_>,
    params: &[DbValue],
) -> Result<DbValue, ToonDbError> {
    match op {
        BinaryOp::Or => {
            let l = eval_expr(left, scope, params)?;
            if is_db_truthy(&l) {
                return Ok(DbValue::Int64(1));
            }
            let r = eval_expr(right, scope, params)?;
            Ok(DbValue::Int64(i64::from(is_db_truthy(&r))))
        }
        BinaryOp::And => {
            let l = eval_expr(left, scope, params)?;
            if !is_db_truthy(&l) {
                return Ok(DbValue::Int64(0));
            }
            let r = eval_expr(right, scope, params)?;
            Ok(DbValue::Int64(i64::from(is_db_truthy(&r))))
        }
        BinaryOp::Concat => {
            let l = eval_expr(left, scope, params)?;
            let r = eval_expr(right, scope, params)?;
            if l.is_null() || r.is_null() {
                return Ok(DbValue::Null);
            }
            Ok(DbValue::Text(format!(
                "{}{}",
                value_to_display_string(&l),
                value_to_display_string(&r)
            )))
        }
        BinaryOp::Eq | BinaryOp::Ne | BinaryOp::Lt | BinaryOp::Le | BinaryOp::Gt | BinaryOp::Ge => {
            let l = eval_expr(left, scope, params)?;
            let r = eval_expr(right, scope, params)?;
            if l.is_null() || r.is_null() {
                return Ok(DbValue::Null);
            }
            let ord = compare_values(&l, &r);
            let matched = match op {
                BinaryOp::Eq => ord == Ordering::Equal,
                BinaryOp::Ne => ord != Ordering::Equal,
                BinaryOp::Lt => ord == Ordering::Less,
                BinaryOp::Le => ord != Ordering::Greater,
                BinaryOp::Gt => ord == Ordering::Greater,
                BinaryOp::Ge => ord != Ordering::Less,
                _ => false,
            };
            Ok(DbValue::Int64(i64::from(matched)))
        }
        BinaryOp::Add | BinaryOp::Sub | BinaryOp::Mul | BinaryOp::Div => {
            let l = eval_expr(left, scope, params)?;
            let r = eval_expr(right, scope, params)?;
            eval_arithmetic(l, op, r)
        }
    }
}
fn eval_arithmetic(l: DbValue, op: BinaryOp, r: DbValue) -> Result<DbValue, ToonDbError> {
    if l.is_null() || r.is_null() {
        return Ok(DbValue::Null);
    }
    match (&l, &r) {
        (DbValue::Int64(a), DbValue::Int64(b)) => match op {
            BinaryOp::Add => a.checked_add(*b).map(DbValue::Int64).ok_or_else(|| {
                ToonDbError::ConstraintViolation("64비트 정수 덧셈 오버플로".into())
            }),
            BinaryOp::Sub => a.checked_sub(*b).map(DbValue::Int64).ok_or_else(|| {
                ToonDbError::ConstraintViolation("64비트 정수 뺄셈 오버플로".into())
            }),
            BinaryOp::Mul => a.checked_mul(*b).map(DbValue::Int64).ok_or_else(|| {
                ToonDbError::ConstraintViolation("64비트 정수 곱셈 오버플로".into())
            }),
            BinaryOp::Div => {
                if *b == 0 {
                    Ok(DbValue::Null)
                } else {
                    a.checked_div(*b).map(DbValue::Int64).ok_or_else(|| {
                        ToonDbError::ConstraintViolation(
                            "64비트 정수 나눗셈 오버플로(i64::MIN / -1)".into(),
                        )
                    })
                }
            }
            _ => Ok(DbValue::Null),
        },
        _ => {
            let af = l.as_f64().ok_or_else(|| {
                ToonDbError::TypeMismatch("산술 연산 피연산자가 숫자가 아닙니다".into())
            })?;
            let bf = r.as_f64().ok_or_else(|| {
                ToonDbError::TypeMismatch("산술 연산 피연산자가 숫자가 아닙니다".into())
            })?;
            let res = match op {
                BinaryOp::Add => af + bf,
                BinaryOp::Sub => af - bf,
                BinaryOp::Mul => af * bf,
                BinaryOp::Div => {
                    if bf == 0.0 {
                        return Ok(DbValue::Null);
                    }
                    af / bf
                }
                _ => return Ok(DbValue::Null),
            };
            Ok(DbValue::Float64(res))
        }
    }
}

fn eval_scalar_function(
    name: &str,
    args: &[SqlExpr],
    _star: bool,
    scope: &EvalScope<'_>,
    params: &[DbValue],
) -> Result<DbValue, ToonDbError> {
    let upper = name.to_ascii_uppercase();
    let mut vals = Vec::with_capacity(args.len());
    for a in args {
        vals.push(eval_expr(a, scope, params)?);
    }
    match upper.as_str() {
        "COALESCE" => Ok(vals
            .into_iter()
            .find(|v| !v.is_null())
            .unwrap_or(DbValue::Null)),
        "LOWER" => Ok(match vals.first() {
            Some(DbValue::Text(s)) => DbValue::Text(s.to_lowercase()),
            Some(DbValue::Null) | None => DbValue::Null,
            Some(other) => DbValue::Text(value_to_display_string(other).to_lowercase()),
        }),
        "UPPER" => Ok(match vals.first() {
            Some(DbValue::Text(s)) => DbValue::Text(s.to_uppercase()),
            Some(DbValue::Null) | None => DbValue::Null,
            Some(other) => DbValue::Text(value_to_display_string(other).to_uppercase()),
        }),
        "BTRIM" | "TRIM" => Ok(match vals.first() {
            Some(DbValue::Text(s)) => DbValue::Text(s.trim().to_string()),
            Some(DbValue::Null) | None => DbValue::Null,
            Some(other) => DbValue::Text(value_to_display_string(other).trim().to_string()),
        }),
        "LENGTH" => Ok(match vals.first() {
            Some(DbValue::Text(s)) => DbValue::Int64(s.chars().count() as i64),
            Some(DbValue::Blob(b)) => DbValue::Int64(b.len() as i64),
            Some(DbValue::F32Vec(v)) => DbValue::Int64(v.len() as i64),
            _ => DbValue::Null,
        }),
        "ABS" => match vals.first() {
            Some(DbValue::Int64(v)) => v.checked_abs().map(DbValue::Int64).ok_or_else(|| {
                ToonDbError::ConstraintViolation("ABS(i64::MIN) 정수 오버플로".into())
            }),
            Some(DbValue::Float64(v)) => Ok(DbValue::Float64(v.abs())),
            _ => Ok(DbValue::Null),
        },
        "JSON_VALID" => Ok(match vals.first() {
            Some(DbValue::Text(s)) => DbValue::Int64(i64::from(json_is_valid(s))),
            _ => DbValue::Int64(0),
        }),
        "JSON_TYPEOF" => Ok(match vals.first() {
            Some(DbValue::Text(s)) => match json_typeof(s) {
                Some(t) => DbValue::Text(t.to_string()),
                None => DbValue::Null,
            },
            _ => DbValue::Null,
        }),
        "JSON_EXTRACT" => {
            if vals.len() < 2 {
                return Err(ToonDbError::SqlSyntax(
                    "json_extract는 인자 2개가 필요합니다".into(),
                ));
            }
            match (&vals[0], &vals[1]) {
                (DbValue::Text(doc), DbValue::Text(path)) => json_extract_path(doc, path),
                (DbValue::Null, _) | (_, DbValue::Null) => Ok(DbValue::Null),
                _ => Err(ToonDbError::TypeMismatch(
                    "json_extract는 문자열 인자가 필요합니다".into(),
                )),
            }
        }
        "VECTOR" => match vals.first() {
            Some(DbValue::F32Vec(v)) => Ok(DbValue::F32Vec(v.clone())),
            Some(DbValue::Text(s)) => Ok(DbValue::F32Vec(parse_vector_text(s)?)),
            Some(DbValue::Null) | None => Ok(DbValue::Null),
            _ => Err(ToonDbError::TypeMismatch(
                "vector()는 문자열 또는 벡터가 필요합니다".into(),
            )),
        },
        "VECTOR_DISTANCE_COS" => {
            if vals.len() < 2 {
                return Err(ToonDbError::SqlSyntax(
                    "vector_distance_cos는 벡터 인자 2개가 필요합니다".into(),
                ));
            }
            let a = coerce_to_f32_vec(&vals[0])?;
            let b = coerce_to_f32_vec(&vals[1])?;
            Ok(DbValue::Float64(vector_distance_cos(&a, &b)?))
        }
        "NOW" => {
            if !vals.is_empty() {
                return Err(ToonDbError::SqlSyntax(
                    "now() 함수는 인자를 받지 않습니다".into(),
                ));
            }
            Ok(DbValue::Text(format_utc_iso8601_ms(scope.txn_ts_ms)))
        }
        "STRFTIME" => {
            let fmt = match vals.first() {
                Some(DbValue::Text(s)) => s.as_str(),
                Some(DbValue::Null) | None => return Ok(DbValue::Null),
                _ => {
                    return Err(ToonDbError::TypeMismatch(
                        "strftime 포맷 인자는 문자열이어야 합니다".into(),
                    ))
                }
            };
            let ts_ms = match vals.get(1) {
                None => scope.txn_ts_ms,
                Some(DbValue::Text(s)) if s.eq_ignore_ascii_case("now") => scope.txn_ts_ms,
                Some(DbValue::Text(s)) => parse_utc_iso8601_ms(s).unwrap_or(scope.txn_ts_ms),
                Some(DbValue::Int64(sec)) => u64::try_from(*sec).unwrap_or(0).saturating_mul(1_000),
                Some(DbValue::Null) => return Ok(DbValue::Null),
                _ => scope.txn_ts_ms,
            };
            Ok(DbValue::Text(format_strftime(fmt, ts_ms)))
        }
        other => {
            if let Some(res) =
                crate::sql_runtime_builtins::eval_builtin_function(other, &vals, scope.txn_ts_ms)
            {
                return res;
            }
            Err(ToonDbError::SqlSyntax(format!(
                "지원하지 않는 SQL 함수: {name}"
            )))
        }
    }
}
pub fn coerce_to_f32_vec(val: &DbValue) -> Result<Vec<f32>, ToonDbError> {
    match val {
        DbValue::F32Vec(v) => Ok(v.clone()),
        DbValue::Text(s) => parse_vector_text(s),
        DbValue::Blob(b) => {
            if !b.len().is_multiple_of(4) {
                return Err(ToonDbError::TypeMismatch(
                    "F32_BLOB 바이트 길이는 4의 배수여야 합니다".into(),
                ));
            }
            let mut out = Vec::with_capacity(b.len() / 4);
            for chunk in b.as_chunks::<4>().0 {
                out.push(f32::from_le_bytes(*chunk));
            }
            Ok(out)
        }
        _ => Err(ToonDbError::TypeMismatch(
            "벡터로 변환할 수 없는 값 타입입니다".into(),
        )),
    }
}

pub fn coerce_value_for_column(
    val: DbValue,
    col_type: &ColumnType,
) -> Result<DbValue, ToonDbError> {
    if val.is_null() {
        return Ok(DbValue::Null);
    }
    match col_type {
        ColumnType::Text => Ok(match val {
            DbValue::Text(s) => DbValue::Text(s),
            other => DbValue::Text(value_to_display_string(&other)),
        }),
        ColumnType::Integer => match val {
            DbValue::Int64(v) => Ok(DbValue::Int64(v)),
            DbValue::Float64(v) => Ok(DbValue::Int64(v as i64)),
            DbValue::Text(s) => s
                .trim()
                .parse::<i64>()
                .map(DbValue::Int64)
                .map_err(|_| ToonDbError::TypeMismatch(format!("정수 변환 실패: {s}"))),
            _ => Err(ToonDbError::TypeMismatch(
                "INTEGER 컬럼에 호환되지 않는 값입니다".into(),
            )),
        },
        ColumnType::Real => match val {
            DbValue::Float64(v) => Ok(DbValue::Float64(v)),
            DbValue::Int64(v) => Ok(DbValue::Float64(v as f64)),
            DbValue::Text(s) => s
                .trim()
                .parse::<f64>()
                .map(DbValue::Float64)
                .map_err(|_| ToonDbError::TypeMismatch(format!("실수 변환 실패: {s}"))),
            _ => Err(ToonDbError::TypeMismatch(
                "REAL 컬럼에 호환되지 않는 값입니다".into(),
            )),
        },
        ColumnType::Blob => match val {
            DbValue::Blob(b) => Ok(DbValue::Blob(b)),
            DbValue::Text(s) => Ok(DbValue::Blob(s.into_bytes())),
            _ => Err(ToonDbError::TypeMismatch(
                "BLOB 컬럼에 호환되지 않는 값입니다".into(),
            )),
        },
        ColumnType::Decimal(spec) => {
            let raw = match val {
                DbValue::Int64(v) => v.to_string(),
                DbValue::Float64(v) => {
                    if !v.is_finite() {
                        return Err(ToonDbError::ConstraintViolation(
                            "비유한 실수는 DECIMAL이 될 수 없습니다".into(),
                        ));
                    }
                    v.to_string()
                }
                DbValue::Text(s) => s,
                _ => {
                    return Err(ToonDbError::TypeMismatch(
                        "DECIMAL 컬럼에 호환되지 않는 값입니다".into(),
                    ))
                }
            };
            let dec = crate::decimal::Decimal::parse(&raw)?;
            let fitted = match spec {
                Some((p, s)) => dec.fit_precision_scale(Some(*p), Some(*s))?,
                None => dec,
            };
            Ok(DbValue::Text(fitted.to_canonical_string()))
        }
        ColumnType::Jsonb => match val {
            DbValue::Text(s) => Ok(DbValue::Text(crate::jsonb_codec::canonicalize_jsonb(&s)?)),
            DbValue::Int64(v) => Ok(DbValue::Text(v.to_string())),
            DbValue::Float64(v) if v.is_finite() => Ok(DbValue::Text(v.to_string())),
            _ => Err(ToonDbError::TypeMismatch(
                "JSONB 컬럼에 호환되지 않는 값입니다".into(),
            )),
        },
        ColumnType::F32Vec(expected_dim) => {
            let vec = coerce_to_f32_vec(&val)?;
            if let Some(dim) = expected_dim {
                if vec.len() != *dim {
                    return Err(ToonDbError::ConstraintViolation(format!(
                        "벡터 차원 불일치: 스키마 {dim}, 입력 {}",
                        vec.len()
                    )));
                }
            }
            Ok(DbValue::F32Vec(vec))
        }
    }
}

pub fn value_to_display_string(val: &DbValue) -> String {
    match val {
        DbValue::Null => "NULL".into(),
        DbValue::Int64(v) => v.to_string(),
        DbValue::Float64(v) => v.to_string(),
        DbValue::Text(s) => s.clone(),
        DbValue::Blob(b) => format!("<blob:{}B>", b.len()),
        DbValue::F32Vec(v) => format!("<vec:{}>", v.len()),
    }
}

fn match_like(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.to_lowercase().chars().collect();
    let t: Vec<char> = text.to_lowercase().chars().collect();
    match_wildcard(&p, &t, '%', '_')
}

fn match_glob(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    match_wildcard(&p, &t, '*', '?')
}

fn match_wildcard(pat: &[char], txt: &[char], multi: char, single: char) -> bool {
    let (mut pi, mut ti) = (0usize, 0usize);
    let (mut star_pi, mut star_ti) = (None, 0usize);
    while ti < txt.len() {
        if pi < pat.len() && (pat[pi] == single || pat[pi] == txt[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < pat.len() && pat[pi] == multi {
            star_pi = Some(pi);
            star_ti = ti;
            pi += 1;
        } else if let Some(sp) = star_pi {
            pi = sp + 1;
            star_ti += 1;
            ti = star_ti;
        } else {
            return false;
        }
    }
    while pi < pat.len() && pat[pi] == multi {
        pi += 1;
    }
    pi == pat.len()
}
