// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { selectWebGl2Engine } from "./studio-bg3d-inapp-editor-probes";
import { openStudioAllTools, openStudioBg3dFromCurrentTools, selectStudioBg3dTaskTab } from "./studio-bg3d-ui-interactions";

import type { Locator, Page } from "playwright";

function visible(el: Element) {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute("hidden") || getComputedStyle(node).display === "none") return false;
  }
  return true;
}
type TestLocator = Locator & { read: () => HTMLElement[] };
function domLocator(read: () => HTMLElement[]): TestLocator {
  const single = () => {
    expect(read()).toHaveLength(1);
    return read()[0]!;
  };
  const select = (scope: HTMLElement[], selector: string) => {
    const visibleOnly = selector.includes(":visible");
    const nodes = scope.flatMap(node => [...node.querySelectorAll<HTMLElement>(selector.replaceAll(":visible", ""))]);
    return visibleOnly ? nodes.filter(visible) : nodes;
  };
  const locator = {
    read,
    locator: (selector: string) => domLocator(() => select(read(), selector)),
    getByTestId: (id: string) => domLocator(() => select(read(), `[data-testid="${id}"]`)),
    getByRole: (role: string, { name }: { name: string | RegExp }) => domLocator(() => select(read(), role === "button" ? "button" : `[role="${role}"]`).filter(node => {
      const label = node.getAttribute("aria-label") ?? node.textContent ?? "";
      return typeof name === "string" ? label === name : name.test(label);
    })),
    filter: () => domLocator(() => read().filter(visible)),
    count: async () => read().length,
    first: () => domLocator(() => read().slice(0, 1)),
    or: (other: TestLocator) => domLocator(() => [...new Set([...read(), ...other.read()])]),
    and: (other: TestLocator) => domLocator(() => read().filter(node => other.read().includes(node))),
    waitFor: async ({ state, timeout }: { state: string; timeout?: number }) => {
      const matches = () => state === "attached" ? Boolean(read().length) : (state === "visible") === Boolean(read().filter(visible).length);
      const deadline = Date.now() + Math.min(timeout ?? 0, 100);
      while (!matches() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 1));
      if (!matches()) throw new Error(`locator failed ${state}`);
    },
    click: async () => { expect(visible(single())).toBe(true); single().click(); },
    fill: async (value: string) => { const node = single() as HTMLInputElement; node.value = value; node.dispatchEvent(new Event("input")); },
    getAttribute: async (name: string) => single().getAttribute(name),
    isVisible: async () => read().some(visible),
  };
  return locator as unknown as TestLocator;
}

const root = () => domLocator(() => [document.documentElement]);
function pageFixture(): Page {
  return {
    locator: (selector: string) => domLocator(() => {
      const nodes = [...document.querySelectorAll<HTMLElement>(selector.replaceAll(":visible", ""))];
      return selector.includes(":visible") ? nodes.filter(visible) : nodes;
    }),
    getByRole: (role: string, options: { name: string | RegExp }) => root().getByRole(role as "button", options),
    getByTestId: (name: string) => root().getByTestId(name),
    waitForFunction: async <T>(fn: (arg: T) => boolean, arg: T) => {
      if (!fn(arg)) throw new Error("actual browser evidence missing");
    },
  } as unknown as Page;
}
function click(id: string, listener: () => void) { document.getElementById(id)!.addEventListener("click", listener); }
function hide(id: string, hidden: boolean) { document.getElementById(id)!.hidden = hidden; }

afterEach(() => { document.body.innerHTML = ""; document.documentElement.removeAttribute("data-studio-canvas-focus-mode"); });

function catalogFixture({ focus = false, rail = false, failSwitch = false, failOpen = false } = {}) {
  const actions: string[] = [];
  document.documentElement.setAttribute("data-studio-canvas-focus-mode", focus ? "focus" : "full-tools");
  document.body.innerHTML = `
    <div data-studio-canvas-focus-bar="true" id="focus" ${focus ? "" : "hidden"}><button id="all" data-studio-canvas-focus-toggle="show-all-tools">모든 도구 보기</button></div>
    <div id="header" ${focus ? "hidden" : ""}>
      <button id="menu" aria-expanded="false" data-studio-clarity-menu-trigger="true" data-studio-menu-drawer="true">메뉴</button>
      <button id="rail" data-studio-rail-tool-id="bg3d" ${rail ? "" : "hidden"}>3D 배경</button>
      <div id="popover" data-studio-clarity-menu-popover="true" hidden><button id="quick" data-studio-menu-quick="all-tools">전체 도구</button></div>
    </div>
    <section role="dialog" aria-label="전체 도구" id="catalog" hidden>
      <input role="searchbox" aria-label="전체 도구 검색">
      <button id="entry" data-studio-catalog-tool-id="bg3d">3D 배경</button>
    </section>`;
  click("all", () => {
    actions.push("show-all");
    if (failSwitch) return;
    document.documentElement.setAttribute("data-studio-canvas-focus-mode", "full-tools");
    hide("focus", true); hide("header", false);
  });
  click("menu", () => { actions.push("menu"); document.getElementById("menu")!.setAttribute("aria-expanded", "true"); hide("popover", false); });
  click("quick", () => { actions.push("catalog"); if (!failOpen) hide("catalog", false); });
  click("entry", () => {
    expect(document.querySelector<HTMLInputElement>('[role="searchbox"]')!.value).toBe("bg3d");
    actions.push("bg3d"); hide("catalog", true);
  });
  click("rail", () => actions.push("rail"));
  return { page: pageFixture(), actions };
}

describe("3D all-tools entry", () => {
  it("focus mode genuinely changes to full tools, then opens the compact catalog", async () => {
    const f = catalogFixture({ focus: true });
    expect(await (await openStudioAllTools(f.page)).isVisible()).toBe(true);
    expect(f.actions).toEqual(["show-all", "menu", "catalog"]);
  });
  it("an already full compact layout opens the exact command without pretending to pin it", async () => {
    const f = catalogFixture();
    await openStudioBg3dFromCurrentTools(f.page, 120_000);
    expect(f.actions).toEqual(["menu", "catalog", "bg3d"]);
  });
  it("an existing visible rail still opens the exact 3D command", async () => {
    const f = catalogFixture({ rail: true });
    await openStudioBg3dFromCurrentTools(f.page);
    expect(f.actions).toEqual(["rail"]);
  });
  it("failed transition or failed catalog remains a failure", async () => {
    const f = catalogFixture({ focus: true, failSwitch: true });
    await expect(openStudioAllTools(f.page)).rejects.toThrow();
    expect(f.actions).toEqual(["show-all"]);
    const g = catalogFixture({ failOpen: true });
    await expect(openStudioBg3dFromCurrentTools(g.page)).rejects.toThrow();
    expect(g.actions).toEqual(["menu", "catalog"]);
  });
});

function engineFixture({ compact = true, recovery = true, restoreFails = false } = {}) {
  const actions: string[] = [];
  const tab = compact ? "templates" : "view";
  document.body.innerHTML = `
    <section data-testid="studio-bg3d-dialog">
      <button id="recover" data-testid="studio-bg3d-recovery-webgl2" ${recovery ? "" : "hidden"}>WebGL2로 계속</button>
      <aside id="compact" data-testid="studio-unified-stage-inspector" data-active-stage="build" ${compact && !recovery ? "" : "hidden"}>
        <button id="expand" data-testid="unified-stage-open-full-pro-tabs">세부 도구 열기</button>
      </aside>
      <section id="full" ${compact || recovery ? "hidden" : ""}>
        <button id="back" data-testid="unified-stage-return-streamlined-btn">간편</button>
        <button id="bg3d-tab-templates" role="tab" aria-selected="${tab === "templates"}">템플릿</button>
        <button id="bg3d-tab-view" role="tab" aria-selected="${tab === "view"}">보기</button>
        <section id="view" ${tab === "view" ? "" : "hidden"}>
          <button id="bg3d-view-tab-camera" aria-selected="false">카메라</button>
          <button id="bg3d-view-tab-guide" aria-selected="true">안내</button>
          <button id="preference" aria-pressed="false" data-testid="studio-bg3d-engine-preference-webgl2">WebGL2</button>
          <span id="backend" data-testid="studio-bg3d-engine-active-backend">WebGPU 사용 불가</span>
        </section>
      </section>
    </section>`;
  click("recover", () => {
    actions.push("recover"); hide("recover", true); hide(compact ? "compact" : "full", false);
  });
  click("expand", () => { actions.push("expand"); hide("compact", true); hide("full", false); });
  click("back", () => { actions.push("back"); hide("full", true); if (!restoreFails) hide("compact", false); });
  for (const item of ["templates", "view"]) click(`bg3d-tab-${item}`, () => {
    actions.push(item);
    for (const node of document.querySelectorAll('[id^="bg3d-tab-"]')) node.setAttribute("aria-selected", String(node.id === `bg3d-tab-${item}`));
    hide("view", item !== "view");
  });
  for (const item of ["camera", "guide"]) click(`bg3d-view-tab-${item}`, () => {
    actions.push(item);
    for (const node of document.querySelectorAll('[id^="bg3d-view-tab-"]')) node.setAttribute("aria-selected", String(node.id === `bg3d-view-tab-${item}`));
  });
  click("preference", () => {
    actions.push("webgl2"); document.getElementById("preference")!.setAttribute("aria-pressed", "true");
    document.getElementById("backend")!.textContent = "WebGL2 사용 중";
  });
  return { page: pageFixture(), actions };
}
describe("in-app WebGL2 recovery and professional inspector state", () => {
  it("recover before expanding real compact stage, select engine, restore prior tab and stage", async () => {
    const f = engineFixture();
    await selectWebGl2Engine(f.page);
    expect(f.actions).toEqual(["recover", "expand", "view", "camera", "webgl2", "templates", "back"]);
  });
  it("already full inspector keeps its previous view subsection", async () => {
    const f = engineFixture({ compact: false, recovery: false });
    await selectWebGl2Engine(f.page);
    expect(f.actions).toEqual(["camera", "webgl2", "guide"]);
  });
  it("failure to return to the original stage remains an error", async () => {
    await expect(selectWebGl2Engine(engineFixture({ restoreFails: true }).page)).rejects.toThrow("locator failed visible");
  });
  it("rotation still asserts the same readiness, two real gestures and frame comparison", () => {
    const source = readFileSync("e2e/studio-bg3d-production-rotation.runtime.ts", "utf8");
    expect(source).toContain("await openStudioBg3dFromCurrentTools(page, READINESS_TIMEOUT_MS)");
    expect(source).toContain('await openReadyWebGpu(page, testInfo, "continuous")');
    expect(source).toContain('await openReadyWebGpu(page, testInfo, "direct")');
    expect(source).toContain("await stableFrame(page, testInfo,");
    expect(source).toContain("await dragRing(page, testInfo,");
  });
});

describe("3D task navigation after lazy inspector mount", () => {
  it("fails closed if neither inspector nor a real tab becomes available", async () => {
    document.body.innerHTML = '<section data-testid="studio-bg3d-dialog"></section>';
    await expect(selectStudioBg3dTaskTab(root().getByTestId("studio-bg3d-dialog"), "view", 15)).rejects.toThrow("locator failed visible");
  });

  it.each(["streamlined", "legacy"] as const)("waits for the %s inspector before selecting the actual tab", async mode => {
    document.body.innerHTML = `<section data-testid="studio-bg3d-dialog"></section>`;
    const dialog = root().getByTestId("studio-bg3d-dialog");
    const actions: string[] = [];
    const mountTabs = () => {
      document.querySelector('[data-testid="studio-bg3d-dialog"]')!.innerHTML = `
        <button data-testid="unified-stage-return-streamlined-btn">간편</button>
        <div role="group" aria-label="3D 작업 선택"><button id="compose">구도·작화</button></div>
        <button id="bg3d-tab-view" aria-selected="false" hidden>보기</button>`;
      click("compose", () => { actions.push("compose"); hide("bg3d-tab-view", false); });
      click("bg3d-tab-view", () => {
        actions.push("view");
        document.getElementById("bg3d-tab-view")!.setAttribute("aria-selected", "true");
      });
    };
    const pending = selectStudioBg3dTaskTab(dialog, "view", 1_000);
    // Lazy precision tools arrive after selection has started, not at the click boundary.
    await new Promise(resolve => setTimeout(resolve, 10));
    if (mode === "streamlined") {
      document.querySelector('[data-testid="studio-bg3d-dialog"]')!.innerHTML = `
        <button id="shot" data-testid="unified-inspector-stage-shot" aria-pressed="false">구도</button>
        <button id="expand" data-testid="unified-stage-open-full-pro-tabs">세부 도구</button>`;
      click("shot", () => { actions.push("shot"); document.getElementById("shot")!.setAttribute("aria-pressed", "true"); });
      click("expand", () => { actions.push("expand"); mountTabs(); });
    } else mountTabs();
    await pending;
    expect(actions).toEqual(mode === "streamlined" ? ["shot", "expand", "compose", "view"] : ["compose", "view"]);
    expect(document.getElementById("bg3d-tab-view")!.getAttribute("aria-selected")).toBe("true");
  });
});
