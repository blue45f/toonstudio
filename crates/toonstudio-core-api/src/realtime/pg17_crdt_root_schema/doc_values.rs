#![forbid(unsafe_code)]
//! 실체화된 Yjs `Y.Map` / `Y.Array` / JSON 값 모델.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::realtime::yjs_protocol_v1::{Lib0Any, YjsId};

/// Yjs `Y.Map` / `Y.Array` 내부에 저장되는 단일 값 표현.
#[derive(Debug, Clone)]
pub enum YVal {
    Undefined,
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<YVal>),
    /// 삽입 순서를 보존하는 키-값 객체(중복 키는 JS 객체와 동일하게 마지막 값이 승리).
    Object(Vec<(String, YVal)>),
    YMap(YjsId),
    YArray(YjsId),
    OtherYType,
    NonJson,
}

impl YVal {
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Self::String(s) => Some(s.as_str()),
            _ => None,
        }
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Self::Bool(b) => Some(*b),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Self::Number(n) => Some(*n),
            _ => None,
        }
    }

    pub fn as_array(&self) -> Option<&[YVal]> {
        match self {
            Self::Array(items) => Some(items.as_slice()),
            _ => None,
        }
    }

    pub fn as_object(&self) -> Option<&[(String, YVal)]> {
        match self {
            Self::Object(entries) => Some(entries.as_slice()),
            _ => None,
        }
    }

    pub fn obj_get(&self, key: &str) -> Option<&YVal> {
        self.as_object()?
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v)
    }

    pub fn as_ymap(&self) -> Option<YjsId> {
        match self {
            Self::YMap(id) => Some(*id),
            _ => None,
        }
    }

    pub fn as_yarray(&self) -> Option<YjsId> {
        match self {
            Self::YArray(id) => Some(*id),
            _ => None,
        }
    }

    pub(crate) fn from_lib0(any: &Lib0Any) -> Self {
        match any {
            Lib0Any::Undefined => Self::Undefined,
            Lib0Any::Null => Self::Null,
            Lib0Any::Bool(b) => Self::Bool(*b),
            Lib0Any::Int {
                negative,
                magnitude,
            } => {
                let n = if *negative {
                    -(*magnitude as f64)
                } else {
                    *magnitude as f64
                };
                Self::Number(n)
            }
            Lib0Any::Float32(bits) => Self::Number(f64::from(f32::from_bits(*bits))),
            Lib0Any::Float64(bits) => Self::Number(f64::from_bits(*bits)),
            Lib0Any::String(s) => Self::String(s.clone()),
            Lib0Any::Array(items) => Self::Array(items.iter().map(Self::from_lib0).collect()),
            Lib0Any::Object(entries) => {
                let mut out: Vec<(String, YVal)> = Vec::with_capacity(entries.len());
                for (k, v) in entries {
                    let converted = Self::from_lib0(v);
                    if let Some((_, slot)) = out.iter_mut().find(|(ek, _)| ek == k) {
                        *slot = converted;
                    } else {
                        out.push((k.clone(), converted));
                    }
                }
                Self::Object(out)
            }
            Lib0Any::BigInt64(_) | Lib0Any::Bytes(_) => Self::NonJson,
        }
    }

    pub(crate) fn from_json_str(raw: &str) -> Option<Self> {
        if raw == "undefined" {
            return Some(Self::Undefined);
        }
        let val: Value = serde_json::from_str(raw).ok()?;
        Some(Self::from_serde_json(&val))
    }

    pub(crate) fn from_serde_json(val: &Value) -> Self {
        match val {
            Value::Null => Self::Null,
            Value::Bool(b) => Self::Bool(*b),
            Value::Number(n) => n.as_f64().map(Self::Number).unwrap_or(Self::NonJson),
            Value::String(s) => Self::String(s.clone()),
            Value::Array(items) => Self::Array(items.iter().map(Self::from_serde_json).collect()),
            Value::Object(map) => Self::Object(
                map.iter()
                    .map(|(k, v)| (k.clone(), Self::from_serde_json(v)))
                    .collect(),
            ),
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct YMapData {
    pub(crate) entries: BTreeMap<String, YVal>,
}

impl YMapData {
    pub fn get(&self, key: &str) -> Option<&YVal> {
        self.entries.get(key)
    }

    pub fn has(&self, key: &str) -> bool {
        self.entries.contains_key(key)
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn iter(&self) -> impl Iterator<Item = (&str, &YVal)> {
        self.entries.iter().map(|(k, v)| (k.as_str(), v))
    }

    pub fn keys(&self) -> impl Iterator<Item = &str> {
        self.entries.keys().map(String::as_str)
    }
}

#[derive(Debug, Clone, Default)]
pub struct YArrayData {
    pub(crate) items: Vec<YVal>,
}

impl YArrayData {
    pub fn items(&self) -> &[YVal] {
        &self.items
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
}

#[derive(Debug, Clone)]
pub enum RootKind {
    Map(YMapData),
    Array(YArrayData),
    MixedOrInvalid,
}
