import { Vector3 } from "three";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { isWithinWorldBounds } from "./studio-bg3d-inference-math";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { cloneStudioBg3dPoseRig, stageSoleLift } from "./studio-bg3d-pose-grounding";
import { stageBodyRig } from "./studio-stage-body-rig";
import { hasDrawingPalmContact } from "./studio-stage-drawing-palm-contact";
import { isStageFaceLayer } from "./studio-stage-face-binding";
import { stageConstraintsBlockGrip } from "./studio-stage-grip-occupancy";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { stageLiveSelectionIssue } from "./studio-stage-selection";

export function stageArrangeActorNotice() {
  return translateBilingualPair("StudioUnifiedStageInspector",
    "바닥에 맞출 수 없는 배역은 제자리에 뒀어요. 서 있는 자세인지, 소품이나 다른 물체에 연결돼 있는지 확인하세요.",
    "Some characters stayed in place. Check that they’re standing and that attached objects can move.");
}

/** 일반 모델은 기존 자동 맞춤(undefined)을 쓴다. 배역을 안전하게 잴 수 없으면 건너뛴다(null). */
export function arrangeStageActor(
  h: StudioBg3dEditorHostBag, model: BgCustomModelInstance, source: StudioBg3dModelRootCacheEntry | undefined,
): BgCustomModelInstance["position"] | undefined | null {
  const id = model.modelId;
  const hash = source?.record.contentHash;
  const attachment = h.attachmentByStorageModelIdRef?.current.get(id);
  const stored = h.modelLibrary?.find(row => row.id === id);
  if (!model.bodyProportions && !stageWebtoonActorForHash(hash) && !stageWebtoonActorForHash(attachment?.hash)
    && !stageWebtoonActorForHash(stored?.contentHash)) return undefined;
  if (!source?.root || source.root.parent || source.record.id !== id || !stageWebtoonActorForHash(hash)
    || (h.attachmentByStorageModelIdRef && attachment?.hash !== hash)
    || (stored?.contentHash && stored.contentHash !== hash) || stored?.canUse === false
    || model.parentId != null || model.linkedSourceId || model.handGrip || model.animation || model.billboard
    || stageConstraintsBlockGrip(model.constraints) || stageSoleLift(model) !== 0
    || !isWithinWorldBounds(model.position) || model.rotation[0] || model.rotation[2] || !Number.isFinite(model.rotation[1])
    || !model.scale.every(v => Number.isFinite(v) && v > 0 && Math.abs(v - model.scale[1]) < 1e-8)) return null;

  // 팔과 함께 옮길 수 있는 손 소품만 허용한다. 자식의 로컬 좌표는 바꾸지 않는다.
  const live = h.physicsRuntimeSourceRef.current;
  const family = new Set([model.id]);
  if (live.primitives.some(item => item.parentId === model.id)) return null;
  for (const item of live.customModels) {
    if (item.parentId !== model.id) continue;
    if (!item.handGrip || item.linkedSourceId) return null;
    family.add(item.id);
  }
  if (stageLiveSelectionIssue(live, family)) return null;
  for (const key of family) {
    if (h.readyCloneIds?.has(key) === false || h.failedCloneIds?.has(key)
      || h.effectivelyVisibleLayerIds?.has(key) === false) return null;
  }

  try {
    const rig = stageBodyRig(source.root, hash, model.bodyProportions);
    const { morph, pose } = model;
    if (!rig || (morph?.enabled && morph.weight && morph.targets.length && !isStageFaceLayer(rig, morph))) return null;
    // 명령을 누른 시점의 자세로만 잰다. 화면 복제본은 직전 포즈를 표시하고 있을 수 있다.
    const copy = cloneStudioBg3dPoseRig(rig)?.copy;
    const skin = copy && findStageWebtoonSkin(copy);
    if (!copy || !skin) return null;
    const controller = createStudioBg3dThreePoseController(copy);
    if (pose?.enabled && pose.weight > 0) {
      const keys = new Set(controller.joints.map(joint => joint.key));
      if (pose.joints.some(joint => !keys.has(joint.jointKey)) || highFiveShoulder(controller.joints, pose.joints)
        || hasDrawingPalmContact({ ...h, selectedCustomModel: model, selectedModelCacheEntry: source,
          selectedModelJoints: controller.joints })) return null;
      controller.applyFromRestPose(pose);
    }
    copy.updateMatrixWorld(true);
    // 좌판을 따로 움직이거나 무릎을 꿇은 배역을 일으키지 않는다.
    const point = new Vector3();
    for (const { hip, knee, ankle } of [skin.left, skin.right]) {
      const thigh = knee.getWorldPosition(new Vector3()).sub(hip.getWorldPosition(point));
      const calf = ankle.getWorldPosition(new Vector3()).sub(knee.getWorldPosition(point));
      if (!(thigh.y < -0.4 * thigh.length() && calf.y < -0.4 * calf.length())) return null;
    }
    const [x, , z] = model.position;
    const y = -measureStageWebtoonSoleY(skin) * model.scale[1];
    return isWithinWorldBounds([x, y, z]) ? [x, y, z] : null;
  } catch {
    // 손상된 스킨에 기본 상자의 높이를 적용하지 않는다.
    return null;
  }
}
