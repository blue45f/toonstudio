import {
  createCreatorMarketplaceAuthoringDraft,
  createCreatorMarketplaceDraftFromBrushStudio,
  type CreatorMarketplaceAuthoringDraft,
  type CreatorMarketplaceAuthoringKind,
} from "./creator-marketplace-authoring-workshop";
import type {
  CreatorMarketplaceJsonValue,
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceLicense,
  CreatorMarketplaceResourceRecord,
} from "./creator-marketplace-resource-contract";

export type MarketplacePortableBrushSanitizeMode = "publish" | "workshop";

export interface StudioMarketplaceDraftCandidate {
  readonly id: string;
  readonly kind: "brush" | "palette" | "filter";
  readonly name: string;
  readonly definition: Record<string, CreatorMarketplaceJsonValue>;
}

const RESOURCE_KIND_TO_AUTHORING_KIND: Readonly<
  Record<CreatorMarketplaceResourceKind, CreatorMarketplaceAuthoringKind>
> = {
  brush: "brush",
  palette: "palette",
  filter: "tone",
  template: "template",
  "3d-asset": "3d",
  "3d-preset": "3d",
  asset: "material",
};

const PORTABLE_TIP_BASE64_MAX_CHARS = 900;
export const CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE =
  "사용자 PNG 펜촉이 포함된 브러시는 내장 펜촉으로 바꾼 뒤 마켓에 게시해 주세요.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function hasOversizedTipPayload(record: Record<string, unknown>): boolean {
  const oversizedBase64 = typeof record.alphaMapBase64 === "string"
    && record.alphaMapBase64.length > PORTABLE_TIP_BASE64_MAX_CHARS;
  const oversizedPicture = isRecord(record.alphaPicture)
    && typeof record.alphaPicture.data === "string"
    && record.alphaPicture.data.length > PORTABLE_TIP_BASE64_MAX_CHARS;
  return oversizedBase64 || oversizedPicture;
}

function sanitizeTipRecord(
  record: Record<string, unknown>,
  mode: MarketplacePortableBrushSanitizeMode,
): Record<string, unknown> {
  if (!hasOversizedTipPayload(record)) return { ...record };
  if (mode === "publish") throw new Error(CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE);
  const next: Record<string, unknown> = { ...record };
  if (typeof next.alphaMapBase64 === "string" && next.alphaMapBase64.length > PORTABLE_TIP_BASE64_MAX_CHARS) {
    next.alphaMapBase64 = null;
  }
  if (
    isRecord(next.alphaPicture)
    && typeof next.alphaPicture.data === "string"
    && next.alphaPicture.data.length > PORTABLE_TIP_BASE64_MAX_CHARS
  ) {
    delete next.alphaPicture;
  }
  return next;
}

function sanitizeBrushDynamicsForPortable(
  dynamics: Record<string, unknown>,
  mode: MarketplacePortableBrushSanitizeMode,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...dynamics };
  for (const key of ["tip", "brushTip"] as const) {
    if (isRecord(next[key])) next[key] = sanitizeTipRecord(next[key], mode);
  }
  if (isRecord(next.dualBrush)) {
    const cleanedDual = sanitizeTipRecord(next.dualBrush, mode);
    if (isRecord(cleanedDual.tip)) cleanedDual.tip = sanitizeTipRecord(cleanedDual.tip, mode);
    next.dualBrush = cleanedDual;
  }
  if (Array.isArray(next.tipLayers)) {
    next.tipLayers = next.tipLayers.map((layer) => {
      if (!isRecord(layer)) return layer;
      const cleanedLayer = sanitizeTipRecord(layer, mode);
      if (isRecord(cleanedLayer.tip)) cleanedLayer.tip = sanitizeTipRecord(cleanedLayer.tip, mode);
      return cleanedLayer;
    });
  }
  return next;
}

export function sanitizeBrushSnapshotForMarketplacePortable(
  snapshot: Readonly<Record<string, unknown>>,
  options?: { readonly mode?: MarketplacePortableBrushSanitizeMode },
): Record<string, CreatorMarketplaceJsonValue> {
  const mode: MarketplacePortableBrushSanitizeMode = options?.mode ?? "publish";
  const next: Record<string, unknown> = { ...snapshot };
  if (typeof next.sourcePresetId === "string") {
    const normalized = next.sourcePresetId.trim().replaceAll(":", "--");
    if (normalized.length > 0) next.sourcePresetId = normalized;
    else delete next.sourcePresetId;
  }
  if (isRecord(next.brushDynamics)) {
    next.brushDynamics = sanitizeBrushDynamicsForPortable(next.brushDynamics, mode);
  }
  return JSON.parse(JSON.stringify(next)) as Record<string, CreatorMarketplaceJsonValue>;
}

export function createMarketplaceAuthoringDraftFromStudioCandidate(
  candidate: StudioMarketplaceDraftCandidate,
): CreatorMarketplaceAuthoringDraft {
  if (candidate.kind === "brush") {
    const rawSnapshot = isRecord(candidate.definition.snapshot)
      ? candidate.definition.snapshot
      : candidate.definition;
    const sanitized = sanitizeBrushSnapshotForMarketplacePortable(rawSnapshot, { mode: "workshop" });
    const resolvedName = nonEmptyText(candidate.name)
      || nonEmptyText(sanitized.sourcePresetName)
      || nonEmptyText(sanitized.brushId)
      || "스튜디오 브러시";
    const base = createCreatorMarketplaceDraftFromBrushStudio({ ...sanitized, name: resolvedName });
    return {
      ...base,
      title: resolvedName,
      summary: `${resolvedName} 스튜디오 브러시`,
      tags: ["brush", "studio"],
      source: { ...base.source, mode: "brush-studio", name: resolvedName, studioSnapshot: sanitized },
      brush: { ...base.brush, originalSnapshot: sanitized },
      rights: { ...base.rights, license: "toonstudio-standard" },
    };
  }
  if (candidate.kind === "palette") {
    const colors = Array.isArray(candidate.definition.colors)
      ? candidate.definition.colors.filter((value): value is string => typeof value === "string")
      : [];
    const resolvedName = nonEmptyText(candidate.name) || "스튜디오 팔레트";
    const base = createCreatorMarketplaceAuthoringDraft("palette");
    return {
      ...base,
      title: resolvedName,
      summary: `${colors.length}색 스튜디오 팔레트`,
      tags: ["palette", "studio"],
      source: { mode: "studio-project", name: resolvedName, studioSnapshot: { colors } },
      technical: { colors, colorCount: colors.length },
      rights: { ...base.rights, license: "toonstudio-standard" },
    };
  }
  const engine = nonEmptyText(candidate.definition.engine) || "film-camera-style";
  const values = isRecord(candidate.definition.values) ? candidate.definition.values : {};
  const resolvedName = nonEmptyText(candidate.name) || "스튜디오 필터";
  const base = createCreatorMarketplaceAuthoringDraft("tone");
  const technical: Record<string, string | number | boolean | readonly string[]> = { filterEngine: engine };
  const strength = finiteNumber(values.strength ?? values.amount);
  if (strength !== null) technical.filterStrength = strength;
  const warmth = finiteNumber(values.warmth);
  if (warmth !== null) technical.filterWarmth = warmth;
  return {
    ...base,
    title: resolvedName,
    summary: `${resolvedName} 스튜디오 필터 프리셋`,
    tags: ["filter", "studio"],
    source: { mode: "studio-project", name: resolvedName, studioSnapshot: { engine, values } },
    technical,
    rights: { ...base.rights, license: "toonstudio-standard" },
  };
}

export function nextPatchSemVer(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/u.exec(version.trim());
  if (match) {
    const patch = Number(match[3]);
    if (Number.isInteger(patch) && patch >= 0) {
      return `${match[1]}.${match[2]}.${patch + 1}`;
    }
  }
  return "1.0.1";
}

function canonicalizeMarketplaceLicense(
  license: CreatorMarketplaceResourceLicense,
): CreatorMarketplaceResourceLicense {
  return license === "toonspectrum-standard" ? "toonstudio-standard" : license;
}

function firstPortableDefinition(
  record: CreatorMarketplaceResourceRecord,
): Record<string, CreatorMarketplaceJsonValue> | null {
  for (const entry of record.entries) {
    if (
      entry.delivery.mode === "portable-json" ||
      entry.delivery.mode === "procedural-recipe"
    ) {
      return entry.delivery.payload.definition;
    }
  }
  return null;
}

function stripKnownRuntimeRefPrefix(raw: string): string {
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

export function createMarketplaceAuthoringDraftFromPublishedRecord(
  record: CreatorMarketplaceResourceRecord,
  nextVersion?: string,
): CreatorMarketplaceAuthoringDraft {
  const authoringKind = RESOURCE_KIND_TO_AUTHORING_KIND[record.kind];
  const resolvedNextVersion =
    nonEmptyText(nextVersion) || nextPatchSemVer(record.resourceVersion);
  const definition = firstPortableDefinition(record);
  const canonicalLicense = canonicalizeMarketplaceLicense(record.license);
  const publishedReleaseSnapshot = JSON.parse(
    JSON.stringify({
      kind: record.kind,
      packageId: record.packageId,
      provenance: record.provenance,
      entries: record.entries,
    }),
  ) as Record<string, CreatorMarketplaceJsonValue>;

  let base: CreatorMarketplaceAuthoringDraft;
  let studioSnapshot: Record<string, unknown> = { publishedReleaseSnapshot };
  let brushOverride: CreatorMarketplaceAuthoringDraft["brush"] | undefined;
  let technicalOverride: CreatorMarketplaceAuthoringDraft["technical"] | undefined;

  if (record.kind === "brush") {
    if (definition) {
      const rawSnapshot = isRecord(definition.snapshot) ? definition.snapshot : definition;
      const sanitized = sanitizeBrushSnapshotForMarketplacePortable(rawSnapshot, {
        mode: "workshop",
      });
      base = createCreatorMarketplaceDraftFromBrushStudio({
        ...sanitized,
        name: record.name,
      });
      studioSnapshot = { ...sanitized, publishedReleaseSnapshot };
      brushOverride = { ...base.brush, originalSnapshot: sanitized };
    } else {
      base = createCreatorMarketplaceAuthoringDraft("brush");
    }
  } else if (record.kind === "palette") {
    base = createCreatorMarketplaceAuthoringDraft("palette");
    if (definition) {
      const colors = Array.isArray(definition.colors)
        ? definition.colors.filter((value): value is string => typeof value === "string")
        : [];
      studioSnapshot = { colors, publishedReleaseSnapshot };
      technicalOverride = { colors, colorCount: colors.length };
    }
  } else if (record.kind === "filter") {
    base = createCreatorMarketplaceAuthoringDraft("tone");
    if (definition) {
      const engine = nonEmptyText(definition.engine) || "film-camera-style";
      const rawValues = isRecord(definition.values) ? definition.values : {};
      const values = JSON.parse(JSON.stringify(rawValues)) as Record<string, unknown>;
      studioSnapshot = { engine, values, publishedReleaseSnapshot };
      const technical: Record<string, string | number | boolean | readonly string[]> = {
        filterEngine: engine,
      };
      const strength = finiteNumber(values.strength ?? values.amount);
      if (strength !== null) technical.filterStrength = strength;
      const warmth = finiteNumber(values.warmth);
      if (warmth !== null) technical.filterWarmth = warmth;
      technicalOverride = technical;
    }
  } else {
    base = createCreatorMarketplaceAuthoringDraft(authoringKind);
    if (definition) {
      const clonedDefinition = JSON.parse(JSON.stringify(definition)) as Record<
        string,
        CreatorMarketplaceJsonValue
      >;
      studioSnapshot = { ...clonedDefinition, publishedReleaseSnapshot };
    }
    const firstEntry = record.entries[0];
    if (firstEntry?.delivery.mode === "procedural-recipe") {
      const rawRecipeId = nonEmptyText(firstEntry.delivery.payload.definition.recipeId);
      const recipeId = rawRecipeId ? stripKnownRuntimeRefPrefix(rawRecipeId) : "";
      technicalOverride = recipeId ? { recipeId } : {};
    } else if (firstEntry?.delivery.mode === "builtin-ref") {
      const stripped = stripKnownRuntimeRefPrefix(nonEmptyText(firstEntry.delivery.runtimeRef));
      if (record.kind === "template") {
        technicalOverride = stripped ? { canvasPreset: stripped } : {};
      } else {
        technicalOverride = stripped ? { recipeId: stripped } : {};
      }
    } else if (record.kind === "template" && definition) {
      const templateId = nonEmptyText(definition.templateId);
      technicalOverride = templateId ? { canvasPreset: templateId } : {};
    } else {
      technicalOverride = {};
    }
  }

  return {
    ...base,
    kind: authoringKind,
    title: record.name,
    summary: (record.description || record.name).slice(0, 140),
    description: record.description || "",
    tags: [...record.tags],
    source: {
      mode: "marketplace-update",
      name: record.name,
      sourceResourceId: record.id,
      studioSnapshot,
    },
    ...(brushOverride ? { brush: brushOverride } : {}),
    ...(technicalOverride ? { technical: technicalOverride } : {}),
    release: {
      ...base.release,
      mode: "update",
      version: resolvedNextVersion,
      previousResourceId: record.id,
      changelog: "",
      migrationNotes: "",
      breaking: false,
    },
    rights: {
      ...base.rights,
      license: canonicalLicense,
      commercialUse: canonicalLicense !== "cc-by-nc-4.0",
      redistribution:
        canonicalLicense === "cc0-1.0"
        || canonicalLicense === "cc-by-4.0"
        || canonicalLicense === "cc-by-nc-4.0",
      thirdPartyAttribution: record.attributionText ?? "",
    },
  };
}
