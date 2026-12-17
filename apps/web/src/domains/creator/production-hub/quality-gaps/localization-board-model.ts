/**
 * 현지화 공정 보드 + 팽창률 사전 검사 — 순수 판정 모델.
 *
 * 회차×언어 격자에서 번역·검수·식자·교정·공개 준비 공정의 상태를 집계하고,
 * 원문 대비 번역문 길이 팽창률과 말풍선 수용량 대비 넘침 위험을 계산한다.
 *
 * 재료가 없으면 지어내지 않는다:
 * - 격자에 없는 회차×언어 칸은 "없음(missing)"으로 남기고 완료로 세지 않는다.
 * - 공정 상태가 기록되지 않은 공정은 unknown으로 세며 완료율 분모에서 뺀다.
 * - 말풍선 수용량(capacityUnits)을 모르면 넘침 위험은 unknown이다.
 *   팽창률만으로 넘침을 단정하지 않는다.
 *
 * RangeError 계약: 이 모듈에서 던지는 곳은 tightFillRatio뿐이다.
 * assessBubbleFit는 0 초과 1 이하가 아니면 RangeError를 던지고,
 * summarizeBubbleFit도 줄이 있으면 같은 검사를 거친다(빈 목록은 던지지 않음).
 * 수용량이 없거나 쓸 수 없으면 risk는 unknown이고, 번역문이 비면 길이와
 * 위험을 판정하지 않는다. 보드의 중복·누락 기록도 던지지 않고 결과에 드러낸다.
 */
import type { BilingualLabel } from "../production-labels";

/** 현지화 공정 단계. 순서가 곧 진행 순서다. */
export type LocalizationStageId = "translation" | "review" | "lettering" | "proofread" | "publish-ready";

export const LOCALIZATION_STAGES: readonly LocalizationStageId[] = Object.freeze([
  "translation",
  "review",
  "lettering",
  "proofread",
  "publish-ready",
]);

export const LOCALIZATION_STAGE_LABELS: Readonly<Record<LocalizationStageId, BilingualLabel>> = Object.freeze({
  translation: { ko: "번역", en: "Translation" },
  review: { ko: "검수", en: "Review" },
  lettering: { ko: "식자", en: "Lettering" },
  proofread: { ko: "교정", en: "Proofread" },
  "publish-ready": { ko: "공개 준비", en: "Ready to publish" },
});

/** 공정 하나의 상태. 기록이 없으면 입력에서 빼면 되고, 그때는 unknown으로 집계한다. */
export type LocalizationStageStatus = "not-started" | "in-progress" | "blocked" | "done";

/** 회차×언어 한 칸의 전체 상태. */
export type LocalizationCellState = "missing" | "unknown" | "not-started" | "in-progress" | "blocked" | "done";

export interface LocalizationEpisodeRef {
  readonly episodeId: string;
  readonly label: string;
}

export interface LocalizationLanguageRef {
  readonly languageCode: string;
  readonly label: string;
}

/** 어댑터가 채우는 회차×언어 한 칸의 공정 기록. 모르는 공정은 키를 생략한다. */
export interface LocalizationCellInput {
  readonly episodeId: string;
  readonly languageCode: string;
  readonly stages: Partial<Readonly<Record<LocalizationStageId, LocalizationStageStatus>>>;
}

export interface LocalizationCell {
  readonly episodeId: string;
  readonly languageCode: string;
  readonly state: LocalizationCellState;
  /** 기록이 있는 공정만 담는다. 없는 공정은 키 자체가 없다(unknown). */
  readonly stages: Partial<Readonly<Record<LocalizationStageId, LocalizationStageStatus>>>;
  /**
   * 다음에 확인할 첫 공정. 기록이 없는 공정도 후보에 넣고,
   * 전부 done이거나 칸 자체가 없으면 null이다.
   */
  readonly nextStage: LocalizationStageId | null;
}

export interface LocalizationAggregate {
  readonly totalCells: number;
  readonly presentCells: number;
  readonly missingCells: number;
  readonly doneCells: number;
  readonly blockedCells: number;
  readonly inProgressCells: number;
  readonly notStartedCells: number;
  readonly unknownCells: number;
  /** 상태가 기록된 공정 칸 수(unknown 칸 제외). 완료율의 분모다. */
  readonly knownStageSlots: number;
  readonly doneStageSlots: number;
  readonly blockedStageSlots: number;
  /** doneStageSlots / knownStageSlots. 기록된 공정이 없으면 null(0%로 지어내지 않음). */
  readonly completionRatio: number | null;
}

export interface LocalizationBoard {
  readonly episodes: readonly LocalizationEpisodeRef[];
  readonly languages: readonly LocalizationLanguageRef[];
  /** episodes × languages 순서의 격자. 행=회차, 열=언어. */
  readonly rows: readonly (readonly LocalizationCell[])[];
  readonly overall: LocalizationAggregate;
  readonly byEpisode: Readonly<Record<string, LocalizationAggregate>>;
  readonly byLanguage: Readonly<Record<string, LocalizationAggregate>>;
  /** 같은 회차×언어 기록이 두 번 들어온 키(`episodeId␟languageCode`). 첫 기록만 쓰고 나머지는 버린다. */
  readonly duplicateCellKeys: readonly string[];
  /** 격자 밖 회차·언어를 가리켜 버린 기록 수. */
  readonly ignoredCellCount: number;
  /** 회차 목록에 두 번 들어온 회차 id(중복 제거, 입력 순서). 해당 행 칸은 unknown으로 판정한다. */
  readonly duplicateEpisodeIds: readonly string[];
  /** 언어 목록에 두 번 들어온 언어 코드(중복 제거, 입력 순서). 해당 열 칸은 unknown으로 판정한다. */
  readonly duplicateLanguageCodes: readonly string[];
}

function duplicatedIds(ids: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  // 배열 includes로 중복을 확인하면 중복이 많을 때 O(n²)가 된다.
  // Set 삽입 순서는 처음 중복이 발견된 순서와 같아 결과 순서는 그대로다.
  const duplicated = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) duplicated.add(id);
    else seen.add(id);
  }
  return [...duplicated];
}

function cellKey(episodeId: string, languageCode: string): string {
  return `${episodeId}\u001f${languageCode}`;
}

function deriveCellState(
  stages: Partial<Readonly<Record<LocalizationStageId, LocalizationStageStatus>>>,
): LocalizationCellState {
  const known = LOCALIZATION_STAGES.map((stage) => stages[stage]).filter(
    (status): status is LocalizationStageStatus => status !== undefined,
  );
  if (known.length === 0) return "unknown";
  if (known.some((status) => status === "blocked")) return "blocked";
  if (known.length === LOCALIZATION_STAGES.length && known.every((status) => status === "done")) return "done";
  if (known.some((status) => status === "in-progress" || status === "done")) return "in-progress";
  return "not-started";
}

function aggregate(cells: readonly LocalizationCell[]): LocalizationAggregate {
  let knownStageSlots = 0;
  let doneStageSlots = 0;
  let blockedStageSlots = 0;
  // 상태별 칸 수도 같은 한 번의 순회에서 센다. 상태마다 filter로 다시
  // 훑으면 행·열·전체 집계가 겹쳐 칸 수의 몇 배를 반복해서 읽는다.
  const stateCounts: Record<LocalizationCellState, number> = {
    missing: 0,
    unknown: 0,
    "not-started": 0,
    "in-progress": 0,
    blocked: 0,
    done: 0,
  };
  for (const cell of cells) {
    stateCounts[cell.state] += 1;
    // unknown 칸(중복 회차·언어로 정본을 정할 수 없는 칸)의 공정 기록은
    // 표시용으로만 남기고 완료율 재료로 세지 않는다. 정본을 모르는 기록이
    // 완료율을 끌어올리면 재료 없음이 완료로 둔갑한다.
    if (cell.state === "unknown") continue;
    for (const stage of LOCALIZATION_STAGES) {
      const status = cell.stages[stage];
      if (status === undefined) continue;
      knownStageSlots += 1;
      if (status === "done") doneStageSlots += 1;
      if (status === "blocked") blockedStageSlots += 1;
    }
  }
  return {
    totalCells: cells.length,
    presentCells: cells.length - stateCounts.missing,
    missingCells: stateCounts.missing,
    doneCells: stateCounts.done,
    blockedCells: stateCounts.blocked,
    inProgressCells: stateCounts["in-progress"],
    notStartedCells: stateCounts["not-started"],
    unknownCells: stateCounts.unknown,
    knownStageSlots,
    doneStageSlots,
    blockedStageSlots,
    completionRatio: knownStageSlots === 0 ? null : doneStageSlots / knownStageSlots,
  };
}

/**
 * 회차×언어 보드를 만든다. 입력 순서를 그대로 유지한다.
 * 격자에 없는 칸은 missing, 중복 기록은 첫 것만 쓰고 duplicateCellKeys에 남긴다.
 * 회차·언어 목록 자체에 중복 id가 있으면 어느 행·열이 정본인지 정할 수 없어
 * 해당 칸은 기록이 있어도 unknown으로 판정하고 중복 id를 결과에 명시한다.
 */
export function buildLocalizationBoard(
  episodes: readonly LocalizationEpisodeRef[],
  languages: readonly LocalizationLanguageRef[],
  cells: readonly LocalizationCellInput[],
): LocalizationBoard {
  const duplicateEpisodeIds = duplicatedIds(episodes.map((episode) => episode.episodeId));
  const duplicateLanguageCodes = duplicatedIds(languages.map((language) => language.languageCode));
  const duplicateEpisodeIdSet = new Set(duplicateEpisodeIds);
  const duplicateLanguageCodeSet = new Set(duplicateLanguageCodes);
  const episodeIds = new Set(episodes.map((episode) => episode.episodeId));
  const languageCodes = new Set(languages.map((language) => language.languageCode));
  const byKey = new Map<string, LocalizationCellInput>();
  // 중복 키를 배열 includes로 확인하면 중복 기록이 많을 때 O(n²)가 된다.
  const duplicateCellKeySet = new Set<string>();
  let ignoredCellCount = 0;

  for (const cell of cells) {
    if (!episodeIds.has(cell.episodeId) || !languageCodes.has(cell.languageCode)) {
      ignoredCellCount += 1;
      continue;
    }
    const key = cellKey(cell.episodeId, cell.languageCode);
    if (byKey.has(key)) {
      duplicateCellKeySet.add(key);
      continue;
    }
    byKey.set(key, cell);
  }

  const rows = episodes.map((episode) =>
    languages.map((language): LocalizationCell => {
      const input = byKey.get(cellKey(episode.episodeId, language.languageCode));
      // 중복 회차·언어의 칸은 어느 기록이 정본인지 알 수 없어 unknown이다.
      if (duplicateEpisodeIdSet.has(episode.episodeId) || duplicateLanguageCodeSet.has(language.languageCode)) {
        return {
          episodeId: episode.episodeId,
          languageCode: language.languageCode,
          state: "unknown",
          stages: input ? { ...input.stages } : {},
          nextStage: null,
        };
      }
      if (!input) {
        return {
          episodeId: episode.episodeId,
          languageCode: language.languageCode,
          state: "missing",
          stages: {},
          nextStage: null,
        };
      }
      // 미기록 공정을 건너뛰면 뒤 공정만 다음으로 보여 빈 기록이 숨는다.
      const nextStage =
        LOCALIZATION_STAGES.find((stage) => input.stages[stage] !== "done") ?? null;
      return {
        episodeId: episode.episodeId,
        languageCode: language.languageCode,
        state: deriveCellState(input.stages),
        stages: { ...input.stages },
        nextStage,
      };
    }),
  );

  const flat = rows.flat();
  const byEpisode: Record<string, LocalizationAggregate> = {};
  episodes.forEach((episode, index) => {
    byEpisode[episode.episodeId] = aggregate(rows[index] ?? []);
  });
  const byLanguage: Record<string, LocalizationAggregate> = {};
  languages.forEach((language, index) => {
    byLanguage[language.languageCode] = aggregate(rows.map((row) => row[index]).filter((c) => c !== undefined));
  });

  return {
    episodes,
    languages,
    rows,
    overall: aggregate(flat),
    byEpisode,
    byLanguage,
    duplicateCellKeys: [...duplicateCellKeySet],
    ignoredCellCount,
    duplicateEpisodeIds,
    duplicateLanguageCodes,
  };
}

/* ------------------------------------------------------------------ */
/* 팽창률 사전 검사                                                    */
/* ------------------------------------------------------------------ */

interface GraphemeSegmenter {
  segment(input: string): Iterable<unknown>;
}

// Segmenter 생성 비용을 줄이기 위해 인스턴스를 한 번만 만들어 재사용한다.
// undefined=아직 시도 안 함, null=런타임에 Segmenter가 없음.
let cachedSegmenter: GraphemeSegmenter | null | undefined;

function graphemeSegmenter(): GraphemeSegmenter | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (locales: undefined, options: { granularity: string }) => GraphemeSegmenter;
    }
  ).Segmenter;
  cachedSegmenter =
    typeof Segmenter === "function" ? new Segmenter(undefined, { granularity: "grapheme" }) : null;
  return cachedSegmenter;
}

/**
 * 앞 문자와 한 grapheme으로 붙을 수 있는 문자가 하나라도 있는지.
 * 결합 표시(\p{M}), ZWJ·ZWNJ, CR(CRLF), 한글 자모, Prepend 문자,
 * 태국·라오어 암(U+0E33·U+0EB3), 반각 탁점(U+FF9E·U+FF9F), 그리고
 * 서로게이트 쌍이 필요한 모든 문자(이모지·국기·수식자)가 여기 걸린다.
 * 이 중 어느 것도 없으면 문자 하나가 grapheme 하나와 정확히 대응해
 * UTF-16 길이가 곧 글자 수다. 짧은 대사 줄마다 Segmenter를 돌리는
 * 비용이 커서(줄당 수 µs), 흔한 경우만 이 빠른 길로 센다.
 */
const GRAPHEME_JOINING_PATTERN =
  /\u{200c}|\u{200d}|[\p{M}\r\u{1100}-\u{11ff}\u{a960}-\u{a97f}\u{d7b0}-\u{d7ff}\u{600}-\u{605}\u{6dd}\u{70f}\u{890}\u{891}\u{8e2}\u{d4e}\u{e33}\u{eb3}\u{ff9e}\u{ff9f}\u{10000}-\u{10ffff}]/u;

/**
 * 글자 수 세기. 결합 문자·이모지를 한 글자로 세기 위해 grapheme 단위를 쓴다.
 * 런타임에 Intl.Segmenter가 없으면 코드 포인트 단위로 떨어진다.
 */
export function countTextUnits(text: string, options: { readonly excludeWhitespace?: boolean } = {}): number {
  const target = options.excludeWhitespace ? text.replace(/\s/gu, "") : text;
  if (!GRAPHEME_JOINING_PATTERN.test(target)) return target.length;
  const segmenter = graphemeSegmenter();
  if (segmenter !== null) {
    let count = 0;
    for (const _segment of segmenter.segment(target)) count += 1;
    return count;
  }
  return [...target].length;
}

export type BubbleFitRisk = "unknown" | "fits" | "tight" | "overflow";

export interface BubbleFitInput {
  readonly lineId: string;
  readonly sourceText: string;
  /** 번역문이 없거나 비어 있으면 팽창률과 위험을 판정하지 않는다. */
  readonly translatedText?: string;
  /** 말풍선이 수용할 수 있는 글자 수(같은 세기 기준). 모르면 undefined. */
  readonly capacityUnits?: number;
  readonly excludeWhitespace?: boolean;
}

export interface BubbleFitOptions {
  /**
   * 수용량 대비 이 비율 이상 차면 tight로 본다. 화면 판정용 휴리스틱이며
   * 호출자가 조정할 수 있다. 기본 0.9.
   */
  readonly tightFillRatio?: number;
}

export interface BubbleFitResult {
  readonly lineId: string;
  readonly sourceUnits: number;
  readonly translatedUnits: number | null;
  /** 번역문/원문 길이 비. 원문이 비었거나 번역문이 없으면 null. */
  readonly expansionRatio: number | null;
  readonly deltaUnits: number | null;
  /** 번역문/수용량. 수용량을 모르면 null. */
  readonly fillRatio: number | null;
  readonly risk: BubbleFitRisk;
  /** tight 기준을 넘지 않으려면 필요한 최소 수용량. 번역문이 없으면 null. */
  readonly suggestedMinCapacityUnits: number | null;
}

function resolveTightFillRatio(options: BubbleFitOptions): number {
  const ratio = options.tightFillRatio ?? 0.9;
  if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 1) {
    throw new RangeError(`tightFillRatio는 0 초과 1 이하여야 해요: ${ratio}`);
  }
  return ratio;
}

/** 대사 한 줄의 팽창률과 말풍선 넘침 위험을 판정한다. */
export function assessBubbleFit(input: BubbleFitInput, options: BubbleFitOptions = {}): BubbleFitResult {
  const tightFillRatio = resolveTightFillRatio(options);
  const countOptions = { excludeWhitespace: input.excludeWhitespace ?? false };
  const sourceUnits = countTextUnits(input.sourceText, countOptions);
  // 빈 번역문을 길이 0으로 재면 "잘 들어감"으로 잘못 판정한다.
  const translatedText =
    input.translatedText !== undefined && input.translatedText.trim().length > 0
      ? input.translatedText
      : undefined;
  const translatedUnits =
    translatedText === undefined ? null : countTextUnits(translatedText, countOptions);
  const expansionRatio =
    translatedUnits === null || sourceUnits === 0 ? null : translatedUnits / sourceUnits;
  const capacity =
    input.capacityUnits !== undefined && Number.isFinite(input.capacityUnits) && input.capacityUnits > 0
      ? input.capacityUnits
      : null;
  const fillRatio = translatedUnits === null || capacity === null ? null : translatedUnits / capacity;
  const risk: BubbleFitRisk =
    fillRatio === null ? "unknown" : fillRatio > 1 ? "overflow" : fillRatio >= tightFillRatio ? "tight" : "fits";
  return {
    lineId: input.lineId,
    sourceUnits,
    translatedUnits,
    expansionRatio,
    deltaUnits: translatedUnits === null ? null : translatedUnits - sourceUnits,
    fillRatio,
    risk,
    suggestedMinCapacityUnits:
      translatedUnits === null ? null : Math.ceil(translatedUnits / tightFillRatio),
  };
}

export interface BubbleFitSummary {
  readonly results: readonly BubbleFitResult[];
  readonly totalLines: number;
  readonly assessedLines: number;
  readonly overflowCount: number;
  readonly tightCount: number;
  readonly fitsCount: number;
  /** 번역문·수용량이 없어 판정하지 못한 줄 수. 통과로 세지 않는다. */
  readonly unknownCount: number;
  /** 팽창률을 계산한 줄들의 평균. 계산 가능한 줄이 없으면 null. */
  readonly meanExpansionRatio: number | null;
  readonly maxExpansionRatio: number | null;
  /** fillRatio가 큰 순(넘침 위험이 큰 순). 판정 불가 줄은 뒤에 입력 순서대로 둔다. */
  readonly riskiestFirst: readonly BubbleFitResult[];
}

/** 회차 한 편 분의 대사를 한 번에 검사한다. results는 입력 순서를 유지한다. */
export function summarizeBubbleFit(
  lines: readonly BubbleFitInput[],
  options: BubbleFitOptions = {},
): BubbleFitSummary {
  const results = lines.map((line) => assessBubbleFit(line, options));
  const ratios = results
    .map((result) => result.expansionRatio)
    .filter((ratio): ratio is number => ratio !== null);
  let maxExpansionRatio: number | null = null;
  for (const ratio of ratios) {
    if (maxExpansionRatio === null || ratio > maxExpansionRatio) maxExpansionRatio = ratio;
  }
  const riskiestFirst = [...results].sort((a, b) => {
    if (a.fillRatio === null && b.fillRatio === null) return 0;
    if (a.fillRatio === null) return 1;
    if (b.fillRatio === null) return -1;
    return b.fillRatio - a.fillRatio;
  });
  return {
    results,
    totalLines: results.length,
    assessedLines: results.filter((result) => result.risk !== "unknown").length,
    overflowCount: results.filter((result) => result.risk === "overflow").length,
    tightCount: results.filter((result) => result.risk === "tight").length,
    fitsCount: results.filter((result) => result.risk === "fits").length,
    unknownCount: results.filter((result) => result.risk === "unknown").length,
    meanExpansionRatio:
      ratios.length === 0 ? null : ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length,
    maxExpansionRatio,
    riskiestFirst,
  };
}
