// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeneratedClipEditor } from "./GeneratedClipEditor";
import type { GeneratedClip, GeneratedVideoSource } from "./generated-video-edit";

const mocks = vi.hoisted(() => ({
  probe: vi.fn<(blob: Blob, signal?: AbortSignal) => Promise<GeneratedVideoSource>>(),
  export: vi.fn<(clips: readonly GeneratedClip[], signal: AbortSignal, progress: (value: number) => void) => Promise<Blob>>(),
}));
vi.mock("./generated-video-media", () => ({ probeGeneratedVideo: mocks.probe }));
vi.mock("./generated-video-export", () => ({ exportGeneratedClips: mocks.export }));

const source: GeneratedVideoSource = { durationSec: 3, width: 320, height: 180, mimeType: "video/webm" };
const input = { id: "input-1", blob: new Blob(["original video"]), name: "원본.webm" };
let createUrl = vi.fn<(blob: Blob) => string>();
let revokeUrl = vi.fn<(url: string) => void>();
let anchorClick = vi.fn();

beforeEach(() => {
  mocks.probe.mockReset().mockResolvedValue(source); mocks.export.mockReset();
  let urlIndex = 0;
  createUrl = vi.fn(() => `blob:video-${++urlIndex}`); revokeUrl = vi.fn(); anchorClick = vi.fn();
  vi.stubGlobal("URL", class extends URL { static override createObjectURL = createUrl; static override revokeObjectURL = revokeUrl; });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(anchorClick);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function ready() {
  const result = render(<GeneratedClipEditor incoming={input} />);
  await screen.findByTestId("generated-video-segment");
  return result;
}

describe("실제 영상 편집 UI 수명주기", () => {
  it("트림·속도·역재생·페이드·분할·합치기·순서를 실제 출력 입력에 전달한다", async () => {
    await ready();
    let row = within(screen.getByTestId("generated-video-segment"));
    fireEvent.change(row.getByLabelText("시작 (초)"), { target: { value: "0.5" } });
    fireEvent.change(row.getByLabelText("끝 (초)"), { target: { value: "2.5" } });
    fireEvent.change(row.getByLabelText("속도 (배)"), { target: { value: "2" } });
    fireEvent.click(row.getByRole("button", { name: "구간·속도 적용" }));
    row = within(screen.getByTestId("generated-video-segment"));
    fireEvent.click(row.getByRole("button", { name: "역재생" }));
    fireEvent.click(row.getByRole("button", { name: "처음·끝 페이드" }));
    fireEvent.change(row.getByLabelText("분할 지점 (출력 초)"), { target: { value: "0.4" } });
    fireEvent.click(row.getByRole("button", { name: "구간 나누기" }));
    let rows = screen.getAllByTestId("generated-video-segment");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByRole("button", { name: "다음 구간과 합치기" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(within(rows[0]).getByRole("button", { name: "다음 구간과 합치기" }));
    expect(screen.getAllByTestId("generated-video-segment")).toHaveLength(1);
    row = within(screen.getByTestId("generated-video-segment"));
    fireEvent.click(row.getByRole("button", { name: "구간 나누기" }));
    rows = screen.getAllByTestId("generated-video-segment");
    fireEvent.click(within(rows[0]).getByRole("button", { name: "뒤로" }));
    const pending = Promise.withResolvers<Blob>(); mocks.export.mockReturnValueOnce(pending.promise);
    fireEvent.click(screen.getByRole("button", { name: "편집 영상 WebM 내보내기" }));
    await waitFor(() => expect(mocks.export).toHaveBeenCalledOnce());
    const clips = mocks.export.mock.calls[0]?.[0];
    expect(clips).toHaveLength(2);
    expect(clips?.[0]?.blob).toBe(input.blob); expect(clips?.[1]?.blob).toBe(input.blob);
    expect(clips?.[0]?.edit).toMatchObject({ startSec: 0.5, endSec: 1.5, speed: 2, reverse: true, fadeInSec: 0 });
    expect(clips?.[1]?.edit).toMatchObject({ startSec: 1.5, endSec: 2.5, speed: 2, reverse: true, fadeOutSec: 0 });
    fireEvent.click(screen.getByRole("button", { name: "영상 작업 취소" }));
    await act(async () => pending.resolve(new Blob(["result"])));
  });

  it("검증 실패한 추가 원본과 잘못된 편집이 기존 원본을 제거하지 않는다", async () => {
    const result = await ready();
    const row = within(screen.getByTestId("generated-video-segment"));
    fireEvent.change(row.getByLabelText("끝 (초)"), { target: { value: "40" } });
    fireEvent.click(row.getByRole("button", { name: "구간·속도 적용" }));
    expect(screen.getByRole("alert").textContent).toContain("원본 안");
    expect(row.getByText(/적용된 구간/u).textContent).toContain("0.00–3.00");
    mocks.probe.mockRejectedValueOnce(new Error("원본 해독 실패"));
    result.rerender(<GeneratedClipEditor incoming={{ ...input, id: "bad", name: "잘못된 파일.webm" }} />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("원본 해독 실패"));
    expect(screen.getAllByTestId("generated-video-segment")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "원본 다운로드" }).getAttribute("download")).toBe("원본.webm");
  });

  it("취소한 출력이 재시도 뒤 늦게 완료돼도 다운로드하지 않는다", async () => {
    await ready();
    const first = Promise.withResolvers<Blob>(); const second = Promise.withResolvers<Blob>();
    mocks.export.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    fireEvent.click(screen.getByRole("button", { name: "편집 영상 WebM 내보내기" }));
    await waitFor(() => expect(mocks.export).toHaveBeenCalledTimes(1));
    const firstSignal = mocks.export.mock.calls[0]?.[1];
    fireEvent.click(screen.getByRole("button", { name: "영상 작업 취소" }));
    expect(firstSignal?.aborted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "편집 영상 WebM 내보내기" }));
    await waitFor(() => expect(mocks.export).toHaveBeenCalledTimes(2));
    await act(async () => first.resolve(new Blob(["late"]))); expect(anchorClick).not.toHaveBeenCalled();
    await act(async () => second.resolve(new Blob(["current"]))); expect(anchorClick).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toContain("다운로드를 시작");
  });

  it("계정·작업 범위가 바뀌어 편집기가 교체되면 이전 출력과 원본 URL을 폐기한다", async () => {
    const result = render(<GeneratedClipEditor key="account-a:project-a" incoming={input} />);
    await screen.findByTestId("generated-video-segment");
    const pending = Promise.withResolvers<Blob>(); mocks.export.mockReturnValueOnce(pending.promise);
    fireEvent.click(screen.getByRole("button", { name: "편집 영상 WebM 내보내기" }));
    await waitFor(() => expect(mocks.export).toHaveBeenCalledOnce());
    const previousSignal = mocks.export.mock.calls[0]?.[1];
    const sourceUrl = screen.getByRole("link", { name: "원본 다운로드" }).getAttribute("href");
    result.rerender(<GeneratedClipEditor key="account-b:project-b" />);
    expect(previousSignal?.aborted).toBe(true);
    expect(revokeUrl).toHaveBeenCalledWith(sourceUrl);
    expect(screen.queryByTestId("generated-video-segment")).toBeNull();
    await act(async () => pending.resolve(new Blob(["old account"]))); expect(anchorClick).not.toHaveBeenCalled();
  });

  it("가져오기 취소 후 늦게 읽힌 원본을 추가하지 않는다", async () => {
    const pending = Promise.withResolvers<GeneratedVideoSource>(); mocks.probe.mockReturnValueOnce(pending.promise);
    render(<GeneratedClipEditor incoming={input} />);
    await waitFor(() => expect(mocks.probe).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "영상 작업 취소" }));
    await act(async () => pending.resolve(source));
    expect(screen.queryByTestId("generated-video-segment")).toBeNull();
    expect(createUrl).not.toHaveBeenCalled();
  });
});
