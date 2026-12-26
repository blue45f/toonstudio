
import { errors, type Locator, type Page } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";

import { suiteSource } from "./ci-suite-source.mjs";
import {
  clickStudioControlAfterReadiness,
  prepareStudioDrawingUi,
  waitForStudioDrawingReady,
} from "./studio-drawing-readiness";

type Surface = "comic" | "notice" | "beta" | "welcome" | "quickstart" | "viewport" | "stage";

it("모바일 브러시 helper 단독 변경도 PR과 스케줄·수동 화면 검사를 실행한다", () => {
  const helper = "scripts/lib/studio-mobile-brush-settings.ts";
  const workflow: unknown = parse(suiteSource("studio-brush-filter-stability"));
  expect(workflow).toMatchObject({ on: {
    pull_request: { paths: expect.arrayContaining([helper]) },
  } });
  expect((workflow as { on: Record<string, unknown> }).on.push).toBeUndefined();
});
const selectors: Record<Surface, string> = {
  comic: '[data-studio-quick-comic-overlay="true"]',
  notice: '[data-testid="mobile-full-edit-notice"][data-studio-mobile-notice-compact="false"]',
  beta: '[data-site-beta-notice="true"]',
  welcome: '[data-studio-cinematic-canvas-welcome="true"]',
  quickstart: '[data-studio-creative-starter="true"]',
  viewport: '[data-studio-canvas-viewport="true"]',
  stage: ".konvajs-content",
};
const closeControls: Partial<Record<Surface, string>> = {
  comic: "빠른 웹툰 조립 취소",
  notice: "모바일 편집 안내 닫기",
  beta: '[data-site-beta-notice-acknowledge="true"]',
  welcome: "시작 안내 닫기",
  quickstart: '[data-studio-quickstart-dismiss="true"]',
};
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function fakePage() {
  const visible: Record<Surface, boolean> = {
    comic: false, notice: false, beta: false, welcome: false, quickstart: false, viewport: true, stage: true,
  };
  const noticeState = { compact: false };
  const welcomeState = { collapsed: false };
  const hintState = { visible: false };
  const focusState = { focused: false, transitions: 0, controlCount: 1, transitionWorks: true };
  const clarityState = { active: false, guideAttached: false, guideVisible: false, headerVisible: false, toolsVisible: false };
  const press = vi.fn(async (key: string) => { expect(key).toBe("Escape"); hintState.visible = false; });
  const calls: Array<{ surface: Surface | "target"; options: { timeout: number } }> = [];
  const close = vi.fn(async (surface: Surface, options: { timeout: number }) => {
    // 강제 클릭/DOM 변경 없이 실제 닫기 컨트롤만 사용해야 이 fake가 상태를 바꾼다.
    expect(Object.keys(options)).toEqual(["timeout"]);
    expect(options.timeout).toBeGreaterThan(0);
    calls.push({ surface, options });
    if (surface === "notice") noticeState.compact = true;
    else visible[surface] = false;
  });
  const isVisible = vi.fn(async (surface: Surface, includeCollapsed = false) => visible[surface]
    && (surface !== "notice" || !noticeState.compact)
    && (surface !== "welcome" || includeCollapsed || !welcomeState.collapsed));
  const locators = Object.fromEntries(Object.keys(selectors).map((key) => {
    const surface = key as Surface;
    const locator = {
      first: () => locator,
      isVisible: () => isVisible(surface),
      locator: (selector: string) => {
        expect(selector).toBe(closeControls[surface]);
        return { click: (options: { timeout: number }) => close(surface, options) };
      },
      getByRole: (role: string, options: { name: string; exact: boolean }) => {
        expect(role).toBe("button");
        expect(options).toEqual({ name: closeControls[surface], exact: true });
        return { click: (options: { timeout: number }) => close(surface, options) };
      },
    };
    return [selectors[surface], locator];
  }));
  locators['[data-studio-cinematic-canvas-welcome]'] = {
    ...locators[selectors.welcome],
    isVisible: () => isVisible("welcome", true),
  };
  const page = {
    keyboard: { press },
    getByRole: (role: string) => { expect(role).toBe("tooltip"); return { first: () => ({ isVisible: async () => hintState.visible }) }; },
    locator: (selector: string) => {
      if (selector === 'html[data-studio-canvas-focus-mode="focus"]') return { count: async () => Number(focusState.focused) };
      if (selector === 'html[data-studio-canvas-focus-mode="full-tools"]') return {
        waitFor: async (options: { state: string; timeout: number }) => {
          expect(options.state).toBe("attached"); expect(options.timeout).toBeGreaterThan(0);
          if (focusState.focused) throw new errors.TimeoutError("전체 도구 전환 실패");
        },
      };
      if (selector === '[data-studio-canvas-focus-bar="true"] [data-studio-canvas-focus-toggle="show-all-tools"]:visible') return {
        count: async () => focusState.controlCount,
        waitFor: async (options: { state: string; timeout: number }) => {
          expect(options.state).toBe("visible"); expect(options.timeout).toBeGreaterThan(0);
          if (!focusState.controlCount) throw new errors.TimeoutError("전체 도구 단추 없음");
        },
        click: async (options: { timeout: number }) => {
          expect(Object.keys(options)).toEqual(["timeout"]); focusState.transitions++;
          if (focusState.transitionWorks) {
            focusState.focused = false;
            clarityState.headerVisible = true; clarityState.toolsVisible = true;
          }
        },
      };
      if (selector === '[data-studio-editor="true"][data-studio-drawing-clarity="true"][data-studio-drawing-clarity-mobile="true"]') return {
        count: async () => clarityState.active ? 1 : 0,
        isVisible: async () => clarityState.active,
        locator: (child: string) => {
          if (child === '[data-studio-cinematic-canvas-welcome="collapsed"]') return {
            count: async () => clarityState.guideAttached ? 1 : 0,
            isVisible: async () => clarityState.guideVisible,
          };
          if (child === '[data-studio-drawing-clarity-mobile-header="true"]') return { isVisible: async () => clarityState.headerVisible };
          if (child === '[data-studio-mobile-primary-actions="true"]') return { isVisible: async () => clarityState.toolsVisible };
          throw new Error(`허용하지 않은 Clarity locator: ${child}`);
        },
      };
      if (!locators[selector]) throw new Error(`허용하지 않은 locator: ${selector}`);
      return locators[selector];
    },
    waitForTimeout: pause,
  } as unknown as Page;
  const targetClick = vi.fn(async (options: { timeout: number }) => {
    expect(Object.keys(options)).toEqual(["timeout"]);
    calls.push({ surface: "target", options });
  });
  const target = { click: targetClick } as unknown as Locator;
  return { page, visible, noticeState, welcomeState, hintState, clarityState, focusState, press, calls, close, isVisible, target, targetClick };
}

describe("그리기 검증기 UI readiness", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("현재 Clarity 모바일의 숨겨진 접힌 안내를 실제 닫기와 구분해 보고한다", async () => {
    const f = fakePage();
    Object.assign(f.clarityState, { active: true, guideAttached: true, headerVisible: true, toolsVisible: true });
    expect(await waitForStudioDrawingReady(f.page, { requireWelcome: true })).toEqual({
      welcomeDismissed: false, guidePresentation: "clarity-mobile-collapsed",
    });
    expect(f.close).not.toHaveBeenCalled();
  });

  it("집중 캔버스의 실제 전환 후 모바일 접힌 안내와 도구 표시를 검증한다", async () => {
    const f = fakePage();
    Object.assign(f.clarityState, { active: true, guideAttached: true });
    f.focusState.focused = true;
    expect(await waitForStudioDrawingReady(f.page, { requireWelcome: true })).toEqual({
      welcomeDismissed: false, guidePresentation: "clarity-mobile-collapsed",
    });
    expect(f.focusState.transitions).toBe(1); expect(f.close).not.toHaveBeenCalled();
  });

  it("안내를 실제로 닫은 초기 브러시 준비에서도 전체 도구 배치가 필요하다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    f.focusState.focused = true;
    const result = prepareStudioDrawingUi(f.page, async () => false);
    await vi.runAllTimersAsync();
    await result;
    expect(f.close).toHaveBeenCalledOnce();
    expect(f.focusState.transitions).toBe(1);
  });

  it("집중 캔버스 단추가 중복되면 임의로 클릭하지 않는다", async () => {
    const f = fakePage();
    Object.assign(f.clarityState, { active: true, guideAttached: true });
    Object.assign(f.focusState, { focused: true, controlCount: 2 });
    await expect(waitForStudioDrawingReady(f.page, { requireWelcome: true })).rejects.toThrow("진입점은 하나");
    expect(f.focusState.transitions).toBe(0);
  });

  it.each(["missing", "unapplied"] as const)("집중 캔버스 전환 실패 %s는 안내 정상 준비로 대체하지 않는다", async (failure) => {
    const f = fakePage();
    Object.assign(f.clarityState, { active: true, guideAttached: true });
    Object.assign(f.focusState, { focused: true, controlCount: failure === "missing" ? 0 : 1, transitionWorks: failure !== "unapplied" });
    const result = expect(waitForStudioDrawingReady(f.page, { requireWelcome: true, timeoutMs: 450 })).rejects.toThrow("안내 닫기=false");
    await vi.runAllTimersAsync();
    await result;
  });

  it.each(["active", "guideAttached", "headerVisible", "toolsVisible"] as const)("Clarity의 %s 증거가 빠지면 없는 안내를 정상 닫기로 간주하지 않는다", async (missing) => {
    const f = fakePage();
    Object.assign(f.clarityState, { active: true, guideAttached: true, headerVisible: true, toolsVisible: true });
    f.clarityState[missing] = false;
    const result = expect(waitForStudioDrawingReady(f.page, { requireWelcome: true, timeoutMs: 450 })).rejects.toThrow("안내 닫기=false");
    await vi.runAllTimersAsync();
    await result;
    expect(f.close).not.toHaveBeenCalled();
  });

  it("접힌 안내가 실제로 보이면 Clarity 준비 상태로 대신 통과시키지 않는다", async () => {
    const f = fakePage();
    Object.assign(f.clarityState, { active: true, guideAttached: true, guideVisible: true, headerVisible: true, toolsVisible: true });
    const result = expect(waitForStudioDrawingReady(f.page, { requireWelcome: true, timeoutMs: 450 })).rejects.toThrow("안내 닫기=false");
    await vi.runAllTimersAsync();
    await result;
  });

  it("Clarity에서도 펼친 안내는 실제 닫기와 숨김 전환을 요구한다", async () => {
    const f = fakePage();
    Object.assign(f.clarityState, { active: true, guideAttached: true, headerVisible: true, toolsVisible: true });
    f.visible.welcome = true;
    const result = waitForStudioDrawingReady(f.page, { requireWelcome: true });
    await vi.runAllTimersAsync();
    expect(await result).toEqual({ welcomeDismissed: true });
    expect(f.calls.map(({ surface }) => surface)).toEqual(["welcome"]);
  });

  it("초기화 뒤에는 이전 문서의 Clarity 접힘 관측을 재사용하지 않는다", async () => {
    const f = fakePage();
    Object.assign(f.clarityState, { active: true, guideAttached: true, headerVisible: true, toolsVisible: true });
    expect(await waitForStudioDrawingReady(f.page, { requireWelcome: true })).toEqual({ welcomeDismissed: false, guidePresentation: "clarity-mobile-collapsed" });
    const reset = vi.fn(async () => { f.clarityState.guideAttached = false; return true; });
    const result = expect(prepareStudioDrawingUi(f.page, reset, 450)).rejects.toThrow("안내 닫기=false");
    await vi.runAllTimersAsync();
    await result;
    expect(reset).toHaveBeenCalledOnce();
  });

  it("일반 readiness는 도구 설명을 보존하고 픽셀 전용 옵션만 Escape로 닫는다", async () => {
    const f = fakePage();
    f.hintState.visible = true;
    await waitForStudioDrawingReady(f.page);
    expect(f.press).not.toHaveBeenCalled();
    expect(f.hintState.visible).toBe(true);
    await waitForStudioDrawingReady(f.page, { dismissToolHints: true });
    expect(f.press).toHaveBeenCalledExactlyOnceWith("Escape");
    expect(f.hintState.visible).toBe(false);
  });

  it("캔버스가 먼저 보여도 늦게 나타난 안내를 실제로 닫은 뒤 quickstart를 닫는다", async () => {
    const f = fakePage();
    const finished = vi.fn();
    const result = waitForStudioDrawingReady(f.page, { requireWelcome: true }).then(finished);
    await vi.advanceTimersByTimeAsync(650);
    expect(finished).not.toHaveBeenCalled();
    expect(f.close).not.toHaveBeenCalled();
    f.visible.welcome = true;
    f.visible.quickstart = true;
    await vi.runAllTimersAsync();
    await result;
    expect(f.calls.map(({ surface }) => surface)).toEqual(["welcome", "quickstart"]);
    expect(finished).toHaveBeenCalledWith({ welcomeDismissed: true });
  });

  it("동시에 보이는 안내를 comic, 모바일 편집 안내, beta, welcome, quickstart 순으로 정상 클릭한다", async () => {
    const f = fakePage();
    for (const surface of ["comic", "notice", "beta", "welcome", "quickstart"] as const) f.visible[surface] = true;
    const result = waitForStudioDrawingReady(f.page, { requireWelcome: true });
    await vi.runAllTimersAsync();
    await result;
    expect(f.calls.map(({ surface }) => surface)).toEqual(["comic", "notice", "beta", "welcome", "quickstart"]);
  });

  it("휴대폰 안내는 재진입 버튼으로 접힌 뒤 준비 완료로 보고 데스크톱 폭에서는 건드리지 않는다", async () => {
    const f = fakePage();
    expect(await waitForStudioDrawingReady(f.page)).toEqual({ welcomeDismissed: false });
    expect(f.close).not.toHaveBeenCalled();

    f.visible.notice = true;
    const finished = vi.fn();
    const result = waitForStudioDrawingReady(f.page).then(finished);
    await vi.runAllTimersAsync();
    await result;
    expect(f.calls.map(({ surface }) => surface)).toEqual(["notice"]);
    expect(f.visible.notice).toBe(true);
    expect(f.noticeState.compact).toBe(true);
    expect(finished).toHaveBeenCalledWith({ welcomeDismissed: false });
  });

  it("이미 접힌 재진입 버튼은 다시 열거나 반복해서 닫지 않는다", async () => {
    const f = fakePage();
    f.visible.notice = true;
    f.noticeState.compact = true;
    expect(await waitForStudioDrawingReady(f.page)).toEqual({ welcomeDismissed: false });
    expect(f.close).not.toHaveBeenCalled();
    expect(f.visible.notice).toBe(true);
    expect(f.noticeState.compact).toBe(true);
  });

  it("모바일 닫기 클릭이 성공해도 실제로 접히지 않으면 준비 완료로 처리하지 않는다", async () => {
    const f = fakePage();
    f.visible.notice = true;
    f.close.mockImplementation(async () => {});
    const result = expect(waitForStudioDrawingReady(f.page, { timeoutMs: 450 })).rejects.toThrow("450ms 초과");
    await vi.runAllTimersAsync();
    await result;
    expect(f.visible.notice).toBe(true);
    expect(f.noticeState.compact).toBe(false);
  });

  it.each(["viewport", "stage"] as const)("안내를 닫아도 %s가 안 보이면 기다린다", async (surface) => {
    const f = fakePage();
    f.visible.welcome = true;
    f.visible[surface] = false;
    const finished = vi.fn();
    const result = waitForStudioDrawingReady(f.page, { requireWelcome: true }).then(finished);
    await vi.advanceTimersByTimeAsync(400);
    expect(finished).not.toHaveBeenCalled();
    f.visible[surface] = true;
    await vi.runAllTimersAsync();
    await result;
    expect(finished).toHaveBeenCalledOnce();
  });

  it("닫기 클릭이 성공해도 안내가 사라지지 않으면 준비 완료로 처리하지 않는다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    f.close.mockImplementation(async () => {});
    const result = expect(waitForStudioDrawingReady(f.page, { requireWelcome: true, timeoutMs: 450 }))
      .rejects.toThrow("450ms 초과");
    await vi.runAllTimersAsync();
    await result;
    expect(f.visible.welcome).toBe(true);
  });

  it("가시성 재확인 중 나타난 안내도 닫은 뒤 반환한다", async () => {
    const f = fakePage();
    let welcomeReads = 0;
    f.isVisible.mockImplementation(async (surface) => {
      if (surface === "welcome" && ++welcomeReads === 2) f.visible.welcome = true;
      return f.visible[surface];
    });
    const result = waitForStudioDrawingReady(f.page);
    await vi.runAllTimersAsync();
    expect(await result).toEqual({ welcomeDismissed: true });
    expect(f.calls.map(({ surface }) => surface)).toEqual(["welcome"]);
  });

  it("닫기가 실제 반영된 뒤 Playwright 응답만 timeout이어도 숨김 전환을 검증한다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    f.close.mockImplementationOnce(async (surface, { timeout }) => {
      await pause(timeout);
      f.visible[surface] = false;
      throw new errors.TimeoutError("클릭은 전달됐지만 응답 대기가 초과됨");
    });
    const finished = vi.fn();
    const result = waitForStudioDrawingReady(f.page, { requireWelcome: true, timeoutMs: 1_500 }).then(finished);
    await vi.advanceTimersByTimeAsync(999);
    expect(finished).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await result;
    expect(finished).toHaveBeenCalledWith({ welcomeDismissed: true });
    expect(f.close).toHaveBeenCalledOnce();
  });

  it("응답 timeout 뒤 늦게 사라진 안내도 다음 준비 단계에서 다시 요구하지 않는다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    f.close.mockImplementationOnce(async (surface, { timeout }) => {
      await pause(timeout);
      setTimeout(() => { f.visible[surface] = false; }, 50);
      throw new errors.TimeoutError("클릭 반영 대기");
    });
    const result = prepareStudioDrawingUi(f.page, async () => false, 1_500);
    await vi.runAllTimersAsync();
    await result;
    expect(f.close).toHaveBeenCalledOnce();
    expect(f.visible.welcome).toBe(false);
  });

  it("안내가 없는 복구 문서는 출현을 강요하거나 데이터 조작 없이 진행한다", async () => {
    const f = fakePage();
    expect(await waitForStudioDrawingReady(f.page)).toEqual({ welcomeDismissed: false });
    expect(f.close).not.toHaveBeenCalled();
  });

  it("문서 초기화 후 늦게 뜨는 새 안내를 이전 닫기 증거로 통과시키지 않는다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    const finished = vi.fn();
    const reset = vi.fn(async () => {
      setTimeout(() => { f.visible.welcome = true; }, 650);
      return true;
    });
    const result = prepareStudioDrawingUi(f.page, reset).then(finished);
    await vi.advanceTimersByTimeAsync(500);
    expect(reset).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledWith(59_900);
    expect(finished).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await result;
    expect(f.calls.map(({ surface }) => surface)).toEqual(["welcome", "welcome"]);
  });

  it("초기화 없는 초기 진입에서도 늦은 안내의 닫기를 요구한다", async () => {
    const f = fakePage();
    const finished = vi.fn();
    const result = prepareStudioDrawingUi(f.page, async () => false).then(finished);
    await vi.advanceTimersByTimeAsync(500);
    expect(finished).not.toHaveBeenCalled();
    f.visible.welcome = true;
    await vi.runAllTimersAsync();
    await result;
    expect(f.close).toHaveBeenCalledOnce();
  });

  it("다음 문서의 준비 호출이 이전 호출의 성공을 재사용하지 않는다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    const first = waitForStudioDrawingReady(f.page, { requireWelcome: true });
    await vi.runAllTimersAsync();
    await first;
    const next = expect(waitForStudioDrawingReady(f.page, { requireWelcome: true, timeoutMs: 450 }))
      .rejects.toThrow("안내 닫기=false");
    await vi.runAllTimersAsync();
    await next;
    expect(f.close).toHaveBeenCalledOnce();
  });

  it("실제 닫기 후 탐색 대기만 timeout이면 안내 재등장을 기다리지 않는다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    f.close.mockImplementationOnce(async (surface, { timeout }) => {
      f.visible[surface] = false;
      await pause(timeout);
      throw new errors.TimeoutError("클릭 완료 후 탐색 대기 시간 초과");
    });
    const result = waitForStudioDrawingReady(f.page, { requireWelcome: true, timeoutMs: 2_500 });
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual({ welcomeDismissed: true });
    expect(f.close).toHaveBeenCalledOnce();
  });

  it("닫기 timeout 재시도는 단일 deadline과 남은 클릭 예산을 지킨다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    const failure = new errors.TimeoutError("닫기 버튼 차단");
    f.close.mockImplementation(async (_surface, { timeout }) => {
      await pause(timeout);
      throw failure;
    });
    const started = Date.now();
    const result = expect(waitForStudioDrawingReady(f.page, { requireWelcome: true, timeoutMs: 2_500 }))
      .rejects.toMatchObject({ cause: failure, message: expect.stringContaining("2500ms 초과") });
    await vi.runAllTimersAsync();
    await result;
    expect(Date.now() - started).toBe(2_500);
    expect(f.close.mock.calls.map(([, options]) => options)).toEqual([
      { timeout: 1_000 }, { timeout: 1_000 }, { timeout: 300 },
    ]);
  });

  it("초기화 전후도 하나의 예산을 공유한다", async () => {
    const f = fakePage();
    f.visible.welcome = true;
    const started = Date.now();
    const result = expect(prepareStudioDrawingUi(f.page, async () => {
      await pause(600);
      return true;
    }, 1_000)).rejects.toThrow("300ms 초과");
    await vi.runAllTimersAsync();
    await result;
    expect(Date.now() - started).toBe(1_000);
    expect(f.close).toHaveBeenCalledOnce();
  });

  it("모바일 대상 클릭 도중 나타난 안내를 닫고 같은 예산으로 정상 재시도한다", async () => {
    const f = fakePage();
    f.targetClick.mockImplementationOnce(async ({ timeout }) => {
      f.visible.welcome = true;
      await pause(timeout);
      throw new errors.TimeoutError("늦은 안내가 버튼을 가림");
    });
    const started = Date.now();
    const result = clickStudioControlAfterReadiness(f.page, f.target, 1_500);
    await vi.runAllTimersAsync();
    await result;
    expect(f.calls.map(({ surface }) => surface)).toEqual(["welcome", "target"]);
    expect(f.targetClick.mock.calls.map(([options]) => options)).toEqual([{ timeout: 1_000 }, { timeout: 300 }]);
    expect(Date.now() - started).toBe(1_200);
  });

  it("도크 메뉴를 누르는 도중 나타난 풀 편집 안내를 정상 클릭으로 닫고 같은 예산으로 재시도한다", async () => {
    const f = fakePage();
    f.targetClick.mockImplementationOnce(async ({ timeout }) => {
      f.visible.notice = true;
      await pause(timeout);
      throw new errors.TimeoutError("모바일 편집 안내가 버튼을 가림");
    });
    const started = Date.now();
    const result = clickStudioControlAfterReadiness(f.page, f.target, 1_500);
    await vi.runAllTimersAsync();
    await result;
    expect(f.calls.map(({ surface }) => surface)).toEqual(["notice", "target"]);
    expect(f.visible.notice).toBe(true);
    expect(f.noticeState.compact).toBe(true);
    expect(f.targetClick.mock.calls.map(([options]) => options)).toEqual([{ timeout: 1_000 }, { timeout: 300 }]);
    expect(Date.now() - started).toBe(1_200);
  });

  it("대상 버튼 차단이 계속되면 준비 재시도가 deadline을 늘리지 않는다", async () => {
    const f = fakePage();
    f.targetClick.mockImplementation(async ({ timeout }) => {
      await pause(timeout);
      throw new errors.TimeoutError("버튼 차단");
    });
    const started = Date.now();
    const result = expect(clickStudioControlAfterReadiness(f.page, f.target, 1_450))
      .rejects.toThrow("1450ms 초과");
    await vi.runAllTimersAsync();
    await result;
    expect(Date.now() - started).toBe(1_450);
    expect(f.targetClick.mock.calls.map(([options]) => options.timeout)).toEqual([1_000, 350]);
  });

  it("대상 재준비가 소비한 시간을 빼고 남은 예산만 정상 클릭에 전달한다", async () => {
    const f = fakePage();
    const prepareTarget = vi.fn(async () => { await pause(400); });
    const started = Date.now();
    const result = clickStudioControlAfterReadiness(f.page, f.target, 600, prepareTarget);
    await vi.runAllTimersAsync();
    await result;
    expect(prepareTarget).toHaveBeenCalledExactlyOnceWith(600);
    expect(f.targetClick).toHaveBeenCalledExactlyOnceWith({ timeout: 200 });
    expect(Date.now() - started).toBe(400);
  });

  it("대상 재준비의 timeout 뒤 늦은 안내를 닫고 같은 deadline 안에서 다시 준비한다", async () => {
    const f = fakePage();
    const prepareTarget = vi.fn(async (_timeoutMs: number) => {});
    prepareTarget.mockImplementationOnce(async (timeoutMs) => {
      f.visible.notice = true;
      await pause(timeoutMs);
      throw new errors.TimeoutError("안내가 도크 재준비를 가림");
    });
    const started = Date.now();
    const result = clickStudioControlAfterReadiness(f.page, f.target, 1_500, prepareTarget);
    await vi.runAllTimersAsync();
    await result;
    expect(prepareTarget.mock.calls.map(([timeoutMs]) => timeoutMs)).toEqual([1_000, 300]);
    expect(f.calls.map(({ surface }) => surface)).toEqual(["notice", "target"]);
    expect(f.targetClick).toHaveBeenCalledExactlyOnceWith({ timeout: 300 });
    expect(Date.now() - started).toBe(1_200);
  });

  it("재준비가 전체 deadline을 소모하면 대상 클릭을 새 예산으로 시작하지 않는다", async () => {
    const f = fakePage();
    const started = Date.now();
    const result = expect(clickStudioControlAfterReadiness(f.page, f.target, 600, pause))
      .rejects.toThrow("600ms 초과");
    await vi.runAllTimersAsync();
    await result;
    expect(f.targetClick).not.toHaveBeenCalled();
    expect(Date.now() - started).toBe(600);
  });

  it.each(["visibility", "close", "prepare", "target", "reset"] as const)("%s의 비 timeout 오류를 즉시 원형 전달한다", async (operation) => {
    const f = fakePage();
    const failure = new Error("브라우저 연결 종료 또는 selector 오류");
    const started = Date.now();
    if (operation === "visibility") f.isVisible.mockRejectedValue(failure);
    if (operation === "close") {
      f.visible.welcome = true;
      f.close.mockRejectedValue(failure);
    }
    if (operation === "target") f.targetClick.mockRejectedValue(failure);
    const result = operation === "reset"
      ? prepareStudioDrawingUi(f.page, async () => { throw failure; })
      : operation === "target" || operation === "prepare"
        ? clickStudioControlAfterReadiness(f.page, f.target, 60_000, operation === "prepare" ? async () => { throw failure; } : undefined)
        : waitForStudioDrawingReady(f.page);
    await expect(result).rejects.toBe(failure);
    expect(Date.now()).toBe(started);
  });
});


it("일반 조작은 접힌 시작 안내를 유지하고 픽셀 증거 요청만 정상 닫기로 제거한다", async () => {
  const f = fakePage();
  f.visible.welcome = true;
  f.welcomeState.collapsed = true;
  await expect(waitForStudioDrawingReady(f.page)).resolves.toEqual({ welcomeDismissed: false });
  expect(f.close).not.toHaveBeenCalled();
  const pending = waitForStudioDrawingReady(f.page, { dismissCollapsedWelcome: true });
  await expect(pending).resolves.toEqual({ welcomeDismissed: true });
  expect(f.calls.map(({ surface }) => surface)).toEqual(["welcome"]);
});
