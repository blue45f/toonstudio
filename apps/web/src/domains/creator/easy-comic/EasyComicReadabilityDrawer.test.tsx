// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION } from "@/shared/ai/user-ai-types";

import { createStarterEasyComicProject } from "./easy-comic-director";
import { NO_GEMINI_KEY_NOTICE_KO } from "./easy-comic-readability-qa";
import { EasyComicReadabilityDrawer } from "./EasyComicReadabilityDrawer";

afterEach(() => {
  cleanup();
  lockUserAi();
  resetFreeAiRuntimeBudget();
  vi.restoreAllMocks();
});

describe("EasyComicReadabilityDrawer (컷 가독성 사전 점검 서랍)", () => {
  it("기본 접힘 상태로 렌더되고 얼굴 겹침 이슈 발견 시 원클릭 자동 다듬기가 onUpdateBubble을 호출한다", () => {
    const project = createStarterEasyComicProject("four-cut-grid");
    const collidedPanel = {
      ...project.panels[0]!,
      shotAngle: "closeup" as const,
      bubble: { ...project.panels[0]!.bubble, speakerSlot: "left" as const, offsetX: 0, offsetY: 140 },
    };
    const onUpdateBubble = vi.fn();
    const onAutoFixApplied = vi.fn();

    render(
      <MemoryRouter>
        <EasyComicReadabilityDrawer
          panel={collidedPanel}
          panelIndex={0}
          characters={project.characters}
          formatId="four-cut-grid"
          onUpdateBubble={onUpdateBubble}
          onAutoFixApplied={onAutoFixApplied}
        />
      </MemoryRouter>,
    );

    const drawer = screen.getByTestId("easy-comic-readability-drawer") as HTMLDetailsElement;
    expect(drawer.open).toBe(false);
    expect(screen.getByTestId("easy-comic-readability-badge").textContent).toMatch(/이슈 [1-9]\d*건/u);

    // 서랍 열기 -> 이슈 목록, 자동 다듬기, AI 설정 안내 확인
    fireEvent.click(drawer.querySelector("summary")!);
    expect(screen.getByTestId("easy-comic-readability-issues").textContent).toContain("말풍선이 인물 얼굴을 가림");
    expect(screen.getByTestId("easy-comic-readability-ai-notice").textContent).toBe(NO_GEMINI_KEY_NOTICE_KO);
    expect(screen.getByRole("link", { name: /AI 설정\(\/studio\/ai-lab\) 열기/ }).getAttribute("href")).toBe("/studio/ai-lab");

    fireEvent.click(screen.getByTestId("easy-comic-readability-autofix-btn"));
    expect(onUpdateBubble).toHaveBeenCalledTimes(1);
    const patch = onUpdateBubble.mock.calls[0]?.[0] as { offsetX: number; offsetY: number };
    expect(patch.offsetY).toBeLessThan(140);
    expect(onAutoFixApplied).toHaveBeenCalledTimes(1);
  });

  it("본인 무료 Gemini 키가 연결된 경우 심화 비전 점검 버튼이 활성화되고 결과를 표시한다", async () => {
    setUserAiConfiguration({
      ...structuredClone(EMPTY_AI_CONFIGURATION),
      connections: [
        {
          id: "quick-gemini",
          label: "Google Gemini",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
          apiKey: "AIzaSyDrawerFreeKeyExample0000000001",
          textModel: "gemini-2.5-flash",
          imageModel: "",
          imageGenerationPath: "/images/generations",
          imageEditPath: "/images/edits",
          chatCompletionsPath: "/chat/completions",
          costPolicy: "provider-free-tier",
          enabled: true,
          priority: 100,
        },
      ],
      assignments: { text: "quick-gemini", image: null, inference: null, "three-d": null },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summaryKo: "말풍선 위치가 인물 시선과 자연스럽게 이어져요.",
                        suggestionsKo: ["대사 호흡이 모바일 컷에 알맞아요."],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const project = createStarterEasyComicProject("four-cut-grid");
    render(
      <EasyComicReadabilityDrawer
        panel={project.panels[2]!}
        panelIndex={2}
        characters={project.characters}
        formatId="four-cut-grid"
        onUpdateBubble={vi.fn()}
      />,
    );

    expect(screen.getByTestId("easy-comic-readability-badge").textContent).toBe("이슈 0건 · 통과");
    const visionBtn = screen.getByTestId("easy-comic-readability-vision-btn");
    fireEvent.click(visionBtn);

    await waitFor(() => {
      expect(screen.getByTestId("easy-comic-readability-vision-result").textContent).toContain(
        "말풍선 위치가 인물 시선과 자연스럽게 이어져요.",
      );
    });
  });
});
