import type { BgViewportApi } from "./studio-bg3d-camera-application";
import { isStillStudioBg3dNavigationView, studioBg3dCameraForSave } from "./studio-bg3d-camera-navigation-history";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  normalizeStudioBg3dSceneDocument,
  type StudioBg3dCameraSettings,
  type StudioBg3dModelAttachment,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { studioBg3dSharedStageEditorSessionIdentity } from "./studio-bg3d-shared-stage-editor-session";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { isStudioFloorPropEntry } from "../contracts/studio-floor-prop";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import type {
  STUDIO_SHARED_3D_MAX_CHARACTERS, StudioShared3dCharacterSource, StudioShared3dCharacterStageTransform, StudioShared3dSceneSession,
} from "../workspace/shared-3d-scene-bridge";
import { parseStudioShared3dCharacterStageTransform, studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-runtime";

import { hasTemporaryStudioModels } from "./studio-bg3d-session-model-storage";

export const MAX_STUDIO_BG3D_UNAPPLIED_DRAFT_ENTRIES = 16;
// 무거운 VRM 원본 검증기를 편집기 진입 번들에 싣지 않고 같은 상한을 확인한다.
const MAX_DRAFT_CHARACTERS: typeof STUDIO_SHARED_3D_MAX_CHARACTERS = 12;

interface DraftSource {
  readonly sharedStageSessionScopeKey?: string;
  readonly unappliedDraftOwnerKey?: string;
  readonly floorPropDraftId?: string | null;
  readonly entryFloorProp?: { readonly id: string };
  readonly marketplaceModelId?: string | null;
  readonly cutDocumentKey?: string;
  readonly cutWorkId?: string;
  readonly sharedSceneSession?: StudioShared3dSceneSession;
  readonly draftSourceSession?: StudioShared3dSceneSession;
}

interface DraftPlacement {
  readonly elementId: string;
  readonly transform: StudioShared3dCharacterStageTransform;
}

/** 세션 원본의 식별 정보와 편집한 위치만 남긴다. VRM 문서나 모델을 복제하지 않는다. */
interface DraftCast {
  readonly source: string;
  readonly changes: readonly DraftPlacement[];
}

export interface StudioBg3dUnappliedDraftEntry {
  readonly document: StudioBg3dSceneDocument;
  readonly lineArtPreview: boolean;
  readonly savedAt: number;
  readonly cast?: DraftCast;
}

const unappliedDraftByScope = new Map<string, StudioBg3dUnappliedDraftEntry>();

function normalizeDraftScopeKey(scopeKey: string | null | undefined): string | null {
  const trimmed = typeof scopeKey === "string" ? scopeKey.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

/** 저장된 컷의 프로젝트 키는 유지하면서 메모리 초안만 계정·문서·작품별로 나눈다. */
export function studioBg3dUnappliedDraftScopeKey(source: DraftSource): string | null {
  const stage = normalizeDraftScopeKey(source.sharedStageSessionScopeKey);
  if (!stage) return null;
  const { unappliedDraftOwnerKey, cutWorkId, cutDocumentKey, floorPropDraftId } = source;
  if (floorPropDraftId !== undefined) {
    // 창마다 다른 가져오기 번호와 편집 중인 위치는 빼고, 원고에 저장한 주연의 원본을 기준으로 찾는다.
    const session = source.draftSourceSession ?? source.sharedSceneSession;
    const actor = session?.characters[0];
    if (!floorPropDraftId || !isStudioFloorPropEntry(floorPropDraftId) || !normalizeDraftScopeKey(unappliedDraftOwnerKey)
      || source.marketplaceModelId || (source.entryFloorProp && source.entryFloorProp.id !== floorPropDraftId)
      || !session || session.characters.length !== 1 || session.enteringCast || session.castBlocked || session.omittedCharacterCount
      || !actor || actor.elementId !== session.enteringElementId || actor.locked || actor.compatibility.previewOmissions.length
      || !actor.sourceHash || !actor.modelRuntimeKey || !actor.runtimeKey || !actor.placementHash) return null;
    return JSON.stringify(["floor-prop", unappliedDraftOwnerKey, cutWorkId, cutDocumentKey, floorPropDraftId,
      actor.elementId, actor.sourceHash, actor.modelRuntimeKey, actor.runtimeKey, actor.placementHash, actor.stageId]);
  }
  if (unappliedDraftOwnerKey === undefined && cutWorkId === undefined && cutDocumentKey === undefined) return stage;
  return JSON.stringify([unappliedDraftOwnerKey, cutWorkId, cutDocumentKey, stage]);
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
    readonly cast?: DraftCast;
  },
): StudioBg3dUnappliedDraftEntry | null {
  const key = normalizeDraftScopeKey(scopeKey);
  if (!key) return null;
  const entry: StudioBg3dUnappliedDraftEntry = Object.freeze({
    document: normalizeStudioBg3dSceneDocument(input.document),
    lineArtPreview: Boolean(input.lineArtPreview),
    savedAt: input.savedAt ?? Date.now(),
    ...(input.cast ? { cast: input.cast } : {}),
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
  opened?: StudioBg3dUnappliedDraftEntry | null,
): void {
  const key = normalizeDraftScopeKey(scopeKey);
  if (!key || (opened !== undefined && opened !== readStudioBg3dUnappliedDraft(key))) return;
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

function validPlacement(actor: StudioShared3dCharacterSource) {
  const transform = parseStudioShared3dCharacterStageTransform(actor.stageTransform);
  return transform && actor.placementHash === studioShared3dCharacterStageTransformHash(transform) ? transform : null;
}

/** 편집기와 같은 세대 경계에 원고와 잠금을 더한다. 한 사람이라도 바뀌면 묶음 전체를 보류한다. */
function castSource(scope: DraftSource, session: StudioShared3dSceneSession) {
  const { characters } = session;
  if (session.omittedCharacterCount || session.castBlocked || !characters.length || characters.length > MAX_DRAFT_CHARACTERS
    || new Set(characters.map(actor => actor.elementId)).size !== characters.length
    || characters.some(actor => !actor.elementId.trim() || !actor.runtimeKey || !actor.modelRuntimeKey
      || !actor.sourceHash || !validPlacement(actor))) return null;
  return studioBg3dSharedStageEditorSessionIdentity({
    open: true, operation: "insert", sceneSession: session,
    scopeKey: JSON.stringify([scope.cutWorkId, scope.cutDocumentKey,
      characters.map(actor => [Boolean(actor.locked), actor.compatibility.previewOmissions.length])]),
  });
}

function restoreCast(scope: DraftSource, cast: DraftCast) {
  const session = scope.sharedSceneSession;
  if (!session || cast.source !== castSource(scope, session) || cast.changes.length > session.characters.length) return null;
  const changes = new Map(cast.changes.map(item => [item.elementId, item.transform]));
  if (changes.size !== cast.changes.length) return null;
  const characters: StudioShared3dCharacterSource[] = [];
  for (const actor of session.characters) {
    if (!changes.has(actor.elementId)) {
      characters.push(actor);
      continue;
    }
    const stageTransform = parseStudioShared3dCharacterStageTransform(changes.get(actor.elementId));
    if (!stageTransform || actor.locked || actor.compatibility.previewOmissions.length) return null;
    changes.delete(actor.elementId);
    characters.push(Object.freeze({ ...actor, stageTransform, placementAuthority: "stage-override" as const,
      placementHash: studioShared3dCharacterStageTransformHash(stageTransform) }));
  }
  return changes.size ? null : Object.freeze({ ...session, characters: Object.freeze(characters) });
}

export function resolveStudioBg3dPropsWithUnappliedDraft<T extends DraftSource>(
  props: T,
  snapshot?: StudioBg3dUnappliedDraftEntry | null,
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
  const scopeKey = studioBg3dUnappliedDraftScopeKey(props);
  const current = readStudioBg3dUnappliedDraft(scopeKey);
  const restoredDraft = snapshot === undefined || snapshot === current ? current : null;
  const shared = restoredDraft?.cast ? restoreCast(props, restoredDraft.cast) : undefined;
  if (props.floorPropDraftId !== undefined) {
    const lead = props.sharedSceneSession?.characters[0];
    if (!scopeKey || !lead || !validPlacement(lead) || shared === null || ((current || snapshot) && !restoredDraft?.cast)) {
      return { effectiveProps: props, unappliedDraftEligible: false, restoredDraft: null };
    }
  }
  if (!restoredDraft || shared === null) {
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
      ...(shared ? { sharedSceneSession: shared } : {}),
    },
    unappliedDraftEligible: true,
    restoredDraft,
  };
}

export interface StudioBg3dUnappliedDraftHostSnapshot extends DraftSource {
  readonly unappliedDraftEligible?: boolean;
  readonly openedUnappliedDraft?: StudioBg3dUnappliedDraftEntry | null;
  readonly sharedCharacters?: readonly StudioShared3dCharacterSource[];
  readonly primitives?: readonly BgPrimitive[];
  readonly customModels?: readonly BgCustomModelInstance[];
  readonly lineArtPreview?: boolean;
  readonly isRestoringScene?: boolean;
  readonly sceneRestoreAbortRef?: { readonly current: AbortController | null };
  readonly sceneRecoveryError?: string | null;
  readonly modelRenderer?: unknown;
  readonly sceneBaseDocument?: StudioBg3dSceneDocument;
  readonly viewportApiRef?: { readonly current: Pick<BgViewportApi, "readView"> | null };
  readonly readOpeningCamera?: () => StudioBg3dCameraSettings | undefined;
  readonly attachmentByStorageModelIdRef?: {
    readonly current: ReadonlyMap<string, StudioBg3dModelAttachment>;
  };
}

function captureCast(scope: DraftSource, live: readonly StudioShared3dCharacterSource[], hasFraming: boolean) {
  const session = scope.sharedSceneSession;
  if (!session?.characters.length) return live.length ? null : undefined;
  const changes: DraftPlacement[] = [];
  if (session.characters.length !== live.length || live.length > MAX_DRAFT_CHARACTERS) return null;
  const byId = new Map(live.map(actor => [actor.elementId, actor]));
  for (const source of session.characters) {
    const actor = byId.get(source.elementId);
    if (!actor || actor.runtimeKey !== source.runtimeKey || actor.modelRuntimeKey !== source.modelRuntimeKey
      || actor.sourceHash !== source.sourceHash || actor.stageId !== source.stageId) return null;
    const transform = validPlacement(actor);
    if (!transform || Boolean(actor.locked) !== Boolean(source.locked)) return null;
    if (actor.placementHash === source.placementHash) continue;
    if (actor.locked || actor.compatibility.previewOmissions.length || source.compatibility.previewOmissions.length) return null;
    changes.push(Object.freeze({ elementId: actor.elementId, transform }));
  }
  if (!changes.length && !session.enteringCast && !hasFraming) return undefined;
  const source = castSource(scope, session);
  return source ? Object.freeze({ source, changes: Object.freeze(changes) }) : null;
}

/** 복원이 끝나기 전이나 일부 원본만 읽은 상태에서는 기존 초안을 지우거나 덮어쓰지 않는다. */
export function persistStudioBg3dUnappliedDraftFromHost(
  host: StudioBg3dUnappliedDraftHostSnapshot,
): "skipped" | "saved" | "blocked" {
  if (!host.unappliedDraftEligible || host.modelRenderer == null || host.isRestoringScene
    || host.sceneRestoreAbortRef?.current || host.sceneRecoveryError) return "skipped";
  const scopeKey = studioBg3dUnappliedDraftScopeKey(host);
  const { primitives, customModels } = host;
  if (!scopeKey || !host.sceneBaseDocument || !primitives || !customModels) return "skipped";
  const previous = readStudioBg3dUnappliedDraft(scopeKey);
  const scope = { cutDocumentKey: host.cutDocumentKey, cutWorkId: host.cutWorkId,
    sharedSceneSession: host.draftSourceSession ?? host.sharedSceneSession };
  if ((host.openedUnappliedDraft !== undefined && previous !== host.openedUnappliedDraft)
    || (host.floorPropDraftId && previous && !previous.cast)
    || (previous?.cast && !restoreCast(scope, previous.cast))) return "blocked";
  if (host.attachmentByStorageModelIdRef && hasTemporaryStudioModels(customModels, host.attachmentByStorageModelIdRef.current)) return "blocked";
  const lineArtPreview = Boolean(host.lineArtPreview);
  const currentView = studioBg3dCameraForSave(host.sceneBaseDocument.camera, host.viewportApiRef?.current?.readView());
  const opening = host.readOpeningCamera?.();
  // 대화 컷은 화면이나 배우를 움직이지 않고도 저장되므로 빈 배경으로 간주하면 안 된다.
  const hasFraming = Boolean(host.sceneBaseDocument.shots?.length) || (
    Boolean(scope.sharedSceneSession?.characters.length)
    && !isStillStudioBg3dNavigationView(currentView, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera)
    && !(opening && isStillStudioBg3dNavigationView(currentView, opening))
  );
  // 인물과 카메라가 그대로여도 가구를 옮긴 초안은 같은 주연에게만 돌아가야 한다.
  const cast = captureCast(scope, host.sharedCharacters ?? [], hasFraming || Boolean(host.floorPropDraftId));
  if (cast === null) return "blocked";
  // 인물만 편집했거나 마지막 가구를 지운 초안은 빈 바닥도 편집 결과다. 다시 열 때 자동으로 채우지 않는다.
  if (!host.floorPropDraftId && !primitives.length && !customModels.length && !lineArtPreview && !cast?.changes.length && !hasFraming) {
    clearStudioBg3dUnappliedDraft(scopeKey);
    return "saved";
  }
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
    cast,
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
