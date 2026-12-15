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

export interface StudioBg3dEnvironmentProvenance {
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

export interface StudioBg3dEnvironmentCamera {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fovDegrees: number;
}

export interface StudioBg3dEnvironmentAsset {
  readonly id: string;
  readonly kind?: "environment" | "prop";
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

export function defineEnvironment(
  input: Omit<StudioBg3dEnvironmentAsset, "normalization" | "provenance">,
  provenance: StudioBg3dEnvironmentProvenance = V3_PROVENANCE,
): StudioBg3dEnvironmentAsset {
  return Object.freeze({
    ...input,
    tags: Object.freeze([...input.tags]),
    bounds: Object.freeze([...input.bounds]) as readonly [number, number, number],
    camera: freezeCamera(input.camera),
    ...(input.detailCamera && { detailCamera: Object.freeze({
      ...freezeCamera(input.detailCamera), subject: Object.freeze({ ...input.detailCamera.subject }),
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
