// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioAutoActionsPanel } from "../StudioAutoActionsPanel";

import type { StudioAutoActionsPanelProps } from "../StudioAutoActionsPanel";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

function makeProps(overrides: Partial<StudioAutoActionsPanelProps> = {}): StudioAutoActionsPanelProps {
  return {
    open: true,
    actionSet: null,
    scope: { kind: "current" },
    pageOptions: [{ id: "page-1", label: "1페이지" }],
    selectedPageIds: ["page-1"],
    plan: null,
    busy: false,
    error: null,
    onClose: vi.fn(),
    onScopeChange: vi.fn(),
    onSelectedPageIdsChange: vi.fn(),
    onImportJson: vi.fn(),
    onExportJson: vi.fn(),
    onRequestPlan: vi.fn(),
    onExecute: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
}

/** 다시 그린 뒤 예약됐을 수 있는 초점 이동까지 흘려보낸다. */
async function flushAnimationFrame() {
  await act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe("StudioAutoActionsPanel — 초점", () => {
  it("부모가 다시 그려져도 초점이 그대로 있고 Esc는 지금 넘겨받은 함수를 부른다", async () => {
    const firstClose = vi.fn();
    const secondClose = vi.fn();
    const shared = makeProps({
      scope: { kind: "selected-pages", pageIds: ["page-1"] },
      pageOptions: [{ id: "page-1", label: "1페이지" }, { id: "page-2", label: "2페이지" }],
    });
    const view = render(
      <StudioAutoActionsPanel {...shared} onClose={() => firstClose()} onCancel={() => undefined} />
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Auto Actions 닫기" }))
    );
    const page = screen.getByRole("checkbox", { name: "2페이지" });
    page.focus();

    view.rerender(
      <StudioAutoActionsPanel {...shared} onClose={() => secondClose()} onCancel={() => undefined} />
    );
    await flushAnimationFrame();
    expect(document.activeElement).toBe(page);

    fireEvent.keyDown(page, { key: "Escape" });
    expect(secondClose).toHaveBeenCalledOnce();
    expect(firstClose).not.toHaveBeenCalled();
  });

  it("명령 검색처럼 연 자리가 사라졌으면 닫을 때 메뉴 단추로 초점을 옮긴다", async () => {
    const opener = document.createElement("input");
    const menu = document.createElement("button");
    menu.dataset.studioMainMenuTrigger = "true";
    document.body.append(opener, menu);
    try {
      opener.focus();
      const view = render(<StudioAutoActionsPanel {...makeProps()} />);
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "Auto Actions 닫기" }))
      );
      opener.remove();
      view.unmount();
      expect(document.activeElement).toBe(menu);
    } finally {
      opener.remove();
      menu.remove();
    }
  });
});

describe("StudioAutoActionsPanel — 혼합 모드 이름", () => {
  it("녹음한 단계와 Action Set의 명령에 모드의 이름을 보인다", () => {
    const blendMode = "linear-dodge";
    render(
      <StudioAutoActionsPanel
        {...makeProps({
          macroRecording: true,
          macroCommands: [{ type: "set-blend-mode", blendMode: "lighter" }],
          onStartMacroRecord: vi.fn(),
          onStopMacroRecord: vi.fn(),
          actionSet: {
            kind: "toonstudio-studio-auto-actions", version: 1, id: "glow", name: "빛 정리",
            commands: [{ id: "blend", enabled: true, type: "element.set-blend-mode", blendMode }],
          },
        })}
      />
    );
    expect(screen.getByRole("list", { name: "녹음된 매크로 명령 목록" }).textContent).toContain("요소 블렌드 모드더하기(발광) (Add (Glow))");
    const commands = screen.getByRole("list", { name: "Auto Action 명령 목록" }).textContent;
    expect(commands).toContain("요소 블렌드 모드선형 닷지(더하기) (Linear Dodge)");
    expect(commands).not.toContain(blendMode);
  });
});

describe("StudioAutoActionsPanel — macro recording", () => {
  it("starts recording and closes the modal so the canvas is reachable", () => {
    const onStartMacroRecord = vi.fn();
    const onClose = vi.fn();
    render(
      <StudioAutoActionsPanel
        {...makeProps({
          onStartMacroRecord,
          onStopMacroRecord: vi.fn(),
          onClose,
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /매크로 녹음/ }));
    expect(onStartMacroRecord).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("lists recorded steps while recording and removes one by index", () => {
    const onRemoveMacroCommand = vi.fn();
    const onStopMacroRecord = vi.fn();
    const onClose = vi.fn();
    render(
      <StudioAutoActionsPanel
        {...makeProps({
          macroRecording: true,
          macroCommandCount: 2,
          macroCommands: [
            { type: "set-opacity", opacity: 0.4 },
            { type: "lettering-font", font: "나눔고딕" },
          ],
          onRemoveMacroCommand,
          onStartMacroRecord: vi.fn(),
          onStopMacroRecord,
          onClose,
        })}
      />
    );
    const list = screen.getByRole("list", { name: "녹음된 매크로 명령 목록" });
    expect(list.textContent).toContain("요소 불투명도");
    expect(list.textContent).toContain("40%");
    expect(list.textContent).toContain("글꼴");
    expect(list.textContent).toContain("나눔고딕");

    fireEvent.click(screen.getByRole("button", { name: "2단계 글꼴 삭제" }));
    expect(onRemoveMacroCommand).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByRole("button", { name: /녹음 종료/ }));
    expect(onStopMacroRecord).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows the truncation notice while recording when the cap dropped steps", () => {
    render(
      <StudioAutoActionsPanel
        {...makeProps({
          macroRecording: true,
          macroCommandCount: 80,
          macroCommands: [{ type: "set-opacity", opacity: 0.4 }],
          macroTruncationNotice: "매크로 녹화 상한 80개에 도달해 이후 명령 2개가 잘렸습니다.",
          onStartMacroRecord: vi.fn(),
          onStopMacroRecord: vi.fn(),
        })}
      />
    );
    expect(screen.getByText(/이후 명령 2개가 잘렸습니다/)).toBeTruthy();
  });

  it("shows the empty recorded-steps guidance while recording with no steps yet", () => {
    render(
      <StudioAutoActionsPanel
        {...makeProps({
          macroRecording: true,
          macroCommandCount: 0,
          macroCommands: [],
          onStartMacroRecord: vi.fn(),
          onStopMacroRecord: vi.fn(),
        })}
      />
    );
    expect(screen.getByText(/아직 기록된 단계가 없어요/)).toBeTruthy();
  });
});
