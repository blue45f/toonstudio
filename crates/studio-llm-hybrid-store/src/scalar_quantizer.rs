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

        let mut scored: Vec<VectorHit> = Vec::with_capacity(self.entries.len());
        let mut dequant_buf = vec![0.0_f32; self.dimension];

        for entry in &self.entries {
            // 빠른 선형 복원 + 8-lane 언롤 내적 (`offset * sum(q) + scale * sum(q_i * code_i)`)
            let chunks = self.dimension / 8;
            let mut q_dot = 0.0_f32;
            for c in 0..chunks {
                let b = c * 8;
                q_dot += q_norm[b] * (entry.codes[b] as f32)
                    + q_norm[b + 1] * (entry.codes[b + 1] as f32)
                    + q_norm[b + 2] * (entry.codes[b + 2] as f32)
                    + q_norm[b + 3] * (entry.codes[b + 3] as f32)
                    + q_norm[b + 4] * (entry.codes[b + 4] as f32)
                    + q_norm[b + 5] * (entry.codes[b + 5] as f32)
                    + q_norm[b + 6] * (entry.codes[b + 6] as f32)
                    + q_norm[b + 7] * (entry.codes[b + 7] as f32);
            }
            for (&qv, &cv) in q_norm[(chunks * 8)..self.dimension]
                .iter()
                .zip(&entry.codes[(chunks * 8)..self.dimension])
            {
                q_dot += qv * (cv as f32);
            }
            let approx_sim = entry.offset * q_sum + entry.scale * q_dot;
            scored.push(VectorHit {
                doc_id: entry.doc_id,
                cosine_similarity: approx_sim,
            });
        }

        scored.sort_by(|a, b| {
            b.cosine_similarity
                .total_cmp(&a.cosine_similarity)
                .then_with(|| a.doc_id.cmp(&b.doc_id))
        });

        // 상위 후보(4x Oversampling)만 정밀 역양자화 정규화 내적으로 재정렬
        let rescore_count = (top_k * 4).min(scored.len());
        for hit in scored.iter_mut().take(rescore_count) {
            if let Some(entry) = self.entries.iter().find(|e| e.doc_id == hit.doc_id) {
                for (dst, &code) in dequant_buf.iter_mut().zip(entry.codes.iter()) {
                    *dst = entry.offset + entry.scale * (code as f32);
                }
                let renorm = normalize_l2(&dequant_buf);
                hit.cosine_similarity = dot_product_unrolled(&q_norm, &renorm);
            }
        }
        scored[..rescore_count].sort_by(|a, b| {
            b.cosine_similarity
                .total_cmp(&a.cosine_similarity)
                .then_with(|| a.doc_id.cmp(&b.doc_id))
        });
        scored.truncate(top_k);
        Ok(scored)
    }
}
