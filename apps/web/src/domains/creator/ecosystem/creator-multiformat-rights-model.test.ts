import { describe, expect, it } from "vitest";

import {
  MULTIFORMAT_SAMPLE_MANUSCRIPTS,
  evaluateMultiFormatAndRights,
  evaluateRightsBomXRay,
} from "./creator-multiformat-rights-model";

describe("creator-multiformat-rights-model", () => {
  it("evaluates Naver 690px, Kakao, Social 4-cut (1:1 and 4:5), and Print A4 simultaneously", () => {
    const eval45 = evaluateMultiFormatAndRights(MULTIFORMAT_SAMPLE_MANUSCRIPTS.mixedReview.json, "4:5");
    expect(eval45.formats.map((f) => f.formatId)).toEqual([
      "naver-vertical",
      "kakao-page",
      "social-4cut",
      "print-a4",
    ]);

    const naver = eval45.formats.find((f) => f.formatId === "naver-vertical")!;
    const social45 = eval45.formats.find((f) => f.formatId === "social-4cut")!;
    const print = eval45.formats.find((f) => f.formatId === "print-a4")!;

    expect(naver.targetWidthPx).toBe(690);
    expect(social45.sliceHeightPx).toBe(1350);
    expect(print.targetWidthPx).toBe(2480);

    // Mixed sample includes cut-2 with 4% safeMarginPct & 16px font -> triggers warnings/checks
    expect(naver.safeZoneStatus).toBe("warn");
    expect(naver.legibilityStatus).toBe("warn");

    const eval11 = evaluateMultiFormatAndRights(MULTIFORMAT_SAMPLE_MANUSCRIPTS.mixedReview.json, "1:1");
    expect(eval11.formats.find((f) => f.formatId === "social-4cut")?.sliceHeightPx).toBe(1080);
  });

  it("classifies CC0, Commercial, Attribution, and NC/GPL conflicts in Rights BOM X-Ray", () => {
    const report = evaluateRightsBomXRay([
      { id: "a1", name: "옥상 세트", category: "3d", author: "ToonStudio", license: "CC0" },
      { id: "a2", name: "G펜", category: "brush", author: "ToonStudio", license: "Commercial" },
      { id: "a3", name: "본문 폰트", category: "font", author: "Creator", license: "CC-BY-4.0" },
      { id: "a4", name: "테스트 텍스처", category: "texture", author: "Someone", license: "CC-BY-NC-4.0" },
      { id: "a5", name: "오픈 소스 필터", category: "texture", author: "GPL Author", license: "GPL" },
    ]);

    expect(report.counts).toEqual({
      cc0: 1,
      commercial: 1,
      attribution: 1,
      conflict: 2,
    });
    expect(report.overallSignal).toBe("red");
    expect(report.commercialExportAllowed).toBe(false);
  });

  it("generates green commercial clearance and TXT/JSON credit sheets for clean manuscripts", () => {
    const clean = evaluateMultiFormatAndRights(MULTIFORMAT_SAMPLE_MANUSCRIPTS.commercialClean.json, "4:5");
    expect(clean.rightsXRay.overallSignal).toBe("green");
    expect(clean.rightsXRay.commercialExportAllowed).toBe(true);
    expect(clean.creditSheetText).toContain("[출고 크레딧 시트]");
    expect(clean.creditSheetText).toContain("통과 가능");
    const parsedJson = JSON.parse(clean.creditSheetJson) as { commercialExportAllowed: boolean; formats: unknown[] };
    expect(parsedJson.commercialExportAllowed).toBe(true);
    expect(parsedJson.formats).toHaveLength(4);
  });
});
