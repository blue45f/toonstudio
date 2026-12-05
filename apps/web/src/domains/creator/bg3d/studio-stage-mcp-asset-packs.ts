/**
 * 통합 3D 스테이지용 Tripo Studio H3.1/P2.0 · Meshy AI MCP 검증 실물 에셋 팩,
 * 휴머노이드 장착 소켓 규격 및 한국 웹툰 장르 원클릭 스타터 번들 카탈로그.
 *
 * 모든 에셋은 Meshopt + WebP 압축과 GLBForge(mobile-hero / desktop-hero 100점) 무결성 검증을 통과했으며,
 * 클릭 즉시 현재 3D 스테이지 바닥(Y=0)에 스폰된다.
 */
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";

export type StudioStagePropSocketSlot =
  | "rightHand"
  | "leftForearm"
  | "headCrown"
  | "headForehead"
  | "deskSurface";

export interface StudioStagePropSocketSpec {
  readonly slot: StudioStagePropSocketSlot;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly localOffsetMeters: readonly [number, number, number];
  readonly gripPitchDeg: number;
}

export interface StudioStageVerifiedMcpAssetEntry extends StudioStageActorCatalogEntry {
  readonly providerId: "tripo-3d" | "meshy-3d";
  readonly meshyTaskId?: string;
  readonly relativeDiskPath: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly triangles: number;
  readonly glbforgeScore: number;
  readonly rightsLicenseTier: "paid-api-commercial";
  readonly socketBinding?: StudioStagePropSocketSpec;
}

export const STUDIO_STAGE_TRIPO_SET_PACK: readonly StudioStageVerifiedMcpAssetEntry[] = Object.freeze([
  Object.freeze({
    id: "tripo-stage-convenience-store",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "tripo-3d",
    labelKo: "편의점 집기 세트",
    labelEn: "Modern Convenience Store",
    badgeKo: "Tripo H3.1 · 24k△",
    badgeEn: "Tripo H3.1 · 24k",
    assetUrl: "/models/tripo3d-mcp/tripo_h31_korean_convenience_store.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/tripo3d-mcp/tripo_h31_korean_convenience_store.glb",
    byteLength: 1669120,
    sha256: "b0dce15ee9b6ddaac15f33c0c566126ba67d10ac01af46123f1e2d22538ac324",
    triangles: 24000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
  }),
  Object.freeze({
    id: "tripo-stage-classroom-kit",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "tripo-3d",
    labelKo: "한국 교실 가구 세트",
    labelEn: "Korean Classroom Kit",
    badgeKo: "Tripo H3.1 · 24k△",
    badgeEn: "Tripo H3.1 · 24k",
    assetUrl: "/models/tripo3d-mcp/tripo_h31_korean_classroom_furniture_kit.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/tripo3d-mcp/tripo_h31_korean_classroom_furniture_kit.glb",
    byteLength: 1278248,
    sha256: "2b453f8a8d24770cf76a66d4f3d0e18f94db3f3948374a93e2dc22f780bf0d92",
    triangles: 23999,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
  }),
  Object.freeze({
    id: "tripo-stage-street-cafe",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "tripo-3d",
    labelKo: "거리 테라스 카페 세트",
    labelEn: "Street Cafe Quad Kit",
    badgeKo: "Tripo P2 Quad · 24k△",
    badgeEn: "Tripo P2 Quad",
    assetUrl: "/models/tripo3d-mcp/tripo_p2_quad_street_cafe_kit.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/tripo3d-mcp/tripo_p2_quad_street_cafe_kit.glb",
    byteLength: 166128,
    sha256: "3c0f8a45d52e6ef42284546cb3d94c6da191b87ff9e36717fdbd9c6ca57b5f66",
    triangles: 23999,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
  }),
  Object.freeze({
    id: "tripo-stage-rofan-courtyard",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "tripo-3d",
    labelKo: "로판 황궁 안뜰 세트",
    labelEn: "Palace Courtyard Kit",
    badgeKo: "Tripo H3.1 · 24k△",
    badgeEn: "Tripo H3.1 · 24k",
    assetUrl: "/models/tripo3d-mcp/tripo_h31_romance_fantasy_palace_courtyard.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/tripo3d-mcp/tripo_h31_romance_fantasy_palace_courtyard.glb",
    byteLength: 1576404,
    sha256: "912efa91db2c43143a5dfa383b0964ea0912daee82a8c5c503d62f219f96f2cc",
    triangles: 24000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
  }),
  Object.freeze({
    id: "tripo-stage-detective-office",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "tripo-3d",
    labelKo: "탐정 사무실 책상 세트",
    labelEn: "Detective Office Desk",
    badgeKo: "Tripo H3.1 · 25.6k△",
    badgeEn: "Tripo H3.1 · 25.6k",
    assetUrl: "/models/tripo3d-mcp/tripo_h31_detective_office_desk_kit.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/tripo3d-mcp/tripo_h31_detective_office_desk_kit.glb",
    byteLength: 1551716,
    sha256: "55dc1ff9b660849dc4b7c88248e639a6fc3470fbd39a600c5010276e585e4895",
    triangles: 25668,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
  }),
  Object.freeze({
    id: "tripo-stage-subway-turnstile",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "tripo-3d",
    labelKo: "지하철 개찰구 승강장",
    labelEn: "Subway Turnstile Kit",
    badgeKo: "Tripo H3.1 · 25k△",
    badgeEn: "Tripo H3.1 · 25k",
    assetUrl: "/models/tripo3d-mcp/tripo_h31_subway_turnstile_platform_kit.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/tripo3d-mcp/tripo_h31_subway_turnstile_platform_kit.glb",
    byteLength: 2033456,
    sha256: "96a3f7dd60ef3f311ad04998416405bec47e8672103a179785bb85226355b8bf",
    triangles: 24999,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
  }),
]);

export const STUDIO_STAGE_MESHY_PROP_PACK: readonly StudioStageVerifiedMcpAssetEntry[] = Object.freeze([
  Object.freeze({
    id: "meshy-prop-fantasy-longsword",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a23a98-7435-7023-9fec-1690d0d88eac",
    labelKo: "판타지 한손 장검",
    labelEn: "Fantasy Longsword",
    badgeKo: "Meshy · 7,793△ · 532KB",
    badgeEn: "Meshy · 7,793 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_fantasy_longsword.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_fantasy_longsword.glb",
    byteLength: 545104,
    sha256: "60c90ad04b4ee55779d92e9e5c456518bc1ace0dfbf953650047dd2f2c1a924f",
    triangles: 7793,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "rightHand",
      labelKo: "오른손 그립",
      labelEn: "Right-hand grip",
      localOffsetMeters: [0, 0.04, 0.02] as const,
      gripPitchDeg: -78,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-heater-shield",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a23a98-f599-75a0-9dda-44007fcfc2db",
    labelKo: "중세 기사 히터 실드",
    labelEn: "Medieval Heater Shield",
    badgeKo: "Meshy · 6,983△ · 800KB",
    badgeEn: "Meshy · 6,983 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_heater_shield.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_heater_shield.glb",
    byteLength: 819184,
    sha256: "b536abdf83dc6faf790fbbcb8d98829f3769095332ee07248d118d6ba12a6e79",
    triangles: 6983,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "leftForearm",
      labelKo: "왼팔 방패 마운트",
      labelEn: "Left-arm mount",
      localOffsetMeters: [-0.06, 0.02, 0.05] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-star-wand",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a23a98-b4c8-77c1-bcf2-55d3c7cf4f44",
    labelKo: "오각별 마법소녀 스태프",
    labelEn: "Star Magic Wand",
    badgeKo: "Meshy · 4,188△ · 497KB",
    badgeEn: "Meshy · 4,188 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_star_wand.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_star_wand.glb",
    byteLength: 509432,
    sha256: "18ee8971af9c63e072d7f03bfcb5f462fea120ebb2654593e521ea6cf570229b",
    triangles: 4188,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "rightHand",
      labelKo: "오른손 스태프",
      labelEn: "Right-hand wand",
      localOffsetMeters: [0, 0.06, 0.01] as const,
      gripPitchDeg: -82,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-open-laptop",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a23a98-b998-76e1-9f2b-2d31b769be85",
    labelKo: "오픈형 노트북 소품",
    labelEn: "Open Laptop Prop",
    badgeKo: "Meshy · 5,066△ · 229KB",
    badgeEn: "Meshy · 5,066 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_open_laptop.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_open_laptop.glb",
    byteLength: 234912,
    sha256: "3430fcc4cb2394655406f91450b35ec08a45c2d5dfb62ec3f1e8a44cedefb2e4",
    triangles: 5066,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "deskSurface",
      labelKo: "책상 상판 스냅",
      labelEn: "Desk-top snap",
      localOffsetMeters: [0, 0.74, 0] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-cat-ear-headband",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a23a99-6381-7079-a274-76c0bf8c848a",
    labelKo: "고양이귀 헤어밴드",
    labelEn: "Cat Ear Headband",
    badgeKo: "Meshy · 4,206△ · 128KB",
    badgeEn: "Meshy · 4,206 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_cat_ear_headband.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_cat_ear_headband.glb",
    byteLength: 130860,
    sha256: "09a68010232a670afc0033be6e3c40107a6f5e3c9d2c11fa0f22713390330af6",
    triangles: 4206,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "headCrown",
      labelKo: "정수리 밴드 소켓",
      labelEn: "Crown headband",
      localOffsetMeters: [0, 0.16, 0.01] as const,
      gripPitchDeg: 4,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-adventurer-goggles",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a23a99-de2c-74aa-9eb8-2a4c1c879ebb",
    labelKo: "모험가 고글 소품",
    labelEn: "Adventurer Goggles",
    badgeKo: "Meshy · 6,310△ · 300KB",
    badgeEn: "Meshy · 6,310 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_adventurer_goggles.glb",
    summaryKo: "Meshopt+WebP 압축 및 GLBForge 100점 무결성 검증을 통과한 3D 스테이지 에셋",
    summaryEn: "Meshopt+WebP compressed 3D stage asset verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_adventurer_goggles.glb",
    byteLength: 306740,
    sha256: "a48d8c896ef6eda859496e9199b7acc1b739e938c17be05d847a8012ec5cf9ff",
    triangles: 6310,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "headForehead",
      labelKo: "이마 고글 소켓",
      labelEn: "Forehead goggles",
      localOffsetMeters: [0, 0.09, 0.08] as const,
      gripPitchDeg: -8,
    }),
  }),
]);

export interface StudioStageGenreStarterBundle {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly assetIds: readonly string[];
}

/** 한국 웹툰 주요 장르별 Tripo 배경 1종 + Meshy 검증 소품 복합 스타터 번들. */
export const STUDIO_STAGE_GENRE_STARTER_BUNDLES: readonly StudioStageGenreStarterBundle[] = Object.freeze([
  Object.freeze({
    id: "rofan-knight-oath",
    labelKo: "로판 황궁 기사 서약",
    labelEn: "Palace Knight Oath",
    badgeKo: "황궁 + 장검·실드",
    badgeEn: "Courtyard + Sword/Shield",
    assetIds: [
      "tripo-stage-rofan-courtyard",
      "meshy-prop-fantasy-longsword",
      "meshy-prop-heater-shield",
    ],
  }),
  Object.freeze({
    id: "academy-magical-afterschool",
    labelKo: "학원 마법 방과후",
    labelEn: "Academy Magic Club",
    badgeKo: "교실 + 스태프·헤어밴드",
    badgeEn: "Classroom + Wand/Band",
    assetIds: [
      "tripo-stage-classroom-kit",
      "meshy-prop-star-wand",
      "meshy-prop-cat-ear-headband",
    ],
  }),
  Object.freeze({
    id: "noir-detective-nightshift",
    labelKo: "추리 누아르 야간 수사",
    labelEn: "Noir Detective Desk",
    badgeKo: "탐정 책상 + 노트북·고글",
    badgeEn: "Office + Laptop/Goggles",
    assetIds: [
      "tripo-stage-detective-office",
      "meshy-prop-open-laptop",
      "meshy-prop-adventurer-goggles",
    ],
  }),
  Object.freeze({
    id: "modern-cafe-creator",
    labelKo: "현대 테라스 작업 브런치",
    labelEn: "Terrace Cafe Laptop",
    badgeKo: "거리 카페 + 노트북",
    badgeEn: "Street Cafe + Laptop",
    assetIds: [
      "tripo-stage-street-cafe",
      "meshy-prop-open-laptop",
    ],
  }),
]);

/** 장르 스타터 번들 클릭 시 아직 배치되지 않은 검증 에셋만 추려 중복 없는 스폰 계획을 반환한다. */
export function resolveGenreStarterBundleSpawnPlan(
  bundleId: string,
  alreadySpawnedIds: readonly string[],
): readonly StudioStageVerifiedMcpAssetEntry[] {
  const bundle = STUDIO_STAGE_GENRE_STARTER_BUNDLES.find((entry) => entry.id === bundleId);
  if (!bundle) return [];
  const catalog = [...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_MESHY_PROP_PACK];
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  const existing = new Set(alreadySpawnedIds);
  const toSpawn: StudioStageVerifiedMcpAssetEntry[] = [];
  for (const id of bundle.assetIds) {
    if (existing.has(id)) continue;
    const found = byId.get(id);
    if (found) {
      toSpawn.push(found);
      existing.add(id);
    }
  }
  return Object.freeze(toSpawn);
}

export interface StudioStageCrossMcpQuickCard {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly zeroCreditTagKo: string;
  readonly summaryKo: string;
}

export const STUDIO_STAGE_CROSS_MCP_QUICK_CARDS: readonly StudioStageCrossMcpQuickCard[] = Object.freeze([
  {
    id: "multiview-character-rig",
    titleKo: "정면 원화 → 4면 시트(0cr) → 자동 리깅",
    titleEn: "0cr Multiview -> Meshy Rigged Character",
    zeroCreditTagKo: "Tripo 0cr 전처리 + Meshy 리깅",
    summaryKo: "정면 일러스트 1장을 0크레딧 멀티뷰로 확장 후 T-Pose 리깅 캐릭터로 직결",
  },
  {
    id: "scene-split-smart-props",
    titleKo: "복합 배경 시트 분리(0cr) → 경량 소품화",
    titleEn: "0cr Scene Split -> Smart Topology Props",
    zeroCreditTagKo: "Tripo 0cr 분할 + Meshy 5cr",
    summaryKo: "배경 콘셉트 시트에서 가구·소품을 분리해 저폴리곤 소품 메시로 즉시 배치",
  },
  {
    id: "parts-retopo-delight-retexture",
    titleKo: "파츠 분할·수밀 보수(0cr) → De-lit 리텍스처",
    titleEn: "Parts & 0cr Seal -> De-lit Retexture",
    zeroCreditTagKo: "최대 128파츠 + 웹툰 평탄 색감",
    summaryKo: "문짝·서랍·무기를 개별 가동 파츠로 나누고 그림자 없는 웹툰 알베도로 재도장",
  },
]);

export const STUDIO_STAGE_MOBILE_TRIANGLE_BUDGET = 150_000;

export interface StudioStageMcpBudgetSummary {
  readonly selectedCount: number;
  readonly totalTriangles: number;
  readonly totalKilobytes: number;
  readonly mobileUtilizationPercent: number;
  readonly grade: "optimal" | "balanced" | "heavy";
  readonly statusKo: string;
  readonly statusEn: string;
}

/** 통합 3D 스테이지에 소환된 Tripo·Meshy 에셋의 누적 폴리곤·용량 및 모바일 뷰포트 여유율을 계산한다. */
export function evaluateStudioStageMcpPackBudget(
  selectedIds: readonly string[],
): StudioStageMcpBudgetSummary {
  const catalog = [...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_MESHY_PROP_PACK];
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  let totalTriangles = 0;
  let totalBytes = 0;
  let selectedCount = 0;

  for (const id of selectedIds) {
    const found = byId.get(id);
    if (!found) continue;
    selectedCount += 1;
    totalTriangles += found.triangles;
    totalBytes += found.byteLength;
  }

  const totalKilobytes = Math.round(totalBytes / 1024);
  const mobileUtilizationPercent = Math.min(
    999,
    Math.round((totalTriangles / STUDIO_STAGE_MOBILE_TRIANGLE_BUDGET) * 100),
  );
  const grade: StudioStageMcpBudgetSummary["grade"] =
    mobileUtilizationPercent <= 45
      ? "optimal"
      : mobileUtilizationPercent <= 80
        ? "balanced"
        : "heavy";
  const gradeKo = grade === "optimal" ? "모바일 쾌적" : grade === "balanced" ? "표준 균형" : "고밀도 주의";
  const gradeEn = grade === "optimal" ? "Mobile smooth" : grade === "balanced" ? "Balanced" : "High density";

  return Object.freeze({
    selectedCount,
    totalTriangles,
    totalKilobytes,
    mobileUtilizationPercent,
    grade,
    statusKo:
      selectedCount === 0
        ? "에셋 선택 전 · 모바일 예산 150k△"
        : `${selectedCount}종 배치 · ${totalTriangles.toLocaleString("en-US")}△ · ${totalKilobytes.toLocaleString("en-US")}KB · ${gradeKo} (${mobileUtilizationPercent}%)`,
    statusEn:
      selectedCount === 0
        ? "No pack spawned · 150k tris budget"
        : `${selectedCount} spawned · ${totalTriangles.toLocaleString("en-US")} tris · ${totalKilobytes.toLocaleString("en-US")}KB · ${gradeEn} (${mobileUtilizationPercent}%)`,
  });
}
