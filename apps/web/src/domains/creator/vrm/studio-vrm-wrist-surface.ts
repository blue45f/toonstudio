import { createSha256Portable, sha256HexPortable } from "../studio-sha256";
import { rememberStudioVrmAuthoringPositions } from "./studio-vrm-authoring-positions";
import { rememberStudioVrmFistRig } from "./studio-vrm-fist-rig";
import { LUMI_PORTRAIT_SOURCE, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";
import layouts from "./studio-vrm-wrist-points.json";

import type { Object3D, SkinnedMesh } from "three";

const samples = [...layouts.flatMap(layout => layout.sources), LUMI_PORTRAIT_SOURCE];

/** 첨부 파일의 이름이나 원고 메타데이터를 신뢰하지 않고 디코딩할 원본 바이트를 대조한다. */
export async function identifyStudioVrmAttachment(data: ArrayBuffer): Promise<string | undefined> {
  if (!samples.some(sample => sample.bytes === data.byteLength)) return undefined;
  const subtle = globalThis.crypto?.subtle;
  const hash = subtle
    ? Array.from(new Uint8Array(await subtle.digest("SHA-256", data)), byte => byte.toString(16).padStart(2, "0")).join("")
    : sha256HexPortable(new Uint8Array(data));
  return samples.some(sample => sample.sha256 === hash && sample.bytes === data.byteLength) ? "sha256:" + hash : undefined;
}

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

/** 원본 바디의 손목과 소맷단 사이에서 UV 이음선을 따라 벌어진 정점만 같은 단면에 맞춘다. */
export function prepareStudioVrmWristSurface(
  root: Object3D,
  source: StudioVrmPortraitSource,
): void {
  const layout = layouts.find(item => item.sources.some(asset => "bundledUrl" in source
    ? source.bundledUrl === "/vrm/toonstudio-hero-v1/" + asset.file
    : source.contentHash === "sha256:" + asset.sha256));
  if (!layout) return;
  const body = root.getObjectByName("TS_Body");
  if (!skinned(body)) return;
  const geometry = body.geometry;
  const original = geometry.attributes.position;
  const index = geometry.index;
  if (!original || !index || "isInterleavedBufferAttribute" in original || original.normalized
    || original.itemSize !== 3 || original.count !== layout.vertices || index.itemSize !== 1
    || !(original.array instanceof Float32Array) || !(index.array instanceof Uint16Array)) return;

  // 배포 경로가 같아도 편집되었거나 이미 보정한 바디에는 적용하지 않는다.
  const hash = createSha256Portable();
  for (const array of [original.array, index.array]) {
    hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
  }
  if (hash.finalizeHex() !== layout.digest) return;

  // scripts/generate-vrm-wrist-surface.py가 만든 표의 앞 세 값은 0.01mm 단위 좌표다.
  // 나머지는 같은 위치를 공유하는 정점 번호이며 오른손은 부호로 구분한다.
  const corrected = geometry.clone();
  const position = corrected.attributes.position;
  if (!position || "isInterleavedBufferAttribute" in position) return;
  const changed: number[][] = [];
  for (const [x, y, z, ...vertices] of layout.points) {
    for (const signed of vertices) {
      const vertex = Math.abs(signed);
      changed.push([vertex, original.getX(vertex), original.getY(vertex), original.getZ(vertex)]);
      position.setXYZ(vertex, Math.sign(signed) * x / 100_000, y / 100_000, z / 100_000);
    }
  }
  const rows = changed.sort((a, b) => a[0] - b[0]).flat();
  position.needsUpdate = true;
  rememberStudioVrmAuthoringPositions(position, new Float32Array(rows));
  body.geometry = corrected;
  rememberStudioVrmFistRig(corrected, layout.sources.some(asset => asset.file === "chibi-mascot.vrm") ? "chibi" : "regular");
}
