import { describe, expect, it } from "vitest";

import { resolveStudioActiveToolCommandId } from "../studio-active-tool-command";
import { resolveStudioFocusActiveTool } from "../studio-shell/studio-focus-quick-controls-bridge";

const base = { tool: "select", drawMode: "pen" } as const;

describe("픽셀 선택 도구의 현재 명령", () => {
  it.each([
    ["wand", "tool.magic-wand"],
    ["quick-select", "tool.quick-select"],
    ["brush", "tool.selection-brush"],
  ] as const)("%s를 쓰면 도움말과 집중 화면에 같은 도구를 표시한다", (pixelTool, commandId) => {
    expect(resolveStudioActiveToolCommandId({ ...base, pixelSelectionTool: pixelTool })).toBe(commandId);
    expect(resolveStudioFocusActiveTool({ ...base, pixelTool, pixelToolArmed: true })).toBe(commandId);
    expect(resolveStudioFocusActiveTool({ ...base, pixelTool, pixelToolArmed: false })).toBe("tool.select");
  });

  it("다른 도구가 포인터를 쓰면 기존 우선순위를 따른다", () => {
    expect(resolveStudioActiveToolCommandId({
      ...base, pixelSelectionTool: "quick-select", quickMaskArmed: true,
    })).toBe("select.quick-mask");
    expect(resolveStudioFocusActiveTool({
      ...base, pixelTool: "brush", pixelToolArmed: true, eyedropperActive: true,
    })).toBe("tool.eyedropper");
  });
});
