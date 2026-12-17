import { describe, expect, it } from "vitest";

import { PRINT_EPUB_PRESETS, buildPrintEpubChecks } from "./print-epub-spec-plan";

describe("인쇄·EPUB·동인지 규격 골격", () => {
  it("미확인 규격은 숫자로 적지 않는다", () => {
    expect(PRINT_EPUB_PRESETS.every((preset) => preset.trimLabelKo === null)).toBe(true);
    expect(PRINT_EPUB_PRESETS.map((preset) => preset.labelKo)).toEqual([
      "단행본 인쇄", "EPUB", "동인지 입고",
    ]);
  });

  it("입력이 없으면 검사를 통과로 바꾸지 않는다", () => {
    const checks = buildPrintEpubChecks({ presetId: "print-book" });
    expect(checks.every((check) => check.status === "needs-confirmation")).toBe(true);
  });

  it("EPUB은 대체 텍스트를, 인쇄는 도련과 색상을 본다", () => {
    const epub = buildPrintEpubChecks({ presetId: "epub", hasImageAltText: false });
    expect(epub.find((check) => check.id === "alt-text")?.status).toBe("warn");
    const print = buildPrintEpubChecks({
      presetId: "doujinshi-intake", hasBleed: true, colorMode: "rgb",
    });
    expect(print.find((check) => check.id === "bleed")?.status).toBe("pass");
    expect(print.find((check) => check.id === "color")?.status).toBe("warn");
  });
});
