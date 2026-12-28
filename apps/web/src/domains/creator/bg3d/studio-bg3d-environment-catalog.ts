/**
 * Curated environment catalog for Studio BG3D.
 *
 * Original CC0 scenes and explicitly licensed provider-generated scenes share the same immutable
 * deployment metadata. Runtime bytes still pass through the same SHA-256,
 * GLB structure, device-budget, and Three.js admission path as a user-imported model.
 */

import riverside from "../../../../public/assets/3d/environments/riverside-v2/manifest.json";
import boatyard from "../../../../public/assets/3d/environments/boatyard-v1/manifest.json";
import coast from "../../../../public/assets/3d/environments/coast-v1/manifest.json";
import specimenRoom from "../../../../public/assets/3d/environments/specimen-v1/manifest.json";
import glasshouse from "../../../../public/assets/3d/environments/glasshouse-v1/manifest.json";
import refinedV6Manifest from "../../../../public/assets/3d/environments/refined-v6/manifest.json";
import refinedV6RenderPassesReport from "../../../../public/assets/3d/environments/refined-v6/render-passes-report.json";
import webtoonV7Manifest from "../../../../public/assets/3d/environments/webtoon-v7/manifest.json";
import authoredV1Manifest from "../../../../public/assets/3d/environments/authored-v1/manifest.json";
import { evaluateStudioBg3dAssetReview, selectStudioBg3dReviewedAssets } from "./studio-bg3d-asset-review";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";

import { defineEnvironment, getRefinedEnvironmentCamera, V3_PROVENANCE } from "./studio-bg3d-environment-definition";
import type { StudioBg3dEnvironmentAsset, StudioBg3dEnvironmentProvenance, StudioBg3dEnvironmentTheme } from "./studio-bg3d-environment-definition";

import { STUDIO_BG3D_CURRENT_EXPANSION_ENVIRONMENTS, STUDIO_BG3D_ENVIRONMENT_ASSETS_EXPANSION_V1 } from "./studio-bg3d-environment-expansion";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1, STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE, STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_ORIGINAL, STUDIO_BG3D_HERO_V1_ENTRIES } from "./studio-bg3d-hero-catalog-entries";

import { STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V2, STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V2_MOBILE } from "./studio-bg3d-hero-catalog-entries-bg3d";
import { STAGE_SCENERY_ASSETS } from "./studio-stage-scenery";
import { STAGE_TABLE_PROPS } from "./studio-stage-table-props";
import { WORKSHOP_ASSETS } from "./studio-stage-workshop";
import { potteryWheel } from "./studio-bg3d-pottery-wheel";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";

export { STUDIO_BG3D_CURRENT_EXPANSION_ENVIRONMENTS, STUDIO_BG3D_ENVIRONMENT_ASSETS_EXPANSION_V1, STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1, STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE, STUDIO_BG3D_HERO_V1_ENTRIES };
export type { StudioBg3dEnvironmentAsset, StudioBg3dEnvironmentProvenance, StudioBg3dEnvironmentTheme } from "./studio-bg3d-environment-definition";

export const STUDIO_BG3D_ENVIRONMENT_PACK_ID =
  "toonstudio-bg3d-environment-pack-v1" as const;
export const STUDIO_BG3D_ENVIRONMENT_PACK_VERSION = 1 as const;

const V4_PROVENANCE = Object.freeze({
  ...V3_PROVENANCE,
  generator: "scripts/blender/generate_interior_cc0_environments.py",
} as const);

const V5_PROVENANCE = Object.freeze({
  ...V3_PROVENANCE,
  generator: "scripts/blender/generate_pbr_textured_environments.py",
} as const);

const WEBTOON_V7_PROVENANCE = Object.freeze({
  ...V3_PROVENANCE,
  generator: "scripts/blender/generate_reconstructed_pbr_environments.py",
} as const);

export const STUDIO_BG3D_ENVIRONMENT_ASSETS_V3 = Object.freeze([
  defineEnvironment({
    id: "ts-bg3d-compact_apartment_interior-v1",
    name: "콤팩트 아파트",
    description: "주방, 거실, 침실, 식사 공간이 한 프레임에 이어지는 오픈 월 소형 주거 세트",
    theme: "home",
    tags: ["apartment", "interior", "home", "아파트", "원룸", "실내"],
    fileName: "compact_apartment_interior.glb",
    url: "/assets/3d/environments/compact_apartment_interior.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/compact_apartment_interior.png",
    byteSize: 1_520_948,
    sha256: "sha256:c5409d3c3050725fa14afc67f5d63168ead262d352bcd7294018dd8cf11cdde9",
    bounds: [7, 3.2, 6],
    camera: { position: [8.8, 6.8, 9.6], target: [0, 1.25, 0], fovDegrees: 44 },
  }),
  defineEnvironment({
    id: "ts-bg3d-stylized_cafe_interior-v1",
    name: "스타일라이즈드 카페",
    description: "서비스 바·에스프레소 머신, 진열장, 12석 테이블을 갖춘 밝은 카페 세트",
    theme: "hospitality",
    tags: ["cafe", "coffee", "restaurant", "카페", "커피숍", "실내"],
    fileName: "stylized_cafe_interior.glb",
    url: "/assets/3d/environments/stylized_cafe_interior.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/stylized_cafe_interior.png",
    byteSize: 2_476_104,
    sha256: "sha256:f0e038d48f6906c1316e3cbb633cb92c72a0053091acdb28a83d11b74e9cee2a",
    bounds: [9, 3.6, 7],
    camera: { position: [11.4, 8.1, 12.8], target: [0, 1.35, 0.4], fovDegrees: 44 },
  }),
  defineEnvironment({
    id: "ts-bg3d-urban_neon_alley-v1",
    name: "어반 네온 골목",
    description: "양면 건물, 비상계단, 배관, 간판, 젖은 노면을 따라 전후 이동 가능한 야간 골목",
    theme: "urban",
    tags: ["alley", "neon", "cyberpunk", "street", "골목", "야경", "도시"],
    fileName: "urban_neon_alley.glb",
    url: "/assets/3d/environments/urban_neon_alley.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/urban_neon_alley.png",
    byteSize: 2_971_100,
    sha256: "sha256:4506e1d3fe34bfcd2dd754f237047c33d5a749218cdf7fb71266b98374e358e3",
    bounds: [6.8, 7, 14],
    camera: { position: [0, 5.7, 19], target: [0, 2.55, -1], fovDegrees: 44 },
  }),
  defineEnvironment({
    id: "ts-bg3d-classroom_art_studio-v1",
    name: "미술 교실 스튜디오",
    description: "8개 이젤·드로잉 스툴, 조각대, 물감 수납·개수대를 갖춘 미술 수업 공간",
    theme: "education",
    tags: ["classroom", "art", "studio", "school", "교실", "미술실", "학교"],
    fileName: "classroom_art_studio.glb",
    url: "/assets/3d/environments/classroom_art_studio.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/classroom_art_studio.png",
    byteSize: 2_167_224,
    sha256: "sha256:b0e14d9e45b8181798a09fc675d6c3aadf46bae5a2b24200fe751518c55016d8",
    bounds: [10, 4, 8],
    camera: { position: [12.8, 9.4, 14.2], target: [0, 1.45, 0], fovDegrees: 44 },
  }),
  defineEnvironment({
    id: "ts-bg3d-fantasy_ruin_courtyard-v1",
    name: "판타지 유적 안뜰",
    description: "부서진 열주·3개 석조 아치·룬 분수·덩굴이 둘러싼 원형 판타지 코트야드",
    theme: "fantasy",
    tags: ["fantasy", "ruin", "courtyard", "magic", "판타지", "유적", "마법"],
    fileName: "fantasy_ruin_courtyard.glb",
    url: "/assets/3d/environments/fantasy_ruin_courtyard.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/fantasy_ruin_courtyard.png",
    byteSize: 2_081_960,
    sha256: "sha256:cd7b7aaa142c473b8373c9d666edc2d130ee0735a2290502489d721f1d87cb22",
    bounds: [11.4, 6, 11.4],
    camera: { position: [14.7, 11.2, 16.5], target: [0, 2, 0], fovDegrees: 44 },
  }),
  defineEnvironment({
    id: "ts-bg3d-scifi_command_corridor-v1",
    name: "SF 커맨드 복도",
    description: "반복 리브·서비스 패널·12석 지휘 베이·홀로그램을 잇는 장거리 우주선 복도",
    theme: "science-fiction",
    tags: ["scifi", "corridor", "command", "spaceship", "SF", "우주선", "복도"],
    fileName: "scifi_command_corridor.glb",
    url: "/assets/3d/environments/scifi_command_corridor.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/scifi_command_corridor.png",
    byteSize: 3_486_400,
    sha256: "sha256:a2eff1b6d07f8e09ef2f1deebc240dd5ccb591384bce59d5f092cc4dd0d59821",
    bounds: [7, 4.5, 16],
    camera: { position: [0, 4.9, 20.5], target: [0, 2, -2.8], fovDegrees: 44 },
  }),
] as const satisfies readonly StudioBg3dEnvironmentAsset[]);

export const STUDIO_BG3D_ENVIRONMENT_ASSETS_V4 = Object.freeze([
  defineEnvironment({
    id: "ts-bg3d-hospital_emergency_nurse_station-v1",
    name: "병원 응급실 · 간호 스테이션",
    description: "중앙 간호 스테이션·3개 응급 베이·환자 침대·바이탈 모니터, IV, 약품장을 갖춘 의료 세트",
    theme: "healthcare",
    tags: ["hospital", "emergency", "nurse station", "병원", "응급실", "간호 스테이션"],
    fileName: "hospital_emergency_nurse_station.glb",
    url: "/assets/3d/environments/hospital_emergency_nurse_station.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/hospital_emergency_nurse_station.png",
    byteSize: 2_263_556,
    sha256: "sha256:7c08f38b2dfdeb418fadfca4ee24f0e73b92f9b20abcde11f29a67d5dae9a8e6",
    bounds: [12, 4.2, 9],
    camera: { position: [14.2, 9.4, 14.5], target: [0, 1.35, -1], fovDegrees: 46 },
  }, V4_PROVENANCE),
  defineEnvironment({
    id: "ts-bg3d-korean_school_rooftop-v1",
    name: "한국 학교 옥상",
    description: "안전 펜스, 계단실, 물탱크, 태양광 패널, 실외기, 벤치와 화단이 있는 한국형 학교 옥상",
    theme: "education",
    tags: ["school", "rooftop", "korea", "학교", "옥상", "한국"],
    fileName: "korean_school_rooftop.glb",
    url: "/assets/3d/environments/korean_school_rooftop.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/korean_school_rooftop.png",
    byteSize: 1_871_832,
    sha256: "sha256:00a2ca9dd79b1e4957e94df7e2e9824e7c404e85f98bc45dc4691934d3e18115",
    bounds: [15, 4, 12],
    camera: { position: [18, 12, 18.5], target: [0, 1.15, -0.2], fovDegrees: 46 },
  }, V4_PROVENANCE),
  defineEnvironment({
    id: "ts-bg3d-hanok_market_courtyard-v1",
    name: "한옥 장터 안마당",
    description: "삼면 한옥, 격자문, 기와지붕, 장터 좌판, 등롱, 옹기가 둘러싼 전통 시장 안마당",
    theme: "heritage",
    tags: ["hanok", "market", "courtyard", "korea", "한옥", "장터", "안마당"],
    fileName: "hanok_market_courtyard.glb",
    url: "/assets/3d/environments/hanok_market_courtyard.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/hanok_market_courtyard.png",
    byteSize: 2_335_872,
    sha256: "sha256:64540cd8540a6e8768152ae78bb908b97853aea064a263b9c43cd9b2373fe766",
    bounds: [16, 4.2, 13],
    camera: { position: [18.5, 11.8, 19], target: [0, 1.45, -0.7], fovDegrees: 46 },
  }, V4_PROVENANCE),
] as const satisfies readonly StudioBg3dEnvironmentAsset[]);

export const STUDIO_BG3D_ENVIRONMENT_ASSETS_V5 = Object.freeze([
  defineEnvironment({
    id: "ts-bg3d-korean_convenience_store_night-v1",
    name: "한국 편의점 · 야간",
    description: "유리 전면·야간 간판, 냉장고, 진열대, 계산대, 즉석조리 코너를 갖춘 한국형 편의점 실내",
    theme: "retail",
    tags: ["convenience store", "retail", "night", "korea", "편의점", "야간", "매장"],
    fileName: "korean_convenience_store_night.glb",
    url: "/assets/3d/environments/korean_convenience_store_night.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/korean_convenience_store_night.png",
    byteSize: 3_748_664,
    sha256: "sha256:e31665694ca5ab05e09736d24623a4bfe14cc07b9f60bec261445f7dcf6f476e",
    bounds: [10, 3.8, 8.9],
    camera: { position: [8.8, 8.4, 17.8], target: [0, 1.35, 0.15], fovDegrees: 43 },
  }, V5_PROVENANCE),
  defineEnvironment({
    id: "ts-bg3d-seoul_subway_platform-v1",
    name: "서울 지하철 승강장",
    description: "스크린도어, 선로, 점자 블록·노선 안내, 벤치, 기둥, CCTV를 따라 깊게 이동 가능한 도시철도 승강장",
    theme: "transit",
    tags: ["subway", "platform", "transit", "seoul", "지하철", "승강장", "서울"],
    fileName: "seoul_subway_platform.glb",
    url: "/assets/3d/environments/seoul_subway_platform.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/seoul_subway_platform.png",
    byteSize: 3_734_156,
    sha256: "sha256:d5670f9e0240402fbf69308bbbdfb936775c6a3c30420bd693f5747b71598669",
    bounds: [13.9, 4.5, 20],
    camera: { position: [-2.3, 2.25, 9.25], target: [0.2, 1.75, -3], fovDegrees: 38 },
  }, V5_PROVENANCE),
  defineEnvironment({
    id: "ts-bg3d-fantasy_alchemist_workshop_library-v1",
    name: "판타지 연금술 공방 · 서재",
    description: "벽면 서재·중앙 연금술대, 가마솥, 증류기, 포션 선반·수정과 약초가 채워진 마법 공방",
    theme: "fantasy",
    tags: ["fantasy", "alchemy", "workshop", "library", "연금술", "공방", "서재", "판타지"],
    fileName: "fantasy_alchemist_workshop_library.glb",
    url: "/assets/3d/environments/fantasy_alchemist_workshop_library.glb",
    thumbnailUrl: "/assets/3d/environments/thumbnails/fantasy_alchemist_workshop_library.png",
    byteSize: 3_610_428,
    sha256: "sha256:c8aa1be5f39a09b369f21fef47455f1070117947973fdee73c4b24c7e6bf675c",
    bounds: [12, 5.8, 10],
    camera: { position: [15.2, 10.6, 17], target: [0, 2.05, -0.25], fovDegrees: 46 },
  }, V5_PROVENANCE),
] as const satisfies readonly StudioBg3dEnvironmentAsset[]);

export const STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS = Object.freeze([
  ...STUDIO_BG3D_ENVIRONMENT_ASSETS_V3,
  ...STUDIO_BG3D_ENVIRONMENT_ASSETS_V4,
  ...STUDIO_BG3D_ENVIRONMENT_ASSETS_V5,
] as const satisfies readonly StudioBg3dEnvironmentAsset[]);

const REFINED_V6_BY_FILE = new Map(
  refinedV6Manifest.records.map((record) => [record.fileName, record] as const),
);
// 실물의 중심을 겨눈 Blender 근접 구도. 원경과 같은 방위에서 바로 컷을 잇는다.
const REFINED_DETAIL_CAMERAS = new Map<string, NonNullable<StudioBg3dEnvironmentAsset["detailCamera"]>>([
  ["classroom_art_studio.glb", {
    subject: { ko: "이젤 사이", en: "Between easels" },
    position: [-2.27, 1.68, 3.36], target: [-2.27, 1.48, -1.26], fovDegrees: 38,
  }],
  ["fantasy_alchemist_workshop_library.glb", {
    subject: { ko: "물약 진열대", en: "Potion shelves" },
    position: [4.54, 1.78, 3.53], target: [2.47, 1.58, -1.47], fovDegrees: 32.7,
  }],
  ["hanok_market_courtyard.glb", {
    subject: { ko: "등불 아래 마당", en: "Lantern courtyard" },
    position: [0, 1.71, 1.72], target: [0, 0.95, -2.3], fovDegrees: 43,
  }],
  ["hospital_emergency_nurse_station.glb", {
    subject: { ko: "응급실 접수대", en: "Emergency desk" },
    position: [-4.8, 1.7, 2.2], target: [-3.68, 1.28, -2.13], fovDegrees: 42.6,
  }],
  ["korean_convenience_store_night.glb", {
    subject: { ko: "음료 냉장고 앞", en: "Drinks aisle" },
    position: [-3.88, 1.72, 2.5], target: [-3.88, 1.52, -2.09], fovDegrees: 38.2,
  }],
  ["scifi_command_corridor.glb", {
    subject: { ko: "지휘실 중앙 통로", en: "Command deck aisle" },
    position: [0, 1.73, 4], target: [0, 1.58, 0], fovDegrees: 44.6,
  }],
  ["seoul_subway_platform.glb", {
    subject: { ko: "승강장 대기석", en: "Platform seats" },
    position: [-3.06, 1.83, -1.92], target: [1.6, 1.26, -1.92], fovDegrees: 37.5,
  }],
  ["stylized_cafe_interior.glb", {
    subject: { ko: "카페 카운터", en: "Café counter" },
    position: [3.77, 1.67, 2.08], target: [2.52, 0.87, -2.57], fovDegrees: 36.6,
  }],
  ["urban_neon_alley.glb", {
    subject: { ko: "벽돌 골목", en: "Brick alley" },
    position: [2.25, 1.71, 0.21], target: [-1.4, 1.28, -0.78], fovDegrees: 44.6,
  }],
  ["fantasy_ruin_courtyard.glb", {
    subject: { ko: "룬 분수", en: "Rune fountain" },
    position: [14.7, 11.2, 16.5], target: [0.215, 2.237, 0.241], fovDegrees: 17.6,
  }],
  ["korean_school_rooftop.glb", {
    subject: { ko: "옥상 급수탱크", en: "Rooftop water tanks" },
    position: [18, 12, 18.5], target: [7.234, 2.729, 2.081], fovDegrees: 18.4,
  }],
]);

/** New selection uses the revised bytes. Historical IDs and hashes remain resolvable below. */
export const STUDIO_BG3D_ENVIRONMENT_ASSETS_V6 = Object.freeze(
  STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS.map((original) => {
    const refined = REFINED_V6_BY_FILE.get(original.fileName);
    if (!refined) throw new Error(`Missing refined environment metadata: ${original.fileName}`);
    return defineEnvironment({
      ...original,
      camera: getRefinedEnvironmentCamera(original),
      detailCamera: REFINED_DETAIL_CAMERAS.get(original.fileName),
      id: original.id.replace(/-v1$/u, "-v6"),
      url: refined.url as StudioBg3dEnvironmentAsset["url"],
      thumbnailUrl: refined.thumbnailUrl as StudioBg3dEnvironmentAsset["thumbnailUrl"],
      byteSize: refined.byteSize,
      sha256: refined.sha256 as `sha256:${string}`,
      bounds: refined.bounds as [number, number, number],
    }, Object.freeze({
      ...V3_PROVENANCE,
      origin: "original-procedural-with-cc0-sources",
      generator: "scripts/blender/refine_studio_environments.py",
      sources: Object.freeze([...refined.sources]),
    }));
  }),
);

export const STUDIO_BG3D_ENVIRONMENT_ASSETS_WEBTOON_V7 = Object.freeze(
  webtoonV7Manifest.assets.map((asset) => defineEnvironment({
    id: asset.id,
    name: asset.name,
    description: asset.description,
    theme: asset.theme as StudioBg3dEnvironmentTheme,
    tags: asset.tags,
    fileName: asset.fileName as `${string}.glb`,
    url: asset.url as `/assets/3d/environments/${string}.glb`,
    thumbnailUrl: asset.thumbnailUrl as `/assets/3d/environments/${string}.png`,
    byteSize: asset.byteSize,
    sha256: asset.sha256 as `sha256:${string}`,
    bounds: asset.bounds as [number, number, number],
    camera: {
      position: asset.camera.position as [number, number, number],
      target: asset.camera.target as [number, number, number],
      fovDegrees: asset.camera.fovDegrees,
    },
  }, WEBTOON_V7_PROVENANCE)),
);

/** Tripo 무료 API 지갑(상업권 부재) 환경 팩은 2026-12-02 상용 번들에서 완전 퇴역했고, 자체 제작 CC0(`authored-v1`)가 정본으로 대체한다. */
export const STUDIO_BG3D_ENVIRONMENT_ASSETS_MCP_FREE_V1: readonly StudioBg3dEnvironmentAsset[] = Object.freeze([]);


export const STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1 = Object.freeze(
  authoredV1Manifest.assets.map((asset) => defineEnvironment({
    id: asset.id.replace(/-mcp-v1$/u, "-authored-v1"), name: asset.name, description: asset.description,
    theme: asset.theme as StudioBg3dEnvironmentTheme, tags: asset.tags,
    fileName: asset.fileName as `${string}.glb`,
    url: asset.url as `/assets/3d/environments/${string}.glb`,
    thumbnailUrl: asset.thumbnailUrl as `/assets/3d/environments/${string}.png`,
    byteSize: asset.byteSize, sha256: asset.sha256 as `sha256:${string}`,
    bounds: asset.bounds as [number, number, number],
    camera: { position: asset.camera.position as [number, number, number], target: asset.camera.target as [number, number, number], fovDegrees: asset.camera.fovDegrees },
  }, Object.freeze({ ...V3_PROVENANCE, generator: "scripts/generate_self_authored_environment_pack.py" }))),
);

function defineBlenderSet(
  manifest: typeof glasshouse,
  input: Pick<StudioBg3dEnvironmentAsset, "id" | "name" | "description" | "theme" | "tags" | "url" | "thumbnailUrl" | "detailCamera">,
  generator: Extract<StudioBg3dEnvironmentProvenance["generator"], `scripts/blender/${string}`>,
): StudioBg3dEnvironmentAsset {
  return defineEnvironment({
    ...input,
    fileName: manifest.fileName as `${string}.glb`,
    byteSize: manifest.byteSize,
    sha256: manifest.sha256 as `sha256:${string}`,
    bounds: manifest.bounds as [number, number, number],
    camera: {
      position: manifest.camera.position as [number, number, number],
      target: manifest.camera.target as [number, number, number],
      fovDegrees: manifest.camera.fovDegrees,
    },
  }, Object.freeze({ ...V3_PROVENANCE, blenderVersion: "5.3", generator }));
}

export const STUDIO_BG3D_BOTANICAL_SEASIDE_SETS = Object.freeze([
  defineBlenderSet(glasshouse, {
    id: "ts-bg3d-botanical_glasshouse-v1",
    name: "햇살 드는 유리온실",
    detailCamera: { subject: { ko: "모종 작업대", en: "Potting bench" }, position: [-0.70, 2.17, 2.34], target: [-2.19, 1.47, 0.54], fovDegrees: 37 },
    description: "색유리 문과 둥근 철제 아치 사이로 난 통로. 양옆 작업대에 양치식물과 모종, 물뿌리개가 놓여 있어요.",
    theme: "nature",
    tags: ["온실", "식물원", "정원", "꽃", "일상", "로맨스", "greenhouse", "botanical"],
    url: "/assets/3d/environments/glasshouse-v1/botanical_glasshouse.glb",
    thumbnailUrl: "/assets/3d/environments/glasshouse-v1/botanical_glasshouse.png",
  }, "scripts/blender/generate_botanical_glasshouse.py"),
  defineBlenderSet(coast, {
    id: "ts-bg3d-coastal_signal_station-v1",
    name: "붉은 등대와 방파제",
    detailCamera: { subject: { ko: "부두 난간", en: "Pier railing" }, position: [3.28, 2.52, 4.28], target: [1.11, 1.15, 1.36], fovDegrees: 40 },
    description: "방파제 보행로 끝에 선 붉은 등대. 난간 너머로 구조환과 바닷가 암초가 보여요.",
    theme: "nature",
    tags: ["등대", "방파제", "해안", "항구", "바다", "신호소", "coast", "lighthouse"],
    url: "/assets/3d/environments/coast-v1/coastal_signal_station.glb",
    thumbnailUrl: "/assets/3d/environments/coast-v1/coastal_signal_station.png",
  }, "scripts/blender/generate_coastal_signal_station.py"),
  defineBlenderSet(specimenRoom, {
    id: "ts-bg3d-botanical_illustration_room-v1",
    name: "식물 세밀화 작업실",
    detailCamera: { subject: { ko: "표본 작업대", en: "Specimen table" }, position: [0.23, 1.80, 0.83], target: [-0.61, 1.054, -0.20], fovDegrees: 30 },
    description: "창가 작업대에 말린 표본과 압착기, 눈금자, 유리 시료병을 놓은 식물 화가의 방이에요.",
    theme: "nature",
    tags: ["식물", "세밀화", "표본", "화실", "작업실", "책상", "botanical", "illustration"],
    url: "/assets/3d/environments/specimen-v1/botanical_illustration_room.glb",
    thumbnailUrl: "/assets/3d/environments/specimen-v1/botanical_illustration_room.png",
  }, "scripts/blender/generate_botanical_specimen_room.py"),
  defineBlenderSet(boatyard, {
    id: "ts-bg3d-harbor_boat_repair_shed-v1",
    name: "항구 목선 수리소",
    detailCamera: { subject: { ko: "선체 이음부", en: "Hull joinery" }, position: [2.57, 1.93, 2.91], target: [0.62, 0.90, 0.18], fovDegrees: 45 },
    description: "늑골이 드러난 목선 곁에 인양 윈치와 감은 로프, 수선 중인 그물이 놓인 부둣가 작업장이에요.",
    theme: "nature",
    tags: ["항구", "부두", "목선", "어선", "수리소", "작업장", "boatyard", "harbor"],
    url: "/assets/3d/environments/boatyard-v1/harbor_boat_repair_shed.glb",
    thumbnailUrl: "/assets/3d/environments/boatyard-v1/harbor_boat_repair_shed.png",
  }, "scripts/blender/generate_harbor_boat_repair_shed.py"),
]);

const PAVILION_V2 = defineBlenderSet(riverside, {
  id: "ts-bg3d-hangang_riverside_pavilion-v2",
  name: "웹툰 한강 공원 쉼터",
  description: "물결 처마와 갈라진 철제 기둥 아래 긴 벤치, 피크닉 테이블, 음수대와 자전거 거치대가 놓인 강변 데크.",
  theme: "urban",
  tags: ["한강", "공원", "쉼터", "벤치", "riverside", "park", "pavilion", "bench"],
  url: "/assets/3d/environments/riverside-v2/hangang_riverside_pavilion.glb",
  thumbnailUrl: "/assets/3d/environments/riverside-v2/hangang_riverside_pavilion.png",
  detailCamera: {
    subject: { ko: "쉼터 벤치와 물결 처마", en: "Riverside bench and curved eaves" },
    position: riverside.detailCamera.position as [number, number, number],
    target: riverside.detailCamera.target as [number, number, number],
    fovDegrees: riverside.detailCamera.fovDegrees,
  },
}, "scripts/blender/generate_riverside_park_pavilion.py");

const priorPavilionFile = "webtoon_riverside_park_pavilion.glb";
function currentPavilion(asset: StudioBg3dEnvironmentAsset): StudioBg3dEnvironmentAsset {
  return asset.fileName === priorPavilionFile ? PAVILION_V2 : asset;
}

export const STUDIO_BG3D_CURRENT_PARK_AND_STREET_ENVIRONMENTS = Object.freeze(
  STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1.map(currentPavilion),
);

/** 원본 후보는 해시 조회와 기존 문서 복구를 위해 보존한다. */
export const STUDIO_BG3D_ENVIRONMENT_CANDIDATES = Object.freeze([
  ...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1,
  ...STUDIO_BG3D_ENVIRONMENT_ASSETS_V6,
  ...STUDIO_BG3D_CURRENT_EXPANSION_ENVIRONMENTS,
  ...STUDIO_BG3D_ENVIRONMENT_ASSETS_WEBTOON_V7,
  ...STUDIO_BG3D_CURRENT_PARK_AND_STREET_ENVIRONMENTS,
  ...STUDIO_BG3D_BOTANICAL_SEASIDE_SETS,
  ...STUDIO_BG3D_REVIEWED_PROPS,
  potteryWheel,
]);

export const STUDIO_BG3D_ENVIRONMENT_ASSETS = selectStudioBg3dReviewedAssets(
  STUDIO_BG3D_ENVIRONMENT_CANDIDATES, STUDIO_BG3D_ASSET_REVIEW_RECEIPTS,
);

/** 직접 제작하거나 CC0 소재만 사용한 새 선택용 배경 목록. */
export const STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS = Object.freeze(
  STUDIO_BG3D_ENVIRONMENT_ASSETS.filter((asset) => asset.provenance.license === "CC0-1.0"),
);

export const STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS = selectStudioBg3dReviewedAssets(
  STUDIO_BG3D_CURRENT_PARK_AND_STREET_ENVIRONMENTS, STUDIO_BG3D_ASSET_REVIEW_RECEIPTS,
);
export const STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS = selectStudioBg3dReviewedAssets(
  STUDIO_BG3D_ENVIRONMENT_ASSETS_V6, STUDIO_BG3D_ASSET_REVIEW_RECEIPTS,
);

export interface StudioBg3dEnvironmentCyclesPasses {
  readonly environmentId: string;
  readonly stem: string;
  readonly engine: "CYCLES";
  readonly directoryUrl: `/assets/3d/environments/refined-v6/passes/${string}`;
  readonly files: {
    readonly beautyUrl: `/assets/3d/environments/refined-v6/passes/${string}/beauty0001.png`;
    readonly depthUrl: `/assets/3d/environments/refined-v6/passes/${string}/depth0001.png`;
    readonly normalUrl: `/assets/3d/environments/refined-v6/passes/${string}/normal0001.png`;
    readonly aoUrl: `/assets/3d/environments/refined-v6/passes/${string}/ao0001.png`;
  };
  readonly colorDepth: { readonly beauty: "8"; readonly depth: "16"; readonly normal: "16"; readonly ao: "8" };
  readonly depthRange: readonly [number, number];
  readonly normalRange: readonly [number, number];
  readonly resolution: readonly [number, number];
  readonly samples: number;
}

const RAW_CYCLES_PASSES = refinedV6RenderPassesReport as Readonly<Record<string, {
  readonly engine: string;
  readonly directory: string;
  readonly files: { readonly beauty: string; readonly depth: string; readonly normal: string; readonly ao: string };
  readonly colorDepth: { readonly beauty: string; readonly depth: string; readonly normal: string; readonly ao: string };
  readonly depthRange: readonly number[];
  readonly normalRange: readonly number[];
  readonly resolution: readonly number[];
  readonly samples: number;
}>>;

export const STUDIO_BG3D_ENVIRONMENT_CYCLES_PASSES: readonly StudioBg3dEnvironmentCyclesPasses[] = Object.freeze(
  STUDIO_BG3D_ENVIRONMENT_ASSETS_V6.map((asset): StudioBg3dEnvironmentCyclesPasses => {
    const stem = asset.fileName.replace(/\.glb$/u, "");
    const entry = RAW_CYCLES_PASSES[stem];
    if (!entry) throw new Error(`Missing Cycles render pass report for V6 environment: ${stem}`);
    const base = "/assets/3d/environments/refined-v6" as const;
    return Object.freeze({
      environmentId: asset.id,
      stem,
      engine: "CYCLES",
      directoryUrl: `${base}/${entry.directory}` as `/assets/3d/environments/refined-v6/passes/${string}`,
      files: Object.freeze({
        beautyUrl: `${base}/${entry.files.beauty}` as `/assets/3d/environments/refined-v6/passes/${string}/beauty0001.png`,
        depthUrl: `${base}/${entry.files.depth}` as `/assets/3d/environments/refined-v6/passes/${string}/depth0001.png`,
        normalUrl: `${base}/${entry.files.normal}` as `/assets/3d/environments/refined-v6/passes/${string}/normal0001.png`,
        aoUrl: `${base}/${entry.files.ao}` as `/assets/3d/environments/refined-v6/passes/${string}/ao0001.png`,
      }),
      colorDepth: Object.freeze({ beauty: entry.colorDepth.beauty as "8", depth: entry.colorDepth.depth as "16", normal: entry.colorDepth.normal as "16", ao: entry.colorDepth.ao as "8" }),
      depthRange: Object.freeze([entry.depthRange[0] ?? 0.1, entry.depthRange[1] ?? 150]) as readonly [number, number],
      normalRange: Object.freeze([entry.normalRange[0] ?? -1, entry.normalRange[1] ?? 1]) as readonly [number, number],
      resolution: Object.freeze([entry.resolution[0] ?? 1000, entry.resolution[1] ?? 750]) as readonly [number, number],
      samples: entry.samples,
    });
  }),
);

const CYCLES_PASSES_BY_KEY = new Map<string, StudioBg3dEnvironmentCyclesPasses>(
  STUDIO_BG3D_ENVIRONMENT_CYCLES_PASSES.flatMap((passes) => [
    [passes.environmentId, passes] as const,
    [passes.environmentId.replace(/-v6$/u, "-v1"), passes] as const,
    [passes.stem, passes] as const,
    [`${passes.stem}.glb`, passes] as const,
  ]),
);

const AUTHORED_V1_BY_KEY = new Map(
  STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1.flatMap((asset) => [
    [asset.id, asset] as const,
    [asset.id.replace(/-authored-v1$/u, "-mcp-v1"), asset] as const,
    [asset.fileName, asset] as const,
    [asset.fileName.replace(/\.glb$/u, ""), asset] as const,
    [asset.url, asset] as const,
    [`/assets/3d/environments/mcp-free-v1/${asset.fileName}`, asset] as const,
    [asset.sha256, asset] as const,
  ]),
);

const RESOLVABLE_ENVIRONMENT_ASSETS = [...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V2, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V2_MOBILE, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_MOBILE, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_EXPANSION_V1, ...STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS, ...STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE, ...STUDIO_BG3D_ENVIRONMENT_CANDIDATES, ...WORKSHOP_ASSETS, ...STAGE_SCENERY_ASSETS, ...STAGE_TABLE_PROPS.map(item => item.asset)];
const ENVIRONMENT_BY_ID = new Map([...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_ORIGINAL, ...RESOLVABLE_ENVIRONMENT_ASSETS].map((asset) => [asset.id, asset] as const));
const ENVIRONMENT_BY_URL = new Map([...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_ORIGINAL, ...RESOLVABLE_ENVIRONMENT_ASSETS].map((asset) => [asset.url, asset] as const));
const ENVIRONMENT_BY_HASH = new Map([...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1_ORIGINAL, ...RESOLVABLE_ENVIRONMENT_ASSETS].map((asset) => [asset.sha256, asset] as const));

export function getStudioBg3dEnvironmentAsset(id: string): StudioBg3dEnvironmentAsset | null {
  return ENVIRONMENT_BY_ID.get(id) ?? AUTHORED_V1_BY_KEY.get(id) ?? null;
}

/** 화면·배치 분류만 판정하며, 등록 ID의 원래 미터 단위는 런타임 로더가 유지한다. */
export function getStudioBg3dBundledAssetKind(id: string): "environment" | "prop" | "character" | null {
  const asset = getStudioBg3dEnvironmentAsset(id);
  return asset ? asset.kind ?? "environment" : null;
}

/** 신규 배치 명령용 검사다. 기존 문서 복원은 원본 조회 함수를 사용한다. */
export function canSelectStudioBg3dBundledAsset(id: string): boolean {
  const asset = getStudioBg3dEnvironmentAsset(id);
  return asset !== null && evaluateStudioBg3dAssetReview(asset, STUDIO_BG3D_ASSET_REVIEW_RECEIPTS).allowNewSelection;
}

export function getStudioBg3dEnvironmentAssetByHash(hash: string): StudioBg3dEnvironmentAsset | null {
  return ENVIRONMENT_BY_HASH.get(hash as `sha256:${string}`) ?? null;
}

export function isStudioBg3dEnvironmentAssetId(id: string): boolean {
  return ENVIRONMENT_BY_ID.has(id);
}

/** V6 환경 ID, 레거시 V1 ID, 또는 파일 스템으로 Cycles 멀티패스(beauty/depth/normal/ao) 정보를 조회한다. */
export function getStudioBg3dEnvironmentCyclesPasses(environmentIdOrStem: string): StudioBg3dEnvironmentCyclesPasses | null {
  return CYCLES_PASSES_BY_KEY.get(environmentIdOrStem.trim()) ?? null;
}

export interface StudioBg3dCyclesCompositorLayerDescriptor {
  readonly pass: "beauty" | "ao" | "normal" | "depth";
  readonly label: string;
  readonly url: `/assets/3d/environments/refined-v6/passes/${string}.png`;
  readonly blendMode: "normal" | "multiply";
  readonly opacity: number;
  readonly visible: boolean;
}

/** V6 환경의 Cycles 멀티패스(beauty/ao/normal/depth)를 2D 캔버스 합성 레이어 스택 플랜으로 변환한다. */
export function buildStudioBg3dCyclesCompositorLayerPlan(
  environmentIdOrStem: string,
): readonly StudioBg3dCyclesCompositorLayerDescriptor[] | null {
  const passes = getStudioBg3dEnvironmentCyclesPasses(environmentIdOrStem);
  if (!passes) return null;
  return Object.freeze([
    Object.freeze({ pass: "beauty", label: `${passes.stem} · Beauty`, url: passes.files.beautyUrl, blendMode: "normal", opacity: 1, visible: true }),
    Object.freeze({ pass: "ao", label: `${passes.stem} · Ambient Occlusion`, url: passes.files.aoUrl, blendMode: "multiply", opacity: 0.35, visible: true }),
    Object.freeze({ pass: "normal", label: `${passes.stem} · Normal Guide`, url: passes.files.normalUrl, blendMode: "normal", opacity: 0.5, visible: false }),
    Object.freeze({ pass: "depth", label: `${passes.stem} · Depth Mist Guide`, url: passes.files.depthUrl, blendMode: "normal", opacity: 0.4, visible: false }),
  ]);
}

/** Tripo MCP 환경(`*-mcp-v1`), URL, 해시, 또는 파일명을 자체 제작 CC0(`authored-v1`) 대응 환경으로 변환한다. */
export function resolveStudioBg3dCc0CounterpartEnvironment(idOrFileName: string): StudioBg3dEnvironmentAsset | null {
  const trimmed = idOrFileName.trim();
  const authored = AUTHORED_V1_BY_KEY.get(trimmed);
  if (authored) return authored;
  const asset = ENVIRONMENT_BY_ID.get(trimmed) ?? ENVIRONMENT_BY_URL.get(trimmed as StudioBg3dEnvironmentAsset["url"]) ?? ENVIRONMENT_BY_HASH.get(trimmed as `sha256:${string}`);
  if (!asset) return null;
  if (asset.provenance.license === "CC0-1.0") return asset;
  return AUTHORED_V1_BY_KEY.get(asset.fileName) ?? null;
}

/** 환경 ID·해시·URL을 런타임 GLB URL로 해석하며, `preferCc0Counterpart: true`면 상업 배포 안전 CC0(`authored-v1`) URL로 자동 치환한다. */
export function resolveStudioBg3dEnvironmentUrl(
  idOrUrl: string,
  options?: { readonly preferCc0Counterpart?: boolean },
): StudioBg3dEnvironmentAsset["url"] | null {
  const trimmed = idOrUrl.trim();
  if (options?.preferCc0Counterpart) {
    return resolveStudioBg3dCc0CounterpartEnvironment(trimmed)?.url ?? null;
  }
  const asset = ENVIRONMENT_BY_ID.get(trimmed) ?? ENVIRONMENT_BY_URL.get(trimmed as StudioBg3dEnvironmentAsset["url"]) ?? ENVIRONMENT_BY_HASH.get(trimmed as `sha256:${string}`);
  return asset?.url ?? AUTHORED_V1_BY_KEY.get(trimmed)?.url ?? null;
}

