// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChunkedUploadProgress } from "./ChunkedUploadProgress";
import type { StudioChunkedUploadState } from "./useChunkedUpload";

const uploadingState: StudioChunkedUploadState = {
  status: "uploading",
  sessionId: "session-1",
  fileName: "big-video.mp4",
  totalBytes: 256 * 1024 * 1024,
  receivedChunks: 12,
  totalChunks: 32,
  percent: 37,
  uploadedBytes: 96 * 1024 * 1024,
  etaMs: 90_000,
  error: null,
  digest: null,
};

describe("ChunkedUploadProgress", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("진행률·청크 수·용량·남은 시간을 보여준다", () => {
    render(<ChunkedUploadProgress state={uploadingState} />);
    expect(screen.getByText("big-video.mp4")).toBeTruthy();
    expect(screen.getByText("37%")).toBeTruthy();
    expect(screen.getByText(/12\/32/)).toBeTruthy();
    expect(screen.getByText("96MB")).toBeTruthy();
    expect(screen.getByText("256MB")).toBeTruthy();
    expect(screen.getByText(/약 1분 30초 남았어요/)).toBeTruthy();
    const bar = screen.getByRole("progressbar", { name: "업로드 진행률" });
    expect(bar.getAttribute("aria-valuenow")).toBe("37");
  });

  it("일시정지 버튼을 누르면 onPause를 부른다", () => {
    const onPause = vi.fn();
    render(<ChunkedUploadProgress state={uploadingState} onPause={onPause} />);
    fireEvent.click(screen.getByRole("button", { name: "일시정지" }));
    expect(onPause).toHaveBeenCalledTimes(1);
  });

  it("일시정지 상태에서는 이어 올리기 버튼을 보여준다", () => {
    const onResume = vi.fn();
    render(
      <ChunkedUploadProgress
        state={{ ...uploadingState, status: "paused" }}
        onResume={onResume}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "이어 올리기" }));
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("완료 상태에서는 digest를 보여준다", () => {
    render(
      <ChunkedUploadProgress
        state={{
          ...uploadingState,
          status: "complete",
          percent: 100,
          receivedChunks: 32,
          uploadedBytes: 256 * 1024 * 1024,
          etaMs: null,
          digest: "d".repeat(64),
        }}
      />,
    );
    expect(screen.getByText(/올리기 완료/)).toBeTruthy();
    expect(screen.getByText(new RegExp(`SHA-256 ${"d".repeat(64)}`))).toBeTruthy();
  });

  it("대기 상태에서는 아무것도 그리지 않는다", () => {
    const { container } = render(
      <ChunkedUploadProgress state={{ ...uploadingState, status: "idle", fileName: "" }} />,
    );
    expect(container.innerHTML).toBe("");
  });
});
