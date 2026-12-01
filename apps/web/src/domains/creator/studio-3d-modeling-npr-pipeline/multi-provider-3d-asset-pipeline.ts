/**
 * 다중 3D 공급자 어댑터 × GLBForge 품질 게이트 4단계 3D 에셋 파이프라인 오케스트레이터.
 *
 * - Stage 1(초안 생성): 내부 어댑터("meshy" | "tripo" | "blender-parametric") 중
 *   가용 자격 여부(boolean)·정수 크레딧·예산 상한에 따라 결정론적으로 라우팅(부족 시 fail-closed).
 * - Stage 2(정제·파츠 분할·리깅): 500..25,000 쿼드 목표, 토글/회전 파츠 매니페스트, 웹툰 30종 빈출 포즈.
 * - Stage 3(GLBForge 품질 예산): mobile-hero / desktop-hero / product-configurator 판정 및 처방.
 * - Stage 4(멀티컷 일괄 추출): 1개 3D 씬에서 1~60컷 선화·셀톤·Depth·Normal·ID-Mask 매니페스트 생성.
 * - 보안 불변식: API 키·환경변수 문자열을 입력/로그/매니페스트에 일절 포함하지 않는다.
 */

import {
  VIEWPORT_ASPECT_PRESETS,
  computeIsotropicOutlineContract,
  type AspectRatioPresetId,
} from "./isotropic-npr-ink-contract";

export type Asset3dProviderId = "meshy" | "tripo" | "blender-parametric";

export interface ProviderAdapterCapability {
  readonly providerId: Asset3dProviderId;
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

export const DEFAULT_3D_PROVIDER_ADAPTERS: readonly ProviderAdapterCapability[] = Object.freeze([
  {
    providerId: "meshy",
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
    providerId: "tripo",
    displayNameKo: "AI 3D 생성기 · 경량 파츠 분할형",
    summaryKo: "경량 로우폴리 메쉬와 무기·의상·문짝 단위 지능형 파츠 분할에 특화된 클라우드 어댑터",
    hasApiCredential: true,
    availableCredits: 80,
    estimatedCostCredits: 15,
    supportsQuadRemesh: true,
    supportsAutoRig: false,
    supportsPartSegmentation: true,
    localZeroCost: false,
  },
  {
    providerId: "blender-parametric",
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
export type GlbForgeProfileId = "mobile-hero" | "desktop-hero" | "product-configurator";

export interface GlbForgeQualityProfile {
  readonly id: GlbForgeProfileId;
  readonly labelKo: string;
  readonly maxTriangles: number;
  readonly maxDrawCalls: number;
  readonly maxFileSizeMb: number;
  readonly maxTextureResPx: number;
  readonly maxMaterialSlots: number;
}

export const GLBFORGE_QUALITY_PROFILES: Readonly<Record<GlbForgeProfileId, GlbForgeQualityProfile>> =
  Object.freeze({
    "mobile-hero": {
      id: "mobile-hero",
      labelKo: "모바일 히어로 (<=150k 삼각형 · <=4 드로우콜 · <=6MB)",
      maxTriangles: 150_000,
      maxDrawCalls: 4,
      maxFileSizeMb: 6,
      maxTextureResPx: 1024,
      maxMaterialSlots: 4,
    },
    "desktop-hero": {
      id: "desktop-hero",
      labelKo: "데스크톱 히어로 (<=500k 삼각형 · <=8 드로우콜 · <=20MB)",
      maxTriangles: 500_000,
      maxDrawCalls: 8,
      maxFileSizeMb: 20,
      maxTextureResPx: 2048,
      maxMaterialSlots: 6,
    },
    "product-configurator": {
      id: "product-configurator",
      labelKo: "배경·소품 구성기 (<=250k 삼각형 · <=12 드로우콜 · <=12MB)",
      maxTriangles: 250_000,
      maxDrawCalls: 12,
      maxFileSizeMb: 12,
      maxTextureResPx: 2048,
      maxMaterialSlots: 8,
    },
  });

export interface GlbAssetMetricsInput {
  readonly triangleCount: number;
  readonly drawCalls: number;
  readonly fileSizeMb: number;
  readonly maxTextureResPx: number;
  readonly materialSlots: number;
  readonly nonManifoldEdges?: number;
}

export interface GlbForgePrescription {
  readonly kind: "decimate" | "downscale-texture" | "batch-materials" | "compress-glb" | "repair-manifold";
  readonly titleKo: string;
  readonly detailKo: string;
  readonly numericTarget: number;
}

export interface GlbForgeEvaluationResult {
  readonly profile: GlbForgeQualityProfile;
  readonly passed: boolean;
  readonly status: "pass" | "remediation-required";
  readonly triangleUtilizationPct: number;
  readonly drawCallUtilizationPct: number;
  readonly fileSizeUtilizationPct: number;
  readonly prescriptions: readonly GlbForgePrescription[];
  readonly summaryKo: string;
}

export interface AssetPartSegment {
  readonly partId: string;
  readonly labelKo: string;
  readonly canToggleVisibility: boolean;
  readonly pivotJointKo: string;
  readonly rotationRangeDeg: readonly [number, number];
  readonly objectIdMaskIndex: number;
}

export type WebtoonPoseCategoryId = "action" | "romance" | "daily" | "school" | "rofan";

export interface WebtoonPoseCatalogEntry {
  readonly id: string;
  readonly category: WebtoonPoseCategoryId;
  readonly categoryLabelKo: string;
  readonly nameKo: string;
  readonly boneSummaryKo: string;
  readonly cameraFramingHintKo: string;
  readonly requiresAutoRig: boolean;
}

export const WEBTOON_ESSENTIAL_30_POSES: readonly WebtoonPoseCatalogEntry[] = Object.freeze([
  // 전투/액션 (6)
  { id: "pose-act-01", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "발도 자세", boneSummaryKo: "골반 35° 비틀림 · 오른손 손잡이 파지", cameraFramingHintKo: "로우앵글 35mm 대각선 구도", requiresAutoRig: true },
  { id: "pose-act-02", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "공중 내려찍기", boneSummaryKo: "척추 신전 · 양팔 오버헤드 스윙", cameraFramingHintKo: "광각 24mm 앙각 원근 강조", requiresAutoRig: true },
  { id: "pose-act-03", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "방어 가드", boneSummaryKo: "상체 후방 무게중심 · 전완 교차 방어", cameraFramingHintKo: "아이레벨 50mm 근접 샷", requiresAutoRig: true },
  { id: "pose-act-04", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "대시 착지", boneSummaryKo: "한쪽 무릎 굽힘 · 손바닥 지면 지지", cameraFramingHintKo: "지면 밀착 28mm 로우 샷", requiresAutoRig: true },
  { id: "pose-act-05", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "회피 백스텝", boneSummaryKo: "흉추 후굴 · 왼발 추진 이탈", cameraFramingHintKo: "측면 40mm 동선 여백 확보", requiresAutoRig: true },
  { id: "pose-act-06", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "마력·기운 집중", boneSummaryKo: "양손 복부 앞 모음 · 어깨 긴장", cameraFramingHintKo: "정면 85mm 인물 클로즈업", requiresAutoRig: true },
  // 로맨스/감정 (6)
  { id: "pose-rom-01", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "뒤돌아보기", boneSummaryKo: "경추 65° 회전 · 시선 카메라 응시", cameraFramingHintKo: "어깨 너머 85mm 얕은 심도", requiresAutoRig: true },
  { id: "pose-rom-02", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "손목 잡기", boneSummaryKo: "팔 전방 신전 · 손가락 그립 포즈", cameraFramingHintKo: "손목 중심 70mm 투샷 컷", requiresAutoRig: true },
  { id: "pose-rom-03", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "턱 괴고 바라보기", boneSummaryKo: "팔꿈치 지지 · 손바닥 턱 밀착", cameraFramingHintKo: "테이블 높이 65mm 바스트 샷", requiresAutoRig: true },
  { id: "pose-rom-04", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "어깨 기대기", boneSummaryKo: "경추 22° 측굴 · 어깨 힘 빼기", cameraFramingHintKo: "측면 50mm 정서 여백 컷", requiresAutoRig: true },
  { id: "pose-rom-05", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "우산 함께 쓰기", boneSummaryKo: "오른팔 95° 우산 파지 · 상체 기울임", cameraFramingHintKo: "반신 50mm 빗줄기 레이어", requiresAutoRig: true },
  { id: "pose-rom-06", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "이마 맞대기", boneSummaryKo: "상체 전방 15° 숙임 · 양손 뺨 감싸기", cameraFramingHintKo: "초근접 90mm 실루엣 구도", requiresAutoRig: true },
  // 일상/대화 (6)
  { id: "pose-day-01", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "카페 의자 착석", boneSummaryKo: "고관절 95° 굴곡 · 다리 자연 교차", cameraFramingHintKo: "45° 미디엄 50mm 대화 컷", requiresAutoRig: true },
  { id: "pose-day-02", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "스마트폰 확인", boneSummaryKo: "고개 20° 숙임 · 양손 엄지 입력", cameraFramingHintKo: "반측면 50mm 일상 컷", requiresAutoRig: true },
  { id: "pose-day-03", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "걷기 중간 프레임", boneSummaryKo: "좌우 팔다리 교차 스윙 · 골반 수평 이동", cameraFramingHintKo: "전신 35mm 거리 배경 합성", requiresAutoRig: true },
  { id: "pose-day-04", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "팔짱 끼기", boneSummaryKo: "양 전완 흉부 교차 · 턱 약간 당김", cameraFramingHintKo: "정면 60mm 카리스마 바스트", requiresAutoRig: true },
  { id: "pose-day-05", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "커피잔 들기", boneSummaryKo: "오른팔 70° 굴곡 · 손잡이 3지 파지", cameraFramingHintKo: "아이레벨 55mm 반신 컷", requiresAutoRig: true },
  { id: "pose-day-06", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "가방 메고 서기", boneSummaryKo: "오른손 어깨끈 파지 · 짝다리 휴식", cameraFramingHintKo: "전신 40mm 출근길 구도", requiresAutoRig: true },
  // 학교/학원 (6)
  { id: "pose-sch-01", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "책상 엎드리기", boneSummaryKo: "팔베개 굴곡 · 측면 고개 회전", cameraFramingHintKo: "책상 높이 50mm 창가 역광", requiresAutoRig: true },
  { id: "pose-sch-02", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "창밖 바라보기", boneSummaryKo: "양팔 창틀 지지 · 상체 10° 기울임", cameraFramingHintKo: "후측면 35mm 복도 원근", requiresAutoRig: true },
  { id: "pose-sch-03", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "분필 판서", boneSummaryKo: "오른팔 130° 상향 신전 · 왼손 교과서 지지", cameraFramingHintKo: "교실 뒤 45mm 사선 샷", requiresAutoRig: true },
  { id: "pose-sch-04", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "복도 뛰어가기", boneSummaryKo: "상체 25° 전경 · 큰 보폭 추진", cameraFramingHintKo: "복도 소실점 24mm 광각", requiresAutoRig: true },
  { id: "pose-sch-05", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "사물함 열기", boneSummaryKo: "오른손 문고리 당김 · 상체 약간 회전", cameraFramingHintKo: "사물함 내부 28mm 시점", requiresAutoRig: true },
  { id: "pose-sch-06", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "체육복 스트레칭", boneSummaryKo: "양팔 머리 위 깍지 · 흉추 개방", cameraFramingHintKo: "운동장 배경 40mm 미디엄", requiresAutoRig: true },
  // 로판/판타지 (6)
  { id: "pose-rof-01", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "왕좌 착석", boneSummaryKo: "척추 직립 · 오른팔 팔걸이 지지", cameraFramingHintKo: "정면 로우앵글 35mm 위엄 구도", requiresAutoRig: true },
  { id: "pose-rof-02", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "커트시(드레스 인사)", boneSummaryKo: "양손 치맛자락 잡기 · 무릎 완만 굴곡", cameraFramingHintKo: "전신 50mm 연회장 컷", requiresAutoRig: true },
  { id: "pose-rof-03", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "검 경례", boneSummaryKo: "양손 검 수직 거수 · 한쪽 무릎 꿇기", cameraFramingHintKo: "반측면 40mm 맹세 장면", requiresAutoRig: true },
  { id: "pose-rof-04", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "부채로 입 가리기", boneSummaryKo: "오른손 접선 펼침 · 시선 15° 측면", cameraFramingHintKo: "클로즈업 85mm 귀족 인물", requiresAutoRig: true },
  { id: "pose-rof-05", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "발코니 난간 기대기", boneSummaryKo: "양 전완 석재 난간 지지 · 야경 응시", cameraFramingHintKo: "달빛 역광 35mm 파노라마", requiresAutoRig: true },
  { id: "pose-rof-06", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "마법진 영창", boneSummaryKo: "오른손 전방 개방 · 왼손 마도서 지지", cameraFramingHintKo: "광각 28mm 마법진 투시", requiresAutoRig: true },
]);

export type BatchRenderPassId =
  | "line-art"
  | "cel-tone"
  | "depth-linear"
  | "normal-view"
  | "object-id-mask";

export interface MultiCutBatchExtractionInput {
  readonly sceneId: string;
  readonly cutCount: number;
  readonly aspectPresetId: AspectRatioPresetId;
  readonly targetInkPx: number;
  readonly enabledPasses: readonly BatchRenderPassId[];
}

export interface MultiCutFrustumManifestItem {
  readonly cutIndex: number;
  readonly cameraId: string;
  readonly focalLengthMm: number;
  readonly aspectPresetId: AspectRatioPresetId;
  readonly isotropicOutlineFactor: number;
  readonly outputFiles: readonly string[];
}

export interface MultiCutBatchExtractionManifest {
  readonly sceneId: string;
  readonly cutCount: number;
  readonly enabledPasses: readonly BatchRenderPassId[];
  readonly totalOutputFiles: number;
  readonly isotropicSpreadRatio: number;
  readonly estimatedVramMb: number;
  readonly cuts: readonly MultiCutFrustumManifestItem[];
  readonly summaryKo: string;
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
    readonly selectedProviderId: Asset3dProviderId | null;
    readonly selectedDisplayNameKo: string;
    readonly estimatedCostCredits: number;
    readonly fallbackRecommendationId: Asset3dProviderId | null;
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

const ALL_PASSES: readonly BatchRenderPassId[] = Object.freeze([
  "line-art",
  "cel-tone",
  "depth-linear",
  "normal-view",
  "object-id-mask",
]);

const SECRET_LEAK_PATTERNS: readonly RegExp[] = Object.freeze([
  /\b(?:sk|msy|tsk|api)_[A-Za-z0-9_-]{8,}\b/u,
  /\bBearer\s+[A-Za-z0-9._-]{12,}\b/u,
  /(?:API_KEY|SECRET_KEY|ACCESS_TOKEN)\s*[:=]\s*["']?[A-Za-z0-9_-]{8,}/iu,
]);

function roundTo(value: number, digits: number): number {
  const s = 10 ** digits;
  return Math.round(value * s) / s;
}

export function evaluateGlbForgeBudget(
  profileId: GlbForgeProfileId,
  metrics: GlbAssetMetricsInput,
): GlbForgeEvaluationResult {
  const profile = GLBFORGE_QUALITY_PROFILES[profileId];
  const prescriptions: GlbForgePrescription[] = [];

  if (metrics.triangleCount > profile.maxTriangles) {
    const ratio = roundTo(profile.maxTriangles / Math.max(1, metrics.triangleCount), 3);
    prescriptions.push({
      kind: "decimate",
      titleKo: "삼각형 데시메이션 축소",
      detailKo: `목표 ${profile.maxTriangles.toLocaleString("ko-KR")} 삼각형 이하로 맞추기 위해 유지 비율 ${Math.round(ratio * 100)}% 데시메이션 적용`,
      numericTarget: ratio,
    });
  }

  if (metrics.drawCalls > profile.maxDrawCalls || metrics.materialSlots > profile.maxMaterialSlots) {
    const mergeCount = Math.max(
      metrics.drawCalls - profile.maxDrawCalls,
      metrics.materialSlots - profile.maxMaterialSlots,
    );
    prescriptions.push({
      kind: "batch-materials",
      titleKo: "머티리얼 슬롯 배칭·아틀라스 병합",
      detailKo: `드로우콜(${metrics.drawCalls})·머티리얼(${metrics.materialSlots})을 상한 이하로 줄이기 위해 ${mergeCount}개 슬롯 통합`,
      numericTarget: profile.maxDrawCalls,
    });
  }

  if (metrics.maxTextureResPx > profile.maxTextureResPx) {
    prescriptions.push({
      kind: "downscale-texture",
      titleKo: "텍스처 해상도 다운스케일",
      detailKo: `최대 텍스처 ${metrics.maxTextureResPx}px를 ${profile.maxTextureResPx}px로 축소하고 KTX2/WebP 압축 적용`,
      numericTarget: profile.maxTextureResPx,
    });
  }

  if (metrics.fileSizeMb > profile.maxFileSizeMb) {
    prescriptions.push({
      kind: "compress-glb",
      titleKo: "GLB 메쉬옵트/드라코 용량 압축",
      detailKo: `현재 ${metrics.fileSizeMb.toFixed(1)}MB를 ${profile.maxFileSizeMb}MB 이하로 줄이기 위해 정점 양자화 압축 실행`,
      numericTarget: profile.maxFileSizeMb,
    });
  }

  if ((metrics.nonManifoldEdges ?? 0) > 0) {
    prescriptions.push({
      kind: "repair-manifold",
      titleKo: "비다양체 엣지 자동 수복",
      detailKo: `감지된 비다양체 엣지 ${metrics.nonManifoldEdges}건을 수밀 솔리드로 재봉합`,
      numericTarget: 0,
    });
  }

  const passed = prescriptions.length === 0;
  return {
    profile,
    passed,
    status: passed ? "pass" : "remediation-required",
    triangleUtilizationPct: roundTo((metrics.triangleCount / profile.maxTriangles) * 100, 1),
    drawCallUtilizationPct: roundTo((metrics.drawCalls / profile.maxDrawCalls) * 100, 1),
    fileSizeUtilizationPct: roundTo((metrics.fileSizeMb / profile.maxFileSizeMb) * 100, 1),
    prescriptions,
    summaryKo: passed
      ? `${profile.id} 예산 기준을 모두 통과했습니다.`
      : `${profile.id} 예산 초과 항목 ${prescriptions.length}건에 대한 자동 경량화 처방이 필요합니다.`,
  };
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

export function buildMultiCutBatchExtractionManifest(
  input: MultiCutBatchExtractionInput,
): MultiCutBatchExtractionManifest {
  const safeSceneId = input.sceneId.trim() || "scene-bg-01";
  const cutCount = Math.min(60, Math.max(1, Math.floor(input.cutCount)));
  const enabledPasses = input.enabledPasses.length > 0 ? input.enabledPasses : ALL_PASSES;
  const preset =
    VIEWPORT_ASPECT_PRESETS.find((p) => p.id === input.aspectPresetId) ?? VIEWPORT_ASPECT_PRESETS[2];

  const outlineContract = computeIsotropicOutlineContract({
    viewportWidth: preset.viewportWidth,
    viewportHeight: preset.viewportHeight,
    targetInkPx: input.targetInkPx,
  });

  const focalSequence = [28, 35, 50, 85, 40, 24] as const;
  const cuts: MultiCutFrustumManifestItem[] = [];
  for (let i = 0; i < cutCount; i += 1) {
    const cutIndex = i + 1;
    const cutTag = String(cutIndex).padStart(2, "0");
    const focalLengthMm = focalSequence[i % focalSequence.length] ?? 35;
    cuts.push({
      cutIndex,
      cameraId: `${safeSceneId}-cam-${cutTag}`,
      focalLengthMm,
      aspectPresetId: preset.id,
      isotropicOutlineFactor: outlineContract.unifiedThicknessFactor,
      outputFiles: enabledPasses.map((passId) => `${safeSceneId}_cut${cutTag}_${passId}.png`),
    });
  }

  const totalOutputFiles = cutCount * enabledPasses.length;
  // 1080p 기준 RGBA16F/8bit 멀티패스 타깃 메모리 추정(상주 버퍼 + 스트리밍 큐)
  const estimatedVramMb = roundTo(64 + enabledPasses.length * 28 + Math.min(cutCount, 12) * 4.5, 1);

  return {
    sceneId: safeSceneId,
    cutCount,
    enabledPasses,
    totalOutputFiles,
    isotropicSpreadRatio: outlineContract.isotropicSpreadRatio,
    estimatedVramMb,
    cuts,
    summaryKo: `1개 3D 씬에서 ${cutCount}컷 × ${enabledPasses.length}패스(총 ${totalOutputFiles}장)를 등방 ${outlineContract.isotropicSpreadRatio.toFixed(3)}× 규격으로 일괄 추출합니다.`,
  };
}

function isAdapterEligible(
  adapter: ProviderAdapterCapability,
  maxCreditBudget: number,
  requireAutoRig: boolean,
  requirePartSegmentation: boolean,
): { eligible: boolean; reasonKo: string } {
  if (adapter.localZeroCost) {
    if (requireAutoRig && !adapter.supportsAutoRig) {
      return { eligible: false, reasonKo: "로컬 파라메트릭 엔진은 자동 휴머노이드 리깅을 지원하지 않습니다." };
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

/**
 * 4단계 다중 3D 에셋 파이프라인을 통합 계획·평가한다.
 */
export function planAndEvaluate3dAssetPipeline(input: Pipeline3dPlanInput): Pipeline3dPlanResult {
  const adapters = input.adapters ?? DEFAULT_3D_PROVIDER_ADAPTERS;
  const localAdapter = adapters.find((a) => a.providerId === "blender-parametric");
  const safeQuadTarget = Math.min(25_000, Math.max(500, Math.floor(input.targetQuadCount)));

  let stage1: Pipeline3dPlanResult["stage1"];

  if (input.selectionMode !== "auto") {
    const requested = adapters.find((a) => a.providerId === input.selectionMode);
    if (!requested) {
      stage1 = {
        status: "fail-closed",
        selectedProviderId: null,
        selectedDisplayNameKo: "선택 불가",
        estimatedCostCredits: 0,
        fallbackRecommendationId: localAdapter ? "blender-parametric" : null,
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
        stage1 = {
          status: "fail-closed",
          selectedProviderId: null,
          selectedDisplayNameKo: "차단됨 (크레딧·자격·기능 조건 미달)",
          estimatedCostCredits: requested.estimatedCostCredits,
          fallbackRecommendationId:
            !requested.localZeroCost && localAdapter ? "blender-parametric" : null,
          reasonKo: `${check.reasonKo} 로컬 파라메트릭 엔진(크레딧 0원)으로 대체하거나 예산을 조정하세요.`,
        };
      }
    }
  } else {
    // 자동 선택: 요구 기능(리깅 > 파츠 분할 > 예산 0원 우선)에 맞춰 최적 어댑터 탐색
    const ordered: ProviderAdapterCapability[] = [...adapters].sort((a, b) => {
      if (input.maxCreditBudget <= 0) {
        return Number(b.localZeroCost) - Number(a.localZeroCost);
      }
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
        isAdapterEligible(
          a,
          input.maxCreditBudget,
          input.requireAutoRig,
          input.requirePartSegmentation,
        ).eligible,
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
    } else if (input.allowLocalParametricFallback && localAdapter) {
      stage1 = {
        status: "fallback-local",
        selectedProviderId: localAdapter.providerId,
        selectedDisplayNameKo: localAdapter.displayNameKo,
        estimatedCostCredits: 0,
        fallbackRecommendationId: "blender-parametric",
        reasonKo:
          "클라우드 크레딧 또는 자격 조건을 충족하는 어댑터가 없어 크레딧 0원 로컬 파라메트릭 엔진으로 안전 전환했습니다.",
      };
    } else {
      stage1 = {
        status: "fail-closed",
        selectedProviderId: null,
        selectedDisplayNameKo: "차단됨 (가용 공급자 없음)",
        estimatedCostCredits: 0,
        fallbackRecommendationId: localAdapter ? "blender-parametric" : null,
        reasonKo:
          "현재 예산·자격·기능 조건을 충족하는 3D 생성 어댑터가 없습니다(fail-closed). 로컬 파라메트릭 엔진 전환을 권장합니다.",
      };
    }
  }

  const partSegments = buildPartSegmentationManifest(input.assetKind);
  const stage3 = evaluateGlbForgeBudget(input.glbForgeProfileId, input.assetMetrics);
  const stage4 = buildMultiCutBatchExtractionManifest({
    sceneId: input.sceneId,
    cutCount: input.cutCount,
    aspectPresetId: input.aspectPresetId,
    targetInkPx: input.targetInkPx,
    enabledPasses: input.enabledPasses ?? ALL_PASSES,
  });

  const overallStatus: Pipeline3dPlanResult["overallStatus"] =
    stage1.status === "fail-closed"
      ? "fail-closed"
      : stage3.passed
        ? "ready"
        : "remediation-required";

  return {
    overallStatus,
    stage1,
    stage2: {
      targetQuadCount: safeQuadTarget,
      uvIslandMargin: 0.02,
      autoRigEnabled:
        input.assetKind === "character" &&
        (stage1.selectedProviderId === "meshy" || input.requireAutoRig),
      partSegments,
      compatiblePoseCount: input.assetKind === "character" ? WEBTOON_ESSENTIAL_30_POSES.length : 0,
    },
    stage3,
    stage4,
  };
}

/**
 * 직렬화된 파이프라인 매니페스트에 API 키·토큰·자격증명 문자열이 포함되지 않았는지 검증한다.
 */
export function assertManifestFreeOfSecrets(manifest: unknown): boolean {
  const serialized = JSON.stringify(manifest);
  for (const pattern of SECRET_LEAK_PATTERNS) {
    if (pattern.test(serialized)) {
      return false;
    }
  }
  return true;
}
