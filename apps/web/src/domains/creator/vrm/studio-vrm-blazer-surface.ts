import { createSha256Portable } from "../studio-sha256";

import type { BufferAttribute, BufferGeometry, Object3D, SkinnedMesh } from "three";

// 세 배포본 모두 몸판만 뒤집힌 독립 성분이다. 소매·깃·주머니와 정점을 공유하지 않는다.
// 지문은 파일명이나 glTF의 사용자 메타데이터와 별개로 위치, 법선, 인덱스 원본 바이트를 순서대로 확인한다.
const BLAZER_BODY_TRIANGLES = 2444;
const schoolBlazers = [
  {
    vertices: 3805, bodyVertices: 1520,
    digest: "2670877f7f0bfcde319d7d2a79f6c5eb730cd8137eef027bf97574e221b87687",
    sources: [
      { bundledUrl: "/vrm/toonstudio-hero-v1/academy-male.vrm", contentHash: "sha256:951576dd3911fbcb008ecbcd161b903dd2fd993df8bfd12e8ed61a93687bdcbe" },
    ],
  },
  {
    vertices: 3848, bodyVertices: 1525,
    digest: "b53cd5c2dc3b7af354c13bfd4be3305dc5f0b9ec9fee9c7578123261ec7b0d45",
    sources: [
      { bundledUrl: "/vrm/toonstudio-hero-v1/academy-female.vrm", contentHash: "sha256:da7db2e857d85c1891728cc7743d23a03eafab80581ada0cba15ee9427085c15" },
      { bundledUrl: "/vrm/toonstudio-hero-v1/academy-female-blazer.vrm", contentHash: "sha256:733b0cf6c28f95ba5763b605ee1acbf37e2450c07bdaf5c6833630b79859a7e3" },
    ],
  },
] as const;

const authoringIndices = new WeakMap<BufferAttribute, { readonly version: number; readonly original: BufferAttribute }>();

/** 펜선·프리셋은 보정 전 삼각형 순서를 사용한다. 이후 사용자가 인덱스를 편집하면 새 연결을 그대로 읽는다. */
export function studioVrmAuthoringIndex(geometry: BufferGeometry): BufferAttribute | null {
  const drawIndex = geometry.index;
  if (!drawIndex) return null;
  const saved = authoringIndices.get(drawIndex);
  return saved && saved.version === drawIndex.version ? saved.original : drawIndex;
}

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

/** 로드 직후, 장면 복제·GPU 업로드·리소스 소유권 확정 전에 한 번만 호출한다. */
export function repairStudioVrmBlazerSurface(
  root: Object3D,
  source: { readonly bundledUrl: string } | { readonly contentHash: string },
): boolean {
  const layout = schoolBlazers.find(item => item.sources.some(asset => "bundledUrl" in source
    ? asset.bundledUrl === source.bundledUrl : asset.contentHash === source.contentHash));
  if (!layout) return false;
  const mesh = root.getObjectByName("TS_HeroGar_school-blazer_main");
  if (!skinned(mesh)) return false;
  const geometry = mesh.geometry;
  const { position, normal, tangent } = geometry.attributes;
  const index = geometry.index;
  if (!position || !normal || !index || tangent || geometry.morphAttributes.normal?.length
    || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
    || position.itemSize !== 3 || normal.itemSize !== 3 || index.itemSize !== 1
    || position.count !== layout.vertices || normal.count !== layout.vertices || index.count !== 5720 * 3
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
    || !(index.array instanceof Uint16Array) || authoringIndices.has(index)) return false;
  const hash = createSha256Portable();
  for (const array of [position.array, normal.array, index.array]) {
    hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
  }
  if (hash.finalizeHex() !== layout.digest) return false;

  // 같은 원본을 공유하는 다른 메시와 캐시를 보호한다. MToon의 본체·외곽선 그룹, 스킨, UV는 유지한다.
  const corrected = geometry.clone();
  const drawIndex = corrected.index;
  const drawNormal = corrected.attributes.normal;
  if (!drawIndex || !drawNormal) return false;
  for (let corner = 0; corner < BLAZER_BODY_TRIANGLES * 3; corner += 3) {
    drawIndex.setX(corner + 1, index.getX(corner + 2));
    drawIndex.setX(corner + 2, index.getX(corner + 1));
  }
  for (let vertex = 0; vertex < layout.bodyVertices; vertex++) {
    drawNormal.setXYZ(vertex, -normal.getX(vertex), -normal.getY(vertex), -normal.getZ(vertex));
  }
  // 원본 메시를 함께 쓰는 캐시에서 나중에 인덱스를 편집해도 저장한 펜선 좌표계는 바뀌지 않는다.
  authoringIndices.set(drawIndex, { version: drawIndex.version, original: index.clone() });
  mesh.geometry = corrected;
  return true;
}
