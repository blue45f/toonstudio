// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FLOW_STINGERS_12,
  getFlowAudioPreviewForBgmMood,
} from "@/shared/audio/flow-music-suite-catalog";

import { StudioWebtoonAudioCuePanel } from "./StudioWebtoonAudioCuePanel";
import { WebtoonAudioCueLiveAuditionBar } from "./WebtoonAudioCueLiveAuditionBar";

const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;
const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"],
    ["압도", "적"],
    ["혁신", "적"],
    ["차세", "대"],
    ["초격", "차"],
    ["독보", "적"],
    ["패러", "다임"],
    ["원활한\\s+", "워크플로우"],
    ["하는 것을 ", "가능하게"],
    ["직관적인 ", "경험을 제공"],
  ]
    .map((parts) => parts.join(""))
    .join("|"),
  "u",
);

const SIX_STINGERS = FLOW_STINGERS_12.filter((item) => item.kind === "stinger");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("WebtoonAudioCueLiveAuditionBar", () => {
  it("클릭 전에는 <audio>를 마운트하지 않고 초기 fetch·저장소 쓰기도 수행하지 않는다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(
      <WebtoonAudioCueLiveAuditionBar
        moodId="mystery-pulse"
        hasDialogue={true}
        cutLabel="1컷 · 빗속 옥상 전경"
        isEn={false}
      />,
    );

    expect(container.querySelector("audio")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(storageSetSpy).not.toHaveBeenCalled();

    expect(screen.getByTestId("audio-cue-live-lufs-badge").textContent).toContain("-14 LUFS");
    expect(screen.getByTestId("audio-cue-live-duck-badge").textContent).toBe("-9 dB 적용");

    const expected = getFlowAudioPreviewForBgmMood("mystery");
    expect(screen.getByTestId("audio-cue-live-track-label").textContent).toBe(expected.track.labelKo);
    expect(SIX_STINGERS).toHaveLength(6);
    for (const stinger of SIX_STINGERS) {
      expect(screen.getByTestId(`audio-cue-stinger-pill-${stinger.id}`)).toBeTruthy();
    }
  });

  it("실음원 청음 클릭 후에만 preload='none'과 자막 트랙이 포함된 <audio>를 마운트하고 -9 dB 더킹 볼륨을 토글한다", () => {
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");

    render(
      <WebtoonAudioCueLiveAuditionBar
        moodId="action-surge"
        hasDialogue={true}
        cutLabel="2컷 · 비상구 돌파"
        isEn={false}
      />,
    );

    const bgmToggle = screen.getByTestId("audio-cue-live-bgm-toggle");
    expect(bgmToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(bgmToggle);
    expect(bgmToggle.getAttribute("aria-expanded")).toBe("true");

    const audio = screen.getByTestId("audio-cue-live-bgm-audio") as HTMLAudioElement;
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.getAttribute("src")).toBe(getFlowAudioPreviewForBgmMood("tense").track.src);
    expect(audio.volume).toBeCloseTo(0.35, 2);

    const track = audio.querySelector("track");
    expect(track).not.toBeNull();
    expect(track?.getAttribute("kind")).toBe("captions");
    expect(track?.getAttribute("src")).toBe("data:text/vtt;charset=utf-8,WEBVTT");
    expect(track?.getAttribute("srclang")).toBe("ko");
    expect(track?.getAttribute("label")).toBe("자막");

    const duckToggle = screen.getByTestId("audio-cue-live-duck-toggle");
    expect(duckToggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(duckToggle);

    expect(duckToggle.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("audio-cue-live-duck-badge").textContent).toBe("0 dB 원음");
    expect(audio.volume).toBeCloseTo(1.0, 2);
    expect(screen.getByTestId("audio-cue-live-volume-readout").textContent).toContain("100%");

    fireEvent.click(duckToggle);
    expect(duckToggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("audio-cue-live-duck-badge").textContent).toBe("-9 dB 적용");
    expect(audio.volume).toBeCloseTo(0.35, 2);

    fireEvent.click(bgmToggle);
    expect(screen.queryByTestId("audio-cue-live-bgm-audio")).toBeNull();
    expect(storageSetSpy).not.toHaveBeenCalled();
  });

  it("6종 스팅어 필 전환과 스팅어 전용 지연 <audio> 마운트가 정상 동작한다", () => {
    const { container } = render(
      <WebtoonAudioCueLiveAuditionBar
        moodId="romance"
        hasDialogue={false}
        cutLabel="3컷 · 시선 교차"
        isEn={false}
      />,
    );

    expect(screen.getByTestId("audio-cue-live-duck-badge").textContent).toBe("0 dB 원음");
    expect(
      screen.getByTestId("audio-cue-stinger-pill-heart-flutter-chime").getAttribute("aria-pressed"),
    ).toBe("true");

    // 필 전환만으로는 <audio>를 마운트하지 않는다.
    fireEvent.click(screen.getByTestId("audio-cue-stinger-pill-quest-clear-fanfare"));
    expect(container.querySelector("audio")).toBeNull();
    expect(
      screen.getByTestId("audio-cue-stinger-pill-quest-clear-fanfare").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("audio-cue-live-stinger-toggle"));
    const stingerAudio = screen.getByTestId("audio-cue-live-stinger-audio") as HTMLAudioElement;
    expect(stingerAudio.hasAttribute("controls")).toBe(true);
    expect(stingerAudio.getAttribute("preload")).toBe("none");
    expect(stingerAudio.getAttribute("src")).toBe("/audio/flow-stingers/quest-clear-fanfare.mp3");
    expect(stingerAudio.querySelector("track")?.getAttribute("kind")).toBe("captions");

    // 열려 있는 상태에서 다른 스팅어를 누르면 src가 즉시 갱신된다.
    fireEvent.click(screen.getByTestId("audio-cue-stinger-pill-cliffhanger-impact"));
    expect(screen.getByTestId("audio-cue-live-stinger-audio").getAttribute("src")).toBe(
      "/audio/flow-stingers/cliffhanger-impact.mp3",
    );
  });

  it("영문 모드(isEn=true)에서 한글 문자가 0건이고 자막 트랙도 영문으로 노출된다", () => {
    const { container } = render(
      <WebtoonAudioCueLiveAuditionBar
        moodId="epic"
        hasDialogue={true}
        cutLabel="Cut 3 · Finale"
        isEn={true}
      />,
    );

    fireEvent.click(screen.getByTestId("audio-cue-live-bgm-toggle"));
    fireEvent.click(screen.getByTestId("audio-cue-live-stinger-toggle"));

    expect(container.textContent ?? "").not.toMatch(HANGUL_RE);
    const bgmAudio = screen.getByTestId("audio-cue-live-bgm-audio");
    expect(bgmAudio.getAttribute("aria-label") ?? "").not.toMatch(HANGUL_RE);
    const track = bgmAudio.querySelector("track");
    expect(track?.getAttribute("srclang")).toBe("en");
    expect(track?.getAttribute("label")).toBe("Captions");
  });

  it("StudioWebtoonAudioCuePanel에 마운트되어 컷 전환 시 더킹 기본값과 트랙이 자동 연동된다", () => {
    render(<StudioWebtoonAudioCuePanel />);

    expect(screen.getByTestId("audio-cue-live-audition-bar")).toBeTruthy();
    expect(screen.getByTestId("audio-cue-live-duck-badge").textContent).toBe("-9 dB 적용");

    // 4컷(인덱스 3)은 무대사 정적 컷이므로 0 dB 원음으로 자동 전환된다.
    fireEvent.click(screen.getByTestId("audio-cue-cut-item-3"));
    expect(screen.getByTestId("audio-cue-live-duck-badge").textContent).toBe("0 dB 원음");

    // 2컷(인덱스 1, action-surge)으로 돌아오면 다시 -9 dB 적용 + cyber-chase 트랙으로 갱신된다.
    fireEvent.click(screen.getByTestId("audio-cue-cut-item-1"));
    expect(screen.getByTestId("audio-cue-live-duck-badge").textContent).toBe("-9 dB 적용");
    expect(screen.getByTestId("audio-cue-live-track-label").textContent).toBe(
      getFlowAudioPreviewForBgmMood("tense").track.labelKo,
    );
  });

  it("컴포넌트 소스가 줄 수(<=210), 터치 영역(min-h-11), 시맨틱 토큰 및 금지 표현 규칙을 준수한다", () => {
    const filePath = path.resolve(import.meta.dirname, "WebtoonAudioCueLiveAuditionBar.tsx");
    const src = readFileSync(filePath, "utf8");
    const lineCount = src.split(/\r?\n/u).length;

    expect(lineCount).toBeLessThanOrEqual(210);
    expect(src).not.toContain("transition-all");
    expect(src).not.toContain("Sparkles");
    expect(src).not.toMatch(BANNED_HYPE_RE);
    expect(src).toContain("min-h-11");
    expect(src).toContain("[word-break:keep-all]");
    expect(src).toContain("tabular-nums");
    expect(src).toContain('preload="none"');
  });
});
