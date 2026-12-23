import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioDryLiveStroke } from "./studio-dry-live-stroke";
import { createStudioWetLiveSpread } from "./studio-wet-live-spread";
import {
  installWetLiveTestCanvas,
  readWetLiveInk,
  readWetLivePixel,
  WET_LIVE_TEST_BRUSHES,
  WET_LIVE_TEST_SEED,
  wetLiveLine,
  wetLiveMeanCoreRadius,
  wetLiveStrokeDabs,
} from "./studio-wet-live-stroke.test-support";
import { createStudioWetLiveSurface } from "./studio-wet-live-surface";
import { compositeStudioWetPaperRaster } from "./studio-wet-paper-composite";
import { normalizeStudioWetPaperBakeSettings } from "./studio-wet-paper-programs";
import { createWetPaperSolve, finishWetPaperSolve } from "./studio-wet-paper-solver";
import { createWetPaperState } from "./studio-wet-paper-state";

import type { StudioWetLiveSource } from "./studio-wet-live-ink";
import type { StudioWetLiveSpread } from "./studio-wet-live-spread";
import type { WetLiveTestCanvas } from "./studio-wet-live-stroke.test-support";
import type { StudioWetLiveSurface } from "./studio-wet-live-surface";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";
import type { StudioWetPaperBakeProgramId } from "./studio-wet-paper-program-ids";

const COLOR = "#2b4a7d";
const LINE = wetLiveLine(120, 160, 330, 200);

let canvases: WetLiveTestCanvas[] = [];
beforeEach(() => { canvases = installWetLiveTestCanvas(); });
afterEach(() => { vi.unstubAllGlobals(); });

function open(programId: StudioWetPaperBakeProgramId, dabs: readonly WetPaperInputDab[]): { spread: StudioWetLiveSpread; surface: StudioWetLiveSurface } {
  const surface = createStudioWetLiveSurface(COLOR);
  const spread = createStudioWetLiveSpread({ programId, coreRadiusPx: wetLiveMeanCoreRadius(dabs) });
  if (!surface || !spread) throw new Error("라이브 표면이 없습니다.");
  return { spread, surface };
}

const alphaAt = (surface: StudioWetLiveSurface, x: number, y: number): number =>
  readWetLivePixel(surface.bake(), canvases, x, y)[3] ?? 0;

describe("그리는 획의 라이브 표면", () => {
  function compareWithSettled(brush: string, programId: StudioWetPaperBakeProgramId, width: number) {
    const dabs = wetLiveStrokeDabs(brush, width, wetLiveLine(120, 160, 120 + width * 5, 160 + width));
    const { spread, surface } = open(programId, dabs);
    spread.deposit(dabs, 0, dabs.length);
    for (let index = 0; index < 12; index += 1) spread.step();
    return paintBoth(spread, surface, dabs, programId, width);
  }

  /** 같은 상태를 라이브 표면과 정착 합성으로 그려 정착 합성의 픽셀마다 견준다(알파 차이의 평균은 잉크가 있는 픽셀만). */
  function paintBoth(
    source: StudioWetLiveSource, surface: StudioWetLiveSurface, dabs: readonly WetPaperInputDab[],
    programId: StudioWetPaperBakeProgramId, width: number,
  ) {
    surface.mark(source);
    const painted = surface.paint(source);
    // 라이브가 들고 있는 셀을 정착 굽기의 상태로 옮겨 정착 굽기의 마감과 합성을 거친다.
    const box = { x0: 0, y0: 0, x1: width * 8 + 200, y1: width * 4 + 400 };
    const ink = readWetLiveInk(source, box);
    const state = createWetPaperState({
      width: ink.columns, height: ink.rows, cells: ink.columns * ink.rows,
      tilesX: Math.ceil(ink.columns / 4), tilesY: Math.ceil(ink.rows / 4),
      originXPx: ink.originXPx, originYPx: ink.originYPx, cellPx: source.cellPx,
    });
    state.dep.set(ink.density);
    state.wetMax.set(ink.wet);
    state.pigmentIn = ink.total;
    const settings = normalizeStudioWetPaperBakeSettings({ programId, seed: WET_LIVE_TEST_SEED, phase: "settled" });
    const solve = settings && createWetPaperSolve(dabs, settings);
    const result = solve && finishWetPaperSolve({ ...solve, state });
    const raster = result && compositeStudioWetPaperRaster(result, COLOR);
    if (!raster) throw new Error("비교할 정착 합성이 없습니다.");
    let inked = 0;
    let worst = 0;
    let alphaGap = 0;
    for (let y = 0; y < raster.height; y += 1) {
      for (let x = 0; x < raster.width; x += 1) {
        const at = (y * raster.width + x) * 4;
        const live = readWetLivePixel(
          surface.bake(), canvases,
          raster.originXPx + (x + 0.5) * raster.pixelPx, raster.originYPx + (y + 0.5) * raster.pixelPx,
        );
        for (let channel = 0; channel < 4; channel += 1) {
          worst = Math.max(worst, Math.abs((live[channel] ?? 0) - (raster.rgba[at + channel] ?? 0)));
        }
        if ((raster.rgba[at + 3] ?? 0) === 0) continue;
        inked += 1;
        alphaGap += Math.abs((live[3] ?? 0) - (raster.rgba[at + 3] ?? 0));
      }
    }
    return { painted, inked, worst, alphaGap: alphaGap / inked };
  }

  it.each(WET_LIVE_TEST_BRUSHES)("$brush 의 같은 상태를 정착 합성과 같은 그림으로 그린다", ({ brush, programId }) => {
    const { inked, worst } = compareWithSettled(brush, programId, 44);
    expect(inked).toBeGreaterThan(5_000);
    expect(worst).toBeLessThanOrEqual(1);
  });

  it("갈필: 셀 눈금이 문서 원점에서 시작하지 않아도 정착 합성과 같은 자리에 같은 그림을 그린다", () => {
    const dabs = wetLiveStrokeDabs("ink-wash--dry-brush", 44, LINE);
    const surface = createStudioWetLiveSurface(COLOR);
    const stroke = createStudioDryLiveStroke({ seed: WET_LIVE_TEST_SEED, dabs });
    if (!surface || !stroke) throw new Error("라이브 표면이 없습니다.");
    expect(Math.abs((stroke.originXPx / stroke.cellPx) % 1)).toBeGreaterThan(0.05);
    stroke.place(dabs, dabs.length);
    const { inked, worst } = paintBoth(stroke, surface, dabs, "chu-tai-dry-brush", 44);
    expect(inked).toBeGreaterThan(3_000);
    expect(worst).toBeLessThanOrEqual(1);
  });

  it("굵은 붓은 픽셀을 키워 그릴 양을 묶고, 그림은 정착 합성과 거의 같다", () => {
    const thin = compareWithSettled("ink-wash--moxi-bake", "moxi-sumi-dispersion", 44);
    const thick = compareWithSettled("ink-wash--moxi-bake", "moxi-sumi-dispersion", 300);
    // 획의 넓이는 46배지만 그릴 픽셀은 열 배를 넘지 않는다.
    expect(thick.painted).toBeLessThan(thin.painted * 10);
    expect(thick.alphaGap).toBeLessThan(6);
  });

  it("새로 놓은 자리만 다시 그린다", () => {
    const dabs = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, wetLiveLine(120, 160, 620, 160));
    const { spread, surface } = open("moxi-sumi-dispersion", dabs);
    spread.deposit(dabs, 0, dabs.length - 6);
    surface.mark(spread);
    const whole = surface.paint(spread);
    spread.deposit(dabs, dabs.length - 6, dabs.length);
    surface.mark(spread);
    const tip = surface.paint(spread);
    expect(tip).toBeGreaterThan(0);
    expect(tip).toBeLessThan(whole / 3);
    expect(surface.paint(spread)).toBe(0);
    expect(alphaAt(surface, 610, 160)).toBeGreaterThan(100);
    expect(alphaAt(surface, 200, 160)).toBeGreaterThan(100);
  });

  it("픽셀 예산을 넘으면 남은 블록을 다음 차례에 그린다", () => {
    const dabs = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, LINE);
    const { spread, surface } = open("moxi-sumi-dispersion", dabs);
    spread.deposit(dabs, 0, dabs.length);
    surface.mark(spread);
    const waiting = surface.pending();
    expect(surface.paint(spread, 1)).toBeGreaterThan(0);
    expect(surface.pending()).toBeGreaterThan(waiting / 2);
    expect(surface.pending()).toBeLessThan(waiting);
    while (surface.pending() > 0) surface.paint(spread, 1);
    expect(alphaAt(surface, 320, 198)).toBeGreaterThan(100);
  });

  it("펜 끝 자리는 밀린 차례와 예산에 상관없이 바로 그린다", () => {
    const dabs = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, wetLiveLine(120, 160, 620, 160));
    const { spread, surface } = open("moxi-sumi-dispersion", dabs);
    spread.deposit(dabs, 0, dabs.length - 6);
    surface.mark(spread);
    spread.deposit(dabs, dabs.length - 6, dabs.length);
    surface.mark(spread, true);
    surface.paint(spread, 0);
    expect(alphaAt(surface, 612, 160)).toBeGreaterThan(100);
    expect(alphaAt(surface, 200, 160)).toBe(0);
    expect(surface.pending()).toBeGreaterThan(0);
  });

  it("창이 옮겨 가도 떠난 자리의 그림이 이음매 없이 남는다", () => {
    const brush = "watercolor--granulating-bake";
    const points = wetLiveLine(60, 60, 1_560, 1_500);
    const dabs = wetLiveStrokeDabs(brush, 24, points);
    const { spread, surface } = open("curtis-granulating-wash", dabs);
    for (let index = 0; index < dabs.length; index += 5) {
      spread.deposit(dabs, index, Math.min(dabs.length, index + 5));
      surface.mark(spread);
      surface.paint(spread);
    }
    // 획의 폭이 계산 창 상한(한 변 512셀)을 넘으므로 시작 자리는 이미 창 밖이다.
    expect(1_500 / spread.cellPx).toBeGreaterThan(512);
    // 획 중심선을 따라 끊기거나 옅어진 자리가 없다.
    const alphas: number[] = [];
    for (let t = 0.02; t < 0.98; t += 0.002) alphas.push(alphaAt(surface, 60 + 1_500 * t, 60 + 1_440 * t));
    const middle = [...alphas].sort((a, b) => a - b)[Math.floor(alphas.length / 2)] ?? 0;
    expect(middle).toBeGreaterThan(80);
    expect(Math.min(...alphas)).toBeGreaterThan(middle * 0.45);
  });

  it("떠난 자리에 다시 그으면 남은 잉크 위에 더 진하게 쌓인다", () => {
    const brush = "watercolor--curtis-bake";
    const away = wetLiveLine(60, 60, 1_300, 1_300);
    const back = wetLiveLine(1_300, 1_300, 60, 60);
    const once = wetLiveStrokeDabs(brush, 24, away);
    const twice = wetLiveStrokeDabs(brush, 24, [...away, ...back.slice(2)]);
    const single = open("curtis-watercolor-backrun", once);
    single.spread.deposit(once, 0, once.length);
    single.surface.mark(single.spread);
    single.surface.paint(single.spread);
    const double = open("curtis-watercolor-backrun", twice);
    double.spread.deposit(twice, 0, twice.length);
    double.surface.mark(double.spread);
    double.surface.paint(double.spread);
    const at = [90, 120, 150, 180];
    const lighter = at.map((x) => alphaAt(single.surface, x, x));
    const darker = at.map((x) => alphaAt(double.surface, x, x));
    for (const [index, alpha] of lighter.entries()) expect(darker[index]).toBeGreaterThan(alpha + 20);
  });

  it("굽기가 다루지 않는 색에는 표면을 만들지 않는다", () => {
    expect(createStudioWetLiveSurface("rgba(20, 40, 60, 0.4)")).toBeNull();
    expect(createStudioWetLiveSurface("#ffffff")).toBeNull();
    expect(createStudioWetLiveSurface(COLOR)?.bake()).toBeNull();
  });
});
