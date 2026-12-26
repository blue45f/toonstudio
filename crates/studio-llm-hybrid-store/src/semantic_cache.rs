//! 테넌트 격리 + TTL + 코사인 임계치 기반 초저지연 LLM 시맨틱 프롬프트 캐시.
//!
//! - 동일 테넌트·작업(`task`) 경계 내에서만 캐시를 조회해 미공개 원고의 교차 사용자 유출을 원천 차단한다.
//! - 정규화 임베딩 코사인 유사도가 `similarity_threshold`(기본 `0.96`) 이상이고 TTL 이내면
//!   외부 LLM 호출 없이 서브밀리초(`< 0.2ms`) 만에 캐시된 응답을 반환한다.

use crate::scalar_quantizer::{asymmetric_dot_f32_i8, QuantizedVector};
use crate::vector_hnsw::{
    dot_product_unrolled, normalize_l2, normalize_l2_into, STACK_NORM_MAX_DIM,
};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

/// SQ8(`i8`) 양자화 비대칭 내적의 노름 편차 마진(`±0.02`).
///
/// 엔트리는 메모리 절감(약 75%)을 위해 SQ8(`i8` + `scale`/`offset`) 형태로 유지한다.
/// 비대칭 `f32 × i8` 내적이 `similarity_threshold` 근방(`|sim - threshold| < 0.02`)에 걸리면
/// 역양자화 후 L2 정규화한 코사인 유사도로 재점수화해 노름 드리프트에 따른 오탐·누락을 줄인다.
pub const SQ8_BORDERLINE_MARGIN: f32 = 0.02;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct SemanticCacheConfig {
    pub dimension: usize,
    pub max_entries: usize,
    pub similarity_threshold: f32,
    pub ttl_ms: u64,
}

impl Default for SemanticCacheConfig {
    fn default() -> Self {
        Self {
            dimension: 384,
            max_entries: 1024,
            similarity_threshold: 0.96,
            ttl_ms: 15 * 60 * 1_000,
        }
    }
}

#[derive(Debug, Clone)]
struct CacheEntry {
    tenant_scope: String,
    task: String,
    quantized_embedding: QuantizedVector,
    response_payload: String,
    provider: String,
    model: String,
    expires_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SemanticCacheHit {
    pub response_payload: String,
    pub provider: String,
    pub model: String,
    pub similarity: f32,
}

/// 시맨틱 캐시 저장 요청 페이로드.
#[derive(Debug, Clone)]
pub struct SemanticCacheWrite<'a> {
    pub tenant_scope: String,
    pub task: String,
    pub query_embedding: &'a [f32],
    pub response_payload: String,
    pub provider: String,
    pub model: String,
    pub now_ms: u64,
}

#[derive(Debug, Clone)]
pub struct SemanticPromptCache {
    config: SemanticCacheConfig,
    entries: VecDeque<CacheEntry>,
    monotonic_expiry: bool,
    hits: u64,
    misses: u64,
}

impl SemanticPromptCache {
    pub fn new(config: SemanticCacheConfig) -> Result<Self, String> {
        if config.dimension == 0 || config.max_entries == 0 {
            return Err("시맨틱 캐시 dimension과 max_entries는 1 이상이어야 합니다.".to_string());
        }
        Ok(Self {
            config,
            entries: VecDeque::with_capacity(config.max_entries.min(256)),
            monotonic_expiry: true,
            hits: 0,
            misses: 0,
        })
    }

    pub fn stats(&self) -> (usize, u64, u64) {
        (self.entries.len(), self.hits, self.misses)
    }

    pub fn embedding_footprint_bytes(&self) -> usize {
        self.entries
            .iter()
            .map(|e| e.quantized_embedding.footprint_bytes())
            .sum()
    }

    #[inline]
    fn evict_expired(&mut self, now_ms: u64) {
        if self.monotonic_expiry {
            while self
                .entries
                .front()
                .is_some_and(|e| e.expires_at_ms <= now_ms)
            {
                self.entries.pop_front();
            }
        } else {
            self.entries.retain(|e| e.expires_at_ms > now_ms);
        }
    }

    pub fn lookup(
        &mut self,
        tenant_scope: &str,
        task: &str,
        query_embedding: &[f32],
        now_ms: u64,
    ) -> Result<Option<SemanticCacheHit>, String> {
        if query_embedding.len() != self.config.dimension {
            return Err(format!(
                "시맨틱 캐시 차원 불일치: 기대 {}, 입력 {}",
                self.config.dimension,
                query_embedding.len()
            ));
        }
        self.evict_expired(now_ms);
        let mut stack_buf = [0.0_f32; STACK_NORM_MAX_DIM];
        let heap_buf;
        let q_norm: &[f32] = if self.config.dimension <= STACK_NORM_MAX_DIM {
            let dst = &mut stack_buf[..self.config.dimension];
            normalize_l2_into(query_embedding, dst);
            dst
        } else {
            heap_buf = normalize_l2(query_embedding);
            &heap_buf
        };
        let q_sum: f32 = q_norm.iter().copied().sum();

        let threshold = self.config.similarity_threshold;
        let prefilter = threshold - SQ8_BORDERLINE_MARGIN;
        let mut dequant_buf: Option<Vec<f32>> = None;
        let mut best: Option<(f32, usize)> = None;
        for (idx, entry) in self.entries.iter().enumerate() {
            if entry.tenant_scope != tenant_scope || entry.task != task {
                continue;
            }
            let approx_sim = asymmetric_dot_f32_i8(q_norm, q_sum, &entry.quantized_embedding);
            if approx_sim < prefilter {
                continue;
            }
            let sim = if (approx_sim - threshold).abs() < SQ8_BORDERLINE_MARGIN {
                let buf = dequant_buf.get_or_insert_with(|| vec![0.0_f32; self.config.dimension]);
                entry.quantized_embedding.dequantize_into(buf);
                let norm_sq = dot_product_unrolled(buf, buf);
                if norm_sq <= 1e-12 || !norm_sq.is_finite() {
                    0.0
                } else {
                    let inv_norm = 1.0 / norm_sq.sqrt();
                    for v in buf.iter_mut() {
                        *v *= inv_norm;
                    }
                    dot_product_unrolled(q_norm, buf)
                }
            } else {
                approx_sim
            };
            if sim >= threshold && best.map(|(b_sim, _)| sim > b_sim).unwrap_or(true) {
                best = Some((sim, idx));
            }
        }

        if let Some((similarity, idx)) = best {
            self.hits += 1;
            let hit_entry = &self.entries[idx];
            return Ok(Some(SemanticCacheHit {
                response_payload: hit_entry.response_payload.clone(),
                provider: hit_entry.provider.clone(),
                model: hit_entry.model.clone(),
                similarity,
            }));
        }

        self.misses += 1;
        Ok(None)
    }

    pub fn put(&mut self, input: SemanticCacheWrite<'_>) -> Result<(), String> {
        if input.query_embedding.len() != self.config.dimension {
            return Err(format!(
                "시맨틱 캐시 저장 차원 불일치: 기대 {}, 입력 {}",
                self.config.dimension,
                input.query_embedding.len()
            ));
        }
        self.evict_expired(input.now_ms);
        if self.entries.len() >= self.config.max_entries {
            self.entries.pop_front();
        }
        let expires_at_ms = input.now_ms.saturating_add(self.config.ttl_ms);
        if self
            .entries
            .back()
            .is_some_and(|e| expires_at_ms < e.expires_at_ms)
        {
            self.monotonic_expiry = false;
        }
        self.entries.push_back(CacheEntry {
            tenant_scope: input.tenant_scope,
            task: input.task,
            quantized_embedding: QuantizedVector::from_raw(input.query_embedding),
            response_payload: input.response_payload,
            provider: input.provider,
            model: input.model,
            expires_at_ms,
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn borderline_sq8_rescore_preserves_normalized_cosine_accuracy_and_footprint() {
        let dim = 128;
        let threshold = 0.96_f32;
        let mut cache = SemanticPromptCache::new(SemanticCacheConfig {
            dimension: dim,
            max_entries: 16,
            similarity_threshold: threshold,
            ttl_ms: 10_000,
        })
        .unwrap();

        let base: Vec<f32> = (0..dim).map(|i| ((i as f32) * 0.17).sin()).collect();
        cache
            .put(SemanticCacheWrite {
                tenant_scope: "t1".into(),
                task: "outline".into(),
                query_embedding: &base,
                response_payload: "cached".into(),
                provider: "anthropic".into(),
                model: "m".into(),
                now_ms: 10,
            })
            .unwrap();
        assert_eq!(cache.embedding_footprint_bytes(), dim + 16);

        // Construct a vector just above threshold (~0.965) and one just below (~0.955).
        let base_norm = normalize_l2(&base);
        let orth_raw: Vec<f32> = (0..dim).map(|i| ((i as f32) * 0.17).cos()).collect();
        let proj: f32 = base_norm
            .iter()
            .zip(&orth_raw)
            .map(|(a, b)| a * b)
            .sum();
        let orth: Vec<f32> = normalize_l2(
            &orth_raw
                .iter()
                .zip(&base_norm)
                .map(|(o, b)| o - proj * b)
                .collect::<Vec<_>>(),
        );
        let blend = |cos_t: f32| -> Vec<f32> {
            let sin_t = (1.0 - cos_t * cos_t).max(0.0).sqrt();
            base_norm
                .iter()
                .zip(&orth)
                .map(|(b, o)| b * cos_t + o * sin_t)
                .collect()
        };

        let hit = cache
            .lookup("t1", "outline", &blend(0.968), 20)
            .unwrap()
            .expect("borderline hit");
        assert!(hit.similarity >= threshold && hit.similarity <= 1.0001);
        assert!(cache.lookup("t1", "outline", &blend(0.952), 20).unwrap().is_none());
    }
}
