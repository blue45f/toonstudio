// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_EDITOR_ENTRY_MODALITY_KEY,
  STUDIO_EDITOR_OPENING_COVER_GIVE_UP_MS,
  STUDIO_EDITOR_OPENING_COVER_LIFT_MS,
  STUDIO_EDITOR_OPENING_SLOW_NOTICE_MS,
  readStudioEditorEntryWasKeyboard,
  readStudioEditorOpeningState,
} from "./studio-editor-opening-state";
import { StudioEditorOpeningCover } from "./StudioEditorOpeningCover";

function stubMedia({ phone = false, reduced = false }: { phone?: boolean; reduced?: boolean }) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? reduced : query.includes("max-width: 767px") ? phone : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

/** 최종 편집기 크롬을 흉내 낸다(편집기 코드는 쓰지 않는다). */
function mountEditor({ dock = false, clarity = true }: { dock?: boolean; clarity?: boolean } = {}) {
  const shell = document.createElement("div");
  shell.id = "studio-app-shell";
  shell.setAttribute("data-studio-editor", "true");
  if (clarity) shell.setAttribute("data-studio-drawing-clarity", "true");
  shell.innerHTML = '<header class="studio-drawing-clarity-header"></header><div class="studio-drawing-clarity-context-row"><div data-studio-instrument-pod="view"></div></div><div data-studio-canvas-viewport><canvas></canvas></div>';
  document.body.append(shell);
  if (dock) addDock();
  return shell;
}
function addDock() {
  const dock = document.createElement("div");
  dock.setAttribute("data-studio-mobile-editing-dock", "true");
  document.body.append(dock);
}

const cover = () => document.querySelector<HTMLElement>("[data-studio-editor-opening-cover]");
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  sessionStorage.clear();
  stubMedia({});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("편집기를 여는 동안의 덮개", () => {
  it("최종 크롬 자리의 뼈대와 한 줄 안내만 그리고, 조작처럼 보이는 요소는 없다", () => {
    render(<StudioEditorOpeningCover />);
    const node = cover();
    expect(node?.getAttribute("data-studio-editor-opening-cover")).toBe("cover");
    expect(node?.getAttribute("data-route-pending")).toBe("studio-opening");
    expect(screen.getByRole("status").textContent).toBe("원고를 여는 중");
    expect(node?.querySelector("[data-studio-editor-opening-paper]")?.getAttribute("aria-hidden")).toBe("true");
    expect(node?.querySelectorAll("button, a, input, select, textarea, [role=button], [tabindex]")).toHaveLength(0);
    // 데스크톱·태블릿: 머리 두 줄(44+44) + 왼쪽 레일(48px) 자리.
    expect(node?.querySelectorAll(".h-11.border-b")).toHaveLength(2);
    expect(node?.querySelector(".top-\\[88px\\].w-12")).not.toBeNull();
    expect(node?.querySelector("[data-studio-editor-opening-dock]")).toBeNull();
  });

  it("캔버스와 머리줄이 붙으면 200ms 동안 걷은 뒤 사라진다", () => {
    render(<StudioEditorOpeningCover />);
    tick(240);
    expect(cover()?.getAttribute("data-studio-editor-opening-cover")).toBe("cover");
    mountEditor();
    tick(160);
    const lifting = cover();
    expect(lifting?.getAttribute("data-studio-editor-opening-cover")).toBe("lift");
    expect(lifting?.getAttribute("data-route-pending")).toBe("studio-opening");
    expect(lifting?.querySelector('[role="status"]')).toBeNull();
    expect(lifting?.textContent).toBe("");
    expect(lifting?.style.opacity).toBe("0");
    expect(lifting?.style.pointerEvents).toBe("none");
    expect(lifting?.style.transition).toBe(`opacity ${STUDIO_EDITOR_OPENING_COVER_LIFT_MS}ms cubic-bezier(0.23, 1, 0.32, 1)`);
    tick(STUDIO_EDITOR_OPENING_COVER_LIFT_MS);
    expect(cover()).toBeNull();
  });

  it.each([
    ["움직임 줄이기", () => stubMedia({ reduced: true })],
    ["키보드 진입", () => sessionStorage.setItem(STUDIO_EDITOR_ENTRY_MODALITY_KEY, "keyboard")],
  ])("%s이면 움직임 없이 바로 걷는다", (_name, arrange) => {
    arrange();
    render(<StudioEditorOpeningCover />);
    mountEditor();
    tick(160);
    expect(cover()).toBeNull();
  });

  it("폰은 독이 붙을 때까지 덮고, 독 자리에 비활성 뼈대를 같은 프레임으로 그린다", () => {
    stubMedia({ phone: true });
    render(<StudioEditorOpeningCover />);
    const node = cover();
    expect(node?.querySelectorAll(".h-11.border-b")).toHaveLength(1);
    expect(node?.querySelector("[data-studio-editor-opening-dock]")?.className).toContain("h-14");
    mountEditor();
    tick(600);
    expect(cover()?.getAttribute("data-studio-editor-opening-cover")).toBe("cover");
    addDock();
    tick(160);
    expect(cover()?.getAttribute("data-studio-editor-opening-cover")).toBe("lift");
    tick(STUDIO_EDITOR_OPENING_COVER_LIFT_MS);
    expect(cover()).toBeNull();
    expect(document.querySelector("[data-studio-editor-opening-dock]")).toBeNull();
  });

  it("한계 시간이 지나면 덮개를 걷되 독이 아직 없으면 독 자리 뼈대만 남겼다가 독이 붙으면 지운다", () => {
    stubMedia({ phone: true });
    render(<StudioEditorOpeningCover />);
    mountEditor();
    tick(STUDIO_EDITOR_OPENING_COVER_GIVE_UP_MS + 400); // 한계는 편집기가 붙은 첫 확인(120ms)부터 잰다
    tick(STUDIO_EDITOR_OPENING_COVER_LIFT_MS);
    expect(cover()).toBeNull();
    const dockSkeleton = document.querySelector("[data-studio-editor-opening-dock]");
    expect(dockSkeleton?.getAttribute("aria-hidden")).toBe("true");
    expect(dockSkeleton?.className).toContain("pointer-events-none");
    addDock();
    tick(160);
    expect(document.querySelector("[data-studio-editor-opening-dock]")).toBeNull();
  });

  it("편집기 코드를 아직 받는 중이면 한계 시간이 지나도 걷지 않는다(임시 크롬을 드러내지 않는다)", () => {
    render(<MemoryRouter><StudioEditorOpeningCover /></MemoryRouter>);
    tick(STUDIO_EDITOR_OPENING_COVER_GIVE_UP_MS * 2);
    expect(cover()?.getAttribute("data-studio-editor-opening-cover")).toBe("cover");
  });
  it("편집기 코드가 늦으면 임시 조작은 가린 채 프로젝트로 돌아갈 수 있다", () => {
    render(<MemoryRouter><StudioEditorOpeningCover projectOverviewHref="/studio/p/project/overview" /></MemoryRouter>);
    tick(STUDIO_EDITOR_OPENING_SLOW_NOTICE_MS - 1);
    expect(screen.queryByRole("link")).toBeNull();
    tick(1);
    expect(cover()?.getAttribute("data-studio-editor-opening-cover")).toBe("cover");
    expect(screen.getByRole("status").textContent).toBe("원고를 여는 데 시간이 걸리고 있어요.");
    expect(screen.getByRole("link", { name: "프로젝트로 돌아가기" }).getAttribute("href")).toBe("/studio/p/project/overview");
    expect(cover()?.querySelector("[data-studio-editor-opening-paper]")).not.toBeNull();
    mountEditor();
    tick(160);
    expect(screen.queryByRole("link")).toBeNull();
    expect(cover()?.querySelector('[role="status"]')).toBeNull();
    tick(STUDIO_EDITOR_OPENING_COVER_LIFT_MS);
    expect(cover()).toBeNull();
  });
  it("편집기가 준비되면 열기 상태 DOM 조회를 중단한다", () => {
    const query = vi.spyOn(document, "querySelector");
    try {
      render(<StudioEditorOpeningCover />);
      mountEditor();
      tick(160 + STUDIO_EDITOR_OPENING_COVER_LIFT_MS);
      const reads = () => query.mock.calls.filter(([selector]) => selector === '#studio-app-shell[data-studio-editor="true"]').length;
      const openedReads = reads();
      expect(openedReads).toBeGreaterThan(0);
      tick(STUDIO_EDITOR_OPENING_SLOW_NOTICE_MS * 2);
      expect(reads()).toBe(openedReads);
    } finally {
      query.mockRestore();
    }
  });
  it("편집기가 오류를 알리면 기다리지 않고 걷는다", () => {
    render(<StudioEditorOpeningCover />);
    const shell = document.createElement("div");
    shell.id = "studio-app-shell";
    shell.setAttribute("data-studio-editor", "true");
    shell.innerHTML = '<p role="alert">원고를 열지 못했어요</p>';
    document.body.append(shell);
    tick(160);
    tick(STUDIO_EDITOR_OPENING_COVER_LIFT_MS);
    expect(cover()).toBeNull();
  });

  it("영어 화면에서는 안내도 영어다", async () => {
    const { useI18n } = await import("@/shared/lib/i18n-core");
    const previous = useI18n.getState().lang;
    act(() => { useI18n.getState().setLang("en"); });
    try {
      render(<StudioEditorOpeningCover />);
      expect(screen.getByRole("status").textContent).toBe("Opening your draft");
    } finally {
      act(() => { useI18n.getState().setLang(previous); });
    }
  });
});

describe("여는 상태 읽기", () => {
  it("데스크톱은 행2(배율 자리)가 채워질 때까지 기다린다", () => {
    const shell = mountEditor();
    shell.querySelector('[data-studio-instrument-pod="view"]')?.remove();
    expect(readStudioEditorOpeningState(document, false).ready).toBe(false);
    shell.querySelector(".studio-drawing-clarity-context-row")?.setAttribute("data-studio-context-row-quiet", "true");
    expect(readStudioEditorOpeningState(document, false).ready).toBe(true);
  });

  it("머리줄·행2가 아직 그리기 막대의 로딩 뼈대이면 최종 크롬으로 보지 않는다", () => {
    const shell = mountEditor();
    const header = shell.querySelector(".studio-drawing-clarity-header");
    header?.setAttribute("data-studio-menubar-loading", "true");
    expect(readStudioEditorOpeningState(document, false).ready).toBe(false);
    header?.removeAttribute("data-studio-menubar-loading");
    const skeletonRow = document.createElement("div");
    skeletonRow.setAttribute("data-studio-skeleton-row", "true");
    shell.querySelector(".studio-drawing-clarity-context-row")?.remove();
    shell.append(skeletonRow);
    expect(readStudioEditorOpeningState(document, false).ready).toBe(false);
    // 폰에는 행2가 없다(뼈대 행도 숨는다) — 머리줄만 본다.
    addDock();
    expect(readStudioEditorOpeningState(document, true).ready).toBe(true);
  });

  it("진입 방식은 한 번만 읽고 지운다", () => {
    sessionStorage.setItem(STUDIO_EDITOR_ENTRY_MODALITY_KEY, "keyboard");
    expect(readStudioEditorEntryWasKeyboard(sessionStorage)).toBe(true);
    expect(sessionStorage.getItem(STUDIO_EDITOR_ENTRY_MODALITY_KEY)).toBeNull();
    expect(readStudioEditorEntryWasKeyboard(sessionStorage)).toBe(false);
    expect(readStudioEditorEntryWasKeyboard(null)).toBe(false);
  });

  it("원고를 받거나 저장본을 확인하는 동안은 여는 중으로 보고, 복구 선택처럼 사용자가 할 일이 생기면 걷는다", () => {
    const shell = mountEditor();
    const viewport = shell.querySelector("[data-studio-canvas-viewport]");
    viewport?.setAttribute("data-studio-canvas-input-state", "recovering");
    expect(readStudioEditorOpeningState(document, false).ready).toBe(false);
    viewport?.setAttribute("data-studio-canvas-input-state", "loading");
    expect(readStudioEditorOpeningState(document, false).ready).toBe(false);
    viewport?.setAttribute("data-studio-canvas-input-state", "recovery-choice");
    expect(readStudioEditorOpeningState(document, false).ready).toBe(true);
    viewport?.setAttribute("data-studio-canvas-input-state", "ready");
    expect(readStudioEditorOpeningState(document, false).ready).toBe(true);
  });
  it("그리기 화면이 아니면(clarity 없음) 캔버스만으로 준비로 본다", () => {
    mountEditor({ clarity: false });
    expect(readStudioEditorOpeningState(document, true)).toEqual({ mounted: true, ready: true, dock: false });
  });
});
