import { describe, expect, it } from "vitest";

import { createStudioWetLiveSpread } from "./studio-wet-live-spread";
import {
  readWetLiveInk,
  WET_LIVE_TEST_BRUSHES,
  WET_LIVE_TEST_SEED,
  wetLiveLine,
  wetLiveMeanCoreRadius,
  wetLiveStrokeDabs,
} from "./studio-wet-live-stroke.test-support";
import { WET_PAPER_TILE } from "./studio-wet-paper-state";
import { normalizeStudioWetPaperBakeSettings, STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";
import { solveStudioWetPaperBakeUncached } from "./studio-wet-paper-solver";

import type { StudioWetLiveSpread } from "./studio-wet-live-spread";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";
import type { StudioWetPaperBakeProgramId } from "./studio-wet-paper-program-ids";

const MOXI = "moxi-sumi-dispersion";
const LINE = wetLiveLine(120, 160, 420, 170);

function spreadOf(programId: StudioWetPaperBakeProgramId, dabs: readonly WetPaperInputDab[]): StudioWetLiveSpread {
  const spread = createStudioWetLiveSpread({ programId, coreRadiusPx: wetLiveMeanCoreRadius(dabs) });
  if (!spread) throw new Error("시뮬레이션이 없습니다.");
  return spread;
}

const BOX = { x0: 40, y0: 60, x1: 500, y1: 270 };
const inkOf = (spread: StudioWetLiveSpread) => readWetLiveInk(spread, BOX);

/** 지난번 뒤로 바뀐 타일의 문서 x 좌표. */
function changedColumns(spread: StudioWetLiveSpread): number[] {
  const columns: number[] = [];
  spread.drainChangedTiles((tileX) => columns.push(tileX * WET_PAPER_TILE * spread.cellPx));
  return columns;
}

/** 정착 굽기에서 눈에 보이는(알파 약 5% 이상) 넓이와 안료 총량(px² 단위). */
function settledInk(programId: StudioWetPaperBakeProgramId, dabs: readonly WetPaperInputDab[]): { visible: number; total: number } {
  const settings = normalizeStudioWetPaperBakeSettings({ programId, seed: WET_LIVE_TEST_SEED, phase: "settled" });
  const baked = settings && solveStudioWetPaperBakeUncached(dabs, settings);
  if (!baked) throw new Error("정착 결과가 없습니다.");
  const cell = baked.cellPx ** 2;
  return { visible: baked.density.filter((density) => density > 0.05).length * cell, total: baked.ledger.pigmentOut * cell };
}

function liveInk(spread: StudioWetLiveSpread): { visible: number; total: number } {
  const ink = readWetLiveInk(spread, { x0: 0, y0: 0, x1: 900, y1: 400 });
  const cell = spread.cellPx ** 2;
  return { visible: ink.density.filter((density) => density > 0.05).length * cell, total: ink.total * cell };
}

/** `perStep`개씩 놓으며 한 스텝씩 흘린다(펜 빠르기). */
function draw(spread: StudioWetLiveSpread, dabs: readonly WetPaperInputDab[], perStep: number): void {
  for (let from = 0; from < dabs.length; from += perStep) {
    spread.deposit(dabs, from, Math.min(dabs.length, from + perStep));
    spread.step();
  }
}

describe("그리는 동안 번지는 젖은 획", () => {
  it.each(WET_LIVE_TEST_BRUSHES)("$brush 는 놓는 즉시 붓 자리에 잉크가 있고, 흘리면 바깥으로 번진다", ({ brush, programId }) => {
    const dabs = wetLiveStrokeDabs(brush, 44, LINE);
    const spread = spreadOf(programId, dabs);
    spread.deposit(dabs, 0, dabs.length);
    const before = inkOf(spread);
    expect(before.at(270, 165)).toBeGreaterThan(0.3);
    for (let index = 0; index < 40; index += 1) spread.step();
    const after = inkOf(spread);
    expect(after.covered).toBeGreaterThan(before.covered * 1.1);
    // 번져도 안료 총량은 그대로다.
    expect(after.total).toBeGreaterThan(before.total * 0.999);
    expect(after.total).toBeLessThan(before.total * 1.001);
  });

  it("펜 끝이 나아가는 동안 먼저 그은 자리가 이미 번져 있다", () => {
    const dabs = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, LINE);
    const spread = spreadOf(MOXI, dabs);
    const half = Math.floor(dabs.length / 2);
    draw(spread, dabs.slice(0, half), 1);
    const early = inkOf(spread);
    // 획 시작 자리의 위쪽 바깥(붓 반지름 밖)에 먹이 나와 있다.
    const outside = 165 - wetLiveMeanCoreRadius(dabs) - 6;
    const start = Math.max(...[130, 140, 150].map((x) => early.at(x, outside)));
    expect(start).toBeGreaterThan(0.02);
  });

  it.each(WET_LIVE_TEST_BRUSHES)("$brush 의 먹 양은 펜 빠르기에 따라 달라지지 않는다", ({ brush, programId }) => {
    const dabs = wetLiveStrokeDabs(brush, 44, LINE);
    const slow = spreadOf(programId, dabs);
    draw(slow, dabs, 1);
    const fast = spreadOf(programId, dabs);
    draw(fast, dabs, 24);
    expect(inkOf(slow).total / inkOf(fast).total).toBeGreaterThan(0.97);
    expect(inkOf(slow).total / inkOf(fast).total).toBeLessThan(1.03);
  });

  it.each(WET_LIVE_TEST_BRUSHES)("$brush 의 먹 양과 번진 넓이는 정착 굽기와 비슷하다", ({ brush, programId }) => {
    const dabs = wetLiveStrokeDabs(brush, 44, LINE);
    const spread = spreadOf(programId, dabs);
    draw(spread, dabs, 4);
    while (spread.step());
    const settings = normalizeStudioWetPaperBakeSettings({ programId, seed: WET_LIVE_TEST_SEED, phase: "settled" });
    const baked = settings && solveStudioWetPaperBakeUncached(dabs, settings);
    if (!baked) throw new Error("정착 결과가 없습니다.");
    const live = inkOf(spread);
    const cell = (spread.cellPx / baked.cellPx) ** 2;
    const bakedCovered = baked.coverage.reduce((sum, value) => sum + value, 0);
    // 정착 굽기에만 있는 획 끝 물웅덩이의 안료를 뺀 총량과 비교한다.
    expect(live.total * cell / baked.ledger.pigmentOut).toBeGreaterThan(0.85);
    expect(live.total * cell / baked.ledger.pigmentOut).toBeLessThan(1.1);
    expect(live.covered * cell / bakedCovered).toBeGreaterThan(0.75);
    expect(live.covered * cell / bakedCovered).toBeLessThan(1.25);
  });

  describe.each(WET_LIVE_TEST_BRUSHES)("$brush: 붓을 뗀 뒤", ({ brush, programId }) => {
    it.each([24, 60, 120, 240, 480])("%spx 획의 번진 넓이와 안료 양이 정착 굽기와 맞는다", (length) => {
      const dabs = wetLiveStrokeDabs(brush, 44, wetLiveLine(200, 200, 200 + length, 200));
      const settled = settledInk(programId, dabs);
      for (const perStep of [4, 24]) {
        const spread = spreadOf(programId, dabs);
        draw(spread, dabs, perStep);
        spread.lift(dabs);
        while (spread.step());
        const live = liveInk(spread);
        expect(live.visible / settled.visible, `${perStep}개씩`).toBeGreaterThan(0.88);
        expect(live.visible / settled.visible, `${perStep}개씩`).toBeLessThan(1.12);
        expect(live.total / settled.total, `${perStep}개씩`).toBeGreaterThan(0.9);
        expect(live.total / settled.total, `${perStep}개씩`).toBeLessThan(1.1);
      }
    });

    it("아주 천천히 그어도 후광이 자꾸 젖어 더 넓게 번지지 않는다", () => {
      const points = wetLiveLine(120, 160, 600, 190);
      const dabs = wetLiveStrokeDabs(brush, 44, points, points.map(() => 0.97));
      const spread = spreadOf(programId, dabs);
      // 초당 80px쯤: 한 자리(core와 후광)를 놓을 때마다 세 스텝씩 흐른다.
      const cores = dabs.filter((dab) => dab.role === "core").length;
      for (let from = 0; from < dabs.length; from += dabs.length / cores) {
        spread.deposit(dabs, Math.round(from), Math.round(from + dabs.length / cores));
        for (let step = 0; step < 3; step += 1) spread.step();
      }
      spread.lift(dabs);
      while (spread.step());
      const ratio = liveInk(spread).visible / settledInk(programId, dabs).visible;
      expect(ratio).toBeGreaterThan(0.9);
      expect(ratio).toBeLessThan(1.07);
    });

    it("정착 굽기가 끝나는 때가 지나면 곧 마른다", () => {
      const dabs = wetLiveStrokeDabs(brush, 44, LINE);
      const spread = spreadOf(programId, dabs);
      draw(spread, dabs, 6);
      spread.lift(dabs);
      let steps = 0;
      while (spread.step() && steps < 1_000) steps += 1;
      expect(steps).toBeLessThan(STUDIO_WET_PAPER_BAKE_PROGRAMS[programId].steps * 1.25);
    });
  });

  it("수채 붓은 다 마른 뒤에 떼도 획 끝에 물이 고였다 번지고, 먹 붓은 번질 물이 고이지 않는다", () => {
    const beyond = (spread: StudioWetLiveSpread) => readWetLiveInk(spread, { x0: 420, y0: 120, x1: 480, y1: 220 }).total;
    for (const [brush, programId, pools] of [
      ["watercolor--curtis-bake", "curtis-watercolor-backrun", true],
      ["watercolor--granulating-bake", "curtis-granulating-wash", true],
      ["ink-wash--moxi-bake", MOXI, false],
    ] as const) {
      const dabs = wetLiveStrokeDabs(brush, 44, LINE);
      const spread = spreadOf(programId, dabs);
      draw(spread, dabs, 6);
      while (spread.step());
      const before = beyond(spread);
      spread.lift(dabs);
      // 붓을 뗀 바로 그 순간이 아니라, 끝이 마르기 시작할 무렵에 고인다.
      spread.step();
      expect(beyond(spread) / before, brush).toBeCloseTo(1, 1);
      while (spread.step());
      if (pools) expect(beyond(spread) / before, brush).toBeGreaterThan(1.4);
      else expect(beyond(spread) / before, brush).toBeLessThan(1.1);
    }
  });

  it("멀리 갔다가 다시 지나간 자리는 더 진하고, 한 번에 지나가는 동안에는 겹쳐 쌓지 않는다", () => {
    const there = wetLiveLine(120, 160, 420, 160);
    const back = wetLiveLine(420, 160, 120, 160);
    const once = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, there);
    const twice = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, [...there, ...back.slice(2)]);
    const single = spreadOf(MOXI, once);
    single.deposit(once, 0, once.length);
    const double = spreadOf(MOXI, twice);
    double.deposit(twice, 0, twice.length);
    expect(inkOf(double).at(270, 160)).toBeGreaterThan(inkOf(single).at(270, 160) * 1.7);
    expect(inkOf(double).at(270, 160)).toBeLessThan(inkOf(single).at(270, 160) * 2.3);
    // dab 간격(약 6px)보다 붓이 훨씬 넓어 수십 번 겹치지만, 한 번 지나간 자리는 dab 하나의 밀도를 넘지 않는다.
    const densest = Math.max(...once.filter((dab) => dab.role === "core").map((dab) => -Math.log(1 - Math.min(0.95, dab.opacity))));
    expect(inkOf(single).at(270, 160)).toBeLessThan(densest * 1.3);
  });

  it("먼저 그은 자리부터 마르고, 다 마르면 더 계산하지 않는다", () => {
    const dabs = wetLiveStrokeDabs("watercolor--curtis-bake", 40, LINE);
    const spread = spreadOf("curtis-watercolor-backrun", dabs);
    const half = Math.floor(dabs.length / 2);
    spread.deposit(dabs, 0, half);
    for (let index = 0; index < 60; index += 1) spread.step();
    spread.deposit(dabs, half, dabs.length);
    for (let index = 0; index < 4; index += 1) spread.step();
    changedColumns(spread);
    spread.step();
    // 한 스텝에 계산한(= 아직 젖은) 타일만 바뀐다.
    const columns = changedColumns(spread);
    const between = (from: number, to: number) => columns.filter((x) => x >= from && x <= to).length;
    expect(between(360, 420)).toBeGreaterThan(10);
    expect(between(120, 180)).toBeLessThan(between(360, 420) / 2);
    let steps = 0;
    while (spread.step() && steps < 1_000) steps += 1;
    expect(steps).toBeLessThan(64 * 2);
    changedColumns(spread);
    expect(spread.step()).toBe(false);
    expect(changedColumns(spread)).toEqual([]);
  });

  it("새로 놓은 자리와 흐른 자리만 바뀌었다고 알린다", () => {
    const dabs = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, LINE);
    const spread = spreadOf(MOXI, dabs);
    spread.deposit(dabs, 0, dabs.length);
    while (spread.step());
    changedColumns(spread);
    expect(changedColumns(spread)).toEqual([]);
    spread.deposit(dabs, 0, 1);
    const touched = changedColumns(spread);
    expect(touched.length).toBeGreaterThan(0);
    expect(Math.max(...touched)).toBeLessThan(120 + 30);
  });

  it("먹 붓은 후광에 물도 먹도 주지 않으므로 붓이 닿지 않은 타일은 깨우지 않는다", () => {
    const dabs = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, LINE);
    const spread = spreadOf(MOXI, dabs);
    const halo = dabs.find((dab) => dab.role !== "core");
    if (!halo) throw new Error("후광 dab이 없습니다.");
    spread.deposit([halo], 0, 1);
    expect(changedColumns(spread)).toEqual([]);
    const washed = wetLiveStrokeDabs("watercolor--curtis-bake", 44, LINE);
    const wash = spreadOf("curtis-watercolor-backrun", washed);
    wash.deposit(washed.filter((dab) => dab.role !== "core").slice(0, 1), 0, 1);
    expect(changedColumns(wash).length).toBeGreaterThan(0);
  });

  it("계산 창을 벗어날 만큼 길게 그어도 지나온 자리의 잉크가 그대로 남는다", () => {
    // 창 상한(한 변 512셀)을 넘는 긴 대각선 획.
    const dabs = wetLiveStrokeDabs("watercolor--granulating-bake", 24, wetLiveLine(40, 40, 1_500, 1_460));
    const spread = spreadOf("curtis-granulating-wash", dabs);
    const start = { x0: 0, y0: 0, x1: 160, y1: 160 };
    let early: number | null = null;
    for (let index = 0; index < dabs.length; index += 4) {
      spread.deposit(dabs, index, Math.min(dabs.length, index + 4));
      spread.step();
      // 시작 자리가 마를 만큼 지났을 때의 먹 양.
      if (early === null && index > 240) early = readWetLiveInk(spread, start).total;
    }
    expect(early).toBeGreaterThan(10);
    expect(readWetLiveInk(spread, start).total).toBeCloseTo(early ?? 0, 2);
    // 획이 끝난 자리에도 잉크가 있다.
    expect(readWetLiveInk(spread, { x0: 1_440, y0: 1_400, x1: 1_520, y1: 1_480 }).at(1_480, 1_440)).toBeGreaterThan(0.2);
  });

  it("떠난 자리에 다시 그으면 남은 잉크에 더해진다", () => {
    const away = wetLiveLine(60, 60, 1_300, 1_300);
    const back = wetLiveLine(1_300, 1_300, 60, 60);
    const brush = "watercolor--curtis-bake";
    const once = wetLiveStrokeDabs(brush, 24, away);
    const twice = wetLiveStrokeDabs(brush, 24, [...away, ...back.slice(2)]);
    const box = { x0: 80, y0: 80, x1: 200, y1: 200 };
    const [single, double] = [once, twice].map((dabs) => {
      const spread = spreadOf("curtis-watercolor-backrun", dabs);
      spread.deposit(dabs, 0, dabs.length);
      return readWetLiveInk(spread, box).total;
    });
    expect(double).toBeGreaterThan((single ?? 0) * 1.7);
    expect(double).toBeLessThan((single ?? 0) * 2.3);
  });

  it("한 번 찍은 점도 둥글게 잉크가 놓이고, 셀보다 가는 붓과 망가진 dab은 다루지 않는다", () => {
    const tap = wetLiveStrokeDabs("ink-wash--moxi-bake", 44, [200, 200]);
    const spread = spreadOf(MOXI, tap);
    spread.deposit(tap, 0, tap.length);
    const ink = inkOf(spread);
    const radius = wetLiveMeanCoreRadius(tap) * 0.5;
    expect(ink.at(200, 200)).toBeGreaterThan(0.2);
    for (const [dx, dy] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius]] as const) {
      expect(ink.at(200 + dx, 200 + dy)).toBeGreaterThan(ink.at(200, 200) * 0.8);
    }
    expect(createStudioWetLiveSpread({ programId: MOXI, coreRadiusPx: 0.4 })).toBeNull();
    expect(createStudioWetLiveSpread({ programId: MOXI, coreRadiusPx: Number.NaN })).toBeNull();
    const broken = spreadOf(MOXI, tap);
    broken.deposit([{ x: Number.NaN, y: 3, radius: 8, opacity: 0.5, role: "core" }], 0, 1);
    expect(changedColumns(broken)).toEqual([]);
    expect(broken.step()).toBe(false);
  });
});
