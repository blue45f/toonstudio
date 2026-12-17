import { describe, expect, it } from "vitest";

import {
  IDENTITY_PRESSURE_CURVE,
  applyPressureCurve,
  buildIncomeCalendar,
  calculateNetIncome,
  calculateSpineThickness,
  calibratePressureCurve,
  checkPrintSpec,
  diagnosePen,
  requiredGrossForNet,
} from "./print-pen-income-model";

describe("책등 두께", () => {
  it("페이지 수→장수(올림)와 종이 두께로 책등을 계산한다", () => {
    const result = calculateSpineThickness({
      pageCount: 201,
      paperThicknessMmPerSheet: 0.1,
      bindingAllowanceMm: 1.5,
    });
    expect(result.sheetCount).toBe(101);
    expect(result.spineThicknessMm).toBeCloseTo(101 * 0.1 + 1.5);
    expect(result.allowanceIncluded).toBe(true);
  });

  it("종이 두께를 모르면 두께를 지어내지 않고 null이다", () => {
    const result = calculateSpineThickness({ pageCount: 200 });
    expect(result.sheetCount).toBe(100);
    expect(result.spineThicknessMm).toBeNull();
    expect(result.allowanceIncluded).toBe(false);
  });

  it("잘못된 페이지 수는 RangeError다", () => {
    expect(() => calculateSpineThickness({ pageCount: 0 })).toThrow(RangeError);
    expect(() => calculateSpineThickness({ pageCount: 10.5 })).toThrow(RangeError);
  });
});

describe("인쇄 규격 사전 검사", () => {
  it("도련·해상도·안전 여백·페이지 크기를 입력 규격과 대조한다", () => {
    // 100×150mm + 도련 3mm → 인쇄 크기 106×156mm.
    // 106mm=4.173in → 1252px이면 약 300dpi.
    const report = checkPrintSpec({
      trimWidthMm: 100,
      trimHeightMm: 150,
      bleedMm: 3,
      requiredBleedMm: 3,
      imageWidthPx: 1252,
      imageHeightPx: 1843,
      requiredDpi: 300,
      contentWithinSafeMargin: true,
      expectedTrimWidthMm: 100,
      expectedTrimHeightMm: 150,
    });
    expect(report.printWidthMm).toBe(106);
    expect(report.printHeightMm).toBe(156);
    expect(report.effectiveDpiX).toBeCloseTo(300, 0);
    expect(report.overall).toBe("pass");
    expect(report.checks.every((check) => check.status === "pass")).toBe(true);
  });

  it("도련 부족·해상도 부족은 fail이고 근거 수치가 detail에 들어간다", () => {
    const report = checkPrintSpec({
      trimWidthMm: 100,
      trimHeightMm: 150,
      bleedMm: 1,
      requiredBleedMm: 3,
      imageWidthPx: 500,
      imageHeightPx: 750,
      requiredDpi: 300,
    });
    // skipped 항목이 있어도 fail이 있으면 overall은 fail이다.
    expect(report.overall).toBe("fail");
    const bleed = report.checks.find((check) => check.checkId === "bleed");
    expect(bleed?.status).toBe("fail");
    expect(bleed?.detail.ko).toContain("{bleedMm}");
    expect(bleed?.detailValues).toEqual({ bleedMm: 1, requiredBleedMm: 3 });
    const resolution = report.checks.find((check) => check.checkId === "resolution");
    expect(resolution?.status).toBe("fail");
    expect(resolution?.detail.ko).toContain("요구 {requiredDpi}dpi");
    expect(resolution?.detail.en).toContain("{requiredDpi}dpi");
    expect(resolution?.detailValues.requiredDpi).toBe(300);
  });

  it("요구값을 모르는 항목은 skipped이고 전부 skipped면 unknown이다(규격을 지어내지 않음)", () => {
    const report = checkPrintSpec({ trimWidthMm: 100, trimHeightMm: 150 });
    expect(report.overall).toBe("unknown");
    expect(report.checks.every((check) => check.status === "skipped")).toBe(true);
    expect(report.printWidthMm).toBeNull();
    expect(report.effectiveDpiX).toBeNull();
  });

  it("통과와 skipped가 섞이면 pass가 아니라 partial이다", () => {
    const report = checkPrintSpec({
      trimWidthMm: 100,
      trimHeightMm: 150,
      expectedTrimWidthMm: 100,
      expectedTrimHeightMm: 150,
    });
    expect(report.checks.find((check) => check.checkId === "page-size")?.status).toBe("pass");
    expect(report.checks.some((check) => check.status === "skipped")).toBe(true);
    expect(report.overall).toBe("partial");
    const skipped = report.checks.find((check) => check.status === "skipped");
    expect(skipped?.detail.en.length).toBeGreaterThan(0);
    expect(skipped?.detailValues).toEqual({});
  });

  it("페이지 크기 허용 오차를 적용한다", () => {
    const within = checkPrintSpec({
      trimWidthMm: 100.4,
      trimHeightMm: 150,
      expectedTrimWidthMm: 100,
      expectedTrimHeightMm: 150,
      trimToleranceMm: 0.5,
    });
    expect(within.checks.find((check) => check.checkId === "page-size")?.status).toBe("pass");
    const outside = checkPrintSpec({
      trimWidthMm: 101,
      trimHeightMm: 150,
      expectedTrimWidthMm: 100,
      expectedTrimHeightMm: 150,
      trimToleranceMm: 0.5,
    });
    expect(outside.overall).toBe("fail");
    expect(
      outside.checks.find((check) => check.checkId === "page-size")?.detailValues,
    ).toEqual({
      trimWidthMm: 101,
      trimHeightMm: 150,
      expectedTrimWidthMm: 100,
      expectedTrimHeightMm: 150,
    });
  });
});

describe("펜 진단·필압 곡선", () => {
  it("활성화·포화 지점과 단조성 위반을 찾는다", () => {
    const diagnosis = diagnosePen([
      { input: 0, output: 0 },
      { input: 0.2, output: 0 },
      { input: 0.3, output: 0.4 },
      { input: 0.5, output: 0.3 },
      { input: 0.6, output: 1 },
      { input: 1, output: 1 },
    ]);
    expect(diagnosis.activationInput).toBe(0.3);
    expect(diagnosis.saturationInput).toBe(0.6);
    expect(diagnosis.monotonicViolations).toBe(1);
    expect(diagnosis.issues).toContain("non-monotonic");
    expect(diagnosis.issues).toContain("large-dead-zone");
    expect(diagnosis.issues).toContain("early-saturation");
  });

  it("샘플은 있는데 출력이 한 번도 활성화되지 않으면 no-activation이다", () => {
    const diagnosis = diagnosePen([
      { input: 0, output: 0 },
      { input: 0.5, output: 0 },
      { input: 1, output: 0 },
    ]);
    expect(diagnosis.activationInput).toBeNull();
    expect(diagnosis.issues).toContain("no-activation");
    expect(diagnosis.issues).not.toContain("no-samples");
    expect(calibratePressureCurve([
      { input: 0, output: 0 },
      { input: 1, output: 0 },
    ]).curve).toBeNull();
  });

  it("샘플이 없으면 no-samples, 변화가 없으면 no-variation이다", () => {
    expect(diagnosePen([]).issues).toEqual(["no-samples"]);
    const flat = diagnosePen([
      { input: 0.5, output: 0.5 },
      { input: 0.51, output: 0.51 },
    ]);
    expect(flat.issues).toContain("no-variation");
  });

  it("항등 곡선은 입력을 그대로 돌려주고 범위 밖 입력은 자른다", () => {
    expect(applyPressureCurve(0.42, IDENTITY_PRESSURE_CURVE)).toBeCloseTo(0.42);
    expect(applyPressureCurve(1.4, IDENTITY_PRESSURE_CURVE)).toBe(1);
    expect(applyPressureCurve(-0.2, IDENTITY_PRESSURE_CURVE)).toBe(0);
  });

  it("deadZone·saturation·gamma·출력 범위를 적용한다", () => {
    const curve = { deadZone: 0.1, saturation: 0.9, gamma: 2, minOutput: 0.05, maxOutput: 0.95 };
    expect(applyPressureCurve(0.05, curve)).toBe(0.05);
    expect(applyPressureCurve(0.95, curve)).toBe(0.95);
    // 정규화 0.5 → 0.05 + 0.9*0.25 = 0.275
    expect(applyPressureCurve(0.5, curve)).toBeCloseTo(0.275);
    expect(() => applyPressureCurve(0.5, { ...curve, deadZone: 0.9 })).toThrow(RangeError);
  });

  it("샘플에서 deadZone·saturation·gamma를 추정한다", () => {
    // output = ((input-0.1)/0.8)^2 인 합성 샘플.
    const samples = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1].map((input) => ({
      input,
      output: input <= 0.1 ? 0 : input >= 0.9 ? 1 : Math.pow((input - 0.1) / 0.8, 2),
    }));
    const calibration = calibratePressureCurve(samples);
    expect(calibration.curve?.deadZone).toBeCloseTo(0.1);
    expect(calibration.curve?.saturation).toBeCloseTo(0.9);
    expect(calibration.curve?.gamma).toBeCloseTo(2, 5);
    expect(calibration.interiorSampleCount).toBe(3);
  });

  it("내부 샘플이 모자라면 곡선을 지어내지 않고 null이다", () => {
    const calibration = calibratePressureCurve([
      { input: 0, output: 0 },
      { input: 1, output: 1 },
    ]);
    expect(calibration.curve).toBeNull();
    expect(calibration.interiorSampleCount).toBe(0);
  });
});

describe("수입 달력·실수령 역산", () => {
  it("한 달 달력을 만들고 실수령을 아는 건만 합산한다", () => {
    const calendar = buildIncomeCalendar(
      [
        { entryId: "a", date: "2026-03-02", grossAmount: 100_000, feeAmount: 10_000, taxAmount: 3_000 },
        { entryId: "b", date: "2026-03-02", grossAmount: 50_000 },
        { entryId: "c", date: "2026-03-31", grossAmount: 20_000, feeAmount: 2_000, taxAmount: 600 },
        { entryId: "other-month", date: "2026-04-01", grossAmount: 999 },
        { entryId: "broken", date: "2026-02-30", grossAmount: 999 },
      ],
      "2026-03",
    );
    expect(calendar.days).toHaveLength(31);
    const march2 = calendar.days.find((day) => day.date === "2026-03-02");
    expect(march2?.entryCount).toBe(2);
    expect(march2?.grossTotal).toBe(150_000);
    expect(march2?.knownNetTotal).toBe(87_000);
    expect(march2?.incompleteCount).toBe(1);
    expect(calendar.monthGrossTotal).toBe(170_000);
    expect(calendar.monthKnownNetTotal).toBe(87_000 + 17_400);
    expect(calendar.incompleteCount).toBe(1);
    expect(calendar.excludedEntryIds).toEqual(["other-month", "broken"]);
    expect(calendar.days.find((day) => day.date === "2026-03-01")?.knownNetTotal).toBeNull();
  });

  it("수수료·세금이 NaN·무한대면 실수령을 모르는 건으로 두고 합계를 오염시키지 않는다", () => {
    const calendar = buildIncomeCalendar(
      [
        { entryId: "ok", date: "2026-03-02", grossAmount: 100_000, feeAmount: 10_000, taxAmount: 3_000 },
        { entryId: "nan-fee", date: "2026-03-02", grossAmount: 50_000, feeAmount: Number.NaN, taxAmount: 1_000 },
        { entryId: "inf-tax", date: "2026-03-03", grossAmount: 20_000, feeAmount: 2_000, taxAmount: Number.POSITIVE_INFINITY },
        { entryId: "neg-inf-fee", date: "2026-03-03", grossAmount: 10_000, feeAmount: Number.NEGATIVE_INFINITY, taxAmount: 0 },
      ],
      "2026-03",
    );
    const march2 = calendar.days.find((day) => day.date === "2026-03-02");
    expect(march2?.grossTotal).toBe(150_000);
    expect(march2?.knownNetTotal).toBe(87_000);
    expect(march2?.incompleteCount).toBe(1);
    const march3 = calendar.days.find((day) => day.date === "2026-03-03");
    expect(march3?.knownNetTotal).toBeNull();
    expect(march3?.incompleteCount).toBe(2);
    expect(calendar.monthKnownNetTotal).toBe(87_000);
    expect(calendar.incompleteCount).toBe(3);
  });

  it("윤년 2월은 29일까지 만든다", () => {
    expect(buildIncomeCalendar([], "2028-02").days).toHaveLength(29);
    expect(buildIncomeCalendar([], "2026-02").days).toHaveLength(28);
    expect(() => buildIncomeCalendar([], "2026-13")).toThrow(RangeError);
  });

  it("총액 기준과 수수료 차감 후 기준으로 실수령을 계산한다", () => {
    const grossBase = calculateNetIncome({ grossAmount: 100_000, feeRate: 0.1, taxRate: 0.03 });
    expect(grossBase.feeAmount).toBeCloseTo(10_000);
    expect(grossBase.taxAmount).toBeCloseTo(3_000);
    expect(grossBase.netAmount).toBeCloseTo(87_000);

    const afterFee = calculateNetIncome({
      grossAmount: 100_000,
      feeRate: 0.1,
      taxRate: 0.03,
      taxBase: "after-fee",
    });
    expect(afterFee.taxAmount).toBeCloseTo(2_700);
    expect(afterFee.netAmount).toBeCloseTo(87_300);
  });

  it("목표 실수령에서 필요 총액을 역산하고 재계산으로 검증한다", () => {
    const result = requiredGrossForNet({ targetNetAmount: 87_000, feeRate: 0.1, taxRate: 0.03 });
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.requiredGrossAmount).toBe(100_000);
      expect(result.breakdown.netAmount).toBeGreaterThanOrEqual(87_000);
    }

    const rounded = requiredGrossForNet({
      targetNetAmount: 100_000,
      feeRate: 0.1,
      taxRate: 0.03,
      fixedFeeAmount: 1_000,
      roundingUnit: 100,
    });
    expect(rounded.status).toBe("ok");
    if (rounded.status === "ok") {
      expect(rounded.requiredGrossAmount % 100).toBe(0);
      expect(rounded.breakdown.netAmount).toBeGreaterThanOrEqual(100_000);
    }

    const afterFee = requiredGrossForNet({
      targetNetAmount: 87_300,
      feeRate: 0.1,
      taxRate: 0.03,
      taxBase: "after-fee",
    });
    expect(afterFee.status).toBe("ok");
    if (afterFee.status === "ok") expect(afterFee.requiredGrossAmount).toBe(100_000);
  });

  it("수수료율+세율이 총액을 다 먹으면 impossible이다", () => {
    const result = requiredGrossForNet({ targetNetAmount: 10_000, feeRate: 0.6, taxRate: 0.4 });
    expect(result).toEqual({ status: "impossible", reason: "deductions-consume-gross" });
  });

  it("비율이 범위를 벗어나면 RangeError다(기본 요율을 지어내지 않음)", () => {
    expect(() => calculateNetIncome({ grossAmount: 100, feeRate: 1, taxRate: 0 })).toThrow(RangeError);
    expect(() => requiredGrossForNet({ targetNetAmount: 100, feeRate: -0.1, taxRate: 0 })).toThrow(
      RangeError,
    );
    expect(() =>
      calculateNetIncome({ grossAmount: 100, feeRate: Number.NaN, taxRate: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      calculateNetIncome({ grossAmount: 100, feeRate: 0, taxRate: Number.POSITIVE_INFINITY }),
    ).toThrow(RangeError);
    expect(() =>
      requiredGrossForNet({ targetNetAmount: 100, feeRate: Number.POSITIVE_INFINITY, taxRate: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      requiredGrossForNet({ targetNetAmount: 100, feeRate: 0, taxRate: Number.NaN }),
    ).toThrow(RangeError);
  });
});

describe("print-pen-income-model RangeError 계약과 쓸 수 없는 요구값", () => {
  it("종이 두께·제본 여유가 잘못되면 RangeError다", () => {
    expect(() =>
      calculateSpineThickness({ pageCount: 100, paperThicknessMmPerSheet: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      calculateSpineThickness({
        pageCount: 100,
        paperThicknessMmPerSheet: 0.1,
        bindingAllowanceMm: -1,
      }),
    ).toThrow(RangeError);
  });

  it("쓸 수 없는 선택 요구값은 fail이 아니라 skipped다", () => {
    const report = checkPrintSpec({
      trimWidthMm: 100,
      trimHeightMm: 100,
      bleedMm: 3,
      requiredBleedMm: Number.NaN,
      imageWidthPx: 1000,
      imageHeightPx: 1000,
      requiredDpi: 0,
      expectedTrimWidthMm: Number.POSITIVE_INFINITY,
      expectedTrimHeightMm: 100,
      trimToleranceMm: -1,
    });
    expect(report.checks.map((check) => [check.checkId, check.status])).toEqual([
      ["bleed", "skipped"],
      ["resolution", "skipped"],
      ["safe-margin", "skipped"],
      ["page-size", "skipped"],
    ]);
    expect(report.overall).toBe("unknown");
  });

  it("필압 곡선과 원시 필압이 계약을 어기면 RangeError다", () => {
    expect(() => applyPressureCurve(Number.NaN, IDENTITY_PRESSURE_CURVE)).toThrow(RangeError);
    expect(() =>
      applyPressureCurve(0.5, { ...IDENTITY_PRESSURE_CURVE, gamma: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      applyPressureCurve(0.5, { ...IDENTITY_PRESSURE_CURVE, minOutput: 0.8, maxOutput: 0.2 }),
    ).toThrow(RangeError);
    expect(() =>
      applyPressureCurve(0.5, { ...IDENTITY_PRESSURE_CURVE, deadZone: Number.NaN }),
    ).toThrow(RangeError);
  });

  it("연월 형식과 금액·올림 단위가 잘못되면 RangeError다", () => {
    expect(() => buildIncomeCalendar([], "2026-3")).toThrow(RangeError);
    expect(() => calculateNetIncome({ grossAmount: -1, feeRate: 0, taxRate: 0 })).toThrow(
      RangeError,
    );
    expect(() =>
      calculateNetIncome({ grossAmount: 100, feeRate: 0, taxRate: 0, fixedFeeAmount: -1 }),
    ).toThrow(RangeError);
    expect(() => requiredGrossForNet({ targetNetAmount: -1, feeRate: 0, taxRate: 0 })).toThrow(
      RangeError,
    );
    expect(() =>
      requiredGrossForNet({ targetNetAmount: 100, feeRate: 0, taxRate: 0, roundingUnit: 0 }),
    ).toThrow(RangeError);
  });
});
