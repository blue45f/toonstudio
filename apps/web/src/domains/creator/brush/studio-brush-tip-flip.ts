/**
 * 브러시 팁 뒤집기 — Procreate 핸드북 Brush Studio › Shape › Flip X / Flip Y(모양을 가로·세로로 뒤집음)와 Photoshop 도움말
 * Shape Dynamics 의 Flip X Jitter / Flip Y Jitter(도장마다 무작위로 뒤집음) 공개 설명의 독자 구현이다.
 *
 * 도장 모양은 팁 알파 맵을 거울처럼 뒤집어 만든다. 렌더러의 변환식(크기·각도·원형도)은 그대로 두고, 표본 팁·R8 팁·SVG
 * 내보내기가 같은 뒤집힌 맵을 받는다. 종이 결은 화면 기준이라 뒤집지 않는다(R8 팁은 뒤집힌 팁에 종이를 합친다).
 * 뒤집힌 맵은 원본 맵·방향마다 한 번만 만들어 캐시한다. 내용 revision 이 있는 맵은 뒤집힌 맵에 다른 revision 을 붙여,
 * revision 으로 캐시하는 내보내기가 원본 그림을 잘못 재사용하지 않게 한다.
 */
import type { StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

/** dab 의 뒤집기 표시(둘 다 없으면 원본 맵 그대로). */
export interface StudioBrushTipFlipFlags {
  readonly flipX?: boolean;
  readonly flipY?: boolean;
}

const FLIPPED = new WeakMap<StudioBrushTipAlphaMap, Map<number, StudioBrushTipAlphaMap>>();

/** 팁 맵을 dab 의 뒤집기대로 거울처럼 뒤집은 맵(캐시). 뒤집기가 없거나 맵이 없으면 받은 맵을 그대로 돌려준다. */
export function flipStudioBrushTipAlphaMap(
  map: StudioBrushTipAlphaMap,
  flags: StudioBrushTipFlipFlags,
): StudioBrushTipAlphaMap;
export function flipStudioBrushTipAlphaMap(
  map: StudioBrushTipAlphaMap | null,
  flags: StudioBrushTipFlipFlags,
): StudioBrushTipAlphaMap | null;
export function flipStudioBrushTipAlphaMap(
  map: StudioBrushTipAlphaMap | null,
  flags: StudioBrushTipFlipFlags,
): StudioBrushTipAlphaMap | null {
  if (!map || (!flags.flipX && !flags.flipY)) return map;
  const key = (flags.flipX ? 1 : 0) | (flags.flipY ? 2 : 0);
  let variants = FLIPPED.get(map);
  if (!variants) {
    variants = new Map();
    FLIPPED.set(map, variants);
  }
  const cached = variants.get(key);
  if (cached) return cached;
  const { size, alphas } = map;
  const out = new Float32Array(alphas.length);
  for (let y = 0; y < size; y += 1) {
    const sourceRow = (flags.flipY ? size - 1 - y : y) * size;
    for (let x = 0; x < size; x += 1) out[y * size + x] = alphas[sourceRow + (flags.flipX ? size - 1 - x : x)]!;
  }
  const { revision, ...rest } = map;
  const flipped: StudioBrushTipAlphaMap = {
    ...rest,
    alphas: out,
    ...(revision === undefined ? {} : { revision: `${String(revision)}#flip-${key}` }),
  };
  variants.set(key, flipped);
  return flipped;
}
