import type { ScenarioNodeGraphDocument } from "@toonstudio/contracts/scenario-node-pipeline";

import { buildMotionToFreshIdeasHandoff } from "../editorial-remix/channel-drafts/motion-bridge";
import type { CoreLensId } from "../editorial-remix/contracts";
import { sanitizeScenarioSafeIdToken } from "../editorial-remix/storyboard/pending-scenario-queue";
import {
  publishMotionHandoffToFreshIdeas,
  type MotionToFreshIdeasHandoffPacket,
} from "../editorial-remix/pacing/spark-pace-motion-bridge";

import { convertScenarioGraphToMotionEpisode } from "./scenario-node-to-motion-bridge";
import {
  computeScenarioRuntimeYieldSummary,
  inspectScenarioContinuityDiagnostics,
  type ScenarioContinuityReport,
  type ScenarioRuntimeYieldEvent,
  type ScenarioRuntimeYieldSummary,
} from "./scenario-runtime-yield-telemetry";

export interface RuntimeTelemetryRetouchBreakdown {
  readonly structuralLineartReworkCount: number;
  readonly coloringPolishCount: number;
  readonly structuralReworkRatioPercent: number;
}

export interface RuntimeTelemetryFeedbackAnalysis {
  readonly recommendedLensId: CoreLensId;
  readonly summary: ScenarioRuntimeYieldSummary;
  readonly continuity: ScenarioContinuityReport;
  readonly retouchBreakdown: RuntimeTelemetryRetouchBreakdown;
  readonly prescriptionHeadlineKo: string;
  readonly measurementLinesKo: readonly string[];
  readonly warningSceneNumbers: readonly number[];
}

export function splitLayeredRoundtripIntent(
  events: readonly ScenarioRuntimeYieldEvent[],
  comfyAdoptions: number,
): RuntimeTelemetryRetouchBreakdown {
  const roundtrips = events.filter((item) => item.kind === "layered-roundtrip");
  const coloringPolishCount = roundtrips.filter(
    (item) => item.roundtripTargetStage === "coloring",
  ).length;
  const structuralLineartReworkCount =
    roundtrips.length - coloringPolishCount;
  const denom = Math.max(comfyAdoptions, structuralLineartReworkCount);
  const structuralReworkRatioPercent =
    denom > 0 ? Math.round((structuralLineartReworkCount / denom) * 100) : 0;
  return {
    structuralLineartReworkCount,
    coloringPolishCount,
    structuralReworkRatioPercent,
  };
}

export function analyzeRuntimeTelemetryForFreshIdeas(input: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly events: readonly ScenarioRuntimeYieldEvent[];
}): RuntimeTelemetryFeedbackAnalysis {
  const summary = computeScenarioRuntimeYieldSummary(input.events);
  const continuity = inspectScenarioContinuityDiagnostics(input.graph);
  const retouchBreakdown = splitLayeredRoundtripIntent(
    input.events,
    summary.comfyAdoptions,
  );

  const warnDiags = continuity.diagnostics.filter(
    (item) => item.severity === "warn",
  );
  const warningSceneNumbers = [
    ...new Set(warnDiags.flatMap((diag) => diag.sceneNumbers)),
  ].sort((a, b) => a - b);

  const hasKelvinOrCameraJump = warnDiags.some(
    (diag) =>
      diag.id.startsWith("kelvin-jump-") || diag.id.startsWith("camera-jump-"),
  );
  const hasCameraMonotony = warnDiags.some((diag) =>
    diag.id.startsWith("camera-monotony-"),
  );
  const lowYieldTemplate = summary.templateRows.find(
    (row) => row.runs > 0 && row.onePassRatePercent < 70,
  );

  let recommendedLensId: CoreLensId = "practical-playbook";
  let prescriptionHeadlineKo =
    "수율·연속성 안정 상태: 4컷 클리프행어 강화 및 다음 회차 변주 시드를 도출해요.";

  if (
    hasKelvinOrCameraJump ||
    retouchBreakdown.structuralReworkRatioPercent >= 50
  ) {
    recommendedLensId = "practical-playbook";
    prescriptionHeadlineKo =
      warningSceneNumbers.length > 0
        ? `씬 #${warningSceneNumbers.join(", #")} 색온도·구도 전환 보정용 브리지 컷 플레이북 시드를 제안해요.`
        : "선화 구도 재작업 비중 완화를 위한 말풍선 안전영역·중간 샷 보정 시드를 제안해요.";
  } else if (hasCameraMonotony) {
    recommendedLensId = "what-they-missed";
    prescriptionHeadlineKo = `씬 #${warningSceneNumbers.join(", #")} 연속 동일 구도 탈피용 시점 반전 콘티 시드를 제안해요.`;
  } else if (lowYieldTemplate) {
    recommendedLensId = "data-evidence-angle";
    prescriptionHeadlineKo = `${lowYieldTemplate.labelKo}(1-Pass ${lowYieldTemplate.onePassRatePercent}%) 구도 고정 대비 비교 검증 시드를 제안해요.`;
  }

  const measurementLinesKo: string[] = [
    summary.comfyRuns > 0
      ? `ComfyUI 1-Pass 채택률: ${summary.comfyOnePassRatePercent}% (${summary.comfyAdoptions}/${summary.comfyRuns}건 · 평균 ${summary.averageComfyDurationMs}ms)`
      : "[시나리오 런타임 활성 프로젝트·누적 실행·ComfyUI 1-Pass 채택률·%]",
    summary.layeredRoundtripCount > 0
      ? `2D 역전송 분리 집계: 선화 구도 재작업 ${retouchBreakdown.structuralLineartReworkCount}회(${retouchBreakdown.structuralReworkRatioPercent}%) · 채색 마감 보정 ${retouchBreakdown.coloringPolishCount}회`
      : "[2D 레이어 역전송 이력·최근 회차·선화 구도 재작업 대 채색 보정 비율·%]",
    `씬 색온도·구도 연속성: ${continuity.continuityScore}점 (${continuity.kelvinTimeline.map((p) => `#${p.sceneNumber} ${p.kelvin}K`).join(" → ")})`,
  ];

  return {
    recommendedLensId,
    summary,
    continuity,
    retouchBreakdown,
    prescriptionHeadlineKo,
    measurementLinesKo,
    warningSceneNumbers,
  };
}

export function stageRuntimeTelemetryFeedbackToFreshIdeas(input: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly events: readonly ScenarioRuntimeYieldEvent[];
  readonly nowIso?: string;
}): {
  readonly packet: MotionToFreshIdeasHandoffPacket;
  readonly analysis: RuntimeTelemetryFeedbackAnalysis;
} {
  const analysis = analyzeRuntimeTelemetryForFreshIdeas(input);
  const episode = convertScenarioGraphToMotionEpisode(input.graph);
  const base = buildMotionToFreshIdeasHandoff(
    episode,
    input.nowIso ?? new Date().toISOString(),
  );
  const warnText = analysis.continuity.diagnostics
    .map((diag) => `- ${diag.titleKo}: ${diag.detailKo}`)
    .join("\n");

  const lensIndexMap: Readonly<Record<CoreLensId, number>> = {
    "contrarian-take": 0,
    "personal-story-hook": 1,
    "data-evidence-angle": 2,
    "practical-playbook": 3,
    "what-they-missed": 4,
  };

  const packet: MotionToFreshIdeasHandoffPacket = Object.freeze({
    ...base,
    handoffId: `yield-feedback-${sanitizeScenarioSafeIdToken(input.graph.projectId, "proj")}-${analysis.summary.totalEvents}`,
    recommendedCoreLensId: analysis.recommendedLensId,
    recommendedLensIndex: lensIndexMap[analysis.recommendedLensId],
    readinessScore: Math.min(
      base.readinessScore,
      analysis.continuity.continuityScore,
    ),
    prescriptionKo: analysis.prescriptionHeadlineKo,
    prescriptionEn:
      "Runtime yield & Kelvin continuity diagnostics ready for corrective 5-Lens storyboard remix.",
    sourceTitleKo: `[수율·연속성 교정] ${input.graph.title}`,
    sourceContentKo: [
      `[추론 수율 및 씬 색온도 연속성 진단 리포트]`,
      ...analysis.measurementLinesKo,
      `[진단 세부 항목]`,
      warnText,
      base.sourceContentKo,
    ].join("\n"),
  });

  publishMotionHandoffToFreshIdeas(packet);
  return { packet, analysis };
}
