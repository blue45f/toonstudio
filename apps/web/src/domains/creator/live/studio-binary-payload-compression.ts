/**
 * 브라우저 네이티브 `CompressionStream("deflate-raw")` / `DecompressionStream("deflate-raw")` 기반
 * 오프-메인스레드 바이너리 페이로드 압축 및 상한 보호 해제 유틸리티.
 *
 * - Web Streams 네이티브 C++ zlib 경로로 메인 스레드 블로킹 없이 오프라인 큐 메모리를 압축한다.
 * - 압축 이득이 임계치(`minSavingsRatio`, 기본 5%)에 미달하거나 미지원 런타임이면 원본(`raw`)을 유지한다.
 * - 해제 시 청크 단위로 누적 바이트를 감시해 `maxOutputBytes`(기본 16 MiB)를 초과하는 즉시
 *   스트림을 취소하고 `RangeError`를 발생시켜 압축 폭탄을 차단한다.
 */

export type StudioBinaryPayloadEncoding = "raw" | "deflate-raw";

export interface CompressedBinaryPayload {
  readonly encoding: StudioBinaryPayloadEncoding;
  readonly bytes: Uint8Array;
  readonly originalBytes: number;
}

export interface CompressBinaryPayloadOptions {
  readonly minBytes?: number;
  readonly minSavingsRatio?: number;
}

export interface DecompressBinaryPayloadOptions {
  readonly maxOutputBytes?: number;
}

export const DEFAULT_MIN_COMPRESS_BYTES = 1024;
export const DEFAULT_MIN_SAVINGS_RATIO = 0.05;
export const DEFAULT_MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024;

const STREAM_WRITE_CHUNK_BYTES = 65_536;
const HAS_SHARED_ARRAY_BUFFER = typeof SharedArrayBuffer === "function";

function isSharedArrayBuffer(buffer: ArrayBufferLike): boolean {
  return HAS_SHARED_ARRAY_BUFFER && buffer instanceof SharedArrayBuffer;
}

export function isNativeDeflateRawSupported(): boolean {
  return (
    typeof CompressionStream === "function"
    && typeof DecompressionStream === "function"
  );
}

function concatChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  if (totalBytes === 0 || chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return normalizeChunkView(chunks[0]!);
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function normalizeChunkView(value: Uint8Array): Uint8Array {
  if (
    value instanceof Uint8Array
    && value.byteOffset === 0
    && value.byteLength === value.buffer.byteLength
  ) {
    return value;
  }
  const owned = new Uint8Array(value.byteLength);
  owned.set(value);
  return owned;
}

async function runTransformStreamBounded(
  transform: {
    readonly readable: ReadableStream<Uint8Array>;
    readonly writable: WritableStream<BufferSource>;
  },
  input: Uint8Array,
  maxOutputBytes: number,
): Promise<Uint8Array> {
  const reader = transform.readable.getReader();
  const writer = transform.writable.getWriter();

  let writeError: unknown = null;
  let abortedByReader = false;

  const writeFinished = (async () => {
    try {
      for (let offset = 0; offset < input.byteLength; offset += STREAM_WRITE_CHUNK_BYTES) {
        if (abortedByReader) break;
        const end = Math.min(input.byteLength, offset + STREAM_WRITE_CHUNK_BYTES);
        const slice = input.subarray(offset, end);
        if (isSharedArrayBuffer(slice.buffer)) {
          const owned = new Uint8Array(slice.byteLength);
          owned.set(slice);
          await writer.write(owned);
        } else {
          await writer.write(slice as Uint8Array<ArrayBuffer>);
        }
      }
      if (!abortedByReader) {
        await writer.close();
      }
    } catch (err) {
      if (!abortedByReader) {
        writeError = err;
      }
    } finally {
      writer.releaseLock();
    }
  })();

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      const chunk = step.value;
      if (!chunk || chunk.byteLength === 0) continue;

      totalBytes += chunk.byteLength;
      if (totalBytes > maxOutputBytes) {
        abortedByReader = true;
        await reader.cancel("compressed-payload-exceeds-limit").catch(() => undefined);
        throw new RangeError(
          `compressed-payload-exceeds-limit: ${String(totalBytes)} > ${String(maxOutputBytes)}`,
        );
      }
      chunks.push(chunk);
    }
  } catch (err) {
    abortedByReader = true;
    await reader.cancel(err).catch(() => undefined);
    await writeFinished;
    throw err;
  } finally {
    reader.releaseLock();
  }

  await writeFinished;
  if (writeError !== null) {
    throw writeError;
  }

  return concatChunks(chunks, totalBytes);
}

export async function compressBinaryPayloadIfSmaller(
  bytes: Uint8Array,
  options: CompressBinaryPayloadOptions = {},
): Promise<CompressedBinaryPayload> {
  const minBytes =
    options.minBytes !== undefined && Number.isFinite(options.minBytes)
      ? Math.max(0, Math.trunc(options.minBytes))
      : DEFAULT_MIN_COMPRESS_BYTES;
  const minSavingsRatio =
    options.minSavingsRatio !== undefined && Number.isFinite(options.minSavingsRatio)
      ? Math.min(1, Math.max(0, options.minSavingsRatio))
      : DEFAULT_MIN_SAVINGS_RATIO;

  const rawResult: CompressedBinaryPayload = {
    encoding: "raw",
    bytes,
    originalBytes: bytes.byteLength,
  };

  if (!isNativeDeflateRawSupported() || bytes.byteLength < minBytes || bytes.byteLength === 0) {
    return rawResult;
  }

  try {
    const stream = new CompressionStream("deflate-raw");
    const upperBound = Math.max(bytes.byteLength * 2, bytes.byteLength + 4096);
    const compressed = await runTransformStreamBounded(stream, bytes, upperBound);
    const maxKeptBytes = bytes.byteLength * (1 - minSavingsRatio);
    if (compressed.byteLength <= maxKeptBytes) {
      return {
        encoding: "deflate-raw",
        bytes: compressed,
        originalBytes: bytes.byteLength,
      };
    }
    return rawResult;
  } catch {
    return rawResult;
  }
}

export async function decompressBinaryPayloadBounded(
  payload: CompressedBinaryPayload,
  options: DecompressBinaryPayloadOptions = {},
): Promise<Uint8Array> {
  const maxOutputBytes =
    options.maxOutputBytes !== undefined && Number.isFinite(options.maxOutputBytes)
      ? Math.max(0, Math.trunc(options.maxOutputBytes))
      : DEFAULT_MAX_DECOMPRESSED_BYTES;

  if (payload.encoding === "raw") {
    if (payload.bytes.byteLength > maxOutputBytes) {
      throw new RangeError(
        `compressed-payload-exceeds-limit: ${String(payload.bytes.byteLength)} > ${String(maxOutputBytes)}`,
      );
    }
    return payload.bytes;
  }

  if (typeof DecompressionStream !== "function") {
    throw new Error("native-deflate-raw-decompression-unsupported");
  }

  const stream = new DecompressionStream("deflate-raw");
  return runTransformStreamBounded(stream, payload.bytes, maxOutputBytes);
}
