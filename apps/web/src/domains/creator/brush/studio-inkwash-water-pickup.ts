/**
 * 수묵 물붓(`inkwash-water-brush`)의 비파괴 래스터 안료 픽업 헬퍼.
 *
 * 공유 워시(`studio-inkwash-wash`)에는 수묵 유체 획만 들어가므로, 일반 펜·마커·유화 등
 * 비유체 레이어 위를 문지를 때에는 호출자가 명시적으로 넘긴 `sourceCanvas` 스냅샷에서
 * 제한된 범위(<= 512×512)의 픽셀만 임시 유체 세션으로 옮겨 번짐을 계산한다.
 * 원본 비유체 요소와 공유 워시는 건드리지 않으며, CORS 오염 등으로 읽기가 실패하면
 * 예외를 숨기지 않고 `unavailable` 상태를 돌려준다.
 */

import {
  createStudioInkwashFluidSession,
  depositStudioInkwashFluidStroke,
  disposeStudioInkwashFluidSession,
  fixStudioInkwashFluid,
  resolveStudioInkwashFluidDisplay,
  stepStudioInkwashFluid,
  studioInkwashFluidDigest,
  studioInkwashFluidStepParams,
  type StudioInkwashFluidSession,
  type StudioInkwashFluidStrokeSample,
} from "./studio-inkwash-fluid";
import { STUDIO_WET_INK_INKWASH_DISPLAY, type StudioWetInkTileUpload } from "./studio-wet-ink-field";

export const STUDIO_INKWASH_WATER_PICKUP_MAX_DIMENSION = 512;
export const STUDIO_INKWASH_WATER_PICKUP_MAX_CELLS = 512 * 512;

export interface StudioWetInkSourceCanvasContext {
  getImageData(
    sourceX: number,
    sourceY: number,
    sourceWidth: number,
    sourceHeight: number,
  ): ImageData;
}

export interface StudioWetInkSourceCanvas {
  readonly width: number;
  readonly height: number;
  getContext(
    contextId: "2d",
    options?: CanvasRenderingContext2DSettings,
  ): StudioWetInkSourceCanvasContext | null;
}

export interface StudioInkWashWaterPickupSourceOptions {
  readonly sourceCanvas: StudioWetInkSourceCanvas;
  readonly sourceOriginX?: number;
  readonly sourceOriginY?: number;
  readonly sourceScale?: number;
}

export type StudioInkWashWaterPickupResult =
  | {
      readonly status: "picked-up";
      readonly sampledCells: number;
      readonly maxOpticalDensity: number;
    }
  | {
      readonly status: "empty";
      readonly sampledCells: 0;
      readonly maxOpticalDensity: 0;
    }
  | {
      readonly status: "unavailable";
      readonly reason: "invalid-source" | "budget-exceeded" | "readback-failed";
    };

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value >= 1 ? 1 : value;
}

function opticalDensityFromRgb(channel: number, alpha01: number, strength: number): number {
  const transmittance = Math.max(0.02, 1 - alpha01 * (1 - channel / 255));
  return -Math.log(transmittance) / strength;
}

/**
 * 이미 물붓 획의 젖음(`wet`)이 칠해진 임시 유체 세션으로 `sourceCanvas`의 색소를
 * 비파괴 Beer–Lambert 광학밀도로 복사한다. 젖지 않은 셀은 건드리지 않아 물이 닿지 않은
 * 원본 그림을 덧칠하지 않는다.
 */
export function pickupStudioInkwashWaterFromSourceCanvas(
  session: StudioInkwashFluidSession,
  input: Readonly<StudioInkWashWaterPickupSourceOptions & {
    readonly originX: number;
    readonly originY: number;
    readonly fieldScale: number;
  }>,
): StudioInkWashWaterPickupResult {
  const { sourceCanvas, originX, originY, fieldScale } = input;
  const sourceOriginX = input.sourceOriginX ?? 0;
  const sourceOriginY = input.sourceOriginY ?? 0;
  const sourceScale = input.sourceScale ?? 1;
  if (
    !sourceCanvas
    || !Number.isFinite(sourceCanvas.width)
    || !Number.isFinite(sourceCanvas.height)
    || sourceCanvas.width <= 0
    || sourceCanvas.height <= 0
    || !Number.isFinite(sourceScale)
    || sourceScale <= 0
    || !Number.isFinite(fieldScale)
    || fieldScale <= 0
  ) {
    return { status: "unavailable", reason: "invalid-source" };
  }

  const { fluid } = session;
  const docX0 = originX;
  const docY0 = originY;
  const docX1 = originX + fluid.width / fieldScale;
  const docY1 = originY + fluid.height / fieldScale;

  const srcX0 = Math.max(0, Math.floor((docX0 - sourceOriginX) * sourceScale));
  const srcY0 = Math.max(0, Math.floor((docY0 - sourceOriginY) * sourceScale));
  const srcX1 = Math.min(
    Math.floor(sourceCanvas.width),
    Math.ceil((docX1 - sourceOriginX) * sourceScale),
  );
  const srcY1 = Math.min(
    Math.floor(sourceCanvas.height),
    Math.ceil((docY1 - sourceOriginY) * sourceScale),
  );
  const srcW = srcX1 - srcX0;
  const srcH = srcY1 - srcY0;
  if (srcW <= 0 || srcH <= 0) {
    return { status: "empty", sampledCells: 0, maxOpticalDensity: 0 };
  }
  if (
    srcW > STUDIO_INKWASH_WATER_PICKUP_MAX_DIMENSION
    || srcH > STUDIO_INKWASH_WATER_PICKUP_MAX_DIMENSION
  ) {
    return { status: "unavailable", reason: "budget-exceeded" };
  }

  let imageData: ImageData;
  try {
    const ctx = sourceCanvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { status: "unavailable", reason: "invalid-source" };
    imageData = ctx.getImageData(srcX0, srcY0, srcW, srcH);
  } catch {
    return { status: "unavailable", reason: "readback-failed" };
  }

  const data = imageData.data;
  const { lo: wetLo, hi: wetHi } = STUDIO_WET_INK_INKWASH_DISPLAY.wetSheenGate;
  const invWetSpan = 1 / Math.max(1e-6, wetHi - wetLo);
  const strength = STUDIO_WET_INK_INKWASH_DISPLAY.beerLambertStrength;
  let sampledCells = 0;
  let maxOpticalDensity = 0;

  for (let cy = 0; cy < fluid.height; cy += 1) {
    const docY = originY + (cy + 0.5) / fieldScale;
    const sy = Math.floor((docY - sourceOriginY) * sourceScale) - srcY0;
    if (sy < 0 || sy >= srcH) continue;
    const fieldRow = cy * fluid.width;
    const srcRow = sy * srcW;
    for (let cx = 0; cx < fluid.width; cx += 1) {
      const cell = fieldRow + cx;
      const wet = fluid.wet[cell] ?? 0;
      if (wet <= wetLo) continue;
      const docX = originX + (cx + 0.5) / fieldScale;
      const sx = Math.floor((docX - sourceOriginX) * sourceScale) - srcX0;
      if (sx < 0 || sx >= srcW) continue;
      const pxBase = (srcRow + sx) * 4;
      const a = data[pxBase + 3] ?? 0;
      if (a <= 0) continue;
      const alpha01 = a / 255;
      const odR = opticalDensityFromRgb(data[pxBase] ?? 255, alpha01, strength);
      const odG = opticalDensityFromRgb(data[pxBase + 1] ?? 255, alpha01, strength);
      const odB = opticalDensityFromRgb(data[pxBase + 2] ?? 255, alpha01, strength);
      if (odR < 0.002 && odG < 0.002 && odB < 0.002) continue;
      const t = clamp01((wet - wetLo) * invWetSpan);
      const weight = t * t * (3 - 2 * t);
      const base = cell * 4;
      const nextR = (fluid.pigment[base] ?? 0) + odR * weight;
      const nextG = (fluid.pigment[base + 1] ?? 0) + odG * weight;
      const nextB = (fluid.pigment[base + 2] ?? 0) + odB * weight;
      fluid.pigment[base] = nextR;
      fluid.pigment[base + 1] = nextG;
      fluid.pigment[base + 2] = nextB;
      const peak = Math.max(odR * weight, odG * weight, odB * weight);
      if (peak > maxOpticalDensity) maxOpticalDensity = peak;
      sampledCells += 1;
    }
  }

  if (sampledCells === 0) {
    return { status: "empty", sampledCells: 0, maxOpticalDensity: 0 };
  }
  session.revision += 1;
  return { status: "picked-up", sampledCells, maxOpticalDensity };
}

export interface StudioInkwashWaterPickupReplayResult {
  readonly upload: StudioWetInkTileUpload;
  readonly fieldDigest: string;
  readonly allocatedCells: number;
}

/**
 * 명시적 `sourceCanvas`가 주어진 물붓 획을 공유 워시 밖의 임시 유체 세션에서 1회
 * 실행해 비파괴 번짐 결과를 반환한다. 안료가 없거나 읽기 불가/예산 초과 시 `null`.
 */
export function runInkwashWaterPickupReplay(input: Readonly<{
  width: number;
  height: number;
  originX: number;
  originY: number;
  fieldScale: number;
  samples: readonly StudioInkwashFluidStrokeSample[];
  radius: number;
  wetnessLoad: number;
  bleed: number;
  dryingRate: number;
  chromaticSeparation: number;
  steps: number;
  commit: boolean;
  source: StudioInkWashWaterPickupSourceOptions;
}>): StudioInkwashWaterPickupReplayResult | null {
  if (
    !Number.isSafeInteger(input.width)
    || !Number.isSafeInteger(input.height)
    || input.width <= 0
    || input.height <= 0
    || input.width * input.height > STUDIO_INKWASH_WATER_PICKUP_MAX_CELLS
  ) {
    return null;
  }
  const session = createStudioInkwashFluidSession({
    width: input.width,
    height: input.height,
  });
  try {
    depositStudioInkwashFluidStroke(session, {
      tool: "water",
      samples: input.samples,
      radius: input.radius,
      pigmentLoad: 0,
      wetnessLoad: input.wetnessLoad,
    });
    const pickup = pickupStudioInkwashWaterFromSourceCanvas(session, {
      sourceCanvas: input.source.sourceCanvas,
      sourceOriginX: input.source.sourceOriginX,
      sourceOriginY: input.source.sourceOriginY,
      sourceScale: input.source.sourceScale,
      originX: input.originX,
      originY: input.originY,
      fieldScale: input.fieldScale,
    });
    if (pickup.status !== "picked-up") return null;
    if (input.steps > 0) {
      stepStudioInkwashFluid(
        session,
        input.steps,
        studioInkwashFluidStepParams({
          bleed: input.bleed,
          dryRate: input.dryingRate,
          chromaticSeparation: input.chromaticSeparation,
        }),
        { x0: 0, y0: 0, x1: session.fluid.width, y1: session.fluid.height },
      );
    }
    if (input.commit) fixStudioInkwashFluid(session);
    return {
      upload: resolveStudioInkwashFluidDisplay(session, {
        originX: input.originX,
        originY: input.originY,
      }),
      fieldDigest: studioInkwashFluidDigest(session),
      allocatedCells: session.fluid.width * session.fluid.height,
    };
  } finally {
    disposeStudioInkwashFluidSession(session);
  }
}
