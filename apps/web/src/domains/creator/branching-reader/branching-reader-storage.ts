/**
 * 공개 분기형 웹툰 리더의 로컬 저장소 직렬화·복원 및 로컬 미리보기(`?preview=local`) 초안 관리.
 *
 * `toonstudio.branching-reader.endings.<graphId>` 및 `toonstudio.branching-reader.progress.<graphId>` 키로
 * 진행도와 엔딩 도감을 저장하며, `graphVersion`이 달라지면 손상 없이 자동 무효화한다.
 */

import {
  BranchingNarrativeGraphSchema,
  computeBranchingNarrativeVersion,
  type BranchingNarrativeGraph,
} from "@toonstudio/contracts/branching-narrative-graph";

import { BRANCHING_DRAFT_STORAGE_KEY } from "../branching-cuttoon/branching-cuttoon-storage";
import { parseDraftOrUnifiedJson } from "../branching-cuttoon/branching-narrative-adapter";

import {
  replayBranchingReaderTrail,
  type BranchingReaderState,
  type BranchingReaderTrailStep,
} from "./branching-reader-engine";

export const BRANCHING_READER_ENDINGS_KEY_PREFIX = "toonstudio.branching-reader.endings.";
export const BRANCHING_READER_PROGRESS_KEY_PREFIX = "toonstudio.branching-reader.progress.";
export const BRANCHING_READER_LOCAL_PREVIEW_KEY_PREFIX = "toonstudio.branching-reader.local-preview.";

const SAFE_GRAPH_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/u;
const STORAGE_SCHEMA_VERSION = 1 as const;

export type BranchingReaderStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface ProgressRestoreResult {
  readonly state: BranchingReaderState | null;
  readonly status: "none" | "restored" | "invalidated";
}

export interface EndingsRestoreResult {
  readonly unlockedEndingIds: readonly string[];
  readonly status: "none" | "restored" | "invalidated";
}

/** 안전한 저장소 키용 그래프 식별자로 정규화한다. */
export function sanitizeReaderGraphId(graphId: string): string {
  const trimmed = graphId.trim();
  if (SAFE_GRAPH_KEY_PATTERN.test(trimmed)) return trimmed;
  const cleaned = trimmed.replace(/[^A-Za-z0-9_-]+/gu, "-").replace(/^[^A-Za-z0-9]+/u, "").slice(0, 96);
  return cleaned || "draft";
}

export function readerEndingsStorageKey(graphId: string): string {
  return `${BRANCHING_READER_ENDINGS_KEY_PREFIX}${sanitizeReaderGraphId(graphId)}`;
}

export function readerProgressStorageKey(graphId: string): string {
  return `${BRANCHING_READER_PROGRESS_KEY_PREFIX}${sanitizeReaderGraphId(graphId)}`;
}

export function readerLocalPreviewStorageKey(graphId: string): string {
  return `${BRANCHING_READER_LOCAL_PREVIEW_KEY_PREFIX}${sanitizeReaderGraphId(graphId)}`;
}

function safeGetItem(storage: BranchingReaderStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeRemoveItem(storage: BranchingReaderStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // 프라이빗 창·읽기 전용 저장소 오류는 무시한다.
  }
}

/** 진행 상태를 localStorage에 안전하게 저장한다. */
export function saveBranchingReaderProgress(
  storage: BranchingReaderStorage | null | undefined,
  graphId: string,
  state: BranchingReaderState,
): boolean {
  if (!storage) return false;
  try {
    const payload = {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      graphVersion: state.graphVersion,
      trail: state.trail,
    };
    storage.setItem(readerProgressStorageKey(graphId), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/** 진행 상태를 복원하며 graphVersion이 바뀌었거나 손상되면 안전하게 무효화한다. */
export function loadBranchingReaderProgress(
  storage: BranchingReaderStorage | null | undefined,
  graphId: string,
  graph: BranchingNarrativeGraph,
): ProgressRestoreResult {
  if (!storage) return { state: null, status: "none" };
  const key = readerProgressStorageKey(graphId);
  const raw = safeGetItem(storage, key);
  if (raw === null) return { state: null, status: "none" };

  try {
    const parsed = JSON.parse(raw) as {
      readonly schemaVersion?: unknown;
      readonly graphVersion?: unknown;
      readonly trail?: unknown;
    };
    const expectedVersion = computeBranchingNarrativeVersion(graph);
    if (
      !parsed
      || typeof parsed !== "object"
      || parsed.schemaVersion !== STORAGE_SCHEMA_VERSION
      || parsed.graphVersion !== expectedVersion
      || !Array.isArray(parsed.trail)
      || parsed.trail.length === 0
    ) {
      safeRemoveItem(storage, key);
      return { state: null, status: "invalidated" };
    }

    const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
    const validatedTrail: BranchingReaderTrailStep[] = [];
    for (let i = 0; i < parsed.trail.length; i += 1) {
      const item = parsed.trail[i] as Partial<BranchingReaderTrailStep> | null;
      if (!item || typeof item !== "object" || typeof item.nodeId !== "string" || !nodeById.has(item.nodeId)) {
        safeRemoveItem(storage, key);
        return { state: null, status: "invalidated" };
      }
      if (i === 0 && item.nodeId !== graph.startNodeId) {
        safeRemoveItem(storage, key);
        return { state: null, status: "invalidated" };
      }
      const activatedHotspotIds = Array.isArray(item.activatedHotspotIds)
        ? item.activatedHotspotIds.filter((id): id is string => typeof id === "string")
        : [];
      validatedTrail.push({
        nodeId: item.nodeId,
        ...(typeof item.viaChoiceId === "string" ? { viaChoiceId: item.viaChoiceId } : {}),
        ...(typeof item.viaHotspotId === "string" ? { viaHotspotId: item.viaHotspotId } : {}),
        activatedHotspotIds,
      });
    }
    return { state: replayBranchingReaderTrail(graph, validatedTrail), status: "restored" };
  } catch {
    safeRemoveItem(storage, key);
    return { state: null, status: "invalidated" };
  }
}

/** 해금된 엔딩 목록을 localStorage에 안전하게 저장한다. */
export function saveBranchingReaderEndings(
  storage: BranchingReaderStorage | null | undefined,
  graphId: string,
  graphVersion: string,
  unlockedEndingIds: readonly string[],
): boolean {
  if (!storage) return false;
  try {
    const payload = {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      graphVersion,
      unlockedEndingIds: [...new Set(unlockedEndingIds)],
    };
    storage.setItem(readerEndingsStorageKey(graphId), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/** 해금된 엔딩 목록을 복원하며 graphVersion이 달라지면 안전하게 무효화한다. */
export function loadBranchingReaderEndings(
  storage: BranchingReaderStorage | null | undefined,
  graphId: string,
  graph: BranchingNarrativeGraph,
): EndingsRestoreResult {
  if (!storage) return { unlockedEndingIds: [], status: "none" };
  const key = readerEndingsStorageKey(graphId);
  const raw = safeGetItem(storage, key);
  if (raw === null) return { unlockedEndingIds: [], status: "none" };

  try {
    const parsed = JSON.parse(raw) as {
      readonly schemaVersion?: unknown;
      readonly graphVersion?: unknown;
      readonly unlockedEndingIds?: unknown;
    };
    const expectedVersion = computeBranchingNarrativeVersion(graph);
    if (
      !parsed
      || typeof parsed !== "object"
      || parsed.schemaVersion !== STORAGE_SCHEMA_VERSION
      || parsed.graphVersion !== expectedVersion
      || !Array.isArray(parsed.unlockedEndingIds)
    ) {
      safeRemoveItem(storage, key);
      return { unlockedEndingIds: [], status: "invalidated" };
    }
    const endingIds = new Set(graph.nodes.filter((n) => n.kind === "ending").map((n) => n.id));
    const filtered = parsed.unlockedEndingIds.filter(
      (id): id is string => typeof id === "string" && endingIds.has(id),
    );
    return { unlockedEndingIds: [...new Set(filtered)], status: "restored" };
  } catch {
    safeRemoveItem(storage, key);
    return { unlockedEndingIds: [], status: "invalidated" };
  }
}

/** 작가 오프라인/미리보기용 로컬 분기 그래프를 저장한다(`?preview=local`). */
export function saveLocalBranchingPreviewDraft(
  storage: Pick<Storage, "setItem"> | null | undefined,
  graphId: string,
  graph: BranchingNarrativeGraph,
): boolean {
  if (!storage) return false;
  const validated = BranchingNarrativeGraphSchema.safeParse(graph);
  if (!validated.success) return false;
  try {
    storage.setItem(readerLocalPreviewStorageKey(graphId), JSON.stringify(validated.data));
    return true;
  } catch {
    return false;
  }
}

/** `?preview=local` 전용 로컬 미리보기 초안을 읽고, 없으면 컷툰 로컬 초안으로 안전 폴백한다. */
export function loadLocalBranchingPreviewDraft(
  storage: Pick<Storage, "getItem"> | null | undefined,
  graphId: string,
): BranchingNarrativeGraph | null {
  if (!storage) return null;
  try {
    const previewRaw = storage.getItem(readerLocalPreviewStorageKey(graphId));
    if (previewRaw) {
      const parsed = parseDraftOrUnifiedJson(previewRaw);
      if (parsed) return parsed;
    }
    const fallbackRaw = storage.getItem(BRANCHING_DRAFT_STORAGE_KEY);
    return fallbackRaw ? parseDraftOrUnifiedJson(fallbackRaw) : null;
  } catch {
    return null;
  }
}
