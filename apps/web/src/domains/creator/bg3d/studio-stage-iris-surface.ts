import { MathUtils, Vector3, type BufferGeometry, type Object3D } from "three";

import { stageFaceMeasurements } from "./studio-stage-face-measurements";
import { singleStageFaceBody, stageFaceBindFrame } from "./studio-stage-face-offsets";

const prepared = new WeakSet<BufferGeometry>();
const fade = (start: number, end: number, value: number) => 1 - MathUtils.smoothstep(value, start, end);

/**
 * 홍채 안쪽이 테두리보다 약 25mm 뒤에 있어서 비스듬히 보면 흰자만 보이는 배역을 보정한다.
 * 원본 UV와 삼각형을 유지하고 두 눈의 안쪽 표면만 테두리 바로 아래의 곡면으로 옮긴다.
 */
export function prepareStageIrisSurface(root: Object3D, verifiedHash: string) {
  const source = stageFaceMeasurements(verifiedHash), eyes = source?.fit.recessedEyes;
  if (!source || !eyes) return;
  const mesh = singleStageFaceBody(root);
  if (!mesh?.skeleton || mesh.skeleton.bones.length !== 65 || prepared.has(mesh.geometry)) return;
  const { position, normal, color, skinIndex, skinWeight } = mesh.geometry.attributes;
  if (position?.itemSize !== 3 || normal?.itemSize !== 3 || color?.itemSize !== 4 || !color.normalized
    || skinIndex?.itemSize !== 4 || skinWeight?.itemSize !== 4
    || [position, normal, color, skinIndex, skinWeight].some(attr => attr.count !== source.vertices)) return;
  const frame = stageFaceBindFrame(mesh);
  if (!frame) return;
  const at = new Vector3(), vertex = new Vector3(), local = new Vector3();
  const lights = [{ score: Infinity, index: -1 }, { score: Infinity, index: -1 }];
  for (let i = 0; i < source.vertices; i += 1) {
    let head = 0;
    for (let j = 0; j < 4; j += 1) {
      if (skinIndex.getComponent(i, j) === frame.headIndex) head += skinWeight.getComponent(i, j);
    }
    if (head < 0.5) continue;
    vertex.fromBufferAttribute(position, i);
    at.copy(vertex).applyMatrix4(frame.fromMesh).multiplyScalar(1000);
    if (at.z < 39 || at.z >= 73) continue;
    const side = at.x < 0 ? 0 : 1;
    const x = at.x - eyes[2 * side], y = at.y - eyes[2 * side + 1];
    if (x * x + y * y > 20 ** 2) continue;
    const radius = Math.hypot(x, y * 0.88);
    const lift = fade(9, 18, radius) * fade(64, 73, at.z);
    if (!lift) continue;
    const front = 80.55 - 0.025 * radius ** 2 + 0.07 * y;
    local.set(0, 0, Math.max(0, front - at.z) * lift).applyMatrix3(frame.toMesh);
    vertex.add(local);
    position.setXYZ(i, vertex.x, vertex.y, vertex.z);
    local.set(x * 0.031, y * 0.022, 1).applyMatrix3(frame.toMesh).normalize();
    vertex.fromBufferAttribute(normal, i).lerp(local, lift).normalize();
    normal.setXYZ(i, vertex.x, vertex.y, vertex.z);

    // 윗눈꺼풀 아래는 어둡게, 홍채 아래쪽은 기존 갈색에 맞춰 따뜻하게 열어 둔다.
    const tint = fade(9.7, 13.5, radius) * fade(64, 71, at.z);
    const amber = fade(-8, 0, y);
    const light = 0.038 + (0.21 * amber + 0.032) * MathUtils.smoothstep(radius, 1, 7) + 0.04 * amber;
    if (tint > 0) {
      color.setXYZ(
        i, MathUtils.lerp(color.getX(i), light, tint),
        MathUtils.lerp(color.getY(i), 0.48 * light, tint), MathUtils.lerp(color.getZ(i), 0.27 * light, tint),
      );
    }
    if (radius < 8) {
      const score = Math.hypot(x + 3.8, y - 4.4);
      if (score < lights[side].score) lights[side] = { score, index: i };
    }
  }
  // 두 해상도의 정점 배치가 다르므로 같은 방향의 작은 반사광 한 점씩만 고른다.
  local.set(0.3, 0.5, 1).applyMatrix3(frame.toMesh).normalize();
  for (const { index } of lights) {
    if (index < 0) continue;
    normal.setXYZ(index, local.x, local.y, local.z);
    color.setXYZ(index, 1, 0.985, 0.99);
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
  color.needsUpdate = true;
  prepared.add(mesh.geometry);
}
