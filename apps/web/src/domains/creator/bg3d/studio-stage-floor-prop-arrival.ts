import {
  readStudioBg3dUnappliedDraft, studioBg3dUnappliedDraftScopeKey, type StudioBg3dUnappliedDraftHostSnapshot,
} from "./studio-bg3d-draft-session";
import { combineStudioBg3dAbortSignals } from "./studio-bg3d-modal-operation-coordinator";
import { captureArrivingFloorPropCamera } from "./studio-bg3d-floor-prop-camera";
import type { StudioBg3dOpeningCameraHost } from "./studio-bg3d-opening-camera";
import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { hasStagePlacement } from "./studio-stage-dialogue-pair";
import { createStageModelResolver } from "./studio-stage-model-identity";
import type { StudioBackground3DProps } from "./StudioBackground3DTypes";

export type FloorPropHost = StudioStageSpawnerHostLike & Partial<Pick<StudioBg3dOpeningCameraHost,
  "viewportApiRef" | "pendingInitialCameraRef" | "cameraFrameLocked" | "cameraLensGestureBeforeViewRef"
  | "cameraNavigation" | "dollyZoom" | "historyCommandTimelineRef" | "cutCopy" | "canUndo" | "canRedo"
>> & Pick<StudioBackground3DProps,
  "open" | "operation" | "sharedStageSessionScopeKey" | "initialScene" | "initialDataUrl"
> & Pick<StudioBg3dUnappliedDraftHostSnapshot,
  "draftSourceSession" | "unappliedDraftOwnerKey" | "unappliedDraftEligible" | "openedUnappliedDraft" | "floorPropDraftId" | "readOpeningCamera"
> & {
  readonly liveSharedSceneSession?: StudioBackground3DProps["sharedSceneSession"];
  readonly primitives?: readonly { readonly id: string }[];
  readonly isRestoringScene?: boolean;
  readonly isUploadingModel?: boolean;
  readonly readinessState?: { readonly phase: string };
  readonly engineRuntime?: { readonly plan: { readonly status: string } };
};

/** 전달된 값으로 파일이나 치수를 지정할 수 없다. 인물 옆에 놓도록 실측한 소품만 찾는다. */
export function floorPropTarget(host: FloorPropHost, id: string) {
  const source = host.liveSharedSceneSession;
  const lead = source?.characters[0];
  const entry = STUDIO_STAGE_QUICK_PROP_CATALOG.find(item => item.id === id && item.besideCast);
  if (!entry || entry.kind !== "stage-prop" || !canSelectStudioStageCatalogEntry(entry)
    || !source || !lead || source.characters.length !== 1 || source.omittedCharacterCount
    || lead.elementId !== source.enteringElementId || lead.locked || lead.compatibility.previewOmissions.length) return;
  const draft = host.openedUnappliedDraft;
  // 보관함에만 있는 파일은 제외한다. 이름을 바꾸거나 숨긴 가구도 이미 놓인 한 개로 센다.
  const attachments = new Map(draft?.document.attachments.map(item => [item.id, item.hash] as const));
  const placed = draft?.document.nodes.some(node =>
    node.kind === "model" && attachments.get(node.attachmentId) === "sha256:" + entry.sha256);
  return { entry, lead, scope: host.sharedStageSessionScopeKey, draft, attachments, placed };
}

type Target = ReturnType<typeof floorPropTarget>;

/** 초안과 실제로 복원된 물체가 한 세트일 때만 사용자가 추가를 선택할 수 있다. */
function matchesRestoredObjects(host: FloorPropHost, target: NonNullable<Target>) {
  const scene = host.physicsRuntimeSourceRef?.current;
  const models = host.getCustomModels?.() ?? scene?.customModels ?? host.customModels ?? [];
  const primitives = scene?.primitives ?? host.primitives ?? [];
  const nodes = target.draft?.document.nodes;
  if (!nodes || nodes.length !== models.length + primitives.length) return false;
  const identify = createStageModelResolver(host);
  const hashes = new Map(models.map(model => [model.id, identify(model).contentHash] as const));
  const ids = new Set(primitives.map(item => item.id));
  return nodes.every(node => node.kind === "model"
    ? target.attachments.has(node.attachmentId) && hashes.get(node.id) === target.attachments.get(node.attachmentId)
    : ids.has(node.id));
}

/** 주연 로딩 중에는 촬영 대상이 비어 있다. 로딩이 끝나도 참고용인 인물은 자동 배치에서 제외한다. */
export function floorPropArrivalState(host: FloorPropHost, target: Target) {
  const source = host.liveSharedSceneSession;
  const actor = host.sharedCharacters?.[0];
  const scene = host.physicsRuntimeSourceRef?.current;
  if (!target || !host.open || host.operation !== "insert" || host.initialDataUrl
    || host.sharedStageSessionScopeKey !== target.scope || host.frozenCut || host.sceneRecoveryError
    || host.canUndo || host.canRedo || host.unappliedDraftEligible === false
    || !source || source.enteringCast || source.castBlocked || source.omittedCharacterCount
    || source.enteringElementId !== target.lead.elementId || source.characters.length !== 1
    || source.characters[0]?.runtimeKey !== target.lead.runtimeKey || source.characters[0]?.locked
    || !actor || host.sharedCharacters?.length !== 1 || actor.locked || !hasStagePlacement(actor)
    || actor.elementId !== target.lead.elementId || actor.runtimeKey !== target.lead.runtimeKey
    || actor.sourceHash !== target.lead.sourceHash || actor.compatibility?.previewOmissions.length) return "blocked";
  if (target.draft || host.floorPropDraftId !== undefined) {
    const key = studioBg3dUnappliedDraftScopeKey(host);
    if (!key || host.floorPropDraftId !== target.entry.id
      || readStudioBg3dUnappliedDraft(key) !== (target.draft ?? null)) return "blocked";
  }
  if (target.draft) {
    if (!target.draft.cast || !host.initialScene || host.openedUnappliedDraft !== target.draft
      || actor.placementHash !== target.lead.placementHash) return "blocked";
  } else if (host.initialScene || host.openedUnappliedDraft || host.primitives?.length || host.customModels?.length
    || scene?.customModels?.length || scene?.primitives?.length || host.getCustomModels?.()?.length) return "blocked";
  const status = host.sharedCharacterStatuses?.[actor.runtimeKey];
  if (status === "unavailable") return "unavailable";
  if (status !== "ready" || host.isRestoringScene || host.readinessState?.phase !== "ready"
    || host.engineRuntime?.plan.status !== "available" || !host.captureRef?.current?.camera) return "loading";
  if (target.draft && !matchesRestoredObjects(host, target)) return "blocked";
  // 저장본에 있던 소품은 주연과 실제 복원 물체가 일치한 뒤에만 복원 완료로 나타낸다.
  if (target.placed) return "placed";
  const captured = host.sharedCharacterCaptureElementIds;
  return captured?.length === 1 && captured[0] === actor.elementId && !host.sharedStageUpdateBlockedReason
    && !host.physicsInteractionLocked && host.effectiveSelectedSharedCharacterElementId === actor.elementId
    ? "ready" : "blocked";
}

/** 바닥 위치·파일 검증과 실행 취소 이력은 장면의 일반 소품 가져오기 경로를 그대로 사용한다. */
export async function placeArrivingFloorProp(
  host: FloorPropHost, target: Target, signal: AbortSignal, onPlaced: () => void, fetchImpl?: typeof fetch,
): Promise<boolean> {
  const importer = host.importMarketplaceModelFiles;
  if (!target || !importer || signal.aborted || host.isUploadingModel
    || floorPropArrivalState(host, target) !== "ready") return false;
  const session = host.beginStageImport?.();
  if (!session?.isCurrent() || session.signal.aborted) return false;
  const camera = !target.draft && session.allowInitialCamera
    ? captureArrivingFloorPropCamera(host, target.entry) : undefined;
  const combined = combineStudioBg3dAbortSignals([signal, session.signal]);
  const isCurrent = () => !combined.signal.aborted && session.isCurrent()
    && floorPropArrivalState(host, target) === "ready";
  let committed = false;
  const markPlaced = () => {
    if (committed) return;
    committed = true;
    combined.dispose();
    onPlaced();
  };
  const importFiles: typeof importer = async (...args) => {
    if (!isCurrent() || !args[7]?.()) return false;
    // 위치 후보를 정하기 전에 카메라를 지정하면 인물 옆 자동 배치가 해제된다.
    if (camera && !args[5] && !args[6] && args[4]?.length === 1 && args[4][0]?.classification === "prop") args[5] = camera;
    args[8] = markPlaced;
    const added = await importer(...args);
    if (added && !combined.signal.aborted) markPlaced();
    return added;
  };
  // 같은 호스트가 렌더마다 갱신된다. 가져오기 세션만 합치고 선택·잠금·실제 장면은 매번 다시 읽는다.
  const begin = () => ({ ...session, signal: combined.signal, isCurrent });
  const live = new Proxy(host, {
    get(current, key, receiver) {
      if (key === "beginStageImport") return begin;
      if (key === "importMarketplaceModelFiles") return importFiles;
      return Reflect.get(current, key, receiver);
    },
  });
  try {
    await importStageActors(live, [{ entry: target.entry }], fetchImpl, isCurrent);
    return committed;
  } catch (error) {
    // 장면 이력에 들어간 뒤의 소재 저장 실패는 재배치 사유가 아니다.
    if (!committed) throw error;
    return true;
  } finally {
    combined.dispose();
  }
}
