#![forbid(unsafe_code)]
//! 4KiB B+Tree 리프·내부 노드 바이너리 인코더/디코더 및 제로-할당 인플레이스 셀 탐색기.

use crate::storage_traits::{PageId, ToonDbError, PAGE_SIZE};
use std::cmp::Ordering;

pub(crate) const BTREE_MAGIC: u16 = 0x4254;
pub(crate) const NODE_LEAF: u8 = 1;
pub(crate) const NODE_INTERNAL: u8 = 2;
pub(crate) const NODE_HEADER_SIZE: usize = 24;
pub(crate) const NODE_PAYLOAD_CAP: usize = PAGE_SIZE - NODE_HEADER_SIZE;

#[inline]
pub(crate) fn read_u16_le(buf: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([buf[off], buf[off + 1]])
}

#[inline]
pub(crate) fn read_u32_le(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

pub(crate) struct BorrowedLeafEntry<'a> {
    pub inline_val: &'a [u8],
    pub overflow_head: PageId,
    pub total_val_len: u32,
}

/// B+Tree 리프 페이지 엔트리 (오버플로 페이지 체인 지원).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeafEntry {
    pub key: Vec<u8>,
    pub inline_val: Vec<u8>,
    pub overflow_head: PageId,
    pub total_val_len: u32,
}

impl LeafEntry {
    pub(crate) fn encoded_len(&self) -> usize {
        12 + self.key.len() + self.inline_val.len()
    }
}

#[derive(Debug, Clone)]
pub(crate) struct LeafPage {
    pub parent: PageId,
    pub next_leaf: PageId,
    pub prev_leaf: PageId,
    pub entries: Vec<LeafEntry>,
}

#[derive(Debug, Clone)]
pub(crate) struct InternalPage {
    pub parent: PageId,
    pub keys: Vec<Vec<u8>>,
    pub children: Vec<PageId>,
}

pub(crate) enum DecodedNode {
    Leaf(LeafPage),
    Internal(InternalPage),
}

pub(crate) fn find_child_in_internal_buf(
    buf: &[u8; PAGE_SIZE],
    key: &[u8],
) -> Result<PageId, ToonDbError> {
    let count = read_u32_le(buf, 4) as usize;
    let max_entries = (PAGE_SIZE - NODE_HEADER_SIZE) / 6;
    if count > max_entries {
        return Err(ToonDbError::Corrupted {
            context: format!(
                "B+Tree 내부 항목 수가 페이지 상한({max_entries})을 초과했습니다: {count}"
            ),
        });
    }
    let rightmost = read_u32_le(buf, 20);
    let mut cursor = NODE_HEADER_SIZE;
    for _ in 0..count {
        if cursor + 6 > PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 내부 노드 헤더 초과".into(),
            });
        }
        let child = read_u32_le(buf, cursor);
        let key_len = read_u16_le(buf, cursor + 4) as usize;
        cursor += 6;
        if cursor + key_len > PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 내부 키 본문 초과".into(),
            });
        }
        if key < &buf[cursor..cursor + key_len] {
            return Ok(child);
        }
        cursor += key_len;
    }
    Ok(rightmost)
}

pub(crate) fn find_entry_in_leaf_buf<'a>(
    buf: &'a [u8; PAGE_SIZE],
    key: &[u8],
) -> Result<Option<BorrowedLeafEntry<'a>>, ToonDbError> {
    let magic = read_u16_le(buf, 0);
    if magic != BTREE_MAGIC || buf[2] != NODE_LEAF {
        return Err(ToonDbError::Corrupted {
            context: format!("B+Tree 리프 페이지 헤더 오류: 0x{magic:04x}"),
        });
    }
    let count = read_u32_le(buf, 4) as usize;
    let max_entries = (PAGE_SIZE - NODE_HEADER_SIZE) / 12;
    if count > max_entries {
        return Err(ToonDbError::Corrupted {
            context: format!(
                "B+Tree 리프 항목 수가 페이지 상한({max_entries})을 초과했습니다: {count}"
            ),
        });
    }
    let mut cursor = NODE_HEADER_SIZE;
    for _ in 0..count {
        if cursor + 12 > PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 리프 셀 헤더가 페이지를 초과했습니다".into(),
            });
        }
        let key_len = read_u16_le(buf, cursor) as usize;
        let total_val_len = read_u32_le(buf, cursor + 2);
        let inline_len = read_u16_le(buf, cursor + 6) as usize;
        let overflow_head = read_u32_le(buf, cursor + 8);
        cursor += 12;
        if cursor + key_len + inline_len > PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 리프 셀 본문이 페이지를 초과했습니다".into(),
            });
        }
        let entry_key = &buf[cursor..cursor + key_len];
        cursor += key_len;
        let inline_val = &buf[cursor..cursor + inline_len];
        cursor += inline_len;
        match entry_key.cmp(key) {
            Ordering::Equal => {
                return Ok(Some(BorrowedLeafEntry {
                    inline_val,
                    overflow_head,
                    total_val_len,
                }));
            }
            Ordering::Greater => return Ok(None),
            Ordering::Less => {}
        }
    }
    Ok(None)
}

/// 리프 페이지 버퍼에서 범위 내 셀만 0-복사 슬라이스로 순회한다 (범위 밖 키/값 할당 0회).
pub(crate) fn visit_leaf_entries_in_buf<'a>(
    buf: &'a [u8; PAGE_SIZE],
    start_key: &[u8],
    end_exclusive: Option<&[u8]>,
    prefix_filter: Option<&[u8]>,
    mut visit: impl FnMut(&'a [u8], BorrowedLeafEntry<'a>) -> Result<bool, ToonDbError>,
) -> Result<(PageId, bool), ToonDbError> {
    let magic = read_u16_le(buf, 0);
    if magic != BTREE_MAGIC || buf[2] != NODE_LEAF {
        return Err(ToonDbError::Corrupted {
            context: format!("B+Tree 리프 페이지 헤더 오류: 0x{magic:04x}"),
        });
    }
    let count = read_u32_le(buf, 4) as usize;
    let max_entries = (PAGE_SIZE - NODE_HEADER_SIZE) / 12;
    if count > max_entries {
        return Err(ToonDbError::Corrupted {
            context: format!(
                "B+Tree 리프 항목 수가 페이지 상한({max_entries})을 초과했습니다: {count}"
            ),
        });
    }
    let next_leaf = read_u32_le(buf, 12);
    let mut cursor = NODE_HEADER_SIZE;
    for _ in 0..count {
        if cursor + 12 > PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 리프 셀 헤더가 페이지를 초과했습니다".into(),
            });
        }
        let key_len = read_u16_le(buf, cursor) as usize;
        let total_val_len = read_u32_le(buf, cursor + 2);
        let inline_len = read_u16_le(buf, cursor + 6) as usize;
        let overflow_head = read_u32_le(buf, cursor + 8);
        cursor += 12;
        if cursor + key_len + inline_len > PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 리프 셀 본문이 페이지를 초과했습니다".into(),
            });
        }
        let entry_key = &buf[cursor..cursor + key_len];
        cursor += key_len;
        let inline_val = &buf[cursor..cursor + inline_len];
        cursor += inline_len;
        if entry_key < start_key {
            continue;
        }
        if prefix_filter.is_some_and(|p| !entry_key.starts_with(p))
            || end_exclusive.is_some_and(|end| entry_key >= end)
        {
            return Ok((next_leaf, true));
        }
        let entry = BorrowedLeafEntry {
            inline_val,
            overflow_head,
            total_val_len,
        };
        if !visit(entry_key, entry)? {
            return Ok((next_leaf, true));
        }
    }
    Ok((next_leaf, false))
}

impl LeafPage {
    pub(crate) fn decode(buf: &[u8; PAGE_SIZE]) -> Result<Self, ToonDbError> {
        if read_u16_le(buf, 0) != BTREE_MAGIC || buf[2] != NODE_LEAF {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 리프 페이지 매직 또는 노드 유형이 손상되었습니다".into(),
            });
        }
        let count = read_u32_le(buf, 4) as usize;
        let max_entries = (PAGE_SIZE - NODE_HEADER_SIZE) / 12;
        if count > max_entries {
            return Err(ToonDbError::Corrupted {
                context: format!(
                    "B+Tree 리프 항목 수가 페이지 상한({max_entries})을 초과했습니다: {count}"
                ),
            });
        }
        let (parent, next_leaf, prev_leaf) = (
            read_u32_le(buf, 8),
            read_u32_le(buf, 12),
            read_u32_le(buf, 16),
        );
        let mut cursor = NODE_HEADER_SIZE;
        let mut entries = Vec::with_capacity(count);
        for _ in 0..count {
            if cursor + 12 > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 리프 셀 헤더가 페이지를 초과했습니다".into(),
                });
            }
            let key_len = read_u16_le(buf, cursor) as usize;
            let total_val_len = read_u32_le(buf, cursor + 2);
            let inline_len = read_u16_le(buf, cursor + 6) as usize;
            let overflow_head = read_u32_le(buf, cursor + 8);
            cursor += 12;
            if cursor + key_len + inline_len > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 리프 셀 본문이 페이지를 초과했습니다".into(),
                });
            }
            let key = buf[cursor..cursor + key_len].to_vec();
            cursor += key_len;
            let inline_val = buf[cursor..cursor + inline_len].to_vec();
            cursor += inline_len;
            entries.push(LeafEntry {
                key,
                inline_val,
                overflow_head,
                total_val_len,
            });
        }
        Ok(Self {
            parent,
            next_leaf,
            prev_leaf,
            entries,
        })
    }

    pub(crate) fn encode(&self) -> Result<[u8; PAGE_SIZE], ToonDbError> {
        let mut buf = [0u8; PAGE_SIZE];
        buf[0..2].copy_from_slice(&BTREE_MAGIC.to_le_bytes());
        buf[2] = NODE_LEAF;
        buf[4..8].copy_from_slice(&(self.entries.len() as u32).to_le_bytes());
        buf[8..12].copy_from_slice(&self.parent.to_le_bytes());
        buf[12..16].copy_from_slice(&self.next_leaf.to_le_bytes());
        buf[16..20].copy_from_slice(&self.prev_leaf.to_le_bytes());
        let mut cursor = NODE_HEADER_SIZE;
        for entry in &self.entries {
            let need = entry.encoded_len();
            if cursor + need > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "리프 페이지 인코딩 용량 초과".into(),
                });
            }
            buf[cursor..cursor + 2].copy_from_slice(&(entry.key.len() as u16).to_le_bytes());
            buf[cursor + 2..cursor + 6].copy_from_slice(&entry.total_val_len.to_le_bytes());
            buf[cursor + 6..cursor + 8]
                .copy_from_slice(&(entry.inline_val.len() as u16).to_le_bytes());
            buf[cursor + 8..cursor + 12].copy_from_slice(&entry.overflow_head.to_le_bytes());
            cursor += 12;
            buf[cursor..cursor + entry.key.len()].copy_from_slice(&entry.key);
            cursor += entry.key.len();
            buf[cursor..cursor + entry.inline_val.len()].copy_from_slice(&entry.inline_val);
            cursor += entry.inline_val.len();
        }
        Ok(buf)
    }

    pub(crate) fn payload_bytes(&self) -> usize {
        self.entries.iter().map(LeafEntry::encoded_len).sum()
    }
}

impl InternalPage {
    pub(crate) fn decode(buf: &[u8; PAGE_SIZE]) -> Result<Self, ToonDbError> {
        if read_u16_le(buf, 0) != BTREE_MAGIC || buf[2] != NODE_INTERNAL {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 내부 페이지 매직 또는 노드 유형이 손상되었습니다".into(),
            });
        }
        let count = read_u32_le(buf, 4) as usize;
        let max_entries = (PAGE_SIZE - NODE_HEADER_SIZE) / 6;
        if count > max_entries {
            return Err(ToonDbError::Corrupted {
                context: format!(
                    "B+Tree 내부 항목 수가 페이지 상한({max_entries})을 초과했습니다: {count}"
                ),
            });
        }
        let parent = read_u32_le(buf, 8);
        let rightmost = read_u32_le(buf, 20);
        let mut cursor = NODE_HEADER_SIZE;
        let mut keys = Vec::with_capacity(count);
        let mut children = Vec::with_capacity(count + 1);
        for _ in 0..count {
            if cursor + 6 > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 내부 노드 헤더 초과".into(),
                });
            }
            let child = read_u32_le(buf, cursor);
            let key_len = read_u16_le(buf, cursor + 4) as usize;
            cursor += 6;
            if cursor + key_len > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 내부 키 본문 초과".into(),
                });
            }
            children.push(child);
            keys.push(buf[cursor..cursor + key_len].to_vec());
            cursor += key_len;
        }
        children.push(rightmost);
        Ok(Self {
            parent,
            keys,
            children,
        })
    }

    pub(crate) fn encode(&self) -> Result<[u8; PAGE_SIZE], ToonDbError> {
        let mut buf = [0u8; PAGE_SIZE];
        buf[0..2].copy_from_slice(&BTREE_MAGIC.to_le_bytes());
        buf[2] = NODE_INTERNAL;
        buf[4..8].copy_from_slice(&(self.keys.len() as u32).to_le_bytes());
        buf[8..12].copy_from_slice(&self.parent.to_le_bytes());
        let rightmost = *self.children.last().unwrap_or(&0);
        buf[20..24].copy_from_slice(&rightmost.to_le_bytes());
        let mut cursor = NODE_HEADER_SIZE;
        for (idx, key) in self.keys.iter().enumerate() {
            let need = 6 + key.len();
            if cursor + need > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "내부 노드 인코딩 용량 초과".into(),
                });
            }
            let child = self.children[idx];
            buf[cursor..cursor + 4].copy_from_slice(&child.to_le_bytes());
            buf[cursor + 4..cursor + 6].copy_from_slice(&(key.len() as u16).to_le_bytes());
            cursor += 6;
            buf[cursor..cursor + key.len()].copy_from_slice(key);
            cursor += key.len();
        }
        Ok(buf)
    }

    pub(crate) fn payload_bytes(&self) -> usize {
        self.keys.iter().map(|k| 6 + k.len()).sum()
    }
}

pub(crate) fn decode_node(buf: &[u8; PAGE_SIZE]) -> Result<DecodedNode, ToonDbError> {
    let magic = read_u16_le(buf, 0);
    if magic != BTREE_MAGIC {
        return Err(ToonDbError::Corrupted {
            context: format!("B+Tree 페이지 매직 불일치: 0x{magic:04x}"),
        });
    }
    match buf[2] {
        NODE_LEAF => Ok(DecodedNode::Leaf(LeafPage::decode(buf)?)),
        NODE_INTERNAL => Ok(DecodedNode::Internal(InternalPage::decode(buf)?)),
        other => Err(ToonDbError::Corrupted {
            context: format!("알 수 없는 B+Tree 노드 타입: {other}"),
        }),
    }
}
