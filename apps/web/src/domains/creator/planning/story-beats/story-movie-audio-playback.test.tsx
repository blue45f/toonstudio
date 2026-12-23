// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoryMovieLiveStage } from "./StoryMovieLiveStage";
import { StoryMovieEarFatigueToolbar } from "./StoryMovieEarFatigueToolbar";
import * as earFatigue from "./story-movie-headphone-ear-fatigue-limiter";
import * as audio from "./story-movie-audio-wav";
import type { MovieSfxPresetId, StoryMovieTimelineState } from "./story-movie-timeline";

function timeline(sfxPresetId: MovieSfxPresetId, durationSec = 1): StoryMovieTimelineState {
  return {
    aspectRatio: "16:9",
    globalSubtitles: [],
    clips: [{
      id: "clip",
      sourceCutId: "cut",
      labelKo: "컷",
      durationSec,
      speed: 1,
      reversed: false,
      fadeIn: false,
      fadeOut: false,
      cameraMotion: "static",
      sfxPresetId,
      cutSubtitleKo: "",
    }],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("무비 사운드트랙 재생", () => {
  it("미리보기의 절반 샘플레이트에서도 초침의 음높이와 두 번째 소리의 시각이 같다", () => {
    const standard = new DataView(audio.synthesizeMovieTimelineWavBytes(timeline("clock")).buffer);
    const preview = new DataView(audio.synthesizeMovieTimelineWavBytes(timeline("clock"), 11_025).buffer);
    expect(standard.getUint32(24, true)).toBe(22_050);
    expect(preview.getUint32(24, true)).toBe(11_025);
    const sample = (view: DataView, index: number) => view.getInt16(44 + index * 4, true);
    for (let index = 1; index < 70; index += 1) {
      expect(sample(preview, index)).toBe(sample(standard, index * 2));
    }
    expect(sample(preview, 5_500)).toBe(0);
    expect(sample(preview, 5_517)).not.toBe(0);
  });

  it("효과음 없음을 선택하면 PCM 샘플이 전부 0이다", () => {
    const bytes = audio.synthesizeMovieTimelineWavBytes(timeline("none"), 11_025);
    expect(bytes.subarray(44).every((byte) => byte === 0)).toBe(true);
  });

  it("최대 길이를 넘는 사운드트랙을 몰래 자르지 않는다", () => {
    expect(() => audio.synthesizeMovieTimelineWavBytes(timeline("none", 121))).toThrow(RangeError);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play");
    render(<StoryMovieLiveStage projectTitle="작품" timeline={timeline("clock", 121)} />);
    expect(screen.getByText(/120초 이하/)).toBeTruthy();
    const exportButton = screen.getByRole<HTMLButtonElement>("button", { name: /사운드트랙/ });
    expect(exportButton.disabled).toBe(true);
    expect(screen.getByTestId("story-movie-ear-fatigue-badge").textContent).toContain("원본은 자르지 않아요");
    expect(screen.getByTestId<HTMLButtonElement>("story-movie-export-earsafe-wav-btn").disabled).toBe(true);
    expect(screen.getByTestId<HTMLButtonElement>("story-movie-export-earsafe-json-btn").disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "미리보기 재생" }));
    expect(screen.getByRole("button", { name: "일시정지" })).toBeTruthy();
    expect(play).not.toHaveBeenCalled();
  });

  it("분석 불가 상태에서 WAV·JSON을 만들지 않고 길이가 줄면 정상 분석을 복원한다", () => {
    const analyze = vi.spyOn(earFatigue, "analyzeAndLimitEarFatigueWav");
    const json = vi.spyOn(earFatigue, "exportEarFatigueSafetyJson");
    const wav = vi.spyOn(audio, "triggerStoryWavDownload").mockReturnValue(true);
    const long = timeline("clock", 121);
    const { rerender } = render(<StoryMovieEarFatigueToolbar projectTitle="작품" timeline={long} totalSec={1} />);
    const wavButton = screen.getByTestId<HTMLButtonElement>("story-movie-export-earsafe-wav-btn");
    const jsonButton = screen.getByTestId<HTMLButtonElement>("story-movie-export-earsafe-json-btn");
    expect(wavButton.disabled).toBe(true);
    expect(jsonButton.disabled).toBe(true);
    fireEvent.click(wavButton);
    fireEvent.click(jsonButton);
    expect(analyze).not.toHaveBeenCalled();
    expect(wav).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(long.clips[0]?.durationSec).toBe(121);
    rerender(<StoryMovieEarFatigueToolbar projectTitle="작품" timeline={timeline("clock")} totalSec={1} />);
    expect(screen.getByTestId("story-movie-ear-fatigue-badge").textContent).toContain("Crest");
    expect(wavButton.disabled).toBe(false);
    expect(jsonButton.disabled).toBe(false);
    fireEvent.click(wavButton);
    expect(wav).toHaveBeenCalledTimes(1);
    const bytes = wav.mock.calls[0]?.[1];
    expect(bytes?.byteLength).toBe(44 + 11_025 * 2);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    fireEvent.click(jsonButton);
    expect(json).toHaveBeenCalledTimes(1);
  });

  it("유효하지 않은 길이와 최대 경계를 가짜 진단으로 표시하지 않는다", () => {
    const { rerender } = render(<StoryMovieEarFatigueToolbar projectTitle="작품" timeline={timeline("clock", NaN)} totalSec={NaN} />);
    expect(screen.getByTestId("story-movie-ear-fatigue-badge").textContent).toContain("길이를 확인할 수 없어");
    expect(screen.getByTestId<HTMLButtonElement>("story-movie-export-earsafe-json-btn").disabled).toBe(true);
    rerender(<StoryMovieEarFatigueToolbar projectTitle="작품" timeline={timeline("none", 120)} totalSec={120} />);
    expect(screen.getByTestId<HTMLButtonElement>("story-movie-export-earsafe-wav-btn").disabled).toBe(false);
  });

  it("재생 또는 다운로드 요청 실패를 성공으로 표시하지 않는다", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(new Error("unavailable"));
    const download = vi.spyOn(audio, "triggerStoryWavDownload").mockReturnValue(false);
    const onStatus = vi.fn();
    render(<StoryMovieLiveStage projectTitle="작품" timeline={timeline("clock")} onStatus={onStatus} />);
    fireEvent.click(screen.getByRole("button", { name: "미리보기 재생" }));
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith(expect.stringContaining("소리를 재생하지 못해")));
    fireEvent.click(screen.getByRole("button", { name: /사운드트랙/ }));
    expect(download).toHaveBeenCalledOnce();
    expect(onStatus).toHaveBeenLastCalledWith("사운드트랙(.wav)을 내려받지 못했어요.");
    expect(onStatus).not.toHaveBeenCalledWith(expect.stringContaining("다운로드를 시작"));
  });
});
