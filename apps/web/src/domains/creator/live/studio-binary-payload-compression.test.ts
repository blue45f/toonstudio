// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  compressBinaryPayloadIfSmaller,
  decompressBinaryPayloadBounded,
  DEFAULT_MIN_COMPRESS_BYTES,
  isNativeDeflateRawSupported,
} from "./studio-binary-payload-compression";

function makeCompressibleStrokeLikePayload(sizeBytes: number): Uint8Array {
  const buf = new Uint8Array(sizeBytes);
  for (let i = 0; i < sizeBytes; i += 1) {
    // 스트로크 차분 시퀀스와 유사한 저엔트로피 반복 패턴
    buf[i] = (i % 16) < 12 ? (i & 0x07) : ((i >> 4) & 0x1f);
  }
  return buf;
}

function makeIncompressiblePayload(sizeBytes: number): Uint8Array {
  const buf = new Uint8Array(sizeBytes);
  let state = 0x6d2b79f5;
  for (let i = 0; i < sizeBytes; i += 1) {
    state = Math.imul(state ^ (state >>> 15), 1 | state);
    state ^= state + Math.imul(state ^ (state >>> 7), 61 | state);
    buf[i] = ((state ^ (state >>> 14)) >>> 0) & 0xff;
  }
  return buf;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("studio-binary-payload-compression", () => {
  it("네이티브 CompressionStream/DecompressionStream 지원 여부를 정확히 판정한다", () => {
    expect(isNativeDeflateRawSupported()).toBe(true);

    vi.stubGlobal("CompressionStream", undefined);
    expect(isNativeDeflateRawSupported()).toBe(false);
  });

  it("minBytes 미만의 소형 페이로드는 오버헤드 없이 raw 그대로 유지한다", async () => {
    const small = makeCompressibleStrokeLikePayload(DEFAULT_MIN_COMPRESS_BYTES - 1);
    const result = await compressBinaryPayloadIfSmaller(small);
    expect(result.encoding).toBe("raw");
    expect(result.originalBytes).toBe(small.byteLength);
    expect(result.bytes).toBe(small);

    const restored = await decompressBinaryPayloadBounded(result);
    expect(restored).toEqual(small);
  });

  it("압축 효율이 충분한 바이너리 페이로드는 deflate-raw로 크게 줄이고 바이트 단위로 무손실 복원한다", async () => {
    const source = makeCompressibleStrokeLikePayload(16_384);
    const compressed = await compressBinaryPayloadIfSmaller(source);

    expect(compressed.encoding).toBe("deflate-raw");
    expect(compressed.originalBytes).toBe(16_384);
    expect(compressed.bytes.byteLength).toBeLessThan(source.byteLength * 0.3);

    const restored = await decompressBinaryPayloadBounded(compressed);
    expect(restored.byteLength).toBe(source.byteLength);
    expect(restored).toEqual(source);
  });

  it("offset이 0이 아닌 subarray 슬라이스도 손상 없이 압축·복원한다", async () => {
    const backing = new Uint8Array(4096);
    backing.fill(0xaa);
    const inner = makeCompressibleStrokeLikePayload(2048);
    backing.set(inner, 512);
    const slice = backing.subarray(512, 512 + 2048);

    const compressed = await compressBinaryPayloadIfSmaller(slice);
    expect(compressed.encoding).toBe("deflate-raw");
    const restored = await decompressBinaryPayloadBounded(compressed);
    expect(restored).toEqual(inner);
  });

  it("고엔트로피 비압축 데이터는 minSavingsRatio 미달 시 raw로 안전하게 폴백한다", async () => {
    const randomBytes = makeIncompressiblePayload(4096);
    const result = await compressBinaryPayloadIfSmaller(randomBytes);

    expect(result.encoding).toBe("raw");
    expect(result.originalBytes).toBe(randomBytes.byteLength);
    expect(result.bytes).toEqual(randomBytes);
  });

  it("CompressionStream 미지원 또는 생성 오류 시 예외를 던지지 않고 raw로 폴백한다", async () => {
    const source = makeCompressibleStrokeLikePayload(4096);

    vi.stubGlobal("CompressionStream", undefined);
    const fallbackUnsupported = await compressBinaryPayloadIfSmaller(source);
    expect(fallbackUnsupported.encoding).toBe("raw");
    expect(fallbackUnsupported.bytes).toBe(source);

    vi.stubGlobal(
      "CompressionStream",
      class BrokenCompressionStream {
        constructor() {
          throw new Error("format not supported");
        }
      },
    );
    const fallbackError = await compressBinaryPayloadIfSmaller(source);
    expect(fallbackError.encoding).toBe("raw");
    expect(fallbackError.bytes).toBe(source);
  });

  it("압축 해제 출력이 maxOutputBytes를 초과하면 스트림을 즉시 취소하고 RangeError로 차단한다", async () => {
    const bombSource = new Uint8Array(131_072);
    bombSource.fill(0x42);
    const compressed = await compressBinaryPayloadIfSmaller(bombSource);
    expect(compressed.encoding).toBe("deflate-raw");
    expect(compressed.bytes.byteLength).toBeLessThan(1024);

    const NativeDecompressionStream = globalThis.DecompressionStream;
    let cancelCalled = false;
    vi.stubGlobal(
      "DecompressionStream",
      class InstrumentedDecompressionStream extends NativeDecompressionStream {
        override get readable(): ReadableStream<Uint8Array<ArrayBuffer>> {
          const inner = super.readable;
          const origGetReader = inner.getReader.bind(inner);
          return Object.create(inner, {
            getReader: {
              value: () => {
                const reader = origGetReader();
                const origCancel = reader.cancel.bind(reader);
                reader.cancel = (reason?: unknown) => {
                  cancelCalled = true;
                  return origCancel(reason);
                };
                return reader;
              },
            },
          }) as ReadableStream<Uint8Array<ArrayBuffer>>;
        }
      },
    );

    await expect(
      decompressBinaryPayloadBounded(compressed, { maxOutputBytes: 4096 }),
    ).rejects.toThrow(RangeError);
    await expect(
      decompressBinaryPayloadBounded(compressed, { maxOutputBytes: 4096 }),
    ).rejects.toThrow(/compressed-payload-exceeds-limit/u);
    expect(cancelCalled).toBe(true);
  });

  it("raw 페이로드도 maxOutputBytes를 초과하면 RangeError로 거부한다", async () => {
    const rawOversize = new Uint8Array(2048);
    await expect(
      decompressBinaryPayloadBounded(
        { encoding: "raw", bytes: rawOversize, originalBytes: rawOversize.byteLength },
        { maxOutputBytes: 1024 },
      ),
    ).rejects.toThrow(/compressed-payload-exceeds-limit/u);
  });
});
