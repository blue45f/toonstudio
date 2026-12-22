/**
 * 붙여 넣은 대사 검사 — 작가가 직접 넣은 글만 읽는다. 순수·결정적이며 저장하거나 보내지 않는다.
 *
 * - 등급 낱말·상표 이름: 심의 예시와 같은 목록(webtoon-ai-qa-continuity-catalog)을 줄 단위로 쓴다.
 * - 맞춤법: 스토리 에디터가 원고 대사에 쓰는 검사(checkDialogueSpelling)를 그대로 쓴다.
 *   되풀이한 말, 말풍선 길이, 줄임표 뒤 띄어쓰기는 연출일 때가 많아 여기서는 고치지 않는다.
 */
import type { DialogueBatchItem } from "../lettering/studio-dialogue-batch";
import {
  checkDialogueSpelling,
  type DialogueSpellFix,
  type DialogueSpellRuleId,
} from "../lettering/studio-dialogue-spellcheck";

import {
  scanRegionalComplianceAndBrands,
  type AgeRatingTier,
  type ComplianceCategory,
  type ComplianceRegion,
} from "./webtoon-ai-qa-continuity-engine";

/** 한 번에 검사하는 줄 수와 글자 수. 넘은 줄은 결과에 검사하지 않았다고 적는다. */
export const PASTED_DIALOGUE_MAX_LINES = 300;
export const PASTED_DIALOGUE_MAX_CHARS = 20_000;

const SPELLING_RULES_FOR_PASTED_TEXT: ReadonlySet<DialogueSpellRuleId> = new Set([
  "common-misspelling",
  "spacing-dependent-noun",
  "space-before-punctuation",
]);

interface PastedDialogueHitBase {
  readonly id: string;
  /** 붙여 넣은 글에서 센 줄 번호(1부터, 빈 줄 포함). */
  readonly lineNumber: number;
  readonly lineText: string;
  readonly matchedText: string;
}

export interface PastedDialogueWordHit extends PastedDialogueHitBase {
  readonly kind: "word";
  readonly category: ComplianceCategory;
  /** check: 이 지역·등급에서 걸리기 쉬움. note: 참고. */
  readonly attention: "check" | "note";
  /** 상표일 때 바꿔 쓸 이름. */
  readonly replacementNames?: string;
}

export interface PastedDialogueSpellingHit extends PastedDialogueHitBase {
  readonly kind: "spelling";
  readonly replacement: string;
  readonly reasonKo: string;
}

export type PastedDialogueHit = PastedDialogueWordHit | PastedDialogueSpellingHit;

export interface PastedDialogueReport {
  readonly checkedLineCount: number;
  /** 한도를 넘어 검사하지 않은 줄 수(빈 줄 제외). */
  readonly skippedLineCount: number;
  /** 줄 순서대로, 같은 줄에서는 낱말 다음에 맞춤법. */
  readonly hits: readonly PastedDialogueHit[];
  /** 맞춤법 후보를 모두 넣은 글. 줄 구조와 들여쓰기는 그대로다. */
  readonly correctedText: string;
}

interface SourceLine {
  readonly lineNumber: number;
  readonly raw: string;
}

function spellingFindings(lines: readonly SourceLine[]) {
  const items = lines.map(({ lineNumber, raw }): DialogueBatchItem => ({
    id: String(lineNumber),
    pageId: "pasted-dialogue",
    pageIndex: 0,
    elType: "text",
    text: raw,
    hidden: false,
    locked: false,
  }));
  return checkDialogueSpelling(items).flatMap((finding) =>
    finding.fix && SPELLING_RULES_FOR_PASTED_TEXT.has(finding.ruleId)
      ? [{ ...finding, lineNumber: Number(finding.itemId), fix: finding.fix }]
      : [],
  );
}

/** 뒤에서부터 넣어 앞쪽 위치가 밀리지 않게 한다. 겹치는 후보는 하나만 넣는다. */
function applySpellingFixes(text: string, fixes: readonly DialogueSpellFix[]): string {
  let next = text;
  let boundary = text.length;
  for (const fix of [...fixes].sort((left, right) => right.start - left.start)) {
    if (fix.end > boundary) continue;
    next = next.slice(0, fix.start) + fix.replacement + next.slice(fix.end);
    boundary = fix.start;
  }
  return next;
}

/** '몇일걸릴것같아'처럼 표기와 띄어쓰기 후보가 겹치면 한 번에 다 들어가지 않아 다시 검사하며 고친다. */
function correctLine(line: SourceLine): string {
  let raw = line.raw;
  for (let pass = 0; pass < 3; pass += 1) {
    const fixes = spellingFindings([{ ...line, raw }]).map((finding) => finding.fix);
    if (fixes.length === 0) break;
    raw = applySpellingFixes(raw, fixes);
  }
  return raw;
}

export function checkPastedDialogue({
  text,
  region,
  targetRating,
}: {
  readonly text: string;
  readonly region: ComplianceRegion;
  readonly targetRating: AgeRatingTier;
}): PastedDialogueReport {
  const rawLines = text.split(/\r\n|\r|\n/u);
  const checked: SourceLine[] = [];
  let skippedLineCount = 0;
  let checkedChars = 0;
  rawLines.forEach((raw, index) => {
    if (!raw.trim()) return;
    const fits =
      skippedLineCount === 0 &&
      checked.length < PASTED_DIALOGUE_MAX_LINES &&
      checkedChars + raw.length <= PASTED_DIALOGUE_MAX_CHARS;
    if (!fits) {
      skippedLineCount += 1;
      return;
    }
    checked.push({ lineNumber: index + 1, raw });
    checkedChars += raw.length;
  });

  const wordHits = scanRegionalComplianceAndBrands({
    region,
    targetRating,
    cuts: checked.map(({ lineNumber, raw }) => ({
      cutId: `line-${lineNumber}`,
      cutNumber: lineNumber,
      sceneSummary: "",
      dialogueText: raw,
      visualTags: [],
      detectedTextInArt: [],
    })),
  }).findings.map((finding): PastedDialogueWordHit => ({
    kind: "word",
    id: finding.id,
    lineNumber: finding.cutNumber,
    lineText: (rawLines[finding.cutNumber - 1] ?? "").trim(),
    matchedText: finding.matchedToken,
    category: finding.category,
    attention: finding.severity === "block" ? "check" : "note",
    ...(finding.suggestedReplacementText ? { replacementNames: finding.suggestedReplacementText } : {}),
  }));

  const spellingHits = spellingFindings(checked).map((finding): PastedDialogueSpellingHit => ({
    kind: "spelling",
    id: `spelling-${finding.id}`,
    lineNumber: finding.lineNumber,
    lineText: (rawLines[finding.lineNumber - 1] ?? "").trim(),
    matchedText: finding.matchText ?? "",
    replacement: finding.fix.replacement,
    reasonKo: finding.message,
  }));
  const linesToCorrect = new Set(spellingHits.map((hit) => hit.lineNumber));

  return {
    checkedLineCount: checked.length,
    skippedLineCount,
    hits: [...wordHits, ...spellingHits].sort((left, right) => left.lineNumber - right.lineNumber),
    correctedText: rawLines
      .map((raw, index) => (linesToCorrect.has(index + 1) ? correctLine({ lineNumber: index + 1, raw }) : raw))
      .join("\n"),
  };
}
