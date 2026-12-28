#![forbid(unsafe_code)]
//! 순수 안전 Rust Yjs v1(`lib0`) 와이어 코덱·검증·병합·차분 엔진.
//!
//! `yjs@13.6.33` + `lib0@0.2.119` v1 바이너리 포맷을 외부 크레이트 없이 구현하며,
//! 손상·절단·후행 바이트·오버플로·길이 0·알 수 없는 태그·중복 State Vector 클라이언트·
//! 중첩 깊이 초과(`> 64`)를 모두 fail-closed로 거부한다.

mod any_codec;
mod codec;
mod ops;

#[cfg(test)]
mod tests;

use std::fmt;

pub use any_codec::{Lib0Any, MAX_ANY_NESTING_DEPTH, MAX_LIB0_SAFE_INT};
pub use codec::{
    decode_state_vector_strict, decode_update_strict, empty_update, encode_state_vector_map,
    encode_update, validate_update,
};
pub use ops::{diff_update, encode_state_vector_from_update, merge_updates};

pub(crate) const INFO_BITS5_MASK: u8 = 0x1f;
pub(crate) const INFO_BIT_PARENT_SUB: u8 = 0x20;
pub(crate) const INFO_BIT_RIGHT_ORIGIN: u8 = 0x40;
pub(crate) const INFO_BIT_ORIGIN: u8 = 0x80;

pub(crate) const STRUCT_REF_GC: u8 = 0;
pub(crate) const STRUCT_REF_SKIP: u8 = 10;

pub(crate) const CONTENT_REF_DELETED: u8 = 1;
pub(crate) const CONTENT_REF_JSON: u8 = 2;
pub(crate) const CONTENT_REF_BINARY: u8 = 3;
pub(crate) const CONTENT_REF_STRING: u8 = 4;
pub(crate) const CONTENT_REF_EMBED: u8 = 5;
pub(crate) const CONTENT_REF_FORMAT: u8 = 6;
pub(crate) const CONTENT_REF_TYPE: u8 = 7;
pub(crate) const CONTENT_REF_ANY: u8 = 8;
pub(crate) const CONTENT_REF_DOC: u8 = 9;

pub(crate) const TYPE_REF_ARRAY: u64 = 0;
pub(crate) const TYPE_REF_MAP: u64 = 1;
pub(crate) const TYPE_REF_TEXT: u64 = 2;
pub(crate) const TYPE_REF_XML_ELEMENT: u64 = 3;
pub(crate) const TYPE_REF_XML_FRAGMENT: u64 = 4;
pub(crate) const TYPE_REF_XML_HOOK: u64 = 5;
pub(crate) const TYPE_REF_XML_TEXT: u64 = 6;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum YjsV1Error {
    EmptyInput,
    Truncated,
    TrailingBytes(usize),
    Overflow,
    InvalidUtf8,
    InvalidJson,
    InvalidParentInfo(u64),
    InvalidStructInfo(u8),
    UnknownContentRef(u8),
    UnknownTypeRef(u64),
    InvalidAnyTag(u8),
    NestingTooDeep,
    ZeroLengthStruct,
    ZeroCountBlock,
    DuplicateClient(u64),
    DuplicateStateVectorClient(u64),
    InvalidSliceOffset,
}

impl fmt::Display for YjsV1Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptyInput => write!(f, "Yjs v1 input is empty"),
            Self::Truncated => write!(f, "Yjs v1 input is truncated"),
            Self::TrailingBytes(n) => write!(f, "Yjs v1 input has {n} trailing byte(s)"),
            Self::Overflow => write!(f, "Yjs v1 integer overflow"),
            Self::InvalidUtf8 => write!(f, "Yjs v1 string is not valid UTF-8"),
            Self::InvalidJson => write!(f, "Yjs v1 embedded JSON is invalid"),
            Self::InvalidParentInfo(v) => write!(f, "Yjs v1 invalid parentInfo flag: {v}"),
            Self::InvalidStructInfo(v) => write!(f, "Yjs v1 invalid struct info byte: 0x{v:02x}"),
            Self::UnknownContentRef(v) => write!(f, "Yjs v1 unknown content ref: {v}"),
            Self::UnknownTypeRef(v) => write!(f, "Yjs v1 unknown type ref: {v}"),
            Self::InvalidAnyTag(v) => write!(f, "lib0 Any unknown tag: {v}"),
            Self::NestingTooDeep => write!(f, "Yjs v1 nesting depth exceeded limit"),
            Self::ZeroLengthStruct => write!(f, "Yjs v1 struct length must be > 0"),
            Self::ZeroCountBlock => write!(f, "Yjs v1 client block count must be > 0"),
            Self::DuplicateClient(c) => write!(f, "Yjs v1 duplicate client block: {c}"),
            Self::DuplicateStateVectorClient(c) => {
                write!(f, "Yjs v1 duplicate state vector client: {c}")
            }
            Self::InvalidSliceOffset => write!(f, "Yjs v1 invalid struct slice offset"),
        }
    }
}

impl std::error::Error for YjsV1Error {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct YjsId {
    pub client: u64,
    pub clock: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ItemParent {
    YKey(String),
    Id(YjsId),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum YjsTypeRef {
    Array,
    Map,
    Text,
    XmlElement(String),
    XmlFragment,
    XmlHook(String),
    XmlText,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ItemContent {
    Deleted(u64),
    Json(Vec<String>),
    Binary(Vec<u8>),
    String(String),
    Embed(String),
    Format { key: String, value_json: String },
    Type(YjsTypeRef),
    Any(Vec<Lib0Any>),
    Doc { guid: String, opts: Lib0Any },
}

impl ItemContent {
    pub(crate) fn ref_id(&self) -> u8 {
        match self {
            Self::Deleted(_) => CONTENT_REF_DELETED,
            Self::Json(_) => CONTENT_REF_JSON,
            Self::Binary(_) => CONTENT_REF_BINARY,
            Self::String(_) => CONTENT_REF_STRING,
            Self::Embed(_) => CONTENT_REF_EMBED,
            Self::Format { .. } => CONTENT_REF_FORMAT,
            Self::Type(_) => CONTENT_REF_TYPE,
            Self::Any(_) => CONTENT_REF_ANY,
            Self::Doc { .. } => CONTENT_REF_DOC,
        }
    }

    pub(crate) fn len(&self) -> u64 {
        match self {
            Self::Deleted(len) => *len,
            Self::Json(items) => items.len() as u64,
            Self::String(s) => s.encode_utf16().count() as u64,
            Self::Any(items) => items.len() as u64,
            Self::Binary(_)
            | Self::Embed(_)
            | Self::Format { .. }
            | Self::Type(_)
            | Self::Doc { .. } => 1,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct YjsItem {
    pub id: YjsId,
    pub origin: Option<YjsId>,
    pub right_origin: Option<YjsId>,
    pub parent: Option<ItemParent>,
    pub parent_sub: Option<String>,
    /// `yjs@13.6.33` `Item.write`는 `origin`/`rightOrigin`이 있어도 `parentSub !== null`이면
    /// `BIT_PARENT_SUB(0x20)`을 세팅한다(`parentSub` 문자열만 생략).
    /// 디코드 및 `offset == 0` 슬라이스 시 보존하고, `offset > 0` 슬라이스 시 `false`로 둔다.
    pub has_parent_sub_bit: bool,
    pub content: ItemContent,
}

impl YjsItem {
    pub fn len(&self) -> u64 {
        self.content.len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum YjsStruct {
    Item(YjsItem),
    Gc { id: YjsId, len: u64 },
    Skip { id: YjsId, len: u64 },
}

impl YjsStruct {
    pub fn id(&self) -> YjsId {
        match self {
            Self::Item(item) => item.id,
            Self::Gc { id, .. } | Self::Skip { id, .. } => *id,
        }
    }

    pub fn len(&self) -> u64 {
        match self {
            Self::Item(item) => item.len(),
            Self::Gc { len, .. } | Self::Skip { len, .. } => *len,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClientStructBlock {
    pub client: u64,
    pub structs: Vec<YjsStruct>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DeleteRange {
    pub clock: u64,
    pub len: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DeleteSet {
    pub clients: Vec<(u64, Vec<DeleteRange>)>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct YjsUpdate {
    pub clients: Vec<ClientStructBlock>,
    pub delete_set: DeleteSet,
}
