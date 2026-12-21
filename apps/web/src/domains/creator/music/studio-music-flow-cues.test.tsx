// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLOW_MUSIC_16_CUES } from "@/shared/audio/flow-music-cue-catalog";
import { FLOW_STINGERS_12, FLOW_VOCAL_OST_12 } from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";

import { defaultMusicBrief } from "@toonstudio/contracts/studio-music";

import { MusicExternalImportPanel } from "./MusicExternalImportPanel";

import type { LocalMusicTrack } from "./studio-music-client";

const initialLang = useI18n.getState().lang;

function createValidMp3Buffer(): ArrayBuffer {
  const bytes = new Uint8Array([73, 68, 51, ...Array<number>(61).fill(0)]);
  return bytes.buffer;
}

function renderPanel(overrides?: Partial<Parameters<typeof MusicExternalImportPanel>[0]>) {
  const onImport = vi.fn(async (_track: LocalMusicTrack) => {});
  const onNotice = vi.fn();
  const onError = vi.fn();
  const initialBrief = {
    ...defaultMusicBrief(),
    title: "나의 첫 오리지널 OST",
    scene: "",
    vocals: true,
    lyrics: "",
    workId: "work-a",
    episodeId: "ep-1",
    rightsConfirmed: false,
  };

  const view = render(
    <MusicExternalImportPanel
      brief={initialBrief}
      ownerId="owner-a"
      trackCount={2}
      disabled={false}
      onImport={onImport}
      onNotice={onNotice}
      onError={onError}
      {...overrides}
    />,
  );

  return { ...view, onImport, onNotice, onError };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("MusicExternalImportPanel Flow Music (Lyria 4) 16-cue deck", () => {
  it("renders all 16 cues with zero initial audio tags, zero mount fetches, zero storage writes, and filter support", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = renderPanel();
    const deck = screen.getByTestId("flow-music-cue-deck");
    const cueList = screen.getByTestId("flow-music-cue-list");

    expect(within(cueList).getAllByRole("listitem")).toHaveLength(FLOW_MUSIC_16_CUES.length);
    expect(container.querySelector("audio")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("flow-cue-filter-promo"));
    expect(within(cueList).getAllByRole("listitem")).toHaveLength(
      FLOW_MUSIC_16_CUES.filter((cue) => cue.promoFriendly).length,
    );

    fireEvent.click(screen.getByTestId("flow-cue-filter-scene"));
    expect(within(cueList).getAllByRole("listitem")).toHaveLength(
      FLOW_MUSIC_16_CUES.filter((cue) => !cue.promoFriendly).length,
    );

    fireEvent.click(screen.getByTestId("flow-cue-filter-all"));
    fireEvent.change(screen.getByTestId("flow-cue-search"), { target: { value: "무협" } });
    expect(within(cueList).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByTestId("flow-cue-option-murim-duel")).toBeTruthy();

    const bannedPattern = /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|하는 것을 가능하게|직관적인 경험을 제공/u;
    expect(deck.textContent).not.toMatch(bannedPattern);
  });

  it("lazily mounts and updates the audition audio element only on explicit user click", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderPanel();
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("flow-cue-option-rofan-waltz"));
    expect(container.querySelector("audio")).toBeNull();

    const auditionBtn = screen.getByTestId("flow-cue-audition-btn");
    expect(auditionBtn.className).toContain("min-h-11");
    fireEvent.click(auditionBtn);

    const audio = screen.getByTestId("flow-cue-audition-audio") as HTMLAudioElement;
    expect(audio.getAttribute("src")).toBe("/audio/flow-cues/rofan-waltz.mp3");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);

    fireEvent.click(screen.getByTestId("flow-cue-option-cyber-chase"));
    expect(screen.getByTestId("flow-cue-audition-audio").getAttribute("src")).toBe(
      "/audio/flow-cues/cyber-chase.mp3",
    );

    fireEvent.click(auditionBtn);
    expect(container.querySelector("audio")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches the selected MP3 only on explicit add click and passes a verified audio/mpeg track to onImport", async () => {
    const mp3Buffer = createValidMp3Buffer();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => mp3Buffer,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const { onImport, onNotice, onError } = renderPanel();
    fireEvent.click(screen.getByTestId("flow-cue-option-murim-duel"));
    expect(fetchMock).not.toHaveBeenCalled();

    const addBtn = screen.getByTestId("flow-cue-add-btn");
    expect(addBtn.textContent).toContain("라이브러리에 바로 추가");
    fireEvent.click(addBtn);

    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/audio/flow-cues/murim-duel.mp3");

    const importedTrack = onImport.mock.calls[0]?.[0];
    expect(importedTrack).toBeDefined();
    expect(importedTrack?.audio.type).toBe("audio/mpeg");
    expect(importedTrack?.ownerId).toBe("owner-a");
    expect(importedTrack?.metadata.source).toBe("imported");
    expect(importedTrack?.metadata.format).toBe("mp3_external");
    expect(importedTrack?.metadata.sourceFilename).toBe("murim-duel.mp3");
    expect(importedTrack?.metadata.sha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(importedTrack?.metadata.brief.vocals).toBe(false);
    expect(importedTrack?.metadata.brief.workId).toBe("work-a");
    expect(importedTrack?.metadata.brief.episodeId).toBe("ep-1");
    expect(importedTrack?.metadata.brief.rightsConfirmed).toBe(true);
    expect(onNotice).toHaveBeenCalledWith(expect.stringContaining("무협 비무 대결"));
    expect(onError).toHaveBeenLastCalledWith("");
  });

  it("reports a clear error when offline or when the cue asset request fails", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        arrayBuffer: async () => new ArrayBuffer(0),
      });
    vi.stubGlobal("fetch", fetchMock);

    const { onImport, onError } = renderPanel();
    fireEvent.click(screen.getByTestId("flow-cue-add-btn"));

    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(expect.stringMatching(/오프라인|네트워크/u)),
    );

    fireEvent.click(screen.getByTestId("flow-cue-add-btn"));
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(expect.stringContaining("HTTP 503")),
    );
    expect(onImport).not.toHaveBeenCalled();
  });

  it("disables direct library import for guests without making network calls", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderPanel({ ownerId: "" });
    const addBtn = screen.getByTestId("flow-cue-add-btn") as HTMLButtonElement;
    expect(addBtn.disabled).toBe(true);
    expect(screen.getByText(/로그인하면 선택한 트랙/u)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders Hangul-free English copy in the Flow Music 16-cue deck when locale is en", () => {
    useI18n.setState({ lang: "en" });
    renderPanel();
    const deck = screen.getByTestId("flow-music-cue-deck");
    fireEvent.click(screen.getByTestId("flow-cue-audition-btn"));
    expect(deck.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(screen.getByTestId("flow-library-tab-vocal"));
    expect(deck.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(screen.getByTestId("flow-library-tab-stingers"));
    expect(deck.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(screen.getByTestId("flow-library-tab-stems"));
    expect(deck.textContent).not.toMatch(/[가-힣]/u);
  });

  it("auditions and imports Vocal OST 12 and Stingers/Ambience 12 through importFlowCue with captions tracks", async () => {
    const mp3Buffer = createValidMp3Buffer();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => mp3Buffer,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const { container, onImport } = renderPanel();

    // Vocal OST 12 tab
    fireEvent.click(screen.getByTestId("flow-library-tab-vocal"));
    expect(within(screen.getByTestId("flow-vocal-list")).getAllByRole("listitem")).toHaveLength(
      FLOW_VOCAL_OST_12.length,
    );
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("flow-vocal-option-tokyo-twilight-op"));
    fireEvent.click(screen.getByTestId("flow-cue-audition-btn"));
    const vocalAudio = screen.getByTestId("flow-cue-audition-audio") as HTMLAudioElement;
    expect(vocalAudio.getAttribute("src")).toBe("/audio/flow-vocal-ost/tokyo-twilight-op.mp3");
    expect(vocalAudio.getAttribute("preload")).toBe("none");
    expect(vocalAudio.querySelector("track")?.getAttribute("kind")).toBe("captions");

    fireEvent.click(screen.getByTestId("flow-cue-add-btn"));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith("/audio/flow-vocal-ost/tokyo-twilight-op.mp3");
    expect(onImport.mock.calls[0]?.[0]?.metadata.brief.vocals).toBe(true);
    expect(onImport.mock.calls[0]?.[0]?.metadata.brief.seconds).toBe(45);
    expect(onImport.mock.calls[0]?.[0]?.metadata.brief.lyricsLanguage).toBe("ja");

    // Stingers & Ambience 12 tab (unmounts open audio cleanly on tab switch)
    fireEvent.click(screen.getByTestId("flow-library-tab-stingers"));
    expect(container.querySelector("audio")).toBeNull();
    expect(within(screen.getByTestId("flow-stinger-list")).getAllByRole("listitem")).toHaveLength(
      FLOW_STINGERS_12.length,
    );

    fireEvent.click(screen.getByTestId("flow-stinger-filter-stinger"));
    expect(within(screen.getByTestId("flow-stinger-list")).getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(screen.getByTestId("flow-stinger-option-quest-clear-fanfare"));
    fireEvent.click(screen.getByTestId("flow-cue-add-btn"));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(2));
    expect(fetchMock).toHaveBeenCalledWith("/audio/flow-stingers/quest-clear-fanfare.mp3");
    expect(onImport.mock.calls[1]?.[0]?.metadata.brief.seconds).toBe(15);
    expect(onImport.mock.calls[1]?.[0]?.metadata.brief.vocals).toBe(false);

    // 4-Stem Mixer tab
    fireEvent.click(screen.getByTestId("flow-library-tab-stems"));
    expect(screen.getByTestId("flow-stem-mixer-deck")).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
  });
});
