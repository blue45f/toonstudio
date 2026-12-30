import type { StudioShared3dCharacterRuntimeStatus, StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { isStageShotSource, matchesStageShotPerformance } from "../contracts/studio-stage-shot-acting";
import type { StudioBg3dPoseLayer, StudioBg3dShot } from "./studio-bg3d-scene-document";
import type { StudioBg3dHandGrip } from "./studio-bg3d-scene-document-types";

type Vec3 = readonly [number, number, number];
type LinkedActor = Pick<StudioShared3dCharacterSource,
  "elementId" | "runtimeKey" | "placementHash" | "stageTransform" | "label" | "locked"
> & Partial<Pick<StudioShared3dCharacterSource, "scene" | "modelRuntimeKey" | "sourceHash" | "compatibility">>;

export interface StudioStageModel {
  readonly bodyProportions?: import("../contracts/studio-stage-body-proportions").StageBodyProportions;
  readonly id: string;
  readonly modelId?: string;
  readonly name?: string;
  readonly visible?: boolean;
  readonly locked?: boolean;
  readonly parentId?: string | null;
  readonly linkedSourceId?: string;
  readonly handGrip?: Pick<StudioBg3dHandGrip, "side"> & Partial<Pick<StudioBg3dHandGrip, "before">>;
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: Vec3;
  readonly pose?: StudioBg3dPoseLayer;
  readonly morph?: import("./studio-bg3d-scene-document").StudioBg3dMorphLayer;
}

export interface StageDialogueHost {
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly customModels?: readonly StudioStageModel[];
  readonly genericModelClassifications?: ReadonlyMap<string, string>;
  readonly attachmentByStorageModelIdRef?: { readonly current: ReadonlyMap<string, { readonly id?: string; readonly hash: string; readonly byteSize?: number }> };
  readonly modelLibrary?: readonly {
    readonly id: string;
    readonly name?: string;
    readonly contentHash?: string | null;
    readonly canUse?: boolean;
  }[];
  readonly readyCloneIds?: ReadonlySet<string>;
  readonly failedCloneIds?: ReadonlySet<string>;
  readonly sharedCharacters?: readonly LinkedActor[];
  readonly sharedCharacterStatuses?: Readonly<Record<string, StudioShared3dCharacterRuntimeStatus | undefined>>;
  readonly sharedCharacterCaptureElementIds?: readonly string[];
  readonly effectiveSelectedSharedCharacterElementId?: string | null;
  readonly effectiveSelectedSharedCharacter?: { readonly elementId: string } | null;
  readonly selectedIds?: ReadonlySet<string>;
  readonly selectedCustomModel?: StudioStageModel | null;
  readonly selectedPrimitive?: { readonly id: string } | null;
}

export interface StageDialogueActor {
  readonly id: string;
  /** 같은 위치에 다른 모델을 불러오면 이전 인물의 선택을 이어받지 않는다. */
  readonly key: string;
  readonly label: string;
  readonly position: Vec3;
  readonly height: number;
  readonly yaw: number;
  readonly linked?: LinkedActor;
  readonly model?: StudioStageModel;
  readonly contentHash?: string | null;
  readonly status: StudioShared3dCharacterRuntimeStatus;
  readonly locked: boolean;
  readonly previewOnly?: boolean;
  readonly layerHidden?: boolean;
}

/** 상위 물체가 있으면 위치가 로컬 좌표다. 숨긴 레이어와 함께 월드 배치 대상에서 제외한다. */
export function stageDialoguePlacementIssue(actor: StageDialogueActor) {
  if (actor.layerHidden) return "hidden";
  if (actor.model?.parentId != null) return "parent";
  return null;
}

export type StageDialogueSelection = readonly [string, string];

/** 연결을 준비하는 동안 원고 요소의 ID만 먼저 전달될 수 있다. 배치와 촬영은 완성된 좌표에만 허용한다. */
export function hasStagePlacement(actor: Partial<Pick<LinkedActor, "elementId" | "runtimeKey" | "stageTransform">>): boolean {
  const placement = actor.stageTransform;
  return typeof actor.elementId === "string" && actor.elementId.trim().length > 0
    && typeof actor.runtimeKey === "string" && actor.runtimeKey.trim().length > 0
    && Array.isArray(placement?.position) && placement.position.length === 3
    && placement.position.every(Number.isFinite) && Number.isFinite(placement.rotationY);
}

/** 같은 파일로 만든 두 인물을 구분하며, 다른 기기에서도 저장소 ID가 바뀐 원본을 찾는다. */
export function stageModelContentKey(instanceId: string, hash: string | null) {
  return JSON.stringify(["model", instanceId, "content", hash]);
}

function modelSubject(h: StageDialogueHost, model: StudioStageModel, locked = false, contentHash?: string | null): StageDialogueActor {
  return {
    id: `model:${model.id}`,
    key: contentHash === undefined ? JSON.stringify(["model", model.id, model.modelId]) : stageModelContentKey(model.id, contentHash),
    label: model.name?.trim() || model.id,
    position: model.position ?? [0, 0, 0],
    height: 1.7 * Math.abs(model.scale?.[1] ?? 1),
    yaw: model.rotation?.[1] ?? 0,
    model, contentHash,
    locked: contentHash === null || locked || Boolean(model.locked),
    layerHidden: h.effectivelyVisibleLayerIds?.has(model.id) === false,
    status: contentHash === null || h.failedCloneIds?.has(model.id) ? "unavailable"
      : h.readyCloneIds && !h.readyCloneIds.has(model.id) ? "loading" : "ready",
  };
}

/** 배치와 촬영에 같은 출연진을 쓴다. 직접 고른 인물이 사라져도 다른 인물을 대신 움직이지 않는다. */
export function resolveStageCameraSubjects(
  h: StageDialogueHost,
  cast?: readonly StudioStageModel[],
  selection?: StageDialogueSelection,
  models = h.customModels ?? [],
) {
  const identify = (cast ?? models).length ? createStageModelResolver(h) : undefined;
  const actors: StageDialogueActor[] = [];
  for (const model of cast ?? models) {
    if (!model.id.trim() || model.visible === false || (model.position && !model.position.every(Number.isFinite))) continue;
    const identity = identify?.(model);
    if (cast || (identity?.kind === "character" && model.modelId?.trim())) {
      actors.push(modelSubject(h, model, cast ? false : identity?.locked, identity?.contentHash));
    }
  }
  for (const linked of h.sharedCharacters ?? []) {
    if (!hasStagePlacement(linked)) continue;
    actors.push({
      id: `shared:${linked.elementId}`,
      // 포즈·의상·헤어를 바꿔도 배역은 같다. 로딩 여부는 아래에서 최신 원고의 runtimeKey로 따로 확인한다.
      key: JSON.stringify(["shared", linked.elementId, linked.modelRuntimeKey?.trim() || linked.runtimeKey]),
      label: linked.label,
      position: linked.stageTransform.position,
      height: 1.7 * (linked.scene?.appearance?.bodyScale?.height ?? 1),
      yaw: linked.stageTransform.rotationY,
      linked,
      locked: Boolean(linked.locked),
      previewOnly: h.sharedCharacterCaptureElementIds?.includes(linked.elementId) === false
        || Boolean(linked.compatibility?.previewOmissions.length),
      status: h.sharedCharacterStatuses?.[linked.runtimeKey] ?? (h.sharedCharacterStatuses ? "loading" : "ready"),
    });
  }

  const selectedId = h.effectiveSelectedSharedCharacterElementId ?? h.effectiveSelectedSharedCharacter?.elementId;
  const selectedModel = h.selectedCustomModel ?? models.find(model => h.selectedIds?.has(model.id));
  const active = selectedModel
    ? actors.find(actor => actor.model?.id === selectedModel.id) ?? modelSubject(h, selectedModel, false, identify?.(selectedModel).contentHash)
    : h.selectedPrimitive || h.selectedIds?.size
      ? undefined
      : actors.find(actor => actor.linked && actor.linked.elementId === selectedId);
  const selected = active ?? (h.selectedPrimitive || h.selectedIds?.size ? undefined : actors[0]);
  const priority = (actor: StageDialogueActor) => {
    if (actor.id === active?.id) return 0;
    if (actor.model && h.selectedIds?.has(actor.model.id)) return 1;
    if (actor.status !== "ready") return 4;
    return actor.locked || actor.previewOnly ? 3 : 2;
  };
  const slots = selection
    ? selection.map(key => actors.find(actor => actor.key === key))
    : [...actors].sort((a, b) => priority(a) - priority(b) || a.id.localeCompare(b.id)).slice(0, 2);
  const [a, b] = slots;
  const stale = slots.length === 2 && (!a || !b || a.id === b.id);
  // 시선축·화면 좌우는 물체 목록을 정렬하거나 두 사람 중 한 명을 다시 선택해도 유지한다.
  const pair = stale ? [] : slots.filter((actor): actor is StageDialogueActor => Boolean(actor))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { actors, selected, pair, slots, stale };
}

export function resolveStageCast(h: StageDialogueHost, selection?: StageDialogueSelection, models?: readonly StudioStageModel[]) {
  return resolveStageCameraSubjects(h, undefined, selection, models);
}

/** 두 사람의 연기는 원고에 직접 배치하고 원본을 확인한 웹툰 배역에만 기록한다. */
export function canRememberStageActor(h: StageDialogueHost, actor?: StageDialogueActor) {
  const model = actor?.model;
  if (!actor || !model?.modelId || actor.status !== "ready" || actor.locked || actor.layerHidden || actor.previewOnly
    || model.parentId || model.linkedSourceId) return false;
  const file = h.attachmentByStorageModelIdRef?.current.get(model.modelId);
  return file?.hash === actor.contentHash && isStageShotSource(file);
}

/** 같은 목록의 대화 컷을 검사할 때만 배역을 한 번 읽는다. 촬영할 때는 최신 레이어 상태로 다시 검사한다. */
export function createFramingCastCheck(h: StageDialogueHost, cameraOnly = false) {
  let ready: Map<string, StageDialogueActor> | undefined;
  return ({ dialogue, acting }: StudioBg3dShot) => {
    if (!dialogue && !acting) return true;
    ready ??= new Map(resolveStageCast(h).actors
      .filter(actor => actor.status === "ready" && !actor.previewOnly && !actor.layerHidden)
      .map(actor => [actor.key, actor] as const));
    if (acting && !acting.every(saved => {
      const actor = ready?.get(stageModelContentKey(saved.nodeId, saved.hash));
      const model = actor?.model;
      return model?.modelId && canRememberStageActor(h, actor)
        && h.attachmentByStorageModelIdRef?.current.get(model.modelId)?.id === saved.attachmentId
        && (!cameraOnly || matchesStageShotPerformance(model, saved));
    })) return false;
    if (!dialogue) return true;
    const [first, second] = dialogue.actorKeys;
    return first !== second && ready.has(first) && ready.has(second);
  };
}
