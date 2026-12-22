// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLOW_MUSIC_16_CUES } from "@/shared/audio/flow-music-cue-catalog";
import { FLOW_STINGERS_12, FLOW_VOCAL_OST_12 } from "@/shared/audio/flow-music-suite-catalog";
import { STUDIO_AUDIOVISUAL_PRESETS_6 } from "@/shared/audio/studio-audiovisual-packs";
import { useI18n } from "@/shared/lib/i18n";

import { defaultMusicBrief } from "@toonstudio/contracts/studio-music";

import { importFlowSound } from "./import-flow-sound";
import { findSoundShelf, searchSounds, SOUND_SHELVES } from "./music-sound-shelf";
import type { FlowImportableItem } from "./flow-sound-brief";
import { MusicListeningRoom } from "./MusicListeningRoom";

const initialLang = useI18n.getState().lang;
const HANGUL = /[\uAC00-\uD7A3]/u;
const BANNED = /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|하는 것을 가능하게|직관적인 경험을 제공/u;
const play = vi.fn(async () => undefined);
const pause = vi.fn();

function mp3(): ArrayBuffer {
  return new Uint8Array([73, 68, 51, ...Array<number>(61).fill(0)]).buffer;
}

function renderRoom(overrides?: Partial<Parameters<typeof MusicListeningRoom>[0]>) {
  const onKeep = vi.fn();
  const onMake = vi.fn();
  const view = render(
    <MemoryRouter>
      <MusicListeningRoom more={[]} onMake={onMake} onKeep={onKeep} keepingId={null} keepBlocked="" keepDisabled={false} {...overrides} />
    </MemoryRouter>,
  );
  return { ...view, onKeep, onMake };
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(name) }), { key: "Enter" });
}
function pickShelf(name: RegExp) {
  openMenu("소리 갈래 고르기");
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}
const tiles = (group: string) => within(screen.getByRole("group", { name: group })).getAllByRole("button");
const audio = () => screen.getByTestId("sound-audio") as HTMLAudioElement;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  play.mockClear();
  pause.mockClear();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("소리 자료실 갈래", () => {
  it("내장 소리를 하나도 빠뜨리지 않고 갈래에 담는다", () => {
    const count = Object.fromEntries(SOUND_SHELVES.map((shelf) => [shelf.id, shelf.count]));
    expect(count.music).toBe(FLOW_MUSIC_16_CUES.length);
    expect(count.trailer).toBe(FLOW_MUSIC_16_CUES.filter((cue) => cue.promoFriendly).length);
    expect(count.scene).toBe(FLOW_MUSIC_16_CUES.filter((cue) => !cue.promoFriendly).length);
    expect(count.song).toBe(FLOW_VOCAL_OST_12.length);
    expect((count.effect ?? 0) + (count.place ?? 0)).toBe(FLOW_STINGERS_12.length);
    expect(count.directing).toBe(STUDIO_AUDIOVISUAL_PRESETS_6.length);
    expect(count.stems).toBe(4);
  });

  it("소리마다 자기 짧은 이름이 있고 원래 제목으로도 찾을 수 있다", () => {
    for (const shelf of SOUND_SHELVES) {
      const names = shelf.items.map((item) => item.short.ko);
      expect(new Set(names).size).toBe(names.length);
      for (const item of shelf.items) {
        expect(item.short.ko.length).toBeLessThanOrEqual(6);
        expect(searchSounds(item.title.ko)).toContain(item);
      }
    }
    expect(searchSounds("  ")).toHaveLength(0);
  });
});

describe("MusicListeningRoom", () => {
  it("처음에는 소리·네트워크·저장을 건드리지 않고, 나머지는 더 보기로 편다", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { container } = renderRoom();

    expect(container.querySelector("audio, video")).toBeNull();
    expect(tiles("모든 음악")).toHaveLength(8);
    press("8개 더");
    expect(tiles("모든 음악")).toHaveLength(FLOW_MUSIC_16_CUES.length);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(container.textContent).not.toMatch(BANNED);
  });

  it("그림을 누르면 그 소리가 나고, 다시 누르면 멈추고, 다른 그림은 이어서 재생한다", () => {
    const { container } = renderRoom();
    press(/^왈츠/u);
    expect(audio().getAttribute("src")).toBe("/audio/flow-cues/rofan-waltz.mp3");
    expect(audio().getAttribute("preload")).toBe("none");
    expect(audio().hasAttribute("controls")).toBe(true);
    expect(audio().querySelector("track")?.getAttribute("kind")).toBe("captions");
    expect(play).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^왈츠/u }).getAttribute("aria-pressed")).toBe("true");

    press(/^추격/u);
    expect(audio().getAttribute("src")).toBe("/audio/flow-cues/cyber-chase.mp3");
    press(/^추격/u);
    expect(pause).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "들어 보기" })).toBeTruthy();

    press("재생기 닫기");
    expect(container.querySelector("audio")).toBeNull();
  });

  it("큰 단추 하나로 듣고 멈추며, 재생하지 못하면 알린다", () => {
    renderRoom();
    press("들어 보기");
    expect(audio().getAttribute("src")).toBe(FLOW_MUSIC_16_CUES[0]?.src);
    press("멈추기");
    expect(pause).toHaveBeenCalled();
    fireEvent.error(audio());
    expect(screen.getByRole("alert").textContent).toContain("재생하지 못했어요");
  });

  it("갈래를 바꾸거나 이름으로 찾는다", async () => {
    renderRoom();
    pickShelf(/^노래/u);
    press("4개 더");
    expect(tiles("노래")).toHaveLength(FLOW_VOCAL_OST_12.length);
    pickShelf(/^효과음/u);
    expect(tiles("효과음")).toHaveLength(6);
    pickShelf(/^예고편/u);
    expect(tiles("예고편 음악")).toHaveLength(findSoundShelf("trailer").count);

    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitem", { name: "소리 찾기" }));
    fireEvent.change(await screen.findByRole("searchbox", { name: "소리 찾기" }), { target: { value: "펠트 피아노" } });
    expect(tiles("찾은 소리")).toHaveLength(searchSounds("펠트 피아노").length);
    fireEvent.change(screen.getByRole("searchbox", { name: "소리 찾기" }), { target: { value: "없는 소리" } });
    expect(screen.getByText("맞는 소리가 없어요")).toBeTruthy();
  });

  it("고른 소리를 담고, 담을 수 없으면 까닭을 보인다", () => {
    const { onKeep, unmount } = renderRoom();
    press(/^무협 대결/u);
    press("담기");
    expect(onKeep).toHaveBeenCalledWith(expect.objectContaining({ kind: "cue", data: expect.objectContaining({ id: "murim-duel" }) }));
    unmount();

    const guest = renderRoom({ keepBlocked: "로그인하면 내 음악에 담을 수 있어요." });
    press(/^무협 대결/u);
    expect(screen.getByRole("button", { name: "담기" })).toHaveProperty("disabled", true);
    expect(screen.getByText("로그인하면 내 음악에 담을 수 있어요.")).toBeTruthy();
    press("담기");
    expect(guest.onKeep).not.toHaveBeenCalled();
  });

  it("연출 소리는 대사에 맞춰 -9 dB로 낮추고 영상도 눌렀을 때만 연다", () => {
    const { container } = renderRoom();
    pickShelf(/^연출 소리/u);
    press(/^다가가기/u);
    expect(audio().volume).toBeCloseTo(1, 2);
    openMenu("소리 조절");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "대사와 함께 듣기" }));
    expect(audio().volume).toBeCloseTo(0.35, 2);
    expect(screen.getByTestId("sound-duck-readout").textContent).toContain("-9 dB");

    expect(container.querySelector("video")).toBeNull();
    openMenu("소리 조절");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "영상 보기" }));
    const video = screen.getByTestId("sound-video") as HTMLVideoElement;
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.querySelector("track")?.getAttribute("kind")).toBe("captions");

    openMenu("소리 조절");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "소리 정보" }));
    expect(screen.getByTestId("sound-details").children.length).toBe(3);
    press(/^노을빛/u);
    expect(container.querySelector("video")).toBeNull();
  });

  it("악기별 듣기에서는 켜 둔 소리를 끄고 섞는 판만 보인다", () => {
    const { container } = renderRoom();
    press("들어 보기");
    pickShelf(/^악기별 듣기/u);
    expect(screen.getByTestId("flow-stem-mixer-deck")).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
    expect(screen.queryByRole("button", { name: "들어 보기" })).toBeNull();
  });

  it("영어 화면에 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderRoom();
    for (const shelf of SOUND_SHELVES) {
      fireEvent.keyDown(screen.getByRole("button", { name: /Choose a kind of sound$/u }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: `${shelf.en} ${shelf.count}` }));
      if (shelf.items[0]) fireEvent.click(screen.getByRole("group", { name: shelf.en }).querySelector("button")!);
      expect(container.textContent).not.toMatch(HANGUL);
      for (const el of container.querySelectorAll("[aria-label], img[alt], track")) {
        expect(`${el.getAttribute("aria-label") ?? ""}${el.getAttribute("alt") ?? ""}${el.getAttribute("label") ?? ""}`).not.toMatch(HANGUL);
      }
    }
  });
});

describe("importFlowSound", () => {
  const base = { ...defaultMusicBrief(), title: "나의 첫 오리지널 OST", scene: "", vocals: true, lyrics: "", workId: "work-a", episodeId: "ep-1", rightsConfirmed: false };
  const source = (id: string) => SOUND_SHELVES.flatMap((shelf) => shelf.items).find((item) => item.key.endsWith(`:${id}`))!.source as FlowImportableItem;

  it("고른 MP3만 받아 검사하고 작품·회차를 이어 준다", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => mp3() }));
    vi.stubGlobal("fetch", fetchMock);
    const track = await importFlowSound(source("murim-duel"), base, "owner-a", true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/audio/flow-cues/murim-duel.mp3");
    expect(track.audio.type).toBe("audio/mpeg");
    expect(track.ownerId).toBe("owner-a");
    expect(track.metadata.source).toBe("imported");
    expect(track.metadata.format).toBe("mp3_external");
    expect(track.metadata.sourceFilename).toBe("murim-duel.mp3");
    expect(track.metadata.sha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(track.metadata.brief).toMatchObject({ vocals: false, workId: "work-a", episodeId: "ep-1", rightsConfirmed: true });
  });

  it("노래와 효과음도 길이·언어를 맞춰 담는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => mp3() })));
    const song = await importFlowSound(source("tokyo-twilight-op"), base, "owner-a", true);
    expect(song.metadata.brief).toMatchObject({ vocals: true, seconds: 45, lyricsLanguage: "ja" });
    const sting = await importFlowSound(source("quest-clear-fanfare"), base, "owner-a", true);
    expect(sting.metadata.brief).toMatchObject({ vocals: false, seconds: 15 });
  });

  it("끊긴 연결과 서버 오류를 구분해 알린다", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) }));
    await expect(importFlowSound(source("murim-duel"), base, "owner-a", true)).rejects.toThrow(/오프라인|네트워크/u);
    await expect(importFlowSound(source("murim-duel"), base, "owner-a", true)).rejects.toThrow("HTTP 503");
  });
});
