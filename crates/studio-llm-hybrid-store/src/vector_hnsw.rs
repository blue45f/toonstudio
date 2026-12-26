//! 64-bit 정렬 아레나 기반 계층형 근사 최근접 이웃(HNSW) 및 8-lane 언롤 코사인/내적 벡터 검색 커널.
//!
//! - Native 64-bit(`aarch64`/`x86_64`) 서버와 브라우저 WebAssembly(`wasm32`/`wasm64` Memory64)에서
//!   동일한 결정론적 코드로 동작한다 (`#![deny(unsafe_code)]`).
//! - L2 정규화 사전 계산을 통해 쿼리 시 나눗셈·제곱근을 제거하고 8-lane 루프 언롤링으로
//!   LLVM 자동 벡터화(NEON / AVX2 / WASM SIMD128)를 유도한다.

use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// 스택 정규화 버퍼 상한 차원 (BGE-M3 1024D, Gemini 768D, OpenAI 1536D 커버).
pub const STACK_NORM_MAX_DIM: usize = 1536;

/// `as_chunks::<8>()` 기반 8-어큐뮬레이터 내적 연산 (정규화 벡터의 경우 코사인 유사도와 동일).
#[inline]
pub fn dot_product_unrolled(a: &[f32], b: &[f32]) -> f32 {
    debug_assert_eq!(a.len(), b.len());
    let len = a.len().min(b.len());
    let (a_chunks, a_tail) = a[..len].as_chunks::<8>();
    let (b_chunks, b_tail) = b[..len].as_chunks::<8>();
    let mut acc0 = 0.0_f32;
    let mut acc1 = 0.0_f32;
    let mut acc2 = 0.0_f32;
    let mut acc3 = 0.0_f32;
    let mut acc4 = 0.0_f32;
    let mut acc5 = 0.0_f32;
    let mut acc6 = 0.0_f32;
    let mut acc7 = 0.0_f32;

    for (ac, bc) in a_chunks.iter().zip(b_chunks.iter()) {
        acc0 += ac[0] * bc[0];
        acc1 += ac[1] * bc[1];
        acc2 += ac[2] * bc[2];
        acc3 += ac[3] * bc[3];
        acc4 += ac[4] * bc[4];
        acc5 += ac[5] * bc[5];
        acc6 += ac[6] * bc[6];
        acc7 += ac[7] * bc[7];
    }

    let mut tail = 0.0_f32;
    for (&av, &bv) in a_tail.iter().zip(b_tail.iter()) {
        tail += av * bv;
    }

    ((acc0 + acc1) + (acc2 + acc3)) + ((acc4 + acc5) + (acc6 + acc7)) + tail
}

/// 영벡터 안전 무할당 L2 정규화 (`out.len() == vec.len()`).
#[inline]
pub fn normalize_l2_into(vec: &[f32], out: &mut [f32]) {
    let norm_sq = dot_product_unrolled(vec, vec);
    if norm_sq <= 1e-12 || !norm_sq.is_finite() {
        out.fill(0.0);
        return;
    }
    let inv_norm = 1.0 / norm_sq.sqrt();
    for (dst, &v) in out.iter_mut().zip(vec.iter()) {
        *dst = v * inv_norm;
    }
}

/// 영벡터 안전 L2 정규화.
pub fn normalize_l2(vec: &[f32]) -> Vec<f32> {
    let mut out = vec![0.0; vec.len()];
    normalize_l2_into(vec, &mut out);
    out
}

/// HNSW 인덱스 구성 파라미터.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct HnswConfig {
    /// 벡터 차원 수 (예: BGE-M3 1024, OpenAI/Gemini 768~1536, 경량 테스트 4~384).
    pub dimension: usize,
    /// 노드당 최대 양방향 이웃 연결 수 (`M`).
    pub max_neighbors: usize,
    /// 삽입·검색 시 탐색 후보 풀 크기 (`ef_search`).
    pub ef_search: usize,
}

impl Default for HnswConfig {
    fn default() -> Self {
        Self {
            dimension: 384,
            max_neighbors: 16,
            ef_search: 48,
        }
    }
}

#[derive(Debug, Clone)]
struct HnswNode {
    doc_id: u64,
    /// 계층별 이웃 노드 아레나 인덱스(`usize`, 64-bit / WASM64 선형 주소 확장 호환).
    layers: Vec<Vec<usize>>,
}

#[derive(Debug, Clone, Copy)]
struct ScoredIndex {
    score: f32,
    node_idx: usize,
}

impl PartialEq for ScoredIndex {
    fn eq(&self, other: &Self) -> bool {
        self.node_idx == other.node_idx && self.score.to_bits() == other.score.to_bits()
    }
}

impl Eq for ScoredIndex {}

impl PartialOrd for ScoredIndex {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for ScoredIndex {
    fn cmp(&self, other: &Self) -> Ordering {
        self.score
            .total_cmp(&other.score)
            .then_with(|| other.node_idx.cmp(&self.node_idx))
    }
}

#[derive(Debug, Clone, Copy)]
struct MinScoredIndex(ScoredIndex);

impl PartialEq for MinScoredIndex {
    fn eq(&self, other: &Self) -> bool {
        self.0 == other.0
    }
}

impl Eq for MinScoredIndex {}

impl PartialOrd for MinScoredIndex {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for MinScoredIndex {
    fn cmp(&self, other: &Self) -> Ordering {
        other.0.cmp(&self.0)
    }
}

/// 벡터 검색 결과 항목.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VectorHit {
    pub doc_id: u64,
    pub cosine_similarity: f32,
}

/// 연속 평탄화(Flat Contiguous) 벡터 버퍼 + 다계층 HNSW 그래프 인덱스.
///
/// 개별 `Vec<f32>` 힙 파편화를 피하기 위해 모든 정규화 임베딩을 단일 연속 버퍼(`flat_vectors`)에 배치해
/// CPU L1/L2 캐시 적중률과 WASM64 선형 메모리 대역폭을 극대화한다.
#[derive(Debug, Clone)]
pub struct HnswVectorIndex {
    config: HnswConfig,
    flat_vectors: Vec<f32>,
    nodes: Vec<HnswNode>,
    entry_node: Option<usize>,
    max_level: usize,
}

impl HnswVectorIndex {
    pub fn new(config: HnswConfig) -> Result<Self, String> {
        if config.dimension == 0 {
            return Err("벡터 차원(dimension)은 1 이상이어야 합니다.".to_string());
        }
        if config.max_neighbors == 0 || config.ef_search == 0 {
            return Err("HNSW max_neighbors 및 ef_search는 1 이상이어야 합니다.".to_string());
        }
        Ok(Self {
            config,
            flat_vectors: Vec::new(),
            nodes: Vec::new(),
            entry_node: None,
            max_level: 0,
        })
    }

    #[inline]
    pub fn dimension(&self) -> usize {
        self.config.dimension
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    #[inline]
    fn vector_slice(&self, node_idx: usize) -> &[f32] {
        let start = node_idx * self.config.dimension;
        &self.flat_vectors[start..start + self.config.dimension]
    }

    /// 결정론적 해시 기반 레벨 할당 (단위 테스트·재현성 보장 + 로그 분포 유지).
    fn deterministic_level(doc_id: u64, ordinal: usize) -> usize {
        let mut x = doc_id
            .wrapping_mul(0x9E37_79B9_7F4A_7C15)
            .wrapping_add((ordinal as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9));
        x = (x ^ (x >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        x ^= x >> 31;
        let zeros = x.leading_zeros() as usize;
        (zeros / 4).min(4)
    }

    /// 문서 임베딩 삽입 (자동 L2 정규화 + 다계층 양방향 그래프 연결).
    pub fn insert(&mut self, doc_id: u64, embedding: &[f32]) -> Result<usize, String> {
        if embedding.len() != self.config.dimension {
            return Err(format!(
                "임베딩 차원 불일치: 기대 {}, 입력 {}",
                self.config.dimension,
                embedding.len()
            ));
        }
        let dim = self.config.dimension;
        let mut stack_buf = [0.0_f32; STACK_NORM_MAX_DIM];
        let heap_buf;
        let normalized: &[f32] = if dim <= STACK_NORM_MAX_DIM {
            let dst = &mut stack_buf[..dim];
            normalize_l2_into(embedding, dst);
            dst
        } else {
            heap_buf = normalize_l2(embedding);
            &heap_buf
        };
        let node_idx = self.nodes.len();
        let level = Self::deterministic_level(doc_id, node_idx);

        self.flat_vectors.extend_from_slice(normalized);
        self.nodes.push(HnswNode {
            doc_id,
            layers: vec![Vec::with_capacity(self.config.max_neighbors); level + 1],
        });

        let Some(mut curr_entry) = self.entry_node else {
            self.entry_node = Some(node_idx);
            self.max_level = level;
            return Ok(node_idx);
        };

        let mut curr_score = dot_product_unrolled(normalized, self.vector_slice(curr_entry));

        // 1. 상위 계층 그리디 하강
        if self.max_level > level {
            for lc in ((level + 1)..=self.max_level).rev() {
                loop {
                    let mut improved = false;
                    if lc < self.nodes[curr_entry].layers.len() {
                        for &neighbor in &self.nodes[curr_entry].layers[lc] {
                            let s = dot_product_unrolled(normalized, self.vector_slice(neighbor));
                            if s > curr_score {
                                curr_score = s;
                                curr_entry = neighbor;
                                improved = true;
                            }
                        }
                    }
                    if !improved {
                        break;
                    }
                }
            }
        }

        // 2. 연결 대상 계층에서 ef_search 탐색 후 양방향 프루닝 연결
        let top_connect = level.min(self.max_level);
        for lc in (0..=top_connect).rev() {
            let candidates = self.search_layer(normalized, curr_entry, self.config.ef_search, lc);
            if let Some(best) = candidates.first() {
                curr_entry = best.node_idx;
            }
            let selected: Vec<usize> = candidates
                .into_iter()
                .filter(|c| c.node_idx != node_idx)
                .take(self.config.max_neighbors)
                .map(|c| c.node_idx)
                .collect();

            self.nodes[node_idx].layers[lc] = selected.clone();
            let max_m = self.config.max_neighbors;
            for neighbor_idx in selected {
                if lc < self.nodes[neighbor_idx].layers.len() {
                    let neighbor_list = &mut self.nodes[neighbor_idx].layers[lc];
                    if !neighbor_list.contains(&node_idx) {
                        neighbor_list.push(node_idx);
                        if neighbor_list.len() > max_m * 2 {
                            self.prune_neighbors(neighbor_idx, lc, max_m);
                        }
                    }
                }
            }
        }

        if level > self.max_level {
            self.max_level = level;
            self.entry_node = Some(node_idx);
        }

        Ok(node_idx)
    }

    fn prune_neighbors(&mut self, center_idx: usize, layer: usize, keep: usize) {
        let center_vec = self.vector_slice(center_idx).to_vec();
        let current = self.nodes[center_idx].layers[layer].clone();
        let mut scored: Vec<ScoredIndex> = current
            .into_iter()
            .map(|idx| ScoredIndex {
                score: dot_product_unrolled(&center_vec, self.vector_slice(idx)),
                node_idx: idx,
            })
            .collect();
        if scored.len() > keep {
            scored.select_nth_unstable_by(keep - 1, |a, b| b.cmp(a));
            scored.truncate(keep);
        }
        scored.sort_by(|a, b| b.cmp(a));
        self.nodes[center_idx].layers[layer] = scored.into_iter().map(|s| s.node_idx).collect();
    }

    fn search_layer(
        &self,
        query_norm: &[f32],
        entry_idx: usize,
        ef: usize,
        layer: usize,
    ) -> Vec<ScoredIndex> {
        let words = self.nodes.len().div_ceil(64).max(1);
        let mut visited = vec![0u64; words];
        visited[entry_idx >> 6] |= 1u64 << (entry_idx & 63);
        let entry_score = dot_product_unrolled(query_norm, self.vector_slice(entry_idx));
        let start = ScoredIndex {
            score: entry_score,
            node_idx: entry_idx,
        };

        let mut candidates = BinaryHeap::new();
        let mut top_results = BinaryHeap::new();
        candidates.push(start);
        top_results.push(MinScoredIndex(start));

        while let Some(curr) = candidates.pop() {
            if let Some(&MinScoredIndex(worst)) = top_results.peek() {
                if top_results.len() >= ef && curr.score < worst.score {
                    break;
                }
            }
            if layer < self.nodes[curr.node_idx].layers.len() {
                for &neighbor in &self.nodes[curr.node_idx].layers[layer] {
                    let word = &mut visited[neighbor >> 6];
                    let mask = 1u64 << (neighbor & 63);
                    if (*word & mask) != 0 {
                        continue;
                    }
                    *word |= mask;
                    let score = dot_product_unrolled(query_norm, self.vector_slice(neighbor));
                    let should_add = top_results.len() < ef
                        || top_results
                            .peek()
                            .map(|w| score > w.0.score)
                            .unwrap_or(true);
                    if should_add {
                        let item = ScoredIndex {
                            score,
                            node_idx: neighbor,
                        };
                        candidates.push(item);
                        top_results.push(MinScoredIndex(item));
                        if top_results.len() > ef {
                            top_results.pop();
                        }
                    }
                }
            }
        }

        let mut out: Vec<ScoredIndex> = top_results.into_iter().map(|m| m.0).collect();
        out.sort_by(|a, b| b.cmp(a));
        out
    }

    /// Top-K 근사 최근접 벡터 조회.
    pub fn search(&self, query: &[f32], top_k: usize) -> Result<Vec<VectorHit>, String> {
        if query.len() != self.config.dimension {
            return Err(format!(
                "쿼리 벡터 차원 불일치: 기대 {}, 입력 {}",
                self.config.dimension,
                query.len()
            ));
        }
        if top_k == 0 || self.nodes.is_empty() {
            return Ok(Vec::new());
        }
        let Some(mut curr_entry) = self.entry_node else {
            return Ok(Vec::new());
        };
        let dim = self.config.dimension;
        let mut stack_buf = [0.0_f32; STACK_NORM_MAX_DIM];
        let heap_buf;
        let query_norm: &[f32] = if dim <= STACK_NORM_MAX_DIM {
            let dst = &mut stack_buf[..dim];
            normalize_l2_into(query, dst);
            dst
        } else {
            heap_buf = normalize_l2(query);
            &heap_buf
        };
        let mut curr_score = dot_product_unrolled(query_norm, self.vector_slice(curr_entry));

        for lc in (1..=self.max_level).rev() {
            loop {
                let mut improved = false;
                if lc < self.nodes[curr_entry].layers.len() {
                    for &neighbor in &self.nodes[curr_entry].layers[lc] {
                        let s = dot_product_unrolled(query_norm, self.vector_slice(neighbor));
                        if s > curr_score {
                            curr_score = s;
                            curr_entry = neighbor;
                            improved = true;
                        }
                    }
                }
                if !improved {
                    break;
                }
            }
        }

        let ef = self.config.ef_search.max(top_k);
        let hits = self.search_layer(query_norm, curr_entry, ef, 0);
        Ok(hits
            .into_iter()
            .take(top_k)
            .map(|h| VectorHit {
                doc_id: self.nodes[h.node_idx].doc_id,
                cosine_similarity: h.score,
            })
            .collect())
    }
}
