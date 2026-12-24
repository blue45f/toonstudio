/**
 * 회차 목록 미리보기(첫 1~3컷 제목·태그·로그라인) 클라이맥스 반전 스포일러 유출 프리플라이트 &
 * 대사 원문 보존 1클릭 티저 마스킹 엔진(`.spoiler-audit.json`).
 *
 * - 선할당 `Int32Array(256)` 해시 슬롯으로 후반 클라이맥스(`마지막 25%` 컷) 고유 반전 어휘와
 *   고위험 결말 표지(`진범`, `흑막`, `배신`, `사망`, `유서`, `정체`, `함정`)가
 *   공개 미리보기 구간(`helper.logline`, 초반 1~3컷 `sceneTitle` / `foreshadowTag`)에
 *   노출되는지 감사하고, 대사(`dialogues`)는 건드리지 않은 채 티저 문구로 안전 가림 처리한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface PreviewSpoilerLeakFinding {
  readonly targetKind: "logline" | "opening-cut-title" | "opening-foreshadow-tag";
  readonly cutNumber: number | null;
  readonly leakedToken: string;
  readonly messageKo: string;
}

export interface PublicPreviewSpoilerAuditReport {
  readonly findings: readonly PreviewSpoilerLeakFinding[];
  readonly spoilerSafetyScore: number;
  readonly isSpoilerFree: boolean;
  readonly summaryKo: string;
}

const HIGH_RISK_TWIST_KEYWORDS = [
  "진범",
  "흑막",
  "배신",
  "사망",
  "정체",
  "유서",
  "함정",
  "공범",
] as const;

function hashTokenSlot(token: string, slotMask: number): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < token.length; i += 1) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h & slotMask;
}

function extractCandidateNouns(text: string): string[] {
  return text
    .split(/[^가-힣A-Za-z0-9]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function collectClimaxTwistVocabulary(doc: PlotrDocumentState): Set<string> {
  const vocab = new Set<string>(HIGH_RISK_TWIST_KEYWORDS);
  const n = doc.cuts.length;
  if (n < 4) return vocab;

  // 선할당 Int32Array(256) 해시 버킷: 중반(25%~75%) 비등장 & 후반(75%~100%) 핵심 명사 검출
  const midSeen = new Int32Array(256);
  const climaxStart = Math.max(2, Math.floor(n * 0.75));
  const previewEnd = Math.min(2, climaxStart - 1);

  for (let i = previewEnd + 1; i < climaxStart; i += 1) {
    const cut = doc.cuts[i]!;
    const blob = `${cut.sceneTitle} ${cut.actionSummary} ${cut.dialogues.map((d) => d.text).join(" ")}`;
    for (const tok of extractCandidateNouns(blob)) {
      midSeen[hashTokenSlot(tok, 255)] = 1;
    }
  }

  for (let i = climaxStart; i < n; i += 1) {
    const cut = doc.cuts[i]!;
    if (cut.tensionScore < 72 && !cut.foreshadowTag) continue;
    const climaxBlob = `${cut.foreshadowTag ?? ""} ${cut.emotionBeat}`;
    for (const tok of extractCandidateNouns(climaxBlob)) {
      if (tok.length >= 2 && midSeen[hashTokenSlot(tok, 255)] === 0) {
        vocab.add(tok);
      }
    }
  }
  return vocab;
}

export function auditPublicPreviewSpoilerLeaks(
  doc: PlotrDocumentState,
): PublicPreviewSpoilerAuditReport {
  const twistVocab = collectClimaxTwistVocabulary(doc);
  const findings: PreviewSpoilerLeakFinding[] = [];

  for (const kw of HIGH_RISK_TWIST_KEYWORDS) {
    if (doc.helper.logline.includes(kw)) {
      findings.push({
        targetKind: "logline",
        cutNumber: null,
        leakedToken: kw,
        messageKo: resolveJosa(`공개 소개글(로그라인)에 결말 반전 키워드 '${kw}'이(가) 노출돼 있어요.`),
      });
    }
  }

  const previewCutLimit = Math.min(3, doc.cuts.length);
  for (let i = 0; i < previewCutLimit; i += 1) {
    const cut = doc.cuts[i]!;
    for (const kw of HIGH_RISK_TWIST_KEYWORDS) {
      if (cut.sceneTitle.includes(kw)) {
        findings.push({
          targetKind: "opening-cut-title",
          cutNumber: i + 1,
          leakedToken: kw,
          messageKo: resolveJosa(`무료 미리보기 ${i + 1}컷 제목에 결말 반전어 '${kw}'이(가) 노출돼 있어요.`),
        });
      }
    }
    if (cut.foreshadowTag) {
      for (const tok of twistVocab) {
        if (cut.foreshadowTag.includes(tok)) {
          findings.push({
            targetKind: "opening-foreshadow-tag",
            cutNumber: i + 1,
            leakedToken: tok,
            messageKo: resolveJosa(`미리보기 ${i + 1}컷 공개 태그에 후반 회수 반전어 '${tok}'이(가) 노출돼 있어요.`),
          });
          break;
        }
      }
    }
  }

  const spoilerSafetyScore = Math.max(25, 100 - findings.length * 22);
  const isSpoilerFree = findings.length === 0;
  const summaryKo = isSpoilerFree
    ? `미리보기 스포일러 안전 ${spoilerSafetyScore}점`
    : `미리보기 스포일러 주의 ${findings.length}건`;

  return {
    findings,
    spoilerSafetyScore,
    isSpoilerFree,
    summaryKo,
  };
}

function maskHighRiskKeywords(raw: string): string {
  let out = raw;
  for (const kw of HIGH_RISK_TWIST_KEYWORDS) {
    if (out.includes(kw)) {
      out = out.split(kw).join("숨겨진 단서");
    }
  }
  return out;
}

export function shieldPublicPreviewSpoilerLeaks(
  doc: PlotrDocumentState,
): {
  readonly nextDocument: PlotrDocumentState;
  readonly shieldedCount: number;
  readonly afterReport: PublicPreviewSpoilerAuditReport;
} {
  const before = auditPublicPreviewSpoilerLeaks(doc);
  if (before.isSpoilerFree) {
    return {
      nextDocument: doc,
      shieldedCount: 0,
      afterReport: before,
    };
  }

  const twistVocab = collectClimaxTwistVocabulary(doc);
  let shieldedCount = 0;

  const nextLogline = maskHighRiskKeywords(doc.helper.logline);
  if (nextLogline !== doc.helper.logline) shieldedCount += 1;

  const nextCuts = doc.cuts.map((cut, index) => {
    if (index >= 3) return cut;
    const maskedTitle = maskHighRiskKeywords(cut.sceneTitle);
    let nextTag = cut.foreshadowTag;
    if (nextTag) {
      for (const tok of twistVocab) {
        if (nextTag.includes(tok)) {
          nextTag = "초반 복선 단서";
          break;
        }
      }
    }
    if (maskedTitle === cut.sceneTitle && nextTag === cut.foreshadowTag) {
      return cut;
    }
    shieldedCount += 1;
    return {
      ...cut,
      sceneTitle: maskedTitle,
      ...(nextTag !== undefined ? { foreshadowTag: nextTag } : {}),
    };
  });

  const nextDocument: PlotrDocumentState = {
    ...doc,
    helper: {
      ...doc.helper,
      logline: nextLogline,
    },
    cuts: nextCuts,
  };

  return {
    nextDocument,
    shieldedCount,
    afterReport: auditPublicPreviewSpoilerLeaks(nextDocument),
  };
}

export function exportPublicPreviewSpoilerAuditJson(doc: PlotrDocumentState): string {
  const report = auditPublicPreviewSpoilerLeaks(doc);
  return JSON.stringify(
    {
      schema: "toonstudio.public-preview-spoiler-audit/1.0",
      episodeTitle: doc.title,
      ...report,
    },
    null,
    2,
  );
}
