import { describe, expect, it, vi } from "vitest";

import { createToolStateStore } from "../cuttoon-editor/state/toolStateStore";
import type { DrawMode } from "../workspace/editor-tool-model";
import { executeStudioPrimaryCanvasToolTransition } from "../workspace/primary-canvas-tool-transition";
import { normalizeStudioToolOperationMemory } from "../workspace/tool-operation-memory";
import { applyStudioDrawModeWithOperation } from "./studio-host-draw-options-helpers";

function createDrawingTools(penWidth = 7, eraserWidth = 26) {
  const initial = normalizeStudioToolOperationMemory({});
  const memory = {
    paint: { ...initial.paint, strokeWidth: penWidth },
    erase: { ...initial.erase, strokeWidth: eraserWidth },
  };
  const tools = createToolStateStore({ tool: "draw", brushId: memory.paint.brushId, strokeWidth: penWidth });
  const restore = vi.fn((operation: keyof typeof memory) => {
    const snapshot = memory[operation];
    tools.setBrushId(snapshot.brushId);
    tools.setStrokeWidth(snapshot.strokeWidth);
  });
  const switchMode = (next: DrawMode) => applyStudioDrawModeWithOperation(next, tools.setDrawMode, restore);
  return { memory, tools, restore, switchMode };
}

describe("픽셀 도구를 거친 펜과 지우개 설정 복원", () => {
  it("펜 7px → 픽셀 → 지우개 26px → 픽셀 → 펜 7px 순서에서 각 도구의 굵기를 유지한다", () => {
    const { memory, tools, restore, switchMode } = createDrawingTools();
    const select = (drawMode: DrawMode) => executeStudioPrimaryCanvasToolTransition(
      {
        current: { tool: "draw", drawMode: tools.getState().drawMode },
        next: { tool: "draw", drawMode },
        activeStroke: false,
      },
      { cancelActiveStroke: vi.fn(), disarm: vi.fn(), setTool: tools.setTool, setDrawMode: switchMode },
    );

    select("pixel");
    tools.setStrokeWidth(15);
    expect(restore).not.toHaveBeenCalled();
    select("eraser");
    expect(tools.getState()).toMatchObject({
      drawMode: "eraser", brushId: memory.erase.brushId, strokeWidth: 26, lastNonPixelStrokeWidth: 26,
    });

    select("pixel");
    tools.setStrokeWidth(3);
    select("pen");
    expect(tools.getState()).toMatchObject({
      drawMode: "pen", brushId: memory.paint.brushId, strokeWidth: 7, lastNonPixelStrokeWidth: 7,
    });
    expect(restore.mock.calls).toEqual([["erase"], ["paint"]]);
  });

  it("모드를 직접 복원할 때 도착한 도구의 굵기에 픽셀 반올림이나 상한을 적용하지 않는다", () => {
    const { tools, switchMode } = createDrawingTools(7.5, 96);
    switchMode("pixel");
    switchMode("eraser");
    expect(tools.getState().strokeWidth).toBe(96);
    switchMode("pixel");
    expect(tools.getState()).toMatchObject({ strokeWidth: 64, lastNonPixelStrokeWidth: 96 });
    switchMode("pen");
    expect(tools.getState()).toMatchObject({ strokeWidth: 7.5, lastNonPixelStrokeWidth: 7.5 });
  });

  it("그리기 설정이 따로 없는 도형과 올가미 채우기는 마지막 일반 굵기를 이어 쓴다", () => {
    const { tools, restore, switchMode } = createDrawingTools();
    switchMode("pixel");
    tools.setStrokeWidth(31);
    switchMode("shape");
    switchMode("lasso-fill");
    expect(tools.getState()).toMatchObject({ strokeWidth: 7, lastNonPixelStrokeWidth: 7 });
    expect(restore).not.toHaveBeenCalled();
  });
});
