import { describe, expect, it } from "vitest";

import { STUDIO_BLEND_MODE_IDS, isStudioBlendModeId, type StudioBlendModeId } from "./studio-blend-mode";
import { isStudioCompositePath } from "./studio-composite-folder";

describe("STUDIO_BLEND_MODE_IDS", () => {
  it("레이어 목록이 보이는 순서대로 적고 반전을 맨 뒤에 둔다", () => {
    expect(STUDIO_BLEND_MODE_IDS).toEqual([
      "source-over", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "lighter", "color-burn",
      "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity",
      "linear-dodge", "linear-burn", "vivid-light", "linear-light", "pin-light", "hard-mix", "darker-color", "lighter-color",
      "subtract", "divide",
      "invert",
    ]);
    expect(new Set(STUDIO_BLEND_MODE_IDS).size).toBe(28);
  });

  it("어느 모드든 합성 폴더에 그대로 적힌다", () => {
    for (const blendMode of STUDIO_BLEND_MODE_IDS) expect(isStudioCompositePath([{ id: "folder", blendMode }])).toBe(true);
  });
});

describe("isStudioBlendModeId", () => {
  it("목록에 있는 이름만 받는다", () => {
    for (const mode of STUDIO_BLEND_MODE_IDS) expect(isStudioBlendModeId(mode)).toBe(true);
    // 마커는 병합할 때만, 지우기는 지우개만 쓴다. "normal"은 다른 프로그램과 미리보기 계약이 쓰는 이름이다.
    for (const mode of ["marker", "destination-out", "normal", "plus-lighter", "Multiply", "", "constructor", "length", 0, null, undefined, ["invert"]]) {
      expect(isStudioBlendModeId(mode), String(mode)).toBe(false);
    }
  });

  it("받은 값의 형을 좁힌다", () => {
    const stored: unknown = "invert";
    const mode: StudioBlendModeId | null = isStudioBlendModeId(stored) ? stored : null;
    expect(mode).toBe("invert");
  });
});
