// @vitest-environment jsdom
/**
 * AI 도구 팝오버가 LoRA 패널의 키 없는 안내에 넘기는 연결을 실제로 그려서 확인한다.
 * - '캐릭터 일관성으로 가기': 바로 위 캐릭터 일관성 자리로 스크롤하고, 키보드 포커스를 그 패널 제목으로 옮긴다.
 * - 'AI 코믹 디렉터 열기': 시나리오를 열고 팝오버를 닫는다. 마스터 편집 중에는 단추 자체를 넘기지 않는다.
 * 두 패널은 지연 로드 모듈이라 가짜로 바꾸고, 캐릭터 패널 가짜는 받은 headingRef를 제목에 단다.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode, Ref } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioAiToolPopoverBody } from "./StudioAiToolPopoverBody";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";

const loraProps = vi.hoisted(() => ({
  current: null as null | { onShowCharacterConsistency?: () => void; onOpenScenario?: () => void },
}));

vi.mock("../studio-page-lazy-ui", () => {
  const Empty = () => null;
  return {
    StudioAdvancedAiTools: Empty,
    StudioAiAssistHub: ({ toolPanel }: { toolPanel: ReactNode }) => <div data-testid="assist-hub">{toolPanel}</div>,
    StudioAiBackgroundPanel: Empty,
    StudioAiCharacterConsistencyPanel: ({ headingRef }: { headingRef?: Ref<HTMLHeadingElement> }) => (
      <div data-testid="character-panel">
        <h4 ref={headingRef} tabIndex={-1}>AI 캐릭터 일관성 생성</h4>
      </div>
    ),
    StudioAiLoraTrainingPanel: (props: { onShowCharacterConsistency?: () => void; onOpenScenario?: () => void }) => {
      loraProps.current = props;
      return (
        <div data-testid="lora-panel">
          {props.onShowCharacterConsistency ? (
            <button type="button" onClick={props.onShowCharacterConsistency}>캐릭터 일관성으로 가기</button>
          ) : null}
          {props.onOpenScenario ? <button type="button" onClick={props.onOpenScenario}>AI 코믹 디렉터 열기</button> : null}
        </div>
      );
    },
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
vi.mock("../StudioLazySurfaceFallback", () => ({ StudioPanelLoading: () => null }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: null, ready: true, status: "unauthenticated" }),
}));
vi.mock("@/shared/ai/user-ai-store", () => ({
  useUserAi: () => undefined,
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));
vi.mock("./studio-ai-personal-image-route", () => ({ useStudioPersonalImageRoute: () => false }));
vi.mock("./studio-generated-3d-product-bridge", () => ({
  requestStudioGenerated3dArtifact: vi.fn(),
  useStudioGenerated3dHostBridge: () => undefined,
}));
vi.mock("./StudioAiEpisodeProductionGateway", () => ({ StudioAiEpisodeProductionGateway: () => null }));
vi.mock("./StudioAiGenerationQueueGateway", () => ({ StudioAiGenerationQueueGateway: () => null }));
vi.mock("./StudioAiSuperSuiteGateway", () => ({ StudioAiSuperSuiteGateway: () => null }));
vi.mock("./studio-ai-episode-production-loader", () => ({ preloadStudioAiEpisodeProductionModal: vi.fn() }));
vi.mock("./studio-ai-super-suite-loader", () => ({ preloadStudioAiSuperSuiteModal: vi.fn() }));

function renderPopover(masterEditMode: boolean) {
  const setScenarioOpen = vi.fn();
  const setMenu = vi.fn();
  const toolBelt = {
    activePage: { id: "page-1", name: "1화" },
    activeServerAiProviderLabel: "",
    aiAssistTool: "character",
    aiCharacterBusy: false,
    aiCharacterError: null,
    aiCharacterPrompt: "",
    aiRecentPrompts: {},
    aiSettings: {},
    configuredServerAiProviders: [],
    masterEditMode,
    menu: "aiAssist",
    selected: null,
    serverAiProvider: "auto",
    serverAiStatus: null,
    setAiAssistTool: vi.fn(),
    setAiCharacterPrompt: vi.fn(),
    setAiRecentPrompts: vi.fn(),
    setBg3dOpen: vi.fn(),
    setMenu,
    setScenarioOpen,
    setTool: vi.fn(),
    textAiConfigured: false,
    textAiTransport: { mode: "server" },
    stableHandlers: {
      addRenderedImage: vi.fn(),
      announceDrawingShortcut: vi.fn(),
      disarmAllPixelTools: vi.fn(),
      onCancelAiCharacter: vi.fn(),
      onGenerateAiCharacter: vi.fn(),
    },
  } as unknown as StudioToolBeltContentProps;
  render(<StudioAiToolPopoverBody toolBelt={toolBelt} />);
  return { setScenarioOpen, setMenu };
}

describe("StudioAiToolPopoverBody의 LoRA 키 없는 안내 연결", () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    loraProps.current = null;
    scrollIntoView.mockReset();
    // jsdom에는 scrollIntoView가 없다.
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    cleanup();
  });

  it("'캐릭터 일관성으로 가기'는 바로 위 캐릭터 일관성 자리로 스크롤하고 포커스를 그 패널 제목으로 옮긴다", () => {
    renderPopover(false);
    const characterPanel = screen.getByTestId("character-panel");
    const anchor = characterPanel.previousElementSibling;
    expect(anchor?.getAttribute("aria-hidden")).toBe("true");

    const goToCharacter = screen.getByRole("button", { name: "캐릭터 일관성으로 가기" });
    goToCharacter.focus();
    act(() => {
      fireEvent.click(goToCharacter);
    });

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(scrollIntoView.mock.contexts[0]).toBe(anchor);
    // 포커스가 LoRA 패널 단추에 남지 않고, 스크롤해 간 캐릭터 일관성 패널 제목으로 간다.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "AI 캐릭터 일관성 생성" }));
  });

  it("'AI 코믹 디렉터 열기'는 시나리오를 열고 팝오버를 닫는다", () => {
    const { setScenarioOpen, setMenu } = renderPopover(false);
    fireEvent.click(screen.getByRole("button", { name: "AI 코믹 디렉터 열기" }));
    expect(setScenarioOpen).toHaveBeenCalledWith(true);
    expect(setMenu).toHaveBeenCalledWith(null);
  });

  it("마스터 편집 중에는 시나리오 단추를 넘기지 않고, 캐릭터 일관성 안내는 그대로 둔다", () => {
    const { setScenarioOpen } = renderPopover(true);
    expect(loraProps.current?.onOpenScenario).toBeUndefined();
    expect(screen.queryByRole("button", { name: "AI 코믹 디렉터 열기" })).toBeNull();
    expect(screen.getByRole("button", { name: "캐릭터 일관성으로 가기" })).toBeTruthy();
    expect(setScenarioOpen).not.toHaveBeenCalled();
  });
});
