/**
 * DAG 에피소드 공간·소품 손상 기억 솔버 & 모바일 9:16 스크롤 호흡 결정론 분석기.
 */

import type { Vec3 } from "./parametric-strand-hair-and-sculpt";

export type PropConditionStatus = "intact" | "damaged" | "destroyed" | "moved" | "removed";

export interface EpisodePropDelta {
  readonly propId: string;
  readonly status: PropConditionStatus;
  readonly position?: Vec3;
  readonly noteKo?: string;
}

export interface EpisodeCutPropOverride {
  readonly propId: string;
  readonly status: PropConditionStatus;
  readonly position?: Vec3;
  readonly forceOverride: boolean;
}

export interface EpisodeDagNode {
  readonly episodeId: string;
  readonly parentEpisodeId: string | null;
  readonly stageId: string;
  readonly propDeltas: readonly EpisodePropDelta[];
  readonly cutOverrides?: Readonly<Record<string, readonly EpisodeCutPropOverride[]>>;
}

export interface ResolvedPropMemory {
  readonly propId: string;
  readonly status: PropConditionStatus;
  readonly position?: Vec3;
  readonly noteKo?: string;
  readonly lastUpdatedEpisodeId: string;
  readonly overriddenByCut: boolean;
}

export interface EpisodeDagResolutionResult {
  readonly ok: boolean;
  readonly errorCode?: "DUPLICATE_EPISODE" | "TARGET_NOT_FOUND" | "MISSING_PARENT" | "CYCLE_DETECTED";
  readonly lineage: readonly string[];
  readonly props: Readonly<Record<string, ResolvedPropMemory>>;
}

/**
 * 분기·외전·비순차 화수를 DAG 부모 간선으로 해석해 특정 화·컷의 소품 손상/위치 상태를 계산한다.
 */
export function resolveEpisodeStageStateFromDag(
  nodes: readonly EpisodeDagNode[],
  targetEpisodeId: string,
  options?: { readonly cutId?: string },
): EpisodeDagResolutionResult {
  const byId = new Map<string, EpisodeDagNode>();
  for (const node of nodes) {
    if (byId.has(node.episodeId)) {
      return { ok: false, errorCode: "DUPLICATE_EPISODE", lineage: [], props: {} };
    }
    byId.set(node.episodeId, node);
  }
  if (!byId.has(targetEpisodeId)) {
    return { ok: false, errorCode: "TARGET_NOT_FOUND", lineage: [], props: {} };
  }

  const lineageReversed: EpisodeDagNode[] = [];
  const visited = new Set<string>();
  let cursorId: string | null = targetEpisodeId;
  while (cursorId !== null) {
    if (visited.has(cursorId)) {
      return { ok: false, errorCode: "CYCLE_DETECTED", lineage: [], props: {} };
    }
    const current = byId.get(cursorId);
    if (!current) {
      return { ok: false, errorCode: "MISSING_PARENT", lineage: [], props: {} };
    }
    visited.add(cursorId);
    lineageReversed.push(current);
    cursorId = current.parentEpisodeId;
  }

  const orderedNodes = lineageReversed.reverse();
  const props: Record<string, ResolvedPropMemory> = {};

  for (const node of orderedNodes) {
    for (const delta of node.propDeltas) {
      const prev = props[delta.propId];
      props[delta.propId] = {
        propId: delta.propId,
        status: delta.status,
        position: delta.position ?? prev?.position,
        noteKo: delta.noteKo ?? prev?.noteKo,
        lastUpdatedEpisodeId: node.episodeId,
        overriddenByCut: false,
      };
    }
  }

  const targetNode = orderedNodes[orderedNodes.length - 1]!;
  if (options?.cutId && targetNode.cutOverrides?.[options.cutId]) {
    for (const ov of targetNode.cutOverrides[options.cutId]!) {
      if (!ov.forceOverride) continue;
      const prev = props[ov.propId];
      props[ov.propId] = {
        propId: ov.propId,
        status: ov.status,
        position: ov.position ?? prev?.position,
        noteKo: prev?.noteKo,
        lastUpdatedEpisodeId: targetNode.episodeId,
        overriddenByCut: true,
      };
    }
  }

  return {
    ok: true,
    lineage: orderedNodes.map((n) => n.episodeId),
    props,
  };
}

export interface ScrollPacingPanelInput {
  readonly panelId: string;
  readonly heightPx: number;
  readonly gapBelowPx: number;
  readonly balloonCount: number;
  readonly characterCount: number;
  readonly intensity01: number;
  readonly isClimaxBeat?: boolean;
}

export interface MobileScrollPacingReport {
  readonly mode: "heuristic_deterministic";
  readonly viewport: {
    readonly widthPx: number;
    readonly heightPx: number;
    readonly aspectRatio: "9:16";
  };
  readonly panelCount: number;
  readonly totalScrollHeightPx: number;
  readonly screenHeightsCount: number;
  readonly whitespaceRatio01: number;
  readonly averageGapPx: number;
  readonly balloonDensityPerScreen: number;
  readonly climaxBeatPosition01: number | null;
  readonly climaxTimingGrade: "early_hook" | "balanced_arc" | "late_payoff" | "missing";
  readonly rhythmScore0to100: number;
  readonly diagnostics: readonly string[];
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * 9:16 모바일 세로 스크롤 기준으로 컷 간격·여백 비율·말풍선 밀도·클라이맥스 배치를
 * 결정론적 휴리스틱으로 진단한다(시선 추적 측정이 아님을 mode 필드에 명시한다).
 */
export function analyzeMobileScrollPacing(
  panels: readonly ScrollPacingPanelInput[],
  viewportWidthPx = 390,
): MobileScrollPacingReport {
  const widthPx = Math.max(280, Math.min(600, Math.round(viewportWidthPx)));
  const heightPx = Math.round((widthPx * 16) / 9);

  if (panels.length === 0) {
    return {
      mode: "heuristic_deterministic",
      viewport: { widthPx, heightPx, aspectRatio: "9:16" },
      panelCount: 0,
      totalScrollHeightPx: 0,
      screenHeightsCount: 0,
      whitespaceRatio01: 0,
      averageGapPx: 0,
      balloonDensityPerScreen: 0,
      climaxBeatPosition01: null,
      climaxTimingGrade: "missing",
      rhythmScore0to100: 0,
      diagnostics: ["분석할 컷이 없어 스크롤 리듬을 계산하지 못했습니다."],
    };
  }

  let totalPanelHeight = 0;
  let totalGapPx = 0;
  let totalBalloons = 0;
  let climaxCenterY: number | null = null;
  let bestIntensity = -1;
  let cursorY = 0;

  for (const panel of panels) {
    const h = Math.max(1, Number.isFinite(panel.heightPx) ? panel.heightPx : 1);
    const g = Math.max(0, Number.isFinite(panel.gapBelowPx) ? panel.gapBelowPx : 0);
    const b = Math.max(0, Number.isFinite(panel.balloonCount) ? panel.balloonCount : 0);
    const intensity = Math.min(1, Math.max(0, Number.isFinite(panel.intensity01) ? panel.intensity01 : 0));

    const centerY = cursorY + h * 0.5;
    if (panel.isClimaxBeat) {
      climaxCenterY = centerY;
      bestIntensity = 2;
    } else if (bestIntensity < 2 && intensity > bestIntensity) {
      bestIntensity = intensity;
      climaxCenterY = centerY;
    }

    totalPanelHeight += h;
    totalGapPx += g;
    totalBalloons += b;
    cursorY += h + g;
  }

  const totalScrollHeightPx = Math.round(totalPanelHeight + totalGapPx);
  const screenHeightsCount = round3(totalScrollHeightPx / heightPx);
  const whitespaceRatio01 = round3(totalGapPx / Math.max(1, totalScrollHeightPx));
  const averageGapPx = Math.round(totalGapPx / panels.length);
  const balloonDensityPerScreen = round3(totalBalloons / Math.max(1, screenHeightsCount));
  const climaxBeatPosition01 =
    climaxCenterY === null ? null : round3(climaxCenterY / Math.max(1, totalScrollHeightPx));

  let climaxTimingGrade: MobileScrollPacingReport["climaxTimingGrade"] = "missing";
  if (climaxBeatPosition01 !== null) {
    if (climaxBeatPosition01 < 0.35) climaxTimingGrade = "early_hook";
    else if (climaxBeatPosition01 <= 0.78) climaxTimingGrade = "balanced_arc";
    else climaxTimingGrade = "late_payoff";
  }

  let score = 100;
  const diagnostics: string[] = [];

  if (whitespaceRatio01 < 0.14) {
    score -= 22;
    diagnostics.push("컷 사이 여백 비율이 낮아 모바일 화면이 빽빽합니다. 장면 전환 전에 120px 이상 숨 고르기 여백을 넣어 보세요.");
  } else if (whitespaceRatio01 > 0.55) {
    score -= 18;
    diagnostics.push("여백 비중이 절반을 넘어 스크롤 피로가 커질 수 있습니다. 일반 대화 컷 간격을 줄여 보세요.");
  }
  if (balloonDensityPerScreen > 6.5) {
    score -= 25;
    diagnostics.push("화면당 말풍선 밀도가 높습니다. 대사를 다음 컷으로 나누면 모바일 가독성이 좋아집니다.");
  }
  if (climaxTimingGrade === "early_hook") {
    score -= 8;
    diagnostics.push("강조 컷이 초반 35% 안에 몰려 있습니다. 후반부 여운 컷이나 전환점을 하나 더 배치해 보세요.");
  } else if (climaxTimingGrade === "missing") {
    score -= 15;
    diagnostics.push("강조 컷이 표시되지 않았습니다.");
  }
  if (diagnostics.length === 0) {
    diagnostics.push("9:16 모바일 스크롤 기준 여백·말풍선 밀도·클라이맥스 배치가 균형 범위 안에 있습니다.");
  }

  return {
    mode: "heuristic_deterministic",
    viewport: { widthPx, heightPx, aspectRatio: "9:16" },
    panelCount: panels.length,
    totalScrollHeightPx,
    screenHeightsCount,
    whitespaceRatio01,
    averageGapPx,
    balloonDensityPerScreen,
    climaxBeatPosition01,
    climaxTimingGrade,
    rhythmScore0to100: Math.max(0, Math.min(100, Math.round(score))),
    diagnostics,
  };
}
