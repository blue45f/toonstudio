import { describe, expect, it } from "vitest";

import { createStudioDryLiveStroke } from "./studio-dry-live-stroke";
import { applyWetPaperDepositEvent, buildWetPaperDepositEvents } from "./studio-wet-paper-deposit";
import { readWetLiveInk, WET_LIVE_TEST_SEED, wetLiveLine, wetLiveStrokeDabs } from "./studio-wet-live-stroke.test-support";
import { createWetPaperTileFiller } from "./studio-wet-paper-paper";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";
import { createWetPaperState, planWetPaperGrid, WET_PAPER_TILE } from "./studio-wet-paper-state";

import type { StudioDryLiveStroke } from "./studio-dry-live-stroke";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";

const BRUSH = "ink-wash--dry-brush";
const PROGRAM = STUDIO_WET_PAPER_BAKE_PROGRAMS["chu-tai-dry-brush"];
const BOX = { x0: 0, y0: 0, x1: 640, y1: 320 };
const LINE_X0 = 100;
const LINE_X1 = 560;
const LINE = wetLiveLine(LINE_X0, 120, LINE_X1, 200);

/** `dabs`까지 그었을 때 눈금을 잡은 획. */
function strokeOf(dabs: readonly WetPaperInputDab[]): StudioDryLiveStroke {
  const stroke = createStudioDryLiveStroke({ seed: WET_LIVE_TEST_SEED, dabs });
  if (!stroke) throw new Error("갈필 획이 없습니다.");
  return stroke;
}

/** 굵기·농도·간격이 고른 획. */
function evenDabs(count: number, radius: number, spacing: number, dirX: number, dirY: number): WetPaperInputDab[] {
  return Array.from({ length: count }, (_, index) => ({
    x: 300 + index * spacing * dirX, y: 160 + index * spacing * dirY, radius, opacity: 0.66, role: "core" as const,
  }));
}

function depositEvents(dabs: readonly WetPaperInputDab[]) {
  const events = buildWetPaperDepositEvents(dabs, PROGRAM, 40, WET_LIVE_TEST_SEED);
  if (!events) throw new Error("침착 이벤트가 없습니다.");
  return events;
}

/** 정착 굽기의 침착 함수로 라이브와 같은 눈금에 전부 놓고(물 스텝 없음), 라이브와 자리마다 견준다. */
function compareWithSettled(stroke: StudioDryLiveStroke, dabs: readonly WetPaperInputDab[]) {
  const live = readWetLiveInk(stroke, BOX);
  const tilesX = Math.ceil(live.columns / WET_PAPER_TILE);
  const tilesY = Math.ceil(live.rows / WET_PAPER_TILE);
  const width = tilesX * WET_PAPER_TILE;
  const cells = width * tilesY * WET_PAPER_TILE;
  const state = createWetPaperState({
    width, height: tilesY * WET_PAPER_TILE, cells, tilesX, tilesY,
    originXPx: live.originXPx, originYPx: live.originYPx, cellPx: stroke.cellPx,
  });
  const events = depositEvents(dabs);
  const fillPaper = createWetPaperTileFiller(PROGRAM.sheet);
  for (let index = 0; index < events.count; index += 1) {
    applyWetPaperDepositEvent(state, events, index, PROGRAM, fillPaper, { bristle: 0, tuft: 0 });
  }
  let total = 0;
  let worst = 0;
  let off = 0;
  const sections = Array.from({ length: 5 }, () => ({ live: 0, settled: 0 }));
  for (let y = 0; y < live.rows; y += 1) {
    for (let x = 0; x < live.columns; x += 1) {
      const at = y * width + x;
      const expected = [at, cells + at].reduce((sum, i) => sum + (state.gCur[i] ?? 0) + (state.dep[i] ?? 0), 0);
      const placed = live.density[y * live.columns + x] ?? 0;
      const section = sections[Math.floor(((live.originXPx + x * stroke.cellPx - LINE_X0) / (LINE_X1 - LINE_X0)) * sections.length)];
      if (section) {
        section.live += placed;
        section.settled += expected;
      }
      total += expected;
      off += Math.abs(placed - expected);
      worst = Math.max(worst, Math.abs(placed - expected));
    }
  }
  return {
    total, worst, inkRatio: live.total / total,
    /** 자리마다 다른 양의 합 ÷ 정착 굽기가 놓는 양. */
    mismatch: off / total,
    /** 획을 다섯 토막으로 나눠, 토막마다 다른 양 ÷ 정착 굽기가 획에 놓는 양. */
    sectionGaps: sections.map((section) => Math.abs(section.live - section.settled) / total),
  };
}

/** 필압이 획을 따라 변하는 획. 빠르게 그으면 표본이 둘뿐이고 그 사이를 이어 간다. */
const CHANGING = [
  { name: "빠르게 그으며 힘을 뺀 획", points: [LINE_X0, 160, LINE_X1, 164], pressures: [0.5, 0.12] },
  { name: "빠르게 그으며 힘을 준 획", points: [LINE_X0, 160, LINE_X1, 164], pressures: [0.5, 0.92] },
  ...[
    { name: "점점 세게 누른 획", at: (t: number) => 0.15 + 0.8 * t },
    { name: "점점 살살 누른 획", at: (t: number) => 0.95 - 0.8 * t },
    { name: "세게 눌렀다 놓은 획", at: (t: number) => 0.2 + 0.75 * Math.sin(Math.PI * t) },
  ].map(({ name, at }) => ({
    name, points: LINE, pressures: LINE.filter((_, index) => index % 2 === 0).map((x) => at((x - LINE_X0) / (LINE_X1 - LINE_X0))),
  })),
];

describe("그리는 갈필", () => {
  it.each([
    { name: "가로로 긋는 붓", radius: 18, spacing: 4.4, dir: [1, 0] },
    { name: "비스듬히 거꾸로 긋는 붓", radius: 18, spacing: 4.4, dir: [-0.8, 0.6] },
    { name: "셀보다 가는 붓", radius: 0.8, spacing: 0.4, dir: [0.6, 0.8] },
  ])("$name: 정착 굽기의 침착과 같은 자리에 같은 양을 놓는다", ({ radius, spacing, dir }) => {
    const dabs = evenDabs(40, radius, spacing, dir[0] ?? 1, dir[1] ?? 0);
    const stroke = strokeOf(dabs);
    stroke.place(dabs, dabs.length);
    const { total, worst } = compareWithSettled(stroke, dabs);
    expect(total).toBeGreaterThan(5);
    expect(worst).toBeLessThan(1e-4);
  });

  it.each(CHANGING)("$name: 한 번에 그은 획은 정착 굽기가 잡을 눈금에 같은 결로 앉는다", ({ points, pressures }) => {
    const dabs = wetLiveStrokeDabs(BRUSH, 24, points, pressures);
    const stroke = strokeOf(dabs);
    stroke.place(dabs, dabs.length);
    expect(planWetPaperGrid(depositEvents(dabs).extent, PROGRAM.cellsAcross)).toMatchObject({
      cellPx: stroke.cellPx, originXPx: stroke.originXPx, originYPx: stroke.originYPx,
    });
    expect(compareWithSettled(stroke, dabs).mismatch).toBeLessThan(0.01);
  });

  it.each(CHANGING)("$name: 조금씩 그으면 지나간 자리의 결은 그대로 두고, 토막마다 놓은 먹 양은 정착 굽기에서 크게 벗어나지 않는다", ({ points, pressures }) => {
    const dabs = wetLiveStrokeDabs(BRUSH, 24, points, pressures);
    const share = Math.ceil(dabs.length / 24);
    const stroke = strokeOf(dabs.slice(0, share));
    for (let stable = share; stable < dabs.length + share; stable += share) {
      const passed = (dabs[Math.max(0, Math.min(stable, dabs.length) - share * 5)]?.x ?? 0) - 48;
      stroke.place(dabs.slice(0, stable), stable);
      let touched = Infinity;
      stroke.drainChangedTiles((tileX) => { touched = Math.min(touched, stroke.originXPx + (tileX + 1) * WET_PAPER_TILE * stroke.cellPx); });
      expect(touched).toBeGreaterThan(passed);
    }
    for (const gap of compareWithSettled(stroke, dabs).sectionGaps) expect(gap).toBeLessThan(0.07);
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
      stroke.drainChangedTiles((tileX) => columns.push(stroke.originXPx + tileX * WET_PAPER_TILE * stroke.cellPx));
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
    const { inkRatio } = compareWithSettled(stroke, dabs);
    expect(inkRatio).toBeGreaterThan(0.98);
    expect(inkRatio).toBeLessThan(1.02);
  });

  it("망가진 dab은 건너뛰고, 굵기가 없으면 다루지 않는다", () => {
    const stroke = strokeOf(evenDabs(4, 10, 3, 1, 0));
    stroke.place([{ x: Number.NaN, y: 1, radius: 4, opacity: 1, role: "core" }], 1);
    expect(readWetLiveInk(stroke, BOX).total).toBe(0);
    const halo = evenDabs(3, 10, 3, 1, 0).map((dab) => ({ ...dab, role: "diffuse" as const }));
    for (const dabs of [[], halo, [{ x: Number.NaN, y: 1, radius: 4, opacity: 1, role: "core" as const }]]) {
      expect(createStudioDryLiveStroke({ seed: 1, dabs })).toBeNull();
    }
  });
});
