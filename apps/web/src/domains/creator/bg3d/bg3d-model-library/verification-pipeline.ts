import {
  DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
  STUDIO_BG3D_GLB_MAX_BYTES,
  STUDIO_BG3D_GLB_MIME_TYPE,
  type StudioBg3dGlbBudgetProfiles,
  type StudioBg3dGlbDigest,
  type StudioBg3dGlbProfile,
  type StudioBg3dGlbValidationSuccess,
} from "../studio-bg3d-glb-validation";
import { validateStudioBg3dGlbOffMainThread } from "../studio-bg3d-glb-validation-worker-client";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "../studio-bg3d-meshopt";
import {
  assertStudioBg3dModelSourceDedup,
  attachStudioBg3dModelSourceRestriction,
  snapshotStudioBg3dModelSourceImport,
  type StudioBg3dModelSourceSnapshot,
} from "../studio-bg3d-model-source-storage";
import { STUDIO_BG3D_GLB_MIME } from "../studio-bg3d-scene-document";
import {
  BG3D_MODEL_STORAGE_VERSION,
  BG3D_MODEL_VALIDATION_VERSION,
  Bg3dModelLibraryError,
  HASH_PATTERN,
  SAFE_UPLOAD_MIME_TYPES,
  STORED_METADATA_FAILURE_CODES,
  canonicalizeBg3dModelHash,
  createLibraryError,
  createStorageId,
  detectBg3dModelFormat,
  freezeMetrics,
  isSafeBg3dModelStorageId,
  isVerifiedBg3dModelRecord,
  makeVerifiedBlob,
  metricsMatch,
  normalizeBg3dModelRights,
  normalizeModelName,
  resolveNow,
  throwIfBg3dOperationAborted,
  type Bg3dModelAdmissionOptions,
  type Bg3dModelImportItem,
  type Bg3dModelUploadSource,
  type Bg3dModelVerificationOptions,
  type Bg3dVerifiedStoredRecord,
} from "./contracts";

function digestToHex(value: ArrayBuffer | Uint8Array | string): string | null {
  if (typeof value === "string") return HASH_PATTERN.exec(value.trim())?.[1].toLowerCase() ?? null;
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  if (bytes.byteLength !== 32) return null;
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function calculateSha256(bytes: Uint8Array, digest?: StudioBg3dGlbDigest): Promise<`sha256:${string}`> {
  let value: ArrayBuffer | Uint8Array | string;
  try {
    if (digest) {
      value = await digest(Uint8Array.from(bytes));
    } else {
      if (typeof crypto === "undefined" || !crypto.subtle) throw createLibraryError("digest-unavailable");
      value = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
    }
  } catch (error) {
    if (error instanceof Bg3dModelLibraryError) throw error;
    throw createLibraryError("digest-unavailable");
  }
  const hex = digestToHex(value);
  if (!hex) throw createLibraryError("digest-unavailable");
  return `sha256:${hex}`;
}

function normalizeImportItem(input: Bg3dModelUploadSource | Bg3dModelImportItem): Bg3dModelImportItem {
  if (!input || typeof input !== "object") throw createLibraryError("invalid-file");
  return "file" in input ? input : { file: input };
}

function validateUploadMetadata(file: Bg3dModelUploadSource): void {
  if (
    !file ||
    typeof file.name !== "string" ||
    typeof file.type !== "string" ||
    typeof file.size !== "number" ||
    !Number.isSafeInteger(file.size) ||
    file.size < 0 ||
    typeof file.arrayBuffer !== "function"
  ) {
    throw createLibraryError("invalid-file");
  }
  if (detectBg3dModelFormat(file.name) !== "glb") throw createLibraryError("unsupported-format");
  if (!SAFE_UPLOAD_MIME_TYPES.has(file.type.trim().toLowerCase())) throw createLibraryError("invalid-mime");
  // This guard must run before arrayBuffer(), so an oversized Blob is never eagerly materialized.
  if (file.size > STUDIO_BG3D_GLB_MAX_BYTES) throw createLibraryError("file-too-large");
}

interface Bg3dDeclaredByteAdmission {
  readonly profile: StudioBg3dGlbProfile;
  readonly budgets: StudioBg3dGlbBudgetProfiles;
  readonly cumulativeUsedBytes: number;
  readonly maximumCumulativeBytes: number;
}

/**
 * Applies the byte-only subset of the GLB validation policy to trusted Blob/File metadata before
 * materializing or hashing its bytes. A within-batch item without an expected hash cannot yet be
 * distinguished from a previously counted duplicate, so only that cumulative check remains at the
 * post-digest validator boundary; the per-model profile ceiling is always decidable here.
 */
function assertDeclaredBg3dModelByteAdmission(
  item: Bg3dModelImportItem,
  options: Bg3dModelVerificationOptions,
  alreadyCountedHashes: ReadonlySet<string>,
): Bg3dDeclaredByteAdmission {
  const profile = options.profile ?? "desktop";
  const budgets = options.budgets ?? DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES;
  const maxModelBytes = budgets?.[profile]?.complexity?.maxModelBytes;
  const cumulativeUsedBytes = options.cumulativeUsedBytes ?? 0;
  const maximumCumulativeBytes = options.maximumCumulativeBytes ?? STUDIO_BG3D_GLB_MAX_BYTES;
  if (
    typeof maxModelBytes !== "number"
    || !Number.isSafeInteger(maxModelBytes)
    || maxModelBytes <= 0
    || !Number.isSafeInteger(cumulativeUsedBytes)
    || cumulativeUsedBytes < 0
    || !Number.isSafeInteger(maximumCumulativeBytes)
    || maximumCumulativeBytes <= 0
    || cumulativeUsedBytes > maximumCumulativeBytes
  ) {
    throw createLibraryError("validation-failed", "invalid-options");
  }
  if (item.file.size > maxModelBytes) {
    throw createLibraryError("validation-failed", "model-byte-budget-exceeded");
  }

  const expectedHash = item.expectedSha256 === undefined
    ? null
    : canonicalizeBg3dModelHash(item.expectedSha256);
  const cumulativeCanBeDecidedBeforeDigest = alreadyCountedHashes.size === 0 || expectedHash !== null;
  if (cumulativeCanBeDecidedBeforeDigest) {
    const validationUsedBytes = expectedHash && alreadyCountedHashes.has(expectedHash)
      ? Math.max(0, cumulativeUsedBytes - item.file.size)
      : cumulativeUsedBytes;
    if (item.file.size > maximumCumulativeBytes - validationUsedBytes) {
      throw createLibraryError("validation-failed", "cumulative-byte-budget-exceeded");
    }
  }

  return {
    profile,
    budgets,
    cumulativeUsedBytes,
    maximumCumulativeBytes,
  };
}

/**
 * Validates one import without touching persistence. The returned Blob is created exclusively from
 * the validator-owned byte snapshot, never from the caller's mutable buffer.
 */
export async function prepareVerifiedBg3dModelRecordWithSourceReader(
  input: Bg3dModelUploadSource | Bg3dModelImportItem,
  options: Bg3dModelVerificationOptions,
  readSource: (id: string) => Promise<StudioBg3dModelSourceSnapshot | null>,
  alreadyCountedHashes: ReadonlySet<string> = new Set(),
): Promise<Bg3dVerifiedStoredRecord> {
  const item = normalizeImportItem(input);
  const sourceInput = snapshotStudioBg3dModelSourceImport(item);
  const rights = normalizeBg3dModelRights(item.rights);
  throwIfBg3dOperationAborted(options.signal);
  validateUploadMetadata(item.file);
  const declaredByteAdmission = assertDeclaredBg3dModelByteAdmission(
    item,
    options,
    alreadyCountedHashes,
  );

  let rawBuffer: ArrayBuffer;
  try {
    rawBuffer = await item.file.arrayBuffer();
  } catch {
    throwIfBg3dOperationAborted(options.signal);
    throw createLibraryError("invalid-file");
  }
  throwIfBg3dOperationAborted(options.signal);
  if (!(rawBuffer instanceof ArrayBuffer)) throw createLibraryError("invalid-file");
  if (rawBuffer.byteLength > STUDIO_BG3D_GLB_MAX_BYTES) throw createLibraryError("file-too-large");
  if (rawBuffer.byteLength !== item.file.size) throw createLibraryError("invalid-file");

  const inputSnapshot = new Uint8Array(rawBuffer.slice(0));
  let computedHash: `sha256:${string}`;
  try {
    computedHash = await calculateSha256(inputSnapshot, options.digest);
  } catch (error) {
    throwIfBg3dOperationAborted(options.signal);
    throw error;
  }
  throwIfBg3dOperationAborted(options.signal);
  if (item.expectedSha256 !== undefined) {
    const expectedHash = canonicalizeBg3dModelHash(item.expectedSha256);
    if (!expectedHash || expectedHash !== computedHash) throw createLibraryError("hash-mismatch");
  }

  const {
    profile,
    budgets,
    cumulativeUsedBytes,
    maximumCumulativeBytes,
  } = declaredByteAdmission;
  const validationUsedBytes = alreadyCountedHashes.has(computedHash)
    ? Math.max(0, cumulativeUsedBytes - inputSnapshot.byteLength)
    : cumulativeUsedBytes;
  const validationOutcome = await validateStudioBg3dGlbOffMainThread(inputSnapshot, {
    declared: {
      byteSize: inputSnapshot.byteLength,
      sha256: computedHash,
      mimeType: STUDIO_BG3D_GLB_MIME_TYPE,
    },
    cumulative: { usedBytes: validationUsedBytes, maximumBytes: maximumCumulativeBytes },
    profile,
    budgets,
    digest: options.digest,
    supportedRequiredExtensions: options.supportedRequiredExtensions
      ?? STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
  }, {
    executionBackend: options.executionBackend ?? "worker",
    signal: options.signal,
  });
  const validation = validationOutcome.result;
  if (!validation.ok) throw createLibraryError("validation-failed", validation.code);

  const now = resolveNow(options.now);
  let storageId: string;
  try {
    storageId = options.idFactory?.() ?? createStorageId();
  } catch {
    throw createLibraryError("invalid-file");
  }
  if (!isSafeBg3dModelStorageId(storageId)) throw createLibraryError("invalid-file");
  const record: Bg3dVerifiedStoredRecord = {
    id: storageId,
    storageVersion: BG3D_MODEL_STORAGE_VERSION,
    name: normalizeModelName(item.file.name),
    format: "glb",
    blob: makeVerifiedBlob(validation.verifiedBytes),
    thumbnail: null,
    createdAt: now,
    updatedAt: now,
    contentHash: validation.verifiedSha256,
    byteSize: validation.verifiedBytes.byteLength,
    mime: STUDIO_BG3D_GLB_MIME,
    validationVersion: BG3D_MODEL_VALIDATION_VERSION,
    validatedAt: now,
    validatorProfile: validation.profile,
    validatorMetrics: freezeMetrics(validation.metrics),
    rights,
  };
  return attachStudioBg3dModelSourceRestriction(
    Object.freeze(record),
    sourceInput,
    readSource,
    options.signal,
  );
}

export function uniqueVerifiedRecords(
  records: readonly Bg3dVerifiedStoredRecord[],
): Bg3dVerifiedStoredRecord[] {
  const byHash = new Map<string, Bg3dVerifiedStoredRecord>();
  for (const record of records) {
    const previous = byHash.get(record.contentHash);
    if (previous) assertStudioBg3dModelSourceDedup(previous, record);
    else byHash.set(record.contentHash, record);
  }
  return [...byHash.values()];
}

/**
 * Revalidates persisted bytes at the renderer admission boundary. A renderer must parse only the
 * returned success object's `verifiedBytes`; neither `record.blob` nor a prior upload buffer is an
 * admitted rendering source. Structural V2 metadata alone is deliberately insufficient.
 */
export async function revalidateStoredBg3dModelForRendering(
  record: unknown,
  options: Bg3dModelAdmissionOptions = {},
): Promise<StudioBg3dGlbValidationSuccess> {
  if (!isVerifiedBg3dModelRecord(record)) throw createLibraryError("stored-metadata-mismatch");

  let storedBuffer: ArrayBuffer;
  try {
    storedBuffer = await record.blob.arrayBuffer();
  } catch {
    throw createLibraryError("admission-failed");
  }
  if (storedBuffer.byteLength !== record.byteSize) throw createLibraryError("stored-metadata-mismatch");

  const validationOutcome = await validateStudioBg3dGlbOffMainThread(storedBuffer, {
    declared: {
      byteSize: record.byteSize,
      sha256: record.contentHash,
      mimeType: record.mime,
    },
    cumulative: {
      usedBytes: options.cumulativeUsedBytes ?? 0,
      maximumBytes: options.maximumCumulativeBytes ?? STUDIO_BG3D_GLB_MAX_BYTES,
    },
    profile: options.profile ?? record.validatorProfile,
    budgets: options.budgets ?? DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
    digest: options.digest,
    supportedRequiredExtensions: options.supportedRequiredExtensions
      ?? STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
  }, {
    executionBackend: options.executionBackend ?? "worker",
    signal: options.signal,
  });
  const validation = validationOutcome.result;
  if (!validation.ok) {
    const code = STORED_METADATA_FAILURE_CODES.has(validation.code)
      ? "stored-metadata-mismatch"
      : "admission-failed";
    throw createLibraryError(code, validation.code);
  }
  if (
    validation.verifiedSha256 !== record.contentHash ||
    validation.verifiedBytes.byteLength !== record.byteSize ||
    validation.metrics.byteSize !== record.byteSize ||
    !metricsMatch(validation.metrics, record.validatorMetrics)
  ) {
    throw createLibraryError("stored-metadata-mismatch");
  }
  return validation;
}
