/**
 * Plotr 스토리 아틀리에 로컬 기기 영속 스토어.
 *
 * - 제품 런타임에서는 `withPlanningDocument("studio-plotr-workbenches", ...)`(기기 내장 DB)를 우선 사용한다.
 * - 저장 실패 시 메모리·세션 캐시에 최신 편집을 보존하되 기기 저장 완료로 표시하지 않는다.
 * - `studio-browser-kv-authority-boundary.test.ts` 규약을 100% 준수한다(직접 localStorage 쓰기 0건).
 */
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import { createSpatialStoryBoardDocument } from "../studio-spatial-story-board-canvas";
import { withPlanningDocument } from "../studio-planning-document-store";
import { findArtStylePreset } from "./story-beat-consistency-and-batch";
import {
  findPlotrGenreTemplate,
  type PlotrGenreTemplate,
} from "./story-beat-genre-templates";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import { describeStorySource, rememberStorySource, type StoryDocumentSource } from "./story-document-index";
import { storyDocumentContentKey, validateStoryDocument } from "./story-document-validation";
import type {
  PlotrDocumentState,
  PlotrGenreTemplateId,
} from "./story-beat-types";

export const STUDIO_PLOTR_UPDATED_EVENT = "toonstudio:plotr-atelier-updated";

const memoryFallbackStore = new Map<string, string>();
const openStorySources = new Map<string, StoryDocumentSource>();
const indexedStorySources = new Map<string, StoryDocumentSource>();
const dirtyKeys = new Set<string>();
const damagedDocuments = new Map<string, string>();
const writeQueues = new Map<string, Promise<unknown>>();
export const STORY_DOCUMENT_MAX_CHARS = 64 * 1024 * 1024;

export class StoryDocumentLoadError extends Error {
  constructor(readonly reason: "corrupt" | "unavailable") {
    super(reason === "corrupt" ? "저장된 콘티 형식을 확인하지 못했어요. 원본을 보존했고 새 내용으로 덮어쓰지 않았어요." : "기기 저장소를 읽지 못했어요. 다시 불러온 뒤 편집해 주세요.");
  }
}

export function plotrStorageKey(projectId: string): string {
  const normalized = projectId.trim() || "default";
  return `toonstudio:plotr-atelier:v1:${encodeURIComponent(normalized)}`;
}

export function createEmptyPlotrDocument(projectId: string): PlotrDocumentState {
  const normalized = projectId.trim() || "default";
  return Object.freeze<PlotrDocumentState>({
    schemaVersion: 1,
    projectId: normalized,
    title: "새 이야기 콘티",
    templateId: null,
    format: "webtoon",
    inputMode: "script",
    helper: {
      genre: "로판",
      targetReader: "20대 독자",
      mood: "몰입감 있게",
      scope: "series-ep1",
      length: "medium",
      trendTags: [],
      logline: "",
      worldSettingNote: "",
    },
    rawScript: "",
    assets: Object.freeze([]),
    cuts: Object.freeze([]),
    artStyle: findArtStylePreset("anime"),
    customStylePresets: Object.freeze([]),
    panelBorderEnabled: true,
    panelBorderWidthPx: 3,
    scenes: Object.freeze([]),
    sceneSnapshots: Object.freeze([]),
    codexEntries: Object.freeze([]),
    subwayTimeline: Object.freeze({
      id: `tl-${normalized}`,
      title: "작품 이중 타임라인",
      tracks: Object.freeze([]),
      events: Object.freeze([]),
      mapPins: Object.freeze([]),
    }),
    spatialBoard: createSpatialStoryBoardDocument("작품 공간 스토리보드"),
    updatedAtIso: new Date().toISOString(),
  });
}

export function createPlotrDocumentFromTemplate(
  projectId: string,
  templateOrId: PlotrGenreTemplateId | PlotrGenreTemplate,
): PlotrDocumentState {
  const tpl =
    typeof templateOrId === "string"
      ? findPlotrGenreTemplate(templateOrId)
      : templateOrId;
  const cuts = parseScriptToPlotrCuts({
    script: tpl.rawScript,
    format: tpl.defaultFormat,
    inputMode: "script",
    worldSettingNote: tpl.helper.worldSettingNote,
    assets: tpl.assets,
    panelBorderEnabled: true,
    panelBorderWidthPx: 3,
  });
  return Object.freeze({
    schemaVersion: 1,
    projectId: projectId.trim() || "default",
    title: tpl.title,
    templateId: tpl.id,
    format: tpl.defaultFormat,
    inputMode: "script",
    helper: tpl.helper,
    rawScript: tpl.rawScript,
    assets: tpl.assets,
    cuts,
    artStyle: findArtStylePreset("anime"),
    customStylePresets: Object.freeze([]),
    panelBorderEnabled: true,
    panelBorderWidthPx: 3,
    scenes: tpl.scenes,
    sceneSnapshots: Object.freeze([]),
    codexEntries: tpl.codexEntries,
    subwayTimeline: tpl.subwayTimeline,
    spatialBoard: tpl.spatialBoard,
    updatedAtIso: new Date().toISOString(),
  });
}

export function parsePlotrDocumentState(
  raw: string | null,
  expectedProjectId: string,
): PlotrDocumentState | null {
  if (!raw) return null;
  if (raw.length > STORY_DOCUMENT_MAX_CHARS) return null;
  try {
    return validateStoryDocument(JSON.parse(raw), expectedProjectId);
  } catch {
    return null;
  }
}

function readFallbackRaw(key: string): string | null {
  const fromMemory = memoryFallbackStore.get(key);
  if (fromMemory !== undefined) return fromMemory;
  if (typeof window !== "undefined") {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return null;
}

function writeFallbackRaw(key: string, serialized: string, document: PlotrDocumentState): void {
  memoryFallbackStore.set(key, serialized);
  openStorySources.set(key, describeStorySource(document));
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(key, serialized);
    } catch {
      // 세션 저장이 막힌 환경에서는 메모리 캐시로 동작을 이어간다.
    }
  }
}

export function listOpenStorySources(): readonly StoryDocumentSource[] {
  return [...openStorySources.values()];
}

async function refreshStorySourceIndex(document: PlotrDocumentState): Promise<void> {
  const source = describeStorySource(document);
  const previous = indexedStorySources.get(source.projectId);
  if (previous?.title === source.title && previous.assetCount === source.assetCount) return;
  try {
    await rememberStorySource(source);
    indexedStorySources.set(source.projectId, source);
  } catch {
    // 탐색 목록을 갱신하지 못해도 기기에 저장한 콘티는 그대로 열 수 있다.
  }
}

export function clearPlotrMemoryStoreForTest(): void {
  memoryFallbackStore.clear();
  openStorySources.clear();
  indexedStorySources.clear();
  dirtyKeys.clear();
  damagedDocuments.clear();
  writeQueues.clear();
}

export function storyDocumentRecoveryRaw(projectId: string): string | null {
  const key = plotrStorageKey(projectId);
  return damagedDocuments.get(key) ?? readFallbackRaw(key);
}

export function storyDocumentIsUnsaved(projectId: string): boolean {
  return dirtyKeys.has(plotrStorageKey(projectId));
}

export function storyDocumentDamagedRaw(projectId: string): string | null {
  return damagedDocuments.get(plotrStorageKey(projectId)) ?? null;
}

export async function loadPlotrDocument(
  projectId: string,
): Promise<PlotrDocumentState> {
  const key = plotrStorageKey(projectId);
  const local = parsePlotrDocumentState(readFallbackRaw(key), projectId);
  if (dirtyKeys.has(key) && local) return local;
  try {
    const raw = await withPlanningDocument(
      "studio-plotr-workbenches",
      key,
      async (_store, value) => value,
    );
    const latest = parsePlotrDocumentState(readFallbackRaw(key), projectId);
    if (dirtyKeys.has(key) && latest) return latest;
    const loaded = parsePlotrDocumentState(raw, projectId);
    if (raw !== null && !loaded) {
      damagedDocuments.set(key, raw);
      throw new StoryDocumentLoadError("corrupt");
    }
    if (loaded) {
      writeFallbackRaw(key, JSON.stringify(loaded), loaded);
      damagedDocuments.delete(key);
      return loaded;
    }
    if (local) dirtyKeys.add(key);
    return local ?? createEmptyPlotrDocument(projectId);
  } catch (error) {
    if (error instanceof StoryDocumentLoadError) throw error;
    const latest = parsePlotrDocumentState(readFallbackRaw(key), projectId);
    if (latest) { dirtyKeys.add(key); return latest; }
    throw new StoryDocumentLoadError("unavailable");
  }
}

export function loadPlotrDocumentSync(projectId: string): PlotrDocumentState {
  const key = plotrStorageKey(projectId);
  const fallback = parsePlotrDocumentState(readFallbackRaw(key), projectId);
  return fallback ?? createEmptyPlotrDocument(projectId);
}

export async function savePlotrDocument(
  doc: PlotrDocumentState,
): Promise<{ readonly savedToDevice: boolean; readonly document: PlotrDocumentState }> {
  const nextDoc: PlotrDocumentState = Object.freeze({
    ...validateStoryDocument(doc),
    updatedAtIso: new Date().toISOString(),
  });
  const key = plotrStorageKey(nextDoc.projectId);
  if (damagedDocuments.has(key)) throw new StoryDocumentLoadError("corrupt");
  const serialized = JSON.stringify(nextDoc);
  if (serialized.length > STORY_DOCUMENT_MAX_CHARS) throw new Error("콘티 저장 용량이 커요. 원본을 내보낸 뒤 회차를 나눠 주세요.");
  dirtyKeys.add(key);
  writeFallbackRaw(key, serialized, nextDoc);
  const run = async () => {
    let savedToDevice = false;
    try {
      await withPlanningDocument("studio-plotr-workbenches", key, async (store) => {
        await store.set(key, serialized);
      });
      savedToDevice = true;
      await refreshStorySourceIndex(nextDoc);
    } catch {
      // 최신 편집과 dirty 표시는 유지하며 호출자가 재시도·백업을 제공한다.
    }
    if (memoryFallbackStore.get(key) === serialized) {
      if (savedToDevice) dirtyKeys.delete(key);
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(STUDIO_PLOTR_UPDATED_EVENT, { detail: nextDoc }));
    }
    return { savedToDevice, document: nextDoc };
  };
  const pending = (writeQueues.get(key) ?? Promise.resolve()).then(run, run);
  writeQueues.set(key, pending);
  void pending.finally(() => { if (writeQueues.get(key) === pending) writeQueues.delete(key); }).catch(() => undefined);
  return pending;
}

/** 원고 인계는 실제 쓰기 순서·기기 잠금 안에서 원본과 현재 권한을 다시 검사한다. */
export async function savePlotrDocumentIfUnchanged(
  doc: PlotrDocumentState,
  expectedContentKey: string,
  isCurrent: () => boolean,
): Promise<{ readonly savedToDevice: true; readonly document: PlotrDocumentState }> {
  const nextDoc = Object.freeze({ ...validateStoryDocument(doc), updatedAtIso: new Date().toISOString() });
  const key = plotrStorageKey(nextDoc.projectId);
  const serialized = JSON.stringify(nextDoc);
  if (serialized.length > STORY_DOCUMENT_MAX_CHARS) throw new Error("콘티 저장 용량이 커요. 원본을 내보낸 뒤 회차를 나눠 주세요.");
  const conflict = () => new Error("원고나 편집 권한이 변경되어 인계를 중단했어요. 최신 원고를 확인한 뒤 다시 시도해 주세요.");
  const run = () => withPlanningDocument("studio-plotr-workbenches", key, async (store, raw) => {
    if (!isCurrent()) throw conflict();
    if (damagedDocuments.has(key)) throw new StoryDocumentLoadError("corrupt");
    const cachedRaw = readFallbackRaw(key);
    const cached = parsePlotrDocumentState(cachedRaw, nextDoc.projectId);
    const persisted = parsePlotrDocumentState(raw, nextDoc.projectId);
    if (raw !== null && !persisted) throw new StoryDocumentLoadError("corrupt");
    const latest = dirtyKeys.has(key) && cached ? cached : persisted ?? cached ?? createEmptyPlotrDocument(nextDoc.projectId);
    if (storyDocumentContentKey(latest) !== expectedContentKey || !isCurrent()) throw conflict();
    await store.set(key, serialized);
    if (await store.get(key) !== serialized) throw new Error("인계한 원고의 기기 저장을 확인하지 못했어요. 기존 원본과 복원함을 확인해 주세요.");
    // 저장 도중 들어온 새 편집·새 계정 화면을 이전 인계 결과로 바꾸지 않는다.
    if (readFallbackRaw(key) !== cachedRaw || !isCurrent()) throw conflict();
    writeFallbackRaw(key, serialized, nextDoc);
    dirtyKeys.delete(key);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(STUDIO_PLOTR_UPDATED_EVENT, { detail: nextDoc }));
    return { savedToDevice: true as const, document: nextDoc };
  });
  const pending = (writeQueues.get(key) ?? Promise.resolve()).then(run, run);
  writeQueues.set(key, pending);
  void pending.finally(() => { if (writeQueues.get(key) === pending) writeQueues.delete(key); }).catch(() => undefined);
  return pending;
}


/** 클라우드 복원은 기존 문서·복구 캐시가 없는 새 프로젝트 키에서만 시작한다. */
export async function stageNewPlotrDocument(
  doc: PlotrDocumentState, isCurrent: () => boolean,
): Promise<{ readonly document: PlotrDocumentState; readonly rollback: () => Promise<void> }> {
  const document = Object.freeze({ ...validateStoryDocument(doc) });
  const key = plotrStorageKey(document.projectId); const serialized = JSON.stringify(document);
  if (serialized.length > STORY_DOCUMENT_MAX_CHARS) throw new Error("복원할 콘티가 기기 저장 용량 한도를 넘어요.");
  const conflict = () => new Error("복원 대상에 기존 원고·편집이 있거나 계정이 변경됐어요. 기존 데이터는 유지했어요.");
  const removeWritten = async (store: StudioAsyncKeyValueStore) => {
    const raw = await store.get(key); const cached = readFallbackRaw(key);
    if (raw !== serialized || dirtyKeys.has(key) || damagedDocuments.has(key) || (cached !== null && cached !== serialized)) throw conflict();
    await store.delete(key);
    if (await store.get(key) !== null) throw new Error("복원 중단 후 임시 원고 정리를 확인하지 못했어요.");
    if (memoryFallbackStore.get(key) === serialized) {
      memoryFallbackStore.delete(key);
      openStorySources.delete(key);
    }
    if (typeof window !== "undefined" && window.sessionStorage.getItem(key) === serialized) window.sessionStorage.removeItem(key);
  };
  const queued = <T,>(run: () => Promise<T>): Promise<T> => {
    const pending = (writeQueues.get(key) ?? Promise.resolve()).then(run, run); writeQueues.set(key, pending);
    void pending.finally(() => { if (writeQueues.get(key) === pending) writeQueues.delete(key); }).catch(() => undefined);
    return pending;
  };
  await queued(() => withPlanningDocument("studio-plotr-workbenches", key, async (store, raw) => {
    if (!isCurrent() || raw !== null || readFallbackRaw(key) !== null || dirtyKeys.has(key) || damagedDocuments.has(key)) throw conflict();
    try {
      await store.set(key, serialized);
      if (await store.get(key) !== serialized) throw new Error("복원한 콘티를 다시 읽어 확인하지 못했어요.");
      if (!isCurrent() || readFallbackRaw(key) !== null) throw conflict();
    } catch (cause) {
      // 손상된 응답이나 다른 내용은 지우지 않는다. 잠금 안에서 자신의 정확한 원문만 회수한다.
      if (await store.get(key) === serialized) {
        try { await removeWritten(store); }
        catch (cleanupError) { throw new AggregateError([cause, cleanupError], "임시 콘티 복원과 정리에 실패했어요.", { cause: cleanupError }); }
      }
      throw cause;
    }
  }));
  return { document, rollback: () => queued(() => withPlanningDocument("studio-plotr-workbenches", key, async (store) => removeWritten(store))) };
}
