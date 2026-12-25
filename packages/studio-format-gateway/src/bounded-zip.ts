/**
 * Bounded, dependency-free ZIP32 reader used by external creative-format adapters.
 *
 * Kept package-local so the engine-neutral FormatGateway never imports the Studio UI domain.
 *
 * This is intentionally stricter than a general unzip utility. It accepts only single-disk
 * archives whose central directory completely describes contiguous local records, rejects
 * ambiguous paths and ZIP features that move trust outside those records, and authenticates
 * every extracted payload with CRC-32. Stored entries and raw-DEFLATE entries are supported.
 */

import { equalBytes, validateZipPath, ZipPathRejection, type FormatZipPathPolicy, type ValidatedZipPath } from "./bounded-zip-path";
import {
  crc32Table,
  createByteReader,
  FORMAT_ZIP_READER_LIMITS,
  FormatZipReaderError,
  resolveLimits,
  safeRange,
  throwIfAborted,
  uint16,
  uint32,
  ZIP16_MAX,
  ZIP32_MAX,
  ZIP64_END_OF_CENTRAL_DIRECTORY_LOCATOR_SIGNATURE,
  ZIP64_END_OF_CENTRAL_DIRECTORY_SIGNATURE,
  ZIP64_EXTRA_FIELD_ID,
  ZIP_CENTRAL_DIRECTORY_SIGNATURE,
  ZIP_CENTRAL_HEADER_BYTES,
  ZIP_DATA_DESCRIPTOR_FLAG,
  ZIP_DEFLATE_METHOD,
  ZIP_DEFLATE_OPTION_FLAGS,
  ZIP_ENCRYPTED_FLAG,
  ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE,
  ZIP_EOCD_BYTES,
  ZIP_LOCAL_FILE_HEADER_SIGNATURE,
  ZIP_LOCAL_HEADER_BYTES,
  ZIP_STORE_METHOD,
  ZIP_UTF8_FLAG,
  zipError,
  type ByteReader,
  type CentralEntry,
  type FormatZipArchive,
  type FormatZipEntry,
  type FormatZipInflateContext,
  type FormatZipInflateRawAdapter,
  type FormatZipReadEntryOptions,
  type FormatZipReaderErrorCode,
  type FormatZipReaderLimits,
  type FormatZipReaderOptions,
  type FormatZipReaderSource,
  type LocatedEocd,
} from "./bounded-zip-primitives";

export type { FormatZipPathPolicy } from "./bounded-zip-path";
export { FORMAT_ZIP_READER_LIMITS, FormatZipReaderError };
export type {
  FormatZipArchive,
  FormatZipEntry,
  FormatZipInflateContext,
  FormatZipInflateRawAdapter,
  FormatZipReadEntryOptions,
  FormatZipReaderErrorCode,
  FormatZipReaderLimits,
  FormatZipReaderOptions,
  FormatZipReaderSource,
};

const textDecoder = new TextDecoder("utf-8", { fatal: true });

function decodeAndValidatePath(bytes: Uint8Array, maxPathBytes: number, policy: FormatZipPathPolicy): ValidatedZipPath {
  try {
    return validateZipPath(bytes, maxPathBytes, policy);
  } catch (error) {
    if (error instanceof ZipPathRejection) throw zipError("PATH_INVALID", error.message, error.path);
    throw error;
  }
}

function validateExtraFields(bytes: Uint8Array, path?: string): void {
  let offset = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (offset < bytes.byteLength) {
    if (offset + 4 > bytes.byteLength) {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP extra field가 잘렸습니다.", path);
    }
    const id = uint16(view, offset);
    const length = uint16(view, offset + 2);
    offset += 4;
    if (offset + length > bytes.byteLength) {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP extra field 길이가 올바르지 않습니다.", path);
    }
    if (id === ZIP64_EXTRA_FIELD_ID) {
      throw zipError("ZIP64_UNSUPPORTED", "ZIP64 extra field는 지원하지 않습니다.", path);
    }
    offset += length;
  }
}

function validateFlags(flags: number, method: number, path?: string): void {
  if ((flags & ZIP_ENCRYPTED_FLAG) !== 0) {
    throw zipError("ENCRYPTED_UNSUPPORTED", "암호화된 ZIP 항목은 지원하지 않습니다.", path);
  }
  if ((flags & ZIP_DATA_DESCRIPTOR_FLAG) !== 0) {
    throw zipError(
      "DATA_DESCRIPTOR_UNSUPPORTED",
      "data descriptor를 사용하는 ZIP 항목은 지원하지 않습니다.",
      path
    );
  }
  // ZIP permits the UTF-8 flag to be absent. decodeAndValidatePath still
  // rejects every non-UTF-8 byte sequence, so flagless canonical ASCII paths
  // (common in KoStore-generated Krita bundles) are safe while CP437 ambiguity
  // remains fail-closed.
  const allowed = ZIP_UTF8_FLAG | (method === ZIP_DEFLATE_METHOD ? ZIP_DEFLATE_OPTION_FLAGS : 0);
  if ((flags & ~allowed) !== 0) {
    throw zipError("CENTRAL_DIRECTORY_INVALID", "지원하지 않는 ZIP 플래그가 있습니다.", path);
  }
}

async function locateEocd(
  reader: ByteReader,
  limits: FormatZipReaderLimits,
  signal?: AbortSignal
): Promise<LocatedEocd> {
  if (reader.size < ZIP_EOCD_BYTES) {
    throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP EOCD record가 없습니다.");
  }
  const tailBytes = Math.min(reader.size, ZIP_EOCD_BYTES + limits.maxCommentBytes);
  const tailOffset = reader.size - tailBytes;
  const tail = await reader.read(tailOffset, tailBytes, signal);
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);

  let relativeOffset = -1;
  for (let index = tail.byteLength - ZIP_EOCD_BYTES; index >= 0; index -= 1) {
    if (uint32(view, index) !== ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE) continue;
    const commentBytes = uint16(view, index + 20);
    if (index + ZIP_EOCD_BYTES + commentBytes === tail.byteLength) {
      relativeOffset = index;
      break;
    }
  }
  if (relativeOffset < 0) {
    throw zipError("CENTRAL_DIRECTORY_INVALID", "유효한 ZIP EOCD record를 찾지 못했습니다.");
  }

  const offset = tailOffset + relativeOffset;
  const disk = uint16(view, relativeOffset + 4);
  const centralDisk = uint16(view, relativeOffset + 6);
  const diskEntries = uint16(view, relativeOffset + 8);
  const entryCount = uint16(view, relativeOffset + 10);
  const centralBytes = uint32(view, relativeOffset + 12);
  const centralOffset = uint32(view, relativeOffset + 16);
  const commentBytes = uint16(view, relativeOffset + 20);

  if (disk !== 0 || centralDisk !== 0 || diskEntries !== entryCount) {
    throw zipError("MULTI_DISK_UNSUPPORTED", "분할 ZIP archive는 지원하지 않습니다.");
  }
  if (
    entryCount === ZIP16_MAX ||
    centralBytes === ZIP32_MAX ||
    centralOffset === ZIP32_MAX ||
    (relativeOffset >= 20 &&
      uint32(view, relativeOffset - 20) === ZIP64_END_OF_CENTRAL_DIRECTORY_LOCATOR_SIGNATURE)
  ) {
    throw zipError("ZIP64_UNSUPPORTED", "ZIP64 archive는 지원하지 않습니다.");
  }
  if (entryCount > limits.maxEntries) {
    throw zipError("ENTRY_COUNT_LIMIT", "ZIP 항목 수가 안전 한도를 넘었습니다.");
  }
  if (centralBytes > limits.maxCentralDirectoryBytes) {
    throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP 중앙 디렉터리가 안전 한도를 넘었습니다.");
  }
  if (centralOffset + centralBytes !== offset) {
    throw zipError(
      "CENTRAL_DIRECTORY_INVALID",
      "ZIP 중앙 디렉터리가 EOCD와 맞닿아 있지 않습니다. 숨은 데이터가 있을 수 있습니다."
    );
  }
  safeRange(centralOffset, centralBytes, offset, "ZIP central directory");

  const zip64ProbeStart = Math.max(0, relativeOffset - 56);
  for (let index = zip64ProbeStart; index + 4 <= relativeOffset; index += 1) {
    if (uint32(view, index) === ZIP64_END_OF_CENTRAL_DIRECTORY_SIGNATURE) {
      throw zipError("ZIP64_UNSUPPORTED", "ZIP64 archive는 지원하지 않습니다.");
    }
  }

  let comment = "";
  if (commentBytes > 0) {
    try {
      comment = textDecoder.decode(
        tail.subarray(relativeOffset + ZIP_EOCD_BYTES, relativeOffset + ZIP_EOCD_BYTES + commentBytes)
      );
    } catch {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP comment가 올바른 UTF-8이 아닙니다.");
    }
  }
  return { offset, centralOffset, centralBytes, entryCount, comment };
}

function assertEntryBudgets(
  entry: Pick<CentralEntry, "compressedBytes" | "uncompressedBytes" | "compressionMethod" | "directory" | "path">,
  limits: FormatZipReaderLimits
): void {
  if (
    entry.compressedBytes > limits.maxEntryCompressedBytes ||
    entry.uncompressedBytes > limits.maxEntryUncompressedBytes
  ) {
    throw zipError("ENTRY_SIZE_LIMIT", "ZIP 항목 크기가 안전 한도를 넘었습니다.", entry.path);
  }
  if (entry.directory) {
    if (entry.compressedBytes !== 0 || entry.uncompressedBytes !== 0) {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP 디렉터리 항목은 비어 있어야 합니다.", entry.path);
    }
    return;
  }
  if (entry.compressionMethod === ZIP_STORE_METHOD) {
    if (entry.compressedBytes !== entry.uncompressedBytes) {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "stored ZIP 항목의 크기가 일치하지 않습니다.", entry.path);
    }
    return;
  }
  if (entry.uncompressedBytes === 0) return;
  if (
    entry.compressedBytes === 0 ||
    entry.uncompressedBytes / entry.compressedBytes > limits.maxCompressionRatio
  ) {
    throw zipError("ZIP_BOMB", "ZIP 항목의 압축률이 안전 한도를 넘었습니다.", entry.path);
  }
}

async function parseCentralDirectory(
  reader: ByteReader,
  eocd: LocatedEocd,
  limits: FormatZipReaderLimits,
  policy: FormatZipPathPolicy,
  signal?: AbortSignal
): Promise<CentralEntry[]> {
  const bytes = await reader.read(eocd.centralOffset, eocd.centralBytes, signal);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: CentralEntry[] = [];
  const pathKinds = new Map<string, boolean>();
  let offset = 0;
  let totalUncompressedBytes = 0;

  for (let index = 0; index < eocd.entryCount; index += 1) {
    throwIfAborted(signal);
    if (offset + ZIP_CENTRAL_HEADER_BYTES > bytes.byteLength) {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP 중앙 디렉터리 header가 잘렸습니다.");
    }
    if (uint32(view, offset) !== ZIP_CENTRAL_DIRECTORY_SIGNATURE) {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP 중앙 디렉터리 signature가 올바르지 않습니다.");
    }

    const versionNeeded = uint16(view, offset + 6);
    const flags = uint16(view, offset + 8);
    const method = uint16(view, offset + 10);
    const crc32 = uint32(view, offset + 16);
    const compressedBytes = uint32(view, offset + 20);
    const uncompressedBytes = uint32(view, offset + 24);
    const pathBytesLength = uint16(view, offset + 28);
    const extraBytesLength = uint16(view, offset + 30);
    const commentBytesLength = uint16(view, offset + 32);
    const diskStart = uint16(view, offset + 34);
    const localHeaderOffset = uint32(view, offset + 42);

    if (
      versionNeeded >= 45 ||
      compressedBytes === ZIP32_MAX ||
      uncompressedBytes === ZIP32_MAX ||
      localHeaderOffset === ZIP32_MAX
    ) {
      throw zipError("ZIP64_UNSUPPORTED", "ZIP64 항목은 지원하지 않습니다.");
    }
    if (versionNeeded > 20) {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "지원하지 않는 ZIP 버전입니다.");
    }
    if (diskStart !== 0) {
      throw zipError("MULTI_DISK_UNSUPPORTED", "분할 ZIP 항목은 지원하지 않습니다.");
    }
    if (method !== ZIP_STORE_METHOD && method !== ZIP_DEFLATE_METHOD) {
      throw zipError("COMPRESSION_UNSUPPORTED", `ZIP compression method ${method}는 지원하지 않습니다.`);
    }
    validateFlags(flags, method);

    const recordEnd = offset + ZIP_CENTRAL_HEADER_BYTES + pathBytesLength + extraBytesLength + commentBytesLength;
    if (recordEnd > bytes.byteLength) {
      throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP 중앙 디렉터리 record가 잘렸습니다.");
    }
    const pathBytes = bytes.slice(
      offset + ZIP_CENTRAL_HEADER_BYTES,
      offset + ZIP_CENTRAL_HEADER_BYTES + pathBytesLength
    );
    const path = decodeAndValidatePath(pathBytes, limits.maxPathBytes, policy);
    validateFlags(flags, method, path.path);
    const pathKey = path.directory
      ? path.comparisonKey.slice(0, -1)
      : path.comparisonKey;
    if (pathKinds.has(pathKey)) {
      throw zipError("PATH_DUPLICATE", "대소문자·정규화 충돌 ZIP 경로가 있습니다.", path.path);
    }
    const segments = pathKey.split("/");
    for (let segmentIndex = 1; segmentIndex < segments.length; segmentIndex += 1) {
      const parentKey = segments.slice(0, segmentIndex).join("/");
      if (pathKinds.get(parentKey) === false) {
        throw zipError("PATH_DUPLICATE", "ZIP 파일 경로가 다른 파일의 하위 경로와 충돌합니다.", path.path);
      }
    }
    if (!path.directory) {
      for (const existingKey of pathKinds.keys()) {
        if (existingKey.startsWith(`${pathKey}/`)) {
          throw zipError("PATH_DUPLICATE", "ZIP 파일 경로가 기존 하위 경로와 충돌합니다.", path.path);
        }
      }
    }
    pathKinds.set(pathKey, path.directory);
    validateExtraFields(
      bytes.subarray(
        offset + ZIP_CENTRAL_HEADER_BYTES + pathBytesLength,
        offset + ZIP_CENTRAL_HEADER_BYTES + pathBytesLength + extraBytesLength
      ),
      path.path
    );

    const entry: CentralEntry = {
      path: path.path,
      directory: path.directory,
      compressionMethod: method,
      compressedBytes,
      uncompressedBytes,
      crc32,
      localHeaderOffset,
      dataOffset: 0,
      flags,
      versionNeeded,
      pathBytes,
    };
    assertEntryBudgets(entry, limits);
    totalUncompressedBytes += uncompressedBytes;
    if (!Number.isSafeInteger(totalUncompressedBytes) || totalUncompressedBytes > limits.maxTotalUncompressedBytes) {
      throw zipError("TOTAL_SIZE_LIMIT", "ZIP 전체 해제 크기가 안전 한도를 넘었습니다.");
    }
    entries.push(entry);
    offset = recordEnd;
  }
  if (offset !== bytes.byteLength) {
    throw zipError("CENTRAL_DIRECTORY_INVALID", "ZIP 중앙 디렉터리에 설명되지 않은 데이터가 있습니다.");
  }
  return entries;
}

async function validateLocalRecords(
  reader: ByteReader,
  entries: CentralEntry[],
  centralOffset: number,
  signal?: AbortSignal
): Promise<CentralEntry[]> {
  const localEntries = [...entries].sort((left, right) => left.localHeaderOffset - right.localHeaderOffset);
  let expectedOffset = 0;
  for (const entry of localEntries) {
    throwIfAborted(signal);
    if (entry.localHeaderOffset !== expectedOffset) {
      throw zipError(
        "LOCAL_HEADER_INVALID",
        "ZIP local record 사이에 겹침, 빈 구간 또는 숨은 데이터가 있습니다.",
        entry.path
      );
    }
    if (entry.localHeaderOffset + ZIP_LOCAL_HEADER_BYTES > centralOffset) {
      throw zipError("LOCAL_HEADER_INVALID", "ZIP local header가 중앙 디렉터리를 침범합니다.", entry.path);
    }
    const header = await reader.read(entry.localHeaderOffset, ZIP_LOCAL_HEADER_BYTES, signal);
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    if (uint32(view, 0) !== ZIP_LOCAL_FILE_HEADER_SIGNATURE) {
      throw zipError("LOCAL_HEADER_INVALID", "ZIP local header signature가 올바르지 않습니다.", entry.path);
    }
    const pathBytesLength = uint16(view, 26);
    const extraBytesLength = uint16(view, 28);
    const variableBytes = await reader.read(
      entry.localHeaderOffset + ZIP_LOCAL_HEADER_BYTES,
      pathBytesLength + extraBytesLength,
      signal
    );
    const localPathBytes = variableBytes.subarray(0, pathBytesLength);
    const localExtraBytes = variableBytes.subarray(pathBytesLength);
    validateExtraFields(localExtraBytes, entry.path);

    if (
      uint16(view, 4) !== entry.versionNeeded ||
      uint16(view, 6) !== entry.flags ||
      uint16(view, 8) !== entry.compressionMethod ||
      uint32(view, 14) !== entry.crc32 ||
      uint32(view, 18) !== entry.compressedBytes ||
      uint32(view, 22) !== entry.uncompressedBytes ||
      !equalBytes(localPathBytes, entry.pathBytes)
    ) {
      throw zipError("LOCAL_HEADER_INVALID", "ZIP local header와 중앙 디렉터리가 일치하지 않습니다.", entry.path);
    }
    const dataOffset = entry.localHeaderOffset + ZIP_LOCAL_HEADER_BYTES + pathBytesLength + extraBytesLength;
    const dataEnd = dataOffset + entry.compressedBytes;
    if (!Number.isSafeInteger(dataEnd) || dataEnd > centralOffset) {
      throw zipError("LOCAL_HEADER_INVALID", "ZIP 항목 데이터가 중앙 디렉터리를 침범합니다.", entry.path);
    }
    entry.dataOffset = dataOffset;
    expectedOffset = dataEnd;
  }
  if (expectedOffset !== centralOffset) {
    throw zipError("LOCAL_HEADER_INVALID", "ZIP local record 끝에 설명되지 않은 데이터가 있습니다.");
  }
  return localEntries;
}

function calculateCrc32(bytes: Uint8Array, signal?: AbortSignal): number {
  let crc = 0xffff_ffff;
  for (let index = 0; index < bytes.byteLength; index += 1) {
    if ((index & 0xffff) === 0) throwIfAborted(signal);
    crc = (crc >>> 8) ^ (crc32Table[(crc ^ (bytes[index] ?? 0)) & 0xff] ?? 0);
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}

async function inflateWithDecompressionStream(
  compressed: Uint8Array,
  context: FormatZipInflateContext
): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw zipError(
      "DECOMPRESSION_UNAVAILABLE",
      "이 환경에는 raw-DEFLATE 해제기가 없습니다. inflateRaw adapter를 제공해 주세요.",
      context.path
    );
  }
  let stream: ReadableStream<Uint8Array>;
  try {
    const source = new Blob([compressed.slice().buffer]).stream();
    stream = source.pipeThrough(
      new DecompressionStream("deflate-raw" as CompressionFormat)
    ) as ReadableStream<Uint8Array>;
  } catch (cause) {
    const detail = cause instanceof Error ? `: ${cause.message}` : "";
    throw zipError(
      "DECOMPRESSION_UNAVAILABLE",
      `raw-DEFLATE 스트림을 만들지 못했습니다${detail}`,
      context.path
    );
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  const streamReader = stream.getReader();
  try {
    for (;;) {
      throwIfAborted(context.signal);
      const result = await streamReader.read();
      if (result.done) break;
      const chunk = result.value;
      size += chunk.byteLength;
      if (size > context.expectedBytes) {
        await streamReader.cancel();
        throw zipError("ZIP_BOMB", "ZIP 항목이 선언한 해제 크기를 넘었습니다.", context.path);
      }
      chunks.push(chunk);
    }
  } catch (cause) {
    if (cause instanceof FormatZipReaderError) throw cause;
    const detail = cause instanceof Error ? `: ${cause.message}` : "";
    throw zipError("DECOMPRESSION_FAILED", `ZIP 항목 해제에 실패했습니다${detail}`, context.path);
  } finally {
    streamReader.releaseLock();
  }

  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function resolveArchiveEntry(
  entriesByPath: ReadonlyMap<string, FormatZipEntry>,
  value: FormatZipEntry | string
): FormatZipEntry {
  const path = typeof value === "string" ? value : value.path;
  const entry = entriesByPath.get(path);
  if (!entry) throw zipError("ENTRY_NOT_FOUND", "ZIP 항목을 찾지 못했습니다.", path);
  return entry;
}

/** Parse and validate a ZIP archive without eagerly inflating its entries. */
export async function readFormatZipArchive(
  source: FormatZipReaderSource,
  options: FormatZipReaderOptions = {}
): Promise<FormatZipArchive> {
  const limits = resolveLimits(options.limits);
  const policy = options.pathPolicy ?? "portable";
  if (policy !== "portable" && policy !== "memory") {
    throw zipError("LIMIT_INVALID", "pathPolicy는 portable 또는 memory여야 합니다.");
  }
  throwIfAborted(options.signal);
  const reader = createByteReader(source);
  if (!Number.isSafeInteger(reader.size) || reader.size < 0) {
    throw zipError("SOURCE_INVALID", "ZIP archive 크기가 올바르지 않습니다.");
  }
  if (reader.size > limits.maxArchiveBytes) {
    throw zipError("ARCHIVE_SIZE_LIMIT", "ZIP archive가 안전 한도를 넘었습니다.");
  }

  const eocd = await locateEocd(reader, limits, options.signal);
  const centralEntries = await parseCentralDirectory(reader, eocd, limits, policy, options.signal);
  const localEntries = await validateLocalRecords(
    reader,
    centralEntries,
    eocd.centralOffset,
    options.signal
  );
  const publicEntries = Object.freeze(
    localEntries.map((entry) =>
      Object.freeze({
        path: entry.path,
        directory: entry.directory,
        compressionMethod: entry.compressionMethod,
        compressedBytes: entry.compressedBytes,
        uncompressedBytes: entry.uncompressedBytes,
        crc32: entry.crc32,
        localHeaderOffset: entry.localHeaderOffset,
        dataOffset: entry.dataOffset,
      })
    )
  );
  const entriesByPath = new Map(publicEntries.map((entry) => [entry.path, entry]));

  async function readEntry(
    value: FormatZipEntry | string,
    readOptions: FormatZipReadEntryOptions = {}
  ): Promise<Uint8Array> {
    const entry = resolveArchiveEntry(entriesByPath, value);
    const signal = readOptions.signal ?? options.signal;
    throwIfAborted(signal);
    if (entry.directory) return new Uint8Array();
    const compressed = await reader.read(entry.dataOffset, entry.compressedBytes, signal);
    let bytes: Uint8Array;
    if (entry.compressionMethod === ZIP_STORE_METHOD) {
      bytes = compressed;
    } else {
      const inflate = options.inflateRaw ?? inflateWithDecompressionStream;
      try {
        bytes = await inflate(compressed, {
          path: entry.path,
          expectedBytes: entry.uncompressedBytes,
          signal,
        });
      } catch (cause) {
        if (cause instanceof FormatZipReaderError) throw cause;
        const detail = cause instanceof Error ? `: ${cause.message}` : "";
        throw zipError("DECOMPRESSION_FAILED", `ZIP 항목 해제에 실패했습니다${detail}`, entry.path);
      }
      if (!(bytes instanceof Uint8Array)) {
        throw zipError("DECOMPRESSION_FAILED", "inflateRaw adapter가 Uint8Array를 반환하지 않았습니다.", entry.path);
      }
    }
    throwIfAborted(signal);
    if (bytes.byteLength !== entry.uncompressedBytes) {
      throw zipError("DECOMPRESSION_FAILED", "ZIP 항목의 실제 해제 크기가 선언과 다릅니다.", entry.path);
    }
    if (calculateCrc32(bytes, signal) !== entry.crc32) {
      throw zipError("CRC_MISMATCH", "ZIP 항목 CRC-32가 일치하지 않습니다.", entry.path);
    }
    return bytes.slice();
  }

  return Object.freeze({
    entries: publicEntries,
    comment: eocd.comment,
    getEntry(path: string) {
      return entriesByPath.get(path);
    },
    readEntry,
    async readEntryBlob(
      value: FormatZipEntry | string,
      mimeType = "application/octet-stream",
      readOptions: FormatZipReadEntryOptions = {}
    ) {
      const bytes = await readEntry(value, readOptions);
      const blobBytes = new Uint8Array(bytes.byteLength);
      blobBytes.set(bytes);
      return new Blob([blobBytes.buffer], { type: mimeType });
    },
  });
}
