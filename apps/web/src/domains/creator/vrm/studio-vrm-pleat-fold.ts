import { Color, Group, Quaternion, type Object3D, type SkinnedMesh } from "three";

import { createSha256Portable } from "../studio-sha256";
import { studioVrmPortraitFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";

import type { VRM } from "@pixiv/three-vrm";

// 본 병합 전에 읽는 장면과 병합을 마친 캐릭터 작업실에서 인덱스와 본 순서가 다르다.
const signatures = new Map([
  ["Sendagaya_Shino.vrm", [
    "f9f7aadf664553a4d13409986332abd79484e6d4f889c8307633bb772b6cb304",
    "7ba81bae342e4a87a962d445a9d7b6b16067b7f593b90868e29260c4dbfb6f82",
  ]],
  ["Sendagaya_Shibu.vrm", [
    "0d6406444eb6cec26d55766398ec4f250563a3c686b92984dbbdb4a89cadc7f3",
    "32eedd0d9fca926c4c693c9191759fb49ae6cd9bf716337df9a25a44193af9a9",
  ]],
]);

function smooth(from: number, to: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

// 원본의 앞주름 뿌리는 허벅지의 자식이다. 허벅지 피벗을 그대로 쓰면 앉을 때
// 앞판이 아랫배로 말려든다. 들린 다리의 접힘 중심만 허리 앞쪽으로 옮긴다.
// R(p + R⁻¹d − d) = d + R(p − d). 스프링 관절의 자체 회전은 그대로 둔다.
class PleatFold extends Group {
  private readonly inverse = new Quaternion();

  override updateMatrix() {
    const r = this.parent?.quaternion;
    if (r) {
      const flex = Math.atan2(2 * (r.w * r.x + r.y * r.z), 1 - 2 * (r.x * r.x + r.z * r.z));
      const weight = smooth(0.12, 0.88, flex);
      const high = smooth(1.35, 2.3, flex);
      // 깊이 접으면 무릎이 허리보다 높아진다. 옆선이 과하게 늘어나지 않도록 이동량을 제한한다.
      const y = 0.06 * (1 + high) * weight;
      const z = -0.049 * weight;
      this.position.set(0, y, z).applyQuaternion(this.inverse.copy(r).invert());
      this.position.y -= y;
      this.position.z -= z;
    }
    super.updateMatrix();
  }
}

/** 위치만 보정하는 그룹이 있어도 리그는 원래 관절을 부모로 사용한다. */
export function studioVrmPleatBoneParent(bone: Object3D): Object3D | null {
  return bone.parent instanceof PleatFold ? bone.parent.parent : bone.parent;
}

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

/** 원본 주름치마의 앞판과 옆선만 조정한다. 원고와 작업실의 스킨, 재질과 모프는 서로 독립이다. */
export function prepareStudioVrmPleatFold(
  root: Object3D, source: StudioVrmPortraitSource, springs?: VRM["springBoneManager"],
): void {
  const accepted = signatures.get(studioVrmPortraitFile(source) ?? "");
  if (!accepted) return;
  const mesh = root.getObjectByName("Bodybaked_6");
  if (!skinned(mesh) || !mesh.skeleton) return;
  const { index, attributes: { position, normal, skinIndex, skinWeight } } = mesh.geometry;
  if (!index || index.count !== 2100 || index.itemSize !== 1 || !(index.array instanceof Uint32Array)
    || !position || !normal || !skinIndex || !skinWeight
    || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
    || "isInterleavedBufferAttribute" in skinIndex || "isInterleavedBufferAttribute" in skinWeight
    || position.itemSize !== 3 || normal.itemSize !== 3 || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
    || !(skinIndex.array instanceof Uint16Array) || !(skinWeight.array instanceof Float32Array)
    || [position, normal, skinIndex, skinWeight].some(a => a.normalized || a.count !== 7796) || skinWeight.version) return;
  let shared = false;
  root.traverse(other => {
    if (other !== mesh && "geometry" in other && other.geometry === mesh.geometry) shared = true;
  });
  if (shared) return;
  const { bones } = mesh.skeleton;
  const names = bones.map(({ name }) => name);
  const hash = createSha256Portable();
  for (const data of [position.array, normal.array, index.array, skinIndex.array, skinWeight.array]) {
    hash.update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  }
  hash.update(new TextEncoder().encode(names.join("\0")));
  if (!accepted.includes(hash.finalizeHex())) return;

  const hips = names.indexOf("J_Bip_C_Hips");
  const left = names.indexOf("J_Sec_L_SkirtFront");
  const right = names.indexOf("J_Sec_R_SkirtFront");
  const outerLeft = names.indexOf("J_Sec_L_SkirtSide");
  const outerRight = names.indexOf("J_Sec_R_SkirtSide");
  const l = bones[left], r = bones[right];
  if (hips < 0 || outerLeft < 0 || outerRight < 0 || !l || !r
    || l.parent?.name !== "J_Bip_L_UpperLeg" || r.parent?.name !== "J_Bip_R_UpperLeg") return;

  // 두 체형의 고관절 높이는 약 25mm 차이가 난다. 서 있는 원본의 골반을 기준으로 재단한다.
  const waist = mesh.skeleton.boneInverses[hips]?.clone().invert().elements[13];
  if (!Number.isFinite(waist) || waist < 0.89 || waist > 0.95) return;

  // 몸의 모든 부위가 같은 원본 속성을 쓴다. 치마 삼각형이 가리키는 정점만 별도 스킨에 기록한다.
  const slots = skinIndex.clone();
  const weights = skinWeight.clone();
  const onLeg = names.map(name => /^J_Sec_[LR]_Skirt/.test(name) || /^J_Bip_[LR]_UpperLeg$/.test(name));
  for (const i of new Set(index.array)) {
    const x = position.getX(i), y = position.getY(i) - waist, z = position.getZ(i);
    if (y >= 0.055 || z >= 0.045) continue;
    const front = 1 - smooth(-0.04, 0.045, z);
    const toRight = smooth(-0.057, 0.057, x);
    let original = 0;
    for (let k = 0; k < 4; k++) {
      if (onLeg[skinIndex.getComponent(i, k)]) original += skinWeight.getComponent(i, k);
    }
    original = Math.min(1, original);
    const tip = 0.78 + 0.22 * smooth(-0.187, -0.085, y);
    const follow = front * Math.min(tip, Math.max(original, 1 - smooth(-0.085, 0.055, y)));
    const side = (1 - front) * original;
    slots.setXYZW(i, hips, left, right, x < 0 ? outerLeft : outerRight);
    weights.setXYZW(i, Math.max(0, 1 - follow - side), follow * (1 - toRight), follow * toRight, side);
  }
  slots.needsUpdate = true;
  weights.needsUpdate = true;
  mesh.geometry.setAttribute("skinIndex", slots);
  mesh.geometry.setAttribute("skinWeight", weights);
  for (const front of [l, r]) {
    const fold = new PleatFold();
    front.parent?.add(fold);
    fold.add(front);
  }
  // 원래 사용하는 밝은 반사 지도가 앉은 자세의 어두운 천을 흰색 띠처럼 보이게 한다.
  // 몸·구두와 반사 지도를 공유하므로 주름 전용 재질의 계수만 낮춘다.
  for (const material of new Set([mesh.material].flat())) {
    if ("matcapFactor" in material && material.matcapFactor instanceof Color) material.matcapFactor.multiplyScalar(0.025);
  }
  // VRM 로더가 저장해 둔 상위 객체의 갱신 순서에 새 접힘 중심도 포함한다.
  if (springs) {
    for (const joint of [...springs.joints]) {
      if (joint.bone !== l && joint.bone !== r) continue;
      // 같은 관절을 다시 추가하면 Set의 순번을 유지하면서 위계 순서를 갱신한다.
      springs.addJoint(joint);
    }
  }
}
