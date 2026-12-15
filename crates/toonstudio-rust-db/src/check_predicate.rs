#![forbid(unsafe_code)]
//! 결정적 테이블 `CHECK` 제약 조건 판정 AST 및 평가기.

use crate::record_codec::{json_is_valid, DbValue};
use crate::storage_traits::ToonDbError;

/// 결정적 테이블 `CHECK` 제약 조건 판정 AST.
#[derive(Debug, Clone, PartialEq)]
pub enum CheckPredicate {
    NotNull(String),
    IsNull(String),
    InStrings {
        column: String,
        allowed: Vec<String>,
    },
    InInts {
        column: String,
        allowed: Vec<i64>,
    },
    IntBetween {
        column: String,
        min: i64,
        max: i64,
    },
    IntMin {
        column: String,
        min: i64,
    },
    LengthBetween {
        column: String,
        min: usize,
        max: usize,
    },
    JsonValid(String),
    And(Vec<CheckPredicate>),
    Or(Vec<CheckPredicate>),
}
pub fn eval_check_predicate<F>(pred: &CheckPredicate, get_col: &F) -> Result<bool, ToonDbError>
where
    F: Fn(&str) -> Option<DbValue>,
{
    match pred {
        CheckPredicate::NotNull(c) => Ok(get_col(c).map(|v| !v.is_null()).unwrap_or(false)),
        CheckPredicate::IsNull(c) => Ok(get_col(c).map(|v| v.is_null()).unwrap_or(true)),
        CheckPredicate::InStrings { column, allowed } => match get_col(column) {
            Some(DbValue::Null) | None => Ok(true),
            Some(DbValue::Text(s)) => Ok(allowed.iter().any(|a| a == &s)),
            Some(_) => Ok(false),
        },
        CheckPredicate::InInts { column, allowed } => match get_col(column) {
            Some(DbValue::Null) | None => Ok(true),
            Some(v) => Ok(v.as_i64().map(|n| allowed.contains(&n)).unwrap_or(false)),
        },
        CheckPredicate::IntBetween { column, min, max } => match get_col(column) {
            Some(DbValue::Null) | None => Ok(true),
            Some(v) => Ok(v.as_i64().map(|n| n >= *min && n <= *max).unwrap_or(false)),
        },
        CheckPredicate::IntMin { column, min } => match get_col(column) {
            Some(DbValue::Null) | None => Ok(true),
            Some(v) => Ok(v.as_i64().map(|n| n >= *min).unwrap_or(false)),
        },
        CheckPredicate::LengthBetween { column, min, max } => match get_col(column) {
            Some(DbValue::Null) | None => Ok(true),
            Some(DbValue::Text(s)) => {
                let len = s.chars().count();
                Ok(len >= *min && len <= *max)
            }
            Some(DbValue::Blob(b)) => Ok(b.len() >= *min && b.len() <= *max),
            Some(_) => Ok(false),
        },
        CheckPredicate::JsonValid(c) => match get_col(c) {
            Some(DbValue::Null) | None => Ok(true),
            Some(DbValue::Text(s)) => Ok(json_is_valid(&s)),
            Some(_) => Ok(false),
        },
        CheckPredicate::And(items) => {
            for item in items {
                if !eval_check_predicate(item, get_col)? {
                    return Ok(false);
                }
            }
            Ok(true)
        }
        CheckPredicate::Or(items) => {
            for item in items {
                if eval_check_predicate(item, get_col)? {
                    return Ok(true);
                }
            }
            Ok(false)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn check_predicate_validates_in_strings_and_int_min() {
        let pred = CheckPredicate::And(vec![
            CheckPredicate::InStrings {
                column: "status".into(),
                allowed: vec!["active".into(), "suspended".into()],
            },
            CheckPredicate::IntMin {
                column: "tokens".into(),
                min: 0,
            },
        ]);
        let ok_row = |col: &str| match col {
            "status" => Some(DbValue::Text("active".into())),
            "tokens" => Some(DbValue::Int64(10)),
            _ => None,
        };
        let bad_row = |col: &str| match col {
            "status" => Some(DbValue::Text("invalid".into())),
            "tokens" => Some(DbValue::Int64(10)),
            _ => None,
        };
        assert!(eval_check_predicate(&pred, &ok_row).unwrap());
        assert!(!eval_check_predicate(&pred, &bad_row).unwrap());
    }
}
