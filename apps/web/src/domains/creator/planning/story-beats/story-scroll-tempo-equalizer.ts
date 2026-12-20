/**
 * 모바일 세로 웹툰 엄지 스크롤 호흡(Gutter Tempo) · 한글 음절 독서 체류 시간 · 대사 밀집 인지 피로도 진단 및
 * 클라이맥스 서스펜스 여백·패널 변주·엔딩 페이오프 1클릭 자동 조율 엔진.
 */
import type {
  PlotrCameraFramingId,
  PlotrCutCard,
  PlotrDocumentState,
  StoryCutPanelType,
} from "./story-beat-types";
import { autoSplitDenseCutDialoguesForMobile } from "./story-webtoon-mobile-preflight";

export interface CutScrollTempoSlot {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly sceneTitle: string;
  readonly dialogueChars: number;
  readonly estimatedDwellSec: number;
  readonly recommendedGutterPx: number;
  readonly tempoRole: "suspense-lead" | "rapid-action" | "breathing-pause" | "steady";
}

export interface ScrollFatigueHotspot {
  readonly startCutNumber: number;
  readonly endCutNumber: number;
  readonly totalChars: number;
  readonly reasonKo: string;
}

export interface EpisodeScrollTempoReport {
  readonly slots: readonly CutScrollTempoSlot[];
  readonly fatigueHotspots: readonly ScrollFatigueHotspot[];
  readonly totalDwellSec: number;
  readonly mobileViewportScreens: number;
  readonly cliffhangerPayoffScore: number;
  readonly tempoHealthScore: number;
  readonly summaryKo: string;
}

const MOBILE_VIEWPORT_HEIGHT_PX = 812;
const HANGUL_CHARS_PER_SEC = 6.8;

function countCutDialogueChars(cut: PlotrCutCard): number {
  let chars = 0;
  for (const d of cut.dialogues) {
    chars += d.text.replace(/\s+/gu, "").length;
  }
  return chars;
}

function estimateCutHeightPx(
  panelType: StoryCutPanelType | undefined,
  framing: PlotrCameraFramingId | undefined,
  panelHeightWeight: number | undefined,
): number {
  const weight = panelHeightWeight ?? 1;
  let base = framing === "full" ? 680 : 560;
  if (panelType === "scroll-action") base = 960;
  else if (panelType === "establishing") base = 840;
  else if (panelType === "eye-closeup") base = 440;
  else if (panelType === "montage") base = 400;
  return Math.round(base * Math.max(0.65, Math.min(1.65, weight)));
}

/**
 * 회차 전체 컷의 한글 독서 체류 시간, 여백 호흡(권장 거터 px), 3컷 이상 연속 대사 과밀 피로 구간,
 * 엔딩 클리프행어 페이오프 지수를 정밀 시뮬레이션한다.
 */
export function analyzeEpisodeScrollTempo(doc: PlotrDocumentState): EpisodeScrollTempoReport {
  if (doc.cuts.length === 0) {
    return {
      slots: [],
      fatigueHotspots: [],
      totalDwellSec: 0,
      mobileViewportScreens: 0,
      cliffhangerPayoffScore: 0,
      tempoHealthScore: 100,
      summaryKo: "컷을 생성하면 모바일 스크롤 호흡과 여백 리듬을 시뮬레이션해요.",
    };
  }

  let totalDwell = 0;
  let totalHeightPx = 0;

  const slots: CutScrollTempoSlot[] = doc.cuts.map((cut, idx) => {
    const dialogueChars = countCutDialogueChars(cut);
    const panelKind = cut.panelType ?? "normal";
    const visualFixation =
      panelKind === "scroll-action" || panelKind === "establishing"
        ? 1.65
        : cut.framingPreset === "closeup" || panelKind === "eye-closeup"
          ? 1.15
          : 0.9;
    const estimatedDwellSec = Number(
      (visualFixation + dialogueChars / HANGUL_CHARS_PER_SEC).toFixed(2),
    );

    const prevTension = idx > 0 ? doc.cuts[idx - 1]!.tensionScore : cut.tensionScore;
    const tensionJump = cut.tensionScore - prevTension;

    let recommendedGutterPx = 128;
    let tempoRole: CutScrollTempoSlot["tempoRole"] = "steady";

    if (cut.tensionScore >= 80 || tensionJump >= 22) {
      // 고긴장 반전 직전 엄지 스크롤 서스펜스 여백 확장
      recommendedGutterPx = 224;
      tempoRole = "suspense-lead";
    } else if (
      cut.effectLine === "speed" ||
      cut.effectLine === "flash" ||
      (cut.tensionScore >= 64 && dialogueChars <= 16)
    ) {
      recommendedGutterPx = 68;
      tempoRole = "rapid-action";
    } else if (cut.tensionScore <= 38 && dialogueChars <= 20) {
      recommendedGutterPx = 164;
      tempoRole = "breathing-pause";
    }

    totalDwell += estimatedDwellSec;
    totalHeightPx +=
      estimateCutHeightPx(cut.panelType, cut.framingPreset, cut.panelHeightWeight) +
      recommendedGutterPx;

    return {
      cutId: cut.id,
      cutNumber: idx + 1,
      sceneTitle: cut.sceneTitle,
      dialogueChars,
      estimatedDwellSec,
      recommendedGutterPx,
      tempoRole,
    };
  });

  // 3컷 이상 연속 대사 과밀(각 컷 48자 이상 또는 체류 6.2초 이상) 인지 피로 구간 탐지
  const fatigueHotspots: ScrollFatigueHotspot[] = [];
  let runStart = -1;
  let runChars = 0;

  slots.forEach((slot, idx) => {
    const isHeavy = slot.dialogueChars >= 48 || slot.estimatedDwellSec >= 6.2;
    if (isHeavy) {
      if (runStart < 0) {
        runStart = idx;
        runChars = 0;
      }
      runChars += slot.dialogueChars;
    }
    const isLast = idx === slots.length - 1;
    if ((!isHeavy || isLast) && runStart >= 0) {
      const endIdx = isHeavy && isLast ? idx : idx - 1;
      if (endIdx - runStart + 1 >= 3) {
        fatigueHotspots.push({
          startCutNumber: runStart + 1,
          endCutNumber: endIdx + 1,
          totalChars: runChars,
          reasonKo: `${runStart + 1}~${endIdx + 1}컷 연속 대사 밀집(${runChars}자)으로 모바일 스크롤 이탈 위험이 있어요.`,
        });
      }
      runStart = -1;
      runChars = 0;
    }
  });

  // 패널 연출 단조로움(모든 컷이 동일한 panelType) 감점 체크
  const distinctPanels = new Set(doc.cuts.map((c) => c.panelType ?? "normal")).size;
  const monotonyPenalty = doc.cuts.length >= 3 && distinctPanels === 1 ? 14 : 0;

  const lastCut = doc.cuts[doc.cuts.length - 1]!;
  const lastPanel = lastCut.panelType ?? "normal";
  const lastBonus =
    (lastPanel === "scroll-action" || lastPanel === "eye-closeup" || lastPanel === "establishing"
      ? 16
      : 0) +
    (lastCut.framingPreset === "closeup" || lastCut.framingPreset === "high-angle" ? 12 : 0);
  const cliffhangerPayoffScore = Math.max(
    25,
    Math.min(100, Math.round(lastCut.tensionScore * 0.75 + lastBonus)),
  );

  const tempoHealthScore = Math.max(
    30,
    Math.min(
      100,
      Math.round(
        94 -
          fatigueHotspots.length * 18 -
          monotonyPenalty +
          (cliffhangerPayoffScore >= 75 ? 6 : -4),
      ),
    ),
  );

  const mobileViewportScreens = Number((totalHeightPx / MOBILE_VIEWPORT_HEIGHT_PX).toFixed(1));
  const summaryKo = `모바일 ${mobileViewportScreens}화면 분량 · 예상 열람 ${Math.round(totalDwell)}초 · 스크롤 리듬 ${tempoHealthScore}점 · 엔딩 임팩트 ${cliffhangerPayoffScore}점${
    fatigueHotspots.length > 0 ? ` · 대사 피로 구간 ${fatigueHotspots.length}곳` : ""
  }`;

  return {
    slots,
    fatigueHotspots,
    totalDwellSec: Number(totalDwell.toFixed(1)),
    mobileViewportScreens,
    cliffhangerPayoffScore,
    tempoHealthScore,
    summaryKo,
  };
}

/**
 * 대사 과밀 피로 구간 분할, 클라이맥스 세로 액션/전면 호흡 격상, 중간 환기 컷 배치,
 * 엔딩 클리프행어 강화를 1클릭으로 조율해 모바일 스크롤 몰입도를 극대화한다.
 */
export function equalizeEpisodeScrollTempo(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: EpisodeScrollTempoReport;
  readonly afterReport: EpisodeScrollTempoReport;
  readonly adjustedCutCount: number;
} {
  const beforeReport = analyzeEpisodeScrollTempo(doc);
  if (doc.cuts.length === 0) {
    return { nextDocument: doc, beforeReport, afterReport: beforeReport, adjustedCutCount: 0 };
  }

  // 과밀 말풍선이 있으면 먼저 호흡 단위로 안전 분할
  let workingDoc =
    beforeReport.fatigueHotspots.length > 0
      ? autoSplitDenseCutDialoguesForMobile(doc).nextDocument
      : doc;

  // 최고 텐션 클라이맥스 인덱스 탐색
  let peakIdx = workingDoc.cuts.length - 1;
  let peakScore = -1;
  workingDoc.cuts.forEach((c, idx) => {
    if (c.tensionScore >= peakScore) {
      peakScore = c.tensionScore;
      peakIdx = idx;
    }
  });

  let adjustedCutCount = 0;
  const lastIdx = workingDoc.cuts.length - 1;

  const nextCuts = workingDoc.cuts.map((cut, idx) => {
    const basePanel: StoryCutPanelType = cut.panelType ?? "normal";
    let nextPanel: StoryCutPanelType = basePanel;
    let nextFraming: PlotrCameraFramingId | undefined = cut.framingPreset;
    let nextTension = cut.tensionScore;
    let nextDialogues = cut.dialogues;
    let nextHeightWeight = cut.panelHeightWeight;

    // 3컷 이상 연속 대사 과밀 시 가운데 컷의 부수 대사를 간결 호흡으로 분산하거나 공간 환기 컷으로 전환
    if (
      beforeReport.fatigueHotspots.some(
        (h) => idx + 1 > h.startCutNumber && idx + 1 <= h.endCutNumber,
      ) &&
      countCutDialogueChars(cut) >= 48 &&
      cut.dialogues.length >= 2
    ) {
      nextPanel = "establishing";
      nextDialogues = [cut.dialogues[0]!];
    }

    if (idx === peakIdx && workingDoc.cuts.length >= 2) {
      if (nextPanel === "normal") nextPanel = "scroll-action";
      nextHeightWeight = Math.max(nextHeightWeight ?? 1, 1.35);
      nextTension = Math.max(nextTension, 84);
    } else if (idx === lastIdx) {
      if (nextPanel === "normal") nextPanel = "eye-closeup";
      if (!nextFraming || nextFraming === "bust") nextFraming = "closeup";
      nextHeightWeight = Math.max(nextHeightWeight ?? 1, 1.25);
      nextTension = Math.max(nextTension, 86);
    } else if (idx % 3 === 1 && nextTension <= 55 && nextPanel === "normal") {
      nextPanel = "establishing";
    } else if (idx % 4 === 2 && nextTension <= 45 && nextPanel === "normal") {
      nextPanel = "montage";
    }

    if (
      nextPanel !== (cut.panelType ?? "normal") ||
      nextFraming !== cut.framingPreset ||
      nextTension !== cut.tensionScore ||
      nextDialogues !== cut.dialogues ||
      nextHeightWeight !== cut.panelHeightWeight
    ) {
      adjustedCutCount += 1;
      const skippedText =
        nextDialogues.length < cut.dialogues.length
          ? ` (보조 대사 환기: ${cut.dialogues.slice(1).map((d) => d.text).join(" / ")})`
          : "";
      return {
        ...cut,
        panelType: nextPanel,
        ...(nextFraming ? { framingPreset: nextFraming } : {}),
        ...(nextHeightWeight !== undefined ? { panelHeightWeight: nextHeightWeight } : {}),
        tensionScore: nextTension,
        dialogues: nextDialogues,
        compositionBrief: `${cut.compositionBrief}${skippedText}`.trim(),
      };
    }
    return cut;
  });

  workingDoc = adjustedCutCount > 0 ? { ...workingDoc, cuts: nextCuts } : workingDoc;
  const afterReport = analyzeEpisodeScrollTempo(workingDoc);
  return {
    nextDocument: workingDoc,
    beforeReport,
    afterReport,
    adjustedCutCount,
  };
}
