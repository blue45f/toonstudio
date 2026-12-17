/**
 * 폰트 라이선스 원장 + 모바일 가독성 검사 + 목소리별 식자 프리셋 — 순수 판정 모델.
 *
 * 폰트 라이선스 사실은 이 모델이 지어내지 않는다. 상업 사용·임베딩·재배포
 * 허용 여부는 작가가 확인해 입력한 기록만 쓰고, 기록이 없거나 "unknown"이면
 * 허용으로 치지 않고 확인 필요로 남긴다. "denied"는 차단이다.
 *
 * 모바일 가독성 검사는 글자 크기·행간·한 줄 글자 수를 입력 기준값과 비교할
 * 뿐이다. 기준값은 호출자가 정하며, 기본값은 조정 가능한 출발점일 뿐
 * 어떤 규격의 사실 주장이 아니다. 재료(크기·행간)를 모르면 검사하지 않는다.
 *
 * 목소리별(화자별) 식자 프리셋은 화자마다 폰트·크기·색을 고정해 대사 톤이
 * 흔들리지 않게 한다. 프리셋이 가리키는 폰트도 원장 판정을 그대로 받는다.
 */
import type { BilingualLabel } from "../production-labels";

/** 허용 여부. unknown은 "아직 확인 안 함"이며 허용이 아니다. */
export type FontRightState = "allowed" | "denied" | "unknown";

export type FontUseKind = "commercial" | "embedding" | "redistribution";

export const FONT_USE_KINDS: readonly FontUseKind[] = Object.freeze([
  "commercial",
  "embedding",
  "redistribution",
]);

export const FONT_USE_LABELS: Readonly<Record<FontUseKind, BilingualLabel>> = Object.freeze({
  commercial: { ko: "상업 사용", en: "Commercial use" },
  embedding: { ko: "임베딩", en: "Embedding" },
  redistribution: { ko: "재배포", en: "Redistribution" },
});

/** 폰트 한 종의 라이선스 기록. rights는 작가가 확인한 입력값만 담는다. */
export interface FontLicenseRecord {
  readonly fontId: string;
  readonly familyName: string;
  /**
   * 용도별 허용 여부. 키가 빠져 있으면 확인하지 않은 것으로 보아 unknown으로
   * 판정한다 — allowed로 기록된 용도만 허용이다.
   */
  readonly rights: Partial<Readonly<Record<FontUseKind, FontRightState>>>;
  /** 확인 근거 메모(예: 라이선스 문서 위치). 모델이 내용을 검증하지는 않는다. */
  readonly evidenceNote?: string;
  /** 확인한 날짜(YYYY-MM-DD). 호출자가 제공한다. */
  readonly verifiedOn?: string;
}

export interface FontLicenseLedger {
  readonly records: readonly FontLicenseRecord[];
}

export type FontLedgerIssueCode = "duplicate-font-id" | "empty-font-id" | "empty-family-name";

export interface FontLedgerIssue {
  readonly code: FontLedgerIssueCode;
  readonly fontId?: string;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

export function validateFontLicenseLedger(ledger: FontLicenseLedger): readonly FontLedgerIssue[] {
  const issues: FontLedgerIssue[] = [];
  const seen = new Set<string>();
  for (const record of ledger.records) {
    if (!record.fontId.trim()) {
      issues.push({
        code: "empty-font-id",
        detail: { ko: "fontId가 비어 있는 기록이 있어요.", en: "A record has an empty fontId." },
        detailValues: {},
      });
      continue;
    }
    if (seen.has(record.fontId)) {
      issues.push({
        code: "duplicate-font-id",
        fontId: record.fontId,
        detail: { ko: "폰트 기록이 겹쳐요: {fontId}", en: "Duplicate font record: {fontId}" },
        detailValues: { fontId: record.fontId },
      });
    }
    seen.add(record.fontId);
    if (!record.familyName.trim()) {
      issues.push({
        code: "empty-family-name",
        fontId: record.fontId,
        detail: { ko: "폰트 이름이 비어 있어요: {fontId}", en: "Font family name is empty: {fontId}" },
        detailValues: { fontId: record.fontId },
      });
    }
  }
  return issues;
}

/** 기록을 넣거나 같은 fontId 기록을 교체한다. 입력 원장은 바꾸지 않는다. */
export function upsertFontLicenseRecord(
  ledger: FontLicenseLedger,
  record: FontLicenseRecord,
): FontLicenseLedger {
  const rest = ledger.records.filter((existing) => existing.fontId !== record.fontId);
  return { records: [...rest, record] };
}

export function fontLicenseRecord(ledger: FontLicenseLedger, fontId: string): FontLicenseRecord | null {
  return ledger.records.find((record) => record.fontId === fontId) ?? null;
}

/** 이 폰트를 어디에 쓰려는지의 입력. intendedUses가 비면 판정할 사용이 없는 것이다. */
export interface FontUsageRequest {
  readonly fontId: string;
  readonly intendedUses: readonly FontUseKind[];
}

export type FontUsageStatus = "allowed" | "blocked" | "needs-confirmation" | "no-record" | "no-intended-use";

export interface FontUsageResult {
  readonly fontId: string;
  readonly familyName: string | null;
  readonly status: FontUsageStatus;
  /** denied라서 막힌 사용 종류. */
  readonly deniedUses: readonly FontUseKind[];
  /** unknown이라 확인이 필요한 사용 종류. */
  readonly unknownUses: readonly FontUseKind[];
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

export interface FontUsageEvaluation {
  readonly results: readonly FontUsageResult[];
  readonly ledgerIssues: readonly FontLedgerIssue[];
  /**
   * 요청이 있고 원장 오류가 없으며 전부 allowed일 때만 true.
   * 확인 필요·기록 없음·빈 요청은 통과가 아니다.
   */
  readonly canShip: boolean;
  readonly blockedFontIds: readonly string[];
  readonly needsConfirmationFontIds: readonly string[];
}

function useNames(uses: readonly FontUseKind[], language: "ko" | "en"): string {
  if (language === "ko") return uses.map((use) => FONT_USE_LABELS[use].ko).join("·");
  // 영어 문장 중간에 들어가므로 라벨 첫 글자만 소문자로 낮춘다.
  // 원시 id(commercial 등)를 그대로 적으면 한국어 쪽 라벨 표기와 어긋난다.
  return uses
    .map((use) => {
      const label = FONT_USE_LABELS[use].en;
      return label.charAt(0).toLowerCase() + label.slice(1);
    })
    .join(", ");
}

/**
 * 쓰려는 폰트들을 원장과 대조한다. 같은 폰트 요청이 여러 번 오면 사용 종류를
 * 합쳐 한 번만 판정한다. 기록이 없는 폰트는 허용으로 치지 않는다.
 */
export function evaluateFontUsages(
  ledger: FontLicenseLedger,
  requests: readonly FontUsageRequest[],
): FontUsageEvaluation {
  const ledgerIssues = validateFontLicenseLedger(ledger);
  const usesByFont = new Map<string, Set<FontUseKind>>();
  for (const request of requests) {
    const uses = usesByFont.get(request.fontId) ?? new Set<FontUseKind>();
    for (const use of request.intendedUses) uses.add(use);
    usesByFont.set(request.fontId, uses);
  }

  // 폰트마다 원장을 find로 훑으면 폰트 수 × 원장 크기가 된다. 먼저
  // 색인하되, 중복 id는 find와 마찬가지로 첫 기록을 쓴다.
  const recordByFontId = new Map<string, FontLicenseRecord>();
  for (const record of ledger.records) {
    if (!recordByFontId.has(record.fontId)) recordByFontId.set(record.fontId, record);
  }
  const results: FontUsageResult[] = [...usesByFont.entries()].map(([fontId, useSet]) => {
    const intendedUses = FONT_USE_KINDS.filter((use) => useSet.has(use));
    const record = recordByFontId.get(fontId) ?? null;
    if (intendedUses.length === 0) {
      return {
        fontId,
        familyName: record?.familyName ?? null,
        status: "no-intended-use",
        deniedUses: [],
        unknownUses: [],
        detail: { ko: "쓰려는 용도가 지정되지 않았어요.", en: "No intended use was specified." },
        detailValues: {},
      };
    }
    if (!record) {
      return {
        fontId,
        familyName: null,
        status: "no-record",
        deniedUses: [],
        unknownUses: intendedUses,
        detail: {
          ko: "라이선스 기록이 없어요: {fontId}",
          en: "No license record for font: {fontId}",
        },
        detailValues: { fontId },
      };
    }
    const deniedUses = intendedUses.filter((use) => record.rights?.[use] === "denied");
    // allowed로 기록된 용도만 허용이다. 키 누락·unknown·알 수 없는 값은 확인 필요로 남긴다.
    const unknownUses = intendedUses.filter((use) => {
      const state = record.rights?.[use];
      return state !== "allowed" && state !== "denied";
    });
    if (deniedUses.length > 0) {
      return {
        fontId,
        familyName: record.familyName,
        status: "blocked",
        deniedUses,
        unknownUses,
        detail: {
          ko: "{familyName}: {usesKo}이(가) 허용되지 않는다고 기록돼 있어요.",
          en: "{familyName}: not allowed for {usesEn}.",
        },
        detailValues: {
          familyName: record.familyName,
          usesKo: useNames(deniedUses, "ko"),
          usesEn: useNames(deniedUses, "en"),
        },
      };
    }
    if (unknownUses.length > 0) {
      return {
        fontId,
        familyName: record.familyName,
        status: "needs-confirmation",
        deniedUses,
        unknownUses,
        detail: {
          ko: "{familyName}: {usesKo} 허용 여부를 아직 확인하지 않았어요.",
          en: "{familyName}: permission not confirmed yet for {usesEn}.",
        },
        detailValues: {
          familyName: record.familyName,
          usesKo: useNames(unknownUses, "ko"),
          usesEn: useNames(unknownUses, "en"),
        },
      };
    }
    return {
      fontId,
      familyName: record.familyName,
      status: "allowed",
      deniedUses,
      unknownUses,
      detail: {
        ko: "{familyName}: 쓰려는 용도가 모두 허용으로 기록돼 있어요.",
        en: "{familyName}: all intended uses are recorded as allowed.",
      },
      detailValues: { familyName: record.familyName },
    };
  });

  return {
    results,
    ledgerIssues,
    canShip:
      results.length > 0 &&
      ledgerIssues.length === 0 &&
      results.every((result) => result.status === "allowed"),
    blockedFontIds: results.filter((r) => r.status === "blocked").map((r) => r.fontId),
    needsConfirmationFontIds: results
      .filter((r) => r.status === "needs-confirmation" || r.status === "no-record")
      .map((r) => r.fontId),
  };
}

/** 모바일 가독성 기준값. 전부 호출자가 조정할 수 있는 입력이다. */
export interface MobileReadabilityThresholds {
  readonly minFontSizePx: number;
  /** 행간/글자 크기 비율의 하한. */
  readonly minLineHeightRatio: number;
  /** 한 줄 글자 수 상한. 재료가 있을 때만 검사한다. */
  readonly maxCharactersPerLine?: number;
}

/** 조정 가능한 출발점일 뿐 규격 주장이 아니다. 작품·플랫폼에 맞게 바꿔 쓴다. */
export const DEFAULT_MOBILE_READABILITY_THRESHOLDS: MobileReadabilityThresholds = Object.freeze({
  minFontSizePx: 14,
  minLineHeightRatio: 1.3,
});

/** 검사 대상 식자 한 건. 모르는 값은 undefined로 두면 그 항목은 검사하지 않는다. */
export interface LetteringSample {
  readonly id: string;
  readonly fontSizePx?: number;
  /** 행간(px). lineHeightRatio가 있으면 그쪽을 우선한다. */
  readonly lineHeightPx?: number;
  readonly lineHeightRatio?: number;
  readonly charactersPerLine?: number;
}

export type ReadabilityIssueCode = "font-too-small" | "line-height-too-tight" | "line-too-long";

export interface ReadabilityIssue {
  readonly code: ReadabilityIssueCode;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

export interface LetteringReadabilityResult {
  readonly sampleId: string;
  /** 실제로 검사한 항목 이름들. 재료가 없어 건너뛴 항목은 들어가지 않는다. */
  readonly checkedAspects: readonly ("font-size" | "line-height" | "line-length")[];
  readonly issues: readonly ReadabilityIssue[];
  /** 검사한 항목이 있고 문제가 없을 때만 true. 검사 자체를 못 했으면 null. */
  readonly readable: boolean | null;
}

function lineHeightRatioOf(sample: LetteringSample): number | null {
  if (typeof sample.lineHeightRatio === "number" && Number.isFinite(sample.lineHeightRatio)) {
    return sample.lineHeightRatio;
  }
  if (
    typeof sample.lineHeightPx === "number" && Number.isFinite(sample.lineHeightPx) &&
    typeof sample.fontSizePx === "number" && sample.fontSizePx > 0
  ) {
    return sample.lineHeightPx / sample.fontSizePx;
  }
  return null;
}

/** 식자 표본 하나의 모바일 가독성을 기준값과 비교한다. */
export function checkLetteringReadability(
  sample: LetteringSample,
  thresholds: MobileReadabilityThresholds = DEFAULT_MOBILE_READABILITY_THRESHOLDS,
): LetteringReadabilityResult {
  const checkedAspects: ("font-size" | "line-height" | "line-length")[] = [];
  const issues: ReadabilityIssue[] = [];

  if (typeof sample.fontSizePx === "number" && Number.isFinite(sample.fontSizePx)) {
    checkedAspects.push("font-size");
    if (sample.fontSizePx < thresholds.minFontSizePx) {
      issues.push({
        code: "font-too-small",
        detail: {
          ko: "글자 크기가 기준보다 작아요: {fontSizePx}px (기준 {minFontSizePx}px)",
          en: "Font size is below the threshold: {fontSizePx}px (min {minFontSizePx}px)",
        },
        detailValues: { fontSizePx: sample.fontSizePx, minFontSizePx: thresholds.minFontSizePx },
      });
    }
  }

  const ratio = lineHeightRatioOf(sample);
  if (ratio !== null) {
    checkedAspects.push("line-height");
    if (ratio < thresholds.minLineHeightRatio) {
      issues.push({
        code: "line-height-too-tight",
        detail: {
          ko: "행간이 기준보다 좁아요: 비율 {ratio} (기준 {minLineHeightRatio})",
          en: "Line height is tighter than the threshold: ratio {ratio} (min {minLineHeightRatio})",
        },
        detailValues: { ratio: ratio.toFixed(2), minLineHeightRatio: thresholds.minLineHeightRatio },
      });
    }
  }

  if (
    thresholds.maxCharactersPerLine !== undefined &&
    typeof sample.charactersPerLine === "number" &&
    Number.isFinite(sample.charactersPerLine)
  ) {
    checkedAspects.push("line-length");
    if (sample.charactersPerLine > thresholds.maxCharactersPerLine) {
      issues.push({
        code: "line-too-long",
        detail: {
          ko: "한 줄이 기준보다 길어요: {charactersPerLine}자 (기준 {maxCharactersPerLine}자)",
          en: "Line is longer than the threshold: {charactersPerLine} chars (max {maxCharactersPerLine})",
        },
        detailValues: {
          charactersPerLine: sample.charactersPerLine,
          maxCharactersPerLine: thresholds.maxCharactersPerLine,
        },
      });
    }
  }

  return {
    sampleId: sample.id,
    checkedAspects,
    issues,
    readable: checkedAspects.length === 0 ? null : issues.length === 0,
  };
}

/** 화자(목소리)별 식자 프리셋. 색은 #RRGGBB 형식만 받는다. */
export interface SpeakerLetteringPreset {
  readonly speakerId: string;
  readonly speakerName?: string;
  readonly fontId: string;
  readonly fontSizePx: number;
  readonly lineHeightRatio?: number;
  readonly colorHex: string;
  readonly letterSpacingEm?: number;
  /** 강조 대사인지 같은 표시용 꼬리표. 판정에는 쓰지 않는다. */
  readonly emphasis?: "normal" | "shout" | "whisper" | "narration";
}

export type SpeakerPresetIssueCode =
  | "duplicate-speaker-id"
  | "empty-speaker-id"
  | "empty-font-id"
  | "invalid-font-size"
  | "invalid-color";

export interface SpeakerPresetIssue {
  readonly code: SpeakerPresetIssueCode;
  readonly speakerId?: string;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(colorHex: string): boolean {
  return HEX_COLOR_PATTERN.test(colorHex.trim());
}

export function validateSpeakerLetteringPresets(
  presets: readonly SpeakerLetteringPreset[],
): readonly SpeakerPresetIssue[] {
  const issues: SpeakerPresetIssue[] = [];
  const seen = new Set<string>();
  for (const preset of presets) {
    if (!preset.speakerId.trim()) {
      issues.push({
        code: "empty-speaker-id",
        detail: { ko: "speakerId가 비어 있는 프리셋이 있어요.", en: "A preset has an empty speakerId." },
        detailValues: {},
      });
      continue;
    }
    if (seen.has(preset.speakerId)) {
      issues.push({
        code: "duplicate-speaker-id",
        speakerId: preset.speakerId,
        detail: { ko: "화자 프리셋이 겹쳐요: {speakerId}", en: "Duplicate speaker preset: {speakerId}" },
        detailValues: { speakerId: preset.speakerId },
      });
    }
    seen.add(preset.speakerId);
    if (!preset.fontId.trim()) {
      issues.push({
        code: "empty-font-id",
        speakerId: preset.speakerId,
        detail: { ko: "폰트가 지정되지 않았어요: {speakerId}", en: "No font specified for speaker: {speakerId}" },
        detailValues: { speakerId: preset.speakerId },
      });
    }
    if (!Number.isFinite(preset.fontSizePx) || preset.fontSizePx <= 0) {
      issues.push({
        code: "invalid-font-size",
        speakerId: preset.speakerId,
        detail: { ko: "글자 크기는 0보다 커야 해요: {speakerId}", en: "Font size must be greater than 0: {speakerId}" },
        detailValues: { speakerId: preset.speakerId },
      });
    }
    if (!isValidHexColor(preset.colorHex)) {
      issues.push({
        code: "invalid-color",
        speakerId: preset.speakerId,
        detail: { ko: "색은 #RRGGBB 형식이어야 해요: {speakerId}", en: "Color must be #RRGGBB: {speakerId}" },
        detailValues: { speakerId: preset.speakerId },
      });
    }
  }
  return issues;
}

/**
 * 화자 프리셋을 찾는다. 없으면 defaultSpeakerId 프리셋으로 떨어지고,
 * 그것도 없으면 null이다 — 없는 프리셋을 지어내지 않는다.
 */
export function resolveSpeakerLetteringPreset(
  presets: readonly SpeakerLetteringPreset[],
  speakerId: string,
  defaultSpeakerId?: string,
): SpeakerLetteringPreset | null {
  return (
    presets.find((preset) => preset.speakerId === speakerId) ??
    (defaultSpeakerId ? presets.find((preset) => preset.speakerId === defaultSpeakerId) ?? null : null)
  );
}

function relativeLuminance(colorHex: string): number | null {
  if (!isValidHexColor(colorHex)) return null;
  const hex = colorHex.trim().slice(1);
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/**
 * 두 색의 대비 비율(1~21). 배경색을 아는 경우에만 호출자가 검사한다.
 * 형식이 잘못된 색이면 null을 돌려준다.
 */
export function colorContrastRatio(foregroundHex: string, backgroundHex: string): number | null {
  const foreground = relativeLuminance(foregroundHex);
  const background = relativeLuminance(backgroundHex);
  if (foreground === null || background === null) return null;
  const lighter = Math.max(foreground, background);
  const darker = Math.min(foreground, background);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface SpeakerPresetAudit {
  readonly presetIssues: readonly SpeakerPresetIssue[];
  readonly readability: readonly LetteringReadabilityResult[];
  /** 프리셋 폰트들의 원장 판정(상업 사용 기준은 호출자가 intendedUses로 정한다). */
  readonly fontUsage: FontUsageEvaluation;
  /** 프리셋이 있고 오류 없음 + 가독성 문제 없음 + 폰트 판정 통과일 때만 true. */
  readonly ready: boolean;
}

/**
 * 프리셋 묶음을 한 번에 점검한다: 형식, 모바일 가독성, 폰트 라이선스.
 * intendedUses는 이 작품이 폰트를 어떻게 쓰는지의 입력이다.
 */
export function auditSpeakerLetteringPresets(
  presets: readonly SpeakerLetteringPreset[],
  ledger: FontLicenseLedger,
  intendedUses: readonly FontUseKind[],
  thresholds: MobileReadabilityThresholds = DEFAULT_MOBILE_READABILITY_THRESHOLDS,
): SpeakerPresetAudit {
  const presetIssues = validateSpeakerLetteringPresets(presets);
  const readability = presets.map((preset) =>
    checkLetteringReadability(
      { id: preset.speakerId, fontSizePx: preset.fontSizePx, lineHeightRatio: preset.lineHeightRatio },
      thresholds,
    ),
  );
  const fontUsage = evaluateFontUsages(
    ledger,
    presets.map((preset) => ({ fontId: preset.fontId, intendedUses })),
  );
  return {
    presetIssues,
    readability,
    fontUsage,
    ready:
      presets.length > 0 &&
      presetIssues.length === 0 &&
      readability.every((result) => result.readable === true) &&
      fontUsage.canShip,
  };
}
