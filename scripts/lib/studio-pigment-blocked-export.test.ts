import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";

import { clickPigmentBlockedPngExport } from "../../e2e/helpers/studio-pigment-blocked-export";

import { studioHistoryControlSelector } from "./studio-verify-history-controls.mjs";

import type { Locator, Page } from "@playwright/test";

function fixture({ mode = "header", clarityVisible = mode !== "legacy", entryError, exportError, downloadError, noBlocked = false }: {
  mode?: "header" | "more" | "legacy"; clarityVisible?: boolean; entryError?: Error; exportError?: Error; downloadError?: Error; noBlocked?: boolean;
} = {}) {
  const state = {
    mode,
    task: false,
    category: null as "output" | null,
    panel: false,
    blocked: false,
  };
  const calls: string[] = [];
  const blockedError = new Error("차단 안내가 나타나지 않았습니다.");
  const makeControl = (
    countFn: () => number,
    clickFn?: () => Promise<void>,
    extra: Record<string, unknown> = {},
  ): Locator => {
    const control = {
      filter: ({ visible }: { visible: boolean }) => makeControl(() => (visible ? countFn() : 0), clickFn, extra),
      or: () => control,
      first: () => control,
      count: async () => countFn(),
      isVisible: async () => countFn() > 0,
      waitFor: vi.fn(async ({ state: target }: { state: string }) => {
        if (target === "visible" && countFn() === 0) throw new Error("대상이 보이지 않습니다.");
        if (target === "detached" && state.task) throw new Error("도구 창이 닫히지 않았습니다.");
        if (target === "hidden" && countFn() > 0) throw new Error("패널이 닫히지 않았습니다.");
      }),
      click: vi.fn(async () => {
        if (!clickFn) throw new Error("클릭 핸들러가 없습니다.");
        await clickFn();
      }),
      ...extra,
    };
    return control as unknown as Locator;
  };
  const clarityEditor = makeControl(() => (clarityVisible ? 1 : 0));
  const headerExport = makeControl(() => (state.mode === "header" ? 1 : 0), async () => {
    calls.push("entry-header");
    if (entryError) throw entryError;
    state.panel = true;
  });
  const moreTrigger = makeControl(() => (state.mode === "more" ? 1 : 0), async () => {
    calls.push("entry-more");
    if (entryError) throw entryError;
    state.task = true;
  });
  const taskBrowserOrAction = makeControl(() => (state.task ? 1 : 0));
  const taskBrowser = makeControl(() => (state.task ? 1 : 0));
  const taskCategory = makeControl(() => (state.task ? 1 : 0), async () => {
    calls.push("choose-output");
    state.category = "output";
  });
  const taskExport = makeControl(() => (state.task && state.category === "output" ? 1 : 0), async () => {
    calls.push("choose-export");
    if (exportError) throw exportError;
    state.task = false;
    state.panel = true;
  });
  const pngButton = makeControl(() => (state.panel ? 1 : 0), async () => {
    calls.push("request-current-png");
    if (downloadError) throw downloadError;
    state.panel = false;
    state.blocked = !noBlocked;
  });
  const exportPanel = makeControl(() => (state.panel ? 1 : 0), undefined, {
    waitFor: vi.fn(async ({ state: expected }: { state: string }) => {
      expect(state.panel).toBe(expected === "visible");
      calls.push("panel-" + expected);
    }),
    getByRole: (role: string, options: unknown) => {
      expect(role).toBe("button");
      expect(options).toEqual({ name: "현재 페이지 PNG 다운로드", exact: true });
      return pngButton;
    },
  });
  const directExport = makeControl(() => (clarityVisible ? 0 : 1), async () => {
    calls.push("entry-legacy");
    if (entryError) throw entryError;
    state.blocked = !noBlocked;
  });
  const blocked = makeControl(() => (state.blocked ? 1 : 0), undefined, {
    waitFor: vi.fn(async ({ state: expected }: { state: string }) => {
      expect(expected).toBe("visible");
      calls.push("wait-blocked");
      if (!state.blocked) throw blockedError;
    }),
  });
  const page = {
    locator: (selector: string) => {
      if (selector === '[data-studio-editor="true"][data-studio-drawing-clarity="true"]:visible') return clarityEditor;
      if (selector === '[data-studio-editor="true"]') return clarityEditor;
      if (selector === '[data-studio-export-menu-panel="true"]') return exportPanel;
      if (selector === '[data-studio-clarity-export-btn="true"]') return headerExport;
      if (selector === '[data-studio-clarity-more-trigger="true"]') return moreTrigger;
      if (selector === '[data-studio-clarity-action="export"]') return taskExport;
      if (selector === '[data-studio-drawing-task-browser="true"]') return taskBrowser;
      if (selector === '[data-studio-drawing-task-browser="true"], [data-studio-clarity-action]') return taskBrowserOrAction;
      if (selector === '[data-drawing-task-category="output"]') return taskCategory;
      if (selector === 'button[data-studio-primary-action="export"]') return directExport;
      throw new Error("허용하지 않은 우회 조작: " + selector);
    },
  } as unknown as Page;
  return { page, blocked, state, calls, blockedError };
}

describe("이전 안료 원고의 실제 내보내기 차단 진입", () => {
  it("헤더 내보내기 버튼에서 출력 패널을 열고 현재 PNG 요청 직후 차단을 확인한다", async () => {
    const f = fixture({ mode: "header" });
    await clickPigmentBlockedPngExport(f.page, f.blocked);
    expect(f.calls).toEqual(["entry-header", "panel-visible", "request-current-png", "panel-hidden", "wait-blocked"]);
    expect(f.state.blocked).toBe(true);
  });

  it("헤더 내보내기가 없으면 더보기에서 출력 도구와 현재 PNG 요청으로 차단 결과를 받는다", async () => {
    const f = fixture({ mode: "more" });
    await clickPigmentBlockedPngExport(f.page, f.blocked);
    expect(f.calls).toEqual(["entry-more", "choose-output", "choose-export", "panel-visible", "request-current-png", "panel-hidden", "wait-blocked"]);
    expect(f.state.blocked).toBe(true);
  });

  it("구형 셸에서는 직접 내보내기 버튼으로 차단 결과를 받는다", async () => {
    const f = fixture({ mode: "legacy" });
    await clickPigmentBlockedPngExport(f.page, f.blocked);
    expect(f.calls).toEqual(["entry-legacy", "wait-blocked"]);
    expect(f.state.blocked).toBe(true);
  });

  it("진입 클릭 실패를 숨기거나 다른 기능으로 우회하지 않는다", async () => {
    const error = new Error("실제 진입 클릭 실패");
    const f = fixture({ mode: "header", entryError: error });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(error);
    expect(f.calls).toEqual(["entry-header"]);
  });

  it("더보기 출력 동작 실패를 유지한다", async () => {
    const error = new Error("실제 원고 내보내기 실패");
    const f = fixture({ mode: "more", exportError: error });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(error);
    expect(f.calls).toEqual(["entry-more", "choose-output", "choose-export"]);
  });

  it("실제 PNG 요청 실패를 성공으로 바꾸지 않는다", async () => {
    const error = new Error("실제 PNG 클릭 실패");
    const f = fixture({ mode: "header", downloadError: error });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(error);
    expect(f.state.panel).toBe(true);
  });

  it("내보내기 후 차단 안내가 나타나지 않으면 실패로 보고한다", async () => {
    const f = fixture({ mode: "header", noBlocked: true });
    await expect(clickPigmentBlockedPngExport(f.page, f.blocked)).rejects.toBe(f.blockedError);
    expect(f.state.blocked).toBe(false);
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
