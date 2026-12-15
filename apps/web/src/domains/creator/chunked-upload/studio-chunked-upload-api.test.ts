import { describe, expect, it } from "vitest";

import {
  chunkRanges,
  formatUploadBytes,
  formatUploadEta,
  shouldUseChunkedUpload,
  STUDIO_CHUNKED_UPLOAD_CHUNK_SIZE_BYTES,
  STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES,
  STUDIO_CHUNKED_UPLOAD_THRESHOLD_BYTES,
} from "./studio-chunked-upload-api";

describe("shouldUseChunkedUpload", () => {
  it("100MB를 넘는 파일만 청크 업로드를 쓴다", () => {
    expect(shouldUseChunkedUpload(STUDIO_CHUNKED_UPLOAD_THRESHOLD_BYTES)).toBe(false);
    expect(shouldUseChunkedUpload(STUDIO_CHUNKED_UPLOAD_THRESHOLD_BYTES + 1)).toBe(true);
    expect(shouldUseChunkedUpload(16 * 1024 * 1024)).toBe(false);
  });
});

describe("chunkRanges", () => {
  it("8MiB 단위로 구간을 나눈다", () => {
    const ranges = chunkRanges(20 * 1024 * 1024);
    expect(ranges).toHaveLength(3);
    expect(ranges[0]).toEqual({ index: 0, start: 0, end: STUDIO_CHUNKED_UPLOAD_CHUNK_SIZE_BYTES });
    expect(ranges[2]).toEqual({
      index: 2,
      start: 2 * STUDIO_CHUNKED_UPLOAD_CHUNK_SIZE_BYTES,
      end: 20 * 1024 * 1024,
    });
  });

  it("512MiB 상한은 64개 청크다", () => {
    expect(chunkRanges(STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES)).toHaveLength(64);
  });

  it("빈 파일은 구간이 없다", () => {
    expect(chunkRanges(0)).toEqual([]);
  });
});

describe("formatUploadBytes", () => {
  it("바이트를 읽기 쉽게 표기한다", () => {
    expect(formatUploadBytes(512)).toBe("512B");
    expect(formatUploadBytes(96 * 1024 * 1024)).toBe("96MB");
    expect(formatUploadBytes(150 * 1024 * 1024)).toBe("150MB");
    expect(formatUploadBytes(1.5 * 1024 * 1024 * 1024)).toBe("1.5GB");
  });
});

describe("formatUploadEta", () => {
  it("남은 시간을 읽기 쉽게 표기한다", () => {
    expect(formatUploadEta(null)).toBeNull();
    expect(formatUploadEta(2_000)).toBe("거의 다 됐어요");
    expect(formatUploadEta(45_000)).toBe("약 45초 남았어요");
    expect(formatUploadEta(150_000)).toBe("약 2분 30초 남았어요");
  });
});
