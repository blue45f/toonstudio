import { VRMSpringBoneManager, type VRM } from "@pixiv/three-vrm";

import { HAIR_MOTION_KEYS } from "../vrm/studio-vrm-hair-motion";
import {
  applyVrmSpringBonePhysics, DEFAULT_VRM_PHYSICS, hasVrmHairJoints, isHairSpringJoint, settleVrmPhysics,
} from "../vrm/studio-vrm-physics";

import type { AvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";

const HEAD_POSE_BONES = ["hips", "spine", "chest", "upperChest", "neck", "head"] as const;

function hasHeadPose(pose: StudioShared3dCharacterSource["scene"]["pose"]) {
  // 정지 자세를 저장할 때도 0 회전과 미세한 변환 오차가 남을 수 있다.
  const changed = (value: number) => Math.abs(value) > 1e-6;
  return HEAD_POSE_BONES.some(name => pose.bones[name]?.rotation.some(changed))
    || pose.translations.spine.some(changed);
}

/** 배우 복제본 하나에만 정착 결과를 보관한다. 비율을 다시 잴 때는 원래 관절 회전에서 시작한다. */
export function createStudioBg3dActorHair(vrm: VRM) {
  let settled: { key: string; springs: VRMSpringBoneManager } | undefined;
  let generation = 0;

  function reset() {
    generation++;
    if (!settled) return;
    settled.springs.reset();
    settled = undefined;
    vrm.scene.updateMatrixWorld(true);
  }

  function prepare(source: StudioShared3dCharacterSource, forge: AvatarForgeState) {
    const { hair, face } = forge;
    const { physics, pose, appearance } = source.scene;
    // 100%는 저장 시 생략된다. 고개를 기울인 컷은 원본 관절의 중력만으로도 머리 모양이 달라진다.
    const customized = HAIR_MOTION_KEYS.some(key => hair[key] !== undefined);
    if (hair.replaceOriginal || (!customized && (!hasHeadPose(pose) || !hasVrmHairJoints(vrm)))) {
      reset();
      return undefined;
    }
    // 머리와 충돌체의 상대 위치, 중력 방향에 영향을 주는 값만 비교한다.
    const key = JSON.stringify([
      HAIR_MOTION_KEYS.map(field => hair[field]), physics, pose.bones, pose.translations.hips,
      pose.translations.spine, source.stageTransform.rotationY, appearance.bodyScale, face,
    ]);
    if (settled?.key !== key) reset();
    const request = ++generation;
    return () => {
      if (request !== generation) return false;
      if (settled?.key === key) return true;
      const springs = new VRMSpringBoneManager();
      for (const joint of vrm.springBoneManager?.joints ?? []) {
        if (isHairSpringJoint(joint)) springs.addJoint(joint);
      }
      if (!springs.joints.size) return false;
      // 리그가 설정한 초기 자세와 충돌체를 그대로 쓴다. 옷과 재질 애니메이션의 시간은 진행하지 않는다.
      const target = { springBoneManager: springs, update: (delta: number) => springs.update(delta) };
      vrm.scene.updateMatrixWorld(true);
      try {
        applyVrmSpringBonePhysics(target, physics, hair);
        settleVrmPhysics(target);
        settled = { key, springs };
        return true;
      } finally {
        // 정지 컷에 남기는 것은 변형된 자세뿐이다. 실패해도 다음 원고로 배율을 넘기지 않는다.
        applyVrmSpringBonePhysics(target, DEFAULT_VRM_PHYSICS);
        if (!settled) springs.reset();
        vrm.scene.updateMatrixWorld(true);
      }
    };
  }

  return { prepare, reset };
}
