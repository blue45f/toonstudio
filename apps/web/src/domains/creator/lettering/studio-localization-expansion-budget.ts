import {
  bubbleTextBoxHeight,
  bubbleTextBoxWidth,
  withBubbleLetterSpacing,
  type BubbleTextMeasurer,
} from "./studio-bubble-text-fit";
import { segmentGraphemes } from "./studio-kinsoku-line-break";

// ── §1. 텍스트 확장률 자료 ────────────────────────────────────────────────────
//
// 아래 표들은 전부 **출처가 있는 것만** 담는다. 출처가 없는 값은 숫자를 지어내는 대신
// provenance "unpublished"로 남기고, 게이트는 예측 대신 **실측**으로 판정한다(§2 마지막 문단).

/**
 * 확장률 자료의 출처 등급.
 *  · `published`   — 1차 자료에 표로 인쇄된 값.
 *  · `derived`     — 공개된 다른 표에서 우리가 계산해 낸 값. 측정된 값이 아니다.
 *  · `unpublished` — 공개 표가 존재하지 않는 조합. 숫자를 만들지 않는다.
 */
export type LocalizationExpansionProvenance = "published" | "derived" | "unpublished";

/** 확장률 구간(%) — 100이 원문과 같은 폭, 200이 두 배. */
export interface LocalizationExpansionBand {
  readonly minPercent: number;
  readonly maxPercent: number;
}

/** 원문 길이 구간별 확장률 한 행. */
export interface LocalizationExpansionRow extends LocalizationExpansionBand {
  /** 이 행이 적용되는 원문 글자 수 상한(이하). 마지막 행은 Infinity. */
  readonly maxSourceChars: number;
  /**
   * 1차 자료의 인쇄값이 앞뒤 행과 단조롭지 않아 오타로 의심되면 true.
   * **값을 고쳐 담지 않는다** — 인쇄된 그대로 두고 대안만 병기한다.
   */
  readonly suspectedSourceTypo?: boolean;
  /** 앞뒤 행이 함의하는 단조 정합 대안. 기본 계산에는 쓰지 않는다(참고용). */
  readonly monotoneAlternative?: LocalizationExpansionBand;
}

/**
 * 영어 → 유럽어 확장률, **원문 길이별**.
 *
 * 출처: W3C Internationalization "Text size in translation"
 * (w3.org/International/articles/article-text-size). Microsoft 세계화 문서의
 * pseudolocalization 지침도 같은 성질(짧은 문자열일수록 확장률이 크다)을 말한다.
 *
 * 51–70자 행 주의: W3C 표에 인쇄된 값은 **151–170%**인데, 바로 위 31–50자 행(140–160%)과 아래
 * 71자 이상 행(130%) 사이에서 혼자 위로 튀어 단조성이 깨진다. 짧을수록 확장률이 크다는 표 전체의
 * 성질과 어긋나므로 **1차 자료의 오타로 의심**되지만, 임의로 고치면 우리가 자료를 위조하는 것이
 * 된다. 그래서 인쇄값을 그대로 담고 `suspectedSourceTypo`로 표시하며, 앞뒤 행이 함의하는
 * 131–140%는 `monotoneAlternative`에만 병기한다.
 */
export const W3C_EXPANSION_BY_SOURCE_LENGTH: readonly LocalizationExpansionRow[] = Object.freeze([
  Object.freeze({ maxSourceChars: 10, minPercent: 200, maxPercent: 300 }),
  Object.freeze({ maxSourceChars: 20, minPercent: 180, maxPercent: 200 }),
  Object.freeze({ maxSourceChars: 30, minPercent: 160, maxPercent: 180 }),
  Object.freeze({ maxSourceChars: 50, minPercent: 140, maxPercent: 160 }),
  Object.freeze({
    maxSourceChars: 70,
    minPercent: 151,
    maxPercent: 170,
    suspectedSourceTypo: true,
    monotoneAlternative: Object.freeze({ minPercent: 131, maxPercent: 140 }),
  }),
  Object.freeze({ maxSourceChars: Number.POSITIVE_INFINITY, minPercent: 130, maxPercent: 130 }),
]);

/**
 * 폭 정규화 언어별 비율 — **한국어/중국어 글자 하나를 영어 글자 2개 폭으로 환산**한 눈금 위의 값.
 *
 * 출처: W3C "Text size in translation"의 폭 정규화 표. 언어 간 **상대** 비율이며 영어 자신의
 * 기준값은 그 표에 없다. 따라서 이 값들만으로 "영어 → X" 확장률을 곧바로 얻을 수는 없다 —
 * 그렇게 쓰려면 반드시 파생임을 표시해야 한다(아래 DERIVED_* 참고).
 */
export const WIDTH_NORMALIZED_GLYPH_RATIO: Readonly<Record<string, number>> = Object.freeze({
  ko: 0.8,
  zh: 1.2,
  pt: 2.6,
  fr: 2.6,
  de: 2.8,
  it: 3.0,
});

/** W3C 길이별 표를 적용할 수 있는 대상 언어 — 위 폭 정규화 표가 실제로 이름을 대는 유럽어만. */
const W3C_TABLE_TARGET_LANGUAGES: ReadonlySet<string> = new Set(["de", "fr", "it", "pt"]);

/** 벤더 경험칙 한 행(원문 → 대상). */
export interface LocalizationVendorExpansionRule extends LocalizationExpansionBand {
  readonly from: string;
  readonly to: string;
}

/**
 * 업계 경험칙 — 길이별 표가 없는 조합에 쓴다.
 * 출처: W3C "Text size in translation" 및 Microsoft 세계화(pseudolocalization) 문서가 소개하는
 * 통상 수치. EN→DE +20~35%, EN→KO −10~15%, EN→JA −10~50%를 폭 비율(%)로 옮겼다.
 */
export const VENDOR_EXPANSION_RULES: readonly LocalizationVendorExpansionRule[] = Object.freeze([
  Object.freeze({ from: "en", to: "de", minPercent: 120, maxPercent: 135 }),
  Object.freeze({ from: "en", to: "ko", minPercent: 85, maxPercent: 90 }),
  Object.freeze({ from: "en", to: "ja", minPercent: 50, maxPercent: 90 }),
]);

/**
 * Microsoft pseudolocalization 기본 확장률(%) — UI를 미리 부풀려 보는 용도.
 * 출처: Microsoft 세계화 문서. 극단값은 200~400%로 소개된다(아래 상수).
 * 이 게이트의 판정에는 쓰지 않는다 — "최악을 미리 보기" 모드를 만들 호출부용 참고값이다.
 */
export const MICROSOFT_PSEUDOLOCALIZATION_EXPANSION_PERCENT = 140;
/** 같은 문서가 드는 극단 확장률(%) 범위. */
export const MICROSOFT_PSEUDOLOCALIZATION_EXTREMES: LocalizationExpansionBand = Object.freeze({
  minPercent: 200,
  maxPercent: 400,
});

/**
 * 한국어 → 영어 폭 확장률(%) — **파생값이지 공개값이 아니다.**
 *
 * KO→EN·JA→EN 방향의 확장률 표는 어디에도 공개돼 있지 않다(UNVERIFIED). 다만 위 폭 정규화 표를
 * 뒤집으면 KO→EN은 대략 +25% 폭으로 나온다. 그 계산 결과만 담고 provenance를 "derived"로 고정한다
 * — 측정된 값처럼 보이게 두면 나중에 누가 이걸 근거로 상자 치수를 확정한다.
 */
export const DERIVED_KO_TO_EN_EXPANSION_PERCENT = 125;

/**
 * 공개 표도 파생 근거도 없는 조합 — 숫자를 만들지 않는다.
 * JA→EN이 대표 사례다(웹툰/만화 현업에서 가장 흔한 방향인데도 공개 표가 없다).
 */
export const UNPUBLISHED_PAIR_NOTE =
  "이 언어쌍의 확장률은 공개된 표가 없다(미공개). 예측 대신 실제 번역문 실측으로만 판정한다.";

// ── §2. 확장률 추정 ───────────────────────────────────────────────────────────

export interface LocalizationExpansionEstimate {
  readonly provenance: LocalizationExpansionProvenance;
  /** provenance가 "unpublished"면 null — 숫자를 만들지 않는다. */
  readonly band: LocalizationExpansionBand | null;
  /** 어떤 자료의 어느 행을 썼는지 한 줄 설명(한국어). */
  readonly basis: string;
  /** 쓴 행이 1차 자료 오타로 의심되는가. */
  readonly suspectedSourceTypo: boolean;
  /** 그 경우 앞뒤 행이 함의하는 대안(참고용, 계산에는 쓰지 않음). */
  readonly monotoneAlternative: LocalizationExpansionBand | null;
}

/** BCP-47 태그에서 기본 언어 서브태그만 뽑는다("ko-KR" → "ko"). */
function primarySubtag(locale: string | undefined): string | null {
  if (typeof locale !== "string") return null;
  const primary = locale.trim().split(/[-_]/)[0];
  if (!primary) return null;
  return primary.toLowerCase();
}

function w3cRowForLength(sourceChars: number): LocalizationExpansionRow {
  for (const row of W3C_EXPANSION_BY_SOURCE_LENGTH) {
    if (sourceChars <= row.maxSourceChars) return row;
  }
  // 마지막 행이 Infinity라 도달할 수 없지만, 표를 손대도 타입이 좁혀지도록 남겨 둔다.
  return W3C_EXPANSION_BY_SOURCE_LENGTH[W3C_EXPANSION_BY_SOURCE_LENGTH.length - 1]!;
}

/**
 * 원문 길이와 언어쌍으로 확장률 구간을 추정한다.
 *
 * 해석 순서
 *  ① KO→EN — 파생값(DERIVED_KO_TO_EN_EXPANSION_PERCENT). provenance "derived".
 *  ② EN→(de|fr|it|pt) — W3C 길이별 표. provenance "published".
 *  ③ 벤더 경험칙에 있는 쌍(en→de/ko/ja) — provenance "published"(문서에 인쇄된 경험칙).
 *  ④ 그 외 전부 — provenance "unpublished", band null.
 *
 * ②가 ③보다 앞서는 이유: 같은 EN→DE라도 길이별 표가 경험칙보다 해상도가 높다.
 *
 * 주의: 호출부가 `studio-dialogue-translate.ts`의 센티널 `"source"`를 그대로 넘기면 어떤 행에도
 * 걸리지 않아 "unpublished"가 된다. 실제 BCP-47 태그로 바꿔서 넘길 것.
 */
export function estimateLocalizationExpansion(input: {
  sourceText: string;
  sourceLocale?: string;
  targetLocale?: string;
}): LocalizationExpansionEstimate {
  const from = primarySubtag(input.sourceLocale);
  const to = primarySubtag(input.targetLocale);

  if (from === "ko" && to === "en") {
    return {
      provenance: "derived",
      band: { minPercent: DERIVED_KO_TO_EN_EXPANSION_PERCENT, maxPercent: DERIVED_KO_TO_EN_EXPANSION_PERCENT },
      basis: "W3C 폭 정규화 비율을 뒤집어 계산한 KO→EN 파생값(공개 표 아님)",
      suspectedSourceTypo: false,
      monotoneAlternative: null,
    };
  }

  if (from === "en" && to !== null && W3C_TABLE_TARGET_LANGUAGES.has(to)) {
    const row = w3cRowForLength([...input.sourceText].length);
    return {
      provenance: "published",
      band: { minPercent: row.minPercent, maxPercent: row.maxPercent },
      basis: `W3C "Text size in translation" 길이별 표(원문 ${row.maxSourceChars === Number.POSITIVE_INFINITY ? "71자 이상" : `${row.maxSourceChars}자 이하`})`,
      suspectedSourceTypo: row.suspectedSourceTypo === true,
      monotoneAlternative: row.monotoneAlternative ?? null,
    };
  }

  const vendor = VENDOR_EXPANSION_RULES.find((rule) => rule.from === from && rule.to === to);
  if (vendor) {
    return {
      provenance: "published",
      band: { minPercent: vendor.minPercent, maxPercent: vendor.maxPercent },
      basis: `업계 경험칙(${vendor.from.toUpperCase()}→${vendor.to.toUpperCase()})`,
      suspectedSourceTypo: false,
      monotoneAlternative: null,
    };
  }

  return {
    provenance: "unpublished",
    band: null,
    basis: UNPUBLISHED_PAIR_NOTE,
    suspectedSourceTypo: false,
    monotoneAlternative: null,
  };
}

// ── §3. em 예산 ───────────────────────────────────────────────────────────────

export interface LocalizationEmBudget {
  /** 한 줄(세로쓰기는 한 열)에 놓을 수 있는 폭, em 단위. */
  readonly emPerLine: number;
  /** 상자에 들어가는 줄(열) 수 — 소수 포함. 안전 여유는 반영하지 않은 **진단값**이다. */
  readonly lineSlots: number;
  /** emPerLine × lineSlots — 상자가 담을 수 있는 총 em. */
  readonly emCapacity: number;
  /** 문단별 실측 폭의 합 ÷ fontSize — 줄바꿈과 무관한 텍스트 고유 길이(em). */
  readonly emDemand: number;
  /**
   * emDemand / emCapacity. 1을 넘으면 **어떤 줄바꿈으로도** 이 상자에 담을 수 없다
   * (줄바꿈은 총 em을 줄이지 못하므로). 그래서 다시 끊기 단을 건너뛸지 판단하는 근거가 된다.
   */
  readonly fillRatio: number;
  /** 강제 줄바꿈(\n) 때문에 최소로 필요한 줄(열) 수. */
  readonly minimumLines: number;
}

/**
 * em 예산을 잰다 — **글자 수가 아니라 폭(em) × 행간**으로.
 *
 * 세로쓰기에서는 폭/높이의 역할이 뒤바뀐다(`studio-bubble-text-fit.fitsAtFontSize`가 그렇게
 * 판정한다): 한 열의 길이는 상자 **높이**로 제한되고, 열이 몇 개 들어가는지는 상자 **폭**이
 * 정한다. 그래서 여기서도 같은 방식으로 축을 바꾼다.
 *
 * 이 값들은 진단·설명용이다. "맞는가"의 최종 답은 언제나 §4가 `studio-bubble-text-fit.ts`에
 * 위임해서 얻는다(그쪽에는 여기서 복제하지 않는 안전 여유가 더 들어 있다).
 */
export function measureLocalizationEmBudget(
  input: {
    text: string;
    boxWidth: number;
    boxHeight: number;
    fontSize: number;
    fontFamily: string;
    fontStyle: string;
    lineHeight: number;
    letterSpacing?: number;
    vertical?: boolean;
  },
  measurer: BubbleTextMeasurer
): LocalizationEmBudget {
  const fontSize = Math.max(1, input.fontSize);
  const lineHeight = Math.max(0.01, input.lineHeight);
  const innerWidth = bubbleTextBoxWidth(input.boxWidth, fontSize);
  const innerHeight = bubbleTextBoxHeight(input.boxHeight, fontSize);
  const paragraphs = input.text.split("\n");

  const emPerLine = (input.vertical ? innerHeight : innerWidth) / fontSize;
  const lineSlots = (input.vertical ? innerWidth : innerHeight) / (fontSize * lineHeight);
  const emCapacity = emPerLine * lineSlots;

  let emDemand = 0;
  if (input.vertical) {
    // 세로쓰기 수요 — 글자가 세로로 쌓이므로 자소 하나가 대략 1em + 자간이다
    // (studio-bubble-text-fit의 세로 높이 탐색 상한이 쓰는 것과 같은 근사).
    const spacing = Math.abs(input.letterSpacing ?? 0);
    for (const paragraph of paragraphs) {
      emDemand += (segmentGraphemes(paragraph).length * (fontSize + spacing)) / fontSize;
    }
  } else {
    const spaced = withBubbleLetterSpacing(measurer, input.letterSpacing);
    for (const paragraph of paragraphs) {
      if (paragraph.length === 0) continue;
      emDemand += spaced.measureWidth(paragraph, fontSize, input.fontFamily, input.fontStyle) / fontSize;
    }
  }

  return {
    emPerLine,
    lineSlots,
    emCapacity,
    emDemand,
    fillRatio: emCapacity > 0 ? emDemand / emCapacity : Number.POSITIVE_INFINITY,
    minimumLines: paragraphs.length,
  };
}
