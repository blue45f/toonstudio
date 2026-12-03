/**
 * 자동 명암 "선화 참조"의 선 벽 만들기(순수·결정적, DOM 없음, REA 10회차).
 *
 * 입력은 대상 픽셀 공간으로 합성한 참조 선화(작업 해상도 RGBA, 선화 레이어만 그렸다)와 대상 마스크(알파 > 0)다.
 *  1. 먹선 판정(studioShadingLineInkImage): 합성에는 선화 레이어만 있으므로 투명한 바탕의 선화는 알파로 읽는다(알파 ≥ 32 =
 *     선, 색·밝기와 무관해 옅은 색 선·반투명하게 그린 선도 벽이다). 종이가 칠해진 선화(스캔처럼 불투명한 밝은 픽셀이 칠한 곳의
 *     절반을 넘고 어두운 선이 있다)만 예전처럼 흰 바탕 휘도 185 이하를 선으로 본다. 레이어 불투명도는 합성에 굽지 않으므로
 *     (studio-shading-lineart-compose) 불투명도를 낮춘 스캔 선화도 종이로 읽힌다.
 *  2. 고급 채우기의 closeLineartGapsWithDetailGuard로 먹선 장벽을 만들고 2px 틈을 닫는다(반경 고정, "auto" 추정은 쓰지
 *     않는다). 24px² 미만 폐곡선 보호는 그대로라 눈동자 하이라이트 같은 작은 고리도 벽이다. 1~2단계는 선화만 보므로 대상
 *     픽셀이 바뀌어도 다시 하지 않는다(closeStudioShadingLineArt).
 *  3. 마스크 밖 벽은 버린다(maskStudioShadingLineBarrier, O(N) — 대상 픽셀이 바뀌면 이 단계만 다시 한다).
 *  4. 마스크 안 벽 비율이 40%를 넘으면 선화가 아닌 것으로 보고 쓰지 않는다(notLineArt). 마스크 안 벽이 없으면 noOverlap.
 *  5. 벽으로 나뉜 마스크 안 4연결 영역 중 면적이 마스크의 0.2% 이상인 것을 센다(안내 문구용, 큐 기반 O(N)).
 */
import { closeLineartGapsWithDetailGuard } from "../fill/studio-lineart-gap-closing";

import type { StudioImageDataLike } from "../studio-filters";

export const STUDIO_SHADING_LINE_GAP_RADIUS_PX = 2;
export const STUDIO_SHADING_LINE_INK_THRESHOLD = 185;
/** 투명한 바탕의 선화에서 선으로 볼 최소 알파(약 12.5%). */
export const STUDIO_SHADING_LINE_MIN_ALPHA = 32;
/** 마스크 안 벽 비율이 이보다 크면 선화가 아니다. */
export const STUDIO_SHADING_LINE_MAX_RATIO = 0.4;
/** 부위로 셀 최소 면적(마스크 대비). */
export const STUDIO_SHADING_LINE_PART_MIN_RATIO = 0.002;

export type StudioShadingLineBarrierResult =
  | { readonly status: "ready"; readonly barrier: Uint8Array; readonly width: number; readonly height: number; readonly lineRatio: number; readonly partCount: number }
  | { readonly status: "refused"; readonly reason: "notLineArt" | "noOverlap"; readonly lineRatio: number };

export interface StudioShadingLineBarrierInput {
  /** 대상 픽셀 공간으로 합성한 참조(작업 해상도). */
  readonly reference: StudioImageDataLike;
  /** 대상 마스크(1 = 칠한 곳), reference와 같은 크기. */
  readonly mask: Uint8Array;
}

/** 작업 해상도 RGBA의 알파로 마스크(알파 > 0)를 만든다. */
export function studioShadingAlphaMask(image: StudioImageDataLike): Uint8Array {
  const count = image.width * image.height;
  const mask = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) if ((image.data[index * 4 + 3] ?? 0) > 0) mask[index] = 1;
  return mask;
}

/** 벽으로 나뉜 마스크 안 4연결 영역 중 minArea 이상인 개수. */
export function countStudioShadingLineParts(mask: Uint8Array, barrier: Uint8Array, width: number, height: number, minArea: number): number {
  const count = width * height;
  const seen = new Uint8Array(count);
  const queue = new Int32Array(count);
  let parts = 0;
  for (let start = 0; start < count; start += 1) {
    if (!mask[start] || barrier[start] || seen[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const index = queue[head++] ?? 0;
      const x = index % width;
      const neighbors = [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index >= width ? index - width : -1, index + width < count ? index + width : -1];
      for (const next of neighbors) {
        if (next < 0 || seen[next] || !mask[next] || barrier[next]) continue;
        seen[next] = 1;
        queue[tail++] = next;
      }
    }
    if (tail >= minArea) parts += 1;
  }
  return parts;
}

/**
 * 먹선 판정용 그림. 종이가 칠해진 선화(불투명한 밝은 픽셀이 칠한 픽셀의 절반을 넘고 어두운 선이 있음)는 그대로 돌려줘 흰 바탕
 * 휘도로 읽고, 그 밖에는 알파 ≥ 32 픽셀을 불투명 검정으로, 나머지를 투명으로 바꿔 알파로 읽는다.
 */
export function studioShadingLineInkImage(reference: StudioImageDataLike): { readonly image: StudioImageDataLike; readonly mode: "alpha" | "luminance" } {
  const { data, width, height } = reference;
  const count = width * height;
  let painted = 0;
  let lightOpaque = 0;
  let darkInk = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const alpha = data[offset + 3] ?? 0;
    if (alpha < 16) continue;
    painted += 1;
    const luminance = 0.2126 * (data[offset] ?? 0) + 0.7152 * (data[offset + 1] ?? 0) + 0.0722 * (data[offset + 2] ?? 0);
    if (alpha >= 240 && luminance > STUDIO_SHADING_LINE_INK_THRESHOLD) lightOpaque += 1;
    else if (alpha >= STUDIO_SHADING_LINE_MIN_ALPHA && luminance <= STUDIO_SHADING_LINE_INK_THRESHOLD) darkInk += 1;
  }
  if (darkInk > 0 && lightOpaque * 2 > painted) return { image: reference, mode: "luminance" };
  const out = new Uint8ClampedArray(count * 4);
  for (let index = 0; index < count; index += 1) if ((data[index * 4 + 3] ?? 0) >= STUDIO_SHADING_LINE_MIN_ALPHA) out[index * 4 + 3] = 255;
  return { image: { data: out, width, height }, mode: "alpha" };
}

/** 선화만으로 정해지는 단계: 먹선 판정 + 2px 틈 닫기(마스크와 무관, 1 = 선). */
export function closeStudioShadingLineArt(reference: StudioImageDataLike): Uint8Array {
  return closeLineartGapsWithDetailGuard(
    studioShadingLineInkImage(reference).image,
    { gapCloseRadiusPx: STUDIO_SHADING_LINE_GAP_RADIUS_PX, inkLuminanceThreshold: STUDIO_SHADING_LINE_INK_THRESHOLD },
  ).closedBarrier;
}

/** 대상 마스크 단계: 마스크 밖 벽을 버리고 비율·부위를 센다(O(N)). closed와 mask는 width×height다. */
export function maskStudioShadingLineBarrier(closed: Uint8Array, mask: Uint8Array, width: number, height: number): StudioShadingLineBarrierResult {
  const count = width * height;
  let inside = 0;
  for (let index = 0; index < count; index += 1) if (mask[index]) inside += 1;
  if (inside === 0 || mask.length !== count || closed.length !== count) return { status: "refused", reason: "noOverlap", lineRatio: 0 };
  const barrier = new Uint8Array(count);
  let lines = 0;
  for (let index = 0; index < count; index += 1) {
    if (!mask[index] || !closed[index]) continue;
    barrier[index] = 1;
    lines += 1;
  }
  const lineRatio = lines / inside;
  if (lines === 0) return { status: "refused", reason: "noOverlap", lineRatio };
  if (lineRatio > STUDIO_SHADING_LINE_MAX_RATIO) return { status: "refused", reason: "notLineArt", lineRatio };
  const partCount = countStudioShadingLineParts(mask, barrier, width, height, Math.max(1, Math.ceil(inside * STUDIO_SHADING_LINE_PART_MIN_RATIO)));
  return { status: "ready", barrier, width, height, lineRatio, partCount };
}

export function buildStudioShadingLineBarrier({ reference, mask }: StudioShadingLineBarrierInput): StudioShadingLineBarrierResult {
  const { width, height } = reference;
  if (mask.length !== width * height || !mask.some((value) => value !== 0)) return { status: "refused", reason: "noOverlap", lineRatio: 0 };
  return maskStudioShadingLineBarrier(closeStudioShadingLineArt(reference), mask, width, height);
}
