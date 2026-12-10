// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getUserAiSnapshot,
  setUserAiConfiguration,
} from "@/shared/ai/user-ai-store";
import {
  EMPTY_AI_CONFIGURATION,
  type UserAiConfiguration,
} from "@/shared/ai/user-ai-types";

import type { MotionEpisode } from "./motion-webtoon-model";
import { MotionWebtoonGroqTranscriptionBlock } from "./MotionWebtoonGroqTranscriptionBlock";

// REA 15회차에 자막 패널 시험에서 옮긴 Groq 전사 시험. 운영 CSP가 api.groq.com을 막는 동안 섹션은 이 블록을 그리지
// 않으므로(GROQ_TRANSCRIPTION_UI_ALLOWED) 블록을 직접 렌더해 BYOK 경로를 계속 지킨다.

function makeEpisode(): MotionEpisode {
  return {
    id: "ep-1",
    titleKo: "테스트 회차",
    titleEn: "Test episode",
    characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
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

const initialConfiguration = getUserAiSnapshot().configuration;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setUserAiConfiguration(initialConfiguration);
});

function groqConfiguration(): UserAiConfiguration {
  return {
    ...structuredClone(EMPTY_AI_CONFIGURATION),
    connections: [
      {
        id: "groq-1",
        label: "Groq",
        baseUrl: "https://api.groq.com/openai/v1",
        apiKey: "gsk_test_key_123",
        textModel: "llama-3.3-70b-versatile",
        imageModel: "",
        imageGenerationPath: "/images/generations",
        imageEditPath: "/images/edits",
        chatCompletionsPath: "/chat/completions",
        costPolicy: "provider-free-tier",
        enabled: true,
        priority: 100,
        apiKeys: [
          { id: "key-1", label: "기본 키", apiKey: "gsk_test_key_123", enabled: true, priority: 100 },
        ],
        models: [
          {
            id: "text-1",
            label: "Llama",
            model: "llama-3.3-70b-versatile",
            capability: "text",
            enabled: true,
            priority: 100,
          },
        ],
      },
    ],
  };
}

function renderOpenBlock(onEpisodeChange = vi.fn()) {
  const view = render(<MotionWebtoonGroqTranscriptionBlock episode={makeEpisode()} onEpisodeChange={onEpisodeChange} />);
  const details = view.container.querySelector("details.mw-transcribe-groq") as HTMLDetailsElement;
  expect(details.open).toBe(false);
  expect(screen.getByText("본인 Groq 키로 전사(선택)").tagName).toBe("SUMMARY");
  details.open = true;
  const fileInput = view.container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(fileInput, {
    target: { files: [new File(["fake"], "voice.mp3", { type: "audio/mpeg" })] },
  });
  return { ...view, onEpisodeChange };
}

describe("MotionWebtoonGroqTranscriptionBlock", () => {
  it("고른 오디오 언어를 multipart language로 보내고 전사 구간을 컷 오프셋 대사로 넣는다", async () => {
    setUserAiConfiguration(groqConfiguration());
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          text: "전사된 대사",
          language: "en",
          duration: 6,
          segments: [{ start: 2, end: 3.5, text: "전사된 대사" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { onEpisodeChange } = renderOpenBlock();
    const run = screen.getByText("전사해 자막 만들기") as HTMLButtonElement;
    // 오디오 언어를 고르기 전에는 실행할 수 없다(화면 언어로 미리 고르지 않는다).
    expect(run.disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox", { name: /오디오 언어/u }), { target: { value: "en" } });
    expect(run.disabled).toBe(false);
    fireEvent.click(run);
    await waitFor(() => expect(onEpisodeChange).toHaveBeenCalledTimes(1));
    const body = fetchMock.mock.calls[0]?.[1]?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get("language")).toBe("en");
    const next = onEpisodeChange.mock.calls[0]?.[0] as MotionEpisode;
    const added = next.cuts[0]?.dialogues.find((dialogue) => dialogue.text === "전사된 대사");
    expect(added?.startOffsetSeconds).toBe(2);
    expect(added?.characterId).toBe("char-1");
    // 기존 대사는 그대로 남는다.
    expect(next.cuts[0]?.dialogues.some((dialogue) => dialogue.text === "첫 대사")).toBe(true);
    await waitFor(() =>
      expect(screen.getByText(/전사한 대사 1개를 자막에 넣었어요/)).toBeTruthy(),
    );
  });

  it("전사가 인증 오류면 오류를 안내하고 회차를 바꾸지 않는다", async () => {
    setUserAiConfiguration(groqConfiguration());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: "Invalid API Key" } }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const { onEpisodeChange } = renderOpenBlock();
    fireEvent.change(screen.getByRole("combobox", { name: /오디오 언어/u }), { target: { value: "ko" } });
    fireEvent.click(screen.getByText("전사해 자막 만들기"));
    await waitFor(() =>
      expect(screen.getByText(/Groq 키 인증에 실패했어요/)).toBeTruthy(),
    );
    expect(onEpisodeChange).not.toHaveBeenCalled();
  });
});
