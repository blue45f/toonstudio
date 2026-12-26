import type { StudioStageScenery } from "../contracts/studio-bg3d-scene-document-constants";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import type { StudioStageSkyId } from "./studio-stage-sky";
import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { illustrated, illustratedStageEntry, WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { STAGE_COMPANIONS_BY_MODEL } from "./studio-stage-character-props";
import { STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";

const locations = {
  classroom: "tripo-stage-classroom-kit",
  courtyard: "tripo-stage-rofan-courtyard",
} as const;

export type WebtoonStageModel = keyof typeof illustrated | keyof typeof locations | keyof typeof STAGE_COMPANIONS_BY_MODEL;
const recommendedPairs = [
  ["seoyun", "dojin"], ["miryeo", "hajun"], ["eunha", "taeoh"],
  ["seoha", "yugyeom"], ["haeri", "dohun"],
  ["hyeonju", "harim"], ["chaeon-ink", "kyohan-ink"],
  ["hyeon", "sian"], ["dahye", "taekyung"],
  ["hwayun", "minjun"], ["yeonhwa", "wonjae"],
] as const;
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
  "comic-loft", "persimmon-yard", "record-arcade", "riverside-promenade",
  "starlit-pass", "tavern-wall", "gilded-balcony", "station-rain",
  "spring-metro", "roof-tower", "cloud-balcony", "medical-corridor",
  "evening-school", "night-walk", "sunset-books",
] as const;

/** 지면에 투영한 회전 전의 가로와 깊이. 기존 원고에 추가할 때만 충돌 검사에 쓴다. */
const footprints: Record<WebtoonStageModel, readonly [number, number]> = {
  "ribbon-cat": [0.36, 0.36],
  "scarf-corgi": [0.66, 0.66],
  seoha: [0.7, 0.55],
  yugyeom: [0.7, 0.55],
  haeri: [0.7, 0.55],
  dohun: [0.7, 0.55],
  hyeonju: [0.7, 0.55],
  harim: [0.7, 0.55],
  "chaeon-ink": [0.7, 0.55],
  "kyohan-ink": [0.7, 0.55],
  hyeon: [0.7, 0.55],
  sian: [0.7, 0.55],
  dahye: [1.01, 0.88],
  taekyung: [0.7, 0.55],
  hwayun: [0.7, 0.55],
  minjun: [0.7, 0.55],
  yeonhwa: [0.7, 0.55],
  wonjae: [0.7, 0.55],
  "comic-loft": [5.6, 10.1],
  "persimmon-yard": [8.541, 3.602],
  "record-arcade": [7.37, 4.894],
  "riverside-promenade": [14.4, 12.801],
  "starlit-pass": [6.717, 0.685],
  "tavern-wall": [5.387, 3.878],
  "gilded-balcony": [7.199, 1.859],
  "station-rain": [8.602, 6.703],
  "spring-metro": [8.2, 10.4],
  "roof-tower": [4.17, 4.116],
  "cloud-balcony": [6.4, 0.592],
  "medical-corridor": [6.215, 1.53],
  "evening-school": [11.813, 1.272],
  "night-walk": [6.386, 3.16],
  "sunset-books": [6.288, 2.438],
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
  patisserie: [5.77, 5.21], camellia: [6.22, 2.72],
  "orangerie": [7.45, 2.58],
  seoyun: [0.65, 0.5], dojin: [0.65, 0.5], miryeo: [0.72, 0.55], hajun: [0.74, 0.57],
};

export interface StudioWebtoonStageEntry extends StudioStageActorCatalogEntry {
  readonly triangles: number;
}

export function webtoonStageModel(model: WebtoonStageModel, profile: StudioBg3dDeviceProfile): StudioWebtoonStageEntry {
  if (model === "ribbon-cat" || model === "scarf-corgi") return STAGE_COMPANIONS_BY_MODEL[model];
  if (model === "classroom" || model === "courtyard") {
    const entry = STUDIO_STAGE_TRIPO_SET_PACK.find(item => item.id === locations[model]);
    if (!entry) throw new Error("장면에 사용할 배경을 찾지 못했습니다.");
    return entry;
  }
  return illustratedStageEntry(model, profile);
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
    withCast: { position: [0.31, 1.48, 6.78], target: [0.075, 1.24, 0.02], fovDegrees: 31, castGuide: [-0.9967, 0.9446, 1.4214, -1.409, 0.2179, -0.9315] },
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
    withCast: { position: [-0.45, 1.73, 8.75], target: [0, 1.86, 0], fovDegrees: 32, castGuide: [-1.1445, 1.1639, 1.9976, -2.0792, 0.1302, -2.0367] },
    setOnly: { position: [0.38, 1.82, 8.23], target: [0, 2.04, -0.72], fovDegrees: 32 },
    members: [
      { model: "orangerie", positionOffset: [0, 0, -1.91], rotationYRadians: 0 },
      { model: "miryeo", positionOffset: [-0.85, 0, 0.67], rotationYRadians: 0.9, poseId: "dialogue-explain" },
      { model: "hajun", positionOffset: [0.8, 0, 0.45], rotationYRadians: -0.83, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "coffee-break", labelKo: "오후의 커피", labelEn: "An afternoon coffee",
    atmosphere: "sage", scenery: "room",
    withCast: { position: [1.24054879, 1.56319837, 5.62263605], target: [0.07054879, 1.14319837, 0.00263605], fovDegrees: 31, castGuide: [-1.3401, 0.8512, 0.7667, -1.0713, 0.0137, -0.5853] },
    setOnly: { position: [1.66, 1.62, 5.5], target: [0, 1.32, -1.37], fovDegrees: 31 },
    members: [
      { model: "coffeehouse", positionOffset: [0, 0, -1.47], rotationYRadians: -0.045 },
      { model: "eunha", positionOffset: [-0.72, 0, 0.34], rotationYRadians: 0.73, poseId: "contrapposto-idle" },
      { model: "taeoh", positionOffset: [0.73, 0, 0.46], rotationYRadians: -0.92, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "river-friends", labelKo: "벚꽃길 산책 친구들", labelEn: "A walk under cherry blossoms",
    atmosphere: "apricot", scenery: "river",
    withCast: { position: [0.32, 0.92, 4.92], target: [0, 0.98, 0.35], fovDegrees: 33, castGuide: [-1.377, 1.3515, 0.4575, -0.4507, 0.1781, -0.2593] },
    setOnly: { position: [-0.32, 0.52, 3.54], target: [0.02, 0.48, 0.76], fovDegrees: 30 },
    members: [
      { model: "riverside-promenade", positionOffset: [0, 0, -3.2], rotationYRadians: 0 },
      { model: "ribbon-cat", positionOffset: [-0.28, 0.04, 0.9], rotationYRadians: -0.36 },
      { model: "scarf-corgi", positionOffset: [0.36, 0.04, 0.78], rotationYRadians: -0.8 },
      { model: "dojin", positionOffset: [-1.02, 0.04, 0.36], rotationYRadians: 0.74, poseId: "dialogue-explain" },
      { model: "seoyun", positionOffset: [1.02, 0.04, 0.36], rotationYRadians: -0.67, poseId: "contrapposto-idle" },
    ],
  },
  {
    id: "after-class", labelKo: "방과 후 교실", labelEn: "After class",
    atmosphere: "linen", scenery: "room",
    withCast: { position: [0.61, 1.61, 5.38], target: [-0.13, 0.91, 0.03], fovDegrees: 32, castGuide: [-1.2816, 0.6851, 0.7078, -1.0462, 0.0567, -0.3012] },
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
    withCast: { position: [1.302137, 1.39279232, 4.28800092], target: [0.052137, 0.93279232, -0.39199908], fovDegrees: 34, castGuide: [0.034, 0.7876, 1.7656, -0.8655, 0.0117, -0.2242] },
    setOnly: { position: [0.85, 1.46, 3.63], target: [-0.35, 1.1, -0.84], fovDegrees: 34 },
    members: [
      { model: "garden", positionOffset: [-0.35, 0, -0.86], rotationYRadians: 0.12 },
      { model: "seoyun", positionOffset: [0.71, 0, 0.31], rotationYRadians: -0.49, poseId: "contrapposto-idle" },
    ],
  },
  {
    id: "midnight-library", labelKo: "서가의 밀담", labelEn: "Secrets in the stacks",
    atmosphere: "lilac", scenery: "room",
    withCast: { position: [0.09, 1.67, 7.11], target: [0, 1.56, 0], fovDegrees: 32, castGuide: [-1.2435, 0.9497, 1.3049, -1.5335, -0.0009, -1.3374] },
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
    withCast: { position: [1.08046841, 1.55000215, 5.352433], target: [0.05046841, 1.10000215, 0.002433], fovDegrees: 31, castGuide: [0.1874, 1.0608, 2.0349, -0.8039, 0.0131, -0.4802] },
    setOnly: { position: [1.19, 1.71, 4.88], target: [0, 1.18, -0.93], fovDegrees: 30 },
    members: [
      { model: "atelier", positionOffset: [-0.21, 0, -1.06], rotationYRadians: -0.07 },
      { model: "eunha", positionOffset: [0.82, 0, 0.39], rotationYRadians: -0.4, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "bakery", labelKo: "제과점 앞에서", labelEn: "Outside the bakery",
    atmosphere: "apricot", scenery: "street",
    withCast: { position: [1.22, 1.65, 6.61], target: [0, 1.38, 0], fovDegrees: 31, castGuide: [-1.4953, 1.056, 1.0238, -1.2257, 0.0172, -1.0258] },
    setOnly: { position: [3.92, 2.39, 7.66], target: [0, 1.41, -2], fovDegrees: 30 },
    members: [
      { model: "patisserie", positionOffset: [0, 0, -3.2], rotationYRadians: -0.05 },
      { model: "seoyun", positionOffset: [-0.99, 0, 0.48], rotationYRadians: 0.63, poseId: "walk-forward" },
      { model: "dojin", positionOffset: [0.84, 0, 0.56], rotationYRadians: -0.58, poseId: "contrapposto-idle" },
    ],
  },
  {
    id: "hanok", labelKo: "동백꽃 대문", labelEn: "Camellia gate",
    atmosphere: "mist", scenery: "park",
    withCast: { position: [-0.73, 1.74, 6.77], target: [0, 1.48, -0.1], fovDegrees: 31, castGuide: [-1.0806, -0.2224, 1.381, -2.6539, 0.0089, -1.181] },
    setOnly: { position: [-2.63, 1.87, 6.81], target: [0, 1.55, -1.64], fovDegrees: 31 },
    members: [
      { model: "camellia", positionOffset: [0, 0, -2], rotationYRadians: 0.06 },
      { model: "seoyun", positionOffset: [-0.72, 0, 0.45], rotationYRadians: -0.2, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "after-hours", labelKo: "야식 고르기", labelEn: "Midnight snack",
    atmosphere: "lilac", scenery: "street",
    withCast: { position: [-1.15, 1.58, 6.74], target: [-0.08, 1.05, 0], fovDegrees: 31, castGuide: [0.175, 1.0284, 2.717, -1.4706, 0.4762, -0.8034] },
    setOnly: { position: [-1.48, 1.61, 6.6], target: [0, 1.13, -1], fovDegrees: 31 },
    members: [
      { model: "nightmart", positionOffset: [0, 0, -1.16], rotationYRadians: 0.035 },
      { model: "dojin", positionOffset: [0.45, 0, 0.47], rotationYRadians: -0.31, poseId: "confident-crossed" },
    ],
  },
  {
    id: "skyline", labelKo: "옥상에서", labelEn: "On the rooftop",
    atmosphere: "mist", scenery: "skyline",
    withCast: { position: [0.36, 1.65, 10.48], target: [-0.1, 1.33, 0], fovDegrees: 33, castGuide: [-0.4732, 1.5588, 3.6383, -2.4594, 1.1911, -2.0895] },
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
    withCast: { position: [0.54008669, 1.35070981, 5.65097978], target: [0.01008669, 1.23070981, -0.33902022], fovDegrees: 33, castGuide: [-1.2797, 0.9282, 0.9401, -1.0779, 0.0142, -0.7048] },
    setOnly: { position: [0.78, 2.36, 7.5], target: [0.1, 1.36, -1.82], fovDegrees: 33 },
    members: [
      { model: "courtyard", positionOffset: [0.1, 0, -2.31], rotationYRadians: -0.17 },
      { model: "dojin", positionOffset: [-0.78, 0, 0.44], rotationYRadians: 0.38, poseId: "walk-forward" },
      { model: "seoyun", positionOffset: [0.64, 0, 0.58], rotationYRadians: -0.42, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "cherry-river", labelKo: "한강에서 다시", labelEn: "Back by the river",
    atmosphere: "mist", scenery: "river",
    withCast: { position: [-0.05, 1.55, 6.6], target: [-0.035, 1.28, 0.1], fovDegrees: 30.5, castGuide: [-0.9672, 1.0211, 1.3514, -1.2807, 0.1885, -0.8914] },
    setOnly: { position: [0.55, 2.08, 7.37], target: [-0.03, 1.57, -0.98], fovDegrees: 29.5 },
    members: [
      { model: "riverside-promenade", positionOffset: [0, 0, -3.2], rotationYRadians: 0 },
      { model: "sian", positionOffset: [-0.67, 0.04, 0.38], rotationYRadians: 0.92, poseId: "dialogue-explain" },
      { model: "hyeon", positionOffset: [0.67, 0.04, 0.38], rotationYRadians: -0.98, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "before-sunrise", labelKo: "첫차가 오기 전", labelEn: "Before the first train",
    atmosphere: "linen", scenery: "room",
    withCast: { position: [0.41, 1.38, 4.77], target: [-0.09, 1.115, 0.23], fovDegrees: 31.4, castGuide: [-0.8755, 1.0159, 0.882, -0.622, 0.0547, -0.1743] },
    setOnly: { position: [0.85, 1.47, 5.6], target: [0, 1.38, -0.57], fovDegrees: 31, frameInsideSet: true },
    members: [
      { model: "comic-loft", positionOffset: [-0.08, 0, -0.42], rotationYRadians: -0.038 },
      { model: "seoha", positionOffset: [-0.59, 0.163, 0.24], rotationYRadians: 0.62, poseId: "relaxed-stand" },
      { model: "yugyeom", positionOffset: [0.61, 0.164, 0.36], rotationYRadians: -0.8, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "palace-letter", labelKo: "달빛 아래 서약", labelEn: "A moonlit vow",
    atmosphere: "lilac", scenery: "mountains",
    withCast: { position: [0.18, 0.77, 5.53], target: [0, 1.31, 0.12], fovDegrees: 34, castGuide: [-1.0458, 1.0283, 0.9382, -1.1201, 0.01, -0.752] },
    setOnly: { position: [0.53, 1.87, 7.56], target: [0.04, 2.22, -0.97], fovDegrees: 33 },
    members: [
      { model: "starlit-pass", positionOffset: [0, 0, -1.16], rotationYRadians: 0 },
      { model: "chaeon-ink", positionOffset: [-0.69, 0, 0.64], rotationYRadians: 0.89, poseId: "dialogue-explain" },
      { model: "kyohan-ink", positionOffset: [0.66, 0, 0.17], rotationYRadians: -0.54, poseId: "confident-crossed" },
    ],
  },
  {
    id: "train-door", labelKo: "다음 역에서", labelEn: "The next stop",
    atmosphere: "mist", scenery: "room",
    withCast: { position: [-1.13, 1.5, 5.04], target: [0, 1.11, 0.08], fovDegrees: 31, castGuide: [-1.2336, 1.0352, 0.5945, -0.9678, -0.0092, -0.4563] },
    setOnly: { position: [0.85, 1.39, 5.68], target: [-0.08, 1.29, -0.6], fovDegrees: 31.5, frameInsideSet: true },
    members: [
      { model: "spring-metro", positionOffset: [-0.235890173, 0, 1.634931785], rotationYRadians: -0.065 },
      { model: "haeri", positionOffset: [-0.77, 0, 0.14], rotationYRadians: 0.31, poseId: "contrapposto-idle" },
      { model: "dohun", positionOffset: [0.68, 0, 0.02], rotationYRadians: -0.71, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "autumn-meeting", labelKo: "감이 익을 무렵", labelEn: "When persimmons ripen",
    atmosphere: "apricot", scenery: "mountains",
    withCast: { position: [0.76, 1.19, 5.2], target: [0.09, 1.145, 0.05], fovDegrees: 31.6, castGuide: [-1.048, 0.9197, 0.808, -0.9425, 0.0145, -0.4958] },
    setOnly: { position: [1.58, 1.4, 7.7], target: [-0.37, 1.71, -1.68], fovDegrees: 33 },
    members: [
      { model: "persimmon-yard", positionOffset: [-0.83, 0, -2.14], rotationYRadians: 0.07 },
      { model: "dahye", positionOffset: [-0.52, 0, 0.47], rotationYRadians: 0.55, poseId: "relaxed-stand" },
      { model: "taekyung", positionOffset: [0.73, 0, 0.22], rotationYRadians: -0.92, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "song-request", labelKo: "처음 들은 노래", labelEn: "A song for two",
    atmosphere: "sage", scenery: "street",
    withCast: { position: [1.4206013, 1.57282142, 5.24250066], target: [0.1606013, 1.06282142, 0.00250066], fovDegrees: 29.5, castGuide: [-1.3014, 0.8689, 0.5462, -0.9373, 0.0127, -0.3968] },
    setOnly: { position: [1.69, 1.91, 6.23], target: [0.13, 1.41, -2.1], fovDegrees: 29 },
    members: [
      { model: "record-arcade", positionOffset: [0.38, 0, -2.94], rotationYRadians: -0.06 },
      { model: "minjun", positionOffset: [-0.65, 0, 0.52], rotationYRadians: 0.64, poseId: "dialogue-explain" },
      { model: "hwayun", positionOffset: [0.76, 0, 0.29], rotationYRadians: -0.33, poseId: "contrapposto-idle" },
    ],
  },
  {
    id: "winter-inn", labelKo: "여관의 불빛", labelEn: "Light at the inn",
    atmosphere: "apricot", scenery: "mountains",
    withCast: { position: [-0.82, 1.51, 4.74], target: [-0.22, 1.05, 0.08], fovDegrees: 32.3, castGuide: [-0.9587, 1.0388, 0.8686, -0.7759, 0.0583, -0.3663] },
    setOnly: { position: [1.11, 1.53, 4.64], target: [-0.31, 1.45, -1.42], fovDegrees: 31 },
    members: [
      { model: "tavern-wall", positionOffset: [-0.32, 0, -2.34], rotationYRadians: 0.038 },
      { model: "kyohan-ink", positionOffset: [-0.86, 0, 0.09], rotationYRadians: 0.77, poseId: "confident-crossed" },
      { model: "chaeon-ink", positionOffset: [0.44, 0, 0.26], rotationYRadians: -0.87, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "terrace-secret", labelKo: "등꽃 아래 약속", labelEn: "Under the wisteria",
    atmosphere: "lilac", scenery: "mountains",
    withCast: { position: [-0.76, 0.99, 5.81], target: [-0.03, 1.247, 0.1], fovDegrees: 31, castGuide: [-1.019, 1.0915, 0.9775, -1.01, 0.0372, -0.6986] },
    setOnly: { position: [0.51, 1.56, 7.62], target: [0.15, 1.92, -1.28], fovDegrees: 30 },
    members: [
      { model: "gilded-balcony", positionOffset: [0.13, 0, -1.42], rotationYRadians: -0.037 },
      { model: "taekyung", positionOffset: [-0.74, 0, 0.37], rotationYRadians: 0.59, poseId: "relaxed-stand" },
      { model: "dahye", positionOffset: [0.64, 0, 0.3], rotationYRadians: -0.53, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "platform-farewell", labelKo: "마지막 배웅", labelEn: "One last goodbye",
    atmosphere: "apricot", scenery: "street",
    withCast: { position: [0.16, 1.18, 5.62], target: [0.08, 1.265, 0.06], fovDegrees: 32, castGuide: [-1.1508, 1.0407, 0.8543, -1.0214, 0.0049, -0.7262] },
    setOnly: { position: [2.07, 2.33, 8.17], target: [0.29, 2.26, -3.38], fovDegrees: 32 },
    members: [
      { model: "station-rain", positionOffset: [0.42, 0, -4.18], rotationYRadians: -0.093 },
      { model: "yeonhwa", positionOffset: [-0.72, 0, 0.41], rotationYRadians: 0.78, poseId: "dialogue-explain" },
      { model: "wonjae", positionOffset: [0.79, 0, 0.22], rotationYRadians: -0.82, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "rooftop-talk", labelKo: "옥상에서 잠깐", labelEn: "A moment on the roof",
    atmosphere: "mist", scenery: "skyline",
    withCast: { position: [-0.43, 1.4, 4.91], target: [0.02, 1.025, 0.16], fovDegrees: 31, castGuide: [-1.06, 1.0446, 0.6228, -0.7477, -0.0082, -0.2766] },
    setOnly: { position: [1.46, 1.56, 5.54], target: [-0.51, 1.38, -1.7], fovDegrees: 31 },
    members: [
      { model: "roof-tower", positionOffset: [-0.82, 0, -2.63], rotationYRadians: 0.085 },
      { model: "harim", positionOffset: [-0.72, 0, 0.4], rotationYRadians: 0.67, poseId: "dialogue-explain" },
      { model: "hyeonju", positionOffset: [0.69, 0, 0.22], rotationYRadians: -0.66, poseId: "confident-crossed" },
    ],
  },
  {
    id: "window-call", labelKo: "아침 창가에서", labelEn: "By the morning window",
    atmosphere: "linen", scenery: "room",
    withCast: { position: [0.38043828, 1.44191202, 4.5340005], target: [-0.08956172, 0.98591202, 0.2440005], fovDegrees: 31, castGuide: [-0.6351, 0.2299, 1.0151, -1.4874, 0.0115, -0.1787] },
    setOnly: { position: [-0.72, 1.59, 4.26], target: [0, 1.33, -0.57], fovDegrees: 30, frameInsideSet: true },
    members: [
      { model: "cloud-balcony", positionOffset: [-0.04, 0, -0.75], rotationYRadians: -0.08 },
      { model: "sian", positionOffset: [-0.21, 0, 0.25], rotationYRadians: 0.46, poseId: "contrapposto-idle" },
    ],
  },
  {
    id: "night-duty", labelKo: "회진이 끝나고", labelEn: "After rounds",
    atmosphere: "mist", scenery: "room",
    withCast: { position: [1.19, 1.46, 4.87], target: [0.03, 1.048, 0.05], fovDegrees: 31.9, castGuide: [-1.1143, 0.8522, 0.8828, -0.8841, -0.0058, -0.3529] },
    setOnly: { position: [-1.64, 1.5, 5.69], target: [0.07, 1.35, -1], fovDegrees: 31 },
    members: [
      { model: "medical-corridor", positionOffset: [0, 0, -1.16], rotationYRadians: -0.13 },
      { model: "hyeonju", positionOffset: [-0.66, 0, 0.21], rotationYRadians: 0.38, poseId: "walk-forward" },
      { model: "minjun", positionOffset: [0.63, 0, 0.37], rotationYRadians: -0.62, poseId: "dialogue-explain" },
    ],
  },
  {
    id: "school-gate", labelKo: "종이 울린 뒤", labelEn: "After the bell",
    atmosphere: "apricot", scenery: "street",
    withCast: { position: [0.25, 1.27, 5.97], target: [0.03, 1.26, 0.2], fovDegrees: 30.5, castGuide: [-1.1994, 1.0114, 0.9082, -1.073, 0.0229, -0.7273] },
    setOnly: { position: [-1.2, 1.51, 8.2], target: [0, 1.53, -1.55], fovDegrees: 28 },
    members: [
      { model: "evening-school", positionOffset: [-0.01, 0, -1.83], rotationYRadians: 0.022 },
      { model: "haeri", positionOffset: [-0.74, 0, 0.52], rotationYRadians: 0.27, poseId: "walk-forward" },
      { model: "harim", positionOffset: [0.68, 0, 0.24], rotationYRadians: -0.57, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "alley-return", labelKo: "집으로 가는 길", labelEn: "The way home",
    atmosphere: "lilac", scenery: "street",
    withCast: { position: [-0.97, 0.92, 5.4], target: [0.14, 1.25, 0.02], fovDegrees: 31.5, castGuide: [-1.1882, 0.9591, 0.8112, -0.9549, -0.0044, -0.6443] },
    setOnly: { position: [1.75, 1.52, 7.83], target: [0.19, 2.41, -2.11], fovDegrees: 32 },
    members: [
      { model: "night-walk", positionOffset: [0.37, 0, -2.27], rotationYRadians: -0.11 },
      { model: "hyeon", positionOffset: [-0.68, 0, 0.26], rotationYRadians: 0.22, poseId: "walk-forward" },
      { model: "sian", positionOffset: [0.62, 0, 0.51], rotationYRadians: -0.67, poseId: "relaxed-stand" },
    ],
  },
  {
    id: "used-books", labelKo: "서점 앞의 우연", labelEn: "A chance encounter",
    atmosphere: "apricot", scenery: "street",
    withCast: { position: [0.57, 1.5, 4.9], target: [0, 1.054, 0.3], fovDegrees: 31.4, castGuide: [-1.1234, 0.8947, 0.6652, -0.8622, 0.0407, -0.3384] },
    setOnly: { position: [-1.23, 1.7, 5.93], target: [-0.08, 1.46, -1.43], fovDegrees: 31.4 },
    members: [
      { model: "sunset-books", positionOffset: [-0.18, 0, -1.99], rotationYRadians: 0.088 },
      { model: "yugyeom", positionOffset: [-0.76, 0, 0.38], rotationYRadians: 0.79, poseId: "dialogue-explain" },
      { model: "seoha", positionOffset: [0.56, 0, 0.24], rotationYRadians: -0.72, poseId: "relaxed-stand" },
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
    const name = `${id}${withCast ? "" : "-set"}.webp`;
    return { thumbnail: `${WEBTOON_STAGE_FOLDER}/${name}`, fullSource: `${WEBTOON_STAGE_FOLDER}/previews/${name}`, layers: undefined };
  }
  const base = `${WEBTOON_STAGE_FOLDER}/previews/${id}`;
  return {
    thumbnail: `${base}-stage.webp`,
    fullSource: undefined,
    layers: cast.slice(0, count).map((actor, seat) => `${base}-${seat ? "right" : "left"}-${actor}.webp`),
  };
}
