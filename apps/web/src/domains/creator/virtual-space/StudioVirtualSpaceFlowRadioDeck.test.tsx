// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { acquireStudioHuddleAudioFocus } from "../live/huddle/studio-p2p-huddle-audio-focus";
import { StudioVirtualSpaceAmbientAudio } from "./StudioVirtualSpaceAmbientAudio";
import { StudioVirtualSpaceFlowRadioDeck } from "./StudioVirtualSpaceFlowRadioDeck";

import {
  FLOW_FOCUS_RADIO_8,
  listFlowStingersByKind,
} from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/lib/i18n-runtime-translation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n-runtime-translation")>();
  return { ...actual, loadRuntimeTranslationBundle: vi.fn(async () => undefined) };
});

const HANGUL = /[가-힣]/;
const FLOW_AMBIENCE_6 = listFlowStingersByKind("ambience");

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
});

describe("StudioVirtualSpaceFlowRadioDeck", () => {
  it("초기에는 오디오를 마운트하지 않고 2개 탭(집중 라디오 8 · 공간 환경음 6)을 전환한다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    render(<StudioVirtualSpaceFlowRadioDeck huddleActive={false} />);

    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    const radioTab = screen.getByTestId("flow-radio-tab-radio");
    const ambienceTab = screen.getByTestId("flow-radio-tab-ambience");
    expect(radioTab.getAttribute("aria-selected")).toBe("true");
    expect(ambienceTab.getAttribute("aria-selected")).toBe("false");
    expect(radioTab.textContent).toContain("집중 라디오");
    expect(radioTab.textContent).toContain("8");
    expect(ambienceTab.textContent).toContain("공간 환경음");
    expect(ambienceTab.textContent).toContain("6");

    for (const track of FLOW_FOCUS_RADIO_8) {
      const chip = screen.getByTestId(`flow-radio-chip-${track.id}`);
      expect(chip.className).toContain("min-h-11");
      expect(chip.className).toContain("motion-reduce:transition-none");
      expect(chip.className).not.toContain("transition-all");
    }

    fireEvent.click(ambienceTab);
    expect(ambienceTab.getAttribute("aria-selected")).toBe("true");
    for (const track of FLOW_AMBIENCE_6) {
      expect(screen.getByTestId(`flow-radio-chip-${track.id}`)).toBeTruthy();
    }

    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("채널 칩 클릭 시에만 preload='none' 루프 오디오와 captions 트랙을 마운트하고 다시 누르면 닫는다", () => {
    render(<StudioVirtualSpaceFlowRadioDeck huddleActive={false} />);

    const firstRadio = FLOW_FOCUS_RADIO_8[0]!;
    const radioChip = screen.getByTestId(`flow-radio-chip-${firstRadio.id}`);
    fireEvent.click(radioChip);

    expect(radioChip.getAttribute("aria-pressed")).toBe("true");
    const audio = screen.getByTestId("flow-radio-audio") as HTMLAudioElement;
    expect(audio.getAttribute("src")).toBe(firstRadio.src);
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.hasAttribute("loop")).toBe(true);

    const track = audio.querySelector('track[kind="captions"]');
    expect(track).toBeTruthy();
    expect(track?.getAttribute("src")).toBe("data:text/vtt;charset=utf-8,WEBVTT");

    fireEvent.click(screen.getByTestId("flow-radio-tab-ambience"));
    const firstAmbience = FLOW_AMBIENCE_6[0]!;
    fireEvent.click(screen.getByTestId(`flow-radio-chip-${firstAmbience.id}`));

    const updatedAudio = screen.getByTestId("flow-radio-audio") as HTMLAudioElement;
    expect(updatedAudio.getAttribute("src")).toBe(firstAmbience.src);
    expect(document.querySelectorAll("audio")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("flow-radio-close-btn"));
    expect(document.querySelectorAll("audio")).toHaveLength(0);
  });

  it("huddleActive가 true가 되면 활성 오디오를 일시정지하고 허들 안내 문구를 표시한다", () => {
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);

    const { rerender } = render(<StudioVirtualSpaceFlowRadioDeck huddleActive={false} />);
    expect(screen.queryByTestId("flow-radio-huddle-notice")).toBeNull();

    fireEvent.click(screen.getByTestId(`flow-radio-chip-${FLOW_FOCUS_RADIO_8[0]!.id}`));
    expect(pauseSpy).not.toHaveBeenCalled();

    rerender(<StudioVirtualSpaceFlowRadioDeck huddleActive />);

    expect(pauseSpy).toHaveBeenCalledTimes(1);
    const notice = screen.getByTestId("flow-radio-huddle-notice");
    expect(notice.textContent).toContain("허들 음성 대화 중 라디오가 일시정지됐어요");

    rerender(<StudioVirtualSpaceFlowRadioDeck huddleActive={false} />);
    expect(screen.queryByTestId("flow-radio-huddle-notice")).toBeNull();
  });

  it("영문 로케일(en)에서는 탭·칩·플레이어·허들 안내에 한글이 전혀 포함되지 않는다", () => {
    useI18n.setState({ lang: "en" });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);

    const { container } = render(<StudioVirtualSpaceFlowRadioDeck huddleActive />);
    fireEvent.click(screen.getByTestId(`flow-radio-chip-${FLOW_FOCUS_RADIO_8[0]!.id}`));

    expect(screen.getByTestId("flow-radio-huddle-notice").textContent).toContain(
      "Radio paused during voice huddle",
    );
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);

    fireEvent.click(screen.getByTestId("flow-radio-tab-ambience"));
    expect(HANGUL.test(container.textContent ?? "")).toBe(false);
  });

  it("StudioVirtualSpaceAmbientAudio 안에서 허들 오디오 포커스 획득 시 라디오 덱을 자동 일시정지한다", () => {
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    render(<StudioVirtualSpaceAmbientAudio scope={null} ready focused={false} away={false} />);

    expect(screen.getByTestId("studio-vspace-flow-radio-deck")).toBeTruthy();
    fireEvent.click(screen.getByTestId(`flow-radio-chip-${FLOW_FOCUS_RADIO_8[0]!.id}`));
    expect(screen.getByTestId("flow-radio-audio")).toBeTruthy();

    let releaseHuddle: (() => void) | null = null;
    act(() => {
      releaseHuddle = acquireStudioHuddleAudioFocus();
    });

    try {
      expect(pauseSpy).toHaveBeenCalled();
      expect(screen.getByTestId("flow-radio-huddle-notice")).toBeTruthy();
    } finally {
      act(() => {
        releaseHuddle?.();
      });
    }
  });
});
