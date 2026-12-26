import { createSha256Portable } from "../studio-sha256";
import { rememberStudioVrmAuthoringPositions } from "./studio-vrm-authoring-positions";
import { studioVrmHeroFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";

import type { Object3D, SkinnedMesh } from "three";

const UPPER = "d4fd816fa3463307746ab01502d05155b4e4b269241bf073d17b16c172efd88b";
const SOLE = "21d088e9d90d7e736c5c8d2e5a07116b32c95cf366244f6081c218f492d9fed0";

export function verifiedStudioVrmShoePart(root: Object3D, piece: string, digest: string) {
  const mesh = root.getObjectByName("TS_HeroGar_" + piece);
  if (!isSkinned(mesh)) return;
  const { attributes: { position, normal, tangent }, index, morphAttributes } = mesh.geometry;
  if (!position || !normal || !index || tangent || Object.values(morphAttributes).some(list => list?.length)
    || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
    || position.version || position.itemSize !== 3 || normal.itemSize !== 3 || index.itemSize !== 1
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
    || !(index.array instanceof Uint16Array)) return;
  const hash = createSha256Portable();
  for (const data of [position.array, normal.array, index.array]) {
    hash.update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  }
  return hash.finalizeHex() === digest ? mesh : undefined;
}

function isSkinned(mesh?: Object3D): mesh is SkinnedMesh {
  return !!mesh && "isSkinnedMesh" in mesh && mesh.isSkinnedMesh === true;
}

function smooth(min: number, max: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

// 좌우 발 중심은 ±72mm다. 뒤꿈치와 아치의 양옆, 엄지발가락 쪽에만 여유를 준다.
// 갑피와 밑창에 같은 변위를 써서 경계가 벌어지지 않게 하고 바닥 높이와 끈은 유지한다.
function fitted(mesh: SkinnedMesh) {
  const corrected = mesh.geometry.clone();
  const p = corrected.attributes.position;
  if (!p || "isInterleavedBufferAttribute" in p) return;
  const rows: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y >= 0.075) continue;
    const across = Math.abs(x) - 0.072;
    const heel = smooth(-0.046, -0.023, z) * (1 - smooth(0.002, 0.025, z)) * (1 - smooth(0.04, 0.075, y));
    const arch = smooth(0.024, 0.049, z) * (1 - smooth(0.055, 0.08, z)) * (1 - smooth(0.014, 0.033, y));
    const toe = smooth(0.13, 0.175, z) * (1 - smooth(0.182, 0.207, z))
      * (1 - smooth(0.018, 0.039, y)) * smooth(0.002, 0.024, -across);
    const width = heel * 0.006 + arch * (0.006 - 0.003 * smooth(-0.018, 0.018, across));
    const dx = width * Math.max(-1, Math.min(1, across / 0.024)) - toe * 0.006;
    if (!dx && !toe) continue;
    rows.push(i, x, y, z);
    p.setXYZ(i, x + Math.sign(x) * dx, y, z + toe * 0.0045);
  }
  p.needsUpdate = true;
  rememberStudioVrmAuthoringPositions(p, new Float32Array(rows));
  corrected.computeBoundingBox();
  corrected.computeBoundingSphere();
  return corrected;
}

/** 카시안의 배포본 부츠 한 켤레만 보정한다. 신발을 벗기거나 갈아 신겨도 발 모양은 바뀌지 않는다. */
export function prepareStudioVrmBootContact(root: Object3D, source: StudioVrmPortraitSource): void {
  if (studioVrmHeroFile(source) !== "rofan-duke.vrm") return;
  const upper = verifiedStudioVrmShoePart(root, "combat-boots_main", UPPER);
  const sole = verifiedStudioVrmShoePart(root, "combat-boots_sole", SOLE);
  if (!upper || !sole) return;
  const top = fitted(upper), bottom = fitted(sole);
  if (!top || !bottom) return;
  upper.geometry = top;
  sole.geometry = bottom;
  for (const mesh of [upper, sole]) {
    if (mesh.boundingBox) mesh.computeBoundingBox();
    if (mesh.boundingSphere) mesh.computeBoundingSphere();
  }
}
