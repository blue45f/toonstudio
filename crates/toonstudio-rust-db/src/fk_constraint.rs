#![forbid(unsafe_code)]
//! 외래키(Foreign Key) 메타데이터 모델 및 정렬 키 기반 참조 무결성 검증 (`validate_sorted`).

use crate::record_codec::{compare_values, encode_composite_key, DbValue};
use crate::storage_traits::ToonDbError;
use std::cmp::Ordering;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ForeignKeyAction {
    NoAction = 0,
    Restrict = 1,
    Cascade = 2,
    SetNull = 3,
    SetDefault = 4,
}

impl ForeignKeyAction {
    pub fn from_u8(raw: u8) -> Result<Self, ToonDbError> {
        match raw {
            0 => Ok(Self::NoAction),
            1 => Ok(Self::Restrict),
            2 => Ok(Self::Cascade),
            3 => Ok(Self::SetNull),
            4 => Ok(Self::SetDefault),
            other => Err(ToonDbError::Corrupted {
                context: format!("알 수 없는 FK 참조 동작 코드: {other}"),
            }),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForeignKeyConstraint {
    pub name: Option<String>,
    pub columns: Vec<String>,
    pub ref_table: String,
    pub ref_columns: Vec<String>,
    pub on_delete: ForeignKeyAction,
    pub on_update: ForeignKeyAction,
}

pub fn tuple_equals(a: &[DbValue], b: &[DbValue]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter()
        .zip(b.iter())
        .all(|(x, y)| !x.is_null() && !y.is_null() && compare_values(x, y) == Ordering::Equal)
}

pub fn build_sorted_parent_keys(
    parent_rows: &[(Vec<u8>, Vec<DbValue>)],
    ref_col_indices: &[usize],
) -> Result<Vec<Vec<u8>>, ToonDbError> {
    let mut keys = Vec::with_capacity(parent_rows.len());
    for (_, row) in parent_rows {
        let mut tuple = Vec::with_capacity(ref_col_indices.len());
        let mut has_null = false;
        for &idx in ref_col_indices {
            let val = row.get(idx).cloned().unwrap_or(DbValue::Null);
            if val.is_null() {
                has_null = true;
                break;
            }
            tuple.push(val);
        }
        if !has_null {
            keys.push(encode_composite_key(&tuple)?);
        }
    }
    keys.sort();
    keys.dedup();
    Ok(keys)
}

pub fn validate_sorted_references(
    sorted_parent_keys: &[Vec<u8>],
    child_rows: &[(Vec<u8>, Vec<DbValue>)],
    child_col_indices: &[usize],
    fk_label: &str,
) -> Result<usize, ToonDbError> {
    let mut checked = 0usize;
    for (_, row) in child_rows {
        let mut tuple = Vec::with_capacity(child_col_indices.len());
        let mut has_null = false;
        for &idx in child_col_indices {
            let val = row.get(idx).cloned().unwrap_or(DbValue::Null);
            if val.is_null() {
                has_null = true;
                break;
            }
            tuple.push(val);
        }
        if has_null {
            continue;
        }
        let encoded = encode_composite_key(&tuple)?;
        if sorted_parent_keys.binary_search(&encoded).is_err() {
            return Err(ToonDbError::ConstraintViolation(format!(
                "FOREIGN KEY 제약 조건 위반({fk_label}): 부모 키가 존재하지 않습니다"
            )));
        }
        checked += 1;
    }
    Ok(checked)
}

pub fn encode_fk_fields(fks: &[ForeignKeyConstraint], fields: &mut Vec<DbValue>) {
    fields.push(DbValue::Int64(fks.len() as i64));
    for fk in fks {
        fields.push(match &fk.name {
            Some(n) => DbValue::Text(n.clone()),
            None => DbValue::Null,
        });
        fields.push(DbValue::Text(fk.ref_table.clone()));
        fields.push(DbValue::Int64(fk.on_delete as i64));
        fields.push(DbValue::Int64(fk.on_update as i64));
        fields.push(DbValue::Int64(fk.columns.len() as i64));
        for c in &fk.columns {
            fields.push(DbValue::Text(c.clone()));
        }
        fields.push(DbValue::Int64(fk.ref_columns.len() as i64));
        for rc in &fk.ref_columns {
            fields.push(DbValue::Text(rc.clone()));
        }
    }
}

pub fn decode_fk_fields(
    fields: &[DbValue],
    idx: &mut usize,
) -> Result<Vec<ForeignKeyConstraint>, ToonDbError> {
    let raw_cnt = take_fk_int(fields, idx)?;
    let fk_count = usize::try_from(raw_cnt).map_err(|_| ToonDbError::Corrupted {
        context: "손상된 FK 개수".into(),
    })?;
    if fk_count > 1_024 || fk_count > fields.len().saturating_sub(*idx) {
        return Err(ToonDbError::Corrupted {
            context: "FK 개수 상한 초과".into(),
        });
    }
    let mut fks = Vec::with_capacity(fk_count);
    for _ in 0..fk_count {
        let name = match fields.get(*idx) {
            Some(DbValue::Text(s)) => {
                *idx += 1;
                Some(s.clone())
            }
            Some(DbValue::Null) => {
                *idx += 1;
                None
            }
            _ => {
                return Err(ToonDbError::Corrupted {
                    context: "FK 이름 오류".into(),
                })
            }
        };
        let ref_table = take_fk_str(fields, idx)?;
        let on_delete = ForeignKeyAction::from_u8(take_fk_int(fields, idx)? as u8)?;
        let on_update = ForeignKeyAction::from_u8(take_fk_int(fields, idx)? as u8)?;
        let columns = take_fk_str_list(fields, idx)?;
        let ref_columns = take_fk_str_list(fields, idx)?;
        fks.push(ForeignKeyConstraint {
            name,
            columns,
            ref_table,
            ref_columns,
            on_delete,
            on_update,
        });
    }
    Ok(fks)
}

fn take_fk_int(fields: &[DbValue], idx: &mut usize) -> Result<i64, ToonDbError> {
    let v = fields
        .get(*idx)
        .and_then(DbValue::as_i64)
        .ok_or_else(|| ToonDbError::Corrupted {
            context: "FK 정수 필드 누락".into(),
        })?;
    *idx += 1;
    Ok(v)
}

fn take_fk_str(fields: &[DbValue], idx: &mut usize) -> Result<String, ToonDbError> {
    let v = fields
        .get(*idx)
        .and_then(DbValue::as_str)
        .ok_or_else(|| ToonDbError::Corrupted {
            context: "FK 텍스트 필드 누락".into(),
        })?;
    *idx += 1;
    Ok(v.to_string())
}

fn take_fk_str_list(fields: &[DbValue], idx: &mut usize) -> Result<Vec<String>, ToonDbError> {
    let raw = take_fk_int(fields, idx)?;
    let n = usize::try_from(raw).map_err(|_| ToonDbError::Corrupted {
        context: "FK 컬럼 수 오류".into(),
    })?;
    if n > 128 || n > fields.len().saturating_sub(*idx) {
        return Err(ToonDbError::Corrupted {
            context: "FK 컬럼 수 상한 초과".into(),
        });
    }
    let mut out = Vec::with_capacity(n);
    for _ in 0..n {
        out.push(take_fk_str(fields, idx)?);
    }
    Ok(out)
}
