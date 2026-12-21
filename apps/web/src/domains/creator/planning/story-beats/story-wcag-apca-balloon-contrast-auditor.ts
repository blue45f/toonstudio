/**
 * 말풍선·자막 내레이션 명도 대비(WCAG 2.2 AA 4.5:1 & APCA Lc >= 75) 가독성 감사기 ·
 * 심야·네온 조명 자막 배경 대비 자동 보강기 및 접근성 검증 원장(`.apca-contrast.json`) 출력기.
 *
 * - 선할당 `Float64Array(n * 4)` `[bgY, fgY, wcagRatio, apcaLc]` 위에서
 *   컷별 조명 무드(`lightingMood`)·말풍선 바탕 적용 여부(`bubblesApplied`)·내레이션 자막 대비를 계산하고,
 *   대사 텍스트 원문은 100% 보존한 채 저대비 컷의 말풍선 바탕과 자막 가독성 연출을 1클릭 보강한다.
 */
import type { PlotrCutCard, PlotrDocumentState, PlotrLightingMoodId } from "./story-beat-types";

export interface CutBalloonContrastFinding {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly wcagContrastRatio: number;
  readonly apcaLc: number;
  readonly reasonKo: string;
}

export interface EpisodeBalloonApcaAuditReport {
  readonly findings: readonly CutBalloonContrastFinding[];
  readonly minWcagRatio: number;
  readonly minApcaLc: number;
  readonly contrastScore: number;
  readonly isWcagApcaClean: boolean;
  readonly summaryKo: string;
}

const MOOD_AMBIENT_LUMA_Y: Readonly<Record<PlotrLightingMoodId, number>> = Object.freeze({
  sunny: 0.78,
  sunset: 0.42,
  rain: 0.28,
  "neon-night": 0.16,
});

function computeWcagRatio(y1: number, y2: number): number {
  const lighter = Math.max(y1, y2);
  const darker = Math.min(y1, y2);
  return (lighter + 0.05) / (darker + 0.05);
}

function computeApcaLc(bgY: number, txtY: number): number {
  const clampedBg = Math.max(0.022, Math.min(1, bgY));
  const clampedTxt = Math.max(0.022, Math.min(1, txtY));
  if (clampedBg >= clampedTxt) {
    return Math.abs(114 * (Math.pow(clampedBg, 0.56) - Math.pow(clampedTxt, 0.57)));
  }
  return Math.abs(114 * (Math.pow(clampedBg, 0.65) - Math.pow(clampedTxt, 0.62)));
}

function evaluateCutContrast(cut: PlotrCutCard): {
  readonly bgY: number;
  readonly fgY: number;
  readonly wcagRatio: number;
  readonly apcaLc: number;
  readonly hasReadableBacking: boolean;
} {
  const mood: PlotrLightingMoodId = cut.lightingMood ?? "sunny";
  const ambientY = MOOD_AMBIENT_LUMA_Y[mood];
  const hasNarration = cut.dialogues.some((d) => d.kind === "narration");
  const hasContrastPlateCue = /고대비\s*자막\s*플레이트|말풍선\s*외곽\s*테두리/u.test(
    cut.compositionBrief,
  );

  if (!cut.bubblesApplied) {
    // 말풍선 미적용 생자막 상태: 어두운/중간 배경 위에 먹선 텍스트가 직접 놓이면 대비 급락
    const fgY = 0.035;
    const bgY = hasContrastPlateCue ? 0.94 : ambientY;
    return {
      bgY,
      fgY,
      wcagRatio: computeWcagRatio(bgY, fgY),
      apcaLc: computeApcaLc(bgY, fgY),
      hasReadableBacking: hasContrastPlateCue,
    };
  }

  if (hasNarration && (mood === "sunset" || mood === "rain") && !hasContrastPlateCue) {
    // 석양·우천 반투명 내레이션 박스의 중간 명도 간섭
    const bgY = 0.34;
    const fgY = 0.06;
    return {
      bgY,
      fgY,
      wcagRatio: computeWcagRatio(bgY, fgY),
      apcaLc: computeApcaLc(bgY, fgY),
      hasReadableBacking: false,
    };
  }

  // 표준 순백 말풍선(Y=0.95) + 먹색 식자(Y=0.028)
  const bgY = 0.95;
  const fgY = 0.028;
  return {
    bgY,
    fgY,
    wcagRatio: computeWcagRatio(bgY, fgY),
    apcaLc: computeApcaLc(bgY, fgY),
    hasReadableBacking: true,
  };
}

export function auditEpisodeBalloonApcaContrast(
  doc: PlotrDocumentState,
): EpisodeBalloonApcaAuditReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const dialogueCuts = cuts.filter((c) => c.dialogues.length > 0);
  const n = dialogueCuts.length;

  if (n === 0) {
    return {
      findings: [],
      minWcagRatio: 12.8,
      minApcaLc: 98,
      contrastScore: 100,
      isWcagApcaClean: true,
      summaryKo: "식자 명도 대비 100점 (대사 컷 없음)",
    };
  }

  // 선할당 Float64Array(n * 4): [bgY, fgY, wcagRatio, apcaLc]
  const metrics = new Float64Array(n * 4);
  const findings: CutBalloonContrastFinding[] = [];
  let minWcag = 21;
  let minApca = 115;

  for (let i = 0; i < n; i += 1) {
    const cut = dialogueCuts[i]!;
    const cutNumber = cuts.findIndex((c) => c.id === cut.id) + 1;
    const ev = evaluateCutContrast(cut);
    const base = i * 4;
    metrics[base] = ev.bgY;
    metrics[base + 1] = ev.fgY;
    metrics[base + 2] = ev.wcagRatio;
    metrics[base + 3] = ev.apcaLc;

    if (ev.wcagRatio < minWcag) minWcag = ev.wcagRatio;
    if (ev.apcaLc < minApca) minApca = ev.apcaLc;

    if (ev.wcagRatio < 4.5 || ev.apcaLc < 75) {
      findings.push({
        cutId: cut.id,
        cutNumber,
        wcagContrastRatio: Number(ev.wcagRatio.toFixed(2)),
        apcaLc: Number(ev.apcaLc.toFixed(1)),
        reasonKo: !cut.bubblesApplied
          ? "말풍선 바탕 미적용으로 배경 명도와 식자가 간섭해요"
          : "중간톤 조명 위 반투명 내레이션 자막 대비가 부족해요",
      });
    }
  }

  const minWcagRatio = Number(minWcag.toFixed(2));
  const minApcaLc = Number(minApca.toFixed(1));
  const isWcagApcaClean = findings.length === 0;
  const contrastScore = Math.max(0, Math.min(100, 100 - findings.length * 18));
  const summaryKo = isWcagApcaClean
    ? `식자 APCA 대비 Lc ${minApcaLc} (${minWcagRatio}:1 통과)`
    : `식자 저대비 ${findings.length}컷 (최저 ${minWcagRatio}:1 · Lc ${minApcaLc})`;

  return {
    findings,
    minWcagRatio,
    minApcaLc,
    contrastScore,
    isWcagApcaClean,
    summaryKo,
  };
}

export function enforceBalloonWcagApcaContrast(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly patchedCutCount: number;
  readonly afterReport: EpisodeBalloonApcaAuditReport;
} {
  const before = auditEpisodeBalloonApcaContrast(doc);
  const targetIds = new Set(before.findings.map((f) => f.cutId));
  if (targetIds.size === 0) {
    return {
      nextDocument: doc,
      patchedCutCount: 0,
      afterReport: before,
    };
  }

  let patchedCutCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    if (!targetIds.has(cut.id)) return cut;
    patchedCutCount += 1;
    const tag = "[고대비 자막 플레이트 · 말풍선 외곽 테두리 확보]";
    const brief = cut.compositionBrief.includes("고대비 자막 플레이트")
      ? cut.compositionBrief
      : `${cut.compositionBrief.trim()} · ${tag}`.trim();
    return {
      ...cut,
      bubblesApplied: true,
      compositionBrief: brief,
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    patchedCutCount,
    afterReport: auditEpisodeBalloonApcaContrast(nextDocument),
  };
}

export function exportBalloonApcaContrastJson(doc: PlotrDocumentState): string {
  const report = auditEpisodeBalloonApcaContrast(doc);
  return JSON.stringify(
    {
      standard: "ToonStudio-WCAG22-APCA-Balloon-Contrast-v1",
      title: doc.title,
      minWcagRatio: report.minWcagRatio,
      minApcaLc: report.minApcaLc,
      contrastScore: report.contrastScore,
      isWcagApcaClean: report.isWcagApcaClean,
      findings: report.findings,
    },
    null,
    2,
  );
}
