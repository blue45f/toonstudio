/**
 * 다중 3D 공급자 어댑터 × GLB 품질 게이트 4단계 3D 에셋 파이프라인 오케스트레이터.
 *
 * - P1-10: 로컬 대체 경로도 자격 검증(isAdapterEligible)을 통과해야 하며 autoRigEnabled·compatiblePoseCount는
 *   실제 선택된 어댑터의 supportsAutoRig 기준으로만 산출한다.
 * - P1-11: 크레딧·예산·메트릭의 NaN/Infinity/음수 입력을 fail-closed 차단하고 선택적 mesh 전달 시
 *   validateManifoldMeshTopology를 직접 호출해 Stage 3에 연결한다.
 * - P1-12: 매니페스트 반환 직전 assertManifestFreeOfSecrets를 자동 실행한다.
 * - P2-11: 직렬화 출력에 벤더 중립 공급자 ID("cloud-quad-rig" | "cloud-lowpoly-parts" | "local-parametric")만 방출한다.
 */

import {
  ALL_BATCH_RENDER_PASSES,
  buildMultiCutBatchExtractionManifest,
  evaluateGlbForgeBudget,
  type BatchRenderPassId,
  type GlbAssetMetricsInput,
  type GlbForgeEvaluationResult,
  type GlbForgeProfileId,
  type MultiCutBatchExtractionManifest,
} from "./glbforge-and-multicut-manifest";
import type { AspectRatioPresetId } from "./isotropic-npr-ink-contract";
import {
  validateManifoldMeshTopology,
  type IndexedMesh3d,
} from "./manifold-topology-validator";
import {
  WEBTOON_ESSENTIAL_30_POSES,
  assertManifestFreeOfSecrets,
} from "./pipeline-poses-and-secret-guard";

export {
  GLBFORGE_QUALITY_PROFILES,
  buildMultiCutBatchExtractionManifest,
  evaluateGlbForgeBudget,
  type BatchRenderPassId,
  type GlbAssetMetricsInput,
  type GlbForgeEvaluationResult,
  type GlbForgePrescription,
  type GlbForgeProfileId,
  type GlbForgeQualityProfile,
  type MultiCutBatchExtractionInput,
  type MultiCutBatchExtractionManifest,
  type MultiCutFrustumManifestItem,
} from "./glbforge-and-multicut-manifest";

export {
  WEBTOON_ESSENTIAL_30_POSES,
  assertManifestFreeOfSecrets,
  isManifestFreeOfSecrets,
  type WebtoonPoseCatalogEntry,
  type WebtoonPoseCategoryId,
} from "./pipeline-poses-and-secret-guard";

export type Neutral3dProviderId = "cloud-quad-rig" | "cloud-lowpoly-parts" | "local-parametric";
export type Legacy3dAdapterAlias = "meshy" | "tripo" | "blender-parametric";
export type Asset3dProviderId = Neutral3dProviderId | Legacy3dAdapterAlias;

export interface ProviderAdapterCapability {
  readonly providerId: Neutral3dProviderId;
  readonly displayNameKo: string;
  readonly summaryKo: string;
  readonly hasApiCredential: boolean;
  readonly availableCredits: number;
  readonly estimatedCostCredits: number;
  readonly supportsQuadRemesh: boolean;
  readonly supportsAutoRig: boolean;
  readonly supportsPartSegmentation: boolean;
  readonly localZeroCost: boolean;
}

export function normalize3dProviderId(id: Asset3dProviderId): Neutral3dProviderId {
  if (id === "meshy") return "cloud-quad-rig";
  if (id === "tripo") return "cloud-lowpoly-parts";
  if (id === "blender-parametric") return "local-parametric";
  return id;
}

export const DEFAULT_3D_PROVIDER_ADAPTERS: readonly ProviderAdapterCapability[] = Object.freeze([
  {
    providerId: "cloud-quad-rig",
    displayNameKo: "AI 3D 생성기 · 쿼드 리메쉬·오토리깅형",
    summaryKo: "쿼드 토폴로지 정리, PBR 텍스처 및 캐릭터 자동 리깅에 강점이 있는 클라우드 어댑터",
    hasApiCredential: true,
    availableCredits: 120,
    estimatedCostCredits: 20,
    supportsQuadRemesh: true,
    supportsAutoRig: true,
    supportsPartSegmentation: false,
    localZeroCost: false,
  },
  {
    providerId: "cloud-lowpoly-parts",
    displayNameKo: "AI 3D 생성기 · 경량 파츠 분할형",
    summaryKo: "경량 로우폴리 메쉬, 최대 128개 지능형 파츠 분할 및 자동 리깅을 지원하는 클라우드 어댑터",
    hasApiCredential: true,
    availableCredits: 80,
    estimatedCostCredits: 15,
    supportsQuadRemesh: true,
    supportsAutoRig: true,
    supportsPartSegmentation: true,
    localZeroCost: false,
  },
  {
    providerId: "local-parametric",
    displayNameKo: "로컬 파라메트릭 3D 엔진 (크레딧 0원)",
    summaryKo: "외부 네트워크·크레딧 소모 없이 로컬 헤드리스 3D 커널로 수밀 솔리드를 생성하는 무과금 엔진",
    hasApiCredential: true,
    availableCredits: 0,
    estimatedCostCredits: 0,
    supportsQuadRemesh: true,
    supportsAutoRig: false,
    supportsPartSegmentation: true,
    localZeroCost: true,
  },
]);

export type AssetKind = "character" | "background-prop";

export interface AssetPartSegment {
  readonly partId: string;
  readonly labelKo: string;
  readonly canToggleVisibility: boolean;
  readonly pivotJointKo: string;
  readonly rotationRangeDeg: readonly [number, number];
  readonly objectIdMaskIndex: number;
}

export interface Pipeline3dPlanInput {
  readonly sceneId: string;
  readonly assetKind: AssetKind;
  readonly selectionMode: "auto" | Asset3dProviderId;
  readonly maxCreditBudget: number;
  readonly allowLocalParametricFallback: boolean;
  readonly requireAutoRig: boolean;
  readonly requirePartSegmentation: boolean;
  readonly targetQuadCount: number;
  readonly glbForgeProfileId: GlbForgeProfileId;
  readonly assetMetrics: GlbAssetMetricsInput;
  readonly mesh?: IndexedMesh3d;
  readonly cutCount: number;
  readonly aspectPresetId: AspectRatioPresetId;
  readonly targetInkPx: number;
  readonly enabledPasses?: readonly BatchRenderPassId[];
  readonly adapters?: readonly ProviderAdapterCapability[];
}

export interface Pipeline3dPlanResult {
  readonly overallStatus: "ready" | "remediation-required" | "fail-closed";
  readonly stage1: {
    readonly status: "selected" | "fallback-local" | "fail-closed";
    readonly selectedProviderId: Neutral3dProviderId | null;
    readonly selectedDisplayNameKo: string;
    readonly estimatedCostCredits: number;
    readonly fallbackRecommendationId: Neutral3dProviderId | null;
    readonly reasonKo: string;
  };
  readonly stage2: {
    readonly targetQuadCount: number;
    readonly uvIslandMargin: number;
    readonly autoRigEnabled: boolean;
    readonly partSegments: readonly AssetPartSegment[];
    readonly compatiblePoseCount: number;
  };
  readonly stage3: GlbForgeEvaluationResult;
  readonly stage4: MultiCutBatchExtractionManifest;
}

function isNonNegativeFinite(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

export function buildPartSegmentationManifest(assetKind: AssetKind): readonly AssetPartSegment[] {
  if (assetKind === "character") {
    return Object.freeze([
      { partId: "head", labelKo: "머리 · 표정 블렌드셰이프", canToggleVisibility: true, pivotJointKo: "경추(Neck)", rotationRangeDeg: [-45, 45], objectIdMaskIndex: 1 },
      { partId: "hair", labelKo: "앞머리 · 뒷머리 파츠", canToggleVisibility: true, pivotJointKo: "두개골(Head)", rotationRangeDeg: [-30, 30], objectIdMaskIndex: 2 },
      { partId: "upper-outfit", labelKo: "상의 · 외투 레이어", canToggleVisibility: true, pivotJointKo: "흉추(Chest)", rotationRangeDeg: [-25, 25], objectIdMaskIndex: 3 },
      { partId: "lower-outfit", labelKo: "하의 · 치마 스커트", canToggleVisibility: true, pivotJointKo: "골반(Hips)", rotationRangeDeg: [-60, 60], objectIdMaskIndex: 4 },
      { partId: "weapon-prop", labelKo: "손 파지 무기 · 소품", canToggleVisibility: true, pivotJointKo: "오른손목(RightHand)", rotationRangeDeg: [-180, 180], objectIdMaskIndex: 5 },
      { partId: "accessories", labelKo: "안경 · 귀걸이 · 망토", canToggleVisibility: true, pivotJointKo: "상체 보조 소켓", rotationRangeDeg: [-40, 40], objectIdMaskIndex: 6 },
    ]);
  }
  return Object.freeze([
    { partId: "door-leaf", labelKo: "여닫이 문짝", canToggleVisibility: true, pivotJointKo: "경첩 수직축(Z)", rotationRangeDeg: [0, 120], objectIdMaskIndex: 11 },
    { partId: "window-sash", labelKo: "미닫이·여닫이 창틀", canToggleVisibility: true, pivotJointKo: "창틀 슬라이드 레일", rotationRangeDeg: [0, 90], objectIdMaskIndex: 12 },
    { partId: "primary-furniture", labelKo: "핵심 가구(책상·테이블·의자)", canToggleVisibility: true, pivotJointKo: "바닥 접지 중심(Z=0)", rotationRangeDeg: [-180, 180], objectIdMaskIndex: 13 },
    { partId: "lighting-fixture", labelKo: "조명 기구(샹들리에·스탠드)", canToggleVisibility: true, pivotJointKo: "천장·바닥 마운트", rotationRangeDeg: [-15, 15], objectIdMaskIndex: 14 },
    { partId: "structural-frame", labelKo: "기둥·벽체 기본 골조", canToggleVisibility: true, pivotJointKo: "씬 원점(0,0,0)", rotationRangeDeg: [0, 0], objectIdMaskIndex: 15 },
  ]);
}

function isAdapterEligible(
  adapter: ProviderAdapterCapability,
  maxCreditBudget: number,
  requireAutoRig: boolean,
  requirePartSegmentation: boolean,
): { eligible: boolean; reasonKo: string } {
  if (
    !isNonNegativeFinite(maxCreditBudget) ||
    !isNonNegativeFinite(adapter.availableCredits) ||
    !isNonNegativeFinite(adapter.estimatedCostCredits)
  ) {
    return { eligible: false, reasonKo: "크레딧 잔액·비용 또는 예산 상한이 유효한 0 이상 유한 숫자가 아닙니다(fail-closed)." };
  }
  if (adapter.localZeroCost) {
    if (requireAutoRig && !adapter.supportsAutoRig) {
      return { eligible: false, reasonKo: "로컬 파라메트릭 엔진은 자동 휴머노이드 리깅을 지원하지 않습니다." };
    }
    if (requirePartSegmentation && !adapter.supportsPartSegmentation) {
      return { eligible: false, reasonKo: "로컬 파라메트릭 엔진은 파츠 분할을 지원하지 않습니다." };
    }
    return { eligible: true, reasonKo: "크레딧 0원 로컬 파라메트릭 엔진 사용 가능." };
  }
  if (!adapter.hasApiCredential) {
    return { eligible: false, reasonKo: `${adapter.displayNameKo}의 연결 자격이 비활성 상태입니다(fail-closed).` };
  }
  if (adapter.availableCredits < adapter.estimatedCostCredits) {
    return {
      eligible: false,
      reasonKo: `가용 크레딧(${adapter.availableCredits})이 예상 소모량(${adapter.estimatedCostCredits})보다 부족합니다(fail-closed).`,
    };
  }
  if (adapter.estimatedCostCredits > maxCreditBudget) {
    return {
      eligible: false,
      reasonKo: `예상 비용(${adapter.estimatedCostCredits})이 설정된 예산 상한(${maxCreditBudget})을 초과합니다(fail-closed).`,
    };
  }
  if (requireAutoRig && !adapter.supportsAutoRig) {
    return { eligible: false, reasonKo: "선택한 어댑터는 자동 리깅을 지원하지 않습니다." };
  }
  if (requirePartSegmentation && !adapter.supportsPartSegmentation) {
    return { eligible: false, reasonKo: "선택한 어댑터는 지능형 파츠 분할을 지원하지 않습니다." };
  }
  return { eligible: true, reasonKo: `${adapter.displayNameKo} 조건 충족.` };
}

export function planAndEvaluate3dAssetPipeline(input: Pipeline3dPlanInput): Pipeline3dPlanResult {
  if (!Number.isFinite(input.targetQuadCount) || input.targetQuadCount <= 0) {
    throw new RangeError("targetQuadCount는 0보다 큰 유한 숫자여야 합니다.");
  }
  const adapters = input.adapters ?? DEFAULT_3D_PROVIDER_ADAPTERS;
  const localAdapter = adapters.find((a) => a.providerId === "local-parametric");
  const safeQuadTarget = Math.min(25_000, Math.max(500, Math.floor(input.targetQuadCount)));
  const budgetValid = isNonNegativeFinite(input.maxCreditBudget);

  let stage1: Pipeline3dPlanResult["stage1"];

  if (!budgetValid) {
    stage1 = {
      status: "fail-closed",
      selectedProviderId: null,
      selectedDisplayNameKo: "차단됨 (유효하지 않은 예산 값)",
      estimatedCostCredits: 0,
      fallbackRecommendationId: null,
      reasonKo: "maxCreditBudget가 0 이상의 유한 숫자가 아니므로 파이프라인을 차단했습니다(fail-closed).",
    };
  } else if (input.selectionMode !== "auto") {
    const targetId = normalize3dProviderId(input.selectionMode);
    const requested = adapters.find((a) => a.providerId === targetId);
    if (!requested) {
      stage1 = {
        status: "fail-closed",
        selectedProviderId: null,
        selectedDisplayNameKo: "선택 불가",
        estimatedCostCredits: 0,
        fallbackRecommendationId: localAdapter ? "local-parametric" : null,
        reasonKo: "요청한 3D 공급자 어댑터를 찾을 수 없습니다(fail-closed).",
      };
    } else {
      const check = isAdapterEligible(
        requested,
        input.maxCreditBudget,
        input.requireAutoRig,
        input.requirePartSegmentation,
      );
      if (check.eligible) {
        stage1 = {
          status: "selected",
          selectedProviderId: requested.providerId,
          selectedDisplayNameKo: requested.displayNameKo,
          estimatedCostCredits: requested.estimatedCostCredits,
          fallbackRecommendationId: null,
          reasonKo: check.reasonKo,
        };
      } else {
        const localEligible =
          localAdapter !== undefined &&
          isAdapterEligible(localAdapter, input.maxCreditBudget, input.requireAutoRig, input.requirePartSegmentation).eligible;
        stage1 = {
          status: "fail-closed",
          selectedProviderId: null,
          selectedDisplayNameKo: "차단됨 (크레딧·자격·기능 조건 미달)",
          estimatedCostCredits: requested.estimatedCostCredits,
          fallbackRecommendationId: !requested.localZeroCost && localEligible ? "local-parametric" : null,
          reasonKo: `${check.reasonKo}${localEligible ? " 로컬 파라메트릭 엔진(크레딧 0원)으로 대체할 수 있습니다." : " 요구 기능·예산 조건을 다시 확인하세요."}`,
        };
      }
    }
  } else {
    const ordered: ProviderAdapterCapability[] = [...adapters].sort((a, b) => {
      if (input.maxCreditBudget <= 0) return Number(b.localZeroCost) - Number(a.localZeroCost);
      const score = (item: ProviderAdapterCapability): number => {
        let s = 0;
        if (input.requireAutoRig && item.supportsAutoRig) s += 40;
        if (input.requirePartSegmentation && item.supportsPartSegmentation) s += 30;
        if (input.assetKind === "character" && item.supportsAutoRig) s += 15;
        if (input.assetKind === "background-prop" && item.localZeroCost) s += 10;
        return s - item.estimatedCostCredits * 0.2;
      };
      return score(b) - score(a);
    });

    const winner = ordered.find(
      (a) =>
        isAdapterEligible(a, input.maxCreditBudget, input.requireAutoRig, input.requirePartSegmentation).eligible,
    );

    if (winner) {
      stage1 = {
        status: "selected",
        selectedProviderId: winner.providerId,
        selectedDisplayNameKo: winner.displayNameKo,
        estimatedCostCredits: winner.estimatedCostCredits,
        fallbackRecommendationId: null,
        reasonKo: `${winner.displayNameKo} 어댑터를 자동 선택했습니다(예상 ${winner.estimatedCostCredits} 크레딧).`,
      };
    } else if (
      input.allowLocalParametricFallback &&
      localAdapter &&
      isAdapterEligible(localAdapter, input.maxCreditBudget, input.requireAutoRig, input.requirePartSegmentation).eligible
    ) {
      stage1 = {
        status: "fallback-local",
        selectedProviderId: localAdapter.providerId,
        selectedDisplayNameKo: localAdapter.displayNameKo,
        estimatedCostCredits: 0,
        fallbackRecommendationId: "local-parametric",
        reasonKo: "클라우드 조건 미충족으로 크레딧 0원 로컬 파라메트릭 엔진으로 안전 전환했습니다.",
      };
    } else {
      stage1 = {
        status: "fail-closed",
        selectedProviderId: null,
        selectedDisplayNameKo: "차단됨 (가용 공급자 없음)",
        estimatedCostCredits: 0,
        fallbackRecommendationId: null,
        reasonKo:
          "현재 예산·자격·필수 기능(자동 리깅 포함) 조건을 충족하는 3D 생성 어댑터가 없습니다(fail-closed).",
      };
    }
  }

  const selectedAdapter = stage1.selectedProviderId
    ? adapters.find((a) => a.providerId === stage1.selectedProviderId)
    : undefined;
  const autoRigEnabled = Boolean(
    selectedAdapter?.supportsAutoRig && (input.assetKind === "character" || input.requireAutoRig),
  );
  const compatiblePoseCount = autoRigEnabled ? WEBTOON_ESSENTIAL_30_POSES.length : 0;

  let resolvedMetrics = input.assetMetrics;
  if (input.mesh) {
    const report = validateManifoldMeshTopology(input.mesh);
    const totalDefects =
      report.nonManifoldEdgeCount +
      report.duplicateFaceCount +
      report.bowtieVertexCount +
      report.invertedShellCount +
      report.shellIntersectionCount +
      report.coplanarContactCount +
      report.looseVertexCount +
      report.wireEdgeCount +
      report.zeroAreaTriangleCount;
    resolvedMetrics = {
      ...input.assetMetrics,
      triangleCount: report.triangleCount,
      nonManifoldEdges: report.passed ? 0 : Math.max(1, totalDefects),
    };
  }

  const partSegments = buildPartSegmentationManifest(input.assetKind);
  const stage3 = evaluateGlbForgeBudget(input.glbForgeProfileId, resolvedMetrics);
  const stage4 = buildMultiCutBatchExtractionManifest({
    sceneId: input.sceneId,
    cutCount: input.cutCount,
    aspectPresetId: input.aspectPresetId,
    targetInkPx: input.targetInkPx,
    enabledPasses: input.enabledPasses ?? ALL_BATCH_RENDER_PASSES,
  });

  const overallStatus: Pipeline3dPlanResult["overallStatus"] =
    stage1.status === "fail-closed"
      ? "fail-closed"
      : stage3.passed
        ? "ready"
        : "remediation-required";

  const result: Pipeline3dPlanResult = {
    overallStatus,
    stage1,
    stage2: {
      targetQuadCount: safeQuadTarget,
      uvIslandMargin: 0.02,
      autoRigEnabled,
      partSegments,
      compatiblePoseCount,
    },
    stage3,
    stage4,
  };
  assertManifestFreeOfSecrets(result);
  return result;
}
