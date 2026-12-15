// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  completeStudioChunkedUploadSession,
  createStudioChunkedUploadSession,
  getStudioChunkedUploadSession,
  uploadStudioChunkedUploadChunk,
  type StudioChunkedUploadSession,
} from "./studio-chunked-upload-api";
import { useChunkedUpload } from "./useChunkedUpload";

vi.mock("./studio-chunked-upload-api", async (load) => {
  const actual = await load<typeof import("./studio-chunked-upload-api")>();
  return {
    ...actual,
    createStudioChunkedUploadSession: vi.fn(),
    getStudioChunkedUploadSession: vi.fn(),
    uploadStudioChunkedUploadChunk: vi.fn(),
    completeStudioChunkedUploadSession: vi.fn(),
    abortStudioChunkedUploadSession: vi.fn(),
    sha256Hex: vi.fn(async () => "a".repeat(64)),
  };
});

const mockedCreate = vi.mocked(createStudioChunkedUploadSession);
const mockedGet = vi.mocked(getStudioChunkedUploadSession);
const mockedPutChunk = vi.mocked(uploadStudioChunkedUploadChunk);
const mockedComplete = vi.mocked(completeStudioChunkedUploadSession);

function session(overrides: Partial<StudioChunkedUploadSession>): StudioChunkedUploadSession {
  return {
    sessionId: "session-1",
    fileName: "big-file.bin",
    contentType: "application/octet-stream",
    totalBytes: 9 * 1024 * 1024,
    chunkSizeBytes: 8 * 1024 * 1024,
    totalChunks: 2,
    receivedChunkIndexes: [],
    receivedBytes: 0,
    percent: 0,
    nextMissingChunkIndex: 0,
    state: "uploading",
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

describe("useChunkedUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedCreate.mockResolvedValue(session({}));
    mockedGet.mockResolvedValue(session({}));
    mockedPutChunk.mockImplementation(async (_sessionId, index) => ({
      sessionId: "session-1",
      chunkIndex: index,
      byteLength: index === 0 ? 8 * 1024 * 1024 : 1024 * 1024,
      sha256: "a".repeat(64),
      alreadyReceived: false,
      receivedChunks: index + 1,
      totalChunks: 2,
    }));
    mockedComplete.mockResolvedValue({
      sessionId: "session-1",
      fileName: "big-file.bin",
      contentType: "application/octet-stream",
      digest: "d".repeat(64),
      byteLength: 9 * 1024 * 1024,
    });
  });

  it("두 청크를 순서대로 올리고 완료한다", async () => {
    const { result } = renderHook(() => useChunkedUpload({ retryDelaysMs: [0, 0, 0] }));
    const file = new Blob([new Uint8Array(9 * 1024 * 1024)], {
      type: "application/octet-stream",
    });
    await act(async () => {
      await result.current.start(file, "big-file.bin", "application/octet-stream");
    });
    await waitFor(() => expect(result.current.state.status).toBe("complete"));
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    expect(mockedPutChunk).toHaveBeenCalledTimes(2);
    expect(mockedPutChunk).toHaveBeenNthCalledWith(
      1,
      "session-1",
      0,
      expect.any(Blob),
      "a".repeat(64),
      expect.anything(),
    );
    expect(mockedComplete).toHaveBeenCalledTimes(1);
    expect(result.current.state.percent).toBe(100);
    expect(result.current.state.digest).toBe("d".repeat(64));
  });

  it("이미 받은 청크는 건너뛰고 나머지만 이어 올린다", async () => {
    mockedGet.mockResolvedValue(
      session({ receivedChunkIndexes: [0], receivedBytes: 8 * 1024 * 1024, percent: 88, nextMissingChunkIndex: 1 }),
    );
    const { result } = renderHook(() => useChunkedUpload({ retryDelaysMs: [0, 0, 0] }));
    const file = new Blob([new Uint8Array(9 * 1024 * 1024)], {
      type: "application/octet-stream",
    });
    await act(async () => {
      await result.current.resumeSession(
        "session-1",
        file,
        "big-file.bin",
        "application/octet-stream",
      );
    });
    await waitFor(() => expect(result.current.state.status).toBe("complete"));
    expect(mockedCreate).not.toHaveBeenCalled();
    expect(mockedPutChunk).toHaveBeenCalledTimes(1);
    expect(mockedPutChunk).toHaveBeenCalledWith(
      "session-1",
      1,
      expect.any(Blob),
      "a".repeat(64),
      expect.anything(),
    );
    expect(mockedComplete).toHaveBeenCalledTimes(1);
  });

  it("청크 전송 실패는 3회까지 다시 시도한다", async () => {
    mockedPutChunk
      .mockRejectedValueOnce(new Error("network down"))
      .mockRejectedValueOnce(new Error("network down"))
      .mockImplementation(async (_sessionId, index) => ({
        sessionId: "session-1",
        chunkIndex: index,
        byteLength: index === 0 ? 8 * 1024 * 1024 : 1024 * 1024,
        sha256: "a".repeat(64),
        alreadyReceived: false,
        receivedChunks: index + 1,
        totalChunks: 2,
      }));
    const { result } = renderHook(() => useChunkedUpload({ retryDelaysMs: [0, 0, 0] }));
    const file = new Blob([new Uint8Array(9 * 1024 * 1024)], {
      type: "application/octet-stream",
    });
    await act(async () => {
      await result.current.start(file, "big-file.bin", "application/octet-stream");
    });
    await waitFor(() => expect(result.current.state.status).toBe("complete"));
    expect(mockedPutChunk).toHaveBeenCalledTimes(4);
  });

  it("512MiB를 넘는 파일은 시작하지 않는다", async () => {
    const { result } = renderHook(() => useChunkedUpload({ retryDelaysMs: [0, 0, 0] }));
    const file = new Blob([new Uint8Array(1)], { type: "application/octet-stream" });
    Object.defineProperty(file, "size", { value: 513 * 1024 * 1024 });
    await act(async () => {
      await result.current.start(file, "too-big.bin", "application/octet-stream");
    });
    expect(result.current.state.status).toBe("error");
    expect(mockedCreate).not.toHaveBeenCalled();
  });
});
