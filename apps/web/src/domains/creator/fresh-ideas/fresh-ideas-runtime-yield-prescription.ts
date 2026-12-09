/**
 * 시나리오 런타임 수율·색온도(`kelvin-jump`)·구도 단조(`camera-monotony`) 계측 →
 * `@generate-fresh-ideas` 교정 렌즈 & 3·4컷 콘티 시드 자동 역처방 브리지.
 *
 * 핵심 무결성 규약(REQ-082 상관관계-인과 혼동 방지):
 *  - 채택된 콘티를 작화 보강 목적으로 2D 스테이지에 넘긴 이벤트(`kind === "layered-roundtrip"`, `!failed`)는
 *    '의도적 2D 작화 리터치'로 집계하며 생성 실패 병목으로 오분류하지 않는다.
 *  - 실제 생성 실패(`failed === true`) 또는 미채택 재시도(`kind === "comfy-conti" && !adopted`)만
 *    저수율 병목 핫스팟으로 분리해 구도·말풍선 안전영역 처방을 생성한다.
 */

import type {
  ComfyWorkflowTemplateId,
  ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";

import {
  computeScenarioRuntimeYieldSummary,
  inspectScenarioContinuityDiagnostics,
  loadScenarioRuntimeYieldEvents,
  type ScenarioContinuityDiagnostic,
  type ScenarioContinuityReport,
  type ScenarioRuntimeYieldEvent,
  type ScenarioRuntimeYieldSummary,
} from "../motion-webtoon/scenario-runtime-yield-telemetry";
import type {
  CoreLensId,
  ExtendedLensId,
  KoreanSpeechRegister,
} from "./fresh-ideas-contracts";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "./fresh-ideas-ingest-deconstruct";
import {
  generateFiveOrthogonalLenses,
  type BlindSpotAxisId,
  type FreshIdeasReviewFeedbackSignal,
} from "./fresh-ideas-lenses-engine";
import {
  convertEpisodeReviewCommentsToLensSeed,
  type ReviewCommentLensConversionResult,
} from "./fresh-ideas-review-comment-converter";
import {
  buildScenarioToFreshIdeasHandoff,
  stagePendingScenarioGraphFromStoryboard,
  type PendingScenarioGraphSeedPayload,
} from "./fresh-ideas-scenario-node-bridge";
import { sanitizeScenarioSafeIdToken } from "./fresh-ideas-scenario-node-queue";
import { captureScenarioDeviceGuard, ScenarioDeviceScopeChangedError, type ScenarioDeviceGuard } from "../motion-webtoon/scenario-device-store";
import {
  publishMotionHandoffToFreshIdeas,
  type MotionToFreshIdeasHandoffPacket,
} from "./fresh-ideas-spark-pace-bridge";
import {
  buildThreeCutStoryboardSeedPacket,
  type FreshIdeasThreeCutStoryboardPacket,
} from "./fresh-ideas-storyboard-seed-packet";

export interface SceneYieldFailureHotspot {
  readonly sceneNumber: number;
  readonly comfyRuns: number;
  readonly rejectedOrFailedRuns: number;
  readonly onePassRatePercent: number;
  readonly dominantTemplateId: ComfyWorkflowTemplateId | null;
  readonly usedSafeZoneMask: boolean;
  readonly diagnosisKo: string;
}

export interface IntentionalRetouchSeparationSummary {
  /** 작화 디테일 보강을 위해 의도적으로 2D 레이어 스테이지에 넘긴 횟수 (병목에서 제외). */
  readonly intentional2dRetouchCount: number;
  readonly intentional2dRetouchScenes: readonly number[];
  /** 실제 생성 오류 또는 미채택 재실행이 누적된 ComfyUI 실패·반려 횟수. */
  readonly actualFailureOrRejectionCount: number;
  readonly failureHotspots: readonly SceneYieldFailureHotspot[];
  readonly causalSeparationNoteKo: string;
}

export interface ScenarioYieldPrescriptionResult {
  readonly projectId: string;
  readonly yieldSummary: ScenarioRuntimeYieldSummary;
  readonly continuityReport: ScenarioContinuityReport;
  readonly retouchSeparation: IntentionalRetouchSeparationSummary;
  readonly synthesizedCommentsKo: readonly string[];
  readonly reviewFeedbackSignal: FreshIdeasReviewFeedbackSignal;
  readonly lensSeedConversion: ReviewCommentLensConversionResult;
  readonly correctiveStoryboardPacket: FreshIdeasThreeCutStoryboardPacket;
}

export interface AnalyzeScenarioYieldForFreshIdeasInput {
  readonly graph: ScenarioNodeGraphDocument;
  readonly events?: readonly ScenarioRuntimeYieldEvent[];
  readonly actorId?: string | null;
  readonly register?: KoreanSpeechRegister;
  readonly current?: ScenarioDeviceGuard;
}

const CORE_LENS_INDEX_BY_ID: Readonly<Record<CoreLensId, number>> = Object.freeze({
  "contrarian-take": 0,
  "personal-story-hook": 1,
  "data-evidence-angle": 2,
  "practical-playbook": 3,
  "what-they-missed": 4,
});

function analyzeRetouchVsFailureSeparation(
  events: readonly ScenarioRuntimeYieldEvent[],
): IntentionalRetouchSeparationSummary {
  const intentionalEvents = events.filter(
    (ev) => ev.kind === "layered-roundtrip" && !ev.failed,
  );
  const intentionalSceneSet = new Set<number>(
    intentionalEvents.map((ev) => ev.sceneNumber),
  );

  const comfyByScene = new Map<number, ScenarioRuntimeYieldEvent[]>();
  let actualFailureOrRejectionCount = 0;

  for (const ev of events) {
    if (ev.kind !== "comfy-conti") continue;
    if (ev.failed || !ev.adopted) {
      actualFailureOrRejectionCount += 1;
    }
    const bucket = comfyByScene.get(ev.sceneNumber) ?? [];
    bucket.push(ev);
    comfyByScene.set(ev.sceneNumber, bucket);
  }

  const failureHotspots: SceneYieldFailureHotspot[] = [];
  for (const [sceneNumber, list] of [...comfyByScene.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    const adoptions = list.filter((item) => item.adopted && !item.failed).length;
    const rejectedOrFailedRuns = list.length - adoptions;
    const onePassRatePercent =
      list.length > 0 ? Math.round((adoptions / list.length) * 100) : 100;
    if (rejectedOrFailedRuns <= 0 || (list.length >= 2 && onePassRatePercent >= 65)) {
      continue;
    }
    const templateCounts = new Map<ComfyWorkflowTemplateId, number>();
    let usedSafeZoneMask = false;
    for (const item of list) {
      if (item.templateId) {
        templateCounts.set(
          item.templateId,
          (templateCounts.get(item.templateId) ?? 0) + 1,
        );
      }
      if (item.balloonSafeZoneLayout && item.balloonSafeZoneLayout !== "none") {
        usedSafeZoneMask = true;
      }
    }
    const dominantTemplateId =
      [...templateCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    const diagnosisKo = !usedSafeZoneMask
      ? `씬 #${sceneNumber} 구도·시선 축과 말풍선 텍스트 영역이 겹쳐 ComfyUI 미채택 재실행 ${rejectedOrFailedRuns}회가 누적됐어요.`
      : `씬 #${sceneNumber} ${dominantTemplateId ?? "기본"} 워크플로에서 인물·배경 구도 정합 미달로 재시도 ${rejectedOrFailedRuns}회가 발생했어요.`;

    failureHotspots.push({
      sceneNumber,
      comfyRuns: list.length,
      rejectedOrFailedRuns,
      onePassRatePercent,
      dominantTemplateId,
      usedSafeZoneMask,
      diagnosisKo,
    });
  }

  const intentionalScenes = [...intentionalSceneSet].sort((a, b) => a - b);
  const causalSeparationNoteKo =
    intentionalEvents.length > 0
      ? `의도적 2D 작화 리터치 ${intentionalEvents.length}회(씬 ${intentionalScenes.map((n) => `#${n}`).join(", ")})는 정상 마감 공정으로 분리하고, 실제 생성 미채택·실패 ${actualFailureOrRejectionCount}회만 병목 처방에 반영했어요.`
      : `2D 리터치 역전송 이력 없이 순수 생성 수율(미채택·실패 ${actualFailureOrRejectionCount}회)과 씬 연속성만 기준으로 처방을 도출했어요.`;

  return Object.freeze({
    intentional2dRetouchCount: intentionalEvents.length,
    intentional2dRetouchScenes: Object.freeze(intentionalScenes),
    actualFailureOrRejectionCount,
    failureHotspots: Object.freeze(failureHotspots),
    causalSeparationNoteKo,
  });
}

function diagnosticToSynthesizedCommentKo(
  diag: ScenarioContinuityDiagnostic,
): string | null {
  if (diag.severity !== "warn") return null;
  const firstScene = diag.sceneNumbers[0] ?? 1;
  const lastScene = diag.sceneNumbers[diag.sceneNumbers.length - 1] ?? firstScene;
  const cutTag =
    firstScene === lastScene
      ? `[${firstScene}컷]`
      : `[${firstScene}컷~${lastScene}컷]`;

  if (diag.id.startsWith("kelvin-jump-")) {
    return `연출검수: ${cutTag} 동일 흐름에서 조명 색온도가 급변해 감정선 설득력이 끊기고 갑작스럽게 보입니다. 무드 전환 브리지 컷이 필요합니다.`;
  }
  if (diag.id.startsWith("camera-jump-")) {
    return `구도검수: ${cutTag} 원경 설정에서 극단 클로즈업으로 앵글과 시선 동선이 급격히 점프해 배경 가독성이 어지럽습니다.`;
  }
  if (diag.id.startsWith("camera-monotony-")) {
    return `호흡검수: ${cutTag} 동일 카메라 구도가 3연속 반복되어 스크롤 호흡이 정체되고 전개가 느슨해집니다.`;
  }
  return `연출검수: ${cutTag} ${diag.detailKo}`;
}

function hotspotToSynthesizedCommentKo(hotspot: SceneYieldFailureHotspot): string {
  if (!hotspot.usedSafeZoneMask) {
    return `식자검수: [${hotspot.sceneNumber}컷] 말풍선 대사 자리와 인물 구도 시선 축이 겹쳐 빡빡하고 재렌더(${hotspot.rejectedOrFailedRuns}회)가 반복됩니다.`;
  }
  return `수율검수: [${hotspot.sceneNumber}컷] 구도와 시선 앵글 정합이 흔들려 1패스 채택률이 ${hotspot.onePassRatePercent}%에 머물렀습니다.`;
}

function resolveFeedbackRouting(params: {
  readonly warnDiagnostics: readonly ScenarioContinuityDiagnostic[];
  readonly hotspots: readonly SceneYieldFailureHotspot[];
}): {
  readonly blindSpotAxis: BlindSpotAxisId;
  readonly coreLensId: CoreLensId;
  readonly extendedLensId: ExtendedLensId;
  readonly perspectiveLabelKo: string;
} {
  const hasKelvinJump = params.warnDiagnostics.some((d) =>
    d.id.startsWith("kelvin-jump-"),
  );
  const hasCameraIssue = params.warnDiagnostics.some(
    (d) => d.id.startsWith("camera-jump-") || d.id.startsWith("camera-monotony-"),
  );
  const hasUnmaskedHotspot = params.hotspots.some((h) => !h.usedSafeZoneMask);

  if (hasUnmaskedHotspot) {
    return {
      blindSpotAxis: "hidden-cost",
      coreLensId: "practical-playbook",
      extendedLensId: "failure-autopsy",
      perspectiveLabelKo: "말풍선 안전영역·1패스 수율 잠금",
    };
  }
  if (hasKelvinJump) {
    return {
      blindSpotAxis: "maintenance-debt",
      coreLensId: "personal-story-hook",
      extendedLensId: "workflow-stack",
      perspectiveLabelKo: "색온도 조명·감정 호흡 브리지",
    };
  }
  if (hasCameraIssue) {
    return {
      blindSpotAxis: "org-politics",
      coreLensId: "contrarian-take",
      extendedLensId: "uncomfortable-tradeoff",
      perspectiveLabelKo: "카메라 거리·시선 리듬 변주",
    };
  }
  return {
    blindSpotAxis: "maintenance-debt",
    coreLensId: "data-evidence-angle",
    extendedLensId: "unit-economics",
    perspectiveLabelKo: "런타임 수율·연속성 안정 유지",
  };
}

/**
 * 시나리오 그래프와 런타임 수율 텔레메트리를 정밀 분석해
 * 의도적 2D 리터치와 실패 재시도를 분리하고, `Fresh Ideas` 역처방 신호 및 3·4컷 교정 콘티 시드를 생성한다.
 */
export async function analyzeScenarioYieldForFreshIdeas(
  input: AnalyzeScenarioYieldForFreshIdeasInput,
): Promise<ScenarioYieldPrescriptionResult> {
  const current = captureScenarioDeviceGuard(input.current);
  const events =
    input.events ??
    await loadScenarioRuntimeYieldEvents(input.actorId ?? null, input.graph.projectId, current);
  if (!current()) throw new ScenarioDeviceScopeChangedError();
  const yieldSummary = computeScenarioRuntimeYieldSummary(events);
  const continuityReport = inspectScenarioContinuityDiagnostics(input.graph);
  const retouchSeparation = analyzeRetouchVsFailureSeparation(events);

  const warnDiagnostics = continuityReport.diagnostics.filter(
    (d) => d.severity === "warn",
  );
  const synthesizedComments: string[] = [];
  for (const diag of warnDiagnostics) {
    const line = diagnosticToSynthesizedCommentKo(diag);
    if (line) synthesizedComments.push(line);
  }
  for (const hotspot of retouchSeparation.failureHotspots) {
    synthesizedComments.push(hotspotToSynthesizedCommentKo(hotspot));
  }

  if (synthesizedComments.length === 0) {
    synthesizedComments.push(
      `연출검수: [1컷] 현재 연속성 점수 ${continuityReport.continuityScore}점·1패스 채택률 ${yieldSummary.comfyOnePassRatePercent}% 기준선을 유지하며 도입 훅 구도를 한 단계 압축합니다.`,
    );
  }

  const lensSeedConversion = convertEpisodeReviewCommentsToLensSeed({
    episodeTitleKo: input.graph.title,
    rawCommentsText: synthesizedComments.join("\n"),
  });

  const routing = resolveFeedbackRouting({
    warnDiagnostics,
    hotspots: retouchSeparation.failureHotspots,
  });

  const openFindingCount =
    warnDiagnostics.length + retouchSeparation.failureHotspots.length;
  const criticalCount =
    warnDiagnostics.filter((d) => d.id.startsWith("kelvin-jump-")).length +
    retouchSeparation.failureHotspots.filter((h) => h.onePassRatePercent < 50)
      .length;

  const digestLines: string[] = [
    retouchSeparation.causalSeparationNoteKo,
    ...warnDiagnostics.slice(0, 2).map((d) => d.titleKo),
    ...retouchSeparation.failureHotspots.slice(0, 2).map((h) => h.diagnosisKo),
  ];

  const safeProj = sanitizeScenarioSafeIdToken(input.graph.projectId, "scenario");
  const reviewFeedbackSignal: FreshIdeasReviewFeedbackSignal = Object.freeze({
    feedbackId: `yield-rx-${safeProj}-${openFindingCount}f`,
    openFindingCount,
    criticalCount,
    dominantPerspectiveLabelKo: routing.perspectiveLabelKo,
    recommendedBlindSpotAxis: routing.blindSpotAxis,
    recommendedCoreLensId: routing.coreLensId,
    recommendedExtendedLensId: routing.extendedLensId,
    summaryBadgeKo:
      openFindingCount > 0
        ? `연속성 ${continuityReport.continuityScore}점 · 수율 병목 ${openFindingCount}건 (2D 리터치 ${retouchSeparation.intentional2dRetouchCount}회 제외)`
        : `연속성 ${continuityReport.continuityScore}점 · 수율 안정 (2D 리터치 ${retouchSeparation.intentional2dRetouchCount}회 정상 분리)`,
    findingDigestLinesKo: Object.freeze(digestLines),
  });

  const bundle = ingestFreshIdeasSources([
    {
      id: lensSeedConversion.sourcePayload.id,
      title: lensSeedConversion.sourcePayload.title,
      kind: "community-comments",
      content: [
        lensSeedConversion.sourcePayload.content,
        retouchSeparation.causalSeparationNoteKo,
        `연속성 점수 ${continuityReport.continuityScore}/100점, ComfyUI 1패스 채택률 ${yieldSummary.comfyOnePassRatePercent}%, 의도적 2D 리터치 ${retouchSeparation.intentional2dRetouchCount}회.`,
      ].join("\n"),
    },
  ]);
  const decon = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, decon, {
    preferredLensId: routing.coreLensId,
    blindSpotAxisOverride: routing.blindSpotAxis,
  });
  const selectedLens =
    lenses.find((lens) => lens.id === routing.coreLensId) ?? lenses[0]!;

  const correctiveStoryboardPacket = buildThreeCutStoryboardSeedPacket({
    lens: selectedLens,
    sourceTitle: `${input.graph.title} 교정 콘티`,
    register: input.register ?? "haeyo",
    cutCountOption: lensSeedConversion.recommendedCutCount,
  });

  return Object.freeze({
    projectId: input.graph.projectId,
    yieldSummary,
    continuityReport,
    retouchSeparation,
    synthesizedCommentsKo: Object.freeze(synthesizedComments),
    reviewFeedbackSignal,
    lensSeedConversion,
    correctiveStoryboardPacket,
  });
}

/**
 * 분석된 런타임 수율·연속성 역처방 결과를 `Fresh Ideas` 워크벤치 인입 큐에 즉시 스테이징한다.
 */
export async function stageScenarioYieldPrescriptionToFreshIdeas(
  input: AnalyzeScenarioYieldForFreshIdeasInput & {
    readonly nowIso?: string;
    readonly stageToScenarioNodeQueue?: boolean;
  },
): Promise<{
  readonly prescription: ScenarioYieldPrescriptionResult;
  readonly handoffPacket: MotionToFreshIdeasHandoffPacket;
  readonly stagedScenarioSeed: PendingScenarioGraphSeedPayload | null;
}> {
  const current = captureScenarioDeviceGuard(input.current);
  const prescription = await analyzeScenarioYieldForFreshIdeas({ ...input, current });
  if (!current()) throw new ScenarioDeviceScopeChangedError();
  const nowIso = input.nowIso ?? new Date().toISOString();
  const safeProj = sanitizeScenarioSafeIdToken(input.graph.projectId, "proj");
  const findingCount = prescription.reviewFeedbackSignal.openFindingCount;
  const basePacket = buildScenarioToFreshIdeasHandoff(input.graph, {}, nowIso);
  const coreLensId = prescription.reviewFeedbackSignal.recommendedCoreLensId;

  const handoffPacket: MotionToFreshIdeasHandoffPacket = Object.freeze({
    ...basePacket,
    handoffId: `yield-handoff-${safeProj}-${findingCount}f`,
    openIssueCount: findingCount,
    recommendedCoreLensId: coreLensId,
    recommendedLensIndex: CORE_LENS_INDEX_BY_ID[coreLensId],
    recommendedCutCount: prescription.correctiveStoryboardPacket.cutCountOption,
    prescriptionKo: `${prescription.reviewFeedbackSignal.summaryBadgeKo} · ${prescription.lensSeedConversion.dominantCategoryLabelKo} 기준 ${prescription.correctiveStoryboardPacket.cutCountOption}컷 교정 시드가 준비됐어요.`,
    prescriptionEn: `Continuity ${prescription.continuityReport.continuityScore}/100 · ${findingCount} yield bottlenecks isolated from ${prescription.retouchSeparation.intentional2dRetouchCount} intentional 2D retouches.`,
    sourceTitleKo: `[수율·연속성 역처방] ${input.graph.title}`,
    sourceContentKo: [
      prescription.retouchSeparation.causalSeparationNoteKo,
      ...prescription.synthesizedCommentsKo,
      prescription.correctiveStoryboardPacket.clipboardMarkdownKo,
    ].join("\n"),
    reviewFeedback: prescription.reviewFeedbackSignal,
  });

  publishMotionHandoffToFreshIdeas(handoffPacket);
  const stagedScenarioSeed = input.stageToScenarioNodeQueue
    ? stagePendingScenarioGraphFromStoryboard(
        prescription.correctiveStoryboardPacket,
        {
          actorId: input.actorId,
          autoSharpenCliffhanger: true,
        },
      )
    : null;
  return Object.freeze({ prescription, handoffPacket, stagedScenarioSeed });
}
