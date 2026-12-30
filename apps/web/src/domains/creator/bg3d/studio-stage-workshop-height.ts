import { Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { stageActorUnitSoleY, stageSoleLift, workshopUnitSoleY } from "./studio-bg3d-pose-grounding";
import { stageStandingHeight } from "./studio-stage-actor-height";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { stageBodyRig } from "./studio-stage-body-rig";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { hasLockedStageGrip } from "./studio-stage-floor-contact";
import { createStageModelResolver, stageWebtoonActorForHash, stageWorkshopActorForHash } from "./studio-stage-model-identity";

type Actor = StudioStageModel & Partial<Pick<BgCustomModelInstance, "animation" | "billboard" | "constraints" | "morph">>;
type Scale = readonly [number, number, number];

/** 일반 리그는 기존 경계 측정에 맡긴다. 선택 원본이 충돌하면 다른 인물의 발밑을 대신 쓰지 않는다. */
export function measureStageRigHeight(
  host: StudioStageSpawnerHostLike, actor: Actor, group: Object3D, resize: boolean,
) {
  const cached = host.selectedModelCacheEntry;
  const webtoon = stageWebtoonActorForHash(cached?.record.contentHash);
  if (actor.bodyProportions && !webtoon) return null;
  if (!cached || (!webtoon && !stageWorkshopActorForHash(cached.record.contentHash))) {
    const hash = actor.modelId && host.attachmentByStorageModelIdRef?.current.get(actor.modelId)?.hash;
    // 교체 도중 원본이 아직 없거나 다른 파일이면 화면에 남은 포즈에서 신장을 추정하지 않는다.
    if (stageWorkshopActorForHash(hash) || stageWebtoonActorForHash(hash)) return null;
    if (!hash && host.modelLibrary?.length && stageWebtoonActorForHash(createStageModelResolver(host)(actor).contentHash)) return null;
    return undefined;
  }
  if (cached.record.id !== actor.modelId) return null;
  const identity = createStageModelResolver(host)(actor);
  if (identity.contentHash !== undefined && identity.contentHash !== cached.record.contentHash) return null;
  if (resize) {
    const models = host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels;
    if (identity.locked || identity.registeredProp || identity.kind === "environment"
      || host.genericModelClassifications?.get(cached.record.id) === "prop" || hasLockedStageGrip(models, actor.id)) return null;
  }

  // 공방 인물만 미지원 변환에서 기존 경계 측정을 쓴다. 체형과 좌판을 맞춰야 하는 배역은 우회하지 않는다.
  const rotation = actor.rotation ?? [group.rotation.x, group.rotation.y, group.rotation.z];
  if (rotation[0] || rotation[2] || actor.linkedSourceId || actor.animation) return webtoon ? null : undefined;
  if (!webtoon && (actor.constraints?.enabled || (actor.morph?.enabled && actor.morph.targets.length))) return undefined;
  group.parent?.updateWorldMatrix(true, false);
  const parent = group.parent?.matrixWorld.elements;
  if (parent && (Math.abs(parent[1]) > 1e-6 || Math.abs(parent[9]) > 1e-6 || !(parent[5] > 0))) return webtoon ? null : undefined;
  const parentY = parent?.[5] ?? 1;
  const scale = actor.scale ?? group.scale.toArray();
  if (webtoon) {
    if (actor.parentId != null || actor.billboard || actor.handGrip || cached.root.parent || !rotation.every(Number.isFinite)
      || !scale.every(value => value > 0 && Math.abs(value - scale[1]) < 1e-8)) return null;
    // 체형 명령은 최상위 배역의 장면 단위를 받는다. 부모 배율을 인물의 키에 중복 반영하지 않는다.
    const parentScale = group.parent && new Vector3().setFromMatrixScale(group.parent.matrixWorld);
    if (parentScale && !parentScale.toArray().every(v => Math.abs(v - 1) < 1e-8)) return null;
  }
  try {
    const root = webtoon ? stageBodyRig(cached.root, cached.record.contentHash, actor.bodyProportions) : cached.root;
    if (!root) return null;
    const sole = webtoon ? stageActorUnitSoleY(root, actor.pose) : workshopUnitSoleY(root, cached.record.contentHash, actor.pose);
    if (sole === undefined || !Number.isFinite(sole)) return null;
    const height = stageStandingHeight(root) * scale[1] * parentY;
    if (!(height > 0) || !Number.isFinite(height)) return null;
    // 앉거나 팔을 들어도 원고의 가로 위치는 유지한다. 점프한 경우에만 지면을 기준으로 이륙 높이를 환산한다.
    const lift = resize ? stageSoleLift({ pose: actor.pose, scale: [1, 1, 1] }) / parentY : 0;
    const offset = (next: Scale) => new Vector3(0, (sole - lift) * next[1], 0);
    const base = offset(scale).add(actor.position ? new Vector3(...actor.position) : group.position);
    if (!base.toArray().every(Number.isFinite)) return null;
    return { height, base, scale, offset, webtoonModelId: webtoon ? cached.record.id : undefined };
  } catch {
    // 손상된 스킨을 이전 자세의 경계로 보정하면 원고에 잘못된 배율과 높이가 함께 저장된다.
    return null;
  }
}
