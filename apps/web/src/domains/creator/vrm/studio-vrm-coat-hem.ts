import { createSha256Portable } from "../studio-sha256";
import { studioVrmHeroFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";

import type { Object3D, SkinnedMesh } from "three";

// 원고의 GLTFLoader와 작업실의 combineSkeletons는 같은 옷이라도 관절 번호가 다르다.
// 몸판·장식의 위치, 법선, 삼각형, 관절 번호, 가중치와 실제 본 순서를 함께 검증한다.
const sceneCoat = "35fbc55cd8f6226dea0f7d3d7c535c3e75c87cda2228755608c136318e043f19";
const avatarCoat = "c70c2cb58ece3b98dcd0e2738d93cca23646065fe6001fc463d19212f5dd3a86";
// 트렌치코트는 자락에 장식이 없어 몸판만 확인한다.
const sceneTrench = "e14f898842c50639a027affc317fd09eda19dbbdf6118dadc0de3c76f2ca4c91";
const avatarTrench = "f6d42b22dfbf75dc18a60aeb79bd8e7071cb218f51b7aae293882a87dddc92e5";

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

function piece(root: Object3D, part: string, count: number, hash: ReturnType<typeof createSha256Portable>) {
  const mesh = root.getObjectByName("TS_HeroGar_" + part);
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
  return { mesh, position, skinIndex, skinWeight };
}

type Piece = NonNullable<ReturnType<typeof piece>>;

function fade(start: number, end: number, distance: number) {
  const t = Math.min(1, Math.max(0, (distance - start) / (end - start)));
  return 1 - t * t * (3 - 2 * t);
}

// 두 코트 모두 앞이 트였는데도 앞섶 끝이 반대편 다리에 최대 25% 묶여 있다.
// 안감·겉감·접힌 단을 함께 풀고 원래 같은 쪽 허벅지와 종아리의 비율로 나눈다.
// 골반은 유지하고 허리와 옆선으로 갈수록 원래 가중치에 부드럽게 이어 붙인다.
function fitFront({ mesh, position, skinIndex, skinWeight }: Piece) {
  const side = mesh.skeleton.bones.map(({ name }) => {
    if (name === "mixamorigLeftUpLeg" || name === "mixamorigLeftLeg") return 1;
    if (name === "mixamorigRightUpLeg" || name === "mixamorigRightLeg") return -1;
    return 0;
  });
  const fitted = skinWeight.clone();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i);
    if (!x || Math.abs(x) >= 0.11 || y >= 0.93 || position.getZ(i) <= 0.11) continue;
    const panel = Math.sign(x);
    let own = 0, opposite = 0;
    for (let k = 0; k < 4; k++) {
      const leg = side[skinIndex.getComponent(i, k)];
      if (leg === panel) own += skinWeight.getComponent(i, k);
      if (leg === -panel) opposite += skinWeight.getComponent(i, k);
    }
    if (!own || !opposite) continue;
    const amount = fade(0.05, 0.11, Math.abs(x)) * fade(0.56, 0.93, y);
    for (let k = 0; k < 4; k++) {
      const leg = side[skinIndex.getComponent(i, k)];
      if (!leg) continue;
      const scale = leg === panel ? 1 + amount * opposite / own : 1 - amount;
      fitted.setComponent(i, k, skinWeight.getComponent(i, k) * scale);
    }
  }
  fitted.needsUpdate = true;
  return fitted;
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

function sewTrim(main: Piece, trim: Piece) {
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
  return fixed;
}

export function prepareStudioVrmCoatHem(
  root: Object3D,
  source: StudioVrmPortraitSource,
): void {
  const file = studioVrmHeroFile(source);
  if (file !== "rofan-duke.vrm" && file !== "romance-male.vrm") return;
  const uniform = file === "rofan-duke.vrm";
  const hash = createSha256Portable();
  const main = uniform ? piece(root, "imperial-uniform-coat_main", 3258, hash) : piece(root, "trench-coat_main", 4228, hash);
  if (!main?.mesh.skeleton) return;
  const trim = uniform ? piece(root, "imperial-uniform-coat_trim", 2386, hash) : undefined;
  if (uniform && (!trim || main.mesh.skeleton !== trim.mesh.skeleton || !main.mesh.bindMatrix.equals(trim.mesh.bindMatrix))) return;
  hash.update(new TextEncoder().encode(main.mesh.skeleton.bones.map(b => b.name).join("\0")));
  const digest = hash.finalizeHex();
  if (uniform ? digest !== sceneCoat && digest !== avatarCoat : digest !== sceneTrench && digest !== avatarTrench) return;

  const skinWeight = fitFront(main);
  if (trim) {
    const fixed = sewTrim({ ...main, skinWeight }, trim);
    if (!fixed) return;
    trim.mesh.geometry = fixed;
  }
  // 복제본을 만들기 전 원본에서 가중치 버퍼만 교체한다. 몸판 자체를 다른 부위와 공유할 때만 분리한다.
  const { mesh } = main;
  let shared = false;
  root.traverse(other => {
    if (other !== mesh && "geometry" in other && other.geometry === mesh.geometry) shared = true;
  });
  if (shared) mesh.geometry = mesh.geometry.clone();
  mesh.geometry.setAttribute("skinWeight", skinWeight);
}
