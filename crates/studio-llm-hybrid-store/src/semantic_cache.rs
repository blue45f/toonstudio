//! 테넌트 격리 + TTL + 코사인 임계치 기반 초저지연 LLM 시맨틱 프롬프트 캐시.
//!
//! - 동일 테넌트·작업(`task`) 경계 내에서만 캐시를 조회해 미공개 원고의 교차 사용자 유출을 원천 차단한다.
//! - 정규화 임베딩 코사인 유사도가 `similarity_threshold`(기본 `0.96`) 이상이고 TTL 이내면
//!   외부 LLM 호출 없이 서브밀리초(`< 0.2ms`) 만에 캐시된 응답을 반환한다.

use crate::vector_hnsw::{dot_product_unrolled, normalize_l2};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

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
    normalized_embedding: Vec<f32>,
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
            hits: 0,
            misses: 0,
        })
    }

    pub fn stats(&self) -> (usize, u64, u64) {
        (self.entries.len(), self.hits, self.misses)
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
        self.entries.retain(|e| e.expires_at_ms > now_ms);
        let q_norm = normalize_l2(query_embedding);

        let mut best: Option<(f32, usize)> = None;
        for (idx, entry) in self.entries.iter().enumerate() {
            if entry.tenant_scope != tenant_scope || entry.task != task {
                continue;
            }
            let sim = dot_product_unrolled(&q_norm, &entry.normalized_embedding);
            if sim >= self.config.similarity_threshold
                && best.map(|(b_sim, _)| sim > b_sim).unwrap_or(true)
            {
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
        self.entries.retain(|e| e.expires_at_ms > input.now_ms);
        if self.entries.len() >= self.config.max_entries {
            self.entries.pop_front();
        }
        self.entries.push_back(CacheEntry {
            tenant_scope: input.tenant_scope,
            task: input.task,
            normalized_embedding: normalize_l2(input.query_embedding),
            response_payload: input.response_payload,
            provider: input.provider,
            model: input.model,
            expires_at_ms: input.now_ms.saturating_add(self.config.ttl_ms),
        });
        Ok(())
    }
}
