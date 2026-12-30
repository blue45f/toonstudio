import { describe, expect, it } from "vitest";

import { createStudioBrushImportReport, studioBrushImportSummary } from "./studio-brush-import-feedback";
import type { StudioBrushPackImportResult } from "./studio-brush-pack-import-types";

const ko = (text: string) => text;
const en = (_text: string, english: string) => english;
const result: StudioBrushPackImportResult = {
  format: "sutg", brushes: [], unmapped: ["Ink:ToolProperty.Density"],
  warnings: [{ code: "warn.passthrough", params: { text: "ToolProperty.Name ".repeat(100) } }],
  unsupported: [{ scope: "semantic", code: "sut-field", message: "ToolProperty.Opacity" }],
  rights: {
    authors: ["Brush author"], licenses: ["CC0"], tags: [],
    websites: ["https://example.test"], emails: ["brush@example.test"],
  },
};

describe("브러시 가져오기 성공 안내", () => {
  it("저장 결과의 추가·중복 수만 세고 원본과 내부 코드, 연락처는 알림에 싣지 않는다", () => {
    const report = createStudioBrushImportReport({
      result, saved: { savedCount: 2, skippedDuplicateCount: 1 },
    }, "sqlite");
    expect(studioBrushImportSummary(report, ko)).toBe("브러시 2개 추가 · 중복 1개 제외 · 일부 설정은 옮기지 못했어요.");
    expect(studioBrushImportSummary(report, en)).toBe("Added 2 brushes · Skipped 1 duplicate · Some settings couldn’t be converted.");
    expect(report).not.toHaveProperty("brushes");
    expect(report).not.toHaveProperty("materialized");
    expect(report.rights).toEqual(result.rights);
    expect(report.unmapped).toEqual(result.unmapped);
    expect(report.unsupported).toEqual(result.unsupported);
  });

  it("권리 정보와 단순 참고 경고는 변환 실패로 세지 않고 임시 세션만 표시한다", () => {
    const report = createStudioBrushImportReport({
      result: { ...result, unmapped: [], unsupported: [] },
      saved: { savedCount: 1, skippedDuplicateCount: 0 },
    }, "memory-session");
    expect(studioBrushImportSummary(report, en)).toBe("Added 1 brush · This session only");
    expect(studioBrushImportSummary(report, ko)).toBe("브러시 1개 추가 · 이번 세션만 사용");
  });

  it("미지원 리소스와 중복을 설정 누락으로 과장하지 않는다", () => {
    const report = createStudioBrushImportReport({
      result: { ...result, unmapped: [], unsupported: [{ scope: "resource", code: "tip", message: "Tip" }] },
      saved: { savedCount: 0, skippedDuplicateCount: 3 },
    }, "sqlite");
    expect(studioBrushImportSummary(report, en)).toBe("Added 0 brushes · Skipped 3 duplicates · Some items couldn’t be converted.");
  });
});
