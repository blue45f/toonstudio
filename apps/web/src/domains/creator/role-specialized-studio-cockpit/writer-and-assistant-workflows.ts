/**
 * 글 작가 워크플로우(대사→말풍선 수용량·모바일 스크롤 호흡, 복선 인과 그래프) 및
 * 보조 작가·식자/현지화·배경/3D 워크플로우 통합 진입점.
 */

import { estimateWrappedLinesAndGlyphUnits } from "./assistant-and-handoff-workflows";
import {
  CUT_BEAT_MOODS,
  FORESHADOW_NODE_KINDS,
  RoleCockpitError,
  assertAllowedLiteral,
  assertFiniteInRange,
  assertIntegerInRange,
  assertOwnEnum,
  assertRoleCapabilityAuthorized,
  assertSafeIdentifier,
  assertSafeMachineId,
  resolveAuthoritativeActorGrant,
  roundTo,
  type CutBeatMood,
  type ForeshadowNodeKind,
  type ResolveActorGrantFn,
  type ScriptDialogueLocale,
  type StudioSpecializedRoleId,
} from "./role-cockpit-types";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export {
  auditLetteringAndBg3dHandoff,
  buildAssistantStyleAssistPlan,
  computeCircularAngleDriftDeg,
  computeOklchDeltaE,
  type AssistantCorrectionCommand,
  type AssistantPanelStyleAudit,
  type AssistantPanelStyleSubmission,
  type AssistantStyleAssistInput,
  type AssistantStyleAssistResult,
  type Bg3dCutConsistencyAudit,
  type Bg3dCutShotInput,
  type Bg3dSceneConsistencyAnchor,
  type LetteringAndBg3dHandoffInput,
  type LetteringAndBg3dHandoffResult,
  type LetteringBalloonAudit,
  type LetteringExpansionCheckInput,
  type LocalizedSafeBoxProjection,
  type MainArtistStyleAnchor,
} from "./assistant-and-handoff-workflows";

export interface ScriptBalloonDraft {
  readonly balloonId: string;
  readonly speaker: string;
  readonly text: string;
  readonly locale: ScriptDialogueLocale;
  readonly boxWidthPx: number;
  readonly boxHeightPx: number;
  readonly fontSizePx: number;
  readonly lineHeightRatio: number;
  readonly paddingPx: number;
}

export interface ScriptCutDraft {
  readonly cutId: string;
  readonly sequenceIndex: number;
  readonly panelHeightPx: number;
  readonly gutterAfterPx: number;
  readonly beatMood: CutBeatMood;
  readonly balloons: readonly ScriptBalloonDraft[];
}

export interface ScriptToBalloonSyncInput {
  readonly episodeId: string;
  readonly actorId: string;
  readonly actorRole: StudioSpecializedRoleId | string;
  readonly resolveActorGrant?: ResolveActorGrantFn;
  readonly viewportWidthPx?: number;
  readonly scrollViewportHeightPx?: number;
  readonly cuts: readonly ScriptCutDraft[];
}

export interface BalloonFitAnalysis {
  readonly balloonId: string;
  readonly speaker: string;
  readonly locale: ScriptDialogueLocale;
  readonly charCount: number;
  readonly weightedGlyphUnits: number;
  readonly estimatedLines: number;
  readonly maxCapacityLines: number;
  readonly usableWidthPx: number;
  readonly usableHeightPx: number;
  readonly requiredHeightPx: number;
  readonly capacityFillRatio: number;
  readonly overflowPx: number;
  readonly severity: "safe" | "tight" | "overflow";
  readonly suggestedTrimChars: number;
  readonly recommendedBoxHeightPx: number;
  readonly warningKo: string | null;
}

export interface CutBalloonSyncSummary {
  readonly cutId: string;
  readonly sequenceIndex: number;
  readonly beatMood: CutBeatMood;
  readonly panelHeightPx: number;
  readonly gutterAfterPx: number;
  readonly totalWeightedChars: number;
  readonly overflowCount: number;
  readonly balloons: readonly BalloonFitAnalysis[];
}

export interface MobileScrollPacingReport {
  readonly urgencyScore: number;
  readonly lingerScore: number;
  readonly dialogueDensityScore: number;
  readonly overallPacingScore: number;
  readonly weightedCharsPerViewport: number;
  readonly rhythmProfileKo: "긴박한 액션 리듬" | "균형 잡힌 대화 호흡" | "여운 중심 연출" | "대사 과밀 주의";
}

export interface ScriptToBalloonSyncResult {
  readonly episodeId: string;
  readonly totalCuts: number;
  readonly totalBalloons: number;
  readonly overflowBalloonCount: number;
  readonly tightBalloonCount: number;
  readonly cuts: readonly CutBalloonSyncSummary[];
  readonly pacing: MobileScrollPacingReport;
  readonly warningsKo: readonly string[];
}

export interface ForeshadowNodeInput {
  readonly id: string;
  readonly title: string;
  readonly episodeNumber: number;
  readonly cutIndex: number;
  readonly kind: ForeshadowNodeKind;
  readonly targetPlantId?: string;
  readonly summary: string;
}

export interface ForeshadowCausalityInput {
  readonly seriesId: string;
  readonly currentEpisodeNumber: number;
  readonly staleEpisodeThreshold?: number;
  readonly nodes: readonly ForeshadowNodeInput[];
}

export interface ForeshadowEdge {
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly relation: "plant-to-clue" | "plant-to-payoff";
  readonly status: "valid" | "paradox" | "broken";
  readonly episodeSpan: number;
}

export interface ForeshadowConflict {
  readonly kind: "paradox" | "dangling" | "broken-reference";
  readonly nodeId: string;
  readonly targetPlantId: string | null;
  readonly severity: "error" | "warning";
  readonly messageKo: string;
}

export interface ForeshadowCausalityResult {
  readonly seriesId: string;
  readonly currentEpisodeNumber: number;
  readonly totalPlants: number;
  readonly resolvedPlants: number;
  readonly danglingPlantIds: readonly string[];
  readonly paradoxNodeIds: readonly string[];
  readonly brokenReferenceNodeIds: readonly string[];
  readonly resolutionRatePct: number;
  readonly integrityStatus: "clean" | "attention" | "contradiction";
  readonly nodes: readonly ForeshadowNodeInput[];
  readonly edges: readonly ForeshadowEdge[];
  readonly conflicts: readonly ForeshadowConflict[];
}

const LOCALE_GLYPH_MULTIPLIER: Readonly<Record<ScriptDialogueLocale, number>> = Object.freeze({
  ko: 1.0,
  ja: 1.03,
  en: 0.94,
});

function compareEpisodeTimeline(
  left: { readonly episodeNumber: number; readonly cutIndex: number },
  right: { readonly episodeNumber: number; readonly cutIndex: number },
): number {
  return left.episodeNumber !== right.episodeNumber
    ? left.episodeNumber - right.episodeNumber
    : left.cutIndex - right.cutIndex;
}

/** 글 작가 대사 수정 즉시 말풍선 픽셀 수용량·오버플로·모바일 스크롤 호흡 점수를 계산한다. */
export function simulateScriptToBalloonSync(
  input: ScriptToBalloonSyncInput,
): ScriptToBalloonSyncResult {
  const episodeId = assertSafeMachineId(input.episodeId, "episodeId");
  const grant = resolveAuthoritativeActorGrant({
    actorId: input.actorId,
    claimedRole: input.actorRole,
    resolveActorGrant: input.resolveActorGrant,
  });
  assertRoleCapabilityAuthorized({
    actorId: grant.actorId,
    roleId: grant.roleId,
    capability: "edit-script-dialogue",
  });
  assertFiniteInRange(input.viewportWidthPx ?? 800, "viewportWidthPx", 320, 2400);
  const scrollViewportHeightPx = assertFiniteInRange(
    input.scrollViewportHeightPx ?? 1440,
    "scrollViewportHeightPx",
    480,
    3600,
  );
  if (input.cuts.length === 0) {
    throw new RoleCockpitError("INVALID_INPUT", "시뮬레이션할 컷 목록이 비어 있습니다.");
  }

  const cutSummaries: CutBalloonSyncSummary[] = [];
  const warningsKo: string[] = [];
  let totalBalloons = 0;
  let overflowBalloonCount = 0;
  let tightBalloonCount = 0;
  let totalScrollHeightPx = 0;
  let totalGutterPx = 0;
  let totalWeightedChars = 0;
  let actionRevealCutCount = 0;
  let silenceOrLongGutterCount = 0;
  let shortPunchyCutCount = 0;

  for (const cut of input.cuts) {
    const cutId = assertSafeMachineId(cut.cutId, "cutId");
    const beatMood = assertAllowedLiteral(CUT_BEAT_MOODS, cut.beatMood, `${cutId}.beatMood`);
    const sequenceIndex = assertIntegerInRange(cut.sequenceIndex, `${cutId}.sequenceIndex`, 0, 5000);
    const panelHeightPx = assertFiniteInRange(cut.panelHeightPx, `${cutId}.panelHeightPx`, 120, 6000);
    const gutterAfterPx = assertFiniteInRange(cut.gutterAfterPx, `${cutId}.gutterAfterPx`, 0, 2000);

    totalScrollHeightPx += panelHeightPx + gutterAfterPx;
    totalGutterPx += gutterAfterPx;
    if (beatMood === "action" || beatMood === "reveal") actionRevealCutCount += 1;
    if (beatMood === "silence" || gutterAfterPx >= 260) silenceOrLongGutterCount += 1;

    const balloonResults: BalloonFitAnalysis[] = [];
    let cutWeightedChars = 0;
    let cutOverflows = 0;

    for (const balloon of cut.balloons) {
      const balloonId = assertSafeMachineId(balloon.balloonId, `${cutId}.balloonId`);
      const speaker = assertSafeIdentifier(balloon.speaker, `${balloonId}.speaker`);
      const localeMultiplier = assertOwnEnum(LOCALE_GLYPH_MULTIPLIER, balloon.locale, `${balloonId}.locale`);
      const boxWidthPx = assertFiniteInRange(balloon.boxWidthPx, `${balloonId}.boxWidthPx`, 48, 1800);
      const boxHeightPx = assertFiniteInRange(balloon.boxHeightPx, `${balloonId}.boxHeightPx`, 36, 2400);
      const fontSizePx = assertFiniteInRange(balloon.fontSizePx, `${balloonId}.fontSizePx`, 10, 96);
      const lineHeightRatio = assertFiniteInRange(balloon.lineHeightRatio, `${balloonId}.lineHeightRatio`, 1.0, 2.6);
      const paddingPx = assertFiniteInRange(balloon.paddingPx, `${balloonId}.paddingPx`, 0, 120);

      const usableWidthPx = boxWidthPx - paddingPx * 2;
      const usableHeightPx = boxHeightPx - paddingPx * 2;
      if (usableWidthPx < fontSizePx || usableHeightPx < fontSizePx) {
        throw new RoleCockpitError(
          "OUT_OF_RANGE",
          `말풍선(${balloonId})의 유효 영역이 글자 크기(${fontSizePx}px)보다 작습니다.`,
        );
      }

      const linePx = fontSizePx * lineHeightRatio;
      const measured = estimateWrappedLinesAndGlyphUnits(balloon.text, usableWidthPx, fontSizePx, localeMultiplier);
      const requiredHeightPx = roundTo(measured.lines * linePx, 1);
      const maxCapacityLines = Math.max(1, Math.floor(usableHeightPx / linePx));
      const capacityFillRatio = roundTo(requiredHeightPx / usableHeightPx, 3);
      const overflowPx = roundTo(Math.max(0, requiredHeightPx - usableHeightPx), 1);

      let severity: "safe" | "tight" | "overflow" = "safe";
      let warningKo: string | null = null;
      let suggestedTrimChars = 0;

      if (overflowPx > 0) {
        severity = "overflow";
        overflowBalloonCount += 1;
        cutOverflows += 1;
        suggestedTrimChars = Math.max(
          1,
          Math.ceil(measured.charCount * ((requiredHeightPx - usableHeightPx) / requiredHeightPx)),
        );
        warningKo = `${cutId} · ${speaker} 말풍선이 ${overflowPx}px 넘칩니다(약 ${suggestedTrimChars}자 축약 권장).`;
        warningsKo.push(warningKo);
      } else if (capacityFillRatio > 0.85) {
        severity = "tight";
        tightBalloonCount += 1;
        warningKo = `${cutId} · ${speaker} 말풍선 여백이 15% 미만입니다(${Math.round(capacityFillRatio * 100)}%).`;
      }

      cutWeightedChars += measured.weightedGlyphUnits;
      totalWeightedChars += measured.weightedGlyphUnits;
      totalBalloons += 1;

      balloonResults.push({
        balloonId,
        speaker,
        locale: balloon.locale,
        charCount: measured.charCount,
        weightedGlyphUnits: measured.weightedGlyphUnits,
        estimatedLines: measured.lines,
        maxCapacityLines,
        usableWidthPx: roundTo(usableWidthPx, 1),
        usableHeightPx: roundTo(usableHeightPx, 1),
        requiredHeightPx,
        capacityFillRatio,
        overflowPx,
        severity,
        suggestedTrimChars,
        recommendedBoxHeightPx: Math.ceil(requiredHeightPx + paddingPx * 2 + linePx * 0.25),
        warningKo,
      });
    }

    if (panelHeightPx <= 680 && cutWeightedChars <= 26) shortPunchyCutCount += 1;

    cutSummaries.push({
      cutId,
      sequenceIndex,
      beatMood,
      panelHeightPx,
      gutterAfterPx,
      totalWeightedChars: roundTo(cutWeightedChars, 2),
      overflowCount: cutOverflows,
      balloons: balloonResults,
    });
  }

  const viewportSpans = Math.max(0.4, totalScrollHeightPx / scrollViewportHeightPx);
  const weightedCharsPerViewport = roundTo(totalWeightedChars / viewportSpans, 2);
  const dialogueDensityScore = roundTo(Math.min(100, (weightedCharsPerViewport / 55) * 100), 1);
  const avgGutterPx = totalGutterPx / input.cuts.length;
  const urgencyScore = roundTo(
    Math.min(
      100,
      Math.max(
        0,
        (actionRevealCutCount / input.cuts.length) * 48 +
          (shortPunchyCutCount / input.cuts.length) * 32 +
          Math.max(0, 1 - avgGutterPx / 420) * 20,
      ),
    ),
    1,
  );
  const lingerScore = roundTo(
    Math.min(
      100,
      Math.max(
        0,
        (silenceOrLongGutterCount / input.cuts.length) * 45 +
          Math.min(1, avgGutterPx / 320) * 35 +
          Math.max(0, 1 - dialogueDensityScore / 100) * 20,
      ),
    ),
    1,
  );
  const densityPenalty = weightedCharsPerViewport > 42 ? Math.min(35, (weightedCharsPerViewport - 42) * 1.4) : 0;
  const overflowPenalty = Math.min(40, overflowBalloonCount * 14);
  const overallPacingScore = roundTo(
    Math.min(100, Math.max(0, 100 - Math.abs(urgencyScore - lingerScore) * 0.25 - densityPenalty - overflowPenalty)),
    1,
  );

  let rhythmProfileKo: MobileScrollPacingReport["rhythmProfileKo"] = "균형 잡힌 대화 호흡";
  if (weightedCharsPerViewport > 48 || overflowBalloonCount > 0) rhythmProfileKo = "대사 과밀 주의";
  else if (urgencyScore >= lingerScore + 18) rhythmProfileKo = "긴박한 액션 리듬";
  else if (lingerScore >= urgencyScore + 18) rhythmProfileKo = "여운 중심 연출";

  if (weightedCharsPerViewport > 48) {
    warningsKo.push(
      `모바일 1화면당 대사 밀도(${weightedCharsPerViewport}자 환산)가 높습니다. 컷 간격이나 대사 분절을 조정하세요.`,
    );
  }

  return {
    episodeId,
    totalCuts: cutSummaries.length,
    totalBalloons,
    overflowBalloonCount,
    tightBalloonCount,
    cuts: cutSummaries,
    pacing: {
      urgencyScore,
      lingerScore,
      dialogueDensityScore,
      overallPacingScore,
      weightedCharsPerViewport,
      rhythmProfileKo,
    },
    warningsKo,
  };
}

/** 에피소드 간 복선(plant) → 단서/회수(payoff) 인과 그래프를 구축하고 미회수·시간 역전을 탐지한다. */
export function analyzeForeshadowCausalityGraph(
  input: ForeshadowCausalityInput,
): ForeshadowCausalityResult {
  const seriesId = assertSafeMachineId(input.seriesId, "seriesId");
  const currentEpisodeNumber = assertIntegerInRange(input.currentEpisodeNumber, "currentEpisodeNumber", 1, 10000);
  const staleThreshold = assertIntegerInRange(input.staleEpisodeThreshold ?? 12, "staleEpisodeThreshold", 1, 500);

  const normalizedNodes: ForeshadowNodeInput[] = [];
  const nodeMap = new Map<string, ForeshadowNodeInput>();

  for (const node of input.nodes) {
    const id = assertSafeMachineId(node.id, "foreshadow.id");
    if (nodeMap.has(id)) {
      throw new RoleCockpitError("INVALID_INPUT", `중복된 복선 노드 식별자(${id})가 존재합니다.`);
    }
    const kind = assertAllowedLiteral(FORESHADOW_NODE_KINDS, node.kind, `${id}.kind`);
    const cleaned: ForeshadowNodeInput = {
      id,
      title: assertSafeIdentifier(node.title, `${id}.title`),
      episodeNumber: assertIntegerInRange(node.episodeNumber, `${id}.episodeNumber`, 1, 10000),
      cutIndex: assertIntegerInRange(node.cutIndex, `${id}.cutIndex`, 0, 5000),
      kind,
      targetPlantId:
        node.targetPlantId !== undefined
          ? assertSafeMachineId(node.targetPlantId, `${id}.targetPlantId`)
          : undefined,
      summary: node.summary.trim(),
    };
    nodeMap.set(id, cleaned);
    normalizedNodes.push(cleaned);
  }

  const edges: ForeshadowEdge[] = [];
  const conflicts: ForeshadowConflict[] = [];
  const validPayoffsByPlant = new Map<string, number>();
  const paradoxNodeIds: string[] = [];
  const brokenReferenceNodeIds: string[] = [];

  for (const node of normalizedNodes) {
    if (node.kind === "plant") {
      validPayoffsByPlant.set(node.id, 0);
      continue;
    }
    const relation = node.kind === "clue" ? "plant-to-clue" : "plant-to-payoff";
    if (!node.targetPlantId) {
      brokenReferenceNodeIds.push(node.id);
      conflicts.push({
        kind: "broken-reference",
        nodeId: node.id,
        targetPlantId: null,
        severity: "error",
        messageKo: `${node.episodeNumber}화 '${node.title}' 노드에 연결된 원본 복선 ID가 누락되었습니다.`,
      });
      continue;
    }
    if (node.targetPlantId === node.id) {
      paradoxNodeIds.push(node.id);
      edges.push({ fromNodeId: node.id, toNodeId: node.id, relation, status: "paradox", episodeSpan: 0 });
      conflicts.push({
        kind: "paradox",
        nodeId: node.id,
        targetPlantId: node.targetPlantId,
        severity: "error",
        messageKo: `'${node.title}' 노드가 자기 자신을 복선으로 순환 참조하고 있습니다.`,
      });
      continue;
    }
    const target = nodeMap.get(node.targetPlantId);
    if (!target || target.kind !== "plant") {
      brokenReferenceNodeIds.push(node.id);
      edges.push({ fromNodeId: node.targetPlantId, toNodeId: node.id, relation, status: "broken", episodeSpan: 0 });
      conflicts.push({
        kind: "broken-reference",
        nodeId: node.id,
        targetPlantId: node.targetPlantId,
        severity: "error",
        messageKo: resolveJosa(`${node.episodeNumber}화 '${node.title}'이(가) 존재하지 않는 복선(${node.targetPlantId})을 참조합니다.`),
      });
      continue;
    }

    const episodeSpan = node.episodeNumber - target.episodeNumber;
    if (compareEpisodeTimeline(node, target) <= 0) {
      paradoxNodeIds.push(node.id);
      edges.push({ fromNodeId: target.id, toNodeId: node.id, relation, status: "paradox", episodeSpan });
      conflicts.push({
        kind: "paradox",
        nodeId: node.id,
        targetPlantId: target.id,
        severity: "error",
        messageKo: resolveJosa(`시간 역전 모순: '${node.title}'(${node.episodeNumber}화 ${node.cutIndex}컷)이(가) 원본 복선 '${target.title}'(${target.episodeNumber}화 ${target.cutIndex}컷)보다 앞서 등장했습니다.`),
      });
      continue;
    }

    edges.push({ fromNodeId: target.id, toNodeId: node.id, relation, status: "valid", episodeSpan });
    if (node.kind === "payoff") {
      validPayoffsByPlant.set(target.id, (validPayoffsByPlant.get(target.id) ?? 0) + 1);
    }
  }

  const danglingPlantIds: string[] = [];
  let resolvedPlants = 0;
  for (const [plantId, payoffCount] of validPayoffsByPlant.entries()) {
    const plant = nodeMap.get(plantId);
    if (!plant) continue;
    if (payoffCount > 0) {
      resolvedPlants += 1;
    } else {
      danglingPlantIds.push(plantId);
      const episodesOpen = Math.max(0, currentEpisodeNumber - plant.episodeNumber);
      conflicts.push({
        kind: "dangling",
        nodeId: plantId,
        targetPlantId: null,
        severity: "warning",
        messageKo:
          episodesOpen >= staleThreshold
            ? `장기 미회수 복선(${episodesOpen}화 경과): ${plant.episodeNumber}화 '${plant.title}' 회수 계획을 점검하세요.`
            : `미회수 복선: ${plant.episodeNumber}화 '${plant.title}'(${episodesOpen}화 경과).`,
      });
    }
  }

  const totalPlants = validPayoffsByPlant.size;
  const resolutionRatePct = totalPlants === 0 ? 100 : roundTo((resolvedPlants / totalPlants) * 100, 1);
  const integrityStatus =
    paradoxNodeIds.length > 0 || brokenReferenceNodeIds.length > 0
      ? "contradiction"
      : danglingPlantIds.length > 0
        ? "attention"
        : "clean";

  return {
    seriesId,
    currentEpisodeNumber,
    totalPlants,
    resolvedPlants,
    danglingPlantIds,
    paradoxNodeIds,
    brokenReferenceNodeIds,
    resolutionRatePct,
    integrityStatus,
    nodes: [...normalizedNodes].sort(compareEpisodeTimeline),
    edges,
    conflicts,
  };
}
