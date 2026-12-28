// @vitest-environment jsdom

import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  installStudioCommandExecutionBindings,
  resetStudioCommandExecutionBindingsForTests,
} from "../hardware/command-execution-registry";
import { StudioCommandSearchDialog } from "../StudioCommandSearchDialog";
import { StudioCommandSearchHost } from "../StudioCommandSearchHost";

const HANGUL = /[가-힣]/u;

afterEach(() => {
  cleanup();
  const resetView = render(<StudioCommandSearchDialog open onClose={vi.fn()} />);
  const clearButton = screen.queryByRole("button", { name: /^(?:비우기|Clear)$/u });
  if (clearButton) fireEvent.click(clearButton);
  resetView.unmount();
  resetStudioCommandExecutionBindingsForTests();
  vi.restoreAllMocks();
});

function hangulInDialog(): string[] {
  const dialog = screen.getByRole("dialog");
  const attrs = [...dialog.querySelectorAll("*")].flatMap((node) =>
    ["aria-label", "title", "placeholder"].map((name) => node.getAttribute(name) ?? ""),
  );
  const texts = [...dialog.querySelectorAll("*")].flatMap((node) =>
    [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent ?? ""),
  );
  return [...attrs, ...texts].filter((text) => HANGUL.test(text));
}

describe("StudioCommandSearchDialog — 시각 단계 칩·방금 쓴 동작·한글 우선 런처", () => {
  it("빈 검색창 상단에 4단계 시각 필터 칩을 min-h-11·aria-pressed·keep-all로 보여 주고 단계별 실제 항목을 연다", () => {
    const onNavigateInspector = vi.fn();
    const onOpenHelp = vi.fn();
    render(
      <StudioCommandSearchDialog
        open
        onClose={vi.fn()}
        onNavigateInspector={onNavigateInspector}
        onOpenHelp={onOpenHelp}
      />,
    );

    const stageRegion = screen.getByRole("region", { name: "작업 단계별 필터" });
    const chips = within(stageRegion).getAllByRole("button");
    expect(chips.map((btn) => btn.textContent)).toEqual(["전체", "그리기", "레이어", "말풍선", "출고"]);
    for (const chip of chips) {
      expect(chip.className).toContain("min-h-11");
      expect(chip.className).toContain("[word-break:keep-all]");
    }
    expect(within(stageRegion).getByRole("button", { name: "전체" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.click(within(stageRegion).getByRole("button", { name: "그리기" }));
    expect(within(stageRegion).getByRole("button", { name: "그리기" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(stageRegion).getByRole("button", { name: "전체" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getAllByRole("option")).toHaveLength(8);
    expect(screen.getByRole("option", { name: /펜/u })).toBeTruthy();

    fireEvent.click(within(stageRegion).getByRole("button", { name: "레이어" }));
    expect(screen.getAllByRole("option")).toHaveLength(8);
    expect(screen.getByRole("option", { name: /레이어 마스크/u })).toBeTruthy();

    fireEvent.click(within(stageRegion).getByRole("button", { name: "말풍선" }));
    expect(screen.getAllByRole("option")).toHaveLength(8);
    expect(screen.getByRole("option", { name: /말풍선 추가/u })).toBeTruthy();
    expect(screen.getByRole("option", { name: /글자 · 말풍선/u })).toBeTruthy();
    expect(screen.getByRole("option", { name: /글자 외곽선·그림자/u })).toBeTruthy();

    fireEvent.click(within(stageRegion).getByRole("button", { name: "출고" }));
    expect(screen.getAllByRole("option")).toHaveLength(8);
    expect(screen.getByRole("option", { name: /출고 전 규격 점검/u })).toBeTruthy();

    fireEvent.click(within(stageRegion).getByRole("button", { name: "전체" }));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("단계 칩 선택 후 화살표·Enter·Esc 키보드 흐름과 StrictMode에서 정상 동작한다", () => {
    const runPen = vi.fn();
    const runEraser = vi.fn();
    const onClose = vi.fn();
    installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "펜", execute: runPen, disabled: false },
      { commandId: "tool.eraser", label: "지우개", execute: runEraser, disabled: false },
    ]);

    render(
      <StrictMode>
        <StudioCommandSearchDialog open onClose={onClose} onNavigateInspector={vi.fn()} />
      </StrictMode>,
    );

    const drawChip = within(screen.getByRole("region", { name: "작업 단계별 필터" })).getByRole("button", { name: "그리기" });
    drawChip.focus();
    fireEvent.click(drawChip);

    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
    fireEvent.keyDown(dialog, { key: "Enter" });

    expect(runEraser).toHaveBeenCalledOnce();
    expect(runPen).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledWith("action");
  });

  it("세션 메모리에 방금 쓴 동작을 최대 3개까지 기록·중복 갱신·즉시 실행하며 브라우저 KV에 쓰지 않는다", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const removeItemSpy = vi.spyOn(Storage.prototype, "removeItem");
    const runPen = vi.fn();
    const runEraser = vi.fn();
    const runFill = vi.fn();
    const runSave = vi.fn();
    installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "펜", execute: runPen, disabled: false },
      { commandId: "tool.eraser", label: "지우개", execute: runEraser, disabled: false },
      { commandId: "tool.fill", label: "채우기", execute: runFill, disabled: false },
      { commandId: "file.save-draft", label: "초안 저장", execute: runSave, disabled: false },
    ]);

    const runQueryAndPick = (query: string, exactLabel: string) => {
      const onClose = vi.fn();
      const view = render(<StudioCommandSearchDialog open onClose={onClose} />);
      fireEvent.change(screen.getByRole("combobox"), { target: { value: query } });
      const target = screen.getAllByRole("option").find((opt) => within(opt).queryByText(exactLabel, { exact: true }));
      if (!target) throw new Error(`missing option: ${exactLabel}`);
      fireEvent.click(target);
      expect(onClose).toHaveBeenCalledWith("action");
      view.unmount();
    };

    runQueryAndPick("펜", "펜");
    runQueryAndPick("지우개", "지우개");
    runQueryAndPick("채우기", "채우기");
    runQueryAndPick("초안 저장", "초안 저장");

    const onClose = vi.fn();
    render(<StudioCommandSearchDialog open onClose={onClose} />);
    const recentRegion = screen.getByRole("region", { name: "방금 쓴 동작" });
    const recentButtons = within(recentRegion)
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("data-studio-command-recent-id"));

    expect(recentButtons.map((button) => button.getAttribute("data-studio-command-recent-id"))).toEqual([
      "file.save-draft",
      "tool.fill",
      "tool.eraser",
    ]);
    for (const button of recentButtons) {
      expect(button.className).toContain("min-h-11");
      const kbd = button.querySelector("kbd");
      expect(kbd?.className).toContain("tabular-nums");
      expect(kbd?.className).toContain("font-mono");
    }

    fireEvent.click(recentButtons[1]!);
    expect(runFill).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledWith("action");
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(removeItemSpy).not.toHaveBeenCalled();

    cleanup();
    render(<StudioCommandSearchDialog open onClose={vi.fn()} />);
    const reordered = within(screen.getByRole("region", { name: "방금 쓴 동작" }))
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("data-studio-command-recent-id"));
    expect(reordered[0]?.getAttribute("data-studio-command-recent-id")).toBe("tool.fill");

    fireEvent.click(within(screen.getByRole("region", { name: "방금 쓴 동작" })).getByRole("button", { name: "비우기" }));
    expect(screen.queryByRole("region", { name: "방금 쓴 동작" })).toBeNull();
  });

  it("단축키 배지를 고정폭 tabular-nums로 표시하고 영문 전문용어 항목을 쉬운 한글 라벨로 정돈한다", () => {
    render(<StudioCommandSearchHost />);
    const hostKbds = [...screen.getByTestId("studio-command-search-trigger").querySelectorAll("kbd")];
    expect(hostKbds.length).toBeGreaterThanOrEqual(2);
    for (const kbd of hostKbds) {
      expect(kbd.className).toContain("tabular-nums");
      expect(kbd.className).toContain("font-mono");
    }
    cleanup();

    render(<StudioCommandSearchDialog open onClose={vi.fn()} onOpenHelp={vi.fn()} />);
    const input = screen.getByRole("combobox");

    fireEvent.change(input, { target: { value: "Writer Room" } });
    expect(screen.getByRole("option", { name: /대본 작성실/u })).toBeTruthy();

    fireEvent.change(input, { target: { value: "퀵 HUD" } });
    const hudOption = screen.getByRole("option", { name: /빠른 동작 창/u });
    const kbd = hudOption.querySelector("kbd");
    expect(kbd?.textContent).toBe("Shift+Space");
    expect(kbd?.className).toContain("tabular-nums");
    expect(kbd?.className).toContain("font-mono");

    fireEvent.change(input, { target: { value: "현지화 QA" } });
    expect(screen.getByRole("option", { name: /번역 대사 품질 점검/u })).toBeTruthy();

    // 화면에 표시되는 쉬운 한글 이름으로도 직접 검색돼야 한다.
    fireEvent.change(input, { target: { value: "대본 작성실" } });
    expect(screen.getByRole("option", { name: /대본 작성실/u })).toBeTruthy();

    fireEvent.change(input, { target: { value: "작성실" } });
    expect(screen.getByRole("option", { name: /대본 작성실/u })).toBeTruthy();

    fireEvent.change(input, { target: { value: "빠른 동작 창" } });
    expect(screen.getByRole("option", { name: /빠른 동작 창/u })).toBeTruthy();

    fireEvent.change(input, { target: { value: "번역 대사 품질 점검" } });
    expect(screen.getByRole("option", { name: /번역 대사 품질 점검/u })).toBeTruthy();
  });

  it("좁힌 범위에서 단계 항목이 비면 전체 범위로 넓히는 버튼을 제공하고 영어 화면에는 한국어가 남지 않는다", () => {
    const previous = useI18n.getState().lang;
    installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "Pen", execute: vi.fn(), disabled: false },
    ]);

    try {
      act(() => useI18n.setState({ lang: "en" }));
      const view = render(
        <StudioCommandSearchDialog
          open
          initialScope="help"
          onClose={vi.fn()}
          onNavigateInspector={vi.fn()}
          onOpenHelp={vi.fn()}
        />,
      );

      expect(hangulInDialog()).toEqual([]);
      const stageRegion = screen.getByRole("region", { name: "Filter by workflow stage" });
      fireEvent.click(within(stageRegion).getByRole("button", { name: "Export" }));
      expect(hangulInDialog()).toEqual([]);

      fireEvent.click(screen.getByRole("button", { name: "Show all scopes" }));
      expect(screen.getAllByRole("option")).toHaveLength(8);
      expect(hangulInDialog()).toEqual([]);

      for (const stageName of ["Draw", "Layers", "Balloons", "Export"]) {
        fireEvent.click(within(stageRegion).getByRole("button", { name: stageName }));
        expect(screen.getAllByRole("option"), stageName).toHaveLength(8);
        expect(hangulInDialog(), stageName).toEqual([]);
      }

      fireEvent.click(within(stageRegion).getByRole("button", { name: "Draw" }));
      fireEvent.click(screen.getByRole("option", { name: /^Pen/u }));
      view.unmount();

      render(<StudioCommandSearchDialog open onClose={vi.fn()} onNavigateInspector={vi.fn()} onOpenHelp={vi.fn()} />);
      expect(screen.getByRole("region", { name: "Recently used actions" })).toBeTruthy();
      expect(hangulInDialog()).toEqual([]);
    } finally {
      act(() => useI18n.setState({ lang: previous }));
    }
  });
});
