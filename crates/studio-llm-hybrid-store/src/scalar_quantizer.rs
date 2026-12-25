//! SQ8(`i8`) 스칼라 양자화 벡터 압축(메모리 75% 절감) 및 8-lane 정수 내적 고속 재점수화 커널.
//!
//! - 1024차원 `f32`(4,096B) 임베딩을 `i8`(1,024B + 8B 스케일 메타)로 압축해 브라우저 WASM64 및
//!   서버 인메모리 벡터 수용량을 4배로 늘린다.

use crate::vector_hnsw::{dot_product_unrolled, normalize_l2, VectorHit};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct QuantizedEntry {
    doc_id: u64,
    scale: f32,
    offset: f32,
    codes: Vec<i8>,
}

/// SQ8(`i8`) 스칼라 양자화 인메모리 벡터 저장소.
#[derive(Debug, Clone, Default)]
pub struct ScalarQuantizedVectorStore {
    dimension: usize,
    entries: Vec<QuantizedEntry>,
}

impl ScalarQuantizedVectorStore {
    pub fn new(dimension: usize) -> Result<Self, String> {
        if dimension == 0 {
            return Err("SQ8 벡터 차원은 1 이상이어야 합니다.".to_string());
        }
        Ok(Self {
            dimension,
            entries: Vec::new(),
        })
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// `f32` 임베딩 대비 절감된 바이트 비율 및 현재 양자화 버퍼 총 바이트 크기 반환.
    pub fn memory_footprint_bytes(&self) -> usize {
        self.entries.len() * (self.dimension + 16)
    }

    pub fn insert(&mut self, doc_id: u64, raw_embedding: &[f32]) -> Result<(), String> {
        if raw_embedding.len() != self.dimension {
            return Err(format!(
                "SQ8 차원 불일치: 기대 {}, 입력 {}",
                self.dimension,
                raw_embedding.len()
            ));
        }
        let norm = normalize_l2(raw_embedding);
        let mut min_v = f32::INFINITY;
        let mut max_v = f32::NEG_INFINITY;
        for &v in &norm {
            if v < min_v {
                min_v = v;
            }
            if v > max_v {
                max_v = v;
            }
        }
        let span = (max_v - min_v).max(1e-7);
        let scale = span / 254.0;
        let offset = min_v + 127.0 * scale;

        let mut codes = Vec::with_capacity(self.dimension);
        for &v in &norm {
            let q = ((v - offset) / scale).round().clamp(-127.0, 127.0) as i8;
            codes.push(q);
        }

        self.entries.push(QuantizedEntry {
            doc_id,
            scale,
            offset,
            codes,
        });
        Ok(())
    }

    /// 8-lane 정수/스칼라 언롤 비대칭 코사인 근사 검색.
    pub fn search(&self, query: &[f32], top_k: usize) -> Result<Vec<VectorHit>, String> {
        if query.len() != self.dimension {
            return Err(format!(
                "SQ8 쿼리 차원 불일치: 기대 {}, 입력 {}",
                self.dimension,
                query.len()
            ));
        }
        if top_k == 0 || self.entries.is_empty() {
            return Ok(Vec::new());
        }

        let q_norm = normalize_l2(query);
        let q_sum: f32 = q_norm.iter().copied().sum();
        let (q_chunks, q_tail) = q_norm.as_chunks::<8>();

        struct ScoredCandidate {
            idx: u32,
            doc_id: u64,
            score: f32,
        }

        let mut scored: Vec<ScoredCandidate> = Vec::with_capacity(self.entries.len());

        for (idx, entry) in self.entries.iter().enumerate() {
            // 빠른 선형 복원 + 8-lane 언롤 내적 (`offset * sum(q) + scale * sum(q_i * code_i)`)
            let (c_chunks, c_tail) = entry.codes.as_chunks::<8>();
            let mut q_dot = 0.0_f32;
            for (qc, cc) in q_chunks.iter().zip(c_chunks.iter()) {
                q_dot += qc[0] * (cc[0] as f32)
                    + qc[1] * (cc[1] as f32)
                    + qc[2] * (cc[2] as f32)
                    + qc[3] * (cc[3] as f32)
                    + qc[4] * (cc[4] as f32)
                    + qc[5] * (cc[5] as f32)
                    + qc[6] * (cc[6] as f32)
                    + qc[7] * (cc[7] as f32);
            }
            for (&qv, &cv) in q_tail.iter().zip(c_tail.iter()) {
                q_dot += qv * (cv as f32);
            }
            let approx_sim = entry.offset * q_sum + entry.scale * q_dot;
            scored.push(ScoredCandidate {
                idx: idx as u32,
                doc_id: entry.doc_id,
                score: approx_sim,
            });
        }

        let cmp_cand = |a: &ScoredCandidate, b: &ScoredCandidate| {
            b.score
                .total_cmp(&a.score)
                .then_with(|| a.doc_id.cmp(&b.doc_id))
                .then_with(|| a.idx.cmp(&b.idx))
        };

        // 상위 후보(4x Oversampling)만 O(N) 부분 선택(`select_nth_unstable_by`)으로 선별
        let rescore_count = top_k.saturating_mul(4).min(scored.len());
        if rescore_count < scored.len() {
            scored.select_nth_unstable_by(rescore_count, cmp_cand);
            scored.truncate(rescore_count);
        }

        let mut dequant_buf = vec![0.0_f32; self.dimension];
        for cand in &mut scored {
            let entry = &self.entries[cand.idx as usize];
            for (dst, &code) in dequant_buf.iter_mut().zip(entry.codes.iter()) {
                *dst = entry.offset + entry.scale * (code as f32);
            }
            let norm_sq = dot_product_unrolled(&dequant_buf, &dequant_buf);
            if norm_sq <= 1e-12 || !norm_sq.is_finite() {
                cand.score = 0.0;
            } else {
                let inv_norm = 1.0 / norm_sq.sqrt();
                for v in &mut dequant_buf {
                    *v *= inv_norm;
                }
                cand.score = dot_product_unrolled(&q_norm, &dequant_buf);
            }
        }
        scored.sort_by(cmp_cand);
        scored.truncate(top_k);
        Ok(scored
            .into_iter()
            .map(|c| VectorHit {
                doc_id: c.doc_id,
                cosine_similarity: c.score,
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_selection_and_direct_index_rescore_preserve_exact_top_k_ranking() {
        let dim = 37; // non-multiple of 8 to exercise both 8-lane and tail paths
        let mut store = ScalarQuantizedVectorStore::new(dim).unwrap();
        let mut query = vec![0.0_f32; dim];
        for (i, v) in query.iter_mut().enumerate() {
            *v = ((i as f32) * 0.37).sin();
        }
        for doc_id in 0..400u64 {
            let mut emb = vec![0.0_f32; dim];
            for (i, v) in emb.iter_mut().enumerate() {
                let noise = (((doc_id.wrapping_mul(2654435761)
                    ^ (i as u64).wrapping_mul(2246822519))
                    % 1000) as f32)
                    / 500.0
                    - 1.0;
                *v = if doc_id == 257 {
                    query[i]
                } else if doc_id == 99 {
                    query[i] * 0.95 + 0.05 * noise
                } else {
                    noise
                };
            }
            store.insert(doc_id, &emb).unwrap();
        }
        let top5 = store.search(&query, 5).unwrap();
        assert_eq!(top5.len(), 5);
        assert_eq!(top5[0].doc_id, 257);
        assert_eq!(top5[1].doc_id, 99);
        assert!(top5
            .windows(2)
            .all(|w| w[0].cosine_similarity >= w[1].cosine_similarity));
    }
}
