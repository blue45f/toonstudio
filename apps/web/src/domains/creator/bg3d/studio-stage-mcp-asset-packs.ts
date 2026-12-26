/**
 * 통합 3D 스테이지용 Tripo Studio H3.1/P2.0 · Meshy AI MCP 검증 실물 에셋 팩,
 * 휴머노이드 장착 소켓 규격 및 한국 웹툰 장르 원클릭 스타터 번들 카탈로그.
 *
 * 원본 메타데이터는 저장 문서 복원과 예산 계산에 유지한다.
 * 신규 선택과 배치 계획은 실제 파일별 검사 기록을 별도로 적용한다.
 */
import {
  STUDIO_STAGE_MESHY_PROP_PACK,
  STUDIO_STAGE_CATALOG_PROPS,
  STUDIO_STAGE_VERIFIED_PROP_PACK,
  type StudioStagePropSocketSlot,
  type StudioStagePropSocketSpec,
  type StudioStageVerifiedMcpAssetEntry,
} from "./studio-stage-mcp-prop-catalog";
import { STUDIO_STAGE_TRIPO_SET_EXTRAS } from "./studio-stage-mcp-tripo-set-catalog-extra";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { illustratedStageEntry } from "./studio-stage-illustrated-models";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";

export {
  STUDIO_STAGE_MESHY_PROP_PACK,
  STUDIO_STAGE_CATALOG_PROPS,
  STUDIO_STAGE_VERIFIED_PROP_PACK,
  STUDIO_STAGE_TRIPO_SET_EXTRAS,
  type StudioStagePropSocketSlot,
  type StudioStagePropSocketSpec,
  type StudioStageVerifiedMcpAssetEntry,
};

export const STUDIO_STAGE_TRIPO_SET_PACK: readonly StudioStageVerifiedMcpAssetEntry[] = Object.freeze([
  Object.freeze({
    id: "tripo-stage-convenience-store",
    furnitureHeightMeters: 2.9,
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
    furnitureHeightMeters: 2.18,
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
    furnitureHeightMeters: 2.92,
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
    furnitureHeightMeters: 3.4,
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
    furnitureHeightMeters: 1.73,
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
    furnitureHeightMeters: 2.45,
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
  ...STUDIO_STAGE_TRIPO_SET_EXTRAS,
]);

export const STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK = Object.freeze(
  STUDIO_STAGE_TRIPO_SET_PACK.filter(canSelectStudioStageCatalogEntry),
);

const roomModels = ["coffeehouse", "patisserie", "nightmart", "rooftop"] as const;

/** 기본 장면과 장르 묶음 모두 같은 기기별 원본을 쓴다. 검증 결과는 공개 자산 명세와 대조한다. */
function illustratedLocations(profile: StudioBg3dDeviceProfile) {
  return roomModels.map((model): StudioStageVerifiedMcpAssetEntry => {
    const entry = illustratedStageEntry(model, profile);
    return Object.freeze({
      ...entry, providerId: "meshy-3d", glbforgeScore: 100,
      relativeDiskPath: "apps/web/public" + entry.assetUrl,
    });
  });
}

export const STAGE_ILLUSTRATED_LOCATIONS = Object.freeze({
  desktop: illustratedLocations("desktop"),
  mobile: illustratedLocations("mobile"),
});

export function selectableStageLocations(profile: StudioBg3dDeviceProfile) {
  return [...STAGE_ILLUSTRATED_LOCATIONS[profile].filter(canSelectStudioStageCatalogEntry),
    ...STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK];
}

// 같은 원고에 모바일·데스크톱 파일이 함께 들어갈 수 있어 비용과 출처는 파일별로 센다.
const allFiles = [
  ...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_CATALOG_PROPS,
  ...STAGE_ILLUSTRATED_LOCATIONS.desktop, ...STAGE_ILLUSTRATED_LOCATIONS.mobile,
];
const filesByHash = new Map(allFiles.map(entry => [entry.sha256, entry]));
const defaults = new Map([...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_CATALOG_PROPS,
  ...STAGE_ILLUSTRATED_LOCATIONS.desktop].map(entry => [entry.id, entry]));

export function stagePackFile(sha256: string) {
  return filesByHash.get(sha256);
}

export type StagePackSelection = string | Pick<StudioStageVerifiedMcpAssetEntry, "id" | "sha256">;

export function resolveStagePackSelection(selected: StagePackSelection) {
  if (typeof selected === "string") return defaults.get(selected);
  const file = stagePackFile(selected.sha256);
  return file?.id === selected.id ? file : undefined;
}

export interface StudioStageGenreStarterBundle {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly assetIds: readonly string[];
}

/** 장르별로 검수한 배경과 소품을 묶는다. */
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
    badgeKo: "탐정 책상 + 노트북·고글",
    badgeEn: "Desk + laptop and goggles",
    assetIds: [
      "tripo-stage-detective-office",
      "meshy-prop-open-laptop",
      "meshy-prop-adventurer-goggles",
    ],
  }),
  Object.freeze({
    id: "modern-cafe-creator",
    labelKo: "창가 카페에서 작업하기",
    labelEn: "Working at the café",
    badgeKo: "카페 + 테이블·노트북·아이스커피",
    badgeEn: "Café + table, laptop and iced coffee",
    assetIds: [
      "webtoon-coffeehouse",
      "meshy-prop-cafe-bistro-table",
      "meshy-prop-open-laptop",
      "meshy-prop-iced-coffee-cup",
    ],
  }),
  Object.freeze({
    id: "urban-night-commute",
    labelKo: "도심 심야 귀가 골목",
    labelEn: "Urban Late-Night Street",
    badgeKo: "심야 마트 + 거리 음료 자판기",
    badgeEn: "Night mart + vending machine",
    assetIds: [
      "webtoon-nightmart",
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
    badgeKo: "제과점 + 케이크 진열대·계산대·커피 머신",
    badgeEn: "Patisserie + cake case, counter and espresso machine",
    assetIds: [
      "webtoon-patisserie",
      "meshy-prop-cafe-cake-display",
      "meshy-prop-convenience-counter",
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
  Object.freeze({
    id: "rooftop-afterschool-breeze",
    labelKo: "옥상 방과후 고백",
    labelEn: "Rooftop Afterschool",
    badgeKo: "옥상 + 벤치·랜턴·자판기",
    badgeEn: "Rooftop + bench, lantern and vending machine",
    assetIds: [
      "webtoon-rooftop",
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-fantasy-lantern",
      "meshy-prop-street-vending-machine",
    ],
  }),
  Object.freeze({
    id: "late-night-convenience",
    labelKo: "심야 편의점 에피소드",
    labelEn: "Late-Night Convenience",
    badgeKo: "심야 마트 + 계산대·테이블·자판기",
    badgeEn: "Night mart + counter, table and vending machine",
    assetIds: [
      "webtoon-nightmart",
      "meshy-prop-convenience-counter",
      "meshy-prop-cafe-bistro-table",
      "meshy-prop-street-vending-machine",
    ],
  }),
  Object.freeze({
    id: "rainy-school-commute",
    labelKo: "비 오는 날 등하교길",
    labelEn: "Rainy School Commute",
    badgeKo: "지하철 + 우산·백팩·폰·아이스컵",
    badgeEn: "Subway + Umbrella/Bag/Phone/Cup",
    assetIds: [
      "tripo-stage-subway-turnstile",
      "meshy-prop-clear-umbrella",
      "meshy-prop-school-backpack",
      "meshy-prop-handheld-smartphone",
      "meshy-prop-iced-coffee-cup",
    ],
  }),
  Object.freeze({
    id: "rooftop-band-rehearsal",
    labelKo: "옥상 밴드 합주",
    labelEn: "Rooftop Band Rehearsal",
    badgeKo: "옥상 + 기타·벤치·마이크·음료",
    badgeEn: "Rooftop + guitar, bench, mic and iced coffee",
    assetIds: [
      "webtoon-rooftop",
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-electric-guitar",
      "meshy-prop-idol-wireless-mic",
      "meshy-prop-iced-coffee-cup",
    ],
  }),
  Object.freeze({
    id: "korean-pocha-night",
    labelKo: "심야 포장마차 골목",
    labelEn: "Late-Night Pocha Alley",
    badgeKo: "포차 천막 + 테이블·자판기·랜턴",
    badgeEn: "Pocha Tent + Table/Vending/Lantern",
    assetIds: [
      "tripo-stage-pocha-street-tent",
      "meshy-prop-korean-pocha-table",
      "meshy-prop-street-vending-machine",
      "meshy-prop-fantasy-lantern",
    ],
  }),
  Object.freeze({
    id: "hanok-murim-pavilion",
    labelKo: "한옥 무협 정자 다실",
    labelEn: "Hanok Murim Pavilion",
    badgeKo: "한옥 대청마루 + 자개 찻상·비급·카타나",
    badgeEn: "Hanok Pavilion + Tea/Scroll/Katana",
    assetIds: [
      "tripo-stage-hanok-daecheong-pavilion",
      "meshy-prop-hanok-tea-tray",
      "meshy-prop-murim-jade-scroll",
      "meshy-prop-katana-sheathed",
    ],
  }),
  Object.freeze({
    id: "hunter-dungeon-raid",
    labelKo: "헌터 보스방 레이드",
    labelEn: "Hunter Boss Chamber Raid",
    badgeKo: "던전 제단 + 장검·실드·랜턴",
    badgeEn: "Boss Altar + Sword/Shield/Lantern",
    assetIds: [
      "tripo-stage-dungeon-boss-altar",
      "meshy-prop-fantasy-longsword",
      "meshy-prop-heater-shield",
      "meshy-prop-fantasy-lantern",
    ],
  }),
  Object.freeze({
    id: "medical-drama-vip-ward",
    labelKo: "메디컬 드라마 VIP 병실",
    labelEn: "Medical Drama VIP Ward",
    badgeKo: "VIP 병실 + 노트북·스마트폰·아이스컵",
    badgeEn: "VIP Ward + Laptop/Phone/Coffee",
    assetIds: [
      "tripo-stage-vip-hospital-ward",
      "meshy-prop-open-laptop",
      "meshy-prop-handheld-smartphone",
      "meshy-prop-iced-coffee-cup",
    ],
  }),
  Object.freeze({
    id: "seoul-oktap-starlight",
    labelKo: "서울 옥탑방 별빛 야식",
    labelEn: "Seoul Rooftop Oktap Night",
    badgeKo: "옥탑 테라스 + 포차 테이블·기타·랜턴",
    badgeEn: "Oktap Terrace + Table/Guitar/Lantern",
    assetIds: [
      "tripo-stage-seoul-rooftop-oktap",
      "meshy-prop-korean-pocha-table",
      "meshy-prop-electric-guitar",
      "meshy-prop-fantasy-lantern",
    ],
  }),
  Object.freeze({
    id: "legal-thriller-courtroom",
    labelKo: "법정 스릴러 최종 변론",
    labelEn: "Legal Thriller Courtroom",
    badgeKo: "현대 법정 + 노트북·황동 램프·폰",
    badgeEn: "Courtroom + Laptop/Lamp/Phone",
    assetIds: [
      "tripo-stage-supreme-courtroom",
      "meshy-prop-open-laptop",
      "meshy-prop-atelier-desk-lamp",
      "meshy-prop-handheld-smartphone",
    ],
  }),
  Object.freeze({
    id: "kpop-idol-comeback-stage",
    labelKo: "아이돌 음악방송 컴백 무대",
    labelEn: "K-Pop Comeback Live Stage",
    badgeKo: "LED 무대 + 무선마이크·삼각대·기타",
    badgeEn: "LED Stage + Mic/Tripod/Guitar",
    assetIds: [
      "tripo-stage-idol-broadcast-stage",
      "meshy-prop-idol-wireless-mic",
      "meshy-prop-smartphone-tripod",
      "meshy-prop-electric-guitar",
    ],
  }),
  Object.freeze({
    id: "esports-pc-bang-duel",
    labelKo: "PC방 이스포츠 팀전",
    labelEn: "PC Bang Esports Duel",
    badgeKo: "PC방 부스 + 헤드셋·아이스컵·폰",
    badgeEn: "PC Bang + Headset/Cup/Phone",
    assetIds: [
      "tripo-stage-korean-pc-bang-booth",
      "meshy-prop-gaming-headset",
      "meshy-prop-iced-coffee-cup",
      "meshy-prop-handheld-smartphone",
    ],
  }),
  Object.freeze({
    id: "joseon-royal-audience",
    labelKo: "조선 궁궐 어전 회의",
    labelEn: "Joseon Royal Court Audience",
    badgeKo: "궁궐 어좌 + 자개 찻상·비급·랜턴",
    badgeEn: "Throne Hall + Tea/Scroll/Lantern",
    assetIds: [
      "tripo-stage-joseon-palace-throne",
      "meshy-prop-hanok-tea-tray",
      "meshy-prop-murim-jade-scroll",
      "meshy-prop-fantasy-lantern",
    ],
  }),
  Object.freeze({
    id: "chaebol-penthouse-contract",
    labelKo: "재벌 펜트하우스 비밀 계약",
    labelEn: "Chaebol Penthouse Contract",
    badgeKo: "펜트하우스 + 계약서 폴리오·램프·노트북",
    badgeEn: "Penthouse + Folio/Lamp/Laptop",
    assetIds: [
      "tripo-stage-chaebol-penthouse-lounge",
      "meshy-prop-executive-contract-folio",
      "meshy-prop-atelier-desk-lamp",
      "meshy-prop-open-laptop",
    ],
  }),
  Object.freeze({
    id: "thriller-police-interrogation",
    labelKo: "형사과 심야 취조실 수사",
    labelEn: "Police Interrogation Night",
    badgeKo: "취조실 + 수사 기록·차트·램프",
    badgeEn: "Interrogation + Folio/Chart/Lamp",
    assetIds: [
      "tripo-stage-police-interrogation",
      "meshy-prop-executive-contract-folio",
      "meshy-prop-medical-chart-clipboard",
      "meshy-prop-atelier-desk-lamp",
    ],
  }),
  Object.freeze({
    id: "kpop-trainee-dance-practice",
    labelKo: "아이돌 안무 연습실 특훈",
    labelEn: "K-Pop Dance Practice Studio",
    badgeKo: "연습실 + 응원봉·마이크·삼각대",
    badgeEn: "Dance Studio + Lightstick/Mic/Tripod",
    assetIds: [
      "tripo-stage-kpop-dance-studio",
      "meshy-prop-idol-lightstick",
      "meshy-prop-idol-wireless-mic",
      "meshy-prop-smartphone-tripod",
    ],
  }),
  Object.freeze({
    id: "murim-bamboo-sword-training",
    labelKo: "무협 대나무 연무장 비무",
    labelEn: "Murim Bamboo Courtyard Duel",
    badgeKo: "대나무 연무장 + 마나단검·카타나·비급",
    badgeEn: "Courtyard + Dagger/Katana/Scroll",
    assetIds: [
      "tripo-stage-murim-bamboo-courtyard",
      "meshy-prop-hunter-mana-dagger",
      "meshy-prop-katana-sheathed",
      "meshy-prop-murim-jade-scroll",
    ],
  }),
  Object.freeze({
    id: "rofan-glasshouse-tea-party",
    labelKo: "로판 유리온실 다과회",
    labelEn: "Rofan Glasshouse Tea Party",
    badgeKo: "유리온실 + 어보·자개 찻상·마도서",
    badgeEn: "Glasshouse + Seal/Tea/Grimoire",
    assetIds: [
      "tripo-stage-rofan-glasshouse-tea",
      "meshy-prop-joseon-royal-seal",
      "meshy-prop-hanok-tea-tray",
      "meshy-prop-fantasy-grimoire",
    ],
  }),
  Object.freeze({
    id: "palace-pets",
    labelKo: "분수대의 작은 손님들",
    labelEn: "Pets at the fountain",
    badgeKo: "황궁 안뜰 · 고양이 · 코기 · 젤라토",
    badgeEn: "Courtyard · Cat · Corgi · Gelato",
    assetIds: [
      "tripo-stage-rofan-courtyard",
      "webtoon-ribbon-cat",
      "webtoon-scarf-corgi",
      "webtoon-strawberry-gelato",
    ],
  }),
  Object.freeze({
    id: "graduation-photo",
    labelKo: "졸업식 기념사진",
    labelEn: "Graduation photo",
    badgeKo: "교실 · 작약 꽃다발 · 휴대폰",
    badgeEn: "Classroom · Peonies · Phone",
    assetIds: [
      "tripo-stage-classroom-kit",
      "webtoon-peony-bouquet",
      "meshy-prop-handheld-smartphone",
    ],
  }),
  Object.freeze({
    id: "academy-hallway-locker-lunch",
    labelKo: "학원 복도 사물함·편의점 점심",
    labelEn: "School Locker & Convenience Lunch",
    badgeKo: "교실 + 철제 사물함·도시락·백팩",
    badgeEn: "Classroom + Locker/Bento/Backpack",
    assetIds: [
      "tripo-stage-classroom-kit",
      "meshy-prop-school-steel-locker",
      "meshy-prop-convenience-bento-tray",
      "meshy-prop-school-backpack",
    ],
  }),
  Object.freeze({
    id: "seoul-shaman-river-mystery",
    labelKo: "서울 야외 피크닉·동양 오컬트 소품",
    labelEn: "Picnic Basket & Joseon Mirror Ritual",
    badgeKo: "한옥 정자 + 청동 무경·라탄 바구니·랜턴",
    badgeEn: "Hanok Pavilion + Mirror/Basket/Lantern",
    assetIds: [
      "tripo-stage-hanok-daecheong-pavilion",
      "meshy-prop-shaman-bronze-mirror",
      "meshy-prop-han-river-picnic-basket",
      "meshy-prop-fantasy-lantern",
    ],
  }),
]);

const unavailableStageAssetIds = new Set(
  allFiles.filter((entry) => !canSelectStudioStageCatalogEntry(entry)).map((entry) => entry.id),
);
export const STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES = Object.freeze(
  STUDIO_STAGE_GENRE_STARTER_BUNDLES.filter((bundle) => !bundle.assetIds.some((id) => unavailableStageAssetIds.has(id))),
);

/** 보류된 배경이 없는 번들에서 아직 배치하지 않은 에셋만 반환한다. */
export function resolveGenreStarterBundleSpawnPlan(
  bundleId: string,
  alreadySpawnedIds: readonly string[],
  profile: StudioBg3dDeviceProfile = "desktop",
): readonly StudioStageVerifiedMcpAssetEntry[] {
  const bundle = STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES.find((entry) => entry.id === bundleId);
  if (!bundle) return [];
  const catalog = [...selectableStageLocations(profile), ...STUDIO_STAGE_VERIFIED_PROP_PACK];
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  const existing = new Set(alreadySpawnedIds);
  const toSpawn: StudioStageVerifiedMcpAssetEntry[] = [];
  for (const id of bundle.assetIds) {
    if (existing.has(id)) continue;
    const found = byId.get(id);
    if (!found) return [];
    toSpawn.push(found);
    existing.add(id);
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
  {
    id: "oauth-own-model-zero-credit-glb",
    titleKo: "개인 OAuth 모델 0cr GLB 내보내기 → 바닥 수밀 압축",
    titleEn: "OAuth 0cr GLB Export -> Y=0 Manifold WebP",
    zeroCreditTagKo: "Tripo 0cr 내보내기 + GLBForge 100점",
    summaryKo: "개인 Tripo Studio OAuth 계정의 보유 모델을 0크레딧 GLB로 받아 Blender Y=0 접지와 Meshopt·WebP 압축을 자동 통과",
  },
  {
    id: "quad-architectural-stage-kit",
    titleKo: "사각 메시 배경 세트(≤20k) + 소켓 소품 경량 조합",
    titleEn: "Quad Stage Set (<=20k) + Socket Props",
    zeroCreditTagKo: "150k△ 모바일 예산 최적화",
    summaryKo: "옥탑방·법정 같은 직선형 배경을 17k 안팎 사각 지오메트리로 경량화하고 손·책상 소켓 소품을 여유롭게 조합",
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
  selectedIds: readonly StagePackSelection[],
): StudioStageMcpBudgetSummary {
  let totalTriangles = 0;
  let totalBytes = 0;
  let selectedCount = 0;
  const files = new Set<string>();

  for (const selected of selectedIds) {
    const found = resolveStagePackSelection(selected);
    if (!found) continue;
    selectedCount += 1;
    totalTriangles += found.triangles;
    if (!files.has(found.sha256)) totalBytes += found.byteLength;
    files.add(found.sha256);
  }

  const totalKilobytes = Math.round(totalBytes / 1024);
  const unit = files.size === selectedCount ? "종" : "개";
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
        : `${selectedCount}${unit} 배치 · ${totalTriangles.toLocaleString("en-US")}△ · ${totalKilobytes.toLocaleString("en-US")}KB · ${gradeKo} (${mobileUtilizationPercent}%)`,
    statusEn:
      selectedCount === 0
        ? "No pack spawned · 150k tris budget"
        : `${selectedCount} spawned · ${totalTriangles.toLocaleString("en-US")} tris · ${totalKilobytes.toLocaleString("en-US")}KB · ${gradeEn} (${mobileUtilizationPercent}%)`,
  });
}
