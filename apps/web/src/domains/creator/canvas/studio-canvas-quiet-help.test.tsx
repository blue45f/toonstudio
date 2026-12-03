// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DrawingClarityContext } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import { StudioCanvasModalsOverlay } from "./StudioCanvasModalsOverlay";
import { StudioCanvasQuickStartHudButton } from "./StudioCanvasQuickStartHudButton";

import type { DrawingClarityState } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import type { StudioCanvasModalsOverlayProps } from "./StudioCanvasModalsOverlay";

const CLARITY: DrawingClarityState = {
  active: true,
  available: true,
  panel: null,
  open: () => undefined,
  reveal: () => undefined,
  close: () => undefined,
  chooseSimple: () => undefined,
  showSavedLayout: () => undefined,
};

function overlayProps(): StudioCanvasModalsOverlayProps {
  // 떠 있는 도움 버튼만 보는 시험이라 모달 본문을 여는 상태는 모두 닫아 둔다.
  return {
    tool: "draw",
    canvasOnlyMode: false,
    mobileImmersive: false,
    tutorialHubOpen: false,
    shortcutsOpen: false,
    pageSequenceOpen: false,
    setShortcutsOpen: vi.fn(),
    openFeatureTutorial: vi.fn(),
  } as unknown as StudioCanvasModalsOverlayProps;
}

afterEach(cleanup);

describe("캔버스 위 도움 버튼", () => {
  it("심플 크롬에서는 단축키·튜토리얼 버튼을 캔버스 위에 띄우지 않는다", () => {
    render(
      <DrawingClarityContext.Provider value={CLARITY}>
        <StudioCanvasModalsOverlay {...overlayProps()} />
      </DrawingClarityContext.Provider>,
    );
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("심플 크롬이 아닌 셸에서는 기존 도움 버튼을 그대로 둔다", () => {
    render(<StudioCanvasModalsOverlay {...overlayProps()} />);
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  function quickStartButton() {
    return (
      <StudioCanvasQuickStartHudButton
        tool="draw"
        canvasOnlyMode={false}
        showQuickStart={false}
        onOpen={vi.fn()}
        t={(key) => key}
      />
    );
  }

  it("심플 크롬에서는 도구 빠른 실행 버튼도 캔버스 위에 띄우지 않는다", () => {
    render(
      <DrawingClarityContext.Provider value={CLARITY}>{quickStartButton()}</DrawingClarityContext.Provider>,
    );
    expect(screen.queryByRole("button", { name: "도구 빠른 실행" })).toBeNull();
  });

  it("심플 크롬이 아닌 셸에서는 도구 빠른 실행 버튼을 그대로 둔다", () => {
    render(quickStartButton());
    expect(screen.getByRole("button", { name: "도구 빠른 실행" })).toBeTruthy();
  });
});
