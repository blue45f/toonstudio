import { Box3, SkinnedMesh, Vector3, type Mesh, type Object3D } from "three";

const MAX_HAND_BOUND_VERTICES = 1_000_000;

function belongsTo(object: Object3D | null, ancestor: Object3D): boolean {
  for (let current = object; current; current = current.parent) if (current === ancestor) return true;
  return false;
}
function visible(object: Object3D): boolean {
  for (let current: Object3D | null = object; current; current = current.parent) if (!current.visible) return false;
  return true;
}

/** 실제 손 메시 또는 손 Bone의 스키닝 가중치로 경계를 읽는다. 원본 geometry를 쓰거나 바꾸지 않는다. */
export function readStudioMannequinHandBounds(meshes: readonly Mesh[], hand: Object3D | undefined): Box3 | null {
  if (!hand) return null;
  const bounds = new Box3();
  let scanned = 0;
  for (const mesh of meshes) {
    if (!visible(mesh)) continue;
    const positions = mesh.geometry.getAttribute("position");
    if (!positions) continue;
    const rigid = !(mesh instanceof SkinnedMesh) && belongsTo(mesh, hand);
    if (!rigid && !(mesh instanceof SkinnedMesh)) continue;
    scanned += positions.count;
    if (scanned > MAX_HAND_BOUND_VERTICES) throw new RangeError("Hand reference geometry exceeds the capture budget");
    mesh.updateWorldMatrix(true, false);
    mesh.updateMatrixWorld(true);
    const indices = mesh instanceof SkinnedMesh ? mesh.geometry.getAttribute("skinIndex") : undefined;
    const weights = mesh instanceof SkinnedMesh ? mesh.geometry.getAttribute("skinWeight") : undefined;
    if (!rigid && (!indices || !weights || indices.count !== positions.count || weights.count !== positions.count)) {
      throw new Error("Hand reference skin attributes are incomplete");
    }
    for (let index = 0; index < positions.count; index += 1) {
      let influence = rigid ? 1 : 0;
      if (!rigid && mesh instanceof SkinnedMesh && indices && weights) {
        const skinIndices = [indices.getX(index), indices.getY(index), indices.getZ(index), indices.getW(index)];
        const skinWeights = [weights.getX(index), weights.getY(index), weights.getZ(index), weights.getW(index)];
        let totalWeight = 0;
        for (let slot = 0; slot < 4; slot += 1) {
          const weight = skinWeights[slot], boneIndex = skinIndices[slot];
          if (weight === undefined || boneIndex === undefined || !Number.isFinite(weight) || weight < 0 || weight > 1) {
            throw new Error("Invalid hand skin weight");
          }
          totalWeight += weight;
          if (weight === 0) continue;
          const bone = Number.isInteger(boneIndex) ? mesh.skeleton.bones[boneIndex] : undefined;
          if (!bone) throw new Error("Invalid hand skin index");
          if (belongsTo(bone, hand)) influence += weight;
        }
        if (Math.abs(totalWeight - 1) > 0.0001) throw new Error("Invalid total hand skin weight");
      }
      if (influence < 0.5) continue;
      const point = mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld);
      if (![point.x, point.y, point.z].every(Number.isFinite)) throw new Error("Invalid hand vertex");
      bounds.expandByPoint(point);
    }
  }
  return bounds.isEmpty() ? null : bounds;
}
