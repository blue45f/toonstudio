// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MotionWebtoonAudioError } from "./motion-webtoon-transcription-audio";
import { MotionWebtoonWhisperError } from "./motion-webtoon-whisper-worker-protocol";
import { MotionWebtoonOnDeviceTranscription } from "./MotionWebtoonOnDeviceTranscription";

import type { MotionEpisode } from "../motion-webtoon-model";
import type {
  MotionWebtoonOnDeviceTranscribeInput,
  MotionWebtoonOnDeviceTranscribeOutput,
} from "./motion-webtoon-on-device-transcribe";

import { useI18n } from "@/shared/lib/i18n";

const mocks = vi.hoisted(() => ({
  transcribe: vi.fn<(input: MotionWebtoonOnDeviceTranscribeInput) => Promise<MotionWebtoonOnDeviceTranscribeOutput>>(),
  dispose: vi.fn(),
}));

vi.mock("./motion-webtoon-on-device-transcribe", () => ({
  transcribeMotionWebtoonAudioOnDevice: mocks.transcribe,
  disposeMotionWebtoonOnDeviceTranscription: mocks.dispose,
}));

const TIMINGS = { downloadMs: 0, sessionMs: 0, transcribeMs: 0 };

function makeEpisode(characters: MotionEpisode["characters"] = [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }]): MotionEpisode {
  return {
    id: "ep-1",
    titleKo: "테스트 회차",
    titleEn: "Test episode",
    characters,
    cuts: [
      {
        id: "cut-1",
        imageUrl: "https://example.com/1.png",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: { cameraMove: "zoom-in", durationSeconds: 6, intensity: 0.5 },
        transitionIn: "fade",
        bgm: { sceneMood: "daily", crossfadeSeconds: 2 },
        dialogues: [{ id: "dlg-1", text: "첫 대사", characterId: "char-1", startOffsetSeconds: 1 }],
      },
    ],
  };
}

function output(segments: MotionWebtoonOnDeviceTranscribeOutput["segments"], filteredCount = 0): MotionWebtoonOnDeviceTranscribeOutput {
  return { segments, filteredCount, durationSeconds: 10, timings: TIMINGS, threads: 1 };
}

const SEGMENT_IN = { index: 0, startSeconds: 2, endSeconds: 3.5, text: "전사된 대사" };
const SEGMENT_OUT = { index: 1, startSeconds: 8, endSeconds: 9, text: "회차 밖 대사" };

/** 조율 함수를 멈춰 두고, 시험이 단계를 알리거나 끝내게 한다. */
function deferredRun() {
  const calls: MotionWebtoonOnDeviceTranscribeInput[] = [];
  let resolve: (value: MotionWebtoonOnDeviceTranscribeOutput) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  mocks.transcribe.mockImplementation((input) => {
    calls.push(input);
    return new Promise((onResolve, onReject) => {
      resolve = onResolve;
      reject = onReject;
    });
  });
  return {
    calls,
    resolve: (value: MotionWebtoonOnDeviceTranscribeOutput) => resolve(value),
    reject: (cause: unknown) => reject(cause),
  };
}

function renderView(episode = makeEpisode()) {
  const onEpisodeChange = vi.fn();
  const view = render(<MotionWebtoonOnDeviceTranscription episode={episode} onEpisodeChange={onEpisodeChange} />);
  const fileInput = () => view.container.querySelector('input[type="file"]') as HTMLInputElement;
  const chooseFile = (name = "voice.mp3") => {
    fireEvent.change(fileInput(), { target: { files: [new File(["fake"], name, { type: "audio/mpeg" })] } });
  };
  const chooseLanguage = (language: "ko" | "en") => {
    fireEvent.change(screen.getByRole("combobox", { name: /오디오 언어/u }), { target: { value: language } });
  };
  const runButton = () => screen.getByRole("button", { name: "이 기기에서 전사해 자막 만들기" }) as HTMLButtonElement;
  return { ...view, onEpisodeChange, fileInput, chooseFile, chooseLanguage, runButton };
}

function stubCoarsePointer() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)",
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  mocks.transcribe.mockReset();
  mocks.dispose.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: "ko" });
});

describe("모션 웹툰 기기 안 전사 화면", () => {
  it("키 없이 설명·내려받기 크기·정확도·기기 상한을 보여주고, 파일과 오디오 언어를 골라야 실행할 수 있다", () => {
    const { chooseFile, chooseLanguage, runButton } = renderView();
    expect(screen.getByText(/API 키 없이 이 브라우저에서 음성 인식 모델\(Whisper base\)을 돌려/u)).toBeTruthy();
    expect(screen.getByText(/처음 한 번 모델 약 79\.7MB와 실행 엔진 약 29\.5MB를 내려받아요/u)).toBeTruthy();
    expect(screen.getByText(/원본 모델의 단어 오류율은 약 28%예요/u)).toBeTruthy();
    expect(screen.getByText(/이 기기에서는 한 번에 10분, 128MB까지 전사할 수 있어요/u)).toBeTruthy();
    expect(screen.getByText("언어를 자동으로 알아내지 않아요. 오디오에서 말하는 언어를 골라 주세요.")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    // 오디오 언어는 화면 언어로 미리 고르지 않는다.
    expect((screen.getByRole("combobox", { name: /오디오 언어/u }) as HTMLSelectElement).value).toBe("");
    expect(runButton().disabled).toBe(true);
    chooseFile();
    expect(runButton().disabled).toBe(true);
    chooseLanguage("ko");
    expect(runButton().disabled).toBe(false);
  });

  it("고른 언어로 조율 함수를 부르고, 단계 문구와 진행 값을 차례로 보인 뒤 대사를 넣는다", async () => {
    const run = deferredRun();
    const { chooseFile, chooseLanguage, runButton, onEpisodeChange, fileInput } = renderView();
    chooseFile();
    chooseLanguage("en");
    fireEvent.click(runButton());
    await waitFor(() => expect(run.calls).toHaveLength(1));
    const call = run.calls[0];
    if (!call) throw new Error("조율 함수가 불리지 않았어요");
    expect(call.language).toBe("en");
    expect(call.deviceClass).toBe("standard");
    expect(call.file.name).toBe("voice.mp3");
    expect(fileInput().disabled).toBe(true);
    expect(screen.getByRole("button", { name: "취소" })).toBeTruthy();

    act(() => call.onStage({ kind: "decode" }));
    expect(screen.getByRole("status").textContent).toBe("오디오를 읽는 중…");
    const progress = () => screen.getByRole("progressbar", { name: "전사 진행률" }) as HTMLProgressElement;
    expect(progress().hasAttribute("value")).toBe(false);
    act(() => call.onStage({ kind: "download", fraction: 0.428 }));
    expect(screen.getByRole("status").textContent).toBe("음성 인식 모델을 내려받는 중… 42%");
    expect(progress().getAttribute("value")).toBe("42");
    expect(progress().getAttribute("max")).toBe("100");
    act(() => call.onStage({ kind: "session" }));
    expect(screen.getByRole("status").textContent).toBe("음성 인식을 준비하는 중… 처음에는 실행 엔진을 받느라 더 걸릴 수 있어요.");
    expect(progress().hasAttribute("value")).toBe(false);
    act(() => call.onStage({ kind: "transcribe", done: 1, total: 3 }));
    expect(screen.getByRole("status").textContent).toBe("음성을 글로 옮기는 중… 1/3 구간");
    expect(progress().getAttribute("value")).toBe("1");
    expect(progress().getAttribute("max")).toBe("3");

    await act(async () => run.resolve(output([SEGMENT_IN, SEGMENT_OUT], 2)));
    expect(onEpisodeChange).toHaveBeenCalledTimes(1);
    const next = onEpisodeChange.mock.calls[0]?.[0] as MotionEpisode;
    const added = next.cuts[0]?.dialogues.find((dialogue) => dialogue.text === "전사된 대사");
    expect(added?.startOffsetSeconds).toBe(2);
    expect(added?.characterId).toBe("char-1");
    expect(next.cuts[0]?.dialogues.some((dialogue) => dialogue.text === "첫 대사")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe(
      "전사한 대사 1개를 자막에 넣었어요(1초). 틀린 곳이 있을 수 있으니 확인해 고쳐 주세요. "
        + "회차 길이를 벗어난 구간 1개는 넣지 않았어요. 글자가 없거나 같은 말이 되풀이된 구간 2개는 넣지 않았어요.",
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
    // 같은 파일로 다시 넣지 않게 파일 입력을 비운다.
    expect(fileInput().files?.length ?? 0).toBe(0);
    expect(runButton().disabled).toBe(true);
  });

  it("[취소]를 누르면 실행을 끊고 취소를 알리며 회차를 바꾸지 않는다", async () => {
    const run = deferredRun();
    const { chooseFile, chooseLanguage, runButton, onEpisodeChange } = renderView();
    chooseFile();
    chooseLanguage("ko");
    fireEvent.click(runButton());
    await waitFor(() => expect(run.calls).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(run.calls[0]?.signal.aborted).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("전사를 취소했어요. 기존 대사는 그대로예요.");
    // 늦게 끝난 결과나 중단 오류는 버린다.
    await act(async () => run.resolve(output([SEGMENT_IN])));
    expect(onEpisodeChange).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("전사를 취소했어요. 기존 대사는 그대로예요.");
    expect(runButton().disabled).toBe(false);
  });

  it("넣을 대사가 없으면 회차 길이를, 인식된 대사가 없으면 소리와 언어를 확인하게 한다", async () => {
    mocks.transcribe.mockResolvedValueOnce(output([{ ...SEGMENT_OUT, index: 0 }]));
    const first = renderView();
    first.chooseFile();
    first.chooseLanguage("ko");
    fireEvent.click(first.runButton());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(
      "회차 길이 안에 넣을 대사가 없었어요. 회차 길이와 오디오 길이를 확인해 주세요. 회차 길이를 벗어난 구간 1개는 넣지 않았어요.",
    ));
    expect(first.onEpisodeChange).not.toHaveBeenCalled();
    cleanup();

    mocks.transcribe.mockResolvedValueOnce(output([], 3));
    const second = renderView();
    second.chooseFile();
    second.chooseLanguage("ko");
    fireEvent.click(second.runButton());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(
      "인식된 대사가 없어요. 말소리가 들어 있는지와 오디오 언어를 확인한 뒤 다시 시도해 주세요. "
        + "글자가 없거나 같은 말이 되풀이된 구간 3개는 넣지 않았어요.",
    ));
    expect(second.onEpisodeChange).not.toHaveBeenCalled();
  });

  it("실패 코드마다 문구와 자리표시를 채워 경고로 알리고, 파일을 바꾸면 경고를 지운다", async () => {
    const cases: ReadonlyArray<readonly [unknown, string]> = [
      [new MotionWebtoonWhisperError("modelLoad", 404), "음성 인식 모델을 받지 못했어요(HTTP 404). 잠시 뒤 다시 시도해 주세요."],
      [new MotionWebtoonWhisperError("modelLoad"), "음성 인식 모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요."],
      [new MotionWebtoonAudioError("too-large", { maxMb: 128 }), "이 기기에서는 오디오 파일을 128MB까지만 전사할 수 있어요. 파일을 나누거나 압축한 뒤 다시 골라 주세요."],
      [new MotionWebtoonAudioError("too-long", { maxMinutes: 10, actualMinutes: 12.5 }), "이 기기에서는 10분까지만 전사할 수 있어요(이 파일은 12.5분). 오디오를 나눈 뒤 다시 골라 주세요."],
      [new MotionWebtoonAudioError("silent"), "오디오에서 소리를 찾지 못했어요. 녹음이 들어 있는 파일인지 확인해 주세요."],
      [new MotionWebtoonWhisperError("timeout"), "전사가 너무 오래 걸려 멈췄어요. 오디오를 짧게 나눈 뒤 다시 시도해 주세요."],
      [new MotionWebtoonWhisperError("memory"), "기기 메모리가 부족해 전사를 끝내지 못했어요. 다른 탭을 닫거나 오디오를 짧게 나눈 뒤 다시 시도해 주세요."],
      [new Error("unexpected"), "음성을 글로 옮기다 멈췄어요. 다시 시도해 주세요. 기존 대사는 그대로예요."],
    ];
    for (const [cause, message] of cases) {
      mocks.transcribe.mockRejectedValueOnce(cause);
      const view = renderView();
      view.chooseFile();
      view.chooseLanguage("ko");
      fireEvent.click(view.runButton());
      await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(message));
      expect(view.onEpisodeChange).not.toHaveBeenCalled();
      view.chooseFile("other.wav");
      expect(screen.queryByRole("alert")).toBeNull();
      cleanup();
    }
  });

  it("메모리가 적은 기기면 실행할 때마다 계속할지 묻고, [취소]는 처음으로, [계속]은 실행으로 간다", async () => {
    stubCoarsePointer();
    mocks.transcribe.mockResolvedValue(output([SEGMENT_IN]));
    const { chooseFile, chooseLanguage, runButton } = renderView();
    expect(screen.getByText(/이 기기에서는 한 번에 5분, 64MB까지 전사할 수 있어요/u)).toBeTruthy();
    chooseFile();
    chooseLanguage("ko");
    fireEvent.click(runButton());
    expect(screen.getByRole("status").textContent).toBe("이 기기는 메모리가 적어 전사가 느리거나 탭이 다시 열릴 수 있어요. 계속할까요?");
    expect((screen.getByRole("combobox", { name: /오디오 언어/u }) as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(mocks.transcribe).not.toHaveBeenCalled();

    fireEvent.click(runButton());
    fireEvent.click(screen.getByRole("button", { name: "계속" }));
    await waitFor(() => expect(mocks.transcribe).toHaveBeenCalledTimes(1));
    expect(mocks.transcribe.mock.calls[0]?.[0].deviceClass).toBe("constrained");
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^전사한 대사 1개를 자막에 넣었어요/u));
  });

  it("실행 중 고른 화자가 지워지면 첫 캐릭터에게 맡기고, 캐릭터가 하나도 없으면 알린다", async () => {
    const hero: MotionEpisode["characters"][number] = { id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" };
    const sidekick: MotionEpisode["characters"][number] = { id: "char-2", nameKo: "조연", nameEn: "Sidekick", presetId: "narrator" };
    const run = deferredRun();
    const view = renderView(makeEpisode([hero, sidekick]));
    view.chooseFile();
    view.chooseLanguage("ko");
    fireEvent.change(screen.getByRole("combobox", { name: /전사 대사를 맡을 캐릭터/u }), { target: { value: "char-2" } });
    fireEvent.click(view.runButton());
    await waitFor(() => expect(run.calls).toHaveLength(1));
    view.rerender(<MotionWebtoonOnDeviceTranscription episode={makeEpisode([hero])} onEpisodeChange={view.onEpisodeChange} />);
    await act(async () => run.resolve(output([SEGMENT_IN])));
    const next = view.onEpisodeChange.mock.calls[0]?.[0] as MotionEpisode;
    expect(next.cuts[0]?.dialogues.find((dialogue) => dialogue.text === "전사된 대사")?.characterId).toBe("char-1");
    cleanup();

    const lonely = deferredRun();
    const solo = renderView();
    solo.chooseFile();
    solo.chooseLanguage("ko");
    fireEvent.click(solo.runButton());
    await waitFor(() => expect(lonely.calls).toHaveLength(1));
    solo.rerender(<MotionWebtoonOnDeviceTranscription episode={makeEpisode([])} onEpisodeChange={solo.onEpisodeChange} />);
    await act(async () => lonely.resolve(output([SEGMENT_IN])));
    expect(screen.getByRole("alert").textContent).toBe("전사는 끝났지만 대사를 맡길 캐릭터가 없어요. 캐릭터를 추가한 뒤 다시 시도해 주세요.");
    expect(solo.onEpisodeChange).not.toHaveBeenCalled();
  });

  it("닫히면 진행 중인 실행을 끊고 워커를 정리한다", async () => {
    const run = deferredRun();
    const view = renderView();
    view.chooseFile();
    view.chooseLanguage("ko");
    fireEvent.click(view.runButton());
    await waitFor(() => expect(run.calls).toHaveLength(1));
    view.unmount();
    expect(run.calls[0]?.signal.aborted).toBe(true);
    expect(mocks.dispose).toHaveBeenCalledTimes(1);
    await act(async () => run.reject(new DOMException("Aborted", "AbortError")));
    expect(view.onEpisodeChange).not.toHaveBeenCalled();
  });
});
