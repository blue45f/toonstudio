// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLOW_STEM_PACKS_4, FLOW_STEM_ROLES } from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";

import { FlowMusicStemMixerDeck } from "./FlowMusicStemMixerDeck";

const initialLang = useI18n.getState().lang;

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

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("FlowMusicStemMixerDeck", () => {
  it("mounts zero audio elements, performs zero fetches or storage writes, and enforces touch targets on initial mount", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(<FlowMusicStemMixerDeck />);
    const deck = screen.getByTestId("flow-stem-mixer-deck");

    expect(container.querySelectorAll("audio")).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storageSetSpy).not.toHaveBeenCalled();

    for (const pack of FLOW_STEM_PACKS_4) {
      const btn = screen.getByTestId(`flow-stem-pack-${pack.id}`);
      expect(btn.className).toContain("min-h-11");
    }
    for (const role of FLOW_STEM_ROLES) {
      expect(screen.getByTestId(`flow-stem-gain-${role}`).textContent).toBe("100% · 0 dB");
      expect(screen.getByTestId(`flow-stem-mute-${role}`).className).toContain("min-h-11");
      expect(screen.getByTestId(`flow-stem-mute-${role}`).className).toContain("min-w-11");
      expect(screen.getByTestId(`flow-stem-solo-${role}`).className).toContain("min-h-11");
      expect(screen.getByTestId(`flow-stem-solo-${role}`).className).toContain("min-w-11");
    }

    expect(deck.textContent).not.toMatch(BANNED_HYPE_RE);
    expect(container.innerHTML).not.toContain("transition-all");
  });

  it("lazily mounts 4 synchronized stem audio tags with captions tracks on play click and handles jsdom play/pause safely", () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.reject(new Error("blocked")));
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    const { container } = render(<FlowMusicStemMixerDeck />);
    expect(container.querySelectorAll("audio")).toHaveLength(0);

    // Switching packs before play still mounts zero audio elements.
    fireEvent.click(screen.getByTestId("flow-stem-pack-seoul-citypop-stems"));
    expect(container.querySelectorAll("audio")).toHaveLength(0);

    const playBtn = screen.getByTestId("flow-stem-play-btn");
    fireEvent.click(playBtn);

    const audios = container.querySelectorAll("audio");
    expect(audios).toHaveLength(4);
    expect(playBtn.getAttribute("aria-pressed")).toBe("true");
    expect(playSpy).toHaveBeenCalledTimes(4);

    for (const role of FLOW_STEM_ROLES) {
      const audio = screen.getByTestId(`flow-stem-audio-${role}`) as HTMLAudioElement;
      expect(audio.getAttribute("preload")).toBe("none");
      expect(audio.getAttribute("src")).toBe(`/audio/flow-stems/seoul-citypop-stems/${role}.mp3`);
      const track = audio.querySelector("track");
      expect(track).not.toBeNull();
      expect(track?.getAttribute("kind")).toBe("captions");
      expect(track?.getAttribute("src")).toBe("data:text/vtt;charset=utf-8,WEBVTT");
    }

    // Pause synchronizes across all 4 stems.
    fireEvent.click(playBtn);
    expect(playBtn.getAttribute("aria-pressed")).toBe("false");
    expect(pauseSpy).toHaveBeenCalledTimes(4);

    // Switching packs while mounted updates all 4 sources cleanly.
    fireEvent.click(screen.getByTestId("flow-stem-pack-murim-moonblade-stems"));
    for (const role of FLOW_STEM_ROLES) {
      expect(screen.getByTestId(`flow-stem-audio-${role}`).getAttribute("src")).toBe(
        `/audio/flow-stems/murim-moonblade-stems/${role}.mp3`,
      );
    }
  });

  it("handles undefined return from HTMLMediaElement.play in minimal jsdom environments", () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => undefined as unknown as Promise<void>);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    render(<FlowMusicStemMixerDeck />);

    expect(() => fireEvent.click(screen.getByTestId("flow-stem-play-btn"))).not.toThrow();
    expect(playSpy).toHaveBeenCalledTimes(4);
  });

  it("applies -9 dB dialogue ducking (35%) to harmony and lead while preserving drums and bass at 100%", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    render(<FlowMusicStemMixerDeck />);
    fireEvent.click(screen.getByTestId("flow-stem-play-btn"));

    const duckBtn = screen.getByTestId("flow-stem-duck-btn");
    expect(duckBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(duckBtn);
    expect(duckBtn.getAttribute("aria-pressed")).toBe("true");

    expect(screen.getByTestId("flow-stem-gain-drums").textContent).toBe("100% · 0 dB");
    expect(screen.getByTestId("flow-stem-gain-bass").textContent).toBe("100% · 0 dB");
    expect(screen.getByTestId("flow-stem-gain-harmony").textContent).toBe("35% · -9 dB");
    expect(screen.getByTestId("flow-stem-gain-lead").textContent).toBe("35% · -9 dB");

    expect((screen.getByTestId("flow-stem-audio-drums") as HTMLAudioElement).volume).toBe(1);
    expect((screen.getByTestId("flow-stem-audio-bass") as HTMLAudioElement).volume).toBe(1);
    expect((screen.getByTestId("flow-stem-audio-harmony") as HTMLAudioElement).volume).toBeCloseTo(0.35, 2);
    expect((screen.getByTestId("flow-stem-audio-lead") as HTMLAudioElement).volume).toBeCloseTo(0.35, 2);

    // Toggling off restores 100% across all stems.
    fireEvent.click(duckBtn);
    expect(screen.getByTestId("flow-stem-gain-harmony").textContent).toBe("100% · 0 dB");
    expect((screen.getByTestId("flow-stem-audio-lead") as HTMLAudioElement).volume).toBe(1);
  });

  it("updates effective gain and muted states across Mute, Solo, Volume slider, and Reset with zero storage writes", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem");

    render(<FlowMusicStemMixerDeck />);
    fireEvent.click(screen.getByTestId("flow-stem-play-btn"));

    // Mute drums
    fireEvent.click(screen.getByTestId("flow-stem-mute-drums"));
    expect((screen.getByTestId("flow-stem-audio-drums") as HTMLAudioElement).muted).toBe(true);
    expect(screen.getByTestId("flow-stem-gain-drums").textContent).toBe("0% · -∞ dB");
    expect((screen.getByTestId("flow-stem-audio-bass") as HTMLAudioElement).muted).toBe(false);

    // Solo bass -> mutes drums, harmony, lead
    fireEvent.click(screen.getByTestId("flow-stem-solo-bass"));
    expect((screen.getByTestId("flow-stem-audio-bass") as HTMLAudioElement).muted).toBe(false);
    expect((screen.getByTestId("flow-stem-audio-drums") as HTMLAudioElement).muted).toBe(true);
    expect((screen.getByTestId("flow-stem-audio-harmony") as HTMLAudioElement).muted).toBe(true);
    expect((screen.getByTestId("flow-stem-audio-lead") as HTMLAudioElement).muted).toBe(true);
    expect(screen.getByTestId("flow-stem-gain-harmony").textContent).toBe("0% · -∞ dB");

    // Adjust bass fader to 60%
    fireEvent.change(screen.getByTestId("flow-stem-volume-bass"), { target: { value: "60" } });
    expect((screen.getByTestId("flow-stem-audio-bass") as HTMLAudioElement).volume).toBeCloseTo(0.6, 2);
    expect(screen.getByTestId("flow-stem-gain-bass").textContent).toContain("60%");

    // Reset mix restores clean 100% unmuted state
    fireEvent.click(screen.getByTestId("flow-stem-reset-btn"));
    for (const role of FLOW_STEM_ROLES) {
      const audio = screen.getByTestId(`flow-stem-audio-${role}`) as HTMLAudioElement;
      expect(audio.muted).toBe(false);
      expect(audio.volume).toBe(1);
      expect(screen.getByTestId(`flow-stem-gain-${role}`).textContent).toBe("100% · 0 dB");
    }

    expect(storageSetSpy).not.toHaveBeenCalled();
  });

  it("renders strictly Hangul-free copy and caption labels in English mode", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    useI18n.setState({ lang: "en" });

    const { container } = render(<FlowMusicStemMixerDeck />);
    const deck = screen.getByTestId("flow-stem-mixer-deck");

    fireEvent.click(screen.getByTestId("flow-stem-play-btn"));
    fireEvent.click(screen.getByTestId("flow-stem-duck-btn"));

    expect(deck.textContent).not.toMatch(HANGUL_RE);
    for (const node of container.querySelectorAll("[aria-label], track")) {
      expect(node.getAttribute("aria-label") ?? "").not.toMatch(HANGUL_RE);
      expect(node.getAttribute("label") ?? "").not.toMatch(HANGUL_RE);
    }
    expect(container.querySelector("track")?.getAttribute("srclang")).toBe("en");
  });
});
