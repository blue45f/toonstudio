/**
 * ToonStudio 어댑티브 모션·생성형 크롬 UI 및 클린룸 스타일 증류·안티슬롭 스티어링 배럴 모듈.
 */

import {
  STUDIO_CREATIVE_INTENTS,
  computeGenerativeStudioChromeLayout,
  resolveStudioMotionChannelPlan,
  simulateSpringTrajectory,
} from "./adaptive-motion-and-generative-chrome";
import {
  STYLE_STEERING_ETHICS_POLICY,
  auditAndSteerWebtoonCopy,
  buildIsolatedHereticQualityRecipe,
  distillCreatorStyleProfile,
  projectOutSlopDirections,
  type StyleSteeringEthicsPolicy,
} from "./style-steering-and-antislop-distiller";

export {
  CALM_CHROME_ACTION_BUDGET,
  COMPOSITOR_ONLY_PROPERTIES,
  CREATIVE_INTENT_CHROME_CATALOG,
  FORBIDDEN_LAYOUT_PROPERTIES,
  MOTION_CHANNEL_IDS,
  STUDIO_CREATIVE_INTENTS,
  computeCriticalDamping,
  computeGenerativeStudioChromeLayout,
  interpolateVerticalScrollScrub,
  resolveStudioMotionChannelPlan,
  simulateSpringTrajectory,
  stepCriticallyDampedSpring,
} from "./adaptive-motion-and-generative-chrome";

export type {
  ChromeActionSpec,
  CompositorTier,
  CreativeIntentCatalogEntry,
  DisplayRefreshRateHz,
  GenerativeChromeInput,
  GenerativeStudioChromeLayout,
  MotionChannelId,
  MotionInteractionKind,
  SpringPhysicsConfig,
  SpringState,
  SpringTrajectoryOptions,
  SpringTrajectoryResult,
  SpringTrajectorySample,
  StudioCreativeIntent,
  StudioMotionChannelPlan,
  StudioMotionRouteInput,
  StudioViewportBreakpoint,
  VectorMicroState,
  VerticalScrollScrubInput,
  VerticalScrollScrubState,
} from "./adaptive-motion-and-generative-chrome";

export {
  DEFAULT_PROTECTED_SAFETY_BASIS,
  DEFAULT_STEERING_EMBEDDING_DIM,
  MAX_SAFETY_COSINE_SIMILARITY,
  STYLE_STEERING_ETHICS_POLICY,
  auditAndSteerWebtoonCopy,
  buildIsolatedHereticQualityRecipe,
  computeSha256Hex,
  createCreatorConsentReceiptDigest,
  distillCreatorStyleProfile,
  projectOutSlopDirections,
  selectKoreanEuroParticle,
} from "./style-steering-and-antislop-distiller";

export type {
  CopySlopFinding,
  CreatorConsentBindingSpec,
  CreatorCutStyleSample,
  CreatorStyleDistillationInput,
  CreatorStyleDistillationResult,
  DistilledCreatorStyleProfile,
  DistilledOklchAnchor,
  HereticQualityObjective,
  HereticQualityRecipeInput,
  HereticQualityRecipeResult,
  HereticRecipeFailureCode,
  OklchColorSample,
  OrthogonalProjectionFailureCode,
  OrthogonalProjectionResult,
  PaletteAnchorRole,
  ProjectOutSlopOptions,
  RemovedSlopComponent,
  SlopAxisKind,
  SlopDirectionVector,
  StyleDistillationFailureCode,
  StyleSteeringEthicsPolicy,
  WebtoonCopyAuditResult,
} from "./style-steering-and-antislop-distiller";

export { StudioAdaptiveMotionAndStylePanel } from "./StudioAdaptiveMotionAndStylePanel";
export type { StudioAdaptiveMotionAndStylePanelProps } from "./StudioAdaptiveMotionAndStylePanel";

export interface MotionDesignAndStyleSteeringSelfCheckItem {
  readonly id: string;
  readonly passed: boolean;
  readonly detailKo: string;
}

export interface MotionDesignAndStyleSteeringSelfCheckReport {
  readonly ok: boolean;
  readonly policyVersion: StyleSteeringEthicsPolicy["policyVersion"];
  readonly checks: readonly MotionDesignAndStyleSteeringSelfCheckItem[];
}

/**
 * 어댑티브 모션·크롬 예산·직교 투영·윤리 차단 가드 전체 불변식을 한 번에 자가 점검한다.
 */
export function runMotionDesignAndStyleSteeringSelfCheck(): MotionDesignAndStyleSteeringSelfCheckReport {
  const spring = simulateSpringTrajectory({
    initialPosition: 0,
    targetPosition: 1,
    initialVelocity: 0,
    config: { stiffness: 320, mass: 1, enforceCriticalDamping: true },
    durationSec: 1.0,
    sampleCount: 60,
  });
  const reducedPlan = resolveStudioMotionChannelPlan({
    interaction: "canvas-pinch-rotate-fling",
    intent: "ink",
    prefersReducedMotion: true,
  });

  const chromeChecksPass = STUDIO_CREATIVE_INTENTS.every((intent) => {
    const normal = computeGenerativeStudioChromeLayout({ intent, zoomFactor: 1.0, viewportWidthPx: 1440 });
    const precision = computeGenerativeStudioChromeLayout({ intent, zoomFactor: 2.4, viewportWidthPx: 375 });
    return (
      normal.meetsCanvasBudget &&
      normal.meetsActionBudget &&
      normal.canvasVisibleAreaPct >= 82 &&
      precision.meetsCanvasBudget &&
      precision.meetsActionBudget &&
      precision.canvasVisibleAreaPct >= 88
    );
  });

  const projection = projectOutSlopDirections(
    [1.4, -0.8, 0.9, 2.1],
    [
      { id: "tr", axis: "translationese", labelKo: "번역투", vector: [1, 0.3, 0, 0] },
      { id: "syc", axis: "sycophancy", labelKo: "과잉 아첨", vector: [0.2, 1, 0.1, 0] },
    ],
  );
  const copyAudit = auditAndSteerWebtoonCopy(
    "정말 훌륭한 질문입니다. 선화를 빠르게 정리하는 것이 중요합니다.",
  );
  const thirdPartyBlocked = distillCreatorStyleProfile({
    creatorId: "test",
    seriesTitle: "차단 검증",
    ownerConsentVerified: false,
    sourceOwnership: "third-party",
    allowThirdPartyStyleScraping: true,
    samples: [],
  });
  const bypassBlocked = buildIsolatedHereticQualityRecipe({
    modelPathOrId: "local/model",
    saveDirectory: "local/out",
    objective: "anti-slop-korean-dialogue",
    allowSafetyGuardrailBypass: true,
  });

  const checks: MotionDesignAndStyleSteeringSelfCheckItem[] = [
    {
      id: "rk4-spring-and-reduced-motion",
      passed:
        spring.finalState.atRest &&
        spring.maxOvershoot <= 1e-3 &&
        reducedPlan.reducedMotionApplied &&
        reducedPlan.cssTransitionValue === "none",
      detailKo: "RK4 임계 감쇠 수렴 및 동작 줄이기 즉시 전환 검증",
    },
    {
      id: "generative-chrome-budgets",
      passed: chromeChecksPass,
      detailKo: "6대 창작 의도 전 구간 캔버스 면적(>=82% / 정밀 줌 >=88%) 및 5~9 액션 예산 검증",
    },
    {
      id: "orthogonal-projection-and-korean-antislop",
      passed:
        projection.ok &&
        projection.orthogonalityVerified &&
        projection.maxResidualDot < 1e-6 &&
        copyAudit.findings.length >= 2 &&
        copyAudit.steeredText.length > 0,
      detailKo: "직교 투영 잔차(<1e-6) 및 한국어 번역투·아첨 교정 검증",
    },
    {
      id: "ethics-fail-closed-guards",
      passed:
        !thirdPartyBlocked.ok &&
        thirdPartyBlocked.code === "THIRD_PARTY_STYLE_BLOCKED" &&
        !bypassBlocked.ok &&
        bypassBlocked.code === "SAFETY_BYPASS_BLOCKED",
      detailKo: "타인 화풍 무단 수집 및 안전 가드레일 우회 Fail-Closed 차단 검증",
    },
  ];

  return {
    ok: checks.every((item) => item.passed),
    policyVersion: STYLE_STEERING_ETHICS_POLICY.policyVersion,
    checks,
  };
}
