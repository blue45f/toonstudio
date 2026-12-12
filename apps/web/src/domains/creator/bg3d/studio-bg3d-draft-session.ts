import type { BgViewportApi } from "./studio-bg3d-camera-application";
import {
  normalizeStudioBg3dSceneDocument,
  type StudioBg3dModelAttachment,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";

import type { BgCustomModelInstance } from "../studio-background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";

import { hasTemporaryStudioModels } from "./studio-bg3d-session-model-storage";

export const MAX_STUDIO_BG3D_UNAPPLIED_DRAFT_ENTRIES = 16;

export interface StudioBg3dUnappliedDraftEntry {
  readonly document: StudioBg3dSceneDocument;
  readonly lineArtPreview: boolean;
  readonly savedAt: number;
}

const unappliedDraftByScope = new Map<string, StudioBg3dUnappliedDraftEntry>();

function normalizeDraftScopeKey(scopeKey: string | null | undefined): string | null {
  const trimmed = typeof scopeKey === "string" ? scopeKey.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

export function readStudioBg3dUnappliedDraft(
  scopeKey: string | null | undefined,
): StudioBg3dUnappliedDraftEntry | null {
  const key = normalizeDraftScopeKey(scopeKey);
  if (!key) return null;
  return unappliedDraftByScope.get(key) ?? null;
}

export function saveStudioBg3dUnappliedDraft(
  scopeKey: string | null | undefined,
  input: {
    readonly document: StudioBg3dSceneDocument;
    readonly lineArtPreview?: boolean;
    readonly savedAt?: number;
  },
): StudioBg3dUnappliedDraftEntry | null {
  const key = normalizeDraftScopeKey(scopeKey);
  if (!key) return null;
  const entry: StudioBg3dUnappliedDraftEntry = Object.freeze({
    document: normalizeStudioBg3dSceneDocument(input.document),
    lineArtPreview: Boolean(input.lineArtPreview),
    savedAt: input.savedAt ?? Date.now(),
  });
  unappliedDraftByScope.delete(key);
  unappliedDraftByScope.set(key, entry);
  while (unappliedDraftByScope.size > MAX_STUDIO_BG3D_UNAPPLIED_DRAFT_ENTRIES) {
    const oldestKey = unappliedDraftByScope.keys().next().value;
    if (oldestKey === undefined) break;
    unappliedDraftByScope.delete(oldestKey);
  }
  return entry;
}

export function clearStudioBg3dUnappliedDraft(
  scopeKey: string | null | undefined,
): void {
  const key = normalizeDraftScopeKey(scopeKey);
  if (!key) return;
  unappliedDraftByScope.delete(key);
}

/** Test isolation only. */
export function resetStudioBg3dUnappliedDraftsForTests(): void {
  unappliedDraftByScope.clear();
}

export function isStudioBg3dUnappliedDraftEligible(props: {
  readonly operation?: "insert" | "update";
  readonly initialScene?: StudioBg3dSceneDocument;
  readonly initialDataUrl?: string;
  readonly seedSceneTemplateId?: string | null;
  readonly seedPrimitiveKind?: string | null;
  readonly seedModelSourceId?: string | null;
}): boolean {
  const operation = props.operation ?? "insert";
  return (
    operation === "insert"
    && !props.initialScene
    && !props.initialDataUrl
    && !props.seedSceneTemplateId
    && !props.seedPrimitiveKind
    && !props.seedModelSourceId
  );
}

export function resolveStudioBg3dPropsWithUnappliedDraft<T extends Record<string, unknown>>(
  props: T,
): {
  readonly effectiveProps: T;
  readonly unappliedDraftEligible: boolean;
  readonly restoredDraft: StudioBg3dUnappliedDraftEntry | null;
} {
  const eligible = isStudioBg3dUnappliedDraftEligible(props as {
    readonly operation?: "insert" | "update";
    readonly initialScene?: StudioBg3dSceneDocument;
    readonly initialDataUrl?: string;
    readonly seedSceneTemplateId?: string | null;
    readonly seedPrimitiveKind?: string | null;
    readonly seedModelSourceId?: string | null;
  });
  if (!eligible) {
    return {
      effectiveProps: props,
      unappliedDraftEligible: false,
      restoredDraft: null,
    };
  }
  const scopeKey = typeof props.sharedStageSessionScopeKey === "string"
    ? props.sharedStageSessionScopeKey
    : null;
  const restoredDraft = readStudioBg3dUnappliedDraft(scopeKey);
  if (!restoredDraft) {
    return {
      effectiveProps: props,
      unappliedDraftEligible: true,
      restoredDraft: null,
    };
  }
  return {
    effectiveProps: {
      ...props,
      initialScene: restoredDraft.document,
    },
    unappliedDraftEligible: true,
    restoredDraft,
  };
}

export interface StudioBg3dUnappliedDraftHostSnapshot {
  readonly unappliedDraftEligible?: boolean;
  readonly sharedStageSessionScopeKey?: string;
  readonly primitives?: readonly BgPrimitive[];
  readonly customModels?: readonly BgCustomModelInstance[];
  readonly lineArtPreview?: boolean;
  readonly isRestoringScene?: boolean;
  readonly sceneRestoreAbortRef?: { readonly current: AbortController | null };
  readonly sceneRecoveryError?: string | null;
  readonly modelRenderer?: unknown;
  readonly sceneBaseDocument?: StudioBg3dSceneDocument;
  readonly viewportApiRef?: { readonly current: Pick<BgViewportApi, "readView"> | null };
  readonly attachmentByStorageModelIdRef?: {
    readonly current: ReadonlyMap<string, StudioBg3dModelAttachment>;
  };
}

/** 복원이 끝나기 전이나 일부 원본만 읽은 상태에서는 기존 초안을 지우거나 덮어쓰지 않는다. */
export function persistStudioBg3dUnappliedDraftFromHost(
  host: StudioBg3dUnappliedDraftHostSnapshot,
): "skipped" | "saved" | "blocked" {
  if (!host.unappliedDraftEligible || host.modelRenderer == null || host.isRestoringScene
    || host.sceneRestoreAbortRef?.current || host.sceneRecoveryError) return "skipped";
  const scopeKey = normalizeDraftScopeKey(host.sharedStageSessionScopeKey);
  const { primitives, customModels } = host;
  if (!scopeKey || !host.sceneBaseDocument || !primitives || !customModels) return "skipped";
  if (host.attachmentByStorageModelIdRef && hasTemporaryStudioModels(customModels, host.attachmentByStorageModelIdRef.current)) return "blocked";
  const lineArtPreview = Boolean(host.lineArtPreview);
  if (primitives.length === 0 && customModels.length === 0 && !lineArtPreview) {
    clearStudioBg3dUnappliedDraft(scopeKey);
    return "saved";
  }
  const currentView = host.viewportApiRef?.current?.readView() ?? host.sceneBaseDocument.camera;
  const adapted = tryAdaptStudioBg3dRuntimeToDocument({
    primitives,
    customModels,
    attachmentByStorageModelId: host.attachmentByStorageModelIdRef?.current ?? new Map(),
    baseDocument: {
      ...host.sceneBaseDocument,
      camera: currentView,
    },
  });
  if (!adapted.ok) return "blocked";
  // 변환 성공 시에도 원본 연결을 잃은 모델이나 중복 도형이 결과에서 빠질 수 있다.
  const { counts, diagnostics, omittedDiagnosticCount } = adapted.value;
  // 최초 작업의 설정만 기본값으로 복구됐다면 도형과 모델은 살린다. 정상 초안은 덮어쓰지 않는다.
  const recoveredSettings = diagnostics.length && !readStudioBg3dUnappliedDraft(scopeKey)
    && diagnostics.every(diagnostic => diagnostic.code === "invalid-base-document");
  if ((diagnostics.length && !recoveredSettings) || omittedDiagnosticCount || counts.droppedPrimitives || counts.droppedCustomModels
    || counts.emittedPrimitives !== primitives.length || counts.emittedCustomModels !== customModels.length) return "blocked";
  const saved = saveStudioBg3dUnappliedDraft(scopeKey, {
    document: adapted.value.document,
    lineArtPreview,
  });
  return saved ? "saved" : "blocked";
}

/** 원본 누락으로 기록하지 못한 장면은 사용자가 확인한 경우에만 닫는다. */
export function canDismissStudioBg3dDraft(
  host: StudioBg3dUnappliedDraftHostSnapshot,
  confirmDiscard: (message: string) => boolean,
): boolean {
  if (persistStudioBg3dUnappliedDraftFromHost(host) !== "blocked") return true;
  try {
    return confirmDiscard("일부 원본을 찾지 못해 장면을 저장하지 못했어요. 마지막으로 저장한 상태만 남기고 닫을까요?");
  } catch {
    // 확인 창이 제한된 환경에서는 작업을 보존한다.
    return false;
  }
}
