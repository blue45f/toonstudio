/**
 * 확장 도구 서랍의 작업 사본(localStorage) · 4구역 양방향 드래그 · 이벤트 버스.
 *
 * - `import type` 전용으로 무거운 도메인 런타임 정적 결합 0B를 유지한다.
 * - UI 스테이지 도구의 작업 결과는 원고 문서와 별개인 작업 사본에 저장하고 `toonstudio:expanded-tool-commit`
 *   이벤트로 알린다.
 * - 엔진 15종 예시 실행은 studio-expanded-tool-sample-adapters.ts로 옮겼고 여기에 아무것도 쓰지 않는다(REA 14회차).
 *   예전 "작업공간에 적용"이 남긴 `engineCommits`·엔진 envelope는 문서에 반영된 적이 없는 기록이라
 *   읽기와 지우기(clearLegacyEngineSampleRecords)만 남긴다.
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { CharacterInlineQuickState } from "../comic/StudioCharacterInlineQuickBar";
import type { UnderpaintingCharacterLabel, UnderpaintingColorJob, UnderpaintingMarkingStroke } from "../fill/studio-underpainting-three-layer-engine";
import type { StudioAdjustmentLayerSpec } from "../layer/studio-adjustment-layer";
import type { StudioBlendIfConfig } from "../layer/studio-blend-if-compositor";
import type { DialoguePageLike } from "../lettering/studio-dialogue-batch";
import { STUDIO_PLANNING_UPDATED_EVENT, readStudioProjectPlanning, writeStudioProjectPlanning } from "../planning/studio-planning-store";
import { canReplaceScopedStudioProjectRecord, isScopedStudioProjectRecord, isStudioProjectRecordMemoryOnly, markStudioProjectRecordMemoryOnly } from "../planning/studio-local-project-record-guard";
import type { StoryLivingSpecState } from "../planning/studio-story-living-spec-types";
import type { WebtoonViewAreaAspectRatio } from "../reader-preview/StudioWebtoonViewAreaOverlay";
import type { CornerPinQuad } from "../transform/studio-corner-pin-transform";
import type { RasterMeshLattice } from "../transform/studio-raster-mesh-transform";
import type { ConsistencyAssetSlot } from "./StudioConsistencyAssetStrip";
import type { SelectionContextPromptItem, SelectionRefinementToolId } from "./StudioSelectionContextPromptBar";
import type { StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";
import {
  createSampleAdjustmentLayers,
  createSampleBlendIfConfig,
  createSampleCharacterInlineState,
  createSampleConsistencySlots,
  createSampleCornerQuad,
  createSampleDialoguePages,
  createSampleMeshLattice,
  createSampleSelectionPromptItems,
  createSampleStoryLivingSpecState,
} from "./studio-expanded-tool-ui-samples";

export const STUDIO_EXPANDED_TOOL_COMMIT_EVENT = "toonstudio:expanded-tool-commit";
export const STUDIO_STORY_LIVING_SPEC_UPDATED_EVENT = "toonstudio:story-living-spec-updated";
export const DEFAULT_EXPANDED_WORKSPACE_PROJECT_ID = "active-studio-workspace";

export type StudioCanvasZoneId = "canvas-stage" | "character-dock" | "consistency-strip" | "cut-timeline";
export interface StudioCanvasZoneMeta { readonly id: StudioCanvasZoneId; readonly labelKo: string; }

export const STUDIO_CANVAS_ZONES: readonly StudioCanvasZoneMeta[] = Object.freeze([
  { id: "canvas-stage", labelKo: "캔버스 작업 영역" },
  { id: "character-dock", labelKo: "캐릭터 퀵 바" },
  { id: "consistency-strip", labelKo: "일관성 소재 스트립" },
  { id: "cut-timeline", labelKo: "활성 컷 타임라인" },
]);

export interface CanvasZoneDragTransfer {
  readonly itemId: string; readonly label: string; readonly kind: "layer" | "cut" | "character" | "background" | "prop";
  readonly fromZone: StudioCanvasZoneId; readonly toZone: StudioCanvasZoneId; readonly at: string;
}
export interface CanvasZoneDragState {
  readonly activeSourceZone: StudioCanvasZoneId; readonly lastTransfer: CanvasZoneDragTransfer | null;
  readonly zoneItemIds: Readonly<Record<StudioCanvasZoneId, readonly string[]>>;
}
export type UnderpaintingBatchWorkflowStage = "idle" | "ready-to-mark" | "marking" | "completed";
export interface UnderpaintingOutputLayerRecord {
  readonly id: string; readonly role: "lineart" | "base" | "shadow" | "highlight-mask" | "flattened";
  readonly labelKo: string; readonly blendMode: "multiply" | "normal" | "screen";
  readonly locked: boolean; readonly clipping: boolean; readonly opacityPct: number;
}
export interface UnderpaintingLiveWorkspaceState {
  readonly cutId: string; readonly lineartLayerId: string; readonly lineartLayerName: string;
  readonly lineartBlendMode: "multiply"; readonly lineartLocked: true;
  readonly activeMarkLabel: UnderpaintingCharacterLabel; readonly markingStrokes: readonly UnderpaintingMarkingStroke[];
  readonly batchCutIds: readonly string[]; readonly batchWorkflowStage: UnderpaintingBatchWorkflowStage;
  readonly lastOutputMode: UnderpaintingColorJob["outputMode"] | null;
  readonly outputLayers: readonly UnderpaintingOutputLayerRecord[]; readonly lastRunAt: string | null;
}
export interface MeshWarpLiveWorkspaceState {
  readonly mode: "mesh" | "corner-pin"; readonly targetLayerCount: number;
  readonly lattice: RasterMeshLattice; readonly cornerQuad: CornerPinQuad;
  readonly appliedCount: number; readonly lastAppliedAt: string | null;
}
export interface WebtoonViewAreaLiveState {
  readonly scrollTop: number; readonly visible: boolean; readonly aspectRatio: WebtoonViewAreaAspectRatio; readonly maskOpacity: number;
}
/** 예전 확장 도구 서랍의 "작업공간에 적용"이 남긴 기록. 예시 데이터로만 실행됐고 문서에는 반영되지 않았다. */
export interface ExpandedEngineLiveCommitRecord {
  readonly loaderId: StudioEcosystemLoaderId; readonly targetSurfaceKo: string; readonly badgeTextKo: string;
  readonly summaryKo: string; readonly params: Readonly<Record<string, string | number | boolean>>;
  readonly payload: Readonly<Record<string, unknown>>; readonly committedAt: string;
}
export interface ExpandedToolCommitEnvelope {
  readonly id: string; readonly projectId: string; readonly cutId: string; readonly layerId: string;
  readonly loaderId: StudioEcosystemLoaderId | "studio-canvas-zone-drag";
  readonly summaryKo: string; readonly committedAt: string; readonly payload?: Readonly<Record<string, unknown>>;
}
export interface StudioExpandedLiveWorkspaceState {
  readonly schemaVersion: 1; readonly projectId: string; readonly activeCutId: string; readonly activeLayerId: string; readonly updatedAt: string;
  readonly selectionItems: readonly SelectionContextPromptItem[]; readonly activeRefinementTool: SelectionRefinementToolId | null;
  readonly lastPromptSubmission: { readonly mode: "create" | "edit" | "composite"; readonly prompt: string; readonly targetIds: readonly string[]; readonly at: string } | null;
  readonly canvasZoneDrag: CanvasZoneDragState; readonly consistencySlots: readonly ConsistencyAssetSlot[];
  readonly characterInline: CharacterInlineQuickState; readonly underpainting: UnderpaintingLiveWorkspaceState;
  readonly meshWarp: MeshWarpLiveWorkspaceState;
  readonly adjustmentLayers: { readonly layers: readonly StudioAdjustmentLayerSpec[]; readonly selectedLayerId: string | null };
  readonly blendIf: StudioBlendIfConfig; readonly webtoonViewArea: WebtoonViewAreaLiveState;
  readonly dialoguePages: readonly DialoguePageLike[];
  readonly engineCommits: Readonly<Record<string, ExpandedEngineLiveCommitRecord>>;
  readonly commitHistory: readonly ExpandedToolCommitEnvelope[];
}
export type CutApprovalStatus = "draft" | "review-requested" | "approved";
export interface CutApprovalShareRecord {
  readonly cutKey: string; readonly status: CutApprovalStatus; readonly shareLinkEnabled: boolean;
  readonly shareUrl: string; readonly snapshotHash: string; readonly updatedAt: string;
}
export interface StoryLivingSpecPersistedRecord {
  readonly schemaVersion: 1; readonly projectId: string; readonly state: StoryLivingSpecState;
  readonly cutApprovals: Readonly<Record<string, CutApprovalShareRecord>>; readonly updatedAt: string;
}
export interface StorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void; }
export interface EventTargetLike {
  dispatchEvent(event: Event): boolean;
  addEventListener?(type: string, listener: EventListener): void;
  removeEventListener?(type: string, listener: EventListener): void;
}

function defaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage; } catch { return null; }
}
const defaultEventTarget = (): EventTargetLike | null => (typeof window === "undefined" ? null : window);

export function resolveActiveExpandedProjectId(overrideProjectId?: string): string {
  const explicit = overrideProjectId?.trim();
  if (explicit) return explicit;
  if (typeof window !== "undefined") {
    const match = /\/studio\/p\/([^/?#]+)/u.exec(window.location.pathname);
    if (match?.[1]) {
      try { const decoded = decodeURIComponent(match[1]).trim(); if (decoded) return decoded; } catch { return match[1]; }
    }
  }
  return DEFAULT_EXPANDED_WORKSPACE_PROJECT_ID;
}

export const studioExpandedWorkspaceStorageKey = (projectId: string): string =>
  `toonstudio:expanded-live-workspace:v1:${encodeURIComponent(projectId.trim() || DEFAULT_EXPANDED_WORKSPACE_PROJECT_ID)}`;

export const studioStoryLivingSpecStorageKey = (projectId: string): string =>
  `toonstudio:story-living-spec:v1:${encodeURIComponent(projectId.trim() || DEFAULT_EXPANDED_WORKSPACE_PROJECT_ID)}`;

export function createInitialExpandedLiveWorkspace(projectId: string, now = "2026-11-20T09:00:00.000Z"): StudioExpandedLiveWorkspaceState {
  return {
    schemaVersion: 1, projectId, activeCutId: "cut-01", activeLayerId: "layer-lineart", updatedAt: now,
    selectionItems: createSampleSelectionPromptItems(), activeRefinementTool: null, lastPromptSubmission: null,
    canvasZoneDrag: {
      activeSourceZone: "character-dock", lastTransfer: null,
      zoneItemIds: { "canvas-stage": ["sel-char-1"], "character-dock": ["char-sample-1"], "consistency-strip": ["slot-char-1", "slot-bg-1"], "cut-timeline": ["cut-01"] },
    },
    consistencySlots: createSampleConsistencySlots(),
    characterInline: createSampleCharacterInlineState(),
    underpainting: {
      cutId: "cut-01", lineartLayerId: "layer-lineart", lineartLayerName: "원본 선화",
      lineartBlendMode: "multiply", lineartLocked: true, activeMarkLabel: "A",
      markingStrokes: [{ cutId: "cut-01", label: "A", normalizedXY: [0.46, 0.34] }],
      batchCutIds: ["cut-01"], batchWorkflowStage: "idle", lastOutputMode: null,
      outputLayers: [{ id: "layer-lineart-multiply-lock", role: "lineart", labelKo: "원본 선화 (Multiply 잠금)", blendMode: "multiply", locked: true, clipping: false, opacityPct: 100 }],
      lastRunAt: null,
    },
    meshWarp: { mode: "mesh", targetLayerCount: 2, lattice: createSampleMeshLattice(240, 160, 3, 3), cornerQuad: createSampleCornerQuad(240, 160), appliedCount: 0, lastAppliedAt: null },
    adjustmentLayers: { layers: createSampleAdjustmentLayers(), selectedLayerId: "adj-sample-curves" },
    blendIf: createSampleBlendIfConfig(),
    webtoonViewArea: { scrollTop: 60, visible: true, aspectRatio: "9:19.5", maskOpacity: 0.56 },
    dialoguePages: createSampleDialoguePages(),
    engineCommits: {}, commitHistory: [],
  };
}

export function readExpandedLiveWorkspace(projectId: string, storage: StorageLike | null = defaultStorage()): StudioExpandedLiveWorkspaceState {
  const fallback = createInitialExpandedLiveWorkspace(projectId);
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(studioExpandedWorkspaceStorageKey(projectId));
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as Partial<StudioExpandedLiveWorkspaceState> | null;
    if (!parsed || !isScopedStudioProjectRecord(parsed, projectId, "workspace")) return markStudioProjectRecordMemoryOnly(fallback);
    return {
      ...fallback, ...parsed,
      canvasZoneDrag: { ...fallback.canvasZoneDrag, ...(parsed.canvasZoneDrag ?? {}), zoneItemIds: { ...fallback.canvasZoneDrag.zoneItemIds, ...(parsed.canvasZoneDrag?.zoneItemIds ?? {}) } },
      underpainting: { ...fallback.underpainting, ...(parsed.underpainting ?? {}), lineartBlendMode: "multiply", lineartLocked: true },
      meshWarp: { ...fallback.meshWarp, ...(parsed.meshWarp ?? {}) },
      adjustmentLayers: { ...fallback.adjustmentLayers, ...(parsed.adjustmentLayers ?? {}) },
      webtoonViewArea: { ...fallback.webtoonViewArea, ...(parsed.webtoonViewArea ?? {}) },
      engineCommits: { ...(parsed.engineCommits ?? {}) },
      commitHistory: Array.isArray(parsed.commitHistory) ? parsed.commitHistory : [],
    };
  } catch { return markStudioProjectRecordMemoryOnly(fallback); }
}

export function writeExpandedLiveWorkspace(state: StudioExpandedLiveWorkspaceState, storage: StorageLike | null = defaultStorage()): StudioExpandedLiveWorkspaceState {
  if (storage && canReplaceScopedStudioProjectRecord(storage, studioExpandedWorkspaceStorageKey(state.projectId), state.projectId, "workspace", state)) {
    try { storage.setItem(studioExpandedWorkspaceStorageKey(state.projectId), JSON.stringify(state)); } catch { /* 저장 한도 초과 시 메모리 유지 */ }
  }
  return state;
}

export function commitExpandedLiveWorkspace(
  projectId: string,
  loaderId: StudioEcosystemLoaderId | "studio-canvas-zone-drag",
  summaryKo: string,
  updater: (prev: StudioExpandedLiveWorkspaceState, now: string) => StudioExpandedLiveWorkspaceState,
  options?: { readonly storage?: StorageLike | null; readonly target?: EventTargetLike | null; readonly payload?: Readonly<Record<string, unknown>>; readonly now?: string },
): { readonly state: StudioExpandedLiveWorkspaceState; readonly envelope: ExpandedToolCommitEnvelope } {
  const storage = options?.storage === undefined ? defaultStorage() : options.storage;
  const target = options?.target === undefined ? defaultEventTarget() : options.target;
  const now = options?.now ?? new Date().toISOString();
  const previous = readExpandedLiveWorkspace(projectId, storage);
  const mutated = updater(previous, now);
  const envelope: ExpandedToolCommitEnvelope = {
    id: `commit-${mutated.commitHistory.length + 1}-${loaderId}`, projectId,
    cutId: mutated.activeCutId, layerId: mutated.activeLayerId, loaderId, summaryKo, committedAt: now, payload: options?.payload,
  };
  const next: StudioExpandedLiveWorkspaceState = { ...previous, ...mutated, projectId, updatedAt: now, commitHistory: [...mutated.commitHistory.slice(-29), envelope] };
  writeExpandedLiveWorkspace(next, storage);
  target?.dispatchEvent(new CustomEvent<ExpandedToolCommitEnvelope>(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, { detail: envelope }));
  return { state: next, envelope };
}

export function subscribeExpandedToolCommits(listener: (envelope: ExpandedToolCommitEnvelope) => void, target: EventTargetLike | null = defaultEventTarget()): () => void {
  if (!target?.addEventListener || !target.removeEventListener) return () => undefined;
  const handler: EventListener = (event) => { if (event instanceof CustomEvent && event.detail) listener(event.detail as ExpandedToolCommitEnvelope); };
  target.addEventListener(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, handler);
  return () => target.removeEventListener?.(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, handler);
}

/** 4구역 양방향 드래그 전송 (캔버스 ↔ 캐릭터 퀵 바 ↔ 소재 스트립 ↔ 활성 컷). */
export function dispatchCanvasZoneDragTransfer(
  projectId: string,
  transfer: Omit<CanvasZoneDragTransfer, "at">,
  options?: { readonly storage?: StorageLike | null; readonly target?: EventTargetLike | null; readonly now?: string },
): StudioExpandedLiveWorkspaceState {
  const fromLabel = STUDIO_CANVAS_ZONES.find((z) => z.id === transfer.fromZone)?.labelKo ?? transfer.fromZone;
  const toLabel = STUDIO_CANVAS_ZONES.find((z) => z.id === transfer.toZone)?.labelKo ?? transfer.toZone;
  return commitExpandedLiveWorkspace(
    projectId,
    "studio-canvas-zone-drag",
    resolveJosa(`${transfer.label} 항목을 ${fromLabel}에서 ${toLabel}(으)로 이동했어요.`),
    (prev, now) => {
      const nextZoneIds: Record<StudioCanvasZoneId, readonly string[]> = {
        ...prev.canvasZoneDrag.zoneItemIds,
        [transfer.toZone]: Array.from(new Set([...prev.canvasZoneDrag.zoneItemIds[transfer.toZone], transfer.itemId])),
      };
      let { selectionItems, consistencySlots, activeCutId } = prev;
      if (transfer.toZone === "canvas-stage" && !selectionItems.some((item) => item.id === transfer.itemId)) {
        selectionItems = [...selectionItems, { id: transfer.itemId, label: transfer.label, kind: transfer.kind }];
      } else if (transfer.toZone === "consistency-strip") {
        const category = transfer.kind === "background" ? "background" : transfer.kind === "prop" ? "prop" : "character";
        if (!consistencySlots.some((slot) => slot.name === transfer.label || slot.id === transfer.itemId)) {
          consistencySlots = [...consistencySlots, { id: `slot-drag-${transfer.itemId}`, category, name: transfer.label, pinnedCutIds: [prev.activeCutId] }];
        }
      } else if (transfer.toZone === "cut-timeline" && transfer.itemId.startsWith("cut-")) {
        activeCutId = transfer.itemId;
      }
      return {
        ...prev, activeCutId, selectionItems, consistencySlots,
        canvasZoneDrag: { activeSourceZone: transfer.fromZone, lastTransfer: { ...transfer, at: now }, zoneItemIds: nextZoneIds },
      };
    },
    { ...options, payload: { itemId: transfer.itemId, fromZone: transfer.fromZone, toZone: transfer.toZone } },
  ).state;
}

/** 2장 이상 연속 배치 시 '마킹하러 가기' 워크플로우와 3층 출력(채색/그림자/마스크) 영속화. */
export function updateUnderpaintingBatchCuts(
  projectId: string,
  batchCutIds: readonly string[],
  options?: { readonly storage?: StorageLike | null; readonly target?: EventTargetLike | null },
): StudioExpandedLiveWorkspaceState {
  const normalized = batchCutIds.length > 0 ? Array.from(new Set(batchCutIds)) : ["cut-01"];
  const nextStage: UnderpaintingBatchWorkflowStage = normalized.length >= 2 ? "ready-to-mark" : "idle";
  return commitExpandedLiveWorkspace(
    projectId,
    "underpainting-panel",
    normalized.length >= 2 ? `연속 ${normalized.length}컷 배치를 마쳤어요. 이제 마킹하러 갈 수 있어요.` : "단일 컷 언더페인팅 모드로 전환했어요.",
    (prev) => ({
      ...prev, activeCutId: normalized[0] ?? prev.activeCutId,
      underpainting: { ...prev.underpainting, cutId: normalized[0] ?? prev.underpainting.cutId, batchCutIds: normalized, batchWorkflowStage: nextStage },
    }),
    { ...options, payload: { batchCutCount: normalized.length, batchWorkflowStage: nextStage } },
  ).state;
}

export function enterUnderpaintingMarkingWorkflow(
  projectId: string,
  options?: { readonly storage?: StorageLike | null; readonly target?: EventTargetLike | null },
): StudioExpandedLiveWorkspaceState {
  return commitExpandedLiveWorkspace(
    projectId, "underpainting-panel", "연속 컷 A~F 캐릭터 마킹 단계로 진입했어요.",
    (prev) => ({ ...prev, underpainting: { ...prev.underpainting, batchWorkflowStage: "marking" } }),
    { ...options, payload: { batchWorkflowStage: "marking" } },
  ).state;
}

export function buildUnderpaintingOutputLayerRecords(job: UnderpaintingColorJob): readonly UnderpaintingOutputLayerRecord[] {
  const lineart: UnderpaintingOutputLayerRecord = { id: `${job.lineartLayerId}-multiply-lock`, role: "lineart", labelKo: "원본 선화 (Multiply 잠금)", blendMode: "multiply", locked: true, clipping: false, opacityPct: 100 };
  if (job.outputMode === "flattened") {
    return [lineart, { id: `${job.cutId}-flattened`, role: "flattened", labelKo: "합쳐진 채색", blendMode: "normal", locked: false, clipping: false, opacityPct: 100 }];
  }
  const base: UnderpaintingOutputLayerRecord = { id: `${job.cutId}-base`, role: "base", labelKo: "기본 채색층 (Normal)", blendMode: "normal", locked: false, clipping: false, opacityPct: 100 };
  if (job.outputMode === "flat_base") return [lineart, base];
  const shadow: UnderpaintingOutputLayerRecord = { id: `${job.cutId}-shadow`, role: "shadow", labelKo: "그림자 음영층 (Multiply 클리핑)", blendMode: "multiply", locked: false, clipping: true, opacityPct: Math.round((job.shadowOpacity ?? 0.48) * 100) };
  if (job.outputMode === "base_shadow") return [lineart, shadow, base];
  const highlightMask: UnderpaintingOutputLayerRecord = { id: `${job.cutId}-highlight-mask`, role: "highlight-mask", labelKo: "하이라이트·마스크층 (Screen 클리핑)", blendMode: "screen", locked: false, clipping: true, opacityPct: Math.round((job.highlightOpacity ?? 0.58) * 100) };
  return [lineart, highlightMask, shadow, base];
}

export function commitUnderpaintingJob(
  projectId: string,
  job: UnderpaintingColorJob,
  options?: { readonly storage?: StorageLike | null; readonly target?: EventTargetLike | null },
): StudioExpandedLiveWorkspaceState {
  const outputLayers = buildUnderpaintingOutputLayerRecords(job);
  return commitExpandedLiveWorkspace(
    projectId, "underpainting-panel",
    `Multiply 선화 잠금 아래 ${outputLayers.length - 1}층 언더페인팅 출력을 반영했어요 (${job.outputMode}).`,
    (prev, now) => ({
      ...prev,
      underpainting: { ...prev.underpainting, cutId: job.cutId, markingStrokes: job.markingStrokes, batchWorkflowStage: "completed", lastOutputMode: job.outputMode, outputLayers, lastRunAt: now },
    }),
    { ...options, payload: { lineartLocked: true, lineartBlendMode: "multiply", outputMode: job.outputMode, outputLayerRoles: outputLayers.map((l) => l.role) } },
  ).state;
}

/** 실제 studio-planning-store와 대사 일괄 찾기·바꾸기 페이지 양방향 동기화. */
export function readDialoguePagesFromLivePlanning(projectId: string, storage: StorageLike | null = defaultStorage()): readonly DialoguePageLike[] {
  if (storage) {
    const planning = readStudioProjectPlanning(storage, projectId);
    if (planning && planning.plans.length > 0) {
      const derived = planning.plans.map((plan) => {
        const elements: { id: string; type: "bubble" | "text"; text: string; x: number; y: number }[] = [];
        if (plan.logline.trim()) elements.push({ id: `${plan.episodeId}:logline`, type: "bubble", text: plan.logline, x: 40, y: 40 });
        if (plan.synopsis?.trim()) elements.push({ id: `${plan.episodeId}:synopsis`, type: "text", text: plan.synopsis, x: 40, y: 140 });
        plan.turningPoints.forEach((tp, idx) => {
          if (tp.trim()) elements.push({ id: `${plan.episodeId}:tp:${idx}`, type: "bubble", text: tp, x: 60, y: 240 + idx * 80 });
        });
        return { id: plan.episodeId, elements };
      }).filter((page) => page.elements.length > 0);
      if (derived.length > 0) return derived;
    }
  }
  return readExpandedLiveWorkspace(projectId, storage).dialoguePages;
}

export function commitDialoguePagesToLivePlanning(
  projectId: string,
  nextPages: readonly DialoguePageLike[],
  replacedCount: number,
  options?: { readonly storage?: StorageLike | null; readonly target?: EventTargetLike | null },
): StudioExpandedLiveWorkspaceState {
  const storage = options?.storage === undefined ? defaultStorage() : options.storage;
  const target = options?.target === undefined ? defaultEventTarget() : options.target;
  if (storage) {
    const planning = readStudioProjectPlanning(storage, projectId);
    if (planning) {
      const pageById = new Map(nextPages.map((p) => [p.id, p]));
      const nextPlans = planning.plans.map((plan) => {
        const matched = pageById.get(plan.episodeId);
        if (!matched) return plan;
        let { logline, synopsis } = plan;
        const turningPoints = [...plan.turningPoints];
        for (const el of matched.elements) {
          if (el.id === `${plan.episodeId}:logline` && typeof el.text === "string") logline = el.text;
          else if (el.id === `${plan.episodeId}:synopsis` && typeof el.text === "string") synopsis = el.text;
          else if (el.id.startsWith(`${plan.episodeId}:tp:`) && typeof el.text === "string") {
            const idx = Number(el.id.slice(`${plan.episodeId}:tp:`.length));
            if (Number.isInteger(idx) && idx >= 0 && idx < turningPoints.length) turningPoints[idx] = el.text;
          }
        }
        return { ...plan, logline, synopsis, turningPoints, revision: plan.revision + 1 };
      });
      try { writeStudioProjectPlanning(storage, { ...planning, plans: nextPlans }, target ?? undefined); } catch { /* 미초기화 프로젝트는 워크스페이스만 저장 */ }
    }
  }
  return commitExpandedLiveWorkspace(
    projectId, "story-find-replace-panel", `에피소드 대사 ${replacedCount}건을 실스토어에 일괄 반영했어요.`,
    (prev) => ({ ...prev, dialoguePages: nextPages }),
    { storage, target, payload: { replacedCount, pageCount: nextPages.length, planningEvent: STUDIO_PLANNING_UPDATED_EVENT } },
  ).state;
}

export function readProjectStoryLivingSpecRecord(projectId: string, storage: StorageLike | null = defaultStorage()): StoryLivingSpecPersistedRecord {
  const fallback: StoryLivingSpecPersistedRecord = {
    schemaVersion: 1, projectId, state: { ...createSampleStoryLivingSpecState(), projectId }, cutApprovals: {}, updatedAt: "2026-11-20T09:15:00.000Z",
  };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(studioStoryLivingSpecStorageKey(projectId));
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoryLivingSpecPersistedRecord> | null;
    if (!parsed?.state || !isScopedStudioProjectRecord(parsed, projectId, "story")) return markStudioProjectRecordMemoryOnly(fallback);
    return { schemaVersion: 1, projectId, state: parsed.state, cutApprovals: parsed.cutApprovals ?? {}, updatedAt: parsed.updatedAt ?? fallback.updatedAt };
  } catch { return markStudioProjectRecordMemoryOnly(fallback); }
}

export function writeProjectStoryLivingSpecRecord(
  projectId: string,
  record: StoryLivingSpecPersistedRecord,
  options?: { readonly storage?: StorageLike | null; readonly target?: EventTargetLike | null },
): StoryLivingSpecPersistedRecord {
  const storage = options?.storage === undefined ? defaultStorage() : options.storage;
  const target = options?.target === undefined ? defaultEventTarget() : options.target;
  if (isStudioProjectRecordMemoryOnly(record) || !isScopedStudioProjectRecord(record, projectId, "story")) return record;
  const normalized: StoryLivingSpecPersistedRecord = { ...record, schemaVersion: 1, projectId, updatedAt: new Date().toISOString() };
  if (storage && canReplaceScopedStudioProjectRecord(storage, studioStoryLivingSpecStorageKey(projectId), projectId, "story", normalized)) { try { storage.setItem(studioStoryLivingSpecStorageKey(projectId), JSON.stringify(normalized)); } catch { /* 한도 초과 시 유지 */ } }
  target?.dispatchEvent(new CustomEvent<StoryLivingSpecPersistedRecord>(STUDIO_STORY_LIVING_SPEC_UPDATED_EVENT, { detail: normalized }));
  return normalized;
}

/** 예전 "작업공간에 적용"이 이 도구에 남긴 기록(`engineCommits` 항목이나 그 도구의 envelope)이 있는지 본다. */
export function hasLegacyEngineSampleRecord(
  projectId: string,
  loaderId: StudioEcosystemLoaderId,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  const state = readExpandedLiveWorkspace(projectId, storage);
  return Boolean(state.engineCommits[loaderId]) || state.commitHistory.some((envelope) => envelope.loaderId === loaderId);
}

/**
 * 예전 "작업공간에 적용"이 남긴 엔진 기록을 지운다(REA 14회차). `engineCommits`에서 해당 도구 항목을, `commitHistory`에서
 * 그 도구의 envelope를 뺀다. 원고 시야 가이드(`webtoonViewArea`) 같은 다른 필드와 다른 도구의 envelope는 그대로 둔다.
 * 문서 내용이 바뀐 게 아니므로 commit 이벤트는 보내지 않는다. 저장이 거절되면(저장 한도·다른 작품 원본) 저장소는 그대로라서
 * 호출부는 다시 읽어 지워졌는지 확인한다.
 */
export function clearLegacyEngineSampleRecords(
  projectId: string,
  loaderIds: readonly StudioEcosystemLoaderId[],
  storage: StorageLike | null = defaultStorage(),
): StudioExpandedLiveWorkspaceState {
  const previous = readExpandedLiveWorkspace(projectId, storage);
  const targets = new Set<string>(loaderIds);
  const engineCommits = Object.fromEntries(Object.entries(previous.engineCommits).filter(([loaderId]) => !targets.has(loaderId)));
  const commitHistory = previous.commitHistory.filter((envelope) => !targets.has(envelope.loaderId));
  if (Object.keys(engineCommits).length === Object.keys(previous.engineCommits).length && commitHistory.length === previous.commitHistory.length) return previous;
  return writeExpandedLiveWorkspace({ ...previous, engineCommits, commitHistory }, storage);
}
