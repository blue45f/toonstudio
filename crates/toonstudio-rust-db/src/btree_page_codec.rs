#![forbid(unsafe_code)]
//! 4KiB B+Tree 리프·내부 노드 슬롯 오프셋 기반 바이너리 인코더/디코더 및 제로-할당 `partition_point` 탐색기.

use crate::storage_traits::{PageId, ToonDbError, PAGE_SIZE};

pub(crate) const BTREE_MAGIC: u16 = 0x4254;
pub const BTREE_PAGE_FORMAT_VERSION: u8 = 2;
pub(crate) const NODE_LEAF: u8 = 1;
pub(crate) const NODE_INTERNAL: u8 = 2;
pub(crate) const NODE_HEADER_SIZE: usize = 24;
pub(crate) const SLOT_ENTRY_BYTES: usize = 2;
pub(crate) const LEAF_CELL_HEADER_BYTES: usize = 12;
pub(crate) const INTERNAL_CELL_HEADER_BYTES: usize = 6;
pub(crate) const NODE_PAYLOAD_CAP: usize = PAGE_SIZE - NODE_HEADER_SIZE;
const MAX_LEAF_ENTRIES: usize = NODE_PAYLOAD_CAP / (SLOT_ENTRY_BYTES + LEAF_CELL_HEADER_BYTES);
const MAX_INTERNAL_ENTRIES: usize =
    NODE_PAYLOAD_CAP / (SLOT_ENTRY_BYTES + INTERNAL_CELL_HEADER_BYTES);

#[inline]
fn validate_page_format_version(buf: &[u8; PAGE_SIZE]) -> Result<(), ToonDbError> {
    let ver = buf[3];
    if ver != BTREE_PAGE_FORMAT_VERSION {
        return Err(ToonDbError::Corrupted {
            context: format!(
                "지원하지 않는 B+Tree 페이지 포맷 버전: {ver} (기대값: {BTREE_PAGE_FORMAT_VERSION})"
            ),
        });
    }
    Ok(())
}

#[inline]
pub(crate) fn read_u16_le(buf: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([buf[off], buf[off + 1]])
}

#[inline]
pub(crate) fn read_u32_le(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

#[inline]
fn leaf_key_at(buf: &[u8; PAGE_SIZE], off: usize, data_start: usize) -> Option<&[u8]> {
    if off < data_start || off + LEAF_CELL_HEADER_BYTES > PAGE_SIZE {
        return None;
    }
    let key_len = read_u16_le(buf, off) as usize;
    let key_start = off + LEAF_CELL_HEADER_BYTES;
    let key_end = key_start.checked_add(key_len)?;
    if key_end > PAGE_SIZE {
        return None;
    }
    Some(&buf[key_start..key_end])
}

#[inline]
fn internal_key_at(buf: &[u8; PAGE_SIZE], off: usize, data_start: usize) -> Option<&[u8]> {
    if off < data_start || off + INTERNAL_CELL_HEADER_BYTES > PAGE_SIZE {
        return None;
    }
    let key_len = read_u16_le(buf, off + 4) as usize;
    let key_start = off + INTERNAL_CELL_HEADER_BYTES;
    let key_end = key_start.checked_add(key_len)?;
    if key_end > PAGE_SIZE {
        return None;
    }
    Some(&buf[key_start..key_end])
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
        SLOT_ENTRY_BYTES + LEAF_CELL_HEADER_BYTES + self.key.len() + self.inline_val.len()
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

/// 인코딩된 내부 페이지의 슬롯 오프셋 배열에서 `partition_point` 이진 탐색으로 자식 인덱스와 페이지 ID를 찾는다.
pub(crate) fn find_child_index_and_page_in_internal_buf(
    buf: &[u8; PAGE_SIZE],
    key: &[u8],
) -> Result<(usize, PageId), ToonDbError> {
    let magic = read_u16_le(buf, 0);
    if magic != BTREE_MAGIC || buf[2] != NODE_INTERNAL {
        return Err(ToonDbError::Corrupted {
            context: format!("B+Tree 내부 페이지 헤더 오류: 0x{magic:04x}"),
        });
    }
    validate_page_format_version(buf)?;
    let count = read_u32_le(buf, 4) as usize;
    if count > MAX_INTERNAL_ENTRIES {
        return Err(ToonDbError::Corrupted {
            context: format!(
                "B+Tree 내부 항목 수가 페이지 상한({MAX_INTERNAL_ENTRIES})을 초과했습니다: {count}"
            ),
        });
    }
    let rightmost = read_u32_le(buf, 20);
    let data_start = NODE_HEADER_SIZE + count * SLOT_ENTRY_BYTES;
    let slots = buf[NODE_HEADER_SIZE..data_start].as_chunks::<2>().0;
    let mut corrupt = false;
    let child_idx = slots.partition_point(|slot| {
        let off = u16::from_le_bytes(*slot) as usize;
        let Some(sep_key) = internal_key_at(buf, off, data_start) else {
            corrupt = true;
            return false;
        };
        sep_key <= key
    });
    if corrupt {
        return Err(ToonDbError::Corrupted {
            context: "B+Tree 내부 노드 슬롯 오프셋 또는 키 범위가 손상되었습니다".into(),
        });
    }
    if child_idx == count {
        return Ok((child_idx, rightmost));
    }
    let off = u16::from_le_bytes(slots[child_idx]) as usize;
    if off < data_start || off + INTERNAL_CELL_HEADER_BYTES > PAGE_SIZE {
        return Err(ToonDbError::Corrupted {
            context: "B+Tree 내부 노드 자식 셀 오프셋이 페이지를 초과했습니다".into(),
        });
    }
    Ok((child_idx, read_u32_le(buf, off)))
}

pub(crate) fn find_child_in_internal_buf(
    buf: &[u8; PAGE_SIZE],
    key: &[u8],
) -> Result<PageId, ToonDbError> {
    find_child_index_and_page_in_internal_buf(buf, key).map(|(_, child)| child)
}

/// 인코딩된 리프 페이지의 슬롯 오프셋 배열에서 `partition_point` 이진 탐색으로 일치하는 단일 셀만 조회한다.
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
    validate_page_format_version(buf)?;
    let count = read_u32_le(buf, 4) as usize;
    if count > MAX_LEAF_ENTRIES {
        return Err(ToonDbError::Corrupted {
            context: format!(
                "B+Tree 리프 항목 수가 페이지 상한({MAX_LEAF_ENTRIES})을 초과했습니다: {count}"
            ),
        });
    }
    let data_start = NODE_HEADER_SIZE + count * SLOT_ENTRY_BYTES;
    let slots = buf[NODE_HEADER_SIZE..data_start].as_chunks::<2>().0;
    let mut corrupt = false;
    let idx = slots.partition_point(|slot| {
        let off = u16::from_le_bytes(*slot) as usize;
        let Some(entry_key) = leaf_key_at(buf, off, data_start) else {
            corrupt = true;
            return false;
        };
        entry_key < key
    });
    if corrupt {
        return Err(ToonDbError::Corrupted {
            context: "B+Tree 리프 슬롯 오프셋 또는 키 범위가 손상되었습니다".into(),
        });
    }
    if idx == count {
        return Ok(None);
    }
    let off = u16::from_le_bytes(slots[idx]) as usize;
    let Some(entry_key) = leaf_key_at(buf, off, data_start) else {
        return Err(ToonDbError::Corrupted {
            context: "B+Tree 리프 매칭 셀 오프셋이 손상되었습니다".into(),
        });
    };
    if entry_key != key {
        return Ok(None);
    }
    let total_val_len = read_u32_le(buf, off + 2);
    let inline_len = read_u16_le(buf, off + 6) as usize;
    let overflow_head = read_u32_le(buf, off + 8);
    let val_start = off + LEAF_CELL_HEADER_BYTES + entry_key.len();
    let val_end = val_start
        .checked_add(inline_len)
        .filter(|&end| end <= PAGE_SIZE)
        .ok_or_else(|| ToonDbError::Corrupted {
            context: "B+Tree 리프 셀 본문이 페이지를 초과했습니다".into(),
        })?;
    Ok(Some(BorrowedLeafEntry {
        inline_val: &buf[val_start..val_end],
        overflow_head,
        total_val_len,
    }))
}

/// 리프 페이지 버퍼에서 `partition_point`로 하한 셀로 직행한 뒤 범위 내 셀만 0-복사 슬라이스로 순회한다.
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
    validate_page_format_version(buf)?;
    let count = read_u32_le(buf, 4) as usize;
    if count > MAX_LEAF_ENTRIES {
        return Err(ToonDbError::Corrupted {
            context: format!(
                "B+Tree 리프 항목 수가 페이지 상한({MAX_LEAF_ENTRIES})을 초과했습니다: {count}"
            ),
        });
    }
    let next_leaf = read_u32_le(buf, 12);
    if count == 0 {
        return Ok((next_leaf, false));
    }
    let data_start = NODE_HEADER_SIZE + count * SLOT_ENTRY_BYTES;
    let slots = buf[NODE_HEADER_SIZE..data_start].as_chunks::<2>().0;
    let start_idx = if start_key.is_empty() {
        0
    } else {
        let first_off = u16::from_le_bytes(slots[0]) as usize;
        let Some(first_key) = leaf_key_at(buf, first_off, data_start) else {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 리프 첫 슬롯 오프셋 또는 키 범위가 손상되었습니다".into(),
            });
        };
        if first_key >= start_key {
            0
        } else {
            let mut corrupt = false;
            let idx = slots.partition_point(|slot| {
                let off = u16::from_le_bytes(*slot) as usize;
                let Some(entry_key) = leaf_key_at(buf, off, data_start) else {
                    corrupt = true;
                    return false;
                };
                entry_key < start_key
            });
            if corrupt {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 리프 범위 탐색 슬롯이 손상되었습니다".into(),
                });
            }
            idx
        }
    };
    for slot in &slots[start_idx..] {
        let off = u16::from_le_bytes(*slot) as usize;
        let Some(entry_key) = leaf_key_at(buf, off, data_start) else {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 리프 셀 오프셋 또는 키 범위가 손상되었습니다".into(),
            });
        };
        if prefix_filter.is_some_and(|p| !entry_key.starts_with(p))
            || end_exclusive.is_some_and(|end| entry_key >= end)
        {
            return Ok((next_leaf, true));
        }
        let total_val_len = read_u32_le(buf, off + 2);
        let inline_len = read_u16_le(buf, off + 6) as usize;
        let overflow_head = read_u32_le(buf, off + 8);
        let val_start = off + LEAF_CELL_HEADER_BYTES + entry_key.len();
        let val_end = val_start
            .checked_add(inline_len)
            .filter(|&end| end <= PAGE_SIZE)
            .ok_or_else(|| ToonDbError::Corrupted {
                context: "B+Tree 리프 셀 본문이 페이지를 초과했습니다".into(),
            })?;
        let entry = BorrowedLeafEntry {
            inline_val: &buf[val_start..val_end],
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
        validate_page_format_version(buf)?;
        let count = read_u32_le(buf, 4) as usize;
        if count > MAX_LEAF_ENTRIES {
            return Err(ToonDbError::Corrupted {
                context: format!(
                    "B+Tree 리프 항목 수가 페이지 상한({MAX_LEAF_ENTRIES})을 초과했습니다: {count}"
                ),
            });
        }
        let (parent, next_leaf, prev_leaf) = (
            read_u32_le(buf, 8),
            read_u32_le(buf, 12),
            read_u32_le(buf, 16),
        );
        let data_start = NODE_HEADER_SIZE + count * SLOT_ENTRY_BYTES;
        let slots = buf[NODE_HEADER_SIZE..data_start].as_chunks::<2>().0;
        let mut entries = Vec::with_capacity(count);
        for slot in slots {
            let off = u16::from_le_bytes(*slot) as usize;
            if off < data_start || off + LEAF_CELL_HEADER_BYTES > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 리프 셀 헤더가 페이지를 초과했습니다".into(),
                });
            }
            let key_len = read_u16_le(buf, off) as usize;
            let total_val_len = read_u32_le(buf, off + 2);
            let inline_len = read_u16_le(buf, off + 6) as usize;
            let overflow_head = read_u32_le(buf, off + 8);
            let key_start = off + LEAF_CELL_HEADER_BYTES;
            let val_start = key_start + key_len;
            let val_end = val_start
                .checked_add(inline_len)
                .filter(|&end| end <= PAGE_SIZE)
                .ok_or_else(|| ToonDbError::Corrupted {
                    context: "B+Tree 리프 셀 본문이 페이지를 초과했습니다".into(),
                })?;
            entries.push(LeafEntry {
                key: buf[key_start..val_start].to_vec(),
                inline_val: buf[val_start..val_end].to_vec(),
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
        buf[3] = BTREE_PAGE_FORMAT_VERSION;
        buf[4..8].copy_from_slice(&(self.entries.len() as u32).to_le_bytes());
        buf[8..12].copy_from_slice(&self.parent.to_le_bytes());
        buf[12..16].copy_from_slice(&self.next_leaf.to_le_bytes());
        buf[16..20].copy_from_slice(&self.prev_leaf.to_le_bytes());
        let data_start = NODE_HEADER_SIZE + self.entries.len() * SLOT_ENTRY_BYTES;
        if data_start > PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: "리프 페이지 슬롯 디렉터리 용량 초과".into(),
            });
        }
        let mut cursor = data_start;
        for (idx, entry) in self.entries.iter().enumerate() {
            let cell_len = LEAF_CELL_HEADER_BYTES + entry.key.len() + entry.inline_val.len();
            if cursor + cell_len > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "리프 페이지 인코딩 용량 초과".into(),
                });
            }
            let slot_off = NODE_HEADER_SIZE + idx * SLOT_ENTRY_BYTES;
            buf[slot_off..slot_off + 2].copy_from_slice(&(cursor as u16).to_le_bytes());
            buf[cursor..cursor + 2].copy_from_slice(&(entry.key.len() as u16).to_le_bytes());
            buf[cursor + 2..cursor + 6].copy_from_slice(&entry.total_val_len.to_le_bytes());
            buf[cursor + 6..cursor + 8]
                .copy_from_slice(&(entry.inline_val.len() as u16).to_le_bytes());
            buf[cursor + 8..cursor + 12].copy_from_slice(&entry.overflow_head.to_le_bytes());
            cursor += LEAF_CELL_HEADER_BYTES;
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
    #[inline]
    pub(crate) fn key_encoded_len(key: &[u8]) -> usize {
        SLOT_ENTRY_BYTES + INTERNAL_CELL_HEADER_BYTES + key.len()
    }

    pub(crate) fn decode(buf: &[u8; PAGE_SIZE]) -> Result<Self, ToonDbError> {
        if read_u16_le(buf, 0) != BTREE_MAGIC || buf[2] != NODE_INTERNAL {
            return Err(ToonDbError::Corrupted {
                context: "B+Tree 내부 페이지 매직 또는 노드 유형이 손상되었습니다".into(),
            });
        }
        validate_page_format_version(buf)?;
        let count = read_u32_le(buf, 4) as usize;
        if count > MAX_INTERNAL_ENTRIES {
            return Err(ToonDbError::Corrupted {
                context: format!(
                    "B+Tree 내부 항목 수가 페이지 상한({MAX_INTERNAL_ENTRIES})을 초과했습니다: {count}"
                ),
            });
        }
        let parent = read_u32_le(buf, 8);
        let rightmost = read_u32_le(buf, 20);
        let data_start = NODE_HEADER_SIZE + count * SLOT_ENTRY_BYTES;
        let slots = buf[NODE_HEADER_SIZE..data_start].as_chunks::<2>().0;
        let mut keys = Vec::with_capacity(count);
        let mut children = Vec::with_capacity(count + 1);
        for slot in slots {
            let off = u16::from_le_bytes(*slot) as usize;
            if off < data_start || off + INTERNAL_CELL_HEADER_BYTES > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 내부 노드 헤더 초과".into(),
                });
            }
            let child = read_u32_le(buf, off);
            let key_len = read_u16_le(buf, off + 4) as usize;
            let key_start = off + INTERNAL_CELL_HEADER_BYTES;
            let key_end = key_start
                .checked_add(key_len)
                .filter(|&end| end <= PAGE_SIZE)
                .ok_or_else(|| ToonDbError::Corrupted {
                    context: "B+Tree 내부 키 본문 초과".into(),
                })?;
            children.push(child);
            keys.push(buf[key_start..key_end].to_vec());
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
        buf[3] = BTREE_PAGE_FORMAT_VERSION;
        buf[4..8].copy_from_slice(&(self.keys.len() as u32).to_le_bytes());
        buf[8..12].copy_from_slice(&self.parent.to_le_bytes());
        let rightmost = *self.children.last().unwrap_or(&0);
        buf[20..24].copy_from_slice(&rightmost.to_le_bytes());
        let data_start = NODE_HEADER_SIZE + self.keys.len() * SLOT_ENTRY_BYTES;
        if data_start > PAGE_SIZE {
            return Err(ToonDbError::Corrupted {
                context: "내부 노드 슬롯 디렉터리 용량 초과".into(),
            });
        }
        let mut cursor = data_start;
        for (idx, key) in self.keys.iter().enumerate() {
            let cell_len = INTERNAL_CELL_HEADER_BYTES + key.len();
            if cursor + cell_len > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "내부 노드 인코딩 용량 초과".into(),
                });
            }
            let slot_off = NODE_HEADER_SIZE + idx * SLOT_ENTRY_BYTES;
            buf[slot_off..slot_off + 2].copy_from_slice(&(cursor as u16).to_le_bytes());
            let child = self.children[idx];
            buf[cursor..cursor + 4].copy_from_slice(&child.to_le_bytes());
            buf[cursor + 4..cursor + 6].copy_from_slice(&(key.len() as u16).to_le_bytes());
            cursor += INTERNAL_CELL_HEADER_BYTES;
            buf[cursor..cursor + key.len()].copy_from_slice(key);
            cursor += key.len();
        }
        Ok(buf)
    }

    pub(crate) fn payload_bytes(&self) -> usize {
        self.keys
            .iter()
            .map(|k| Self::key_encoded_len(k))
            .sum()
    }
}
