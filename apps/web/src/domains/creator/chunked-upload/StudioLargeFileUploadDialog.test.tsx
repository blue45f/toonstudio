// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  abortStudioChunkedUploadSession,
  completeStudioChunkedUploadSession,
  createStudioChunkedUploadSession,
  getStudioChunkedUploadSession,
  uploadStudioChunkedUploadChunk,
  type StudioChunkedUploadSession,
} from "./studio-chunked-upload-api";
import { StudioLargeFileUploadDialog } from "./StudioLargeFileUploadDialog";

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

// 포커스 가두기·Esc 해제는 useStudioModalSheet의 책임이라 여기서는 건드리지 않는다.
vi.mock("../workspace/useStudioModalSheet", () => ({ useStudioModalSheet: vi.fn() }));

const mockedCreate = vi.mocked(createStudioChunkedUploadSession);
const mockedGet = vi.mocked(getStudioChunkedUploadSession);
const mockedPutChunk = vi.mocked(uploadStudioChunkedUploadChunk);
const mockedComplete = vi.mocked(completeStudioChunkedUploadSession);
const mockedAbort = vi.mocked(abortStudioChunkedUploadSession);

function session(overrides: Partial<StudioChunkedUploadSession>): StudioChunkedUploadSession {
  return {
    sessionId: "session-1",
    fileName: "big-video.mp4",
    contentType: "video/mp4",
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

function pickFile(file: File) {
  const input = screen.getByLabelText("파일 선택") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

describe("StudioLargeFileUploadDialog", () => {
  let releaseChunk: (() => void) | null = null;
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
      fileName: "big-video.mp4",
      contentType: "video/mp4",
      digest: "d".repeat(64),
      byteLength: 9 * 1024 * 1024,
    });
    mockedAbort.mockResolvedValue(session({ state: "aborted" }));
  });

  afterEach(() => {
    // 진행 중 닫기 테스트의 게이트가 남으면 다음 테스트의 첫 청크가 멈춘다.
    releaseChunk?.();
    releaseChunk = null;
    cleanup();
    vi.clearAllMocks();
  });

  it("파일을 고르면 청크 업로드를 시작하고 완료까지 진행률을 보여준다", async () => {
    const onClose = vi.fn();
    render(<StudioLargeFileUploadDialog onClose={onClose} />);
    const file = new File([new Uint8Array(9 * 1024 * 1024)], "big-video.mp4", {
      type: "video/mp4",
    });
    pickFile(file);

    await waitFor(() => expect(screen.getByText(/올리기 완료/)).toBeTruthy());
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    expect(mockedCreate).toHaveBeenCalledWith(
      { fileName: "big-video.mp4", contentType: "video/mp4", totalBytes: 9 * 1024 * 1024 },
      expect.anything(),
    );
    expect(mockedPutChunk).toHaveBeenCalledTimes(2);
    expect(mockedComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByText("100%")).toBeTruthy();
    expect(screen.getByText(new RegExp(`SHA-256 ${"d".repeat(64)}`))).toBeTruthy();
  });

  it("512MiB를 넘는 파일은 시작하지 않고 상한 안내를 보여준다", () => {
    const onClose = vi.fn();
    render(<StudioLargeFileUploadDialog onClose={onClose} />);
    const file = new File([], "too-big.bin", { type: "application/octet-stream" });
    Object.defineProperty(file, "size", { value: 513 * 1024 * 1024 });
    pickFile(file);

    expect(screen.getByRole("alert").textContent).toContain("512MB까지");
    expect(screen.getByRole("alert").textContent).toContain("513MB");
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("빈 파일은 시작하지 않는다", () => {
    const onClose = vi.fn();
    render(<StudioLargeFileUploadDialog onClose={onClose} />);
    pickFile(new File([], "empty.bin", { type: "application/octet-stream" }));

    expect(screen.getByRole("alert").textContent).toContain("빈 파일은 올릴 수 없어요.");
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("진행 중에 닫으면 세션을 취소하고 닫는다", async () => {
    const onClose = vi.fn();
    render(<StudioLargeFileUploadDialog onClose={onClose} />);
    // 첫 청크를 게이트 뒤에 멈춰 둬서 목 API가 즉시 완료되는 경쟁을 없앤다.
    const chunkGate = new Promise<void>((resolve) => {
      releaseChunk = resolve;
    });
    mockedPutChunk.mockImplementationOnce(() =>
      chunkGate.then(() => ({
        sessionId: "session-1",
        chunkIndex: 0,
        byteLength: 8 * 1024 * 1024,
        sha256: "a".repeat(64),
        alreadyReceived: false,
        receivedChunks: 1,
        totalChunks: 2,
      })),
    );
    const file = new File([new Uint8Array(9 * 1024 * 1024)], "big-video.mp4", {
      type: "video/mp4",
    });
    pickFile(file);
    await waitFor(() => expect(screen.getByText(/올리는 중/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "취소하고 닫기" }));
    await waitFor(() => expect(mockedAbort).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("완료 후에 닫으면 세션을 취소하지 않는다", async () => {
    const onClose = vi.fn();
    render(<StudioLargeFileUploadDialog onClose={onClose} />);
    const file = new File([new Uint8Array(9 * 1024 * 1024)], "big-video.mp4", {
      type: "video/mp4",
    });
    pickFile(file);
    await waitFor(() => expect(screen.getByText(/올리기 완료/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(mockedAbort).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
