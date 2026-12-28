#![forbid(unsafe_code)]
//! MVCC 행 키 스택 인라인 버퍼(`SmallRowKey`) 및 테이블명 제로-할당 정규화 도우미.

use std::borrow::Cow;
use std::cmp::Ordering;
use std::hash::{Hash, Hasher};
use std::ops::Deref;

/// 스택 인라인 버퍼 최대 바이트 길이 (`"r\x00"` 2B 프리픽스 포함 `<= 128B` 키는 힙 할당 0회).
pub const SMALL_ROW_KEY_INLINE_CAP: usize = 128;

/// MVCC 테이블 행 B+Tree 키 프리픽스.
pub const ROW_KEY_PREFIX: &[u8; 2] = b"r\x00";

/// 포인트 조회·인덱스 프로브 시 힙 할당 없이 행 키(`r\x00` + PK)를 조립하는 스택 우선 바이트 버퍼.
///
/// 인코딩된 총 길이가 `<= 128 B`이면 `[u8; 128]` 스택 버퍼에 저장하고,
/// `> 128 B`인 대형 복합/텍스트 기본 키에 한해서만 `Vec<u8>` 힙 폴백을 사용한다.
#[derive(Debug, Clone)]
pub enum SmallRowKey {
    Inline {
        buf: [u8; SMALL_ROW_KEY_INLINE_CAP],
        len: u8,
    },
    Heap(Vec<u8>),
}

impl SmallRowKey {
    /// 기본 키 바이트(`pk_bytes`)에 `r\x00` 프리픽스를 결합한 행 키를 생성한다.
    #[inline]
    pub fn for_pk(pk_bytes: &[u8]) -> Self {
        Self::from_prefix_and_bytes(ROW_KEY_PREFIX, pk_bytes)
    }

    /// 테이블 전체 행 범위 시작 키(`r\x00`)를 힙 할당 없이 반환한다.
    #[inline]
    pub fn row_prefix() -> Self {
        Self::from_prefix_and_bytes(ROW_KEY_PREFIX, &[])
    }

    /// 임의 프리픽스와 바이트 슬라이스를 결합한다 (`prefix.len() + suffix.len() <= 128`이면 스택 인라인).
    #[inline]
    pub fn from_prefix_and_bytes(prefix: &[u8], suffix: &[u8]) -> Self {
        let total = prefix.len().saturating_add(suffix.len());
        if total <= SMALL_ROW_KEY_INLINE_CAP {
            let mut buf = [0u8; SMALL_ROW_KEY_INLINE_CAP];
            buf[..prefix.len()].copy_from_slice(prefix);
            buf[prefix.len()..total].copy_from_slice(suffix);
            Self::Inline {
                buf,
                len: total as u8,
            }
        } else {
            let mut out = Vec::with_capacity(total);
            out.extend_from_slice(prefix);
            out.extend_from_slice(suffix);
            Self::Heap(out)
        }
    }

    #[inline]
    pub fn as_slice(&self) -> &[u8] {
        match self {
            Self::Inline { buf, len } => &buf[..usize::from(*len)],
            Self::Heap(vec) => vec.as_slice(),
        }
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.as_slice().len()
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// 스택 인라인 버퍼를 사용 중이면 `true`, 힙 폴백이면 `false`.
    #[inline]
    pub fn is_inline(&self) -> bool {
        matches!(self, Self::Inline { .. })
    }

    /// 소유 `Vec<u8>`로 변환한다 (`Heap` 변형은 재할당 없이 이동한다).
    #[inline]
    pub fn into_vec(self) -> Vec<u8> {
        match self {
            Self::Inline { buf, len } => buf[..usize::from(len)].to_vec(),
            Self::Heap(vec) => vec,
        }
    }
}

impl Deref for SmallRowKey {
    type Target = [u8];

    #[inline]
    fn deref(&self) -> &Self::Target {
        self.as_slice()
    }
}

impl AsRef<[u8]> for SmallRowKey {
    #[inline]
    fn as_ref(&self) -> &[u8] {
        self.as_slice()
    }
}

impl PartialEq for SmallRowKey {
    #[inline]
    fn eq(&self, other: &Self) -> bool {
        self.as_slice() == other.as_slice()
    }
}

impl Eq for SmallRowKey {}

impl PartialEq<[u8]> for SmallRowKey {
    #[inline]
    fn eq(&self, other: &[u8]) -> bool {
        self.as_slice() == other
    }
}

impl PartialEq<Vec<u8>> for SmallRowKey {
    #[inline]
    fn eq(&self, other: &Vec<u8>) -> bool {
        self.as_slice() == other.as_slice()
    }
}

impl PartialOrd for SmallRowKey {
    #[inline]
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for SmallRowKey {
    #[inline]
    fn cmp(&self, other: &Self) -> Ordering {
        self.as_slice().cmp(other.as_slice())
    }
}

impl Hash for SmallRowKey {
    #[inline]
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.as_slice().hash(state);
    }
}

/// 이미 ASCII 소문자인 테이블명은 힙 할당 없이 빌려 쓰고, 대문자가 포함된 경우에만 소문자 `String`을 할당한다.
#[inline]
pub(crate) fn normalize_table_name(name: &str) -> Cow<'_, str> {
    if name.bytes().any(|b| b.is_ascii_uppercase()) {
        Cow::Owned(name.to_ascii_lowercase())
    } else {
        Cow::Borrowed(name)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reference_row_key(pk_bytes: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(2 + pk_bytes.len());
        out.extend_from_slice(ROW_KEY_PREFIX);
        out.extend_from_slice(pk_bytes);
        out
    }

    #[test]
    fn small_row_key_inline_boundary_and_heap_overflow_match_reference() {
        for pk_len in [0usize, 1, 16, 64, 125, 126, 127, 128, 256, 510] {
            let pk: Vec<u8> = (0..pk_len).map(|i| ((i * 31 + 7) & 0xFF) as u8).collect();
            let key = SmallRowKey::for_pk(&pk);
            let expected = reference_row_key(&pk);
            assert_eq!(key.as_slice(), expected.as_slice());
            assert_eq!(key.len(), expected.len());
            assert_eq!(key.is_inline(), 2 + pk_len <= SMALL_ROW_KEY_INLINE_CAP);
            assert_eq!(key.clone().into_vec(), expected);
        }

        let prefix = SmallRowKey::row_prefix();
        assert!(prefix.is_inline());
        assert_eq!(prefix.as_slice(), b"r\x00");
    }

    #[test]
    fn normalize_table_name_borrows_lowercase_and_owns_uppercase() {
        assert!(matches!(normalize_table_name("users_01"), Cow::Borrowed("users_01")));
        assert!(matches!(
            normalize_table_name("Users_01"),
            Cow::Owned(ref s) if s == "users_01"
        ));
    }
}
