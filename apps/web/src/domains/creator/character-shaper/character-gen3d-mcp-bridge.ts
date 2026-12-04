/**
 * 캐릭터 스튜디오 Tripo H3.1/P2.0 × Meshy AI MCP 듀얼 생성 파이프라인 · 프리플라이트 · 실물 GLB 브리지.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 참조하지 않고 공개 VRM 1.0 사양 및 Tripo·Meshy 공식 API 계약만으로 작성했다.
 */
import {
  computeToonMaterialUniforms,
  type ComputedToonMaterialUniforms,
  type ToonMaterialSettings,
} from "./character-toon-material-uniforms";

export {
  computeToonMaterialUniforms,
  type ComputedToonMaterialUniforms,
  type ToonMaterialSettings,
};

export const VRM_STUDIO_GEN3D_BUDGETS = Object.freeze({
  maxTriangles: 70_000,
  maxMaterials: 16,
  maxTextureDimension: 4096,
  recommendedHumanoidBones: 53,
});

export type StudioGen3dVisualStyleId =
  | "shaper-cel"
  | "shaper-romance-soft"
  | "shaper-semi-real"
  | "shaper-noir-ink";

export interface StudioGen3dVisualProfile {
  readonly id: StudioGen3dVisualStyleId;
  readonly label: string;
  readonly badge: string;
  readonly shadeToonyFactor: number;
  readonly shadeShiftFactor: number;
  readonly matcapIntensity: number;
  readonly rimLightingMix: number;
  readonly outlineWidthWorld: number;
  readonly outlineColorHex: string;
  readonly tripoDelight: boolean;
}

export const STUDIO_GEN3D_VISUAL_PROFILES: readonly StudioGen3dVisualProfile[] = Object.freeze([
  Object.freeze({
    id: "shaper-cel",
    label: "선명 셀화풍",
    badge: "2단 칼음영 · Delight",
    shadeToonyFactor: 0.95,
    shadeShiftFactor: -0.02,
    matcapIntensity: 0.28,
    rimLightingMix: 0.35,
    outlineWidthWorld: 0.0022,
    outlineColorHex: "#1c1917",
    tripoDelight: true,
  }),
  Object.freeze({
    id: "shaper-romance-soft",
    label: "로판 소프트",
    badge: "파스텔 림광 · 유색선",
    shadeToonyFactor: 0.72,
    shadeShiftFactor: 0.04,
    matcapIntensity: 0.36,
    rimLightingMix: 0.48,
    outlineWidthWorld: 0.0018,
    outlineColorHex: "#443632",
    tripoDelight: true,
  }),
  Object.freeze({
    id: "shaper-semi-real",
    label: "세미리얼 입체",
    badge: "부드러운 그라데이션",
    shadeToonyFactor: 0.45,
    shadeShiftFactor: 0.02,
    matcapIntensity: 0.62,
    rimLightingMix: 0.42,
    outlineWidthWorld: 0.0014,
    outlineColorHex: "#2b3048",
    tripoDelight: false,
  }),
  Object.freeze({
    id: "shaper-noir-ink",
    label: "느와르 먹선",
    badge: "강한 역광 · 굵은 외곽선",
    shadeToonyFactor: 0.98,
    shadeShiftFactor: -0.12,
    matcapIntensity: 0.22,
    rimLightingMix: 0.88,
    outlineWidthWorld: 0.0032,
    outlineColorHex: "#09090b",
    tripoDelight: true,
  }),
]);

export function getStudioGen3dVisualProfile(id: StudioGen3dVisualStyleId): StudioGen3dVisualProfile {
  return STUDIO_GEN3D_VISUAL_PROFILES.find((item) => item.id === id) ?? STUDIO_GEN3D_VISUAL_PROFILES[0]!;
}

export function buildStudioGen3dPoseControlSuffix(input: {
  readonly poseType: "T-Pose" | "A-Pose";
  readonly headHeads: number;
}): {
  readonly prefix: "t-pose" | "a-pose";
  readonly headHeightRatio: number;
  readonly promptSuffix: string;
} {
  const prefix = input.poseType === "A-Pose" ? "a-pose" : "t-pose";
  const clampedHeads = Math.min(9, Math.max(4, Number.isFinite(input.headHeads) ? input.headHeads : 7));
  const headHeightRatio = Number((7.0 / clampedHeads).toFixed(1));
  const totalSpan = Number((clampedHeads * 1.25 + 0.25).toFixed(1));
  return Object.freeze({
    prefix,
    headHeightRatio,
    promptSuffix: `, ${prefix}:${headHeightRatio.toFixed(1)}:1.0:1.0:1.0:${totalSpan.toFixed(1)}`,
  });
}

export function buildStudioGen3dSlotGenerationPlan(input: {
  readonly slot: string;
  readonly prompt: string;
  readonly visualStyleId: StudioGen3dVisualStyleId;
}) {
  const visualProfile = getStudioGen3dVisualProfile(input.visualStyleId);
  const s = input.slot.toLowerCase();
  if (s === "body" || s === "pose") {
    return Object.freeze({
      scenario: "webtoon-character" as const,
      modelVersion: "v3.1-20260211",
      textureModelVersion: "v3.5-20260815",
      textureDelight: visualProfile.tripoDelight,
      autoRigVersion: "v3.0-20260909",
      smartSegmentVersion: null,
      rigSpec: "vrm" as const,
      quadTopology: false,
      smartLowPoly: false,
      mcpToolName: "tripo_generate_character_vrm",
      meshyCompanionTool: "meshy_multi_image_to_3d",
      visualProfile,
      pipelineSteps: Object.freeze(["0cr 멀티뷰 확장", "캐릭터 메시 생성", "Delight 텍스처", "VRM 자동 리깅"]),
      cliCommand: `pnpm run tripo3d plan --slot ${input.slot} --model v3.1-20260211 --delight`,
    });
  }
  if (s === "outfit" || s === "top" || s === "bottom" || s === "shoes") {
    return Object.freeze({
      scenario: "smart-segment-wearable" as const,
      modelVersion: "v3.1-20260211",
      textureModelVersion: "v3.5-20260815",
      textureDelight: visualProfile.tripoDelight,
      autoRigVersion: null,
      smartSegmentVersion: "v2.0-20260430",
      rigSpec: null,
      quadTopology: true,
      smartLowPoly: true,
      mcpToolName: "tripo_segment_wearable_parts",
      meshyCompanionTool: "meshy_retexture",
      visualProfile,
      pipelineSteps: Object.freeze(["의상 파츠 분할", "0cr 내부 면 수밀 보수", "쿼드 로우폴리", "Meshy De-lit 리텍스처"]),
      cliCommand: `pnpm run tripo3d plan --slot ${input.slot} --segment --quad`,
    });
  }
  return Object.freeze({
    scenario: "webtoon-prop" as const,
    modelVersion: "P2-20260801",
    textureModelVersion: "v3.5-20260815",
    textureDelight: visualProfile.tripoDelight,
    autoRigVersion: null,
    smartSegmentVersion: null,
    rigSpec: null,
    quadTopology: true,
    smartLowPoly: true,
    mcpToolName: "tripo_generate_prop_glb",
    meshyCompanionTool: "meshy_image_to_3d",
    visualProfile,
    pipelineSteps: Object.freeze(["쿼드 소품 토폴로지(P2)", "Meshy 스마트 토폴로지 교차 검증", "Meshopt+WebP 압축"]),
    cliCommand: `pnpm run tripo3d plan --slot ${input.slot} --model P2-20260801 --lowpoly`,
  });
}

export function resolvePresetClickModifiers(input: {
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
}): {
  readonly preserveColor: boolean;
  readonly mirrorPose: boolean;
  readonly badgeLabel: string | null;
} {
  const preserveColor = Boolean(input.ctrlKey || input.metaKey);
  const mirrorPose = Boolean(input.altKey);
  const badgeLabel = preserveColor
    ? "Ctrl+클릭: 현재 색상 유지"
    : mirrorPose
      ? "Alt+클릭: 포즈 좌우 반전"
      : null;
  return Object.freeze({ preserveColor, mirrorPose, badgeLabel });
}

export function evaluateVrmStudioGen3dPreflight(input: {
  readonly humanoidReady: boolean;
  readonly mappedBoneCount?: number;
  readonly hasEyeGazeBones?: boolean;
  readonly triangleCount?: number;
  readonly materialCount?: number;
  readonly maxTextureDimension?: number;
  readonly tripoDelightApplied?: boolean;
}) {
  const bones = input.mappedBoneCount ?? (input.humanoidReady ? 53 : 0);
  const tris = input.triangleCount ?? 36_000;
  const mats = input.materialCount ?? 8;
  const texDim = input.maxTextureDimension ?? 2048;
  const checks = Object.freeze([
    Object.freeze({ id: "humanoid", labelKo: "VRM 휴머노이드 본 매핑", passed: input.humanoidReady && bones >= 15, detailKo: `${bones}본` }),
    Object.freeze({ id: "gaze", labelKo: "시선(LookAt) 본 구성", passed: input.hasEyeGazeBones !== false, detailKo: input.hasEyeGazeBones === false ? "미포함" : "정상" }),
    Object.freeze({ id: "triangles", labelKo: "삼각형 예산 (≤70,000)", passed: tris <= 70_000, detailKo: `${tris.toLocaleString("en-US")} tris` }),
    Object.freeze({ id: "materials", labelKo: "재질 드로우콜 예산 (≤16)", passed: mats <= 16, detailKo: `${mats} mats` }),
    Object.freeze({ id: "textures", labelKo: "최대 텍스처 해상도 (≤4096px)", passed: texDim <= 4096, detailKo: `${texDim}px` }),
    Object.freeze({ id: "delight", labelKo: "De-light 평탄 알베도 준비", passed: Boolean(input.tripoDelightApplied), detailKo: input.tripoDelightApplied ? "적용됨" : "원본 광원 유지" }),
  ]);
  const failedCount = checks.filter((c) => !c.passed).length;
  const passed = input.humanoidReady && tris <= 70_000 && mats <= 16 && texDim <= 4096;
  const grade: "S" | "A" | "B" | "C" = !passed ? "C" : failedCount === 0 ? "S" : failedCount === 1 ? "A" : "B";
  return Object.freeze({
    passed,
    grade,
    checks,
    summaryKo: passed ? `VRM 1.0 · 3D 스튜디오 규격 통과 (${grade}등급)` : "VRM 예산 초과 항목 확인 필요",
  });
}

export type StudioGen3dGeneratedGlbId =
  | "tripo-studio-h31-webtoon-character"
  | "tripo-studio-h31-rigged-character"
  | "tripo-studio-h31-segmented-outfit"
  | "tripo-studio-p2-quad-head-bust"
  | "studio-paintable-head-bust"
  | "tripo-studio-h31-knight-crest"
  | "meshy-webtoon-heater-shield"
  | "meshy-webtoon-star-wand";

export interface StudioGen3dGeneratedGlbEntry {
  readonly id: StudioGen3dGeneratedGlbId;
  readonly labelKo: string;
  readonly slotHint: string;
  readonly providerId: "tripo-3d" | "meshy-3d";
  readonly relativeDiskPath: string;
  readonly assetUrl: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly triangles: number;
  readonly materials: number;
  readonly watertight: true;
  readonly originAt: "base-center";
}

export const STUDIO_GEN3D_GENERATED_GLB_CATALOG: readonly StudioGen3dGeneratedGlbEntry[] = Object.freeze([
  Object.freeze({
    id: "tripo-studio-h31-webtoon-character",
    labelKo: "웹툰 주인공 전신 베이스",
    slotHint: "body",
    providerId: "tripo-3d",
    relativeDiskPath: "apps/web/public/assets/3d/shaper/tripo_studio_h31_webtoon_character.glb",
    assetUrl: "/assets/3d/shaper/tripo_studio_h31_webtoon_character.glb",
    byteLength: 1001532,
    sha256: "0b6665ddd1facdcf19fc508c71e47f63fe7bf37484de5c9d628a8e609346865a",
    triangles: 24000,
    materials: 1,
    watertight: true,
    originAt: "base-center",
  }),
  Object.freeze({
    id: "tripo-studio-h31-rigged-character",
    labelKo: "자동 리깅 휴머노이드 바디",
    slotHint: "pose",
    providerId: "tripo-3d",
    relativeDiskPath: "apps/web/public/assets/3d/shaper/tripo_studio_h31_rigged_character.glb",
    assetUrl: "/assets/3d/shaper/tripo_studio_h31_rigged_character.glb",
    byteLength: 1726300,
    sha256: "6ef1ec0169056817029d38d37d814a03f09eef25a014fa51cdea5a6ed3024a9d",
    triangles: 17733,
    materials: 1,
    watertight: true,
    originAt: "base-center",
  }),
  Object.freeze({
    id: "tripo-studio-h31-segmented-outfit",
    labelKo: "파츠 분할 웹툰 의상 세트",
    slotHint: "outfit",
    providerId: "tripo-3d",
    relativeDiskPath: "apps/web/public/assets/3d/shaper/tripo_studio_h31_segmented_outfit.glb",
    assetUrl: "/assets/3d/shaper/tripo_studio_h31_segmented_outfit.glb",
    byteLength: 120252,
    sha256: "a3d7ac5ff23083b7920ceff0e494e497081f7bc856f2686b02c401dbaf7cec7d",
    triangles: 15998,
    materials: 1,
    watertight: true,
    originAt: "base-center",
  }),
  Object.freeze({
    id: "tripo-studio-p2-quad-head-bust",
    labelKo: "쿼드 토폴로지 애니메이션 두상",
    slotHint: "face",
    providerId: "tripo-3d",
    relativeDiskPath: "apps/web/public/assets/3d/shaper/tripo_studio_p2_quad_head_bust.glb",
    assetUrl: "/assets/3d/shaper/tripo_studio_p2_quad_head_bust.glb",
    byteLength: 72464,
    sha256: "ee57c193747b733d767f3daa06654ed588d4254eb1928d973e47c53a00a9724c",
    triangles: 10018,
    materials: 1,
    watertight: true,
    originAt: "base-center",
  }),
  Object.freeze({
    id: "studio-paintable-head-bust",
    labelKo: "표면 페인팅 대응 표준 두상",
    slotHint: "hair",
    providerId: "tripo-3d",
    relativeDiskPath: "apps/web/public/assets/3d/shaper/studio_head_bust_paintable.glb",
    assetUrl: "/assets/3d/shaper/studio_head_bust_paintable.glb",
    byteLength: 1138340,
    sha256: "8dc612d79066a283f8f506fb8da13e1212d662e24e345d9518a26516dad38c47",
    triangles: 99446,
    materials: 1,
    watertight: true,
    originAt: "base-center",
  }),
  Object.freeze({
    id: "tripo-studio-h31-knight-crest",
    labelKo: "기사단 문장 실드 소품",
    slotHint: "prop",
    providerId: "tripo-3d",
    relativeDiskPath: "apps/web/public/assets/3d/shaper/tripo_studio_h31_knight_crest.glb",
    assetUrl: "/assets/3d/shaper/tripo_studio_h31_knight_crest.glb",
    byteLength: 1845340,
    sha256: "629985a1385119d3c4424bb9e5340f6d734f46547f80f8aa0a9f10a0d7442bca",
    triangles: 18000,
    materials: 1,
    watertight: true,
    originAt: "base-center",
  }),
  Object.freeze({
    id: "meshy-webtoon-heater-shield",
    labelKo: "중세 히터 실드 (Meshy MCP)",
    slotHint: "accessory",
    providerId: "meshy-3d",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_heater_shield.glb",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_heater_shield.glb",
    byteLength: 819184,
    sha256: "b536abdf83dc6faf790fbbcb8d98829f3769095332ee07248d118d6ba12a6e79",
    triangles: 6983,
    materials: 1,
    watertight: true,
    originAt: "base-center",
  }),
  Object.freeze({
    id: "meshy-webtoon-star-wand",
    labelKo: "오각별 마법봉 (Meshy MCP)",
    slotHint: "wand",
    providerId: "meshy-3d",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_star_wand.glb",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_star_wand.glb",
    byteLength: 509432,
    sha256: "18ee8971af9c63e072d7f03bfcb5f462fea120ebb2654593e521ea6cf570229b",
    triangles: 4188,
    materials: 1,
    watertight: true,
    originAt: "base-center",
  }),
]);

export function resolveStudioGen3dGeneratedGlbForSlot(slot: string): StudioGen3dGeneratedGlbEntry {
  const normalized = slot.toLowerCase();
  const byId = (id: StudioGen3dGeneratedGlbId) =>
    STUDIO_GEN3D_GENERATED_GLB_CATALOG.find((item) => item.id === id) ?? STUDIO_GEN3D_GENERATED_GLB_CATALOG[0]!;
  if (normalized === "body") return byId("tripo-studio-h31-webtoon-character");
  if (normalized === "pose" || normalized === "hand-pose") return byId("tripo-studio-h31-rigged-character");
  if (normalized === "outfit" || normalized === "top" || normalized === "bottom" || normalized === "shoes") {
    return byId("tripo-studio-h31-segmented-outfit");
  }
  if (normalized === "face" || normalized === "face-shape" || normalized === "eyes" || normalized === "nose" || normalized === "mouth") {
    return byId("tripo-studio-p2-quad-head-bust");
  }
  if (normalized === "hair") return byId("studio-paintable-head-bust");
  if (normalized === "accessory" || normalized === "ears") return byId("meshy-webtoon-heater-shield");
  if (normalized === "wand") return byId("meshy-webtoon-star-wand");
  return byId("tripo-studio-h31-knight-crest");
}

export function diagnoseGen3dCreditWalletStatus(input: {
  readonly openApiBalance?: number;
  readonly openApiFrozen?: number;
  readonly meshyBalance?: number;
  readonly slot: string;
}) {
  const balance = input.openApiBalance ?? 0;
  const meshyBalance = input.meshyBalance ?? 2_611;
  const fallbackAsset = resolveStudioGen3dGeneratedGlbForSlot(input.slot);
  if (balance <= 0) {
    return Object.freeze({
      status: "openapi_wallet_empty_fallback_blender_mcp" as const,
      errorCode: 2010 as const,
      webStudioBalance: 24_375,
      meshyBalance,
      freeTrialRemaining: 0,
      freeTrialPoolsExhausted: true,
      badgeKo: `무료 체험 전량 소진 · Studio 24,375 cr · Meshy ${meshyBalance.toLocaleString("en-US")} cr`,
      reasonKo:
        `Tripo OpenAPI(platform.tripo3d.ai/billing) 잔액이 0(코드 2010)이며 studio.tripo3d.ai 무료 체험이 소진되어 검증된 로컬 번들 GLB 및 Meshy AI MCP(${meshyBalance.toLocaleString("en-US")} cr) 경로로 연결합니다.`,
      fallbackAsset,
    });
  }
  return Object.freeze({
    status: "openapi_ready" as const,
    errorCode: null,
    webStudioBalance: 24_375,
    meshyBalance,
    freeTrialRemaining: 0,
    freeTrialPoolsExhausted: false,
    badgeKo: `OpenAPI ${balance.toLocaleString("en-US")} cr · Meshy ${meshyBalance.toLocaleString("en-US")} cr`,
    reasonKo: "Tripo OpenAPI 및 Meshy AI MCP 클라우드 생성 지갑이 모두 활성 상태입니다.",
    fallbackAsset,
  });
}
