/**
 * 대사 호흡 끊어치기(말 끊기 `—` · 망설임 `…` · 격앙 `!/?` · 단호 종결 `.`) 리듬 텐션 분석기 &
 * 고긴장 충돌 컷 평면 마침표 단조증(Flat Cadence) 연기 호흡 보강기 및 리듬 밀도도(`.overlap.svg`) 출력기.
 *
 * - 선할당 `Float64Array(n * 4)` `[tension, interruptionCount, hesitationCount, cadenceFit]` 위에서
 *   텐션 `>= 75` 충돌 컷인데도 모든 대사가 평탄한 서술 마침표(`.`)로만 끝나 호흡 긴장감이 떨어지는 구간을 검출하고,
 *   대사 텍스트 원문은 100% 보존한 채 `emotionBeat`·`actionSummary`에 말 끊기·겹침 연기 호흡 지시를 주입한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export interface DialogueCadenceOverlapReport {
  readonly flatHighTensionCutIds: readonly string[];
  readonly interruptionTurnCount: number;
  readonly hesitationTurnCount: number;
  readonly cadenceTensionFitScore: number;
  readonly needsOverlapActingCues: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function analyzeDialogueInterruptionAndOverlap(
  doc: PlotrDocumentState,
): DialogueCadenceOverlapReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = cuts.length;
  if (n === 0) {
    return {
      flatHighTensionCutIds: [],
      interruptionTurnCount: 0,
      hesitationTurnCount: 0,
      cadenceTensionFitScore: 100,
      needsOverlapActingCues: false,
      summaryKo: "대사 호흡 텐션 100점 (컷 없음)",
    };
  }

  // 선할당 Float64Array: [tension, interruptCnt, hesitateCnt, hasActingOverlapCue]
  const buf = new Float64Array(n * 4);
  const flatHighTensionCutIds: string[] = [];
  let interruptionTurnCount = 0;
  let hesitationTurnCount = 0;

  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    let intr = 0;
    let hes = 0;
    let exclaim = 0;

    for (const d of cut.dialogues) {
      if (/—|--|-\s*$/u.test(d.text)) intr += 1;
      if (/…|\.{2,}/u.test(d.text)) hes += 1;
      if (/[!！?？]/u.test(d.text)) exclaim += 1;
    }

    interruptionTurnCount += intr;
    hesitationTurnCount += hes;

    const hasActingCue = /말끝을\s*자르|오버랩|숨을\s*삼키|호흡이\s*겹치/u.test(
      `${cut.emotionBeat} ${cut.actionSummary}`,
    );

    const isFlatHighTension =
      cut.tensionScore >= 75 &&
      cut.dialogues.length > 0 &&
      intr + hes + exclaim === 0 &&
      !hasActingCue;

    if (isFlatHighTension) {
      flatHighTensionCutIds.push(cut.id);
    }

    const base = i * 4;
    buf[base] = cut.tensionScore;
    buf[base + 1] = intr;
    buf[base + 2] = hes;
    buf[base + 3] = isFlatHighTension ? 0 : 1;
  }

  const cadenceTensionFitScore = Math.max(
    0,
    Math.min(100, 100 - flatHighTensionCutIds.length * 16),
  );
  const needsOverlapActingCues = flatHighTensionCutIds.length > 0;
  const summaryKo = needsOverlapActingCues
    ? `고긴장 평면 호흡 ${flatHighTensionCutIds.length}컷 (호흡 정합 ${cadenceTensionFitScore}점)`
    : `대사 오버랩·호흡 텐션 ${cadenceTensionFitScore}점 (끊기 ${interruptionTurnCount} · 여운 ${hesitationTurnCount})`;

  return {
    flatHighTensionCutIds,
    interruptionTurnCount,
    hesitationTurnCount,
    cadenceTensionFitScore,
    needsOverlapActingCues,
    summaryKo,
  };
}

/**
 * 대사 텍스트(`dialogues[i].text`)는 100% 보존한 채, 고긴장 평면 대사 컷에 말 끊기·오버랩 연기 디렉션을 보강한다.
 */
export function orchestrateHighTensionOverlapCues(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly updatedCutCount: number;
  readonly afterReport: DialogueCadenceOverlapReport;
} {
  const before = analyzeDialogueInterruptionAndOverlap(doc);
  const targetSet = new Set(before.flatHighTensionCutIds);
  if (targetSet.size === 0) {
    return {
      nextDocument: doc,
      updatedCutCount: 0,
      afterReport: before,
    };
  }

  let updatedCutCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    if (!targetSet.has(cut.id)) return cut;
    updatedCutCount += 1;
    const nextBeat = cut.emotionBeat.includes("오버랩")
      ? cut.emotionBeat
      : `${cut.emotionBeat.trim() || "긴박"} · 상대 말끝을 자르는 오버랩 호흡`;
    return {
      ...cut,
      emotionBeat: nextBeat,
      actionSummary: `${cut.actionSummary.trim()} (숨을 삼키며 호흡이 겹치는 정면 응시)`.trim(),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    updatedCutCount,
    afterReport: analyzeDialogueInterruptionAndOverlap(nextDocument),
  };
}

export function exportDialogueCadenceOverlapSvg(
  title: string,
  doc: PlotrDocumentState,
): string {
  const report = analyzeDialogueInterruptionAndOverlap(doc);
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const width = 540;
  const height = 204;
  const n = Math.max(1, cuts.length);
  const slotW = Math.min(84, Math.floor(460 / n));
  const flatSet = new Set(report.flatHighTensionCutIds);

  const bars = cuts
    .map((c, idx) => {
      const cx = 52 + idx * slotW + slotW * 0.4;
      const h = Math.max(10, Math.round((c.tensionScore / 100) * 96));
      const y = 166 - h;
      const tone = flatSet.has(c.id)
        ? "oklch(0.65 0.20 30)"
        : "oklch(0.68 0.17 195)";
      return `<g data-cut-id="${escapeXml(c.id)}">
  <rect x="${(cx - 12).toFixed(1)}" y="${y}" width="24" height="${h}" rx="5" fill="${tone}" />
  <text x="${cx.toFixed(1)}" y="184" text-anchor="middle" font-size="9.5" fill="oklch(0.86 0.02 255)">#${idx + 1}</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-dialogue-overlap-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "에피소드")} · 고긴장 대사 끊어치기·오버랩 호흡 정합도</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <line x1="32" y1="166" x2="508" y2="166" stroke="oklch(0.32 0.02 255)" />`,
    bars,
    `</svg>`,
  ].join("\n");
}
