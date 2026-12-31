import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";

import { clickPigmentBlockedPngExport } from "../../e2e/helpers/studio-pigment-blocked-export";

import { studioHistoryControlSelector } from "./studio-verify-history-controls.mjs";

import type { Locator, Page } from "@playwright/test";

function fixture({ mode = "clarity", focus = false, focusError, duplicateFocus = false, noFocusTransition = false, entryError, categoryError, exportError, downloadError, noPanel = false, noBlocked = false }: {
  mode?: "clarity" | "menu" | "direct"; focus?: boolean; focusError?: Error;
  duplicateFocus?: boolean; noFocusTransition?: boolean; entryError?: Error; categoryError?: Error; exportError?: Error; downloadError?: Error;
  noPanel?: boolean; noBlocked?: boolean;
} = {}) {
  const state = { task: false, category: null as "output" | null, panel: false, blocked: false, menu: false, focus };
  const calls: string[] = [];
  const outcomeError = new Error("실제 출력 설정 또는 안료 차단 결과에 도착하지 않았습니다.");
  function control(visible: () => boolean, click?: () => Promise<void>, onWait?: (expected: string) => void): Locator {
    const locator = {
      filter(options: unknown) { expect(options).toEqual({ visible: true }); return locator; },
      count: async () => visible() ? 1 : 0,
      first: () => locator,
      waitFor: async ({ state: expected }: { state: string }) => {
        if (visible() !== (expected === "visible")) throw outcomeError;
        onWait?.(expected);
      },
      click: async () => {
        if (!click) throw new Error("클릭할 수 없는 검증 대상입니다.");
        await click();
      },
    };
    return locator as unknown as Locator;
  }
  // Model the shipped focus marker and user-visible layout switch independently.
  // No other selector is accepted and a failed switch cannot expose output controls.
  const showAll = Object.assign(control(() => state.focus, async () => {
    calls.push("show-all-tools");
    if (focusError) throw focusError;
    if (!noFocusTransition) state.focus = false;
  }), { count: async () => state.focus ? (duplicateFocus ? 2 : 1) : 0 });
  const enter = async () => {
    expect(state.focus).toBe(false);
    calls.push("entry-" + mode);
    if (entryError) throw entryError;
    if (mode === "clarity") state.task = true;
    else if (mode === "direct") state.panel = !noPanel;
    else state.menu = true;
  };
  const chooseOutput = vi.fn(async () => {
    calls.push("choose-output"); expect(state.task).toBe(true);
    if (categoryError) throw categoryError;
    state.category = "output";
  });
  const exportAction = vi.fn(async () => {
    if (mode === "clarity") expect(state.category).toBe("output");
    else expect(state.menu).toBe(true);
    calls.push("choose-export"); if (exportError) throw exportError;
    state.task = false; state.menu = false; state.panel = !noPanel;
  });
  const download = vi.fn(async () => {
    calls.push("request-current-png"); if (downloadError) throw downloadError;
    expect(state.panel).toBe(true); state.panel = false; state.blocked = !noBlocked;
  });
  const panel = Object.assign(control(() => state.panel, undefined, expected => calls.push("panel-" + expected)), {
    getByRole: (role: string, options: unknown) => {
      expect(role).toBe("button"); expect(options).toEqual({ name: "PNG로 내려받기", exact: true });
      return control(() => state.panel, download);
    },
  });
  const blocked = control(() => state.blocked, undefined, expected => calls.push("blocked-" + expected));
  const menu = Object.assign(control(() => state.menu), {
    getByRole: (role: string, options: unknown) => {
      expect(role).toBe("menuitem"); expect(options).toEqual({ name: /^내보내기/u });
      return control(() => state.menu, exportAction);
    },
  });
  const menuTriggers = Object.assign(control(() => mode === "menu"), {
    evaluateAll: async () => ["file"],
    nth: (index: number) => {
      expect(index).toBe(0);
      return { focus: async () => undefined, press: async (key: string) => {
        expect(key).toBe("ArrowDown"); await enter();
      } };
    },
  });
  const editor = Object.assign(control(() => true), {
    getAttribute: async (name: string) => {
      expect(name).toBe("data-studio-drawing-clarity"); return "false";
    },
    locator: (selector: string) => {
      expect(selector).toBe('[data-studio-main-menu="true"] [data-studio-main-menu-trigger]');
      return menuTriggers;
    },
  });
  const page = { locator: (selector: string) => {
    if (selector === 'html[data-studio-canvas-focus-mode="focus"]') return control(() => state.focus);
    if (selector === '[data-studio-canvas-focus-bar="true"] [data-studio-canvas-focus-toggle="show-all-tools"]:visible') return showAll;
    if (selector === 'html[data-studio-canvas-focus-mode="full-tools"]') return {
      waitFor: async ({ state: expected }: { state: string }) => {
        expect(expected).toBe("attached");
        if (state.focus) throw outcomeError;
        calls.push("full-tools-attached");
      },
    };
    if (selector === '[data-studio-export-menu-panel="true"]') return panel;
    if (selector === '[data-studio-clarity-export-btn="true"]') return control(() => mode === "direct", enter);
    if (selector === '[data-studio-clarity-more-trigger="true"]') return control(() => mode === "clarity", enter);
    if (selector === '[data-studio-clarity-action="export"]') return control(() => state.task && state.category === "output", exportAction);
    if (selector === '[data-studio-drawing-task-browser="true"]'
      || selector === '[data-studio-drawing-task-browser="true"], [data-studio-clarity-action]') return control(() => state.task);
    if (selector === '[data-drawing-task-category="output"]') return control(() => state.task && state.category === null, chooseOutput);
    if (selector === '[data-studio-editor="true"]') return editor;
    if (selector === '[data-studio-drawing-project-tools="true"]') return control(() => false);
    if (selector === '[data-studio-main-menu-panel="true"]' || selector === '[data-studio-main-menu-panel="true"] [role="menu"]') return menu;
    throw new Error("허용하지 않은 우회 조작: " + selector);
  } } as unknown as Page;
  return { page, blocked, state, calls, chooseOutput, exportAction, download, outcomeError };
}

describe("이전 안료 원고의 실제 내보내기 차단 진입", () => {
  it("단순 화면에서 더보기·출력 분류·원고 내보내기를 거쳐 PNG 차단을 확인한다", async () => {
    const f = fixture(); await clickPigmentBlockedPngExport(f.page, f.blocked);
    expect(f.calls).toEqual(["entry-clarity", "choose-output", "choose-export", "panel-visible", "request-current-png", "panel-hidden", "blocked-visible"]);
    expect(f.chooseOutput).toHaveBeenCalledOnce(); expect(f.exportAction).toHaveBeenCalledOnce();
    expect(f.download).toHaveBeenCalledOnce(); expect(f.state.blocked).toBe(true);
  });

  it("집중 캔버스는 실제 모든 도구 보기 전환을 확인한 뒤 같은 PNG 차단 경로를 실행한다", async () => {
    const f = fixture({ focus: true }); await clickPigmentBlockedPngExport(f.page, f.blocked);
    expect(f.calls).toEqual(["show-all-tools", "full-tools-attached", "entry-clarity", "choose-output",
      "choose-export", "panel-visible", "request-current-png", "panel-hidden", "blocked-visible"]);
    expect(f.state).toMatchObject({ focus: false, blocked: true });
    expect(f.download).toHaveBeenCalledOnce();
  });

  it("집중 모드 전환 클릭 실패는 원래 오류 그대로 전파한다", async () => {
    const error = new Error("실제 모든 도구 보기 클릭 실패"), f = fixture({ focus: true, focusError: error });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(error);
    expect(f.calls).toEqual(["show-all-tools"]);
    expect(f.download).not.toHaveBeenCalled();
    expect(f.state.focus).toBe(true);
  });

  it("집중 모드 전환 진입점이 중복되면 PNG를 요청하지 않는다", async () => {
    const f = fixture({ focus: true, duplicateFocus: true });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toThrow("보이는 모든 도구 보기 진입점은 하나여야 합니다.");
    expect(f.calls).toEqual([]); expect(f.download).not.toHaveBeenCalled();
  });

  it("클릭 뒤 전체 도구 마커가 붙지 않으면 PNG를 요청하지 않는다", async () => {
    const f = fixture({ focus: true, noFocusTransition: true });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(f.outcomeError);
    expect(f.calls).toEqual(["show-all-tools"]); expect(f.download).not.toHaveBeenCalled();
  });

  it("구 primary 버튼과 더보기가 없는 셸도 실제 파일 메뉴에서 PNG 차단까지 진행한다", async () => {
    const f = fixture({ mode: "menu" }); await clickPigmentBlockedPngExport(f.page, f.blocked);
    expect(f.calls).toEqual(["entry-menu", "choose-export", "panel-visible", "request-current-png", "panel-hidden", "blocked-visible"]);
    expect(f.chooseOutput).not.toHaveBeenCalled();
    expect(f.exportAction).toHaveBeenCalledOnce(); expect(f.download).toHaveBeenCalledOnce(); expect(f.state.blocked).toBe(true);
  });

  it("출고 버튼이 보이면 그 버튼의 출력 설정에서 같은 PNG 요청을 실행한다", async () => {
    const f = fixture({ mode: "direct" }); await clickPigmentBlockedPngExport(f.page, f.blocked);
    expect(f.calls).toEqual(["entry-direct", "panel-visible", "request-current-png", "panel-hidden", "blocked-visible"]);
    expect(f.chooseOutput).not.toHaveBeenCalled(); expect(f.exportAction).not.toHaveBeenCalled();
    expect(f.download).toHaveBeenCalledOnce(); expect(f.state.blocked).toBe(true);
  });

  it("진입 클릭 실패를 숨기거나 다른 기능으로 우회하지 않는다", async () => {
    const error = new Error("실제 진입 클릭 실패"), f = fixture({ entryError: error });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(error);
    expect(f.chooseOutput).not.toHaveBeenCalled();
    expect(f.exportAction).not.toHaveBeenCalled(); expect(f.download).not.toHaveBeenCalled();
  });

  it("출력 목적 선택 실패를 그대로 전하고 원고·PNG 내보내기를 실행하지 않는다", async () => {
    const error = new Error("실제 출력 목적 선택 실패"), f = fixture({ categoryError: error });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(error);
    expect(f.calls).toEqual(["entry-clarity", "choose-output"]);
    expect(f.exportAction).not.toHaveBeenCalled(); expect(f.download).not.toHaveBeenCalled();
    expect(f.state).toMatchObject({ task: true, category: null, panel: false, blocked: false });
  });

  it("원고 내보내기 선택 실패를 유지한다", async () => {
    const error = new Error("실제 원고 내보내기 실패"), f = fixture({ exportError: error });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(error);
    expect(f.download).not.toHaveBeenCalled();
  });

  it("실제 PNG 요청 실패를 성공으로 바꾸지 않는다", async () => {
    const error = new Error("실제 PNG 클릭 실패"), f = fixture({ downloadError: error });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(error);
    expect(f.state.panel).toBe(true);
  });

  it("출력 설정이 나타나지 않으면 PNG를 요청하지 않는다", async () => {
    const f = fixture({ noPanel: true });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(f.outcomeError);
    expect(f.download).not.toHaveBeenCalled();
  });

  it("패널이 닫혀도 실제 안료 차단 결과가 없으면 완료로 처리하지 않는다", async () => {
    const f = fixture({ noBlocked: true });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(f.outcomeError);
    expect(f.download).toHaveBeenCalledOnce(); expect(f.state).toMatchObject({ panel: false, blocked: false });
  });
});

describe("안료 전환 뒤 공용 기록 selector", () => {
  it.each(["undo", "redo"] as const)("%s는 실제 KO·EN 단순 화면과 기존 기록 버튼만 찾는다", (kind) => {
    const ko = kind === "undo" ? "실행취소" : "다시실행";
    const caption = kind === "undo" ? "되돌리기" : "다시";
    const en = kind === "undo" ? "Undo" : "Redo";
    const other = kind === "undo" ? "redo" : "undo";
    const dom = new JSDOM(`<main>
      <button id="command" data-studio-command-bar-command="${kind}">기존 명령</button>
      <button id="primary" data-studio-primary-action="${kind}">기존 직접 버튼</button>
      <button id="legacy-ko" aria-label="${ko}">기존 이름</button>
      <div class="studio-drawing-clarity-history">
        <button id="clarity-ko" aria-label="${caption} · ${ko}">${caption}</button>
        <button id="clarity-en" aria-label="${en}">${en}</button>
        <button id="unrelated-suffix" aria-label="${en} later">다른 목적</button>
        <button id="other-command" data-studio-command-bar-command="${other}">반대 명령</button>
      </div>
      <button id="outside-ko" aria-label="${caption} · ${ko}">기록 영역 밖</button>
      <button id="outside-en" aria-label="${en}">기록 영역 밖</button>
      <div role="button" aria-label="${ko}">실제 버튼 아님</div>
    </main>`);
    try {
      const matches = [...dom.window.document.querySelectorAll(studioHistoryControlSelector(kind))];
      expect(matches.map(button => button.id)).toEqual(["command", "primary", "legacy-ko", "clarity-ko", "clarity-en"]);
      const disabled = dom.window.document.getElementById("clarity-ko") as HTMLButtonElement;
      disabled.disabled = true;
      expect(matches.filter(button => !(button as HTMLButtonElement).disabled).map(button => button.id))
        .toEqual(["command", "primary", "legacy-ko", "clarity-en"]);
    } finally { dom.window.close(); }
  });
});
