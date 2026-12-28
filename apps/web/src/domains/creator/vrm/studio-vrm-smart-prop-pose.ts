import { Euler, MathUtils, Quaternion, Vector3, type Object3D } from "three";

import { createStudioVrmBeanieContact } from "./studio-vrm-beanie-contact";
import { isStudioVrmHairClip } from "./studio-vrm-hair-clips";
import { createStudioVrmTempleContact, studioVrmTempleReference } from "./studio-vrm-temple-contact";

import type { ResolvedPropAttachment, VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { PropDef, PropInstance } from "./studio-vrm-props";

/** 착용 화면과 장면의 부착 검사가 같은 머리 맞춤을 적용한다. 매 프레임 기본 자세에서 시작해 보정을 누적하지 않는다. */
export function createStudioVrmSmartPropPose(
  scene: Object3D, bone: Object3D, asset: Object3D | null,
  definition: PropDef, instance: PropInstance, metrics: VrmPropRigMetrics,
) {
  const fitBeanie = asset && createStudioVrmBeanieContact(bone, definition, instance, metrics);
  const fitTemple = asset && instance.bone === "head" && isStudioVrmHairClip(instance.propId)
    ? createStudioVrmTempleContact(scene, bone, asset) : null;
  const temple = fitTemple && studioVrmTempleReference(definition, instance, metrics);
  const offset = new Vector3(), socket = new Vector3();
  const localRotation = new Quaternion(), angles = new Euler();

  return (group: Object3D, resolved: ResolvedPropAttachment) => {
    // 접점은 본을 따라가지만 단단한 소품에는 부모의 비균일 배율을 전파하지 않는다.
    bone.updateWorldMatrix(true, false);
    bone.matrixWorld.decompose(group.position, group.quaternion, group.scale);
    socket.set(...resolved.socketPosition).applyMatrix4(bone.matrixWorld);
    const [x, y, z] = resolved.rotationDeg;
    angles.set(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z));
    group.quaternion.multiply(localRotation.setFromEuler(angles)).normalize();
    if (temple) fitTemple?.(socket, group.quaternion, resolved.scale, temple);
    group.scale.setScalar(resolved.scale);
    offset.set(...resolved.anchor.position).multiplyScalar(resolved.scale).applyQuaternion(group.quaternion);
    group.position.copy(socket).sub(offset);
    fitBeanie?.(group);
  };
}
