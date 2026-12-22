import { describe, expect, it } from "vitest";

import type { DrawEl } from "../studio-element-model";
import { BRUSH_PRESETS } from "./brush";
import {
  isStudioBrushEraseStroke,
  studioBrushEraseStrokePaintView,
  studioStrokeUsesBrushInput,
  toStudioBrushEraseStroke,
} from "./studio-brush-erase-stroke";
import { normalizeStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import {
  planStudioDrawPointerStart,
  type StudioDrawPointerStartInput,
} from "./studio-draw-pointer-start-plan";

/** 지금 브러시로 지우기: 펜이 만든 획을 그대로 두고 "칠하기"만 "지우기"로 바꾼다. */

const HASH = `sha256:${"a".repeat(64)}` as const;

function start(overrides: Partial<StudioDrawPointerStartInput> = {}): DrawEl {
  return planStudioDrawPointerStart({
    id: "stroke",
    position: { x: 12, y: 34 },
    pointer: { pointerType: "pen", pressure: 0.42, tiltX: 31, tiltY: -22, twist: 271, timeStamp: 456 },
    drawMode: "pen",
    drawShape: "line",
    shapeFill: false,
    color: "#123456",
    strokeWidth: 8,
    brushOpacity: 0.6,
    brush: "pencil",
    stampTuning: null,
    brushDynamics: {},
    stabilizer: 0,
    stabilizerMode: "standard",
    velocitySensitivity: 0.65,
    pressureCurve: 1,
    positionScale: 2,
    brushTip: { tiltEnabled: true, angleDeg: 45, roundness: 0.32 },
    symmetry: { type: "none", centerX: 400, centerY: 600, radialCount: 6 },
    ...overrides,
  }).element;
}

const paintBrushIds = BRUSH_PRESETS
  .filter((preset) => (preset.operation ?? "paint") === "paint")
  .map((preset) => preset.id);
const eraseBrushIds = BRUSH_PRESETS
  .filter((preset) => preset.operation === "erase")
  .map((preset) => preset.id);

describe("toStudioBrushEraseStroke", () => {
  it("펜 획의 모양·질감·필압·기울기 기록은 그대로 두고 지우개 획으로만 바꾼다", () => {
    const pen = start();
    const erase = toStudioBrushEraseStroke(pen);
    const { mode, eraseWithBrush, paintModel, ...kept } = erase;
    const { mode: penMode, paintModel: penPaintModel, ...original } = pen;

    expect(penMode).toBe("pen");
    expect(mode).toBe("eraser");
    expect(eraseWithBrush).toStrictEqual(
      penPaintModel === undefined ? { version: 1 } : { version: 1, paintModel: penPaintModel },
    );
    expect(paintModel).toBeUndefined();
    expect(kept).toEqual(original);
    expect(kept.inkInput).toBeDefined();
    expect(kept.tiltXs).toEqual([31]);
  });

  it("지우개 획의 최상위에 둘 수 없는 칠 모델은 표시 안에 보관한다", () => {
    const pen = start({ brush: "pen", brushOpacity: 0.5 });
    expect(pen.paintModel).toBe("layered-flow-v1");

    const erase = toStudioBrushEraseStroke(pen);

    expect(erase.eraseWithBrush).toStrictEqual({ version: 1, paintModel: "layered-flow-v1" });
    expect(Object.hasOwn(erase, "paintModel")).toBe(false);
  });

  it("칠할 때만 뜻이 있는 혼합 모드와 3D 보정 출처는 옮기지 않는다", () => {
    const pen: DrawEl = {
      ...start({ brushDynamics: normalizeStudioBrushDynamicsSettings({ strokeBlendMode: "multiply" }) }),
      linked3dCorrection: {
        kind: "toonstudio.linked-3d-correction",
        version: 1,
        bundleId: "bundle",
        pass: "line",
        sourcePassRevision: 1,
        sourceHash: HASH,
        baseGeometryHash: HASH,
        topologyHash: HASH,
        objectIdentityHash: HASH,
        basePassRootHash: HASH,
      },
    };
    expect(pen.blendMode).toBe("multiply");

    const erase = toStudioBrushEraseStroke(pen);

    expect(Object.hasOwn(erase, "blendMode")).toBe(false);
    expect(Object.hasOwn(erase, "linked3dCorrection")).toBe(false);
  });

  it("펜이 아니거나 자유곡선이 아니거나 원래 지우는 브러시면 같은 획을 돌려준다", () => {
    const eraser = start({ drawMode: "eraser", brush: "standard-eraser" });
    const shape = start({ drawMode: "shape" });
    expect(toStudioBrushEraseStroke(eraser)).toBe(eraser);
    expect(toStudioBrushEraseStroke(shape)).toBe(shape);

    expect(eraseBrushIds.length).toBeGreaterThan(0);
    for (const brush of eraseBrushIds) {
      const pen = { ...start(), brush };
      expect(toStudioBrushEraseStroke(pen), brush).toBe(pen);
    }
  });
});

describe("isStudioBrushEraseStroke", () => {
  it("칠하는 모든 기본 브러시의 바뀐 획을 저장하고 다시 열어도 알아본다", () => {
    expect(paintBrushIds.length).toBeGreaterThan(20);
    for (const brush of paintBrushIds) {
      const erase = toStudioBrushEraseStroke(start({ brush }));
      expect(isStudioBrushEraseStroke(erase), brush).toBe(true);
      expect(isStudioBrushEraseStroke(JSON.parse(JSON.stringify(erase))), brush).toBe(true);
    }
  });

  it("평범한 펜·지우개, 도형, 읽을 수 없는 표시는 아니라고 본다", () => {
    const erase = toStudioBrushEraseStroke(start());
    expect(isStudioBrushEraseStroke(start())).toBe(false);
    expect(isStudioBrushEraseStroke(start({ drawMode: "eraser" }))).toBe(false);
    expect(isStudioBrushEraseStroke({ ...erase, mode: "pen" })).toBe(false);
    expect(isStudioBrushEraseStroke({ ...erase, kind: "rect" })).toBe(false);
    expect(isStudioBrushEraseStroke({ ...erase, eraseWithBrush: { version: 2 } })).toBe(false);
  });
});

describe("studioStrokeUsesBrushInput", () => {
  it("브러시로 지우는 획도 펜처럼 기울기·속도·자를 받고, 둥근 지우개만 받지 않는다", () => {
    expect(studioStrokeUsesBrushInput(start())).toBe(true);
    expect(studioStrokeUsesBrushInput(start({ drawMode: "shape" }))).toBe(true);
    expect(studioStrokeUsesBrushInput(toStudioBrushEraseStroke(start()))).toBe(true);
    expect(studioStrokeUsesBrushInput(start({ drawMode: "eraser" }))).toBe(false);
  });
});

describe("studioBrushEraseStrokePaintView", () => {
  it("칠하는 모든 기본 브러시에서 원래 펜 획과 같은 그리기 입력을 되돌려 준다", () => {
    for (const brush of paintBrushIds) {
      const pen = start({ brush, brushOpacity: 0.5 });
      const view = studioBrushEraseStrokePaintView(toStudioBrushEraseStroke(pen));

      expect(view, brush).toEqual(pen);
      expect(isStudioBrushEraseStroke(view), brush).toBe(false);
    }
  });

  it("브러시와 맞지 않는 칠 모델이 들어 있으면 버리고 그린다", () => {
    const erase = toStudioBrushEraseStroke(start({ brush: "pen", brushOpacity: 1 }));
    const view = studioBrushEraseStrokePaintView({
      ...erase,
      eraseWithBrush: { version: 1, paintModel: "bounded-flow-v2" },
    });

    expect(view.mode).toBe("pen");
    expect(view.paintModel).toBeUndefined();
  });
});
