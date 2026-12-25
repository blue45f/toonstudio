/**
 * 가져온 브러시처럼 도장 자리와 끝 가늘기를 획 전체 길이로 정하는 브러시를, 그리는 동안과 펜을 뗀 순간에 확인한다.
 * 기준은 언제나 문서에 남는 획의 자국(`studioCommittedMarks`)이다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { attachedRenderer, SURFACE } from "./studio-live-dynamic-brush-overlay.fixture";
import { studioAbrBytes } from "../__fixtures__/studio-abr-bytes.test-support";
import { grayPng, studioBrushsetBytes } from "../__fixtures__/studio-brushset-bytes.test-support";
import { studioCommittedMarks, studioStraightPoints } from "../__fixtures__/studio-catalog-stroke.test-support";
import {
  DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS,
  normalizeStudioBrushDynamicsSettings,
  studioBrushDynamicsSettingsForBrushId,
  type StudioBrushDynamicsSettings,
} from "../brush/studio-brush-dynamics";
import { importStudioProcreateBrushsetBytes } from "../brush/studio-brush-pack-import";
import { clearStudioBrushTextureStampCache } from "../brush/studio-brush-textured-stamp";
import { studioDryMediaUnionComposableProgramPin } from "../brush/studio-brush-dynamics-program-pins";
import { parseStudioAbrBuffer } from "../studio-abr-import";

import type { DrawEl } from "../studio-element-model";

type Stamp = Readonly<Record<"x" | "y" | "radiusX" | "alpha" | "angleRadians", number>>;

const gap = (a: Stamp, b: Stamp | undefined) => (b
  ? Math.max(
      Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.radiusX - b.radiusX), Math.abs(a.alpha - b.alpha), Math.abs(a.angleRadians - b.angleRadians),
    )
  : Infinity);

/** 같은 자국이 같은 순서로 있는지. 획이 길어지면 소수점 아래 아주 작은 자리만 달라질 수 있다. */
function expectSameStamps(actual: readonly Stamp[], expected: readonly Stamp[], hint = ""): void {
  expect(actual.length, hint).toBe(expected.length);
  expect(actual.reduce((widest, stamp, index) => Math.max(widest, gap(stamp, expected[index])), 0), hint).toBeLessThan(1e-6);
}

/** 점이 들어오는 대로 자라는 획. 점은 8px마다 하나이고, 필압은 천천히 오르내린다. */
function growingStroke(
  dynamics: StudioBrushDynamicsSettings,
  length: number,
  overrides: Partial<DrawEl> = {},
): (count?: number) => DrawEl {
  const points = studioStraightPoints(20, 80, length);
  return (count = points.length / 2) => {
    const channel = (valueAt: (index: number) => number) => Array.from({ length: count }, (_, index) => valueAt(index));
    return {
      id: "whole-path", type: "draw", kind: "freehand", mode: "pen", points: points.slice(0, count * 2),
      stroke: "#22334a", strokeWidth: 40, opacity: 1, brush: "ink-particle", sampleSpacing: 1, paintModel: "bounded-flow-v2",
      pressures: channel((index) => 0.6 + 0.3 * Math.sin(index / 5)), tangentialPressures: channel(() => 0),
      speeds: channel(() => 0.4), tiltXs: channel(() => 0), tiltYs: channel(() => 0), twists: channel(() => 0),
      brushDynamics: normalizeStudioBrushDynamicsSettings(dynamics),
      ...overrides,
    };
  };
}

/** 같은 획을 위아래로 물결치게 한다. */
const wavy = (strokeAt: (count?: number) => DrawEl) => (count?: number): DrawEl => {
  const element = strokeAt(count);
  return { ...element, points: element.points.map((value, index) => (index % 2 ? value + 14 * Math.sin(index / 6) : value)) };
};

/** 가져온 브러시가 쓰는 설정. 간격은 굵기 40px의 37.5%, 곧 15px이라 점 간격 8px과 어긋난다. */
const importedDynamics = (overrides: StudioBrushDynamicsSettings = {}): StudioBrushDynamicsSettings => ({
  ...DEFAULT_STUDIO_BRUSH_DYNAMICS_SETTINGS, seed: 77, spacingRatio: 0.375, scatterRatio: null, tip: { shape: "round", softness: 0 },
  ...overrides,
});

function drawing(strokeAt: (count?: number) => DrawEl) {
  const live = attachedRenderer();
  expect(live.renderer.begin(strokeAt(1)).status).toBe("started");
  return {
    ...live,
    moveTo: (count?: number) => {
      const result = live.renderer.appendFrom(strokeAt(count));
      expect(["appended", "noop"]).toContain(result.status);
    },
    painted: (): readonly Stamp[] => [...live.activeCanvas.recordedMarks],
    /** 펜을 떼고 남은 그림. */
    lift: (): readonly Stamp[] => {
      expect(live.renderer.end(strokeAt()).status).toBe("settled");
      return live.settledCanvas.recordedComposites.at(-1)!.marks;
    },
  };
}

afterEach(() => {
  clearStudioBrushTextureStampCache();
  vi.unstubAllGlobals();
});

describe("획 전체 길이로 도장 자리를 정하는 브러시의 그리는 동안", () => {
  it("완성된 획에 남을 도장만 찍는다", () => {
    const strokeAt = growingStroke(importedDynamics({ width: { mappings: [{ source: "pressure", from: 0.5, to: 1 }] } }), 480);
    const finished = studioCommittedMarks(strokeAt());
    const { moveTo, painted } = drawing(strokeAt);
    for (let count = 2; count <= 61; count += 1) {
      moveTo(count);
      const live = painted();
      expectSameStamps(live, finished.slice(0, live.length), `점 ${count}개`);
      // 펜 끝에서 한 간격 넘게 뒤처지지 않는다.
      expect(live.length, `점 ${count}개`).toBeGreaterThanOrEqual(Math.floor((count - 1) * 8 / 15.001));
    }
  });

  it("펜을 떼면 끝 도장만 더하고, 이미 찍은 도장은 다시 그리지 않는다", () => {
    const strokeAt = growingStroke(importedDynamics(), 480);
    const { activeCanvas, lift, moveTo } = drawing(strokeAt);
    moveTo(30);
    moveTo();
    const clears = activeCanvas.clearCount();
    expectSameStamps(lift(), studioCommittedMarks(strokeAt()));
    expect(activeCanvas.clearCount() - clears).toBe(1);
  });

  it("끝이 가늘어지는 파일 브러시는 그리는 동안 제 굵기로 보이고, 떼면 양 끝이 가늘어진다", async () => {
    const { brushes } = await importStudioProcreateBrushsetBytes(studioBrushsetBytes([{
      folder: "B0", settings: { plotSpacing: 0.375, pressureTaperStartLength: 0.15, pressureTaperEndLength: 0.25, taperSize: 0.8 },
      shape: grayPng(64, 64, (x, y) => (Math.hypot(x - 31.5, y - 31.5) < 30 ? 255 : 0)),
      grain: grayPng(64, 64, (x, y) => (x + y) * 2),
    }]), "taper.brushset");
    const strokeAt = growingStroke(brushes[0]!.snapshot.brushDynamics, 480, { pressures: undefined });
    const { activeCanvas, lift, moveTo } = drawing(strokeAt);
    for (let count = 2; count <= 61; count += 1) moveTo(count);
    const finished = studioCommittedMarks(strokeAt());
    const full = Math.max(...finished.map(({ radiusX }) => radiusX));
    expect(finished[0]!.radiusX).toBeLessThan(full / 2);
    expect(activeCanvas.recordedMarks.length).toBeGreaterThan(20);
    expect(Math.min(...activeCanvas.recordedMarks.map(({ radiusX }) => radiusX))).toBeCloseTo(full, 6);
    expectSameStamps(lift(), finished);
  });

  it("결을 작은 점 여럿으로 찍는 브러시도 긴 획에서 멈추지 않는다", () => {
    const grain = { amount: 0.5, scale: 6, contrast: 0.3, space: "canvas-fixed" as const };
    const strokeAt = growingStroke(importedDynamics({ spacingRatio: 0.1, grain }), 1_600);
    const { activeCanvas, lift, moveTo } = drawing(strokeAt);
    for (let count = 2; count <= 201; count += 1) {
      moveTo(count);
      const reach = activeCanvas.recordedMarks.reduce((far, { x }) => Math.max(far, x), 0);
      expect(reach, `점 ${count}개`).toBeGreaterThan(20 + (count - 1) * 8 - 8);
    }
    expectSameStamps(lift(), studioCommittedMarks(strokeAt()));
  });

  it("그리다가 화면이 바뀌어 다시 그려도 끝 도장이나 가는 끝이 끼어들지 않는다", () => {
    const strokeAt = growingStroke(importedDynamics({ taper: { enabled: true, startLength: 0.2, endLength: 0.2, minSizeRatio: 0.2 } }), 480);
    const { lift, moveTo, painted, renderer } = drawing(strokeAt);
    moveTo(30);
    const before = painted();
    renderer.setSurface({ ...SURFACE, left: 2 });
    expectSameStamps(painted(), before);
    moveTo(40);
    expectSameStamps(painted().slice(0, before.length), before);
    expectSameStamps(lift(), studioCommittedMarks(strokeAt()));
  });

  it("대칭으로 그려도 떼고 난 뒤의 도장이 문서와 같다", () => {
    const strokeAt = growingStroke(importedDynamics(), 480, { symmetry: { type: "vertical", centerX: 300, centerY: 80 } });
    const { lift, moveTo } = drawing(strokeAt);
    for (const count of [2, 9, 23, 24, 50, 61]) moveTo(count);
    // 그리는 동안에는 두 벌을 번갈아 찍으므로 순서는 문서와 다르다.
    const lifted = lift(), finished = studioCommittedMarks(strokeAt());
    expect(lifted.length).toBe(finished.length);
    expect(finished.filter((stamp) => !lifted.some((other) => gap(stamp, other) < 1e-6))).toEqual([]);
  });

  it("뒤에 온 점이 앞의 도장을 바꾸는 브러시는 뗄 때 문서와 똑같이 다시 그린다", () => {
    const dynamics = importedDynamics({ width: { mappings: [{ source: "pressure", from: 0.2, to: 1 }] }, motionFilter: 0.8 });
    const strokeAt = wavy(growingStroke(dynamics, 480));
    const { lift, moveTo } = drawing(strokeAt);
    for (let count = 2; count <= 61; count += 1) moveTo(count);
    expectSameStamps(lift(), studioCommittedMarks(strokeAt()));
  });

  it("파일에서 가져온 브러시가 획을 따라 돌고 뒤집히며 옆으로 흩어지는 것도, 그리는 동안과 떼고 난 뒤가 같다", async () => {
    const bytes = studioAbrBytes({
      samples: [{ id: "half", width: 64, height: 64, alpha: Uint8Array.from({ length: 64 * 64 }, (_, index) => (index % 64 < 32 ? 255 : 0)) }],
      brushes: [{
        name: "화살", sampleId: "half", tip: { angle: -90, flipY: true }, shapeDynamics: { sizeControl: 2, angleControl: 6, angleJitter: 10, minimumDiameter: 40, flipX: true },
        scatter: { amount: 150, bothAxes: false },
      }],
    });
    const { brushDynamics } = (await parseStudioAbrBuffer(bytes.slice().buffer)).brushes[0]!.snapshot;
    const strokeAt = wavy(growingStroke(brushDynamics, 480));
    const finished = studioCommittedMarks(strokeAt());
    const { lift, moveTo, painted } = drawing(strokeAt);
    for (let count = 2; count <= 61; count += 1) {
      moveTo(count);
      const live = painted();
      expectSameStamps(live, finished.slice(0, live.length), `점 ${count}개`);
    }
    // 획의 기울기를 따라 넓게 돌았고, 도장마다 그림이 바뀌었다.
    const turns = finished.map(({ angleRadians }) => angleRadians);
    expect(Math.max(...turns) - Math.min(...turns)).toBeGreaterThan(1);
    expect(new Set(finished.map(({ texture }) => texture!.alphaMap)).size).toBe(2);
    expectSameStamps(lift(), finished);
  });

  it("도장을 띠 하나로 잇는 예전 브러시는 뗄 때 이음매 없는 띠 하나로 남는다", () => {
    const strokeAt = growingStroke({
      ...studioBrushDynamicsSettingsForBrushId("crayon")!, depositPipeline: undefined, taper: { enabled: false },
      dryMediaUnionProgram: studioDryMediaUnionComposableProgramPin(),
    }, 480, { brush: "crayon", opacity: 0.6 });
    const { activeCanvas, lift, moveTo } = drawing(strokeAt);
    for (const count of [2, 9, 23, 24, 50, 61]) moveTo(count);
    expect(activeCanvas.recordedMarks.length).toBeGreaterThan(1);
    expect(studioCommittedMarks(strokeAt()).map(({ ribbon }) => ribbon?.kind)).toEqual(["dry-media-union-ribbon-polygon"]);
    expect(lift()).toHaveLength(1);
  });

  it("점이 한꺼번에 몰려와도 획을 놓치지 않는다", () => {
    const grain = { amount: 0.5, scale: 6, contrast: 0.3, space: "canvas-fixed" as const };
    const strokeAt = growingStroke(importedDynamics({ spacingRatio: 0.05, grain }), 6_400, {
      symmetry: { type: "radial", centerX: 300, centerY: 80, radialCount: 8 },
    });
    const { activeCanvas, lift, moveTo } = drawing(strokeAt);
    moveTo();
    expect(activeCanvas.recordedMarks.length).toBeGreaterThan(0);
    expectSameStamps(lift(), studioCommittedMarks(strokeAt()));
  });
});
