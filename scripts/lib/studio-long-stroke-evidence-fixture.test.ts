// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { prepareEvidenceFixture } from "./studio-long-stroke-evidence-fixture";

import type { Locator, Page } from "playwright";

function shown(element: Element) {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

function fixture(kind: "native" | "well", options: { notApplied?: boolean; keepTransparent?: boolean; duplicate?: boolean; hidden?: boolean } = {}) {
  const transparent = '<button data-studio-transparent-color-well="true" aria-pressed="true">투명 색</button>';
  const native = '<input type="color" aria-label="주 색 선택" value="#123456">';
  const well = '<div data-studio-dual-color-well="true" data-studio-primary-color="#123456"><button aria-label="주 색">주 색</button></div>';
  const editor = kind === "native" ? native : well;
  document.body.innerHTML = `
    <div data-studio-draw-options="true" style="${options.hidden ? "display:none" : ""}">${transparent}${editor}${options.duplicate ? editor : ""}</div>
    <div style="display:none" data-studio-draw-options="true"><div data-studio-dual-color-well="true" data-studio-primary-color="#0b9b6d"></div></div>
    <div data-studio-tool-hint="true">도구 안내</div>
    <div data-studio-brush-hud="true">브러시 안내</div>
    <div role="dialog" aria-label="주 색 선택" hidden><input aria-label="헥스 색상 코드"><button>색상 적용</button></div>`;
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return (shown(this) ? [{}] : []) as unknown as DOMRectList;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { width: shown(this) ? 44 : 0, height: shown(this) ? 44 : 0 } as DOMRect;
  });
  const events: string[] = [];
  const popup = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const targetWell = document.querySelector<HTMLElement>('[data-studio-dual-color-well][data-studio-primary-color="#123456"]');
  document.querySelector('[data-studio-transparent-color-well]')?.addEventListener("click", (event) => {
    events.push("transparent");
    if (!options.keepTransparent) (event.currentTarget as Element).setAttribute("aria-pressed", "false");
  });
  targetWell?.querySelector("button")?.addEventListener("click", () => { popup.hidden = false; events.push("well"); });
  popup.querySelector("button")?.addEventListener("click", () => {
    events.push("apply");
    if (!options.notApplied) targetWell?.setAttribute("data-studio-primary-color", popup.querySelector("input")!.value);
    popup.hidden = true;
  });
  type DomLocator = Locator & { read: () => HTMLElement[] };
  const getByRole = (scope: () => HTMLElement[], role: string, name: string | RegExp) => make(() => scope().flatMap(node => [...node.querySelectorAll<HTMLElement>(
    role === "button" ? "button" : role === "textbox" ? "input" : `[role="${role}"]`,
  )]).filter(node => {
    const value = node.getAttribute("aria-label") ?? node.textContent ?? "";
    return typeof name === "string" ? value === name : name.test(value);
  }));
  function make(read: () => HTMLElement[]): DomLocator {
    const one = () => {
      expect(read()).toHaveLength(1);
      return read()[0]!;
    };
    const locator = {
      read, filter: () => make(() => read().filter(shown)), first: () => make(() => read().slice(0, 1)),
      nth: (index: number) => make(() => read().slice(index, index + 1)), or: (other: DomLocator) => make(() => [...new Set([...read(), ...other.read()])]),
      count: async () => read().length, isVisible: async () => read().some(shown),
      waitFor: async ({ state }: { state: string }) => {
        if ((state === "visible") !== read().some(shown)) throw new Error("visible input did not match");
      },
      click: async () => { one().click(); },
      fill: async (value: string) => {
        const node = one() as HTMLInputElement;
        if (node.type === "color") { events.push("native"); if (options.notApplied) return; }
        else events.push("hex");
        node.value = value;
      },
      getAttribute: async (name: string) => one().getAttribute(name),
      inputValue: async () => (one() as HTMLInputElement).value,
      getByRole: (role: string, { name }: { name: string | RegExp }) => getByRole(read, role, name),
    };
    return locator as unknown as DomLocator;
  }
  const page = {
    locator: (selector: string) => make(() => [...document.querySelectorAll<HTMLElement>(selector)]),
    getByRole: (role: string, { name }: { name: string | RegExp }) => getByRole(() => [document.body], role, name),
    addStyleTag: async ({ content }: { content: string }) => { const style = document.createElement("style"); style.textContent = content; document.body.append(style); },
    keyboard: { press: async () => {} },
    waitForFunction: async <T>(predicate: (arg: T) => boolean, arg: T, timing?: { timeout: number }) => {
      if (kind === "native") expect(timing?.timeout).toBe(5_000);
      if (!predicate(arg)) throw new Error("actual color did not settle");
      events.push("verified");
    },
    evaluate: async <T, U>(callback: (arg: T) => U, arg: T) => callback(arg),
  };
  return { page: page as unknown as Page, events };
}
afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });

describe("장획 증거 색상 준비", () => {
  it.each(["native", "well"] as const)("%s 현재 표시된 제품 입력으로 정해진 색을 적용하고 실제 읽는다", async kind => {
    const f = fixture(kind);
    const result = await prepareEvidenceFixture(f.page);
    expect(result.strokeColor).toBe("#0b9b6d");
    expect(result.transparentColorDisabled).toBe(true);
    expect(f.events).toEqual(kind === "native" ? ["transparent", "native", "verified"] : ["transparent", "well", "hex", "apply", "verified"]);
  });
  it.each(["native", "well"] as const)("%s 적용 실패는 숨은 동일 색상 값으로 성공하지 않는다", async kind => {
    const f = fixture(kind, { notApplied: true });
    await expect(prepareEvidenceFixture(f.page)).rejects.toThrow("actual color did not settle");
  });
  it("중복·숨은 입력은 준비 성공으로 인정하지 않는다", async () => {
    await expect(prepareEvidenceFixture(fixture("native", { duplicate: true }).page)).rejects.toThrow("2개");
    await expect(prepareEvidenceFixture(fixture("well", { hidden: true }).page)).rejects.toThrow("visible input did not match");
  });
  it("투명 색이 남아 있으면 획 검증을 시작하지 않는다", async () => {
    await expect(prepareEvidenceFixture(fixture("native", { keepTransparent: true }).page)).rejects.toThrow("transparent-colour drawing stayed enabled");
  });
  it("실제 장획 CLI는 전체 도구 준비를 브러시 선택과 증거 설정보다 먼저 요구한다", () => {
    const source = readFileSync("scripts/verify-studio-long-stroke.mts", "utf8");
    const ready = source.indexOf("await waitForStudioDrawingReady(page, { requireFullTools: true, timeoutMs: 60_000 })");
    const brush = source.indexOf("const brush = await resolveBrush(page");
    const evidence = source.indexOf("const evidenceFixture = await prepareEvidenceFixture(page)");
    expect(ready).toBeGreaterThan(0);
    expect(ready).toBeLessThan(brush);
    expect(brush).toBeLessThan(evidence);
    expect(source).toContain("await assertGesturePathReachesCanvas(page, box)");
  });
});
