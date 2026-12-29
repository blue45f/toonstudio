// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { defaultStudioAppSettings } from "../studio-app-settings";
import { subscribeStudioCommandSearchRequests } from "../studio-help-center-channel";
import type { StudioMainMenuGroup } from "../workspace/StudioMainMenu";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { createStudioWorkspaceDefaultState } from "../studio-workspaces";
import { StudioDrawingClarityProvider } from "./StudioDrawingClarity";
import { StudioDrawingClarityBar } from "./StudioDrawingClarityBar";
import { StudioDrawingClarityMenuPopover } from "./StudioDrawingClarityMenuPopover";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SEVEN = ["파일", "편집", "캔버스/레이어", "웹툰/식자", "3D/모션", "협업/AI", "보기/도움말"];

function sevenGroups(onSave = vi.fn()): StudioMainMenuGroup[] {
  return SEVEN.map((label, index) => ({
    id: ["file", "edit", "canvas-layer", "webtoon-lettering", "3d-motion", "collab-ai", "view-help"][index]!,
    label,
    items: index === 0
      ? [{ id: "save", label: "저장", onSelect: onSave }, { id: "export", label: "내보내기", onSelect: vi.fn() }]
      : [{ id: `item-${index}`, label: `${label} 첫 항목`, onSelect: vi.fn() }],
  }));
}

describe("간단히 행1 `메뉴` — 표준 7메뉴를 팝오버 하나로", () => {
  it("열면 같은 7메뉴가 세로로 서고, 위·아래로 제목을 옮기고 오른쪽으로 하위 메뉴를 연다", async () => {
    render(<StudioDrawingClarityMenuPopover groups={sevenGroups()} ariaLabel="표준 7대 메뉴" />);
    const trigger = screen.getByRole("button", { name: "메뉴" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.hasAttribute("title")).toBe(false);
    fireEvent.click(trigger);
    const menubar = screen.getByRole("menubar", { name: "표준 7대 메뉴" });
    const titles = within(menubar).getAllByRole("menuitem");
    expect(titles.map((title) => title.textContent)).toEqual(SEVEN);
    expect(titles.map(title => title.querySelector("image")?.dataset.iconArt)).toEqual([
      "studio", "make", "studio-assets", "bubble", "bg3d", "workspace-team", "fit",
    ]);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-controls")).toBe(menubar.parentElement?.id);
    await waitFor(() => expect(document.activeElement).toBe(titles[0]));
    fireEvent.keyDown(titles[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(titles[1]);
    fireEvent.keyDown(titles[1]!, { key: "ArrowUp" });
    fireEvent.keyDown(titles[0]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(titles[6]);
    fireEvent.keyDown(titles[6]!, { key: "Home" });
    expect(document.activeElement).toBe(titles[0]);
    // 오른쪽 방향키: 하위 메뉴를 열고 첫 항목에 초점(펼친 메뉴의 Enter·아래 방향키와 같은 열기).
    fireEvent.keyDown(titles[0]!, { key: "ArrowRight" });
    const submenu = await screen.findByRole("menu");
    await waitFor(() => expect(submenu.contains(document.activeElement)).toBe(true));
    expect(titles[0]?.getAttribute("aria-expanded")).toBe("true");
    // Esc 한 번: 하위 메뉴만 닫고 그 제목으로. 두 번: `메뉴`를 닫고 `메뉴` 단추로.
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(titles[0]);
    fireEvent.keyDown(titles[0]!, { key: "Escape" });
    expect(screen.queryByRole("menubar")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("하위 메뉴 항목을 누르면 명령을 한 번 부르고 `메뉴`도 닫는다(하위 메뉴 누름이 바깥 누름으로 새지 않는다)", async () => {
    const onSave = vi.fn();
    render(<StudioDrawingClarityMenuPopover groups={sevenGroups(onSave)} ariaLabel="표준 7대 메뉴" />);
    const trigger = screen.getByRole("button", { name: "메뉴" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "파일" }));
    const save = await screen.findByRole("menuitem", { name: /저장/ });
    fireEvent.pointerDown(save);
    expect(screen.getByRole("menubar")).toBeTruthy();
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menubar")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("바깥을 누르면 닫힌다", () => {
    render(<><button type="button">바깥</button><StudioDrawingClarityMenuPopover groups={sevenGroups()} ariaLabel="표준 7대 메뉴" /></>);
    fireEvent.click(screen.getByRole("button", { name: "메뉴" }));
    expect(screen.getByRole("menubar")).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("button", { name: "바깥" }));
    expect(screen.queryByRole("menubar")).toBeNull();
  });
});

function claritySession(overrides: Partial<Record<string, unknown>> = {}) {
  const state = createStudioWorkspaceDefaultState(null);
  return {
    currentWorkspaceOwnerScope: "guest",
    isMobile: false,
    mobileImmersive: false,
    canvasOnlyMode: false,
    workspaceState: state,
    workMode: "all",
    uiDensityMode: "simple",
    appSettings: defaultStudioAppSettings(),
    location: { pathname: "/studio/canvas", search: "", hash: "", state: null, key: "b2d" },
    studioDrawingClarityBaseline: { ownerScope: "guest", source: "default" as const, state },
    title: "첫 원고",
    activePageIndex: 0,
    studioMenubarActivePageLabel: "1페이지",
    studioMainMenuGroups: [
      { id: "file", label: "파일", items: [{ id: "save", label: "저장", onSelect: vi.fn() }] },
      { id: "view", label: "보기", items: [{ id: "canvas-only", commandId: "window.canvas-only", label: "캔버스만", onSelect: vi.fn() }] },
    ],
    saveSyncStore: createStudioSaveSyncSignalStore(),
    saving: false,
    exportMenuOpen: false,
    collaborationDocumentLocked: false,
    sharedDocument: null,
    collaborationLockMessage: () => "편집 잠김",
    canUndo: false,
    canRedo: false,
    studioMenubarContentHandlers: { handleSave: vi.fn().mockResolvedValue(undefined), handleUndo: vi.fn(), handleRedo: vi.fn() },
    studioMobileEditingDockHandlers: { openInspectorRoute: vi.fn() },
    setMobileSheet: vi.fn(),
    setMenu: vi.fn(),
    setExportMenuOpen: vi.fn(),
    setTeamPanelOpen: vi.fn(),
    setCanvasOnlyMode: vi.fn(),
    ...overrides,
  } as unknown as StudioCuttoonEditorViewSession;
}

function renderBar(session: StudioCuttoonEditorViewSession) {
  return render(<StudioDrawingClarityProvider session={session}><StudioDrawingClarityBar session={session} /></StudioDrawingClarityProvider>);
}

describe("간단히 행1 — 메뉴·찾기·캔버스만 보기", () => {
  it("간단히는 `메뉴` 하나, 전체는 지금처럼 7메뉴를 펼친다", () => {
    const view = renderBar(claritySession());
    const header = document.querySelector<HTMLElement>('[data-studio-drawing-clarity-header="true"]')!;
    // 간단히의 `메뉴`는 모든 폭에서 보이는 입구다.
    expect(within(header).getByRole("button", { name: "메뉴" }).hasAttribute("data-studio-menu-narrow-only")).toBe(false);
    expect(within(header).queryByRole("navigation", { name: "표준 7대 메뉴" })).toBeNull();
    view.unmount();
    renderBar(claritySession({ uiDensityMode: "full" }));
    const full = document.querySelector<HTMLElement>('[data-studio-drawing-clarity-header="true"]')!;
    expect(within(full).getByRole("navigation", { name: "표준 7대 메뉴" })).toBeTruthy();
    // 전체의 `메뉴`는 펼친 7메뉴가 CSS로 숨는 1180px 아래에서만 드러나는 입구다.
    expect(within(full).getByRole("button", { name: "메뉴" }).getAttribute("data-studio-menu-narrow-only")).toBe("true");
  });

  it.each([["MacIntel", "⌘K"], ["Win32", "Ctrl+K"]])("간단히의 찾기는 ⋯ 서랍 맨 위 줄에서 %s 단축키를 보이고 대기 검색 호스트를 연다", (platform, shortcut) => {
    vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
    const requests: unknown[] = [];
    const stop = subscribeStudioCommandSearchRequests((request) => { requests.push(request); });
    try {
      const session = claritySession();
      renderBar(session);
      const header = document.querySelector<HTMLElement>('[data-studio-drawing-clarity-header="true"]')!;
      // 첫 화면에는 찾기 칸이 없다. ⋯ 단추가 서랍을 연다.
      expect(header.querySelector("[data-studio-clarity-omnibox]")).toBeNull();
      const menu = within(header).getByRole("button", { name: "메뉴" });
      expect(menu.getAttribute("data-studio-menu-drawer")).toBe("true");
      fireEvent.click(menu);
      const labels = screen.getByRole("switch", { name: "도구 이름표" });
      const before = labels.getAttribute("aria-checked");
      fireEvent.click(labels);
      expect(labels.getAttribute("aria-checked")).not.toBe(before);
      fireEvent.click(labels);
      expect(labels.getAttribute("aria-checked")).toBe(before);
      const find = screen.getByRole("button", { name: `도구나 기능 찾기 ${shortcut}` });
      expect(find.textContent).toContain("찾기");
      expect(find.hasAttribute("title")).toBe(false);
      expect(find.getAttribute("data-tooltip-shortcut")).toBe(`${shortcut} · F1`);
      fireEvent.click(find);
      expect(requests).toEqual([{ scope: "all" }]);
      expect(menu.getAttribute("aria-expanded")).toBe("false");
      expect(session.studioMobileEditingDockHandlers.openInspectorRoute).not.toHaveBeenCalled();
      expect(screen.queryByText("검색을 여는 중")).toBeNull();
    } finally {
      stop();
    }
  });

  it("첫 화면 단추는 title 없이 이름과 단축키만 풍선에 쓰고, `함께`는 ⋯ 서랍에서 숫자 없이 연다", () => {
    renderBar(claritySession());
    const header = document.querySelector<HTMLElement>('[data-studio-drawing-clarity-header="true"]')!;
    for (const name of [/^레이어$/, /^내보내기$/, /^메뉴$/]) {
      const button = within(header).getByRole("button", { name });
      expect(button.hasAttribute("title"), String(name)).toBe(false);
      expect(button.getAttribute("data-tooltip"), String(name)).toBeTruthy();
      expect(button.hasAttribute("data-tooltip-description"), String(name)).toBe(false);
    }
    // 찾기·함께·전문 도구 단추는 첫 화면에 없다.
    expect(within(header).queryByRole("button", { name: /^함께/ })).toBeNull();
    expect(header.querySelector("[data-studio-pro-disclosure-toggle]")).toBeNull();
    fireEvent.click(within(header).getByRole("button", { name: "메뉴" }));
    const row = screen.getByRole("group", { name: "자주 쓰는 작업" });
    expect(within(row).getAllByRole("button").map((button) => button.getAttribute("data-studio-menu-quick"))).toEqual(["search", "share", "all-tools", "pro"]);
    const share = within(row).getByRole("button", { name: "함께 · 공유·초대" });
    expect(share.getAttribute("data-studio-peer-count")).toBe("0");
  });

  it("` 키는 글자 칸 밖 어디서든 `캔버스만 보기`를 켜고, 입력 중에는 글자로 남긴다", async () => {
    const session = claritySession();
    renderBar(session);
    const canvasOnly = session.studioMainMenuGroups[1]!.items[0]!.onSelect as ReturnType<typeof vi.fn>;
    const input = document.createElement("input");
    document.body.append(input);
    fireEvent.keyDown(input, { key: "`", code: "Backquote" });
    expect(canvasOnly).not.toHaveBeenCalled();
    input.remove();
    const viewport = document.createElement("div");
    viewport.setAttribute("data-studio-canvas-viewport", "");
    viewport.tabIndex = 0;
    document.body.append(viewport);
    // 캔버스에 초점이 있으면 페이지 단축키가 받는다(두 번 켜지 않는다).
    fireEvent.keyDown(viewport, { key: "`", code: "Backquote" });
    expect(canvasOnly).not.toHaveBeenCalled();
    await act(async () => { fireEvent.keyDown(document.body, { key: "`", code: "Backquote" }); });
    expect(canvasOnly).toHaveBeenCalledOnce();
    // 켠 뒤에는 캔버스로 초점을 옮겨 같은 키·Esc로 페이지 단축키가 끌 수 있게 한다.
    await waitFor(() => expect(document.activeElement).toBe(viewport));
    viewport.remove();
  });

  it("전체 모드에서도 단계·미리보기 중복 UI를 제거해 행1을 단일 정본으로 유지한다", async () => {
    renderBar(claritySession({ uiDensityMode: "full" }));
    const header = document.querySelector<HTMLElement>('[data-studio-drawing-clarity-header="true"]')!;
    expect(header.querySelector(".studio-drawing-workflow-switcher")).toBeTruthy();
    expect(header.querySelector('[data-studio-clarity-preview-btn="true"]')).toBeTruthy();
    await waitFor(() => {
      expect(document.querySelector('[data-studio-quick-ergonomics="true"]')).toBeTruthy();
    }, { timeout: 5000 });
    expect(document.querySelector(".studio-drawing-stage-pills")).toBeNull();
    expect(document.querySelector('[data-studio-preview-hub-toggle="true"]')).toBeNull();
  });
});
