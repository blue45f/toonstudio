#![forbid(unsafe_code)]
//! `TableSchema` 및 `SqlExpr` 결정적 바이너리 코덱.

use crate::fk_constraint::{decode_fk_fields, encode_fk_fields, ForeignKeyConstraint};
use crate::record_codec::{decode_row, encode_row, ColumnType, DbValue};
use crate::sql_ast::{BinaryOp, LiteralValue, SqlExpr, UnaryOp};
use crate::storage_traits::{PageId, ToonDbError, TxnId};

#[derive(Debug, Clone, PartialEq)]
pub struct TableColumnSchema {
    pub name: String,
    pub col_type: ColumnType,
    pub not_null: bool,
    pub unique: bool,
    pub default_expr: Option<SqlExpr>,
    pub check_exprs: Vec<SqlExpr>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TableIndexSchema {
    pub name: String,
    pub unique: bool,
    pub columns: Vec<String>,
    pub descending: Vec<bool>,
    pub root_page: PageId,
    pub created_txn_id: TxnId,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TableSchema {
    pub name: String,
    pub columns: Vec<TableColumnSchema>,
    pub primary_key: Vec<String>,
    pub unique_sets: Vec<Vec<String>>,
    pub table_checks: Vec<(Option<String>, SqlExpr)>,
    pub foreign_keys: Vec<ForeignKeyConstraint>,
    pub indexes: Vec<TableIndexSchema>,
    pub root_page: PageId,
    pub next_rowid: i64,
}
impl TableSchema {
    pub fn col_index(&self, name: &str) -> Option<usize> {
        self.columns
            .iter()
            .position(|c| c.name.eq_ignore_ascii_case(name))
    }

    pub fn encode(&self) -> Result<Vec<u8>, ToonDbError> {
        let mut fields = vec![
            DbValue::Text(self.name.clone()),
            DbValue::Int64(i64::from(self.root_page)),
            DbValue::Int64(self.next_rowid),
            DbValue::Int64(self.columns.len() as i64),
        ];
        for col in &self.columns {
            fields.push(DbValue::Text(col.name.clone()));
            fields.push(DbValue::Text(encode_col_type(&col.col_type)));
            fields.push(DbValue::Int64(i64::from(col.not_null)));
            fields.push(DbValue::Int64(i64::from(col.unique)));
            fields.push(DbValue::Blob(encode_opt_expr(col.default_expr.as_ref())));
            fields.push(DbValue::Int64(col.check_exprs.len() as i64));
            for chk in &col.check_exprs {
                fields.push(DbValue::Blob(encode_expr(chk)));
            }
        }
        fields.push(DbValue::Int64(self.primary_key.len() as i64));
        for pk in &self.primary_key {
            fields.push(DbValue::Text(pk.clone()));
        }
        fields.push(DbValue::Int64(self.unique_sets.len() as i64));
        for uset in &self.unique_sets {
            fields.push(DbValue::Int64(uset.len() as i64));
            for u in uset {
                fields.push(DbValue::Text(u.clone()));
            }
        }
        fields.push(DbValue::Int64(self.table_checks.len() as i64));
        for (cname, chk) in &self.table_checks {
            fields.push(match cname {
                Some(n) => DbValue::Text(n.clone()),
                None => DbValue::Null,
            });
            fields.push(DbValue::Blob(encode_expr(chk)));
        }
        fields.push(DbValue::Int64(self.indexes.len() as i64));
        for idx in &self.indexes {
            fields.push(DbValue::Text(idx.name.clone()));
            fields.push(DbValue::Int64(i64::from(idx.unique)));
            fields.push(DbValue::Int64(i64::from(idx.root_page)));
            let created_i64 = i64::try_from(idx.created_txn_id).map_err(|_| {
                ToonDbError::Serialization("인덱스 created_txn_id 범위 초과".into())
            })?;
            fields.push(DbValue::Int64(created_i64));
            fields.push(DbValue::Int64(idx.columns.len() as i64));
            for (pos, c) in idx.columns.iter().enumerate() {
                fields.push(DbValue::Text(c.clone()));
                let desc = idx.descending.get(pos).copied().unwrap_or(false);
                fields.push(DbValue::Int64(i64::from(desc)));
            }
        }
        encode_fk_fields(&self.foreign_keys, &mut fields);
        encode_row(&fields)
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, ToonDbError> {
        let fields = decode_row(bytes)?;
        let mut idx = 0usize;
        let name = next_text(&fields, &mut idx)?;
        let root_page = next_int(&fields, &mut idx)? as PageId;
        let next_rowid = next_int(&fields, &mut idx)?;
        let col_count = next_bounded_count(&fields, &mut idx, 4_096, "컬럼 수")?;
        let mut columns = Vec::with_capacity(col_count);
        for _ in 0..col_count {
            let cname = next_text(&fields, &mut idx)?;
            let ctype = decode_col_type(&next_text(&fields, &mut idx)?)?;
            let not_null = next_int(&fields, &mut idx)? != 0;
            let unique = next_int(&fields, &mut idx)? != 0;
            let default_expr = decode_opt_expr(&next_blob(&fields, &mut idx)?)?;
            let chk_count = next_bounded_count(&fields, &mut idx, 1_024, "컬럼 CHECK 수")?;
            let mut check_exprs = Vec::with_capacity(chk_count);
            for _ in 0..chk_count {
                check_exprs.push(decode_expr(&next_blob(&fields, &mut idx)?)?);
            }
            columns.push(TableColumnSchema {
                name: cname,
                col_type: ctype,
                not_null,
                unique,
                default_expr,
                check_exprs,
            });
        }
        let pk_count = next_bounded_count(&fields, &mut idx, 1_024, "PK 컬럼 수")?;
        let mut primary_key = Vec::with_capacity(pk_count);
        for _ in 0..pk_count {
            primary_key.push(next_text(&fields, &mut idx)?);
        }
        let u_count = next_bounded_count(&fields, &mut idx, 1_024, "UNIQUE 제약 수")?;
        let mut unique_sets = Vec::with_capacity(u_count);
        for _ in 0..u_count {
            let n = next_bounded_count(&fields, &mut idx, 1_024, "UNIQUE 컬럼 수")?;
            let mut cols = Vec::with_capacity(n);
            for _ in 0..n {
                cols.push(next_text(&fields, &mut idx)?);
            }
            unique_sets.push(cols);
        }
        let tchk_count = next_bounded_count(&fields, &mut idx, 1_024, "테이블 CHECK 수")?;
        let mut table_checks = Vec::with_capacity(tchk_count);
        for _ in 0..tchk_count {
            let cname = match fields.get(idx) {
                Some(DbValue::Text(s)) => {
                    idx += 1;
                    Some(s.clone())
                }
                Some(DbValue::Null) => {
                    idx += 1;
                    None
                }
                _ => {
                    return Err(ToonDbError::Corrupted {
                        context: "체크 이름 디코딩 오류".into(),
                    })
                }
            };
            let expr = decode_expr(&next_blob(&fields, &mut idx)?)?;
            table_checks.push((cname, expr));
        }
        let idx_count = next_bounded_count(&fields, &mut idx, 1_024, "인덱스 수")?;
        let mut indexes = Vec::with_capacity(idx_count);
        for _ in 0..idx_count {
            let iname = next_text(&fields, &mut idx)?;
            let unique = next_int(&fields, &mut idx)? != 0;
            let root_page = next_int(&fields, &mut idx)? as PageId;
            let raw_created = next_int(&fields, &mut idx)?;
            let created_txn_id =
                u64::try_from(raw_created).map_err(|_| ToonDbError::Corrupted {
                    context: format!("손상된 인덱스 created_txn_id 음수 값: {raw_created}"),
                })?;
            let n = next_bounded_count(&fields, &mut idx, 1_024, "인덱스 컬럼 수")?;
            let mut cols = Vec::with_capacity(n);
            let mut desc = Vec::with_capacity(n);
            for _ in 0..n {
                cols.push(next_text(&fields, &mut idx)?);
                desc.push(next_int(&fields, &mut idx)? != 0);
            }
            indexes.push(TableIndexSchema {
                name: iname,
                unique,
                columns: cols,
                descending: desc,
                root_page,
                created_txn_id,
            });
        }
        let foreign_keys = if idx < fields.len() {
            decode_fk_fields(&fields, &mut idx)?
        } else {
            Vec::new()
        };
        Ok(Self {
            name,
            columns,
            primary_key,
            unique_sets,
            table_checks,
            foreign_keys,
            indexes,
            root_page,
            next_rowid,
        })
    }
}
fn encode_col_type(ty: &ColumnType) -> String {
    match ty {
        ColumnType::Text => "TEXT".into(),
        ColumnType::Integer => "INTEGER".into(),
        ColumnType::Real => "REAL".into(),
        ColumnType::Decimal(Some((p, s))) => format!("DECIMAL:{p},{s}"),
        ColumnType::Decimal(None) => "DECIMAL".into(),
        ColumnType::Jsonb => "JSONB".into(),
        ColumnType::Blob => "BLOB".into(),
        ColumnType::F32Vec(Some(dim)) => format!("F32_VEC:{dim}"),
        ColumnType::F32Vec(None) => "F32_VEC".into(),
    }
}

fn decode_col_type(s: &str) -> Result<ColumnType, ToonDbError> {
    if s == "TEXT" {
        Ok(ColumnType::Text)
    } else if s == "INTEGER" {
        Ok(ColumnType::Integer)
    } else if s == "REAL" {
        Ok(ColumnType::Real)
    } else if s == "DECIMAL" {
        Ok(ColumnType::Decimal(None))
    } else if let Some(ps) = s.strip_prefix("DECIMAL:") {
        let (p_s, s_s) = ps.split_once(',').ok_or_else(|| ToonDbError::Corrupted {
            context: "DECIMAL 정밀도 디코딩 오류".into(),
        })?;
        let p = p_s.parse::<u16>().map_err(|_| ToonDbError::Corrupted {
            context: "DECIMAL p 오류".into(),
        })?;
        let sc = s_s.parse::<u16>().map_err(|_| ToonDbError::Corrupted {
            context: "DECIMAL s 오류".into(),
        })?;
        Ok(ColumnType::Decimal(Some((p, sc))))
    } else if s == "JSONB" {
        Ok(ColumnType::Jsonb)
    } else if s == "BLOB" {
        Ok(ColumnType::Blob)
    } else if s == "F32_VEC" {
        Ok(ColumnType::F32Vec(None))
    } else if let Some(dim_str) = s.strip_prefix("F32_VEC:") {
        let dim = dim_str
            .parse::<usize>()
            .map_err(|_| ToonDbError::Corrupted {
                context: "벡터 차원 디코딩 오류".into(),
            })?;
        Ok(ColumnType::F32Vec(Some(dim)))
    } else {
        Err(ToonDbError::Corrupted {
            context: format!("알 수 없는 컬럼 타입: {s}"),
        })
    }
}

fn next_text(fields: &[DbValue], idx: &mut usize) -> Result<String, ToonDbError> {
    let v = fields
        .get(*idx)
        .and_then(DbValue::as_str)
        .ok_or_else(|| ToonDbError::Corrupted {
            context: "스키마 텍스트 필드 누락".into(),
        })?;
    *idx += 1;
    Ok(v.to_string())
}

fn next_int(fields: &[DbValue], idx: &mut usize) -> Result<i64, ToonDbError> {
    let v = fields
        .get(*idx)
        .and_then(DbValue::as_i64)
        .ok_or_else(|| ToonDbError::Corrupted {
            context: "스키마 정수 필드 누락".into(),
        })?;
    *idx += 1;
    Ok(v)
}

fn next_bounded_count(
    fields: &[DbValue],
    idx: &mut usize,
    max_count: usize,
    label: &str,
) -> Result<usize, ToonDbError> {
    let raw = next_int(fields, idx)?;
    if raw < 0 {
        return Err(ToonDbError::Corrupted {
            context: format!("손상된 스키마 {label} 음수 값: {raw}"),
        });
    }
    let count = usize::try_from(raw).map_err(|_| ToonDbError::Corrupted {
        context: format!("손상된 스키마 {label} 범위 초과: {raw}"),
    })?;
    let remaining = fields.len().saturating_sub(*idx);
    if count > max_count || count > remaining {
        return Err(ToonDbError::Corrupted {
            context: format!("손상된 스키마 {label} 상한 초과: {count} (남은 필드 {remaining})"),
        });
    }
    Ok(count)
}

fn next_blob(fields: &[DbValue], idx: &mut usize) -> Result<Vec<u8>, ToonDbError> {
    let v = fields
        .get(*idx)
        .and_then(DbValue::as_blob)
        .ok_or_else(|| ToonDbError::Corrupted {
            context: "스키마 바이너리 필드 누락".into(),
        })?;
    *idx += 1;
    Ok(v.to_vec())
}

fn encode_opt_expr(expr: Option<&SqlExpr>) -> Vec<u8> {
    match expr {
        None => vec![0],
        Some(e) => {
            let mut out = vec![1];
            out.extend_from_slice(&encode_expr(e));
            out
        }
    }
}

fn decode_opt_expr(bytes: &[u8]) -> Result<Option<SqlExpr>, ToonDbError> {
    match bytes.first() {
        Some(0) => Ok(None),
        Some(1) => Ok(Some(decode_expr(&bytes[1..])?)),
        _ => Err(ToonDbError::Corrupted {
            context: "표현식 옵션 디코딩 오류".into(),
        }),
    }
}

fn encode_expr(expr: &SqlExpr) -> Vec<u8> {
    let mut out = Vec::new();
    encode_expr_into(expr, &mut out);
    out
}
fn encode_expr_into(expr: &SqlExpr, out: &mut Vec<u8>) {
    match expr {
        SqlExpr::Literal(lit) => {
            out.push(1);
            match lit {
                LiteralValue::Null => out.push(0),
                LiteralValue::Bool(b) => {
                    out.push(1);
                    out.push(u8::from(*b));
                }
                LiteralValue::Int(v) => {
                    out.push(2);
                    out.extend_from_slice(&v.to_le_bytes());
                }
                LiteralValue::Float(v) => {
                    out.push(3);
                    out.extend_from_slice(&v.to_bits().to_le_bytes());
                }
                LiteralValue::Text(s) => {
                    out.push(4);
                    push_str(s, out);
                }
                LiteralValue::Blob(b) => {
                    out.push(5);
                    push_bytes(b, out);
                }
                LiteralValue::CurrentTimestamp => out.push(6),
            }
        }
        SqlExpr::Param(idx) => {
            out.push(2);
            out.extend_from_slice(&(*idx as u64).to_le_bytes());
        }
        SqlExpr::Column { table, name } => {
            out.push(3);
            match table {
                Some(t) => {
                    out.push(1);
                    push_str(t, out);
                }
                None => out.push(0),
            }
            push_str(name, out);
        }
        SqlExpr::Unary { op, expr } => {
            out.push(4);
            out.push(match op {
                UnaryOp::Not => 0,
                UnaryOp::Neg => 1,
            });
            encode_expr_into(expr, out);
        }
        SqlExpr::Binary { left, op, right } => {
            out.push(5);
            out.push(match op {
                BinaryOp::Or => 0,
                BinaryOp::And => 1,
                BinaryOp::Eq => 2,
                BinaryOp::Ne => 3,
                BinaryOp::Lt => 4,
                BinaryOp::Le => 5,
                BinaryOp::Gt => 6,
                BinaryOp::Ge => 7,
                BinaryOp::Add => 8,
                BinaryOp::Sub => 9,
                BinaryOp::Mul => 10,
                BinaryOp::Div => 11,
                BinaryOp::Concat => 12,
            });
            encode_expr_into(left, out);
            encode_expr_into(right, out);
        }
        SqlExpr::IsNull { expr, negated } => {
            out.push(6);
            out.push(u8::from(*negated));
            encode_expr_into(expr, out);
        }
        SqlExpr::InList {
            expr,
            list,
            negated,
        } => {
            out.push(7);
            out.push(u8::from(*negated));
            encode_expr_into(expr, out);
            out.extend_from_slice(&(list.len() as u32).to_le_bytes());
            for item in list {
                encode_expr_into(item, out);
            }
        }
        SqlExpr::Between {
            expr,
            low,
            high,
            negated,
        } => {
            out.push(8);
            out.push(u8::from(*negated));
            encode_expr_into(expr, out);
            encode_expr_into(low, out);
            encode_expr_into(high, out);
        }
        SqlExpr::Like {
            expr,
            pattern,
            negated,
            case_sensitive,
        } => {
            out.push(9);
            out.push(u8::from(*negated));
            out.push(u8::from(*case_sensitive));
            encode_expr_into(expr, out);
            encode_expr_into(pattern, out);
        }
        SqlExpr::Function { name, args, star } => {
            out.push(10);
            push_str(name, out);
            out.push(u8::from(*star));
            out.extend_from_slice(&(args.len() as u32).to_le_bytes());
            for arg in args {
                encode_expr_into(arg, out);
            }
        }
        SqlExpr::Cast { expr, target_type } => {
            out.push(11);
            push_str(target_type, out);
            encode_expr_into(expr, out);
        }
    }
}
fn push_str(s: &str, out: &mut Vec<u8>) {
    push_bytes(s.as_bytes(), out);
}

fn push_bytes(b: &[u8], out: &mut Vec<u8>) {
    out.extend_from_slice(&(b.len() as u32).to_le_bytes());
    out.extend_from_slice(b);
}

const MAX_CODEC_EXPR_DEPTH: usize = 64;

fn decode_expr(bytes: &[u8]) -> Result<SqlExpr, ToonDbError> {
    let mut cursor = 0usize;
    decode_expr_at(bytes, &mut cursor, 0)
}

fn decode_expr_at(bytes: &[u8], c: &mut usize, depth: usize) -> Result<SqlExpr, ToonDbError> {
    if depth > MAX_CODEC_EXPR_DEPTH {
        return Err(ToonDbError::Corrupted {
            context: format!("표현식 중첩 깊이 상한({MAX_CODEC_EXPR_DEPTH}) 초과"),
        });
    }
    let tag = take_u8(bytes, c)?;
    match tag {
        1 => {
            let ltag = take_u8(bytes, c)?;
            let lit = match ltag {
                0 => LiteralValue::Null,
                1 => LiteralValue::Bool(take_u8(bytes, c)? != 0),
                2 => LiteralValue::Int(take_i64(bytes, c)?),
                3 => LiteralValue::Float(f64::from_bits(take_u64(bytes, c)?)),
                4 => LiteralValue::Text(take_str(bytes, c)?),
                5 => LiteralValue::Blob(take_bytes_vec(bytes, c)?),
                6 => LiteralValue::CurrentTimestamp,
                _ => {
                    return Err(ToonDbError::Corrupted {
                        context: "리터럴 태그 오류".into(),
                    })
                }
            };
            Ok(SqlExpr::Literal(lit))
        }
        2 => Ok(SqlExpr::Param(take_u64(bytes, c)? as usize)),
        3 => {
            let has_tbl = take_u8(bytes, c)? != 0;
            let table = if has_tbl {
                Some(take_str(bytes, c)?)
            } else {
                None
            };
            let name = take_str(bytes, c)?;
            Ok(SqlExpr::Column { table, name })
        }
        4 => {
            let op = match take_u8(bytes, c)? {
                0 => UnaryOp::Not,
                _ => UnaryOp::Neg,
            };
            Ok(SqlExpr::Unary {
                op,
                expr: Box::new(decode_expr_at(bytes, c, depth + 1)?),
            })
        }
        5 => {
            let op = match take_u8(bytes, c)? {
                0 => BinaryOp::Or,
                1 => BinaryOp::And,
                2 => BinaryOp::Eq,
                3 => BinaryOp::Ne,
                4 => BinaryOp::Lt,
                5 => BinaryOp::Le,
                6 => BinaryOp::Gt,
                7 => BinaryOp::Ge,
                8 => BinaryOp::Add,
                9 => BinaryOp::Sub,
                10 => BinaryOp::Mul,
                11 => BinaryOp::Div,
                _ => BinaryOp::Concat,
            };
            let left = Box::new(decode_expr_at(bytes, c, depth + 1)?);
            let right = Box::new(decode_expr_at(bytes, c, depth + 1)?);
            Ok(SqlExpr::Binary { left, op, right })
        }
        6 => Ok(SqlExpr::IsNull {
            negated: take_u8(bytes, c)? != 0,
            expr: Box::new(decode_expr_at(bytes, c, depth + 1)?),
        }),
        7 => {
            let negated = take_u8(bytes, c)? != 0;
            let expr = Box::new(decode_expr_at(bytes, c, depth + 1)?);
            let n = take_u32_le(bytes, c)? as usize;
            let remaining = bytes.len().saturating_sub(*c);
            if n > 4_096 || n > remaining {
                return Err(ToonDbError::Corrupted {
                    context: format!("IN 목록 길이 상한 초과: {n}"),
                });
            }
            let mut list = Vec::with_capacity(n);
            for _ in 0..n {
                list.push(decode_expr_at(bytes, c, depth + 1)?);
            }
            Ok(SqlExpr::InList {
                expr,
                list,
                negated,
            })
        }
        8 => {
            let negated = take_u8(bytes, c)? != 0;
            let expr = Box::new(decode_expr_at(bytes, c, depth + 1)?);
            let low = Box::new(decode_expr_at(bytes, c, depth + 1)?);
            let high = Box::new(decode_expr_at(bytes, c, depth + 1)?);
            Ok(SqlExpr::Between {
                expr,
                low,
                high,
                negated,
            })
        }
        9 => {
            let negated = take_u8(bytes, c)? != 0;
            let case_sensitive = take_u8(bytes, c)? != 0;
            let expr = Box::new(decode_expr_at(bytes, c, depth + 1)?);
            let pattern = Box::new(decode_expr_at(bytes, c, depth + 1)?);
            Ok(SqlExpr::Like {
                expr,
                pattern,
                negated,
                case_sensitive,
            })
        }
        10 => {
            let name = take_str(bytes, c)?;
            let star = take_u8(bytes, c)? != 0;
            let n = take_u32_le(bytes, c)? as usize;
            let remaining = bytes.len().saturating_sub(*c);
            if n > 4_096 || n > remaining {
                return Err(ToonDbError::Corrupted {
                    context: format!("함수 인자 목록 길이 상한 초과: {n}"),
                });
            }
            let mut args = Vec::with_capacity(n);
            for _ in 0..n {
                args.push(decode_expr_at(bytes, c, depth + 1)?);
            }
            Ok(SqlExpr::Function { name, args, star })
        }
        11 => {
            let target_type = take_str(bytes, c)?;
            let inner = decode_expr_at(bytes, c, depth + 1)?;
            Ok(SqlExpr::Cast {
                expr: Box::new(inner),
                target_type,
            })
        }
        _ => Err(ToonDbError::Corrupted {
            context: "표현식 태그 오류".into(),
        }),
    }
}

fn take_u8(bytes: &[u8], c: &mut usize) -> Result<u8, ToonDbError> {
    let b = *bytes.get(*c).ok_or_else(|| ToonDbError::Corrupted {
        context: "바이트 읽기 범위 초과".into(),
    })?;
    *c += 1;
    Ok(b)
}

fn take_u32_le(bytes: &[u8], c: &mut usize) -> Result<u32, ToonDbError> {
    let end = c.checked_add(4).ok_or_else(|| ToonDbError::Corrupted {
        context: "u32 오프셋 오버플로".into(),
    })?;
    if end > bytes.len() {
        return Err(ToonDbError::Corrupted {
            context: "u32 읽기 범위 초과".into(),
        });
    }
    let v = u32::from_le_bytes([bytes[*c], bytes[*c + 1], bytes[*c + 2], bytes[*c + 3]]);
    *c = end;
    Ok(v)
}

fn take_i64(bytes: &[u8], c: &mut usize) -> Result<i64, ToonDbError> {
    let end = c.checked_add(8).ok_or_else(|| ToonDbError::Corrupted {
        context: "i64 오프셋 오버플로".into(),
    })?;
    if end > bytes.len() {
        return Err(ToonDbError::Corrupted {
            context: "i64 읽기 범위 초과".into(),
        });
    }
    let v = i64::from_le_bytes([
        bytes[*c],
        bytes[*c + 1],
        bytes[*c + 2],
        bytes[*c + 3],
        bytes[*c + 4],
        bytes[*c + 5],
        bytes[*c + 6],
        bytes[*c + 7],
    ]);
    *c = end;
    Ok(v)
}

fn take_u64(bytes: &[u8], c: &mut usize) -> Result<u64, ToonDbError> {
    let end = c.checked_add(8).ok_or_else(|| ToonDbError::Corrupted {
        context: "u64 오프셋 오버플로".into(),
    })?;
    if end > bytes.len() {
        return Err(ToonDbError::Corrupted {
            context: "u64 읽기 범위 초과".into(),
        });
    }
    let v = u64::from_le_bytes([
        bytes[*c],
        bytes[*c + 1],
        bytes[*c + 2],
        bytes[*c + 3],
        bytes[*c + 4],
        bytes[*c + 5],
        bytes[*c + 6],
        bytes[*c + 7],
    ]);
    *c = end;
    Ok(v)
}

fn take_bytes_vec(bytes: &[u8], c: &mut usize) -> Result<Vec<u8>, ToonDbError> {
    let len = take_u32_le(bytes, c)? as usize;
    let end = c.checked_add(len).ok_or_else(|| ToonDbError::Corrupted {
        context: "바이트 벡터 오프셋 오버플로".into(),
    })?;
    if end > bytes.len() {
        return Err(ToonDbError::Corrupted {
            context: "바이트 벡터 범위 초과".into(),
        });
    }
    let out = bytes[*c..end].to_vec();
    *c = end;
    Ok(out)
}

fn take_str(bytes: &[u8], c: &mut usize) -> Result<String, ToonDbError> {
    let raw = take_bytes_vec(bytes, c)?;
    String::from_utf8(raw).map_err(|e| ToonDbError::Corrupted {
        context: format!("문자열 UTF-8 손상: {e}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_and_expr_decode_reject_negative_counts_and_excessive_depth() {
        let bad_schema = encode_row(&[
            DbValue::Text("t".into()),
            DbValue::Int64(1),
            DbValue::Int64(1),
            DbValue::Int64(-5),
        ])
        .unwrap();
        assert!(matches!(
            TableSchema::decode(&bad_schema),
            Err(ToonDbError::Corrupted { .. })
        ));

        let mut deep_expr = Vec::new();
        for _ in 0..80 {
            deep_expr.extend_from_slice(&[4, 0]);
        }
        deep_expr.extend_from_slice(&[1, 0]);
        assert!(matches!(
            decode_expr(&deep_expr),
            Err(ToonDbError::Corrupted { .. })
        ));

        let mut huge_in = vec![7, 0, 1, 0];
        huge_in.extend_from_slice(&u32::MAX.to_le_bytes());
        assert!(matches!(
            decode_expr(&huge_in),
            Err(ToonDbError::Corrupted { .. })
        ));
    }
}
