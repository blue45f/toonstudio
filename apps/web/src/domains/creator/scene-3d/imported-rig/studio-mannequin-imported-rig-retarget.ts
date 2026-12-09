import { Bone, Matrix4, Object3D, Quaternion, Vector3 } from "three";

import type { StudioMannequinJointId } from "../studio-mannequin-model";
import { assertStudioImportedRigTransform, StudioImportedRigError, type StudioMannequinImportedRig } from "./studio-mannequin-imported-rig-map";

export interface StudioMannequinImportedRigControls {
  readonly root: Object3D;
  /** 중립 정본 그래프. 이후 controlPositions의 실제 측정으로 offset을 다시 구성한다. */
  readonly joints: ReadonlyMap<StudioMannequinJointId, Object3D>;
}
interface Transform { readonly position: Vector3; readonly rotation: Quaternion }
const PRIMARY_CHILD: Partial<Record<StudioMannequinJointId, StudioMannequinJointId>> = {
  pelvis: "spine", spine: "chest", chest: "neck", neck: "head",
  leftShoulder: "leftUpperArm", rightShoulder: "rightUpperArm",
  leftUpperArm: "leftLowerArm", leftLowerArm: "leftHand", rightUpperArm: "rightLowerArm", rightLowerArm: "rightHand",
  leftUpperLeg: "leftLowerLeg", leftLowerLeg: "leftFoot", rightUpperLeg: "rightLowerLeg", rightLowerLeg: "rightFoot",
};

function relativeTransforms(root: Object3D, joints: ReadonlyMap<StudioMannequinJointId, Object3D>) {
  root.updateWorldMatrix(true, true);
  assertStudioImportedRigTransform(root.matrixWorld);
  const inverse = root.matrixWorld.clone().invert();
  const result = new Map<StudioMannequinJointId, Transform>();
  for (const [id, joint] of joints) {
    const matrix = inverse.clone().multiply(joint.matrixWorld);
    assertStudioImportedRigTransform(matrix);
    const position = new Vector3(), rotation = new Quaternion();
    matrix.decompose(position, rotation, new Vector3());
    result.set(id, { position, rotation });
  }
  return result;
}
function required(map: ReadonlyMap<StudioMannequinJointId, Transform>, id: StudioMannequinJointId): Transform {
  const value = map.get(id);
  if (!value) throw new StudioImportedRigError("missing-joint", id);
  return value;
}
function unit(vector: Vector3): Vector3 {
  if (!Number.isFinite(vector.lengthSq()) || vector.lengthSq() <= 1e-14) throw new StudioImportedRigError("degenerate-rest");
  return vector.normalize();
}
function bodyFrame(transforms: ReadonlyMap<StudioMannequinJointId, Transform>) {
  const up = unit(required(transforms, "head").position.clone().sub(required(transforms, "pelvis").position));
  const left = required(transforms, "leftUpperArm").position.clone().sub(required(transforms, "rightUpperArm").position);
  const x = unit(left.addScaledVector(up, -left.dot(up)));
  const forward = unit(x.clone().cross(up));
  return { rotation: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, up, forward)), up, forward };
}
function directionFrame(direction: Vector3, forward: Vector3): Quaternion {
  const y = unit(direction);
  const z = unit(forward.clone().addScaledVector(y, -forward.dot(y)));
  const x = unit(y.clone().cross(z));
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}
function worldRotation(root: Object3D, bone: Bone, relative: Quaternion) {
  const parent = bone.parent;
  if (!parent) throw new StudioImportedRigError("invalid-hierarchy");
  const world = root.getWorldQuaternion(new Quaternion()).multiply(relative);
  bone.quaternion.copy(parent.getWorldQuaternion(new Quaternion()).invert().multiply(world)).normalize();
  bone.updateWorldMatrix(false, true);
}
function rotateInRootSpace(root: Object3D, bone: Bone, delta: Quaternion) {
  const relative = root.getWorldQuaternion(new Quaternion()).invert().multiply(bone.getWorldQuaternion(new Quaternion()));
  worldRotation(root, bone, delta.clone().multiply(relative));
}
function feetCenter(transforms: ReadonlyMap<StudioMannequinJointId, Transform>) {
  return required(transforms, "leftFoot").position.clone().add(required(transforms, "rightFoot").position).multiplyScalar(0.5);
}
function invalidateBounds(rig: StudioMannequinImportedRig) {
  // SkinnedMesh의 override가 attached bind inverse도 갱신하도록 실제 메서드를 호출한다.
  rig.root.updateMatrixWorld(true);
  for (const mesh of rig.meshes) {
    mesh.skeleton.update();
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }
}

/**
 * 아직 장면에 붙이지 않은 검증 후보를 정본 중립 자세에 보정한다.
 * 대상 quaternion의 bind 축을 보존하며 제어 Euler를 Bone에 복사하지 않는다.
 * T/A/팔을 내린 rest pose를 지원한다. 몸의 정면 축과 평행한 팔다리는
 * twist를 임의로 추정하지 않고 명시적인 별도 보정을 요구한다.
 */
export function createStudioMannequinImportedRigRetargeter(rig: StudioMannequinImportedRig, controls: StudioMannequinImportedRigControls) {
  for (const joint of controls.joints.values()) {
    if (joint.quaternion.angleTo(new Quaternion()) > 1e-7) throw new StudioImportedRigError("non-neutral-control");
  }
  const sourceRest = relativeTransforms(controls.root, controls.joints);
  for (const id of rig.bones.keys()) required(sourceRest, id);
  const original = [...rig.bones.values()].map((bone) => ({
    bone, position: bone.position.clone(), rotation: bone.quaternion.clone(), scale: bone.scale.clone(),
    matrix: bone.matrix.clone(), matrixAutoUpdate: bone.matrixAutoUpdate,
  }));
  const restoreBindPose = () => {
    for (const item of original) {
      item.bone.position.copy(item.position); item.bone.quaternion.copy(item.rotation); item.bone.scale.copy(item.scale);
      item.bone.matrix.copy(item.matrix); item.bone.matrixAutoUpdate = item.matrixAutoUpdate;
    }
    rig.root.updateWorldMatrix(true, true);
    invalidateBounds(rig);
  };
  try {
    for (const bone of rig.bones.values()) {
      bone.matrix.decompose(bone.position, bone.quaternion, bone.scale);
      bone.matrixAutoUpdate = true;
    }
    const targetRest = relativeTransforms(rig.root, rig.bones), sourceFrame = bodyFrame(sourceRest), targetFrame = bodyFrame(targetRest);
    const pelvis = rig.bones.get("pelvis");
    if (!pelvis) throw new StudioImportedRigError("missing-joint", "pelvis");
    rotateInRootSpace(rig.root, pelvis, sourceFrame.rotation.clone().multiply(targetFrame.rotation.clone().invert()));
    const ordered = rig.nodes.flatMap((node) => [...rig.bones].filter(([, bone]) => bone === node));
    for (const [id, bone] of ordered) {
      const childId = PRIMARY_CHILD[id];
      if (!childId || !rig.bones.has(childId)) continue;
      const target = relativeTransforms(rig.root, rig.bones);
      const currentDirection = required(target, childId).position.clone().sub(required(target, id).position);
      const wantedDirection = required(sourceRest, childId).position.clone().sub(required(sourceRest, id).position);
      const delta = directionFrame(wantedDirection, sourceFrame.forward)
        .multiply(directionFrame(currentDirection, sourceFrame.forward).invert());
      rotateInRootSpace(rig.root, bone, delta);
    }
    const neutral = relativeTransforms(rig.root, rig.bones);
    const sourceFeet = feetCenter(sourceRest), targetFeet = feetCenter(neutral);
    const sourceHeight = required(sourceRest, "head").position.clone().sub(sourceFeet).dot(sourceFrame.up);
    const targetHeight = required(neutral, "head").position.clone().sub(targetFeet).dot(sourceFrame.up);
    const translationScale = targetHeight / sourceHeight;
    if (!Number.isFinite(translationScale) || translationScale <= 1e-7) throw new StudioImportedRigError("degenerate-rest");
    // 자산 루트 좌표를 정본 루트 좌표로 바꾼다. 장면 소유자가 이 변환을 한 번 적용한다.
    const normalization = new Matrix4().makeScale(1 / translationScale, 1 / translationScale, 1 / translationScale);
    normalization.setPosition(sourceFeet.clone().sub(targetFeet.clone().divideScalar(translationScale)));
    const controlPositions = new Map([...neutral].map(([id, transform]) => [id, transform.position.clone().applyMatrix4(normalization)]));
    const bindControls = (currentControls: StudioMannequinImportedRigControls) => {
      for (const joint of currentControls.joints.values()) {
        if (joint.quaternion.angleTo(new Quaternion()) > 1e-7) throw new StudioImportedRigError("non-neutral-control");
      }
      const currentRest = relativeTransforms(currentControls.root, currentControls.joints);
      for (const id of rig.bones.keys()) required(currentRest, id);
      const unmappedShoulders = (["leftShoulder", "rightShoulder"] as const).flatMap((id) => {
        const joint = currentControls.joints.get(id);
        return !rig.bones.has(id) && joint ? [{ id, joint, rotation: joint.quaternion.clone(), position: joint.position.clone() }] : [];
      });
      return () => {
        const source = relativeTransforms(currentControls.root, currentControls.joints);
        // 프리셋을 포함해 매핑하지 않은 쇄골 변경은 명시적인 기능 경계로 거절한다.
        for (const shoulder of unmappedShoulders) {
          if (shoulder.joint.quaternion.angleTo(shoulder.rotation) > 1e-7
            || shoulder.joint.position.distanceToSquared(shoulder.position) > 1e-14) {
            throw new StudioImportedRigError("unsupported-joint", shoulder.id);
          }
        }
        const planned = ordered.map(([id, bone]) => {
          const delta = required(source, id).rotation.clone().multiply(required(currentRest, id).rotation.clone().invert());
          return { bone, rotation: delta.multiply(required(neutral, id).rotation) };
        });
        const position = required(source, "pelvis").position.clone().sub(required(currentRest, "pelvis").position)
          .multiplyScalar(translationScale).add(required(neutral, "pelvis").position);
        rig.root.updateWorldMatrix(true, true);
        assertStudioImportedRigTransform(rig.root.matrixWorld);
        if (!pelvis.parent) throw new StudioImportedRigError("invalid-hierarchy");
        const worldPosition = rig.root.localToWorld(position);
        pelvis.position.copy(pelvis.parent.worldToLocal(worldPosition));
        for (const item of planned) worldRotation(rig.root, item.bone, item.rotation);
        invalidateBounds(rig);
      };
    };
    invalidateBounds(rig);
    return { bindControls, restoreBindPose, normalization, controlPositions, translationScale };
  } catch (cause) {
    restoreBindPose();
    throw cause;
  }
}
