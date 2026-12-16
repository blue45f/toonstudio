/**
 * 5단계 웹툰 제작 공정 파이프라인 오케스트레이터 (`1 기획·콘티 → 2 3D·소재·리서치 → 3 작화·채색·식자 → 4 검수·연재 협업 → 5 출고·독자 발견`).
 *
 * - 각 공정의 준비 상태(미시작 / 작업 중 / 핸드오프 가능 / 완료)와 누락 항목을
 *   할당 없는 O(5) 고정 스캔으로 판정하고 다음 공정 원클릭 핸드오프를 계산한다.
 * - FeatureGraph(`studio-feature-graph.ts`)와 CommandBus(`studio-command-event-bus.ts`)를
 *   직접 연결해 온보딩·코파일럿·명령 팔레트 어디서나 동일한 전환을 실행한다.
 */

import {
  studioCommandEventBus,
  type StudioCommandEventBus,
  type StudioCommandSource,
  type StudioPipelineHandoffStageId,
} from "./studio-command-event-bus";
import {
  composeIntentContextPrompt,
  featureNodeById,
  type StudioFeatureNode,
} from "./studio-feature-graph";
import type { StudioLoopMetricsSnapshot } from "./studio-loop-engine";

export type PipelineStageReadiness =
  | "not-started"
  | "in-progress"
  | "handoff-ready"
  | "done";

export const PIPELINE_READINESS_LABELS_KO: Readonly<Record<PipelineStageReadiness, string>> = Object.freeze({
  "not-started": "미시작",
  "in-progress": "작업 중",
  "handoff-ready": "핸드오프 가능",
  done: "완료",
});

export interface StudioFiveStageDefinition {
  readonly id: StudioPipelineHandoffStageId;
  readonly stepNumber: 1 | 2 | 3 | 4 | 5;
  readonly shortLabelKo: string;
  readonly labelKo: string;
  readonly route: string;
  readonly featureNodeId: string;
}

export const STUDIO_FIVE_STAGE_DEFINITIONS: readonly StudioFiveStageDefinition[] = Object.freeze([
  {
    id: "conti",
    stepNumber: 1,
    shortLabelKo: "1 기획·콘티",
    labelKo: "기획 · 콘티",
    route: "/story-lab",
    featureNodeId: "story-script-lab",
  },
  {
    id: "spatial-3d",
    stepNumber: 2,
    shortLabelKo: "2 3D·소재·리서치",
    labelKo: "3D · 소재 · 리서치",
    route: "/studio/bg3d",
    featureNodeId: "stage-3d-background-character",
  },
  {
    id: "artwork",
    stepNumber: 3,
    shortLabelKo: "3 작화·채색·식자",
    labelKo: "작화 · 채색 · 식자",
    route: "/studio/canvas",
    featureNodeId: "draw-webtoon-panels",
  },
  {
    id: "review",
    stepNumber: 4,
    shortLabelKo: "4 검수·연재 협업",
    labelKo: "검수 · 연재 협업",
    route: "/production",
    featureNodeId: "virtual-studio-meeting",
  },
  {
    id: "publish",
    stepNumber: 5,
    shortLabelKo: "5 출고·독자 발견",
    labelKo: "출고 · 독자 발견",
    route: "/studio/publish",
    featureNodeId: "auto-deadline-preflight",
  },
]);

export type StudioPipelineHandoffActionId =
  | "send-cut-to-3d-stage"
  | "apply-3d-render-to-drawing-layer"
  | "move-to-review-stage"
  | "open-publish-preflight";

export interface StudioPipelineHandoffAction {
  readonly id: StudioPipelineHandoffActionId;
  readonly fromStage: StudioPipelineHandoffStageId;
  readonly toStage: StudioPipelineHandoffStageId;
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly route: string;
  readonly featureNodeId: string;
  readonly studioCommandId?: string;
}

export const STUDIO_PIPELINE_HANDOFF_ACTIONS: readonly StudioPipelineHandoffAction[] = Object.freeze([
  {
    id: "send-cut-to-3d-stage",
    fromStage: "conti",
    toStage: "spatial-3d",
    labelKo: "현재 컷을 3D 스테이지로 보내기",
    summaryKo: "콘티 컷 구도에 맞춰 3D 배경과 캐릭터 포즈를 한 화면에 배치해요.",
    route: "/studio/bg3d",
    featureNodeId: "stage-3d-background-character",
    studioCommandId: "insert.background-3d",
  },
  {
    id: "apply-3d-render-to-drawing-layer",
    fromStage: "spatial-3d",
    toStage: "artwork",
    labelKo: "3D 렌더 결과를 현재 작화 레이어에 얹기",
    summaryKo: "투시와 선화 추출 결과를 작화 밑그림 레이어로 넘겨 바로 펜선을 그려요.",
    route: "/studio/canvas",
    featureNodeId: "draw-webtoon-panels",
    studioCommandId: "tool.pen",
  },
  {
    id: "move-to-review-stage",
    fromStage: "artwork",
    toStage: "review",
    labelKo: "검수·연재 협업으로 넘기기",
    summaryKo: "식자까지 마친 원고를 검토 요청으로 넘기고 승인 버전을 남겨요.",
    route: "/production",
    featureNodeId: "virtual-studio-meeting",
  },
  {
    id: "open-publish-preflight",
    fromStage: "review",
    toStage: "publish",
    labelKo: "출고 준비 열기",
    summaryKo: "연재 규격 분할, 말풍선 잘림, Rights BOM 권리 검증을 한 번에 점검해요.",
    route: "/studio/publish",
    featureNodeId: "auto-deadline-preflight",
    studioCommandId: "file.export",
  },
]);

export interface StudioPipelineMissingCheck {
  readonly id: string;
  readonly stageId: StudioPipelineHandoffStageId;
  readonly labelKo: string;
}

export interface StudioPipelineWorkSnapshot {
  readonly currentPath?: string;
  readonly activeStageOverride?: StudioPipelineHandoffStageId;
  readonly cutCount?: number;
  readonly scriptBeatsCount?: number;
  readonly has3dComposition?: boolean;
  readonly has3dRenderLayerApplied?: boolean;
  readonly strokeCount?: number;
  readonly coloringLayerCount?: number;
  readonly balloonCount?: number;
  readonly reviewApproved?: boolean;
  readonly rightsBomVerified?: boolean;
  readonly preflightChecked?: boolean;
  readonly role?: string | null;
  readonly roleLabel?: string | null;
  readonly goalLabels?: readonly string[];
  readonly contextFragments?: readonly string[];
  readonly loopMetrics?: StudioLoopMetricsSnapshot | null;
}

export interface StudioPipelineStageState {
  readonly definition: StudioFiveStageDefinition;
  readonly readiness: PipelineStageReadiness;
  readonly readinessLabelKo: string;
  readonly missingChecks: readonly StudioPipelineMissingCheck[];
  readonly featureNode: StudioFeatureNode | null;
}

export interface StudioPipelineEvaluation {
  readonly activeStage: StudioPipelineHandoffStageId;
  readonly stages: readonly StudioPipelineStageState[];
  readonly missingChecks: readonly StudioPipelineMissingCheck[];
  readonly nextHandoff: StudioPipelineHandoffAction;
  readonly compiledPrompt: string;
  readonly singleLineSummaryKo: string;
  readonly progressPercent: number;
}

const HANDOFF_BY_ID = new Map<StudioPipelineHandoffActionId, StudioPipelineHandoffAction>(
  STUDIO_PIPELINE_HANDOFF_ACTIONS.map((item) => [item.id, item]),
);

function inferStageFromPath(pathname?: string): StudioPipelineHandoffStageId | null {
  if (!pathname) return null;
  const clean = pathname.split(/[?#]/u, 1)[0] ?? "";
  if (clean.startsWith("/story-lab")) return "conti";
  if (clean.startsWith("/studio/bg3d") || clean.startsWith("/studio/assets/characters")) return "spatial-3d";
  if (clean.startsWith("/studio/canvas") || clean.startsWith("/studio/work/")) return "artwork";
  if (clean.startsWith("/studio/comic")) return "artwork";
  if (clean.startsWith("/production")) return "review";
  if (clean.startsWith("/studio/publish") || clean.startsWith("/studio/toolchain") || clean.startsWith("/discover")) return "publish";
  return null;
}

function inferStageFromRole(role?: string | null): StudioPipelineHandoffStageId | null {
  switch (role) {
    case "story":
    case "adaptation":
    case "associate-writer":
    case "planner":
      return "conti";
    case "three-d":
    case "background":
      return "spatial-3d";
    case "line-art":
    case "coloring":
    case "assistant":
    case "associate-artist":
      return "artwork";
    case "lettering":
    case "storyboard":
      return "artwork";
    case "editor":
    case "reviewer":
    case "producer":
      return "review";
    default:
      return null;
  }
}

/**
 * 5단계 공정(기획·콘티 → 3D·소재·리서치 → 작화·채색·식자 → 검수·연재 협업 → 출고·독자 발견)의 현재 준비 상태,
 * 누락 항목, 다음 원클릭 핸드오프를 한 줄로 산출한다.
 */
export function evaluateProductionPipeline(
  snapshot: StudioPipelineWorkSnapshot = {},
): StudioPipelineEvaluation {
  const cutCount = Math.max(0, snapshot.cutCount ?? 0);
  const scriptBeatsCount = Math.max(0, snapshot.scriptBeatsCount ?? 0);
  const has3dComposition = Boolean(snapshot.has3dComposition);
  const has3dRenderLayerApplied = Boolean(snapshot.has3dRenderLayerApplied);
  const strokeCount = Math.max(0, snapshot.strokeCount ?? 0);
  const coloringLayerCount = Math.max(0, snapshot.coloringLayerCount ?? 0);
  const balloonCount = Math.max(0, snapshot.balloonCount ?? 0);
  const reviewApproved = Boolean(snapshot.reviewApproved);
  const rightsBomVerified = Boolean(snapshot.rightsBomVerified);
  const preflightChecked = Boolean(snapshot.preflightChecked);

  const stageMissing: Record<StudioPipelineHandoffStageId, StudioPipelineMissingCheck[]> = {
    conti: [],
    "spatial-3d": [],
    artwork: [],
    review: [],
    publish: [],
  };

  if (cutCount === 0 && scriptBeatsCount === 0) {
    stageMissing.conti.push({
      id: "missing-conti-cuts",
      stageId: "conti",
      labelKo: "컷 구도·대본 비트 미작성",
    });
  }
  if (!has3dComposition) {
    stageMissing["spatial-3d"].push({
      id: "missing-3d-composition",
      stageId: "spatial-3d",
      labelKo: "3D 구도 미적용",
    });
  } else if (!has3dRenderLayerApplied && strokeCount === 0) {
    stageMissing["spatial-3d"].push({
      id: "missing-3d-render-layer",
      stageId: "spatial-3d",
      labelKo: "3D 렌더 레이어 미적용",
    });
  }
  if (strokeCount === 0) {
    stageMissing.artwork.push({
      id: "missing-artwork-strokes",
      stageId: "artwork",
      labelKo: "작화 선화 미시작",
    });
  } else if (coloringLayerCount === 0) {
    stageMissing.artwork.push({
      id: "missing-artwork-coloring",
      stageId: "artwork",
      labelKo: "채색 레이어 보강 필요",
    });
  }
  if (balloonCount === 0) {
    stageMissing.artwork.push({
      id: "missing-lettering-balloons",
      stageId: "artwork",
      labelKo: "말풍선 0개",
    });
  }
  if (balloonCount > 0 && !reviewApproved) {
    stageMissing.review.push({
      id: "missing-review-approval",
      stageId: "review",
      labelKo: "검수 승인 전",
    });
  }
  if (!rightsBomVerified) {
    stageMissing.publish.push({
      id: "missing-rights-bom",
      stageId: "publish",
      labelKo: "Rights BOM 미검증",
    });
  }
  if (!preflightChecked) {
    stageMissing.publish.push({
      id: "missing-publish-preflight",
      stageId: "publish",
      labelKo: "규격 분할 프리플라이트 미실행",
    });
  }

  const stageReadiness: Record<StudioPipelineHandoffStageId, PipelineStageReadiness> = {
    conti:
      cutCount > 0 && (has3dComposition || strokeCount > 0)
        ? "done"
        : cutCount > 0
          ? "handoff-ready"
          : scriptBeatsCount > 0
            ? "in-progress"
            : "not-started",
    "spatial-3d":
      has3dComposition && (has3dRenderLayerApplied || strokeCount > 0)
        ? "done"
        : has3dComposition
          ? "handoff-ready"
          : "not-started",
    artwork:
      strokeCount > 0 && balloonCount > 0
        ? "done"
        : strokeCount > 0 && coloringLayerCount > 0
          ? "handoff-ready"
          : strokeCount > 0 || has3dRenderLayerApplied
            ? "in-progress"
            : "not-started",
    review:
      reviewApproved
        ? "done"
        : balloonCount > 0
          ? "handoff-ready"
          : strokeCount > 0
            ? "in-progress"
            : "not-started",
    publish:
      rightsBomVerified && preflightChecked
        ? "done"
        : rightsBomVerified || preflightChecked
          ? "in-progress"
          : "not-started",
  };

  const stages: StudioPipelineStageState[] = STUDIO_FIVE_STAGE_DEFINITIONS.map((definition) => {
    const readiness = stageReadiness[definition.id];
    return {
      definition,
      readiness,
      readinessLabelKo: PIPELINE_READINESS_LABELS_KO[readiness],
      missingChecks: stageMissing[definition.id],
      featureNode: featureNodeById(definition.featureNodeId),
    };
  });

  const inferredActive =
    snapshot.activeStageOverride
    ?? inferStageFromPath(snapshot.currentPath)
    ?? stages.find((stage) => stage.readiness === "handoff-ready" || stage.readiness === "in-progress")?.definition.id
    ?? inferStageFromRole(snapshot.role)
    ?? "conti";

  const nextHandoff = selectNextHandoffAction(inferredActive, stageReadiness);
  const allMissing = stages.flatMap((stage) => stage.missingChecks);
  const completedWeight = stages.reduce((sum, stage) => {
    if (stage.readiness === "done") return sum + 20;
    if (stage.readiness === "handoff-ready") return sum + 14;
    if (stage.readiness === "in-progress") return sum + 8;
    return sum;
  }, 0);

  const targetNode = featureNodeById(nextHandoff.featureNodeId);
  const compiledPrompt = composeIntentContextPrompt({
    basePrompt: targetNode?.aiPromptTemplate ?? nextHandoff.summaryKo,
    intentTitle: nextHandoff.labelKo,
    roleLabel: snapshot.roleLabel,
    goalLabels: snapshot.goalLabels,
    contextFragments: [
      ...allMissing.slice(0, 2).map((item) => `보완: ${item.labelKo}`),
      ...(snapshot.contextFragments ?? []),
    ],
  });

  const prioritizedMissing = stages.find((stage) => stage.definition.id === inferredActive)?.missingChecks[0]
    ?? allMissing[0]
    ?? null;
  const loopDegraded = Boolean(
    snapshot.loopMetrics
      && (snapshot.loopMetrics.longTaskCount > 0
        || snapshot.loopMetrics.dropRate > 0.1
        || snapshot.loopMetrics.p95FrameMs > 34),
  );
  const loopNote = loopDegraded ? " · 프레임 지연 완화 권장" : "";
  const singleLineSummaryKo = prioritizedMissing
    ? `${prioritizedMissing.labelKo} · 다음 공정 추천: ${nextHandoff.labelKo}${loopNote}`
    : `모든 공정 점검 준비 완료 · ${nextHandoff.labelKo}${loopNote}`;

  return {
    activeStage: inferredActive,
    stages,
    missingChecks: allMissing,
    nextHandoff,
    compiledPrompt,
    singleLineSummaryKo,
    progressPercent: Math.min(100, completedWeight),
  };
}

function selectNextHandoffAction(
  activeStage: StudioPipelineHandoffStageId,
  readiness: Readonly<Record<StudioPipelineHandoffStageId, PipelineStageReadiness>>,
): StudioPipelineHandoffAction {
  if (readiness[activeStage] === "handoff-ready") {
    const direct = STUDIO_PIPELINE_HANDOFF_ACTIONS.find((item) => item.fromStage === activeStage);
    if (direct) return direct;
  }
  if (readiness.review === "handoff-ready" || activeStage === "review" || activeStage === "publish") {
    return HANDOFF_BY_ID.get("open-publish-preflight")!;
  }
  if (readiness.artwork === "handoff-ready" || (readiness.artwork === "in-progress" && readiness.review === "not-started")) {
    return HANDOFF_BY_ID.get("move-to-review-stage")!;
  }
  if (readiness["spatial-3d"] === "handoff-ready" || activeStage === "spatial-3d") {
    return HANDOFF_BY_ID.get("apply-3d-render-to-drawing-layer")!;
  }
  if (readiness.conti === "done" && readiness["spatial-3d"] === "done") {
    return HANDOFF_BY_ID.get("move-to-review-stage")!;
  }
  return HANDOFF_BY_ID.get("send-cut-to-3d-stage")!;
}

/**
 * 특정 공정 단계를 클릭했을 때 해당 단계 진입/핸드오프 액션을 반환한다.
 */
export function resolveHandoffForStage(
  stageId: StudioPipelineHandoffStageId,
): StudioPipelineHandoffAction | null {
  return STUDIO_PIPELINE_HANDOFF_ACTIONS.find((item) => item.toStage === stageId) ?? null;
}

export interface DispatchPipelineHandoffOptions {
  readonly bus?: StudioCommandEventBus;
  readonly source?: StudioCommandSource;
  readonly compiledPrompt?: string;
  readonly onExecuteCommand?: (commandId: string, labelKo: string) => boolean;
  readonly onNavigate?: (route: string) => void;
}

/**
 * 5단계 공정 원클릭 핸드오프를 Command Bus와 라우터/스튜디오 실행기로 즉시 전달한다.
 */
export function dispatchPipelineHandoff(
  handoff: StudioPipelineHandoffAction,
  options: DispatchPipelineHandoffOptions = {},
): "live-command" | "route-navigate" {
  const bus = options.bus ?? studioCommandEventBus;
  const source = options.source ?? "copilot";
  const timestamp = Date.now();

  bus.emit("pipeline:handoff-requested", {
    handoffId: handoff.id,
    fromStage: handoff.fromStage,
    toStage: handoff.toStage,
    label: handoff.labelKo,
    route: handoff.route,
    featureNodeId: handoff.featureNodeId,
    studioCommandId: handoff.studioCommandId,
    source,
    timestamp,
  });

  if (handoff.studioCommandId && options.onExecuteCommand?.(handoff.studioCommandId, handoff.labelKo)) {
    bus.emit("intent:executed", {
      intentId: handoff.featureNodeId,
      route: handoff.route,
      label: handoff.labelKo,
      source,
      prompt: options.compiledPrompt,
      timestamp,
    });
    return "live-command";
  }

  bus.emit("intent:executed", {
    intentId: handoff.featureNodeId,
    route: handoff.route,
    label: handoff.labelKo,
    source,
    prompt: options.compiledPrompt,
    timestamp,
  });
  bus.emit("route:navigate-requested", {
    href: handoff.route,
    source,
    reason: handoff.summaryKo,
    timestamp,
  });
  options.onNavigate?.(handoff.route);
  return "route-navigate";
}
