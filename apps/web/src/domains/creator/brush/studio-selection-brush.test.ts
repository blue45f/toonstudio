import { describe, expect, it, vi } from "vitest";
import { loadStudioHistogramImageData } from "../workspace/histogram";
import { rectSelectionPolygon, type PixelSelection } from "../studio-selection-tools";
import { createStudioSelectionBrush, readStudioPatternSelection } from "./studio-selection-brush";
import { buildStudioBrushTipAlphaMap, planStudioBrushTipStampWorldSamples } from "./studio-brush-tip-stamp";
import { sqlRecordToStudioBrush, studioBrushToSqlRecord } from "./studio-brush-library-sqlite-repository";
import type { DrawEl } from "../studio-element-model";

vi.mock("../workspace/histogram", () => ({ loadStudioHistogramImageData: vi.fn() }));

function ink(width: number, height: number) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba[i * 4 + 3] = 255;
  return { rgba, width, height };
}

describe("선택 영역 브러시", () => {
  it("좌우 반전한 레이어의 실제 선택 영역으로 팁을 만든다", async () => {
    const source = ink(4, 2);
    source.rgba[3] = 0;
    vi.mocked(loadStudioHistogramImageData).mockResolvedValue({ data: source.rgba, width: 4, height: 2 });
    const selection: PixelSelection = {
      featherPx: 0, invert: false,
      subpaths: [{ mode: "add", points: rectSelectionPolygon({ x: 0, y: 0 }, { x: 0.5, y: 1 }) }],
    };
    const read = await readStudioPatternSelection({
      element: { type: "image", id: "layer", src: "local", rotation: 0, width: 4, height: 2, x: 0, y: 0, flipped: true },
      selection, readableSrc: "local", canvasHeight: 2,
    }, new AbortController().signal);
    expect(read.rgba[4 * 3 + 3]).toBe(0);
    expect(Array.from(read.selectionMask ?? [])).toEqual([255, 255, 0, 0, 255, 255, 0, 0]);
  });

  it("컷에 연결된 획도 자르지 않고 통째로 무늬가 된다", async () => {
    const render = vi.spyOn(await import("../drawing/vector-fill-reference"), "renderStudioVectorReference").mockResolvedValue({
      dataUrl: "data:image/png;base64,iVBORw0KGgo=", fingerprint: "ink", elementCount: 1, width: 720, height: 20, svgByteLength: 1, pngByteLength: 8, execution: "direct",
    });
    const source = ink(4, 2);
    vi.mocked(loadStudioHistogramImageData).mockResolvedValue({ data: source.rgba, width: 4, height: 2 });
    const element: DrawEl = { id: "ink", type: "draw", kind: "freehand", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 4, frameClipId: "panel" };
    await readStudioPatternSelection({ element, selection: null, readableSrc: null, canvasHeight: 20 }, new AbortController().signal);
    expect(render.mock.calls[0]?.[0].elements).toEqual([{ ...element, noClip: true }]);
    render.mockRestore();
  });

  it.each(["stamp", "ribbon"] as const)("%s의 사용자 팁을 SQLite에 왕복해도 같은 모양으로 그린다", (mode) => {
    const source = ink(12, 3);
    const brush = createStudioSelectionBrush(source, "줄무늬", mode, "#aa0022");
    const restored = sqlRecordToStudioBrush(studioBrushToSqlRecord(brush));
    const dab = { x: 50, y: 50, size: 32, angle: 0, roundness: 1, flow: 1, opacity: 1 };
    const map = buildStudioBrushTipAlphaMap(restored.brushDynamics.tip);
    const samples = planStudioBrushTipStampWorldSamples(dab, restored.brushDynamics.tip, { grid: 13 });
    expect(restored.brushId).toBe("ink-particle");
    expect(restored.color).toBe("#aa0022");
    expect(map.custom).toBe(true);
    expect(map.alphas[0]).toBe(0);
    expect(map.alphas[(map.size / 2) * map.size + map.size / 2]).toBe(1);
    expect(samples.length).toBeGreaterThan(0);
    expect(samples).toEqual(planStudioBrushTipStampWorldSamples(dab, brush.brushDynamics.tip, { grid: 13 }));
    expect(Math.max(...samples.map((s) => s.x)) - Math.min(...samples.map((s) => s.x))).toBeGreaterThan(
      2 * (Math.max(...samples.map((s) => s.y)) - Math.min(...samples.map((s) => s.y))),
    );
    expect(restored.brushDynamics.angle.mappings.some((mapping) => mapping.source === "direction")).toBe(mode === "ribbon");
  });

  it("투명 레이어에 그린 흰색 잉크도 획의 모양으로 남긴다", () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0]);
    const brush = createStudioSelectionBrush({ width: 3, height: 1, rgba }, "화이트", "stamp", "#111111");
    const tip = buildStudioBrushTipAlphaMap(brush.brushDynamics.tip);
    expect(tip.custom).toBe(true);
    expect(tip.alphas[Math.floor(tip.alphas.length / 2)]).toBe(1);
  });

  it("빈 선택으로 기본 원형 브러시를 잘못 만들지 않는다", () => {
    expect(() => createStudioSelectionBrush({ ...ink(3, 2), selectionMask: new Uint8Array(6) }, "빈 팁", "stamp", "#111111")).toThrow();
  });
});
