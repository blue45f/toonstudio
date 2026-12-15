#![forbid(unsafe_code)]
//! ACID 커밋 훅 ↔ `studio_unified_fabric::TransactionalOutboxRelay` + `studio_llm_hybrid_store` 통합 브리지.

use crate::storage_traits::{
    HybridIndexSink, KnowledgeChunkEvent, MemoryFactEvent, StoryEdgeEvent, ToonDbError, TxnId,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use studio_llm_hybrid_store::{
    AgentBranchMemoryStore, AgentMemoryFact, Bm25Config, HnswConfig, HybridDocumentRecord,
    HybridRagQuery, HybridRagResponse, SemanticCacheConfig, SemanticCacheHit, SemanticCacheWrite,
    StoryEntityKind, StoryGraphEdge, StoryRelationKind, StudioHybridRagEngine,
};
use studio_unified_fabric::{
    crc32_ieee, LeasedOutboxBatch, OutboxEvent, OutboxMutationOp, OutboxRelayPolicy,
    OutboxRelayTelemetry, RelayCircuitState, TransactionalOutboxRelay,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
enum StagedBridgeEvent {
    Chunk(ChunkStagePayload),
    Edge(EdgeStagePayload),
    Memory(MemoryStagePayload),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ChunkStagePayload {
    chunk_id: u64,
    tenant_id: String,
    project_id: String,
    entity_kind: String,
    title: String,
    content_text: String,
    estimated_tokens: u32,
    embedding: Vec<f32>,
    deleted: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
struct EdgeStagePayload {
    from_id: u64,
    to_id: u64,
    relation_kind: String,
    weight: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MemoryStagePayload {
    branch_name: String,
    parent_branch: Option<String>,
    fact_key: Option<String>,
    payload_json: Option<String>,
    tombstone: bool,
}

/// 하이브리드 RAG + Outbox 통합 브리지 설정.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HybridBridgeConfig {
    pub dimension: usize,
    pub max_neighbors: usize,
    pub ef_search: usize,
    pub cache_max_entries: usize,
    pub cache_similarity_threshold: f32,
    pub cache_ttl_ms: u64,
}

impl Default for HybridBridgeConfig {
    fn default() -> Self {
        Self {
            dimension: 1024,
            max_neighbors: 16,
            ef_search: 48,
            cache_max_entries: 512,
            cache_similarity_threshold: 0.96,
            cache_ttl_ms: 15 * 60 * 1_000,
        }
    }
}
/// ACID 커밋 훅을 `TransactionalOutboxRelay`와 `StudioHybridRagEngine`에 연결하는 브리지.
#[derive(Debug)]
pub struct HybridRagBridge {
    config: HybridBridgeConfig,
    rag: StudioHybridRagEngine,
    memory: AgentBranchMemoryStore,
    outbox: TransactionalOutboxRelay,
    next_outbox_seq: u64,
    staged_by_txn: HashMap<TxnId, Vec<StagedBridgeEvent>>,
}

impl HybridRagBridge {
    pub fn new(config: HybridBridgeConfig) -> Result<Self, ToonDbError> {
        let rag = StudioHybridRagEngine::new(
            HnswConfig {
                dimension: config.dimension,
                max_neighbors: config.max_neighbors,
                ef_search: config.ef_search,
            },
            Bm25Config::default(),
            SemanticCacheConfig {
                dimension: config.dimension,
                max_entries: config.cache_max_entries,
                similarity_threshold: config.cache_similarity_threshold,
                ttl_ms: config.cache_ttl_ms,
            },
        )
        .map_err(ToonDbError::Bridge)?;

        Ok(Self {
            config,
            rag,
            memory: AgentBranchMemoryStore::new(),
            outbox: TransactionalOutboxRelay::new(OutboxRelayPolicy::default(), 0),
            next_outbox_seq: 1,
            staged_by_txn: HashMap::new(),
        })
    }

    pub fn dimension(&self) -> usize {
        self.config.dimension
    }

    pub fn rag(&self) -> &StudioHybridRagEngine {
        &self.rag
    }

    pub fn rag_mut(&mut self) -> &mut StudioHybridRagEngine {
        &mut self.rag
    }

    pub fn memory(&self) -> &AgentBranchMemoryStore {
        &self.memory
    }

    pub fn memory_mut(&mut self) -> &mut AgentBranchMemoryStore {
        &mut self.memory
    }

    pub fn query_hybrid(&self, req: &HybridRagQuery) -> Result<HybridRagResponse, ToonDbError> {
        self.rag.query_hybrid_rag(req).map_err(ToonDbError::Bridge)
    }

    pub fn cache_put(&mut self, write: SemanticCacheWrite<'_>) -> Result<(), ToonDbError> {
        self.rag
            .semantic_cache_mut()
            .put(write)
            .map_err(ToonDbError::Bridge)
    }

    pub fn cache_lookup(
        &mut self,
        tenant_scope: &str,
        task: &str,
        query_embedding: &[f32],
        now_ms: u64,
    ) -> Result<Option<SemanticCacheHit>, ToonDbError> {
        self.rag
            .semantic_cache_mut()
            .lookup(tenant_scope, task, query_embedding, now_ms)
            .map_err(ToonDbError::Bridge)
    }

    pub fn get_branch_fact(
        &self,
        branch: &str,
        key: &str,
    ) -> Result<Option<AgentMemoryFact>, ToonDbError> {
        self.memory
            .get_fact(branch, key)
            .map_err(ToonDbError::Bridge)
    }

    pub fn lease_outbox_batch(
        &mut self,
        now_ms: u64,
    ) -> Result<Option<LeasedOutboxBatch>, ToonDbError> {
        self.outbox
            .lease_next_batch(now_ms)
            .map_err(|e| ToonDbError::Bridge(format!("{e:?}")))
    }

    pub fn ack_outbox_batch(&mut self, lease_epoch: u64) -> Result<bool, ToonDbError> {
        self.outbox
            .ack_leased_batch(lease_epoch)
            .map_err(|e| ToonDbError::Bridge(format!("{e:?}")))
    }

    pub fn nack_outbox_batch(
        &mut self,
        lease_epoch: u64,
        now_ms: u64,
    ) -> Result<RelayCircuitState, ToonDbError> {
        self.outbox
            .nack_leased_batch(lease_epoch, now_ms)
            .map_err(|e| ToonDbError::Bridge(format!("{e:?}")))
    }

    pub fn outbox_telemetry(&self) -> OutboxRelayTelemetry {
        self.outbox.telemetry()
    }
}
impl HybridIndexSink for HybridRagBridge {
    fn stage_knowledge_chunk(
        &mut self,
        txn_id: TxnId,
        event: KnowledgeChunkEvent,
    ) -> Result<(), ToonDbError> {
        self.staged_by_txn
            .entry(txn_id)
            .or_default()
            .push(StagedBridgeEvent::Chunk(ChunkStagePayload {
                chunk_id: event.chunk_id,
                tenant_id: event.tenant_id,
                project_id: event.project_id,
                entity_kind: event.entity_kind,
                title: event.title,
                content_text: event.content_text,
                estimated_tokens: event.estimated_tokens,
                embedding: event.embedding,
                deleted: event.deleted,
            }));
        Ok(())
    }

    fn stage_story_edge(
        &mut self,
        txn_id: TxnId,
        event: StoryEdgeEvent,
    ) -> Result<(), ToonDbError> {
        self.staged_by_txn
            .entry(txn_id)
            .or_default()
            .push(StagedBridgeEvent::Edge(EdgeStagePayload {
                from_id: event.from_id,
                to_id: event.to_id,
                relation_kind: event.relation_kind,
                weight: event.weight,
            }));
        Ok(())
    }

    fn stage_memory_fact(
        &mut self,
        txn_id: TxnId,
        event: MemoryFactEvent,
    ) -> Result<(), ToonDbError> {
        self.staged_by_txn
            .entry(txn_id)
            .or_default()
            .push(StagedBridgeEvent::Memory(MemoryStagePayload {
                branch_name: event.branch_name,
                parent_branch: event.parent_branch,
                fact_key: event.fact_key,
                payload_json: event.payload_json,
                tombstone: event.tombstone,
            }));
        Ok(())
    }

    fn on_transaction_committed(&mut self, txn_id: TxnId) -> Result<(), ToonDbError> {
        let Some(events) = self.staged_by_txn.remove(&txn_id) else {
            return Ok(());
        };
        for event in events {
            self.apply_committed_event(event)?;
        }
        Ok(())
    }

    fn on_transaction_rolled_back(&mut self, txn_id: TxnId) -> Result<(), ToonDbError> {
        self.staged_by_txn.remove(&txn_id);
        Ok(())
    }
}

impl HybridRagBridge {
    fn apply_committed_event(&mut self, event: StagedBridgeEvent) -> Result<(), ToonDbError> {
        match event {
            StagedBridgeEvent::Chunk(chunk) => self.apply_chunk_event(chunk),
            StagedBridgeEvent::Edge(edge) => self.apply_edge_event(edge),
            StagedBridgeEvent::Memory(mem) => self.apply_memory_event(mem),
        }
    }

    fn apply_chunk_event(&mut self, chunk: ChunkStagePayload) -> Result<(), ToonDbError> {
        if !chunk.deleted && chunk.embedding.len() == self.config.dimension {
            let kind = parse_entity_kind(&chunk.entity_kind);
            let rec = HybridDocumentRecord {
                doc_id: chunk.chunk_id,
                tenant_id: chunk.tenant_id.clone(),
                project_id: chunk.project_id.clone(),
                entity_kind: kind,
                title: chunk.title.clone(),
                content: chunk.content_text.clone(),
                estimated_tokens: chunk.estimated_tokens,
            };
            self.rag
                .upsert_document(rec, &chunk.embedding)
                .map_err(ToonDbError::Bridge)?;
        }
        let op = if chunk.deleted {
            OutboxMutationOp::SoftDeleteNode
        } else {
            OutboxMutationOp::UpsertNode
        };
        let payload_bytes = serde_json::to_vec(&chunk)
            .map_err(|e| ToonDbError::Serialization(format!("Outbox JSON 직렬화 오류: {e}")))?;
        self.enqueue_outbox_record(
            chunk.project_id,
            "main".to_string(),
            format!("chunk:{}", chunk.chunk_id),
            op,
            &payload_bytes,
        )
    }

    fn apply_edge_event(&mut self, edge: EdgeStagePayload) -> Result<(), ToonDbError> {
        let relation = parse_relation_kind(&edge.relation_kind);
        self.rag.knowledge_graph_mut().add_edge(StoryGraphEdge {
            from_id: edge.from_id,
            to_id: edge.to_id,
            relation,
            weight: edge.weight,
        });
        let payload_bytes = serde_json::to_vec(&edge)
            .map_err(|e| ToonDbError::Serialization(format!("간선 직렬화 오류: {e}")))?;
        self.enqueue_outbox_record(
            "graph".to_string(),
            "main".to_string(),
            format!("edge:{}:{}", edge.from_id, edge.to_id),
            OutboxMutationOp::UpsertNode,
            &payload_bytes,
        )
    }

    fn apply_memory_event(&mut self, mem: MemoryStagePayload) -> Result<(), ToonDbError> {
        if self.memory.get_fact(&mem.branch_name, "__probe").is_err() {
            let parent = mem.parent_branch.as_deref().unwrap_or("main");
            if mem.branch_name != "main" {
                let _ = self.memory.fork_branch(parent, &mem.branch_name);
            }
        }
        if let Some(key) = &mem.fact_key {
            if mem.tombstone {
                self.memory
                    .delete_fact(&mem.branch_name, key)
                    .map_err(ToonDbError::Bridge)?;
            } else {
                let val = mem
                    .payload_json
                    .clone()
                    .unwrap_or_else(|| "null".to_string());
                self.memory
                    .put_fact(&mem.branch_name, key.clone(), val)
                    .map_err(ToonDbError::Bridge)?;
            }
        }
        let payload_bytes = serde_json::to_vec(&mem)
            .map_err(|e| ToonDbError::Serialization(format!("메모리 직렬화 오류: {e}")))?;
        let node_id = mem.fact_key.unwrap_or_else(|| "branch-init".to_string());
        self.enqueue_outbox_record(
            "agent-memory".to_string(),
            mem.branch_name,
            node_id,
            if mem.tombstone {
                OutboxMutationOp::SoftDeleteNode
            } else {
                OutboxMutationOp::UpsertNode
            },
            &payload_bytes,
        )
    }

    fn enqueue_outbox_record(
        &mut self,
        project_id: String,
        branch_id: String,
        node_id: String,
        op: OutboxMutationOp,
        payload_bytes: &[u8],
    ) -> Result<(), ToonDbError> {
        let seq = self.next_outbox_seq;
        self.next_outbox_seq += 1;
        let crc = crc32_ieee(payload_bytes);
        self.outbox
            .enqueue_event(OutboxEvent {
                outbox_seq: seq,
                project_id,
                branch_id,
                node_id,
                op,
                payload_crc32: crc,
                arrow_payload_bytes: payload_bytes.len(),
            })
            .map_err(|e| ToonDbError::Bridge(format!("Outbox 적재 실패: {e:?}")))?;
        Ok(())
    }
}
fn parse_entity_kind(raw: &str) -> StoryEntityKind {
    match raw.trim().to_ascii_lowercase().as_str() {
        "series" => StoryEntityKind::Series,
        "episode" => StoryEntityKind::Episode,
        "scene_cut" => StoryEntityKind::SceneCut,
        "character" => StoryEntityKind::Character,
        "dialogue" => StoryEntityKind::Dialogue,
        "style_bible" => StoryEntityKind::StyleBible,
        _ => StoryEntityKind::LocationProp,
    }
}

fn parse_relation_kind(raw: &str) -> StoryRelationKind {
    match raw.trim().to_ascii_lowercase().as_str() {
        "appears_in_cut" => StoryRelationKind::AppearsInCut,
        "speaks_dialogue" => StoryRelationKind::SpeaksDialogue,
        "follows_cut" => StoryRelationKind::FollowsCut,
        "follows_style_bible" => StoryRelationKind::FollowsStyleBible,
        "located_at" => StoryRelationKind::LocatedAt,
        _ => StoryRelationKind::RelationshipWith,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acid_commit_stages_and_flushes_to_rag_branch_memory_and_outbox() {
        let mut bridge = HybridRagBridge::new(HybridBridgeConfig {
            dimension: 4,
            ..HybridBridgeConfig::default()
        })
        .unwrap();

        bridge
            .stage_knowledge_chunk(
                10,
                KnowledgeChunkEvent {
                    chunk_id: 1,
                    tenant_id: "t1".into(),
                    project_id: "p1".into(),
                    entity_kind: "character".into(),
                    title: "강민우 시트".into(),
                    content_text: "은색 회중시계를 지닌 형사".into(),
                    estimated_tokens: 20,
                    embedding: vec![0.9, 0.1, 0.0, 0.0],
                    deleted: false,
                },
            )
            .unwrap();
        bridge.on_transaction_rolled_back(10).unwrap();
        assert_eq!(bridge.rag().document_count(), 0);
        assert_eq!(bridge.outbox_telemetry().pending_queue_len, 0);

        bridge
            .stage_knowledge_chunk(
                11,
                KnowledgeChunkEvent {
                    chunk_id: 2,
                    tenant_id: "t1".into(),
                    project_id: "p1".into(),
                    entity_kind: "scene_cut".into(),
                    title: "1화 4컷".into(),
                    content_text: "강민우가 비 오는 옥상에 선다".into(),
                    estimated_tokens: 25,
                    embedding: vec![0.85, 0.15, 0.0, 0.0],
                    deleted: false,
                },
            )
            .unwrap();
        bridge
            .stage_memory_fact(
                11,
                MemoryFactEvent {
                    branch_name: "main".into(),
                    parent_branch: None,
                    fact_key: Some("mood".into()),
                    payload_json: Some("\"noir\"".into()),
                    tombstone: false,
                },
            )
            .unwrap();
        bridge.on_transaction_committed(11).unwrap();

        assert_eq!(bridge.rag().document_count(), 1);
        assert_eq!(bridge.outbox_telemetry().pending_queue_len, 2);
        let batch = bridge.lease_outbox_batch(100).unwrap().unwrap();
        assert_eq!(batch.events.len(), 2);
        bridge.ack_outbox_batch(batch.lease_epoch).unwrap();

        let fact = bridge.get_branch_fact("main", "mood").unwrap().unwrap();
        assert_eq!(fact.value_json, "\"noir\"");
    }
}
