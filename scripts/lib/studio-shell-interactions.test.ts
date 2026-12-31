// @vitest-environment jsdom
import { errors, type Locator, type Page } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openStudioLayerNavigator, openStudioMainMenu, runStudioClarityAction, waitForStudioCanvasMenu, waitForStudioShellHydration } from "./studio-shell-interactions";

function isDomControlVisible(element: HTMLElement): boolean {
  if (element.closest("[hidden]")) return false;
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.tagName === "DETAILS" && !ancestor.hasAttribute("open")
      && !ancestor.querySelector(":scope > summary")?.contains(element)) return false;
  }
  return true;
}

/** 브라우저 설치 없이 실제 DOM 범위·숨김·키 입력 계약을 검증하는 최소 Locator 어댑터다. */
function domLocator(resolve: () => HTMLElement[], timings: { operation: string; timeout: number }[]): Locator {
  const next = (read: () => HTMLElement[]) => domLocator(read, timings);
  const single = () => {
    const elements = resolve();
    if (elements.length !== 1) throw new Error(`조작 대상 ${elements.length}개`);
    return elements[0]!;
  };
  return {
    filter: ({ visible }: { visible: boolean }) => next(() => resolve().filter(
      (element) => isDomControlVisible(element) === visible)),
    locator: (selector: string) => next(() => resolve().flatMap(
      (element) => [...element.querySelectorAll<HTMLElement>(selector)])),
    first: () => next(() => resolve().slice(0, 1)),
    nth: (index: number) => next(() => resolve().slice(index, index + 1)),
    count: async () => resolve().length,
    isVisible: async () => resolve().some(isDomControlVisible),
    or: (other: Locator) => next(() => [
      ...new Set([...resolve(), ...(other as Locator & { readDomForTest(): HTMLElement[] }).readDomForTest()]),
    ]),
    readDomForTest: resolve,
    getByRole: (role: string, { name }: { name: RegExp }) => next(() => resolve().flatMap(element =>
      role === "button" ? [...element.querySelectorAll<HTMLButtonElement>("button")].filter(button => name.test(button.textContent ?? "")) : [],
    )),
    waitFor: async (options: { timeout?: number }) => {
      if (options.timeout !== undefined) timings.push({ operation: "wait", timeout: options.timeout });
      for (let i = 0; i < 20 && resolve().length === 0; i += 1) await new Promise((next) => setTimeout(next, 5));
      if (resolve().length === 0) throw new Error("표시할 대상이 없습니다");
    },
    getAttribute: async (name: string) => single().getAttribute(name),
    evaluateAll: async <T>(read: (elements: HTMLElement[]) => T) => read(resolve()),
    focus: async () => single().focus(),
    press: async (key: string) => single().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })),
    click: async (options?: { timeout?: number }) => {
      if (options?.timeout !== undefined) timings.push({ operation: "click", timeout: options.timeout });
      single().click();
    },
  } as unknown as Locator;
}

function fixture({ clarity = true, duplicate = false, collapsed = false }: { clarity?: boolean; duplicate?: boolean; collapsed?: boolean } = {}) {
  const buttons = (owner: string) => ["file", "filter", "layer", ...(duplicate && owner === "project" ? ["filter"] : [])]
    .map((id) => `<button data-studio-main-menu-trigger="${id}" data-owner="${owner}">${id}</button>`).join("");
  document.body.innerHTML = `
    <section data-studio-editor="true" data-studio-drawing-clarity="${clarity}">
      ${clarity ? `<nav data-studio-main-menu="true">${buttons("quick")}</nav>
        <summary data-studio-clarity-more-trigger="true">더보기</summary>
        <div data-studio-drawing-task-browser="true" hidden>
          ${collapsed ? '<details class="studio-drawing-all-tools"><summary>모든 원고 도구</summary>' : ""}
          <button data-drawing-task-category="workspace">화면과 도움말</button>
          ${collapsed ? "</details>" : ""}
          <button data-studio-clarity-action="windows" hidden>프로젝트·창 도구</button>
        </div>
        <section data-studio-drawing-project-tools="true" hidden>
          <nav data-studio-main-menu="true">${buttons("project")}</nav>
        </section>` : `<nav data-studio-main-menu="true">${buttons("standalone")}</nav>`}
    </section>
    <section data-studio-editor="true" hidden><nav data-studio-main-menu="true">${buttons("hidden")}</nav></section>`;
  const state = { selectedImage: true, escapes: 0, projectOpens: 0, selected: [] as string[] };
  const timings: { operation: string; timeout: number }[] = [];
  const project = document.querySelector<HTMLElement>('[data-studio-drawing-project-tools="true"]');
  const tasks = document.querySelector<HTMLElement>('[data-studio-drawing-task-browser="true"]');
  const windows = document.querySelector<HTMLElement>('[data-studio-clarity-action="windows"]');
  const more = document.querySelector<HTMLElement>('[data-studio-clarity-more-trigger="true"]');
  if (more && tasks && windows && project) {
    more.onclick = () => { tasks.hidden = false; };
    tasks.querySelector<HTMLElement>("[data-drawing-task-category]")!.onclick = () => { windows.hidden = false; };
    windows.onclick = () => { tasks.hidden = true; project.hidden = false; state.projectOpens += 1; };
  }
  document.querySelectorAll<HTMLElement>("[data-studio-main-menu-trigger]").forEach((trigger) => {
    trigger.onkeydown = (event) => {
      if (event.key !== "ArrowDown") return;
      const panel = document.createElement("section");
      panel.dataset.studioMainMenuPanel = "true";
      const owner = trigger.dataset.owner!;
      panel.innerHTML = `<div role="menu" data-owner="${owner}"><button role="menuitem">적용</button></div>`;
      panel.querySelector<HTMLElement>("button")!.onclick = () => {
        state.selected.push(owner);
        panel.remove();
        if (project) project.hidden = true;
      };
      document.body.append(panel);
    };
  });
  document.onkeydown = (event) => {
    if (event.key !== "Escape") return;
    state.escapes += 1;
    const panel = document.querySelector('[data-studio-main-menu-panel="true"]');
    if (panel) panel.remove();
    else state.selectedImage = false;
  };
  const page = {
    locator: (selector: string) => domLocator(() => {
      const elements = [...document.querySelectorAll<HTMLElement>(selector.replaceAll(":visible", ""))];
      return selector.includes(":visible") ? elements.filter(isDomControlVisible) : elements;
    }, timings),
    keyboard: { press: async (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })) },
  } as unknown as Page;
  return { page, state, timings };
}

function standardMenuFixture(mode: "compact" | "inline", duplicate = false) {
  const original = fixture({ clarity: false });
  const editor = document.querySelector<HTMLElement>('[data-studio-editor="true"]:not([hidden])');
  if (!editor) throw new Error("현재 편집기 fixture가 없습니다.");
  editor.dataset.studioDrawingClarity = "true";
  // StudioMainMenu presentation="quick"과 정본 7대 그룹의 실제 DOM 계약이다.
  const groupIds = ["file", "edit", "canvas-layer", "webtoon-lettering", "3d-motion", "collab-ai", "view-help"];
  const buttons = [...groupIds, ...(duplicate ? ["canvas-layer"] : [])]
    .map(id => `<button role="menuitem" aria-haspopup="menu" aria-expanded="false" data-studio-main-menu-trigger="${id}">${id}</button>`).join("");
  const quickMenu = `<div data-studio-drawing-quick-menu="true">${buttons}</div>`;
  editor.innerHTML = mode === "compact"
    ? '<button data-studio-clarity-menu-trigger="true" aria-expanded="false">메뉴</button>'
    : `<nav data-studio-standard-seven-menu="true">${quickMenu}</nav>`;
  // 팝오버와 하위 메뉴는 실제 제품처럼 각각 편집기 바깥 body에 마운트된다.
  document.body.insertAdjacentHTML("beforeend", `<div id="standard-menu" data-studio-clarity-menu-popover="true" data-studio-standard-seven-menu="true" hidden>${quickMenu}</div>`);
  const popover = document.getElementById("standard-menu");
  const toggle = editor.querySelector<HTMLElement>('[data-studio-clarity-menu-trigger="true"]');
  if (!popover) throw new Error("표준 메뉴 fixture가 없습니다.");
  const state = { opens: 0, keys: [] as string[], keysBeforeFirstFocus: 0, groups: [] as string[], items: [] as string[] };
  let firstFocusPending = false;
  const itemIds: Readonly<Record<string, string>> = { file: "export-json", "canvas-layer": "filter-gallery", "view-help": "fit" };
  if (toggle) toggle.onclick = () => {
    popover.hidden = !popover.hidden;
    toggle.setAttribute("aria-expanded", String(!popover.hidden));
    if (popover.hidden) toggle.removeAttribute("aria-controls");
    else toggle.setAttribute("aria-controls", popover.id);
    state.opens += 1;
    if (popover.hidden) return;
    // 실제 팝오버처럼 열리고 조금 뒤에 첫 단추로 초점을 옮긴다.
    firstFocusPending = true;
    setTimeout(() => { popover.querySelector<HTMLElement>("button")?.focus(); firstFocusPending = false; }, 10);
  };
  for (const owner of [editor, popover]) {
    owner.querySelectorAll<HTMLElement>("[data-studio-main-menu-trigger]").forEach(trigger => {
      const open = () => {
        const group = trigger.dataset.studioMainMenuTrigger!;
        const itemId = itemIds[group];
        const panelId = `submenu-${group}`;
        state.groups.push(group);
        trigger.setAttribute("aria-expanded", "true");
        trigger.setAttribute("aria-controls", panelId);
        const panel = document.createElement("section");
        panel.dataset.studioMainMenuPanel = "true";
        panel.innerHTML = `<div id="${panelId}" role="menu" data-owner="${mode}" data-studio-main-menu-scroll="true">${itemId ? `<button role="menuitem" data-studio-menu-item-id="${itemId}">${itemId}</button>` : ""}</div>`;
        const item = panel.querySelector<HTMLElement>("button");
        if (item && itemId) item.onclick = () => {
          original.state.selected.push(mode);
          state.items.push(itemId);
          panel.remove();
          trigger.setAttribute("aria-expanded", "false");
          trigger.removeAttribute("aria-controls");
          if (toggle) { popover.hidden = true; toggle.setAttribute("aria-expanded", "false"); toggle.removeAttribute("aria-controls"); }
        };
        document.body.append(panel);
      };
      trigger.onclick = open;
      trigger.onkeydown = event => {
        state.keys.push(event.key);
        if (event.key === "ArrowDown") open();
      };
    });
  }
  // 세로 팝오버의 capture가 ArrowRight를 click으로 전환한다. 수평 메뉴는 ArrowDown을 직접 처리한다.
  popover.addEventListener("keydown", event => {
    const trigger = event.target instanceof HTMLElement ? event.target : null;
    if (!trigger?.matches("[data-studio-main-menu-trigger]") || trigger.getAttribute("aria-expanded") === "true"
      || event.isComposing || event.key !== "ArrowRight") return;
    state.keys.push(event.key);
    if (firstFocusPending) state.keysBeforeFirstFocus += 1;
    event.preventDefault();
    event.stopPropagation();
    trigger.click();
  }, true);
  return { ...original, standard: state };
}

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); document.onkeydown = null; });

describe("Studio 편집기 준비 진입점", () => {
  const compact = '<button data-studio-clarity-menu-trigger="true">메뉴</button>';
  const inline = '<nav data-studio-standard-seven-menu="true"><button data-studio-main-menu-trigger="file">파일</button></nav>';
  const more = '<summary data-studio-clarity-more-trigger="true">더보기</summary>';
  function header(controls: string) {
    document.body.innerHTML = `<section data-studio-editor="true" data-studio-drawing-clarity="true">${controls}</section>`;
    return {
      locator: (selector: string) => domLocator(
        () => [...document.querySelectorAll<HTMLElement>(selector.replaceAll(":visible", ":not([hidden])"))], []),
    } as unknown as Page;
  }

  it.each([
    ["좁은 메뉴와 더보기", compact + more],
    ["가로 파일 메뉴와 더보기", inline + more],
    ["열린 메뉴 서랍에 있는 파일", compact + inline + more],
    ["더보기만 있는 편집기", more],
    ["숨은 메뉴가 있는 편집기", compact.replace("<button", "<button hidden") + inline + more],
  ])("%s에서 조작 입구를 하나로 결정한다", async (_, controls) => {
    await expect(waitForStudioShellHydration(header(controls), 200)).resolves.toBeUndefined();
  });

  it("빈 캔버스에 잠깐 뜬 메뉴 대신 집중 모드 전환을 기다리고 실제 메뉴를 확인한다", async () => {
    const page = header(compact);
    const editor = document.querySelector("section");
    if (!editor) throw new Error("원고 편집기가 필요합니다.");
    const root = document.documentElement;
    const toggle = document.createElement("button");
    toggle.dataset.studioCanvasFocusToggle = "show-all-tools";
    toggle.textContent = "모든 도구 보기";
    const showAll = vi.fn(() => {
      toggle.remove();
      root.dataset.studioCanvasFocusMode = "full-tools";
      editor.innerHTML = inline;
    });
    toggle.onclick = showAll;
    try {
      const pending = waitForStudioCanvasMenu(page, 500);
      root.dataset.studioCanvasFocusMode = "focus";
      editor.replaceChildren(toggle);
      await pending;
      expect(showAll).toHaveBeenCalledOnce();
      await waitForStudioCanvasMenu(page, 500);
      expect(showAll).toHaveBeenCalledOnce();
      document.body.replaceChildren();
      await expect(waitForStudioCanvasMenu(page, 200)).rejects.toThrow("표시할 대상");
    } finally {
      delete root.dataset.studioCanvasFocusMode;
    }
  });

  it("같은 역할의 조작 입구가 둘이거나 하나도 없으면 중단한다", async () => {
    for (const controls of [compact + compact + more, inline + inline + more, more + more]) {
      await expect(waitForStudioShellHydration(header(controls), 200)).rejects.toThrow("정확히 하나");
    }
    await expect(waitForStudioShellHydration(header(""), 200)).rejects.toThrow("표시할 대상");
  });
});

describe("실제 셸의 프로젝트 메뉴 범위와 명령별 준비", () => {
  it("간단히 화면에서 더보기 없이 현재 헤더의 레이어 버튼을 누른다", async () => {
    const { page } = standardMenuFixture("compact");
    const header = document.querySelector<HTMLElement>('[data-studio-editor="true"]:not([hidden])');
    if (!header) throw new Error("현재 편집기가 없습니다.");
    const button = document.createElement("button");
    button.dataset.studioClarityLayersBtn = "true";
    const openLayers = vi.fn();
    button.onclick = openLayers;
    header.append(button);

    await runStudioClarityAction(page, "layers", 1_000);

    expect(openLayers).toHaveBeenCalledOnce();
  });

  it("집중 캔버스에서 실제 전체 도구 전환 뒤 원래 Clarity 명령을 실행한다", async () => {
    const { page, state } = fixture();
    const root = document.documentElement;
    root.dataset.studioCanvasFocusMode = "focus";
    const more = document.querySelector<HTMLElement>('[data-studio-clarity-more-trigger="true"]')!;
    more.hidden = true;
    const bar = document.createElement("header");
    bar.dataset.studioCanvasFocusBar = "true";
    const toggle = document.createElement("button");
    toggle.dataset.studioCanvasFocusToggle = "show-all-tools";
    bar.append(toggle);
    document.body.append(bar);
    toggle.onclick = () => { root.dataset.studioCanvasFocusMode = "full-tools"; bar.remove(); more.hidden = false; };
    try {
      await runStudioClarityAction(page, "windows", 1_000);
      expect(root.dataset.studioCanvasFocusMode).toBe("full-tools");
      expect(state.projectOpens).toBe(1);
      expect(bar.isConnected).toBe(false);
    } finally {
      delete root.dataset.studioCanvasFocusMode;
    }
  });

  it("접힌 모든 원고 도구를 실제 summary 클릭으로 열고 원래 분류·창 명령을 실행한다", async () => {
    const { page, state, timings } = fixture({ collapsed: true });
    const disclosure = document.querySelector<HTMLDetailsElement>("details.studio-drawing-all-tools")!;
    const order: string[] = [];
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    for (const [selector, label] of [
      ['[data-studio-clarity-more-trigger="true"]', "more"],
      ["details.studio-drawing-all-tools > summary", "disclosure"],
      ['[data-drawing-task-category="workspace"]', "workspace"],
      ['[data-studio-clarity-action="windows"]', "windows"],
    ]) document.querySelector<HTMLElement>(selector!)!.addEventListener("click", () => { order.push(label!); now += 100; });
    expect(disclosure.open).toBe(false);
    await runStudioClarityAction(page, "windows", 1_000);
    expect(order).toEqual(["more", "disclosure", "workspace", "windows"]);
    expect(disclosure.open).toBe(true);
    expect(state.projectOpens).toBe(1);
    expect(state.selectedImage).toBe(true);
    expect(timings.filter(({ operation }) => operation === "click").map(({ timeout }) => timeout)).toEqual([1_000, 900, 800, 700]);
  });

  it("모든 원고 도구의 표시된 펼침 진입점이 중복되면 하나를 임의 선택하지 않는다", async () => {
    const { page, state } = fixture({ collapsed: true });
    const disclosure = document.querySelector<HTMLDetailsElement>("details.studio-drawing-all-tools")!;
    disclosure.after(disclosure.cloneNode(true));
    await expect(runStudioClarityAction(page, "windows", 1_000)).rejects.toThrow("조작 대상");
    expect(state.projectOpens).toBe(0);
    expect([...document.querySelectorAll<HTMLDetailsElement>("details")].every(element => !element.open)).toBe(true);
  });

  it("간단히 화면의 body 팝오버를 열고 세로 메뉴의 오른쪽 방향키로 같은 명령을 실행한다", async () => {
    const { page, state, standard } = standardMenuFixture("compact");
    for (const [group, item] of [["view", "fit"], ["file", "export-json"], ["filter", "filter-gallery"]] as const) {
      const menu = await openStudioMainMenu(page, group);
      expect(await menu.getAttribute("data-owner")).toBe("compact");
      await menu.locator(`[role="menuitem"][data-studio-menu-item-id="${item}"]`).click();
    }
    expect(standard.groups).toEqual(["view-help", "file", "canvas-layer"]);
    expect(standard.items).toEqual(["fit", "export-json", "filter-gallery"]);
    expect(standard.opens).toBe(3);
    expect(standard.keys).toEqual(["ArrowRight", "ArrowRight", "ArrowRight"]);
    expect(state.selected).toEqual(["compact", "compact", "compact"]);
    expect(state.projectOpens).toBe(0);
    expect(state.escapes).toBe(0);
    expect(state.selectedImage).toBe(true);
  });

  it.each(["compact", "inline"] as const)("집중 캔버스에서 모든 도구를 먼저 연 뒤 %s 메뉴로 원고를 내보낸다", async mode => {
    const { page, standard } = standardMenuFixture(mode);
    const tools = document.querySelector<HTMLElement>('[data-studio-clarity-menu-trigger], [data-studio-standard-seven-menu]');
    if (!tools) throw new Error("메뉴 단추 fixture가 없습니다.");
    tools.hidden = true;
    const toggle = document.createElement("button");
    toggle.dataset.studioCanvasFocusToggle = "show-all-tools";
    toggle.textContent = "모든 도구 보기";
    toggle.onclick = () => {
      toggle.remove();
      tools.hidden = false;
    };
    document.body.append(toggle);
    const menu = await openStudioMainMenu(page, "file");
    await menu.locator('[data-studio-menu-item-id="export-json"]').click();
    expect(standard.items).toEqual(["export-json"]);
    expect(toggle.isConnected).toBe(false);
  });

  it("머리줄이 먼저 뜨고 메뉴 단추가 늦게 붙어도 기다렸다가 그 단추로 연다", async () => {
    const { page, state } = standardMenuFixture("compact");
    const trigger = document.querySelector<HTMLElement>('[data-studio-clarity-menu-trigger="true"]');
    if (!trigger) throw new Error("메뉴 단추 fixture가 없습니다.");
    trigger.hidden = true;
    setTimeout(() => { trigger.hidden = false; }, 20);
    const menu = await openStudioMainMenu(page, "view");
    expect(await menu.getAttribute("data-owner")).toBe("compact");
    expect(state.projectOpens).toBe(0);
  });

  it("팝오버가 첫 단추로 초점을 옮긴 뒤에 방향키를 보낸다", async () => {
    const { page, standard } = standardMenuFixture("compact");
    await openStudioMainMenu(page, "view");
    expect(standard.keys).toEqual(["ArrowRight"]);
    expect(standard.keysBeforeFirstFocus).toBe(0);
  });

  it("현재 진입 버튼과 연결되지 않은 body 팝오버는 조작하지 않는다", async () => {
    const { page, state, standard } = standardMenuFixture("compact");
    const toggle = document.querySelector<HTMLElement>('[data-studio-clarity-menu-trigger="true"]');
    if (!toggle) throw new Error("표준 메뉴 진입 버튼이 없습니다.");
    toggle.addEventListener("click", () => toggle.setAttribute("aria-controls", "previous-editor-menu"));
    await expect(openStudioMainMenu(page, "view")).rejects.toThrow("현재 편집기의 진입 버튼과 연결되지 않았습니다");
    expect(standard.keys).toEqual([]);
    expect(state.selected).toEqual([]);
  });

  it("전체 화면의 펼친 표준 메뉴는 추가 프로젝트 패널을 열지 않고 아래 방향키로 실행한다", async () => {
    const { page, state, standard } = standardMenuFixture("inline");
    for (const [group, item] of [["view", "fit"], ["file", "export-json"], ["filter", "filter-gallery"]] as const) {
      const menu = await openStudioMainMenu(page, group);
      expect(await menu.getAttribute("data-owner")).toBe("inline");
      await menu.locator(`[role="menuitem"][data-studio-menu-item-id="${item}"]`).click();
    }
    expect(standard.groups).toEqual(["view-help", "file", "canvas-layer"]);
    expect(standard.items).toEqual(["fit", "export-json", "filter-gallery"]);
    expect(standard.keys).toEqual(["ArrowDown", "ArrowDown", "ArrowDown"]);
    expect(standard.opens).toBe(0);
    expect(state.projectOpens).toBe(0);
    expect(state.selectedImage).toBe(true);
  });

  it.each(["compact", "inline"] as const)("새 표준 메뉴(%s)의 중복 그룹도 첫 항목으로 숨기지 않는다", async mode => {
    const { page } = standardMenuFixture(mode, true);
    await expect(openStudioMainMenu(page, "filter")).rejects.toThrow("등록된 Studio 메뉴가 하나여야 합니다: filter");
  });
  it("빠른 메뉴와 같은 그룹이 있어도 프로젝트 메뉴를 열고 닫힌 패널을 다음 명령에서 다시 준비한다", async () => {
    const { page, state } = fixture();
    for (const group of ["filter", "layer", "filter"]) {
      const menu = await openStudioMainMenu(page, group);
      expect(await menu.getAttribute("data-owner")).toBe("project");
      await menu.locator('[role="menuitem"]').click();
    }
    expect(state.projectOpens).toBe(3);
    expect(state.selected).toEqual(["project", "project", "project"]);
    expect(state.escapes).toBe(0);
    expect(state.selectedImage).toBe(true);
  });

  it.each([false, true])("모든 원고 도구의 펼침 상태(%s)에 맞춰 한 번만 분류를 준비한다", async open => {
    const { page, state } = fixture();
    const category = document.querySelector<HTMLElement>('[data-drawing-task-category="workspace"]');
    if (!category) throw new Error("원고 도구 분류가 없습니다.");
    const details = document.createElement("details");
    details.className = "studio-drawing-all-tools";
    details.open = open;
    const summary = document.createElement("summary");
    summary.textContent = "모든 원고 도구";
    details.append(summary);
    category.replaceWith(details);
    details.append(category);
    let summaryClicks = 0;
    summary.addEventListener("click", () => { summaryClicks += 1; });

    await runStudioClarityAction(page, "windows", 1_000);

    expect(summaryClicks).toBe(open ? 0 : 1);
    expect(details.open).toBe(true);
    expect(state.projectOpens).toBe(1);
    expect(state.escapes).toBe(0);
    expect(state.selectedImage).toBe(true);
  });

  it("실제 열린 메뉴만 Escape로 닫아 필터 대상 이미지 선택을 보존한다", async () => {
    const { page, state } = fixture();
    await openStudioMainMenu(page, "layer");
    await openStudioMainMenu(page, "filter");
    expect(state.escapes).toBe(1);
    expect(state.projectOpens).toBe(1);
    expect(state.selectedImage).toBe(true);
  });

  it("독립 셸에서도 숨은 이전 셸과 혼동하지 않고 기존 메뉴를 연다", async () => {
    const { page, state } = fixture({ clarity: false });
    expect(await (await openStudioMainMenu(page, "filter")).getAttribute("data-owner")).toBe("standalone");
    expect(state.projectOpens).toBe(0);
    expect(state.escapes).toBe(0);
  });

  it("프로젝트 범위 안의 중복 그룹은 첫 항목을 골라 숨기지 않는다", async () => {
    const { page } = fixture({ duplicate: true });
    await expect(openStudioMainMenu(page, "filter")).rejects.toThrow("등록된 Studio 메뉴가 하나여야 합니다: filter");
  });

  it.each([true, false])("존재하지 않는 그룹은 셸 종류(%s)와 무관하게 실패한다", async (clarity) => {
    const { page } = fixture({ clarity });
    await expect(openStudioMainMenu(page, "missing")).rejects.toThrow("등록된 Studio 메뉴가 하나여야 합니다: missing");
  });

  it("명시한 준비 예산은 각 메뉴 단계에서 실제 남은 시간으로 줄어든다", async () => {
    const { page, state, timings } = fixture(); let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    document.querySelector<HTMLElement>('[data-studio-clarity-more-trigger="true"]')!
      .addEventListener("click", () => { now += 300; });
    document.querySelector<HTMLElement>('[data-drawing-task-category="workspace"]')!
      .addEventListener("click", () => { now += 250; });
    await runStudioClarityAction(page, "windows", 1_000);
    expect(state.projectOpens).toBe(1);
    expect(timings.filter(({ operation }) => operation === "click").map(({ timeout }) => timeout)).toEqual([1_000, 700, 450]);
    expect(timings.every(({ timeout }) => timeout > 0 && timeout <= 1_000)).toBe(true);
  });

  it("이전 메뉴 단계에서 기한이 소진되면 다음 명령을 실행하지 않는다", async () => {
    const { page, state } = fixture(); let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    document.querySelector<HTMLElement>('[data-drawing-task-category="workspace"]')!
      .addEventListener("click", () => { now = 1_001; });
    await expect(runStudioClarityAction(page, "windows", 1_000)).rejects.toThrow("기한");
    expect(state.projectOpens).toBe(0);
    expect(state.selectedImage).toBe(true);
  });

  it("닫혀 있지만 마운트된 레이어 탭을 누르지 않고 작업 패널을 연다", async () => {
    document.body.innerHTML = `
      <button data-studio-clarity-layers-btn="true">레이어 열기</button>
      <section id="retained-inspector" inert>
        <nav data-testid="studio-inspector-navigator">
          <button data-studio-inspector-primary-tab="layers" aria-selected="true">레이어</button>
        </nav>
      </section>`;
    const inspector = document.getElementById("retained-inspector");
    const open = vi.fn(() => inspector?.removeAttribute("inert"));
    const tabClick = vi.fn();
    document.querySelector('[data-studio-clarity-layers-btn]')!.addEventListener("click", open);
    document.querySelector('[data-studio-inspector-primary-tab]')!.addEventListener("click", tabClick);
    const locator = (selector: string) => domLocator(() => [...document.querySelectorAll<HTMLElement>(selector)], []);
    const page = {
      locator,
      getByTestId: (name: string) => locator(`[data-testid="${name}"]`),
    } as unknown as Page;
    await openStudioLayerNavigator(page);
    expect(open).toHaveBeenCalledOnce();
    expect(tabClick).not.toHaveBeenCalled();
    expect(inspector?.hasAttribute("inert")).toBe(false);
  });

  it.each([
    { label: "명시한 1초", timeoutMs: 1_000, elapsed: 1_001, failureType: errors.TimeoutError },
    { label: "생략한 기본 10초", timeoutMs: undefined, elapsed: 10_001, failureType: Error },
  ])("레이어 탐색기의 $label 기한은 호출자가 기대하는 오류 유형을 유지한다", async ({ timeoutMs, elapsed, failureType }) => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    // 표시 상태를 읽는 동안 예산이 소진되어도 후속 대기나 클릭을 시작하지 않는다.
    const panel = {
      filter() { return this; }, locator() { return this; }, or() { return this; }, first() { return this; },
      count: async () => 1,
      isVisible: async () => { now = elapsed; return false; },
      waitFor: vi.fn(), click: vi.fn(),
    };
    const page = { locator: () => panel, getByTestId: () => panel } as unknown as Page;
    const failure: unknown = await openStudioLayerNavigator(page, timeoutMs).catch(error => error);
    expect(failure).toBeInstanceOf(failureType);
    expect((failure as Error).constructor).toBe(failureType);
    expect((failure as Error).message).toBe(`레이어 탐색기 준비 기한 ${timeoutMs ?? 10_000}ms를 넘었습니다.`);
    expect(panel.waitFor).not.toHaveBeenCalled();
    expect(panel.click).not.toHaveBeenCalled();
  });
});
