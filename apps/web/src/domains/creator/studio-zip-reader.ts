/**
 * Bounded, dependency-free ZIP32 reader used by portable Studio interchange formats.
 *
 * This is intentionally stricter than a general unzip utility. It accepts only single-disk
 * archives whose central directory completely describes contiguous local records, rejects
 * ambiguous paths and ZIP features that move trust outside those records, and authenticates
 * every extracted payload with CRC-32. Stored entries and raw-DEFLATE entries are supported.
 */

import {
  StudioZipReaderError,
  ZIP16_MAX,
  ZIP_STORE_METHOD,
  calculateCrc32,
  createByteReader,
  locateEocd,
  parseCentralDirectory,
  resolveZipReaderLimits,
  throwIfAborted,
  validateLocalRecords,
  zipError,
  type StudioZipArchive,
  type StudioZipEntry,
  type StudioZipInflateContext,
  type StudioZipInflateRawAdapter,
  type StudioZipReadEntryOptions,
  type StudioZipReaderErrorCode,
  type StudioZipReaderLimits,
  type StudioZipReaderOptions,
  type StudioZipReaderSource,
} from "./storage/studio-zip-binary-parser";

export { StudioZipReaderError };
export type {
  StudioZipArchive,
  StudioZipEntry,
  StudioZipInflateContext,
  StudioZipInflateRawAdapter,
  StudioZipReadEntryOptions,
  StudioZipReaderErrorCode,
  StudioZipReaderLimits,
  StudioZipReaderOptions,
  StudioZipReaderSource,
};

export const STUDIO_ZIP_READER_LIMITS = Object.freeze({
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

async function inflateWithDecompressionStream(
  compressed: Uint8Array,
  context: StudioZipInflateContext
): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw zipError(
      "DECOMPRESSION_UNAVAILABLE",
      "이 환경에는 raw-DEFLATE 해제기가 없어요. inflateRaw adapter를 제공해 주세요.",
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
      `raw-DEFLATE 스트림을 만들지 못했어요${detail}`,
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
        throw zipError("ZIP_BOMB", "ZIP 항목이 선언한 해제 크기를 넘었어요.", context.path);
      }
      chunks.push(chunk);
    }
  } catch (cause) {
    if (cause instanceof StudioZipReaderError) throw cause;
    const detail = cause instanceof Error ? `: ${cause.message}` : "";
    throw zipError("DECOMPRESSION_FAILED", `ZIP 항목 압축을 풀지 못했어요${detail}`, context.path);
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
  entriesByPath: ReadonlyMap<string, StudioZipEntry>,
  value: StudioZipEntry | string
): StudioZipEntry {
  const path = typeof value === "string" ? value : value.path;
  const entry = entriesByPath.get(path);
  if (!entry) throw zipError("ENTRY_NOT_FOUND", "ZIP 항목을 찾지 못했어요.", path);
  return entry;
}

/** Parse and validate a ZIP archive without eagerly inflating its entries. */
export async function readStudioZipArchive(
  source: StudioZipReaderSource,
  options: StudioZipReaderOptions = {}
): Promise<StudioZipArchive> {
  const limits = resolveZipReaderLimits(options.limits, STUDIO_ZIP_READER_LIMITS);
  throwIfAborted(options.signal);
  const reader = createByteReader(source);
  if (!Number.isSafeInteger(reader.size) || reader.size < 0) {
    throw zipError("SOURCE_INVALID", "ZIP archive 크기가 올바르지 않아요.");
  }
  if (reader.size > limits.maxArchiveBytes) {
    throw zipError("ARCHIVE_SIZE_LIMIT", "ZIP archive가 안전 한도를 넘었어요.");
  }

  const eocd = await locateEocd(reader, limits, options.signal);
  const centralEntries = await parseCentralDirectory(reader, eocd, limits, options.signal);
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
    value: StudioZipEntry | string,
    readOptions: StudioZipReadEntryOptions = {}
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
        if (cause instanceof StudioZipReaderError) throw cause;
        const detail = cause instanceof Error ? `: ${cause.message}` : "";
        throw zipError("DECOMPRESSION_FAILED", `ZIP 항목 압축을 풀지 못했어요${detail}`, entry.path);
      }
      if (!(bytes instanceof Uint8Array)) {
        throw zipError("DECOMPRESSION_FAILED", "inflateRaw adapter가 Uint8Array를 반환하지 않았어요.", entry.path);
      }
    }
    throwIfAborted(signal);
    if (bytes.byteLength !== entry.uncompressedBytes) {
      throw zipError("DECOMPRESSION_FAILED", "ZIP 항목의 실제 해제 크기가 선언과 달라요.", entry.path);
    }
    if (calculateCrc32(bytes, signal) !== entry.crc32) {
      throw zipError("CRC_MISMATCH", "ZIP 항목 CRC-32가 일치하지 않아요.", entry.path);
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
      value: StudioZipEntry | string,
      mimeType = "application/octet-stream",
      readOptions: StudioZipReadEntryOptions = {}
    ) {
      const bytes = await readEntry(value, readOptions);
      const blobBytes = new Uint8Array(bytes.byteLength);
      blobBytes.set(bytes);
      return new Blob([blobBytes.buffer], { type: mimeType });
    },
  });
}
