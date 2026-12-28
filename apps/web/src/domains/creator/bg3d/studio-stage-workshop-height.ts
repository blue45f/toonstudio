import { Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { stageSoleLift, workshopUnitSoleY } from "./studio-bg3d-pose-grounding";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { hasLockedStageGrip } from "./studio-stage-floor-contact";
import { createStageModelResolver, stageWorkshopActorForHash } from "./studio-stage-model-identity";

type Actor = StudioStageModel & Partial<Pick<BgCustomModelInstance, "animation" | "constraints" | "morph">>;
type Scale = readonly [number, number, number];
const restHeights = new WeakMap<Object3D, number>();

/** 최초 배치와 동일한 정규화 원본으로 신장을 잰다. 화면의 복제본에는 이미 자세와 손 소품이 붙어 있다. */
function restHeight(root: Object3D) {
  const cached = restHeights.get(root);
  if (cached !== undefined) return cached;
  const bounds = measureStudioBg3dModelBounds(root);
  const height = bounds.max.y - bounds.min.y;
  if (Number.isFinite(height) && height > 0) restHeights.set(root, height);
  return height;
}

/** 일반 리그는 기존 경계 측정에 맡긴다. 선택 원본이 충돌하면 다른 인물의 발밑을 대신 쓰지 않는다. */
export function measureStageWorkshopHeight(
  host: StudioStageSpawnerHostLike, actor: Actor, group: Object3D, resize: boolean,
) {
  const cached = host.selectedModelCacheEntry;
  if (!cached || !stageWorkshopActorForHash(cached.record.contentHash)) {
    const hash = actor.modelId && host.attachmentByStorageModelIdRef?.current.get(actor.modelId)?.hash;
    return stageWorkshopActorForHash(hash) ? null : undefined;
  }
  if (cached.record.id !== actor.modelId) return null;
  const identity = createStageModelResolver(host)(actor);
  if (identity.contentHash !== undefined && identity.contentHash !== cached.record.contentHash) return null;
  if (resize) {
    const models = host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels;
    if (identity.locked || identity.registeredProp || identity.kind === "environment"
      || host.genericModelClassifications?.get(cached.record.id) === "prop" || hasLockedStageGrip(models, actor.id)) return null;
  }

  // 뼈대의 자세만으로 화면을 재현할 수 없는 경우에는 기존 실측 경로를 유지한다.
  const rotation = actor.rotation ?? [group.rotation.x, group.rotation.y, group.rotation.z];
  if (rotation[0] || rotation[2] || actor.linkedSourceId || actor.animation || actor.constraints?.enabled
    || (actor.morph?.enabled && actor.morph.targets.length)) return undefined;
  group.parent?.updateWorldMatrix(true, false);
  const parent = group.parent?.matrixWorld.elements;
  if (parent && (Math.abs(parent[1]) > 1e-6 || Math.abs(parent[9]) > 1e-6 || !(parent[5] > 0))) return undefined;
  const parentY = parent?.[5] ?? 1;
  const scale = actor.scale ?? group.scale.toArray();
  try {
    const sole = workshopUnitSoleY(cached.root, cached.record.contentHash, actor.pose);
    if (sole === undefined || !Number.isFinite(sole)) return null;
    const height = restHeight(cached.root) * scale[1] * parentY;
    if (!(height > 0) || !Number.isFinite(height)) return null;
    // 앉거나 팔을 들어도 원고의 가로 위치는 유지한다. 점프한 경우에만 지면을 기준으로 이륙 높이를 환산한다.
    const lift = resize ? stageSoleLift({ pose: actor.pose, scale: [1, 1, 1] }) / parentY : 0;
    const offset = (next: Scale) => new Vector3(0, (sole - lift) * next[1], 0);
    const base = offset(scale).add(actor.position ? new Vector3(...actor.position) : group.position);
    return base.toArray().every(Number.isFinite) ? { height, base, scale, offset } : null;
  } catch {
    // 손상된 스킨을 이전 자세의 경계로 보정하면 원고에 잘못된 배율과 높이가 함께 저장된다.
    return null;
  }
}
