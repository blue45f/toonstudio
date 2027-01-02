import {
  STUDIO_BG3D_GLB_MAX_BYTES,
  STUDIO_BG3D_GLB_MIME_TYPE,
  type StudioBg3dGlbBudgetProfiles,
  type StudioBg3dGlbDigest,
  type StudioBg3dGlbFailureCode,
  type StudioBg3dGlbMetrics,
  type StudioBg3dGlbProfile,
} from "../studio-bg3d-glb-validation";
import {
  StudioBg3dValidationWorkerError,
  type StudioBg3dGlbValidationExecutionBackend,
} from "../studio-bg3d-glb-validation-worker-client";
import {
  isSafeStudioBg3dModelSourceRestrictionRecordId,
  parseStudioBg3dModelSourceRestriction,
  type StudioBg3dModelSourceRestrictionV1,
} from "../studio-bg3d-model-source-restriction";
import type {
  Bg3dModelImportIngress,
  Bg3dModelImportSourceReceipt,
} from "../studio-bg3d-model-source-storage";
import { normalizeStudioBg3dModelThumbnailDataUrl } from "../studio-bg3d-model-thumbnail-data";
import {
  STUDIO_BG3D_GLB_MIME,
  type StudioBg3dAttachmentRights,
  type StudioBg3dRightsStatus,
} from "../studio-bg3d-scene-document";

export const BG3D_MODEL_LIBRARY_DB_VERSION = 3;
export const BG3D_MODEL_STORAGE_VERSION = 2 as const;
export const BG3D_MODEL_VALIDATION_VERSION = 1 as const;
/** 12-byte header + 8-byte JSON chunk header + the smallest 4-byte-aligned JSON object. */
export const BG3D_MODEL_MIN_GLB_BYTES = 24;

const MAX_NAME_LENGTH = 160;
const MAX_ATTACHMENT_BASE_NAME_LENGTH = 116;
const MAX_RIGHTS_TEXT_LENGTH = 160;
export const HASH_PATTERN = /^(?:sha256:)?([a-f0-9]{64})$/iu;
export const SCENE_ATTACHMENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/u;
const EXTERNAL_REFERENCE_PATTERN = /(?:\b(?:blob|data|file|https?):|:\/\/|\bwww\.)/iu;
const SENSITIVE_REFERENCE_PATTERN =
  /(?:\b(?:api[-_ ]?key|access[-_ ]?token|secret|password)\b|(?:^|\s)sk-[A-Za-z0-9_-]{8,})/iu;
export const FORBIDDEN_SCENE_IDS = new Set(["constructor", "prototype", "__proto__"]);
export const SAFE_UPLOAD_MIME_TYPES = new Set([
  "",
  STUDIO_BG3D_GLB_MIME_TYPE,
  "application/octet-stream",
]);
const RIGHTS_STATUSES = new Set<StudioBg3dRightsStatus>([
  "owned",
  "licensed",
  "public-domain",
  "unknown",
]);
const GLB_METRIC_KEYS: readonly (keyof StudioBg3dGlbMetrics)[] = [
  "byteSize",
  "jsonByteSize",
  "binByteSize",
  "nodes",
  "meshes",
  "meshPrimitives",
  "drawCalls",
  "triangles",
  "materials",
  "textures",
  "images",
  "imageBytes",
  "estimatedDecodedImageBytes",
  "maxImageDimension",
  "undeterminedImageDimensions",
  "lights",
];
export const STORED_METADATA_FAILURE_CODES = new Set<StudioBg3dGlbFailureCode>([
  "invalid-declared-metadata",
  "mime-type-mismatch",
  "byte-size-mismatch",
  "hash-mismatch",
]);

export const BG3D_MODEL_VERIFIED_STATUS_MESSAGE = "GLB 안전 검사와 무결성 확인을 완료했어요.";
export const BG3D_MODEL_LEGACY_GLB_STATUS_MESSAGE =
  "기존 GLB 모델이에요. 사용하려면 안전 검사를 거쳐 다시 등록해 주세요.";
export const BG3D_MODEL_LEGACY_EXTERNAL_STATUS_MESSAGE =
  "기존 GLTF·OBJ 모델은 사용할 수 없어요. 모든 리소스를 포함한 GLB로 다시 내보내 등록해 주세요.";

export const DEFAULT_BG3D_MODEL_RIGHTS: StudioBg3dAttachmentRights = Object.freeze({
  status: "unknown",
  commercialUse: false,
  attributionRequired: false,
});

export type Bg3dModelFormat = "glb" | "gltf" | "obj";
export type Bg3dModelLibraryStatus = "verified" | "catalog-ready" | "legacy-reimport-required";

/** V1 records remain readable and are never deleted during the V2 database upgrade. */
export interface Bg3dLegacyStoredRecord {
  readonly id: string;
  readonly name: string;
  readonly format: Bg3dModelFormat;
  readonly blob: Blob;
  readonly thumbnail: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly storageVersion?: 1;
}

/**
 * A renderer may consume only this V2 record shape. `id` is a private local persistence key and
 * must never be copied into a Studio scene document; use createStudioBg3dModelAttachment instead.
 */
export interface Bg3dVerifiedStoredRecord {
  readonly id: string;
  readonly storageVersion: typeof BG3D_MODEL_STORAGE_VERSION;
  readonly name: string;
  readonly format: "glb";
  readonly blob: Blob;
  /** Thumbnails are stored in the separate thumbnail store, never alongside verified model bytes. */
  readonly thumbnail: null;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly contentHash: `sha256:${string}`;
  readonly byteSize: number;
  readonly mime: typeof STUDIO_BG3D_GLB_MIME;
  readonly validationVersion: typeof BG3D_MODEL_VALIDATION_VERSION;
  readonly validatedAt: number;
  readonly validatorProfile: StudioBg3dGlbProfile;
  readonly validatorMetrics: StudioBg3dGlbMetrics;
  readonly rights: StudioBg3dAttachmentRights;
  readonly sourceRestriction?: StudioBg3dModelSourceRestrictionV1;
}

export type Bg3dModelStoredRecord = Bg3dLegacyStoredRecord | Bg3dVerifiedStoredRecord;

export interface Bg3dModelLibraryEntry {
  /** Local library row identifier. It is not a scene attachment identifier. */
  readonly id: string;
  readonly name: string;
  readonly format: Bg3dModelFormat;
  readonly source: "sample" | "indexed-db" | "sqlite-opfs";
  readonly thumbnail: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly status: Bg3dModelLibraryStatus;
  readonly canUse: boolean;
  readonly statusMessage: string;
  readonly contentHash: `sha256:${string}` | null;
  readonly byteSize: number | null;
  readonly commercialUse: boolean;
}

export interface SampleBg3dModel {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly thumbnail: string;
  readonly format: "glb";
  readonly contentHash: `sha256:${string}`;
  readonly byteSize: number;
}

export interface Bg3dModelThumbnailRecord {
  readonly id: string;
  readonly thumbnail: string;
  readonly updatedAt: number;
  /** Monotonic operation fence. Legacy V2 rows without it are treated as revision zero. */
  readonly captureRevision?: number;
}

export interface Bg3dModelThumbnailSaveOptions {
  readonly captureRevision?: number;
  readonly now?: number;
}

/**
 * Durable evidence that a verified binary was authoritatively removed.
 *
 * The canonical content hash is both the key and the scene-facing identity. A reopened editor can
 * therefore distinguish an intentional delete from corruption/missing storage and deterministically
 * remove the corresponding attachment after the preceding mutation lane becomes quiescent.
 */
export interface Bg3dModelDeletionReceipt {
  readonly id: `sha256:${string}`;
  readonly contentHash: `sha256:${string}`;
  readonly storageModelId: string;
  readonly deletedAt: number;
}

export interface Bg3dModelHashResolution {
  readonly record: Bg3dVerifiedStoredRecord | null;
  readonly deletionReceipt: Bg3dModelDeletionReceipt | null;
}

export interface Bg3dModelDatabaseOperationOptions {
  readonly signal?: AbortSignal;
  readonly executionBackend?: StudioBg3dGlbValidationExecutionBackend;
}

let lastThumbnailCaptureRevision = 0;

export interface Bg3dModelUploadSource {
  readonly name: string;
  readonly size: number;
  readonly type: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface Bg3dModelImportItem {
  readonly file: Bg3dModelUploadSource;
  readonly rights?: Partial<StudioBg3dAttachmentRights>;
  readonly ingress?: Bg3dModelImportIngress;
  readonly sourceReceipt?: Bg3dModelImportSourceReceipt;
  /** Used by archive/import callers that already have trusted manifest metadata. */
  readonly expectedSha256?: string;
}

export interface Bg3dModelAtomicImportDispositionV12 {
  readonly kind: "toonstudio-bg3d-model-atomic-import";
  readonly version: 1;
  readonly manifestRevision: number;
  readonly records: readonly Bg3dVerifiedStoredRecord[];
  /** Exact manifest identities added by this import; deduplicated rows are never included. */
  readonly created: readonly {
    readonly id: string;
    readonly contentHash: `sha256:${string}`;
  }[];
  /** Durable delete evidence removed by the import and restored if project apply fails. */
  readonly removedDeletions: readonly Bg3dModelDeletionReceipt[];
}

export interface Bg3dModelVerificationOptions {
  readonly profile?: StudioBg3dGlbProfile;
  readonly budgets?: StudioBg3dGlbBudgetProfiles;
  readonly cumulativeUsedBytes?: number;
  readonly maximumCumulativeBytes?: number;
  readonly supportedRequiredExtensions?: readonly string[];
  readonly digest?: StudioBg3dGlbDigest;
  /** Selected before validation starts. Omission selects the product Worker. */
  readonly executionBackend?: StudioBg3dGlbValidationExecutionBackend;
  /** Cancels worker validation before any IndexedDB write transaction starts. */
  readonly signal?: AbortSignal;
  /** Deterministic clocks/IDs are useful to importers and tests; neither value enters scene docs. */
  readonly now?: number;
  readonly idFactory?: () => string;
}

export type Bg3dModelAdmissionOptions = Omit<Bg3dModelVerificationOptions, "now" | "idFactory">;

export type Bg3dModelLibraryErrorCode =
  | "unsupported-format"
  | "invalid-file"
  | "invalid-mime"
  | "file-too-large"
  | "digest-unavailable"
  | "hash-mismatch"
  | "validation-failed"
  | "admission-failed"
  | "stored-metadata-mismatch"
  | "rights-conflict"
  | "storage-id-conflict"
  | "storage-unavailable"
  | "invalid-attachment";

const ERROR_MESSAGES: Readonly<Record<Bg3dModelLibraryErrorCode, string>> = Object.freeze({
  "unsupported-format": "안전한 GLB 2.0 파일만 등록할 수 있어요. GLB로 다시 내보내 주세요.",
  "invalid-file": "3D 모델 파일을 읽을 수 없어요. 원본 GLB 파일을 다시 선택해 주세요.",
  "invalid-mime": "선택한 파일의 형식 정보가 GLB와 일치하지 않아요. 원본 파일을 다시 선택해 주세요.",
  "file-too-large": "3D 모델은 로컬 환경(Wasm64·OPFS)에서 파일 하나당 최대 1GiB까지 등록할 수 있어요. 모델 용량을 줄여 주세요.",
  "digest-unavailable": "이 환경에서는 3D 모델 무결성 검사를 사용할 수 없어요. 최신 브라우저에서 다시 시도해 주세요.",
  "hash-mismatch": "3D 모델의 무결성 정보가 실제 파일과 달라요. 신뢰할 수 있는 원본을 다시 등록해 주세요.",
  "validation-failed": "3D 모델 안전 검사를 통과하지 못했어요. 모든 리소스를 포함한 GLB 2.0으로 다시 내보내 주세요.",
  "admission-failed": "저장된 3D 모델을 안전하게 불러올 수 없어요. 신뢰할 수 있는 원본을 다시 등록해 주세요.",
  "stored-metadata-mismatch": "저장된 3D 모델의 파일과 무결성 정보가 일치하지 않아요. 원본 GLB를 다시 등록해 주세요.",
  "rights-conflict": "같은 3D 모델에 서로 다른 이용 권리가 선언됐어요. 라이선스 정보를 확인해 주세요.",
  "storage-id-conflict": "3D 모델 저장 식별자가 기존 자산과 충돌했어요. 다시 등록해 주세요.",
  "storage-unavailable": "이 브라우저에서는 검증된 3D 모델 라이브러리를 사용할 수 없어요.",
  "invalid-attachment": "3D 모델을 장면에 연결할 수 없어요. 모델을 다시 등록해 주세요.",
});

export class Bg3dModelLibraryError extends Error {
  readonly code: Bg3dModelLibraryErrorCode;
  readonly validationCode?: StudioBg3dGlbFailureCode;

  constructor(code: Bg3dModelLibraryErrorCode, validationCode?: StudioBg3dGlbFailureCode) {
    super(ERROR_MESSAGES[code]);
    this.name = "Bg3dModelLibraryError";
    this.code = code;
    this.validationCode = validationCode;
  }
}

export function createLibraryError(
  code: Bg3dModelLibraryErrorCode,
  validationCode?: StudioBg3dGlbFailureCode,
): Bg3dModelLibraryError {
  return new Bg3dModelLibraryError(code, validationCode);
}

/** Legacy detection stays broad so V1 records can be classified without deleting them. */
export function detectBg3dModelFormat(fileName: string): Bg3dModelFormat | null {
  const match = /\.(glb|gltf|obj)$/iu.exec(fileName.trim());
  return match ? (match[1].toLowerCase() as Bg3dModelFormat) : null;
}

export function canonicalizeBg3dModelHash(value: string): `sha256:${string}` | null {
  const match = HASH_PATTERN.exec(value.trim());
  return match ? `sha256:${match[1].toLowerCase()}` : null;
}

function safeText(
  value: unknown,
  maximumLength: number,
  rejectExternalReference = false,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = Array.from(value, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127 ? " " : character;
  })
    .join("")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ");
  const result = Array.from(normalized).slice(0, maximumLength).join("").trim();
  if (
    !result ||
    (rejectExternalReference &&
      (EXTERNAL_REFERENCE_PATTERN.test(result) || SENSITIVE_REFERENCE_PATTERN.test(result)))
  ) {
    return undefined;
  }
  return result;
}

export function normalizeBg3dModelRights(
  value?: Partial<StudioBg3dAttachmentRights> | null,
): StudioBg3dAttachmentRights {
  const status = value?.status && RIGHTS_STATUSES.has(value.status) ? value.status : "unknown";
  const attribution = safeText(value?.attribution, MAX_RIGHTS_TEXT_LENGTH, true);
  const licenseName = safeText(value?.licenseName, MAX_RIGHTS_TEXT_LENGTH, true);
  const attributionRequired = value?.attributionRequired === true;
  if ((attributionRequired && !attribution) || (status === "licensed" && !licenseName)) {
    return DEFAULT_BG3D_MODEL_RIGHTS;
  }
  return Object.freeze({
    status,
    commercialUse: status === "unknown" ? false : value?.commercialUse === true,
    attributionRequired,
    ...(attribution ? { attribution } : {}),
    ...(licenseName ? { licenseName } : {}),
  });
}

export function normalizeModelName(fileName: string): string {
  const withoutExtension = fileName
    .trim()
    .replace(/\.(glb|gltf|obj)$/iu, "")
    .replace(/[\\/]/gu, " ")
    .trim();
  return safeText(withoutExtension, MAX_NAME_LENGTH, true) ?? "3D 모델";
}

export function attachmentFileName(modelName: string): string {
  const safeBaseName =
    safeText(normalizeModelName(modelName), MAX_ATTACHMENT_BASE_NAME_LENGTH, true) ?? "3D 모델";
  return `${safeBaseName}.glb`;
}

export function createOpaqueId(prefix: "bg3d-storage" | "bg3d-attachment"): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return `${prefix}-${crypto.randomUUID()}`;
  // Non-security identifier fallback for older local runtimes.
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`; // NOSONAR S2245
}

export function createStorageId(): string {
  return createOpaqueId("bg3d-storage");
}

export function isSafeTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isSafeThumbnailCaptureRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isSafeBg3dModelStorageId(value: unknown): value is string {
  return isSafeStudioBg3dModelSourceRestrictionRecordId(value);
}

/**
 * Creates a wall-clock-prefixed fence while remaining monotonic within this realm. Equal fences
 * from two tabs are allowed: IndexedDB serializes their read/write transactions, so the later
 * transaction remains authoritative instead of being discarded arbitrarily.
 */
export function createBg3dModelThumbnailCaptureRevision(now = Date.now()): number {
  if (!isSafeTimestamp(now) || now > Math.floor(Number.MAX_SAFE_INTEGER / 1_024)) {
    throw createLibraryError("invalid-file");
  }
  const clockRevision = now * 1_024;
  lastThumbnailCaptureRevision = Math.max(lastThumbnailCaptureRevision + 1, clockRevision);
  return lastThumbnailCaptureRevision;
}

export function readSafeThumbnailRecord(
  value: unknown,
  expectedId?: string,
): (Bg3dModelThumbnailRecord & { readonly thumbnail: string }) | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Partial<Bg3dModelThumbnailRecord>;
  if (
    !isSafeBg3dModelStorageId(record.id)
    || (expectedId !== undefined && record.id !== expectedId)
    || !isSafeTimestamp(record.updatedAt)
    || (record.captureRevision !== undefined && !isSafeThumbnailCaptureRevision(record.captureRevision))
  ) return null;
  const thumbnail = normalizeStudioBg3dModelThumbnailDataUrl(record.thumbnail);
  return thumbnail ? { ...record, id: record.id, thumbnail, updatedAt: record.updatedAt } : null;
}

export function hasSafeMetrics(value: unknown): value is StudioBg3dGlbMetrics {
  if (!value || typeof value !== "object") return false;
  const metrics = value as Partial<Record<keyof StudioBg3dGlbMetrics, unknown>>;
  return GLB_METRIC_KEYS.every(
    (key) => typeof metrics[key] === "number" && Number.isSafeInteger(metrics[key]) && metrics[key] >= 0,
  );
}

export function metricsMatch(left: StudioBg3dGlbMetrics, right: StudioBg3dGlbMetrics): boolean {
  return GLB_METRIC_KEYS.every((key) => left[key] === right[key]);
}

export function hasSafeRights(value: unknown): value is StudioBg3dAttachmentRights {
  if (!value || typeof value !== "object") return false;
  const rights = value as Partial<StudioBg3dAttachmentRights>;
  const attribution = safeText(rights.attribution, MAX_RIGHTS_TEXT_LENGTH, true);
  const licenseName = safeText(rights.licenseName, MAX_RIGHTS_TEXT_LENGTH, true);
  return Boolean(
    rights.status &&
      RIGHTS_STATUSES.has(rights.status) &&
      typeof rights.commercialUse === "boolean" &&
      typeof rights.attributionRequired === "boolean" &&
      (rights.status !== "unknown" || rights.commercialUse === false) &&
      (!rights.attributionRequired || attribution) &&
      (rights.attribution === undefined || rights.attribution === attribution) &&
      (rights.status !== "licensed" || licenseName) &&
      (rights.licenseName === undefined || rights.licenseName === licenseName),
  );
}

export function isVerifiedBg3dModelRecord(value: unknown): value is Bg3dVerifiedStoredRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<Bg3dVerifiedStoredRecord>;
  return Boolean(
    record.storageVersion === BG3D_MODEL_STORAGE_VERSION &&
      isSafeBg3dModelStorageId(record.id) &&
      typeof record.name === "string" &&
      record.format === "glb" &&
      record.blob instanceof Blob &&
      record.thumbnail === null &&
      isSafeTimestamp(record.createdAt) &&
      isSafeTimestamp(record.updatedAt) &&
      canonicalizeBg3dModelHash(record.contentHash ?? "") === record.contentHash &&
      typeof record.byteSize === "number" &&
      Number.isSafeInteger(record.byteSize) &&
      record.byteSize >= BG3D_MODEL_MIN_GLB_BYTES &&
      record.byteSize <= STUDIO_BG3D_GLB_MAX_BYTES &&
      record.blob.size === record.byteSize &&
      record.mime === STUDIO_BG3D_GLB_MIME &&
      record.blob.type === STUDIO_BG3D_GLB_MIME_TYPE &&
      record.validationVersion === BG3D_MODEL_VALIDATION_VERSION &&
      isSafeTimestamp(record.validatedAt) &&
      (record.validatorProfile === "mobile" || record.validatorProfile === "desktop") &&
      hasSafeMetrics(record.validatorMetrics) &&
      record.validatorMetrics.byteSize === record.byteSize &&
      hasSafeRights(record.rights) &&
      (!Object.hasOwn(record, "sourceRestriction") ||
        parseStudioBg3dModelSourceRestriction(record.sourceRestriction) !== null),
  );
}

export function isBg3dModelDeletionReceipt(value: unknown): value is Bg3dModelDeletionReceipt {
  if (!value || typeof value !== "object") return false;
  const receipt = value as Partial<Bg3dModelDeletionReceipt>;
  return Boolean(
    canonicalizeBg3dModelHash(receipt.id ?? "") === receipt.id &&
      receipt.contentHash === receipt.id &&
      isSafeBg3dModelStorageId(receipt.storageModelId ?? "") &&
      isSafeTimestamp(receipt.deletedAt),
  );
}

export function isBaseStoredRecord(value: unknown): value is Bg3dModelStoredRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<Bg3dLegacyStoredRecord>;
  return Boolean(
    typeof record.id === "string" &&
      record.id.length > 0 &&
      typeof record.name === "string" &&
      (record.format === "glb" || record.format === "gltf" || record.format === "obj") &&
      record.blob instanceof Blob &&
      isSafeTimestamp(record.createdAt) &&
      isSafeTimestamp(record.updatedAt),
  );
}

export function resolveNow(now: number | undefined): number {
  const value = now ?? Date.now();
  if (!isSafeTimestamp(value)) throw createLibraryError("invalid-file");
  return value;
}

export function throwIfBg3dOperationAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new StudioBg3dValidationWorkerError("aborted");
}

export function makeVerifiedBlob(bytes: Uint8Array): Blob {
  const copy = Uint8Array.from(bytes);
  return new Blob([copy.buffer], { type: STUDIO_BG3D_GLB_MIME_TYPE });
}

export function freezeMetrics(metrics: StudioBg3dGlbMetrics): StudioBg3dGlbMetrics {
  return Object.freeze({ ...metrics });
}

/**
 * Synchronous V1 compatibility constructor. It creates an explicitly unverified GLB record only;
 * saveUploadedBg3dModel is the sole supported upload persistence path.
 */
export function createUploadedBg3dModelRecord(
  file: File,
  id = createStorageId(),
  now = Date.now(),
): Bg3dLegacyStoredRecord {
  if (detectBg3dModelFormat(file.name) !== "glb") throw createLibraryError("unsupported-format");
  if (file.size > STUDIO_BG3D_GLB_MAX_BYTES) throw createLibraryError("file-too-large");
  if (!isSafeBg3dModelStorageId(id) || !isSafeTimestamp(now)) throw createLibraryError("invalid-file");
  return {
    id,
    name: normalizeModelName(file.name),
    format: "glb",
    blob: file,
    thumbnail: null,
    createdAt: now,
    updatedAt: now,
    storageVersion: 1,
  };
}
