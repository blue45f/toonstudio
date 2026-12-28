// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioMusicPage } from "./StudioMusicPage";

import type { LocalMusicTrack } from "./studio-music-client";
import type { MusicBrief, MusicProviderId } from "@toonstudio/contracts/studio-music";

import { defaultMusicBrief, MUSIC_TERMS_URL } from "@toonstudio/contracts/studio-music";

const mocks = vi.hoisted(() => ({
  ownerId: "owner-a",
  load: vi.fn(), save: vi.fn(), remove: vi.fn(), generate: vi.fn(), importTrack: vi.fn(), status: vi.fn(), error: vi.fn(), lyrics: vi.fn(),
  getWork: vi.fn(), updateWork: vi.fn(),
}));
vi.mock("./studio-music-client", () => ({ generateMusic: mocks.generate, getMusicStatus: mocks.status }));
vi.mock("./studio-music-import", () => ({ importExternalMusicTrack: mocks.importTrack }));
vi.mock("./studio-music-library", () => ({ loadMusicTracks: mocks.load, saveMusicTrack: mocks.save, deleteMusicTrack: mocks.remove }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: () => ({ data: mocks.ownerId ? { user: { id: mocks.ownerId } } : null }) }));
vi.mock("@/domains/creator/workspace/server-ai-client", () => ({ completeAutomaticFreeText: mocks.lyrics }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: mocks.error }));
vi.mock("@/platform/creator-client", () => ({ getWork: mocks.getWork, updateWork: mocks.updateWork }));

function output(index = 1, ownerId = "owner-a", workId = "work-a"): LocalMusicTrack {
  return {
    ownerId, audio: new Blob(["ID3-UI-TEST-ONLY"], { type: "audio/mpeg" }),
    metadata: {
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      createdAt: "2026-09-06T00:00:00Z", provider: "elevenlabs", model: "music_v1", format: "mp3_44100_128",
      termsUrl: MUSIC_TERMS_URL,
      brief: { ...defaultMusicBrief(), title: `저장된 음악 ${index}`, scene: "비가 그친 역에서 다시 만난 두 사람", workId, rightsConfirmed: true },
    },
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function Navigation() {
  const navigate = useNavigate();
  return <nav aria-label="테스트 경로 이동">
    <button type="button" onClick={() => void navigate("/music?workId=work-a")}>작품 A로 이동</button>
    <button type="button" onClick={() => void navigate("/music?workId=work-b")}>작품 B로 이동</button>
    <button type="button" onClick={() => void navigate("/music")}>작품 연결 해제</button>
  </nav>;
}
function Harness({ initial = "/music?workId=work-a" }: { initial?: string }) {
  return <StrictMode><MemoryRouter initialEntries={[initial]}><Navigation /><Routes>
    <Route path="/music" element={<StudioMusicPage />} />
    <Route path="/studio" element={<p>스튜디오로 이동함</p>} />
    <Route path="/showcase/work/:id" element={<p>작품으로 이동함</p>} />
  </Routes></MemoryRouter></StrictMode>;
}
/** 만들기 판이 닫혀 있으면 열고, 그 단계만 보이게 한다. */
function step(name: "정하기" | "만들기" | "듣기" | "연결") {
  if (!screen.queryByRole("dialog", { name: "음악 만들기" })) fireEvent.click(screen.getByRole("button", { name: "만들기" }));
  fireEvent.click(within(screen.getByRole("navigation", { name: "OST 만들기 순서" })).getByRole("button", { name: new RegExp(`^${name}`, "u") }));
}
const travel = (name: string) => fireEvent.click(screen.getByRole("button", { name, hidden: true }));
const consent = () => screen.getByRole("checkbox", { hidden: true, name: /입력한 장면과 가사를 쓸 권한/ });
// 다른 단계를 보는 동안 폼은 가려져 이름으로 찾을 수 없다.
const submit = () => {
  const form = document.querySelector('form[aria-label="오리지널 애니 OST 만들기"]');
  if (!form) throw new Error("음악 만들기 폼이 없다");
  return form;
};
const generateButton = () => screen.getByRole("button", { hidden: true, name: /AI (?:오리지널 OST|장면 BGM) 생성/u });
function fillBrief() {
  fireEvent.change(screen.getByLabelText("음악 제목"), { target: { value: "새 음악" } });
  fireEvent.change(screen.getByLabelText("장면 설명"), { target: { value: "조용한 역에서 두 사람이 재회한다." } });
  const lyrics = screen.queryByLabelText(/직접 작성한 가사 또는 AI 초안/u);
  if (lyrics) fireEvent.change(lyrics, { target: { value: "[Verse] 다시 만난 밤\n[Chorus] 우리의 페이지를 열어" } });
  fireEvent.click(consent());
}
async function ready() {
  step("만들기");
  await screen.findByText("Eleven Music 연결 설정됨");
  await waitFor(() => expect(screen.queryByText("기기 보관함을 여는 중…")).toBeNull());
}
async function generatedCard() {
  return screen.findByRole("article", { name: "새 음악 음원" });
}
const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
const originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
const createUrl = vi.fn(() => "blob:music-ui-test");
const revokeUrl = vi.fn();
beforeAll(() => {
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createUrl });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeUrl });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, writable: true, value: vi.fn() });
});
afterAll(() => {
  for (const [target, key, descriptor] of [
    [URL, "createObjectURL", originalCreate], [URL, "revokeObjectURL", originalRevoke],
    [HTMLElement.prototype, "scrollIntoView", originalScroll],
  ] as const) {
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else Reflect.deleteProperty(target, key);
  }
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.ownerId = "owner-a";
  mocks.load.mockReset().mockResolvedValue([]);
  mocks.save.mockReset().mockResolvedValue(undefined);
  mocks.remove.mockReset().mockResolvedValue(undefined);
  mocks.getWork.mockReset().mockResolvedValue({ id: "work-a", doc: {}, isOwner: true, revision: 3 });
  mocks.updateWork.mockReset().mockResolvedValue({ id: "work-a" });
  mocks.status.mockReset().mockResolvedValue({ enabled: true, reason: "ready", provider: "elevenlabs", maxSeconds: 60 });
  mocks.generate.mockReset().mockImplementation(async (brief: MusicBrief, ownerId: string, requestId: string) => {
    const result = output(1, ownerId, brief.workId);
    result.metadata = { ...result.metadata, id: requestId, brief: { ...brief, instruments: [...brief.instruments] } };
    return result;
  });
  mocks.importTrack.mockReset().mockImplementation(async (_file: File, providerId: MusicProviderId, brief: MusicBrief, ownerId: string) => {
    const result = output(77, ownerId, brief.workId);
    result.metadata = {
      ...result.metadata,
      provider: providerId,
      model: "external",
      format: "mp3_external",
      source: "imported",
      sourceFilename: "external-result.mp3",
      termsUrl: "https://example.test/music-terms",
      brief: { ...brief, rightsConfirmed: true, instruments: [...brief.instruments] },
    };
    return result;
  });
  mocks.error.mockReset().mockImplementation(async (reason: unknown, fallback: string) => reason instanceof Error ? reason.message : fallback);
  mocks.lyrics.mockReset().mockResolvedValue({
    ok: true,
    data: { content: "[Verse]\n비가 멎은 플랫폼\n\n[Chorus]\n다시 너를 불러", provider: "gemini", model: "gemini-test" },
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("music workspace rendered recovery and route regression", () => {
  it("opens as a listening page and keeps a built-in sound without paid generation", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([73, 68, 51]).buffer }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Harness initial="/music" />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^무협 대결/u }));
    await waitFor(() => expect(screen.getByRole("button", { name: "담기" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "담기" }));
    await screen.findByText("내 음악에 담았어요 · 무협 비무 대결");
    expect(fetchMock).toHaveBeenCalledWith("/audio/flow-cues/murim-duel.mp3");
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.generate).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("opens the import step when a guide links to it", async () => {
    window.location.hash = "#music-import";
    render(<Harness initial="/music" />);
    const file = await screen.findByLabelText(/MP3 또는 WAV/u);
    expect(file.closest("details")).toHaveProperty("open", true);
    window.location.hash = "";
  });

  it("exports a provider review handoff without dispatching paid generation", async () => {
    render(<Harness />);
    await ready();
    const toolkit = screen.getByRole("region", { name: "외부 AI 음악 툴킷" });
    expect(within(toolkit).getByText("Soundverse")).toBeTruthy();
    expect(within(toolkit).getAllByRole("link", { name: "열기" }).some((link) => (
      link.getAttribute("href") === "https://www.soundverse.ai/"
    ))).toBe(true);
    fireEvent.click(within(toolkit).getAllByRole("button", { name: "검수 인계 JSON" })[0]!);
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("imports a verified external audio file without dispatching paid generation", async () => {
    render(<Harness />);
    await ready();
    fillBrief();
    const panel = screen.getByRole("region", { name: "생성 결과 가져오기" });
    const bytes = new Uint8Array([73, 68, 51, ...Array<number>(61).fill(0)]);
    fireEvent.change(within(panel).getByLabelText(/MP3 또는 WAV/u), {
      target: { files: [new File([bytes.buffer], "external-result.mp3", { type: "audio/mpeg" })] },
    });
    fireEvent.click(within(panel).getByRole("checkbox", { name: /이 파일과 입력 자료를 쓸 권한/u }));
    fireEvent.click(within(panel).getByRole("button", { name: "검증 후 보관함에 가져오기" }));

    await waitFor(() => expect(mocks.importTrack).toHaveBeenCalledTimes(1));
    expect(mocks.importTrack.mock.calls[0][1]).toBe("ace-step-local");
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.generate).not.toHaveBeenCalled();
    const card = await screen.findByRole("article", { name: "새 음악 음원" });
    expect(within(card).getByText(/외부 생성 결과 가져오기/u)).toBeTruthy();
  });

  it("keeps guests out of personal storage and paid generation", async () => {
    mocks.ownerId = "";
    render(<Harness />); await ready(); fillBrief();
    expect(generateButton()).toHaveProperty("disabled", true);
    fireEvent.submit(submit());
    expect(mocks.load).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("does not dispatch a paid request when the provider is disabled", async () => {
    mocks.status.mockResolvedValue({ enabled: false, reason: "disabled", provider: "elevenlabs", maxSeconds: 60 });
    render(<Harness />); step("만들기"); await screen.findByText("음악 생성 연결 준비 중"); fillBrief();
    expect(generateButton()).toHaveProperty("disabled", true);
    fireEvent.submit(submit()); expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("retries a failed library read explicitly without presenting a false empty library", async () => {
    mocks.load.mockRejectedValueOnce(new Error("OPFS temporarily unavailable"));
    render(<Harness />); await ready(); fillBrief(); step("듣기");
    await screen.findByText("OPFS temporarily unavailable");
    expect(screen.queryByText("아직 만들어진 음악이 없어요")).toBeNull();
    expect(generateButton()).toHaveProperty("disabled", true);
    fireEvent.submit(submit()); expect(mocks.generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "보관함 다시 확인" }));
    await waitFor(() => expect(generateButton()).toHaveProperty("disabled", false));
    expect(mocks.load).toHaveBeenCalledTimes(2); expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("deduplicates rapid submissions before React can repaint the button", async () => {
    const gate = deferred<LocalMusicTrack>(); mocks.generate.mockReturnValue(gate.promise);
    render(<Harness />); await ready(); fillBrief();
    fireEvent.submit(submit()); fireEvent.submit(submit());
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve(output()); });
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
  });

  it("retries only local saving of the identical output after a failed write", async () => {
    mocks.save.mockRejectedValueOnce(new Error("disk full"));
    render(<Harness />); await ready(); fillBrief(); fireEvent.submit(submit());
    const card = await generatedCard();
    const retry = within(card).getByRole("button", { name: "기기에 다시 저장" });
    await waitFor(() => expect(retry).toHaveProperty("disabled", false));
    const first = mocks.save.mock.calls[0][0] as LocalMusicTrack;
    expect(within(card).getByRole("button", { name: "MP3 저장" })).toHaveProperty("disabled", false);
    fireEvent.click(retry);
    await within(card).findByText("기기에 저장됨");
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[1][0]).toBe(first);
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });

  it("disables deletion and refresh while the generated audio is being saved", async () => {
    const gate = deferred<void>(); mocks.save.mockReturnValue(gate.promise);
    render(<Harness />); await ready(); fillBrief(); fireEvent.submit(submit());
    const card = await generatedCard();
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(within(card).getByRole("button", { name: "삭제" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "보관함 다시 확인" })).toHaveProperty("disabled", true);
    expect(within(card).getByRole("button", { name: "MP3 저장" })).toHaveProperty("disabled", false);
    await act(async () => { gate.resolve(); });
    await within(card).findByText("기기에 저장됨");
  });

  it("keeps an unsaved audio Blob accessible across a read-only library refresh", async () => {
    mocks.save.mockRejectedValue(new Error("disk full"));
    render(<Harness />); await ready(); fillBrief(); fireEvent.submit(submit());
    const card = await generatedCard();
    await waitFor(() => expect(screen.getByRole("button", { name: "보관함 다시 확인" })).toHaveProperty("disabled", false));
    const original = mocks.save.mock.calls[0][0] as LocalMusicTrack;
    fireEvent.click(screen.getByRole("button", { name: "보관함 다시 확인" }));
    await screen.findByText("보관함을 다시 확인했어요. 저장되지 않은 음원도 화면에 유지돼요.");
    expect(screen.getByRole("article", { name: "새 음악 음원" })).toBe(card);
    expect(createUrl).toHaveBeenCalledWith(original.audio);
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });

  it("keeps the audio and its confirmation dialog when deletion fails", async () => {
    mocks.load.mockResolvedValue([output()]); mocks.remove.mockRejectedValue(new Error("delete failed"));
    render(<Harness />); await ready(); step("듣기");
    const card = await screen.findByRole("article", { name: "저장된 음악 1 음원" });
    fireEvent.click(within(card).getByRole("button", { name: "삭제" }));
    fireEvent.click(within(card).getByRole("button", { name: "삭제 확인" }));
    await within(card).findByText("delete failed");
    expect(within(card).getByRole("button", { name: "삭제 확인" })).toHaveProperty("disabled", false);
    expect(within(card).getByRole("button", { name: "MP3 저장" })).toHaveProperty("disabled", false);
  });

  it("switches the current work without reloading storage or losing the creative draft", async () => {
    render(<Harness />); await ready(); fillBrief();
    travel("작품 B로 이동");
    await screen.findByText("새 음악 연결 작품: work-b");
    await waitFor(() => expect(consent()).toHaveProperty("checked", false));
    expect(screen.getByLabelText("장면 설명")).toHaveProperty("value", "조용한 역에서 두 사람이 재회한다.");
    expect(mocks.load).toHaveBeenCalledTimes(1);
    fireEvent.click(consent()); fireEvent.submit(submit());
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(1));
    expect(mocks.generate.mock.calls[0][0]).toMatchObject({ workId: "work-b", rightsConfirmed: true });
  });

  it("does not resurrect a saved track's work when reusing it from unbound /music", async () => {
    mocks.load.mockResolvedValue([output(1, "owner-a", "previous-work")]);
    render(<Harness initial="/music" />); await ready(); step("듣기");
    fireEvent.click(screen.getByRole("button", { name: "설정 다시 사용" }));
    expect(consent()).toHaveProperty("checked", false);
    fireEvent.click(consent()); fireEvent.submit(submit());
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(1));
    expect(mocks.generate.mock.calls[0][0]).toMatchObject({ workId: "" });
  });

  it("retains unsaved output when navigating between work scopes", async () => {
    mocks.save.mockRejectedValue(new Error("disk full"));
    render(<Harness />); await ready(); fillBrief(); fireEvent.submit(submit());
    await generatedCard();
    await waitFor(() => expect(generateButton()).toHaveProperty("disabled", false));
    travel("작품 B로 이동");
    await screen.findByText("새 음악 연결 작품: work-b");
    expect(screen.getByText(/저장 확인이 필요한 음원이 1곡/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "현재 작품에 연결해 만든 음악만 보기" }));
    await generatedCard();
    expect(mocks.load).toHaveBeenCalledTimes(1); expect(mocks.generate).toHaveBeenCalledTimes(1);
  });

  it("applies a complete webtoon theme pack without sending a paid request", async () => {
    render(<Harness />); await ready(); step("정하기");
    fireEvent.click(screen.getByRole("button", { name: "배경 음악. 대사를 방해하지 않는 장면 음악" }));
    fireEvent.click(screen.getByRole("button", { name: /헌터 레이드/u }));
    expect(screen.getByLabelText("장면 분위기")).toHaveProperty("value", "hunter");
    expect(screen.getByLabelText("음악 용도")).toHaveProperty("value", "trailer");
    expect(screen.getByLabelText("장면 설명")).not.toHaveProperty("value", "");
    expect(consent()).toHaveProperty("checked", false);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("creates an AI lyric draft without dispatching a paid music request", async () => {
    render(<Harness />); await ready(); fillBrief();
    expect(consent()).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("button", { name: "장면으로 AI 가사 초안" }));
    const lyrics = await screen.findByLabelText(/직접 작성한 가사 또는 AI 초안/u);
    expect(lyrics).toHaveProperty("value", "[Verse]\n비가 멎은 플랫폼\n\n[Chorus]\n다시 너를 불러");
    expect(consent()).toHaveProperty("checked", false);
    expect(mocks.lyrics).toHaveBeenCalledTimes(1);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("binds a generated soundtrack to the current work and episode route", async () => {
    render(<Harness initial="/music?workId=work-a&episodeId=episode-12" />); await ready(); fillBrief();
    expect(screen.getByText("새 음악 연결 작품: work-a · 회차: episode-12")).toBeTruthy();
    fireEvent.submit(submit());
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(1));
    expect(mocks.generate.mock.calls[0][0]).toMatchObject({
      workId: "work-a",
      episodeId: "episode-12",
      rightsConfirmed: true,
    });
  });

  it("publishes a work-linked soundtrack into the reader BGM document path", async () => {
    mocks.load.mockResolvedValue([output()]);
    mocks.getWork.mockResolvedValue({
      id: "work-a",
      doc: { fx: { reveal: "fade-up", ambient: "none", bgmMood: "calm", bgmUrl: "", bgmVolume: 0.4, cuts: [] } },
      isOwner: true,
      revision: 3,
    });
    render(<Harness />); await ready(); step("연결");
    const publication = await screen.findByRole("complementary", { name: "독자용 BGM 게시 연결" });
    fireEvent.change(within(publication).getByLabelText("연결할 보안 웹 주소 (HTTPS MP3)"), {
      target: { value: "https://cdn.example.test/work-a-opening.mp3" },
    });
    fireEvent.click(within(publication).getByRole("button", { name: "작품 독자용 BGM으로 저장" }));
    await waitFor(() => expect(mocks.updateWork).toHaveBeenCalledTimes(1));
    expect(mocks.getWork).toHaveBeenCalledWith("work-a");
    expect(mocks.updateWork).toHaveBeenCalledWith("work-a", expect.objectContaining({
      baseRevision: 3,
      doc: expect.objectContaining({
        fx: expect.objectContaining({
          bgmMood: "",
          bgmUrl: "https://cdn.example.test/work-a-opening.mp3",
          bgmVolume: 0.4,
        }),
      }),
    }));
    expect(await within(publication).findByText(/독자용 BGM을 저장했어요/)).toBeTruthy();
  });

  it("preserves original lyric text when toggling vocals off and on", async () => {
    render(<Harness />); await ready();
    const vocals = screen.getByRole("checkbox", { name: "보컬이 있는 주제가 만들기" });
    expect(vocals).toHaveProperty("checked", true);
    fireEvent.change(screen.getByLabelText(/직접 작성한 가사/), { target: { value: "우리의 내일을 노래해" } });
    fireEvent.click(vocals); fireEvent.click(vocals);
    expect(screen.getByLabelText(/직접 작성한 가사/)).toHaveProperty("value", "우리의 내일을 노래해");
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("aborts a cancelled request and ignores a late successful response", async () => {
    const gate = deferred<LocalMusicTrack>(); mocks.generate.mockReturnValue(gate.promise);
    render(<Harness />); await ready(); fillBrief(); fireEvent.submit(submit());
    const signal = mocks.generate.mock.calls[0][3] as AbortSignal;
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(signal.aborted).toBe(true);
    await act(async () => { gate.resolve(output()); });
    expect(mocks.save).not.toHaveBeenCalled(); expect(screen.queryByRole("article")).toBeNull();
  });

  it("does not parse cancelled provider errors or automatically send a replacement request", async () => {
    const gate = deferred<LocalMusicTrack>(); mocks.generate.mockReturnValue(gate.promise);
    render(<Harness />); await ready(); fillBrief(); fireEvent.submit(submit());
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    await act(async () => { gate.reject(new Error("AbortError")); });
    expect(mocks.error).not.toHaveBeenCalled(); expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(generateButton()).toHaveProperty("disabled", false);
  });

  it("does not show or persist another account's late generation result after account switch", async () => {
    const gate = deferred<LocalMusicTrack>(); mocks.generate.mockReturnValue(gate.promise);
    const view = render(<Harness />); await ready(); fillBrief(); fireEvent.submit(submit());
    const signal = mocks.generate.mock.calls[0][3] as AbortSignal;
    mocks.ownerId = "owner-b"; view.rerender(<Harness />); await ready();
    expect(signal.aborted).toBe(true);
    await act(async () => { gate.resolve(output(1, "owner-a")); });
    expect(mocks.save).not.toHaveBeenCalled(); expect(screen.queryByRole("article")).toBeNull();
    expect(mocks.load).toHaveBeenLastCalledWith("owner-b");
  });

  it("shows measured duration without replacing the requested length", async () => {
    mocks.load.mockResolvedValue([output()]); render(<Harness />); await ready();
    const audio = screen.getByLabelText("저장된 음악 1 미리듣기");
    Object.defineProperty(audio, "duration", { configurable: true, value: 31.5 });
    fireEvent.loadedMetadata(audio);
    expect(screen.getByText(/요청 30초 \/ 실제 31.5초/)).toBeTruthy();
    Object.defineProperty(audio, "duration", { configurable: true, value: Infinity });
    fireEvent.loadedMetadata(audio);
    expect(screen.queryByText(/실제 Infinity/)).toBeNull();
  });

  it("preserves existing audio during refresh failure and blocks new paid requests", async () => {
    mocks.load.mockResolvedValueOnce([output()]).mockRejectedValue(new Error("read failed"));
    render(<Harness />); await ready(); fillBrief(); step("듣기");
    const card = screen.getByRole("article", { name: "저장된 음악 1 음원" });
    fireEvent.click(screen.getByRole("button", { name: "보관함 다시 확인" }));
    await screen.findByText("read failed");
    expect(screen.getByRole("article", { name: "저장된 음악 1 음원" })).toBe(card);
    expect(generateButton()).toHaveProperty("disabled", true);
    fireEvent.submit(submit()); expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("guides the four-step OST flow from brief to reader BGM using real state", async () => {
    mocks.getWork.mockResolvedValue({
      id: "work-a",
      doc: { fx: { reveal: "fade-up", ambient: "none", bgmMood: "calm", bgmUrl: "", bgmVolume: 0.4, cuts: [] } },
      isOwner: true,
      revision: 3,
    });
    render(<Harness />); await ready();
    const flow = screen.getByRole("navigation", { name: "OST 만들기 순서" });
    const steps = () => within(flow).getAllByRole("listitem");
    expect(steps()).toHaveLength(4);
    expect(steps()[0]?.getAttribute("aria-current")).toBe("step");
    expect(within(flow).getAllByRole("button").map((button) => button.textContent))
      .toEqual(["정하기 · 지금 할 일", "만들기 · 다음", "듣기 · 다음", "연결 · 다음"]);

    fillBrief();
    expect(steps()[1]?.getAttribute("aria-current")).toBe("step");
    fireEvent.submit(submit());
    await generatedCard();
    await waitFor(() => expect(steps()[3]?.getAttribute("aria-current")).toBe("step"));

    step("연결");
    const publication = await screen.findByRole("complementary", { name: "독자용 BGM 게시 연결" });
    fireEvent.change(within(publication).getByLabelText("연결할 보안 웹 주소 (HTTPS MP3)"), {
      target: { value: "https://cdn.example.test/work-a-opening.mp3" },
    });
    fireEvent.click(within(publication).getByRole("button", { name: "작품 독자용 BGM으로 저장" }));
    await within(publication).findByText(/독자용 BGM을 저장했어요/);
    expect(steps().some((step) => step.getAttribute("aria-current") === "step")).toBe(false);
  });

  it("releases preview URLs when the workspace unmounts", async () => {
    mocks.load.mockResolvedValue([output()]);
    const view = render(<Harness />); await ready();
    await screen.findByLabelText("저장된 음악 1 미리듣기");
    revokeUrl.mockClear(); view.unmount();
    expect(revokeUrl).toHaveBeenCalledWith("blob:music-ui-test");
  });

  it("disables prompt-affecting inputs during lyricsBusy while keeping cancelLyrics clickable", async () => {
    const gate = deferred<{ ok: true; data: { content: string; provider: string; model: string } }>();
    mocks.lyrics.mockReturnValueOnce(gate.promise);
    render(<Harness />); await ready(); fillBrief();

    fireEvent.click(screen.getByRole("button", { name: "장면으로 AI 가사 초안" }));
    const cancelBtn = await screen.findByRole("button", { name: "가사 생성 취소" });
    expect(cancelBtn).toHaveProperty("disabled", false);
    expect(screen.getByLabelText(/직접 작성한 가사 또는 AI 초안/u).matches(":disabled")).toBe(true);
    expect(consent().matches(":disabled")).toBe(true);
    expect(screen.getByLabelText("장면 설명").matches(":disabled")).toBe(true);
    expect(screen.getByLabelText("음악 제목").matches(":disabled")).toBe(true);

    const signal = mocks.lyrics.mock.calls[0]?.[2] as AbortSignal;
    fireEvent.click(cancelBtn);
    expect(signal.aborted).toBe(true);
    await act(async () => {
      gate.resolve({ ok: true, data: { content: "[Verse]\n늦게 온 가사", provider: "gemini", model: "gemini-test" } });
    });
    expect(screen.getByLabelText(/직접 작성한 가사 또는 AI 초안/u).matches(":disabled")).toBe(false);
    expect(screen.getByLabelText(/직접 작성한 가사 또는 AI 초안/u)).toHaveProperty("value", "[Verse] 다시 만난 밤\n[Chorus] 우리의 페이지를 열어");
  });

  it("does not overwrite concurrent brief changes when generateLyrics resolves late", async () => {
    const saved = output();
    mocks.load.mockResolvedValue([{
      ...saved,
      metadata: {
        ...saved.metadata,
        brief: { ...saved.metadata.brief, vocals: true, lyrics: "기존 저장된 가사" },
      },
    }]);
    const gate = deferred<{ ok: true; data: { content: string; provider: string; model: string } }>();
    mocks.lyrics.mockReturnValueOnce(gate.promise);
    render(<Harness />); await ready(); fillBrief();

    fireEvent.click(screen.getByRole("button", { name: "장면으로 AI 가사 초안" }));
    await waitFor(() => expect(mocks.lyrics).toHaveBeenCalledTimes(1));

    // Reuse a saved track while lyrics generation is in-flight, changing the brief concurrently.
    step("듣기");
    fireEvent.click(screen.getByRole("button", { name: "설정 다시 사용" }));
    expect(screen.getByLabelText("음악 제목")).toHaveProperty("value", "저장된 음악 1");

    await act(async () => {
      gate.resolve({ ok: true, data: { content: "[Verse]\n덮어쓰면 안 되는 가사", provider: "gemini", model: "gemini-test" } });
    });

    step("만들기");
    expect(screen.getByLabelText(/직접 작성한 가사 또는 AI 초안/u)).toHaveProperty("value", "기존 저장된 가사");
    expect(screen.getByText(/기존 입력을 유지했어요/u)).toBeTruthy();
  });
});
