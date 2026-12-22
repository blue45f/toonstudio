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

/** 1초쯤 빠르게 좌우로 그은 획. 뒤따라오거나 흘러내리는 브러시가 가장 멀리 벗어나는 모양이다. */
const ZIGZAG: DrawEl = {
  ...PEN,
  id: "zigzag",
  points: Array.from({ length: 120 }, (_, i) => [100 + (i % 20 < 10 ? i % 20 : 20 - (i % 20)) * 90, 200 + i * 5]).flat(),
  pressures: Array.from({ length: 120 }, (_, i) => (i % 7) / 6),
  speeds: Array.from({ length: 120 }, () => 9),
};

/** 실제 도장 계획이 찍는 자리(얹은 팁까지)가 모두 상자 안에 있는지. 벗어난 도장이 있으면 그 자리를 돌려준다. */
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
    { x: dab.x, y: dab.y, size: dab.size },
    ...layers.map((layer) => ({
      x: dab.x, y: dab.y, size: dab.size * (Math.hypot(layer.offsetX, layer.offsetY) + layer.scale),
    })),
  ]).filter(({ x, y, size }) =>
    x - size / 2 < left || y - size / 2 < top || x + size / 2 > right || y + size / 2 > bottom);
}

describe("studioDrawPaintBounds", () => {
  it("경로에서 굵기의 몇 배까지 번지는 브러시도 담는다", () => {
    const { left, top, right, bottom } = edges({ ...PEN, brush: "soft-glow" });
    // 가장 넓게 번지는 내장 브러시(부드러운 발광)를 화면에서 재면 굵기의 3.6배다.
    const glow = 3.6 * PEN.strokeWidth;
    expect(left).toBeLessThanOrEqual(100 - glow);
    expect(top).toBeLessThanOrEqual(200 - glow);
    expect(right).toBeGreaterThanOrEqual(220 + glow);
    expect(bottom).toBeGreaterThanOrEqual(260 + glow);
  });

  it("가는 획이라도 굵기와 상관없이 퍼지는 브러시를 담는다", () => {
    // 여러 펜이 떼 지어 따라오는 브러시는 굵기 2에서도 33px까지 칠한다.
    const { left, bottom } = edges({ ...PEN, brush: "web-multi-agent", strokeWidth: 2 });
    expect(left).toBeLessThanOrEqual(100 - 33);
    expect(bottom).toBeGreaterThanOrEqual(260 + 33);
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

  it.each<[string, StudioBrushDynamicsSettings]>([
    ["멀리 흩뿌리기", { scatterRatio: 16, scatterCount: { count: 12, jitter: 1 } }],
    ["정해진 거리로 흩뿌리기", { scatterRatio: null, scatter: { base: 900, jitter: { mode: "add", amount: 300 } } }],
    ["필압에 따라 커지기", { width: { base: 20, mappings: [{ source: "pressure", mode: "multiply", from: 0.2, to: 8 }], jitter: { mode: "multiply", amount: 1 } } }],
    ["속도만큼 더해 커지기", { width: { base: 20, mappings: [{ source: "pressure", mode: "add", from: 0, to: 700 }] } }],
    ["커진 만큼 더 멀리 흩뿌리기", { scatterRatio: 3, width: { base: 20, mappings: [{ source: "pressure", mode: "multiply", from: 1, to: 6 }] } }],
    ["곡선이 끝값을 넘어 커지기", { width: { base: 20, mappings: [{ source: "pressure", mode: "multiply", from: 1, to: 3, curveMode: "bezier", curveControlPoints: [0.3, 4, 0.6, 4] }] } }],
    ["멀리 얹은 큰 팁", { tipLayers: [{ scale: 4, offsetX: 2, offsetY: -2 }] }],
  ])("직접 고친 브러시: %s", (_name, settings) => {
    const el: DrawEl = {
      ...PEN, brush: "splatter", points: Array.from({ length: 80 }, (_, i) => 100 + i * 3),
      pressures: Array.from({ length: 40 }, (_, i) => i / 39), brushDynamics: normalizeStudioBrushDynamicsSettings({ spacingRatio: 0.1, ...settings }),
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
