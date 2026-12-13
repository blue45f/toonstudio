import type { StudioStageScenery } from "../contracts/studio-bg3d-scene-document-constants";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import type { StudioStageSkyId } from "./studio-stage-sky";
import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";

export const WEBTOON_STAGE_FOLDER = "/assets/3d/webtoon-scenes";

const illustrated = {
  seoyun: {
    kind: "rigged-character", height: 1.65, labelKo: "서윤", labelEn: "Seoyun",
    summaryKo: "산호색 카디건", summaryEn: "Coral cardigan",
    desktop: { byteLength: 1812488, triangles: 79800, sha256: "a9d4394b340eb9a76a3dbe15eedbe2beeddbd1301ca8537c98bf60459e3d25be" },
    mobile: { byteLength: 1112152, triangles: 51600, sha256: "c7de307681991705d9a11a66c416fbac4e635f41fb6fa4b0811872e4d8966683" },
  },
  dojin: {
    kind: "rigged-character", height: 1.75, labelKo: "도진", labelEn: "Dojin",
    summaryKo: "딥 그린 재킷", summaryEn: "Forest jacket",
    desktop: { byteLength: 1869516, triangles: 79800, sha256: "f088c88cc4955c0a1027a681cd5f1a749f8e6b4f8b978470c33230de02c893e8" },
    mobile: { byteLength: 1097164, triangles: 51600, sha256: "e265969f994e2e2b82396167bb1b989d5db1d9fa32f05ff8d466f292779f5483" },
  },
  station: {
    kind: "stage-prop", height: 2.7, labelKo: "노을 정류장", labelEn: "Sunset bus stop",
    summaryKo: "벤치와 지붕", summaryEn: "Sheltered bench",
    desktop: { byteLength: 1130368, triangles: 27400, sha256: "900377ada26d24c1d713034817d28afb7be8cefc8816470f74c4db85f32a46ef" },
    mobile: { byteLength: 741492, triangles: 27400, sha256: "98e7882341c8df4a74b94eb3223e723f7d0cd80b0641026194f442bb2ec2fb9e" },
  },
  mint: {
    kind: "stage-prop", height: 1.8, labelKo: "달빛 자판기", labelEn: "Moonlit vending machine",
    summaryKo: "민트색 음료 자판기", summaryEn: "Mint drinks machine",
    desktop: { byteLength: 535372, triangles: 8215, sha256: "d6eb2bbc2326cf0ef2a1b0cc326b16c47a75c182757d2a0474528098262fc08a" },
    mobile: { byteLength: 261100, triangles: 8215, sha256: "b7144e5f71ee63163364800b655eac84bb939b35348e29a4d02f93479cad0896" },
  },
  garden: {
    kind: "stage-prop", height: 2.2, labelKo: "장미 가판대", labelEn: "Rose stall",
    summaryKo: "줄무늬 차양과 장미", summaryEn: "Striped awning and roses",
    desktop: { byteLength: 1506060, triangles: 25035, sha256: "0bbe81922b8f9a603fbddc04b6cdf6307d5832a394d7e8353a42fdb685efdf2c" },
    mobile: { byteLength: 819104, triangles: 25035, sha256: "0d1c6eb8d5d77b482289b12531e6f2661eaaf5ed262234c971616d86042d8d4b" },
  },
  miryeo: {
    kind: "rigged-character", height: 1.69, labelKo: "미려", labelEn: "Miryeo",
    summaryKo: "비취색 승마복과 금빛 자수", summaryEn: "Jade riding outfit",
    desktop: { byteLength: 1742976, triangles: 79800, sha256: "f9fe591fc418b97750c7eadbb2f4d0bff5770f006660e12e23bad9342360923d" },
    mobile: { byteLength: 1041908, triangles: 51600, sha256: "d9d32023d4138de9c7fe35f3a4d45319e0c93c9d18e859e469bbca2abe0b46fc" },
  },
  hajun: {
    kind: "rigged-character", height: 1.84, labelKo: "하준", labelEn: "Hajun",
    summaryKo: "은발과 남색 제복", summaryEn: "Navy court uniform",
    desktop: { byteLength: 1962280, triangles: 79800, sha256: "9e5b3f8715ddab6308bce0b6207d4f3c3d2675da9ad2427a603eb1e01d8ae277" },
    mobile: { byteLength: 1146196, triangles: 51600, sha256: "0d9ce67653103336b3ed3160c8a4f2ccc3324f0af71f3f846371700d6a9a1103" },
  },
  patisserie: {
    kind: "stage-prop", height: 3.2, labelKo: "달빛 제과점", labelEn: "Moonlight bakery",
    summaryKo: "유리 진열창과 작은 테라스", summaryEn: "Pastry shop and terrace",
    desktop: { byteLength: 937092, triangles: 22178, sha256: "fd09d46f849ddcc88121cfa262686f5976b53078ead40f00a8f0adfaf4eb0f5a" },
    mobile: { byteLength: 539084, triangles: 22178, sha256: "b86a80a0dcf51d05ac5d0ff186f4f29bc629d876a0cce0619ec8d4773a25946f" },
  },
  camellia: {
    kind: "stage-prop", height: 3.45, labelKo: "동백 한옥 대문", labelEn: "Camellia gate",
    summaryKo: "기와지붕과 돌담", summaryEn: "Tiled roof and stone walls",
    desktop: { byteLength: 1473456, triangles: 26991, sha256: "f047755d588f1f2218b92c2cd3009dc22537752875422aa149ae33b2b10f0bf5" },
    mobile: { byteLength: 785456, triangles: 26991, sha256: "ac1f8cf56e882b5f6658f4308e3cfe94c4d820d55448db1ad31643754ed4aafa" },
  },
  orangerie: {
    kind: "stage-prop", height: 4.1, labelKo: "장미 온실 회랑", labelEn: "Rose gallery",
    summaryKo: "아치형 유리창과 장미 덩굴", summaryEn: "Glass arches and roses",
    desktop: { byteLength: 1741756, triangles: 26838, sha256: "b02b11fc7070ef7aff63984f1d04e594b8b5d942b31c7d194f6c01b0f2cd66e0" },
    mobile: { byteLength: 840564, triangles: 26838, sha256: "37c7a68cf98afae0c99375b65091067cc63920a6e729d74b378ac8c982777630" },
  },
  eunha: {
    kind: "rigged-character", height: 1.72, labelKo: "은하", labelEn: "Eunha",
    summaryKo: "구름 웨이브와 아이보리 재킷", summaryEn: "Curly bob and ivory blazer",
    desktop: { byteLength: 1840740, triangles: 79800, sha256: "decf4813d6cfd1b8728d0928ed31669b3ed019419931e0cc2a359928e5ebbb9c" },
    mobile: { byteLength: 1104408, triangles: 51600, sha256: "0198bc3069b5aa12d9005d0371e59df56b90f13ce4a5de20a9d1504410318846" },
  },
  coffeehouse: {
    kind: "stage-prop", height: 2.81, labelKo: "창가의 카페", labelEn: "Window café",
    summaryKo: "세이지색 카운터와 나무 선반", summaryEn: "Sage counter and oak shelves",
    desktop: { byteLength: 1378316, triangles: 24685, sha256: "aeaacb369055c51404c7ab5dd0b5553dbd85f0f182e73a74983e5e33fee00eb0" },
    mobile: { byteLength: 718480, triangles: 24685, sha256: "d9754a318c5cae6d72fb803221da8d20fbefc118b5a83bb2d95237aa4577a1e9" },
  },
  nightmart: {
    kind: "stage-prop", height: 2.35, labelKo: "심야 마트", labelEn: "Late-night market",
    summaryKo: "음료·간식 냉장 진열대", summaryEn: "Drinks and snacks",
    desktop: { byteLength: 1174708, triangles: 27715, sha256: "eb0d17effdbfa0b6f012ee40a4b1fb40d0e625ffd69b4584d2cd0b7e6a29fea2" },
    mobile: { byteLength: 702872, triangles: 27715, sha256: "24166af95a92ceb6f0d1980f8fdde093416bd63a6e0d58cd02c76a1f4bb39a73" },
  },
  archive: {
    kind: "stage-prop", height: 3.65, labelKo: "달빛 서가", labelEn: "Moonlight library",
    summaryKo: "아치형 창가와 월넛 서가", summaryEn: "Arched window and walnut shelves",
    desktop: { byteLength: 1188500, triangles: 28666, sha256: "87d7cae7fa62f4d3a81e1bd3647d6174e6c1f2ed859de014c47b4c8d271249f9" },
    mobile: { byteLength: 696664, triangles: 28666, sha256: "dad26b825f1dd61d4da321271d29de09134d6ce31e640367b2488850a052c802" },
  },
  atelier: {
    kind: "stage-prop", height: 2.52, labelKo: "작가의 작업실", labelEn: "Artist’s studio",
    summaryKo: "그림 도구와 넓은 작업 책상", summaryEn: "Drawing tools and desk",
    desktop: { byteLength: 1061888, triangles: 25154, sha256: "edc2c3f35af63c8647a4b1a9fe3cac41a89ad26bff4c3d5a3c751005fa391bc9" },
    mobile: { byteLength: 667172, triangles: 25154, sha256: "bdf2801a499a8f5e96a4830d721c398a56c4522e9b33db712d836e72ec2644e4" },
  },
  rooftop: {
    kind: "stage-prop", height: 3.18, labelKo: "바람 부는 옥상", labelEn: "Breezy rooftop",
    summaryKo: "계단실과 민트색 난간", summaryEn: "Stairwell and railings",
    desktop: { byteLength: 1095388, triangles: 15455, sha256: "56bfb6b8998a87d67298d3b66e729f91b1863fce376996179490f3979160066e" },
    mobile: { byteLength: 478208, triangles: 15455, sha256: "b64590cb8499361056e2d9981fd20e83db05e43f6a0af0a8477ac7bed1cf682c" },
  },
  "linden-stool": {
    kind: "stage-prop", height: 0.46, labelKo: "청자빛 스툴", labelEn: "Sage stool",
    summaryKo: "금빛 테두리와 둥근 방석", summaryEn: "Round velvet seat with gold piping",
    desktop: { byteLength: 328856, triangles: 5416, sha256: "e6b9a2da098d0294c9371c3136a3d033d2fa5195de1ba40a17dae66f8bdbe954" },
    mobile: { byteLength: 126252, triangles: 5416, sha256: "3d90eabdb26e12970fd6e77422abeb5f5035e09d1a981549b91db64a8d5aba80" },
  },
  "linden-tea": {
    kind: "stage-prop", height: 0.79, labelKo: "딸기 케이크 찻상", labelEn: "Tea for two",
    summaryKo: "마주 놓인 찻잔과 딸기 케이크", summaryEn: "Tea and strawberry cake",
    desktop: { byteLength: 596672, triangles: 13775, sha256: "ee419e6b5151756ee0135af2378ce6495549d9eebf7c4bc8c14f4dbb1dcdba80" },
    mobile: { byteLength: 316744, triangles: 13775, sha256: "4ea0b9bd759cb607c7b3642d53c9e8d6d5b98bca572d1f99aeaefc52df04ec38" },
  },
  taeoh: {
    kind: "rigged-character", height: 1.83, labelKo: "태오", labelEn: "Taeoh",
    summaryKo: "밤색 정장과 하늘색 셔츠", summaryEn: "Coffee suit and blue shirt",
    desktop: { byteLength: 2494440, triangles: 77800, sha256: "3047c028b4eddf97df31f3605db00909075d49edb0800e5b0e8aaddcbf875e4e" },
    mobile: { byteLength: 1710864, triangles: 51600, sha256: "bb12f4b17fa7564e662faa134c3d32ad847d8dd93ae8d75fb078f22a0a78b35f" },
  },
} as const;

const locations = {
  classroom: "tripo-stage-classroom-kit",
  courtyard: "tripo-stage-rofan-courtyard",
} as const;

export type WebtoonStageModel = keyof typeof illustrated | keyof typeof locations;
const recommendedPairs = [["seoyun", "dojin"], ["miryeo", "hajun"], ["eunha", "taeoh"]] as const;
export type WebtoonStageActor = (typeof recommendedPairs)[number][number];
export type WebtoonStageCast = readonly [left: WebtoonStageActor, right: WebtoonStageActor];
export const WEBTOON_STAGE_CAST: readonly WebtoonStageActor[] = recommendedPairs.flat();

export function isWebtoonStageCast(cast: unknown): cast is WebtoonStageCast {
  return Array.isArray(cast) && cast.length === 2 && cast[0] !== cast[1]
    && WEBTOON_STAGE_CAST.includes(cast[0]) && WEBTOON_STAGE_CAST.includes(cast[1]);
}

/** 한 자리만 고른 경우에도 장면마다 같은 상대를 배치한다. */
export function chooseWebtoonStageActor(cast: WebtoonStageCast | null, seat: 0 | 1, actor: WebtoonStageActor): WebtoonStageCast {
  if (cast && cast.includes(actor)) return cast;
  const pair = recommendedPairs.find(([a, b]) => actor === a || actor === b);
  if (!pair) throw new Error("장면에 사용할 인물을 찾지 못했습니다.");
  const partner = cast?.[1 - seat] ?? (pair[0] === actor ? pair[1] : pair[0]);
  return seat === 0 ? [actor, partner] : [partner, actor];
}

export const WEBTOON_STAGE_PROPS = [
  "station", "garden", "mint", "patisserie", "camellia", "orangerie",
  "coffeehouse", "nightmart", "archive", "atelier", "rooftop", "linden-stool", "linden-tea",
] as const;

/** 지면에 투영한 회전 전의 가로와 깊이. 기존 원고에 추가할 때만 충돌 검사에 쓴다. */
const footprints: Record<WebtoonStageModel, readonly [number, number]> = {
  eunha: [0.7, 0.5],
  coffeehouse: [4.709, 2.023],
  nightmart: [5.506, 1.399],
  archive: [6.168, 1.483],
  atelier: [3.767, 1.039],
  rooftop: [9.812, 2.444],
  "linden-stool": [0.478, 0.479],
  "linden-tea": [0.699, 0.698],
  taeoh: [0.7, 0.5],
  classroom: [4.56, 3.6], courtyard: [3.8, 3.8],
  station: [4.48, 1.48], mint: [1.01, 0.68], garden: [1.9, 1.38],
  patisserie: [5.77, 5.21], camellia: [6.22, 2.72], orangerie: [7.45, 0.64],
  seoyun: [0.65, 0.5], dojin: [0.65, 0.5], miryeo: [0.72, 0.55], hajun: [0.74, 0.57],
};

export interface StudioWebtoonStageEntry extends StudioStageActorCatalogEntry {
  readonly triangles: number;
}

export function webtoonStageModel(model: WebtoonStageModel, profile: StudioBg3dDeviceProfile): StudioWebtoonStageEntry {
  if (model === "classroom" || model === "courtyard") {
    const entry = STUDIO_STAGE_TRIPO_SET_PACK.find(item => item.id === locations[model]);
    if (!entry) throw new Error("장면에 사용할 배경을 찾지 못했습니다.");
    return entry;
  }
  const spec = illustrated[model];
  const cast = spec.kind === "rigged-character";
  const height = `${Math.round(spec.height * 100)} cm`;
  return {
    ...spec[profile],
    id: `webtoon-${model}`,
    assetUrl: `${WEBTOON_STAGE_FOLDER}/${model}-${profile}.glb`,
    thumbnailUrl: `${WEBTOON_STAGE_FOLDER}/${model}.webp`,
    kind: spec.kind,
    labelKo: spec.labelKo, labelEn: spec.labelEn,
    summaryKo: spec.summaryKo, summaryEn: spec.summaryEn,
    badgeKo: cast ? `${height} · 24관절` : height,
    badgeEn: cast ? `${height} · 24 joints` : height,
    defaultHeightMeters: cast ? spec.height : null,
    ...(!cast ? { furnitureHeightMeters: spec.height } : {}),
    rightsLicenseTier: "paid-api-commercial",
  };
}

interface SceneMember {
  readonly model: WebtoonStageModel;
  readonly positionOffset: readonly [number, number, number];
  readonly rotationYRadians: number;
  readonly poseId?: string;
}

export interface StudioWebtoonScene {
  readonly atmosphere: StudioStageSkyId;
  readonly scenery: StudioStageScenery;
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly withCast: StudioStageInitialCamera;
  readonly setOnly: StudioStageInitialCamera;
  readonly members: readonly SceneMember[];
}

/** 모든 위치는 공통 바닥 기준 미터 단위다. 기존 원고의 인물이나 카메라는 이동하지 않는다. */
export const WEBTOON_STAGE_SCENES: readonly StudioWebtoonScene[] = [
  {
    id: "last-bus", labelKo: "막차를 기다리며", labelEn: "The last bus",
    atmosphere: "apricot", scenery: "street",
    withCast: { position: [0.31, 1.48, 6.78], target: [0.075, 1.24, 0.02], fovDegrees: 31 },
    setOnly: { position: [-0.17, 1.44, 6.9], target: [0.24, 1.23, -0.64], fovDegrees: 31 },
    members: [
      { model: "station", positionOffset: [-0.4, 0, -0.86], rotationYRadians: -0.044 },
      { model: "mint", positionOffset: [2.42, 0, -0.78], rotationYRadians: -0.22 },
      { model: "dojin", positionOffset: [0.71, 0, 0.51], rotationYRadians: -0.84, poseId: "relaxed-stand" },
      { model: "seoyun", positionOffset: [-0.57, 0, 0.42], rotationYRadians: 0.9, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "rose-hall", labelKo: "유리 온실의 비밀", labelEn: "The glasshouse secret",
    atmosphere: "mist", scenery: "park",
    withCast: { position: [-0.45, 1.73, 8.75], target: [0, 1.86, 0], fovDegrees: 32 },
    setOnly: { position: [0.38, 1.82, 8.23], target: [0, 2.04, -0.72], fovDegrees: 32 },
    members: [
      { model: "orangerie", positionOffset: [0, 0, -0.92], rotationYRadians: 0 },
      { model: "miryeo", positionOffset: [-0.72, 0, 0.67], rotationYRadians: 0.9, poseId: "dialogue-explain" },
      { model: "hajun", positionOffset: [0.66, 0, 0.45], rotationYRadians: -0.83, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "coffee-break", labelKo: "오후의 커피", labelEn: "An afternoon coffee",
    atmosphere: "sage", scenery: "room",
    withCast: { position: [1.24, 1.6, 5.62], target: [0.07, 1.18, 0], fovDegrees: 31 },
    setOnly: { position: [1.66, 1.62, 5.5], target: [0, 1.32, -1.37], fovDegrees: 31 },
    members: [
      { model: "coffeehouse", positionOffset: [0, 0, -1.47], rotationYRadians: -0.045 },
      { model: "eunha", positionOffset: [-0.72, 0, 0.34], rotationYRadians: 0.73, poseId: "contrapposto-idle" },
      { model: "taeoh", positionOffset: [0.73, 0, 0.46], rotationYRadians: -0.92, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "after-class", labelKo: "방과 후 교실", labelEn: "After class",
    atmosphere: "linen", scenery: "room",
    withCast: { position: [0.61, 1.61, 5.38], target: [-0.13, 0.91, 0.03], fovDegrees: 32 },
    setOnly: { position: [2.61, 1.61, 6.4], target: [0, 0.92, -1.62], fovDegrees: 30 },
    members: [
      { model: "classroom", positionOffset: [0, 0, -1.96], rotationYRadians: 0.13 },
      { model: "seoyun", positionOffset: [-1, 0, 0.52], rotationYRadians: 0.83, poseId: "relaxed-stand" },
      { model: "dojin", positionOffset: [0.37, 0, 0.86], rotationYRadians: -0.93, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "flower-shop", labelKo: "꽃집 앞의 약속", labelEn: "Meet at the florist",
    atmosphere: "sage", scenery: "park",
    withCast: { position: [1.3, 1.48, 4.28], target: [0.05, 1.02, -0.4], fovDegrees: 34 },
    setOnly: { position: [0.85, 1.46, 3.63], target: [-0.35, 1.1, -0.84], fovDegrees: 34 },
    members: [
      { model: "garden", positionOffset: [-0.35, 0, -0.86], rotationYRadians: 0.12 },
      { model: "seoyun", positionOffset: [0.71, 0, 0.31], rotationYRadians: -0.49, poseId: "contrapposto-idle" },
    ],
  },
  {
    id: "midnight-library", labelKo: "서가의 밀담", labelEn: "Secrets in the stacks",
    atmosphere: "lilac", scenery: "room",
    withCast: { position: [0.09, 1.67, 7.11], target: [0, 1.56, 0], fovDegrees: 32 },
    setOnly: { position: [1.22, 1.75, 7.09], target: [0, 1.78, -1.2], fovDegrees: 31 },
    members: [
      { model: "archive", positionOffset: [0, 0, -1.27], rotationYRadians: 0 },
      { model: "hajun", positionOffset: [-0.9, 0, 0.57], rotationYRadians: 0.79, poseId: "confident-crossed" },
      { model: "miryeo", positionOffset: [0.61, 0, 0.69], rotationYRadians: -0.72, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "deadline", labelKo: "마감 직전", labelEn: "Before the deadline",
    atmosphere: "linen", scenery: "room",
    withCast: { position: [1.08, 1.58, 5.35], target: [0.05, 1.13, 0], fovDegrees: 31 },
    setOnly: { position: [1.19, 1.71, 4.88], target: [0, 1.18, -0.93], fovDegrees: 30 },
    members: [
      { model: "atelier", positionOffset: [-0.21, 0, -1.06], rotationYRadians: -0.07 },
      { model: "eunha", positionOffset: [0.82, 0, 0.39], rotationYRadians: -0.4, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "bakery", labelKo: "제과점 앞에서", labelEn: "Outside the bakery",
    atmosphere: "apricot", scenery: "street",
    withCast: { position: [1.22, 1.65, 6.61], target: [0, 1.38, 0], fovDegrees: 31 },
    setOnly: { position: [3.92, 2.39, 7.66], target: [0, 1.41, -2], fovDegrees: 30 },
    members: [
      { model: "patisserie", positionOffset: [0, 0, -3.2], rotationYRadians: -0.05 },
      { model: "seoyun", positionOffset: [-0.87, 0, 0.48], rotationYRadians: 0.63, poseId: "walk-forward" },
      { model: "dojin", positionOffset: [0.72, 0, 0.56], rotationYRadians: -0.58, poseId: "contrapposto-idle" },
    ],
  },
  {
    id: "hanok", labelKo: "동백꽃 대문", labelEn: "Camellia gate",
    atmosphere: "mist", scenery: "park",
    withCast: { position: [-0.73, 1.74, 6.77], target: [0, 1.48, -0.1], fovDegrees: 31 },
    setOnly: { position: [-2.63, 1.87, 6.81], target: [0, 1.55, -1.64], fovDegrees: 31 },
    members: [
      { model: "camellia", positionOffset: [0, 0, -2], rotationYRadians: 0.06 },
      { model: "seoyun", positionOffset: [-0.72, 0, 0.45], rotationYRadians: -0.2, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "after-hours", labelKo: "야식 고르기", labelEn: "Midnight snack",
    atmosphere: "lilac", scenery: "street",
    withCast: { position: [-1.15, 1.58, 6.74], target: [-0.08, 1.05, 0], fovDegrees: 31 },
    setOnly: { position: [-1.48, 1.61, 6.6], target: [0, 1.13, -1], fovDegrees: 31 },
    members: [
      { model: "nightmart", positionOffset: [0, 0, -1.16], rotationYRadians: 0.035 },
      { model: "dojin", positionOffset: [0.45, 0, 0.47], rotationYRadians: -0.31, poseId: "confident-crossed" },
    ],
  },
  {
    id: "skyline", labelKo: "옥상에서", labelEn: "On the rooftop",
    atmosphere: "mist", scenery: "skyline",
    withCast: { position: [0.36, 1.65, 10.48], target: [-0.1, 1.33, 0], fovDegrees: 33 },
    setOnly: { position: [-0.61, 2.13, 11.6], target: [-0.1, 1.51, -1.46], fovDegrees: 32 },
    members: [
      { model: "rooftop", positionOffset: [0, 0, -1.84], rotationYRadians: 0.029 },
      { model: "seoyun", positionOffset: [-0.23, 0, 0.41], rotationYRadians: 1, poseId: "relaxed-stand" },
      { model: "dojin", positionOffset: [1.17, 0, 0.51], rotationYRadians: -0.98, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "fountain", labelKo: "분수대 산책", labelEn: "By the fountain",
    atmosphere: "mist", scenery: "park",
    withCast: { position: [0.54, 1.4, 5.65], target: [0.01, 1.28, -0.34], fovDegrees: 33 },
    setOnly: { position: [0.78, 2.36, 7.5], target: [0.1, 1.36, -1.82], fovDegrees: 33 },
    members: [
      { model: "courtyard", positionOffset: [0.1, 0, -2.31], rotationYRadians: -0.17 },
      { model: "dojin", positionOffset: [-0.78, 0, 0.44], rotationYRadians: 0.38, poseId: "walk-forward" },
      { model: "seoyun", positionOffset: [0.64, 0, 0.58], rotationYRadians: -0.42, poseId: "relaxed-stand" },
    ],
  },
];

/** 원본 배열은 가져오기와 선택 순서에 쓰므로 좌우 판정은 별도 배열에서 한다. */
export function inWebtoonScreenOrder<T extends Pick<SceneMember, "positionOffset">>(
  scene: StudioWebtoonScene,
  people: readonly T[],
) {
  const { position: [x, y, z], target } = scene.withCast;
  const dx = target[0] - x, dy = target[1] - y, dz = target[2] - z;
  const screenX = ({ positionOffset: [px, py, pz] }: T) => {
    const depth = (px - x) * dx + (py - y) * dy + (pz - z) * dz;
    return ((pz - z) * dx - (px - x) * dz) / depth;
  };
  return [...people].sort((a, b) => screenX(a) - screenX(b));
}

export function planWebtoonStageScene(
  scene: StudioWebtoonScene,
  profile: StudioBg3dDeviceProfile,
  includeCast: boolean,
  cast: WebtoonStageCast | null = null,
) {
  const initialCamera = { ...(includeCast ? scene.withCast : scene.setOnly), atmosphere: scene.atmosphere, scenery: scene.scenery };
  const assigned = new Map<SceneMember, WebtoonStageActor>();
  if (includeCast && isWebtoonStageCast(cast)) {
    const people = scene.members.filter(({ model }) => WEBTOON_STAGE_CAST.some(actor => actor === model));
    const [left, right] = inWebtoonScreenOrder(scene, people);
    if (left) assigned.set(left, cast[0]);
    if (right) assigned.set(right, cast[1]);
  }
  return scene.members
    .map(member => {
      const { model, ...placement } = member;
      const selected = assigned.get(member) ?? model;
      return { entry: webtoonStageModel(selected, profile), footprintMeters: footprints[selected], ...placement };
    })
    .filter(({ entry }) => includeCast || entry.kind === "stage-prop")
    .map((member, index) => ({ ...member, ...(index === 0 ? { initialCamera } : {}) }));
}

/** 기본 구도의 카메라를 유지한 채 실제 배역에 해당하는 자리만 읽는다. */
export function webtoonStageIllustration(id: string, withCast: boolean, cast: WebtoonStageCast | null, count: number) {
  if (!withCast || !cast || !count) {
    return { thumbnail: `${WEBTOON_STAGE_FOLDER}/${id}${withCast ? "" : "-set"}.webp`, layers: undefined };
  }
  const base = `${WEBTOON_STAGE_FOLDER}/previews/${id}`;
  return {
    thumbnail: `${base}-stage.webp`,
    layers: cast.slice(0, count).map((actor, seat) => `${base}-${seat ? "right" : "left"}-${actor}.webp`),
  };
}
