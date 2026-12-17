/**
 * 인쇄 사전 검사·책등 계산, 펜 진단·필압 곡선, 수입 달력·실수령 역산 — 순수 모델.
 *
 * 수치 규율: 종이 두께·재단 여백·요구 해상도·수수료율·세율은 전부 입력값이다.
 * 이 모듈은 어떤 인쇄소 규격이나 플랫폼 수수료·세율도 기본값으로 지어내지 않는다.
 * 재료가 없으면 결과는 null/unknown으로 남고, 검사 항목은 skipped로 드러난다.
 * 선택 요구값(요구 도련·해상도·기대 크기·허용 오차)이 비유한하거나 음수처럼
 * 쓸 수 없는 값이어도 fail로 단정하지 않고 그 검사를 skipped로 남긴다.
 *
 * RangeError 계약: 계약을 어긴 필수 입력은 RangeError를 던진다 — pageCount,
 * trim 크기, 종이 두께(넣은 경우), 필압 곡선과 rawPressure, yearMonth,
 * 금액·수수료율·세율·roundingUnit이 그렇다. bindingAllowanceMm는 종이 두께를
 * 넣었을 때만 검사한다. 재료가 없으면 null·skipped로 남기고, 달력의 깨진
 * 날짜·비유한 총액 건은 excludedEntryIds, 수수료·세금이 비유한한 건은
 * incomplete로 남긴다. 펜 샘플의 비유한값은 버리고 범위 밖 유한값은 0~1로
 * 자른다. 역산 계수가 0 이하면 던지지 않고 impossible로 돌려준다.
 */
import type { BilingualLabel } from "../production-labels";

/* ------------------------------------------------------------------ */
/* 책등 두께                                                           */
/* ------------------------------------------------------------------ */

export interface SpineThicknessInput {
  /** 본문 페이지 수(표지 제외). 양의 정수. */
  readonly pageCount: number;
  /** 종이 한 장(2페이지)의 두께 mm. 인쇄소·종이 사양에서 받아 넣는다. 모르면 생략. */
  readonly paperThicknessMmPerSheet?: number;
  /** 제본 방식에 따른 추가 여유 mm. 모르면 생략(0으로 단정하지 않고 결과에 표시). */
  readonly bindingAllowanceMm?: number;
}

export interface SpineThicknessResult {
  /** 종이 장수 = ceil(pageCount / 2). */
  readonly sheetCount: number;
  /** 책등 두께 mm. 종이 두께를 모르면 null. */
  readonly spineThicknessMm: number | null;
  /** bindingAllowanceMm가 입력에 포함됐는지. false면 여유 없이 계산한 값이다. */
  readonly allowanceIncluded: boolean;
}

function requirePositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name}는 양의 유한한 수여야 해요: ${value}`);
}

/** 페이지 수와 종이 두께로 책등 두께를 계산한다. */
export function calculateSpineThickness(input: SpineThicknessInput): SpineThicknessResult {
  if (!Number.isInteger(input.pageCount) || input.pageCount <= 0) {
    throw new RangeError(`pageCount는 양의 정수여야 해요: ${input.pageCount}`);
  }
  const sheetCount = Math.ceil(input.pageCount / 2);
  if (input.paperThicknessMmPerSheet === undefined) {
    return { sheetCount, spineThicknessMm: null, allowanceIncluded: input.bindingAllowanceMm !== undefined };
  }
  requirePositiveFinite("paperThicknessMmPerSheet", input.paperThicknessMmPerSheet);
  const allowance = input.bindingAllowanceMm ?? 0;
  if (!Number.isFinite(allowance) || allowance < 0) {
    throw new RangeError(`bindingAllowanceMm는 0 이상의 유한한 수여야 해요: ${allowance}`);
  }
  return {
    sheetCount,
    spineThicknessMm: sheetCount * input.paperThicknessMmPerSheet + allowance,
    allowanceIncluded: input.bindingAllowanceMm !== undefined,
  };
}

/* ------------------------------------------------------------------ */
/* 인쇄 규격 사전 검사                                                 */
/* ------------------------------------------------------------------ */

export type PrintCheckId = "bleed" | "resolution" | "safe-margin" | "page-size";
export type PrintCheckStatus = "pass" | "fail" | "skipped";

export interface PrintSpecInput {
  /** 재단 후 페이지 크기 mm. */
  readonly trimWidthMm: number;
  readonly trimHeightMm: number;
  /** 파일에 실제로 들어 있는 도련(재단 여백) mm. 모르면 생략. */
  readonly bleedMm?: number;
  /** 인쇄소가 요구하는 최소 도련 mm. 모르면 생략(검사 자체를 건너뜀). */
  readonly requiredBleedMm?: number;
  /** 원본 이미지 픽셀 크기. 모르면 생략. */
  readonly imageWidthPx?: number;
  readonly imageHeightPx?: number;
  /** 요구 해상도 dpi. 모르면 생략. */
  readonly requiredDpi?: number;
  /** 안전 여백 안쪽에 콘텐츠가 들어와 있는지(어댑터 판정). 모르면 생략. */
  readonly contentWithinSafeMargin?: boolean;
  /** 기대 페이지 크기 mm(규격 대조용). 모르면 생략. */
  readonly expectedTrimWidthMm?: number;
  readonly expectedTrimHeightMm?: number;
  /** 페이지 크기 허용 오차 mm. 기본 0(정확히 일치). */
  readonly trimToleranceMm?: number;
}

export interface PrintCheckResult {
  readonly checkId: PrintCheckId;
  readonly status: PrintCheckStatus;
  /**
   * 사람이 읽을 근거 문구 템플릿. 수치는 넣지 않고 자리표시로 두며,
   * 실제 값(입력에서 계산한 값만)은 detailValues로 따로 건넨다.
   */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

export interface PrintSpecReport {
  /**
   * fail이 하나라도 있으면 fail, 전부 skipped면 unknown,
   * 통과와 skipped가 섞이면 partial(일부만 검사됨), 전부 통과하면 pass.
   * skipped가 있는데 pass로 말하지 않는다.
   */
  readonly overall: "pass" | "fail" | "partial" | "unknown";
  readonly checks: readonly PrintCheckResult[];
  /** 도련 포함 실제 인쇄 크기 mm. 도련을 모르면 null. */
  readonly printWidthMm: number | null;
  readonly printHeightMm: number | null;
  /** 가로·세로 유효 해상도 dpi. 재료가 없으면 각각 null. */
  readonly effectiveDpiX: number | null;
  readonly effectiveDpiY: number | null;
}

const MM_PER_INCH = 25.4;

function effectiveDpi(px: number | undefined, mm: number | null): number | null {
  if (px === undefined || mm === null || !Number.isFinite(px) || px <= 0 || mm <= 0) return null;
  return px / (mm / MM_PER_INCH);
}

/**
 * 인쇄 규격을 사전 검사한다. 요구값이 입력되지 않은 항목은 fail이 아니라
 * skipped로 남긴다 — 규격을 지어내 통과·실패를 만들지 않는다.
 */
export function checkPrintSpec(input: PrintSpecInput): PrintSpecReport {
  requirePositiveFinite("trimWidthMm", input.trimWidthMm);
  requirePositiveFinite("trimHeightMm", input.trimHeightMm);
  const bleed = input.bleedMm !== undefined && Number.isFinite(input.bleedMm) && input.bleedMm >= 0
    ? input.bleedMm
    : null;
  const printWidthMm = bleed === null ? null : input.trimWidthMm + bleed * 2;
  const printHeightMm = bleed === null ? null : input.trimHeightMm + bleed * 2;
  // 도련을 모르면 재단 크기 기준으로 해상도를 본다(그 사실을 detail에 적는다).
  const dpiBasisWidthMm = printWidthMm ?? input.trimWidthMm;
  const dpiBasisHeightMm = printHeightMm ?? input.trimHeightMm;
  const effectiveDpiX = effectiveDpi(input.imageWidthPx, dpiBasisWidthMm);
  const effectiveDpiY = effectiveDpi(input.imageHeightPx, dpiBasisHeightMm);

  const checks: PrintCheckResult[] = [];

  const requiredBleedMm =
    input.requiredBleedMm !== undefined &&
    Number.isFinite(input.requiredBleedMm) &&
    input.requiredBleedMm >= 0
      ? input.requiredBleedMm
      : undefined;
  if (bleed === null || requiredBleedMm === undefined) {
    checks.push({
      checkId: "bleed",
      status: "skipped",
      detail: {
        ko: "도련 또는 요구 도련을 몰라 검사하지 않았어요.",
        en: "Bleed or required bleed is unknown, so this check was skipped.",
      },
      detailValues: {},
    });
  } else {
    const ok = bleed >= requiredBleedMm;
    checks.push({
      checkId: "bleed",
      status: ok ? "pass" : "fail",
      detail: {
        ko: "도련 {bleedMm}mm / 요구 {requiredBleedMm}mm",
        en: "Bleed {bleedMm}mm / required {requiredBleedMm}mm",
      },
      detailValues: { bleedMm: bleed, requiredBleedMm },
    });
  }

  const requiredDpi =
    input.requiredDpi !== undefined && Number.isFinite(input.requiredDpi) && input.requiredDpi > 0
      ? input.requiredDpi
      : undefined;
  if (requiredDpi === undefined || effectiveDpiX === null || effectiveDpiY === null) {
    checks.push({
      checkId: "resolution",
      status: "skipped",
      detail: {
        ko: "요구 해상도 또는 이미지 크기를 몰라 검사하지 않았어요.",
        en: "Required resolution or image size is unknown, so this check was skipped.",
      },
      detailValues: {},
    });
  } else {
    const minDpi = Math.min(effectiveDpiX, effectiveDpiY);
    checks.push({
      checkId: "resolution",
      status: minDpi >= requiredDpi ? "pass" : "fail",
      // 기준 표기는 언어 종속 값으로 빼지 않고 템플릿 자체를 나눈다.
      // 자리표시는 양쪽 언어가 같아야 하고, 다른 언어 번역도 기준 문구를 함께 받는다.
      detail:
        bleed === null
          ? {
              ko: "유효 해상도 {effectiveDpi}dpi(재단 크기 기준) / 요구 {requiredDpi}dpi",
              en: "Effective resolution {effectiveDpi}dpi (trim size basis) / required {requiredDpi}dpi",
            }
          : {
              ko: "유효 해상도 {effectiveDpi}dpi(도련 포함 크기 기준) / 요구 {requiredDpi}dpi",
              en: "Effective resolution {effectiveDpi}dpi (bleed-included size basis) / required {requiredDpi}dpi",
            },
      detailValues: {
        effectiveDpi: Math.round(minDpi),
        requiredDpi,
      },
    });
  }

  if (input.contentWithinSafeMargin === undefined) {
    checks.push({
      checkId: "safe-margin",
      status: "skipped",
      detail: {
        ko: "안전 여백 판정 재료가 없어 검사하지 않았어요.",
        en: "No safe-margin material, so this check was skipped.",
      },
      detailValues: {},
    });
  } else {
    checks.push({
      checkId: "safe-margin",
      status: input.contentWithinSafeMargin ? "pass" : "fail",
      detail: input.contentWithinSafeMargin
        ? { ko: "콘텐츠가 안전 여백 안에 있어요.", en: "Content is within the safe margin." }
        : { ko: "콘텐츠가 안전 여백을 벗어났어요.", en: "Content extends beyond the safe margin." },
      detailValues: {},
    });
  }

  const expectedTrimWidthMm =
    input.expectedTrimWidthMm !== undefined &&
    Number.isFinite(input.expectedTrimWidthMm) &&
    input.expectedTrimWidthMm > 0
      ? input.expectedTrimWidthMm
      : undefined;
  const expectedTrimHeightMm =
    input.expectedTrimHeightMm !== undefined &&
    Number.isFinite(input.expectedTrimHeightMm) &&
    input.expectedTrimHeightMm > 0
      ? input.expectedTrimHeightMm
      : undefined;
  const trimToleranceMm =
    input.trimToleranceMm === undefined
      ? 0
      : Number.isFinite(input.trimToleranceMm) && input.trimToleranceMm >= 0
        ? input.trimToleranceMm
        : undefined;
  if (
    expectedTrimWidthMm === undefined ||
    expectedTrimHeightMm === undefined ||
    trimToleranceMm === undefined
  ) {
    checks.push({
      checkId: "page-size",
      status: "skipped",
      detail: {
        ko: "기대 페이지 크기를 몰라 검사하지 않았어요.",
        en: "Expected page size is unknown, so this check was skipped.",
      },
      detailValues: {},
    });
  } else {
    const ok =
      Math.abs(input.trimWidthMm - expectedTrimWidthMm) <= trimToleranceMm &&
      Math.abs(input.trimHeightMm - expectedTrimHeightMm) <= trimToleranceMm;
    checks.push({
      checkId: "page-size",
      status: ok ? "pass" : "fail",
      detail: {
        ko: "페이지 {trimWidthMm}×{trimHeightMm}mm / 기대 {expectedTrimWidthMm}×{expectedTrimHeightMm}mm",
        en: "Page {trimWidthMm}×{trimHeightMm}mm / expected {expectedTrimWidthMm}×{expectedTrimHeightMm}mm",
      },
      detailValues: {
        trimWidthMm: input.trimWidthMm,
        trimHeightMm: input.trimHeightMm,
        expectedTrimWidthMm,
        expectedTrimHeightMm,
      },
    });
  }

  const overall = checks.some((check) => check.status === "fail")
    ? "fail"
    : checks.every((check) => check.status === "skipped")
      ? "unknown"
      : checks.some((check) => check.status === "skipped")
        ? "partial"
        : "pass";
  return { overall, checks, printWidthMm, printHeightMm, effectiveDpiX, effectiveDpiY };
}

/* ------------------------------------------------------------------ */
/* 펜 진단 · 필압 곡선                                                 */
/* ------------------------------------------------------------------ */

/** 필압 샘플 한 점. input=펜이 보낸 원시 필압(0~1), output=앱이 적용한 값(0~1). */
export interface PressureSample {
  readonly input: number;
  readonly output: number;
}

export type PenIssueId =
  | "no-samples"
  | "no-activation"
  | "no-variation"
  | "non-monotonic"
  | "large-dead-zone"
  | "early-saturation";

export interface PenDiagnosis {
  readonly sampleCount: number;
  readonly inputMin: number | null;
  readonly inputMax: number | null;
  /** 출력이 0을 벗어나기 시작하는 가장 작은 입력. 그런 샘플이 없으면 null. */
  readonly activationInput: number | null;
  /** 출력이 포화(>= saturationOutput)에 닿는 가장 작은 입력. 없으면 null. */
  readonly saturationInput: number | null;
  /** 입력이 커졌는데 출력이 줄어든 쌍의 수. */
  readonly monotonicViolations: number;
  readonly issues: readonly PenIssueId[];
}

export interface PenDiagnosisOptions {
  /** 이 입력보다 늦게 활성화되면 large-dead-zone. 기본 0.15(진단 휴리스틱). */
  readonly deadZoneWarnInput?: number;
  /** 이 입력보다 일찍 포화하면 early-saturation. 기본 0.7(진단 휴리스틱). */
  readonly saturationWarnInput?: number;
  /** 포화로 볼 출력값. 기본 0.99. */
  readonly saturationOutput?: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function validSamples(samples: readonly PressureSample[]): PressureSample[] {
  return samples
    .filter((sample) => Number.isFinite(sample.input) && Number.isFinite(sample.output))
    .map((sample) => ({ input: clamp01(sample.input), output: clamp01(sample.output) }))
    .sort((a, b) => a.input - b.input);
}

/** 필압 샘플로 펜 상태를 진단한다. 임계값은 진단 휴리스틱이며 조정 가능하다. */
export function diagnosePen(
  samples: readonly PressureSample[],
  options: PenDiagnosisOptions = {},
): PenDiagnosis {
  return diagnoseSortedSamples(validSamples(samples), options);
}

function diagnoseSortedSamples(
  sorted: readonly PressureSample[],
  options: PenDiagnosisOptions,
): PenDiagnosis {
  if (sorted.length === 0) {
    return {
      sampleCount: 0,
      inputMin: null,
      inputMax: null,
      activationInput: null,
      saturationInput: null,
      monotonicViolations: 0,
      issues: ["no-samples"],
    };
  }
  const saturationOutput = options.saturationOutput ?? 0.99;
  const activation = sorted.find((sample) => sample.output > 0);
  const saturation = sorted.find((sample) => sample.output >= saturationOutput);
  let monotonicViolations = 0;
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (previous && current && current.input > previous.input && current.output < previous.output) {
      monotonicViolations += 1;
    }
  }
  const inputMin = sorted[0]?.input ?? null;
  const inputMax = sorted[sorted.length - 1]?.input ?? null;
  const issues: PenIssueId[] = [];
  // 샘플은 있는데 출력이 한 번도 0을 벗어나지 않으면 펜이 활성화되지 않은 것이다.
  if (activation === undefined) issues.push("no-activation");
  if (inputMin !== null && inputMax !== null && inputMax - inputMin < 0.05) issues.push("no-variation");
  if (monotonicViolations > 0) issues.push("non-monotonic");
  if (activation && activation.input > (options.deadZoneWarnInput ?? 0.15)) issues.push("large-dead-zone");
  if (saturation && saturation.input < (options.saturationWarnInput ?? 0.7)) issues.push("early-saturation");
  return {
    sampleCount: sorted.length,
    inputMin,
    inputMax,
    activationInput: activation?.input ?? null,
    saturationInput: saturation?.input ?? null,
    monotonicViolations,
    issues,
  };
}

/**
 * 필압 보정 곡선. deadZone 이하 입력은 0, saturation 이상은 1로 보고
 * 사이 구간을 gamma 거듭제곱으로 굽힌 뒤 [minOutput, maxOutput]에 펼친다.
 */
export interface PressureCurve {
  readonly deadZone: number;
  readonly saturation: number;
  readonly gamma: number;
  readonly minOutput: number;
  readonly maxOutput: number;
}

export const IDENTITY_PRESSURE_CURVE: PressureCurve = Object.freeze({
  deadZone: 0,
  saturation: 1,
  gamma: 1,
  minOutput: 0,
  maxOutput: 1,
});

function validateCurve(curve: PressureCurve): void {
  const fields: ReadonlyArray<readonly [string, number]> = [
    ["deadZone", curve.deadZone],
    ["saturation", curve.saturation],
    ["gamma", curve.gamma],
    ["minOutput", curve.minOutput],
    ["maxOutput", curve.maxOutput],
  ];
  for (const [name, value] of fields) {
    if (!Number.isFinite(value)) throw new RangeError(`${name}는 유한한 수여야 해요: ${value}`);
  }
  if (curve.deadZone < 0 || curve.saturation > 1 || curve.deadZone >= curve.saturation) {
    throw new RangeError(`deadZone < saturation 이고 둘 다 0~1 안이어야 해요: ${curve.deadZone}, ${curve.saturation}`);
  }
  if (curve.gamma <= 0) throw new RangeError(`gamma는 양수여야 해요: ${curve.gamma}`);
  if (curve.minOutput < 0 || curve.maxOutput > 1 || curve.minOutput > curve.maxOutput) {
    throw new RangeError(`minOutput ≤ maxOutput 이고 둘 다 0~1 안이어야 해요: ${curve.minOutput}, ${curve.maxOutput}`);
  }
}

/** 원시 필압 하나에 보정 곡선을 적용한다. 입력은 0~1로 자른다. */
export function applyPressureCurve(rawPressure: number, curve: PressureCurve): number {
  validateCurve(curve);
  if (!Number.isFinite(rawPressure)) throw new RangeError(`rawPressure는 유한한 수여야 해요: ${rawPressure}`);
  const input = clamp01(rawPressure);
  if (input <= curve.deadZone) return curve.minOutput;
  if (input >= curve.saturation) return curve.maxOutput;
  const normalized = (input - curve.deadZone) / (curve.saturation - curve.deadZone);
  return curve.minOutput + (curve.maxOutput - curve.minOutput) * Math.pow(normalized, curve.gamma);
}

export interface PressureCalibration {
  /** 샘플에서 추정한 보정 곡선. 추정 재료가 모자라면 null. */
  readonly curve: PressureCurve | null;
  readonly diagnosis: PenDiagnosis;
  /** 추정에 쓴 내부 구간(0<output<1) 샘플 수. */
  readonly interiorSampleCount: number;
}

/**
 * 샘플에서 보정 곡선을 추정한다.
 * deadZone=출력이 0인 가장 큰 입력, saturation=포화에 닿는 가장 작은 입력,
 * gamma=내부 샘플의 log-log 최소제곱 기울기. 내부 샘플이 2개 미만이거나
 * 기울기를 구할 수 없으면 curve는 null이다(지어내지 않음).
 */
export function calibratePressureCurve(
  samples: readonly PressureSample[],
  options: PenDiagnosisOptions = {},
): PressureCalibration {
  // 진단과 추정이 같은 정렬 결과를 나눠 쓴다. 샘플이 많으면 정렬이
  // 비용의 대부분이라 두 번 정렬하지 않는다.
  const sorted = validSamples(samples);
  const diagnosis = diagnoseSortedSamples(sorted, options);
  const saturationOutput = options.saturationOutput ?? 0.99;
  const zeroOutputs = sorted.filter((sample) => sample.output === 0);
  const deadZone = zeroOutputs.length === 0 ? 0 : (zeroOutputs[zeroOutputs.length - 1]?.input ?? 0);
  const saturationSample = sorted.find((sample) => sample.output >= saturationOutput);
  const saturation = saturationSample?.input ?? 1;
  const interior = sorted.filter(
    (sample) => sample.input > deadZone && sample.input < saturation && sample.output > 0 && sample.output < 1,
  );
  if (interior.length < 2 || deadZone >= saturation) {
    return { curve: null, diagnosis, interiorSampleCount: interior.length };
  }
  // log(output) = gamma * log(normalizedInput) 의 최소제곱(원점 통과).
  let numerator = 0;
  let denominator = 0;
  for (const sample of interior) {
    const x = Math.log((sample.input - deadZone) / (saturation - deadZone));
    const y = Math.log(sample.output);
    numerator += x * y;
    denominator += x * x;
  }
  if (denominator === 0) return { curve: null, diagnosis, interiorSampleCount: interior.length };
  const gamma = numerator / denominator;
  if (!Number.isFinite(gamma) || gamma <= 0) {
    return { curve: null, diagnosis, interiorSampleCount: interior.length };
  }
  return {
    curve: { deadZone, saturation, gamma, minOutput: 0, maxOutput: 1 },
    diagnosis,
    interiorSampleCount: interior.length,
  };
}

/* ------------------------------------------------------------------ */
/* 수입 달력 · 실수령 역산                                             */
/* ------------------------------------------------------------------ */

/** 수입 한 건. 수수료·세금을 모르면 생략한다 — 실수령을 지어내지 않는다. */
export interface IncomeEntry {
  readonly entryId: string;
  /** YYYY-MM-DD. */
  readonly date: string;
  readonly grossAmount: number;
  readonly feeAmount?: number;
  readonly taxAmount?: number;
  readonly label?: string;
}

export interface IncomeDayTotal {
  readonly date: string;
  readonly entryCount: number;
  readonly grossTotal: number;
  /** 수수료·세금이 모두 기록된 건들의 실수령 합. 그런 건이 없으면 null. */
  readonly knownNetTotal: number | null;
  /** 수수료나 세금이 빠져 실수령을 모르는 건 수. */
  readonly incompleteCount: number;
}

export interface IncomeCalendar {
  /** YYYY-MM. */
  readonly yearMonth: string;
  /** 그 달의 모든 날짜(수입 없는 날 포함). */
  readonly days: readonly IncomeDayTotal[];
  readonly monthGrossTotal: number;
  readonly monthKnownNetTotal: number | null;
  readonly incompleteCount: number;
  /** 날짜 형식이 깨졌거나 그 달 밖이거나 총액이 비유한해 제외한 건의 entryId. */
  readonly excludedEntryIds: readonly string[];
}

function parseDateParts(date: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function entryNet(entry: IncomeEntry): number | null {
  // 수수료·세금이 없거나 NaN·무한대면 실수령을 모르는 건으로 둔다.
  // 그대로 빼면 NaN이 실수령 합계에 섞여 전체가 NaN이 된다.
  if (
    entry.feeAmount === undefined ||
    entry.taxAmount === undefined ||
    !Number.isFinite(entry.feeAmount) ||
    !Number.isFinite(entry.taxAmount)
  ) {
    return null;
  }
  return entry.grossAmount - entry.feeAmount - entry.taxAmount;
}

/** 한 달치 수입 달력을 만든다. 다른 달·깨진 날짜의 건은 excludedEntryIds로 드러낸다. */
export function buildIncomeCalendar(
  entries: readonly IncomeEntry[],
  yearMonth: string,
): IncomeCalendar {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) throw new RangeError(`yearMonth는 YYYY-MM 형식이어야 해요: ${yearMonth}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) throw new RangeError(`month는 1~12여야 해요: ${month}`);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const excludedEntryIds: string[] = [];
  const byDay = new Map<number, IncomeEntry[]>();
  for (const entry of entries) {
    const parts = parseDateParts(entry.date);
    if (!parts || parts.year !== year || parts.month !== month || !Number.isFinite(entry.grossAmount)) {
      excludedEntryIds.push(entry.entryId);
      continue;
    }
    const list = byDay.get(parts.day) ?? [];
    list.push(entry);
    byDay.set(parts.day, list);
  }

  const days: IncomeDayTotal[] = [];
  let monthGrossTotal = 0;
  let monthKnownNet = 0;
  let monthKnownNetCount = 0;
  let incompleteCount = 0;
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dayEntries = byDay.get(day) ?? [];
    let grossTotal = 0;
    let knownNet = 0;
    let knownNetCount = 0;
    let dayIncomplete = 0;
    for (const entry of dayEntries) {
      grossTotal += entry.grossAmount;
      const net = entryNet(entry);
      if (net === null) dayIncomplete += 1;
      else {
        knownNet += net;
        knownNetCount += 1;
      }
    }
    monthGrossTotal += grossTotal;
    monthKnownNet += knownNet;
    monthKnownNetCount += knownNetCount;
    incompleteCount += dayIncomplete;
    days.push({
      date: `${yearMonth}-${String(day).padStart(2, "0")}`,
      entryCount: dayEntries.length,
      grossTotal,
      knownNetTotal: knownNetCount === 0 ? null : knownNet,
      incompleteCount: dayIncomplete,
    });
  }
  return {
    yearMonth,
    days,
    monthGrossTotal,
    monthKnownNetTotal: monthKnownNetCount === 0 ? null : monthKnownNet,
    incompleteCount,
    excludedEntryIds,
  };
}

/** 세금 부과 기준. gross=총액 기준, after-fee=수수료 차감 후 기준. */
export type TaxBase = "gross" | "after-fee";

export interface NetIncomeInput {
  readonly grossAmount: number;
  /** 수수료율(0 이상 1 미만). 입력값이며 기본값이 없다. */
  readonly feeRate: number;
  /** 세율(0 이상 1 미만). 입력값이며 기본값이 없다. */
  readonly taxRate: number;
  readonly fixedFeeAmount?: number;
  readonly taxBase?: TaxBase;
}

export interface NetIncomeBreakdown {
  readonly grossAmount: number;
  readonly feeAmount: number;
  readonly taxAmount: number;
  readonly netAmount: number;
}

function validateRates(feeRate: number, taxRate: number): void {
  for (const [name, rate] of [["feeRate", feeRate], ["taxRate", taxRate]] as const) {
    if (!Number.isFinite(rate) || rate < 0 || rate >= 1) {
      throw new RangeError(`${name}는 0 이상 1 미만이어야 해요: ${rate}`);
    }
  }
}

/** 총액에서 수수료·세금을 빼 실수령을 계산한다. */
export function calculateNetIncome(input: NetIncomeInput): NetIncomeBreakdown {
  validateRates(input.feeRate, input.taxRate);
  if (!Number.isFinite(input.grossAmount) || input.grossAmount < 0) {
    throw new RangeError(`grossAmount는 0 이상의 유한한 수여야 해요: ${input.grossAmount}`);
  }
  const fixedFee = input.fixedFeeAmount ?? 0;
  if (!Number.isFinite(fixedFee) || fixedFee < 0) {
    throw new RangeError(`fixedFeeAmount는 0 이상의 유한한 수여야 해요: ${fixedFee}`);
  }
  const feeAmount = input.grossAmount * input.feeRate + fixedFee;
  const taxBaseAmount = (input.taxBase ?? "gross") === "gross"
    ? input.grossAmount
    : Math.max(0, input.grossAmount - feeAmount);
  const taxAmount = taxBaseAmount * input.taxRate;
  return {
    grossAmount: input.grossAmount,
    feeAmount,
    taxAmount,
    netAmount: input.grossAmount - feeAmount - taxAmount,
  };
}

export interface RequiredGrossInput {
  /** 목표 실수령액. */
  readonly targetNetAmount: number;
  readonly feeRate: number;
  readonly taxRate: number;
  readonly fixedFeeAmount?: number;
  readonly taxBase?: TaxBase;
  /** 총액을 올림할 단위(예: 1, 100). 기본 1. */
  readonly roundingUnit?: number;
}

export type RequiredGrossResult =
  | {
      readonly status: "ok";
      readonly requiredGrossAmount: number;
      /** 그 총액으로 다시 계산한 내역. netAmount가 목표 이상임을 보장한다. */
      readonly breakdown: NetIncomeBreakdown;
    }
  | {
      readonly status: "impossible";
      /** 수수료율+세율 조합으로는 총액을 키워도 실수령이 늘지 않는 경우. */
      readonly reason: "deductions-consume-gross";
    };

/**
 * 목표 실수령에서 필요한 총액을 역산한다.
 * gross 기준: net = gross×(1−feeRate−taxRate) − fixedFee
 * after-fee 기준: net = (gross×(1−feeRate) − fixedFee)×(1−taxRate)
 * 계수가 0 이하이면 impossible로 돌려준다(무한한 총액을 지어내지 않음).
 */
export function requiredGrossForNet(input: RequiredGrossInput): RequiredGrossResult {
  validateRates(input.feeRate, input.taxRate);
  if (!Number.isFinite(input.targetNetAmount) || input.targetNetAmount < 0) {
    throw new RangeError(`targetNetAmount는 0 이상의 유한한 수여야 해요: ${input.targetNetAmount}`);
  }
  const fixedFee = input.fixedFeeAmount ?? 0;
  if (!Number.isFinite(fixedFee) || fixedFee < 0) {
    throw new RangeError(`fixedFeeAmount는 0 이상의 유한한 수여야 해요: ${fixedFee}`);
  }
  const roundingUnit = input.roundingUnit ?? 1;
  if (!Number.isFinite(roundingUnit) || roundingUnit <= 0) {
    throw new RangeError(`roundingUnit은 양의 유한한 수여야 해요: ${roundingUnit}`);
  }
  const taxBase = input.taxBase ?? "gross";
  const coefficient = taxBase === "gross"
    ? 1 - input.feeRate - input.taxRate
    : (1 - input.feeRate) * (1 - input.taxRate);
  if (coefficient <= 0) return { status: "impossible", reason: "deductions-consume-gross" };
  const fixedTerm = taxBase === "gross" ? fixedFee : fixedFee * (1 - input.taxRate);
  const exactGross = (input.targetNetAmount + fixedTerm) / coefficient;
  const requiredGrossAmount = Math.ceil(exactGross / roundingUnit) * roundingUnit;
  return {
    status: "ok",
    requiredGrossAmount,
    breakdown: calculateNetIncome({
      grossAmount: requiredGrossAmount,
      feeRate: input.feeRate,
      taxRate: input.taxRate,
      fixedFeeAmount: fixedFee,
      taxBase,
    }),
  };
}
