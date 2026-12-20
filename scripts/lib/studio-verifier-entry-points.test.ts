// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { openStudioMainMenu, runStudioClarityDrawerQuickAction } from "./studio-shell-interactions";
import {
  openStudioMobileDrawSettings,
  openStudioMobileMoreQuickRow,
  openStudioProjectCenter,
  studioDocumentHistoryButtons,
  studioPinnedToolButton,
  toggleStudioMobileImmersive,
} from "./studio-verifier-entry-points";

import type { Locator, Page } from "playwright";

vi.mock("./studio-shell-interactions", async (original) => ({
  ...await original<typeof import("./studio-shell-interactions")>(),
  openStudioMainMenu: vi.fn(),
  showStudioProjectWindowTools: vi.fn(),
}));

/** 실제 portal 위치와 accessible name을 사용하는 DOM fixture. 브라우저/제품 상태 주입은 없다. */
function fixture(html: string) {
  document.body.innerHTML = html;
  const events: string[] = [];
  const visible = (node: HTMLElement) => !node.closest("[hidden]");
  const locate = (read: () => HTMLElement[]): Locator => {
    const one = () => {
      const nodes = read();
      if (nodes.length !== 1) throw new Error(`조작할 컨트롤이 ${nodes.length}개입니다`);
      return nodes[0]!;
    };
    const query = (roots: HTMLElement[], selector: string) => {
      if (selector.startsWith("xpath=")) {
        return roots.flatMap(root => {
          const result = document.evaluate(selector.slice(6), root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
          return Array.from({ length: result.snapshotLength }, (_, index) => result.snapshotItem(index))
            .filter((node): node is HTMLElement => node instanceof HTMLElement);
        });
      }
      const nodes = roots.flatMap(root => [...root.querySelectorAll<HTMLElement>(selector.replaceAll(":visible", ""))]);
      return selector.includes(":visible") ? nodes.filter(visible) : nodes;
    };
    const role = (roots: HTMLElement[], value: string, options: { name?: string | RegExp; exact?: boolean } = {}) => {
      const tag = value === "button" ? "button" : value === "searchbox" ? 'input[type="search"]' : value === "slider" ? 'input[type="range"]' : `[role="${value}"]`;
      return query(roots, tag).filter(node => {
        const name = node.getAttribute("aria-label") ?? node.textContent?.trim() ?? "";
        return !options.name || (typeof options.name === "string"
          ? options.exact ? name === options.name : name.includes(options.name)
          : options.name.test(name));
      });
    };
    const self = {
      locator: (selector: string) => locate(() => selector === ".." ? [...new Set(read().map(node => node.parentElement!))] : query(read(), selector)),
      getByRole: (value: string, options?: { name?: string | RegExp; exact?: boolean }) => locate(() => role(read(), value, options)),
      filter: ({ visible: expected }: { visible: boolean }) => locate(() => read().filter(node => visible(node) === expected)),
      or: (other: Locator) => locate(() => [...new Set([...read(), ...(other as unknown as { nodes: () => HTMLElement[] }).nodes()])]),
      and: (other: Locator) => locate(() => read().filter(node => (other as unknown as { nodes: () => HTMLElement[] }).nodes().includes(node))),
      first: () => locate(() => read().slice(0, 1)),
      nth: (index: number) => locate(() => read().slice(index, index + 1)),
      count: async () => read().length,
      isVisible: async () => read().some(visible),
      isEnabled: async () => !(one() as HTMLButtonElement).disabled,
      getAttribute: async (name: string) => one().getAttribute(name),
      click: async (options?: { force?: boolean }) => {
        expect(options?.force).not.toBe(true);
        const node = one();
        if (!visible(node) || (node as HTMLButtonElement).disabled) throw new Error("사용자가 누를 수 없는 컨트롤입니다");
        events.push(node.id || node.textContent || "click"); node.click();
      },
      fill: async (value: string) => { (one() as HTMLInputElement).value = value; events.push(`search:${value}`); },
      waitFor: async ({ state = "visible" }: { state?: string } = {}) => {
        const present = read().some(visible);
        if ((state === "hidden" || state === "detached") ? present : !present) throw new Error(`요청한 ${state} 컨트롤이 없습니다`);
      },
      page: () => page,
      nodes: read,
    };
    return self as unknown as Locator;
  };
  const root = locate(() => [document.body]);
  const page = {
    locator: (selector: string) => root.locator(selector),
    getByRole: (role: Parameters<Locator["getByRole"]>[0], options: { name?: string | RegExp; exact?: boolean }) => root.getByRole(role, options),
    evaluate: async () => ({ toolId: "fixture", states: [] }),
  } as unknown as Page;
  return { page, events };
}

afterEach(() => { vi.clearAllMocks(); document.body.replaceChildren(); });

describe("이동한 실제 Studio 진입점의 회귀", () => {
  it("예전 rail 밖으로 portal된 유일한 도구를 찾고 숨겨진 복사본은 누르지 않는다", async () => {
    const f = fixture('<nav data-studio-tool-rail="true" hidden><button data-studio-rail-tool-id="fill">옛 도구</button></nav><div role="toolbar"><button id="current" data-studio-rail-tool-id="fill" aria-pressed="false">채우기</button></div>');
    const target = await studioPinnedToolButton(f.page, "fill");
    expect(await target.getAttribute("id")).toBe("current");
    expect(f.events).toEqual([]);
  });

  it("현재 전체 도구 문으로 검색·고정하고 같은 ID의 portal 도구를 반환한다", async () => {
    const f = fixture('<button id="catalog-open" data-studio-rail-all-tools="true">전체 도구</button><section role="dialog" aria-label="전체 도구" hidden><input type="search" aria-label="전체 도구 검색"><div><span data-studio-tool-hint-target="true"><button data-studio-catalog-tool-id="liquify">왜곡</button></span><button id="pin" aria-pressed="false">고정</button></div><button id="catalog-close">전체 도구 닫기</button></section><div id="pinned"></div>');
    const catalog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    document.getElementById("catalog-open")!.onclick = () => { catalog.hidden = false; };
    document.getElementById("catalog-close")!.onclick = () => { catalog.hidden = true; };
    document.getElementById("pin")!.onclick = () => {
      document.getElementById("pin")!.setAttribute("aria-pressed", "true");
      document.getElementById("pinned")!.innerHTML = '<button id="live-liquify" data-studio-rail-tool-id="liquify" aria-pressed="false">왜곡</button>';
    };
    const target = await studioPinnedToolButton(f.page, "liquify");
    expect(await target.getAttribute("id")).toBe("live-liquify");
    expect(f.events).toEqual(["catalog-open", "search:liquify", "pin", "catalog-close"]);
    expect(catalog.hidden).toBe(true);
  });

  it.each(["search", "all-tools"] as const)("간단한 상단 메뉴의 %s를 숨은 더보기 없이 실제로 실행한다", async (action) => {
    const f = fixture(`<button hidden data-studio-clarity-more-trigger="true">이전 더보기</button>
      <button id="drawer" data-studio-clarity-menu-trigger="true" data-studio-menu-drawer="true" aria-expanded="false">메뉴</button>
      <div id="popup" data-studio-clarity-menu-popover="true" hidden><button id="command" data-studio-menu-quick="${action}">빠른 작업</button></div>`);
    const drawer = document.getElementById("drawer")!;
    const popup = document.getElementById("popup")!;
    drawer.onclick = () => { drawer.setAttribute("aria-expanded", "true"); popup.hidden = false; };
    const execute = vi.fn();
    document.getElementById("command")!.onclick = execute;
    expect(await runStudioClarityDrawerQuickAction(f.page, action)).toBe(true);
    expect(execute).toHaveBeenCalledOnce();
    expect(f.events).toEqual(["drawer", "command"]);
  });

  it("같은 도구의 두 visible 인스턴스를 임의로 선택하지 않는다", async () => {
    const f = fixture('<button data-studio-rail-tool-id="fill">첫째</button><button data-studio-rail-tool-id="fill">둘째</button>');
    await expect(studioPinnedToolButton(f.page, "fill")).rejects.toThrow(/하나|2개/u);
    expect(f.events).toEqual([]);
  });

  it("현재 파일 메뉴로 기존 프로젝트 portal을 열고 이미 열린 창은 재실행하지 않는다", async () => {
    const f = fixture('<div role="menu"><button id="project" role="menuitem" data-studio-menu-item-id="project">프로젝트 센터…</button></div><section data-studio-project-actions-menu="true" hidden><button data-studio-hybrid-dcc-open="true">Hybrid DCC</button></section>');
    const portal = document.querySelector<HTMLElement>('[data-studio-project-actions-menu="true"]')!;
    document.getElementById("project")!.onclick = () => { portal.hidden = false; };
    vi.mocked(openStudioMainMenu).mockResolvedValue(f.page.locator('[role="menu"]'));
    const first = await openStudioProjectCenter(f.page);
    expect(await first.isVisible()).toBe(true);
    await openStudioProjectCenter(f.page);
    expect(openStudioMainMenu).toHaveBeenCalledExactlyOnceWith(f.page, "file");
    expect(f.events).toEqual(["project"]);
  });

  it.each([
    ["실행취소", "되돌리기 · 실행취소"],
    ["다시실행", "다시 · 다시실행"],
  ] as const)("현재 문서 기록의 %s 이름을 찾으며 활성 상태를 위조하지 않는다", async (label, currentName) => {
    const f = fixture(`<div role="toolbar" aria-label="편집 기록"><button id="history" aria-label="${currentName}" disabled></button></div>`);
    const target = await studioDocumentHistoryButtons(f.page, label);
    expect(await target.count()).toBe(1);
    expect(await target.isEnabled()).toBe(false);
    document.getElementById("history")!.removeAttribute("disabled");
    expect(await target.isEnabled()).toBe(true);
  });

  it("기존 문서 기록 이름도 유지한다", async () => {
    const f = fixture('<button aria-label="실행취소" id="legacy"></button>');
    const target = await studioDocumentHistoryButtons(f.page, "실행취소");
    expect(await target.getAttribute("id")).toBe("legacy");
  });

  it.each([false, true])("펜의 기존 선택 상태(%s)를 따라 재클릭해 같은 모바일 설정 시트를 연다", async (active) => {
    const f = fixture(`<nav data-studio-mobile-editing-dock="true"><button id="pen" data-studio-primary-action="draw" aria-pressed="${active}" aria-expanded="false">펜</button></nav><section id="studio-mobile-draw-settings" hidden><input type="range" aria-label="브러시 굵기 슬라이더"></section>`);
    const pen = document.getElementById("pen")!;
    const sheet = document.getElementById("studio-mobile-draw-settings")!;
    pen.onclick = () => {
      if (pen.getAttribute("aria-pressed") !== "true") pen.setAttribute("aria-pressed", "true");
      else { pen.setAttribute("aria-expanded", "true"); sheet.hidden = false; }
    };
    const target = await openStudioMobileDrawSettings(f.page);
    expect(await target.isVisible()).toBe(true);
    expect(f.events).toEqual(active ? ["pen"] : ["pen", "pen"]);
    await openStudioMobileDrawSettings(f.page);
    expect(f.events).toHaveLength(active ? 1 : 2);
  });

  const MORE_SHEET = '<nav data-studio-mobile-editing-dock="true"><details><summary id="more" data-studio-clarity-more-trigger="true" aria-expanded="false">더보기</summary></details></nav>'
    + '<dialog id="sheet" hidden><div role="group" data-studio-more-quick-row="true"><button id="app-mode" data-studio-mobile-app-mode="true" aria-pressed="false">전체 화면</button></div></dialog>';
  function moreSheet(onAppMode: () => void = () => {}) {
    const f = fixture('<main data-studio-editor="true" data-studio-mobile-immersive="false">' + MORE_SHEET + '</main>');
    const more = document.getElementById("more")!, sheet = document.getElementById("sheet")!;
    more.onclick = () => { more.setAttribute("aria-expanded", "true"); sheet.hidden = false; };
    document.getElementById("app-mode")!.onclick = () => { sheet.hidden = true; more.setAttribute("aria-expanded", "false"); onAppMode(); };
    return f;
  }

  it("폰 더보기를 실제 단추로 열고 이미 열린 시트는 다시 누르지 않는다", async () => {
    const f = moreSheet();
    expect(await (await openStudioMobileMoreQuickRow(f.page)).isVisible()).toBe(true);
    await openStudioMobileMoreQuickRow(f.page);
    expect(f.events).toEqual(["more"]);
  });

  it("독이 없는 큰 화면에서는 숨은 더보기를 누르지 않고 실패한다", async () => {
    const f = fixture('<details hidden><summary data-studio-clarity-more-trigger="true">더보기</summary></details><div data-studio-more-quick-row="true" hidden></div>');
    await expect(openStudioMobileMoreQuickRow(f.page)).rejects.toThrow();
    expect(f.events).toEqual([]);
  });

  it("더보기를 눌러도 맨 위 줄이 계속 숨겨져 있으면 성공으로 처리하지 않는다", async () => {
    const f = fixture(MORE_SHEET);
    await expect(openStudioMobileMoreQuickRow(f.page)).rejects.toThrow();
    expect(f.events).toEqual(["more"]);
  });

  it("전체 화면 전환은 더보기 맨 위 줄의 실제 단추를 누르고 원고 표식이 바뀐 것까지 확인한다", async () => {
    const f = moreSheet(() => document.querySelector("main")!.setAttribute("data-studio-mobile-immersive", "true"));
    await expect(toggleStudioMobileImmersive(f.page)).resolves.toBe(true);
    expect(f.events).toEqual(["more", "app-mode"]);
  });

  it("전체 화면 단추가 원고 상태를 바꾸지 않으면 실패한다", async () => {
    const f = moreSheet();
    await expect(toggleStudioMobileImmersive(f.page)).rejects.toThrow("몰입 상태가 바뀌지 않았습니다");
  });

  it("폰 독의 늘 보이는 되돌리기·다시를 문서 기록 명령으로 찾는다", async () => {
    const f = fixture('<nav data-studio-mobile-editing-dock="true"><button id="undo" data-studio-primary-action="undo" aria-label="되돌리기">되돌리기</button><button id="redo" data-studio-primary-action="redo" aria-label="다시 하기">다시</button></nav>');
    expect(await (await studioDocumentHistoryButtons(f.page, "실행취소")).getAttribute("id")).toBe("undo");
    expect(await (await studioDocumentHistoryButtons(f.page, "다시실행")).getAttribute("id")).toBe("redo");
  });
});
