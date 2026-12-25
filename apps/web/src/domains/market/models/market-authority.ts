import {
  STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID,
  findStudioMarketplaceCc0Asset,
  findStudioOriginalFreeAsset,
} from "@/domains/creator/public/marketplace-asset-access";
import {
  buildCanonicalBrushSnapshotFromMarketInput,
  buildCanonicalFilterDefinitionFromMarketInput,
  normalizeCanonicalTemplateId,
} from "./market-canonical-payload";
import {
  CREATOR_MARKETPLACE_BUILTIN_PREFIX_BY_KIND,
  CREATOR_MARKETPLACE_RUNTIME_BY_KIND,
  CreatorMarketplacePortablePayloadSchema,
  CreatorMarketplaceResourceEntrySchema,
  CreatorMarketplaceResourceIdentitySchema,
  CreatorMarketplaceResourceKindSchema,
  CreatorMarketplaceResourceManifestSchema,
  canonicalizeCreatorMarketplaceJson,
  creatorMarketplaceJsonByteSize,
  type CreatorMarketplaceJsonValue,
  type CreatorMarketplaceResourceEngine,
  type CreatorMarketplaceResourceIdentity,
  type CreatorMarketplaceResourceKind,
  type CreatorMarketplaceResourceLicense,
  type CreatorMarketplaceResourceManifest,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";

/**
 * 모델 문구 번역자. 컴포넌트/훅이 `useT()` 기반 번역자를 주입하면 사전 키로 해소하고,
 * 주입이 없으면 한국어 원문(폴백)을 그대로 돌려줘 기존 호출부·테스트와 동일하게 동작한다.
 */
export type MarketAuthorityTranslate = (
  key: string,
  fallback: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

const defaultTranslate: MarketAuthorityTranslate = (_key, fallback, values) =>
  !values
    ? fallback
    : fallback.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
        Object.hasOwn(values, token) ? String(values[token]) : placeholder,
      );

export type MarketManifestParseResult =
  | Readonly<{ state: "empty"; manifest: null; message: string }>
  | Readonly<{ state: "invalid"; manifest: null; message: string }>
  | Readonly<{
      state: "valid";
      manifest: CreatorMarketplaceResourceManifest;
      message: string;
    }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function boundedText(value: string, max: number): string {
  return Array.from(value.trim()).slice(0, max).join("");
}

function uniqueTags(value: unknown): string[] {
  return [...new Set(strings(value)
    .map((tag) => boundedText(tag.replace(/^#/u, ""), 24))
    .filter(Boolean))]
    .slice(0, 8);
}

/** Synchronous SHA-256 used while adapting a JSON authoring envelope during render-time parsing. */
export function sha256Hex(value: string): string {
  return sha256HexPortable(new TextEncoder().encode(value));
}

const CC0_LICENSE_URL = "https://creativecommons.org/publicdomain/zero/1.0/" as const;

function authoringPackageId(
  kind: CreatorMarketplaceResourceKind,
  draftId: string,
  origin: "original" | "permissive",
  translate: MarketAuthorityTranslate,
): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u.test(draftId)) {
    throw new Error(translate("market.authority.draftIdMissing", "초안 식별자가 없어요. 워크숍에서 저작 초안을 다시 내보내 주세요."));
  }
  const namespace = origin === "permissive" ? "permissive" : "community";
  return `${namespace}/${kind}/${sha256Hex(`${kind}\u0000${draftId}`).slice(0, 32)}`;
}

function authoringLicense(
  rights: Record<string, unknown>,
  origin: "original" | "permissive",
  translate: MarketAuthorityTranslate,
): CreatorMarketplaceResourceLicense {
  const value =
    origin === "permissive" && rights.license === "free"
      ? "cc0-1.0"
      : rights.license === "free" || rights.license === "commercial"
        ? "toonstudio-standard"
        : rights.license;
  if (
    value === "toonstudio-standard"
    || value === "toonspectrum-standard"
    || value === "cc0-1.0"
    || value === "cc-by-4.0"
    || value === "cc-by-nc-4.0"
  ) {
    if (value !== "cc-by-nc-4.0" && rights.commercialUse !== true) {
      throw new Error(translate("market.authority.commercialNotAllowed", "상업 이용을 허용하지 않은 초안을 상업 이용 가능한 사용권으로 게시할 수 없어요. 선택한 권리에 맞는 공개 manifest를 내보내 주세요."));
    }
    if (value !== "toonspectrum-standard" && value !== "toonstudio-standard" && rights.redistribution !== true) {
      throw new Error(translate("market.authority.redistributionNotAllowed", "재배포를 허용하지 않은 초안을 재배포 가능한 사용권으로 게시할 수 없어요. 선택한 권리에 맞는 공개 manifest를 내보내 주세요."));
    }
    if (origin === "permissive" && value !== "cc0-1.0") {
      throw new Error(translate("market.authority.cc0RequiresCc0License", "CC0 공개 카탈로그 소재는 CC0 1.0 사용권(상업 이용·재배포 허용)으로만 게시할 수 있어요."));
    }
    return value;
  }
  throw new Error(translate("market.authority.licenseUnsupported", "개인 사용·사용자 정의 등 지원하지 않는 사용권은 자동 변환할 수 없어요. 선택한 권리에 맞는 공개 manifest를 내보내 주세요."));
}

export function authoringUpdateResourceId(source: string): string | null {
  try {
    const value: unknown = JSON.parse(source);
    if (!isRecord(value) || value.format !== "toonstudio.creator-marketplace-authoring"
      || value.schemaVersion !== 2 || !isRecord(value.release) || value.release.mode !== "update") return null;
    const id = CreatorMarketplaceResourceIdentitySchema.shape.id.safeParse(value.release.previousResourceId);
    return id.success ? id.data : null;
  } catch {
    return null;
  }
}

function authoringEngines(value: unknown): CreatorMarketplaceResourceEngine[] {
  const compatibility = isRecord(value) ? value : {};
  const engines: CreatorMarketplaceResourceEngine[] = [];
  if (compatibility.canvas2d === true) engines.push("canvas2d");
  if (compatibility.webgl2 === true) engines.push("webgl2");
  if (compatibility.webgpu === true) engines.push("webgpu");
  return engines.length > 0 ? engines : ["canvas2d"];
}

function asJsonValue(value: unknown, fallback: CreatorMarketplaceJsonValue): CreatorMarketplaceJsonValue {
  try {
    return JSON.parse(JSON.stringify(value)) as CreatorMarketplaceJsonValue;
  } catch {
    return fallback;
  }
}

const ALLOWED_STUDIO_BRUSH_SNAPSHOT_KEYS = new Set([
  "sourcePresetId", "sourcePresetName", "brushId", "strokeWidth", "brushOpacity",
  "color", "stabilizer", "stabilizerMode", "postCorrection", "preserveCorners",
  "pressureCurve", "pressureMinSize", "useVelocityPressure", "velocitySensitivity",
  "tiltEnabled", "tipAngle", "tipRoundness", "brushDynamics", "stampTuning", "enginePrograms",
]);

const CANONICAL_STUDIO_PALETTE_COLORS: readonly string[] = [
  "#1e2433", "#4c6ef5", "#f59f00", "#f8f9fa", "#e8590c",
];

type ConvertibleAuthoringKind = "brush" | "palette" | "filter" | "template";

function mapAuthoringResourceKind(rawKind: unknown): ConvertibleAuthoringKind | null {
  if (rawKind === "brush") return "brush";
  if (rawKind === "palette") return "palette";
  if (rawKind === "tone" || rawKind === "filter") return "filter";
  if (rawKind === "template") return "template";
  return null;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function extractHexColors(raw: unknown): string[] {
  const items = Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === "string")
    : typeof raw === "string"
      ? raw.split(/[\s,;]+/u)
      : [];
  return items
    .map((item) => item.trim().toLowerCase())
    .filter((item) => /^#[0-9a-f]{6}$/u.test(item));
}

function authoringPaletteColors(value: Record<string, unknown>): string[] {
  const palette = isRecord(value.palette) ? value.palette : {};
  const technical = isRecord(value.technical) ? value.technical : {};
  const source = isRecord(value.source) ? value.source : {};
  const snapshot = isRecord(source.studioSnapshot) ? source.studioSnapshot : {};
  const extracted = [
    ...new Set([
      ...extractHexColors(palette.colors),
      ...extractHexColors(palette.swatches),
      ...extractHexColors(technical.colors),
      ...extractHexColors(technical.swatches),
      ...extractHexColors(snapshot.colors),
      ...extractHexColors(snapshot.swatches),
    ]),
  ].slice(0, 64);
  return extracted.length > 0 ? extracted : [...CANONICAL_STUDIO_PALETTE_COLORS];
}

function authoringFilterDefinition(value: Record<string, unknown>): Record<string, CreatorMarketplaceJsonValue> {
  const filter = isRecord(value.filter) ? value.filter : isRecord(value.tone) ? value.tone : {};
  const technical = isRecord(value.technical) ? value.technical : {};
  const source = isRecord(value.source) ? value.source : {};
  const snapshot = isRecord(source.studioSnapshot) ? source.studioSnapshot : {};
  const filterEngine =
    text(filter.engine)
    || text(filter.filterEngine)
    || text(technical.filterEngine)
    || text(technical.engine)
    || text(snapshot.engine)
    || text(snapshot.filterEngine)
    || "film-camera-style";
  const filterStrength =
    finiteNumber(filter.strength)
    ?? finiteNumber(filter.filterStrength)
    ?? finiteNumber(filter.amount)
    ?? finiteNumber(technical.filterStrength)
    ?? finiteNumber(technical.strength)
    ?? finiteNumber(snapshot.strength)
    ?? 72;
  const filterWarmth =
    finiteNumber(filter.warmth)
    ?? finiteNumber(filter.filterWarmth)
    ?? finiteNumber(technical.filterWarmth)
    ?? finiteNumber(technical.warmth)
    ?? finiteNumber(snapshot.warmth)
    ?? 0;
  return buildCanonicalFilterDefinitionFromMarketInput({
    filterEngine,
    filterStrength,
    filterWarmth,
  });
}

function authoringTemplateId(value: Record<string, unknown>): string {
  const template = isRecord(value.template) ? value.template : {};
  const technical = isRecord(value.technical) ? value.technical : {};
  const source = isRecord(value.source) ? value.source : {};
  const snapshot = isRecord(source.studioSnapshot) ? source.studioSnapshot : {};
  const raw =
    text(template.templateId)
    || text(template.id)
    || text(technical.canvasPreset)
    || text(technical.templateId)
    || text(technical.guideSet)
    || text(snapshot.templateId)
    || text(snapshot.id);
  return normalizeCanonicalTemplateId(raw);
}

function authoringBrushSnapshot(value: Record<string, unknown>): CreatorMarketplaceJsonValue {
  const brush = isRecord(value.brush) ? value.brush : {};
  const source = isRecord(value.source) ? value.source : {};
  const candidates = [brush.studioSnapshot, brush.originalSnapshot, source.studioSnapshot];
  for (const originalSnapshot of candidates) {
    if (isRecord(originalSnapshot) && typeof originalSnapshot.brushId === "string" && isRecord(originalSnapshot.brushDynamics)) {
      const cleaned: Record<string, unknown> = {};
      for (const [key, entryValue] of Object.entries(originalSnapshot)) {
        if (ALLOWED_STUDIO_BRUSH_SNAPSHOT_KEYS.has(key) && entryValue !== undefined) {
          cleaned[key] =
            key === "sourcePresetId" && typeof entryValue === "string"
              ? entryValue.replace(/:/gu, "--")
              : entryValue;
        }
      }
      if (Object.keys(cleaned).length >= 17) {
        return asJsonValue(cleaned, {});
      }
    }
  }
  return buildCanonicalBrushSnapshotFromMarketInput({
    presetFamily: text(brush.presetFamily) || "gpen",
    strokeWidth: typeof brush.strokeWidth === "number" ? brush.strokeWidth : 7,
    stabilizer: typeof brush.stabilizer === "number" ? brush.stabilizer : 3,
    color: typeof brush.color === "string" ? brush.color : undefined,
  });
}

interface PublishedReleaseSnapshot {
  readonly kind: CreatorMarketplaceResourceKind;
  readonly packageId: string;
  readonly provenance: CreatorMarketplaceResourceManifest["provenance"];
  readonly entries: CreatorMarketplaceResourceManifest["entries"];
}

const KNOWN_RECIPE_PREFIXES = [
  "studio-asset:cc0/", "studio-3d-asset:cc0/", "studio-asset:",
  "studio-3d-asset:", "studio-bg3d-preset:", "studio-scene-template:", "cc0/",
] as const;

function stripKnownRecipeNamespace(raw: string): string {
  for (const prefix of KNOWN_RECIPE_PREFIXES) {
    if (raw.startsWith(prefix)) return raw.slice(prefix.length);
  }
  return raw;
}

function parsePublishedReleaseSnapshot(
  value: Record<string, unknown>,
): PublishedReleaseSnapshot | null {
  const source = isRecord(value.source) ? value.source : {};
  const studioSnapshot = isRecord(source.studioSnapshot) ? source.studioSnapshot : {};
  const raw = isRecord(studioSnapshot.publishedReleaseSnapshot)
    ? studioSnapshot.publishedReleaseSnapshot
    : null;
  if (!raw) return null;
  const kindParsed = CreatorMarketplaceResourceKindSchema.safeParse(raw.kind);
  const entriesParsed = CreatorMarketplaceResourceEntrySchema.array()
    .min(1)
    .max(32)
    .safeParse(raw.entries);
  if (!kindParsed.success || !entriesParsed.success) return null;
  const provenanceRaw = isRecord(raw.provenance) ? raw.provenance : null;
  let provenance: CreatorMarketplaceResourceManifest["provenance"] | null = null;
  if (provenanceRaw?.origin === "original" && provenanceRaw.authoredByPublisher === true) {
    provenance = { origin: "original", authoredByPublisher: true };
  } else if (
    provenanceRaw?.origin === "permissive"
    && provenanceRaw.authoredByPublisher === false
    && typeof provenanceRaw.sourceName === "string"
    && typeof provenanceRaw.sourceUrl === "string"
    && typeof provenanceRaw.sourceLicenseUrl === "string"
  ) {
    provenance = {
      origin: "permissive",
      authoredByPublisher: false,
      sourceName: provenanceRaw.sourceName,
      sourceUrl: provenanceRaw.sourceUrl,
      sourceLicenseUrl: provenanceRaw.sourceLicenseUrl,
    };
  }
  const packageId = text(raw.packageId);
  if (!provenance || !packageId) return null;
  return {
    kind: kindParsed.data,
    packageId,
    provenance,
    entries: entriesParsed.data,
  };
}

function isPublishedSnapshotKindCompatible(
  snapshotKind: CreatorMarketplaceResourceKind,
  rawAuthoringKind: unknown,
): boolean {
  if (snapshotKind === "brush") return rawAuthoringKind === "brush";
  if (snapshotKind === "palette") return rawAuthoringKind === "palette";
  if (snapshotKind === "filter") return rawAuthoringKind === "tone" || rawAuthoringKind === "filter";
  if (snapshotKind === "template") return rawAuthoringKind === "template";
  if (snapshotKind === "asset") {
    return rawAuthoringKind === "material" || rawAuthoringKind === "background" || rawAuthoringKind === "bubble";
  }
  if (snapshotKind === "3d-preset") return rawAuthoringKind === "pose" || rawAuthoringKind === "3d";
  if (snapshotKind === "3d-asset") return rawAuthoringKind === "3d";
  return false;
}

function extractEntryRecipeId(
  entry: CreatorMarketplaceResourceManifest["entries"][number] | undefined,
): string {
  if (!entry) return "";
  if (entry.delivery.mode === "procedural-recipe") {
    return stripKnownRecipeNamespace(text(entry.delivery.payload.definition.recipeId));
  }
  if (entry.delivery.mode === "builtin-ref") {
    return stripKnownRecipeNamespace(text(entry.delivery.runtimeRef));
  }
  return "";
}

function buildDirectAuthoringEntry(
  mappedKind: ConvertibleAuthoringKind,
  title: string,
  value: Record<string, unknown>,
): CreatorMarketplaceResourceManifest["entries"][number] {
  if (mappedKind === "template") {
    const templateId = authoringTemplateId(value);
    const runtimeRef = `${CREATOR_MARKETPLACE_BUILTIN_PREFIX_BY_KIND.template}${templateId}`;
    return {
      id: `template/${templateId}`,
      kind: "template",
      name: title,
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
  }
  const definition: Record<string, CreatorMarketplaceJsonValue> =
    mappedKind === "brush"
      ? { snapshot: authoringBrushSnapshot(value) }
      : mappedKind === "palette"
        ? { colors: authoringPaletteColors(value) }
        : authoringFilterDefinition(value);
  const payload = CreatorMarketplacePortablePayloadSchema.parse({
    schemaVersion: 1,
    resourceKind: mappedKind,
    runtime: CREATOR_MARKETPLACE_RUNTIME_BY_KIND[mappedKind],
    definition,
  });
  const canonicalPayload = canonicalizeCreatorMarketplaceJson(payload);
  const mediaType = mappedKind === "brush"
    ? "application/vnd.toonstudio.brush+json" as const
    : mappedKind === "palette"
      ? "application/vnd.toonstudio.palette+json" as const
      : "application/vnd.toonstudio.filter+json" as const;
  return {
    id: `${mappedKind}/main`,
    kind: mappedKind,
    name: title,
    delivery: {
      mode: "portable-json",
      mediaType,
      payload,
      byteSize: creatorMarketplaceJsonByteSize(payload),
      sha256: sha256Hex(canonicalPayload),
    },
  };
}

function buildProceduralRecipeEntry(
  kind: "asset" | "3d-preset",
  recipeId: string,
  title: string,
): {
  readonly entry: CreatorMarketplaceResourceManifest["entries"][number];
  readonly provenance: CreatorMarketplaceResourceManifest["provenance"];
} {
  const payload = CreatorMarketplacePortablePayloadSchema.parse({
    schemaVersion: 1,
    resourceKind: kind,
    runtime: CREATOR_MARKETPLACE_RUNTIME_BY_KIND[kind],
    definition: { recipeId, parameters: { detailLevel: 2 } },
  });
  return {
    entry: {
      id: `${kind}/main`,
      kind,
      name: title,
      delivery: {
        mode: "procedural-recipe",
        mediaType: kind === "asset"
          ? "application/vnd.toonstudio.asset+json"
          : "application/vnd.toonstudio.3d-preset+json",
        payload,
        byteSize: creatorMarketplaceJsonByteSize(payload),
        sha256: sha256Hex(canonicalizeCreatorMarketplaceJson(payload)),
      },
    },
    provenance: { origin: "original", authoredByPublisher: true },
  };
}

function buildCc0BuiltinEntry(
  kind: "asset" | "3d-asset",
  cc0: NonNullable<ReturnType<typeof findStudioMarketplaceCc0Asset>>,
  title: string,
): {
  readonly entry: CreatorMarketplaceResourceManifest["entries"][number];
  readonly provenance: CreatorMarketplaceResourceManifest["provenance"];
} {
  const runtimeRef = `${CREATOR_MARKETPLACE_BUILTIN_PREFIX_BY_KIND[kind]}cc0/${cc0.id}`;
  return {
    entry: {
      id: boundedText(`${kind}/${cc0.id}`, 160),
      kind,
      name: title,
      delivery: {
        mode: "builtin-ref",
        runtimeRef,
        byteSize: 0,
        sha256: sha256Hex(canonicalizeCreatorMarketplaceJson({ mode: "builtin-ref", runtimeRef })),
      },
    },
    provenance: {
      origin: "permissive",
      authoredByPublisher: false,
      sourceName: cc0.provider || cc0.name,
      sourceUrl: cc0.sourceUrl,
      sourceLicenseUrl: CC0_LICENSE_URL,
    },
  };
}

function buildVerifiedRecipeEntry(
  targetKind: "asset" | "3d-preset" | "3d-asset",
  recipeId: string,
  title: string,
  translate: MarketAuthorityTranslate,
): {
  readonly entry: CreatorMarketplaceResourceManifest["entries"][number];
  readonly provenance: CreatorMarketplaceResourceManifest["provenance"];
} {
  if (targetKind === "asset") {
    if (findStudioOriginalFreeAsset(recipeId) !== null) {
      return buildProceduralRecipeEntry("asset", recipeId, title);
    }
    const cc0 = findStudioMarketplaceCc0Asset(recipeId);
    if (cc0 && cc0.kind !== "model") return buildCc0BuiltinEntry("asset", cc0, title);
    throw new Error(translate(
      "market.authority.assetRecipeUnverified",
      "검증된 Studio 2D 소재 ID가 아니에요. 카탈로그에 등록된 2D 소재 또는 CC0 2D 레시피 ID를 입력해 주세요.",
    ));
  }
  if (targetKind === "3d-preset") {
    if (recipeId !== STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID) {
      throw new Error(translate(
        "market.authority.presetRecipeUnverified",
        "검증된 Studio 3D 프리셋 레시피 ID가 아니에요. 지원되는 절차형 3D 프리셋 ID를 입력해 주세요.",
      ));
    }
    return buildProceduralRecipeEntry("3d-preset", recipeId, title);
  }
  const cc0 = findStudioMarketplaceCc0Asset(recipeId);
  if (cc0 && cc0.kind === "model") return buildCc0BuiltinEntry("3d-asset", cc0, title);
  throw new Error(translate(
    "market.authority.modelRecipeUnverified",
    "검증된 Studio 3D 모델 ID가 아니에요. 카탈로그에 등록된 CC0 3D 모델 또는 3D 프리셋 ID를 입력해 주세요.",
  ));
}

function convertAuthoringEnvelope(
  value: Record<string, unknown>,
  updateParent: CreatorMarketplaceResourceIdentity | null,
  translate: MarketAuthorityTranslate,
): CreatorMarketplaceResourceManifest {
  if (
    value.format !== "toonstudio.creator-marketplace-authoring"
    || value.schemaVersion !== 2
  ) {
    throw new Error(translate("market.authority.envelopeUnsupported", "지원하는 Studio 저작 envelope가 아니에요."));
  }

  const resource = isRecord(value.resource) ? value.resource : {};
  const rights = isRecord(value.rights) ? value.rights : {};
  const release = isRecord(value.release) ? value.release : {};
  const compatibility = isRecord(value.compatibility) ? value.compatibility : {};
  const technical = isRecord(value.technical) ? value.technical : {};
  const title = boundedText(text(resource.title), 80);

  const publishedSnapshot = release.mode === "update"
    ? parsePublishedReleaseSnapshot(value)
    : null;

  let mappedKind: CreatorMarketplaceResourceKind;
  let entries: CreatorMarketplaceResourceManifest["entries"];
  let provenance: CreatorMarketplaceResourceManifest["provenance"];

  const unsupportedKindError = (): never => {
    throw new Error(
      translate(
        "market.authority.kindUnsupported",
        "3D·포즈·배경 등 바이너리 GLB나 절차형 레시피가 필요한 소재 종류는 자동 변환을 지원하지 않아요. 7종 시각 구성 빌더나 Studio에서 공개 manifest를 내보내 주세요.",
      ),
    );
  };

  const assertRightsAndTitle = (): void => {
    if (rights.originalWorkAttested !== true || rights.previewRightsAttested !== true) {
      throw new Error(translate("market.authority.rightsUnconfirmed", "워크숍에서 원본 제작 권리와 미리보기 미디어 권리를 모두 확인해 주세요."));
    }
    if (!title) throw new Error(translate("market.authority.titleRequired", "워크숍 소재 이름을 입력해 주세요."));
  };

  const directKind = mapAuthoringResourceKind(resource.kind);

  if (publishedSnapshot && isPublishedSnapshotKindCompatible(publishedSnapshot.kind, resource.kind)) {
    assertRightsAndTitle();
    if (updateParent && publishedSnapshot.packageId !== updateParent.packageId) {
      throw new Error(translate("market.authority.previousReleaseUnverified", "업데이트할 기존 소재를 서버에서 확인한 뒤 게시할 수 있어요."));
    }
    if (updateParent && publishedSnapshot.kind !== updateParent.kind) {
      throw new Error(translate("market.authority.kindMismatch", "업데이트 대상과 초안의 소재 종류가 달라요."));
    }
    mappedKind = updateParent?.kind ?? publishedSnapshot.kind;
    if (
      mappedKind === "brush"
      || mappedKind === "palette"
      || mappedKind === "filter"
      || mappedKind === "template"
    ) {
      entries = [buildDirectAuthoringEntry(mappedKind, title, value)];
      provenance = { origin: "original", authoredByPublisher: true };
    } else {
      const snapshotRecipeId = extractEntryRecipeId(publishedSnapshot.entries[0]);
      const rawRequested = text(technical.recipeId) || text(technical.runtimeRef);
      const requestedRecipeId = rawRequested ? stripKnownRecipeNamespace(rawRequested) : "";
      const effectiveRecipeId = requestedRecipeId || snapshotRecipeId;
      if (!effectiveRecipeId) unsupportedKindError();
      const resolved = buildVerifiedRecipeEntry(mappedKind, effectiveRecipeId, title, translate);
      entries = [resolved.entry];
      provenance = resolved.provenance;
    }
  } else if (directKind) {
    assertRightsAndTitle();
    mappedKind = directKind;
    entries = [buildDirectAuthoringEntry(directKind, title, value)];
    provenance = { origin: "original", authoredByPublisher: true };
  } else if (
    resource.kind === "material"
    || resource.kind === "background"
    || resource.kind === "bubble"
    || resource.kind === "pose"
    || resource.kind === "3d"
  ) {
    const rawRecipeId = text(technical.recipeId) || text(technical.runtimeRef);
    const recipeId = rawRecipeId ? stripKnownRecipeNamespace(rawRecipeId) : "";
    if (!recipeId) unsupportedKindError();
    assertRightsAndTitle();
    const targetKind: "asset" | "3d-preset" | "3d-asset" =
      resource.kind === "material" || resource.kind === "background" || resource.kind === "bubble"
        ? "asset"
        : resource.kind === "pose"
            || updateParent?.kind === "3d-preset"
            || recipeId === STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID
          ? "3d-preset"
          : "3d-asset";
    mappedKind = targetKind;
    const resolved = buildVerifiedRecipeEntry(targetKind, recipeId, title, translate);
    entries = [resolved.entry];
    provenance = resolved.provenance;
  } else {
    unsupportedKindError();
    throw new Error("unreachable");
  }

  if (rights.containsThirdPartyContent === true && provenance.origin !== "permissive") {
    throw new Error(
      translate("market.authority.thirdPartyNeedsManifest", "제3자 콘텐츠가 포함된 저작 초안은 출처 URL과 원본 사용권 URL을 갖춘 공개 manifest로 별도 내보내야 해요."),
    );
  }

  let packageId: string;
  if (release.mode === "update") {
    const parentId = CreatorMarketplaceResourceIdentitySchema.shape.id.safeParse(release.previousResourceId);
    if (!parentId.success) throw new Error(translate("market.authority.previousReleaseInvalid", "업데이트할 기존 릴리스 식별자를 확인해 주세요."));
    if (!updateParent || updateParent.id !== parentId.data) {
      throw new Error(translate("market.authority.previousReleaseUnverified", "업데이트할 기존 소재를 서버에서 확인한 뒤 게시할 수 있어요."));
    }
    if (updateParent.kind !== mappedKind) throw new Error(translate("market.authority.kindMismatch", "업데이트 대상과 초안의 소재 종류가 달라요."));
    packageId = updateParent.packageId;
  } else if (release.mode === "new") {
    packageId = authoringPackageId(mappedKind, text(resource.draftId), provenance.origin, translate);
  } else {
    throw new Error(translate("market.authority.releaseModeRequired", "새 소재 또는 기존 소재 업데이트 중 게시 방식을 선택해 주세요."));
  }

  const baseEngines = authoringEngines(compatibility);
  const engines: CreatorMarketplaceResourceEngine[] =
    (mappedKind === "3d-preset" || mappedKind === "3d-asset") && !baseEngines.includes("three")
      ? [...baseEngines, "three"]
      : baseEngines;

  const releaseNotes = boundedText(text(release.changelog), 2_000);
  const description = boundedText(
    [text(resource.summary), text(resource.description)].filter(Boolean).join("\n\n"),
    1_000,
  );

  return CreatorMarketplaceResourceManifestSchema.parse({
    schemaVersion: 1,
    packageId,
    name: title,
    description,
    ...(releaseNotes ? { releaseNotes } : {}),
    kind: mappedKind,
    resourceVersion: text(release.version) || "1.0.0",
    minimumStudioVersion: text(compatibility.minAppVersion) || "1.0.0",
    tags: uniqueTags(resource.tags),
    license: authoringLicense(rights, provenance.origin, translate),
    attributionText: text(rights.attributionText) || text(rights.thirdPartyAttribution),
    containsAi: technical.containsAi === true,
    rightsConfirmed: true,
    provenance,
    compatibility: { engines },
    entries,
  });
}

/**
 * Public marketplace authority belongs to the server. This parser accepts either a complete,
 * contract-valid immutable release manifest or the explicit v2 Brush Studio authoring envelope.
 * Browser-only records are never promoted implicitly and the server still owns public state.
 */
export function parseAuthoritativeMarketManifest(
  source: string,
  updateParent: CreatorMarketplaceResourceIdentity | null = null,
  translate: MarketAuthorityTranslate = defaultTranslate,
): MarketManifestParseResult {
  const normalized = source.trim();
  if (!normalized) {
    return {
      state: "empty",
      manifest: null,
      message: translate("market.authority.empty", "Studio에서 만든 manifest JSON을 불러오세요."),
    };
  }

  let value: unknown;
  try {
    value = JSON.parse(normalized) as unknown;
  } catch {
    return {
      state: "invalid",
      manifest: null,
      message: translate("market.authority.invalidJson", "JSON 형식을 해석할 수 없어요. 파일 내용과 쉼표를 확인해 주세요."),
    };
  }

  const result = CreatorMarketplaceResourceManifestSchema.safeParse(value);
  if (result.success) {
    return {
      state: "valid",
      manifest: result.data,
      message: translate("market.authority.validReady", "v{version} · {count}개 항목 · 서버 게시 준비 완료", { version: result.data.resourceVersion, count: result.data.entries.length }),
    };
  }

  if (isRecord(value) && value.format === "toonstudio.creator-marketplace-authoring") {
    try {
      const manifest = convertAuthoringEnvelope(value, updateParent, translate);
      return {
        state: "valid",
        manifest,
        message: translate("market.authority.convertedReady", "Brush Studio 저작 초안을 v{version} 공개 manifest로 변환했어요 · 서버 게시 준비 완료", { version: manifest.resourceVersion }),
      };
    } catch (caught) {
      return {
        state: "invalid",
        manifest: null,
        message: caught instanceof Error && caught.message.trim()
          ? caught.message
          : translate("market.authority.convertFailed", "Studio 저작 초안을 공개 manifest로 변환하지 못했어요. 초안을 확인한 뒤 다시 시도해 주세요."),
      };
    }
  }

  const detail = result.error.issues
    .slice(0, 3)
    .map((issue) => {
      const location = issue.path.length > 0 ? issue.path.join(".") : "manifest";
      return `${location}: ${issue.message}`;
    })
    .join(" · ");
  return {
    state: "invalid",
    manifest: null,
    message: detail || translate("market.authority.validationFailed", "manifest 검증을 통과하지 못했어요. 내용을 확인한 뒤 다시 시도해 주세요."),
  };
}

/**
 * The cache namespace changed when local drafts and starter fixtures stopped being public data.
 * Reusing v1 mixed caches would re-introduce browser-authored records into the public catalog.
 */
export function authoritativeMarketCacheKey(serializedQuery: string): string {
  return `authority:v2:${serializedQuery}`;
}

export function marketAuthorityErrorMessage(
  error: unknown,
  fallback: string,
): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : fallback;
}
