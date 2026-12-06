/**
 * 틈새 닫기 컬러 드롭 · 올가미 즉시 채우기 · 선택 영역 확장/축소 · 연관 그림자/반사trace 정리 ·
 * 이진 선화 WebGPU 자동 플랫팅 동적 연결 브리지.
 *
 * 기존 `studio-lineart-gap-closing.ts`(EDT), `studio-advanced-fill-expansion.ts`(능선 정지 확장),
 * `studio-lasso-fill.ts`(올가미 래스터화)를 재사용하고, WebGPU/JFA 플랫팅 엔진은 동적 `import()`로만
 * 지연 로드해 Studio 초기 진입 번들 그래프를 0바이트도 늘리지 않는다.
 */

import type { AdvancedFillImageDataLike, AdvancedFillRgba } from "../studio-advanced-fill";
import {
  applyStudioLassoFill,
  rasterizeStudioLassoFillMask,
  type StudioLassoFillPoint,
  type StudioLassoFillSeedStrategy,
  type StudioLassoFillWindingRule,
} from "../studio-lasso-fill";

import { expandFillMaskWithRidgeStop } from "./studio-advanced-fill-expansion";
import {
  computeExactSquaredDistanceField,
  DEFAULT_LINEART_INK_THRESHOLD,
  DEFAULT_MICRO_DETAIL_PROTECTION_AREA_PX,
  extractBinaryInkBarrier,
  floodFillWithGapClosing,
} from "./studio-lineart-gap-closing";

export interface GapDropColorPoint {
  readonly x: number;
  readonly y: number;
}

export interface GapClosingColorDropRequest {
  readonly target: AdvancedFillImageDataLike;
  readonly referenceImage?: AdvancedFillImageDataLike;
  readonly seed: GapDropColorPoint;
  readonly fill: AdvancedFillRgba;
  readonly gapCloseRadiusPx?: number | "auto";
  readonly expandPx?: number;
  readonly inkLuminanceThreshold?: number;
  readonly protectMicroDetailAreaPx?: number;
  readonly maxAreaRatio?: number;
  readonly blockCanvasEdgeLeak?: boolean;
  readonly preferGpuAutoFlatting?: boolean;
}

export interface GapClosingColorDropResult {
  readonly ok: boolean;
  readonly blockedReason: "area" | "canvas-edge" | "empty" | null;
  readonly backend: "webgpu-compute" | "typed-array-fallback" | "edt-gap-close";
  readonly imageData: AdvancedFillImageDataLike;
  readonly mask: Uint8Array;
  readonly filledPixelCount: number;
  readonly appliedGapCloseRadiusPx: number;
  readonly bridgedPixelCount: number;
}

export interface InstantLassoFillRequest {
  readonly target: AdvancedFillImageDataLike;
  readonly referenceImage?: AdvancedFillImageDataLike;
  readonly points: readonly StudioLassoFillPoint[];
  readonly fill: AdvancedFillRgba;
  readonly mode?: "fill" | "erase";
  readonly gapCloseRadiusPx?: number;
  readonly expandPx?: number;
  readonly windingRule?: StudioLassoFillWindingRule;
  readonly seedStrategy?: StudioLassoFillSeedStrategy;
}

export interface InstantLassoFillResult {
  readonly changed: boolean;
  readonly imageData: AdvancedFillImageDataLike;
  readonly mask: Uint8Array;
  readonly affectedPixelCount: number;
}

export interface SelectionMaskMorphResult {
  readonly mask: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly beforePixelCount: number;
  readonly afterPixelCount: number;
}

export interface ShadowTraceCleanupOptions {
  readonly maxShadowDistancePx?: number;
  readonly maxShadowAlpha?: number;
  readonly maxShadowLuminance?: number;
  readonly maxTraceAreaPx?: number;
  readonly maxTraceDistancePx?: number;
  readonly mode?: "clean" | "detect-only";
}

export interface ShadowTraceCleanupResult {
  readonly imageData: AdvancedFillImageDataLike;
  readonly shadowMask: Uint8Array;
  readonly traceMask: Uint8Array;
  readonly cleanedPixelCount: number;
  readonly removedTraceRegionCount: number;
}

function cloneBuffer(src: AdvancedFillImageDataLike): AdvancedFillImageDataLike {
  return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
}

function paperLuminanceAt(data: Uint8ClampedArray, pixelIndex: number): number {
  const off = pixelIndex * 4;
  const r = data[off] ?? 255;
  const g = data[off + 1] ?? 255;
  const b = data[off + 2] ?? 255;
  const a = (data[off + 3] ?? 0) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 255 - a * (255 - lum);
}

/**
 * RGBA 버퍼가 단색 선화(흰 배경 또는 투명 배경 위 먹선)에 가까운지 빠르게 판정한다.
 * 이진 선화일 때만 WebGPU/JFA 고속 틈새닫기 플랫팅 레인을 태운다.
 */
export function isBinaryLineartBuffer(
  image: AdvancedFillImageDataLike,
  inkLuminanceThreshold = DEFAULT_LINEART_INK_THRESHOLD,
): boolean {
  const total = image.width * image.height;
  if (total <= 0 || image.data.length < total * 4) return false;
  const step = Math.max(1, Math.floor(total / 8192));
  let sampled = 0;
  let binaryLike = 0;
  let inkSeen = 0;

  for (let i = 0; i < total; i += step) {
    sampled += 1;
    const off = i * 4;
    const r = image.data[off] ?? 255;
    const g = image.data[off + 1] ?? 255;
    const b = image.data[off + 2] ?? 255;
    const a = image.data[off + 3] ?? 0;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const paperLum = paperLuminanceAt(image.data, i);
    const isInk = paperLum <= inkLuminanceThreshold && chroma <= 48;
    const isClear = a <= 24 || (paperLum >= 232 && chroma <= 24);
    if (isInk) inkSeen += 1;
    if (isInk || isClear) binaryLike += 1;
  }

  return inkSeen > 0 && sampled > 0 && binaryLike / sampled >= 0.92;
}

/**
 * `webgpu-auto-flatting-engine.ts` 를 동적 `import()` 로 지연 로드해 실행한다(진입 그래프 +0B).
 */
export async function runBinaryLineartGapCloseFastPath(input: {
  readonly lineart: AdvancedFillImageDataLike;
  readonly gapClosePx: number;
  readonly seeds: readonly { readonly x: number; readonly y: number; readonly color: AdvancedFillRgba }[];
  readonly inkLuminanceThreshold?: number;
  readonly underStrokeTrapPx?: number;
}) {
  const { executeAutoFlattingWithGapClose } = await import(
    "./webgpu-flatting/webgpu-auto-flatting-engine"
  );
  return executeAutoFlattingWithGapClose({
    lineartRgba: input.lineart.data,
    width: input.lineart.width,
    height: input.lineart.height,
    gapClosePx: input.gapClosePx,
    seeds: input.seeds.map((seed, idx) => ({
      id: idx + 1,
      label: `seed-${idx + 1}`,
      x: seed.x,
      y: seed.y,
      color: seed.color,
    })),
    inkLuminanceThreshold: input.inkLuminanceThreshold,
    underStrokeTrapPx: input.underStrokeTrapPx,
  });
}

/**
 * 틈새 닫기 컬러 드롭(Gap-Closing Color Drop):
 * 이진 선화 + 틈새닫기 조건이면 WebGPU/JFA 고속 경로를 우선 시도하고, 누수 보호 및 능선 정지 확장을 적용한다.
 */
export async function runGapClosingColorDrop(
  request: GapClosingColorDropRequest,
): Promise<GapClosingColorDropResult> {
  const { target, seed, fill } = request;
  const total = target.width * target.height;
  const emptyMask = new Uint8Array(total);
  if (total === 0) {
    return { ok: false, blockedReason: "empty", backend: "edt-gap-close", imageData: cloneBuffer(target), mask: emptyMask, filledPixelCount: 0, appliedGapCloseRadiusPx: 0, bridgedPixelCount: 0 };
  }

  const ref = request.referenceImage ?? target;
  const maxAreaRatio = Math.max(0.05, Math.min(1, request.maxAreaRatio ?? 0.72));
  const blockEdge = request.blockCanvasEdgeLeak ?? true;
  const inkThresh = request.inkLuminanceThreshold ?? DEFAULT_LINEART_INK_THRESHOLD;
  const requestedGap = request.gapCloseRadiusPx ?? "auto";
  const expandPx = Math.max(0, Math.min(16, request.expandPx ?? 1));

  if (
    request.preferGpuAutoFlatting !== false &&
    typeof requestedGap === "number" &&
    requestedGap > 0 &&
    requestedGap <= 16 &&
    isBinaryLineartBuffer(ref, inkThresh)
  ) {
    const gpuRes = await runBinaryLineartGapCloseFastPath({
      lineart: ref,
      gapClosePx: requestedGap,
      seeds: [{ x: seed.x, y: seed.y, color: fill }],
      inkLuminanceThreshold: inkThresh,
      underStrokeTrapPx: expandPx > 0 ? 1 : 0,
    });
    if (gpuRes.leakedToBorder && blockEdge) {
      return { ok: false, blockedReason: "canvas-edge", backend: gpuRes.backend, imageData: cloneBuffer(target), mask: emptyMask, filledPixelCount: 0, appliedGapCloseRadiusPx: gpuRes.appliedGapClosePx, bridgedPixelCount: gpuRes.bridgedPixelCount };
    }
    if (gpuRes.filledPixelCount / total > maxAreaRatio) {
      return { ok: false, blockedReason: "area", backend: gpuRes.backend, imageData: cloneBuffer(target), mask: emptyMask, filledPixelCount: 0, appliedGapCloseRadiusPx: gpuRes.appliedGapClosePx, bridgedPixelCount: gpuRes.bridgedPixelCount };
    }
    if (gpuRes.filledPixelCount > 0) {
      const baseMask = new Uint8Array(total);
      for (let i = 0; i < total; i += 1) {
        if ((gpuRes.regionMap[i] ?? 0) > 0) baseMask[i] = 255;
      }
      const finalMask = expandPx > 0
        ? expandFillMaskWithRidgeStop(baseMask, target.width, target.height, {
            expandPx,
            expandType: "expand-to-darkest-pixel",
            referenceImage: ref,
          })
        : baseMask;
      const out = cloneBuffer(target);
      let count = 0;
      for (let i = 0; i < total; i += 1) {
        if (finalMask[i] === 0) continue;
        const off = i * 4;
        out.data[off] = fill[0];
        out.data[off + 1] = fill[1];
        out.data[off + 2] = fill[2];
        out.data[off + 3] = fill[3];
        count += 1;
      }
      return { ok: true, blockedReason: null, backend: gpuRes.backend, imageData: out, mask: finalMask, filledPixelCount: count, appliedGapCloseRadiusPx: gpuRes.appliedGapClosePx, bridgedPixelCount: gpuRes.bridgedPixelCount };
    }
  }

  const edtRes = floodFillWithGapClosing(ref, seed, {
    gapCloseRadiusPx: requestedGap,
    inkLuminanceThreshold: inkThresh,
    protectMicroDetailAreaPx: request.protectMicroDetailAreaPx ?? DEFAULT_MICRO_DETAIL_PROTECTION_AREA_PX,
  });
  if (edtRes.leakedToBorder && blockEdge) {
    return { ok: false, blockedReason: "canvas-edge", backend: "edt-gap-close", imageData: cloneBuffer(target), mask: emptyMask, filledPixelCount: 0, appliedGapCloseRadiusPx: edtRes.gapClose.appliedRadiusPx, bridgedPixelCount: edtRes.gapClose.bridgedPixelCount };
  }
  if (edtRes.filledPixelCount === 0) {
    return { ok: false, blockedReason: "empty", backend: "edt-gap-close", imageData: cloneBuffer(target), mask: emptyMask, filledPixelCount: 0, appliedGapCloseRadiusPx: edtRes.gapClose.appliedRadiusPx, bridgedPixelCount: edtRes.gapClose.bridgedPixelCount };
  }
  if (edtRes.filledPixelCount / total > maxAreaRatio) {
    return { ok: false, blockedReason: "area", backend: "edt-gap-close", imageData: cloneBuffer(target), mask: emptyMask, filledPixelCount: 0, appliedGapCloseRadiusPx: edtRes.gapClose.appliedRadiusPx, bridgedPixelCount: edtRes.gapClose.bridgedPixelCount };
  }

  const expandedMask = expandPx > 0
    ? expandFillMaskWithRidgeStop(edtRes.mask, target.width, target.height, {
        expandPx,
        expandType: "expand-to-darkest-pixel",
        referenceImage: ref,
      })
    : edtRes.mask;
  const out = cloneBuffer(target);
  let count = 0;
  for (let i = 0; i < total; i += 1) {
    if (expandedMask[i] === 0) continue;
    const off = i * 4;
    out.data[off] = fill[0];
    out.data[off + 1] = fill[1];
    out.data[off + 2] = fill[2];
    out.data[off + 3] = fill[3];
    count += 1;
  }
  return { ok: true, blockedReason: null, backend: "edt-gap-close", imageData: out, mask: expandedMask, filledPixelCount: count, appliedGapCloseRadiusPx: edtRes.gapClose.appliedRadiusPx, bridgedPixelCount: edtRes.gapClose.bridgedPixelCount };
}

/**
 * 올가미 즉시 채우기 / 지우기(Lasso Fill): 기존 `applyLassoFill`·`rasterizeStudioLassoFillMask` 재사용.
 */
export function runInstantLassoFill(request: InstantLassoFillRequest): InstantLassoFillResult {
  const { target, points, fill } = request;
  if (request.mode === "erase") {
    const mask = rasterizeStudioLassoFillMask(points, target.width, target.height, {
      windingRule: request.windingRule ?? "non-zero",
    });
    const out = cloneBuffer(target);
    let erased = 0;
    for (let i = 0; i < mask.length; i += 1) {
      if (mask[i] === 1 && (out.data[i * 4 + 3] ?? 0) > 0) {
        out.data[i * 4 + 3] = 0;
        erased += 1;
      }
    }
    return { changed: erased > 0, imageData: out, mask, affectedPixelCount: erased };
  }

  const res = applyStudioLassoFill({
    target,
    referenceImage: request.referenceImage,
    points,
    fill,
    options: {
      lineBoundary: request.referenceImage ? "visible" : "none",
      closeGapRadius: request.gapCloseRadiusPx ?? 0,
      areaAdjustment: request.expandPx ?? 0,
      windingRule: request.windingRule ?? "non-zero",
      seedStrategy: request.seedStrategy ?? "all-enclosed-cells",
    },
  });
  return {
    changed: res.diagnostics.status === "applied",
    imageData: res.imageData,
    mask: res.mask,
    affectedPixelCount: res.diagnostics.paintedPixelCount,
  };
}

/**
 * 선택 영역 정밀 확장/축소(Expand / Contract): Exact 2D 유클리드 거리장(EDT)으로 둥근 모서리를 유지한다.
 */
export function expandOrContractSelectionMask(
  mask: Uint8Array,
  width: number,
  height: number,
  deltaPx: number,
  options?: { readonly stopBarrier?: Uint8Array },
): SelectionMaskMorphResult {
  const total = width * height;
  const out = new Uint8Array(total);
  let beforePixelCount = 0;
  const binary = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if ((mask[i] ?? 0) > 0) {
      binary[i] = 1;
      beforePixelCount += 1;
    }
  }
  if (width <= 0 || height <= 0 || total === 0 || !Number.isFinite(deltaPx) || Math.abs(deltaPx) < 0.5) {
    for (let i = 0; i < total; i += 1) out[i] = binary[i] ? 255 : 0;
    return { mask: out, width, height, beforePixelCount, afterPixelCount: beforePixelCount };
  }

  const rSq = deltaPx * deltaPx;
  let afterPixelCount = 0;
  if (deltaPx > 0) {
    const distSq = computeExactSquaredDistanceField(binary, width, height);
    for (let i = 0; i < total; i += 1) {
      const blocked = options?.stopBarrier && options.stopBarrier[i] === 1 && binary[i] === 0;
      if (!blocked && (distSq[i] ?? Infinity) <= rSq) {
        out[i] = 255;
        afterPixelCount += 1;
      }
    }
  } else {
    const inv = new Uint8Array(total);
    for (let i = 0; i < total; i += 1) inv[i] = binary[i] === 0 ? 1 : 0;
    const distSq = computeExactSquaredDistanceField(inv, width, height);
    for (let i = 0; i < total; i += 1) {
      if (binary[i] === 1 && (distSq[i] ?? 0) > rSq) {
        out[i] = 255;
        afterPixelCount += 1;
      }
    }
  }
  return { mask: out, width, height, beforePixelCount, afterPixelCount };
}

/**
 * 연관 그림자/반사trace 정리 보조:
 * 전경 마스크 주변의 반투명 옅은 그림자 번짐과 소형 고립 반사 티끌을 탐지·정리한다.
 */
export function cleanupAssociatedShadowAndTrace(
  image: AdvancedFillImageDataLike,
  foregroundMask: Uint8Array,
  options?: ShadowTraceCleanupOptions,
): ShadowTraceCleanupResult {
  const { width, height } = image;
  const total = width * height;
  const out = cloneBuffer(image);
  const shadowMask = new Uint8Array(total);
  const traceMask = new Uint8Array(total);
  if (total === 0) return { imageData: out, shadowMask, traceMask, cleanedPixelCount: 0, removedTraceRegionCount: 0 };

  const fg = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) fg[i] = (foregroundMask[i] ?? 0) > 0 ? 1 : 0;
  const distSq = computeExactSquaredDistanceField(fg, width, height);

  const maxShadowDistSq = (options?.maxShadowDistancePx ?? 6) ** 2;
  const maxTraceDistSq = (options?.maxTraceDistancePx ?? 16) ** 2;
  const maxShadowAlpha = options?.maxShadowAlpha ?? 140;
  const maxShadowLum = options?.maxShadowLuminance ?? 170;
  const maxTraceArea = options?.maxTraceAreaPx ?? 18;
  const cleanMode = options?.mode !== "detect-only";
  let cleanedPixelCount = 0;

  for (let i = 0; i < total; i += 1) {
    if (fg[i] === 1) continue;
    const d2 = distSq[i] ?? Infinity;
    if (d2 <= maxShadowDistSq) {
      const off = i * 4;
      const a = out.data[off + 3] ?? 0;
      const lum = 0.2126 * (out.data[off] ?? 0) + 0.7152 * (out.data[off + 1] ?? 0) + 0.0722 * (out.data[off + 2] ?? 0);
      if (a > 0 && a <= maxShadowAlpha && lum <= maxShadowLum) {
        shadowMask[i] = 255;
        if (cleanMode) {
          out.data[off + 3] = 0;
          cleanedPixelCount += 1;
        }
      }
    }
  }

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let removedTraceRegionCount = 0;
  for (let start = 0; start < total; start += 1) {
    if (fg[start] === 1 || visited[start] === 1 || (out.data[start * 4 + 3] ?? 0) === 0) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let nearFg = false;
    while (head < tail) {
      const idx = queue[head++]!;
      if ((distSq[idx] ?? Infinity) <= maxTraceDistSq) nearFg = true;
      const x = idx % width;
      const y = (idx - x) / width;
      const nbs = [x > 0 ? idx - 1 : -1, x + 1 < width ? idx + 1 : -1, y > 0 ? idx - width : -1, y + 1 < height ? idx + width : -1];
      for (const n of nbs) {
        if (n >= 0 && fg[n] === 0 && visited[n] === 0 && (out.data[n * 4 + 3] ?? 0) > 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }
    if (nearFg && tail <= maxTraceArea) {
      removedTraceRegionCount += 1;
      for (let i = 0; i < tail; i += 1) {
        const idx = queue[i]!;
        traceMask[idx] = 255;
        if (cleanMode) {
          out.data[idx * 4 + 3] = 0;
          cleanedPixelCount += 1;
        }
      }
    }
  }

  return { imageData: out, shadowMask, traceMask, cleanedPixelCount, removedTraceRegionCount };
}

export { extractBinaryInkBarrier };
