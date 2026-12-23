import {
  buildCanonicalBrushSnapshotFromMarketInput,
  buildCanonicalFilterDefinitionFromMarketInput,
  normalizeCanonicalTemplateId,
} from "./market-canonical-payload";
import {
  CREATOR_MARKETPLACE_BUILTIN_PREFIX_BY_KIND,
  CREATOR_MARKETPLACE_RUNTIME_BY_KIND,
  CreatorMarketplacePortablePayloadSchema,
  CreatorMarketplaceResourceManifestSchema,
  CreatorMarketplaceResourceIdentitySchema,
  canonicalizeCreatorMarketplaceJson,
  creatorMarketplaceJsonByteSize,
  type CreatorMarketplaceJsonValue,
  type CreatorMarketplaceResourceEngine,
  type CreatorMarketplaceResourceKind,
  type CreatorMarketplaceResourceLicense,
  type CreatorMarketplaceResourceManifest,
  type CreatorMarketplaceResourceIdentity,
} from "@/shared/lib/creator-marketplace-resource-contract";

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

function rotateRight(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

/** Small synchronous SHA-256 used only while adapting a JSON authoring envelope in render-time parsing. */
export function sha256Hex(value: string): string {
  const constants = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
    0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
    0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
    0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
    0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
    0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = new TextEncoder().encode(value);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const schedule = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      schedule[index] = view.getUint32(offset + index * 4, false);
    }
    for (let index = 16; index < 64; index += 1) {
      const left = schedule[index - 15] ?? 0;
      const right = schedule[index - 2] ?? 0;
      const sigma0 = rotateRight(left, 7) ^ rotateRight(left, 18) ^ (left >>> 3);
      const sigma1 = rotateRight(right, 17) ^ rotateRight(right, 19) ^ (right >>> 10);
      schedule[index] = (
        (schedule[index - 16] ?? 0)
        + sigma0
        + (schedule[index - 7] ?? 0)
        + sigma1
      ) >>> 0;
    }

    let a = hash[0] ?? 0;
    let b = hash[1] ?? 0;
    let c = hash[2] ?? 0;
    let d = hash[3] ?? 0;
    let e = hash[4] ?? 0;
    let f = hash[5] ?? 0;
    let g = hash[6] ?? 0;
    let h = hash[7] ?? 0;

    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temporary1 = (h + sum1 + choose + (constants[index] ?? 0) + (schedule[index] ?? 0)) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temporary2 = (sum0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temporary1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temporary1 + temporary2) >>> 0;
    }

    hash[0] = ((hash[0] ?? 0) + a) >>> 0;
    hash[1] = ((hash[1] ?? 0) + b) >>> 0;
    hash[2] = ((hash[2] ?? 0) + c) >>> 0;
    hash[3] = ((hash[3] ?? 0) + d) >>> 0;
    hash[4] = ((hash[4] ?? 0) + e) >>> 0;
    hash[5] = ((hash[5] ?? 0) + f) >>> 0;
    hash[6] = ((hash[6] ?? 0) + g) >>> 0;
    hash[7] = ((hash[7] ?? 0) + h) >>> 0;
  }

  return Array.from(hash, (word) => word.toString(16).padStart(8, "0")).join("");
}

function authoringPackageId(
  kind: CreatorMarketplaceResourceKind,
  draftId: string,
  translate: MarketAuthorityTranslate,
): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u.test(draftId)) {
    throw new Error(translate("market.authority.draftIdMissing", "초안 식별자가 없어요. 워크숍에서 저작 초안을 다시 내보내 주세요."));
  }
  return `community/${kind}/${sha256Hex(`${kind}\u0000${draftId}`).slice(0, 32)}`;
}

function authoringLicense(rights: Record<string, unknown>, translate: MarketAuthorityTranslate): CreatorMarketplaceResourceLicense {
  const value = rights.license === "free" || rights.license === "commercial"
    ? "toonstudio-standard" : rights.license;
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
  "sourcePresetId",
  "sourcePresetName",
  "brushId",
  "strokeWidth",
  "brushOpacity",
  "color",
  "stabilizer",
  "stabilizerMode",
  "postCorrection",
  "preserveCorners",
  "pressureCurve",
  "pressureMinSize",
  "useVelocityPressure",
  "velocitySensitivity",
  "tiltEnabled",
  "tipAngle",
  "tipRoundness",
  "brushDynamics",
  "stampTuning",
  "enginePrograms",
]);

const CANONICAL_STUDIO_PALETTE_COLORS: readonly string[] = [
  "#1e2433",
  "#4c6ef5",
  "#f59f00",
  "#f8f9fa",
  "#e8590c",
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
    || text(technical.templateId)
    || text(technical.canvasPreset)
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
  const mappedKind = mapAuthoringResourceKind(resource.kind);
  if (!mappedKind) {
    throw new Error(
      translate(
        "market.authority.kindUnsupported",
        "3D·포즈·배경 등 바이너리 GLB나 절차형 레시피가 필요한 소재 종류는 자동 변환을 지원하지 않아요. 7종 시각 구성 빌더나 Studio에서 공개 manifest를 내보내 주세요.",
      ),
    );
  }
  const rights = isRecord(value.rights) ? value.rights : {};
  if (rights.originalWorkAttested !== true || rights.previewRightsAttested !== true) {
    throw new Error(translate("market.authority.rightsUnconfirmed", "워크숍에서 원본 제작 권리와 미리보기 미디어 권리를 모두 확인해 주세요."));
  }
  if (rights.containsThirdPartyContent === true) {
    throw new Error(
      translate("market.authority.thirdPartyNeedsManifest", "제3자 콘텐츠가 포함된 저작 초안은 출처 URL과 원본 사용권 URL을 갖춘 공개 manifest로 별도 내보내야 해요."),
    );
  }

  const title = boundedText(text(resource.title), 80);
  if (!title) throw new Error(translate("market.authority.titleRequired", "워크숍 소재 이름을 입력해 주세요."));
  const release = isRecord(value.release) ? value.release : {};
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
    packageId = authoringPackageId(mappedKind, text(resource.draftId), translate);
  } else {
    throw new Error(translate("market.authority.releaseModeRequired", "새 소재 또는 기존 소재 업데이트 중 게시 방식을 선택해 주세요."));
  }
  const compatibility = isRecord(value.compatibility) ? value.compatibility : {};
  const technical = isRecord(value.technical) ? value.technical : {};
  let entry: CreatorMarketplaceResourceManifest["entries"][number];
  if (mappedKind === "template") {
    const templateId = authoringTemplateId(value);
    const runtimeRef = `${CREATOR_MARKETPLACE_BUILTIN_PREFIX_BY_KIND.template}${templateId}`;
    entry = {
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
  } else {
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
    entry = {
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
    license: authoringLicense(rights, translate),
    attributionText: text(rights.attributionText),
    containsAi: technical.containsAi === true,
    rightsConfirmed: true,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: authoringEngines(compatibility) },
    entries: [entry],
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
