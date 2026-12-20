import { createSha256Portable } from "../studio-sha256";
import { rememberStudioVrmAuthoringPositions, studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";

import type { repairStudioVrmBlazerSurface } from "./studio-vrm-blazer-surface";
import type { Object3D, SkinnedMesh } from "three";

// 배포 경로 또는 파일 해시와 머리·양쪽 안구의 위치, 법선, 인덱스를 모두 대조한다.
// 같은 두상을 쓰는 지후는 교복 정밀 보정에서 처리하므로 여기서는 제외한다.
const profiles = [
  {
    vertices: 6806,
    digest: "2984daecbdd520a40aa8a14c43137e50a7c04062ef9829718ee8dc1d7b96df4a",
    sources: [
      ["academy-female", "da7db2e857d85c1891728cc7743d23a03eafab80581ada0cba15ee9427085c15"],
      ["academy-female-blazer", "733b0cf6c28f95ba5763b605ee1acbf37e2450c07bdaf5c6833630b79859a7e3"],
    ],
  },
  {
    vertices: 5931,
    digest: "16d0e365fac3ada5044f53ce6808cb928267ac88cd45f6d7d9ddd291fb08c5c1",
    sources: [
      ["action-hunter", "465d6f0db7e5df98faef868c4cad390d46ce2fc27aac55c30ad231e0c4c69dc3"],
    ],
  },
  {
    vertices: 5455,
    digest: "62600982d869e7a9a2c48ed94d676272d04e40ac113f3715980b31d5dc6a3dd6",
    sources: [
      ["chibi-mascot", "c5dca262b8e638ae685178904032ff06c935152be3a7629eb47137c7b8d9dee9"],
    ],
  },
  {
    vertices: 6054,
    digest: "76fd1551304e570b023fe54ff5c82f9f837f964d424de8d0a3fb0bc14421fe2d",
    sources: [
      ["rofan-duke", "23d60b6daeed3db5e980592295f3a7de024fc36868e2e5989e1e7e4cf5249f07"],
      ["romance-male", "da0fda1a3eda886e85cb1e3ef9c4911f36b1e15cbe3242bbd8e6425ea0cb83b7"],
    ],
  },
  {
    vertices: 6150,
    digest: "68229351ac8d80c5784c7157785db23c328e51cf770854cdf72f2dd6bc63652b",
    sources: [
      ["rofan-empress", "9b02a08a7323dadd901eba7f348a3a5b3703c7169450be6e75b717ca7bad44d4"],
      ["romance-female", "5d6279f2748b8b23f69989023a603908ffc61b6563dc5b225fa4459044d85e5c"],
    ],
  },
] as const;

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

function smoothstep(value: number, start: number, end: number): number {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/** 작화용 기본 인물에서 홍채를 수직으로 가리는 코 쪽 눈꺼풀을 안구 크기에 맞춰 완만하게 연다. */
export function prepareStudioVrmInnerLids(root: Object3D, source: Parameters<typeof repairStudioVrmBlazerSurface>[1]): void {
  const profile = profiles.find(item => item.sources.some(([name, hash]) => "bundledUrl" in source
    ? source.bundledUrl === "/vrm/toonstudio-hero-v1/" + name + ".vrm"
    : source.contentHash === "sha256:" + hash));
  if (!profile) return;
  const head = root.getObjectByName("TS_Head");
  const left = root.getObjectByName("TS_Eye_L");
  const right = root.getObjectByName("TS_Eye_R");
  if (!skinned(head) || !skinned(left) || !skinned(right) || studioVrmAuthoringPositionRows(head.geometry)) return;
  const hash = createSha256Portable();
  for (const mesh of [head, left, right]) {
    const { attributes: { position, normal, tangent }, index } = mesh.geometry;
    if (!position || !normal || !index || tangent
      || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
      || position.normalized || position.itemSize !== 3 || normal.itemSize !== 3 || index.itemSize !== 1
      || position.count !== (mesh === head ? profile.vertices : 632) || normal.count !== position.count
      || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
      || !(index.array instanceof Uint16Array)) return;
    for (const array of [position.array, normal.array, index.array]) {
      hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    }
  }
  if (hash.finalizeHex() !== profile.digest) return;
  let shared = false;
  root.traverse(object => {
    if (object !== head && "geometry" in object && object.geometry === head.geometry) shared = true;
  });
  if (shared) return;

  // 검증한 양쪽 눈은 좌우 대칭이다. 정면에서 보이는 눈의 세로 반경으로 거리와 이동 폭을 정한다.
  const eye = left.geometry.attributes.position;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < eye.count; i++) {
    minX = Math.min(minX, eye.getX(i));
    maxX = Math.max(maxX, eye.getX(i));
    minY = Math.min(minY, eye.getY(i));
    maxY = Math.max(maxY, eye.getY(i));
    minZ = Math.min(minZ, eye.getZ(i));
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, radius = (maxY - minY) / 2;
  const original = head.geometry.attributes.position;
  if ("isInterleavedBufferAttribute" in original) return;
  const position = original.clone();
  const rows: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const u = (Math.abs(x) - cx) / radius, v = Math.abs(y - cy) / radius;
    // 안구와 달리 원본 눈꺼풀은 비대칭이다. 안쪽 경계가 오른눈에서 반경의 12~15% 더 튀어나온다.
    const height = x > 0 ? 0.93 : 0.98;
    if (z < minZ || u <= -1.8 || u >= 0.65 || v >= height) continue;
    const across = smoothstep(u, -1.8, -0.35) * (1 - smoothstep(u, -0.05, 0.65));
    const delta = (x > 0 ? 0.51 : 0.66) * radius * across * (1 - smoothstep(v, 0.06, height));
    position.setX(i, x - Math.sign(x) * delta);
    if (position.getX(i) !== x) rows.push(i, x, y, z);
  }
  if (!rows.length) return;
  head.geometry.setAttribute("position", position);
  rememberStudioVrmAuthoringPositions(position, new Float32Array(rows));
}
