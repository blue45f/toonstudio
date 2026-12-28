export type StudioBg3dEnvironmentTheme =
  | "home"
  | "nature"
  | "hospitality"
  | "urban"
  | "education"
  | "healthcare"
  | "heritage"
  | "retail"
  | "transit"
  | "fantasy"
  | "science-fiction";

interface StudioBg3dUnattributedProvenance {
  readonly origin:
    | "original-procedural"
    | "original-procedural-with-cc0-sources"
    | "ai-generated-free-wallet"
    | "ai-generated-paid-plan";
  readonly author: "ToonStudio";
  readonly generator:
    | "scripts/blender/generate_base_cc0_environments.py"
    | "scripts/blender/generate_interior_cc0_environments.py"
    | "scripts/blender/generate_pbr_textured_environments.py"
    | "scripts/blender/generate_botanical_glasshouse.py"
    | "scripts/blender/generate_coastal_signal_station.py"
    | "scripts/blender/generate_botanical_specimen_room.py"
    | "scripts/blender/generate_riverside_park_pavilion.py"
    | "scripts/blender/generate_harbor_boat_repair_shed.py"
    | "scripts/blender/refine_studio_environments.py"
    | "scripts/blender/generate_studio_environment_expansion.py"
    | "scripts/blender/refine_studio_environment_expansion.py"
    | "scripts/blender/generate_reconstructed_pbr_environments.py"
    | "scripts/generate_self_authored_environment_pack.py"
    | "tools/blender/webtoon_hero_bg"
    | "official-tripo-mcp"
    | "meshy-agent";
  readonly blenderVersion: "5.2" | "5.3" | "5.3.0";
  readonly license: "CC0-1.0" | "Tripo Terms of Service - Free User Output" | "Meshy Terms of Service - Paid User Output";
  readonly licenseUrl:
    | "https://creativecommons.org/publicdomain/zero/1.0/"
    | "https://www.tripo3d.ai/terms"
    | "https://www.meshy.ai/terms-of-use";
  readonly attributionRequired: false;
  readonly commercialUse: true;
  readonly externalResources: 0;
  readonly sources?: readonly string[];
  readonly provider?: "Tripo" | "Meshy";
  readonly providerModelVersion?: "v3.0-20250812";
  readonly providerTaskId?: string;
  readonly promptSha256?: `sha256:${string}`;
  readonly nonExclusive?: true;
  readonly providerRetainsRights?: true;
  readonly billingMode?: "free-api-wallet" | "paid-agent-credits";
  readonly paymentMethodUsed?: false;
  readonly creditCost?: number;
  readonly sourcePlan?: "Premium";
  readonly sourceGlbSha256?: `sha256:${string}`;
}

type AttributedProvenance = Omit<StudioBg3dUnattributedProvenance,
  "origin" | "author" | "generator" | "license" | "licenseUrl" | "attributionRequired" | "provider" | "blenderVersion"> & {
  readonly blenderVersion: "4.3.2" | "5.3.0";
  readonly origin: "ai-generated-free-plan" | "original-procedural-with-cc-by-reference";
  readonly author: string;
  readonly generator: "varco-3d" | "toonstudio-procedural";
  readonly provider: "VARCO 3D";
  readonly providerTaskId: string;
  readonly sourceUrl: string;
  readonly sourceGlbSha256: `sha256:${string}`;
  readonly license: "CC BY 4.0";
  readonly licenseUrl: "https://creativecommons.org/licenses/by/4.0/";
  readonly attributionRequired: true;
  readonly attribution: string;
};

export type StudioBg3dEnvironmentProvenance = StudioBg3dUnattributedProvenance | AttributedProvenance;

export interface StudioBg3dEnvironmentCamera {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fovDegrees: number;
}

export interface StudioBg3dEnvironmentAsset {
  readonly id: string;
  readonly kind?: "environment" | "prop" | "character";
  readonly name: string;
  readonly description: string;
  readonly theme: StudioBg3dEnvironmentTheme;
  readonly tags: readonly string[];
  readonly fileName: `${string}.glb`;
  readonly url: `/assets/3d/environments/${string}.glb` | `/assets/3d/toonstudio-props/${string}.glb`;
  readonly thumbnailUrl: `/assets/3d/environments/${string}.png` | `/assets/3d/toonstudio-props/${string}.png`;
  readonly byteSize: number;
  readonly sha256: `sha256:${string}`;
  /** Width, height, and depth in the glTF Y-up metre convention. */
  readonly bounds: readonly [number, number, number];
  readonly camera: StudioBg3dEnvironmentCamera;
  readonly detailCamera?: StudioBg3dEnvironmentCamera & {
    readonly subject: Readonly<{ ko: string; en: string }>;
  };
  readonly normalization: "authored-metres";
  readonly provenance: StudioBg3dEnvironmentProvenance;
}

// V6 개방형 세트는 열린 정면에서 가까운 옆벽 너머로 실내가 드러난다.
const REFINED_INTERIOR_POSITIONS = new Map<string, StudioBg3dEnvironmentCamera["position"]>([
  ["compact_apartment_interior.glb", [4.4, 6.8, 12.257243]],
  ["stylized_cafe_interior.glb", [5.7, 8.1, 16.250237]],
  ["classroom_art_studio.glb", [6.4, 9.4, 18.014439]],
]);

export function getRefinedEnvironmentCamera(asset: StudioBg3dEnvironmentAsset): StudioBg3dEnvironmentCamera {
  const position = REFINED_INTERIOR_POSITIONS.get(asset.fileName);
  return position ? { ...asset.camera, position } : asset.camera;
}

export const V3_PROVENANCE = Object.freeze({
  origin: "original-procedural",
  author: "ToonStudio",
  generator: "scripts/blender/generate_base_cc0_environments.py",
  blenderVersion: "5.2",
  license: "CC0-1.0",
  licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  attributionRequired: false,
  commercialUse: true,
  externalResources: 0,
} as const);

// 개별 세트의 원본 좌표를 기준으로 만든 인물 구도다. 포장마차 전경은 간판과 의자까지 함께 담는다.
const STAGE_INTERIOR_CAMERAS = new Map<string, NonNullable<StudioBg3dEnvironmentAsset["detailCamera"]>>([
  ["ts-bg3d-fashion_boutique-expansion-v2", {
    subject: { ko: "옷걸이 앞", en: "At the clothing rail" },
    position: [-1.56, 1.66, 3.14], target: [-1.22, 1.07, -1.24], fovDegrees: 35.9,
  }],
  ["ts-bg3d-police_interview_room-expansion-v1", {
    subject: { ko: "조사실 책상 옆", en: "Beside the interview desk" },
    position: [3.77, 1.67, 3.59], target: [1.58, 1.08, -0.34], fovDegrees: 34.9,
  }],
  ["ts-bg3d-webtoon_rooftop_utility_platform-v7", {
    subject: { ko: "옥상 물탱크 아래", en: "Under the rooftop tank" },
    position: [-0.82, 1.59, 4.83], target: [0.15, 1.18, 0.97], fovDegrees: 38.6,
  }],
  ["ts-bg3d-webtoon_street_prop_pack-v7", {
    subject: { ko: "거리 벤치 옆", en: "By the street bench" },
    position: [4.34, 1.53, 1.46], target: [0.58, 1.11, -0.35], fovDegrees: 37.3,
  }],
  ["ts-bg3d-webtoon_neighborhood_bus_stop-authored-v1", {
    subject: { ko: "정류장 벤치 앞", en: "By the bus stop bench" },
    position: [-0.06, 1.6, 5.19], target: [0, 1.305, 0.247], fovDegrees: 31.4,
  }],
  ["ts-bg3d-webtoon_rooftop_stairwell_entry-authored-v1", {
    subject: { ko: "옥상 출입문 앞", en: "Outside the rooftop door" },
    position: [-3.98, 1.7, 1.99], target: [-1.3, 1.08, 0.92], fovDegrees: 49,
  }],
  ["ts-bg3d-webtoon_alley_food_cart-authored-v1", {
    subject: { ko: "포장마차 앞", en: "By the food cart" },
    position: [0.339, 1.39, 5.222], target: [0.073, 1.296, 0.823], fovDegrees: 37.5,
  }],
  ["ts-bg3d-webtoon_one_room_furniture_cluster-authored-v1", {
    subject: { ko: "침대 옆 러그", en: "Bedside rug" },
    position: [1.78, 1.38, 4.15], target: [0.174, 1.284, 0.264], fovDegrees: 37.8,
  }],
  ["ts-bg3d-webtoon_apartment_lobby_module-authored-v1", {
    subject: { ko: "현관문 앞", en: "At the lobby doors" },
    position: [0.677, 1.42, 4.177], target: [-0.019, 1.288, 0.014], fovDegrees: 37.4,
  }],
  ["ts-bg3d-webtoon_hanok_courtyard_gate-authored-v1", {
    subject: { ko: "처마 아래", en: "Beneath the eaves" },
    position: [0.75, 1.354, 4.634], target: [0.158, 1.435, 0.456], fovDegrees: 39,
  }],
  ["ts-bg3d-webtoon_convenience_store_fixture_cluster-authored-v1", {
    subject: { ko: "매대 사이 통로", en: "Between the shelves" },
    position: [-4.412, 1.386, 0.248], target: [-0.45, 1.29, 0.07], fovDegrees: 39.7,
  }],
  ["ts-bg3d-webtoon_neighborhood_police_box-authored-v1", {
    subject: { ko: "지구대 앞", en: "Outside the police box" },
    position: [2.267, 1.441, 5.172], target: [0.833, 1.355, 1.12], fovDegrees: 39.6,
  }],
]);

export function defineEnvironment(
  input: Omit<StudioBg3dEnvironmentAsset, "normalization" | "provenance">,
  provenance: StudioBg3dEnvironmentProvenance = V3_PROVENANCE,
): StudioBg3dEnvironmentAsset {
  const detail = input.detailCamera ?? STAGE_INTERIOR_CAMERAS.get(input.id);
  const wide = input.id === "ts-bg3d-webtoon_alley_food_cart-authored-v1"
    ? { ...input.camera, fovDegrees: 56 } : input.camera;
  return Object.freeze({
    ...input,
    tags: Object.freeze([...input.tags]),
    bounds: Object.freeze([...input.bounds]) as readonly [number, number, number],
    camera: freezeCamera(wide),
    ...(detail && { detailCamera: Object.freeze({
      ...freezeCamera(detail), subject: Object.freeze({ ...detail.subject }),
    }) }),
    normalization: "authored-metres",
    provenance,
  });
}

function freezeCamera(camera: StudioBg3dEnvironmentCamera): StudioBg3dEnvironmentCamera {
  return Object.freeze({
    position: Object.freeze([...camera.position]) as readonly [number, number, number],
    target: Object.freeze([...camera.target]) as readonly [number, number, number],
    fovDegrees: camera.fovDegrees,
  });
}
