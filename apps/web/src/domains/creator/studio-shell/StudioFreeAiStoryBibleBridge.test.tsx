// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { upsertStoryCharacterProfile } from "../planning/studio-character-profile";
import { readStudioProjectPlanning } from "../planning/studio-planning-store";
import { saveStudioWorldLoreEntries } from "../planning/studio-world-lore-store";
import { updateStudioProjectStory } from "../project/project-feature-adapters";
import { readStudioProjectFeatureSuite } from "../project/project-feature-suite-store";
import { ensureStudioProjectWorkspaceState } from "../project/project-workspace-store";

import { StudioFreeAiAssistWorkbench } from "./StudioFreeAiAssistWorkbench";

const PROJECT_ID = "proj-story-bible-ai";

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

function seedStoryBibleAndLore() {
  const ws = ensureStudioProjectWorkspaceState(window.localStorage, PROJECT_ID);
  const bible = {
    ...ws.story.bible,
    characters: [
      {
        id: "char-seori",
        name: "서리",
        aliases: ["북부 검성"],
        defaultCostumeId: null,
        defaultAppearanceId: null,
      },
    ],
    locations: [
      {
        id: "loc-northgate",
        name: "북문 폐역",
        description: "안개가 걷히지 않는 종착역",
      },
    ],
  };
  const narrative = upsertStoryCharacterProfile(ws.story.narrative, {
    characterId: "char-seori",
    personality: "과묵하지만 약속을 끝까지 지킨다",
    speechStyle: "짧은 단문 반말",
    background: "북문 수비대 출신",
    motivation: "실종된 동생을 찾는다",
    signatureLines: ["안개가 걷히기 전에 출발한다."],
    appearanceNotes: "은빛 단발",
  });
  updateStudioProjectStory(window.localStorage, PROJECT_ID, {
    bible,
    states: ws.story.states,
    transitions: ws.story.transitions,
    narrative,
  });
  saveStudioWorldLoreEntries(window.localStorage, PROJECT_ID, [
    {
      id: "lore-rule-1",
      kind: "rule",
      name: "잔향 공명",
      aliases: ["잔향"],
      summary: "기억이 깃든 유물을 만지면 직전 장면이 재현되는 규칙",
      details: "",
      eraLabel: "",
      timelineOrder: null,
      relatedEntryIds: [],
      characterIds: ["char-seori"],
      origin: "authored",
      status: "confirmed",
      version: 1,
      appliesToWorkIds: [],
      appliesToSeasonLabels: [],
    },
  ]);
}

describe("StudioFreeAiAssistWorkbench 스토리 바이블 자동 문맥 및 1클릭 비파괴 반영·Undo", () => {
  it("입력 텍스트의 인물·장소·로어북 키워드를 실시간 감지해 프롬프트에 주입하고 컷 비트를 사본 반영·되돌린다", async () => {
    seedStoryBibleAndLore();
    const sentPayloads: { inputText: string; dataClass: string }[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      if (init?.method === "POST") {
        sentPayloads.push(JSON.parse(String(init.body)) as { inputText: string; dataClass: string });
        return Response.json({
          provider: "groq-free",
          providerTier: "cloud-free",
          model: "test-model",
          result: {
            mode: "script-to-cuts",
            data: {
              episodeGoal: "서리가 북문 폐역에서 잔향 공명을 확인한다.",
              pacingTip: "도입 와이드 후 소품 클로즈업으로 호흡을 조인다.",
              cuts: [
                {
                  cutNumber: 1,
                  beatKind: "setup",
                  shotType: "와이드 전경",
                  visualAction: "북문 폐역에 안개가 깔린다",
                  dialogue: "여기가 마지막 기록 지점이야.",
                  scrollGapHint: "160px 여백",
                },
                {
                  cutNumber: 2,
                  beatKind: "reveal",
                  shotType: "익스트림 클로즈업",
                  visualAction: "서리의 손끝에서 잔향 공명이 빛난다",
                  dialogue: "찾았다.",
                  scrollGapHint: "240px 반전 여백",
                },
              ],
            },
          },
        });
      }
      return new Response(null, { status: 503 });
    };

    render(
      <StudioFreeAiAssistWorkbench
        projectId={PROJECT_ID}
        projectTitle="북문의 잔향"
        initialMode="script-to-cuts"
        fetchImpl={fetchImpl}
      />,
    );

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "서리가 북문 폐역에서 잔향 공명을 일으킨다." },
    });

    const contextBar = screen.getByTestId("free-ai-story-bible-context-bar");
    expect(contextBar.textContent).toContain("서리");
    expect(contextBar.textContent).toContain("북문 폐역");
    expect(contextBar.textContent).toContain("잔향 공명");

    const confirm = screen.getByRole<HTMLInputElement>("checkbox", { name: /Cloudflare.*Groq/u });
    const toggle = screen.getByTestId("free-ai-story-bible-toggle-btn");
    fireEvent.click(confirm);
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(confirm.checked).toBe(false);
    fireEvent.click(confirm);
    fireEvent.click(screen.getByRole("button", { name: "₩0 무료 AI 실행" }));
    const resultCard = await screen.findByTestId("studio-free-ai-workbench-result");
    expect(sentPayloads[0].dataClass).toBe("public");
    expect(sentPayloads[0].inputText).toContain("[작품 설정집 문맥]");
    expect(sentPayloads[0].inputText).toContain("서리: 과묵하지만 약속을 끝까지 지킨다");

    fireEvent.click(within(resultCard).getByTestId("free-ai-apply-to-project-btn"));
    const afterApplyBeats = readStudioProjectFeatureSuite(window.localStorage, PROJECT_ID)?.storyBeats ?? [];
    expect(afterApplyBeats).toHaveLength(6);
    expect(screen.getByTestId("free-ai-project-apply-notice").textContent).toContain("사본으로 추가했어요");

    fireEvent.click(within(resultCard).getByTestId("free-ai-undo-project-btn"));
    const afterUndoBeats = readStudioProjectFeatureSuite(window.localStorage, PROJECT_ID)?.storyBeats ?? [];
    expect(afterUndoBeats).toHaveLength(3);
  });

  it("아이디어 리믹스 결과를 1화 기획 노트에 비파괴 추가하고 Undo로 복원한다", async () => {
    const fetchImpl: typeof fetch = async () => {
      throw new Error("offline");
    };

    render(
      <StudioFreeAiAssistWorkbench
        projectId={PROJECT_ID}
        initialMode="idea-remix"
        fetchImpl={fetchImpl}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "₩0 무료 AI 실행" }));
    const resultCard = await screen.findByTestId("studio-free-ai-workbench-result");
    fireEvent.click(within(resultCard).getByTestId("free-ai-apply-to-project-btn"));

    const afterApply = readStudioProjectPlanning(window.localStorage, PROJECT_ID)?.plans[0]?.readerReactionMemo ?? "";
    expect(afterApply.length).toBeGreaterThan(10);

    fireEvent.click(within(resultCard).getByTestId("free-ai-undo-project-btn"));
    const afterUndo = readStudioProjectPlanning(window.localStorage, PROJECT_ID)?.plans[0]?.readerReactionMemo ?? null;
    expect(afterUndo).toBeNull();
  });
});
