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
    desktop: { byteLength: 1812436, triangles: 79800, sha256: "2064e120246c946a6e56de19eff4e12b70a6e4178793bce1f30ada97cf04f98f" },
    mobile: { byteLength: 1112100, triangles: 51600, sha256: "937291b95e543a9615514a4b6d5d86d16ef729ab48c2b130546cff7763d0cd45" },
  },
  dojin: {
    kind: "rigged-character", height: 1.75, labelKo: "도진", labelEn: "Dojin",
    summaryKo: "딥 그린 재킷", summaryEn: "Forest jacket",
    desktop: { byteLength: 1869464, triangles: 79800, sha256: "e67a78faab977466a388c69367d5500842c1bee8d1ff5f8e0ddb7da327fb51f2" },
    mobile: { byteLength: 1097112, triangles: 51600, sha256: "11f0932092508af96e8749faaa2a16c04a09bb6e4d5728c27b590fdea91b6d42" },
  },
  station: {
    kind: "stage-prop", height: 2.7, labelKo: "노을 정류장", labelEn: "Sunset bus stop",
    summaryKo: "벤치와 지붕", summaryEn: "Sheltered bench",
    desktop: { byteLength: 1130320, triangles: 27400, sha256: "9e169406ca1e3fc819052ec40b1e975a66896e898f298f0ecd8294063708b86a" },
    mobile: { byteLength: 741444, triangles: 27400, sha256: "61b2b808783304d8cb92e4f5cb170dc2a09b5e1b9b74d94195ad297686f9fc01" },
  },
  mint: {
    kind: "stage-prop", height: 1.8, labelKo: "달빛 자판기", labelEn: "Moonlit vending machine",
    summaryKo: "민트색 음료 자판기", summaryEn: "Mint drinks machine",
    desktop: { byteLength: 535324, triangles: 8215, sha256: "8e0ce6874d35be6465ca4f093ff0b71388982906bdd2ffd567e2f5e49b660e9e" },
    mobile: { byteLength: 261052, triangles: 8215, sha256: "3f6dee97b8dc2f117acb7effd9e1b25c9f88fe7a48f02e6358c7bc172f54020b" },
  },
  garden: {
    kind: "stage-prop", height: 2.2, labelKo: "장미 가판대", labelEn: "Rose stall",
    summaryKo: "줄무늬 차양과 장미", summaryEn: "Striped awning and roses",
    desktop: { byteLength: 1506012, triangles: 25035, sha256: "d55b77833ab6a621df9fb19f6c330e5d7622d426f20dcf289ed30324a12eba22" },
    mobile: { byteLength: 819056, triangles: 25035, sha256: "6a564ddf89eeb27615f4399567f41dca8effe0a55191c58e27dbe266194c40e1" },
  },
  miryeo: {
    kind: "rigged-character", height: 1.69, labelKo: "미려", labelEn: "Miryeo",
    summaryKo: "비취색 승마복과 금빛 자수", summaryEn: "Jade riding outfit",
    desktop: { byteLength: 1742932, triangles: 79800, sha256: "d2c3ea906a027dec318107f6a845c0a54ab125761a7c08f8e11ca92da9457cb2" },
    mobile: { byteLength: 1041860, triangles: 51600, sha256: "c5516414bfb965e2fdbab172a0532b13d2e0248157594c8580a06f62401012d0" },
  },
  hajun: {
    kind: "rigged-character", height: 1.84, labelKo: "하준", labelEn: "Hajun",
    summaryKo: "은발과 남색 제복", summaryEn: "Navy court uniform",
    desktop: { byteLength: 1962224, triangles: 79800, sha256: "5e1495042fc0f8382ce81cd5fec039f10b65e0a70b07bf46fc33de889d0acf23" },
    mobile: { byteLength: 1146140, triangles: 51600, sha256: "ef0127e23057934ed18d28b2ec30517bf9b953828896ee86609c654060418756" },
  },
  patisserie: {
    kind: "stage-prop", height: 3.2, labelKo: "달빛 제과점", labelEn: "Moonlight bakery",
    summaryKo: "유리 진열창과 작은 테라스", summaryEn: "Pastry shop and terrace",
    desktop: { byteLength: 937044, triangles: 22178, sha256: "150cb9cb17943c15eaed57b4bec718106cbb619931b2909935894901935b3608" },
    mobile: { byteLength: 539036, triangles: 22178, sha256: "0239d9607502bfd7dff6547ac6bb5634b3dd73194ca45ad93bb6e7083aab5b92" },
  },
  camellia: {
    kind: "stage-prop", height: 3.45, labelKo: "동백 한옥 대문", labelEn: "Camellia gate",
    summaryKo: "기와지붕과 돌담", summaryEn: "Tiled roof and stone walls",
    desktop: { byteLength: 1473408, triangles: 26991, sha256: "74de08541d96125f1a166b9d6dee9fff6d1df8136ae198316f9f476c58414559" },
    mobile: { byteLength: 785408, triangles: 26991, sha256: "53d76cfe3a681b9b4a0d5d462f48df51249b8260faae5afe7b952ca28933667d" },
  },
  orangerie: {
    kind: "stage-prop", height: 4.1, labelKo: "장미 온실 회랑", labelEn: "Rose gallery",
    summaryKo: "아치형 유리창과 장미 덩굴", summaryEn: "Glass arches and roses",
    desktop: { byteLength: 1741708, triangles: 26838, sha256: "d99d64970a7d2ceb48e5f3a6190ce8b890fa71b9a71344604ed8d7cac0cfd566" },
    mobile: { byteLength: 840516, triangles: 26838, sha256: "d845488342c1990497a781ccbb2ffbc1e5b87b22b6fb736694eae124b6805edc" },
  },
  eunha: {
    kind: "rigged-character", height: 1.72, labelKo: "은하", labelEn: "Eunha",
    summaryKo: "구름 웨이브와 아이보리 재킷", summaryEn: "Curly bob and ivory blazer",
    desktop: { byteLength: 1840688, triangles: 79800, sha256: "41f23f78cc930c58d08bb4eee9ccd72179e7617540c0ec1159583df5fb78cf2f" },
    mobile: { byteLength: 1104356, triangles: 51600, sha256: "9ebe6ae0b171b0e016e4a85380a8de4a57b1a7a4bd27b84a5112310373c2f6f6" },
  },
  coffeehouse: {
    kind: "stage-prop", height: 2.81, labelKo: "창가의 카페", labelEn: "Window café",
    summaryKo: "세이지색 카운터와 나무 선반", summaryEn: "Sage counter and oak shelves",
    desktop: { byteLength: 1378268, triangles: 24685, sha256: "e6ae09feed80fafbd0175086e3ebf12030a16aafc290c0070135134e7925a9c5" },
    mobile: { byteLength: 718432, triangles: 24685, sha256: "2d28c0da2829606ad7c48fdd9d0f7b43f4870eb6c8c08557de0514069fcd50b9" },
  },
  nightmart: {
    kind: "stage-prop", height: 2.35, labelKo: "심야 마트", labelEn: "Late-night market",
    summaryKo: "음료·간식 냉장 진열대", summaryEn: "Drinks and snacks",
    desktop: { byteLength: 1174660, triangles: 27715, sha256: "39b1bbcea491ccee2120474838870a943241b8b6c771b6a0486ae619e7dba8a8" },
    mobile: { byteLength: 702824, triangles: 27715, sha256: "6bf83e9f8d07ee8055e568a3da20247e3b33f73cd2d5ce0a17dc0fa788e340f0" },
  },
  archive: {
    kind: "stage-prop", height: 3.65, labelKo: "달빛 서가", labelEn: "Moonlight library",
    summaryKo: "아치형 창가와 월넛 서가", summaryEn: "Arched window and walnut shelves",
    desktop: { byteLength: 1188452, triangles: 28666, sha256: "fc74244208e08492e25fe47f35d992b00b996aac23615cab880c54f9012b129f" },
    mobile: { byteLength: 696616, triangles: 28666, sha256: "11b68f6a29daed8cc8cdafb60f7cf964acd58009f742b2453a4c7d954bee1435" },
  },
  atelier: {
    kind: "stage-prop", height: 2.52, labelKo: "작가의 작업실", labelEn: "Artist’s studio",
    summaryKo: "그림 도구와 넓은 작업 책상", summaryEn: "Drawing tools and desk",
    desktop: { byteLength: 1061840, triangles: 25154, sha256: "f6aa94462d1d11f9d3a51e78fb20d4026edcff20d1b9575bf1c2ac54eb246886" },
    mobile: { byteLength: 667124, triangles: 25154, sha256: "1fde58251c3bacc518b2da5e644421be98e7fd7acae28b4440d55ea589909982" },
  },
  rooftop: {
    kind: "stage-prop", height: 3.18, labelKo: "바람 부는 옥상", labelEn: "Breezy rooftop",
    summaryKo: "계단실과 민트색 난간", summaryEn: "Stairwell and railings",
    desktop: { byteLength: 1095340, triangles: 15455, sha256: "e2a74e4bd72dff47a4a210df3874936cea41ecaa933c1d6759c4b47c185406d6" },
    mobile: { byteLength: 478160, triangles: 15455, sha256: "94853fc640aaa713608cafef620e04ce578433c5a1d1404b1d02a6d3aa01ed4a" },
  },
  taeoh: {
    kind: "rigged-character", height: 1.83, labelKo: "태오", labelEn: "Taeoh",
    summaryKo: "밤색 정장과 하늘색 셔츠", summaryEn: "Coffee suit and blue shirt",
    desktop: { byteLength: 2494392, triangles: 77800, sha256: "9a310d493a6f614970288427746f616da2f9c0d76b6255a7c4fc5a3a3b8b14fb" },
    mobile: { byteLength: 1710812, triangles: 51600, sha256: "8aeee252a5daf26fb868a5810a400bffcc01ce45741d14f3e2e02b8c6ec38d97" },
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
  "coffeehouse", "nightmart", "archive", "atelier", "rooftop",
] as const;

/** 지면에 투영한 회전 전의 가로와 깊이. 기존 원고에 추가할 때만 충돌 검사에 쓴다. */
const footprints: Record<WebtoonStageModel, readonly [number, number]> = {
  eunha: [0.7, 0.5],
  coffeehouse: [4.709, 2.023],
  nightmart: [5.506, 1.399],
  archive: [6.168, 1.483],
  atelier: [3.767, 1.039],
  rooftop: [9.812, 2.444],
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
