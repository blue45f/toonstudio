import { describe, expect, it } from "vitest";
import { selectionToMask } from "../workspace/quick-mask";
import { markStudioSmallRegionCandidates, studioSmallRegionSelection } from "./studio-small-region-selection";

describe("먼지 픽셀 선택", () => {
  it("투명 배경, 종이, 빈틈에서 선택할 후보를 원본 변경 없이 구분한다", () => {
    const rgba = new Uint8ClampedArray([50, 50, 90, 0, 255, 255, 255, 255, 20, 10, 5, 255]);
    const saved = rgba.slice();
    for (const [kind, expected] of [["opaque", [0, 255, 255]], ["ink", [0, 0, 255]], ["gap", [255, 0, 0]]] as const) {
      const candidates = new Uint8Array(3);
      markStudioSmallRegionCandidates(rgba, kind, candidates);
      expect(Array.from(candidates)).toEqual(expected);
    }
    expect(rgba).toEqual(saved);
  });

  it("연결 요소의 실제 픽셀만 선택하고 좌우·상하 반전과 외곽의 열린 빈틈을 구분한다", () => {
    const width = 7;
    const height = 5;
    const labels = new Int32Array(width * height);
    labels[0] = 1;
    labels[8] = labels[16] = 2;
    for (let i = 0; i < 5; i++) labels[24 + i] = 3;
    const component = (label: number, x: number, y: number, w: number, h: number) => ({
      label, bounds: { x, y, width: w, height: h }, centroid: { x, y }, area: w * h,
    });
    const components = [component(1, 0, 0, 1, 1), component(2, 1, 1, 2, 2), component(3, 0, 3, 5, 1)];
    const selection = studioSmallRegionSelection({ width, height, labels, components }, { kind: "gap", maxExtent: 2, flipX: true, flipY: true });
    const mask = selectionToMask(selection, width, height);
    expect(mask.filter((alpha) => alpha > 0)).toHaveLength(2);
    expect(mask[3 * width + 5]).toBe(255);
    expect(mask[2 * width + 4]).toBe(255);
    expect(mask[4 * width + 6]).toBe(0);
    expect(studioSmallRegionSelection({ width, height, labels, components }, { kind: "gap", maxExtent: 1 })).toBeNull();
  });

  it("remove-from-white(ink) 모드에서 스캔용 미색(#fefefe 등 허용 오차 이내) 바탕을 종이로 판별하고 잉크 먼지만 남긴다", () => {
    const rgba = new Uint8ClampedArray([
      254, 254, 254, 255, // #fefefe off-white scan paper
      235, 232, 231, 255, // subtle textured paper within default whiteTolerance (24)
      25, 25, 30, 255, // ink dust speck
      180, 180, 180, 255, // mid-gray line outside tolerance
    ]);
    const defaultCandidates = new Uint8Array(4);
    markStudioSmallRegionCandidates(rgba, "ink", defaultCandidates);
    expect(Array.from(defaultCandidates)).toEqual([0, 0, 255, 255]);

    const strictCandidates = new Uint8Array(4);
    markStudioSmallRegionCandidates(rgba, "ink", strictCandidates, 0, 0);
    expect(Array.from(strictCandidates)).toEqual([255, 255, 255, 255]);
  });
});
