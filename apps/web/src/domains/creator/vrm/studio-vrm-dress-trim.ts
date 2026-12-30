import { createSha256Portable } from "../studio-sha256";
import { studioVrmHeroFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";

import type { Object3D, SkinnedMesh } from "three";

// 일반 GLB와 combineSkeletons를 거친 VRM은 본 순서가 다르다. 실제로 쓰는 본을 이름으로
// 대조하고 가중치가 0인 칸만 비워 두면 같은 원단과 레이스를 한 지문으로 확인할 수 있다.
const joints = [
  "Hips", "LeftUpLeg", "LeftLeg", "RightUpLeg", "RightLeg", "Spine", "Spine1", "LeftShoulder", "RightShoulder",
].map(name => "mixamorig" + name);
const dress = "00c240161d50fe3a6405801a23298924f29c3e9e7ca7777bd1f9ebb8bd0134a9";

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

/** 원단과 장식의 지문을 순서대로 누적한다. 두 조각을 모두 읽은 호출자가 배포본 지문과 대조한다. */
export function readStudioVrmSkirtPiece(
  root: Object3D,
  part: `${"rofan-layered-skirt" | "pleated-skirt"}_${"main" | "trim"}`,
  count: number,
  hash: ReturnType<typeof createSha256Portable>,
) {
  const mesh = root.getObjectByName("TS_HeroGar_" + part);
  if (!skinned(mesh) || !mesh.skeleton) return;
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
  const codes = mesh.skeleton.bones.map(bone => joints.indexOf(bone.name) + 1);
  const influences = new Uint8Array(skinIndex.array.length);
  for (let i = 0; i < influences.length; i++) {
    if (skinWeight.array[i] === 0) continue;
    const code = codes[skinIndex.array[i]];
    if (!code) return;
    influences[i] = code;
  }
  for (const a of [position.array, normal.array, index.array, influences, skinWeight.array]) {
    hash.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  }
  return { mesh, position, skinIndex, skinWeight };
}

/** 두 겹 치마의 안감·마감·레이스가 다리를 굽혀도 같은 지점의 겉감을 따라가게 한다. */
export function prepareStudioVrmDressTrim(root: Object3D, source: StudioVrmPortraitSource): void {
  if (studioVrmHeroFile(source) !== "rofan-empress.vrm") return;
  const hash = createSha256Portable();
  const main = readStudioVrmSkirtPiece(root, "rofan-layered-skirt_main", 3196, hash);
  const trim = readStudioVrmSkirtPiece(root, "rofan-layered-skirt_trim", 2348, hash);
  if (!main || !trim || !main.mesh.bindMatrix.equals(trim.mesh.bindMatrix)
    || main.mesh.skeleton.bones.some((bone, i) => trim.mesh.skeleton.bones[i] !== bone)
    || hash.finalizeHex() !== dress) return;

  const prepare = (mesh: SkinnedMesh) => {
    const geometry = mesh.geometry.clone();
    const { skinIndex, skinWeight } = geometry.attributes;
    if (!skinIndex || !skinWeight || "isInterleavedBufferAttribute" in skinIndex
      || "isInterleavedBufferAttribute" in skinWeight) return;
    const sew = (target: number, anchor: number) => {
      skinIndex.copyAt(target, main.skinIndex, anchor);
      skinWeight.copyAt(target, main.skinWeight, anchor);
    };
    return { geometry, sew };
  };
  const cloth = prepare(main.mesh), lace = prepare(trim.mesh);
  if (!cloth || !lace) return;
  // 각 겉감 뒤에 3.2mm 간격의 안감과 가장자리를 잇는 마감이 같은 순서로 들어 있다.
  let vertex = 0;
  for (const [outer, length, sections] of [[0, 884, 48], [1960, 530, 44]]) {
    for (let i = 0; i < length; i++) cloth.sew(outer + length + i, outer + i);
    for (let i = 0; i < 2 * sections; i++) cloth.sew(outer + 2 * length + i, outer + i);
    for (let j = 0; j < sections; j++) {
      // 레이스 단면은 16정점이다. 중간 레이스의 앞·뒤 이음매에는 법선용 중복 정점이 있다.
      const count = outer === 0 ? 16 : j === 0 ? 24 : j === 22 ? 20 : 16;
      for (let i = 0; i < count; i++) lace.sew(vertex++, outer + 2 * j);
    }
  }
  for (const { geometry } of [cloth, lace]) {
    geometry.attributes.skinIndex.needsUpdate = true;
    geometry.attributes.skinWeight.needsUpdate = true;
  }
  main.mesh.geometry = cloth.geometry;
  trim.mesh.geometry = lace.geometry;
}
