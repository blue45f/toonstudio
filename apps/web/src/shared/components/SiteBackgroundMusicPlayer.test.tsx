// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { SiteBackgroundMusicPlayer } from "./SiteBackgroundMusicPlayer";

import { requestSiteOstPanelOpen, requestSiteOstPanelToggle } from "@/shared/lib/site-background-music";

const mocks = vi.hoisted(() => ({
  moodId: "pop",
  enabled: false,
  muted: false,
  setEnabled: vi.fn(),
  setMood: vi.fn(),
  setVolume: vi.fn(),
  next: vi.fn(),
  register: vi.fn(),
  resumeAudio: vi.fn().mockResolvedValue(undefined),
  suspend: vi.fn(),
  resumeContext: vi.fn(),
  setMuted: vi.fn(),
}));

vi.mock("@/shared/fx", () => ({
  registerBgmPlaylist: mocks.register,
  isBgmEnabled: () => mocks.enabled,
  resumeAudio: mocks.resumeAudio,
  suspendBgmForContext: mocks.suspend,
  resumeBgmForContext: mocks.resumeContext,
  setMuted: mocks.setMuted,
  useClickSfx: vi.fn(),
  useAmbientBgm: () => ({
    enabled: mocks.enabled,
    mood: "",
    moodId: mocks.moodId,
    artist: "",
    creditUrl: "",
    volume: 0.48,
    presets: [],
    toggle: vi.fn(),
    setEnabled: mocks.setEnabled,
    next: mocks.next,
    setMood: mocks.setMood,
    setVolume: mocks.setVolume,
  }),
  useAudioState: () => ({
    sfxEnabled: true,
    bgmEnabled: mocks.enabled,
    muted: mocks.muted,
    volume: 0.55,
    bgmVolume: 0.48,
    currentMood: "",
    currentMoodId: "pop",
    currentTrackArtist: "",
    currentTrackCreditUrl: "",
  }),
}));

// 경로 분류는 앱 경로표(app-routes)를 통째로 불러오므로 여기서는 결과만 고정한다.
// 404가 보호 화면으로 분류되는 사실 자체는 spatial-campus 경로 범위 시험이 맡는다.
vi.mock("@/app/spatial-campus/campus-route-adapter", () => ({
  resolveCampusLocation: (pathname: string) => (pathname === "/zz-not-here" ? { surface: "protected" } : null),
}));

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
  useT: () => (key: string) => key,
}));

// Metadata only: this fixture does not claim that an audio master exists or is approved for release.
const APPROVED_TRACK_FIXTURE = {
  id: "fixture-original-opening",
  src: "/audio/original/fixture-original-opening.mp3",
  title: "Fixture original opening",
  artist: "ToonStudio test fixture",
  role: "opening",
  origin: "original",
  vocalMode: "vocal",
  language: "ko",
  summary: "Deterministic metadata fixture for the approved-catalog UI path.",
  license: "Test fixture only; no media is published by this test.",
  creditUrl: "https://example.invalid/toonstudio-ost-fixture",
  profiles: ["animation", "citypop"],
  intensity: "normal",
  durationMs: 210_000,
  bpm: 128,
  provider: "elevenlabs",
  model: "music_v2_5",
  sha256: "a".repeat(64),
  generatedAt: "2026-09-18T00:00:00.000Z",
  provenance: "c2pa-requested",
  c2paRequested: true,
  status: "published",
} as const;

function mockManifest(tracks: readonly unknown[] = [APPROVED_TRACK_FIXTURE]) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ tracks }),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderAt(pathname: string, suspended = false) {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <SiteBackgroundMusicPlayer suspended={suspended} />
    </MemoryRouter>,
  );
}

/**
 * 공유 CI·개발 머신은 CPU 가 몇 배로 밀릴 수 있어 기본 1초 대기는 렌더 한 번에도 모자랄 수 있다.
 * 조건이 맞으면 곧바로 돌아오므로 통과하는 테스트는 느려지지 않고, 상한만 넉넉히 둔다.
 */
const SLOW_MACHINE = { timeout: 10_000 } as const;

/** 제스처 잠금 해제 리스너(pointerdown)가 window 에 붙은 횟수를 세는 감시자. 렌더 전에 만든다. */
function watchGestureListeners() {
  const add = vi.spyOn(window, "addEventListener");
  return () => add.mock.calls.filter(([type]) => (type as string) === "pointerdown").length;
}

/**
 * 목록이 불러와져 재생 버튼이 켜지고(렌더 반영) 제스처 리스너가 붙을(effect 반영) 때까지 기다린다.
 * `registerBgmPlaylist` 호출은 React 가 상태를 반영하기 전에 일어나므로, 부하가 큰 환경에서는 그 신호만 보고
 * 제스처를 보내면 버튼이 아직 꺼져 있거나 리스너가 붙기 전일 수 있다. 상태 반영의 결과를 직접 관찰한다.
 */
async function catalogueReady(gestureListeners?: () => number) {
  await waitFor(() => expect(mocks.register).toHaveBeenCalled(), SLOW_MACHINE);
  await waitFor(() => {
    const play = screen.getByRole("button", { name: /^OST (재생|일시정지)$/u }) as HTMLButtonElement;
    expect(play.disabled).toBe(false);
  }, SLOW_MACHINE);
  if (gestureListeners) await waitFor(() => expect(gestureListeners()).toBeGreaterThan(0), SLOW_MACHINE);
}

/**
 * 떠 있는 음악 알약은 스스로 뜨지 않는다. 더보기·전체 메뉴의 '배경 음악'(명시적 열기)으로 패널을 연다.
 * 이미 열려 있으면 그대로 둔다.
 */
async function expandPlayer() {
  act(() => requestSiteOstPanelOpen());
  await screen.findByRole("button", { name: "OST 플레이어 접기" }, SLOW_MACHINE);
}

const catalogueLoaded = () => waitFor(() => expect(mocks.register).toHaveBeenCalled(), SLOW_MACHINE);

describe("SiteBackgroundMusicPlayer", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mocks.moodId = "pop";
    mocks.enabled = false;
    mocks.muted = false;
    mocks.setEnabled.mockImplementation((value: boolean) => { mocks.enabled = value; });
    // clearAllMocks 는 쓰이지 않은 mockImplementationOnce 를 지우지 않아 앞 테스트의 실패가 뒤로 번진다.
    mocks.resumeAudio.mockReset();
    mocks.resumeAudio.mockResolvedValue(undefined);
    mockManifest();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("오프라인 첫 진입에서 재생 설정을 보존하고 복구 후 게시 목록을 한 번 읽는다", async () => {
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const fetch = mockManifest();
    mocks.enabled = true;
    const previous = renderAt("/studio");
    previous.unmount();
    renderAt("/studio");
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(false);
    online.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(mocks.register).toHaveBeenCalled(), SLOW_MACHINE);
    expect(fetch).toHaveBeenCalledOnce();
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(false);
    expect(mocks.resumeAudio).not.toHaveBeenCalled();
  });

  it("목록 요청 중 실제로 연결이 끊기면 재생 설정을 보존하고 다음 연결에서 재개한다", async () => {
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    const fetch = mockManifest();
    fetch.mockImplementationOnce(async () => {
      online.mockReturnValue(false);
      throw new TypeError("Failed to fetch");
    });
    mocks.enabled = true;
    renderAt("/studio");
    await act(async () => {});
    expect(fetch).toHaveBeenCalledOnce();
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(false);
    online.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(mocks.register).toHaveBeenCalled(), SLOW_MACHINE);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(false);
  });

  it.each(["/zz-not-here", "/ranking", "/"])("%s에서 재생 중이 아니면 떠 있는 알약을 스스로 그리지 않고, '배경 음악'으로 열면 그린다", async (pathname) => {
    renderAt(pathname);
    await catalogueLoaded();
    await act(async () => {});
    expect(screen.queryByTestId("site-background-music-player")).toBeNull();
    await expandPlayer();
    expect(screen.getByTestId("site-background-music-player")).toBeTruthy();
    // 접으면 다시 사라진다(재생 중이 아니므로).
    fireEvent.click(screen.getByRole("button", { name: "OST 플레이어 접기" }));
    await waitFor(() => expect(screen.queryByTestId("site-background-music-player")).toBeNull());
  });

  it("재생 중이면 헤더가 없는 보호 화면(404)에서도 알약을 그려 멈출 수 있게 한다", async () => {
    mocks.enabled = true;
    renderAt("/zz-not-here");
    await waitFor(() => expect(screen.getByTestId("site-background-music-player")).toBeTruthy(), SLOW_MACHINE);
    expect(screen.getByRole("button", { name: "OST 일시정지" })).toBeTruthy();
  });

  it("게시된 음악이 켜지고 음소거되지 않았을 때만 공통 메뉴에 설정 켜짐을 알린다", async () => {
    const view = renderAt("/ranking");
    await expandPlayer();
    await catalogueReady();
    const player = screen.getByTestId("site-background-music-player");
    expect(player.hasAttribute("data-site-ost-enabled")).toBe(false);
    mocks.enabled = true;
    view.rerender(<MemoryRouter initialEntries={["/ranking"]}><SiteBackgroundMusicPlayer /></MemoryRouter>);
    expect(player.getAttribute("data-site-ost-enabled")).toBe("true");
    mocks.muted = true;
    view.rerender(<MemoryRouter initialEntries={["/ranking"]}><SiteBackgroundMusicPlayer /></MemoryRouter>);
    expect(player.hasAttribute("data-site-ost-enabled")).toBe(false);
    mocks.muted = false;
    mocks.enabled = false;
    view.rerender(<MemoryRouter initialEntries={["/ranking"]}><SiteBackgroundMusicPlayer /></MemoryRouter>);
    expect(player.hasAttribute("data-site-ost-enabled")).toBe(false);
  });

  it("알려진 재생 오류가 남아 있으면 설정 값이 켜져도 헤더에 켜짐 힌트를 표시하지 않는다", async () => {
    mocks.resumeAudio.mockRejectedValueOnce(new Error("local playback unavailable"));
    const view = renderAt("/ranking");
    await expandPlayer();
    await catalogueReady();
    fireEvent.click(screen.getByRole("button", { name: "음악 재생" }));
    await screen.findByText("음악 재생을 시작하지 못했어요. 재생 버튼을 다시 눌러 주세요.");
    // opt-in 복원과 오류 상태가 함께 남아도 성공/재생으로 해석하지 않는다.
    mocks.enabled = true;
    view.rerender(<MemoryRouter initialEntries={["/ranking"]}><SiteBackgroundMusicPlayer /></MemoryRouter>);
    expect(screen.getByTestId("site-background-music-player").hasAttribute("data-site-ost-enabled")).toBe(false);
    expect(screen.getByRole("button", { name: "잠시 멈춤" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "OST 음량" })).toBeTruthy();
  });

  it("selects the route theme and starts only after an explicit play gesture", async () => {
    renderAt("/ranking");
    expect(screen.queryByTestId("site-background-music-player")).toBeNull();
    expect(mocks.resumeAudio).not.toHaveBeenCalled();

    await expandPlayer();
    expect((await screen.findAllByText("네온 스크롤")).length).toBeGreaterThan(0);
    await waitFor(() => expect(mocks.setMood).toHaveBeenCalledWith("playlist:0"));

    const play = screen.getByRole("button", { name: "OST 재생" }) as HTMLButtonElement;
    await waitFor(() => expect(play.disabled).toBe(false));
    fireEvent.click(play);
    await waitFor(() => {
      expect(mocks.resumeAudio).toHaveBeenCalledTimes(1);
      expect(mocks.setEnabled).toHaveBeenCalledWith(true);
    });
  });

  it("keeps both compact controls at the 44px touch-target minimum", async () => {
    renderAt("/");
    await expandPlayer();
    expect((await screen.findAllByText("툰스튜디오 오프닝")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "OST 재생" }).className).toContain("size-11");
    expect(screen.getByRole("button", { name: /오리지널 애니·웹툰 OST/u }).className).toContain("min-h-11");
  });

  it("멈춤 상태의 알약은 아이콘 크기로 접혀 본문을 덜 가리고, 곡 정보는 화면 읽기 전용으로 남는다", async () => {
    renderAt("/");
    await expandPlayer();
    expect((await screen.findAllByText("툰스튜디오 오프닝")).length).toBeGreaterThan(0);
    const pill = document.querySelector("[data-site-ost-pill]");
    expect(pill?.getAttribute("data-site-ost-pill-compact")).toBe("true");
    // 접근 가능한 이름은 유지되어 펼치기 버튼을 그대로 찾을 수 있다.
    expect(screen.getByRole("button", { name: /오리지널 애니·웹툰 OST/u })).toBeTruthy();
  });

  it("재생 중인 알약은 곡 정보를 펼친 형태로 보여 준다", async () => {
    mocks.enabled = true;
    renderAt("/");
    expect(await screen.findByText("툰스튜디오 오프닝")).toBeTruthy();
    await waitFor(() => expect(document.querySelector("[data-site-ost-pill]")?.getAttribute("data-site-ost-pill-compact")).toBeNull());
  });

  it("lets the listener override page following, style and dedicated BGM volume", async () => {
    renderAt("/ranking");
    await expandPlayer();
    expect((await screen.findAllByText("네온 스크롤")).length).toBeGreaterThan(0);

    const more = document.querySelector<HTMLDetailsElement>("[data-site-ost-more]");
    expect(more?.open, "자세한 설정은 더보기를 눌러야 나온다").toBe(false);
    if (more) more.open = true;
    fireEvent.click(screen.getByRole("checkbox", { name: /페이지 역할에 맞춰/u }));
    expect(localStorage.getItem("ts_site_bgm_follow_route")).toBe("0");

    fireEvent.change(screen.getByLabelText("OST 스타일"), { target: { value: "cinematic" } });
    expect(localStorage.getItem("ts_site_bgm_style")).toBe("cinematic");

    fireEvent.change(screen.getByLabelText("OST 음량"), { target: { value: "0.7" } });
    expect(mocks.setVolume).toHaveBeenCalledWith(0.7);
  });

  it("앞에는 곡·이전·재생·다음·음량만 두고, 이전을 누르면 앞 곡으로 가며 화면별 자동 전환을 끈다", async () => {
    renderAt("/ranking");
    await expandPlayer();
    await waitFor(() => expect((screen.getByRole("button", { name: "이전 OST" }) as HTMLButtonElement).disabled).toBe(false), SLOW_MACHINE);
    const panel = document.querySelector<HTMLElement>("[data-site-ost-panel]");
    const front = [...(panel?.querySelectorAll("button, input, select, a, summary") ?? [])]
      .filter((element) => !element.closest("details") || element.tagName === "SUMMARY");
    expect(front.map((element) => element.getAttribute("aria-label") ?? element.textContent)).toEqual([
      "OST 플레이어 접기", "이전 OST", "음악 재생", "다음 OST", "전체 음소거", "OST 음량", "더보기",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "이전 OST" }));
    expect(mocks.setMood).toHaveBeenLastCalledWith(expect.stringMatching(/^playlist:\d+$/u));
    expect(localStorage.getItem("ts_site_bgm_follow_route")).toBe("0");
  });

  it("registers only parser-approved same-origin metadata and follows the route role", async () => {
    const fetchMock = mockManifest([APPROVED_TRACK_FIXTURE]);
    renderAt("/market");

    await waitFor(() => expect(mocks.register).toHaveBeenCalledWith([
      {
        url: "/audio/original/fixture-original-opening.mp3",
        label: "Fixture original opening",
        artist: "ToonStudio test fixture",
        creditUrl: "https://example.invalid/toonstudio-ost-fixture",
      },
    ]));
    await waitFor(() => expect(mocks.setMood).toHaveBeenCalledWith("playlist:0"));
    expect(fetchMock).toHaveBeenCalledWith("/audio/playlist.json?catalog=prism-awakening-20260921", expect.objectContaining({
      cache: "no-cache",
      headers: { Accept: "application/json" },
    }));
  });

  it("keeps playback unavailable when the reviewed release catalogue is empty", async () => {
    mockManifest([]);
    renderAt("/");
    await expandPlayer();

    expect((await screen.findAllByText("오리지널 OST 준비 중")).length).toBeGreaterThan(0);
    const play = screen.getByRole("button", { name: "OST 재생" }) as HTMLButtonElement;
    expect(play.disabled).toBe(true);
    fireEvent.click(play);
    expect(mocks.resumeAudio).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.register).toHaveBeenCalledWith([]));
    await waitFor(() => expect(mocks.setEnabled).toHaveBeenCalledWith(false));

    await expandPlayer();
    expect(await screen.findByText("검수 완료된 오리지널 OST가 아직 게시되지 않았어요.")).toBeTruthy();
  });

  it("fails closed when the same-origin catalogue is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    renderAt("/");
    await expandPlayer();

    expect(await screen.findByText("사이트 OST 목록을 불러오지 못했어요.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "OST 재생" }) as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.register).toHaveBeenCalledWith([]);
    expect(mocks.setEnabled).toHaveBeenCalledWith(false);

    mockManifest([APPROVED_TRACK_FIXTURE]);
    fireEvent.click(screen.getByRole("button", { name: "common.retry.short" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect((screen.getByRole("button", { name: "OST 재생" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("selects a new master without autoplay and disables page following", async () => {
    mockManifest([APPROVED_TRACK_FIXTURE, { ...APPROVED_TRACK_FIXTURE, id: "spectrum-breaker-vocal", title: "SPECTRUM BREAKER", src: "/audio/original/spectrum-breaker-vocal.mp3" }]);
    renderAt("/");
    await waitFor(() => expect(mocks.register).toHaveBeenCalled());
    await expandPlayer();
    fireEvent.change(screen.getByLabelText("OST 곡 선택"), { target: { value: "spectrum-breaker-vocal" } });
    expect(mocks.setMood).toHaveBeenLastCalledWith("playlist:1");
    expect(localStorage.getItem("ts_site_bgm_follow_route")).toBe("0");
    expect(mocks.resumeAudio).not.toHaveBeenCalled();
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(true);
    expect(screen.getByText("전체 OST · 2곡")).toBeTruthy();
  });

  it("shows actual ACE-Step provenance and same-origin download for the selected master", async () => {
    mocks.moodId = "playlist:0";
    mockManifest([{ ...APPROVED_TRACK_FIXTURE, provider: "ace-step", model: "acestep-v15-turbo", provenance: "local-generation-recorded", generatorRevision: "b".repeat(40), c2paRequested: undefined }]);
    renderAt("/");
    await waitFor(() => expect(mocks.register).toHaveBeenCalled());
    await expandPlayer();
    expect(screen.getByText(/ACE-Step 1.5 · Local generation recorded/u)).toBeTruthy();
    expect(screen.queryByText(/C2PA requested/u)).toBeNull();
    const link = screen.getByRole("link", { name: "현재 곡 MP3 저장" });
    expect(link.getAttribute("href")).toBe(APPROVED_TRACK_FIXTURE.src);
    expect(link.getAttribute("download")).toBe(`${APPROVED_TRACK_FIXTURE.id}.mp3`);
  });

  it("handles audio unlock rejection without claiming playback started", async () => {
    mocks.resumeAudio.mockRejectedValue(new Error("Blocked audio context"));
    renderAt("/");
    await expandPlayer();
    await catalogueReady();
    fireEvent.click(screen.getByRole("button", { name: "OST 재생" }));
    await expandPlayer();
    expect(await screen.findByText("음악 재생을 시작하지 못했어요. 재생 버튼을 다시 눌러 주세요.")).toBeTruthy();
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(true);
    expect(mocks.setEnabled).toHaveBeenCalledWith(false);
  });

  it("does not undo a user's pause when an older gesture finishes unlocking", async () => {
    mocks.enabled = true;
    let finish!: () => void;
    mocks.resumeAudio.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const gestureListeners = watchGestureListeners();
    renderAt("/");
    await catalogueReady(gestureListeners);
    fireEvent.pointerDown(window);
    expect(mocks.resumeAudio).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "OST 일시정지" }));
    expect(mocks.enabled).toBe(false);
    await act(async () => { finish(); });
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(true);
    expect(mocks.enabled).toBe(false);
  });

  it.each(["suspend", "unmount"])("discards a delayed play request after %s", async (exit) => {
    let finish!: () => void;
    mocks.resumeAudio.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const view = renderAt("/");
    await expandPlayer();
    await catalogueReady();
    fireEvent.click(screen.getByRole("button", { name: "OST 재생" }));
    expect(mocks.resumeAudio).toHaveBeenCalledTimes(1);
    if (exit === "unmount") view.unmount();
    else view.rerender(<MemoryRouter initialEntries={["/"]}><SiteBackgroundMusicPlayer suspended /></MemoryRouter>);
    await act(async () => { finish(); });
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(true);
  });

  it("retries a rejected restore unlock on a later gesture without changing opt-in", async () => {
    mocks.enabled = true;
    mocks.resumeAudio.mockRejectedValueOnce(new Error("Context temporarily unavailable"));
    const gestureListeners = watchGestureListeners();
    renderAt("/");
    await catalogueReady(gestureListeners);
    await act(async () => { fireEvent.pointerDown(window); });
    expect(mocks.setEnabled).not.toHaveBeenCalled();
    expect(mocks.enabled).toBe(true);
    await act(async () => { fireEvent.keyDown(window, { key: "Enter" }); });
    await waitFor(() => expect(mocks.resumeAudio).toHaveBeenCalledTimes(2), SLOW_MACHINE);
    await waitFor(() => expect(mocks.setEnabled).toHaveBeenCalledExactlyOnceWith(true), SLOW_MACHINE);
  });

  it("ignores a failed older play request after a newer request succeeded", async () => {
    let fail!: (error: Error) => void;
    mocks.resumeAudio.mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject; }));
    renderAt("/");
    await expandPlayer();
    await catalogueReady();
    fireEvent.click(screen.getByRole("button", { name: "OST 재생" }));
    fireEvent.click(screen.getByRole("button", { name: "OST 재생" }));
    await waitFor(() => expect(mocks.setEnabled).toHaveBeenCalledWith(true), SLOW_MACHINE);
    await act(async () => { fail(new Error("Expired unlock")); });
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(false);
    expect(mocks.enabled).toBe(true);
  });

  it("stays out of audio-producing pages and preserves the user's opt-in", () => {
    renderAt("/studio/assets/audio");
    expect(screen.queryByTestId("site-background-music-player")).toBeNull();
    expect(mocks.suspend).toHaveBeenCalledWith("site-route-audio-conflict");
    expect(mocks.setEnabled).not.toHaveBeenCalled();
  });

  it("suspends playback while an isolated editor or admin shell owns the screen", () => {
    renderAt("/studio/projects", true);
    expect(screen.queryByTestId("site-background-music-player")).toBeNull();
    expect(mocks.suspend).toHaveBeenCalledWith("site-route-audio-conflict");
    expect(mocks.setEnabled).not.toHaveBeenCalled();
  });
});

describe("focused task audio policy", () => {
  it("removes ambient OST controls from focused creation screens", () => {
    mockManifest();
    renderAt("/studio/new");
    expect(screen.queryByTestId("site-background-music-player")).toBeNull();
    expect(mocks.suspend).toHaveBeenCalledWith("site-route-audio-conflict");
  });
});

describe("task workspace audio dock", () => {
  it("keeps OST controls in the header and returns focus after Escape", async () => {
    mockManifest();
    render(<MemoryRouter initialEntries={["/studio/assets"]}>
      <div id="workspace-audio-dock" /><SiteBackgroundMusicPlayer />
    </MemoryRouter>);
    const toggle = await screen.findByRole("button", { name: "OST 설정" });
    expect(toggle.closest("#workspace-audio-dock")).not.toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByRole("slider", { name: "OST 음량" })).toBeTruthy();
    fireEvent.keyDown(toggle, { key: "Escape", isComposing: true });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
    expect(mocks.setEnabled).not.toHaveBeenCalledWith(true);
  });
});

describe("소리가 날 때만 보이는 작업 머리의 음표", () => {
  const view = () => render(<MemoryRouter initialEntries={["/studio/assets"]}>
    <button type="button" className="workspace-more-trigger">더보기</button>
    <div id="workspace-audio-dock" data-idle="hidden" /><SiteBackgroundMusicPlayer />
  </MemoryRouter>);

  it("조용하면 음표가 없고, 더보기에서 연 판을 접으면 초점이 더보기로 돌아온다", async () => {
    mockManifest();
    const { container } = view();
    await waitFor(() => expect(container.querySelector("[data-site-ost-entry]")).not.toBeNull());
    expect(screen.queryByRole("button", { name: "OST 설정" })).toBeNull();
    act(() => { requestSiteOstPanelOpen(); });
    const collapse = await screen.findByRole("button", { name: "OST 플레이어 접기" });
    await waitFor(() => expect(document.activeElement).toBe(collapse));
    expect(collapse.closest("#workspace-audio-dock")).not.toBeNull();
    fireEvent.click(collapse);
    expect(screen.queryByRole("button", { name: "OST 설정" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "더보기" }));
  });

  it("소리가 나는 동안에는 머리에 음표가 있다", async () => {
    mockManifest([APPROVED_TRACK_FIXTURE]);
    mocks.enabled = true;
    view();
    const toggle = await screen.findByRole("button", { name: "OST 설정" });
    expect(toggle.closest("#workspace-audio-dock")).not.toBeNull();
    mocks.enabled = false;
  });
});

describe("mobile settings cluster entry point", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it.each(["cluster", "menu"] as const)("opens the music panel and returns focus to the visible %s entry", async (entry) => {
    mockManifest();
    // 휴대폰에서는 알약이 CSS로 숨으므로 접은 뒤 초점은 ⚙ 토글로 돌아가야 한다.
    const visibility = vi.fn(function (this: HTMLElement) {
      return this.closest("[data-site-ost-pill]") === null;
    });
    Object.defineProperty(HTMLElement.prototype, "checkVisibility", { configurable: true, value: visibility });
    try {
      render(
        <MemoryRouter initialEntries={["/ranking"]}>
          <button type="button" {...(entry === "menu" ? { "data-site-mobile-menu-trigger": "true" } : { "data-floating-controls-toggle": true })}>설정</button>
          <SiteBackgroundMusicPlayer />
        </MemoryRouter>,
      );
      await catalogueLoaded();
      expect(screen.queryByTestId("site-background-music-player")).toBeNull();

      act(() => requestSiteOstPanelToggle());

      const collapse = await screen.findByRole("button", { name: "OST 플레이어 접기" });
      expect(screen.getByTestId("site-background-music-player").getAttribute("data-site-ost-expanded")).toBe("true");
      await waitFor(() => expect(document.activeElement).toBe(collapse));

      fireEvent.keyDown(collapse, { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("button", { name: "OST 플레이어 접기" })).toBeNull());
      expect(screen.queryByTestId("site-background-music-player")).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "설정" }));
      expect(localStorage.getItem("ts_site_bgm_expanded")).toBe("0");
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
    }
  });

  it("명시적인 음악 진입은 이미 열린 패널을 유지하고 조작 초점을 다시 넣는다", async () => {
    mockManifest();
    render(<MemoryRouter initialEntries={["/ranking"]}>
      <button type="button" data-site-mobile-menu-trigger="true">전체 메뉴</button>
      <SiteBackgroundMusicPlayer />
    </MemoryRouter>);
    await catalogueLoaded();
    act(() => requestSiteOstPanelOpen());
    const close = await screen.findByRole("button", { name: "OST 플레이어 접기" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    screen.getByRole("button", { name: "전체 메뉴" }).focus();
    act(() => requestSiteOstPanelOpen());
    expect(screen.getByTestId("site-background-music-player").getAttribute("data-site-ost-expanded")).toBe("true");
    expect(document.activeElement).toBe(close);
    expect(localStorage.getItem("ts_site_bgm_expanded")).toBe("1");
  });

  it("does not restore a previously expanded panel on a phone-width viewport", async () => {
    mockManifest();
    localStorage.setItem("ts_site_bgm_expanded", "1");
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query === "(max-width: 767px)",
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    try {
      renderAt("/ranking");
      await catalogueLoaded();
      await act(async () => {});

      expect(screen.queryByRole("button", { name: "OST 플레이어 접기" })).toBeNull();
      // 펼침을 되살리지 않으므로, 재생 중이 아닌 알약도 스스로 뜨지 않는다.
      expect(screen.queryByTestId("site-background-music-player")).toBeNull();
    } finally {
      Reflect.deleteProperty(window, "matchMedia");
    }
  });
});
