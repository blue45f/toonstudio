import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  drawStudioWetLiveStroke,
  finishStudioWetLiveStrokes,
  prewarmStudioWetLiveHost,
  releaseStudioWetLiveViewers,
  resetStudioWetLiveHostForTests,
  settleStudioWetLiveStroke,
  studioWetLiveHostStats,
} from "./studio-wet-live-host";
import {
  installWetLiveTestCanvas,
  readWetLivePixel,
  WET_LIVE_TEST_BRUSHES,
  WET_LIVE_TEST_SEED,
  wetLiveLine,
  wetLiveMousePressures,
  wetLiveStrokeDabs,
} from "./studio-wet-live-stroke.test-support";
import { compositeStudioWetPaperRaster } from "./studio-wet-paper-composite";
import { createStudioWetPaperCanvasBake, studioWetPaperBakeHostStatsForTests } from "./studio-wet-paper-host";
import { normalizeStudioWetPaperBakeSettings } from "./studio-wet-paper-programs";
import { solveStudioWetPaperBakeUncached } from "./studio-wet-paper-solver";

import type { StudioWetLiveDraft, StudioWetLiveViewer } from "./studio-wet-live-host";
import type { WetLiveTestCanvas } from "./studio-wet-live-stroke.test-support";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";
import type { StudioWetPaperCanvasBake } from "./studio-wet-paper-host";
import type { StudioWetPaperBakeProgramId } from "./studio-wet-paper-program-ids";

const COLOR = "#2b4a7d";
const DRY = { brush: "ink-wash--dry-brush", programId: "chu-tai-dry-brush" } as const;
const MOXI = WET_LIVE_TEST_BRUSHES[0];
const LINE = wetLiveLine(120, 160, 330, 200);

let canvases: WetLiveTestCanvas[] = [];
beforeEach(async () => {
  resetStudioWetLiveHostForTests();
  await prewarmStudioWetLiveHost();
  canvases = installWetLiveTestCanvas();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});
afterEach(() => {
  resetStudioWetLiveHostForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function draftOf(programId: StudioWetPaperBakeProgramId, dabs: readonly WetPaperInputDab[], overrides: Partial<StudioWetLiveDraft> = {}): StudioWetLiveDraft {
  return {
    key: "stroke#0", programId, seed: WET_LIVE_TEST_SEED, color: COLOR, dabs, stableDabCount: dabs.length, generation: 1,
    copies: 1, ...overrides,
  };
}

function viewerOf(id = "viewer#0") {
  return { id, onChange: vi.fn(), onFrame: vi.fn() } satisfies StudioWetLiveViewer;
}

const alphaAt = (bake: StudioWetPaperCanvasBake | null, x: number, y: number): number =>
  readWetLivePixel(bake, canvases, x, y)[3] ?? 0;

/** 그림에서 잉크가 있는 픽셀의 넓이(문서 px²). */
function inkArea(bake: StudioWetPaperCanvasBake | null): number {
  const canvas = canvases.find((candidate) => Object.is(candidate, bake?.image));
  if (!bake || !canvas) return 0;
  let covered = 0;
  for (let at = 3; at < canvas.pixels.length; at += 4) if ((canvas.pixels[at] ?? 0) > 12) covered += 1;
  return covered * (bake.width / canvas.width) ** 2;
}

/** 그림에 앉은 잉크의 합(알파 × 넓이). */
function inkSum(bake: StudioWetPaperCanvasBake | null): number {
  const canvas = canvases.find((candidate) => Object.is(candidate, bake?.image));
  if (!bake || !canvas) return 0;
  let sum = 0;
  for (let at = 3; at < canvas.pixels.length; at += 4) sum += (canvas.pixels[at] ?? 0) / 255;
  return sum * (bake.width / canvas.width) ** 2;
}

/** 앉은 잉크의 무게 중심(가로, 문서 px). */
function inkCenterX(bake: StudioWetPaperCanvasBake | null): number {
  const canvas = canvases.find((candidate) => Object.is(candidate, bake?.image));
  if (!bake || !canvas) return Number.NaN;
  let sum = 0;
  let weighted = 0;
  for (let at = 3; at < canvas.pixels.length; at += 4) {
    const alpha = canvas.pixels[at] ?? 0;
    sum += alpha;
    weighted += alpha * (((at - 3) / 4) % canvas.width);
  }
  return bake.x + (weighted / sum + 0.5) * (bake.width / canvas.width);
}

/** 한 변 13px 네모의 평균 알파. 시험 캔버스는 가장 가까운 픽셀로 옮기므로, 눈금이 다르면 결의 가장자리가 한 줄씩 밀린다. */
function softAlphaAt(bake: StudioWetPaperCanvasBake | null, x: number, y: number): number {
  let sum = 0;
  for (let dy = -6; dy <= 6; dy += 1) for (let dx = -6; dx <= 6; dx += 1) sum += alphaAt(bake, x + dx, y + dy);
  return sum / 169;
}

/** 세로 한 줄의 알파. */
const readColumn = (bake: StudioWetPaperCanvasBake | null, x: number): number[] =>
  Array.from({ length: 70 }, (_, index) => alphaAt(bake, x, 100 + index * 2));

/** 보통 빠르기(16ms마다 dab 두세 개)로 긋는다. 놓을 때마다 `look`에 그림을 보인다. */
function drawSlowly(
  programId: StudioWetPaperBakeProgramId,
  dabs: readonly WetPaperInputDab[],
  look: (live: StudioWetPaperCanvasBake | null) => void = () => {},
): StudioWetPaperCanvasBake | null {
  const viewer = viewerOf();
  let live: StudioWetPaperCanvasBake | null = null;
  for (let count = 1; count < dabs.length + 3; count += 3) {
    const grown = dabs.slice(0, Math.min(count, dabs.length));
    live = drawStudioWetLiveStroke(draftOf(programId, grown), viewer);
    look(live);
    vi.advanceTimersByTime(16);
  }
  return live;
}

/** 정착 굽기가 같은 획에서 내는 최종 그림. */
function settledBake(programId: StudioWetPaperBakeProgramId, dabs: readonly WetPaperInputDab[], seed = WET_LIVE_TEST_SEED): StudioWetPaperCanvasBake {
  const settings = normalizeStudioWetPaperBakeSettings({ programId, seed, phase: "settled" });
  const result = settings && solveStudioWetPaperBakeUncached(dabs, settings);
  const raster = result && compositeStudioWetPaperRaster(result, COLOR);
  const bake = raster && createStudioWetPaperCanvasBake(raster);
  if (!bake) throw new Error("정착 굽기 그림이 없습니다.");
  return bake;
}

describe("그리는 동안", () => {
  it.each([...WET_LIVE_TEST_BRUSHES, DRY])("$brush: 첫 점을 놓는 바로 그 순간 그림이 나오고, 획이 자라면 이어 그린다", ({ brush, programId }) => {
    const dabs = wetLiveStrokeDabs(brush, 44, LINE);
    const viewer = viewerOf();
    const start = drawStudioWetLiveStroke({ ...draftOf(programId, dabs), dabs: dabs.slice(0, 5), stableDabCount: 4 }, viewer);
    expect(alphaAt(start, 122, 160)).toBeGreaterThan(60);
    expect(alphaAt(start, 300, 194)).toBe(0);
    const grown = drawStudioWetLiveStroke(draftOf(programId, dabs), viewer);
    // 이미 화면이 들고 있는 그림에 이어 그리므로, 받아 둔 그림도 새 내용을 보인다.
    expect(grown).toBe(start);
    expect(alphaAt(start, 122, 160)).toBeGreaterThan(60);
    expect(alphaAt(start, 300, 194)).toBeGreaterThan(20);
  });

  it.each(WET_LIVE_TEST_BRUSHES)("$brush: 펜을 멈추면 번지는 동안 화면을 다시 그리게 하고, 마르면 일을 멈춘다", ({ brush, programId }) => {
    const dabs = wetLiveStrokeDabs(brush, 44, LINE);
    const viewer = viewerOf();
    const live = drawStudioWetLiveStroke(draftOf(programId, dabs), viewer);
    const before = inkArea(live);
    vi.advanceTimersByTime(1_000);
    expect(inkArea(live)).toBeGreaterThan(before * 1.05);
    expect(viewer.onFrame.mock.calls.length).toBeGreaterThan(7);
    expect(viewer.onFrame.mock.calls.length).toBeLessThan(18);
    vi.advanceTimersByTime(9_000);
    expect(vi.getTimerCount()).toBe(0);
    const dried = viewer.onFrame.mock.calls.length;
    vi.advanceTimersByTime(2_000);
    expect(viewer.onFrame.mock.calls.length).toBe(dried);
    expect(viewer.onChange).not.toHaveBeenCalled();
  });

  describe.each([0.97, 0.1])("첫 점만 보통 필압이고 그 뒤로는 %s로 이어지는 획", (pressure) => {
    it.each(WET_LIVE_TEST_BRUSHES)("$brush: 떼고 마른 뒤 번진 넓이가 최종 그림과 맞는다", ({ brush, programId }) => {
      const dabs = wetLiveStrokeDabs(brush, 44, LINE, wetLiveMousePressures(LINE, pressure));
      const live = drawSlowly(programId, dabs);
      settleStudioWetLiveStroke(draftOf(programId, dabs), null, viewerOf());
      vi.advanceTimersByTime(12_000);
      const ratio = inkArea(live) / inkArea(settledBake(programId, dabs));
      expect(ratio).toBeGreaterThan(0.93);
      expect(ratio).toBeLessThan(1.07);
    });

    it("갈필: 결이 앉은 양이 최종 그림과 맞는다", () => {
      const dabs = wetLiveStrokeDabs(DRY.brush, 44, LINE, wetLiveMousePressures(LINE, pressure));
      const live = drawSlowly(DRY.programId, dabs);
      const ratio = inkSum(live) / inkSum(settledBake(DRY.programId, dabs));
      expect(ratio).toBeGreaterThan(0.93);
      expect(ratio).toBeLessThan(1.07);
    });
  });

  it.each([0.12, 0.92])("갈필: 한 번에 길게 그어 필압이 %s로 바뀌어도 먹이 앉은 자리가 최종 그림과 맞는다", (pressure) => {
    const points = [60, 160, 564, 164];
    const dabs = wetLiveStrokeDabs(DRY.brush, 24, points, [0.5, pressure]);
    const dot = wetLiveStrokeDabs(DRY.brush, 24, points.slice(0, 2), [0.5]);
    for (const seed of [101, 8_020, 15_939, 23_858]) {
      const draft = draftOf(DRY.programId, dabs, { seed });
      drawStudioWetLiveStroke({ ...draft, dabs: dot, stableDabCount: 0 }, viewerOf());
      // 포인터 표본이 하나 더 왔을 뿐이라 새 구간은 아직 모두 미리보기다.
      const live = drawStudioWetLiveStroke({ ...draft, stableDabCount: dot.length }, viewerOf());
      const final = settledBake(DRY.programId, dabs, seed);
      expect(Math.abs(inkCenterX(live) - inkCenterX(final))).toBeLessThan(2);
      expect(inkSum(live) / inkSum(final)).toBeCloseTo(1, 1);
      resetStudioWetLiveHostForTests();
    }
  });

  it("갈필: 자란 만큼 이어 그리는 동안에는 이미 그은 결의 눈금을 바꾸지 않는다", () => {
    const dabs = wetLiveStrokeDabs(DRY.brush, 44, LINE);
    const seen: string[] = [];
    let settledColumns: number[] | null = null;
    drawSlowly(DRY.programId, dabs, (live) => {
      const column = readColumn(live, 126);
      // 첫 자리에서 붓이 충분히 멀어진 뒤로는 그 자리의 결이 그대로다.
      if (seen.length > 14) {
        settledColumns ??= column;
        expect(column).toEqual(settledColumns);
      }
      seen.push(column.join());
    });
    expect(settledColumns).not.toBeNull();
  });

  it("필압이 오르며 굵기를 다시 맞추는 동안에도 그려 둔 먹이 줄거나 사라지지 않는다", () => {
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE, wetLiveMousePressures(LINE, 0.97));
    let picture: StudioWetPaperCanvasBake | null = null;
    let area = 0;
    drawSlowly(MOXI.programId, dabs, (live) => {
      picture ??= live;
      // 화면이 들고 있는 그림이 그대로 새 모습을 보인다.
      expect(live).toBe(picture);
      const next = inkArea(live);
      expect(next).toBeGreaterThan(area * 0.98);
      area = next;
    });
    expect(area).toBeGreaterThan(5_000);
  });

  it("이미 번진 획은 굵기가 달라져도 처음부터 다시 번지게 하지 않는다", () => {
    const pressures = Array.from({ length: LINE.length / 2 }, (_, index) => (index < LINE.length / 4 ? 0.2 : 1));
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE, pressures);
    const early = dabs.filter((dab) => dab.x < 200).length;
    const viewer = viewerOf();
    const live = drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs.slice(0, early)), viewer);
    vi.advanceTimersByTime(1_500);
    const before = readColumn(live, 150);
    drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs), viewer);
    expect(readColumn(live, 150)).toEqual(before);
  });

  it("포인터가 움직이는 동안에는 그 렌더가 그림을 보이므로 따로 다시 그리게 하지 않는다", () => {
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE);
    const viewer = viewerOf();
    for (let stable = 4; stable <= dabs.length; stable += 2) {
      drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs, { stableDabCount: stable }), viewer);
      vi.advanceTimersByTime(16);
    }
    expect(viewer.onFrame).not.toHaveBeenCalled();
  });

  it("화면을 다시 그리는 데 오래 걸리면 그 두 배를 쉬어 입력이 끼어들 틈을 남긴다", () => {
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE);
    const viewer = viewerOf();
    // 한 번 다시 그리는 데 40ms가 걸리는 무거운 원고.
    let spent = 0;
    const real = performance.now.bind(performance);
    const spy = vi.spyOn(performance, "now").mockImplementation(() => real() + spent);
    viewer.onFrame.mockImplementation(() => { spent += 40; });
    drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs), viewer);
    vi.advanceTimersByTime(2_000);
    spy.mockRestore();
    expect(viewer.onFrame.mock.calls.length).toBeGreaterThan(8);
    expect(spent / (2_000 + spent)).toBeLessThan(0.36);
  });

  it("한 번에 오래 붙들지 않고 나눠 일한다", () => {
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE);
    drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs), viewerOf());
    // 시계를 볼 때마다 3ms가 지난 것처럼 만들어, 한 조각이 몇 단위에서 멈추는지 센다.
    let clock = performance.now();
    let reads = 0;
    const spy = vi.spyOn(performance, "now").mockImplementation(() => { reads += 1; clock += 3; return clock; });
    vi.advanceTimersToNextTimer();
    spy.mockRestore();
    expect(reads).toBeGreaterThan(1);
    expect(reads).toBeLessThan(12);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("계획을 처음부터 다시 세우거나 시드·색이 달라지면 옛 잉크를 쓰지 않는다", () => {
    const far = wetLiveStrokeDabs(MOXI.brush, 44, wetLiveLine(120, 400, 300, 400));
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE);
    for (const change of [{ generation: 2 }, { seed: 77 }, { color: "#7d2b2b" }] as const) {
      drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs), viewerOf());
      const next = drawStudioWetLiveStroke(draftOf(MOXI.programId, far, change), viewerOf());
      expect(alphaAt(next, 200, 175), JSON.stringify(change)).toBe(0);
      expect(alphaAt(next, 200, 400), JSON.stringify(change)).toBeGreaterThan(60);
      resetStudioWetLiveHostForTests();
    }
  });

  it("다룰 수 없는 입력은 그리지 않고 하던 일도 버린다", () => {
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE);
    for (const change of [{ dabs: [], stableDabCount: 0 }, { seed: Number.NaN }, { color: "rgba(0,0,0,0.4)" }, { color: "#ffffff" }]) {
      drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs), viewerOf());
      expect(drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs, change), viewerOf()), JSON.stringify(change)).toBeNull();
      expect(studioWetLiveHostStats(), JSON.stringify(change)).toMatchObject({ sessions: 0 });
    }
  });

  it("대칭 획이 너무 많으면 몇 개만 번지게 하지 않고 모두 기본 워시로 둔다", () => {
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE);
    const draw = (copies: number) => Array.from({ length: copies }, (_, index) =>
      drawStudioWetLiveStroke(draftOf(MOXI.programId, dabs, { key: `stroke#${index}`, copies }), viewerOf(`viewer#${index}`)));
    expect(draw(4).every((bake) => bake !== null)).toBe(true);
    resetStudioWetLiveHostForTests();
    expect(draw(5).every((bake) => bake === null)).toBe(true);
  });
});

describe("획이 끝난 뒤", () => {
  /** 획을 반쯤 그리다 뗀 상태로 만든다. */
  function lift({ brush, programId }: { brush: string; programId: StudioWetPaperBakeProgramId }, points = LINE) {
    const dabs = wetLiveStrokeDabs(brush, 44, points);
    const draft = draftOf(programId, dabs);
    const half = Math.floor(dabs.length / 2);
    const live = drawStudioWetLiveStroke({ ...draft, dabs: dabs.slice(0, half + 1), stableDabCount: half }, viewerOf("draft#0"));
    if (!live) throw new Error("라이브 그림이 없습니다.");
    return { dabs, draft, live };
  }

  it.each([...WET_LIVE_TEST_BRUSHES, DRY])("$brush: 커밋된 획이 라이브 그림을 이어받아 남은 dab을 놓는다", (lane) => {
    const { draft, live } = lift(lane);
    expect(alphaAt(live, 318, 198)).toBe(0);
    const viewer = viewerOf("commit#0");
    expect(settleStudioWetLiveStroke(draft, null, viewer)).toBe(live);
    expect(alphaAt(live, 318, 198)).toBeGreaterThan(20);
    releaseStudioWetLiveViewers("draft");
    vi.advanceTimersByTime(3_000);
    expect(settleStudioWetLiveStroke(draft, null, viewer)).toBe(live);
  });

  it("최종 그림이 준비돼도 마를 때까지 번지다가 서서히 바뀌고, 끝나면 최종 그림을 그대로 준다", () => {
    const { dabs, draft, live } = lift(MOXI);
    const final = settledBake(MOXI.programId, dabs);
    const viewer = viewerOf("commit#0");
    settleStudioWetLiveStroke(draft, null, viewer);
    releaseStudioWetLiveViewers("draft");
    vi.advanceTimersByTime(500);
    expect(settleStudioWetLiveStroke(draft, final, viewer)).toBe(live);
    const area = inkArea(live);
    vi.advanceTimersByTime(600);
    expect(inkArea(live)).toBeGreaterThan(area);
    expect(viewer.onChange).not.toHaveBeenCalled();
    // 2.5초를 넘기지 않고 최종 그림으로 넘어가기 시작한다.
    vi.advanceTimersByTime(2_600);
    expect(viewer.onChange).toHaveBeenCalledTimes(1);
    expect(settleStudioWetLiveStroke(draft, final, viewer)).toBe(final);
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("바뀌는 동안 그림이 옅어졌다 돌아오지 않는다", () => {
    const { dabs, draft, live } = lift(DRY);
    const final = settledBake(DRY.programId, dabs);
    const viewer = viewerOf("commit#0");
    settleStudioWetLiveStroke(draft, final, viewer);
    releaseStudioWetLiveViewers("draft");
    const probes = Array.from({ length: 40 }, (_, index) => ({ x: 130 + index * 4.6, y: 162 + index * 0.9 }));
    const from = probes.map(({ x, y }) => softAlphaAt(live, x, y));
    const to = probes.map(({ x, y }) => softAlphaAt(final, x, y));
    const least = Math.min(inkSum(live), inkSum(final));
    let seen = 0;
    for (let elapsed = 0; elapsed < 900 && viewer.onChange.mock.calls.length === 0; elapsed += 60) {
      vi.advanceTimersByTime(60);
      if (viewer.onChange.mock.calls.length > 0) break;
      seen += 1;
      expect(inkSum(live)).toBeGreaterThan(least * 0.99);
      for (const [index, { x, y }] of probes.entries()) {
        const now = softAlphaAt(live, x, y);
        expect(now).toBeGreaterThanOrEqual(Math.min(from[index] ?? 0, to[index] ?? 0) - 6);
        expect(now).toBeLessThanOrEqual(Math.max(from[index] ?? 0, to[index] ?? 0) + 6);
      }
    }
    expect(seen).toBeGreaterThan(4);
    // 마지막 장면은 최종 그림과 거의 같아 넘겨줄 때 튀지 않는다.
    for (const [index, { x, y }] of probes.entries()) expect(Math.abs(softAlphaAt(live, x, y) - (to[index] ?? 0))).toBeLessThan(6);
  });

  it("저장된 원고를 열 때는 새로 번지게 하지 않는다", () => {
    const dabs = wetLiveStrokeDabs(MOXI.brush, 44, LINE);
    const draft = draftOf(MOXI.programId, dabs);
    expect(settleStudioWetLiveStroke(draft, null, viewerOf())).toBeNull();
    const final = settledBake(MOXI.programId, dabs);
    expect(settleStudioWetLiveStroke(draft, final, viewerOf())).toBe(final);
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("커밋된 획이 그리던 획과 다르면(모양·색·시드) 라이브 그림을 내려놓는다", () => {
    for (const change of [{ dabs: wetLiveStrokeDabs(MOXI.brush, 44, wetLiveLine(120, 300, 330, 340)) }, { color: "#7d2b2b" }, { seed: 77 }]) {
      const { draft } = lift(MOXI);
      expect(settleStudioWetLiveStroke({ ...draft, ...change }, null, viewerOf("commit#0")), JSON.stringify(Object.keys(change))).toBeNull();
      expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 });
    }
  });

  it("보는 화면이 잠깐 끊겨도 이어받고, 아무도 이어받지 않으면 버린다", () => {
    const { draft, live } = lift(MOXI);
    releaseStudioWetLiveViewers("draft");
    vi.advanceTimersByTime(500);
    const viewer = viewerOf("commit#0");
    expect(settleStudioWetLiveStroke(draft, null, viewer)).toBe(live);
    releaseStudioWetLiveViewers("commit");
    vi.advanceTimersByTime(3_000);
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 0 });
    expect(vi.getTimerCount()).toBe(0);
    expect(viewer.onChange).not.toHaveBeenCalled();
    expect(viewer.onFrame).not.toHaveBeenCalled();
  });

  it("한 화면이 떠나도 다른 화면에는 계속 알린다", () => {
    const { draft } = lift(MOXI);
    const gone = viewerOf("gone#0");
    const kept = viewerOf("kept#0");
    settleStudioWetLiveStroke(draft, null, gone);
    settleStudioWetLiveStroke(draft, null, kept);
    releaseStudioWetLiveViewers("draft");
    releaseStudioWetLiveViewers("gone");
    vi.advanceTimersByTime(600);
    expect(gone.onFrame).not.toHaveBeenCalled();
    expect(kept.onFrame.mock.calls.length).toBeGreaterThan(3);
  });

  it("떠난 화면과 이름이 같은 새 화면이 오면 새 화면에만 알린다", () => {
    const { draft } = lift(MOXI);
    const gone = viewerOf("commit#0");
    const next = viewerOf("commit#0");
    settleStudioWetLiveStroke(draft, null, gone);
    releaseStudioWetLiveViewers("draft");
    releaseStudioWetLiveViewers("commit");
    settleStudioWetLiveStroke(draft, null, next);
    vi.advanceTimersByTime(600);
    finishStudioWetLiveStrokes();
    expect(gone.onFrame).not.toHaveBeenCalled();
    expect(gone.onChange).not.toHaveBeenCalled();
    expect(next.onFrame.mock.calls.length).toBeGreaterThan(3);
    expect(next.onChange).toHaveBeenCalledTimes(1);
  });

  it("캡처가 기다리면 커밋된 획의 라이브 그림을 바로 끝내고, 그리는 획은 그대로 둔다", () => {
    const { draft } = lift(MOXI);
    const viewer = viewerOf("commit#0");
    settleStudioWetLiveStroke(draft, null, viewer);
    const drawing = viewerOf("drawing#0");
    const active = { ...draft, key: "other#0" };
    const live = drawStudioWetLiveStroke(active, drawing);
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 2, settling: 1 });
    finishStudioWetLiveStrokes();
    expect(viewer.onChange).toHaveBeenCalledTimes(1);
    expect(drawing.onChange).not.toHaveBeenCalled();
    expect(studioWetLiveHostStats()).toMatchObject({ sessions: 1, settling: 0 });
    expect(settleStudioWetLiveStroke(draft, null, viewer)).toBeNull();
    expect(drawStudioWetLiveStroke(active, drawing)).toBe(live);
  });

  it("획을 빠르게 많이 그으면 오래된 것부터 최종 그림에 넘기고, 화면이 들고 있던 그림은 지우지 않는다", () => {
    const viewers = Array.from({ length: 12 }, (_, index) => {
      const dabs = wetLiveStrokeDabs(MOXI.brush, 20, wetLiveLine(60, 40 + index * 30, 160, 40 + index * 30));
      const draft = draftOf(MOXI.programId, dabs, { key: `hatch-${index}#0` });
      const viewer = viewerOf(`hatch-${index}#0`);
      const live = drawStudioWetLiveStroke(draft, viewer);
      settleStudioWetLiveStroke(draft, null, viewer);
      return { viewer, live, y: 40 + index * 30 };
    });
    expect(studioWetLiveHostStats().sessions).toBeLessThanOrEqual(8);
    // 렌더 중에 불리므로 그 자리에서 알리지 않고 다음 조각에서 알린다.
    expect(viewers[0]?.viewer.onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(viewers[0]?.viewer.onChange).toHaveBeenCalledTimes(1);
    expect(viewers[11]?.viewer.onChange).not.toHaveBeenCalled();
    expect(alphaAt(viewers[0]?.live ?? null, 110, viewers[0]?.y ?? 0)).toBeGreaterThan(60);
  });

  it("최종 굽기의 캐시에는 아무것도 쓰지 않는다", () => {
    const { draft } = lift(DRY);
    settleStudioWetLiveStroke(draft, null, viewerOf("commit#0"));
    vi.advanceTimersByTime(1_000);
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ entries: 0, pendingSolves: 0, pendingComposites: 0 });
  });
});
