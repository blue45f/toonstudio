// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { createStudioTextAt } from "./studio-pending-text-insert";
import {
  deleteStudioTextStylePreset,
  readStudioNewTextStylePatch,
  resetStudioTextStylePresetsForTests,
  saveStudioTextStylePreset,
  setStudioTextStylePresetForNewText,
  STUDIO_TEXT_STYLE_PRESET_LIMIT,
} from "./studio-text-style-presets";

import type { TextEl } from "../studio-element-model";

function sample(fontSize = 28): TextEl {
  return {
    id: "source",
    type: "text",
    text: "대사",
    x: 4,
    y: 8,
    width: 100,
    fontSize,
    fill: "#112233",
    rotation: 12,
    font: "Pretendard",
    letterSpacing: 2,
    baselineShift: 6,
    dominantBaseline: "hanging",
  };
}

describe("text style presets", () => {
  it("keeps the words and position out of a saved style", () => {
    resetStudioTextStylePresetsForTests();
    const saved = saveStudioTextStylePreset(sample());
    expect(saved?.name).toBe("모양 1");
    expect(saved?.patch).toMatchObject({
      fontSize: 28,
      fill: "#112233",
      font: "Pretendard",
      letterSpacing: 2,
      baselineShift: 6,
      dominantBaseline: "hanging",
    });
    expect(saved?.patch).not.toHaveProperty("text");
    expect(saved?.patch).not.toHaveProperty("x");
    resetStudioTextStylePresetsForTests();
  });

  it("starts a new text block from the marked style", () => {
    resetStudioTextStylePresetsForTests();
    const saved = saveStudioTextStylePreset(sample(18));
    expect(saved).not.toBeNull();
    setStudioTextStylePresetForNewText(saved!.id);
    const created = createStudioTextAt("fresh", 200, 100, "#000000");
    expect(created).toMatchObject({
      id: "fresh",
      text: "텍스트",
      x: 90,
      y: 76,
      width: 220,
      rotation: 0,
      fontSize: 18,
      fill: "#112233",
      baselineShift: 6,
    });
    expect(readStudioNewTextStylePatch().fontSize).toBe(18);
    deleteStudioTextStylePreset(saved!.id);
    expect(createStudioTextAt("plain", 0, 0, "#abcdef").fontSize).toBe(40);
    expect(createStudioTextAt("plain", 0, 0, "#abcdef").fill).toBe("#abcdef");
    resetStudioTextStylePresetsForTests();
  });

  it("restores only styling even if the saved preset contains unrelated fields", async () => {
    const key = "toonstudio:text-style-presets:v1";
    localStorage.setItem(key, JSON.stringify({ nextNumber: 2, presets: [{
      id: "text-style-1", name: "모양 1", forNewText: true, patch: sample(22),
    }] }));
    vi.resetModules();
    const restored = await import("./studio-text-style-presets");
    try {
      expect(restored.readStudioNewTextStylePatch()).toEqual({
        fontSize: 22, fill: "#112233", font: "Pretendard",
        letterSpacing: 2, baselineShift: 6, dominantBaseline: "hanging",
      });
    } finally {
      restored.resetStudioTextStylePresetsForTests();
    }
  });

  it("stops at the preset limit", () => {
    resetStudioTextStylePresetsForTests();
    for (let index = 0; index < STUDIO_TEXT_STYLE_PRESET_LIMIT; index += 1) {
      expect(saveStudioTextStylePreset(sample())).not.toBeNull();
    }
    expect(saveStudioTextStylePreset(sample())).toBeNull();
    resetStudioTextStylePresetsForTests();
  });
});
