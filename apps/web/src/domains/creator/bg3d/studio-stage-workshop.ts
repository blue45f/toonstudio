import {
  CERAMIC_SHELVES, GALLERY_CURATOR, POTTERY_MENTOR, STAR_ATLAS_KEEPER, WORKSHOP_STOOL, type AttributedStageModel,
} from "../contracts/studio-bg3d-attributed-props";
import { defineEnvironment, type StudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-definition";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";

const directory = "/assets/3d/toonstudio-props/workshop";

export function createStageDisplayModel(
  model: AttributedStageModel,
  bounds: StudioBg3dEnvironmentAsset["bounds"],
  name: string,
  description: string,
  summaryEn: string,
  tags: string[],
  kind: "character" | "prop" | "tabletop" | "seat" = "character",
  theme: StudioBg3dEnvironmentAsset["theme"] = "education",
) {
  const { id, title, sha256, byteSize, provenance } = model;
  const height = bounds[1], actor = kind === "character", tabletop = kind === "tabletop";
  const span = Math.max(...bounds), flat = height < span * 0.25;
  const asset = defineEnvironment({
    id, kind: actor ? "character" : "prop", name, description, tags, theme,
    fileName: `${id}.glb`, url: `${directory}/${id}.glb`, thumbnailUrl: `${directory}/${id}.png`,
    bounds, sha256, byteSize,
    camera: {
      position: actor ? [0.27, height * 0.75, height * 1.9]
        : tabletop || kind === "seat" ? [span * 0.58, height * 0.5 + span * (flat ? 1.8 : 0.84), span * (flat ? 0.9 : 1.88)]
        : [0.68, 1.6, 5.97],
      target: [0, height * 0.5, 0], fovDegrees: 38,
    },
  }, provenance);
  const entry: StudioStageActorCatalogEntry = Object.freeze({
    id, kind: actor ? "rigged-character" : "stage-prop",
    labelKo: name, labelEn: title, summaryKo: description, summaryEn,
    badgeKo: actor ? "전신 · 손 포즈" : kind === "seat" ? "좌석" : tabletop ? "탁상 소품" : "인물 뒤 배경",
    badgeEn: actor ? "Body & hand poses" : kind === "seat" ? "Seat" : tabletop ? "Tabletop prop" : "Backdrop",
    assetUrl: asset.url, thumbnailUrl: asset.thumbnailUrl, sha256: sha256.slice(7), byteLength: byteSize,
    rightsLicenseTier: provenance.license, attribution: provenance.attribution,
    sourceUrl: provenance.sourceUrl, licenseUrl: provenance.licenseUrl,
    defaultHeightMeters: actor ? height : null, ...(!actor && { furnitureHeightMeters: height }),
  });
  return { asset, entry };
}

const mentor = createStageDisplayModel(
  POTTERY_MENTOR, [0.871556, 1.72, 0.340994], "도예 선생님",
  "남색 앞치마를 두른 도예가. 손을 내밀며 작업 순서를 설명해요.",
  "A potter in an indigo apron, ready to demonstrate a technique.", ["도예", "선생님", "공방", "작업복", "potter"],
);
const curator = createStageDisplayModel(
  GALLERY_CURATOR, [0.78549, 1.85, 0.378386], "전시 기획자",
  "살구색 셔츠에 소매를 걷은 기획자. 공방을 찾은 손님으로 연출해 보세요.",
  "A visiting curator in a rolled-sleeve apricot shirt.", ["기획자", "전시", "갤러리", "손님", "curator"],
);
const keeper = createStageDisplayModel(
  STAR_ATLAS_KEEPER, [0.990777, 1.79, 0.308592], "별지도 기록관",
  "짧은 망토와 금빛 견장을 단 기록관. 별을 가리키거나 두 팔을 모을 수 있어요.",
  "An archivist in a short cape with gold epaulettes.", ["천문대", "판타지", "기록관", "망토", "archivist"],
);
export const WORKSHOP_BACKDROP = createStageDisplayModel(
  CERAMIC_SHELVES, [3.787775, 2.21, 0.862052], "도예 공방 창가",
  "창 양옆으로 청자와 화병을 진열한 원목 선반. 인물 뒤에 놓아 대화 장면을 만들어요.",
  "A timber display of pottery framing a studio window.", ["공방", "창가", "도예", "선반", "shelves"], "prop",
);

export const WORKSHOP_SEAT = createStageDisplayModel(
  WORKSHOP_STOOL, [0.357611, 0.445, 0.356358], "낮은 작업 의자",
  "남색 방석을 단풍나무 다리 세 개가 받치고 있어요. 앉는 면의 높이는 약 44cm예요.",
  "A three-legged maple stool with a piped navy cushion and brass tacks.",
  ["의자", "공방", "스툴", "착석", "걸상", "앉기", "도예", "stool", "seat"], "seat", "retail",
);

export const WORKSHOP_ASSETS = Object.freeze([mentor.asset, curator.asset, keeper.asset, WORKSHOP_BACKDROP.asset, WORKSHOP_SEAT.asset]);
export const WORKSHOP_CAST = Object.freeze([mentor.entry, curator.entry, keeper.entry]);
export const CERAMIC_WORKSHOP = WORKSHOP_BACKDROP.entry;
const workshopSky = { atmosphere: "apricot", scenery: "room" } as const;

/** 발밑을 기준으로 배치한다. 가구 깊이를 포함해도 두 인물이 선반에 닿지 않는다. */
const greeting: readonly StageSpawnSpec[] = [
  {
    entry: CERAMIC_WORKSHOP, positionOffset: [0, 0, -1.02],
    initialCamera: {
      position: [0.55, 1.51, 3.63], target: [0, 1.06, 0], fovDegrees: 37,
      ...workshopSky,
      castGuide: [-0.73117, 0.71812, 0.96851, -0.85454, -0.03832, -0.27802],
    },
  },
  { entry: mentor.entry, mutualGaze: true, positionOffset: [-0.51, 0, 0], rotationYRadians: 0.91, poseId: "dialogue-explain" },
  { entry: curator.entry, mutualGaze: true, positionOffset: [0.51, 0, 0], rotationYRadians: -1.19, poseId: "relaxed-stand" },
];

export const WORKSHOP_SCENE = Object.freeze({
  id: "workshop-greeting", ...workshopSky,
  models: Object.freeze(greeting), thumbnailUrl: `${directory}/workshop-greeting.png`,
});
