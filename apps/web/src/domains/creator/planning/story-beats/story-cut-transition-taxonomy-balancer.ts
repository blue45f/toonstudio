/**
 * 만화 서사 6종 컷 전환 분류기(순간→순간 · 동작→동작 · 피사체→피사체 · 장면→장면 · 정경→정경 · 상징 비약) &
 * 단조 대화 두상 연속("말하는 머리 피로증") 완화 정경(Aspect) 여운 밸런서 및 전환 분포도(`.transitions.svg`) 출력기.
 *
 * - 선할당 `Int32Array(6)` 전환 히스토그램 위에서 섀넌 엔트로피를 산출하고,
 *   동일 화법 `피사체→피사체` 전환이 4연속 이상 누적될 때 대사 원문을 보존한 채 공간·소품 정경 프레이밍을 가미한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type PanelTransitionKind =
  | "moment-to-moment"
  | "action-to-action"
  | "subject-to-subject"
  | "scene-to-scene"
  | "aspect-to-aspect"
  | "symbolic-leap";

export interface CutTransitionStep {
  readonly fromCutNumber: number;
  readonly toCutNumber: number;
  readonly toCutId: string;
  readonly kind: PanelTransitionKind;
  readonly labelKo: string;
}

export interface PanelTransitionTaxonomyReport {
  readonly steps: readonly CutTransitionStep[];
  readonly counts: Readonly<Record<PanelTransitionKind, number>>;
  readonly talkingHeadStreakCutIds: readonly string[];
  readonly transitionEntropyBits: number;
  readonly diversityScore: number;
  readonly needsAspectBreathing: boolean;
  readonly summaryKo: string;
}

const TRANSITION_ORDER: readonly PanelTransitionKind[] = [
  "moment-to-moment",
  "action-to-action",
  "subject-to-subject",
  "scene-to-scene",
  "aspect-to-aspect",
  "symbolic-leap",
];

const TRANSITION_LABEL_KO: Readonly<Record<PanelTransitionKind, string>> =
  Object.freeze({
    "moment-to-moment": "순간→순간",
    "action-to-action": "동작→동작",
    "subject-to-subject": "인물→인물",
    "scene-to-scene": "장면→장면",
    "aspect-to-aspect": "정경·여운",
    "symbolic-leap": "상징 비약",
  });

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function classifyPairTransition(
  prev: PlotrCutCard,
  curr: PlotrCutCard,
): PanelTransitionKind {
  if (curr.panelType === "establishing" || /정경|풍경|소품\s*인서트|여운|시계|창밖/u.test(curr.compositionBrief)) {
    return "aspect-to-aspect";
  }
  if (
    Boolean(curr.isFlashback) !== Boolean(prev.isFlashback) ||
    (prev.locationName.trim() &&
      curr.locationName.trim() &&
      prev.locationName.trim() !== curr.locationName.trim())
  ) {
    return "scene-to-scene";
  }
  if (curr.panelType === "eye-closeup" && prev.referencedAssetIds[0] === curr.referencedAssetIds[0]) {
    return "moment-to-moment";
  }
  const prevSp = prev.dialogues[0]?.speaker.trim() ?? "";
  const currSp = curr.dialogues[0]?.speaker.trim() ?? "";
  if (prevSp && currSp && prevSp !== currSp) {
    return "subject-to-subject";
  }
  if (curr.panelType === "montage") {
    return "symbolic-leap";
  }
  return "action-to-action";
}

export function analyzePanelTransitionTaxonomy(
  doc: PlotrDocumentState,
): PanelTransitionTaxonomyReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const m = Math.max(0, cuts.length - 1);
  // 선할당 Int32Array(6) 전환 빈도 벡터
  const hist = new Int32Array(6);
  const steps: CutTransitionStep[] = [];
  const talkingHeadStreakCutIds: string[] = [];

  let subjectStreak = 0;
  for (let i = 0; i < m; i += 1) {
    const kind = classifyPairTransition(cuts[i]!, cuts[i + 1]!);
    const kIdx = TRANSITION_ORDER.indexOf(kind);
    hist[kIdx] = (hist[kIdx] ?? 0) + 1;

    if (kind === "subject-to-subject" || (kind === "action-to-action" && cuts[i + 1]!.dialogues.length > 0)) {
      subjectStreak += 1;
      if (subjectStreak >= 3) {
        talkingHeadStreakCutIds.push(cuts[i + 1]!.id);
      }
    } else {
      subjectStreak = 0;
    }

    steps.push({
      fromCutNumber: i + 1,
      toCutNumber: i + 2,
      toCutId: cuts[i + 1]!.id,
      kind,
      labelKo: TRANSITION_LABEL_KO[kind],
    });
  }

  let entropy = 0;
  let activeKinds = 0;
  if (m > 0) {
    for (let k = 0; k < 6; k += 1) {
      const c = hist[k] ?? 0;
      if (c > 0) {
        activeKinds += 1;
        const p = c / m;
        entropy -= p * Math.log2(p);
      }
    }
  }

  const transitionEntropyBits = Number(entropy.toFixed(3));
  const needsAspectBreathing = talkingHeadStreakCutIds.length > 0;
  const diversityScore =
    m === 0
      ? 100
      : Math.max(
          25,
          Math.min(
            100,
            Math.round(52 + activeKinds * 12 + transitionEntropyBits * 10 - talkingHeadStreakCutIds.length * 14),
          ),
        );

  const counts: Record<PanelTransitionKind, number> = {
    "moment-to-moment": hist[0] ?? 0,
    "action-to-action": hist[1] ?? 0,
    "subject-to-subject": hist[2] ?? 0,
    "scene-to-scene": hist[3] ?? 0,
    "aspect-to-aspect": hist[4] ?? 0,
    "symbolic-leap": hist[5] ?? 0,
  };

  const summaryKo = needsAspectBreathing
    ? `대화 두상 연속 ${talkingHeadStreakCutIds.length}곳 · 전환 다양성 ${diversityScore}점 (${transitionEntropyBits}bit)`
    : `6종 컷 전환 다양성 ${diversityScore}점 (${transitionEntropyBits}bit)`;

  return {
    steps,
    counts,
    talkingHeadStreakCutIds,
    transitionEntropyBits,
    diversityScore,
    needsAspectBreathing,
    summaryKo,
  };
}

/**
 * 대사 원문은 100% 보존한 채, 대화 두상이 과밀하게 이어지는 전환 컷을 공간·소품 인서트 정경 구도로 변주한다.
 */
export function diversifyMonotonousPanelTransitions(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly diversifiedCount: number;
  readonly afterReport: PanelTransitionTaxonomyReport;
} {
  const before = analyzePanelTransitionTaxonomy(doc);
  const targets = new Set(before.talkingHeadStreakCutIds);
  if (targets.size === 0) {
    return {
      nextDocument: doc,
      diversifiedCount: 0,
      afterReport: before,
    };
  }

  let diversifiedCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    if (!targets.has(cut.id)) return cut;
    diversifiedCount += 1;
    return {
      ...cut,
      panelType: "establishing" as const,
      framingPreset: "full" as const,
      compositionBrief: `${cut.compositionBrief.trim()} · [창밖 빛과 공간 소품 인서트 정경 여운]`.trim(),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    diversifiedCount,
    afterReport: analyzePanelTransitionTaxonomy(nextDocument),
  };
}

export function exportPanelTransitionTaxonomySvg(
  title: string,
  report: PanelTransitionTaxonomyReport,
): string {
  const width = 540;
  const height = 212;
  const maxCnt = Math.max(1, ...TRANSITION_ORDER.map((k) => report.counts[k]));

  const bars = TRANSITION_ORDER.map((kind, idx) => {
    const cnt = report.counts[kind];
    const x = 32 + idx * 82;
    const barH = Math.max(6, Math.round((cnt / maxCnt) * 88));
    const y = 164 - barH;
    return `<g data-kind="${kind}">
  <rect x="${x}" y="${y}" width="52" height="${barH}" rx="6" fill="oklch(0.66 0.17 245)" />
  <text x="${x + 26}" y="${y - 5}" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.92 0.01 255)">${cnt}</text>
  <text x="${x + 26}" y="182" text-anchor="middle" font-size="9.5" fill="oklch(0.78 0.03 255)">${escapeXml(TRANSITION_LABEL_KO[kind])}</text>
</g>`;
  }).join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-transition-taxonomy-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "에피소드")} · 만화 6종 컷 전환 문법 분포도</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <line x1="24" y1="164" x2="516" y2="164" stroke="oklch(0.32 0.02 255)" />`,
    bars,
    `</svg>`,
  ].join("\n");
}
