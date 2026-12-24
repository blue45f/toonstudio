/**
 * 작품 스타일 시트 — 순수 판정 모델.
 *
 * 용어집(표준 표기·금지 표기), 캐릭터 말투 카드, 작품 메타데이터를 한곳에 모아
 * "단일 원본"으로 삼기 위한 모델이다. 화면·내보내기·검수 도구는 여기서 파생한
 * 표시값만 쓰고, 제목·장르·등급 같은 값을 각자 다시 적지 않는다.
 *
 * 재료가 없으면 지어내지 않는다: 비어 있는 메타데이터는 표시값에서 빼고
 * 누락 목록으로 돌려주며, 용어집에 없는 표기는 검사하지 않는다.
 */
import type { BilingualLabel } from "../production-labels";

export type StyleSheetSeverity = "error" | "warn";

export interface StyleSheetIssue {
  readonly code: string;
  readonly severity: StyleSheetSeverity;
  /** 표시 문구 템플릿. 동적 값은 넣지 않고 자리표시로 두며 실제 값은 detailValues로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

// ---------------------------------------------------------------------------
// 용어집
// ---------------------------------------------------------------------------

export interface GlossaryEntry {
  readonly id: string;
  /** 작품 안에서 통일할 표준 표기. */
  readonly standardForm: string;
  /** 쓰지 않기로 한 표기(띄어쓰기 변형·옛 이름·오표기 등). */
  readonly forbiddenForms: readonly string[];
  readonly note?: string;
}

export interface GlossaryFinding {
  readonly entryId: string;
  readonly standardForm: string;
  /** 본문에서 실제로 발견된 금지 표기. */
  readonly foundForm: string;
  /** 본문 문자열 안의 시작 위치(문자 인덱스). */
  readonly index: number;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

interface Occurrence {
  readonly entryId: string;
  readonly standardForm: string;
  readonly foundForm: string;
  readonly index: number;
  readonly end: number;
}

function findOccurrences(text: string, needle: string): number[] {
  const indexes: number[] = [];
  if (needle.length === 0) return indexes;
  let from = 0;
  for (;;) {
    const found = text.indexOf(needle, from);
    if (found === -1) return indexes;
    indexes.push(found);
    from = found + needle.length;
  }
}

interface GlossaryPattern {
  readonly entry: GlossaryEntry;
  readonly form: string;
  readonly standard: boolean;
}

/**
 * 표준·금지 표기를 한 번의 본문 스캔으로 모두 찾는다(Aho-Corasick).
 * 표기마다 indexOf로 본문을 다시 훑으면 표기 수 × 본문 길이가 되는데,
 * 용어집이 수백 항목이고 본문이 회차 전체면 그 곱이 그대로 지연이 된다.
 * 같은 표기의 겹치는 등장은 표기별로 왼쪽부터 겹치지 않게 골라,
 * indexOf를 표기 길이만큼 건너뛰며 찾던 기존 방식과 같은 등장만 남긴다.
 * 같은 문자열이 여러 항목에 등록돼 있으면 항목마다 별도 패턴으로 둔다.
 */
function scanGlossaryPatterns(
  text: string,
  glossary: readonly GlossaryEntry[],
): {
  readonly standardRanges: { start: number; end: number }[];
  readonly candidates: Occurrence[];
} {
  const patterns: GlossaryPattern[] = [];
  for (const entry of glossary) {
    if (entry.standardForm.length > 0) {
      patterns.push({ entry, form: entry.standardForm, standard: true });
    }
    for (const forbidden of entry.forbiddenForms) {
      if (forbidden.length === 0 || forbidden === entry.standardForm) continue;
      patterns.push({ entry, form: forbidden, standard: false });
    }
  }

  // 트라이 노드: 자식 전이, 실패 링크, 이 노드에서 끝나는 패턴 번호들.
  const children: Map<string, number>[] = [new Map()];
  const failure: number[] = [0];
  const outputs: number[][] = [[]];
  patterns.forEach((pattern, patternIndex) => {
    let node = 0;
    for (let index = 0; index < pattern.form.length; index += 1) {
      const char = pattern.form[index] ?? "";
      let next = children[node]?.get(char);
      if (next === undefined) {
        next = children.length;
        children[node]?.set(char, next);
        children.push(new Map());
        failure.push(0);
        outputs.push([]);
      }
      node = next;
    }
    outputs[node]?.push(patternIndex);
  });
  // 실패 링크를 너비 우선으로 채우고, 접미사 패턴의 출력도 함께 물려받는다.
  const queue: number[] = [];
  for (const child of children[0]?.values() ?? []) queue.push(child);
  for (let head = 0; head < queue.length; head += 1) {
    const node = queue[head] ?? 0;
    for (const [char, child] of children[node] ?? []) {
      let fallback = failure[node] ?? 0;
      while (fallback !== 0 && !children[fallback]?.has(char)) {
        fallback = failure[fallback] ?? 0;
      }
      const target = children[fallback]?.get(char) ?? 0;
      failure[child] = target;
      outputs[child]?.push(...(outputs[target] ?? []));
      queue.push(child);
    }
  }

  const standardRanges: { start: number; end: number }[] = [];
  const candidates: Occurrence[] = [];
  // 패턴별로 마지막으로 채택한 등장의 끝. 겹치는 등장은 건너뛴다.
  const lastAcceptedEnd = Array.from({ length: patterns.length }, () => 0);
  let node = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    while (node !== 0 && !children[node]?.has(char)) node = failure[node] ?? 0;
    node = children[node]?.get(char) ?? 0;
    for (const patternIndex of outputs[node] ?? []) {
      const pattern = patterns[patternIndex];
      if (pattern === undefined) continue;
      const start = index - pattern.form.length + 1;
      if (start < (lastAcceptedEnd[patternIndex] ?? 0)) continue;
      lastAcceptedEnd[patternIndex] = index + 1;
      if (pattern.standard) {
        standardRanges.push({ start, end: index + 1 });
      } else {
        candidates.push({
          entryId: pattern.entry.id,
          standardForm: pattern.entry.standardForm,
          foundForm: pattern.form,
          index: start,
          end: index + 1,
        });
      }
    }
  }
  return { standardRanges, candidates };
}

/**
 * 본문에서 금지 표기를 찾는다.
 * - 표준 표기와 겹치는 구간은 금지 표기로 세지 않는다(예: 표준 "마법검" 안의 "검").
 * - 금지 표기끼리 겹치면 더 긴 표기를 우선하고 짧은 쪽은 버린다.
 * - 결과는 본문 등장 순서대로 돌려준다.
 */
export function checkGlossaryText(
  text: string,
  glossary: readonly GlossaryEntry[],
): readonly GlossaryFinding[] {
  if (text.length === 0 || glossary.length === 0) return [];

  const scanned = scanGlossaryPatterns(text, glossary);
  // 표준 표기 구간을 정렬·병합해 두면 후보마다 전체 구간을 훑지 않고
  // 이진 탐색으로 겹침을 판정할 수 있다(후보 수 × log 구간 수).
  const rawStandardRanges = scanned.standardRanges;
  rawStandardRanges.sort((a, b) => a.start - b.start || a.end - b.end);
  const standardRanges: { start: number; end: number }[] = [];
  for (const range of rawStandardRanges) {
    const last = standardRanges[standardRanges.length - 1];
    if (last !== undefined && range.start <= last.end) {
      if (range.end > last.end) last.end = range.end;
    } else {
      standardRanges.push({ ...range });
    }
  }
  const overlapsStandard = (start: number, end: number): boolean => {
    // 끝이 start보다 큰 첫 구간만 겹칠 수 있다(병합 구간은 서로 겹치지 않음).
    let low = 0;
    let high = standardRanges.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      const range = standardRanges[mid];
      if (range !== undefined && range.end <= start) low = mid + 1;
      else high = mid;
    }
    const range = standardRanges[low];
    return range !== undefined && range.start < end;
  };

  const candidates = scanned.candidates.filter(
    (candidate) => !overlapsStandard(candidate.index, candidate.end),
  );

  // 긴 표기 우선으로 겹침을 제거한다. 채택 구간을 시작 위치 순으로 유지하면
  // 이웃 구간(바로 앞·뒤)만 확인하면 되므로 후보마다 전체를 훑지 않는다.
  const byLength = [...candidates].sort(
    (a, b) => b.end - b.index - (a.end - a.index) || a.index - b.index,
  );
  const accepted: Occurrence[] = [];
  for (const candidate of byLength) {
    let low = 0;
    let high = accepted.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      const kept = accepted[mid];
      if (kept !== undefined && kept.index < candidate.index) low = mid + 1;
      else high = mid;
    }
    const previous = accepted[low - 1];
    const next = accepted[low];
    const overlaps =
      (previous !== undefined && candidate.index < previous.end) ||
      (next !== undefined && next.index < candidate.end);
    if (!overlaps) accepted.splice(low, 0, candidate);
  }

  return accepted.map((occurrence) => ({
    entryId: occurrence.entryId,
    standardForm: occurrence.standardForm,
    foundForm: occurrence.foundForm,
    index: occurrence.index,
    detail: {
      ko: '금지 표기 "{foundForm}" 대신 표준 표기 "{standardForm}"을(를) 써요.',
      en: 'Use the standard form "{standardForm}" instead of "{foundForm}".',
    },
    detailValues: { foundForm: occurrence.foundForm, standardForm: occurrence.standardForm },
  }));
}

/** 용어집 자체의 모순(중복 표준 표기, 다른 항목의 표준 표기를 금지로 등록 등)을 찾는다. */
export function validateGlossary(glossary: readonly GlossaryEntry[]): readonly StyleSheetIssue[] {
  const issues: StyleSheetIssue[] = [];
  const standardOwners = new Map<string, string>();
  for (const entry of glossary) {
    if (entry.standardForm.trim().length === 0) {
      issues.push({
        code: "glossary-empty-standard",
        severity: "error",
        detail: { ko: "표준 표기가 비어 있는 용어 항목이 있어요.", en: "A glossary entry has an empty standard form." },
        detailValues: {},
      });
      continue;
    }
    const owner = standardOwners.get(entry.standardForm);
    if (owner !== undefined && owner !== entry.id) {
      issues.push({
        code: "glossary-duplicate-standard",
        severity: "error",
        detail: {
          ko: '표준 표기 "{standardForm}"이(가) 두 항목에 등록돼 있어요.',
          en: 'The standard form "{standardForm}" is registered twice.',
        },
        detailValues: { standardForm: entry.standardForm },
      });
    } else {
      standardOwners.set(entry.standardForm, entry.id);
    }
  }
  for (const entry of glossary) {
    for (const forbidden of entry.forbiddenForms) {
      if (forbidden === entry.standardForm) {
        issues.push({
          code: "glossary-forbidden-equals-standard",
          severity: "error",
          detail: {
            ko: '"{form}"이(가) 표준 표기이면서 금지 표기로도 등록돼 있어요.',
            en: '"{form}" is registered as both standard and forbidden.',
          },
          detailValues: { form: forbidden },
        });
      } else if (standardOwners.has(forbidden)) {
        issues.push({
          code: "glossary-forbidden-is-other-standard",
          severity: "warn",
          detail: {
            ko: '금지 표기 "{forbiddenForm}"은(는) 다른 항목의 표준 표기예요. 의도한 등록인지 확인해요.',
            en: "Forbidden form \"{forbiddenForm}\" is another entry's standard form. Check whether that is intended.",
          },
          detailValues: { forbiddenForm: forbidden },
        });
      }
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// 캐릭터 말투 카드
// ---------------------------------------------------------------------------

/** 존댓말·반말·상대에 따라 섞어 쓰는 경우를 구분한다. 모르면 비워 둔다. */
export type SpeechLevel = "polite" | "casual" | "mixed";

export interface AddressTerm {
  /** 부르는 상대(캐릭터 이름이나 관계). */
  readonly target: string;
  /** 그 상대를 부르는 호칭. */
  readonly term: string;
}

export interface CharacterVoiceCard {
  readonly characterId: string;
  readonly characterName: string;
  readonly speechLevel?: SpeechLevel;
  /** 자주 쓰는 어미·말버릇 예시. */
  readonly endingExamples: readonly string[];
  readonly catchphrases: readonly string[];
  /** 이 캐릭터가 쓰지 않는 표현. 대사 검사에서 찾는다. */
  readonly forbiddenExpressions: readonly string[];
  readonly addressTerms: readonly AddressTerm[];
  readonly note?: string;
}

export interface VoiceCardFinding {
  readonly characterId: string;
  readonly foundExpression: string;
  readonly index: number;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

/** 대사 한 줄에서 말투 카드의 금지 표현을 찾는다. 카드가 없으면 검사하지 않는다. */
export function checkDialogueAgainstVoiceCard(
  dialogue: string,
  card: CharacterVoiceCard,
): readonly VoiceCardFinding[] {
  const findings: VoiceCardFinding[] = [];
  for (const expression of card.forbiddenExpressions) {
    for (const index of findOccurrences(dialogue, expression)) {
      findings.push({
        characterId: card.characterId,
        foundExpression: expression,
        index,
        detail: {
          ko: '{characterName}의 말투 카드에서 금지한 표현 "{expression}"이(가) 있어요.',
          en: "\"{expression}\" is listed as forbidden on {characterName}'s voice card.",
        },
        detailValues: { characterName: card.characterName, expression },
      });
    }
  }
  return findings.sort((a, b) => a.index - b.index);
}

/** 말투 카드에서 아직 채우지 않은 항목 이름 목록. 채우지 않은 것을 채운 척하지 않는다. */
export function voiceCardMissingFields(card: CharacterVoiceCard): readonly string[] {
  const missing: string[] = [];
  if (card.speechLevel === undefined) missing.push("speechLevel");
  if (card.endingExamples.length === 0) missing.push("endingExamples");
  if (card.catchphrases.length === 0) missing.push("catchphrases");
  if (card.addressTerms.length === 0) missing.push("addressTerms");
  return missing;
}

// ---------------------------------------------------------------------------
// 작품 메타데이터(단일 원본)와 파생 표시값
// ---------------------------------------------------------------------------

export type WorkAgeRating = "all-ages" | "teen" | "adult" | "unrated";
export type WorkSerialStatus = "preparing" | "serializing" | "hiatus" | "completed";

export const WORK_AGE_RATING_LABELS: Readonly<Record<WorkAgeRating, BilingualLabel>> = Object.freeze({
  "all-ages": { ko: "전체 이용가", en: "All ages" },
  teen: { ko: "청소년 이용가", en: "Teen" },
  adult: { ko: "성인 이용가", en: "Adult" },
  unrated: { ko: "등급 미정", en: "Unrated" },
});

export const WORK_SERIAL_STATUS_LABELS: Readonly<Record<WorkSerialStatus, BilingualLabel>> = Object.freeze({
  preparing: { ko: "연재 준비 중", en: "In preparation" },
  serializing: { ko: "연재 중", en: "Serializing" },
  hiatus: { ko: "휴재 중", en: "On hiatus" },
  completed: { ko: "완결", en: "Completed" },
});

/** 작품 메타데이터의 단일 원본. 표시 문자열은 여기서만 파생한다. */
export interface WorkMetadata {
  readonly title: string;
  readonly subtitle?: string;
  readonly authorName?: string;
  readonly genres: readonly string[];
  readonly ageRating: WorkAgeRating;
  readonly serialStatus: WorkSerialStatus;
  readonly synopsis?: string;
  readonly tags: readonly string[];
}

export interface WorkDisplayValues {
  /** 부제가 있으면 "제목 — 부제", 없으면 제목만. 제목이 비면 null. */
  readonly displayTitle: string | null;
  /** 장르를 " · "로 이은 줄. 장르가 없으면 null. */
  readonly genreLine: string | null;
  readonly ageRatingLabel: BilingualLabel;
  readonly serialStatusLabel: BilingualLabel;
  /**
   * 있는 값만 이은 한 줄 요약 템플릿(장르 · 등급 · 상태). 등급 미정은 빼고
   * 누락으로 보고한다. 장르는 사용자 입력이라 템플릿에 섞지 않고 {genres}
   * 자리표시로 두며, 실제 값은 metaLineValues로 따로 건넨다.
   */
  readonly metaLine: BilingualLabel;
  readonly metaLineValues: Readonly<Record<string, string | number>>;
  /** 아직 채우지 않은 항목 이름 목록. */
  readonly missingFields: readonly string[];
}

function trimmedOrNull(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function uniqueNonEmpty(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function deriveWorkDisplayValues(metadata: WorkMetadata): WorkDisplayValues {
  const title = trimmedOrNull(metadata.title);
  const subtitle = trimmedOrNull(metadata.subtitle);
  const genres = uniqueNonEmpty(metadata.genres);

  const missingFields: string[] = [];
  if (title === null) missingFields.push("title");
  if (trimmedOrNull(metadata.authorName) === null) missingFields.push("authorName");
  if (genres.length === 0) missingFields.push("genres");
  if (metadata.ageRating === "unrated") missingFields.push("ageRating");
  if (trimmedOrNull(metadata.synopsis) === null) missingFields.push("synopsis");

  const ageRatingLabel = WORK_AGE_RATING_LABELS[metadata.ageRating];
  const serialStatusLabel = WORK_SERIAL_STATUS_LABELS[metadata.serialStatus];
  const metaPartsKo: string[] = [];
  const metaPartsEn: string[] = [];
  if (genres.length > 0) {
    metaPartsKo.push("{genres}");
    metaPartsEn.push("{genres}");
  }
  if (metadata.ageRating !== "unrated") {
    metaPartsKo.push(ageRatingLabel.ko);
    metaPartsEn.push(ageRatingLabel.en);
  }
  metaPartsKo.push(serialStatusLabel.ko);
  metaPartsEn.push(serialStatusLabel.en);

  return {
    displayTitle: title === null ? null : subtitle === null ? title : `${title} — ${subtitle}`,
    genreLine: genres.length > 0 ? genres.join(" · ") : null,
    ageRatingLabel,
    serialStatusLabel,
    metaLine: { ko: metaPartsKo.join(" · "), en: metaPartsEn.join(" · ") },
    metaLineValues: genres.length > 0 ? { genres: genres.join(" · ") } : {},
    missingFields,
  };
}

export function validateWorkMetadata(metadata: WorkMetadata): readonly StyleSheetIssue[] {
  const issues: StyleSheetIssue[] = [];
  if (trimmedOrNull(metadata.title) === null) {
    issues.push({
      code: "metadata-empty-title",
      severity: "error",
      detail: { ko: "작품 제목이 비어 있어요.", en: "The work title is empty." },
      detailValues: {},
    });
  }
  if (uniqueNonEmpty(metadata.genres).length === 0) {
    issues.push({
      code: "metadata-no-genre",
      severity: "warn",
      detail: { ko: "장르가 하나도 등록되지 않았어요.", en: "No genre is registered." },
      detailValues: {},
    });
  }
  if (metadata.ageRating === "unrated") {
    issues.push({
      code: "metadata-unrated",
      severity: "warn",
      detail: { ko: "이용 등급이 아직 정해지지 않았어요.", en: "The age rating is not decided yet." },
      detailValues: {},
    });
  }
  const genres = metadata.genres.map((genre) => genre.trim()).filter((genre) => genre.length > 0);
  if (new Set(genres).size !== genres.length) {
    issues.push({
      code: "metadata-duplicate-genre",
      severity: "warn",
      detail: { ko: "같은 장르가 두 번 등록돼 있어요.", en: "The same genre is registered twice." },
      detailValues: {},
    });
  }
  return issues;
}

// ---------------------------------------------------------------------------
// 스타일 시트 전체
// ---------------------------------------------------------------------------

export interface WorkStyleSheet {
  readonly metadata: WorkMetadata;
  readonly glossary: readonly GlossaryEntry[];
  readonly voiceCards: readonly CharacterVoiceCard[];
}

export interface WorkStyleSheetSummary {
  readonly display: WorkDisplayValues;
  readonly glossaryCount: number;
  readonly voiceCardCount: number;
  /** 말투 카드가 하나라도 비어 있는 캐릭터 이름 목록. */
  readonly incompleteVoiceCardNames: readonly string[];
  readonly issues: readonly StyleSheetIssue[];
  /** error 수준 문제가 하나도 없을 때만 true. warn은 막지 않는다. */
  readonly ready: boolean;
}

export function summarizeWorkStyleSheet(sheet: WorkStyleSheet): WorkStyleSheetSummary {
  const issues = [...validateWorkMetadata(sheet.metadata), ...validateGlossary(sheet.glossary)];
  const cardIds = new Set<string>();
  for (const card of sheet.voiceCards) {
    if (cardIds.has(card.characterId)) {
      issues.push({
        code: "voice-card-duplicate-character",
        severity: "error",
        detail: {
          ko: "{characterName}의 말투 카드가 두 장 등록돼 있어요.",
          en: "Two voice cards are registered for {characterName}.",
        },
        detailValues: { characterName: card.characterName },
      });
    }
    cardIds.add(card.characterId);
  }
  return {
    display: deriveWorkDisplayValues(sheet.metadata),
    glossaryCount: sheet.glossary.length,
    voiceCardCount: sheet.voiceCards.length,
    incompleteVoiceCardNames: sheet.voiceCards
      .filter((card) => voiceCardMissingFields(card).length > 0)
      .map((card) => card.characterName),
    issues,
    ready: !issues.some((issue) => issue.severity === "error"),
  };
}
