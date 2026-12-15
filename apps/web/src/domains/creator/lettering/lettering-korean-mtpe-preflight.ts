/**
 * Lettering · Translation MTPE · Publishing Preflight × Korean Editorial & Mobile 390px Gate
 *
 * 1) `StudioDialogueReviewSection` (원문↔한국어 번역 검수):
 *    - 원문의 변수 플레이스홀더({{user}}, {0}, %s), URL, 통화($29/₩10,000), ISO 날짜, % 수치가
 *      번역문에 100% 보존됐는지 대조(Source->Target LOCK Parity)한다.
 *    - 한국어 번역투(보내주실 수 있으신가요, ~에 의해 생성된, 결정을 내렸고,) 및 맞춤법·약어 조사를
 *      비파괴 편집 초안(`editDrafts`)으로 제안한다.
 * 2) `StudioStoryEditorSurface` (다페이지 스토리 에디터):
 *    - 내레이션/텍스트 상자(`elType === "text"`)는 3단계 한국어 교열, 말풍선(`elType === "bubble"`)은
 *      캐릭터 고유 말투를 해치지 않는 맞춤법·영문 약어 조사·외래어 표준 표기만 초안(`edits`)에 적재한다.
 *    - 모바일 390px 과밀 말풍선(>38자) 건수를 실시간 집계한다.
 * 3) `StudioPublishingPreflightPanel` (출고 프리플라이트):
 *    - 회차 전체 컷의 캡션·말풍선을 스캔해 한국어 어문·조사 오류, 용어 흔들림, 390px 과밀 말풍선과
 *      1클릭 교정 미리보기를 제공한다.
 */

import type { EpisodeCutInput } from "../publishing/platform-preflight/platform-publishing-specs";
import { evaluateMobileBubbleCadence } from "../writing-polish/dialogue-voice-cadence-guard";
import {
  applyTerminologyUnificationToText,
  auditKoreanAiAndTranslationese,
  inspectKoreanOrthography,
  inspectKoreanStyleConsistency,
  verifyLockTokensPreserved,
  type TerminologyDriftItem,
} from "../writing-polish/korean-editorial-humanizer-style-engine";
import type { DialogueReviewRow } from "./studio-dialogue-review";
import type { StoryEditorRow } from "./studio-story-editor";

const UNIVERSAL_MTPE_LOCK_PATTERNS: readonly RegExp[] = [
  /https?:\/\/[^\s)"']+/giu,
  /\{\{?[A-Za-z0-9_.-]+\}?\}|%[sdf]/gu,
  /[₩$€¥]\s*\d[\d,.]*/gu,
  /\d{4}-\d{2}-\d{2}/gu,
  /\d+(?:\.\d+)?%/gu,
];

export interface DialogueMtpeRowAudit {
  readonly rowId: string;
  readonly pageId: string;
  readonly missingSourceLocks: readonly string[];
  readonly suggestedKoText: string;
  readonly hasMtpeImprovement: boolean;
  readonly editCount: number;
}

export interface DialogueMtpeBatchAudit {
  readonly byRowId: ReadonlyMap<string, DialogueMtpeRowAudit>;
  readonly lockViolationRowCount: number;
  readonly improvableRowCount: number;
}

export function extractUniversalMtpeLocks(text: string): readonly string[] {
  const tokens: string[] = [];
  for (const re of UNIVERSAL_MTPE_LOCK_PATTERNS) {
    for (const m of text.matchAll(re)) {
      if (m[0]) tokens.push(m[0]);
    }
  }
  return Object.freeze(tokens);
}

function normalizeLoanwordsSafe(text: string): string {
  return text
    .replace(/(?<![가-힣A-Za-z0-9])컨텐츠/gu, "콘텐츠")
    .replace(/(?<![가-힣A-Za-z0-9])메세지/gu, "메시지");
}

function polishKoreanMtpeTarget(docId: string, rawKo: string): {
  readonly nextText: string;
  readonly editCount: number;
} {
  if (!rawKo.trim()) return { nextText: rawKo, editCount: 0 };
  const doc = { id: docId, label: docId, kind: "synopsis" as const, text: rawKo };
  const r1 = auditKoreanAiAndTranslationese(doc);
  const step1 = r1.lockTokensVerified && !r1.overEditBlocked ? r1.humanizedText : rawKo;
  const r2 = inspectKoreanOrthography({ ...doc, text: step1 });
  const step2 = verifyLockTokensPreserved(rawKo, r2.correctedText).preserved ? r2.correctedText : step1;
  const step3 = normalizeLoanwordsSafe(step2);
  const safeText = verifyLockTokensPreserved(rawKo, step3).preserved ? step3 : step2;
  const loanwordChanged = safeText !== step2 ? 1 : 0;
  return {
    nextText: safeText,
    editCount: (r1.overEditBlocked ? 0 : r1.edits.length) + r2.issues.length + loanwordChanged,
  };
}

/**
 * 한국어 번역 검수 행(`ko` / `ko-KR`)의 원문 LOCK 보존 여부와 번역투·어문 후편집 제안을 계산한다.
 */
export function auditDialogueReviewKoreanMtpe(
  rows: readonly DialogueReviewRow[],
  draftOverrides: ReadonlyMap<string, string>,
  targetLocale = "ko-KR",
): DialogueMtpeBatchAudit {
  const isKo = targetLocale.toLowerCase().startsWith("ko");
  const byRowId = new Map<string, DialogueMtpeRowAudit>();
  let lockViolationRowCount = 0;
  let improvableRowCount = 0;

  for (const row of rows) {
    const activeTarget = draftOverrides.get(row.id) ?? row.translation;
    if (activeTarget === null) continue;

    const sourceLocks = row.sourceText ? extractUniversalMtpeLocks(row.sourceText) : [];
    const missingSourceLocks = sourceLocks.filter((tok) => !activeTarget.includes(tok));
    if (missingSourceLocks.length > 0) lockViolationRowCount += 1;

    const polished = row.locked || !isKo
      ? { nextText: activeTarget, editCount: 0 }
      : polishKoreanMtpeTarget(row.id, activeTarget);
    const hasMtpeImprovement = !row.locked && polished.nextText !== activeTarget;
    if (hasMtpeImprovement) improvableRowCount += 1;

    byRowId.set(
      row.id,
      Object.freeze({
        rowId: row.id,
        pageId: row.pageId,
        missingSourceLocks: Object.freeze(missingSourceLocks),
        suggestedKoText: polished.nextText,
        hasMtpeImprovement,
        editCount: polished.editCount,
      }),
    );
  }

  return Object.freeze({
    byRowId,
    lockViolationRowCount,
    improvableRowCount,
  });
}

export interface StoryEditorKoreanEditorialAudit {
  readonly proposedEdits: Readonly<Record<string, string>>;
  readonly actionableCount: number;
  readonly crowdedBubbleCount: number;
}

/**
 * 스토리 에디터 행을 검사해 내레이션(`text`)은 3단계 교열, 말풍선(`bubble`)은 맞춤법·약어 조사만
 * 비파괴 초안(`proposedEdits`)으로 도출하고 모바일 390px 과밀 말풍선을 집계한다.
 */
export function buildStoryEditorKoreanEditorialDrafts(
  rows: readonly StoryEditorRow[],
  currentEdits: Readonly<Record<string, string>>,
): StoryEditorKoreanEditorialAudit {
  const proposedEdits: Record<string, string> = {};
  let actionableCount = 0;
  let crowdedBubbleCount = 0;

  const narrationDocs = rows
    .filter((r) => !r.hidden && r.elType === "text")
    .map((r) => ({
      id: r.id,
      label: `${r.pageLabel} ${r.orderInPage}`,
      kind: "synopsis" as const,
      text: currentEdits[r.id] ?? r.text,
    }));
  const narrationConsistency = inspectKoreanStyleConsistency(narrationDocs);

  for (const row of rows) {
    if (row.hidden) continue;
    const activeText = currentEdits[row.id] ?? row.text;

    if (row.elType === "bubble") {
      const cadence = evaluateMobileBubbleCadence({
        utteranceId: row.id,
        text: activeText,
        bubbleVariant: "speech",
      });
      if (cadence.needsSplit) crowdedBubbleCount += 1;
    }

    if (row.locked || !activeText.trim()) continue;

    if (row.elType === "text") {
      const polished = polishKoreanMtpeTarget(row.id, activeText);
      let next = polished.nextText;
      for (const drift of narrationConsistency.terminologyDrifts) {
        const unified = applyTerminologyUnificationToText(next, drift);
        if (verifyLockTokensPreserved(activeText, unified).preserved) next = unified;
      }
      if (next !== activeText) {
        proposedEdits[row.id] = next;
        actionableCount += 1;
      }
    } else {
      const ortho = inspectKoreanOrthography({
        id: row.id,
        label: row.id,
        kind: "dialogue",
        text: activeText,
      });
      const next = normalizeLoanwordsSafe(ortho.correctedText);
      if (next !== activeText && verifyLockTokensPreserved(activeText, next).preserved) {
        proposedEdits[row.id] = next;
        actionableCount += 1;
      }
    }
  }

  return Object.freeze({
    proposedEdits: Object.freeze(proposedEdits),
    actionableCount,
    crowdedBubbleCount,
  });
}

export interface PreflightKoreanLetteringAudit {
  readonly captionHumanizerCount: number;
  readonly orthographyAndJosaCount: number;
  readonly terminologyDrifts: readonly TerminologyDriftItem[];
  readonly crowdedBalloonCount: number;
  readonly totalActionableCuts: number;
}

/**
 * 출판 프리플라이트 컷 배열의 캡션(내레이션)과 말풍선을 점검해 한국어 교열·모바일 390px 지표를 산출한다.
 */
export function auditEpisodeCutsKoreanLetteringPreflight(
  cuts: readonly EpisodeCutInput[],
): PreflightKoreanLetteringAudit {
  let captionHumanizerCount = 0;
  let orthographyAndJosaCount = 0;
  let crowdedBalloonCount = 0;
  let totalActionableCuts = 0;

  const captionDocs = cuts
    .filter((c) => Boolean(c.caption?.trim()))
    .map((c) => ({
      id: c.cutId,
      label: `${c.order}컷 캡션`,
      kind: "synopsis" as const,
      text: c.caption ?? "",
    }));
  const consistency = inspectKoreanStyleConsistency(captionDocs);

  for (const cut of cuts) {
    let cutHasAction = false;
    if (cut.caption?.trim()) {
      const r1 = auditKoreanAiAndTranslationese({
        id: cut.cutId,
        label: `${cut.order}컷 캡션`,
        kind: "synopsis",
        text: cut.caption,
      });
      if (!r1.overEditBlocked && r1.edits.length > 0) {
        captionHumanizerCount += r1.edits.length;
        cutHasAction = true;
      }
      const r2 = inspectKoreanOrthography({
        id: cut.cutId,
        label: `${cut.order}컷 캡션`,
        kind: "synopsis",
        text: cut.caption,
      });
      if (r2.issues.length > 0 || normalizeLoanwordsSafe(cut.caption) !== cut.caption) {
        orthographyAndJosaCount += Math.max(1, r2.issues.length);
        cutHasAction = true;
      }
    }

    for (const balloon of cut.balloons) {
      const cadence = evaluateMobileBubbleCadence({
        utteranceId: balloon.id,
        text: balloon.text,
        bubbleVariant: "speech",
      });
      if (cadence.needsSplit) crowdedBalloonCount += 1;

      const ortho = inspectKoreanOrthography({
        id: balloon.id,
        label: `${cut.order}컷 말풍선`,
        kind: "dialogue",
        text: balloon.text,
      });
      if (ortho.issues.length > 0 || normalizeLoanwordsSafe(balloon.text) !== balloon.text) {
        orthographyAndJosaCount += Math.max(1, ortho.issues.length);
        cutHasAction = true;
      }
    }

    if (cutHasAction) totalActionableCuts += 1;
  }

  return Object.freeze({
    captionHumanizerCount,
    orthographyAndJosaCount,
    terminologyDrifts: consistency.terminologyDrifts,
    crowdedBalloonCount,
    totalActionableCuts,
  });
}

export function applyEpisodeCutsKoreanLetteringFix(
  cuts: readonly EpisodeCutInput[],
): readonly EpisodeCutInput[] {
  const captionDocs = cuts
    .filter((c) => Boolean(c.caption?.trim()))
    .map((c) => ({
      id: c.cutId,
      label: `${c.order}컷 캡션`,
      kind: "synopsis" as const,
      text: c.caption ?? "",
    }));
  const consistency = inspectKoreanStyleConsistency(captionDocs);

  return cuts.map((cut) => {
    let nextCaption = cut.caption;
    if (nextCaption?.trim()) {
      const polished = polishKoreanMtpeTarget(cut.cutId, nextCaption);
      let working = polished.nextText;
      for (const drift of consistency.terminologyDrifts) {
        const unified = applyTerminologyUnificationToText(working, drift);
        if (verifyLockTokensPreserved(nextCaption, unified).preserved) working = unified;
      }
      nextCaption = working;
    }

    const nextBalloons = cut.balloons.map((b) => {
      const ortho = inspectKoreanOrthography({
        id: b.id,
        label: b.id,
        kind: "dialogue",
        text: b.text,
      });
      const fixed = normalizeLoanwordsSafe(ortho.correctedText);
      return verifyLockTokensPreserved(b.text, fixed).preserved ? { ...b, text: fixed } : b;
    });

    return {
      ...cut,
      ...(nextCaption !== undefined ? { caption: nextCaption } : {}),
      balloons: nextBalloons,
    };
  });
}
