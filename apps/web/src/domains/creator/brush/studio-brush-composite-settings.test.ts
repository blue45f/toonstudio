import { describe, expect, it } from "vitest";

import { STUDIO_LAYER_BLEND_MODE_OPTIONS, studioLayerBlendModeLabel } from "../studio-blend-preview";
import {
  STUDIO_BRUSH_BLEND_GROUPS,
  isStudioBrushBlendMode,
  studioBrushBlendFromSettings,
} from "./studio-brush-composite-settings";
import { resolveStudioDraftPreviewCompositeMode } from "./studio-draw-rendering";

const LISTED = STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => id);
const CHOICES = STUDIO_BRUSH_BLEND_GROUPS.flatMap(({ modes }) => modes);
const choice = (id: string) => CHOICES.find((mode) => mode.id === id);

describe("새 획의 혼합 모드", () => {
  it("레이어 목록에 보이는 모드를 모두 쓴다. 보통은 저장하지 않으므로 모드로 치지 않는다", () => {
    expect(LISTED.filter((mode) => !isStudioBrushBlendMode(mode))).toEqual(["source-over"]);
    for (const mode of ["invert", "marker", "destination-out", "normal", "plus-lighter", "constructor", "", 1, null, undefined]) {
      expect(isStudioBrushBlendMode(mode), String(mode)).toBe(false);
    }
  });

  it("설정에 적힌 모드를 읽고, 모르는 모드는 보통으로 본다", () => {
    expect(studioBrushBlendFromSettings({ strokeBlendMode: "lighter" })).toBe("lighter");
    expect(studioBrushBlendFromSettings({ strokeBlendMode: "linear-burn" })).toBe("linear-burn");
    for (const settings of [{ strokeBlendMode: "source-over" }, { strokeBlendMode: "invert" }, { strokeBlendMode: "plus-lighter" }, {}, null, "multiply"]) {
      expect(studioBrushBlendFromSettings(settings)).toBeUndefined();
    }
  });

  it("펜 획은 긋는 동안에도 고른 모드를 미리보기에 넘긴다", () => {
    for (const mode of LISTED) expect(resolveStudioDraftPreviewCompositeMode({ mode: "pen", blendMode: mode })).toBe(mode);
    expect(resolveStudioDraftPreviewCompositeMode({ mode: "eraser", blendMode: "lighter" })).toBe("source-over");
  });
});

describe("STUDIO_BRUSH_BLEND_GROUPS", () => {
  it("모드를 용도로 묶고, 묶음 안에서는 레이어 목록의 순서를 지킨다", () => {
    expect(STUDIO_BRUSH_BLEND_GROUPS.map(({ ko, en, modes }) => [ko, en, modes.map(({ id }) => id)])).toEqual([
      ["기본", "Basic", ["source-over"]],
      ["어둡게·그림자", "Darken", ["multiply", "darken", "color-burn", "linear-burn", "darker-color", "subtract"]],
      ["밝게·빛·발광", "Lighten", ["screen", "lighten", "color-dodge", "lighter", "linear-dodge", "lighter-color", "divide"]],
      ["대비·분위기", "Contrast", ["overlay", "hard-light", "soft-light", "difference", "exclusion", "vivid-light", "linear-light", "pin-light", "hard-mix"]],
      ["색감만 바꾸기", "Color only", ["hue", "saturation", "color", "luminosity"]],
    ]);
  });

  it("레이어 목록의 이름을 한국어와 영어로 나눈다. 이름에 든 괄호는 남긴다", () => {
    expect(choice("source-over")).toEqual({ id: "source-over", ko: "보통", en: "Normal" });
    expect(choice("color-dodge")).toEqual({ id: "color-dodge", ko: "색상 닷지", en: "Color Dodge" });
    expect(choice("lighter")).toEqual({ id: "lighter", ko: "더하기(발광)", en: "Add (Glow)" });
    expect(choice("linear-dodge")).toEqual({ id: "linear-dodge", ko: "선형 닷지(더하기)", en: "Linear Dodge" });
    for (const { id, ko, en } of CHOICES) expect(`${ko} (${en})`).toBe(studioLayerBlendModeLabel(id));
  });
});
