import { describe, expect, it } from "vitest";
import { buildAutoCheckLoop } from "./auto-check-loop";

describe("자동 검사 고리", () => {
  it("문제 컷을 페이지별로 묶고 행동을 붙인다", () => {
    const result = buildAutoCheckLoop({
      issues: [
        { code: "IMAGE_WIDTHS_INCONSISTENT", severity: "warning", message: "너비가 달라요", path: "pages[1].images[0]" },
        { code: "PAGE_WITHOUT_IMAGE", severity: "error", message: "이미지가 없어요", path: "pages[1]" },
        { code: "AI_DISCLOSURE_MISSING", severity: "error", message: "고지가 없어요" },
      ],
      checksRun: { spec: true, disclosure: true },
    });
    expect(result.problemCuts[0]).toMatchObject({ key: "page-1", errorCount: 1, warningCount: 1 });
    expect(result.problemCuts[0]?.actions).toContain("regenerate-candidate");
    expect(result.regenerationCandidates).toEqual(["page-1"]);
    expect(result.checksNotRun).toContain("consistency");
    expect(result.checksNotRun).toContain("lettering");
  });

  it("문제가 없으면 빈 목록이고 실행하지 않은 검사를 숨기지 않는다", () => {
    const result = buildAutoCheckLoop({ issues: [], checksRun: { spec: true } });
    expect(result.problemCuts).toEqual([]);
    expect(result.checksRun).toEqual(["spec"]);
  });
});
