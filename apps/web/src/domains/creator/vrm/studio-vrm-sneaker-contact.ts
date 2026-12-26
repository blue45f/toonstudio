import { rememberStudioVrmAuthoringPositions } from "./studio-vrm-authoring-positions";
import { verifiedStudioVrmShoePart } from "./studio-vrm-boot-contact";
import { studioVrmHeroFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";

import type { BufferAttribute, Object3D, SkinnedMesh } from "three";

const UPPER = "cb12f4eab7cbcdfa20821229cab1f8865fa23029185adeeba131b2c1f7189f5d";
const SOLE = "9a51371fbe61c0a36abca43d85d36ac81bed474f592cba099c0521b5b62c231d";
const LACES = "8e8d7de61f58d98777f70eee350e5e3d3a16242accc821667de16e3e3135e83c";

// 지후의 끈 다섯 줄. 발가락이 꺾이는 곳을 피해 발목 쪽으로 14mm 옮긴 뒤,
// 끈 단면 셋(좌·가운데·우)의 바로 아래 갑피에서 높이와 관절까지의 거리를 쟀다.
// 한 칸은 내릴 높이(0.01mm), 정강이·왼발 발가락·오른발 발가락 가중치(1만분율).
// 발가락은 갑피 각 꼭짓점의 회전 반경을 반영했다. 나머지 무게는 발등이 받는다.
const profile = [
  [[1807, 0, 1233, 1156], [1586, 0, 1511, 1533], [1805, 0, 1982, 1998]],
  [[1990, 0, 538, 492], [1807, 4, 1443, 1463], [1981, 0, 1047, 1040]],
  [[2177, 4, 200, 188], [2083, 39, 738, 749], [2176, 4, 661, 662]],
  [[2438, 47, 63, 57], [2359, 87, 350, 356], [2431, 49, 355, 357]],
  [[2680, 115, 15, 15], [2465, 212, 167, 173], [2685, 118, 143, 143]],
] as const;
const STRAND = 50;

function joints(mesh: SkinnedMesh, side: "Left" | "Right") {
  const index = (name: string) => mesh.skeleton.bones.findIndex(bone => bone.name.endsWith(side + name));
  const leg = index("Leg"), foot = index("Foot"), toes = index("ToeBase");
  return leg < 0 || foot < 0 || toes < 0 ? null : { leg, foot, toes };
}

type Joints = NonNullable<ReturnType<typeof joints>>;
type Piece = "lace" | "upper" | "sole";

function smooth(min: number, max: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

// 갑피와 밑창은 같은 단면에서 같은 만큼 넓힌다. 발바닥 높이는 바꾸지 않는다.
function shell(x: number, y: number, z: number, tread: boolean) {
  const across = Math.abs(x) - 0.063;
  if (tread) {
    // 발 가운데와 똑같이 넓은 직사각형 돌기가 앞코·뒤축 밖으로 튀어나오지 않게 한다.
    const scale = z > 0.121 ? 0.68 : z > 0.049 ? 0.95 : 0.75;
    return [Math.sign(x) * (0.063 + across * scale), z] as const;
  }
  const heel = smooth(-0.04, -0.021, z) * (1 - smooth(0.001, 0.02, z)) * (1 - smooth(0.036, 0.059, y));
  const arch = smooth(0.015, 0.039, z) * (1 - smooth(0.044, 0.066, z)) * (1 - smooth(0.012, 0.021, y));
  const toe = smooth(0.108, 0.14, z) * (1 - smooth(0.152, 0.17, z))
    * (1 - smooth(0.009, 0.025, y)) * smooth(0, 0.02, -across);
  const width = (heel * 0.004 + arch * 0.0045) * Math.max(-1, Math.min(1, across / 0.019));
  return [x + Math.sign(x) * (width - toe * 0.0045), z + toe * 0.0035] as const;
}

// 발끝을 굽히면 밑창보다 발가락이 더 먼저 꺾인다. 발가락 관절 앞뒤에서
// 바닥과 돌기를 함께 굽히되 발등과 이어지는 높이에서는 원래 가중치를 유지한다.
function bendSole(index: BufferAttribute, weight: BufferAttribute, bones: Joints, i: number, y: number, z: number) {
  const amount = smooth(0.053, 0.08, z) * (1 - smooth(0.012, 0.018, y));
  if (!amount) return;
  let previous = 0;
  for (let k = 0; k < 4; k++) {
    if (index.getComponent(i, k) === bones.toes) previous += weight.getComponent(i, k);
  }
  const toes = previous + amount * (smooth(0.091, 0.127, z) - previous);
  index.setXYZW(i, bones.foot, bones.toes, 0, 0);
  weight.setXYZW(i, 1 - toes, toes, 0, 0);
}

function fitted(mesh: SkinnedMesh, piece: Piece, left: Joints, right: Joints) {
  const geometry = mesh.geometry.clone();
  const { position, skinIndex, skinWeight } = geometry.attributes;
  if (!position || !skinIndex || !skinWeight || "isInterleavedBufferAttribute" in position
    || "isInterleavedBufferAttribute" in skinIndex || "isInterleavedBufferAttribute" in skinWeight
    || skinIndex.count !== position.count || skinWeight.count !== position.count
    || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4 || skinIndex.normalized || !(skinWeight.array instanceof Float32Array)) return;
  const rows: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const bones = x > 0 ? left : right;
    if (piece === "lace") {
      // 각 줄의 첫 48개는 단면별 이음선 중복 정점, 끝의 두 점은 각 끝마개 중심이다.
      const row = profile[Math.floor(i / STRAND) % profile.length];
      if (!row) return;
      const local = i % STRAND;
      const section = local < 18 || local === 48 ? row[0] : local < 30 ? row[1] : row[2];
      const [drop, shin, leftToes, rightToes] = section;
      const toes = bones === left ? leftToes : rightToes;
      rows.push(i, x, y, z);
      position.setXYZ(i, x, y - drop / 100_000, z - 0.014);
      skinIndex.setXYZW(i, bones.foot, bones.toes, bones.leg, 0);
      skinWeight.setXYZW(i, (10_000 - shin - toes) / 10_000, toes / 10_000, shin / 10_000, 0);
    } else {
      if (piece === "sole") bendSole(skinIndex, skinWeight, bones, i, y, z);
      // 양쪽 밑창의 장식띠는 이음선 정점 수가 서로 두 개 다르다.
      const tread = piece === "sole" && ((i >= 502 && i < 982) || i >= 1482);
      const [nextX, nextZ] = shell(x, y, z, tread);
      if (nextX === x && nextZ === z) continue;
      rows.push(i, x, y, z);
      position.setXYZ(i, nextX, y, nextZ);
    }
  }
  position.needsUpdate = true;
  if (piece !== "upper") {
    skinIndex.needsUpdate = true;
    skinWeight.needsUpdate = true;
  }
  rememberStudioVrmAuthoringPositions(position, new Float32Array(rows));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** 신발을 교체했거나 일부만 편집했다면 나머지 부품도 그대로 둔다. */
export function prepareStudioVrmSneakerContact(root: Object3D, source: StudioVrmPortraitSource): void {
  if (studioVrmHeroFile(source) !== "academy-male.vrm") return;
  const upper = verifiedStudioVrmShoePart(root, "sneakers_main", UPPER);
  const sole = verifiedStudioVrmShoePart(root, "sneakers_sole", SOLE);
  const lace = verifiedStudioVrmShoePart(root, "sneakers_lace", LACES);
  if (!upper || !sole || !lace || !upper.skeleton) return;
  for (const piece of [lace, sole]) {
    if (piece.skeleton !== upper.skeleton || piece.parent !== upper.parent || !piece.bindMatrix.equals(upper.bindMatrix)
      || !piece.position.equals(upper.position) || !piece.scale.equals(upper.scale) || !piece.quaternion.equals(upper.quaternion)) return;
  }
  const left = joints(upper, "Left"), right = joints(upper, "Right");
  if (!left || !right) return;
  const top = fitted(upper, "upper", left, right);
  const ties = fitted(lace, "lace", left, right);
  const bottom = fitted(sole, "sole", left, right);
  if (!top || !ties || !bottom) return;
  upper.geometry = top;
  lace.geometry = ties;
  sole.geometry = bottom;
  for (const mesh of [upper, sole, lace]) {
    if (mesh.boundingBox) mesh.computeBoundingBox();
    if (mesh.boundingSphere) mesh.computeBoundingSphere();
  }
}
