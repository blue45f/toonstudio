import { describe, expect, it } from "vitest";

import { addSelectionSubpath, rectSelectionPolygon, selectionBoundsNorm, type MaskCtx2DLike } from "../studio-selection-tools";
import { applySelectionFrameScaleToCanvas, scaleSelectionAlongFrame } from "./studio-selection-frame-scale";

describe("scaleSelectionAlongFrame", () => {
  it("선택이 없으면 크기 조정을 하지 않는다", () => {
    expect(scaleSelectionAlongFrame(null, 2, 1, 0)).toBeNull();
  });

  it("각도 0에서는 가로만 늘리고 세로는 유지한다", () => {
    const base = addSelectionSubpath(null, "add", rectSelectionPolygon({ x: 0.4, y: 0.45 }, { x: 0.6, y: 0.55 }))!;
    const scaled = scaleSelectionAlongFrame(base, 2, 1, 0, { aspect: 1 });
    const before = selectionBoundsNorm(base)!;
    const after = selectionBoundsNorm(scaled)!;
    expect(after.w).toBeCloseTo(before.w * 2, 4);
    expect(after.h).toBeCloseTo(before.h, 4);
  });

  it("90도 상자에서는 가로 배율이 화면의 세로로 간다", () => {
    const base = addSelectionSubpath(null, "add", rectSelectionPolygon({ x: 0.4, y: 0.45 }, { x: 0.6, y: 0.55 }))!;
    const scaled = scaleSelectionAlongFrame(base, 2, 1, 90, { aspect: 1 });
    const before = selectionBoundsNorm(base)!;
    const after = selectionBoundsNorm(scaled)!;
    expect(after.h).toBeGreaterThan(before.h * 1.5);
    expect(after.w).toBeLessThan(before.w * 1.2);
  });

  it("그림은 상자 각도로 돌린 뒤 가로·세로를 따로 늘린다", () => {
    const steps: string[] = [];
    const ctx: MaskCtx2DLike = {
      fillStyle: "#fff",
      strokeStyle: "#fff",
      filter: "none",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "miter",
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      fill() {},
      stroke() {},
      fillRect() {},
      clearRect() {},
      globalCompositeOperation: "source-over",
      drawImage() { steps.push("draw"); },
      save() { steps.push("save"); },
      restore() { steps.push("restore"); },
      translate() { steps.push("translate"); },
      rotate(angle: number) { steps.push(`rotate:${angle.toFixed(2)}`); },
      scale(x: number, y: number) { steps.push(`scale:${x},${y}`); },
    };
    const canvas = { width: 4, height: 4 };
    const result = applySelectionFrameScaleToCanvas(
      canvas,
      4,
      4,
      canvas,
      1.5,
      0.5,
      90,
      () => ({ canvas, ctx }),
      { x: 0, y: 0, w: 4, h: 4 },
    );
    expect(result).toBe(canvas);
    expect(steps).toContain("scale:1.5,0.5");
    expect(steps.filter((step) => step.startsWith("rotate:"))).toEqual([
      "rotate:1.57",
      "rotate:-1.57",
    ]);
  });
});
