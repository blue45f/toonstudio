import { describe, expect, it } from "vitest";

import { buildClipboardPayload, planClipboardPaste } from "../studio-page-meta";
import { mapStudioTailPoints, translateStudioElement } from "./element-translate";

import type { El } from "../studio-element-model";

describe("요소 통째로 옮기기", () => {
  it("획은 점과 대칭 축과 교정하기 전의 획까지 옮기고, 점마다 적은 필압은 그대로 둔다", () => {
    const original = { id: "arc", type: "draw", points: [8, 8, 52, 31], stroke: "#111111", strokeWidth: 4, symmetry: { type: "radial", centerX: 60, centerY: 60, radialCount: 6 } };
    const arc = {
      id: "arc", type: "draw", points: [10, 10, 50, 30], stroke: "#111111", strokeWidth: 4, pressures: [0.2, 0.8], mode: "eraser",
      symmetry: { type: "radial", centerX: 60, centerY: 60, radialCount: 6 }, smartShape: { version: 1, kind: "line", original },
    } as unknown as El;
    const moved = translateStudioElement(arc, 5, 600);
    expect(moved).toMatchObject({
      points: [15, 610, 55, 630], pressures: [0.2, 0.8], mode: "eraser", symmetry: { centerX: 65, centerY: 660, radialCount: 6 },
      smartShape: { version: 1, kind: "line", original: { points: [13, 608, 57, 631], symmetry: { centerX: 65, centerY: 660 } } },
    });
    expect(arc).toMatchObject({ points: [10, 10, 50, 30], smartShape: { original: { points: [8, 8, 52, 31] } } });
  });

  it("말풍선은 주 꼬리와 보조 꼬리를 고정한 점까지 옮긴다", () => {
    const say = {
      id: "say", type: "bubble", x: 100, y: 200, width: 120, height: 80, customShapePoints: [0, 0, 120, 0, 60, 80],
      tailAnchorPoint: { x: 160, y: 340 }, extraTailAnchorPoints: [{ x: 90, y: 330 }, { x: 210, y: 350 }],
    } as unknown as El;
    expect(translateStudioElement(say, -20, 600)).toMatchObject({
      x: 80, y: 800, customShapePoints: [0, 0, 120, 0, 60, 80],
      tailAnchorPoint: { x: 140, y: 940 }, extraTailAnchorPoints: [{ x: 70, y: 930 }, { x: 190, y: 950 }],
    });
  });

  it("요소에서 잰 값은 옮기지 않는다", () => {
    const cut = { id: "cut", type: "frame", x: 40, y: 100, width: 200, height: 100, points: [0, 0, 200, 0, 180, 100, 0, 100], editableFrame: { version: 1, vertices: [{ x: 0, y: 0, cornerRadius: 4 }] } } as unknown as El;
    expect(translateStudioElement(cut, 0, 50)).toEqual({ ...cut, y: 150 });
    const flowed = { id: "flow", type: "text", text: "가", x: 10, y: 20, width: 90, fontSize: 20, fill: "#111", rotation: 0, flowShapeId: "egg", flowShiftX: 3, flowShiftY: 4 } as unknown as El;
    expect(translateStudioElement(flowed, 1, 2)).toEqual({ ...flowed, x: 11, y: 22 });
  });

  it("같은 페이지에 붙여 넣은 사본도 보조 꼬리의 점과 대칭 축을 함께 가져간다", () => {
    const copied = [
      { id: "say", type: "bubble", variant: "speech", text: "어디?", x: 100, y: 200, width: 120, height: 80, fill: "#fff", textFill: "#111", rotation: 0, tailAnchorPoint: { x: 160, y: 340 }, extraTailAnchorPoints: [{ x: 90, y: 330 }] },
      { id: "wings", type: "draw", points: [100, 100, 140, 160], stroke: "#111111", strokeWidth: 4, symmetry: { type: "vertical", centerX: 200, centerY: 300 } },
    ] as unknown as El[];
    const plan = planClipboardPaste(buildClipboardPayload(copied, { pageId: "p", canvasW: 720, canvasH: 1080 }, 1), { pageId: "p", canvasW: 720, canvasH: 1080 }, () => crypto.randomUUID())!;
    const [say, wings] = plan.els as unknown as Record<string, { x: number; y: number }>[];
    const step = (say!.x as unknown as number) - 100;
    expect(step).toBeGreaterThan(0);
    expect(say).toMatchObject({ y: 200 + step, tailAnchorPoint: { x: 160 + step, y: 340 + step }, extraTailAnchorPoints: [{ x: 90 + step, y: 330 + step }] });
    expect(wings).toMatchObject({ points: [100 + step, 100 + step, 140 + step, 160 + step], symmetry: { centerX: 200 + step, centerY: 300 + step } });
  });

  it("달라질 것이 없으면 받은 요소를 그대로 준다", () => {
    const say = { id: "say", type: "bubble", x: 0, y: 0, tailAnchorPoint: { x: 1, y: 2 } } as unknown as El;
    expect(translateStudioElement(say, 0, 0)).toBe(say);
    expect(mapStudioTailPoints(say, (point) => ({ ...point }))).toBe(say);
    expect(Object.hasOwn(mapStudioTailPoints(say, (point) => ({ x: point.x, y: point.y + 1 })), "extraTailAnchorPoints")).toBe(false);
  });
});
