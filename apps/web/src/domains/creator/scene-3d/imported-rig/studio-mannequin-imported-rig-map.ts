import { Bone, Matrix4, Mesh, Object3D, Quaternion, SkinnedMesh, Vector3 } from "three";

import { STUDIO_MANNEQUIN_JOINT_IDS, type StudioMannequinJointId } from "../studio-mannequin-model";

export const STUDIO_IMPORTED_RIG_REQUIRED_JOINTS = STUDIO_MANNEQUIN_JOINT_IDS.filter(
  (id) => id !== "leftShoulder" && id !== "rightShoulder",
);
export const STUDIO_IMPORTED_RIG_PARENT: Readonly<Record<StudioMannequinJointId, StudioMannequinJointId | null>> = {
  pelvis: null, spine: "pelvis", chest: "spine", neck: "chest", head: "neck",
  leftShoulder: "chest", leftUpperArm: "leftShoulder", leftLowerArm: "leftUpperArm", leftHand: "leftLowerArm",
  rightShoulder: "chest", rightUpperArm: "rightShoulder", rightLowerArm: "rightUpperArm", rightHand: "rightLowerArm",
  leftUpperLeg: "pelvis", leftLowerLeg: "leftUpperLeg", leftFoot: "leftLowerLeg",
  rightUpperLeg: "pelvis", rightLowerLeg: "rightUpperLeg", rightFoot: "rightLowerLeg",
};

export type StudioImportedRigFailure = "invalid-tree" | "missing-skin" | "missing-joint" | "duplicate-joint"
  | "unbound-joint" | "invalid-hierarchy" | "unsupported-transform" | "degenerate-rest" | "unsupported-joint" | "non-neutral-control";

export class StudioImportedRigError extends Error {
  constructor(readonly code: StudioImportedRigFailure, readonly joint?: StudioMannequinJointId) {
    super(joint ? code + ": " + joint : code);
    this.name = "StudioImportedRigError";
  }
}

export interface StudioMannequinImportedRig {
  readonly root: Object3D;
  readonly bones: ReadonlyMap<StudioMannequinJointId, Bone>;
  readonly meshes: readonly SkinnedMesh[];
  readonly nodes: readonly Object3D[];
  readonly bonePaths: ReadonlyMap<Bone, string>;
}

function descendant(node: Object3D, ancestor: Object3D): boolean {
  let parent: Object3D | null = node.parent;
  while (parent) {
    if (parent === ancestor) return true;
    parent = parent.parent;
  }
  return false;
}
function semanticDescendant(id: StudioMannequinJointId, ancestor: StudioMannequinJointId): boolean {
  let parent = STUDIO_IMPORTED_RIG_PARENT[id];
  while (parent) {
    if (parent === ancestor) return true;
    parent = STUDIO_IMPORTED_RIG_PARENT[parent];
  }
  return false;
}

/** quaternion 보정은 유한한 양의 균일 변환만 허용하며 전단 변형은 거절한다. */
export function assertStudioImportedRigTransform(matrix: Matrix4): void {
  if (!matrix.elements.every(Number.isFinite)) throw new StudioImportedRigError("unsupported-transform");
  const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
  matrix.decompose(position, rotation, scale);
  const tolerance = Math.max(1, Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z)) * 1e-6;
  if (Math.min(scale.x, scale.y, scale.z) <= 1e-9 || Math.abs(scale.x - scale.y) > tolerance
    || Math.abs(scale.x - scale.z) > tolerance) throw new StudioImportedRigError("unsupported-transform");
  const recomposed = new Matrix4().compose(position, rotation, scale).elements;
  if (matrix.elements.some((value, index) => {
    const actual = recomposed[index];
    return actual === undefined || Math.abs(value - actual) > Math.max(1, Math.abs(value)) * 1e-6;
  })) {
    throw new StudioImportedRigError("unsupported-transform");
  }
}

/** 정본 사용자 파일 변환·admission을 통과한 자산에만 적용한다. */
export function admitStudioMannequinImportedRig(
  root: Object3D, mapping: ReadonlyMap<StudioMannequinJointId, Bone>,
): StudioMannequinImportedRig {
  if (root instanceof Bone) throw new StudioImportedRigError("invalid-tree");
  const nodes: Object3D[] = [], visited = new Set<Object3D>(), paths = new Map<Object3D, string>();
  const pending: { node: Object3D; path: string; parent: Object3D | null }[] = [{ node: root, path: "", parent: root.parent }];
  while (pending.length) {
    const item = pending.pop();
    if (!item) break;
    if (visited.has(item.node) || item.node.parent !== item.parent) throw new StudioImportedRigError("invalid-tree");
    visited.add(item.node); nodes.push(item.node); paths.set(item.node, item.path);
    for (let index = item.node.children.length - 1; index >= 0; index -= 1) {
      const child = item.node.children[index];
      if (child) pending.push({ node: child, path: item.path ? item.path + "/" + index : String(index), parent: item.node });
    }
  }
  const meshes = nodes.filter((node): node is SkinnedMesh => node instanceof SkinnedMesh);
  if (!meshes.length || meshes.some((mesh) => !mesh.skeleton || !mesh.skeleton.bones.length)) throw new StudioImportedRigError("missing-skin");
  const bound = new Set(meshes.flatMap((mesh) => mesh.skeleton.bones));
  const used = new Set<Bone>();
  for (const id of STUDIO_IMPORTED_RIG_REQUIRED_JOINTS) {
    if (!mapping.has(id)) throw new StudioImportedRigError("missing-joint", id);
  }
  for (const [id, bone] of mapping) {
    if (!STUDIO_MANNEQUIN_JOINT_IDS.includes(id)) throw new StudioImportedRigError("invalid-hierarchy");
    if (!(bone instanceof Bone) || !visited.has(bone) || !bound.has(bone)) throw new StudioImportedRigError("unbound-joint", id);
    if (used.has(bone)) throw new StudioImportedRigError("duplicate-joint", id);
    used.add(bone);
    for (const [otherId, otherBone] of mapping) {
      if (id !== otherId && descendant(bone, otherBone) !== semanticDescendant(id, otherId)) {
        throw new StudioImportedRigError("invalid-hierarchy", id);
      }
    }
  }
  const pelvis = mapping.get("pelvis");
  if (!pelvis) throw new StudioImportedRigError("missing-joint", "pelvis");
  for (const bone of bound) {
    if (!visited.has(bone) || (bone !== pelvis && !descendant(bone, pelvis) && !descendant(pelvis, bone))) {
      throw new StudioImportedRigError("invalid-hierarchy");
    }
  }
  // 스킨이 없는 부속 메시도 실제 뼈를 따라야 하며 장면 원점에 고정된 장식은 거절한다.
  for (const node of nodes) {
    if (node instanceof Mesh && !(node instanceof SkinnedMesh)
      && ![...bound].some((bone) => descendant(node, bone))) throw new StudioImportedRigError("unbound-joint");
  }
  root.updateWorldMatrix(true, false);
  assertStudioImportedRigTransform(root.matrixWorld);
  for (const node of nodes) {
    node.updateWorldMatrix(false, false);
    assertStudioImportedRigTransform(node.matrix);
  }
  const inverse = root.matrixWorld.clone().invert();
  for (const [id, bone] of mapping) {
    let parent = STUDIO_IMPORTED_RIG_PARENT[id];
    while (parent && !mapping.has(parent)) parent = STUDIO_IMPORTED_RIG_PARENT[parent];
    const parentBone = parent ? mapping.get(parent) : null;
    if (!parentBone) continue;
    const distance = bone.getWorldPosition(new Vector3()).applyMatrix4(inverse)
      .distanceTo(parentBone.getWorldPosition(new Vector3()).applyMatrix4(inverse));
    if (!Number.isFinite(distance) || distance <= 1e-7) throw new StudioImportedRigError("degenerate-rest", id);
  }
  const bonePaths = new Map<Bone, string>();
  for (const bone of bound) {
    const path = paths.get(bone);
    if (path === undefined) throw new StudioImportedRigError("unbound-joint");
    bonePaths.set(bone, path);
  }
  return { root, bones: new Map(mapping), meshes, nodes, bonePaths };
}

/** 저장 매핑은 검증된 장면의 자식 index 경로를 쓰며 UUID나 모호한 이름에 의존하지 않는다. */
export function resolveStudioImportedRigBone(root: Object3D, path: string): Bone | null {
  if (!/^(?:0|[1-9]\d*)(?:\/(?:0|[1-9]\d*))*$/u.test(path)) return null;
  let node: Object3D = root;
  for (const segment of path.split("/")) {
    const index = Number(segment);
    if (!Number.isSafeInteger(index)) return null;
    const child = node.children[index];
    if (!child) return null;
    node = child;
  }
  return node instanceof Bone ? node : null;
}
