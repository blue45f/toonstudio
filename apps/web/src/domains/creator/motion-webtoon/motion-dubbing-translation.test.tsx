// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { copyText } from "@/shared/lib/copy-text";
import { MotionInteractiveDirectorPanel } from "./MotionInteractiveDirectorPanel";
import { buildMultilingualDubbingPack } from "./motion-interactive-director";
import { defaultCutBgmCue, defaultCutDirection, type MotionEpisode } from "./motion-webtoon-model";
import { serializeDubbingCuesToSubRipSrt } from "./scenario-node-to-motion-bridge";
import { checkedDubbingLine } from "./motion-dubbing-translation";

vi.mock("@/shared/lib/copy-text", () => ({ copyText: vi.fn(async () => true) }));
vi.mock("@/shared/lib/i18n", () => ({ useI18n: () => "ko" }));
vi.mock("./scenario-node-storage", () => ({ loadSavedToneProfiles: vi.fn(), saveCustomToneProfile: vi.fn() }));

function episode(text = "문을 열어 줘."): MotionEpisode {
  return {
    id: "episode", titleKo: "장면", titleEn: "Scene",
    characters: [
      { id: "a", nameKo: "주인공", nameEn: "Hero", presetId: "dramatic" },
      { id: "b", nameKo: "친구", nameEn: "Friend", presetId: "friendly" },
    ],
    cuts: [{
      id: "cut", imageUrl: "/test.png", altKo: "문", altEn: "Door",
      direction: { ...defaultCutDirection(), durationSeconds: 6 }, transitionIn: "fade", bgm: defaultCutBgmCue(),
      dialogues: [
        { id: "one", characterId: "a", startOffsetSeconds: 0.5, text },
        { id: "two", characterId: "b", startOffsetSeconds: 3, text: "지금 갈게." },
      ],
    }],
  };
}

function openEnglish() {
  const view = render(<MotionInteractiveDirectorPanel episode={episode()} defaultOpen />);
  fireEvent.click(screen.getByTestId("director-tab-dubbing"));
  fireEvent.click(screen.getByTestId("dubbing-locale-en"));
  return view;
}
const translate = () => fireEvent.click(screen.getByText("기기에서 대사 번역"));
function service() {
  const session = {
    translate: vi.fn(async (text: string): Promise<string> => text === "지금 갈게." ? "Coming!" : "Open the door."),
    destroy: vi.fn(),
  };
  const create = vi.fn(async (_options: { signal: AbortSignal }) => session);
  vi.stubGlobal("Translator", { create });
  return { session, create };
}
afterEach(() => { cleanup(); setGenerativeAiOn(true); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("브라우저 더빙 대사 번역", () => {
  it("승인 전에는 실행하지 않고 화자·시간·톤을 유지하며 VTT·SRT·TTS·JSON에 같은 번역을 적용한다", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { session, create } = service();
    openEnglish();
    const original = screen.getByTestId("dubbing-cue-text-one").textContent;
    expect(create).not.toHaveBeenCalled();
    translate();
    await screen.findByText("Open the door.");
    expect(create).toHaveBeenCalledExactlyOnceWith({ sourceLanguage: "ko", targetLanguage: "en", signal: expect.any(AbortSignal) });
    const signal = create.mock.calls[0]?.[0].signal;
    expect(session.translate.mock.calls).toEqual([["문을 열어 줘.", { signal }], ["지금 갈게.", { signal }]]);
    expect(session.destroy).toHaveBeenCalledOnce();
    expect(screen.getByTestId("dubbing-webvtt-preview").textContent).toContain("<v Hero>Open the door.</v>");
    fireEvent.click(screen.getByTestId("dubbing-copy-json"));
    const data = JSON.parse(vi.mocked(copyText).mock.calls[0]?.[0] ?? "{}");
    const expected = buildMultilingualDubbingPack(episode()).sheets.en.cues;
    const scripts = ["Open the door.", "Coming!"];
    expect(data.sheet.cues).toEqual(expected.map((cue, index) => ({
      ...cue, localizedScript: scripts[index], estimatedCharacters: scripts[index]?.length,
    })));
    expect(data.sheet.totalCharacters).toBe(21);
    expect(data.providerHandoffs[0].estimatedCharacters).toBe(21);
    expect(data.freePoolTtsRequests.requests[0].text).toBe("Open the door.");
    expect(serializeDubbingCuesToSubRipSrt(data.sheet.cues)).toContain("00:00:03,000 --> 00:00:06,000\r\n[Friend] Coming!");
    fireEvent.change(screen.getByTestId("dubbing-voice-tone-select"), { target: { value: "bright-lead" } });
    expect(screen.getByText("Open the door.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("dubbing-locale-ja"));
    session.translate.mockResolvedValue("言葉");
    translate();
    await waitFor(() => expect(screen.getByTestId("dubbing-cue-text-one").textContent).toBe("言葉"));
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ targetLanguage: "ja" }));
    fireEvent.click(screen.getByTestId("dubbing-locale-en"));
    expect(screen.getByText("Open the door.")).toBeTruthy();
    fireEvent.click(screen.getByText("기본 대본으로 되돌리기"));
    expect(screen.getByTestId("dubbing-cue-text-one").textContent).toBe(original);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["중지", "언어 전환", "대사 수정", "화면 종료"])("%s 시 취소와 정리를 한 번만 실행하고 늦은 번역을 무시한다", async (reason) => {
    const { session, create } = service();
    let release: (value: string) => void = () => undefined;
    session.translate.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));
    const view = openEnglish();
    const start = screen.getByText("기기에서 대사 번역");
    fireEvent.click(start); fireEvent.click(start);
    await waitFor(() => expect(session.translate).toHaveBeenCalledOnce());
    if (reason === "중지") fireEvent.click(screen.getByText("번역 중지"));
    if (reason === "언어 전환") fireEvent.click(screen.getByTestId("dubbing-locale-ja"));
    if (reason === "대사 수정") view.rerender(<MotionInteractiveDirectorPanel episode={episode("새로운 말")} defaultOpen />);
    if (reason === "화면 종료") view.unmount();
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0]?.[0].signal.aborted).toBe(true);
    expect(session.destroy).toHaveBeenCalledOnce();
    await act(async () => { release("stale"); });
    expect(screen.queryByText("stale")).toBeNull();
    expect(session.translate).toHaveBeenCalledOnce();
    expect(session.destroy).toHaveBeenCalledOnce();
  });

  it("언어팩을 열던 중 취소하면 늦게 열린 세션도 번역 없이 닫는다", async () => {
    const { session, create } = service();
    let finish: () => void = () => undefined;
    create.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(session); }));
    openEnglish();
    translate();
    fireEvent.click(screen.getByText("번역 중지"));
    await act(async () => { finish(); });
    expect(session.translate).not.toHaveBeenCalled();
    expect(session.destroy).toHaveBeenCalledOnce();
  });

  it.each(["미지원", "잘못된 둘째 줄"])("%s 시 부분 번역을 적용하지 않는다", async (reason) => {
    const { session } = service();
    if (reason === "미지원") vi.stubGlobal("Translator", undefined);
    session.translate.mockResolvedValueOnce("partial").mockResolvedValueOnce("wrong\r\n\r\n00:00:10");
    openEnglish();
    const original = screen.getByTestId("dubbing-webvtt-preview").textContent;
    translate();
    await screen.findByRole("alert");
    expect(screen.getByTestId("dubbing-webvtt-preview").textContent).toBe(original);
    expect(session.destroy).toHaveBeenCalledTimes(reason === "미지원" ? 0 : 1);
  });

  it("제어문자와 자막 구분자·태그·빈 번역·초과 길이를 차단한다", () => {
    for (const invalid of ["", " ", "\u0000", "한\r줄", "a\nb", "a\u2028b", "-->", "<b>자막", "a".repeat(4097), null]) {
      expect(() => checkedDubbingLine(invalid)).toThrow();
    }
  });

  it("새 대사 분량으로 제공자별·전체 한도를 다시 계산하고 잘못 연결된 대사를 거절한다", () => {
    const sample = episode();
    const cut = sample.cuts[0];
    if (!cut) throw new Error("더빙할 컷이 없어요.");
    const expanded = { ...sample, cuts: Array.from({ length: 4 }, (_, i) => ({ ...cut, id: "cut-" + i })) };
    const base = buildMultilingualDubbingPack(expanded);
    const lines = base.sheets.ko.cues.map(({ cueId, sourceText }) => ({ cueId, sourceText, text: "a".repeat(3100) }));
    const next = buildMultilingualDubbingPack(expanded, { translations: { en: lines } });
    expect(next.routingPolicy.overageRiskDetected).toBe(true);
    expect(next.routingPolicy.totalEstimatedCharacters).toBe(24800 + base.sheets.ko.totalCharacters + base.sheets.ja.totalCharacters);
    expect(next.providerHandoffs.en.every((p) => !p.withinFreeBudget && p.paidOverageBlocked && p.estimatedCharacters === 24800)).toBe(true);
    expect(next.sheets.ko).toEqual(base.sheets.ko);
    expect(next.sheets.ja).toEqual(base.sheets.ja);
    expect(next.liveApiCallExecuted).toBe(false);
    for (const bad of [lines.slice(1), [...lines, ...lines], [...lines].reverse(), lines.map((line) => ({ ...line, sourceText: "다른 원문" }))]) {
      expect(() => buildMultilingualDubbingPack(expanded, { translations: { en: bad } })).toThrow();
    }
  });
});

describe("생성형 AI를 꺼 두었을 때의 더빙 대사 번역", () => {
  it("언어팩을 열지 않고, 브라우저 지원을 확인하라고 하지 않고 꺼 두었다고 말한다", async () => {
    const { create } = service(); setGenerativeAiOn(false);
    openEnglish(); const original = screen.getByTestId("dubbing-cue-text-one").textContent;
    translate();
    expect((await screen.findByRole("alert")).textContent).toBe(generativeAiOffMessage());
    expect(create).not.toHaveBeenCalled(); expect(screen.getByTestId("dubbing-cue-text-one").textContent).toBe(original);
    setGenerativeAiOn(true); translate();
    await screen.findByText("Open the door."); expect(screen.queryByRole("alert")).toBeNull();
  });

  it("번역하는 중에 끄면 멈추고 기존 대본을 지킨다", async () => {
    const { create, session } = service();
    session.translate.mockImplementation(() => new Promise((_resolve, reject) => {
      const signal = create.mock.calls[0]?.[0].signal; signal?.addEventListener("abort", () => { reject(signal.reason); });
    }));
    openEnglish(); const original = screen.getByTestId("dubbing-cue-text-one").textContent;
    translate(); await waitFor(() => expect(session.translate).toHaveBeenCalledOnce());
    act(() => { setGenerativeAiOn(false); });
    expect((await screen.findByRole("alert")).textContent).toBe(generativeAiOffMessage());
    expect(session.destroy).toHaveBeenCalledOnce(); expect(screen.getByTestId("dubbing-cue-text-one").textContent).toBe(original);
  });
});
