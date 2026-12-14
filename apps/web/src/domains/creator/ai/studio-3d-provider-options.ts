import type { UnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";

import type { Studio3dGenerationCreateInput, Studio3dGenerationProviderId } from "./studio-3d-generation-client";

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

export function studio3dProviderOptions(provider: Studio3dGenerationProviderId, preset: Studio3dQualityPreset,
  seed: number, targetFaceCount?: number): Studio3dGenerationCreateInput["options"] {
  const common = { ...PRESETS[preset], provider, geometryFormat: "GLB", seed, symmetry: true,
    ...(targetFaceCount === undefined ? {} : { targetFaceCount }) };
  if (provider === "hyper3d-rodin") return { ...common, tier: preset === "quality" ? "Gen-2.5-High" : "Gen-2.5-Medium",
    ...(preset === "character" ? { pose: "T-pose" } : {}) };
  if (provider === "meshy-3d") return { ...common, shouldTexture: preset !== "blockout", textureModel: "meshy-7",
    ...(preset === "character" ? { poseMode: "t-pose" } : {}) };
  if (provider === "tripo-3d") return { ...common, meshMode: "Raw", autoSize: true,
    ...(preset === "quality" ? { textureQuality: "detailed" } : {}),
    ...(preset === "character" ? { taPose: true } : {}) };
  return common;
}

export function studio3dMaxReferenceImages(provider: Studio3dGenerationProviderId): number {
  return provider === "tripo-3d" || provider === "meshy-3d" ? 4 : 5;
}
