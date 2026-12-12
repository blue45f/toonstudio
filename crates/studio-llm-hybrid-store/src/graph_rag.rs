//! 웹툰 도메인 특화 GraphRAG 지식 그래프(에피소드·컷·캐릭터·대사·화풍 바이블) k-hop 컨텍스트 어셈블러.
//!
//! - 순수 벡터 검색이 놓치는 관계형 서사 맥락("3화 12컷에 등장한 캐릭터의 복장 규정과 직전 대사 톤")을
//!   방향성 가중치 그래프 BFS 탐색과 토큰 예산 프루닝으로 조립한다.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StoryEntityKind {
    Series,
    Episode,
    SceneCut,
    Character,
    Dialogue,
    StyleBible,
    LocationProp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StoryRelationKind {
    AppearsInCut,
    SpeaksDialogue,
    FollowsCut,
    FollowsStyleBible,
    LocatedAt,
    RelationshipWith,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoryGraphNode {
    pub entity_id: u64,
    pub kind: StoryEntityKind,
    pub title: String,
    pub summary: String,
    pub estimated_tokens: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoryGraphEdge {
    pub from_id: u64,
    pub to_id: u64,
    pub relation: StoryRelationKind,
    /// 서사 연관 가중치 (`0.0..=1.0`).
    pub weight: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssembledGraphContext {
    pub ordered_entities: Vec<StoryGraphNode>,
    pub traversed_edges: Vec<StoryGraphEdge>,
    pub total_tokens: u32,
    pub truncated_by_budget: bool,
}

#[derive(Debug, Clone, Default)]
pub struct StoryKnowledgeGraph {
    nodes: HashMap<u64, StoryGraphNode>,
    outgoing: HashMap<u64, Vec<StoryGraphEdge>>,
    incoming: HashMap<u64, Vec<StoryGraphEdge>>,
}

impl StoryKnowledgeGraph {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn node_count(&self) -> usize {
        self.nodes.len()
    }

    pub fn upsert_node(&mut self, node: StoryGraphNode) {
        self.nodes.insert(node.entity_id, node);
    }

    pub fn add_edge(&mut self, edge: StoryGraphEdge) {
        let clamped = StoryGraphEdge {
            weight: edge.weight.clamp(0.0, 1.0),
            ..edge
        };
        self.outgoing
            .entry(clamped.from_id)
            .or_default()
            .push(clamped.clone());
        self.incoming
            .entry(clamped.to_id)
            .or_default()
            .push(clamped);
    }

    /// 하이브리드 검색 시드 노드(`seed_ids`)에서 최대 `max_hops`까지 양방향 탐색한 뒤,
    /// 거리 감쇠 가중치 순으로 정렬해 `token_budget` 안에 들어오는 최적 LLM 프롬프트 컨텍스트를 조립한다.
    pub fn assemble_subgraph_context(
        &self,
        seed_ids: &[u64],
        max_hops: usize,
        token_budget: u32,
    ) -> AssembledGraphContext {
        if seed_ids.is_empty() || token_budget == 0 {
            return AssembledGraphContext {
                ordered_entities: Vec::new(),
                traversed_edges: Vec::new(),
                total_tokens: 0,
                truncated_by_budget: false,
            };
        }

        let mut best_priority: HashMap<u64, f32> = HashMap::new();
        let mut queue: VecDeque<(u64, usize, f32)> = VecDeque::new();
        let mut visited_depth: HashMap<u64, usize> = HashMap::new();
        let mut collected_edges: Vec<StoryGraphEdge> = Vec::new();
        let mut seen_edges: HashSet<(u64, u64, StoryRelationKind)> = HashSet::new();

        for (rank_idx, &seed) in seed_ids.iter().enumerate() {
            if !self.nodes.contains_key(&seed) {
                continue;
            }
            let base_score = 1.0 / (1.0 + rank_idx as f32 * 0.15);
            best_priority.insert(seed, base_score);
            visited_depth.insert(seed, 0);
            queue.push_back((seed, 0, base_score));
        }

        while let Some((curr_id, depth, curr_score)) = queue.pop_front() {
            if depth >= max_hops {
                continue;
            }
            let next_depth = depth + 1;
            let hop_decay = 0.65_f32;

            let neighbors = self
                .outgoing
                .get(&curr_id)
                .into_iter()
                .flatten()
                .map(|e| (e.to_id, e))
                .chain(
                    self.incoming
                        .get(&curr_id)
                        .into_iter()
                        .flatten()
                        .map(|e| (e.from_id, e)),
                );

            for (next_id, edge) in neighbors {
                if !self.nodes.contains_key(&next_id) {
                    continue;
                }
                if seen_edges.insert((edge.from_id, edge.to_id, edge.relation)) {
                    collected_edges.push(edge.clone());
                }
                let next_score = curr_score * hop_decay * edge.weight.max(0.1);
                let prev_best = best_priority.get(&next_id).copied().unwrap_or(0.0);
                if next_score > prev_best {
                    best_priority.insert(next_id, next_score);
                }
                let prev_depth = visited_depth.get(&next_id).copied().unwrap_or(usize::MAX);
                if next_depth < prev_depth {
                    visited_depth.insert(next_id, next_depth);
                    queue.push_back((next_id, next_depth, next_score));
                }
            }
        }

        let mut ranked_ids: Vec<(u64, f32)> = best_priority.into_iter().collect();
        ranked_ids.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        let mut ordered_entities = Vec::new();
        let mut included_set = HashSet::new();
        let mut total_tokens = 0_u32;
        let mut truncated_by_budget = false;

        for (entity_id, _) in ranked_ids {
            if let Some(node) = self.nodes.get(&entity_id) {
                if total_tokens.saturating_add(node.estimated_tokens) > token_budget {
                    truncated_by_budget = true;
                    continue;
                }
                total_tokens += node.estimated_tokens;
                included_set.insert(entity_id);
                ordered_entities.push(node.clone());
            }
        }

        let traversed_edges = collected_edges
            .into_iter()
            .filter(|e| included_set.contains(&e.from_id) && included_set.contains(&e.to_id))
            .collect();

        AssembledGraphContext {
            ordered_entities,
            traversed_edges,
            total_tokens,
            truncated_by_budget,
        }
    }
}
