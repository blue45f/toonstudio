#![forbid(unsafe_code)]
//! 4KiB 페이지 기반 B+Tree 엔진, 오버플로 체인, ACID 트랜잭션, MVCC 스냅샷 격리(`xmin`/`xmax`).

pub use crate::btree_page_codec::BTREE_PAGE_FORMAT_VERSION;
use crate::btree_page_codec::{
    find_child_in_internal_buf, find_child_index_and_page_in_internal_buf, find_entry_in_leaf_buf,
    read_u16_le, read_u32_le, visit_leaf_entries_in_buf, InternalPage, LeafEntry, LeafPage,
    BTREE_MAGIC, NODE_INTERNAL, NODE_LEAF, NODE_PAYLOAD_CAP,
};
use crate::pager_buffer::PagerBufferPool;
use crate::storage_traits::{BTreeCursor, PageDevice, PageId, ToonDbError, PAGE_SIZE};

const OVERFLOW_MAGIC: u32 = 0x4F56_464C;
const OVERFLOW_HEADER_SIZE: usize = 12;
const OVERFLOW_CHUNK_CAP: usize = PAGE_SIZE - OVERFLOW_HEADER_SIZE;
const MAX_KEY_BYTES: usize = 512;
const MAX_INLINE_ENTRY_BYTES: usize = 900;

fn write_overflow_chain<D: PageDevice>(
    pager: &mut PagerBufferPool<D>,
    data: &[u8],
) -> Result<PageId, ToonDbError> {
    let chunks: Vec<&[u8]> = data.chunks(OVERFLOW_CHUNK_CAP).collect();
    let mut next_page = 0u32;
    for chunk in chunks.into_iter().rev() {
        let mut buf = [0u8; PAGE_SIZE];
        buf[0..4].copy_from_slice(&OVERFLOW_MAGIC.to_le_bytes());
        buf[4..8].copy_from_slice(&next_page.to_le_bytes());
        buf[8..12].copy_from_slice(&(chunk.len() as u32).to_le_bytes());
        buf[OVERFLOW_HEADER_SIZE..OVERFLOW_HEADER_SIZE + chunk.len()].copy_from_slice(chunk);
        next_page = pager.allocate_page_with_data(&buf)?;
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
        head = pager.with_page(head, |buf| {
            if read_u32_le(buf, 0) != OVERFLOW_MAGIC {
                return Err(ToonDbError::Corrupted {
                    context: format!("오버플로 페이지 매직 오류: page_id={head}"),
                });
            }
            let next_page = read_u32_le(buf, 4);
            let chunk_len = read_u32_le(buf, 8) as usize;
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
            Ok(next_page)
        })?;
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
        let next_page = pager.with_page(head, |buf| Ok(read_u32_le(buf, 4)))?;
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
        let empty = LeafPage {
            parent: 0,
            next_leaf: 0,
            prev_leaf: 0,
            entries: Vec::new(),
        };
        pager.allocate_page_with_data(&empty.encode()?)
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
        enum LookupHit {
            Miss,
            Inline(Vec<u8>),
            Overflow(PageId, usize),
        }
        let hit = pager.with_page(leaf_page_id, |buf| {
            match find_entry_in_leaf_buf(buf, key)? {
                None => Ok(LookupHit::Miss),
                Some(entry) if entry.overflow_head == 0 => {
                    Ok(LookupHit::Inline(entry.inline_val.to_vec()))
                }
                Some(entry) => Ok(LookupHit::Overflow(
                    entry.overflow_head,
                    entry.total_val_len as usize,
                )),
            }
        })?;
        match hit {
            LookupHit::Miss => Ok(None),
            LookupHit::Inline(val) => Ok(Some(val)),
            LookupHit::Overflow(head, len) => Ok(Some(read_overflow_chain(pager, head, len)?)),
        }
    }

    /// 현재 리프 1페이지만 유지하며 범위 내 항목을 지연 순회한다 (`on_entry`가 `false`를 반환하면 즉시 중단).
    pub fn scan_range_lazy<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        root: PageId,
        start_key: &[u8],
        end_exclusive: Option<&[u8]>,
        prefix_filter: Option<&[u8]>,
        mut on_entry: impl FnMut(&[u8], &[u8]) -> Result<bool, ToonDbError>,
    ) -> Result<(), ToonDbError> {
        if root == 0 {
            return Ok(());
        }
        let mut leaf_id = Self::find_leaf_page(pager, root, start_key)?;
        let mut leaf_buf = [0u8; PAGE_SIZE];
        let mut hops = 0usize;
        while leaf_id != 0 {
            hops += 1;
            if hops > 65_536 {
                return Err(ToonDbError::Corrupted {
                    context: "리프 링크 순회 중 순환 참조 감지".into(),
                });
            }
            pager.with_page(leaf_id, |buf| {
                leaf_buf.copy_from_slice(buf);
                Ok(())
            })?;
            let (next_leaf, stopped) = visit_leaf_entries_in_buf(
                &leaf_buf,
                start_key,
                end_exclusive,
                prefix_filter,
                |entry_key, entry| {
                    if entry.overflow_head == 0 {
                        on_entry(entry_key, entry.inline_val)
                    } else {
                        let ovfl =
                            read_overflow_chain(pager, entry.overflow_head, entry.total_val_len as usize)?;
                        on_entry(entry_key, &ovfl)
                    }
                },
            )?;
            if stopped {
                break;
            }
            leaf_id = next_leaf;
        }
        Ok(())
    }

    fn find_leaf_page<D: PageDevice>(
        pager: &mut PagerBufferPool<D>,
        mut curr: PageId,
        key: &[u8],
    ) -> Result<PageId, ToonDbError> {
        for _ in 0..64 {
            let next = pager.with_page(curr, |buf| {
                let magic = read_u16_le(buf, 0);
                if magic != BTREE_MAGIC {
                    return Err(ToonDbError::Corrupted {
                        context: format!("B+Tree 페이지 매직 불일치: 0x{magic:04x}"),
                    });
                }
                match buf[2] {
                    NODE_LEAF => Ok(None),
                    NODE_INTERNAL => Ok(Some(find_child_in_internal_buf(buf, key)?)),
                    other => Err(ToonDbError::Corrupted {
                        context: format!("알 수 없는 B+Tree 노드 타입: {other}"),
                    }),
                }
            })?;
            match next {
                None => return Ok(curr),
                Some(child) => curr = child,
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
                let root_node = InternalPage {
                    parent: 0,
                    keys: vec![sep_key],
                    children: vec![actual_root, right_page],
                };
                let new_root = pager.allocate_page_with_data(&root_node.encode()?)?;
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
        enum NodeProbe {
            Leaf(LeafPage),
            Internal { child_idx: usize, child_page: PageId },
        }
        let probe = pager.with_page(page_id, |buf| {
            let magic = read_u16_le(buf, 0);
            if magic != BTREE_MAGIC {
                return Err(ToonDbError::Corrupted {
                    context: format!("B+Tree 페이지 매직 불일치: 0x{magic:04x}"),
                });
            }
            match buf[2] {
                NODE_LEAF => Ok(NodeProbe::Leaf(LeafPage::decode(buf)?)),
                NODE_INTERNAL => {
                    let (child_idx, child_page) =
                        find_child_index_and_page_in_internal_buf(buf, &key)?;
                    Ok(NodeProbe::Internal {
                        child_idx,
                        child_page,
                    })
                }
                other => Err(ToonDbError::Corrupted {
                    context: format!("알 수 없는 B+Tree 노드 타입: {other}"),
                }),
            }
        })?;
        match probe {
            NodeProbe::Leaf(mut leaf) => {
                Self::insert_into_leaf(pager, page_id, &mut leaf, key, val)
            }
            NodeProbe::Internal {
                child_idx,
                child_page,
            } => match Self::insert_into_node(pager, child_page, key, val)? {
                InsertOutcome::Done => Ok(InsertOutcome::Done),
                InsertOutcome::Split {
                    sep_key,
                    right_page,
                } => {
                    let mut node = pager.with_page(page_id, InternalPage::decode)?;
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
            },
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
        let old_next = leaf.next_leaf;
        let right_leaf = LeafPage {
            parent: leaf.parent,
            next_leaf: old_next,
            prev_leaf: left_page_id,
            entries: right_entries,
        };
        let right_page_id = pager.allocate_page_with_data(&right_leaf.encode()?)?;
        leaf.next_leaf = right_page_id;
        pager.write_page(left_page_id, &leaf.encode()?)?;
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
        let mid = find_internal_split_index(&node.keys);
        let sep_key = node.keys[mid].clone();
        let right_keys = node.keys.split_off(mid + 1);
        node.keys.pop();
        let right_children = node.children.split_off(mid + 1);
        let right_node = InternalPage {
            parent: node.parent,
            keys: right_keys,
            children: right_children,
        };
        let right_page_id = pager.allocate_page_with_data(&right_node.encode()?)?;
        for &child in &right_node.children {
            Self::update_child_parent(pager, child, right_page_id)?;
        }
        pager.write_page(left_page_id, &node.encode()?)?;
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

fn find_internal_split_index(keys: &[Vec<u8>]) -> usize {
    if keys.len() < 3 {
        return keys.len() / 2;
    }
    let total: usize = keys
        .iter()
        .map(|k| InternalPage::key_encoded_len(k))
        .sum();
    let half = total / 2;
    let max_idx = keys.len() - 2;
    let mut acc = 0usize;
    for (idx, key) in keys.iter().enumerate() {
        acc += InternalPage::key_encoded_len(key);
        if acc >= half && idx > 0 {
            return idx.min(max_idx);
        }
    }
    (keys.len() / 2).clamp(1, max_idx)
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
        let mut collected = Vec::new();
        PagedBTree::scan_range_lazy(
            pager,
            root,
            start_key,
            end_exclusive,
            prefix_filter,
            |k, v| {
                collected.push((k.to_vec(), v.to_vec()));
                Ok(true)
            },
        )?;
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

    #[test]
    fn btree_page_format_version_is_written_and_enforced_across_all_helpers() {
        let leaf = LeafPage {
            parent: 0,
            next_leaf: 0,
            prev_leaf: 0,
            entries: vec![LeafEntry {
                key: b"k1".to_vec(),
                inline_val: b"v1".to_vec(),
                overflow_head: 0,
                total_val_len: 2,
            }],
        };
        let mut leaf_buf = leaf.encode().unwrap();
        assert_eq!(leaf_buf[3], BTREE_PAGE_FORMAT_VERSION);

        let internal = InternalPage {
            parent: 0,
            keys: vec![b"m".to_vec()],
            children: vec![2, 3],
        };
        let mut int_buf = internal.encode().unwrap();
        assert_eq!(int_buf[3], BTREE_PAGE_FORMAT_VERSION);

        for bad_ver in [0u8, 1u8, 99u8] {
            leaf_buf[3] = bad_ver;
            int_buf[3] = bad_ver;

            for err in [
                LeafPage::decode(&leaf_buf).unwrap_err(),
                find_entry_in_leaf_buf(&leaf_buf, b"k1").err().unwrap(),
                visit_leaf_entries_in_buf(&leaf_buf, b"", None, None, |_, _| Ok(true))
                    .unwrap_err(),
                InternalPage::decode(&int_buf).unwrap_err(),
                find_child_index_and_page_in_internal_buf(&int_buf, b"a").unwrap_err(),
            ] {
                assert!(
                    matches!(err, ToonDbError::Corrupted { ref context } if context.contains("지원하지 않는 B+Tree 페이지 포맷 버전")),
                    "bad_ver={bad_ver}: unexpected err={err:?}"
                );
            }
        }
    }

    #[test]
    fn btree_internal_split_balances_mixed_1b_and_511b_keys_without_overflowing_page() {
        // 1) 직접 split_internal 경계 검증: 1B 키 48개 + 511B 키 8개 (개수 기반 mid=28이면 right가 4323B > 4072B로 실패)
        let mut skewed_keys: Vec<Vec<u8>> = (0..48u8).map(|b| vec![b]).collect();
        for i in 0..8u8 {
            let mut big = vec![0x80 + i; 511];
            big[510] = i;
            skewed_keys.push(big);
        }
        let dev = InMemoryPageDevice::new();
        let mut pager = PagerBufferPool::new(dev, 64).unwrap();
        let left_pid = pager.allocate_page().unwrap();
        let mut children = Vec::with_capacity(skewed_keys.len() + 1);
        for _ in 0..=skewed_keys.len() {
            children.push(PagedBTree::create_empty(&mut pager).unwrap());
        }
        let mut node = InternalPage {
            parent: 0,
            keys: skewed_keys,
            children,
        };
        assert!(node.payload_bytes() > NODE_PAYLOAD_CAP);
        let outcome = PagedBTree::split_internal(&mut pager, left_pid, &mut node).unwrap();
        let InsertOutcome::Split { right_page, .. } = outcome else {
            panic!("expected internal split");
        };
        assert!(node.payload_bytes() <= NODE_PAYLOAD_CAP);
        let right_decoded = pager.with_page(right_page, InternalPage::decode).unwrap();
        assert!(right_decoded.payload_bytes() <= NODE_PAYLOAD_CAP);
        assert!(!node.keys.is_empty() && !right_decoded.keys.is_empty());

        // 2) 엔드투엔드 put/get: 1B 키와 511B 키를 대량 혼합 삽입해 다중 내부 노드 분할 후 전량 조회 확인
        let mut root = PagedBTree::create_empty(&mut pager).unwrap();
        let mut expected: Vec<(Vec<u8>, Vec<u8>)> = Vec::new();
        for b in 0..160u8 {
            let k = vec![b];
            let v = vec![b.wrapping_add(1); 860];
            root = PagedBTree::put(&mut pager, root, k.clone(), &v).unwrap();
            expected.push((k, v));
        }
        for i in 0..40u8 {
            let mut k = vec![0xC0 + (i / 2); 511];
            k[510] = i;
            let v = vec![i.wrapping_add(7); 360];
            root = PagedBTree::put(&mut pager, root, k.clone(), &v).unwrap();
            expected.push((k, v));
        }
        for (k, v) in &expected {
            assert_eq!(PagedBTree::get(&mut pager, root, k).unwrap().as_deref(), Some(v.as_slice()));
        }
    }
}
