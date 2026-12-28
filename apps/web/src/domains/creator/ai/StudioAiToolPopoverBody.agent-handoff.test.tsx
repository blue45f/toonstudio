// @vitest-environment jsdom
/**
 * 실제 진입 경로(StudioAiToolPopoverBody → StudioAiAssistHub → StudioAgentEntryPanel
 * → StudioAgentLoopDrawer)가 sessionStorage 슬롯으로 떨어지지 않고
 * StudioLiveCanvasBridge.commitPages로 현재 활성 페이지에 반영·되돌리기되는지 검증한다.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AGENT_ASSEMBLED_PAGE_HANDOFF_KEY } from "./agent-loop/studio-agent-storyboard-step";
import { StudioAiToolPopoverBody } from "./StudioAiToolPopoverBody";
import {
  StudioLiveCanvasBridgeContext,
  type StudioLiveCanvasBridgeValue,
} from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";

import type { PageState } from "../project/page-state";
import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";

vi.mock("../studio-page-lazy-ui", async () => {
  const { StudioAiAssistHub } = await import("./StudioAiAssistHub");
  const Empty = () => null;
  return {
    StudioAdvancedAiTools: Empty,
    StudioAiAssistHub,
    StudioAiBackgroundPanel: Empty,
    StudioAiCharacterConsistencyPanel: Empty,
    StudioAiLoraTrainingPanel: Empty,
    StudioAiCompositionPanel: Empty,
    StudioDialogueSuggestPanel: Empty,
    StudioIntegrationsSettingsPanel: Empty,
    StudioPaletteSuggestPanel: Empty,
    StudioStockImagePanel: Empty,
    preloadStudioIntegrationsSettingsPanel: vi.fn(),
    preloadStudioStockImagePanel: vi.fn(),
  };
});
vi.mock("../workspace/chrome-tool-buttons", () => ({
  StudioMenuPopoverHeader: () => null,
  StudioMenuSubtabs: () => null,
}));
vi.mock("../workspace/server-ai-client", () => ({
  useStudioServerFreeImageStatus: () => null,
}));
vi.mock("../StudioLazySurfaceFallback", () => ({ StudioPanelLoading: () => null }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: null, ready: true, status: "unauthenticated" }),
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/ai/user-ai-store")>();
  return {
    ...actual,
    useUserAi: () => undefined,
    userAiAutomaticExternalConnectionsForCapability: () => [],
  };
});
vi.mock("./studio-ai-personal-image-route", () => ({ useStudioPersonalImageRoute: () => false }));
vi.mock("./StudioAiEpisodeProductionGateway", () => ({ StudioAiEpisodeProductionGateway: () => null }));
vi.mock("./StudioAiGenerationQueueGateway", () => ({ StudioAiGenerationQueueGateway: () => null }));
vi.mock("./StudioAiSuperSuiteGateway", () => ({ StudioAiSuperSuiteGateway: () => null }));
vi.mock("./studio-ai-episode-production-loader", () => ({ preloadStudioAiEpisodeProductionModal: vi.fn() }));
vi.mock("./studio-ai-super-suite-loader", () => ({ preloadStudioAiSuperSuiteModal: vi.fn() }));
vi.mock("./StudioProductionWorkflowPanel", () => ({ StudioProductionWorkflowPanel: () => null }));
vi.mock("./world/StudioComicWorldDraftButton", () => ({ StudioComicWorldDraftButton: () => null }));

function makePage(id: string, name: string): PageState {
  return {
    id,
    name,
    bg: "#ffffff",
    bgGrad: null,
    canvasW: 720,
    canvasH: 1080,
    elements: [],
  };
}

function makeToolBelt(activePage: PageState, overrides: Partial<StudioToolBeltContentProps> = {}): StudioToolBeltContentProps {
  return {
    activePage,
    activeServerAiProviderLabel: "",
    activeSurfaceReviewLocked: false,
    aiAssistTool: "dialogue",
    aiBgBusy: false,
    aiBgError: null,
    aiBgPrompt: "",
    aiBgSize: "1024x1024",
    aiCharacterBusy: false,
    aiCharacterError: null,
    aiCharacterPrompt: "",
    aiCompositionDraft: "",
    aiDialogueSuggestBusy: false,
    aiDialogueSuggestCandidates: null,
    aiDialogueSuggestError: null,
    aiDialogueSuggestIncludeContext: false,
    aiDialogueSuggestSituation: "",
    aiPaletteSuggestBusy: false,
    aiPaletteSuggestError: null,
    aiPaletteSuggestion: null,
    aiPaletteSuggestMood: "",
    aiPaletteSuggestSavedMsg: null,
    aiRecentPrompts: { version: 1, entries: [] },
    aiSettings: {},
    collaborationDocumentLocked: false,
    configuredServerAiProviders: [],
    masterEditMode: false,
    menu: "aiAssist",
    pageEditLocked: false,
    selected: null,
    serverAiProvider: "auto",
    serverAiStatus: null,
    setAiAssistTool: vi.fn(),
    setAiBgPrompt: vi.fn(),
    setAiBgSize: vi.fn(),
    setAiCharacterPrompt: vi.fn(),
    setAiCompositionDraft: vi.fn(),
    setAiDialogueSuggestIncludeContext: vi.fn(),
    setAiDialogueSuggestSituation: vi.fn(),
    setAiPaletteSuggestMood: vi.fn(),
    setAiRecentPrompts: vi.fn(),
    setBg3dOpen: vi.fn(),
    setDialogueTranslateOpen: vi.fn(),
    setMenu: vi.fn(),
    setScenarioOpen: vi.fn(),
    setMannequinPoserOpen: vi.fn(),
    setTool: vi.fn(),
    textAiConfigured: false,
    textAiTransport: { mode: "local" },
    stableHandlers: {
      addDialogueSuggestionToScript: vi.fn(),
      addRenderedImage: vi.fn(),
      announceDrawingShortcut: vi.fn(),
      applyAiAssistPresetPrompt: vi.fn(),
      beginTrackedStudioAiOperation: vi.fn(),
      cancelSuggestDialogueLines: vi.fn(),
      disarmAllPixelTools: vi.fn(),
      executeSuggestColorPalette: vi.fn(),
      executeSuggestDialogueLines: vi.fn(),
      insertAiCompositionNote: vi.fn(),
      insertDialogueSuggestionToSelected: vi.fn(),
      insertStockImage: vi.fn(),
      onCancelAiBackground: vi.fn(),
      onCancelAiCharacter: vi.fn(),
      onCancelSuggestColorPalette: vi.fn(),
      onGenerateAiBackground: vi.fn(),
      onGenerateAiCharacter: vi.fn(),
      pendingTextAiProviderContext: vi.fn(),
      openInspectorRoute: vi.fn(),
      saveSuggestedPaletteToLibrary: vi.fn(),
      settleTrackedTextAiOperation: vi.fn(),
      updateAiSettings: vi.fn(),
      updateServerAiProvider: vi.fn(),
    },
    ...overrides,
  } as unknown as StudioToolBeltContentProps;
}

describe("StudioAiToolPopoverBody → 에이전트 콘티 캔버스 반영 연결", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it("실제 허브 진입 경로에서 sessionStorage 대신 활성 페이지에 반영하고 되돌린다", async () => {
    const page1 = makePage("page-1", "1화 1쪽");
    const page2 = makePage("page-2", "1화 2쪽");
    let latestPages: PageState[] = [page1, page2];
    const settlePendingFill = vi.fn();
    const commitPages = vi.fn((nextPages: PageState[]) => {
      latestPages = nextPages;
      return true;
    });
    const bridge: StudioLiveCanvasBridgeValue = {
      projectId: "proj-1",
      documentTitleKo: "테스트 원고",
      pages: latestPages,
      readPages: () => latestPages,
      settlePendingFill,
      currentPageId: "page-1",
      commitPages,
    };

    render(
      <StudioLiveCanvasBridgeContext.Provider value={bridge}>
        <StudioAiToolPopoverBody toolBelt={makeToolBelt(page1)} />
      </StudioLiveCanvasBridgeContext.Provider>,
    );

    fireEvent.change(screen.getByLabelText("AI 지시 한 줄"), {
      target: { value: "1컷\n서준: 문을 열어!" },
    });
    fireEvent.click(screen.getByTestId("studio-agent-plan-preview-button"));

    const drawer = await screen.findByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");

    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    const rollbackBtn = await within(drawer).findByTestId("studio-agent-rollback-storyboard-button");

    expect(settlePendingFill).toHaveBeenCalledTimes(2);
    expect(commitPages).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY)).toBeNull();
    expect(latestPages[0]!.elements.length).toBeGreaterThan(0);
    expect(latestPages[1]).toEqual(page2);
    expect(drawer.textContent).toContain("현재 캔버스에 반영했어요");
    expect(drawer.textContent).not.toContain("sessionStorage");

    fireEvent.click(rollbackBtn);
    expect(commitPages).toHaveBeenCalledTimes(2);
    expect(latestPages[0]).toEqual(page1);
    expect(latestPages[1]).toEqual(page2);
  });

  it("조립 전에 확정한 채우기를 보존한 채 콘티를 반영하고 되돌릴 때도 유지한다", async () => {
    const page1 = makePage("page-1", "1화 1쪽");
    const page2 = makePage("page-2", "1화 2쪽");
    let latestPages: PageState[] = [page1, page2];
    const editedPage = { ...page1, bg: "#ff00ff" };
    let hasPendingFill = true;
    const settlePendingFill = vi.fn(() => {
      if (!hasPendingFill) return;
      hasPendingFill = false;
      latestPages = [editedPage, page2];
    });
    const commitPages = vi.fn((nextPages: PageState[]) => {
      latestPages = nextPages;
      return true;
    });
    const bridge: StudioLiveCanvasBridgeValue = {
      projectId: "proj-1",
      documentTitleKo: "테스트 원고",
      pages: latestPages,
      readPages: () => latestPages,
      settlePendingFill,
      currentPageId: "page-1",
      commitPages,
    };

    render(
      <StudioLiveCanvasBridgeContext.Provider value={bridge}>
        <StudioAiToolPopoverBody toolBelt={makeToolBelt(page1)} />
      </StudioLiveCanvasBridgeContext.Provider>,
    );

    fireEvent.change(screen.getByLabelText("AI 지시 한 줄"), {
      target: { value: "1컷\n서준: 문을 열어!" },
    });
    fireEvent.click(screen.getByTestId("studio-agent-plan-preview-button"));

    const drawer = await screen.findByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");

    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    const rollbackBtn = await within(drawer).findByTestId("studio-agent-rollback-storyboard-button");
    expect(settlePendingFill).toHaveBeenCalledTimes(2);
    expect(commitPages).toHaveBeenCalledTimes(1);
    expect(latestPages[0]!.bg).toBe("#ff00ff");
    expect(latestPages[0]!.elements.length).toBeGreaterThan(0);
    expect(latestPages[1]).toBe(page2);

    fireEvent.click(rollbackBtn);
    expect(commitPages).toHaveBeenCalledTimes(2);
    expect(latestPages[0]).toEqual(editedPage);
    expect(latestPages[1]).toBe(page2);
  });

  it("비동기 조립 중 같은 페이지가 바뀌면 덮어쓰지 않고 재시도 가능 상태로 돌린다", async () => {
    const page1 = makePage("page-1", "1화 1쪽");
    const page2 = makePage("page-2", "1화 2쪽");
    let latestPages: PageState[] = [page1, page2];
    const editedPage = { ...page1, bg: "#ff00ff" };
    let settleCalls = 0;
    const settlePendingFill = vi.fn(() => {
      settleCalls += 1;
      if (settleCalls === 2) latestPages = [editedPage, page2];
    });
    const commitPages = vi.fn((nextPages: PageState[]) => {
      latestPages = nextPages;
      return true;
    });
    const bridge: StudioLiveCanvasBridgeValue = {
      projectId: "proj-1",
      documentTitleKo: "테스트 원고",
      pages: latestPages,
      readPages: () => latestPages,
      settlePendingFill,
      currentPageId: "page-1",
      commitPages,
    };

    render(
      <StudioLiveCanvasBridgeContext.Provider value={bridge}>
        <StudioAiToolPopoverBody toolBelt={makeToolBelt(page1)} />
      </StudioLiveCanvasBridgeContext.Provider>,
    );

    fireEvent.change(screen.getByLabelText("AI 지시 한 줄"), {
      target: { value: "1컷\n서준: 문을 열어!" },
    });
    fireEvent.click(screen.getByTestId("studio-agent-plan-preview-button"));

    const drawer = await screen.findByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");

    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    await waitFor(() => expect(drawer.textContent).toContain("현재 캔버스에 콘티를 반영하지 못했어요"));
    expect(settlePendingFill).toHaveBeenCalledTimes(2);
    expect(commitPages).not.toHaveBeenCalled();
    expect(latestPages[0]).toBe(editedPage);
    expect(latestPages[1]).toBe(page2);
    expect(window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY)).toBeNull();
    expect(within(drawer).queryByTestId("studio-agent-rollback-storyboard-button")).toBeNull();
    expect(assembleRow.getAttribute("data-step-status")).toBe("failed");
    expect(assembleRow.textContent).not.toContain("조립을 완료했어요");
    expect(within(assembleRow).getByRole<HTMLButtonElement>("button", { name: "실행" }).disabled).toBe(false);
  });

  it("조립 이후 같은 페이지 편집을 되돌리기로 덮어쓰지 않는다", async () => {
    const page1 = makePage("page-1", "1화 1쪽");
    const page2 = makePage("page-2", "1화 2쪽");
    let latestPages: PageState[] = [page1, page2];
    const settlePendingFill = vi.fn();
    const commitPages = vi.fn((nextPages: PageState[]) => {
      latestPages = nextPages;
      return true;
    });
    const bridge: StudioLiveCanvasBridgeValue = {
      projectId: "proj-1",
      documentTitleKo: "테스트 원고",
      pages: latestPages,
      readPages: () => latestPages,
      settlePendingFill,
      currentPageId: "page-1",
      commitPages,
    };

    render(
      <StudioLiveCanvasBridgeContext.Provider value={bridge}>
        <StudioAiToolPopoverBody toolBelt={makeToolBelt(page1)} />
      </StudioLiveCanvasBridgeContext.Provider>,
    );

    fireEvent.change(screen.getByLabelText("AI 지시 한 줄"), {
      target: { value: "1컷\n서준: 문을 열어!" },
    });
    fireEvent.click(screen.getByTestId("studio-agent-plan-preview-button"));

    const drawer = await screen.findByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");

    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    const rollbackBtn = await within(drawer).findByTestId("studio-agent-rollback-storyboard-button");

    expect(settlePendingFill).toHaveBeenCalledTimes(2);
    expect(commitPages).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY)).toBeNull();
    expect(latestPages[0]!.elements.length).toBeGreaterThan(0);
    expect(latestPages[1]).toEqual(page2);
    expect(drawer.textContent).toContain("현재 캔버스에 반영했어요");
    expect(drawer.textContent).not.toContain("sessionStorage");

    const editedPage = { ...latestPages[0]!, name: "다시 편집한 페이지" };
    latestPages = [editedPage, page2];
    fireEvent.click(rollbackBtn);
    expect(commitPages).toHaveBeenCalledTimes(1);
    expect(latestPages[0]).toBe(editedPage);
    expect(latestPages[1]).toEqual(page2);
    expect(drawer.textContent).toContain("직전 페이지 상태로 되돌리지 못했어요");
    expect(within(drawer).getByTestId("studio-agent-rollback-storyboard-button")).toBeTruthy();
  });

  it("편집 잠금 상태에서는 commitPages와 sessionStorage 모두 쓰지 않고 실패 안내를 띄운다", async () => {
    const page1 = makePage("page-1", "1화 1쪽");
    const commitPages = vi.fn(() => true);
    const bridge: StudioLiveCanvasBridgeValue = {
      projectId: "proj-1",
      documentTitleKo: "테스트 원고",
      pages: [page1],
      readPages: () => [page1],
      currentPageId: "page-1",
      commitPages,
    };

    render(
      <StudioLiveCanvasBridgeContext.Provider value={bridge}>
        <StudioAiToolPopoverBody toolBelt={makeToolBelt(page1, { pageEditLocked: true })} />
      </StudioLiveCanvasBridgeContext.Provider>,
    );

    fireEvent.change(screen.getByLabelText("AI 지시 한 줄"), {
      target: { value: "1컷\n서준: 멈춰!" },
    });
    fireEvent.click(screen.getByTestId("studio-agent-plan-preview-button"));

    const drawer = await screen.findByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");

    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    await waitFor(() => {
      expect(drawer.textContent).toContain("현재 캔버스에 콘티를 반영하지 못했어요");
    });

    expect(commitPages).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY)).toBeNull();
    expect(within(drawer).queryByTestId("studio-agent-rollback-storyboard-button")).toBeNull();
    expect(assembleRow.getAttribute("data-step-status")).toBe("failed");
    expect(assembleRow.textContent).not.toContain("조립을 완료했어요");
    expect(within(assembleRow).getByRole<HTMLButtonElement>("button", { name: "실행" }).disabled).toBe(false);
  });

  it("실행 중 현재 열린 페이지가 바뀌면 다른 페이지나 sessionStorage에 쓰지 않는다", async () => {
    const page1 = makePage("page-1", "1화 1쪽");
    const page2 = makePage("page-2", "1화 2쪽");
    const commitPages = vi.fn(() => true);
    const bridge: StudioLiveCanvasBridgeValue = {
      projectId: "proj-1",
      documentTitleKo: "테스트 원고",
      pages: [page1, page2],
      readPages: () => [page1, page2],
      currentPageId: "page-2",
      commitPages,
    };

    render(
      <StudioLiveCanvasBridgeContext.Provider value={bridge}>
        <StudioAiToolPopoverBody toolBelt={makeToolBelt(page1)} />
      </StudioLiveCanvasBridgeContext.Provider>,
    );

    fireEvent.change(screen.getByLabelText("AI 지시 한 줄"), {
      target: { value: "1컷\n민지: 도착했어!" },
    });
    fireEvent.click(screen.getByTestId("studio-agent-plan-preview-button"));

    const drawer = await screen.findByTestId("studio-agent-loop-drawer");
    fireEvent.click(within(drawer).getByTestId("studio-agent-add-storyboard-button"));
    const assembleRow = drawer.querySelector<HTMLElement>('[data-step-tool="studio.local.assemble_storyboard_cuts"]')!;
    fireEvent.click(within(assembleRow).getByRole("button", { name: "미리보기" }));
    await within(assembleRow).findByTestId("studio-draft-to-canvas-preview-card");

    fireEvent.click(within(assembleRow).getByRole("button", { name: "실행" }));
    await waitFor(() => {
      expect(drawer.textContent).toContain("현재 캔버스에 콘티를 반영하지 못했어요");
    });

    expect(commitPages).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(AGENT_ASSEMBLED_PAGE_HANDOFF_KEY)).toBeNull();
    expect(within(drawer).queryByTestId("studio-agent-rollback-storyboard-button")).toBeNull();
    expect(assembleRow.getAttribute("data-step-status")).toBe("failed");
    expect(within(assembleRow).getByRole<HTMLButtonElement>("button", { name: "실행" }).disabled).toBe(false);
  });
});
