// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

// REA 15회차에 자막 패널 시험에서 옮긴 Groq 전사 시험. 섹션은 운영 CSP 허용 여부(GROQ_TRANSCRIPTION_UI_ALLOWED)에 따라
// 이 블록을 그리거나 숨기므로, 그 값과 상관없이 블록을 직접 렌더해 BYOK 경로를 지킨다.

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

  it("<details> 안의 칸도 부모 .mw-transcribe와 같은 세로 간격을 받는다(flex gap이 닿지 않는 자리)", () => {
    const { container } = render(<MotionWebtoonGroqTranscriptionBlock episode={makeEpisode()} onEpisodeChange={vi.fn()} />);
    const details = container.querySelector("details.mw-transcribe-groq") as HTMLDetailsElement;
    // 간격 규칙은 직계 자식 선택자라, 요약과 입력 칸·실행 칸이 모두 <details>의 직계 자식이어야 닿는다.
    const children = Array.from(details.children);
    expect(children[0]?.tagName).toBe("SUMMARY");
    expect(children.some((child) => child.classList.contains("mw-fieldrow"))).toBe(true);
    expect(children.some((child) => child.classList.contains("mw-caption-actions"))).toBe(true);
    const css = readFileSync(resolve(process.cwd(), "apps/web/src/domains/creator/motion-webtoon/motion-webtoon.css"), "utf8");
    const parentGap = /\.mw-transcribe \{[^}]*\bgap: ([^;]+);/u.exec(css)?.[1];
    const groqRule = /\.mw-transcribe-groq > :not\(summary\) \+ \* \{([^}]*)\}/u.exec(css)?.[1];
    expect(parentGap).toBe("0.5rem");
    expect(groqRule).toContain("margin-top: 0.5rem;");
  });
});
