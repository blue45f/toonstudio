/**
 * @file chunked-sqlite-posterize.ts
 * @description 레이어 효과가 그림을 몇 단계의 농도로 나누는 표. 톤(설계 문서 3.21절)과 선 추출(3.24절)이 같이 쓴다.
 */
import { clipBrightness } from "./chunked-sqlite-layer-color";

import type { ClipPosterize } from "./chunked-sqlite-effect-types";

/** 색의 어두운 정도(0~255). */
export const clipDarkness = (r: number, g: number, b: number): number => 255 - Math.trunc(clipBrightness(r, g, b));

/**
 * 어두운 정도(0~255)를 농도(0~255)로 바꾸는 표. 밝기 문턱보다 어두운 곳에 그 농도를 쓰고, 여럿이 맞으면 가장 진한 것을 쓴다. 가장 밝은 곳은 늘 비고, 가장
 * 어두운 곳은 늘 가득 찬다. 꺼져 있으면 null이다.
 */
export function clipPosterizeTable(posterize: ClipPosterize | null): Uint8Array | null {
  if (posterize?.enabled !== true) return null;
  const table = new Uint8Array(256);
  for (const { threshold, density } of posterize.levels) {
    const depth = Math.floor((Math.min(100, Math.max(0, density)) * 0xffff_ffff) / 100 / 0x100_0000);
    for (let dark = Math.max(0, 256 - threshold); dark < 256; dark += 1) table[dark] = Math.max(table[dark]!, depth);
  }
  table[0] = 0;
  table[255] = 255;
  return table;
}
