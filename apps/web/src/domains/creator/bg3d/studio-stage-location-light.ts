import { Euler, Vector3 } from "three";
import { normalizeLighting } from "../contracts/studio-bg3d-scene-document-sections";
import { getStudioBg3dEnvironmentAssetByHash } from "./studio-bg3d-environment-catalog";
import type { StageDialogueHost } from "./studio-stage-dialogue-pair";
import type { StudioBg3dSceneDocument, StudioBg3dVec3 } from "./studio-bg3d-scene-document";

const alleyAssetId = "ts-bg3d-urban_neon_alley-v6";
const alleySky = "#162749";

/** 장소를 두 개 겹쳤거나 작가가 다른 하늘·이미지로 바꾸면 세트 전용 원경을 걷는다. */
export function findStageAlley(
  host: Pick<StageDialogueHost, "customModels" | "attachmentByStorageModelIdRef">
    & { readonly effectivelyVisibleLayerIds?: ReadonlySet<string> },
  background: LocationAtmosphere["background"],
) {
  if (background.mode !== "color" || background.color.toLowerCase() !== alleySky || background.backplate?.enabled) return;
  let anchorId: string | undefined;
  for (const model of host.customModels ?? []) {
    if (!model.modelId || model.visible === false || host.effectivelyVisibleLayerIds?.has(model.id) === false) continue;
    const hash = host.attachmentByStorageModelIdRef?.current.get(model.modelId)?.hash;
    const asset = hash && getStudioBg3dEnvironmentAssetByHash(hash);
    if (!asset || asset.kind === "prop") continue;
    if (asset.id !== alleyAssetId || anchorId) return;
    anchorId = model.id;
  }
  return anchorId;
}

type Lamp = readonly [color: string, intensity: number, direction: StudioBg3dVec3];
interface LocationLight {
  readonly ambient: readonly [color: string, intensity: number];
  readonly key: Lamp;
  readonly fill: Lamp;
  readonly backdrop?: { readonly color: string; readonly fog?: readonly [near: number, far: number] };
}

const softInterior: LocationLight = {
  ambient: ["#e7e8fa", 1.52],
  key: ["#ffe4be", 2.82, [0.77, 0.85, 0.55]],
  fill: ["#d4e7ff", 1.58, [-0.75, 0.3, 0.93]],
  backdrop: { color: "#ecdac8" },
};

// 빛은 검수한 세트의 열린 면에서 들어온다. 같은 파일명의 다른 모델에는 적용하지 않는다.
const LOCATION_LIGHTS = new Map<string, LocationLight>([
  ["ts-bg3d-webtoon_one_room_furniture_cluster-authored-v1", softInterior],
  ["ts-bg3d-webtoon_apartment_lobby_module-authored-v1", softInterior],
  ["ts-bg3d-webtoon_convenience_store_fixture_cluster-authored-v1", {
    ambient: ["#dfeaff", 1.57],
    key: ["#fff0dc", 2.75, [0.32, 1, 0.53]],
    fill: ["#fff4ea", 1.88, [-0.74, 0.42, -0.88]],
  }],
  ["ts-bg3d-fashion_boutique-expansion-v2", {
    ambient: ["#fff3ec", 1.35],
    key: ["#ffe3b4", 2.59, [0.48, 0.73, 1]],
    fill: ["#d0e4fa", 1.23, [-0.93, 0.62, 0.78]],
  }],
  ["ts-bg3d-police_interview_room-expansion-v1", {
    ambient: ["#d4dfef", 1.38],
    key: ["#d8edff", 2.51, [1, 0.58, 0.42]],
    fill: ["#ffd6ad", 1.58, [-0.49, 0.37, 0.86]],
  }],
  ["ts-bg3d-webtoon_rooftop_utility_platform-v7", {
    ambient: ["#c2dbf7", 1.26],
    key: ["#ffde9a", 3.19, [-0.54, 0.79, 0.69]],
    fill: ["#ddf3ff", 1.61, [0.95, 0.52, 0.76]],
  }],
  ["ts-bg3d-webtoon_street_prop_pack-v7", {
    ambient: ["#e2daec", 0.72],
    key: ["#ffdea5", 3.21, [0.56, 0.73, -0.81]],
    fill: ["#d3efff", 1.08, [0.84, 0.43, 0.78]],
  }],
  ["ts-bg3d-webtoon_neighborhood_bus_stop-authored-v1", {
    ambient: ["#d6e7ff", 1.24],
    key: ["#ffe6ad", 2.75, [-0.39, 0.36, 1]],
    fill: ["#cae8ff", 1.64, [0.81, 0.68, 0.67]],
  }],
  ["ts-bg3d-webtoon_rooftop_stairwell_entry-authored-v1", {
    ambient: ["#e5ddf7", 1.2],
    key: ["#ffc981", 3.03, [-0.7, 0.71, 0.87]],
    fill: ["#ccebff", 1.78, [-0.71, 0.48, -0.86]],
  }],
  ["ts-bg3d-classroom_art_studio-v6", {
    ambient: ["#e1e9f9", 1.25],
    key: ["#ffeec7", 3.16, [-0.45, 0.94, 1]],
    fill: ["#e4ecff", 1.46, [1, 0.48, 0.45]],
  }],
  ["ts-bg3d-fantasy_alchemist_workshop_library-v6", {
    ambient: ["#ddc6eb", 1.24],
    key: ["#ffbb83", 3.35, [0.29, 0.27, 1]],
    fill: ["#a9eaff", 1.31, [-0.77, 0.5, 0.59]],
  }],
  ["ts-bg3d-hanok_market_courtyard-v6", {
    ambient: ["#d4e5ff", 1.17],
    key: ["#ffc581", 3.32, [-0.59, 0.35, 1]],
    fill: ["#faeee6", 1.22, [0.84, 0.52, 0.29]],
  }],
  ["ts-bg3d-hospital_emergency_nurse_station-v6", {
    ambient: ["#edf7ff", 1.34],
    key: ["#fffced", 1.75, [0.62, 0.98, 1]],
    fill: ["#c5e1ff", 1.14, [-1, 0.5, 0.46]],
  }],
  ["ts-bg3d-korean_convenience_store_night-v6", {
    ambient: ["#c3d8ff", 1.32],
    key: ["#ddf7ff", 2.21, [0.55, 0.89, 0.78]],
    fill: ["#ffdfbc", 1.12, [-0.8, 0.5, 0.63]],
    backdrop: { color: "#333759" },
  }],
  ["ts-bg3d-scifi_command_corridor-v6", {
    ambient: ["#92a7fa", 1.93],
    key: ["#ffa07b", 3.35, [0.19, 0.19, 1]],
    fill: ["#95d9ff", 3.19, [-0.8, 0.89, 0.71]],
    backdrop: { color: "#111e38" },
  }],
  ["ts-bg3d-seoul_subway_platform-v6", {
    ambient: ["#d5dff3", 1.14],
    key: ["#ffe5b9", 3.58, [-0.38, 0.21, -1]],
    fill: ["#afddff", 1.81, [-0.76, 0.63, 0.63]],
    backdrop: { color: "#273c58", fog: [9, 23] },
  }],
  ["ts-bg3d-stylized_cafe_interior-v6", {
    ambient: ["#f7ecdd", 1.57],
    key: ["#ffe6b4", 2.41, [0.49, 0.72, 1]],
    fill: ["#acdfff", 1.46, [-1, 0.57, 0.53]],
  }],
  [alleyAssetId, {
    ambient: ["#b1b7ff", 1.11],
    key: ["#ff7492", 2.81, [0.32, 0.52, -1]],
    fill: ["#a7ddff", 1.74, [1, 0.63, 0.7]],
    backdrop: { color: alleySky },
  }],
]);

type LocationAtmosphere = Pick<StudioBg3dSceneDocument, "lighting" | "background">;

/** 배치할 때 한 번만 모델과 함께 빛을 돌리고, 이후 편집은 원고의 조명 설정에 맡긴다. */
export function studioStageLocationLight(
  assetId: string,
  rotation: StudioBg3dVec3,
  { lighting, background }: LocationAtmosphere,
): LocationAtmosphere | null {
  const setup = LOCATION_LIGHTS.get(assetId);
  if (!setup || !rotation.every(Number.isFinite)) return null;
  const orientation = new Euler(...rotation);
  const aim = ([color, intensity, direction]: Lamp) => ({
    color, intensity, direction: new Vector3(...direction).applyEuler(orientation).toArray(),
  });
  const { ambient, key, fill, backdrop } = setup;
  return {
    background: backdrop ? {
      ...background, mode: "color", color: backdrop.color,
      ...(assetId === alleyAssetId && { stageScenery: "street" as const }),
      ...(backdrop.fog && {
        fogEnabled: true, fogColor: backdrop.color, fogNear: backdrop.fog[0], fogFar: backdrop.fog[1],
      }),
    } : background,
    lighting: normalizeLighting({
      ...lighting, ambientColor: ambient[0], ambientIntensity: ambient[1],
      key: { ...lighting.key, ...aim(key) },
      fill: { ...lighting.fill, ...aim(fill) },
    }),
  };
}
