import { describe, expect, it, vi } from "vitest";

import { closeStudioInAppRouteModal, isStudioInAppEditorRoute, STUDIO_INAPP_EDITOR_CANVAS_READY, STUDIO_INAPP_EDITOR_TOOLS_READY, verifyStudioInAppEditorReturn } from "./studio-inapp-route-modal";

import type { Page } from "playwright";

function fixture(options: { count?: number; remainsOpen?: boolean; absent?: boolean; brushes?: boolean; wrongSurface?: boolean } = {}) {
  let visible = !options.absent;
  const actions: string[] = [];
  const close = {
    filter: () => close,
    count: async () => 1,
    waitFor: async () => { if (!visible) throw new Error("닫기 버튼 없음"); },
    click: vi.fn(async () => { actions.push("close"); if (!options.remainsOpen) visible = false; }),
  };
  const dialog = {
    filter: () => dialog,
    count: async () => options.count ?? 1,
    getAttribute: async (attribute: string) => attribute === "aria-modal" && !options.brushes ? "true"
      : attribute === "data-studio-brush-library" && options.brushes && !options.wrongSurface ? "true" : null,
    waitFor: async ({ state }: { state: string }) => {
      actions.push(state);
      if ((state === "visible") !== visible) throw new Error(`대화상자가 ${state} 상태가 아님`);
    },
    getByRole: (role: string, query: unknown) => {
      expect([role, query]).toEqual(["button", { name: options.brushes ? "브러시 전체 라이브러리 닫기" : "닫기", exact: true }]);
      return close;
    },
  };
  const getByRole = vi.fn((role: string, query: unknown) => {
    expect([role, query]).toEqual(["dialog", { name: options.brushes ? "브러시 전체 라이브러리" : "스토리보드 컨트롤 룸", exact: true }]);
    return dialog;
  });
  return { page: { getByRole } as unknown as Page, actions, close, getByRole };
}

describe("인앱 만화 모달의 정상 닫기와 편집기 복귀 준비", () => {
  it("감사한 대화상자의 닫기를 한 번 누르고 사라진 결과까지 확인한다", async () => {
    const f = fixture();
    expect(await closeStudioInAppRouteModal(f.page, "comic")).toBe("스토리보드 컨트롤 룸");
    expect(f.actions).toEqual(["visible", "close", "hidden"]);
    expect(f.close.click).toHaveBeenCalledTimes(1);
  });
  it("브러시 라우트가 연 모바일 카탈로그의 실제 닫기와 사라짐을 검증한다", async () => {
    const f = fixture({ brushes: true });
    expect(await closeStudioInAppRouteModal(f.page, "brushes")).toBe("브러시 전체 라이브러리");
    expect(f.actions).toEqual(["visible", "close", "hidden"]);
    expect(f.close.click).toHaveBeenCalledTimes(1);
  });
  it.each([{ absent: true }, { count: 2 }, { remainsOpen: true }, { wrongSurface: true }])(
    "브러시 %j 상태는 조용히 닫거나 성공 처리하지 않는다", async options => {
      const f = fixture({ ...options, brushes: true });
      await expect(closeStudioInAppRouteModal(f.page, "brushes", 100)).rejects.toThrow();
    },
  );
  it("다른 라우트의 예상하지 않은 대화상자는 자동으로 닫지 않는다", async () => {
    const f = fixture();
    expect(await closeStudioInAppRouteModal(f.page, "editor")).toBeNull();
    expect(f.getByRole).not.toHaveBeenCalled();
  });
  it.each([{ absent: true }, { count: 2 }, { remainsOpen: true }])(
    "%j 상태는 복귀 검증을 건너뛰거나 성공으로 표시하지 않는다", async (options) => {
      const f = fixture(options);
      await expect(closeStudioInAppRouteModal(f.page, "comic", 100)).rejects.toThrow();
    },
  );
});

function editorFixture(options: { focus?: boolean; showAllCount?: number; transitionFails?: boolean; returnCount?: number; wrongDestination?: boolean } = {}) {
  let focus = options.focus ?? true;
  let pathname = "/studio/canvas";
  const actions: string[] = [];
  const returnControl = {
    filter: () => returnControl,
    count: async () => focus ? 0 : options.returnCount ?? 1,
    waitFor: async () => { if (focus || options.returnCount === 0) throw new Error("복귀 단추 없음"); },
    click: async () => { actions.push("return"); pathname = options.wrongDestination ? "/help" : "/studio"; },
  };
  const page = {
    locator(selector: string) {
      if (selector === 'html[data-studio-canvas-focus-mode="focus"]') return { count: async () => Number(focus) };
      if (selector === 'html[data-studio-canvas-focus-mode="full-tools"]') return {
        waitFor: async () => { if (focus) throw new Error("전체 도구 전환 실패"); actions.push("full-tools"); },
      };
      if (selector === '[data-studio-canvas-focus-bar="true"] [data-studio-canvas-focus-toggle="show-all-tools"]:visible') return {
        count: async () => options.showAllCount ?? 1,
        waitFor: async () => { if (options.showAllCount === 0) throw new Error("모든 도구 보기 없음"); },
        click: async () => { actions.push("show-all"); if (!options.transitionFails) focus = false; },
      };
      if (selector === '[data-studio-editor-return]') return returnControl;
      throw new Error(`Unexpected selector: ${selector}`);
    },
    waitForURL: async (check: (url: URL) => boolean) => {
      if (!check(new URL(`http://localhost${pathname}`))) throw new Error("잘못된 복귀 주소");
      actions.push("destination");
    },
    url: () => `http://localhost${pathname}`,
  };
  return { page: page as unknown as Page, actions, audit: async () => { actions.push("audit"); } };
}

describe("인앱 편집기 실제 조작 경로 보존", () => {
  it("네 편집기 주소 모두 원고 캔버스와 정본 도구 준비, 실제 복귀를 요구한다", () => {
    expect(["editor", "comic", "animation", "brushes"].every(isStudioInAppEditorRoute)).toBe(true);
    expect(["home", "projects", "invalid", "companion-workspace"].some(isStudioInAppEditorRoute)).toBe(false);
    expect(STUDIO_INAPP_EDITOR_CANVAS_READY).toContain('[data-studio-canvas-viewport="true"]');
    expect(STUDIO_INAPP_EDITOR_TOOLS_READY).toContain('[data-studio-focus-action="pen"]:visible');
    expect(STUDIO_INAPP_EDITOR_TOOLS_READY).toContain('[data-studio-mobile-primary-actions="true"]:visible');
  });
  it("집중 캔버스에서 실제 도구를 연 뒤 확장 상태를 감사하고 유일한 복귀 단추로 /studio에 도착한다", async () => {
    const f = editorFixture();
    expect(await verifyStudioInAppEditorReturn(f.page, f.audit)).toEqual({ expandedFocusCanvas: true, returnDestination: "/studio" });
    expect(f.actions).toEqual(["show-all", "full-tools", "audit", "return", "destination"]);
  });
  it("이미 전체 도구인 편집기는 전환 없이 실제 복귀를 검증한다", async () => {
    const f = editorFixture({ focus: false });
    expect(await verifyStudioInAppEditorReturn(f.page, f.audit)).toEqual({ expandedFocusCanvas: false, returnDestination: "/studio" });
    expect(f.actions).toEqual(["audit", "return", "destination"]);
  });
  it.each([{ showAllCount: 0 }, { showAllCount: 2 }, { transitionFails: true }, { returnCount: 0 }, { returnCount: 2 }, { wrongDestination: true }])(
    "%j 실패는 출구가 있다고 간주하지 않는다", async options => {
      const f = editorFixture(options);
      await expect(verifyStudioInAppEditorReturn(f.page, f.audit, 100)).rejects.toThrow();
    },
  );
});
