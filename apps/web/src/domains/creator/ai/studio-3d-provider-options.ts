import type { UnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";

import type { Studio3dGenerationCreateInput, Studio3dGenerationMode, Studio3dGenerationProviderId } from "./studio-3d-generation-client";

export const STUDIO_3D_PROVIDERS = ["hyper3d-rodin", "varco-3d", "tripo-3d", "meshy-3d"] as const;
export const STUDIO_3D_PROVIDER_LABELS: Readonly<Record<Studio3dGenerationProviderId, string>> = {
  "hyper3d-rodin": "Hyper3D / Rodin",
  "varco-3d": "VARCO 3D",
  "tripo-3d": "Tripo Developer",
  "meshy-3d": "Meshy",
};

export function studio3dProviderKey(settings: UnifiedAiAuxSettings, provider: string): string | undefined {
  if (provider === "tripo-3d") return settings.tripoApiKey || undefined;
  if (provider === "meshy-3d") return settings.meshyApiKey || undefined;
  if (provider === "varco-3d") return settings.varcoApiKey ? `varco:${settings.varcoApiKey.replace(/^varco:/u, "")}` : undefined;
  if (provider === "hyper3d-rodin") return settings.hyper3dApiKey || undefined;
  return undefined;
}

export type Studio3dQualityPreset = "blockout" | "webtoon" | "line-tone" | "character" | "quality";

const PRESETS = {
  blockout: { meshMode: "Raw", material: "None", textureResolution: 2048, targetFaceCount: 5_000 },
  webtoon: { meshMode: "Raw", material: "PBR", textureResolution: 2048, targetFaceCount: 20_000 },
  "line-tone": { meshMode: "Quad", material: "Shaded", textureResolution: 2048, targetFaceCount: 30_000 },
  character: { meshMode: "Quad", material: "PBR", textureResolution: 4096, targetFaceCount: 60_000 },
  quality: { meshMode: "Quad", material: "PBR", textureResolution: 4096, targetFaceCount: 100_000 },
} as const;

export function studio3dProviderOptions(provider: Exclude<Studio3dGenerationProviderId, "varco-3d">, preset: Studio3dQualityPreset,
  seed: number, targetFaceCount?: number): Studio3dGenerationCreateInput["options"] {
  const common = { ...PRESETS[preset], provider, geometryFormat: "GLB", seed, symmetry: true,
    ...(targetFaceCount === undefined ? {} : { targetFaceCount }) };
  if (provider === "hyper3d-rodin") return { ...common, tier: preset === "quality" ? "Gen-2.5-High" : "Gen-2.5-Medium",
    ...(preset === "character" ? { pose: "T-pose" } : {}) };
  if (provider === "meshy-3d") return { ...common, shouldTexture: preset !== "blockout", textureModel: "meshy-7",
    ...(preset === "character" ? { poseMode: "t-pose" } : {}) };
  return { ...common, meshMode: "Raw", autoSize: true,
    ...(preset === "quality" ? { textureQuality: "detailed" } : {}),
    ...(preset === "character" ? { taPose: true } : {}) };
}

export function studio3dMaxReferenceImages(provider: Studio3dGenerationProviderId): number {
  return provider === "hyper3d-rodin" ? 5 : 4;
}

export type Studio3dPhotoSurface = "nc-openapi" | "studio";
export type Studio3dPhotoPreset = Exclude<Studio3dQualityPreset, "blockout"> | "free";

export function studio3dSupportsMode(
  provider: Studio3dGenerationProviderId,
  mode: Studio3dGenerationMode,
  surface?: Studio3dPhotoSurface,
): boolean {
  if (provider === "varco-3d") return mode === "image-to-3d" || (mode === "multiview-to-3d" && surface === "studio");
  return mode !== "texture-only" || provider !== "tripo-3d";
}

/** 무료 플랜은 삼각형 50만 면으로 명시적으로 고른다. 서버의 면 수 상한을 넘는 300만 면은 제공하지 않는다. */
export function studio3dPhotoPlan(surface: Studio3dPhotoSurface | undefined, preset: Studio3dPhotoPreset, override: string) {
  const free = preset === "free";
  const defaults = free
    ? { meshMode: "Raw", material: "PBR", textureResolution: 1024, targetFaceCount: 500_000 }
    : PRESETS[preset];
  const count = override === "" ? defaults.targetFaceCount : Number(override);
  const maximum = surface === "nc-openapi" ? 300_000 : defaults.meshMode === "Quad" ? 100_000 : 2_000_000;
  const valid = surface !== undefined && (override === "" || /^[0-9]+$/u.test(override))
    && Number.isSafeInteger(count) && count >= 1_000 && count <= maximum
    && (!free || (surface === "studio" && override === ""));
  const options: Studio3dGenerationCreateInput["options"] = valid && surface ? {
    provider: "varco-3d", surface, geometryFormat: "GLB",
    meshMode: defaults.meshMode, material: defaults.material, targetFaceCount: count,
    ...(surface === "studio" ? { textureResolution: defaults.textureResolution } : {}),
    ...(surface === "studio" && preset === "character" ? { pose: "T-pose" } : {}),
  } : undefined;
  return { options, maximum, defaultCount: defaults.targetFaceCount, quad: defaults.meshMode === "Quad" };
}
