import { BufferAttribute, type BufferGeometry } from "three";
import type { MToonMaterial } from "@pixiv/three-vrm";

import type { GarmentPart } from "./studio-vrm-wardrobe";

const turn = Math.PI * 2;

function fold(value: number, width: number) {
  return Math.max(0, 1 - Math.abs(value) / width);
}

/** 봉제선과 접힌 천에 생기는 국소 음영이다. 조명 방향과 사용자가 고른 색·무늬는 실시간 재질에서 결정한다. */
function seamShade(part: GarmentPart, u: number, v: number): number {
  const { shape } = part;
  if (part.skinMode === "shoulder-yoke") return 0.24;
  if (shape.kind === "cylinder") {
    const elbow = fold(v - 0.5, 0.076);
    const rolls = 0.26 * fold(v, 0.086) + 0.14 * fold(v - 1, 0.075);
    return 0.13 + 0.085 * Math.cos(turn * u) + 0.13 * elbow + rolls + 0.095 * Math.abs(Math.sin(turn * u * 3)) ** 3;
  }
  if (shape.kind !== "lathe") return 0;
  const edge = Math.abs(u * 2 - 1);
  const detail = shape.detail;
  if (shape.tailoring === "blazer-facing" || detail === "shirt-collar" || detail === "dress-collar") {
    return 0.10 + 0.29 * edge ** 2 + 0.1 * fold(v, 0.08);
  }
  if (detail === "breast-pocket" || detail === "knit-pockets" || detail === "zip-pockets") {
    return 0.12 + 0.26 * edge ** 7 + 0.38 * fold(v - 0.91, 0.095) + 0.28 * fold(v, 0.13);
  }
  if (detail === "shirt-placket" || detail === "zip-tape") return 0.14 + 0.31 * edge ** 4;
  if (detail === "crew-binding" || detail === "scoop-binding" || detail === "knit-hem") {
    return 0.12 + 0.26 * Math.abs(2 * v - 1);
  }
  if (detail === "ribbon" || detail === "knit-edge") return 0.07 + 0.28 * fold(u - 0.08, 0.24) + 0.15 * edge;
  if (detail === "medical-lapels" || detail === "notched-lapels") return 0.12 + 0.24 * edge ** 3;
  if (detail === "knit-inset") return v < 0.905 ? 0.035 + 0.12 * edge ** 3 : 0.185 + 0.27 * fold(v - 0.918, 0.036);
  if (detail === "breastplate" || detail === "capelet") return 0.06 + 0.42 * v ** 2;
  if (detail === "armhole-inset") return 0.085 + 0.28 * u;
  if (detail && detail !== "knit-body" && detail !== "lapel-opening" && detail !== "tank-body") return 0.035;
  if (part.bone === "hips" && part.skinMode === "lower-body-drape") {
    return 0.11 + 0.14 * (1 + Math.cos(turn * u * 9)) + 0.14 * fold(v, 0.16);
  }
  if (part.bone !== "spine" || shape.tailoring === "blazer-buttons") return 0;
  const side = Math.abs(Math.sin(turn * u));
  const flank = Math.min(1, Math.max(0, (side - 0.47) / 0.42));
  const waist = fold(v - 0.32, 0.2);
  const crease = fold(v - 0.46 + side * 0.061, 0.059);
  const darts = fold(side - 0.61, 0.087) * waist;
  return 0.055 + 0.26 * flank + 0.11 * waist + 0.126 * crease + 0.17 * darts
    + 0.2 * fold(v, 0.08) + 0.13 * fold(1 - v, 0.14);
}

/** 원단을 자를 때 한 번만 계산한다. 이음매의 중복 정점과 두 소매가 공유하는 팔꿈치의 색은 일치한다. */
export function paintStudioVrmGarmentSeams(
  geometry: BufferGeometry,
  parts: readonly GarmentPart[],
  materials: readonly MToonMaterial[],
) {
  const uv = geometry.getAttribute("uv");
  if (!uv || !geometry.index || !geometry.groups.length) return;
  const channels = new Uint8Array(uv.count * 3);
  for (const { start, count, materialIndex } of geometry.groups) {
    if (materialIndex === undefined) continue;
    const part = parts[materialIndex];
    const material = materials[materialIndex];
    if (!part || !material) continue;
    material.vertexColors = true;
    material.ignoreVertexColor = false;
    for (let n = start; n < start + count; n++) {
      const index: number = geometry.index.getX(n);
      const i = index * 3;
      if (channels[i]) continue;
      const shade = Math.min(0.77, seamShade(part, uv.getX(index), uv.getY(index)));
      channels[i] = Math.round((1 - shade) * 255);
      channels[i + 1] = Math.round((1 - shade * 1.04) * 255);
      channels[i + 2] = Math.round((1 - shade * 0.77) * 255);
    }
  }
  geometry.setAttribute("color", new BufferAttribute(channels, 3, true));
}
