import { createSha256Portable } from "../studio-sha256";
import { rememberStudioVrmAuthoringPositions, studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";

import type { BufferAttribute, Object3D, SkinnedMesh } from "three";

const sourceHash = "sha256:da0fda1a3eda886e85cb1e3ef9c4911f36b1e15cbe3242bbd8e6425ea0cb83b7";
const surfaceHash = "f1aead1506448faec46eeed4890f799870ce844ed2c8b951ab8ef296c7d15cd9";

function smoothstep(value: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function fitHairWeights(mesh: SkinnedMesh, position: BufferAttribute) {
  const { skinWeight: weights, skinIndex: joints } = mesh.geometry.attributes;
  if (!weights || !joints || "isInterleavedBufferAttribute" in weights || "isInterleavedBufferAttribute" in joints
    || weights.count !== 1573 || joints.count !== weights.count || weights.itemSize !== 4 || joints.itemSize !== 4
    || weights.normalized || joints.normalized || !(weights.array instanceof Float32Array)) return;
  const hash = createSha256Portable();
  hash.update(new Uint8Array(weights.array.buffer, weights.array.byteOffset, weights.array.byteLength));
  if (hash.finalizeHex() !== "07aa1c646290b3ec39fc5e6855ad223453767553caeb9288a1855a4f07840660") return;

  // 같은 머리 본도 뼈대 통합 전후의 인덱스가 다르다. 각 가닥의 흔들림을 남기고
  // 과도한 머리카락 끝 관절의 영향만 두상에 나눠 정착한 앞머리가 눈썹 안으로 들지 않게 한다.
  const bones = mesh.skeleton?.bones;
  if (!bones) return;
  const fitted = weights.clone();
  for (let i = 0; i < weights.count; i++) {
    if (weights.getY(i) === 0) continue;
    const first = bones[joints.getX(i)]?.name;
    const second = bones[joints.getY(i)]?.name;
    const headFirst = first === "mixamorigHead";
    if (!headFirst && second !== "mixamorigHead") return;
    const spring = headFirst ? second : first;
    if (spring !== "SB_Hair1_bang_comma_03" && spring !== "SB_Hair2_bang_sweep_03") return;
    // 긴 가닥의 뿌리에 갑자기 큰 힘이 걸리지 않게 한다. 끝 관절의 회전 반경이
    // 20cm가 넘어 바람·중력을 크게 올려도 실제 변위는 몇 mm 안에 머물도록 맞춘다.
    let influence = (headFirst ? weights.getY(i) : weights.getX(i)) * 0.022;
    if (i >= 748 && i < 1034) {
      influence = Math.min(influence, 0.013 * (1 - smoothstep(position.getY(i), 1.739, 1.77)));
    }
    fitted.setXY(i, headFirst ? 1 - influence : influence, headFirst ? influence : 1 - influence);
  }
  return fitted;
}

/** 원본 두상과 도윤의 모발이 모두 일치할 때만 기본 앞머리를 맞춘다. */
export function prepareStudioVrmFringe(
  root: Object3D,
  source: { readonly bundledUrl: string } | { readonly contentHash: string },
) {
  if ("bundledUrl" in source
    ? source.bundledUrl !== "/vrm/toonstudio-hero-v1/romance-male.vrm"
    : source.contentHash !== sourceHash) return;
  const hair = root.getObjectByName("TS_HeroHair_romance-male") as SkinnedMesh | undefined;
  const head = root.getObjectByName("TS_Head") as SkinnedMesh | undefined;
  if (!hair?.isSkinnedMesh || !head?.isSkinnedMesh || studioVrmAuthoringPositionRows(hair.geometry)) return;
  const hash = createSha256Portable();
  for (const mesh of [hair, head]) {
    const { attributes: { position, normal, tangent }, index } = mesh.geometry;
    if (!position || !normal || !index || tangent
      || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
      || position.itemSize !== 3 || normal.itemSize !== 3 || index.itemSize !== 1
      || position.count !== (mesh === hair ? 1573 : 6054) || position.count !== normal.count
      || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
      || !(index.array instanceof Uint16Array)) return;
    for (const array of [position.array, normal.array, index.array]) {
      hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    }
  }
  if (hash.finalizeHex() !== surfaceHash || hair.geometry.morphAttributes.position?.length) return;
  let shared = false;
  root.traverse(mesh => {
    if (mesh !== hair && "geometry" in mesh && mesh.geometry === hair.geometry) shared = true;
  });
  const original = hair.geometry.attributes.position;
  if (shared || "isInterleavedBufferAttribute" in original) return;
  const position = original.clone();
  const rows: number[] = [];
  // 실제 두상에 맞춘 타원체 바깥의 가닥만 머리 쪽으로 당긴다.
  // 양옆 다섯 다발과 앞머리 여섯 다발은 정수리와 눈썹에서 서로 다른 곡률을 갖는다.
  for (let i = 470; i < position.count; i++) {
    if (i >= 1229 && i < 1293) continue; // 귀 앞 잔머리
    const x = original.getX(i), y = original.getY(i), z = original.getZ(i);
    if (i >= 1293) {
      // 다발을 안으로 모았을 때 가르마가 비지 않게 정수리 안쪽 모발만 받쳐 준다.
      const t = smoothstep(y, 1.767, 1.824);
      if (!t) continue;
      position.setXYZ(i, x * (1 + 0.015 * t), y + 0.005 * t, z + 0.001 * t);
    } else {
      const dy = y - 1.69, dz = z + 0.008;
      const radius = Math.hypot(x / 0.097, dy / 0.13, dz / 0.1);
      const side = i < 748;
      // 뿌리와 눈썹 위 끝을 끌어내리지 않도록 가닥 중간의 뜬 부분부터 붙인다.
      const amount = side
        ? 0.64 * Math.max(0, 1 - 0.995 / radius) * smoothstep(y, 1.702, 1.752)
        : 0.77 * Math.max(0, 1 - 0.958 / radius) * smoothstep(Math.hypot(x, dz) / radius, 0.008, 0.058);
      if (!amount) continue;
      const vertical = side ? 1 : 0.96 * smoothstep(y, 1.728, 1.766);
      // 길게 내려온 세 가닥은 중간만 이마를 따라 굽혀 옆모습에서 생기는 틈을 줄인다.
      const long = i >= 748 && i < 1034;
      const bend = long ? 0.007 * smoothstep(y, 1.742, 1.776) * (1 - smoothstep(y, 1.798, 1.826)) : 0;
      const tip = long ? 1 - smoothstep(y, 1.74, 1.816) : 0;
      position.setXYZ(i, x * (1 - amount * (side ? 0.8 : 0.86)),
        y - dy * amount * vertical + 0.007 * tip, z - dz * amount - bend);
    }
    rows.push(i, x, y, z);
  }
  const skinWeight = fitHairWeights(hair, position);
  if (!skinWeight) return;
  hair.geometry.setAttribute("position", position);
  hair.geometry.setAttribute("skinWeight", skinWeight);
  rememberStudioVrmAuthoringPositions(position, new Float32Array(rows));
  if (hair.geometry.boundingBox) hair.geometry.computeBoundingBox();
  if (hair.geometry.boundingSphere) hair.geometry.computeBoundingSphere();
}
