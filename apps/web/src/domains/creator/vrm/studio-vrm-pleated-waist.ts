import { createSha256Portable } from "../studio-sha256";
import { readStudioVrmSkirtPiece } from "./studio-vrm-dress-trim";
import { studioVrmHeroFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";

import type { Object3D } from "three";

const romance = "74949e3d98f8638b574ca6a4bf75500f0dd2f576b9e59b806aea37c5061358d7";
const academy = "631bc931469b3a6946456c790e6f41aca4f4288ef99ae08cac68ee836bf6218d";

/** 허리띠는 척추를 따르는데 주름치마는 윗단까지 골반에만 묶여 있어 허리선을 올리면 2cm 넘게 벌어진다. */
export function prepareStudioVrmPleatedWaist(root: Object3D, source: StudioVrmPortraitSource): void {
  const file = studioVrmHeroFile(source);
  if (file !== "romance-female.vrm" && file !== "academy-female-blazer.vrm" && file !== "academy-female.vrm") return;
  const isRomance = file === "romance-female.vrm";
  const hash = createSha256Portable();
  const main = readStudioVrmSkirtPiece(root, "pleated-skirt_main", isRomance ? 2590 : 2649, hash);
  if (!main) return;
  const trim = readStudioVrmSkirtPiece(root, "pleated-skirt_trim", 2624, hash);
  if (!trim || !main.mesh.bindMatrix.equals(trim.mesh.bindMatrix)
    || main.mesh.skeleton.bones.some((bone, i) => trim.mesh.skeleton.bones[i] !== bone)
    || hash.finalizeHex() !== (isRomance ? romance : academy)) return;

  const geometry = main.mesh.geometry.clone();
  const { skinIndex, skinWeight } = geometry.attributes;
  // 허리띠 겉면 첫 72점이 아래 모서리다. 원단의 겉·안·마감은 이 선보다 6~7mm 높고
  // 다음 단은 35~39mm 낮다. 두 단 모두 원래 100% 골반이며 그 아래 허벅지 가중치는 유지한다.
  const waist = trim.position.getY(0);
  for (let i = 0; i < main.position.count; i++) {
    const y = main.position.getY(i);
    if (y < waist - 0.05) continue;
    const x = main.position.getX(i), z = main.position.getZ(i);
    let nearest = 0, distance = Infinity;
    for (let j = 0; j < 72; j++) {
      const dx = x - trim.position.getX(j), dz = z - trim.position.getZ(j);
      const d = dx * dx + dz * dz;
      if (d < distance) { distance = d; nearest = j; }
    }
    // 가장 가까운 허리띠의 두 척추 본을 그대로 따라가고, 다음 단에서 골반으로 절반씩 이어 준다.
    const follow = y >= waist ? 1 : 0.5;
    skinIndex.setXYZW(i, trim.skinIndex.getX(nearest), trim.skinIndex.getY(nearest), main.skinIndex.getX(i), 0);
    skinWeight.setXYZW(i, follow * trim.skinWeight.getX(nearest), follow * trim.skinWeight.getY(nearest), 1 - follow, 0);
  }
  skinIndex.needsUpdate = true;
  skinWeight.needsUpdate = true;
  main.mesh.geometry = geometry;
}
