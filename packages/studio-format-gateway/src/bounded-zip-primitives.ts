import type { FormatZipPathPolicy } from "./bounded-zip-path";

export const ZIP_LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
export const ZIP_CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
export const ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
export const ZIP64_END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06064b50;
export const ZIP64_END_OF_CENTRAL_DIRECTORY_LOCATOR_SIGNATURE = 0x07064b50;
export const ZIP_LOCAL_HEADER_BYTES = 30;
export const ZIP_CENTRAL_HEADER_BYTES = 46;
export const ZIP_EOCD_BYTES = 22;
export const ZIP16_MAX = 0xffff;
export const ZIP32_MAX = 0xffff_ffff;
export const ZIP_UTF8_FLAG = 0x0800;
export const ZIP_ENCRYPTED_FLAG = 0x0001;
export const ZIP_DATA_DESCRIPTOR_FLAG = 0x0008;
export const ZIP_DEFLATE_OPTION_FLAGS = 0x0006;
export const ZIP_STORE_METHOD = 0;
export const ZIP_DEFLATE_METHOD = 8;
export const ZIP64_EXTRA_FIELD_ID = 0x0001;

export const FORMAT_ZIP_READER_LIMITS = Object.freeze({
  maxArchiveBytes: 520_000_000,
  maxEntries: 2_048,
  maxEntryCompressedBytes: 256_000_000,
  maxEntryUncompressedBytes: 256_000_000,
  maxTotalUncompressedBytes: 512_000_000,
  maxCentralDirectoryBytes: 16_000_000,
  maxPathBytes: 1_024,
  maxCompressionRatio: 100,
  maxCommentBytes: ZIP16_MAX,
});

export interface FormatZipReaderLimits {
  maxArchiveBytes: number;
  maxEntries: number;
  maxEntryCompressedBytes: number;
  maxEntryUncompressedBytes: number;
  maxTotalUncompressedBytes: number;
  maxCentralDirectoryBytes: number;
  maxPathBytes: number;
  maxCompressionRatio: number;
  maxCommentBytes: number;
}

export type FormatZipReaderSource = Blob | Uint8Array | ArrayBuffer;

export interface FormatZipInflateContext {
  path: string;
  expectedBytes: number;
  signal?: AbortSignal;
}

export type FormatZipInflateRawAdapter = (
  compressed: Uint8Array,
  context: FormatZipInflateContext
) => Promise<Uint8Array>;

export interface FormatZipReaderOptions {
  /** Callers may lower, but never raise, the fixed browser-safety limits. */
  limits?: Partial<FormatZipReaderLimits>;
  /** Defaults to `portable`. Use `memory` only when entries are never written to a file system. */
  pathPolicy?: FormatZipPathPolicy;
  /** Raw-DEFLATE adapter for runtimes without DecompressionStream("deflate-raw"). */
  inflateRaw?: FormatZipInflateRawAdapter;
  signal?: AbortSignal;
}

export interface FormatZipReadEntryOptions {
  signal?: AbortSignal;
}

export interface FormatZipEntry {
  path: string;
  directory: boolean;
  compressionMethod: 0 | 8;
  compressedBytes: number;
  uncompressedBytes: number;
  crc32: number;
  localHeaderOffset: number;
  dataOffset: number;
}

export interface FormatZipArchive {
  /** Entries in physical local-record order, not attacker-controlled central-directory order. */
  entries: readonly FormatZipEntry[];
  comment: string;
  getEntry(path: string): FormatZipEntry | undefined;
  readEntry(
    entry: FormatZipEntry | string,
    options?: FormatZipReadEntryOptions
  ): Promise<Uint8Array>;
  readEntryBlob(
    entry: FormatZipEntry | string,
    mimeType?: string,
    options?: FormatZipReadEntryOptions
  ): Promise<Blob>;
}

export type FormatZipReaderErrorCode =
  | "ABORTED"
  | "ARCHIVE_SIZE_LIMIT"
  | "CENTRAL_DIRECTORY_INVALID"
  | "COMPRESSION_UNSUPPORTED"
  | "CRC_MISMATCH"
  | "DATA_DESCRIPTOR_UNSUPPORTED"
  | "DECOMPRESSION_FAILED"
  | "DECOMPRESSION_UNAVAILABLE"
  | "ENCRYPTED_UNSUPPORTED"
  | "ENTRY_COUNT_LIMIT"
  | "ENTRY_NOT_FOUND"
  | "ENTRY_SIZE_LIMIT"
  | "LIMIT_INVALID"
  | "LOCAL_HEADER_INVALID"
  | "MULTI_DISK_UNSUPPORTED"
  | "PATH_DUPLICATE"
  | "PATH_INVALID"
  | "SOURCE_INVALID"
  | "TOTAL_SIZE_LIMIT"
  | "ZIP64_UNSUPPORTED"
  | "ZIP_BOMB";

export class FormatZipReaderError extends Error {
  readonly code: FormatZipReaderErrorCode;
  readonly path?: string;

  constructor(code: FormatZipReaderErrorCode, message: string, path?: string) {
    super(message);
    this.name = "FormatZipReaderError";
    this.code = code;
    if (path !== undefined) this.path = path;
  }
}

export interface ByteReader {
  size: number;
  read(offset: number, length: number, signal?: AbortSignal): Promise<Uint8Array>;
}

export interface CentralEntry extends FormatZipEntry {
  flags: number;
  versionNeeded: number;
  pathBytes: Uint8Array;
}

export interface LocatedEocd {
  offset: number;
  centralOffset: number;
  centralBytes: number;
  entryCount: number;
  comment: string;
}

export const crc32Table = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb8_8320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function zipError(
  code: FormatZipReaderErrorCode,
  message: string,
  path?: string
): FormatZipReaderError {
  return new FormatZipReaderError(code, message, path);
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw zipError("ABORTED", "ZIP 읽기가 취소되었습니다.");
}

function resolveIntegerLimit(
  value: number | undefined,
  maximum: number,
  key: keyof FormatZipReaderLimits
): number {
  if (value === undefined) return maximum;
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw zipError(
      "LIMIT_INVALID",
      `${key} 한도는 0 이상 ${maximum.toLocaleString("en-US")} 이하의 정수여야 합니다.`
    );
  }
  return value;
}

function resolveRatioLimit(value: number | undefined): number {
  if (value === undefined) return FORMAT_ZIP_READER_LIMITS.maxCompressionRatio;
  if (
    !Number.isFinite(value) ||
    value < 1 ||
    value > FORMAT_ZIP_READER_LIMITS.maxCompressionRatio
  ) {
    throw zipError(
      "LIMIT_INVALID",
      `maxCompressionRatio는 1 이상 ${FORMAT_ZIP_READER_LIMITS.maxCompressionRatio} 이하여야 합니다.`
    );
  }
  return value;
}

export function resolveLimits(value?: Partial<FormatZipReaderLimits>): FormatZipReaderLimits {
  return {
    maxArchiveBytes: resolveIntegerLimit(
      value?.maxArchiveBytes,
      FORMAT_ZIP_READER_LIMITS.maxArchiveBytes,
      "maxArchiveBytes"
    ),
    maxEntries: resolveIntegerLimit(
      value?.maxEntries,
      FORMAT_ZIP_READER_LIMITS.maxEntries,
      "maxEntries"
    ),
    maxEntryCompressedBytes: resolveIntegerLimit(
      value?.maxEntryCompressedBytes,
      FORMAT_ZIP_READER_LIMITS.maxEntryCompressedBytes,
      "maxEntryCompressedBytes"
    ),
    maxEntryUncompressedBytes: resolveIntegerLimit(
      value?.maxEntryUncompressedBytes,
      FORMAT_ZIP_READER_LIMITS.maxEntryUncompressedBytes,
      "maxEntryUncompressedBytes"
    ),
    maxTotalUncompressedBytes: resolveIntegerLimit(
      value?.maxTotalUncompressedBytes,
      FORMAT_ZIP_READER_LIMITS.maxTotalUncompressedBytes,
      "maxTotalUncompressedBytes"
    ),
    maxCentralDirectoryBytes: resolveIntegerLimit(
      value?.maxCentralDirectoryBytes,
      FORMAT_ZIP_READER_LIMITS.maxCentralDirectoryBytes,
      "maxCentralDirectoryBytes"
    ),
    maxPathBytes: resolveIntegerLimit(
      value?.maxPathBytes,
      FORMAT_ZIP_READER_LIMITS.maxPathBytes,
      "maxPathBytes"
    ),
    maxCompressionRatio: resolveRatioLimit(value?.maxCompressionRatio),
    maxCommentBytes: resolveIntegerLimit(
      value?.maxCommentBytes,
      FORMAT_ZIP_READER_LIMITS.maxCommentBytes,
      "maxCommentBytes"
    ),
  };
}

export function safeRange(offset: number, length: number, size: number, label: string): number {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0) {
    throw zipError("CENTRAL_DIRECTORY_INVALID", `${label} 범위가 올바르지 않습니다.`);
  }
  const end = offset + length;
  if (!Number.isSafeInteger(end) || end > size) {
    throw zipError("CENTRAL_DIRECTORY_INVALID", `${label} 범위가 archive 밖을 가리킵니다.`);
  }
  return end;
}

export function createByteReader(source: unknown): ByteReader {
  if (source instanceof Uint8Array) {
    const bytes = source.slice();
    return {
      size: bytes.byteLength,
      async read(offset, length, signal) {
        throwIfAborted(signal);
        safeRange(offset, length, bytes.byteLength, "ZIP byte source");
        return bytes.slice(offset, offset + length);
      },
    };
  }
  if (source instanceof ArrayBuffer) return createByteReader(new Uint8Array(source.slice(0)));
  if (typeof Blob !== "undefined" && source instanceof Blob) {
    return {
      size: source.size,
      async read(offset, length, signal) {
        throwIfAborted(signal);
        safeRange(offset, length, source.size, "ZIP Blob source");
        let buffer: ArrayBuffer;
        try {
          buffer = await source.slice(offset, offset + length).arrayBuffer();
        } catch (cause) {
          const detail = cause instanceof Error ? `: ${cause.message}` : "";
          throw zipError("SOURCE_INVALID", `ZIP Blob을 읽지 못했습니다${detail}`);
        }
        throwIfAborted(signal);
        const bytes = new Uint8Array(buffer);
        if (bytes.byteLength !== length) {
          throw zipError("SOURCE_INVALID", "ZIP Blob을 읽는 동안 크기가 변경되었습니다.");
        }
        return bytes;
      },
    };
  }
  throw zipError("SOURCE_INVALID", "지원하지 않는 ZIP 데이터 형식입니다.");
}

export function uint16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

export function uint32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}
