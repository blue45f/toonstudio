/**
 * Custom font manifest contracts, error taxonomy, and pure parsing/validation/cursor helpers
 * for the SQLite + OPFS custom font repository.
 */

import {
  MAX_CUSTOM_FONT_FILE_BYTES,
  MAX_CUSTOM_FONT_TOTAL_BYTES,
  normalizeStudioCustomFontFamily,
  studioCustomFontMime,
  type StudioCustomFont,
  type StudioCustomFontFormat,
} from "../studio-custom-fonts";
import { sha256HexPortable } from "../studio-sha256";

import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import type { StudioLocalDatabase } from "./local-database";

export const STUDIO_CUSTOM_FONT_LIMITS = Object.freeze({
  individualBytes: MAX_CUSTOM_FONT_FILE_BYTES,
  logicalBytes: MAX_CUSTOM_FONT_TOTAL_BYTES,
  manifestBytes: 2 * 1024 * 1024,
  idCodePoints: 160,
  familyCodePoints: 64,
  fileNameCodePoints: 512,
} as const);

export const STUDIO_CUSTOM_FONT_DEFAULT_PAGE_SIZE = 32;
export const STUDIO_CUSTOM_FONT_MAX_PAGE_SIZE = 64;
export const STUDIO_CUSTOM_FONT_MAX_PAGE_HYDRATED_BYTES = MAX_CUSTOM_FONT_FILE_BYTES;
export const STUDIO_CUSTOM_FONT_MAX_COMPATIBILITY_ENTRIES = 256;
export const STUDIO_CUSTOM_FONT_MAX_COMPATIBILITY_HYDRATED_BYTES = 256 * 1024 * 1024;

const MANIFEST_VERSION = 1 as const;
const UTF8 = new TextEncoder();
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/u;
const HASH_PATTERN = /^sha256:[a-f0-9]{64}$/u;
const FORMATS = new Set<StudioCustomFontFormat>(["ttf", "otf", "ttc", "woff", "woff2"]);
const PAGE_CURSOR_PREFIX = "studio-custom-font-page-v1:";

export type StudioCustomFontRepositoryErrorCode =
  | "invalid"
  | "corrupt"
  | "unavailable"
  | "quota-exceeded"
  | "not-found"
  | "invalid-cursor"
  | "invalid-page-size"
  | "aborted"
  | "backpressure";

// 구조화 세부 사유 (A4 D4 조건부 묶음, 설계 §4.3 A안): code는 거친 분류로 유지하고,
// detail·params는 표시 지점의 리졸버(status-i18n/studio-producer-error-i18n-custom-font)가
// 해석한다. message는 detail 문자열이며, repositoryError의 패스스루 1곳만 예외다.
export type StudioCustomFontRepositoryErrorDetail =
  | "fileNameEmpty" | "fileNameTooLong" | "idNotCanonical" | "contentHashNotCanonical"
  | "manifestEntryNotObject" | "manifestEntryFieldsInvalid" | "idNotString" | "familyNotString"
  | "fileNameNotString" | "formatUnsupported" | "familyNotCanonical" | "fileNameNotCanonical"
  | "mimeFormatMismatch" | "byteLengthOutOfRange" | "createdAtInvalid" | "duplicateId"
  | "duplicateFamily" | "libraryLogicalLimitExceeded" | "manifestTooLarge" | "manifestNotObject"
  | "manifestVersionOrFieldsInvalid" | "manifestNotCanonical" | "emptyFontFile" | "fontFileTooLarge"
  | "fontBytesUnsupportedFormat" | "libraryLogicalLimitExceededOnSave" | "providedContentHashMismatch"
  | "manifestSizeLimitExceeded" | "manifestJsonCorrupt" | "manifestCorrupt" | "casMetadataMismatch"
  | "casBlobMissingOrTruncated" | "casFormatMismatch" | "casOwnerHashMissing" | "casSaveReceiptMismatch"
  | "committedEntryMissing" | "invalidCursorFormat" | "invalidCursorStale" | "aborted"
  | "invalidPageSize" | "invalidPageHydrationBudget" | "backpressure" | "unavailable"
  | "invalidMaterializationBudget" | "integrityFailed" | "quotaExceeded" | "operationFailed";

export class StudioCustomFontRepositoryError extends Error {
  readonly code: StudioCustomFontRepositoryErrorCode;
  readonly detail: StudioCustomFontRepositoryErrorDetail;
  readonly params?: Readonly<Record<string, string>>;

  constructor(
    code: StudioCustomFontRepositoryErrorCode,
    detail: StudioCustomFontRepositoryErrorDetail,
    params?: Readonly<Record<string, string>>,
    options?: ErrorOptions & { readonly message?: string },
  ) {
    super(options?.message ?? detail, options);
    this.name = "StudioCustomFontRepositoryError";
    this.code = code;
    this.detail = detail;
    this.params = params;
  }
}

export function isStudioCustomFontMemoryFallbackError(
  error: unknown,
): error is StudioCustomFontRepositoryError {
  return error instanceof StudioCustomFontRepositoryError
    && (error.code === "unavailable" || error.code === "quota-exceeded");
}

export interface StudioCustomFontManifestEntry {
  readonly id: string;
  readonly family: string;
  readonly fileName: string;
  readonly format: StudioCustomFontFormat;
  readonly mimeType: string;
  readonly contentHash: `sha256:${string}`;
  readonly byteLength: number;
  readonly createdAt: number;
}

export interface StudioCustomFontManifestV1 {
  readonly version: typeof MANIFEST_VERSION;
  readonly totalBytes: number;
  readonly entries: readonly StudioCustomFontManifestEntry[];
}

export interface StudioCustomFontWithContentHash extends StudioCustomFont {
  readonly contentHash: `sha256:${string}`;
  readonly format: StudioCustomFontFormat;
  readonly createdAt: number;
  readonly verifiedBytes: Uint8Array;
  readonly dataUrl?: undefined;
}

export interface StudioCustomFontSaveInput {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly id?: string;
  readonly contentHash?: string;
}

export interface StudioCustomFontPageRequest {
  readonly pageSize: number;
  readonly cursor?: string | null;
  readonly maxHydratedBytes?: number;
  readonly signal?: AbortSignal;
}

export interface StudioCustomFontPage {
  readonly fonts: readonly StudioCustomFontWithContentHash[];
  readonly nextCursor: string | null;
  readonly totalEntries: number;
  readonly totalBytes: number;
  readonly hydratedBytes: number;
}

export interface StudioCustomFontMaterializationRequest {
  readonly maxEntries: number;
  readonly maxHydratedBytes: number;
  readonly pageSize?: number;
  readonly signal?: AbortSignal;
}

export interface StudioCustomFontMaterializationReceipt {
  readonly fonts: readonly StudioCustomFontWithContentHash[];
  readonly truncated: boolean;
  readonly nextCursor: string | null;
  readonly totalEntries: number;
  readonly totalBytes: number;
  readonly hydratedBytes: number;
}

export interface StudioCustomFontRepository {
  readonly authority: "sqlite-opfs";
  page(request: StudioCustomFontPageRequest): Promise<StudioCustomFontPage>;
  /** 이 이름의 글꼴 하나만 읽는다. 없으면 `null`이다. */
  find(family: string, signal?: AbortSignal): Promise<StudioCustomFontWithContentHash | null>;
  materialize(
    request: StudioCustomFontMaterializationRequest,
  ): Promise<StudioCustomFontMaterializationReceipt>;
  save(input: StudioCustomFontSaveInput): Promise<StudioCustomFontWithContentHash>;
  delete(id: string): Promise<void>;
  cleanupOrphans(): Promise<number>;
}

export type StudioCustomFontRunExclusive = <T>(task: () => Promise<T>) => Promise<T>;

export interface StudioCustomFontRepositoryOptions {
  readonly acquireDatabase?: () => Promise<StudioLocalDatabase>;
  readonly acquireAssetStore?: () => Promise<StudioOpfsAssetStore>;
  readonly runExclusive?: StudioCustomFontRunExclusive | null;
  readonly now?: () => number;
  readonly createId?: () => string;
}

export function fail(
  code: StudioCustomFontRepositoryErrorCode,
  detail: StudioCustomFontRepositoryErrorDetail,
  params?: Readonly<Record<string, string>>,
  cause?: unknown,
): never {
  throw new StudioCustomFontRepositoryError(code, detail, params, cause === undefined ? undefined : { cause });
}

export function invalid(
  detail: StudioCustomFontRepositoryErrorDetail,
  params?: Readonly<Record<string, string>>,
): never {
  fail("invalid", detail, params);
}

export function corrupt(
  detail: StudioCustomFontRepositoryErrorDetail,
  params?: Readonly<Record<string, string>>,
  cause?: unknown,
): never {
  fail("corrupt", detail, params, cause);
}

function rawMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function repositoryError(error: unknown, operation: string): StudioCustomFontRepositoryError {
  if (error instanceof StudioCustomFontRepositoryError) return error;
  const code = typeof error === "object" && error !== null && "code" in error
    ? (error as { readonly code?: unknown }).code
    : null;
  const raw = rawMessage(error);
  if (code === "INTEGRITY_FAILED" || code === "CORRUPT_ENTRY") {
    return new StudioCustomFontRepositoryError("corrupt", "integrityFailed", { operation }, { cause: error });
  }
  if (code === "QUOTA_EXCEEDED" || /quota|SQLITE_FULL|disk is full|space/i.test(raw)) {
    return new StudioCustomFontRepositoryError("quota-exceeded", "quotaExceeded", { operation }, { cause: error });
  }
  // 패스스루 잔존 (설계 §4.3): 하위 SQLite/OPFS 원문(raw)을 message에 그대로 싣는 유일한 지점.
  return new StudioCustomFontRepositoryError("unavailable", "operationFailed", { operation },
    { cause: error, message: `사용자 글꼴 SQLite/OPFS ${operation} 작업을 완료하지 못했습니다: ${raw}` });
}

function codePointLength(value: string): number {
  return [...value].length;
}

function exactKeys(record: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(record).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

export function canonicalFileName(value: string): string {
  const leaf = String(value ?? "").split(/[\\/]/u).pop() ?? "";
  let printable = "";
  for (const character of leaf.normalize("NFC")) {
    const code = character.codePointAt(0) ?? 0;
    printable += code < 0x20 || code === 0x7f ? " " : character;
  }
  const cleaned = printable
    .replace(/\s+/gu, " ")
    .trim();
  if (!cleaned) invalid("fileNameEmpty");
  if (codePointLength(cleaned) > STUDIO_CUSTOM_FONT_LIMITS.fileNameCodePoints) {
    invalid("fileNameTooLong", { maxCodePoints: String(STUDIO_CUSTOM_FONT_LIMITS.fileNameCodePoints) });
  }
  return cleaned;
}

export function canonicalId(value: string): string {
  if (!ID_PATTERN.test(value)) invalid("idNotCanonical");
  return value;
}

function canonicalHash(value: unknown): `sha256:${string}` {
  if (typeof value !== "string" || !HASH_PATTERN.test(value)) {
    invalid("contentHashNotCanonical");
  }
  return value as `sha256:${string}`;
}

export function canonicalEntry(value: unknown): StudioCustomFontManifestEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    invalid("manifestEntryNotObject");
  }
  const record = value as Record<string, unknown>;
  if (!exactKeys(record, ["id", "family", "fileName", "format", "mimeType", "contentHash", "byteLength", "createdAt"])) {
    invalid("manifestEntryFieldsInvalid");
  }
  if (typeof record.id !== "string") invalid("idNotString");
  if (typeof record.family !== "string") invalid("familyNotString");
  if (typeof record.fileName !== "string") invalid("fileNameNotString");
  if (typeof record.format !== "string" || !FORMATS.has(record.format as StudioCustomFontFormat)) {
    invalid("formatUnsupported");
  }
  const format = record.format as StudioCustomFontFormat;
  const family = normalizeStudioCustomFontFamily(record.family);
  if (!family || family !== record.family
    || codePointLength(family) > STUDIO_CUSTOM_FONT_LIMITS.familyCodePoints) {
    invalid("familyNotCanonical");
  }
  const fileName = canonicalFileName(record.fileName);
  if (fileName !== record.fileName) invalid("fileNameNotCanonical");
  if (record.mimeType !== studioCustomFontMime(format)) {
    invalid("mimeFormatMismatch");
  }
  if (!Number.isSafeInteger(record.byteLength)
    || (record.byteLength as number) < 1
    || (record.byteLength as number) > STUDIO_CUSTOM_FONT_LIMITS.individualBytes) {
    invalid("byteLengthOutOfRange");
  }
  if (!Number.isSafeInteger(record.createdAt) || (record.createdAt as number) < 0) {
    invalid("createdAtInvalid");
  }
  return {
    id: canonicalId(record.id),
    family,
    fileName,
    format,
    mimeType: studioCustomFontMime(format),
    contentHash: canonicalHash(record.contentHash),
    byteLength: record.byteLength as number,
    createdAt: record.createdAt as number,
  };
}

export function buildManifest(
  values: readonly StudioCustomFontManifestEntry[],
): StudioCustomFontManifestV1 {
  const entries = values.map(canonicalEntry).sort((left, right) =>
    left.createdAt - right.createdAt || left.id.localeCompare(right.id, "en"));
  const ids = new Set<string>();
  const families = new Set<string>();
  let totalBytes = 0;
  for (const entry of entries) {
    if (ids.has(entry.id)) invalid("duplicateId", { id: entry.id });
    if (families.has(entry.family)) invalid("duplicateFamily", { family: entry.family });
    ids.add(entry.id);
    families.add(entry.family);
    totalBytes += entry.byteLength;
    if (!Number.isSafeInteger(totalBytes) || totalBytes > STUDIO_CUSTOM_FONT_LIMITS.logicalBytes) {
      invalid("libraryLogicalLimitExceeded");
    }
  }
  return { version: MANIFEST_VERSION, totalBytes, entries };
}

export function serializeStudioCustomFontManifest(
  entries: readonly StudioCustomFontManifestEntry[],
): string {
  const serialized = JSON.stringify(buildManifest(entries));
  if (UTF8.encode(serialized).byteLength > STUDIO_CUSTOM_FONT_LIMITS.manifestBytes) {
    invalid("manifestTooLarge");
  }
  return serialized;
}

export function parseStudioCustomFontManifest(raw: string | null): StudioCustomFontManifestV1 {
  if (raw === null) return buildManifest([]);
  if (UTF8.encode(raw).byteLength > STUDIO_CUSTOM_FONT_LIMITS.manifestBytes) {
    corrupt("manifestSizeLimitExceeded");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    corrupt("manifestJsonCorrupt", undefined, error);
  }
  try {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      invalid("manifestNotObject");
    }
    const record = parsed as Record<string, unknown>;
    if (!exactKeys(record, ["version", "totalBytes", "entries"])
      || record.version !== MANIFEST_VERSION || !Array.isArray(record.entries)) {
      invalid("manifestVersionOrFieldsInvalid");
    }
    const manifest = buildManifest(record.entries as StudioCustomFontManifestEntry[]);
    if (record.totalBytes !== manifest.totalBytes || JSON.stringify(manifest) !== raw) {
      invalid("manifestNotCanonical");
    }
    return manifest;
  } catch (error) {
    if (error instanceof StudioCustomFontRepositoryError && error.code === "corrupt") throw error;
    corrupt("manifestCorrupt", undefined, error);
  }
}

export function manifestDigest(manifest: StudioCustomFontManifestV1): string {
  return sha256HexPortable(UTF8.encode(JSON.stringify(manifest)));
}

export function encodePageCursor(digest: string, offset: number): string {
  return `${PAGE_CURSOR_PREFIX}${digest}:${offset.toString(36)}`;
}

export function decodePageCursor(
  cursor: string | null | undefined,
  digest: string,
  entryCount: number,
): number {
  if (cursor === null || cursor === undefined) return 0;
  if (typeof cursor !== "string" || cursor.length > 160 || !cursor.startsWith(PAGE_CURSOR_PREFIX)) {
    fail("invalid-cursor", "invalidCursorFormat");
  }
  const body = cursor.slice(PAGE_CURSOR_PREFIX.length);
  const separator = body.indexOf(":");
  const cursorDigest = body.slice(0, separator);
  const rawOffset = body.slice(separator + 1);
  const offset = Number.parseInt(rawOffset, 36);
  if (
    separator < 1
    || cursorDigest !== digest
    || !Number.isSafeInteger(offset)
    || offset < 1
    || offset >= entryCount
    || offset.toString(36) !== rawOffset
    || encodePageCursor(digest, offset) !== cursor
  ) {
    fail("invalid-cursor", "invalidCursorStale");
  }
  return offset;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) fail("aborted", "aborted");
}

export function normalizePageRequest(request: StudioCustomFontPageRequest): {
  readonly pageSize: number;
  readonly maxHydratedBytes: number;
} {
  if (
    !Number.isSafeInteger(request.pageSize)
    || request.pageSize < 1
    || request.pageSize > STUDIO_CUSTOM_FONT_MAX_PAGE_SIZE
  ) {
    fail("invalid-page-size", "invalidPageSize", { maxPageSize: String(STUDIO_CUSTOM_FONT_MAX_PAGE_SIZE) });
  }
  const maxHydratedBytes = request.maxHydratedBytes
    ?? STUDIO_CUSTOM_FONT_MAX_PAGE_HYDRATED_BYTES;
  if (
    !Number.isSafeInteger(maxHydratedBytes)
    || maxHydratedBytes < 1
    || maxHydratedBytes > STUDIO_CUSTOM_FONT_MAX_PAGE_HYDRATED_BYTES
  ) {
    fail("invalid-page-size", "invalidPageHydrationBudget",
      { maxHydratedBytes: String(STUDIO_CUSTOM_FONT_MAX_PAGE_HYDRATED_BYTES) });
  }
  throwIfAborted(request.signal);
  return { pageSize: request.pageSize, maxHydratedBytes };
}

export function uniqueHashes(entries: readonly StudioCustomFontManifestEntry[]): string[] {
  return [...new Set(entries.map(({ contentHash }) => contentHash))].sort();
}
