import { errors, type Page } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  readStudioCollaborationUndoDepth, selectStudioCollaborationPen, startStudioCollaborationDrawing,
  waitForStudioCollaborationDocumentLane, waitForStudioCollaborationUndoDepth,
} from "./studio-collaboration-readiness";

const readyPhases = new Set(["synced", "read-only-follower", "syncing", "offline-queued"]);

function ownerPage({ compact = false, focused = false, fullLayout = false, delayedGuide = false, canStart = true } = {}) {
  const actions: string[] = [];
  let opened = false;
  let guide = false;
  let dialog = false;
  const entry = { isVisible: async () => fullLayout, click: async () => { fullLayout = false; actions.push("그리기 화면"); } };
  const share = {
    first: () => share,
    click: async () => {
      if (delayedGuide) {
        delayedGuide = false;
        guide = true;
        throw new errors.TimeoutError("시작 안내가 버튼을 가렸습니다.");
      }
      expect(focused || fullLayout || guide || (compact && !opened)).toBe(false);
      dialog = true;
      actions.push("공유·초대");
    },
  };
  const page = {
    locator: (selector: string) => {
      if (selector === '[data-studio-canvas-focus-toggle="show-all-tools"]') {
        return { isVisible: async () => focused, click: async () => { focused = false; actions.push("모든 도구 보기"); } };
      }
      if (selector === '[data-studio-clarity-entry="true"]') return entry;
      if (selector === '[data-studio-share-invite-trigger="true"]:visible') return share;
      if (selector === '[data-studio-clarity-menu-trigger="true"][data-studio-menu-drawer="true"]') {
        return {
          isVisible: async () => compact && !focused,
          getAttribute: async () => String(opened),
          click: async () => { opened = !opened; actions.push("자주 쓰는 작업"); },
        };
      }
      const welcome = selector === '[data-studio-cinematic-canvas-welcome="true"]';
      const canvas = selector === '[data-studio-canvas-viewport="true"]' || selector === ".konvajs-content";
      const overlay = {
        first: () => overlay, locator: () => overlay,
        isVisible: async () => canvas || (welcome && guide),
        getByRole: () => ({ click: async () => { expect(welcome).toBe(true); guide = false; actions.push("안내 닫기"); } }),
      };
      return overlay;
    },
    getByTestId: (id: string) => {
      expect(id).toBe("studio-share-invite-dialog");
      return {
        getByRole: (role: string, options: { name: RegExp }) => ({
          click: async () => {
            expect(role).toBe("button");
            expect("함께 그리기 시작").toMatch(options.name);
            expect("Start drawing together").toMatch(options.name);
            expect(dialog).toBe(true);
            if (!canStart) throw new errors.TimeoutError("편집할 수 없는 원고입니다.");
            actions.push("함께 그리기 시작");
            dialog = false;
          },
        }),
        waitFor: async ({ state }: { state: string }) => {
          expect(state).toBe("hidden");
          expect(dialog).toBe(false);
          actions.push("창 닫힘 확인");
        },
      };
    },
    waitForTimeout: vi.fn(async () => undefined),
  } as unknown as Page;
  return { page, actions };
}

describe("협업 검증기 소유자 탭", () => {
  it("시작을 눌러 창이 닫힌 뒤에만 복제를 준비한다", async () => {
    const { page, actions } = ownerPage();
    await startStudioCollaborationDrawing(page);
    expect(actions).toEqual(["공유·초대", "함께 그리기 시작", "창 닫힘 확인"]);
  });

  it("집중 캔버스의 모든 도구를 한 번만 열고 안내가 뒤늦게 떠도 함께 그리기를 시작한다", async () => {
    const { page, actions } = ownerPage({ focused: true, compact: true, delayedGuide: true });
    await startStudioCollaborationDrawing(page);
    expect(actions).toEqual(["모든 도구 보기", "자주 쓰는 작업", "안내 닫기", "공유·초대", "함께 그리기 시작", "창 닫힘 확인"]);
  });

  it("전체 배치에서 그리기 화면으로 전환하며 뒤늦게 뜬 안내를 닫는다", async () => {
    const { page, actions } = ownerPage({ fullLayout: true, delayedGuide: true });
    await startStudioCollaborationDrawing(page);
    expect(actions).toEqual(["그리기 화면", "안내 닫기", "공유·초대", "함께 그리기 시작", "창 닫힘 확인"]);
  });

  it("간단히 화면에서 늦게 나타난 안내를 닫고 이미 연 메뉴를 유지한다", async () => {
    const { page, actions } = ownerPage({ compact: true, delayedGuide: true });
    await startStudioCollaborationDrawing(page);
    expect(actions).toEqual(["자주 쓰는 작업", "안내 닫기", "공유·초대", "함께 그리기 시작", "창 닫힘 확인"]);
  });

  it("시작 동작이 없는 원고에서 우회하거나 성공으로 처리하지 않는다", async () => {
    const { page, actions } = ownerPage({ canStart: false });
    await expect(startStudioCollaborationDrawing(page)).rejects.toThrow("편집할 수 없는 원고입니다.");
    expect(actions).toEqual(["공유·초대"]);
  });
});

function createPage() {
  const state = { welcome: false, dock: false, phase: "starting", blocked: false };
  const pause = (timeout: number) => new Promise<void>((resolve) => setTimeout(resolve, timeout));
  const click = vi.fn(async ({ timeout }: { timeout: number }) => {
    if (state.blocked) {
      await pause(timeout);
      throw new errors.TimeoutError("닫기 버튼이 비활성 상태입니다.");
    }
    state.welcome = false;
  });
  const getByRole = vi.fn(() => ({ click }));
  const welcome = { isVisible: async () => state.welcome, getByRole };
  const dock = {
    // 실제 CSS guard와 같은 조건: welcome이 있으면 synced dock도 보이지 않는다.
    isVisible: async () => state.dock && !state.welcome,
    getAttribute: async () => state.phase,
    first: () => dock,
  };
  const page = {
    locator: (selector: string) => {
      if (selector === '[data-studio-presence-dock="true"]') return dock;
      if (selector === '[data-studio-cinematic-canvas-welcome="true"]') return welcome;
      throw new Error(`예상하지 않은 locator: ${selector}`);
    },
    waitForTimeout: pause,
    url: () => "http://127.0.0.1:4173/studio/canvas",
  } as unknown as Page;
  return { page, state, click, getByRole };
}

describe("협업 검증기 시작 안내 readiness", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([false, true])("대기 시작 뒤 나타난 안내를 닫는다 (초기 dock=%s)", async (initialDock) => {
    const { page, state, click, getByRole } = createPage();
    state.dock = initialDock;
    const started = Date.now();
    const result = waitForStudioCollaborationDocumentLane(page, readyPhases);
    // 최초 dismissOverlays와 readiness 시작 때는 안내가 없다.
    await vi.advanceTimersByTimeAsync(150);
    expect(click).not.toHaveBeenCalled();
    state.welcome = true;
    state.dock = true;
    state.phase = "synced";
    await vi.advanceTimersByTimeAsync(50);

    await expect(result).resolves.toBe("synced");
    expect(Date.now() - started).toBe(200);
    expect(getByRole).toHaveBeenCalledWith("button", { name: "시작 안내 닫기", exact: true });
    expect(click).toHaveBeenCalledExactlyOnceWith({ timeout: 1_000 });
    expect(state.welcome).toBe(false);
  });

  it("초기 2초 동안 조작이 막혀도 동일 deadline 안에서 실제 닫기 완료를 확인한다", async () => {
    const { page, state, click } = createPage();
    state.welcome = true; state.blocked = true; state.dock = true; state.phase = "synced";
    const result = waitForStudioCollaborationDocumentLane(page, readyPhases, 5_000);
    await vi.advanceTimersByTimeAsync(2_100);
    state.blocked = false;
    await vi.advanceTimersByTimeAsync(100);
    await expect(result).resolves.toBe("synced");
    expect(click).toHaveBeenCalledTimes(3);
    expect(state.welcome).toBe(false);
  });

  it("synced여도 계속 숨겨진 dock은 통과시키지 않는다", async () => {
    const { page, state } = createPage();
    state.phase = "synced";
    const result = expect(waitForStudioCollaborationDocumentLane(page, readyPhases, 300))
      .rejects.toThrow("협업 문서 준비 시간 300ms 초과");
    await vi.advanceTimersByTimeAsync(300);
    await result;
  });

  it("보이는 dock도 허용되지 않은 phase이면 통과시키지 않는다", async () => {
    const { page, state } = createPage();
    state.dock = true;
    state.phase = "disconnected";
    const result = expect(waitForStudioCollaborationDocumentLane(page, readyPhases, 300))
      .rejects.toThrow("phase=disconnected");
    await vi.advanceTimersByTimeAsync(300);
    await result;
  });

  it("늦은 안내의 클릭 재시도도 남은 제한 시간만 사용한다", async () => {
    const { page, state, click } = createPage();
    const started = Date.now();
    const result = expect(waitForStudioCollaborationDocumentLane(page, readyPhases, 300))
      .rejects.toThrow("협업 문서 준비 시간 300ms 초과");
    await vi.advanceTimersByTimeAsync(150);
    state.welcome = true;
    state.dock = true;
    state.phase = "synced";
    state.blocked = true;
    await vi.advanceTimersByTimeAsync(150);
    await result;
    expect(Date.now() - started).toBe(300);
    expect(click).toHaveBeenCalledExactlyOnceWith({ timeout: 100 });
    expect(state.welcome).toBe(true);
  });

  it("타임아웃 이외의 브라우저 오류를 삼키지 않는다", async () => {
    const { page, state, click } = createPage();
    state.welcome = true;
    click.mockRejectedValueOnce(new Error("브라우저가 닫혔습니다."));
    await expect(waitForStudioCollaborationDocumentLane(page, readyPhases))
      .rejects.toThrow("브라우저가 닫혔습니다.");
  });

  it("닫기 클릭이 반복 실패해도 최초 deadline을 연장하지 않는다", async () => {
    const { page, state, click } = createPage();
    state.welcome = true;
    state.blocked = true;
    const started = Date.now();
    const result = expect(waitForStudioCollaborationDocumentLane(page, readyPhases, 2_500))
      .rejects.toThrow("협업 문서 준비 시간 2500ms 초과");
    await vi.advanceTimersByTimeAsync(2_500);
    await result;
    expect(Date.now() - started).toBe(2_500);
    expect(click.mock.calls).toEqual([[{ timeout: 1_000 }], [{ timeout: 1_000 }], [{ timeout: 300 }]]);
  });
});


describe("협업 원고 획의 실제 히스토리 커밋", () => {
  it("복구 스냅샷에 획이 있어도 두 번째 실행취소 항목이 나타날 때까지 진행하지 않는다", async () => {
    let depth = 7;
    const advance = Promise.withResolvers<void>();
    const waitFor = vi.fn(async () => {
      expect(depth).toBe(8);
      await advance.promise;
      expect(depth).toBe(9);
    });
    const locator = vi.fn((selector: string) => {
      if (selector === '[data-studio-editor="true"]') {
        return { getAttribute: async () => String(depth) };
      }
      expect(selector).toBe('[data-studio-editor="true"][data-studio-history-undo-depth="9"]');
      return { waitFor };
    });
    const page = { locator } as unknown as Page;
    const before = await readStudioCollaborationUndoDepth(page);
    depth = 8;
    const barrier = waitForStudioCollaborationUndoDepth(page, before + 2);
    const settled = vi.fn();
    void barrier.then(settled);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    expect(waitFor).toHaveBeenCalledExactlyOnceWith({ state: "visible", timeout: 15_000 });
    depth = 9;
    advance.resolve();
    await barrier;
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it.each([null, "", "-1", "1.5"])("유효하지 않은 기준 깊이(%s)는 실패한다", async (depth) => {
    const page = { locator: () => ({ getAttribute: async () => depth }) } as unknown as Page;
    await expect(readStudioCollaborationUndoDepth(page))
      .rejects.toThrow("협업 원고의 실행취소 기준 깊이를 확인하지 못했습니다.");
  });

  it("예상 깊이에 도달하지 못한 브라우저 오류를 전달한다", async () => {
    const timeout = new errors.TimeoutError("두 번째 획 커밋이 없습니다.");
    const page = { locator: () => ({ waitFor: async () => { throw timeout; } }) } as unknown as Page;
    await expect(waitForStudioCollaborationUndoDepth(page, 2)).rejects.toBe(timeout);
  });
});

function penUi({ clarity = true, mobile = false, desktopVisibleAfter = 0, selected = false, clickError, remainsUnselected = false, toolbarMode = "pen", connected = true, mobileToolbarName = "드로잉 도구" }: {
  clarity?: boolean; mobile?: boolean; desktopVisibleAfter?: number; selected?: boolean; clickError?: Error; remainsUnselected?: boolean; toolbarMode?: string; connected?: boolean; mobileToolbarName?: string;
} = {}) {
  const calls: string[] = [];
  const state = { selected, desktopChecks: 0 };
  const buttonElement = { isConnected: connected, getAttribute: (name: string) => name === "aria-pressed" ? String(state.selected) : null };
  const toolbarElement = { isConnected: connected, getAttribute: (name: string) => name === "data-studio-active-draw-mode" ? toolbarMode : null };
  const pen = {
    first() { return this; },
    isVisible: async () => true,
    getAttribute: async (name: string) => buttonElement.getAttribute(name),
    elementHandle: async () => buttonElement,
    waitFor: async () => { calls.push("pen-visible"); },
    click: vi.fn(async () => {
      calls.push("pen-click");
      if (clickError) throw clickError;
      if (!remainsUnselected) state.selected = true;
    }),
  };
  const mobileDockPen = { ...pen, isVisible: async () => mobile };
  const desktopPen = {
    ...pen,
    isVisible: async () => {
      if (mobile) return false;
      state.desktopChecks += 1;
      return state.desktopChecks > desktopVisibleAfter;
    },
  };
  const drawOptions = {
    first() { return this; },
    elementHandle: async () => toolbarElement,
    waitFor: vi.fn(async () => { calls.push("legacy-options-visible"); }),
  };
  const desktopRail = {
    getByRole: (_role: string, { name }: { name: RegExp }) => {
      expect(name.test("그리기 도구")).toBe(true);
      expect(name.test("Drawing tools")).toBe(true);
      return { getByRole: (_button: string, query: { name: RegExp }) => {
        expect(query.name.test("펜")).toBe(true); expect(query.name.test("Pen")).toBe(true);
        return desktopPen;
      } };
    },
  };
  const unscopedToolbar = vi.fn((_role: string, { name }: { name: RegExp }) => ({
    getByRole: () => mobile && name.test(mobileToolbarName) ? mobileDockPen : desktopPen,
  }));
  const shell = {
    first() { return this; },
    isVisible: async () => clarity,
    getByRole: unscopedToolbar,
    locator: (selector: string) => {
      if (selector === ".studio-drawing-clarity-rail") return desktopRail;
      expect(selector).toContain('[data-studio-primary-action="draw"]:visible');
      return mobileDockPen;
    },
  };
  const page = {
    locator: (selector: string) => {
      if (selector === '[data-studio-editor="true"][data-studio-drawing-clarity="true"]') return shell;
      if (selector === '[data-studio-draw-options="true"]') return drawOptions;
      expect(selector).toContain('[data-studio-rail-tool-id="pen"]:visible');
      expect(selector).not.toContain('[data-studio-rail-tool-id="draw"]');
      return pen;
    },
    waitForTimeout: vi.fn(async (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
    waitForFunction: vi.fn(async (predicate: (node: typeof buttonElement) => boolean, node: typeof buttonElement, options: { timeout: number }) => {
      expect(options.timeout).toBeGreaterThan(0); expect(options.timeout).toBeLessThanOrEqual(10_000);
      if (!predicate(node)) throw new errors.TimeoutError("실제 펜 선택 상태를 확인하지 못했습니다.");
      calls.push(node === buttonElement ? "pen-selected" : "legacy-pen-mode");
    }),
    url: () => "http://127.0.0.1:4173/studio/canvas",
  } as unknown as Page;
  return { page, state, calls, pen, desktopPen, mobileDockPen, drawOptions, unscopedToolbar };
}

describe("협업 검증기의 실제 화면별 펜 선택", () => {
  it("새 PC 화면의 이름 있는 펜을 누르고 실제 선택 상태를 확인한다", async () => {
    const f = penUi(); await selectStudioCollaborationPen(f.page);
    expect(f.calls).toEqual(["pen-visible", "pen-click", "pen-selected"]);
    expect(f.pen.click).toHaveBeenCalledOnce();
    expect(f.drawOptions.waitFor).not.toHaveBeenCalled();
  });

  it("새 모바일 화면의 미선택 펜도 실제 버튼으로 선택한다", async () => {
    const f = penUi({ mobile: true }); await selectStudioCollaborationPen(f.page);
    expect(f.calls).toEqual(["pen-visible", "pen-click", "pen-selected"]);
  });

  it("PC의 선택 표시가 이미 켜져 있어도 실제 펜 버튼을 눌러 정확한 펜 모드로 맞춘다", async () => {
    const f = penUi({ selected: true }); await selectStudioCollaborationPen(f.page);
    expect(f.pen.click).toHaveBeenCalledOnce();
    expect(f.calls).toEqual(["pen-visible", "pen-click", "pen-selected"]);
  });

  it("이미 선택한 모바일 펜의 설정 시트를 다시 열지 않는다", async () => {
    const f = penUi({ mobile: true, selected: true }); await selectStudioCollaborationPen(f.page);
    expect(f.pen.click).not.toHaveBeenCalled();
    expect(f.calls).toEqual(["pen-visible", "pen-selected"]);
  });

  it("영어 모바일의 같은 Drawing tools 이름을 PC 레일로 오인하지 않는다", async () => {
    const f = penUi({ mobile: true, selected: true, mobileToolbarName: "Drawing tools" });
    await selectStudioCollaborationPen(f.page);
    expect(f.pen.click).not.toHaveBeenCalled();
    expect(f.unscopedToolbar).not.toHaveBeenCalled();
    expect(f.calls).toEqual(["pen-visible", "pen-selected"]);
  });

  it("기존 화면은 명시적 펜 선택과 보이는 기존 옵션의 pen 상태를 모두 요구한다", async () => {
    const f = penUi({ clarity: false }); await selectStudioCollaborationPen(f.page);
    expect(f.calls).toEqual(["pen-visible", "pen-click", "pen-selected", "legacy-options-visible", "legacy-pen-mode"]);
  });

  it("클릭 실패를 숨기거나 다른 입력으로 우회하지 않는다", async () => {
    const error = new Error("편집 잠금"); const f = penUi({ clickError: error });
    await expect(selectStudioCollaborationPen(f.page)).rejects.toBe(error);
    expect(f.calls).toEqual(["pen-visible", "pen-click"]);
  });

  it("버튼을 눌러도 실제 선택되지 않으면 잉크 검증으로 진행하지 않는다", async () => {
    const f = penUi({ remainsUnselected: true });
    await expect(selectStudioCollaborationPen(f.page)).rejects.toThrow("실제 펜 선택 상태");
  });

  it("기존 옵션이 보여도 지우개 모드이면 통과시키지 않는다", async () => {
    const f = penUi({ clarity: false, selected: true, toolbarMode: "eraser" });
    await expect(selectStudioCollaborationPen(f.page)).rejects.toThrow("실제 펜 선택 상태");
    expect(f.drawOptions.waitFor).toHaveBeenCalledOnce();
  });

  it("분리된 예전 버튼의 선택 표시를 현재 UI 성공으로 사용하지 않는다", async () => {
    const f = penUi({ selected: true, connected: false });
    await expect(selectStudioCollaborationPen(f.page)).rejects.toThrow("실제 펜 선택 상태");
  });

  it("지연 마운트 중인 PC 레일을 기다리고 없는 모바일 도크로 오판하지 않는다", async () => {
    const f = penUi({ desktopVisibleAfter: 2 });
    await selectStudioCollaborationPen(f.page, 1_000);
    expect(f.calls).toEqual(["pen-visible", "pen-click", "pen-selected"]);
    expect(f.pen.click).toHaveBeenCalledOnce();
    expect(f.state.desktopChecks).toBe(3);
  });
});
