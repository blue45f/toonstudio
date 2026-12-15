/**
 * 스토리 어시스턴트 패널(`StudioProjectAssistantPanel` / `StudioPlotBranchIdeatorCard`)의
 * 작품 설정집·세계관 로어·회차 시놉시스 검색을 `"story-rag"` 전용 WASM64 Web Worker 레인으로 오프로딩하는 훅.
 *
 * 메인 스레드 연산 점유 시간 `0 ms`를 유지하기 위해 결정론적 문자 2-gram 해시 임베딩을
 * `Transferable` `Float32Array` 버퍼로 `"story-rag"` 워커에 위임하고,
 * 워커 미초기화 또는 JSDOM 단위 테스트 환경에서는 즉시 동기 스토리 바이블 스냅샷으로 안전 폴백합니다.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { readStudioProjectPlanning } from "../planning/studio-planning-store";
import { readStudioWorldLore } from "../planning/studio-world-lore-store";
import { ensureStudioProjectWorkspaceState } from "../project/project-workspace-store";
import type {
  WasmHybridDocumentInput,
  WasmStoryGraphEdgeInput,
} from "../wasm64/core-runtime/studio-wasm64-kernel-bridge";
import {
  getSharedStudioWasm64WorkerCoordinator,
  type StudioWasm64WorkerCoordinator,
} from "../wasm64/core-runtime/studio-wasm64-worker-coordinator";
import {
  resolveProjectStoryBibleContext,
  type ProjectStoryBibleContextSnapshot,
  type StoryBibleMatchedContextItem,
} from "./studio-ai-story-bible-bridge";

export const STORY_RAG_EMBEDDING_DIM = 32 as const;

export interface StoryRagWorkerContextState extends ProjectStoryBibleContextSnapshot {
  readonly workerOffloaded: boolean;
  readonly pointerBits: 64 | 32 | null;
}

/**
 * 한·영 텍스트를 외부 네트워크 호출 없이 결정론적 L2 정규화 `Float32Array(32)` 벡터로 투영합니다.
 */
export function projectDeterministicStoryEmbedding(
  text: string,
  dimension: number = STORY_RAG_EMBEDDING_DIM,
): Float32Array {
  const vec = new Float32Array(dimension);
  const normalized = text.trim().toLowerCase();
  if (normalized.length === 0) {
    vec[0] = 1;
    return vec;
  }
  for (let i = 0; i < normalized.length; i += 1) {
    const c1 = normalized.charCodeAt(i);
    const c2 = i + 1 < normalized.length ? normalized.charCodeAt(i + 1) : 31;
    const h = Math.imul(c1 ^ Math.imul(c2, 0x9e3779b1), 0x85ebca6b) >>> 0;
    const bucket = h % dimension;
    const sign = (h & 0x10000) === 0 ? 1 : -1;
    vec[bucket] = (vec[bucket] ?? 0) + sign;
  }
  let normSq = 0;
  for (let d = 0; d < dimension; d += 1) {
    const val = vec[d] ?? 0;
    normSq += val * val;
  }
  const invNorm = normSq > 1e-9 ? 1 / Math.sqrt(normSq) : 1;
  for (let d = 0; d < dimension; d += 1) {
    vec[d] = (vec[d] ?? 0) * invNorm;
  }
  return vec;
}

export function collectProjectStoryCorpusForWorker(
  storage: Storage,
  projectId: string,
): {
  readonly items: ReadonlyArray<{
    readonly doc: WasmHybridDocumentInput;
    readonly embedding: Float32Array;
    readonly uiKind: StoryBibleMatchedContextItem["kind"];
  }>;
  readonly edges: readonly WasmStoryGraphEdgeInput[];
} {
  const items: Array<{
    readonly doc: WasmHybridDocumentInput;
    readonly embedding: Float32Array;
    readonly uiKind: StoryBibleMatchedContextItem["kind"];
  }> = [];
  const edges: WasmStoryGraphEdgeInput[] = [];
  let nextDocId = 100;

  try {
    const workspace = ensureStudioProjectWorkspaceState(storage, projectId);
    const { bible, narrative } = workspace.story;
    const firstLocationDocId = bible.locations.length > 0 ? nextDocId + bible.characters.length : null;

    for (const ch of bible.characters) {
      const docId = nextDocId;
      nextDocId += 1;
      const profile = narrative.profiles.find((p) => p.characterId === ch.id);
      const content = [
        profile?.personality.trim(),
        profile?.speechStyle.trim() ? `말투: ${profile.speechStyle.trim()}` : "",
        profile?.motivation.trim() ? `목표: ${profile.motivation.trim()}` : "",
      ]
        .filter(Boolean)
        .join(" / ") || "등록 등장인물";
      items.push({
        uiKind: "character",
        doc: {
          doc_id: docId,
          tenant_id: "local-studio",
          project_id: projectId,
          entity_kind: "character",
          title: ch.name,
          content,
          estimated_tokens: Math.max(8, Math.ceil((ch.name.length + content.length) / 2)),
        },
        embedding: projectDeterministicStoryEmbedding(`${ch.name} ${ch.aliases.join(" ")} ${content}`),
      });
      if (firstLocationDocId !== null) {
        edges.push({
          from_id: docId,
          to_id: firstLocationDocId,
          relation: "located_at",
          weight: 0.85,
        });
      }
    }

    for (const loc of bible.locations) {
      const docId = nextDocId;
      nextDocId += 1;
      items.push({
        uiKind: "location",
        doc: {
          doc_id: docId,
          tenant_id: "local-studio",
          project_id: projectId,
          entity_kind: "location_prop",
          title: loc.name,
          content: "주요 무대 공간",
          estimated_tokens: 16,
        },
        embedding: projectDeterministicStoryEmbedding(`${loc.name} 주요 무대 공간`),
      });
    }
  } catch {
    // 스토리지 접근 실패 시 수집된 항목만 색인한다.
  }

  try {
    const lore = readStudioWorldLore(storage, projectId);
    if (lore) {
      for (const entry of lore.entries) {
        if (entry.status === "deprecated" || entry.status === "quarantined") continue;
        const docId = nextDocId;
        nextDocId += 1;
        const summary = entry.summary.trim().slice(0, 140) || "세계관 설정";
        items.push({
          uiKind: "lore",
          doc: {
            doc_id: docId,
            tenant_id: "local-studio",
            project_id: projectId,
            entity_kind: "style_bible",
            title: entry.name,
            content: summary,
            estimated_tokens: Math.max(12, Math.ceil(summary.length / 2)),
          },
          embedding: projectDeterministicStoryEmbedding(`${entry.name} ${entry.aliases.join(" ")} ${summary}`),
        });
      }
    }
  } catch {
    // ignore
  }

  try {
    const planning = readStudioProjectPlanning(storage, projectId);
    const firstPlan = planning?.plans[0];
    if (firstPlan && (firstPlan.logline.trim() || firstPlan.coreConflict?.trim())) {
      const docId = nextDocId;
      nextDocId += 1;
      const summary = [firstPlan.logline.trim(), firstPlan.coreConflict?.trim()]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 140);
      items.push({
        uiKind: "episode",
        doc: {
          doc_id: docId,
          tenant_id: "local-studio",
          project_id: projectId,
          entity_kind: "episode",
          title: `${firstPlan.episodeNumber}화 기획`,
          content: summary,
          estimated_tokens: Math.max(16, Math.ceil(summary.length / 2)),
        },
        embedding: projectDeterministicStoryEmbedding(`${firstPlan.episodeNumber}화 ${summary}`),
      });
    }
  } catch {
    // ignore
  }

  return { items, edges };
}

export async function queryStoryAssistantContextViaWorker(options: {
  readonly coordinator: StudioWasm64WorkerCoordinator;
  readonly storage: Storage;
  readonly projectId: string;
  readonly queryText: string;
  readonly signal?: AbortSignal;
}): Promise<StoryRagWorkerContextState | null> {
  const { coordinator, storage, projectId, queryText, signal } = options;
  const pointerBits = coordinator.telemetry().storyRagPointerBits;
  if (pointerBits === null) {
    return null;
  }

  const corpus = collectProjectStoryCorpusForWorker(storage, projectId);
  if (corpus.items.length === 0) {
    return {
      availableCount: 0,
      matchedItems: [],
      workerOffloaded: true,
      pointerBits,
    };
  }

  await coordinator.upsertStoryDocumentsBatch(
    corpus.items.map((entry) => ({ doc: entry.doc, embedding: entry.embedding })),
    corpus.edges,
    signal,
  );

  const ragResult = await coordinator.queryStoryHybridRag(
    {
      tenant_id: "local-studio",
      project_id: projectId,
      query_text: queryText,
      queryEmbedding: projectDeterministicStoryEmbedding(queryText),
      top_k: 5,
      rrf_k: 60,
      vector_weight: 0.45,
      bm25_weight: 0.55,
      graph_hops: 1,
      token_budget: 512,
    },
    signal,
  );

  const kindByDocId = new Map(corpus.items.map((entry) => [entry.doc.doc_id, entry.uiKind] as const));
  const matchedItems: StoryBibleMatchedContextItem[] = ragResult.matched_documents.map((doc) => ({
    id: `wasm64-rag-${doc.doc_id}`,
    kind: kindByDocId.get(doc.doc_id) ?? "lore",
    label: doc.title,
    summary: doc.content,
    matchedByKeyword: true,
  }));

  return {
    availableCount: corpus.items.length,
    matchedItems,
    workerOffloaded: true,
    pointerBits,
  };
}

export function useStudioStoryRagWorkerContext(
  projectId: string,
  prompt: string,
): StoryRagWorkerContextState {
  const syncFallback = useMemo<ProjectStoryBibleContextSnapshot>(() => {
    if (typeof window === "undefined") {
      return { availableCount: 0, matchedItems: [] };
    }
    try {
      return resolveProjectStoryBibleContext(window.localStorage, projectId, prompt);
    } catch {
      return { availableCount: 0, matchedItems: [] };
    }
  }, [projectId, prompt]);

  const [workerSnapshot, setWorkerSnapshot] = useState<StoryRagWorkerContextState | null>(null);
  const indexedKeyRef = useRef<string>("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const coordinator = getSharedStudioWasm64WorkerCoordinator();
    if (coordinator.telemetry().storyRagPointerBits === null) {
      setWorkerSnapshot(null);
      return;
    }

    const controller = new AbortController();
    const run = async () => {
      try {
        const corpus = collectProjectStoryCorpusForWorker(window.localStorage, projectId);
        const corpusKey = `${projectId}:${corpus.items.length}`;
        if (indexedKeyRef.current !== corpusKey && corpus.items.length > 0) {
          await coordinator.upsertStoryDocumentsBatch(
            corpus.items.map((entry) => ({ doc: entry.doc, embedding: entry.embedding })),
            corpus.edges,
            controller.signal,
          );
          indexedKeyRef.current = corpusKey;
        }
        if (corpus.items.length === 0) {
          if (!controller.signal.aborted) {
            setWorkerSnapshot({
              availableCount: 0,
              matchedItems: [],
              workerOffloaded: true,
              pointerBits: coordinator.telemetry().storyRagPointerBits,
            });
          }
          return;
        }
        const ragResult = await coordinator.queryStoryHybridRag(
          {
            tenant_id: "local-studio",
            project_id: projectId,
            query_text: prompt,
            queryEmbedding: projectDeterministicStoryEmbedding(prompt),
            top_k: 5,
            rrf_k: 60,
            vector_weight: 0.45,
            bm25_weight: 0.55,
            graph_hops: 1,
            token_budget: 512,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const kindByDocId = new Map(
          corpus.items.map((entry) => [entry.doc.doc_id, entry.uiKind] as const),
        );
        setWorkerSnapshot({
          availableCount: corpus.items.length,
          matchedItems: ragResult.matched_documents.map((doc) => ({
            id: `wasm64-rag-${doc.doc_id}`,
            kind: kindByDocId.get(doc.doc_id) ?? "lore",
            label: doc.title,
            summary: doc.content,
            matchedByKeyword: true,
          })),
          workerOffloaded: true,
          pointerBits: coordinator.telemetry().storyRagPointerBits,
        });
      } catch {
        if (!controller.signal.aborted) setWorkerSnapshot(null);
      }
    };
    void run();
    return () => {
      controller.abort();
    };
  }, [projectId, prompt]);

  return (
    workerSnapshot ?? {
      ...syncFallback,
      workerOffloaded: false,
      pointerBits: null,
    }
  );
}
