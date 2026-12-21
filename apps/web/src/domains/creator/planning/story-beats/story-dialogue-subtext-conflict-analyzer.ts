/**
 * 6분류 화행(Illocutionary Speech-Act: 추궁 · 압박 · 반박 · 폭로 · 맹세 · 회유) 벡터 분류,
 * 인물 간 대화 주도권 줄다리기(Dominance Tug-of-War, [-1, +1]) & 화행 섀넌 엔트로피(H_act),
 * 수동적 맞장구/평면 설명 구간 탐지, 대사 원문 100% 보존 서브텍스트 행동 지문 보강기 및 갈등 파형(`.svg`).
 */
import type { PlotrCameraSide, PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type DramaticSpeechActId =
  | "confront"
  | "rebut"
  | "reveal"
  | "vow"
  | "interrogate"
  | "appease";

export interface SpeechActCategorySummary {
  readonly id: DramaticSpeechActId;
  readonly labelKo: string;
  readonly count: number;
  readonly sharePct: number;
  readonly strokeOklch: string;
}

export interface CutSubtextConflictEntry {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly dominantAct: DramaticSpeechActId;
  readonly dominantActLabelKo: string;
  readonly dominanceBalance: number;
  readonly subtextFrictionScore: number;
  readonly hasPhysicalSubtextCue: boolean;
  readonly isFlatAgreement: boolean;
}

export interface DialogueSubtextConflictReport {
  readonly totalUtteranceCount: number;
  readonly leadSpeaker: string;
  readonly counterpartSpeaker: string;
  readonly speechActEntropyBits: number;
  readonly meanSubtextFrictionScore: number;
  readonly dominanceShiftAmplitude: number;
  readonly flatAgreementCutNumbers: readonly number[];
  readonly actDistribution: readonly SpeechActCategorySummary[];
  readonly cuts: readonly CutSubtextConflictEntry[];
  readonly summaryKo: string;
}

interface SpeechActSpec {
  readonly id: DramaticSpeechActId;
  readonly labelKo: string;
  readonly dominanceWeight: number;
  readonly frictionBase: number;
  readonly strokeOklch: string;
  readonly regex: RegExp;
}

const SPEECH_ACT_SPECS: readonly SpeechActSpec[] = Object.freeze([
  {
    id: "confront",
    labelKo: "압박·경고",
    dominanceWeight: 0.88,
    frictionBase: 86,
    strokeOklch: "oklch(0.60 0.20 26)",
    regex: /(?:당장|절대|명령|감당|경고|비켜|멈춰|용서\s*못|대가|끝장|죽고|감히)/u,
  },
  {
    id: "reveal",
    labelKo: "폭로·진실",
    dominanceWeight: 0.78,
    frictionBase: 84,
    strokeOklch: "oklch(0.58 0.19 310)",
    regex: /(?:사실은|정체|비밀|진실|증거|숨겨|각성|처음부터|약점|기억나)/u,
  },
  {
    id: "rebut",
    labelKo: "반박·거절",
    dominanceWeight: 0.70,
    frictionBase: 78,
    strokeOklch: "oklch(0.62 0.17 48)",
    regex: /(?:아니|거절|틀렸|못\s*해|그럴\s*리|피할\s*생각\s*없|어림없|천만에|상관없|착각)/u,
  },
  {
    id: "vow",
    labelKo: "맹세·선언",
    dominanceWeight: 0.72,
    frictionBase: 80,
    strokeOklch: "oklch(0.56 0.17 252)",
    regex: /(?:반드시|약속|내가\s*먼저|끝까지|지켜|걸고|엎는|증명할|끝낸다|다시\s*정해)/u,
  },
  {
    id: "interrogate",
    labelKo: "추궁·질문",
    dominanceWeight: 0.54,
    frictionBase: 68,
    strokeOklch: "oklch(0.60 0.15 195)",
    regex: /(?:왜|어째서|무슨|누가|정말|설마|진심|어디까지|\?)/u,
  },
  {
    id: "appease",
    labelKo: "순응·일상",
    dominanceWeight: -0.35,
    frictionBase: 24,
    strokeOklch: "oklch(0.62 0.08 148)",
    regex: /(?:알겠|그래요|맞아요|좋아요|미안|부탁|날씨|평온|차나|조용히|고마워|네[.,!]?$)/u,
  },
]);

const SUBTEXT_ACTION_CUE_RE =
  /(?:시선을?\s*(?:피하|돌리|내리|고정|맞추)|침묵|멈칫|손끝|주먹|숨을?\s*고르|뒷걸음|다가서|그림자|미소\s*뒤|굳은|떨리는|내려놓)/u;

const SUBTEXT_COUNTERPOINT_GESTURES: readonly string[] = Object.freeze([
  "말끝을 흐리는 대신 시선을 돌리고 초침 소리에 침묵의 압박을 실어 둔다.",
  "평온한 어조와 달리 테이블 아래 손끝이 소품을 단단히 움켜쥐며 속내를 감춘다.",
  "반보 다가서며 시선을 고정해 말보다 거리감으로 대화 주도권을 당겨 온다.",
  "즉답 대신 멈칫한 채 소품을 내려놓는 미세한 호흡으로 심리적 균열을 드러낸다.",
]);

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function classifySingleUtteranceActIndex(text: string): number {
  const clean = text.trim();
  for (let i = 0; i < SPEECH_ACT_SPECS.length - 1; i += 1) {
    if (SPEECH_ACT_SPECS[i]!.regex.test(clean)) return i;
  }
  if (SPEECH_ACT_SPECS[5]!.regex.test(clean)) return 5;
  if (clean.includes("!")) return 0;
  if (clean.includes("?")) return 4;
  return 5;
}

function pickTopTwoSpeakers(cuts: readonly PlotrCutCard[]): readonly [string, string] {
  const counts = new Map<string, number>();
  for (const cut of cuts) {
    for (const d of cut.dialogues) {
      if (d.kind === "narration") continue;
      const name = d.speaker.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return [sorted[0]?.[0] ?? "주인공", sorted[1]?.[0] ?? "상대역"];
}

/**
 * 회차 전 컷의 대사 화행 엔트로피, 주연↔상대역 주도권 줄다리기 곡선, 평면적 맞장구 구간을 정량 분석한다.
 */
export function analyzeDialogueSubtextAndConflict(
  doc: PlotrDocumentState,
): DialogueSubtextConflictReport {
  const cutCount = doc.cuts.length;
  const [leadSpeaker, counterpartSpeaker] = pickTopTwoSpeakers(doc.cuts);
  const actCounts = new Int32Array(SPEECH_ACT_SPECS.length);
  const dominanceBuf = new Float64Array(cutCount);
  const frictionBuf = new Float64Array(cutCount);
  const dominantActIdxBuf = new Int32Array(cutCount);
  const physicalCueFlags = new Uint8Array(cutCount);

  let totalUtteranceCount = 0;

  for (let k = 0; k < cutCount; k += 1) {
    const cut = doc.cuts[k]!;
    const hasPhysicalCue = SUBTEXT_ACTION_CUE_RE.test(cut.actionSummary);
    physicalCueFlags[k] = hasPhysicalCue ? 1 : 0;

    let leadPull = 0;
    let rivalPull = 0;
    let maxFriction = hasPhysicalCue ? 52 : 22;
    let bestActIdx = 5;

    for (const dlg of cut.dialogues) {
      const actIdx = classifySingleUtteranceActIndex(dlg.text);
      actCounts[actIdx] = (actCounts[actIdx] ?? 0) + 1;
      totalUtteranceCount += 1;

      const spec = SPEECH_ACT_SPECS[actIdx]!;
      if (spec.frictionBase > maxFriction || bestActIdx === 5) {
        if (spec.frictionBase >= maxFriction) {
          maxFriction = spec.frictionBase;
          bestActIdx = actIdx;
        }
      }

      const spk = dlg.speaker.trim();
      const mag = Math.max(0.18, Math.abs(spec.dominanceWeight));
      if (spk === leadSpeaker) {
        leadPull += spec.dominanceWeight >= 0 ? mag : -mag * 0.5;
      } else if (spk === counterpartSpeaker) {
        rivalPull += spec.dominanceWeight >= 0 ? mag : -mag * 0.5;
      } else {
        leadPull += spec.dominanceWeight * 0.25;
      }
    }

    const rawNet = leadPull - rivalPull;
    dominanceBuf[k] = Math.max(-1, Math.min(1, Math.tanh(rawNet)));
    const bonus = hasPhysicalCue ? 18 : 0;
    const turnBonus = cut.dialogues.length >= 2 && bestActIdx !== 5 ? 8 : 0;
    frictionBuf[k] = Math.max(10, Math.min(100, maxFriction + bonus + turnBonus));
    dominantActIdxBuf[k] = bestActIdx;
  }

  // 화행 섀넌 엔트로피 H_act (bits)
  let entropyBits = 0;
  if (totalUtteranceCount > 0) {
    for (let c = 0; c < SPEECH_ACT_SPECS.length; c += 1) {
      const cnt = actCounts[c] ?? 0;
      if (cnt > 0) {
        const p = cnt / totalUtteranceCount;
        entropyBits -= p * Math.log2(p);
      }
    }
  }

  // 평면적 맞장구/서브텍스트 결여 컷 판별
  const flatFlags = new Uint8Array(cutCount);
  for (let k = 0; k < cutCount; k += 1) {
    const f = frictionBuf[k] ?? 0;
    const noPhysical = (physicalCueFlags[k] ?? 0) === 0;
    const cut = doc.cuts[k]!;
    const prevLow = k > 0 && (frictionBuf[k - 1] ?? 100) < 42;
    const nextLow = k + 1 < cutCount && (frictionBuf[k + 1] ?? 100) < 42;
    if ((f < 42 && noPhysical && (prevLow || nextLow || cut.dialogues.length > 0)) || (cut.tensionScore >= 72 && f < 50 && noPhysical)) {
      flatFlags[k] = 1;
    }
  }

  const cuts: CutSubtextConflictEntry[] = [];
  const flatAgreementCutNumbers: number[] = [];
  let frictionSum = 0;
  let minDom = 1;
  let maxDom = -1;

  for (let k = 0; k < cutCount; k += 1) {
    const cut = doc.cuts[k]!;
    const actIdx = dominantActIdxBuf[k] ?? 5;
    const spec = SPEECH_ACT_SPECS[actIdx]!;
    const dom = Number((dominanceBuf[k] ?? 0).toFixed(3));
    const fric = Math.round(frictionBuf[k] ?? 0);
    const isFlat = (flatFlags[k] ?? 0) === 1;
    if (isFlat) flatAgreementCutNumbers.push(k + 1);
    frictionSum += fric;
    if (dom < minDom) minDom = dom;
    if (dom > maxDom) maxDom = dom;

    cuts.push({
      cutId: cut.id,
      cutNumber: k + 1,
      dominantAct: spec.id,
      dominantActLabelKo: spec.labelKo,
      dominanceBalance: dom,
      subtextFrictionScore: fric,
      hasPhysicalSubtextCue: (physicalCueFlags[k] ?? 0) === 1,
      isFlatAgreement: isFlat,
    });
  }

  const actDistribution: SpeechActCategorySummary[] = SPEECH_ACT_SPECS.map((spec, idx) => {
    const cnt = actCounts[idx] ?? 0;
    return {
      id: spec.id,
      labelKo: spec.labelKo,
      count: cnt,
      sharePct: totalUtteranceCount > 0 ? Math.round((cnt / totalUtteranceCount) * 100) : 0,
      strokeOklch: spec.strokeOklch,
    };
  });

  const meanSubtextFrictionScore = cutCount > 0 ? Math.round(frictionSum / cutCount) : 0;
  const dominanceShiftAmplitude =
    cutCount > 0 ? Number(Math.max(0, maxDom - minDom).toFixed(2)) : 0;

  const summaryKo =
    flatAgreementCutNumbers.length > 0
      ? `평면 맞장구·지문 부족 ${flatAgreementCutNumbers.length}컷(${flatAgreementCutNumbers.map((n) => `${n}컷`).join("·")}) 감지 · 화행 다양성 ${entropyBits.toFixed(2)}bit`
      : `서브텍스트 밀도 ${meanSubtextFrictionScore}점 · 화행 다양성 ${entropyBits.toFixed(2)}bit · 주도권 진폭 ${dominanceShiftAmplitude}`;

  return {
    totalUtteranceCount,
    leadSpeaker,
    counterpartSpeaker,
    speechActEntropyBits: Number(entropyBits.toFixed(2)),
    meanSubtextFrictionScore,
    dominanceShiftAmplitude,
    flatAgreementCutNumbers,
    actDistribution,
    cuts,
    summaryKo,
  };
}

export interface SharpenDialogueSubtextResult {
  readonly nextDocument: PlotrDocumentState;
  readonly sharpenedCutCount: number;
  readonly beforeReport: DialogueSubtextConflictReport;
  readonly afterReport: DialogueSubtextConflictReport;
}

/**
 * 대사 원문(`cut.dialogues[i].text`)은 한 글자도 변형하지 않고 100% 보존하면서,
 * 평면적인 맞장구·설명 컷의 행동 지문(`actionSummary`)과 시선 교차 카메라 사이드에
 * 서브텍스트 비언어 역동성(시선·침묵·소품 제스처)을 보강한다.
 */
export function sharpenDialogueSubtextBlocking(
  doc: PlotrDocumentState,
): SharpenDialogueSubtextResult {
  const beforeReport = analyzeDialogueSubtextAndConflict(doc);
  if (beforeReport.flatAgreementCutNumbers.length === 0) {
    return {
      nextDocument: doc,
      sharpenedCutCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const targetSet = new Set(beforeReport.flatAgreementCutNumbers);
  let sharpenedCutCount = 0;
  const sides: readonly PlotrCameraSide[] = ["left", "right"];

  const nextCuts = doc.cuts.map((cut, idx) => {
    if (!targetSet.has(idx + 1)) return cut;
    sharpenedCutCount += 1;
    const gesture = SUBTEXT_COUNTERPOINT_GESTURES[idx % SUBTEXT_COUNTERPOINT_GESTURES.length]!;
    const baseAction = cut.actionSummary.trim().replace(/[.]+$/u, "");
    const nextAction = baseAction ? `${baseAction}. ${gesture}` : gesture;
    const nextSide = cut.cameraSide === "center" ? (sides[idx % 2] ?? "left") : cut.cameraSide;

    return {
      ...cut,
      actionSummary: nextAction,
      cameraSide: nextSide,
      tensionScore: Math.max(cut.tensionScore, 58),
    };
  });

  const nextDocument: PlotrDocumentState = {
    ...doc,
    cuts: nextCuts,
  };

  return {
    nextDocument,
    sharpenedCutCount,
    beforeReport,
    afterReport: analyzeDialogueSubtextAndConflict(nextDocument),
  };
}

/**
 * 인물 간 대화 주도권 줄다리기 곡선과 컷별 화행·서브텍스트 마찰 밀도를 순수 OKLCH `.svg`로 렌더링한다.
 */
export function exportDialogueConflictSpectrumSvg(
  episodeTitle: string,
  report: DialogueSubtextConflictReport,
): string {
  const width = 760;
  const height = 270;
  const padL = 62;
  const padR = 34;
  const topY = 58;
  const midY = 128;
  const ampH = 56;
  const plotW = width - padL - padR;
  const n = Math.max(1, report.cuts.length);
  const stepX = n > 1 ? plotW / (n - 1) : 0;

  const domPts: string[] = [];
  const bars: string[] = [];
  for (let i = 0; i < report.cuts.length; i += 1) {
    const entry = report.cuts[i]!;
    const x = Number((n > 1 ? padL + i * stepX : padL + plotW * 0.5).toFixed(1));
    const y = Number((midY - entry.dominanceBalance * ampH).toFixed(1));
    domPts.push(`${x},${y}`);

    const actSpec =
      SPEECH_ACT_SPECS.find((s) => s.id === entry.dominantAct) ?? SPEECH_ACT_SPECS[5]!;
    const barH = Number(((entry.subtextFrictionScore / 100) * 34).toFixed(1));
    const barY = Number((236 - barH).toFixed(1));
    bars.push(
      `<circle cx="${x}" cy="${y}" r="4.2" fill="${actSpec.strokeOklch}" />`,
      `<rect x="${(x - 10).toFixed(1)}" y="${barY}" width="20" height="${barH}" rx="3" fill="${actSpec.strokeOklch}" opacity="0.82" />`,
      `<text x="${x}" y="252" text-anchor="middle" font-size="10" fill="oklch(0.42 0.02 255)">#${entry.cutNumber} ${escapeXml(entry.dominantActLabelKo.slice(0, 2))}</text>`,
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-dialogue-subtext-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.98 0.005 255)" />`,
    `<text x="${padL}" y="26" font-size="14" font-weight="700" fill="oklch(0.22 0.02 255)">${escapeXml(episodeTitle || "회차")} · 대사 화행 엔트로피 &amp; 주도권 줄다리기 파형</text>`,
    `<text x="${padL}" y="44" font-size="11" fill="oklch(0.45 0.02 255)">${escapeXml(report.leadSpeaker)}(+1) vs ${escapeXml(report.counterpartSpeaker)}(-1) · 엔트로피 ${report.speechActEntropyBits}bit · 서브텍스트 밀도 ${report.meanSubtextFrictionScore}점</text>`,
    `<line x1="${padL}" y1="${topY}" x2="${width - padR}" y2="${topY}" stroke="oklch(0.88 0.01 255)" stroke-dasharray="3 3" />`,
    `<line x1="${padL}" y1="${midY}" x2="${width - padR}" y2="${midY}" stroke="oklch(0.75 0.02 255)" stroke-width="1.2" />`,
    `<line x1="${padL}" y1="${midY + ampH}" x2="${width - padR}" y2="${midY + ampH}" stroke="oklch(0.88 0.01 255)" stroke-dasharray="3 3" />`,
    domPts.length > 1
      ? `<polyline fill="none" stroke="oklch(0.55 0.18 258)" stroke-width="2.4" points="${domPts.join(" ")}" />`
      : "",
    ...bars,
    `</svg>`,
  ].join("\n");
}
