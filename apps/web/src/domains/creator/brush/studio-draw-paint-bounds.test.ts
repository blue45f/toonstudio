import { describe, expect, it } from "vitest";

import { planStudioDynamicBrushRender } from "../studio-dynamic-brush-render-plan";
import { BRUSH_PRESETS } from "./brush";
import {
  normalizeStudioBrushDynamicsSettings,
  resolveStudioCapturedBrushDynamicsPresetId,
  type StudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "./studio-brush-dynamics";
import { materializeAllStudioBrushPackSelections } from "./studio-brush-pack-runtime";
import { DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS as EXTRA } from "./studio-brush-stroke-color-dynamics";
import { composeNormalizedStudioBrushTipLayerDab } from "./studio-brush-tip-composition";
import { studioDrawPaintBounds } from "./studio-draw-paint-bounds";

import type { DrawEl } from "../studio-element-model";

const PEN: DrawEl = {
  id: "stroke", type: "draw", kind: "freehand", mode: "pen", brush: "pen",
  points: [100, 200, 160, 260, 220, 230], pressures: [1, 1, 1], stroke: "#123456", strokeWidth: 20,
};

const edges = (el: DrawEl) => {
  const { x, y, width, height } = studioDrawPaintBounds(el);
  return { left: x, top: y, right: x + width, bottom: y + height };
};

/** 점이 촘촘한 획. 드문 점 사이가 부풀 때를 대비한 여유가 거의 없어, 브러시가 퍼지는 몫만 드러난다. */
const DENSE: DrawEl = {
  ...PEN, id: "dense", points: Array.from({ length: 40 }, (_, i) => [900 + i * 3, 900]).flat(),
  pressures: Array.from({ length: 40 }, () => 1),
};

/** 1초쯤 빠르게 좌우로 그은 획. 뒤따라오거나 흘러내리는 브러시가 가장 멀리 벗어나는 모양이다. */
const ZIGZAG: DrawEl = {
  ...PEN,
  id: "zigzag",
  points: Array.from({ length: 120 }, (_, i) => [100 + (i % 20 < 10 ? i % 20 : 20 - (i % 20)) * 90, 200 + i * 5]).flat(),
  pressures: Array.from({ length: 120 }, (_, i) => (i % 7) / 6),
  speeds: Array.from({ length: 120 }, () => 9),
};

/** 실제 도장 계획이 찍는 자리(얹은 팁과 돌아간 모서리까지)가 모두 상자 안에 있는지. 벗어난 도장을 돌려준다. */
function dabsOutside(el: DrawEl): readonly { readonly x: number; readonly y: number; readonly size: number }[] {
  const presetId = resolveStudioCapturedBrushDynamicsPresetId(el);
  if (!presetId) throw new Error(`${el.brush}: 도장 브러시가 아니에요.`);
  const planned = planStudioDynamicBrushRender(el, presetId, false);
  if (planned.status !== "ready") throw new Error(`${el.brush}: 계획하지 못했어요.`);
  const { left, top, right, bottom } = edges(el);
  const dabs: StudioDynamicBrushDab[] = [];
  for (const variation of planned.plan.dabVariations) {
    dabs.push(...("segments" in variation ? variation.segments.flat() : variation));
  }
  expect(dabs.length).toBeGreaterThan(0);
  const layers = planned.plan.dynamics.tipLayers;
  return dabs.flatMap((dab) => [
    dab,
    ...layers.flatMap((layer) => composeNormalizedStudioBrushTipLayerDab(dab, layer) ?? []),
  ]).filter(({ x, y, size, angle }) => {
    // 팁은 네모난 그림이라 돌아가면 모서리가 반지름보다 멀리 나간다.
    const turn = angle * Math.PI / 180;
    const reach = size / 2 * (Math.abs(Math.cos(turn)) + Math.abs(Math.sin(turn)));
    return x - reach < left || y - reach < top || x + reach > right || y + reach > bottom;
  });
}

describe("studioDrawPaintBounds", () => {
  // 화면에서 잰 값이다. 가장 넓게 번지는 내장 브러시(부드러운 발광)는 굵기의 3.6배까지 칠하고,
  // 여러 펜이 떼 지어 따라오는 브러시는 굵기 2에서도 33px까지 칠한다.
  it.each([
    ["굵기의 몇 배까지 번지는 브러시", "soft-glow", 200, 3.6 * 200],
    ["가늘어도 멀리 퍼지는 브러시", "web-multi-agent", 2, 33],
  ])("%s도 담는다", (_name, brush, strokeWidth, spread) => {
    const { left, top, right, bottom } = edges({ ...DENSE, brush, strokeWidth });
    expect(left).toBeLessThanOrEqual(900 - spread);
    expect(top).toBeLessThanOrEqual(900 - spread);
    expect(right).toBeGreaterThanOrEqual(1017 + spread);
    expect(bottom).toBeGreaterThanOrEqual(900 + spread);
  });

  it("내장 도장 브러시가 실제로 찍는 자리를 모두 담는다", () => {
    const core = BRUSH_PRESETS.map((preset) => ({ brush: preset.id }));
    const packs = materializeAllStudioBrushPackSelections().map((selection) => ({
      brush: selection.runtimeBrushId, brushCatalogId: selection.catalogId, brushDynamics: selection.brushDynamics,
    }));
    const strokes = [
      ...[...core, ...packs].map((brush): DrawEl => ({ ...PEN, ...brush })),
      ...core.map((brush): DrawEl => ({ ...ZIGZAG, ...brush })),
    ].filter((el) => resolveStudioCapturedBrushDynamicsPresetId(el) !== null);
    expect(strokes.length).toBeGreaterThan(250);
    const outside = strokes.flatMap((el) => [2, 20, 90].flatMap((strokeWidth) =>
      (dabsOutside({ ...el, strokeWidth }).length > 0 ? [`${el.id} ${el.brushCatalogId ?? el.brush} ${strokeWidth}`] : [])));
    expect(outside).toEqual([]);
  });

  /** 굵기의 64배로 커진다. 넉넉히 잡은 여유보다 훨씬 커서, 빠뜨린 몫이 가려지지 않는다. */
  const x64 = [8, 8].map((times) => ({ source: "pressure" as const, mode: "multiply" as const, from: times, to: times }));
  it.each<[string, number, StudioBrushDynamicsSettings]>([
    ["멀리 흩뿌리기", 20, { scatterRatio: 16, scatterCount: { count: 12, jitter: 1 } }],
    ["정해진 거리로 흩뿌리기", 20, { scatterRatio: null, scatter: { base: 900 } }],
    ["흩뿌리는 거리가 무작위로 늘기", 20, { scatterRatio: null, scatter: { base: 100, jitter: { mode: "add", amount: 900 } } }],
    ["필압에 따라 커지기", 20, { width: { base: 20, mappings: [{ source: "pressure", mode: "multiply", from: 0.2, to: 8 }] } }],
    ["무작위로 더 커지기", 20, { spacingRatio: null, spacing: { base: 1 }, width: { base: 20, mappings: x64, jitter: { mode: "multiply", amount: 1 } } }],
    ["속도만큼 더해 커지기", 20, { width: { base: 20, mappings: [{ source: "pressure", mode: "add", from: 0, to: 700 }] } }],
    ["커진 만큼 더 멀리 흩뿌리기", 20, { scatterRatio: 3, width: { base: 20, mappings: [{ source: "pressure", mode: "multiply", from: 1, to: 6 }] } }],
    ["곡선이 끝값을 넘어 커지기", 20, { width: { base: 20, mappings: [{ source: "pressure", mode: "multiply", from: 1, to: 8, curveMode: "bezier", curveControlPoints: [0.3, 30, 0.6, 30] }] } }],
    ["큰 팁을 비스듬히 돌리기", 20, { width: { base: 20, mappings: x64 }, angle: { base: 45 } }],
    ["멀리 얹은 큰 팁", 20, { width: { base: 20, mappings: x64 }, tipLayers: [{ scale: 4, offsetX: 2, offsetY: -2 }] }],
    ["넓은 무늬 도장", 2, { cspBrushExtensions: { ...EXTRA, patternBrush: { ...EXTRA.patternBrush, motif: "lace", widthPx: 240 } } }],
    // 꺼 둔 무늬의 기본 폭도 여유로 잡히므로 줄여 둔다.
    ["크게 물결치는 선", 2, { scatterRatio: 0, cspBrushExtensions: {
      ...EXTRA, ruledLine: { ...EXTRA.ruledLine, mode: "waved", amplitudePx: 80 }, patternBrush: { ...EXTRA.patternBrush, widthPx: 2 },
    } }],
  ])("직접 고친 브러시: %s", (_name, strokeWidth, settings) => {
    const el: DrawEl = {
      ...DENSE, brush: "splatter", strokeWidth, pressures: DENSE.pressures!.map((_, i) => i / 39),
      brushDynamics: normalizeStudioBrushDynamicsSettings({ spacingRatio: 0.1, ...settings }),
    };
    expect(dabsOutside(el)).toEqual([]);
  });

  it("대칭으로 복사한 자리까지 담는다", () => {
    const base = edges(PEN);
    const mirrored = edges({ ...PEN, symmetry: { type: "vertical", centerX: 500, centerY: 0 } });
    expect(mirrored).toEqual({ left: base.left, top: base.top, right: 1000 - base.left, bottom: base.bottom });

    const turned = edges({ ...PEN, symmetry: { type: "radial", centerX: 500, centerY: 500, radialCount: 4 } });
    expect(turned.left).toBeCloseTo(base.left);
    expect(turned.right).toBeCloseTo(1000 - base.left);
    expect(turned.bottom).toBeCloseTo(1000 - Math.min(base.left, base.top));
  });

  it("드문 점을 곡선으로 이을 때 바깥으로 부푸는 만큼도 담는다", () => {
    const corner = edges({ ...PEN, strokeWidth: 1, points: [0, 0, 800, 0, 800, 800], pressures: [1, 1, 1] });
    // 조임 0.35로 이으면 두 점 사이의 곡선은 조절점(간격의 0.35배)을 넘지 않는다.
    expect(corner.right).toBeGreaterThanOrEqual(800 + 800 * 0.35);
    expect(corner.top).toBeLessThanOrEqual(-800 * 0.35);
  });

  it("점 하나를 찍은 획에도 크기가 있고, 점이 없으면 비어 있다", () => {
    const { width, height } = studioDrawPaintBounds({ ...PEN, points: [40, 50], pressures: [1] });
    expect(width).toBeGreaterThan(PEN.strokeWidth);
    expect(height).toBeGreaterThan(PEN.strokeWidth);
    expect(studioDrawPaintBounds({ ...PEN, points: [], pressures: [] })).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it("페이지 크기를 주면 페이지 밖은 뺀다", () => {
    const page = { width: 300, height: 400 };
    // 굵기 20인 획은 사방으로 144px 넘게 잡혀서 왼쪽·위·오른쪽이 페이지 밖으로 나간다.
    const { left, top, right, bottom } = edges(PEN);
    expect(left).toBeLessThan(0);
    expect(right).toBeGreaterThan(page.width);
    expect(studioDrawPaintBounds(PEN, page)).toEqual({
      x: 0, y: Math.max(0, top), width: page.width, height: Math.min(page.height, bottom) - Math.max(0, top),
    });
    // 페이지 밖에만 그은 획은 잡을 자리가 없다.
    const outside = studioDrawPaintBounds({ ...PEN, points: [2000, 2000, 2100, 2000] }, page);
    expect([outside.width, outside.height]).toEqual([0, 0]);
  });
});
