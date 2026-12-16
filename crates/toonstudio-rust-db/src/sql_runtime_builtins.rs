#![forbid(unsafe_code)]
//! PostgreSQL/SQLite 런타임 내장 함수(`now`, `gen_random_uuid`, 정규 JSONB, `::cast`).

use crate::decimal::Decimal;
use crate::jsonb_codec::{canonicalize_jsonb, jsonb_contains};
use crate::jsonb_parse::parse_jsonb;
use crate::record_codec::DbValue;
use crate::storage_traits::ToonDbError;
use crate::txn_clock::{current_wall_epoch_ms, format_utc_iso8601_ms, parse_utc_iso8601_ms};
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::sync::atomic::{AtomicU64, Ordering};

pub fn generate_uuid_v4() -> String {
    static SEQ: AtomicU64 = AtomicU64::new(1);
    let seq = SEQ.fetch_add(1, Ordering::Relaxed);
    let now = current_wall_epoch_ms();
    let mut h1 = RandomState::new().build_hasher();
    h1.write_u64(seq);
    h1.write_u64(now);
    let hi = h1.finish();
    let mut h2 = RandomState::new().build_hasher();
    h2.write_u64(seq.wrapping_mul(0x9E37_79B9_7F4A_7C15));
    h2.write_u64(hi);
    let lo = h2.finish();

    let mut b = [0u8; 16];
    b[..8].copy_from_slice(&hi.to_be_bytes());
    b[8..].copy_from_slice(&lo.to_be_bytes());
    b[6] = (b[6] & 0x0F) | 0x40;
    b[8] = (b[8] & 0x3F) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]
    )
}

pub fn eval_builtin_function(
    name_upper: &str,
    vals: &[DbValue],
    txn_ts_ms: u64,
) -> Option<Result<DbValue, ToonDbError>> {
    match name_upper {
        "GEN_RANDOM_UUID" => {
            if !vals.is_empty() {
                return Some(Err(ToonDbError::SqlSyntax(
                    "gen_random_uuid() 함수는 인자를 받지 않습니다".into(),
                )));
            }
            Some(Ok(DbValue::Text(generate_uuid_v4())))
        }
        "CURRENT_TIMESTAMP" => Some(Ok(DbValue::Text(format_utc_iso8601_ms(txn_ts_ms)))),
        "JSONB" | "TO_JSONB" | "JSON_CANONICAL" => Some(eval_to_jsonb(vals)),
        "JSONB_TYPEOF" => Some(eval_jsonb_typeof(vals)),
        "JSONB_ARRAY_LENGTH" => Some(eval_jsonb_array_length(vals)),
        "JSONB_CONTAINS" => Some(eval_jsonb_contains(vals)),
        "CHAR_LENGTH" | "CHARACTER_LENGTH" => Some(eval_char_length(vals)),
        "BTRIM" => Some(eval_btrim(vals)),
        _ => None,
    }
}

fn eval_to_jsonb(vals: &[DbValue]) -> Result<DbValue, ToonDbError> {
    let Some(first) = vals.first() else {
        return Err(ToonDbError::SqlSyntax(
            "to_jsonb 인자 1개가 필요합니다".into(),
        ));
    };
    match first {
        DbValue::Null => Ok(DbValue::Null),
        DbValue::Int64(n) => Ok(DbValue::Text(n.to_string())),
        DbValue::Float64(f) => {
            if f.is_finite() {
                Ok(DbValue::Text(f.to_string()))
            } else {
                Err(ToonDbError::TypeMismatch(
                    "비유한 실수는 JSONB가 될 수 없습니다".into(),
                ))
            }
        }
        DbValue::Text(s) => Ok(DbValue::Text(canonicalize_jsonb(s)?)),
        _ => Err(ToonDbError::TypeMismatch(
            "JSONB 변환을 지원하지 않는 값입니다".into(),
        )),
    }
}

fn eval_jsonb_typeof(vals: &[DbValue]) -> Result<DbValue, ToonDbError> {
    let Some(first) = vals.first() else {
        return Ok(DbValue::Null);
    };
    match first {
        DbValue::Null => Ok(DbValue::Null),
        DbValue::Text(s) => Ok(DbValue::Text(parse_jsonb(s)?.type_name().to_string())),
        _ => Err(ToonDbError::TypeMismatch(
            "jsonb_typeof는 JSONB 텍스트가 필요합니다".into(),
        )),
    }
}

fn eval_jsonb_array_length(vals: &[DbValue]) -> Result<DbValue, ToonDbError> {
    match vals.first() {
        Some(DbValue::Null) | None => Ok(DbValue::Null),
        Some(DbValue::Text(s)) => match parse_jsonb(s)? {
            crate::jsonb_parse::JsonbValue::Array(items) => Ok(DbValue::Int64(items.len() as i64)),
            _ => Err(ToonDbError::TypeMismatch(
                "jsonb_array_length 대상이 배열이 아닙니다".into(),
            )),
        },
        _ => Err(ToonDbError::TypeMismatch(
            "jsonb_array_length 인자가 올바르지 않습니다".into(),
        )),
    }
}

fn eval_jsonb_contains(vals: &[DbValue]) -> Result<DbValue, ToonDbError> {
    if vals.len() < 2 {
        return Err(ToonDbError::SqlSyntax(
            "jsonb_contains는 인자 2개가 필요합니다".into(),
        ));
    }
    match (&vals[0], &vals[1]) {
        (DbValue::Null, _) | (_, DbValue::Null) => Ok(DbValue::Null),
        (DbValue::Text(a), DbValue::Text(b)) => {
            let ha = parse_jsonb(a)?;
            let nb = parse_jsonb(b)?;
            Ok(DbValue::Int64(i64::from(jsonb_contains(&ha, &nb))))
        }
        _ => Err(ToonDbError::TypeMismatch(
            "jsonb_contains는 JSONB 텍스트가 필요합니다".into(),
        )),
    }
}

fn eval_char_length(vals: &[DbValue]) -> Result<DbValue, ToonDbError> {
    match vals.first() {
        Some(DbValue::Null) | None => Ok(DbValue::Null),
        Some(DbValue::Text(s)) => Ok(DbValue::Int64(s.chars().count() as i64)),
        Some(DbValue::Blob(b)) => Ok(DbValue::Int64(b.len() as i64)),
        _ => Err(ToonDbError::TypeMismatch(
            "char_length 인자가 올바르지 않습니다".into(),
        )),
    }
}

fn eval_btrim(vals: &[DbValue]) -> Result<DbValue, ToonDbError> {
    let Some(DbValue::Text(s)) = vals.first() else {
        return Ok(DbValue::Null);
    };
    if let Some(DbValue::Text(chars)) = vals.get(1) {
        let trim_set: Vec<char> = chars.chars().collect();
        Ok(DbValue::Text(s.trim_matches(&trim_set[..]).to_string()))
    } else {
        Ok(DbValue::Text(s.trim().to_string()))
    }
}

pub fn eval_type_cast(val: DbValue, raw_type: &str) -> Result<DbValue, ToonDbError> {
    if val.is_null() {
        return Ok(DbValue::Null);
    }
    let clean = raw_type
        .split('(')
        .next()
        .unwrap_or(raw_type)
        .trim()
        .to_ascii_uppercase();
    match clean.as_str() {
        "TEXT" | "VARCHAR" | "CHAR" | "CHARACTER" | "UUID" => Ok(match val {
            DbValue::Text(s) => DbValue::Text(s),
            DbValue::Int64(n) => DbValue::Text(n.to_string()),
            DbValue::Float64(f) => DbValue::Text(f.to_string()),
            DbValue::Blob(b) => DbValue::Text(String::from_utf8_lossy(&b).into_owned()),
            DbValue::F32Vec(v) => DbValue::Text(format!("{v:?}")),
            DbValue::Null => DbValue::Null,
        }),
        "INT" | "INT4" | "INTEGER" | "BIGINT" | "INT8" | "SMALLINT" | "INT2" => match val {
            DbValue::Int64(n) => Ok(DbValue::Int64(n)),
            DbValue::Float64(f) => Ok(DbValue::Int64(f as i64)),
            DbValue::Text(s) => s
                .trim()
                .parse::<i64>()
                .map(DbValue::Int64)
                .map_err(|_| ToonDbError::TypeMismatch(format!("INTEGER 형변환 실패: {s}"))),
            _ => Err(ToonDbError::TypeMismatch(
                "INTEGER로 형변환할 수 없습니다".into(),
            )),
        },
        "REAL" | "FLOAT" | "FLOAT4" | "FLOAT8" | "DOUBLE" => match val {
            DbValue::Float64(f) => Ok(DbValue::Float64(f)),
            DbValue::Int64(n) => Ok(DbValue::Float64(n as f64)),
            DbValue::Text(s) => s
                .trim()
                .parse::<f64>()
                .map(DbValue::Float64)
                .map_err(|_| ToonDbError::TypeMismatch(format!("REAL 형변환 실패: {s}"))),
            _ => Err(ToonDbError::TypeMismatch(
                "REAL로 형변환할 수 없습니다".into(),
            )),
        },
        "NUMERIC" | "DECIMAL" => {
            let dec = match val {
                DbValue::Int64(n) => Decimal::from_parts(i128::from(n), 0)?,
                DbValue::Float64(f) => Decimal::parse(&f.to_string())?,
                DbValue::Text(s) => Decimal::parse(&s)?,
                _ => {
                    return Err(ToonDbError::TypeMismatch(
                        "NUMERIC으로 형변환할 수 없습니다".into(),
                    ))
                }
            };
            Ok(DbValue::Text(dec.to_canonical_string()))
        }
        "BOOLEAN" | "BOOL" => match val {
            DbValue::Int64(n) => Ok(DbValue::Int64(i64::from(n != 0))),
            DbValue::Text(s) => {
                let lower = s.trim().to_ascii_lowercase();
                if matches!(lower.as_str(), "t" | "true" | "1" | "yes" | "on") {
                    Ok(DbValue::Int64(1))
                } else if matches!(lower.as_str(), "f" | "false" | "0" | "no" | "off") {
                    Ok(DbValue::Int64(0))
                } else {
                    Err(ToonDbError::TypeMismatch(format!(
                        "BOOLEAN 형변환 실패: {s}"
                    )))
                }
            }
            _ => Err(ToonDbError::TypeMismatch(
                "BOOLEAN으로 형변환할 수 없습니다".into(),
            )),
        },
        "JSON" | "JSONB" => match val {
            DbValue::Text(s) => Ok(DbValue::Text(canonicalize_jsonb(&s)?)),
            DbValue::Int64(n) => Ok(DbValue::Text(n.to_string())),
            DbValue::Float64(f) => Ok(DbValue::Text(f.to_string())),
            _ => Err(ToonDbError::TypeMismatch(
                "JSONB로 형변환할 수 없습니다".into(),
            )),
        },
        "TIMESTAMPTZ" | "TIMESTAMP" | "DATE" => match val {
            DbValue::Text(s) => {
                if let Some(ms) = parse_utc_iso8601_ms(&s) {
                    Ok(DbValue::Text(format_utc_iso8601_ms(ms)))
                } else {
                    Ok(DbValue::Text(s))
                }
            }
            DbValue::Int64(ms) => Ok(DbValue::Text(format_utc_iso8601_ms(ms.max(0) as u64))),
            _ => Err(ToonDbError::TypeMismatch(
                "TIMESTAMPTZ로 형변환할 수 없습니다".into(),
            )),
        },
        "BYTEA" | "BLOB" => match val {
            DbValue::Blob(b) => Ok(DbValue::Blob(b)),
            DbValue::Text(s) => Ok(DbValue::Blob(s.into_bytes())),
            _ => Err(ToonDbError::TypeMismatch(
                "BYTEA로 형변환할 수 없습니다".into(),
            )),
        },
        _ => Ok(val),
    }
}
