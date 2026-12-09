// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  loadSiteOstManifest,
  parseSiteBgmManifest,
  readSiteBgmPreferences,
  resolveSiteBgmExperience,
  resolveSiteOstTrackIndex,
  writeSiteBgmExpanded,
  writeSiteBgmFollowRoute,
  writeSiteBgmIntensity,
  writeSiteBgmStyle,
  writeSiteBgmVocals,
  type SiteOstTrack,
} from "./site-background-music";

function originalTrack(overrides: Partial<SiteOstTrack> = {}): SiteOstTrack {
  return {
    id: "draw-your-world-vocal",
    src: "/audio/original/draw-your-world-vocal.mp3",
    title: "Draw Your World",
    artist: "ToonStudio Original",
    role: "opening",
    origin: "original",
    vocalMode: "vocal",
    language: "ko",
    summary: "툰스튜디오 오리지널 오프닝",
    license: "Eleven Music original generation; commercial use subject to reviewed Music Terms",
    creditUrl: "https://elevenlabs.io/eleven-music-model-specific-terms",
    profiles: ["animation", "cinematic"],
    intensity: "epic",
    durationMs: 210_000,
    bpm: 154,
    provider: "elevenlabs",
    model: "music_v2_5",
    sha256: "a".repeat(64),
    generatedAt: "2026-09-18T00:00:00.000Z",
    provenance: "c2pa-requested",
    c2paRequested: true,
    status: "published",
    songId: "song_123",
    ...overrides,
  };
}

describe("site background music policy", () => {
  beforeEach(() => localStorage.clear());

  it.each([
    ["/", "home", "pop"],
    ["/studio/projects", "creator", "atelier_focus"],
    ["/story-lab", "story", "worldbuilding"],
    ["/production/projects/project-1/episodes", "production", "synthwave"],
    ["/discover", "discovery", "library_night"],
    ["/titles/romance-1", "catalog", "worldbuilding"],
    ["/ranking", "trends", "citypop"],
    ["/community", "community", "slice_of_life"],
    ["/market", "market", "funky"],
    ["/learn/basics", "learning", "library_night"],
    ["/fortune", "fortune", "mystery_noir"],
    ["/studio/assets/characters/new", "romance", "royal_waltz"],
    ["/studio/bg3d", "story", "worldbuilding"],
    ["/studio/assets", "market", "funky"],
    ["/about", "healing", "healing_walk"],
    ["/showcase/challenges", "playful", "happy"],
    ["/studio/p/project-1/story", "story", "worldbuilding"],
    ["/studio/p/project-1/production", "production", "synthwave"],
    ["/studio/p/project-1/assets", "market", "funky"],
  ])("maps %s to %s / %s", (pathname, id, moodId) => {
    expect(resolveSiteBgmExperience(pathname)).toMatchObject({ id, moodId, suspended: false });
  });

  it.each([
    "/studio/assets/audio",
    "/studio/animatic",
    "/studio/promo",
    "/studio/spatial",
    "/studio/live",
    "/create/promo",
    "/showcase/promo",
    "/read/spatial",
    "/play/roulette",
    "/messages",
    "/admin",
    "/auth/login",
    "/account",
    "/studio/space",
    "/studio/p/project-1/space",
    "/home",
    "/hub",
    "/team/people",
    "/product-tour",
    "/brand-film",
    "/about/technology/videos",
    "/about/technology/deck",
  ])("suspends global music on audio-conflicting route %s", (pathname) => {
    const experience = resolveSiteBgmExperience(pathname);
    expect(experience.suspended).toBe(true);
    expect(experience.suspensionReason.length).toBeGreaterThan(10);
  });

  it("uses style, intensity and vocal preference when selecting an original", () => {
    const experience = resolveSiteBgmExperience("/");
    const tracks = [
      originalTrack({ id: "opening-instrumental", src: "/audio/original/opening-instrumental.mp3", vocalMode: "instrumental", profiles: ["cinematic"], intensity: "normal" }),
      originalTrack({ id: "opening-vocal", src: "/audio/original/opening-vocal.mp3", vocalMode: "vocal", profiles: ["animation"], intensity: "epic" }),
      originalTrack({ id: "ending-vocal", src: "/audio/original/ending-vocal.mp3", role: "ending", vocalMode: "vocal", profiles: ["animation"], intensity: "epic" }),
    ];
    expect(resolveSiteOstTrackIndex(tracks, experience, { style: "animation", intensity: "epic", vocals: "vocal" })).toBe(1);
    expect(resolveSiteOstTrackIndex(tracks, experience, { style: "cinematic", intensity: "normal", vocals: "instrumental" })).toBe(0);
  });

  it("prefers instrumental music automatically on long-form creator routes", () => {
    const experience = resolveSiteBgmExperience("/studio/projects");
    const tracks = [
      originalTrack({ id: "creator-vocal", src: "/audio/original/creator-vocal.mp3", role: "creator", vocalMode: "vocal", profiles: ["webtoon"], intensity: "normal" }),
      originalTrack({ id: "creator-instrumental", src: "/audio/original/creator-instrumental.mp3", role: "creator", vocalMode: "instrumental", profiles: ["webtoon"], intensity: "normal" }),
    ];
    expect(resolveSiteOstTrackIndex(tracks, experience)).toBe(1);
  });

  it("persists adaptive OST preferences", () => {
    expect(readSiteBgmPreferences()).toEqual({
      followRoute: true,
      expanded: false,
      style: "auto",
      intensity: "normal",
      vocals: "auto",
    });
    writeSiteBgmFollowRoute(false);
    writeSiteBgmExpanded(true);
    writeSiteBgmStyle("cinematic");
    writeSiteBgmIntensity("epic");
    writeSiteBgmVocals("instrumental");
    expect(readSiteBgmPreferences()).toEqual({
      followRoute: false,
      expanded: true,
      style: "cinematic",
      intensity: "epic",
      vocals: "instrumental",
    });
  });

  it("accepts only reviewed original assets with production provenance", () => {
    const good = originalTrack();
    const aceStep = originalTrack({
      id: "ace-step-original",
      src: "/audio/original/ace-step-original.mp3",
      provider: "ace-step",
      model: "acestep-v15-turbo",
      provenance: "local-generation-recorded",
      c2paRequested: undefined,
      generatorRevision: "b".repeat(40),
      songId: undefined,
    });
    const tracks = parseSiteBgmManifest({
      tracks: [
        good,
        aceStep,
        { ...good, id: "legacy-ref", src: "/audio/legacy.mp3", origin: "licensed-reference" },
        { ...good, id: "external", src: "https://untrusted.example/theme.mp3" },
        { ...good, id: "missing-integrity", sha256: "bad" },
        { ...good, id: "not-c2pa", c2paRequested: false },
        { ...aceStep, id: "missing-revision", generatorRevision: "bad" },
        { ...good, id: "draft", status: "draft" },
      ],
    });
    expect(tracks).toEqual([good, aceStep]);
  });
});

describe("사이트 OST 목록 요청 수명", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("호출 직후 폐기된 작업은 목록 요청을 보내지 않는다", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const reason = new DOMException("음악 화면이 닫혔어요.", "AbortError");
    const pending = loadSiteOstManifest(controller.signal);
    controller.abort(reason);

    await expect(pending).rejects.toBe(reason);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("유효한 작업은 목록을 한 번 요청하고 검수된 곡을 반환한다", async () => {
    const track = originalTrack();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ tracks: [track] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const pending = loadSiteOstManifest(controller.signal);

    expect(fetchMock).not.toHaveBeenCalled();
    await expect(pending).resolves.toEqual([track]);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/audio/playlist.json?catalog=prism-awakening-20260921", {
      signal: controller.signal, headers: { Accept: "application/json" }, cache: "no-cache",
    });
  });

  it("실제로 시작한 요청에도 같은 취소 신호를 전달한다", async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) { reject(new Error("취소 신호가 전달되지 않았어요.")); return; }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const reason = new DOMException("진행 중인 목록 요청을 취소했어요.", "AbortError");
    const pending = loadSiteOstManifest(controller.signal);
    const rejected = expect(pending).rejects.toBe(reason);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    controller.abort(reason);
    await rejected;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("오프라인에서는 보내지 않고 재연결 후 같은 작업을 실행한다", async () => {
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const track = originalTrack();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ tracks: [track] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const pending = loadSiteOstManifest(new AbortController().signal);

    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await expect(pending).resolves.toEqual([track]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("HTTP 오류를 성공이나 자동 재시도로 바꾸지 않는다", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(loadSiteOstManifest()).rejects.toThrow("사이트 OST 목록을 불러오지 못했어요.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("온라인 상태의 전송 오류는 원래 오류로 반환한다", async () => {
    const cause = new TypeError("Failed to fetch");
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(cause);
    vi.stubGlobal("fetch", fetchMock);

    await expect(loadSiteOstManifest()).rejects.toBe(cause);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
