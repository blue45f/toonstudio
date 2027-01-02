/**
 * Paged manifest v2 descriptor validation, root/page parsers, and canonical page builders.
 */

import {
  type ManifestPageDescriptor,
  MODEL_MANIFEST_KIND,
  MODEL_PAGE_KIND,
  type ModelManifestEntry,
  type ModelManifestPageV2,
  type ModelManifestV1,
  type ModelManifestV2,
  PAGED_MANIFEST_MAX_PAGES,
  PAGED_MANIFEST_VERSION,
  type PreparedManifestPage,
  type SampleThumbnailEntry,
  STUDIO_VRM_MODEL_ASSET_LIMITS,
  STUDIO_VRM_TEXTURE_ASSET_LIMITS,
  TEXTURE_MANIFEST_KIND,
  TEXTURE_PAGE_KIND,
  type TextureManifestEntry,
  type TextureManifestPageV2,
  type TextureManifestV1,
  type TextureManifestV2,
} from "./contracts";
import {
  canonicalModelManifest,
  canonicalTextureManifest,
  checkedAggregate,
  compareManifestKeys,
  encodedBytes,
  exactRecord,
  fail,
  manifestChecksum,
  modelEntry,
  safeInteger,
  sampleThumbnailEntry,
  textureEntry,
} from "./validation";

function pageDescriptor(
  value: unknown,
  prefix: "model" | "texture",
): ManifestPageDescriptor | null {
  const record = exactRecord(value, [
    "assetBytes",
    "byteLength",
    "checksum",
    "count",
    "firstKey",
    "key",
    "lastKey",
  ]);
  if (
    !record
    || typeof record.key !== "string"
    || !new RegExp(`^manifest-v2-${prefix}-page-[0-9]+-[0-9]+-[a-f0-9]{8}$`, "u")
      .test(record.key)
    || typeof record.checksum !== "string"
    || !/^[a-f0-9]{8}$/u.test(record.checksum)
    || !safeInteger(record.byteLength, 1)
    || !safeInteger(record.assetBytes, 0)
    || !safeInteger(record.count, 1)
    || typeof record.firstKey !== "string"
    || typeof record.lastKey !== "string"
    || record.firstKey.length < 1
    || record.lastKey.length < 1
    || compareManifestKeys(record.firstKey, record.lastKey) > 0
  ) return null;
  return {
    key: record.key,
    checksum: record.checksum,
    byteLength: record.byteLength,
    assetBytes: record.assetBytes,
    count: record.count,
    firstKey: record.firstKey,
    lastKey: record.lastKey,
  };
}

export function parseModelManifestV2Root(raw: string): ModelManifestV2 {
  if (encodedBytes(raw) > STUDIO_VRM_MODEL_ASSET_LIMITS.maxManifestBytes) {
    fail("limit", "VRM model paged manifest root exceeds its byte limit.");
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch (cause) {
    fail("corrupt", "VRM model paged manifest JSON is corrupt.", cause);
  }
  const record = exactRecord(decoded, [
    "generation",
    "kind",
    "pages",
    "sampleThumbnails",
    "totalModelBytes",
    "totalModels",
    "version",
  ]);
  if (
    !record
    || record.kind !== MODEL_MANIFEST_KIND
    || record.version !== PAGED_MANIFEST_VERSION
    || !safeInteger(record.generation, 1)
    || !safeInteger(record.totalModels, 0)
    || !safeInteger(record.totalModelBytes, 0)
    || record.totalModelBytes > STUDIO_VRM_MODEL_ASSET_LIMITS.maxAggregateModelBytes
    || !Array.isArray(record.pages)
    || record.pages.length > PAGED_MANIFEST_MAX_PAGES
    || !Array.isArray(record.sampleThumbnails)
    || record.sampleThumbnails.length > STUDIO_VRM_MODEL_ASSET_LIMITS.maxSampleThumbnails
  ) fail("corrupt", "VRM model paged manifest envelope is invalid.");
  const pages = record.pages.map((value) => pageDescriptor(value, "model"));
  const sampleThumbnails = record.sampleThumbnails.map(sampleThumbnailEntry);
  if (pages.some((page) => page === null) || sampleThumbnails.some((entry) => entry === null)) {
    fail("corrupt", "VRM model paged manifest contains an invalid descriptor.");
  }
  const typedPages = pages as ManifestPageDescriptor[];
  const typedThumbnails = sampleThumbnails as SampleThumbnailEntry[];
  const rootBytes = encodedBytes(raw);
  const totalPageBytes = checkedAggregate(
    typedPages.map((page) => page.byteLength),
    STUDIO_VRM_MODEL_ASSET_LIMITS.maxManifestBytes - rootBytes,
    "corrupt",
    "VRM model paged manifest exceeds its aggregate metadata byte limit.",
  );
  const totalModels = checkedAggregate(
    typedPages.map((page) => page.count),
    PAGED_MANIFEST_MAX_PAGES * STUDIO_VRM_MODEL_ASSET_LIMITS.maxModels,
    "corrupt",
    "VRM model paged manifest count overflows its bounded page authority.",
  );
  const totalModelBytes = checkedAggregate(
    typedPages.map((page) => page.assetBytes),
    STUDIO_VRM_MODEL_ASSET_LIMITS.maxAggregateModelBytes,
    "corrupt",
    "VRM model paged manifest exceeds its aggregate model byte limit.",
  );
  if (
    new Set(typedPages.map((page) => page.key)).size !== typedPages.length
    || typedPages.some((page) => page.count > STUDIO_VRM_MODEL_ASSET_LIMITS.maxModels)
    || typedPages.some((page, index) =>
      page.key !== `manifest-v2-model-page-${record.generation}-${index}-${page.checksum}`)
    || typedPages.some((page, index) =>
      index > 0 && compareManifestKeys(typedPages[index - 1]!.lastKey, page.firstKey) >= 0)
    || rootBytes + totalPageBytes > STUDIO_VRM_MODEL_ASSET_LIMITS.maxManifestBytes
    || totalModels !== record.totalModels
    || totalModelBytes !== record.totalModelBytes
    || new Set(typedThumbnails.map((entry) => entry.id)).size !== typedThumbnails.length
  ) fail("corrupt", "VRM model paged manifest totals or identities are invalid.");
  const manifest: ModelManifestV2 = {
    kind: MODEL_MANIFEST_KIND,
    version: PAGED_MANIFEST_VERSION,
    generation: record.generation,
    totalModels: record.totalModels,
    totalModelBytes: record.totalModelBytes,
    pages: typedPages,
    sampleThumbnails: [...typedThumbnails]
      .sort((left, right) => compareManifestKeys(left.id, right.id)),
  };
  if (JSON.stringify(manifest) !== raw) {
    fail("corrupt", "VRM model paged manifest is not canonical JSON.");
  }
  return manifest;
}

export function parseTextureManifestV2Root(raw: string): TextureManifestV2 {
  if (encodedBytes(raw) > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxManifestBytes) {
    fail("limit", "VRM texture paged manifest root exceeds its byte limit.");
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch (cause) {
    fail("corrupt", "VRM texture paged manifest JSON is corrupt.", cause);
  }
  const record = exactRecord(decoded, [
    "generation",
    "kind",
    "pages",
    "totalArtifactBytes",
    "totalArtifacts",
    "version",
  ]);
  if (
    !record
    || record.kind !== TEXTURE_MANIFEST_KIND
    || record.version !== PAGED_MANIFEST_VERSION
    || !safeInteger(record.generation, 1)
    || !safeInteger(record.totalArtifacts, 0)
    || !safeInteger(record.totalArtifactBytes, 0)
    || record.totalArtifactBytes > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxAggregateBytes
    || !Array.isArray(record.pages)
    || record.pages.length > PAGED_MANIFEST_MAX_PAGES
  ) fail("corrupt", "VRM texture paged manifest envelope is invalid.");
  const pages = record.pages.map((value) => pageDescriptor(value, "texture"));
  if (pages.some((page) => page === null)) {
    fail("corrupt", "VRM texture paged manifest contains an invalid descriptor.");
  }
  const typedPages = pages as ManifestPageDescriptor[];
  const rootBytes = encodedBytes(raw);
  const totalPageBytes = checkedAggregate(
    typedPages.map((page) => page.byteLength),
    STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxManifestBytes - rootBytes,
    "corrupt",
    "VRM texture paged manifest exceeds its aggregate metadata byte limit.",
  );
  const totalArtifacts = checkedAggregate(
    typedPages.map((page) => page.count),
    PAGED_MANIFEST_MAX_PAGES * STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxArtifacts,
    "corrupt",
    "VRM texture paged manifest count overflows its bounded page authority.",
  );
  const totalArtifactBytes = checkedAggregate(
    typedPages.map((page) => page.assetBytes),
    STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxAggregateBytes,
    "corrupt",
    "VRM texture paged manifest exceeds its aggregate artifact byte limit.",
  );
  if (
    new Set(typedPages.map((page) => page.key)).size !== typedPages.length
    || typedPages.some((page) => page.count > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxArtifacts)
    || typedPages.some((page, index) =>
      page.key !== `manifest-v2-texture-page-${record.generation}-${index}-${page.checksum}`)
    || typedPages.some((page, index) =>
      index > 0 && compareManifestKeys(typedPages[index - 1]!.lastKey, page.firstKey) >= 0)
    || rootBytes + totalPageBytes > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxManifestBytes
    || totalArtifacts !== record.totalArtifacts
    || totalArtifactBytes !== record.totalArtifactBytes
  ) fail("corrupt", "VRM texture paged manifest totals or identities are invalid.");
  const manifest: TextureManifestV2 = {
    kind: TEXTURE_MANIFEST_KIND,
    version: PAGED_MANIFEST_VERSION,
    generation: record.generation,
    totalArtifacts: record.totalArtifacts,
    totalArtifactBytes: record.totalArtifactBytes,
    pages: typedPages,
  };
  if (JSON.stringify(manifest) !== raw) {
    fail("corrupt", "VRM texture paged manifest is not canonical JSON.");
  }
  return manifest;
}

export function parseModelManifestPage(
  raw: string | null,
  descriptor: ManifestPageDescriptor,
  generation: number,
  index: number,
): readonly ModelManifestEntry[] {
  if (
    raw === null
    || encodedBytes(raw) !== descriptor.byteLength
    || manifestChecksum(raw) !== descriptor.checksum
  ) fail("corrupt", "VRM model manifest page is missing or checksum-mismatched.");
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch (cause) {
    fail("corrupt", "VRM model manifest page JSON is corrupt.", cause);
  }
  const record = exactRecord(decoded, ["generation", "index", "kind", "models", "version"]);
  if (
    !record
    || record.kind !== MODEL_PAGE_KIND
    || record.version !== PAGED_MANIFEST_VERSION
    || record.generation !== generation
    || record.index !== index
    || !Array.isArray(record.models)
    || record.models.length !== descriptor.count
    || record.models.length > STUDIO_VRM_MODEL_ASSET_LIMITS.maxModels
  ) fail("corrupt", "VRM model manifest page envelope is invalid.");
  const models = record.models.map(modelEntry);
  if (models.some((entry) => entry === null)) {
    fail("corrupt", "VRM model manifest page contains an invalid entry.");
  }
  const typed = (models as ModelManifestEntry[])
    .sort((left, right) => compareManifestKeys(left.id, right.id));
  if (
    typed[0]?.id !== descriptor.firstKey
    || typed.at(-1)?.id !== descriptor.lastKey
    || typed.reduce((sum, entry) => sum + entry.byteSize, 0) !== descriptor.assetBytes
    || new Set(typed.map((entry) => entry.id)).size !== typed.length
    || new Set(typed.map((entry) => entry.contentHash)).size !== typed.length
  ) fail("corrupt", "VRM model manifest page identities or totals are invalid.");
  const canonical: ModelManifestPageV2 = {
    kind: MODEL_PAGE_KIND,
    version: PAGED_MANIFEST_VERSION,
    generation,
    index,
    models: typed,
  };
  if (JSON.stringify(canonical) !== raw) {
    fail("corrupt", "VRM model manifest page is not canonical JSON.");
  }
  return Object.freeze(typed);
}

export function parseTextureManifestPage(
  raw: string | null,
  descriptor: ManifestPageDescriptor,
  generation: number,
  index: number,
): readonly TextureManifestEntry[] {
  if (
    raw === null
    || encodedBytes(raw) !== descriptor.byteLength
    || manifestChecksum(raw) !== descriptor.checksum
  ) fail("corrupt", "VRM texture manifest page is missing or checksum-mismatched.");
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch (cause) {
    fail("corrupt", "VRM texture manifest page JSON is corrupt.", cause);
  }
  const record = exactRecord(decoded, ["artifacts", "generation", "index", "kind", "version"]);
  if (
    !record
    || record.kind !== TEXTURE_PAGE_KIND
    || record.version !== PAGED_MANIFEST_VERSION
    || record.generation !== generation
    || record.index !== index
    || !Array.isArray(record.artifacts)
    || record.artifacts.length !== descriptor.count
    || record.artifacts.length > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxArtifacts
  ) fail("corrupt", "VRM texture manifest page envelope is invalid.");
  const artifacts = record.artifacts.map(textureEntry);
  if (artifacts.some((entry) => entry === null)) {
    fail("corrupt", "VRM texture manifest page contains an invalid entry.");
  }
  const typed = (artifacts as TextureManifestEntry[])
    .sort((left, right) => compareManifestKeys(left.contentHash, right.contentHash));
  if (
    typed[0]?.contentHash !== descriptor.firstKey
    || typed.at(-1)?.contentHash !== descriptor.lastKey
    || typed.reduce((sum, entry) => sum + entry.receipt.byteLength, 0) !== descriptor.assetBytes
    || new Set(typed.map((entry) => entry.contentHash)).size !== typed.length
  ) fail("corrupt", "VRM texture manifest page identities or totals are invalid.");
  const canonical: TextureManifestPageV2 = {
    kind: TEXTURE_PAGE_KIND,
    version: PAGED_MANIFEST_VERSION,
    generation,
    index,
    artifacts: typed,
  };
  if (JSON.stringify(canonical) !== raw) {
    fail("corrupt", "VRM texture manifest page is not canonical JSON.");
  }
  return Object.freeze(typed);
}

export function prepareModelManifestV2(
  manifest: ModelManifestV1,
): { readonly root: ModelManifestV2; readonly raw: string; readonly pages: readonly PreparedManifestPage[] } {
  const canonical = canonicalModelManifest(manifest);
  if (!safeInteger(canonical.generation, 1)) {
    fail("limit", "VRM model paged manifest generation is invalid.");
  }
  const totalModelBytes = checkedAggregate(
    canonical.models.map((entry) => entry.byteSize),
    STUDIO_VRM_MODEL_ASSET_LIMITS.maxAggregateModelBytes,
    "limit",
    "VRM model library reached its aggregate byte limit.",
  );
  const pages: PreparedManifestPage[] = [];
  for (
    let offset = 0;
    offset < canonical.models.length;
    offset += STUDIO_VRM_MODEL_ASSET_LIMITS.maxModels
  ) {
    const models = canonical.models.slice(offset, offset + STUDIO_VRM_MODEL_ASSET_LIMITS.maxModels);
    const index = pages.length;
    const page: ModelManifestPageV2 = {
      kind: MODEL_PAGE_KIND,
      version: PAGED_MANIFEST_VERSION,
      generation: canonical.generation,
      index,
      models,
    };
    const raw = JSON.stringify(page);
    const checksum = manifestChecksum(raw);
    pages.push({
      raw,
      descriptor: {
        key: `manifest-v2-model-page-${canonical.generation}-${index}-${checksum}`,
        checksum,
        byteLength: encodedBytes(raw),
        assetBytes: models.reduce((sum, entry) => sum + entry.byteSize, 0),
        count: models.length,
        firstKey: models[0]!.id,
        lastKey: models.at(-1)!.id,
      },
    });
  }
  const root: ModelManifestV2 = {
    kind: MODEL_MANIFEST_KIND,
    version: PAGED_MANIFEST_VERSION,
    generation: canonical.generation,
    totalModels: canonical.models.length,
    totalModelBytes,
    pages: pages.map((page) => page.descriptor),
    sampleThumbnails: canonical.sampleThumbnails,
  };
  const raw = JSON.stringify(root);
  const metadataBytes = encodedBytes(raw) + pages.reduce(
    (sum, page) => sum + page.descriptor.byteLength,
    0,
  );
  if (metadataBytes > STUDIO_VRM_MODEL_ASSET_LIMITS.maxManifestBytes) {
    fail("limit", "VRM model paged manifest exceeds its aggregate metadata byte limit.");
  }
  return Object.freeze({ root, raw, pages: Object.freeze(pages) });
}

export function prepareTextureManifestV2(
  manifest: TextureManifestV1,
): { readonly root: TextureManifestV2; readonly raw: string; readonly pages: readonly PreparedManifestPage[] } {
  const canonical = canonicalTextureManifest(manifest);
  if (!safeInteger(canonical.generation, 1)) {
    fail("limit", "VRM texture paged manifest generation is invalid.");
  }
  const totalArtifactBytes = checkedAggregate(
    canonical.artifacts.map((entry) => entry.receipt.byteLength),
    STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxAggregateBytes,
    "limit",
    "VRM texture-paint library reached its aggregate byte limit.",
  );
  const pages: PreparedManifestPage[] = [];
  for (
    let offset = 0;
    offset < canonical.artifacts.length;
    offset += STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxArtifacts
  ) {
    const artifacts = canonical.artifacts.slice(
      offset,
      offset + STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxArtifacts,
    );
    const index = pages.length;
    const page: TextureManifestPageV2 = {
      kind: TEXTURE_PAGE_KIND,
      version: PAGED_MANIFEST_VERSION,
      generation: canonical.generation,
      index,
      artifacts,
    };
    const raw = JSON.stringify(page);
    const checksum = manifestChecksum(raw);
    pages.push({
      raw,
      descriptor: {
        key: `manifest-v2-texture-page-${canonical.generation}-${index}-${checksum}`,
        checksum,
        byteLength: encodedBytes(raw),
        assetBytes: artifacts.reduce((sum, entry) => sum + entry.receipt.byteLength, 0),
        count: artifacts.length,
        firstKey: artifacts[0]!.contentHash,
        lastKey: artifacts.at(-1)!.contentHash,
      },
    });
  }
  const root: TextureManifestV2 = {
    kind: TEXTURE_MANIFEST_KIND,
    version: PAGED_MANIFEST_VERSION,
    generation: canonical.generation,
    totalArtifacts: canonical.artifacts.length,
    totalArtifactBytes,
    pages: pages.map((page) => page.descriptor),
  };
  const raw = JSON.stringify(root);
  const metadataBytes = encodedBytes(raw) + pages.reduce(
    (sum, page) => sum + page.descriptor.byteLength,
    0,
  );
  if (metadataBytes > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxManifestBytes) {
    fail("limit", "VRM texture paged manifest exceeds its aggregate metadata byte limit.");
  }
  return Object.freeze({ root, raw, pages: Object.freeze(pages) });
}
