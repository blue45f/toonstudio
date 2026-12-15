// @vitest-environment jsdom

import { cleanup, fireEvent, render as renderReact, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactElement } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";

import { consumeStudioAiProjectHandoff } from "../ai/studio-ai-project-handoff";
import { createStudioProject } from "../project/project-library-store";
import {
  ensureStudioProjectFeatureSuite,
  readStudioProjectFeatureSuite,
  writeStudioProjectFeatureSuite,
} from "../project/project-feature-suite-store";
import { buildThreeWayPlotBranches } from "./studio-plot-branch-explorer";
import { StudioProjectAssistantPanel } from "./StudioProjectAssistantPanel";

function GuestSession({ children }: PropsWithChildren) {
  const session: SessionContextValue = {
    ready: true,
    data: null,
    status: "unauthenticated",
    update: async () => null,
  };
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

function render(element: ReactElement) {
  return renderReact(element, { wrapper: GuestSession });
}

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname}</output>;
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useApp.getState().setSessionIdentity(null, null);
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("buildThreeWayPlotBranches & StudioPlotBranchIdeatorCard", () => {
  it("스토리 바이블 캐릭터·세계관 설정을 결합해 서로 다른 3갈래 4컷 전개 분기를 생성한다", () => {
    const branches = buildThreeWayPlotBranches({
      prompt: "봉인된 종탑에서 오래된 열쇠를 발견한다",
      projectTitle: "새벽의 시계공",
      contextItems: [
        {
          id: "char-1",
          kind: "character",
          label: "카엘",
          summary: "기억을 잃은 시계 수리공",
          matchedByKeyword: true,
        },
        {
          id: "lore-1",
          kind: "lore",
          label: "자정의 종탑",
          summary: "시간이 멈춘 구시가지 중심 유적",
          matchedByKeyword: true,
        },
      ],
    });

    expect(branches).toHaveLength(3);
    expect(branches.map((b) => b.id)).toEqual([
      "direct-escalation",
      "twist-reframe",
      "intimate-suspense",
    ]);
    for (const branch of branches) {
      expect(branch.beats).toHaveLength(4);
      expect(branch.scrollTensionScore).toBeGreaterThanOrEqual(88);
    }
    expect(branches[0]?.titleKo).toContain("카엘");
    expect(branches[0]?.openingHookKo).toContain("자정의 종탑");
  });

  it("로그인이나 서버 키 없이도 3갈래 분기 비교, 4컷 사본 추가·되돌리기(Undo), 입력창 반영, 편집기 핸드오프가 동작한다", () => {
    createStudioProject(window.localStorage, {
      id: "project-branch-1",
      title: "그림자 정거장",
      kind: "webtoon",
    });

    const initialSuite = ensureStudioProjectFeatureSuite(window.localStorage, "project-branch-1");
    writeStudioProjectFeatureSuite(window.localStorage, {
      ...initialSuite,
      storyBeats: [
        {
          id: "existing-beat-1",
          sceneId: "scene:1",
          order: 0,
          kind: "setup",
          summary: "기존 1컷 프롤로그",
          dialogue: "",
          characterIds: [],
          locationId: null,
        },
      ],
    });

    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
    render(
      <MemoryRouter initialEntries={["/studio/p/project-branch-1/story"]}>
        <StudioProjectAssistantPanel
          projectId="project-branch-1"
          section="story"
          locale="ko"
          fetchImpl={fetchMock}
        />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("studio-plot-branch-ideator-card")).toBeTruthy();

    // 분기 A 선택 후 4컷 사본 추가 -> 기존 1컷 + 신규 4컷 = 5컷 보존 검증
    fireEvent.click(screen.getByTestId("plot-branch-option-direct-escalation"));
    fireEvent.click(screen.getByTestId("plot-branch-append-beats-btn"));

    const afterAppend = readStudioProjectFeatureSuite(window.localStorage, "project-branch-1");
    expect(afterAppend?.storyBeats).toHaveLength(5);
    expect(afterAppend?.storyBeats[0]?.id).toBe("existing-beat-1");

    // 방금 추가한 4컷만 되돌리기 -> 기존 1컷 완벽 유지
    const undoBtn = screen.getByTestId("plot-branch-undo-beats-btn");
    fireEvent.click(undoBtn);
    const afterUndo = readStudioProjectFeatureSuite(window.localStorage, "project-branch-1");
    expect(afterUndo?.storyBeats).toHaveLength(1);
    expect(afterUndo?.storyBeats[0]?.id).toBe("existing-beat-1");

    // 분기 C 요청 입력창으로 불러오기
    fireEvent.click(screen.getByTestId("plot-branch-option-intimate-suspense"));
    fireEvent.click(screen.getByTestId("plot-branch-load-prompt-btn"));
    const promptInput = screen.getByLabelText("요청 내용") as HTMLTextAreaElement;
    expect(promptInput.value).toContain("[인서트 샷]");

    // 이 분기로 편집기 콘티 열기 -> 원타임 핸드오프 기록 및 라우팅 검증
    fireEvent.click(screen.getByTestId("plot-branch-open-editor-btn"));
    expect(screen.getByLabelText("location").textContent).toBe(
      "/studio/work/project-branch-1/comic",
    );
    const handoff = consumeStudioAiProjectHandoff(window.sessionStorage, "project-branch-1");
    expect(handoff?.tool).toBe("composition");
    expect(handoff?.prompt).toContain("[인서트 샷]");
  });
});
