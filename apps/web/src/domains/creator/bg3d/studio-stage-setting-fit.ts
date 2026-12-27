import { Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import { StudioBg3dModelPlacementAdmissionError } from "./studio-bg3d-model-placement-admission";
import { stageSoleLift } from "./studio-bg3d-pose-grounding";
import type { StudioStageReplacement, StudioStageSettingItem } from "./studio-bg3d-selected-model-replacement";
import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { findStageWebtoonSkin, measureStageSeatSupport, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { stageSettingHasClearance, type SettingSubject } from "./studio-stage-setting-clearance";
import { planWebtoonStageScene, WEBTOON_STAGE_CAST, WEBTOON_STAGE_SCENES } from "./studio-stage-webtoon-scenes";

type Host = StudioStageSpawnerHostLike;
interface SettingSource {
  readonly record: { readonly id: string; readonly contentHash: string };
  readonly root: Object3D;
  readonly runtimeVariant: string;
}

export type StageSettingFitCheck = (ctx: {
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, SettingSource> };
  readonly materialBackend?: StudioBg3dMaterialBackend;
}, placements: readonly BgCustomModelInstance[]) => void;

function fitActors(h: Host, targets: readonly StudioStageSettingItem[]) {
  const scene = h.physicsRuntimeSourceRef?.current;
  if (!targets.length || !scene?.customModels || scene.primitives?.length || h.sharedCharacters?.length
    || h.sharedCharacterCaptureElementIds?.length || h.frozenCut || h.sceneRecoveryError || h.physicsInteractionLocked
    || h.placementActive || h.isTransforming || h.immersiveSceneActive || h.sharedStageUpdateBlockedReason) return;
  const selected = new Set(targets.map(item => item.instanceId));
  const actors = scene.customModels.filter(model => !selected.has(model.id));
  if (selected.size !== targets.length || actors.length + selected.size !== scene.customModels.length
    || actors.length < 1 || actors.length > 2 || new Set(actors.map(model => model.id)).size !== actors.length) return;
  for (const model of scene.customModels) {
    const { id, modelId, rotation, position, scale } = model;
    if (!modelId || model.locked || model.visible === false || model.parentId || model.linkedSourceId
      || model.handGrip || ("animation" in model && model.animation) || ("constraints" in model && model.constraints)
      || h.effectivelyVisibleLayerIds?.has(id) === false || !h.readyCloneIds?.has(id) || h.failedCloneIds?.has(id)
      || !position || !rotation || !scale || ![...position, ...rotation].every(Number.isFinite)
      || scale.some(value => !(value > 0) || !Number.isFinite(value))
      || Math.abs(rotation[0]) > 1e-5 || Math.abs(rotation[2]) > 1e-5) return;
    const hash = h.attachmentByStorageModelIdRef?.current.get(modelId)?.hash;
    if (selected.has(id)) {
      if (stageWebtoonActorForHash(hash)) return;
      continue;
    }
    if (h.genericModelClassifications?.get(modelId) !== "character" || !stageWebtoonActorForHash(hash)
      || !h.primitiveObjectsRef?.current.get(id)?.visible) return;
  }
  return actors;
}

/** 체크하지 않은 물체나 연결된 원고 인물이 남으면 기본 교체 방식만 제공한다. */
export function canFitStageSetting(h: Host, targets: readonly StudioStageSettingItem[]) {
  return Boolean(fitActors(h, targets));
}

function readSubject(h: Host, actor: StudioStageModel): SettingSubject | undefined {
  const group = h.primitiveObjectsRef?.current.get(actor.id);
  const root = group && stageContactFootprint(group)?.root;
  if (!group || !root || !root.visible || !actor.scale) return;
  if (actor.pose?.soleLift && !stageModelTransformCurrent(actor, group)) return;
  root.parent?.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);
  const skin = findStageWebtoonSkin(root);
  if (!skin || measureStageSeatSupport(root)) return;
  const bones = new Map(skin.body.skeleton.bones.map(bone => [bone.name.replace(/^mixamorig:?/u, ""), bone]));
  const point = (name: string) => bones.get(name)?.getWorldPosition(new Vector3());
  const hips = point("Hips"), head = point("Head"), chest = point("Spine2");
  const left = point("LeftHand"), right = point("RightHand");
  if (!hips || !head || !chest || !left || !right) return;
  const feet = skin.left.ankle.getWorldPosition(new Vector3())
    .add(skin.right.ankle.getWorldPosition(new Vector3())).multiplyScalar(0.5)
    .setY(measureStageWebtoonSoleY(skin));
  const size = head.y - feet.y;
  if (!(size > 0.8 && size < 2.3) || hips.y < feet.y + size * 0.35
    || ![...feet, ...head, ...chest, ...hips, ...left, ...right].every(Number.isFinite)) return;
  head.y += size * 0.05;
  const floorY = feet.y - stageSoleLift({ pose: actor.pose, scale: actor.scale });
  return { feet, floorY, head, chest, hips, hands: [left, right] };
}

const mean = (points: readonly Vector3[]) => points.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / points.length);

/** 같은 소품을 쓰는 다른 장면과 구별하기 위해 선택한 묶음 전체를 비교한다. */
function originalStageSetting(h: Host, targets: readonly StudioStageSettingItem[]) {
  const hashes = targets.map(item => h.attachmentByStorageModelIdRef?.current.get(item.modelId)?.hash);
  if (hashes.some(hash => !hash)) return;
  const source = hashes.sort().join(",");
  return WEBTOON_STAGE_SCENES.find(candidate => (["desktop", "mobile"] as const).some(profile => {
    const props = planWebtoonStageScene(candidate, profile, false);
    return props.length === targets.length && props.map(prop => "sha256:" + prop.entry.sha256).sort().join(",") === source;
  }));
}

/** 원고 인물과 카메라는 고정한다. 등록된 장면 속 발점 중심과 실제 발점 중심의 차이만 새 배경에 더한다. */
export function captureStageSettingFit(h: Host, models: readonly StageSpawnSpec[], original: StudioStageReplacement) {
  const first = models[0], targets = first?.replaceSetting;
  const scene = WEBTOON_STAGE_SCENES.find(item => item.id === first?.fitSetting);
  const camera = () => h.viewportApiRef?.current?.readView?.() ?? h.viewportApiRef?.current?.readFramingState?.()?.view;
  const view = camera();
  if (!targets || !scene || !view || original.cast) return;
  const actors = fitActors(h, targets);
  if (!actors) return;
  const valid = (["desktop", "mobile"] as const).some(profile => {
    const expected = planWebtoonStageScene(scene, profile, false);
    return models.length === expected.length && models.every(({ entry, positionOffset, rotationYRadians, gripTarget }, index) => {
      const next = expected[index];
      return !gripTarget && next.entry.id === entry.id && next.entry.sha256 === entry.sha256
        && next.entry.defaultHeightMeters === entry.defaultHeightMeters
        && next.entry.furnitureHeightMeters === entry.furnitureHeightMeters && next.entry.assetUrl === entry.assetUrl
        && next.rotationYRadians === rotationYRadians && JSON.stringify(next.positionOffset) === JSON.stringify(positionOffset);
    });
  });
  const marks = scene.members.filter(item => WEBTOON_STAGE_CAST.some(name => name === item.model));
  if (!valid || !marks.length) return;
  const subjects: SettingSubject[] = [];
  for (const actor of actors) {
    const subject = readSubject(h, actor);
    if (!subject) return;
    subjects.push(subject);
  }
  const center = mean(subjects.map(({ feet, floorY }) => feet.clone().setY(floorY ?? feet.y)));
  const offset = center.sub(mean(marks.map(item => new Vector3(...item.positionOffset)))).toArray();
  const fingerprint = () => JSON.stringify([camera(), actors.map(actor => [
    actor.id, actor.modelId, actor.position, actor.rotation, actor.scale, "pose" in actor && actor.pose,
    h.attachmentByStorageModelIdRef?.current.get(actor.modelId ?? "")?.hash,
  ])]);
  const initial = fingerprint();
  const selected = h.selectedIdsRef?.current ?? h.selectedIds;
  const hashes = models.map(model => "sha256:" + model.entry.sha256);
  const roots = actors.map(actor => h.primitiveObjectsRef?.current.get(actor.id));
  const isCurrent = (snapshot?: object) => {
    if (!original.isCurrent(snapshot) || (h.selectedIdsRef?.current ?? h.selectedIds) !== selected) return false;
    const now = fitActors(h, targets);
    return now?.length === actors.length && now.every((actor, i) => actor === actors[i]
      && h.primitiveObjectsRef?.current.get(actor.id) === roots[i]) && fingerprint() === initial;
  };
  const previous = originalStageSetting(h, targets);
  const replacement: StudioStageReplacement = {
    ...original, isCurrent,
    ...(previous && { settingSky: [previous, scene] as const }),
    assertSettingFit(ctx, placements) {
      const reject = () => {
        throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
          "인물의 발이나 얼굴을 가릴 수 있어 배경을 바꾸지 않았어요. 다른 장소를 고르거나 인물 맞춤을 꺼 주세요.");
      };
      if (!isCurrent() || placements.length !== models.length) reject();
      // 드래그 중에는 정본보다 먼저 복제본의 뼈가 움직일 수 있다.
      const liveSubjects = actors.map((actor, index) => {
        const current = readSubject(h, actor), before = subjects[index];
        if (!current || current.feet.distanceToSquared(before.feet) > 1e-6
          || current.head.distanceToSquared(before.head) > 1e-6 || current.chest.distanceToSquared(before.chest) > 1e-6
          || current.hips.distanceToSquared(before.hips) > 1e-6
          || current.hands.some((hand, i) => hand.distanceToSquared(before.hands[i]) > 1e-6)) return reject();
        return current;
      });
      const settings = placements.map((model, index) => {
        const cached = readStudioBg3dModelCacheEntry(ctx.modelRootCacheRef.current, model.modelId, ctx.materialBackend);
        if (!cached || cached.record.contentHash !== hashes[index]) return reject();
        return { root: cached.root, model };
      });
      if (!stageSettingHasClearance(liveSubjects, view, settings)) reject();
    },
  };
  return { replacement, offset };
}
