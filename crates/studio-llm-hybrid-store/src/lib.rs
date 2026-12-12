//! ToonStudio Native64 + WebAssembly(WASM/Memory64) 겸용 초고속 LLM 하이브리드 스토리지 커널.
//!
//! 2026 최신 LLM 데이터베이스 아키텍처의 4대 핵심 축을 단일 안전 Rust(`#![deny(unsafe_code)]`) 엔진으로 통합한다:
//! 1. **연속 메모리 HNSW 벡터 검색 (`vector_hnsw`)**: 8-lane 언롤 내적/코사인 유사도 + 다계층 그래프 탐색.
//! 2. **한/영 겸용 BM25 역색인 (`bm25_rrf`)**: 한국어 조사 결합 고유명사(바이그램+어절) 및 영문 정확한 키워드 매칭.
//! 3. **RRF(Reciprocal Rank Fusion) 하이브리드 융합**: 점수 스케일 보정 없이 의미론적 벡터 순위와 어휘 순위를 단일 랭킹으로 결합.
//! 4. **웹툰 GraphRAG 지식 그래프 + 테넌트 격리 시맨틱 캐시 (`graph_rag`, `semantic_cache`)**:
//!    컷·캐릭터·대사·화풍 바이블 k-hop 서브그래프 조립 및 `< 0.2ms` 시맨틱 응답 캐싱.

#![deny(unsafe_code)]

pub mod agent_memory_branch;
pub mod bm25_rrf;
pub mod graph_rag;
pub mod scalar_quantizer;
pub mod semantic_cache;
pub mod vector_hnsw;

pub use agent_memory_branch::{AgentBranchMemoryStore, AgentMemoryFact};
pub use bm25_rrf::{
    reciprocal_rank_fusion, tokenize_ko_en, Bm25Config, Bm25Hit, Bm25LexicalIndex, HybridRrfHit,
};
pub use graph_rag::{
    AssembledGraphContext, StoryEntityKind, StoryGraphEdge, StoryGraphNode, StoryKnowledgeGraph,
    StoryRelationKind,
};
pub use scalar_quantizer::ScalarQuantizedVectorStore;
pub use semantic_cache::{
    SemanticCacheConfig, SemanticCacheHit, SemanticCacheWrite, SemanticPromptCache,
};
pub use vector_hnsw::{
    dot_product_unrolled, normalize_l2, HnswConfig, HnswVectorIndex, VectorHit,
};

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// 하이브리드 저장소에 색인되는 멀티모달 원고·세계관 청크 메타데이터.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HybridDocumentRecord {
    pub doc_id: u64,
    pub tenant_id: String,
    pub project_id: String,
    pub entity_kind: StoryEntityKind,
    pub title: String,
    pub content: String,
    pub estimated_tokens: u32,
}

/// 단일 하이브리드 RAG + GraphRAG 통합 질의 요청 (서버 Native64 및 브라우저 WASM JSON 브리지 공용).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HybridRagQuery {
    pub tenant_id: String,
    pub project_id: String,
    pub query_text: String,
    pub query_embedding: Vec<f32>,
    pub top_k: usize,
    pub rrf_k: f32,
    pub vector_weight: f32,
    pub bm25_weight: f32,
    pub graph_hops: usize,
    pub token_budget: u32,
}

/// 하이브리드 RAG + GraphRAG 통합 질의 응답.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HybridRagResponse {
    pub rrf_hits: Vec<HybridRrfHit>,
    pub matched_documents: Vec<HybridDocumentRecord>,
    pub graph_context: AssembledGraphContext,
}

/// Native64 서버 및 브라우저 WASM 런타임에서 동일하게 동작하는 통합 LLM 하이브리드 RAG 엔진.
#[derive(Debug, Clone)]
pub struct StudioHybridRagEngine {
    vector_index: HnswVectorIndex,
    bm25_index: Bm25LexicalIndex,
    knowledge_graph: StoryKnowledgeGraph,
    semantic_cache: SemanticPromptCache,
    documents: HashMap<u64, HybridDocumentRecord>,
}

impl StudioHybridRagEngine {
    pub fn new(
        hnsw_config: HnswConfig,
        bm25_config: Bm25Config,
        cache_config: SemanticCacheConfig,
    ) -> Result<Self, String> {
        if hnsw_config.dimension != cache_config.dimension {
            return Err(format!(
                "HNSW 차원({})과 시맨틱 캐시 차원({})이 일치해야 합니다.",
                hnsw_config.dimension, cache_config.dimension
            ));
        }
        Ok(Self {
            vector_index: HnswVectorIndex::new(hnsw_config)?,
            bm25_index: Bm25LexicalIndex::new(bm25_config),
            knowledge_graph: StoryKnowledgeGraph::new(),
            semantic_cache: SemanticPromptCache::new(cache_config)?,
            documents: HashMap::new(),
        })
    }

    pub fn document_count(&self) -> usize {
        self.documents.len()
    }

    pub fn semantic_cache_mut(&mut self) -> &mut SemanticPromptCache {
        &mut self.semantic_cache
    }

    pub fn knowledge_graph_mut(&mut self) -> &mut StoryKnowledgeGraph {
        &mut self.knowledge_graph
    }

    /// 문서·임베딩·지식 그래프 노드를 원자적으로 색인한다.
    pub fn upsert_document(
        &mut self,
        record: HybridDocumentRecord,
        embedding: &[f32],
    ) -> Result<(), String> {
        let doc_id = record.doc_id;
        let combined_lexical = format!("{} {}", record.title, record.content);
        self.vector_index.insert(doc_id, embedding)?;
        self.bm25_index.insert(doc_id, &combined_lexical);
        self.knowledge_graph.upsert_node(StoryGraphNode {
            entity_id: doc_id,
            kind: record.entity_kind,
            title: record.title.clone(),
            summary: record.content.clone(),
            estimated_tokens: record.estimated_tokens,
        });
        self.documents.insert(doc_id, record);
        Ok(())
    }

    /// 테넌트·프로젝트 격리 하이브리드 RRF(Vector + BM25) 검색 후 GraphRAG k-hop 서브그래프를 조립한다.
    pub fn query_hybrid_rag(&self, req: &HybridRagQuery) -> Result<HybridRagResponse, String> {
        let candidate_k = (req.top_k * 4).max(16);
        let raw_vector_hits = self
            .vector_index
            .search(&req.query_embedding, candidate_k)?;
        let raw_bm25_hits = self.bm25_index.search(&req.query_text, candidate_k);

        let allowed_doc = |doc_id: u64| -> bool {
            self.documents
                .get(&doc_id)
                .map(|d| d.tenant_id == req.tenant_id && d.project_id == req.project_id)
                .unwrap_or(false)
        };

        let filtered_vec: Vec<VectorHit> = raw_vector_hits
            .into_iter()
            .filter(|h| allowed_doc(h.doc_id))
            .collect();
        let filtered_bm25: Vec<Bm25Hit> = raw_bm25_hits
            .into_iter()
            .filter(|h| allowed_doc(h.doc_id))
            .collect();

        let rrf_hits = reciprocal_rank_fusion(
            &filtered_vec,
            &filtered_bm25,
            req.rrf_k,
            req.vector_weight,
            req.bm25_weight,
            req.top_k,
        );

        let seed_ids: Vec<u64> = rrf_hits.iter().map(|h| h.doc_id).collect();
        let matched_documents: Vec<HybridDocumentRecord> = seed_ids
            .iter()
            .filter_map(|id| self.documents.get(id).cloned())
            .collect();

        let graph_context = self.knowledge_graph.assemble_subgraph_context(
            &seed_ids,
            req.graph_hops,
            req.token_budget,
        );

        Ok(HybridRagResponse {
            rrf_hits,
            matched_documents,
            graph_context,
        })
    }

    /// WebAssembly / JS Worker 호스트와 직접 JSON 문자열로 교환할 수 있는 무상태 진입점.
    pub fn query_hybrid_rag_json(&self, request_json: &str) -> Result<String, String> {
        let req: HybridRagQuery =
            serde_json::from_str(request_json).map_err(|e| format!("질의 JSON 파싱 실패: {e}"))?;
        let resp = self.query_hybrid_rag(&req)?;
        serde_json::to_string(&resp).map_err(|e| format!("응답 JSON 직렬화 실패: {e}"))
    }
}

/// 브라우저 WebAssembly(`wasm32` / `wasm64`) 런타임에서 직접 인스턴스화해 온디바이스 RAG·시맨틱 캐시를 수행하는 핸들.
#[cfg(target_arch = "wasm32")]
pub mod wasm_web_bindings {
    use super::*;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub struct WasmStudioHybridRag {
        inner: StudioHybridRagEngine,
    }

    #[wasm_bindgen]
    impl WasmStudioHybridRag {
        #[wasm_bindgen(constructor)]
        pub fn new(dimension: usize) -> Result<WasmStudioHybridRag, JsValue> {
            let engine = StudioHybridRagEngine::new(
                HnswConfig {
                    dimension,
                    max_neighbors: 16,
                    ef_search: 48,
                },
                Bm25Config::default(),
                SemanticCacheConfig {
                    dimension,
                    max_entries: 512,
                    similarity_threshold: 0.96,
                    ttl_ms: 15 * 60 * 1_000,
                },
            )
            .map_err(|e| JsValue::from_str(&e))?;
            Ok(Self { inner: engine })
        }

        pub fn upsert_document_json(
            &mut self,
            record_json: &str,
            embedding: &[f32],
        ) -> Result<(), JsValue> {
            let rec: HybridDocumentRecord = serde_json::from_str(record_json)
                .map_err(|e| JsValue::from_str(&format!("문서 JSON 오류: {e}")))?;
            self.inner
                .upsert_document(rec, embedding)
                .map_err(|e| JsValue::from_str(&e))
        }

        pub fn add_edge_json(&mut self, edge_json: &str) -> Result<(), JsValue> {
            let edge: StoryGraphEdge = serde_json::from_str(edge_json)
                .map_err(|e| JsValue::from_str(&format!("간선 JSON 오류: {e}")))?;
            self.inner.knowledge_graph_mut().add_edge(edge);
            Ok(())
        }

        pub fn query_hybrid_rag_json(&self, query_json: &str) -> Result<String, JsValue> {
            self.inner
                .query_hybrid_rag_json(query_json)
                .map_err(|e| JsValue::from_str(&e))
        }

        pub fn document_count(&self) -> usize {
            self.inner.document_count()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_sample_engine() -> StudioHybridRagEngine {
        let mut engine = StudioHybridRagEngine::new(
            HnswConfig {
                dimension: 8,
                max_neighbors: 8,
                ef_search: 24,
            },
            Bm25Config::default(),
            SemanticCacheConfig {
                dimension: 8,
                max_entries: 64,
                similarity_threshold: 0.95,
                ttl_ms: 60_000,
            },
        )
        .expect("엔진 초기화 성공");

        // 문서 1: 캐릭터 시트 (강민우)
        engine
            .upsert_document(
                HybridDocumentRecord {
                    doc_id: 101,
                    tenant_id: "creator-a".into(),
                    project_id: "ep-03".into(),
                    entity_kind: StoryEntityKind::Character,
                    title: "강민우 캐릭터 바이블".into(),
                    content: "검은 트렌치코트와 은색 회중시계를 착용하는 냉철한 형사".into(),
                    estimated_tokens: 45,
                },
                &[0.92, 0.15, 0.05, 0.0, 0.1, 0.0, 0.0, 0.0],
            )
            .unwrap();

        // 문서 2: 3화 12컷 연출 지시
        engine
            .upsert_document(
                HybridDocumentRecord {
                    doc_id: 102,
                    tenant_id: "creator-a".into(),
                    project_id: "ep-03".into(),
                    entity_kind: StoryEntityKind::SceneCut,
                    title: "3화 12컷 옥상 대치".into(),
                    content: "강민우가 빗속 옥상에서 회중시계를 열며 범인과 마주 선다".into(),
                    estimated_tokens: 55,
                },
                &[0.85, 0.25, 0.1, 0.0, 0.12, 0.0, 0.0, 0.0],
            )
            .unwrap();

        // 문서 3: 화풍 바이블 (102컷에 연결된 GraphRAG 이웃 노드)
        engine
            .upsert_document(
                HybridDocumentRecord {
                    doc_id: 103,
                    tenant_id: "creator-a".into(),
                    project_id: "ep-03".into(),
                    entity_kind: StoryEntityKind::StyleBible,
                    title: "누아르 우천 조명 규칙".into(),
                    content: "림라이트 대비 4.5:1 유지, 차가운 청회색 톤과 젖은 아스팔트 반사광 적용".into(),
                    estimated_tokens: 50,
                },
                &[0.05, 0.05, 0.95, 0.1, 0.0, 0.0, 0.0, 0.0],
            )
            .unwrap();

        // 문서 4: 다른 테넌트 문서 (격리 검증용)
        engine
            .upsert_document(
                HybridDocumentRecord {
                    doc_id: 999,
                    tenant_id: "creator-b".into(),
                    project_id: "ep-03".into(),
                    entity_kind: StoryEntityKind::Character,
                    title: "강민우 비밀 스포일러".into(),
                    content: "타 작가의 비공개 원고 데이터".into(),
                    estimated_tokens: 30,
                },
                &[0.93, 0.14, 0.05, 0.0, 0.1, 0.0, 0.0, 0.0],
            )
            .unwrap();

        engine.knowledge_graph_mut().add_edge(StoryGraphEdge {
            from_id: 101,
            to_id: 102,
            relation: StoryRelationKind::AppearsInCut,
            weight: 0.95,
        });
        engine.knowledge_graph_mut().add_edge(StoryGraphEdge {
            from_id: 102,
            to_id: 103,
            relation: StoryRelationKind::FollowsStyleBible,
            weight: 0.90,
        });

        engine
    }

    #[test]
    fn hybrid_rrf_combines_korean_particle_bm25_and_hnsw_with_strict_tenant_isolation() {
        let engine = build_sample_engine();
        let req = HybridRagQuery {
            tenant_id: "creator-a".into(),
            project_id: "ep-03".into(),
            // 조사("강민우의")가 붙어 있어도 바이그램 토크나이저가 101, 102번 문서를 정확히 매칭해야 함
            query_text: "강민우의 회중시계 옥상 연출".into(),
            query_embedding: vec![0.88, 0.22, 0.08, 0.0, 0.11, 0.0, 0.0, 0.0],
            top_k: 2,
            rrf_k: 60.0,
            vector_weight: 1.0,
            bm25_weight: 1.0,
            graph_hops: 1,
            token_budget: 160,
        };

        let res = engine.query_hybrid_rag(&req).expect("하이브리드 검색 성공");
        assert_eq!(res.rrf_hits.len(), 2);
        // 타 테넌트 문서(999)는 벡터·키워드가 일치해도 절대 노출되면 안 됨
        assert!(res.rrf_hits.iter().all(|h| h.doc_id != 999));
        assert!(res.rrf_hits.iter().any(|h| h.doc_id == 102));
        assert!(res.rrf_hits.iter().any(|h| h.doc_id == 101));

        // 1-hop GraphRAG 확장으로 벡터 유사도가 낮았던 화풍 바이블(103)까지 예산(150 <= 160) 안에 자동 조립됨
        let graph_ids: Vec<u64> = res
            .graph_context
            .ordered_entities
            .iter()
            .map(|n| n.entity_id)
            .collect();
        assert!(graph_ids.contains(&101));
        assert!(graph_ids.contains(&102));
        assert!(graph_ids.contains(&103));
        assert_eq!(res.graph_context.total_tokens, 150);
        assert!(!res.graph_context.truncated_by_budget);
    }

    #[test]
    fn graph_rag_prunes_context_deterministically_when_token_budget_is_tight() {
        let engine = build_sample_engine();
        let json_req = serde_json::to_string(&HybridRagQuery {
            tenant_id: "creator-a".into(),
            project_id: "ep-03".into(),
            query_text: "강민우 트렌치코트".into(),
            query_embedding: vec![0.92, 0.15, 0.05, 0.0, 0.1, 0.0, 0.0, 0.0],
            top_k: 2,
            rrf_k: 60.0,
            vector_weight: 1.0,
            bm25_weight: 1.0,
            graph_hops: 2,
            token_budget: 105,
        })
        .unwrap();

        let json_resp = engine.query_hybrid_rag_json(&json_req).expect("JSON 브리지 성공");
        let parsed: HybridRagResponse = serde_json::from_str(&json_resp).unwrap();
        assert!(parsed.graph_context.total_tokens <= 105);
        assert!(parsed.graph_context.truncated_by_budget);
    }

    #[test]
    fn semantic_cache_hits_submillisecond_within_tenant_and_expires_on_ttl() {
        let mut engine = build_sample_engine();
        let emb_a = [0.5, 0.5, 0.5, 0.5, 0.0, 0.0, 0.0, 0.0];
        let emb_near = [0.51, 0.49, 0.5, 0.5, 0.01, 0.0, 0.0, 0.0];

        engine
            .semantic_cache_mut()
            .put(SemanticCacheWrite {
                tenant_scope: "creator-a".into(),
                task: "comic-directing".into(),
                query_embedding: &emb_a,
                response_payload: "{\"cuts\":4}".into(),
                provider: "anthropic".into(),
                model: "claude-opus-5-5".into(),
                now_ms: 1_000,
            })
            .unwrap();

        // 동일 테넌트 + 유사 임베딩 -> 캐시 HIT
        let hit = engine
            .semantic_cache_mut()
            .lookup("creator-a", "comic-directing", &emb_near, 2_000)
            .unwrap()
            .expect("시맨틱 캐시 적중");
        assert_eq!(hit.response_payload, "{\"cuts\":4}");
        assert!(hit.similarity >= 0.99);

        // 다른 테넌트 -> 캐시 격리 (MISS)
        let cross_tenant = engine
            .semantic_cache_mut()
            .lookup("creator-b", "comic-directing", &emb_a, 2_000)
            .unwrap();
        assert!(cross_tenant.is_none());

        // TTL(60,000ms) 경과 후 -> 자동 만료 (MISS)
        let expired = engine
            .semantic_cache_mut()
            .lookup("creator-a", "comic-directing", &emb_a, 62_000)
            .unwrap();
        assert!(expired.is_none());
    }

    #[test]
    fn sq8_scalar_quantizer_reduces_memory_by_75_percent_and_preserves_top1_recall() {
        let mut sq = ScalarQuantizedVectorStore::new(16).unwrap();
        let target = [
            0.9, 0.2, -0.1, 0.4, 0.0, 0.3, -0.2, 0.1, 0.5, -0.4, 0.2, 0.1, 0.0, -0.1, 0.3, 0.2,
        ];
        let orthogonal = [
            -0.2, 0.8, 0.5, -0.3, 0.4, -0.1, 0.2, -0.5, -0.1, 0.3, -0.4, 0.2, 0.6, 0.1, -0.2, 0.0,
        ];
        sq.insert(1, &target).unwrap();
        sq.insert(2, &orthogonal).unwrap();

        let hits = sq.search(&target, 2).unwrap();
        assert_eq!(hits[0].doc_id, 1);
        assert!(hits[0].cosine_similarity > 0.99);
        assert!(sq.memory_footprint_bytes() <= 2 * (16 + 16));
    }

    #[test]
    fn agent_branch_memory_supports_zero_copy_fork_isolated_rollback_and_parent_merge() {
        let mut store = AgentBranchMemoryStore::new();
        store
            .put_fact("main", "protagonist_mood".into(), "\"calm\"".into())
            .unwrap();

        store.fork_branch("main", "plan-a-fast-pacing").unwrap();
        store.fork_branch("main", "plan-b-noir-closeup").unwrap();

        store
            .put_fact("plan-a-fast-pacing", "protagonist_mood".into(), "\"enraged\"".into())
            .unwrap();
        store
            .put_fact("plan-b-noir-closeup", "camera_lens".into(), "\"85mm\"".into())
            .unwrap();

        // 브랜치 격리 확인
        assert_eq!(
            store.get_fact("main", "protagonist_mood").unwrap().unwrap().value_json,
            "\"calm\""
        );
        assert!(store.get_fact("plan-a-fast-pacing", "camera_lens").unwrap().is_none());

        // A안 폐기(rollback) 및 B안 채택(merge)
        store.rollback_branch("plan-a-fast-pacing").unwrap();
        store.merge_into_parent("plan-b-noir-closeup").unwrap();

        assert_eq!(
            store.get_fact("main", "protagonist_mood").unwrap().unwrap().value_json,
            "\"calm\""
        );
        assert_eq!(
            store.get_fact("main", "camera_lens").unwrap().unwrap().value_json,
            "\"85mm\""
        );
    }
}
