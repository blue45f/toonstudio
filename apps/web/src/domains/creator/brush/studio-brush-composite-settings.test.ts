import { describe, expect, it } from "vitest";

import {
  STUDIO_BRUSH_BLEND_LABELS,
  isStudioBrushBlendMode,
  studioBrushBlendEnglishLabel,
  studioBrushBlendFromSettings,
} from "./studio-brush-composite-settings";
import { resolveStudioDraftPreviewCompositeMode } from "./studio-draw-rendering";

describe("브러시 합성 더하기(발광)(CSP·ibisPaint Add (Glow))", () => {
  it("lighter 를 브러시 합성 모드로 받아들이고 설정에서 읽는다", () => {
    expect(STUDIO_BRUSH_BLEND_LABELS.lighter).toBe("더하기(발광)");
    expect(isStudioBrushBlendMode("lighter")).toBe(true);
    expect(studioBrushBlendFromSettings({ strokeBlendMode: "lighter" })).toBe("lighter");
    expect(studioBrushBlendFromSettings({ strokeBlendMode: "plus-lighter" })).toBeUndefined();
  });

  it("영어 이름은 Add (Glow), 나머지는 키에서 만든다", () => {
    expect(studioBrushBlendEnglishLabel("lighter")).toBe("add (glow)");
    expect(studioBrushBlendEnglishLabel("color-dodge")).toBe("color dodge");
    expect(studioBrushBlendEnglishLabel("multiply")).toBe("multiply");
  });

  it("펜 획의 그리는 중 미리보기도 Canvas lighter 로 합성한다", () => {
    expect(resolveStudioDraftPreviewCompositeMode({ mode: "pen", blendMode: "lighter" })).toBe("lighter");
    expect(resolveStudioDraftPreviewCompositeMode({ mode: "eraser", blendMode: "lighter" })).toBe("source-over");
  });
});
