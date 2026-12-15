// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioUnifiedAssetToolPopoverContentDirectDrag } from "../StudioUnifiedAssetToolPopoverContentDirectDrag";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";

vi.mock("../StudioUnifiedAssetToolPopoverContent", () => ({
  StudioUnifiedAssetToolPopoverContent: () => (
    <div data-testid="mock-unified-asset-popover-content" />
  ),
}));

vi.mock("../workspace/StudioInsertHubDirectDragBoundary", () => ({
  StudioInsertHubDirectDragBoundary: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="mock-drag-boundary">{children}</div>
  ),
}));

function createToolBeltStub(): StudioToolBeltContentProps {
  return {
    activeSurfaceReviewLocked: false,
    setMenu: vi.fn(),
    setContinuityOpen: vi.fn(),
    stableHandlers: {
      addSpeedLines: vi.fn(),
      addFocusLines: vi.fn(),
      addDialogueBubbles: vi.fn().mockResolvedValue(undefined),
      addTone: vi.fn().mockResolvedValue(undefined),
      activatePrimaryCanvasTool: vi.fn(),
      announceDrawingShortcut: vi.fn(),
      applyAiAssistPresetPrompt: vi.fn(),
      insertAiCompositionNote: vi.fn(),
      openStudioObjectInsert: vi.fn(),
    },
  } as unknown as StudioToolBeltContentProps;
}

afterEach(cleanup);

describe("StudioUnifiedAssetToolPopoverContentDirectDrag", () => {
  it("connects teammate queue assignment and real canvas/editor actions honestly", () => {
    const toolBelt = createToolBeltStub();
    render(<StudioUnifiedAssetToolPopoverContentDirectDrag toolBelt={toolBelt} />);

    const disclosure = screen.getByTestId("studio-ai-teammate-search-disclosure") as HTMLDetailsElement;
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));

    // 1. 단독 작업자 기준 첫 AI 팀원(선화 보조) 작업 큐 실행 시 드로잉 도구 전환 + 팔레트 AI 프롬프트 연결
    const queueButtons = screen.getAllByRole("button", { name: "작업 큐 실행" });
    fireEvent.click(queueButtons[0]!);
    expect(toolBelt.stableHandlers.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw");
    expect(toolBelt.stableHandlers.applyAiAssistPresetPrompt).toHaveBeenCalledWith(
      "palette",
      expect.any(String),
    );
    expect(toolBelt.setMenu).toHaveBeenCalledWith("aiAssist");
    expect(screen.getByTestId("direct-drag-action-feedback").textContent).toContain("작업 큐 초안을 작업 패널에 연결");

    // 1b. 식자·번역 팀원 작업 큐 실행 시 실제 말풍선 추가 + 연출 노트 삽입 확인
    const letteringQueueBtn = queueButtons.find(
      (btn) => btn.closest("article")?.getAttribute("data-teammate-role") === "lettering",
    );
    if (!letteringQueueBtn) throw new Error("식자·번역 팀원 작업 큐 버튼을 찾지 못했습니다.");
    fireEvent.click(letteringQueueBtn);
    expect(toolBelt.stableHandlers.addDialogueBubbles).toHaveBeenCalledTimes(1);
    expect(toolBelt.stableHandlers.insertAiCompositionNote).toHaveBeenCalledTimes(1);

    // 2. 스마트 소재 검색 탭으로 전환해 속도선 실제 삽입 + 3D 배경 편집기 열기 검증
    fireEvent.click(screen.getByRole("tab", { name: /스마트 소재 검색/u }));

    // 2a. 속도선 브러시 FX는 실제 캔버스 속도선 추가
    const insertButtons = screen.getAllByRole("button", { name: /캔버스에 즉시 삽입$/u });
    const actionButton = insertButtons.find((btn) =>
      btn.closest("article")?.textContent?.includes("속도선"),
    );
    if (!actionButton) throw new Error("속도선 소재 카드를 찾지 못했습니다.");
    fireEvent.click(actionButton);
    expect(toolBelt.stableHandlers.addSpeedLines).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("direct-drag-action-feedback").textContent).toContain("캔버스에 바로 추가");

    // 2b. 3D 배경은 직접 삽입을 사칭하지 않고 3D 배경 창 + AI 프롬프트를 함께 연다고 안내
    const bg3dButton = insertButtons.find((btn) =>
      btn.closest("article")?.getAttribute("data-asset-id")?.includes("3d")
      || btn.closest("article")?.textContent?.includes("3D 배경"),
    );
    if (!bg3dButton) throw new Error("3D 배경 소재 카드를 찾지 못했습니다.");
    fireEvent.click(bg3dButton);
    expect(toolBelt.stableHandlers.openStudioObjectInsert).toHaveBeenCalledWith(
      expect.objectContaining({ openTarget: "bg3d-templates" }),
    );
    expect(screen.getByTestId("direct-drag-action-feedback").textContent).toContain("3D 배경 배치 창");
  });
});
