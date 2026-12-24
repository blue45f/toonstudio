// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GenerativeAiOffError, generativeAiOffMessage } from "@/shared/ai/generative-ai-switch";
import { CreativeDubbingSource } from "./CreativeDubbingSource";
import type { CreativeReference } from "./creative-provider-schema";

const mocks = vi.hoisted(() => ({
  scope: "initial",
  revision: 1,
  route: { baseUrl: "https://text.example.org/v1", textModel: "dialogue", routeId: "a" },
  extract: vi.fn<(video: CreativeReference, signal: AbortSignal) => Promise<CreativeReference>>(),
  record: vi.fn<(signal: AbortSignal, onStart: (stop: () => void) => void) => Promise<CreativeReference>>(),
  translate: vi.fn(async () => ({ content: "안녕하세요", truncated: false })),
  submit: vi.fn(async () => ({ kind: "synthesize", id: "paid", startedAt: Date.now(), nonce: "n" })),
  poll: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("@/shared/ai/user-ai-store", () => ({
  useUserAi: () => ({ revision: mocks.revision }),
  getUserAiSnapshot: () => ({ revision: mocks.revision, configuration: {} }),
  userAiAutomaticExternalConnectionsForCapability: () => [mocks.route, { ...mocks.route, routeId: "b" }],
}));
vi.mock("@/shared/ai/user-ai-transport", () => ({ completeUserAiTextDetailed: mocks.translate }));
vi.mock("../../ai/studio-lora-fal", () => ({ loadStudioFalApiKey: () => "fake" }));
vi.mock("../../ai/studio-lora-job-scope", () => ({
  subscribeStudioLoraConnection: () => () => undefined,
  currentStudioLoraAccountScope: () => mocks.scope,
}));
vi.mock("./creative-dubbing-audio", () => ({ extractDubbingAudio: mocks.extract, recordDubbingAudio: mocks.record, RECORDING_SECONDS: 115 }));
vi.mock("./creative-dubbing", async (importOriginal) => ({
  ...await importOriginal<typeof import("./creative-dubbing")>(),
  openDubbingSlot: async () => ({}), readDubbingReceipt: async () => null,
  submitDubbingJob: mocks.submit, pollDubbingJob: mocks.poll, clearDubbingReceipt: mocks.clear,
}));
const audio: CreativeReference = { id: "sound", name: "audio.wav", role: "source", kind: "audio", durationSec: 2, dataUrl: "data:audio/wav;base64,UklGRgQAAABXQVZF" };
const video: CreativeReference = { id: "video", name: "movie.mp4", role: "source", kind: "video", durationSec: 2, dataUrl: "data:video/mp4;base64,AAAAAGZ0eXBpc29t" };
const onAudio = vi.fn(); const onBusyChange = vi.fn();
const view = (sourceVideo: CreativeReference | null = video, projectId = "story") => <MemoryRouter>
  <CreativeDubbingSource sourceVideo={sourceVideo ?? undefined} projectId={projectId} onAudio={onAudio} onBusyChange={onBusyChange} disabled={false} />
</MemoryRouter>;
function click(name: string) { fireEvent.click(screen.getByRole("button", { name })); }
function setup(sourceVideo: CreativeReference | null = video) {
  const rendered = render(view(sourceVideo));
  fireEvent.click(screen.getByRole("button", { name: /더빙 음성 만들기/ }));
  return rendered;
}
beforeEach(() => {
  vi.clearAllMocks(); mocks.scope = "initial"; mocks.revision = 1;
  mocks.extract.mockResolvedValue(audio);
  mocks.poll.mockResolvedValue({ state: "synthesized", audio });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("더빙 입력", () => {
  it("번역과 합성은 각각 한 번의 동의로 실행하고 미리 듣기 후 선택할 때만 상위로 전달한다", async () => {
    setup();
    const input = screen.getByRole("textbox", { name: "더빙 대본" });
    fireEvent.change(input, { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /text\.example\.org/u }));
    click("대본 번역");
    await screen.findByDisplayValue("안녕하세요", {}, { timeout: 10000 });
    expect(mocks.translate).toHaveBeenCalledWith(expect.stringContaining("Korean"), "Hello", expect.anything(), { connections: [mocks.route] });
    expect(mocks.submit).not.toHaveBeenCalled();
    const synthesis = screen.getByRole("checkbox", { name: /MiniMax/ });
    fireEvent.click(synthesis);
    fireEvent.change(screen.getByRole("slider", { name: /속도/ }), { target: { value: "1.2" } });
    click("대본으로 음성 합성");
    expect(mocks.submit).not.toHaveBeenCalled();
    fireEvent.click(synthesis);
    click("대본으로 음성 합성");
    await screen.findByText("이 음성 사용", {}, { timeout: 10000 });
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ text: "안녕하세요", kind: "synthesize", confirmed: true, speed: 1.2 }), "fake", {}, expect.anything());
    expect(mocks.clear).toHaveBeenCalledOnce();
    expect(onAudio).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "음성 다운로드" }).getAttribute("href")).toBe(audio.dataUrl);
    const download = screen.getByRole("link", { name: "전체 대본 자막 저장" });
    const saved = download.getAttribute("href") ?? "";
    expect(decodeURIComponent(saved)).toContain("WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n안녕하세요");
    expect(document.querySelector('track[kind="captions"]')?.getAttribute("src")).toBe(saved);
    fireEvent.change(input, { target: { value: "<수정> & 다음\n\n00:00 --> 새 문장" } });
    expect(download.getAttribute("href")).toBe(saved);
    click("이 음성에 대본 연결");
    expect(decodeURIComponent(download.getAttribute("href") ?? "")).toContain("&lt;수정&gt; &amp; 다음 00:00 --&gt; 새 문장");
    expect(mocks.submit).toHaveBeenCalledOnce();
    click("이 음성 사용");
    expect(onAudio).toHaveBeenCalledWith(audio);
    expect(onBusyChange.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it("첫 영상 추가는 녹음과 대본을 보존하고 영상을 교체하면 이전 초안을 지운다", async () => {
    mocks.record.mockResolvedValueOnce(audio);
    const rendered = setup(null);
    fireEvent.change(screen.getByRole("textbox", { name: "더빙 대본" }), { target: { value: "대사" } });
    click("마이크 녹음");
    await screen.findByText("새 미리 듣기 1 · 적용 전");
    rendered.rerender(view(video));
    expect(screen.getByDisplayValue("대사")).toBeTruthy();
    expect(screen.getByText("이 음성 사용")).toBeTruthy();
    rendered.rerender(view({ ...video, id: "other" }));
    expect(screen.queryByDisplayValue("대사")).toBeNull();
    expect(screen.queryByText("이 음성 사용")).toBeNull();
  });

  it.each(["video", "project", "account", "text-key"])("%s 변경 후 늦게 나온 결과와 동의를 버린다", async (change) => {
    const pending = Promise.withResolvers<CreativeReference>();
    mocks.extract.mockReturnValueOnce(pending.promise);
    const rendered = setup();
    click("영상에서 음성 추출");
    const signal = mocks.extract.mock.calls[0]?.[1];
    expect(signal?.aborted).toBe(false);
    if (change === "account") mocks.scope = "new";
    if (change === "text-key") mocks.revision += 1;
    rendered.rerender(view(change === "video" ? { ...video, id: "another" } : video, change === "project" ? "other" : "story"));
    await act(async () => { pending.resolve(audio); await pending.promise; });
    expect(signal?.aborted).toBe(true);
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
    expect(onAudio).not.toHaveBeenCalled();
    expect(screen.queryByText("이 음성 사용")).toBeNull();
  });

  it("창이 숨겨지면 녹음을 중단하고 늦게 나온 음성을 폐기한다", async () => {
    const pending = Promise.withResolvers<CreativeReference>();
    mocks.record.mockReturnValueOnce(pending.promise);
    setup();
    click("마이크 녹음");
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(mocks.record.mock.calls[0]?.[0].aborted).toBe(true);
    await act(async () => { pending.resolve(audio); await pending.promise; });
    expect(screen.queryByText("이 음성 사용")).toBeNull();
    expect(mocks.submit).not.toHaveBeenCalled();
    await waitFor(() => expect(onBusyChange).toHaveBeenLastCalledWith(false));
  });
});

describe("생성형 AI를 꺼 두었을 때의 더빙 입력", () => {
  it("합성이 막히면 요청을 확인하라고 하지 않고 꺼 두었다고 알린다", async () => {
    mocks.submit.mockRejectedValueOnce(new GenerativeAiOffError());
    setup();
    fireEvent.change(screen.getByRole("textbox", { name: "더빙 대본" }), { target: { value: "대사" } });
    const consent = screen.getByRole("checkbox", { name: /MiniMax/ });
    await waitFor(() => expect(consent.hasAttribute("disabled")).toBe(false));
    fireEvent.click(consent);
    click("대본으로 음성 합성");
    expect(await screen.findByText(generativeAiOffMessage())).toBeTruthy();
    expect(screen.queryByText("음성 합성 요청을 확인해 주세요.")).toBeNull();
  });
});
