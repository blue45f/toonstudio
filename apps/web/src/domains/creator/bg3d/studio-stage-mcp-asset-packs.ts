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
  | "deskSurface"
  | "floorSnap";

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
  Object.freeze({
    id: "meshy-prop-atelier-desk-lamp",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a24afb-a60c-770f-85cf-65b2d061363f",
    labelKo: "아틀리에 황동 데스크 램프",
    labelEn: "Atelier Brass Desk Lamp",
    badgeKo: "Meshy · 12,000△ · 2.0MB",
    badgeEn: "Meshy · 12,000 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_atelier_desk_lamp.glb",
    summaryKo: "황동 관절 암과 크림 세라믹 갓으로 구성해 작업실 책상 컷에 바로 올리는 GLBForge 100점 소품",
    summaryEn: "Warm brass and cream ceramic architect desk lamp verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_atelier_desk_lamp.glb",
    byteLength: 2051168,
    sha256: "3de04ce3b5b3e4cae42aceb435cfdea121363ab88111c100bbcf760485082fd5",
    triangles: 12000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "deskSurface",
      labelKo: "작업 책상 상판 스냅",
      labelEn: "Studio desk snap",
      localOffsetMeters: [0.32, 0.74, -0.18] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-cafe-espresso-machine",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a24afb-ae62-7586-b47d-6bd41161eb10",
    labelKo: "레트로 카페 에스프레소 머신",
    labelEn: "Retro Cafe Espresso Machine",
    badgeKo: "Meshy · 14,000△ · 2.2MB",
    badgeEn: "Meshy · 14,000 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_cafe_espresso_machine.glb",
    summaryKo: "브러시드 스틸·황동 포인트와 듀얼 포터필터를 갖춘 로맨스·일상 카페 배경용 GLBForge 100점 소품",
    summaryEn: "Retro stainless and brushed brass cafe espresso machine verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_cafe_espresso_machine.glb",
    byteLength: 2316588,
    sha256: "17abc2cf508954d4cfc3d51a0a808a111c0c03273e610012b23e7a26f1c226e9",
    triangles: 14000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "deskSurface",
      labelKo: "카페 바 상판 스냅",
      labelEn: "Cafe bar snap",
      localOffsetMeters: [-0.28, 0.9, -0.12] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-korean-school-desk",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a24b0b-b238-7106-9726-4afb0aba4512",
    labelKo: "한국 교실 학생 책상",
    labelEn: "Korean School Desk",
    badgeKo: "Meshy · 12,000△ · 2.7MB",
    badgeEn: "Meshy · 12,000 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_korean_school_desk.glb",
    summaryKo: "자작나무 상판·스틸 프레임·측면 책가방 걸이를 갖춘 한국 학원물 교실 컷용 GLBForge 100점 소품",
    summaryEn: "Korean high-school wooden student desk with steel frame and bag hook verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_korean_school_desk.glb",
    byteLength: 2791944,
    sha256: "81cb7bd1293b025fd35e0b6187977f2d1ca47cf0e614c9147b3896d916f096eb",
    triangles: 12000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "floorSnap",
      labelKo: "교실 바닥 스냅",
      labelEn: "Classroom floor snap",
      localOffsetMeters: [0, 0, 0] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-fantasy-grimoire",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a24b0b-ba2a-74a8-91b6-823a40ded476",
    labelKo: "판타지 마도서 고서",
    labelEn: "Fantasy Grimoire",
    badgeKo: "Meshy · 10,000△ · 3.8MB",
    badgeEn: "Meshy · 10,000 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_fantasy_grimoire.glb",
    summaryKo: "황동 모서리 장식과 양각 문양을 담은 로판·판타지 서재 책상 배치용 GLBForge 100점 소품",
    summaryEn: "Ornate leather-bound fantasy grimoire with brass clasps resting flat, verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_fantasy_grimoire.glb",
    byteLength: 4006948,
    sha256: "9ac5db988469109f48967f5d19e94d0086df12ae9146ee9c3bfc59cb66506e2b",
    triangles: 10000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "deskSurface",
      labelKo: "서재 책상 상판 스냅",
      labelEn: "Study desk snap",
      localOffsetMeters: [-0.22, 0.74, 0.08] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-street-vending-machine",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a24b0b-c368-71bb-852a-6e550907de51",
    labelKo: "거리 음료 자판기",
    labelEn: "Street Vending Machine",
    badgeKo: "Meshy · 14,000△ · 3.3MB",
    badgeEn: "Meshy · 14,000 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_street_vending_machine.glb",
    summaryKo: "진열 쇼케이스와 하단 배출구를 갖춘 한국 현대 일상·도심 골목 컷용 GLBForge 100점 소품",
    summaryEn: "Stylized Korean urban street beverage vending machine with display window verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_street_vending_machine.glb",
    byteLength: 3439468,
    sha256: "c57eddb516d9aa04b7a7f47b712a7b4bd5f87dfd73e533c9259c12b91498f780",
    triangles: 14000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "floorSnap",
      labelKo: "도심 보도 바닥 스냅",
      labelEn: "Street floor snap",
      localOffsetMeters: [0, 0, -0.45] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-classroom-chair",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a24b36-9a9c-7538-8fe9-a3cef144cd1a",
    labelKo: "한국 교실 학생 의자",
    labelEn: "Korean Classroom Chair",
    badgeKo: "Meshy · 12,000△ · 2.5MB",
    badgeEn: "Meshy · 12,000 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_classroom_chair.glb",
    summaryKo: "자작나무 합판 좌판·등받이와 강철 4족 프레임을 갖춰 학생 책상과 짝을 이루는 GLBForge 100점 소품",
    summaryEn: "Korean high-school wooden student chair with tubular steel four-leg frame verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_classroom_chair.glb",
    byteLength: 2620244,
    sha256: "409be72576adac9ccfc63a491172de8d4279ee69fa604468bff7889fd606a09b",
    triangles: 12000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "floorSnap",
      labelKo: "교실 의자 바닥 스냅",
      labelEn: "Classroom chair floor snap",
      localOffsetMeters: [0, 0, 0.42] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-cafe-cake-display",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a24b36-6761-7566-bbb1-db9537384f90",
    labelKo: "부티크 카페 케이크 쇼케이스",
    labelEn: "Cafe Cake Showcase",
    badgeKo: "Meshy · 20,000△ · 3.3MB",
    badgeEn: "Meshy · 20,000 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_cafe_cake_display.glb",
    summaryKo: "월넛 우드·황동 테두리 유리 진열장에 미니 케이크와 타르트를 담은 카페 배경용 GLBForge 100점 소품",
    summaryEn: "Korean boutique cafe glass dessert showcase counter with walnut wood and brass trim verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_cafe_cake_display.glb",
    byteLength: 3445396,
    sha256: "9b043878ecdcad2d4a8d483f20ec404ebe3dab877274c6f5e06cec55a94fbc1b",
    triangles: 20000,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "floorSnap",
      labelKo: "카페 카운터 바닥 스냅",
      labelEn: "Cafe counter floor snap",
      localOffsetMeters: [0.65, 0, -0.2] as const,
      gripPitchDeg: 0,
    }),
  }),
  Object.freeze({
    id: "meshy-prop-smartphone-tripod",
    kind: "stage-prop",
    defaultHeightMeters: null,
    providerId: "meshy-3d",
    meshyTaskId: "01a24b36-6f17-7714-ba1b-3c2189058f86",
    labelKo: "탁상 스마트폰 미니 삼각대",
    labelEn: "Desk Smartphone Tripod",
    badgeKo: "Meshy · 10,500△ · 2.0MB",
    badgeEn: "Meshy · 10,500 tris",
    assetUrl: "/models/meshy-mcp/meshy_webtoon_smartphone_tripod.glb",
    summaryKo: "무광 차콜 3단 미니 삼각대와 황동 볼헤드·스마트폰 거치대를 갖춘 일상·작업실 책상용 GLBForge 100점 소품",
    summaryEn: "Modern creator desk mini smartphone tripod stand with brass ballhead verified at 100/100 GLBForge score",
    relativeDiskPath: "apps/web/public/models/meshy-mcp/meshy_webtoon_smartphone_tripod.glb",
    byteLength: 2086420,
    sha256: "a61c38277d467da6c933d44ee078f06da94ecd0e13d28e61af8f3dde3b434836",
    triangles: 10500,
    glbforgeScore: 100,
    rightsLicenseTier: "paid-api-commercial",
    socketBinding: Object.freeze({
      slot: "deskSurface",
      labelKo: "촬영 데스크 상판 스냅",
      labelEn: "Creator desk snap",
      localOffsetMeters: [-0.26, 0.74, -0.14] as const,
      gripPitchDeg: 0,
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
    badgeKo: "교실 + 책걸상·스태프·밴드",
    badgeEn: "Classroom + Desk/Chair/Wand",
    assetIds: [
      "tripo-stage-classroom-kit",
      "meshy-prop-korean-school-desk",
      "meshy-prop-classroom-chair",
      "meshy-prop-star-wand",
      "meshy-prop-cat-ear-headband",
    ],
  }),
  Object.freeze({
    id: "noir-detective-nightshift",
    labelKo: "추리 누아르 야간 수사",
    labelEn: "Noir Detective Desk",
    badgeKo: "탐정 책상 + 램프·노트북·고글",
    badgeEn: "Office + Lamp/Laptop/Goggles",
    assetIds: [
      "tripo-stage-detective-office",
      "meshy-prop-atelier-desk-lamp",
      "meshy-prop-open-laptop",
      "meshy-prop-adventurer-goggles",
    ],
  }),
  Object.freeze({
    id: "modern-cafe-creator",
    labelKo: "현대 테라스 작업 브런치",
    labelEn: "Terrace Cafe Bar",
    badgeKo: "거리 카페 + 에스프레소·노트북",
    badgeEn: "Street Cafe + Espresso/Laptop",
    assetIds: [
      "tripo-stage-street-cafe",
      "meshy-prop-cafe-espresso-machine",
      "meshy-prop-open-laptop",
    ],
  }),
  Object.freeze({
    id: "urban-night-commute",
    labelKo: "도심 심야 귀가 골목",
    labelEn: "Urban Late-Night Street",
    badgeKo: "편의점 + 거리 음료 자판기",
    badgeEn: "Store + Vending Machine",
    assetIds: [
      "tripo-stage-convenience-store",
      "meshy-prop-street-vending-machine",
    ],
  }),
  Object.freeze({
    id: "rofan-arcane-archive",
    labelKo: "로판 고서 마법 서재",
    labelEn: "Arcane Grimoire Study",
    badgeKo: "황궁 + 마도서·황동 램프",
    badgeEn: "Palace + Grimoire/Lamp",
    assetIds: [
      "tripo-stage-rofan-courtyard",
      "meshy-prop-fantasy-grimoire",
      "meshy-prop-atelier-desk-lamp",
    ],
  }),
  Object.freeze({
    id: "boutique-dessert-cafe",
    labelKo: "부티크 디저트 카페",
    labelEn: "Boutique Dessert Cafe",
    badgeKo: "거리 카페 + 케이크 쇼케이스·에스프레소",
    badgeEn: "Street Cafe + Cake/Espresso",
    assetIds: [
      "tripo-stage-street-cafe",
      "meshy-prop-cafe-cake-display",
      "meshy-prop-cafe-espresso-machine",
    ],
  }),
  Object.freeze({
    id: "creator-studio-desk",
    labelKo: "일상 작업실 촬영 데스크",
    labelEn: "Creator Desk Studio",
    badgeKo: "교실 세트 + 책걸상·삼각대·노트북",
    badgeEn: "Classroom + Desk/Chair/Tripod",
    assetIds: [
      "tripo-stage-classroom-kit",
      "meshy-prop-korean-school-desk",
      "meshy-prop-classroom-chair",
      "meshy-prop-smartphone-tripod",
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
