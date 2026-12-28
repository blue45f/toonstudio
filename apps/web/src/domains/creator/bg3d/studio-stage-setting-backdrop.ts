import type { StudioStageScenery } from "../contracts/studio-bg3d-scene-document-constants";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { StudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { studioStageBackdrop, type StudioStageSkyId } from "./studio-stage-sky";

export interface StudioStageSettingSky {
  readonly atmosphere: StudioStageSkyId;
  readonly scenery: StudioStageScenery;
  readonly fog?: readonly [near: number, far: number];
}

// 검수한 장소의 원본과 모바일 파일만 같은 원경으로 연다. 가구나 소품에는 풍경을 붙이지 않는다.
const LOCATION_BACKDROPS = new Map<string, StudioStageSettingSky>([
  ["hangang_riverside_pavilion", { atmosphere: "apricot", scenery: "river" }],
  ["coastal_signal_station", { atmosphere: "mist", scenery: "coast" }],
  ["harbor_boat_repair_shed", { atmosphere: "apricot", scenery: "coast" }],
  ["botanical_illustration_room", { atmosphere: "sage", scenery: "park" }],
  ["botanical_glasshouse", { atmosphere: "sage", scenery: "park" }],
  ["fantasy_ruin_courtyard", { atmosphere: "lilac", scenery: "mountains" }],
  ["kr_modern_apartment_living", { atmosphere: "apricot", scenery: "skyline" }],
  ["kr_atelier_cafe_interior", { atmosphere: "linen", scenery: "skyline" }],
  ["kr_highschool_classroom_corridor", { atmosphere: "mist", scenery: "skyline" }],
  ["kr_school_rooftop_hero", { atmosphere: "apricot", scenery: "skyline" }],
  ["kr_seoul_alley_street_hero", { atmosphere: "apricot", scenery: "street" }],
  ["rofan_imperial_palace_hall_balcony", { atmosphere: "apricot", scenery: "mountains" }],
  ["webtoon_street_prop_pack", { atmosphere: "mist", scenery: "street", fog: [14, 42] }],
  ["webtoon_rooftop_utility_platform", { atmosphere: "mist", scenery: "skyline" }],
  ["webtoon_rooftop_stairwell_entry", { atmosphere: "apricot", scenery: "skyline" }],
  ["webtoon_neighborhood_bus_stop", { atmosphere: "apricot", scenery: "street" }],
  ["webtoon_alley_food_cart", { atmosphere: "lilac", scenery: "street" }],
  ["webtoon_hanok_courtyard_gate", { atmosphere: "sage", scenery: "mountains" }],
  ["webtoon_neighborhood_police_box", { atmosphere: "mist", scenery: "street" }],
]);

export function studioLocationSky(asset: Pick<StudioBg3dEnvironmentAsset, "fileName" | "bounds">) {
  return LOCATION_BACKDROPS.get(asset.fileName.replace(/(?:-mobile)?\.glb$/u, ""));
}

function suggestedBackground(setting: StudioStageSettingSky) {
  return {
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background,
    ...studioStageBackdrop(setting.atmosphere, setting.scenery),
    stageScenery: setting.scenery,
    ...(setting.fog && { fogNear: setting.fog[0], fogFar: setting.fog[1] }),
  };
}

/** 교실 같은 기본 세트의 원경이 비어 있을 때만 새 장소에 맞는 하늘을 채운다. */
export function fillStudioStageTemplateBackdrop(document: StudioBg3dSceneDocument, destination: StudioStageSettingSky) {
  if (document.output.transparentBackground || document.shots?.length
    || !jsonStructuresEqual(document.background, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background)) return document;
  return { ...document, background: suggestedBackground(destination) };
}

/** 이전 장소에 자동으로 붙은 원경만 바꾼다. 편집한 하늘·안개·배경판과 투명 출력은 유지한다. */
export function fitStudioStageBackdrop(
  document: StudioBg3dSceneDocument,
  previous: StudioStageSettingSky | undefined,
  destination: StudioStageSettingSky | undefined,
): StudioBg3dSceneDocument["background"] {
  const { background } = document;
  if (!previous || document.output.transparentBackground || document.shots?.length
    || !jsonStructuresEqual(background, suggestedBackground(previous))) return background;
  return destination ? suggestedBackground(destination) : DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background;
}
