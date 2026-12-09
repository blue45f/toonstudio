// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeneratedClipEditor } from "./GeneratedClipEditor";
import type { GeneratedClip, GeneratedVideoSource } from "./generated-video-edit";
import type { GeneratedVideoExportOptions } from "./generated-video-export";
import type { GeneratedVideoAudioTrack } from "./generated-video-audio";

const mocks = vi.hoisted(() => ({
  probe: vi.fn<(blob: Blob, signal?: AbortSignal) => Promise<GeneratedVideoSource>>(),
  export: vi.fn<(clips: readonly GeneratedClip[], signal: AbortSignal, progress: (value: number) => void, options?: GeneratedVideoExportOptions) => Promise<Blob>>(),
  readAudio: vi.fn<(file: File, signal?: AbortSignal) => Promise<GeneratedVideoAudioTrack>>(),
}));
vi.mock("./generated-video-media", () => ({ probeGeneratedVideo: mocks.probe }));
vi.mock("./generated-video-export", () => ({ exportGeneratedClips: mocks.export }));
vi.mock("./generated-video-audio", async (importOriginal) => ({ ...await importOriginal<typeof import("./generated-video-audio")>(), readGeneratedVideoAudio: mocks.readAudio }));

const source: GeneratedVideoSource = { durationSec: 3, width: 320, height: 180, mimeType: "video/webm" };
const input = { id: "input-1", blob: new Blob(["original video"]), name: "원본.webm" };
let createUrl = vi.fn<(blob: Blob) => string>();
let revokeUrl = vi.fn<(url: string) => void>();
let anchorClick = vi.fn();

beforeEach(() => {
  mocks.probe.mockReset().mockResolvedValue(source); mocks.export.mockReset();
  mocks.readAudio.mockReset();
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

  it("오디오 배치·음량과 전체 시간 자막을 선택한 MP4 출력에 전달한다", async () => {
    await ready();
    const audio = audioTrack("voice"); mocks.readAudio.mockResolvedValueOnce(audio);
    fireEvent.change(screen.getByLabelText("대사·효과음 파일"), { target: { files: [new File(["wav"], "대사.wav", { type: "audio/wav" })] } });
    await screen.findByTestId("generated-audio-track");
    const row = within(screen.getByTestId("generated-audio-track"));
    fireEvent.change(row.getByLabelText("영상 시작 위치 (초)"), { target: { value: "0.5" } });
    fireEvent.change(row.getByLabelText("오디오 원본 끝 (초)"), { target: { value: "2.5" } });
    fireEvent.change(row.getByLabelText("음량 (배)"), { target: { value: "0.4" } });
    fireEvent.click(row.getByRole("button", { name: "배치·음량 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "첨부 오디오 포함: 끔" }));
    fireEvent.click(screen.getByRole("button", { name: "전체 자막 추가" }));
    fireEvent.change(screen.getByLabelText("자막 끝 (초)"), { target: { value: "2.5" } });
    fireEvent.change(screen.getByLabelText("전체 자막 내용"), { target: { value: "전체 시간에 맞춘 대사" } });
    fireEvent.click(screen.getByRole("button", { name: "전체 자막 적용" }));
    const pending = Promise.withResolvers<Blob>(); mocks.export.mockReturnValueOnce(pending.promise);
    fireEvent.click(screen.getByRole("button", { name: "편집 영상 MP4 내보내기" }));
    await waitFor(() => expect(mocks.export).toHaveBeenCalledOnce());
    expect(mocks.export.mock.calls[0]?.[3]).toMatchObject({ format: "mp4", includeAudio: true, audioTracks: [{ blob: audio.blob, timelineStartSec: 0.5, sourceStartSec: 0, sourceEndSec: 2.5, volume: 0.4 }], captions: [{ startSec: 0, endSec: 2.5, text: "전체 시간에 맞춘 대사" }] });
    fireEvent.click(screen.getByRole("button", { name: "영상 작업 취소" }));
    await act(async () => pending.resolve(new Blob(["late mp4"])));
    expect(anchorClick).not.toHaveBeenCalled();
  });

  it("오디오 미지원 출력은 원본을 보존하며 무음 선택을 자동 변경하지 않는다", async () => {
    await ready(); mocks.readAudio.mockResolvedValueOnce(audioTrack("voice"));
    fireEvent.change(screen.getByLabelText("대사·효과음 파일"), { target: { files: [new File(["wav"], "대사.wav")] } });
    await screen.findByTestId("generated-audio-track");
    fireEvent.click(screen.getByRole("button", { name: "첨부 오디오 포함: 끔" }));
    mocks.export.mockRejectedValueOnce(new Error("Opus를 지원하지 않아요."));
    fireEvent.click(screen.getByRole("button", { name: "편집 영상 WebM 내보내기" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Opus"));
    expect(screen.getByRole("button", { name: "첨부 오디오 포함: 켬" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: "오디오 원본 다운로드" }).getAttribute("download")).toBe("voice.wav");
    expect(anchorClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "첨부 오디오 포함: 켬" }));
    mocks.export.mockResolvedValueOnce(new Blob(["silent webm"]));
    fireEvent.click(screen.getByRole("button", { name: "편집 영상 WebM 내보내기" }));
    await waitFor(() => expect(anchorClick).toHaveBeenCalledOnce());
    expect(mocks.export.mock.calls[1]?.[3]).toMatchObject({ includeAudio: false, audioTracks: [{ id: "voice" }] });
  });

  it("영상 단축 후 범위 밖 오디오 여러 개를 하나씩 바로잡을 수 있다", async () => {
    await ready(); mocks.readAudio.mockResolvedValueOnce(audioTrack("first")).mockResolvedValueOnce(audioTrack("second"));
    fireEvent.change(screen.getByLabelText("대사·효과음 파일"), { target: { files: [new File(["one"], "one.wav"), new File(["two"], "two.wav")] } });
    await waitFor(() => expect(screen.getAllByTestId("generated-audio-track")).toHaveLength(2));
    const video = within(screen.getByTestId("generated-video-segment"));
    fireEvent.change(video.getByLabelText("끝 (초)"), { target: { value: "1" } });
    fireEvent.click(video.getByRole("button", { name: "구간·속도 적용" }));
    expect(screen.getByTestId("generated-audio-validation").textContent).toContain("범위를 벗어나");
    for (const row of screen.getAllByTestId("generated-audio-track")) {
      fireEvent.change(within(row).getByLabelText("오디오 원본 끝 (초)"), { target: { value: "1" } });
      fireEvent.click(within(row).getByRole("button", { name: "배치·음량 적용" }));
    }
    expect(screen.queryByTestId("generated-audio-validation")).toBeNull();
    expect(screen.getByRole("button", { name: "혼합 오디오 미리듣기" }).hasAttribute("disabled")).toBe(false);
  });

  it("오디오 가져오기를 취소하면 늦은 해독 결과가 현재 원본에 추가되지 않는다", async () => {
    await ready(); const pending = Promise.withResolvers<GeneratedVideoAudioTrack>(); mocks.readAudio.mockReturnValueOnce(pending.promise);
    fireEvent.change(screen.getByLabelText("대사·효과음 파일"), { target: { files: [new File(["wav"], "voice.wav")] } });
    await waitFor(() => expect(mocks.readAudio).toHaveBeenCalledOnce());
    const signal = mocks.readAudio.mock.calls[0]?.[1];
    fireEvent.click(screen.getByRole("button", { name: "영상 작업 취소" }));
    expect(signal?.aborted).toBe(true);
    await act(async () => pending.resolve(audioTrack("late")));
    expect(screen.queryByTestId("generated-audio-track")).toBeNull();
    expect(screen.getAllByTestId("generated-video-segment")).toHaveLength(1);
  });
});

function audioTrack(id: string): GeneratedVideoAudioTrack {
  return { id, name: `${id}.wav`, blob: new Blob(["audio source"]), sampleRate: 48000, channels: [new Float32Array(144000)], durationSec: 3, timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: 3, volume: 1 };
}
