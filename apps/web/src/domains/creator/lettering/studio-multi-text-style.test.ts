import { describe, expect, it } from "vitest";

import type { BubbleEl, DrawEl, TextEl } from "../studio-element-model";
import {
  applyStudioMultiTextFill,
  applyStudioMultiTextFontSize,
  resolveStudioMultiTextStyle,
} from "./studio-multi-text-style";

function text(id: string, fontSize: number, fill: string): TextEl {
  return { id, type: "text", text: id, x: 0, y: 0, width: 80, fontSize, fill, rotation: 0 };
}

function bubble(id: string, fontSize: number, textFill: string): BubbleEl {
  return {
    id,
    type: "bubble",
    variant: "speech",
    text: id,
    x: 0,
    y: 0,
    width: 80,
    height: 40,
    fill: "#ffffff",
    textFill,
    rotation: 0,
    fontSize,
  };
}

function draw(id: string): DrawEl {
  return { id, type: "draw", points: [0, 0, 10, 10], stroke: "#000", strokeWidth: 2 };
}

describe("shared text style", () => {
  it("reports a shared size and a mixed fill, and skips locked text", () => {
    const elements = [text("a", 24, "#111111"), bubble("b", 24, "#222222"), draw("c")];
    const open = resolveStudioMultiTextStyle(elements, ["a", "b", "c"]);
    expect(open.fontSize).toBe(24);
    expect(open.fontSizeMixed).toBe(false);
    expect(open.fillMixed).toBe(true);
    expect(open.targets).toHaveLength(2);

    const locked = resolveStudioMultiTextStyle(elements, ["a", "b"], {
      isLocked: (element) => element.id === "a",
    });
    expect(locked.targets.map((element) => element.id)).toEqual(["b"]);
    expect(locked.lockedCount).toBe(1);
    expect(locked.fill).toBe("#222222");
  });

  it("applies one size and one letter color without recoloring the bubble body", () => {
    const elements = [text("a", 24, "#111111"), bubble("b", 18, "#333333"), draw("c")];
    const sized = applyStudioMultiTextFontSize(elements, ["a", "b", "c"], 32);
    expect(sized[0]).toMatchObject({ fontSize: 32 });
    expect(sized[1]).toMatchObject({ fontSize: 32 });
    expect(sized[2]).toBe(elements[2]);

    const colored = applyStudioMultiTextFill(sized, ["a", "b"], "#abcdef");
    expect(colored[0]).toMatchObject({ fill: "#abcdef" });
    expect(colored[1]).toMatchObject({ textFill: "#abcdef", fill: "#ffffff" });
    expect(applyStudioMultiTextFontSize(colored, ["a"], 32)[0]).toBe(colored[0]);
  });
});
