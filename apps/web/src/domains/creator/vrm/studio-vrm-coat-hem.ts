import { createSha256Portable } from "../studio-sha256";

import type { StudioVrmPortraitSource } from "./studio-vrm-portrait-source";
import type { Object3D, SkinnedMesh } from "three";

// 원고의 GLTFLoader와 작업실의 combineSkeletons는 같은 옷이라도 관절 번호가 다르다.
// 몸판·장식의 위치, 법선, 삼각형, 관절 번호, 가중치와 실제 본 순서를 함께 검증한다.
const sceneCoat = "35fbc55cd8f6226dea0f7d3d7c535c3e75c87cda2228755608c136318e043f19";
const avatarCoat = "c70c2cb58ece3b98dcd0e2738d93cca23646065fe6001fc463d19212f5dd3a86";

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

function piece(root: Object3D, part: string, count: number, hash: ReturnType<typeof createSha256Portable>) {
  const mesh = root.getObjectByName("TS_HeroGar_imperial-uniform-coat_" + part);
  if (!skinned(mesh)) return;
  const { attributes: { position, normal, skinIndex, skinWeight, tangent }, index, morphAttributes } = mesh.geometry;
  if (!position || !normal || !index || !skinIndex || !skinWeight || tangent
    || morphAttributes.position?.length || morphAttributes.normal?.length
    || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
    || "isInterleavedBufferAttribute" in skinIndex || "isInterleavedBufferAttribute" in skinWeight
    || position.itemSize !== 3 || normal.itemSize !== 3 || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
    || !(index.array instanceof Uint16Array) || !(skinIndex.array instanceof Uint8Array)
    || !(skinWeight.array instanceof Float32Array) || position.version || skinWeight.version
    || [position, normal, skinIndex, skinWeight].some(a => a.normalized || a.count !== count)) return;
  for (const a of [position.array, normal.array, index.array, skinIndex.array, skinWeight.array]) {
    hash.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  }
  return { mesh, skinIndex, skinWeight };
}

// 허리 아래의 두 앞섶과 밑단을 따라가는 실제 겉감 정점이다. 양쪽 뒤트임은
// 가운데 원단이 없으므로 같은 세 관절을 쓰는 양 끝점의 가중치를 반씩 쓴다.
const left = [880, 906, 920, 934, 948, 962, 976, 990];
const right = [1633, 1647, 1660, 1673, 1686, 1699, 1712, 1725];
const hem = [
  880, 883, 885, 887, 889, 891, 893, 895, 897, 899, 901, 903, [903, 1260],
  1260, 1263, 1265, 1267, 1269, 1271, 1273, 1275, 1277, 1279, 1281, [1281, 1612],
  1612, 1615, 1617, 1619, 1621, 1623, 1625, 1627, 1629, 1631, 1633,
] as const;

export function prepareStudioVrmCoatHem(
  root: Object3D,
  source: StudioVrmPortraitSource,
): void {
  const duke = "contentHash" in source
    ? source.contentHash === "sha256:23d60b6daeed3db5e980592295f3a7de024fc36868e2e5989e1e7e4cf5249f07"
    : source.bundledUrl === "/vrm/toonstudio-hero-v1/rofan-duke.vrm";
  if (!duke) return;
  const hash = createSha256Portable();
  const main = piece(root, "main", 3258, hash);
  const trim = piece(root, "trim", 2386, hash);
  if (!main || !trim || !main.mesh.skeleton || main.mesh.skeleton !== trim.mesh.skeleton
    || !main.mesh.bindMatrix.equals(trim.mesh.bindMatrix)) return;
  hash.update(new TextEncoder().encode(main.mesh.skeleton.bones.map(b => b.name).join("\0")));
  const digest = hash.finalizeHex();
  if (digest !== sceneCoat && digest !== avatarCoat) return;

  const fixed = trim.mesh.geometry.clone();
  const { skinIndex, skinWeight } = fixed.attributes;
  if (!skinIndex || !skinWeight || "isInterleavedBufferAttribute" in skinIndex
    || "isInterleavedBufferAttribute" in skinWeight) return;
  const sew = (vertex: number, row: readonly (number | readonly [number, number])[], closedEnd = false) => {
    row.forEach((anchor, j) => {
      const a = typeof anchor === "number" ? anchor : anchor[0];
      const b = typeof anchor === "number" ? anchor : anchor[1];
      // 장식 끈은 단면마다 정점이 12개이고, 절단면은 법선이 다른 중복 정점이 6개 더 있다.
      const count = j === 0 || (closedEnd && j === row.length - 1) ? 18 : 12;
      for (let i = 0; i < count; i++, vertex++) {
        skinIndex.copyAt(vertex, main.skinIndex, a);
        skinWeight.copyAt(vertex, main.skinWeight, a);
        if (a !== b) {
          for (let k = 0; k < 4; k++) {
            const mean = (main.skinWeight.getComponent(a, k) + main.skinWeight.getComponent(b, k)) / 2;
            skinWeight.setComponent(vertex, k, mean);
          }
        }
      }
    });
  };
  sew(0, left);
  sew(212, right);
  sew(424, hem, true);
  // 절단면 중앙은 끈의 나머지 정점들 뒤에 따로 저장된다.
  for (const [i, anchor] of [[206, 880], [418, 1633], [868, 880], [869, 1633]] as const) {
    skinIndex.copyAt(i, main.skinIndex, anchor);
    skinWeight.copyAt(i, main.skinWeight, anchor);
  }
  skinIndex.needsUpdate = true;
  skinWeight.needsUpdate = true;
  trim.mesh.geometry = fixed;
}
