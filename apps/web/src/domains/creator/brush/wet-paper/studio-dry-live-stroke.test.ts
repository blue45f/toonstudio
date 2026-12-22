import { describe, expect, it } from "vitest";

import { createStudioDryLiveStroke } from "./studio-dry-live-stroke";
import { applyWetPaperDepositEvent, buildWetPaperDepositEvents } from "./studio-wet-paper-deposit";
import {
  readWetLiveInk,
  WET_LIVE_TEST_SEED,
  wetLiveLine,
  wetLiveMeanCoreRadius,
  wetLiveStrokeDabs,
} from "./studio-wet-live-stroke.test-support";
import { wetLiveWindowGrid } from "./studio-wet-live-window";
import { createWetPaperTileFiller } from "./studio-wet-paper-paper";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";
import { createWetPaperState, WET_PAPER_TILE } from "./studio-wet-paper-state";

import type { StudioDryLiveStroke } from "./studio-dry-live-stroke";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";

const BRUSH = "ink-wash--dry-brush";
const PROGRAM = STUDIO_WET_PAPER_BAKE_PROGRAMS["chu-tai-dry-brush"];
const BOX = { x0: 0, y0: 0, x1: 640, y1: 320 };
const LINE = wetLiveLine(100, 120, 560, 200);

function strokeOf(dabs: readonly WetPaperInputDab[], coreOpacity = 0.66): StudioDryLiveStroke {
  const stroke = createStudioDryLiveStroke({
    seed: WET_LIVE_TEST_SEED, coreRadiusPx: wetLiveMeanCoreRadius(dabs), coreOpacity,
  });
  if (!stroke) throw new Error("갈필 획이 없습니다.");
  return stroke;
}

/** 굵기·농도·간격이 고른 획. 평균으로 정하는 값이 라이브와 정착에서 같아진다. */
function evenDabs(count: number, radius: number, spacing: number, dirX: number, dirY: number): WetPaperInputDab[] {
  return Array.from({ length: count }, (_, index) => ({
    x: 300 + index * spacing * dirX, y: 160 + index * spacing * dirY, radius, opacity: 0.66, role: "core" as const,
  }));
}

/** 정착 굽기의 침착 함수로 같은 눈금에 전부 놓은 밀도(물 스텝 없음). */
function settledDeposit(dabs: readonly WetPaperInputDab[], cellPx: number): { columns: number; density: Float32Array } {
  const events = buildWetPaperDepositEvents(dabs, PROGRAM, 40, WET_LIVE_TEST_SEED);
  if (!events) throw new Error("침착 이벤트가 없습니다.");
  const tiles = (px: number) => Math.ceil(px / cellPx / WET_PAPER_TILE);
  const state = createWetPaperState(wetLiveWindowGrid({ tileX: 0, tileY: 0, tilesX: tiles(BOX.x1), tilesY: tiles(BOX.y1) }, cellPx));
  const fillPaper = createWetPaperTileFiller(PROGRAM.sheet);
  for (let index = 0; index < events.count; index += 1) {
    applyWetPaperDepositEvent(state, events, index, PROGRAM, fillPaper, { bristle: 0, tuft: 0 });
  }
  const { cells, width } = state.grid;
  return {
    columns: width,
    density: Float32Array.from({ length: cells }, (_, i) =>
      [0, cells].reduce((sum, base) => sum + (state.gCur[base + i] ?? 0) + (state.dep[base + i] ?? 0), 0)),
  };
}

describe("그리는 갈필", () => {
  it.each([
    { name: "가로로 긋는 붓", radius: 18, spacing: 4.4, dir: [1, 0] },
    { name: "비스듬히 거꾸로 긋는 붓", radius: 18, spacing: 4.4, dir: [-0.8, 0.6] },
    { name: "셀보다 가는 붓", radius: 0.8, spacing: 0.4, dir: [0.6, 0.8] },
  ])("$name: 정착 굽기의 침착과 같은 자리에 같은 양을 놓는다", ({ radius, spacing, dir }) => {
    const dabs = evenDabs(40, radius, spacing, dir[0] ?? 1, dir[1] ?? 0);
    const stroke = strokeOf(dabs);
    stroke.place(dabs, dabs.length);
    const live = readWetLiveInk(stroke, BOX);
    const settled = settledDeposit(dabs, stroke.cellPx);
    let worst = 0;
    let total = 0;
    for (let y = 0; y < live.rows; y += 1) {
      for (let x = 0; x < live.columns; x += 1) {
        const expected = settled.density[y * settled.columns + x] ?? 0;
        total += expected;
        worst = Math.max(worst, Math.abs((live.density[y * live.columns + x] ?? 0) - expected));
      }
    }
    expect(total).toBeGreaterThan(5);
    expect(worst).toBeLessThan(1e-4);
  });

  it("늘어난 만큼만 놓아도, 미리보기 끝점이 흔들려도, 한 번에 놓은 것과 같다", () => {
    const dabs = wetLiveStrokeDabs(BRUSH, 44, LINE);
    const whole = strokeOf(dabs);
    whole.place(dabs, dabs.length);
    const grown = strokeOf(dabs);
    for (let stable = 1; stable < dabs.length; stable += 3) {
      // 뒤의 두 dab은 아직 바뀔 수 있는 미리보기다. 자리를 조금씩 비틀어 준다.
      const tail = dabs.slice(stable, stable + 2).map((dab) => ({ ...dab, x: dab.x + 3, y: dab.y - 2 }));
      grown.place([...dabs.slice(0, stable), ...tail], stable);
    }
    grown.place(dabs, dabs.length);
    const [expected, actual] = [whole, grown].map((stroke) => readWetLiveInk(stroke, BOX));
    expect(expected?.total).toBeGreaterThan(100);
    expect(actual?.density).toEqual(expected?.density);
    expect(actual?.wet).toEqual(expected?.wet);
  });

  it("획이 자라도 끝에서 먼 자리는 건드리지 않는다", () => {
    const dabs = wetLiveStrokeDabs(BRUSH, 44, LINE);
    const stroke = strokeOf(dabs);
    const drain = () => {
      const columns: number[] = [];
      stroke.drainChangedTiles((tileX) => columns.push(tileX * WET_PAPER_TILE * stroke.cellPx));
      return columns;
    };
    const cores = dabs.filter((dab) => dab.role === "core").length;
    const step = Math.max(2, Math.round((dabs.length / cores) * 2));
    stroke.place(dabs, dabs.length - step);
    expect(Math.min(...drain())).toBeLessThan(100);
    stroke.place(dabs, dabs.length);
    const touched = drain();
    expect(touched.length).toBeGreaterThan(0);
    // 붓 지름의 두 배보다 뒤쪽은 그대로다.
    expect(Math.min(...touched)).toBeGreaterThan(560 - 44 * 2.5);
    expect(drain()).toEqual([]);
  });

  it("미리보기 끝점은 다음 차례에 걷어낸다", () => {
    const dabs = wetLiveStrokeDabs(BRUSH, 44, LINE);
    const half = Math.floor(dabs.length / 2);
    const stroke = strokeOf(dabs);
    stroke.place(dabs, half);
    const ahead = readWetLiveInk(stroke, BOX).at(540, 197);
    stroke.place(dabs.slice(0, half), half);
    const box = { x0: 480, y0: 150, x1: 600, y1: 240 };
    expect(ahead).toBeGreaterThan(0);
    expect(readWetLiveInk(stroke, box).total).toBe(0);
  });

  it.each([
    { name: "보통 필압", scale: 1 },
    { name: "내내 약한 필압", scale: 0.45 },
  ])("$name: 먹 양이 정착 굽기의 침착과 비슷하다", ({ scale }) => {
    const dabs = wetLiveStrokeDabs(BRUSH, 44, LINE).map((dab) => ({ ...dab, opacity: dab.opacity * scale }));
    const stroke = strokeOf(dabs);
    stroke.place(dabs, dabs.length);
    const settled = settledDeposit(dabs, stroke.cellPx).density.reduce((sum, value) => sum + value, 0);
    const live = readWetLiveInk(stroke, BOX).total;
    expect(live / settled).toBeGreaterThan(0.9);
    expect(live / settled).toBeLessThan(1.05);
  });

  it("망가진 dab은 건너뛰고, 굵기가 없으면 다루지 않는다", () => {
    const stroke = strokeOf(evenDabs(4, 10, 3, 1, 0));
    stroke.place([{ x: Number.NaN, y: 1, radius: 4, opacity: 1, role: "core" }], 1);
    expect(readWetLiveInk(stroke, BOX).total).toBe(0);
    expect(createStudioDryLiveStroke({ seed: 1, coreRadiusPx: 0, coreOpacity: 0.6 })).toBeNull();
    expect(createStudioDryLiveStroke({ seed: 1, coreRadiusPx: Number.NaN, coreOpacity: 0.6 })).toBeNull();
  });
});
