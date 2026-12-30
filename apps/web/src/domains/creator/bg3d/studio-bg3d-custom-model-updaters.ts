import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { applyStudioBg3dSnapToTransform, isBgObjectTransformBlocked } from "./studio-bg3d-object-ops";
import { stageBodyRig } from "./studio-stage-body-rig";
import { groundBgCustomModelPose, stageSoleLift } from "./studio-bg3d-pose-grounding";
import {
  DEFAULT_STUDIO_BG3D_MORPH_LAYER,
  DEFAULT_STUDIO_BG3D_POSE_LAYER,
  normalizeStudioBg3dMorphLayer,
  normalizeStudioBg3dPoseLayer,
  type StudioBg3dMorphLayer,
  type StudioBg3dPoseLayer,
} from "./studio-bg3d-scene-document";

interface CustomModelPoseValue {
  readonly enabled?: boolean;
  readonly weight?: number;
  readonly soleLift?: number;
  readonly joints: ReadonlyArray<{
    readonly jointKey: string;
    readonly rotationOffset?: readonly number[];
    readonly rotation?: readonly number[];
  }>;
}

export type CustomModelPoseUpdateInput =
  | CustomModelPoseValue
  | null
  | ((current: StudioBg3dPoseLayer) => CustomModelPoseValue);

export type CustomModelMorphTargetInput =
  | { readonly targetKey: string; readonly weightOffset: number }
  | { readonly key: string; readonly weight: number };

export type CustomModelMorphUpdateInput =
  | StudioBg3dMorphLayer
  | null
  | ((current: StudioBg3dMorphLayer) =>
      | null
      | StudioBg3dMorphLayer
      | { readonly targets?: readonly CustomModelMorphTargetInput[]; readonly weights?: readonly CustomModelMorphTargetInput[]; readonly enabled?: boolean; readonly weight?: number });

export function applyBgCustomModelTransformUpdate(
  models: readonly BgCustomModelInstance[],
  id: string,
  patchOrField: Partial<Pick<BgCustomModelInstance, "position" | "rotation" | "scale">> | "position" | "rotation" | "scale",
  optionsOrAxis: { readonly snap?: boolean } | 0 | 1 | 2,
  axisValue: number | undefined,
  snapSettings: Parameters<typeof applyStudioBg3dSnapToTransform>[1],
): BgCustomModelInstance[] {
  const isAxisCall = typeof patchOrField === "string";
  const patch = isAxisCall ? null : patchOrField;
  const shouldSnap = !isAxisCall && (optionsOrAxis as { readonly snap?: boolean })?.snap !== false;
  return models.map((model) => {
    if (model.id !== id || isBgObjectTransformBlocked(model)) return model;
    if (isAxisCall) {
      const axis = optionsOrAxis as 0 | 1 | 2;
      const cur = (model[patchOrField] ?? (patchOrField === "scale" ? [1, 1, 1] : [0, 0, 0])) as readonly [number, number, number];
      const nextTuple: [number, number, number] = [cur[0], cur[1], cur[2]];
      nextTuple[axis] = axisValue!;
      return { ...model, [patchOrField]: nextTuple };
    }
    const next = { ...model, ...patch };
    if (shouldSnap && patch && (patch.position || patch.rotation)) {
      const snapped = applyStudioBg3dSnapToTransform({ position: next.position, rotation: next.rotation }, snapSettings);
      if (patch.position) next.position = snapped.position;
      if (patch.rotation) next.rotation = snapped.rotation;
    }
    return next;
  });
}

export function applyBgCustomModelPoseUpdate(
  model: BgCustomModelInstance,
  update: CustomModelPoseUpdateInput,
): BgCustomModelInstance {
  if (update === null) return { ...model, pose: undefined };
  const current = model.pose ?? DEFAULT_STUDIO_BG3D_POSE_LAYER;
  const pose = typeof update === "function" ? update(current) : update;
  const rawJoints: CustomModelPoseValue["joints"] = Array.isArray(pose.joints) ? pose.joints : [];
  if (rawJoints.length > 256) return model;
  const joints = rawJoints.map((joint): StudioBg3dPoseLayer["joints"][number] => {
    const rotation = joint.rotationOffset && joint.rotationOffset.length >= 4
      ? joint.rotationOffset
      : joint.rotation && joint.rotation.length >= 4 ? joint.rotation : [0, 0, 0, 1];
    return {
      jointKey: joint.jointKey,
      rotationOffset: [
        Number(rotation[0] ?? 0), Number(rotation[1] ?? 0), Number(rotation[2] ?? 0), Number(rotation[3] ?? 1),
      ],
    };
  });
  // 손·시선 등 부분 편집은 기존 높이를 잇는다. 빈 포즈로 초기화하거나 전신을 교체할 때만 내린다.
  const soleLift = pose.soleLift !== undefined ? pose.soleLift : joints.length ? current.soleLift : undefined;
  // 같은 회전도 부호가 반대면 문서 어댑터는 정보 손실로 판단한다. 기록 전에 정본으로 만든다.
  const normalized = normalizeStudioBg3dPoseLayer({
    enabled: pose.enabled ?? current.enabled, weight: pose.weight ?? current.weight, soleLift, joints,
  });
  return normalized && normalized.joints.length === joints.length ? { ...model, pose: normalized } : model;
}

/** 프리셋·초기화는 한 번에 기록하고 연속 관절 조작은 기존 체크포인트에 묶는다. */
export function planBgCustomModelPoseUpdate(
  models: readonly BgCustomModelInstance[],
  id: string,
  update: CustomModelPoseUpdateInput,
  cache?: ReadonlyMap<string, StudioBg3dModelRootCacheEntry>,
  backend?: StudioBg3dMaterialBackend | "webgl2",
) {
  const model = models.find(item => item.id === id);
  if (!model || model.visible === false || isBgObjectTransformBlocked(model)) return null;
  const requested = typeof update === "function" ? update(model.pose ?? DEFAULT_STUDIO_BG3D_POSE_LAYER) : update;
  const next = applyBgCustomModelPoseUpdate(model, requested);
  if (JSON.stringify(model.pose) === JSON.stringify(next.pose)) return null;
  const cached = cache && readStudioBg3dModelCacheEntry(cache, model.modelId, backend);
  const root = cached?.root
    ? stageBodyRig(cached.root, cached.record?.contentHash, model.bodyProportions) ?? undefined
    : undefined;
  if (model.bodyProportions && !root) return null;
  // 원고를 여는 중에 밑창을 재지 못한 채 점프 표시만 지우면 원래 바닥을 잃는다.
  if (!root && stageSoleLift(model) !== stageSoleLift(next)) return null;
  const grounded = groundBgCustomModelPose(model, next, root, cached?.record?.contentHash);
  // 꺼진 포즈에서 프리셋을 누르면 회전과 함께 활성화 값도 들어온다. 이 한 번의 조작을 바로 기록한다.
  const reactivated = model.pose && (!model.pose.enabled || model.pose.weight === 0)
    && requested?.enabled && requested.weight === 1 && requested.joints !== model.pose.joints;
  return {
    customModels: models.map(item => item === model ? grounded : item),
    command: typeof update !== "function" || requested?.enabled === undefined || reactivated
      ? { commandId: "studio.bg3d.model.pose", label: "인물 포즈 변경", source: "inspector" } as const
      : null,
  };
}

export function applyBgCustomModelMorphUpdate(
  model: BgCustomModelInstance,
  update: CustomModelMorphUpdateInput,
): BgCustomModelInstance {
  const current = model.morph ?? DEFAULT_STUDIO_BG3D_MORPH_LAYER;
  const morph = typeof update === "function" ? update(current) : update;
  if (morph === null) return { ...model, morph: undefined };
  const record = morph as Partial<StudioBg3dMorphLayer> & { readonly weights?: readonly CustomModelMorphTargetInput[] };
  const rawTargets: readonly CustomModelMorphTargetInput[] = Array.isArray(record.targets)
    ? record.targets
    : Array.isArray(record.weights)
      ? record.weights
      : [];
  const targets = rawTargets
    .map((target) => {
      if ("targetKey" in target && typeof target.targetKey === "string") {
        return { targetKey: target.targetKey, weightOffset: Number(target.weightOffset ?? 0) };
      }
      if ("key" in target && typeof target.key === "string") {
        return { targetKey: target.key, weightOffset: Number(target.weight ?? 0) };
      }
      return null;
    })
    .filter((item): item is { targetKey: string; weightOffset: number } => item !== null);
  if (targets.length !== rawTargets.length || targets.length > 256) return model;
  const normalized = normalizeStudioBg3dMorphLayer({
    enabled: record.enabled ?? current.enabled, weight: record.weight ?? current.weight, targets,
  });
  if (!normalized || normalized.targets.length !== targets.length || normalized.targets.some((item, index) =>
    item.targetKey !== targets[index]?.targetKey || item.weightOffset !== targets[index]?.weightOffset)) return model;
  return { ...model, morph: normalized };
}

/** 현재 보관함과 같은 개체의 모프만 편집하고 잠긴 모델과 변경 없는 요청은 거절한다. */
export function planBgCustomModelMorphUpdate(
  models: readonly BgCustomModelInstance[],
  id: string,
  update: CustomModelMorphUpdateInput,
) {
  const model = models.find(item => item.id === id);
  if (!model || model.visible === false || isBgObjectTransformBlocked(model)) return null;
  const next = applyBgCustomModelMorphUpdate(model, update);
  if (JSON.stringify(model.morph) === JSON.stringify(next.morph)) return null;
  return models.map(item => item === model ? next : item);
}
