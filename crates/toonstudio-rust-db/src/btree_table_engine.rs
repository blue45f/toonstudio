#![forbid(unsafe_code)]
//! 4KiB 페이지 기반 B+Tree 엔진, 오버플로 체인, ACID 트랜잭션, MVCC 스냅샷 격리(`xmin`/`xmax`).

use crate::pager_buffer::PagerBufferPool;
use crate::storage_traits::{BTreeCursor, PageDevice, PageId, ToonDbError, PAGE_SIZE};

const BTREE_MAGIC: u16 = 0x4254;
const NODE_LEAF: u8 = 1;
const NODE_INTERNAL: u8 = 2;
const NODE_HEADER_SIZE: usize = 24;
const NODE_PAYLOAD_CAP: usize = PAGE_SIZE - NODE_HEADER_SIZE;
const OVERFLOW_MAGIC: u32 = 0x4F56_464C;
const OVERFLOW_HEADER_SIZE: usize = 12;
const OVERFLOW_CHUNK_CAP: usize = PAGE_SIZE - OVERFLOW_HEADER_SIZE;
const MAX_KEY_BYTES: usize = 512;
const MAX_INLINE_ENTRY_BYTES: usize = 900;

/// B+Tree 리프 페이지 엔트리 (오버플로 페이지 체인 지원).
#[derive(Debug, Clone, PartialEq, Eq)]
struct LeafEntry {
    key: Vec<u8>,
    inline_val: Vec<u8>,
    overflow_head: PageId,
    total_val_len: u32,
}

impl LeafEntry {
    fn encoded_len(&self) -> usize {
        12 + self.key.len() + self.inline_val.len()
    }
}

#[derive(Debug, Clone)]
struct LeafPage {
    parent: PageId,
    next_leaf: PageId,
    prev_leaf: PageId,
    entries: Vec<LeafEntry>,
}

#[derive(Debug, Clone)]
struct InternalPage {
    parent: PageId,
    keys: Vec<Vec<u8>>,
    children: Vec<PageId>,
}

enum DecodedNode {
    Leaf(LeafPage),
    Internal(InternalPage),
}
impl LeafPage {
    fn decode(buf: &[u8; PAGE_SIZE]) -> Result<Self, ToonDbError> {
        let count = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]) as usize;
        let max_entries = (PAGE_SIZE - NODE_HEADER_SIZE) / 12;
        if count > max_entries {
            return Err(ToonDbError::Corrupted {
                context: format!(
                    "B+Tree 리프 항목 수가 페이지 상한({max_entries})을 초과했습니다: {count}"
                ),
            });
        }
        let parent = u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]);
        let next_leaf = u32::from_le_bytes([buf[12], buf[13], buf[14], buf[15]]);
        let prev_leaf = u32::from_le_bytes([buf[16], buf[17], buf[18], buf[19]]);
        let mut cursor = NODE_HEADER_SIZE;
        let mut entries = Vec::with_capacity(count);
        for _ in 0..count {
            if cursor + 12 > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 리프 셀 헤더가 페이지를 초과했습니다".into(),
                });
            }
            let key_len = u16::from_le_bytes([buf[cursor], buf[cursor + 1]]) as usize;
            let total_val_len = u32::from_le_bytes([
                buf[cursor + 2],
                buf[cursor + 3],
                buf[cursor + 4],
                buf[cursor + 5],
            ]);
            let inline_len = u16::from_le_bytes([buf[cursor + 6], buf[cursor + 7]]) as usize;
            let overflow_head = u32::from_le_bytes([
                buf[cursor + 8],
                buf[cursor + 9],
                buf[cursor + 10],
                buf[cursor + 11],
            ]);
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
}
impl LeafPage {
    fn encode(&self) -> Result<[u8; PAGE_SIZE], ToonDbError> {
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

    fn payload_bytes(&self) -> usize {
        self.entries.iter().map(LeafEntry::encoded_len).sum()
    }
}
impl InternalPage {
    fn decode(buf: &[u8; PAGE_SIZE]) -> Result<Self, ToonDbError> {
        let count = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]) as usize;
        let max_entries = (PAGE_SIZE - NODE_HEADER_SIZE) / 6;
        if count > max_entries {
            return Err(ToonDbError::Corrupted {
                context: format!(
                    "B+Tree 내부 항목 수가 페이지 상한({max_entries})을 초과했습니다: {count}"
                ),
            });
        }
        let parent = u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]);
        let rightmost = u32::from_le_bytes([buf[20], buf[21], buf[22], buf[23]]);
        let mut cursor = NODE_HEADER_SIZE;
        let mut keys = Vec::with_capacity(count);
        let mut children = Vec::with_capacity(count + 1);
        for _ in 0..count {
            if cursor + 6 > PAGE_SIZE {
                return Err(ToonDbError::Corrupted {
                    context: "B+Tree 내부 노드 헤더 초과".into(),
                });
            }
            let child = u32::from_le_bytes([
                buf[cursor],
                buf[cursor + 1],
                buf[cursor + 2],
                buf[cursor + 3],
            ]);
            let key_len = u16::from_le_bytes([buf[cursor + 4], buf[cursor + 5]]) as usize;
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

    fn encode(&self) -> Result<[u8; PAGE_SIZE], ToonDbError> {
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

    fn payload_bytes(&self) -> usize {
        self.keys.iter().map(|k| 6 + k.len()).sum()
    }
}
fn decode_node(buf: &[u8; PAGE_SIZE]) -> Result<DecodedNode, ToonDbError> {
    let magic = u16::from_le_bytes([buf[0], buf[1]]);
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

fn write_overflow_chain<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    data: &[u8],
) -> Result<PageId, ToonDbError> {
    let chunks: Vec<&[u8]> = data.chunks(OVERFLOW_CHUNK_CAP).collect();
    let mut next_page = 0u32;
    for chunk in chunks.into_iter().rev() {
        let page_id = pager.allocate_page()?;
        let mut buf = [0u8; PAGE_SIZE];
        buf[0..4].copy_from_slice(&OVERFLOW_MAGIC.to_le_bytes());
        buf[4..8].copy_from_slice(&next_page.to_le_bytes());
        buf[8..12].copy_from_slice(&(chunk.len() as u32).to_le_bytes());
        buf[OVERFLOW_HEADER_SIZE..OVERFLOW_HEADER_SIZE + chunk.len()].copy_from_slice(chunk);
        pager.write_page(page_id, &buf)?;
        next_page = page_id;
    }
    Ok(next_page)
}

const MAX_OVERFLOW_VALUE_BYTES: usize = 64 * 1024 * 1024;

fn read_overflow_chain<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    mut head: PageId,
    expected_len: usize,
) -> Result<Vec<u8>, ToonDbError> {
    if expected_len > MAX_OVERFLOW_VALUE_BYTES {
        return Err(ToonDbError::Corrupted {
            context: format!("오버플로 값 길이({expected_len})가 최대 허용치({MAX_OVERFLOW_VALUE_BYTES})를 초과했습니다"),
        });
    }
    let mut out = Vec::with_capacity(expected_len.min(65_536));
    let mut hops = 0usize;
    while head != 0 {
        hops += 1;
        if hops > 65_536 {
            return Err(ToonDbError::Corrupted {
                context: "오버플로 체인 순환 참조".into(),
            });
        }
        let buf = pager.read_page(head)?;
        let magic = u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]);
        if magic != OVERFLOW_MAGIC {
            return Err(ToonDbError::Corrupted {
                context: format!("오버플로 페이지 매직 오류: page_id={head}"),
            });
        }
        let next_page = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]);
        let chunk_len = u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]) as usize;
        if chunk_len > OVERFLOW_CHUNK_CAP {
            return Err(ToonDbError::Corrupted {
                context: "오버플로 청크 길이 초과".into(),
            });
        }
        if out.len().saturating_add(chunk_len) > MAX_OVERFLOW_VALUE_BYTES {
            return Err(ToonDbError::Corrupted {
                context: "누적 오버플로 체인 길이가 최대 허용치를 초과했습니다".into(),
            });
        }
        out.extend_from_slice(&buf[OVERFLOW_HEADER_SIZE..OVERFLOW_HEADER_SIZE + chunk_len]);
        head = next_page;
    }
    Ok(out)
}
fn free_overflow_chain<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    mut head: PageId,
) -> Result<(), ToonDbError> {
    let mut hops = 0usize;
    while head != 0 {
        hops += 1;
        if hops > 65_536 {
            return Err(ToonDbError::Corrupted {
                context: "오버플로 해제 체인 순환 참조".into(),
            });
        }
        let buf = pager.read_page(head)?;
        let next_page = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]);
        pager.free_page(head)?;
        head = next_page;
    }
    Ok(())
}

fn make_leaf_entry<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    key: Vec<u8>,
    val: &[u8],
) -> Result<LeafEntry, ToonDbError> {
    if key.len() > MAX_KEY_BYTES {
        return Err(ToonDbError::ConstraintViolation(format!(
            "B+Tree 키 길이({})가 최대치({})를 초과했습니다",
            key.len(),
            MAX_KEY_BYTES
        )));
    }
    if 12 + key.len() + val.len() <= MAX_INLINE_ENTRY_BYTES {
        return Ok(LeafEntry {
            key,
            inline_val: val.to_vec(),
            overflow_head: 0,
            total_val_len: val.len() as u32,
        });
    }
    let overflow_head = write_overflow_chain(pager, val)?;
    Ok(LeafEntry {
        key,
        inline_val: Vec::new(),
        overflow_head,
        total_val_len: val.len() as u32,
    })
}

fn read_leaf_value<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    entry: &LeafEntry,
) -> Result<Vec<u8>, ToonDbError> {
    if entry.overflow_head == 0 {
        return Ok(entry.inline_val.clone());
    }
    read_overflow_chain(pager, entry.overflow_head, entry.total_val_len as usize)
}
/// 페이지 기반 B+Tree 인덱스 (오버플로 체인 + 리프 링크드 리스트 커서 지원).
pub struct PagedBTree;

enum InsertOutcome {
    Done,
    Split {
        sep_key: Vec<u8>,
        right_page: PageId,
    },
}

impl PagedBTree {
    pub fn create_empty<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
    ) -> Result<PageId, ToonDbError> {
        let root = pager.allocate_page()?;
        let empty = LeafPage {
            parent: 0,
            next_leaf: 0,
            prev_leaf: 0,
            entries: Vec::new(),
        };
        pager.write_page(root, &empty.encode()?)?;
        Ok(root)
    }

    pub fn get<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        root: PageId,
        key: &[u8],
    ) -> Result<Option<Vec<u8>>, ToonDbError> {
        if root == 0 {
            return Ok(None);
        }
        let leaf_page_id = Self::find_leaf_page(pager, root, key)?;
        let buf = pager.read_page(leaf_page_id)?;
        let leaf = LeafPage::decode(&buf)?;
        match leaf.entries.binary_search_by(|e| e.key.as_slice().cmp(key)) {
            Ok(idx) => Ok(Some(read_leaf_value(pager, &leaf.entries[idx])?)),
            Err(_) => Ok(None),
        }
    }

    fn find_leaf_page<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        mut curr: PageId,
        key: &[u8],
    ) -> Result<PageId, ToonDbError> {
        for _ in 0..64 {
            let buf = pager.read_page(curr)?;
            match decode_node(&buf)? {
                DecodedNode::Leaf(_) => return Ok(curr),
                DecodedNode::Internal(node) => {
                    let child_idx = node.keys.partition_point(|sep| sep.as_slice() <= key);
                    curr = node.children[child_idx];
                }
            }
        }
        Err(ToonDbError::Corrupted {
            context: "B+Tree 탐색 깊이 한도(64) 초과".into(),
        })
    }
}
impl PagedBTree {
    pub fn put<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        root: PageId,
        key: Vec<u8>,
        val: &[u8],
    ) -> Result<PageId, ToonDbError> {
        let actual_root = if root == 0 {
            Self::create_empty(pager)?
        } else {
            root
        };
        match Self::insert_into_node(pager, actual_root, key, val)? {
            InsertOutcome::Done => Ok(actual_root),
            InsertOutcome::Split {
                sep_key,
                right_page,
            } => {
                let new_root = pager.allocate_page()?;
                let root_node = InternalPage {
                    parent: 0,
                    keys: vec![sep_key],
                    children: vec![actual_root, right_page],
                };
                pager.write_page(new_root, &root_node.encode()?)?;
                Self::update_child_parent(pager, actual_root, new_root)?;
                Self::update_child_parent(pager, right_page, new_root)?;
                Ok(new_root)
            }
        }
    }

    fn insert_into_node<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        page_id: PageId,
        key: Vec<u8>,
        val: &[u8],
    ) -> Result<InsertOutcome, ToonDbError> {
        let buf = pager.read_page(page_id)?;
        match decode_node(&buf)? {
            DecodedNode::Leaf(mut leaf) => {
                Self::insert_into_leaf(pager, page_id, &mut leaf, key, val)
            }
            DecodedNode::Internal(mut node) => {
                let child_idx = node
                    .keys
                    .partition_point(|sep| sep.as_slice() <= key.as_slice());
                let child_page = node.children[child_idx];
                match Self::insert_into_node(pager, child_page, key, val)? {
                    InsertOutcome::Done => Ok(InsertOutcome::Done),
                    InsertOutcome::Split {
                        sep_key,
                        right_page,
                    } => {
                        node.keys.insert(child_idx, sep_key);
                        node.children.insert(child_idx + 1, right_page);
                        Self::update_child_parent(pager, right_page, page_id)?;
                        if node.payload_bytes() <= NODE_PAYLOAD_CAP {
                            pager.write_page(page_id, &node.encode()?)?;
                            Ok(InsertOutcome::Done)
                        } else {
                            Self::split_internal(pager, page_id, &mut node)
                        }
                    }
                }
            }
        }
    }

    fn insert_into_leaf<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        page_id: PageId,
        leaf: &mut LeafPage,
        key: Vec<u8>,
        val: &[u8],
    ) -> Result<InsertOutcome, ToonDbError> {
        let new_entry = make_leaf_entry(pager, key, val)?;
        match leaf
            .entries
            .binary_search_by(|e| e.key.as_slice().cmp(&new_entry.key))
        {
            Ok(idx) => {
                let old_ovfl = leaf.entries[idx].overflow_head;
                leaf.entries[idx] = new_entry;
                if old_ovfl != 0 {
                    free_overflow_chain(pager, old_ovfl)?;
                }
            }
            Err(idx) => {
                leaf.entries.insert(idx, new_entry);
            }
        }
        if leaf.payload_bytes() <= NODE_PAYLOAD_CAP {
            pager.write_page(page_id, &leaf.encode()?)?;
            return Ok(InsertOutcome::Done);
        }
        Self::split_leaf(pager, page_id, leaf)
    }

    fn split_leaf<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        left_page_id: PageId,
        leaf: &mut LeafPage,
    ) -> Result<InsertOutcome, ToonDbError> {
        let split_at = find_leaf_split_index(&leaf.entries);
        let right_entries = leaf.entries.split_off(split_at);
        let sep_key = right_entries[0].key.clone();
        let right_page_id = pager.allocate_page()?;
        let old_next = leaf.next_leaf;
        let right_leaf = LeafPage {
            parent: leaf.parent,
            next_leaf: old_next,
            prev_leaf: left_page_id,
            entries: right_entries,
        };
        leaf.next_leaf = right_page_id;
        pager.write_page(left_page_id, &leaf.encode()?)?;
        pager.write_page(right_page_id, &right_leaf.encode()?)?;
        if old_next != 0 {
            let mut next_buf = pager.read_page(old_next)?;
            if next_buf[2] == NODE_LEAF {
                next_buf[16..20].copy_from_slice(&right_page_id.to_le_bytes());
                pager.write_page(old_next, &next_buf)?;
            }
        }
        Ok(InsertOutcome::Split {
            sep_key,
            right_page: right_page_id,
        })
    }
    fn split_internal<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        left_page_id: PageId,
        node: &mut InternalPage,
    ) -> Result<InsertOutcome, ToonDbError> {
        let mid = node.keys.len() / 2;
        let sep_key = node.keys[mid].clone();
        let right_keys = node.keys.split_off(mid + 1);
        node.keys.pop();
        let right_children = node.children.split_off(mid + 1);
        let right_page_id = pager.allocate_page()?;
        for &child in &right_children {
            Self::update_child_parent(pager, child, right_page_id)?;
        }
        let right_node = InternalPage {
            parent: node.parent,
            keys: right_keys,
            children: right_children,
        };
        pager.write_page(left_page_id, &node.encode()?)?;
        pager.write_page(right_page_id, &right_node.encode()?)?;
        Ok(InsertOutcome::Split {
            sep_key,
            right_page: right_page_id,
        })
    }

    fn update_child_parent<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        child_page: PageId,
        parent: PageId,
    ) -> Result<(), ToonDbError> {
        let mut buf = pager.read_page(child_page)?;
        buf[8..12].copy_from_slice(&parent.to_le_bytes());
        pager.write_page(child_page, &buf)
    }

    pub fn delete<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        root: PageId,
        key: &[u8],
    ) -> Result<bool, ToonDbError> {
        if root == 0 {
            return Ok(false);
        }
        let leaf_page_id = Self::find_leaf_page(pager, root, key)?;
        let buf = pager.read_page(leaf_page_id)?;
        let mut leaf = LeafPage::decode(&buf)?;
        let Ok(idx) = leaf.entries.binary_search_by(|e| e.key.as_slice().cmp(key)) else {
            return Ok(false);
        };
        let removed = leaf.entries.remove(idx);
        if removed.overflow_head != 0 {
            free_overflow_chain(pager, removed.overflow_head)?;
        }
        pager.write_page(leaf_page_id, &leaf.encode()?)?;
        Ok(true)
    }
}
fn find_leaf_split_index(entries: &[LeafEntry]) -> usize {
    let total: usize = entries.iter().map(LeafEntry::encoded_len).sum();
    let half = total / 2;
    let mut acc = 0usize;
    for (idx, entry) in entries.iter().enumerate() {
        acc += entry.encoded_len();
        if acc >= half && idx > 0 {
            return idx;
        }
    }
    (entries.len() / 2).max(1)
}

/// 정렬된 리프 링크를 따라 순회하는 페이지 B+Tree 커서.
pub struct PageBTreeCursor {
    entries: Vec<(Vec<u8>, Vec<u8>)>,
    cursor_idx: Option<usize>,
}

impl PageBTreeCursor {
    pub fn open_prefix<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        root: PageId,
        prefix: &[u8],
    ) -> Result<Self, ToonDbError> {
        Self::open_bounds(
            pager,
            root,
            prefix,
            None,
            (!prefix.is_empty()).then_some(prefix),
        )
    }

    pub fn open_range<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        root: PageId,
        start_key: &[u8],
        end_exclusive: Option<&[u8]>,
    ) -> Result<Self, ToonDbError> {
        Self::open_bounds(pager, root, start_key, end_exclusive, None)
    }

    fn open_bounds<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        root: PageId,
        start_key: &[u8],
        end_exclusive: Option<&[u8]>,
        prefix_filter: Option<&[u8]>,
    ) -> Result<Self, ToonDbError> {
        if root == 0 {
            return Ok(Self {
                entries: Vec::new(),
                cursor_idx: None,
            });
        }
        let mut leaf_id = PagedBTree::find_leaf_page(pager, root, start_key)?;
        let mut collected = Vec::new();
        let mut hops = 0usize;
        while leaf_id != 0 {
            hops += 1;
            if hops > 65_536 {
                return Err(ToonDbError::Corrupted {
                    context: "리프 링크 순회 중 순환 참조 감지".into(),
                });
            }
            let buf = pager.read_page(leaf_id)?;
            let leaf = LeafPage::decode(&buf)?;
            let mut stop = false;
            for entry in &leaf.entries {
                if entry.key.as_slice() < start_key {
                    continue;
                }
                if prefix_filter.is_some_and(|p| !entry.key.starts_with(p))
                    || end_exclusive.is_some_and(|end| entry.key.as_slice() >= end)
                {
                    stop = true;
                    break;
                }
                let val = read_leaf_value(pager, entry)?;
                collected.push((entry.key.clone(), val));
            }
            if stop {
                break;
            }
            leaf_id = leaf.next_leaf;
        }
        Ok(Self {
            entries: collected,
            cursor_idx: None,
        })
    }
}
impl BTreeCursor for PageBTreeCursor {
    fn seek_first(&mut self) -> Result<bool, ToonDbError> {
        if self.entries.is_empty() {
            self.cursor_idx = None;
            return Ok(false);
        }
        self.cursor_idx = Some(0);
        Ok(true)
    }

    fn seek(&mut self, key: &[u8]) -> Result<bool, ToonDbError> {
        let idx = self.entries.partition_point(|(k, _)| k.as_slice() < key);
        if idx < self.entries.len() {
            self.cursor_idx = Some(idx);
            Ok(true)
        } else {
            self.cursor_idx = None;
            Ok(false)
        }
    }

    fn next(&mut self) -> Result<bool, ToonDbError> {
        let Some(curr) = self.cursor_idx else {
            return Ok(false);
        };
        let next = curr + 1;
        if next < self.entries.len() {
            self.cursor_idx = Some(next);
            Ok(true)
        } else {
            self.cursor_idx = None;
            Ok(false)
        }
    }

    fn current(&self) -> Option<(&[u8], &[u8])> {
        let idx = self.cursor_idx?;
        self.entries
            .get(idx)
            .map(|(k, v)| (k.as_slice(), v.as_slice()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pager_buffer::InMemoryPageDevice;

    #[test]
    fn btree_splits_across_leaves_overflows_large_vectors_and_scans_prefix() {
        let dev = InMemoryPageDevice::new();
        let mut pager = PagerBufferPool::new(dev, 32).unwrap();
        let mut root = PagedBTree::create_empty(&mut pager).unwrap();

        for i in (0..180u32).rev() {
            let key = format!("k:{:04}", i).into_bytes();
            let val = format!("val-{i}-{}", "x".repeat(40)).into_bytes();
            root = PagedBTree::put(&mut pager, root, key, &val).unwrap();
        }

        let large_vec = vec![0x77u8; 5_120];
        root = PagedBTree::put(&mut pager, root, b"k:9999".to_vec(), &large_vec).unwrap();
        assert_eq!(
            PagedBTree::get(&mut pager, root, b"k:9999")
                .unwrap()
                .unwrap(),
            large_vec
        );

        let mut cursor = PageBTreeCursor::open_prefix(&mut pager, root, b"k:01").unwrap();
        let mut count = 0usize;
        if cursor.seek_first().unwrap() {
            loop {
                count += 1;
                if !cursor.next().unwrap() {
                    break;
                }
            }
        }
        assert_eq!(count, 80);
    }
}
