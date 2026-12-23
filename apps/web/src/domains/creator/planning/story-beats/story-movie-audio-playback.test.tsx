// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoryMovieLiveStage } from "./StoryMovieLiveStage";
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
    fireEvent.click(screen.getByRole("button", { name: "미리보기 재생" }));
    expect(screen.getByRole("button", { name: "일시정지" })).toBeTruthy();
    expect(play).not.toHaveBeenCalled();
  });

  it("최대 길이를 넘으면 청취 안전을 재지 않았다고 알리고 안전표를 내려받지 못하게 한다", () => {
    const { rerender } = render(<StoryMovieLiveStage projectTitle="작품" timeline={timeline("clock")} />);
    const badge = screen.getByTestId("story-movie-ear-fatigue-badge");
    const report = screen.getByTestId<HTMLButtonElement>("story-movie-export-earsafe-json-btn");
    expect(badge.textContent).toContain("이어폰 청취 안전");
    expect(report.disabled).toBe(false);

    rerender(<StoryMovieLiveStage projectTitle="작품" timeline={timeline("clock", 121)} />);
    expect(badge.textContent).toBe("영상이 길어 청취 안전을 재지 않았어요");
    expect(report.disabled).toBe(true);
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
