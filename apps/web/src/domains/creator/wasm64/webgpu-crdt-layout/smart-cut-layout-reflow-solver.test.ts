import { describe, expect, it } from "vitest";
import {
  computeBalloonBoxForLegibility,
  reflowCanonicalCutsToFormat,
  verifyReflowReadabilityInvariants,
  type CanonicalCutSpec,
  type ReflowSolution,
} from "./smart-cut-layout-reflow-solver";

const cut = (textLengthChars: number): CanonicalCutSpec => ({
  cutId: "fixture", orderIndex: 0, intrinsicAspectRatio: 2, importanceWeight: 1,
  dramaticPacingBeat: "climax", focalAnchor: { xNorm: 0.5, yNorm: 0.5 },
  balloons: [{
    balloonId: "balloon", speakerOrder: 0, textLengthChars, sourceFontSizePx: 12,
    sourceCutWidthPx: 800, anchorNorm: { xNorm: 0.3, yNorm: 0.2 },
  }],
});
const reflow = (textLengthChars: number) => reflowCanonicalCutsToFormat([cut(textLengthChars)], {
  format: "shortform-vertical-video", safeAreaRectPx: { x: 0, y: 0, width: 200, height: 100 },
});

describe("smart-cut-layout estimated balloon text fit", () => {
  it("200자 말풍선의 기존 배치·글자 크기를 보존하지만 과밀을 가독성 실패로 보고한다", () => {
    const solution = reflow(200);
    expect(solution.cuts[0]!.rectPx).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    const balloon = solution.cuts[0]!.balloons[0]!;
    expect(balloon.rectPx).toEqual({ x: 11.19, y: 4, width: 164.78, height: 78 });
    expect(balloon.effectiveFontSizePx).toBe(11);
    expect(balloon.textFit).toMatchObject({
      status: "estimated-overflow", reason: "height-overflow",
      // The existing sizing model uses unrounded width: 12 columns and 17 lines.
      // Re-flooring the rounded display width can spuriously produce 11 columns.
      estimatedUsableColumns: 12, requiredHeightPx: 288.64, availableHeightPx: 78,
    });
    const report = verifyReflowReadabilityInvariants(solution);
    expect(report.minFontThresholdSatisfied).toBe(true);
    expect(report.valid).toBe(false);
    expect(report.violations).toEqual([expect.stringContaining("말풍선 추정 텍스트 넘침")]);
    expect(report.violations[0]).toContain("balloon");
  });

  it("평범한 짧은 대사는 최소 글자 크기를 유지하면서 추정 적합 상태를 보고한다", () => {
    const solution = reflow(8);
    const balloon = solution.cuts[0]!.balloons[0]!;
    expect(balloon.effectiveFontSizePx).toBe(11);
    expect(balloon.textFit?.status).toBe("estimated-fits");
    expect(verifyReflowReadabilityInvariants(solution).valid).toBe(true);
  });

  it("너무 좁아 추정 글자 한 열도 들어가지 않는 경우 높이만으로 적합을 주장하지 않는다", () => {
    const box = computeBalloonBoxForLegibility({
      balloon: cut(8).balloons[0]!, targetCutWidthPx: 20, targetCutHeightPx: 100,
    });
    expect(box.effectiveFontSizePx).toBe(11);
    expect(box.widthPx).toBe(35.2);
    expect(box.textFit).toMatchObject({
      status: "estimated-overflow", reason: "no-usable-column",
      estimatedUsableColumns: 0, requiredHeightPx: null,
    });
  });

  it("유효하지 않은 추정 입력은 적합으로 표시하지 않는다", () => {
    const box = computeBalloonBoxForLegibility({
      balloon: { ...cut(8).balloons[0]!, textLengthChars: Number.NaN },
      targetCutWidthPx: 200, targetCutHeightPx: 100,
    });
    expect(box.textFit.status).toBe("unverified");
    expect(box.textFit.reason).toBe("invalid-metrics");
  });

  it("예전 typed snapshot의 검증 근거가 없으면 미검증으로 명시한다", () => {
    const solution = reflow(8);
    const currentCut = solution.cuts[0]!;
    const { textFit: _evidence, ...legacyBalloon } = currentCut.balloons[0]!;
    expect(_evidence).toBeDefined();
    const legacy: ReflowSolution = { ...solution, cuts: [{ ...currentCut, balloons: [legacyBalloon] }] };
    const report = verifyReflowReadabilityInvariants(legacy);
    expect(report.valid).toBe(false);
    expect(report.minFontThresholdSatisfied).toBe(true);
    expect(report.violations).toEqual([expect.stringContaining("말풍선 추정 텍스트 적합 미검증")]);
  });
});
