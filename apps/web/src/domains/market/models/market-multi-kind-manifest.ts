import {
  STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID,
  STUDIO_MARKETPLACE_CC0_ASSETS,
  STUDIO_ORIGINAL_FREE_ASSETS,
  findStudioMarketplaceCc0Asset,
  type StudioCc0Asset,
} from "@/domains/creator/public/marketplace-asset-access";
import { sha256Hex } from "./market-authority";
import {
  STUDIO_CANONICAL_FILTER_PRESET_SPECS,
  STUDIO_CANONICAL_TEMPLATE_OPTIONS,
  buildCanonicalBrushSnapshotFromMarketInput,
  buildCanonicalFilterDefinitionFromMarketInput,
  normalizeCanonicalTemplateId,
} from "./market-canonical-payload";

import type { CreatorMarketplaceAuthoringKind } from "@/shared/lib/creator-marketplace-authoring-workshop";
import {
  CREATOR_MARKETPLACE_BUILTIN_PREFIX_BY_KIND,
  CREATOR_MARKETPLACE_RUNTIME_BY_KIND,
  CreatorMarketplacePortablePayloadSchema,
  CreatorMarketplaceResourceManifestSchema,
  canonicalizeCreatorMarketplaceJson,
  creatorMarketplaceJsonByteSize,
  type CreatorMarketplaceJsonValue,
  type CreatorMarketplaceResourceEngine,
  type CreatorMarketplaceResourceKind,
  type CreatorMarketplaceResourceLicense,
  type CreatorMarketplaceResourceManifest,
  type CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

const MEDIA_TYPE_BY_KIND = {
  asset: "application/vnd.toonstudio.asset+json",
  brush: "application/vnd.toonstudio.brush+json",
  filter: "application/vnd.toonstudio.filter+json",
  palette: "application/vnd.toonstudio.palette+json",
  template: "application/vnd.toonstudio.template+json",
  "3d-preset": "application/vnd.toonstudio.3d-preset+json",
  "3d-asset": "application/vnd.toonstudio.3d-asset+json",
} as const;

export const AUTHORING_KIND_BY_RESOURCE_KIND: Readonly<
  Record<CreatorMarketplaceResourceKind, CreatorMarketplaceAuthoringKind>
> = {
  brush: "brush",
  palette: "palette",
  filter: "tone",
  template: "template",
  asset: "material",
  "3d-preset": "background",
  "3d-asset": "3d",
};

export const DEFAULT_MANIFEST_BUILDER_SWATCHES = [
  "#1e2433",
  "#4c6ef5",
  "#f59f00",
  "#f8f9fa",
  "#e8590c",
];

export const MANIFEST_BUILDER_CC0_LICENSE_URL =
  "https://creativecommons.org/publicdomain/zero/1.0/" as const;

export const MANIFEST_BUILDER_3D_PRESET_RECIPE_ID =
  STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID;

export const MANIFEST_BUILDER_BRUSH_FAMILY_OPTIONS = [
  { id: "gpen", label: "G펜 선화 (gpen)" },
  { id: "pencil", label: "연필 스케치 (pencil-2b)" },
  { id: "marker", label: "마커 채색 (marker)" },
  { id: "watercolor", label: "수채·먹 번짐 (ink-wash)" },
  { id: "sparkle", label: "반짝임·효과 (sparkle-star)" },
] as const;

export const MANIFEST_BUILDER_FILTER_OPTIONS = STUDIO_CANONICAL_FILTER_PRESET_SPECS;

export const MANIFEST_BUILDER_TEMPLATE_OPTIONS = STUDIO_CANONICAL_TEMPLATE_OPTIONS;

export interface ManifestBuilderVerifiedAssetOption {
  readonly id: string;
  readonly label: string;
  readonly provider?: string;
  readonly sourceUrl?: string;
}

const PREFERRED_ORIGINAL_2D_IDS = [
  "original-sunlit-classroom",
  "original-compact-studio-room",
  "original-cafe-window-corner",
  "original-subway-platform",
  "original-rooftop-greenhouse",
  "original-adjustable-desk-lamp",
  "original-indoor-planter",
  "original-school-backpack",
  "original-cafe-tray-set",
  "original-folding-umbrella",
] as const;

export const MANIFEST_BUILDER_ORIGINAL_2D_OPTIONS: readonly ManifestBuilderVerifiedAssetOption[] = (() => {
  const byId = new Map(STUDIO_ORIGINAL_FREE_ASSETS.map((asset) => [asset.id, asset]));
  const ordered = [
    ...PREFERRED_ORIGINAL_2D_IDS.map((id) => byId.get(id)).filter(
      (asset): asset is NonNullable<typeof asset> => Boolean(asset),
    ),
    ...STUDIO_ORIGINAL_FREE_ASSETS.filter(
      (asset) => !(PREFERRED_ORIGINAL_2D_IDS as readonly string[]).includes(asset.id),
    ),
  ].slice(0, 16);
  return ordered.map((asset) => ({ id: asset.id, label: asset.name }));
})();

function eligibleCc0ByModel(model: boolean): readonly StudioCc0Asset[] {
  const eligible = STUDIO_MARKETPLACE_CC0_ASSETS.filter(
    (asset) => (asset.kind === "model") === model && findStudioMarketplaceCc0Asset(asset.id) !== null,
  );
  if (model) {
    const preferred = eligible.find((asset) => asset.id === "polyhaven-street-lamp-02");
    const rest = eligible.filter((asset) => asset.id !== "polyhaven-street-lamp-02");
    return (preferred ? [preferred, ...rest] : rest).slice(0, 16);
  }
  return eligible.slice(0, 16);
}

export const MANIFEST_BUILDER_CC0_2D_OPTIONS: readonly ManifestBuilderVerifiedAssetOption[] =
  eligibleCc0ByModel(false).map((asset) => ({
    id: asset.id,
    label: asset.name,
    provider: asset.provider,
    sourceUrl: asset.sourceUrl,
  }));

export const MANIFEST_BUILDER_CC0_3D_MODEL_OPTIONS: readonly ManifestBuilderVerifiedAssetOption[] =
  eligibleCc0ByModel(true).map((asset) => ({
    id: asset.id,
    label: asset.name,
    provider: asset.provider,
    sourceUrl: asset.sourceUrl,
  }));

export const DEFAULT_MANIFEST_BUILDER_ORIGINAL_2D_ID =
  MANIFEST_BUILDER_ORIGINAL_2D_OPTIONS[0]?.id ?? "original-sunlit-classroom";

export const DEFAULT_MANIFEST_BUILDER_CC0_2D_ASSET =
  MANIFEST_BUILDER_CC0_2D_OPTIONS[0] ?? null;

export const DEFAULT_MANIFEST_BUILDER_CC0_3D_MODEL =
  MANIFEST_BUILDER_CC0_3D_MODEL_OPTIONS[0] ?? null;

export const MANIFEST_BUILDER_ENGINE_OPTIONS: readonly {
  readonly id: CreatorMarketplaceResourceEngine;
  readonly label: string;
}[] = [
  { id: "canvas2d", label: "Canvas 2D" },
  { id: "webgl2", label: "WebGL 2" },
  { id: "webgpu", label: "WebGPU" },
  { id: "three", label: "Three.js" },
];

export function sanitizeManifestBuilderSlug(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 64);
  return cleaned || fallback;
}

export function defaultManifestRecipeForKind(
  kind: CreatorMarketplaceResourceKind,
  origin: "original" | "permissive",
): {
  readonly recipeId: string;
  readonly origin: "original" | "permissive";
  readonly license?: CreatorMarketplaceResourceLicense;
  readonly sourceName?: string;
  readonly sourceUrl?: string;
  readonly sourceLicenseUrl?: string;
  readonly recipeMode?: "procedural-recipe" | "builtin-ref";
} | null {
  if (kind === "asset") {
    if (origin === "permissive" && DEFAULT_MANIFEST_BUILDER_CC0_2D_ASSET) {
      return {
        recipeId: DEFAULT_MANIFEST_BUILDER_CC0_2D_ASSET.id,
        origin: "permissive",
        license: "cc0-1.0",
        sourceName: DEFAULT_MANIFEST_BUILDER_CC0_2D_ASSET.provider ?? "Poly Haven",
        sourceUrl: DEFAULT_MANIFEST_BUILDER_CC0_2D_ASSET.sourceUrl ?? "https://polyhaven.com",
        sourceLicenseUrl: MANIFEST_BUILDER_CC0_LICENSE_URL,
      };
    }
    return {
      recipeId: DEFAULT_MANIFEST_BUILDER_ORIGINAL_2D_ID,
      origin: "original",
    };
  }
  if (kind === "3d-preset") {
    return {
      recipeId: MANIFEST_BUILDER_3D_PRESET_RECIPE_ID,
      origin: "original",
    };
  }
  if (kind === "3d-asset") {
    const model = DEFAULT_MANIFEST_BUILDER_CC0_3D_MODEL;
    return {
      recipeId: model?.id ?? "polyhaven-street-lamp-02",
      origin: "permissive",
      license: "cc0-1.0",
      sourceName: model?.provider ?? "Poly Haven",
      sourceUrl: model?.sourceUrl ?? "https://polyhaven.com/a/street_lamp_02",
      sourceLicenseUrl: MANIFEST_BUILDER_CC0_LICENSE_URL,
      recipeMode: "builtin-ref",
    };
  }
  return null;
}

function defaultRecipeFallbackForKind(
  kind: CreatorMarketplaceResourceKind,
  origin: "original" | "permissive",
): string {
  if (kind === "3d-preset") return MANIFEST_BUILDER_3D_PRESET_RECIPE_ID;
  if (kind === "3d-asset") {
    return DEFAULT_MANIFEST_BUILDER_CC0_3D_MODEL?.id ?? "polyhaven-street-lamp-02";
  }
  if (kind === "asset") {
    return origin === "permissive" && DEFAULT_MANIFEST_BUILDER_CC0_2D_ASSET
      ? DEFAULT_MANIFEST_BUILDER_CC0_2D_ASSET.id
      : DEFAULT_MANIFEST_BUILDER_ORIGINAL_2D_ID;
  }
  return "starter-v1";
}

function isVerifiedCc0Target(
  kind: CreatorMarketplaceResourceKind,
  origin: "original" | "permissive",
  candidateId: string,
): boolean {
  if (origin !== "permissive" || (kind !== "asset" && kind !== "3d-asset")) return false;
  const asset = findStudioMarketplaceCc0Asset(candidateId);
  return asset !== null && (kind === "3d-asset") === (asset.kind === "model");
}

function stripKnownRecipeNamespace(raw: string): string {
  for (const prefix of [
    "studio-asset:cc0/",
    "studio-3d-asset:cc0/",
    "studio-asset:",
    "studio-3d-asset:",
    "studio-bg3d-preset:",
    "studio-scene-template:",
    "cc0/",
  ]) {
    if (raw.startsWith(prefix)) return raw.slice(prefix.length);
  }
  return raw;
}

export interface MarketMultiKindManifestInput {
  readonly kind: CreatorMarketplaceResourceKind;
  readonly builderName: string;
  readonly slug: string;
  readonly version: string;
  readonly minStudioVersion: string;
  readonly description: string;
  readonly tagsRaw: string;
  readonly license: CreatorMarketplaceResourceLicense;
  readonly attributionText: string;
  readonly containsAi: boolean;
  readonly origin: "original" | "permissive";
  readonly sourceName: string;
  readonly sourceUrl: string;
  readonly sourceLicenseUrl: string;
  readonly engines: readonly CreatorMarketplaceResourceEngine[];
  readonly swatches: readonly string[];
  readonly filterEngine: string;
  readonly filterStrength: number;
  readonly filterWarmth: number;
  readonly templateId: string;
  readonly recipeMode: "procedural-recipe" | "builtin-ref";
  readonly recipeId: string;
  readonly detailLevel: number;
  readonly brushSize: number;
  readonly brushSmoothing: number;
  readonly brushPresetFamily: string;
  readonly brushEngineCount: number;
  readonly publisherId: string;
  readonly publisherName: string;
}

export type MarketMultiKindManifestResult =
  | {
      readonly ok: true;
      readonly manifest: CreatorMarketplaceResourceManifest;
      readonly previewRecord: CreatorMarketplaceResourceRecord;
      readonly fileName: string;
    }
  | {
      readonly ok: false;
      readonly issue: string;
    };

/**
 * 7종 마켓 리소스 시각 폼 상태를 공개 manifest JSON 및 실시간 프리뷰 레코드로 조립·검증한다.
 */
export function buildMarketMultiKindManifest(
  input: MarketMultiKindManifestInput,
): MarketMultiKindManifestResult {
  const { kind, origin, license, publisherName, publisherId } = input;
  const safeSlug = sanitizeManifestBuilderSlug(input.slug, `${kind}-pack`);
  const packageId = `${origin === "original" ? "community" : "permissive"}/${kind}/${safeSlug}`;
  const entryName = input.builderName.trim().slice(0, 80) || `${kind} 기본 항목`;
  const entryId = `${kind}/${safeSlug}`;
  const tags = [
    ...new Set(
      input.tagsRaw
        .split(",")
        .map((tag) => tag.trim().replace(/^#/u, "").slice(0, 24))
        .filter(Boolean),
    ),
  ].slice(0, 8);

  const effectiveLicense: CreatorMarketplaceResourceLicense =
    origin === "permissive" && (license === "toonspectrum-standard" || license === "toonstudio-standard")
      ? "cc0-1.0"
      : license;
  const effectiveAttribution =
    (effectiveLicense === "cc-by-4.0" || effectiveLicense === "cc-by-nc-4.0") &&
    !input.attributionText.trim()
      ? `© ${publisherName}`
      : input.attributionText.trim();

  try {
    let entry: CreatorMarketplaceResourceManifest["entries"][number];
    const supportsBuiltin =
      kind === "asset" ||
      kind === "template" ||
      kind === "3d-preset" ||
      kind === "3d-asset";

    if (supportsBuiltin && input.recipeMode === "builtin-ref") {
      const prefix =
        CREATOR_MARKETPLACE_BUILTIN_PREFIX_BY_KIND[
          kind as keyof typeof CREATOR_MARKETPLACE_BUILTIN_PREFIX_BY_KIND
        ];
      const normalizedTarget = kind === "template"
        ? normalizeCanonicalTemplateId(input.templateId)
        : sanitizeManifestBuilderSlug(
            stripKnownRecipeNamespace(input.recipeId),
            defaultRecipeFallbackForKind(kind, origin),
          );
      const runtimeRef = isVerifiedCc0Target(kind, origin, normalizedTarget)
        ? `${prefix}cc0/${normalizedTarget}`
        : `${prefix}${normalizedTarget}`;
      entry = {
        id: entryId,
        kind,
        name: entryName,
        delivery: {
          mode: "builtin-ref",
          runtimeRef,
          byteSize: 0,
          sha256: sha256Hex(canonicalizeCreatorMarketplaceJson({
            mode: "builtin-ref",
            runtimeRef,
          })),
        },
      };
    } else {
      let definition: Record<string, CreatorMarketplaceJsonValue>;
      if (kind === "palette") {
        const validColors = [
          ...new Set(
            input.swatches
              .map((hex) => hex.trim().toLowerCase())
              .filter((hex) => /^#[0-9a-f]{6}$/u.test(hex)),
          ),
        ];
        definition = {
          colors: validColors.length > 0 ? validColors : ["#1e2433", "#4c6ef5"],
        };
      } else if (kind === "filter") {
        definition = buildCanonicalFilterDefinitionFromMarketInput({
          filterEngine: input.filterEngine,
          filterStrength: input.filterStrength,
          filterWarmth: input.filterWarmth,
        });
      } else if (kind === "template") {
        definition = {
          templateId: normalizeCanonicalTemplateId(input.templateId),
        };
      } else if (kind === "brush") {
        definition = {
          snapshot: buildCanonicalBrushSnapshotFromMarketInput({
            presetFamily: input.brushPresetFamily,
            name: entryName,
            slug: safeSlug,
            strokeWidth: input.brushSize,
            stabilizer: input.brushSmoothing,
          }),
        };
      } else {
        const normalizedTarget = sanitizeManifestBuilderSlug(
          stripKnownRecipeNamespace(input.recipeId),
          defaultRecipeFallbackForKind(kind, origin),
        );
        definition = {
          recipeId: normalizedTarget,
          parameters: {
            detailLevel: Math.max(1, Math.min(5, input.detailLevel)),
          },
        };
      }

      const payload = CreatorMarketplacePortablePayloadSchema.parse({
        schemaVersion: 1,
        resourceKind: kind,
        runtime: CREATOR_MARKETPLACE_RUNTIME_BY_KIND[kind],
        definition,
      });
      const canonicalPayload = canonicalizeCreatorMarketplaceJson(payload);
      const deliveryMode =
        kind === "asset" || kind === "3d-preset" || kind === "3d-asset"
          ? ("procedural-recipe" as const)
          : ("portable-json" as const);
      entry = {
        id: entryId,
        kind,
        name: entryName,
        delivery: {
          mode: deliveryMode,
          mediaType: MEDIA_TYPE_BY_KIND[kind],
          payload,
          byteSize: creatorMarketplaceJsonByteSize(payload),
          sha256: sha256Hex(canonicalPayload),
        },
      };
    }

    const candidate = {
      schemaVersion: 1 as const,
      packageId,
      name: entryName,
      description: input.description.trim().slice(0, 1_000),
      kind,
      resourceVersion: input.version.trim() || "1.0.0",
      minimumStudioVersion: input.minStudioVersion.trim() || "1.0.0",
      tags,
      license: effectiveLicense,
      attributionText: effectiveAttribution,
      containsAi: input.containsAi,
      rightsConfirmed: true as const,
      provenance:
        origin === "original"
          ? { origin: "original" as const, authoredByPublisher: true as const }
          : {
              origin: "permissive" as const,
              authoredByPublisher: false as const,
              sourceName: input.sourceName.trim() || "External Source",
              sourceUrl: input.sourceUrl.trim(),
              sourceLicenseUrl: input.sourceLicenseUrl.trim(),
            },
      compatibility: {
        engines:
          input.engines.length > 0
            ? [...input.engines]
            : (["canvas2d"] as CreatorMarketplaceResourceEngine[]),
      },
      entries: [entry],
    };

    const parsed = CreatorMarketplaceResourceManifestSchema.safeParse(candidate);
    if (!parsed.success) {
      return {
        ok: false,
        issue: parsed.error.issues[0]?.message ?? "manifest 입력값을 확인해 주세요.",
      };
    }

    const canonicalManifest = canonicalizeCreatorMarketplaceJson(
      parsed.data as unknown as CreatorMarketplaceJsonValue,
    );
    const manifestByteSize = creatorMarketplaceJsonByteSize(
      parsed.data as unknown as CreatorMarketplaceJsonValue,
    );
    const previewRecord: CreatorMarketplaceResourceRecord = {
      ...parsed.data,
      id: "00000000-0000-4000-8000-000000000099",
      manifestHash: sha256Hex(canonicalManifest),
      manifestByteSize,
      publisher: {
        id: publisherId,
        name: publisherName,
        avatar: null,
      },
      createdAt: "2026-11-02T00:00:00.000Z",
      updatedAt: "2026-11-02T00:00:00.000Z",
      isOwner: true,
      access: "free",
    };

    return {
      ok: true,
      manifest: parsed.data,
      previewRecord,
      fileName: `${safeSlug}-${parsed.data.resourceVersion}.toonmarket.json`,
    };
  } catch (caught) {
    return {
      ok: false,
      issue:
        caught instanceof Error && caught.message
          ? caught.message
          : "manifest 조립 중 오류가 발생했어요.",
    };
  }
}
