import { Bone, BufferGeometry, Euler, Float32BufferAttribute, Group, MeshBasicMaterial, Quaternion, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from "three";

import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, type StudioMannequinJointId } from "../studio-mannequin-model";

/** 직접 만든 fixture: 기존 포저 모델이 관절과 부모 기준 위치의 기준이다. */
export function importedRigControlFixture(positions?: ReadonlyMap<StudioMannequinJointId, Vector3>) {
  const spec = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
  const root = new Group(), joints = new Map<StudioMannequinJointId, Group>();
  for (const joint of spec.joints) {
    const node = new Group(); node.name = joint.id;
    const position = positions?.get(joint.id);
    const parentPosition = joint.parentId ? positions?.get(joint.parentId) : new Vector3();
    if (position && parentPosition) node.position.copy(position).sub(parentPosition);
    else node.position.fromArray(joint.offset);
    const parent = joint.parentId ? joints.get(joint.parentId) : root;
    if (!parent) throw new Error("Canonical model has no parent for " + joint.id);
    parent.add(node); joints.set(joint.id, node);
  }
  root.updateMatrixWorld(true);
  return { root, joints, spec };
}

export function importedRigSkinFixture(options: { rest?: "down" | "a" | "t" | "forward"; shoulders?: boolean; scale?: number; axes?: boolean } = {}) {
  const control = importedRigControlFixture();
  const left = control.joints.get("leftUpperArm"), right = control.joints.get("rightUpperArm");
  if (!left || !right) throw new Error("Missing canonical arms");
  const angle = options.rest === "t" ? Math.PI / 2 : options.rest === "a" ? Math.PI / 4 : 0;
  left.rotation.z = angle; right.rotation.z = -angle;
  if (options.rest === "forward") { left.rotation.x = -Math.PI / 2; right.rotation.x = -Math.PI / 2; }
  control.root.updateMatrixWorld(true);
  const root = new Group(), bones = new Map<StudioMannequinJointId, Bone>();
  const boneList: Bone[] = [];
  for (const [index, joint] of control.spec.joints.entries()) {
    const source = control.joints.get(joint.id);
    if (!source) throw new Error("Missing canonical fixture joint");
    const bone = new Bone(); bone.name = joint.id;
    const parent = joint.parentId ? bones.get(joint.parentId) : root;
    if (!parent) throw new Error("Missing generated fixture parent");
    parent.add(bone);
    const position = source.getWorldPosition(new Vector3()).multiplyScalar(options.scale ?? 2.3);
    bone.position.copy(parent.worldToLocal(position));
    // 서로 다른 bind 축: 제어용 Euler를 그대로 복사하면 통과할 수 없다.
    const axes = options.axes === false ? new Quaternion()
      : new Quaternion().setFromEuler(new Euler((index % 3) * 0.41, -index * 0.19, index * 0.27));
    bone.quaternion.copy(parent.getWorldQuaternion(new Quaternion()).invert().multiply(axes));
    bone.updateWorldMatrix(false, false);
    bones.set(joint.id, bone); boneList.push(bone);
  }
  root.updateMatrixWorld(true);
  const hand = bones.get("leftHand");
  if (!hand) throw new Error("Missing generated skin joint");
  const point = hand.getWorldPosition(new Vector3()), handIndex = boneList.indexOf(hand);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute([
    point.x, point.y, point.z, point.x + 0.03, point.y, point.z, point.x, point.y + 0.03, point.z,
  ], 3));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute([
    handIndex, 0, 0, 0, handIndex, 0, 0, 0, handIndex, 0, 0, 0,
  ], 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const material = new MeshBasicMaterial(), mesh = new SkinnedMesh(geometry, material), skeleton = new Skeleton(boneList);
  root.add(mesh); root.updateMatrixWorld(true); mesh.bind(skeleton);
  const mapping = new Map(bones);
  if (options.shoulders === false) { mapping.delete("leftShoulder"); mapping.delete("rightShoulder"); }
  return {
    root, bones, mapping, mesh,
    dispose() { geometry.dispose(); material.dispose(); skeleton.dispose(); root.clear(); },
  };
}

export function importedRigSkinVertex(mesh: SkinnedMesh, index = 0): Vector3 {
  mesh.updateWorldMatrix(true, false);
  mesh.updateMatrixWorld(true);
  const point = new Vector3().fromBufferAttribute(mesh.geometry.getAttribute("position"), index);
  return mesh.applyBoneTransform(index, point).applyMatrix4(mesh.matrixWorld);
}
