import {
  DEFAULT_STUDIO_BG3D_MORPH_LAYER,
  DEFAULT_STUDIO_BG3D_POSE_LAYER,
  applyStudioBg3dSnapToTransform,
  isBgObjectTransformBlocked,
  type BgCustomModelInstance,
  type StudioBg3dMorphLayer,
  type StudioBg3dPoseLayer,
} from "./studio-bg3d-editor-runtime-bindings";

export type CustomModelPoseUpdateInput =
  | StudioBg3dPoseLayer
  | null
  | ((current: StudioBg3dPoseLayer) =>
      | StudioBg3dPoseLayer
      | { readonly joints: ReadonlyArray<{ readonly jointKey: string; readonly rotationOffset?: readonly number[]; readonly rotation?: readonly number[] }> });

export type CustomModelMorphTargetInput =
  | { readonly targetKey: string; readonly weightOffset: number }
  | { readonly key: string; readonly weight: number };

export type CustomModelMorphUpdateInput =
  | StudioBg3dMorphLayer
  | null
  | ((current: StudioBg3dMorphLayer) =>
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
  const rawJoints = Array.isArray((pose as StudioBg3dPoseLayer).joints) ? (pose as StudioBg3dPoseLayer).joints : [];
  const joints = rawJoints.map((joint) => {
    const legacyRot = (joint as { readonly rotation?: readonly number[] }).rotation;
    const rot = Array.isArray(joint.rotationOffset) && joint.rotationOffset.length >= 4
      ? joint.rotationOffset
      : Array.isArray(legacyRot) && legacyRot.length >= 4 ? legacyRot : [0, 0, 0, 1];
    return {
      jointKey: joint.jointKey,
      rotationOffset: [Number(rot[0] ?? 0), Number(rot[1] ?? 0), Number(rot[2] ?? 0), Number(rot[3] ?? 1)] as [number, number, number, number],
    };
  });
  return {
    ...model,
    pose: {
      enabled: (pose as StudioBg3dPoseLayer).enabled ?? current.enabled ?? true,
      weight: (pose as StudioBg3dPoseLayer).weight ?? current.weight ?? 1,
      joints,
    },
  };
}

export function applyBgCustomModelMorphUpdate(
  model: BgCustomModelInstance,
  update: CustomModelMorphUpdateInput,
): BgCustomModelInstance {
  if (update === null) return { ...model, morph: undefined };
  const current = model.morph ?? DEFAULT_STUDIO_BG3D_MORPH_LAYER;
  const morph = typeof update === "function" ? update(current) : update;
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
  return {
    ...model,
    morph: {
      enabled: record.enabled ?? current.enabled ?? true,
      weight: record.weight ?? current.weight ?? 1,
      targets,
    },
  };
}
