/** 시험용: 제품 수채 플래너와 레인 재질로 만든 실제 dab 계획, 그리고 픽셀을 되읽을 수 있는 작은 캔버스. */
import { vi } from "vitest";

import { DEFAULT_STUDIO_CAUSAL_WATERCOLOR_MAX_DABS, planCausalWatercolorBrushDabs } from "../../workspace/causal-watercolor-brush";
import {
  applyStudioBrushAliasWatercolorMaterial,
  mapStudioBrushAliasPressureSamples,
  resolveStudioBrushAliasWatercolorPlanSettings,
} from "../studio-brush-alias-profile";
import { watercolorBrushSeedFromKey } from "../studio-watercolor-brush";

import type { StudioWetLiveSource } from "./studio-wet-live-ink";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";

export const WET_LIVE_TEST_BRUSHES = [
  { brush: "ink-wash--moxi-bake", programId: "moxi-sumi-dispersion" },
  { brush: "watercolor--curtis-bake", programId: "curtis-watercolor-backrun" },
  { brush: "watercolor--granulating-bake", programId: "curtis-granulating-wash" },
] as const;

export const WET_LIVE_TEST_SEED = watercolorBrushSeedFromKey("wet-live-test");

/** 획을 끝낸 플래너 dab(재질 적용 전). `pressures`를 주지 않으면 필압이 일정한 획이다. */
export function wetLiveCommitDabs(
  brush: string,
  width: number,
  points: readonly number[],
  pressures?: readonly number[],
): readonly WetPaperInputDab[] {
  const settings = resolveStudioBrushAliasWatercolorPlanSettings(brush, width);
  const count = Math.floor(points.length / 2);
  return planCausalWatercolorBrushDabs({
    points: [...points],
    pressures: mapStudioBrushAliasPressureSamples(brush, pressures, count, 0.55),
    ...settings,
    seed: WET_LIVE_TEST_SEED,
    maxDabs: DEFAULT_STUDIO_CAUSAL_WATERCOLOR_MAX_DABS,
  }, true);
}

/** 같은 획의 확정 dab(레인 재질 적용). */
export function wetLiveStrokeDabs(
  brush: string,
  width: number,
  points: readonly number[],
  pressures?: readonly number[],
): readonly WetPaperInputDab[] {
  const dabs = wetLiveCommitDabs(brush, width, points, pressures);
  return applyStudioBrushAliasWatercolorMaterial(brush, dabs, WET_LIVE_TEST_SEED, "settled");
}

/** 마우스 획의 필압: 첫 점은 언제나 보통 필압이고, 그 뒤는 속도에서 나온 값이 이어진다. */
export function wetLiveMousePressures(points: readonly number[], pressure: number): number[] {
  return Array.from({ length: points.length / 2 }, (_, index) => (index === 0 ? 0.5 : pressure));
}

/** 곧은 획의 표본(약 6px 간격). */
export function wetLiveLine(x0: number, y0: number, x1: number, y1: number): number[] {
  const steps = Math.max(1, Math.round(Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2) / 6));
  return Array.from({ length: steps + 1 }, (_, index) => [
    x0 + ((x1 - x0) * index) / steps,
    y0 + ((y1 - y0) * index) / steps,
  ]).flat();
}

/** core dab 반지름의 평균(px). */
export function wetLiveMeanCoreRadius(dabs: readonly WetPaperInputDab[]): number {
  const core = dabs.filter((dab) => dab.role === "core");
  return core.reduce((sum, dab) => sum + dab.radius, 0) / Math.max(1, core.length);
}

export interface WetLiveBox { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }

export interface WetLiveInkSample {
  readonly columns: number;
  readonly rows: number;
  /** 첫 셀 왼쪽 위 모서리의 문서 좌표. */
  readonly originXPx: number;
  readonly originYPx: number;
  readonly density: Float32Array;
  readonly wet: Uint8Array;
  /** 광학 밀도의 합과 덮인 셀 수(정착 굽기와 같은 판정). */
  readonly total: number;
  readonly covered: number;
  at(x: number, y: number): number;
}

/** 문서 좌표 상자 안의 잉크. */
export function readWetLiveInk(source: StudioWetLiveSource, box: WetLiveBox): WetLiveInkSample {
  const column = (x: number) => (x - source.originXPx) / source.cellPx;
  const row = (y: number) => (y - source.originYPx) / source.cellPx;
  const cellX = Math.floor(column(box.x0));
  const cellY = Math.floor(row(box.y0));
  const columns = Math.ceil(column(box.x1)) - cellX;
  const rows = Math.ceil(row(box.y1)) - cellY;
  const density = new Float32Array(columns * rows);
  const wet = new Uint8Array(columns * rows);
  source.readCells(cellX, cellY, columns, rows, density, wet);
  let total = 0;
  let covered = 0;
  for (const [index, value] of density.entries()) {
    total += value;
    if (value > 0.015 || wet[index] === 1) covered += 1;
  }
  return {
    columns, rows, originXPx: source.originXPx + cellX * source.cellPx, originYPx: source.originYPx + cellY * source.cellPx,
    density, wet, total, covered,
    at: (x, y) => density[(Math.floor(row(y)) - cellY) * columns + Math.floor(column(x)) - cellX] ?? 0,
  };
}

/**
 * RGBA 픽셀을 그대로 들고 있는 시험 캔버스. 제품이 쓰는 것만 안다: `putImageData`, 확대·축소 `drawImage`(가장 가까운
 * 픽셀), `fillRect`, 그리고 `source-over`·`lighter`·`destination-out` 합성과 `globalAlpha`.
 */
export interface WetLiveTestCanvas {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  puts: number;
}

/** 픽셀 하나를 합성한다. 곱하지 않은 8비트 색을 곱한 색으로 바꿔 섞고 되돌린다. */
function blendPixel(target: Uint8ClampedArray, at: number, source: readonly number[], operation: string, opacity: number): void {
  const before = (target[at + 3] ?? 0) / 255;
  const alpha = ((source[3] ?? 0) / 255) * opacity;
  const keep = operation === "lighter" ? 1 : 1 - alpha;
  const after = operation === "destination-out" ? before * keep : Math.min(1, before * keep + alpha);
  for (let channel = 0; channel < 3; channel += 1) {
    const kept = (target[at + channel] ?? 0) * before * keep;
    const added = operation === "destination-out" ? 0 : (source[channel] ?? 0) * alpha;
    target[at + channel] = after > 0 ? (kept + added) / after : 0;
  }
  target[at + 3] = after * 255;
}

/** 문서가 없는 Node 환경에 시험 캔버스만 만드는 문서를 꽂는다. */
export function installWetLiveTestCanvas(): WetLiveTestCanvas[] {
  const canvases: WetLiveTestCanvas[] = [];
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = createWetLiveTestCanvas();
      canvases.push(canvas);
      return canvas;
    },
  });
  return canvases;
}

export function createWetLiveTestCanvas(): WetLiveTestCanvas & { getContext(): unknown } {
  let pixels = new Uint8ClampedArray(0);
  const size = { width: 0, height: 0 };
  const resize = () => { pixels = new Uint8ClampedArray(size.width * size.height * 4); };
  const each = (dx: number, dy: number, dw: number, dh: number, paint: (at: number, u: number, v: number) => void) => {
    for (let y = Math.max(0, Math.round(dy)); y < Math.min(size.height, Math.round(dy + dh)); y += 1) {
      for (let x = Math.max(0, Math.round(dx)); x < Math.min(size.width, Math.round(dx + dw)); x += 1) {
        paint((y * size.width + x) * 4, (x + 0.5 - dx) / dw, (y + 0.5 - dy) / dh);
      }
    }
  };
  const context = {
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: (image: { data: Uint8ClampedArray; width: number; height: number }, dx: number, dy: number) => {
      canvas.puts += 1;
      each(dx, dy, image.width, image.height, (at, u, v) => {
        const from = (Math.floor(v * image.height) * image.width + Math.floor(u * image.width)) * 4;
        pixels.set(image.data.subarray(from, from + 4), at);
      });
    },
    drawImage: (source: WetLiveTestCanvas, dx: number, dy: number, dw = source.width, dh = source.height) => {
      const { globalAlpha, globalCompositeOperation } = context;
      each(dx, dy, dw, dh, (at, u, v) => {
        const from = (Math.min(source.height - 1, Math.floor(v * source.height)) * source.width
          + Math.min(source.width - 1, Math.floor(u * source.width))) * 4;
        const pixel = source.pixels.subarray(from, from + 4);
        // 빈 자리에 그대로 옮길 때는 반올림 없이 같은 값이어야 한다.
        if (globalAlpha === 1 && globalCompositeOperation === "source-over" && pixels[at + 3] === 0) pixels.set(pixel, at);
        else blendPixel(pixels, at, [...pixel], globalCompositeOperation, globalAlpha);
      });
    },
    fillRect: (dx: number, dy: number, dw: number, dh: number) => {
      const { globalAlpha, globalCompositeOperation } = context;
      each(dx, dy, dw, dh, (at) => blendPixel(pixels, at, [0, 0, 0, 255], globalCompositeOperation, globalAlpha));
    },
  };
  const canvas = {
    get width() { return size.width; },
    set width(value: number) { size.width = value; resize(); },
    get height() { return size.height; },
    set height(value: number) { size.height = value; resize(); },
    get pixels() { return pixels; },
    puts: 0,
    getContext: () => context,
  };
  return canvas;
}

/** 문서 좌표의 RGBA. 캔버스 밖은 투명이다. */
export function readWetLivePixel(
  bake: { readonly image: unknown; readonly x: number; readonly y: number; readonly width: number } | null,
  canvases: readonly WetLiveTestCanvas[],
  x: number,
  y: number,
): readonly number[] {
  const canvas = canvases.find((candidate) => Object.is(candidate, bake?.image));
  if (!bake || !canvas) return [0, 0, 0, 0];
  const pixelPx = bake.width / canvas.width;
  const px = Math.floor((x - bake.x) / pixelPx);
  const py = Math.floor((y - bake.y) / pixelPx);
  if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return [0, 0, 0, 0];
  const at = (py * canvas.width + px) * 4;
  return [...canvas.pixels.subarray(at, at + 4)];
}
