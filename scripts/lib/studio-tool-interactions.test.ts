import { describe, expect, it } from "vitest";

import { setStudioPrimaryColorThroughUi } from "./studio-primary-color-interactions";
import { clickStudioToolThroughUi } from "./studio-tool-interactions";

import type { Page } from "playwright";

function toolFixture(options: { focus?: boolean; switchFails?: boolean; railCount?: number; pressedFails?: boolean } = {}) {
  let focus = options.focus ?? true;
  let pressed = false;
  const events: string[] = [];
  const rail = {
    filter: () => rail,
    count: async () => focus ? 0 : options.railCount ?? 1,
    or: () => ({ first: () => ({ waitFor: async () => {
      if (!focus && options.railCount === 0) throw new Error("도구 없음");
    } }) }),
    waitFor: async () => { if (focus || options.railCount === 0) throw new Error("도구 숨김"); },
    click: async () => { events.push("rail"); pressed = !options.pressedFails; },
  };
  const page = {
    locator(selector: string) {
      if (selector === 'html[data-studio-canvas-focus-mode="focus"]') return {
        count: async () => Number(focus), waitFor: async () => { if (!focus) throw new Error("focus 없음"); },
      };
      if (selector === 'html[data-studio-canvas-focus-mode="full-tools"]') return {
        waitFor: async () => { if (focus) throw new Error("모드 전환 실패"); events.push("full-tools"); },
      };
      if (selector === '[data-studio-canvas-focus-bar="true"] [data-studio-canvas-focus-toggle="show-all-tools"]:visible') return {
        count: async () => Number(focus),
        waitFor: async () => { if (!focus) throw new Error("모든 도구 보기 없음"); },
        click: async () => { events.push("show-all"); if (!options.switchFails) focus = false; },
      };
      if (/^\[data-studio-rail-tool-id="(?:select|pen)"\]$/u.test(selector)) return rail;
      throw new Error(`Unexpected selector: ${selector}`);
    },
    waitForFunction: async (_check: unknown, id: string) => {
      expect(["select", "pen"]).toContain(id);
      if (!pressed) throw new Error("실제 선택되지 않음");
      events.push(`pressed:${id}`);
    },
  };
  return { page: page as unknown as Page, events };
}

describe("전체 도구가 필요한 실제 레일 조작", () => {
  it.each(["select", "pen"] as const)("%s는 집중 캔버스 전환 후 같은 레일을 누르고 선택 상태를 확인한다", async tool => {
    const f = toolFixture();
    await clickStudioToolThroughUi(f.page, tool);
    expect(f.events).toEqual(["show-all", "full-tools", "rail", `pressed:${tool}`]);
  });
  it("이미 전체 도구이면 같은 레일만 조작한다", async () => {
    const f = toolFixture({ focus: false });
    await clickStudioToolThroughUi(f.page, "pen");
    expect(f.events).toEqual(["rail", "pressed:pen"]);
  });
  it.each([{ switchFails: true }, { railCount: 0 }, { railCount: 2 }, { pressedFails: true }])(
    "%j 실패를 실제 도구 선택 성공으로 넘기지 않는다", async options => {
      const f = toolFixture(options);
      await expect(clickStudioToolThroughUi(f.page, "select")).rejects.toThrow();
    },
  );
});

function colorFixture(native: boolean) {
  let value = "#123456";
  let pending = "";
  const events: string[] = [];
  const popup = {
    filter: () => popup, count: async () => 1, waitFor: async () => undefined,
    getByRole(role: string, { name }: { name: string }) {
      if (role === "textbox" && name === "헥스 색상 코드") return { fill: async (next: string) => { pending = next; events.push("hex"); } };
      if (role === "button" && name === "색상 적용") return { click: async () => { value = pending; events.push("apply"); } };
      throw new Error("unexpected color popup control");
    },
  };
  const input = {
    filter: () => input, count: async () => Number(native),
    or: () => ({ filter: () => ({ count: async () => 1, waitFor: async () => undefined }) }),
    fill: async (next: string) => { value = next; events.push("native"); },
    inputValue: async () => value,
  };
  const well = {
    filter: () => well, count: async () => Number(!native),
    getByRole: (role: string, { name }: { name: string }) => {
      expect([role, name]).toEqual(["button", "주 색"]);
      return { click: async () => { events.push("well"); } };
    },
    getAttribute: async (name: string) => { expect(name).toBe("data-studio-primary-color"); return value; },
  };
  const page = {
    locator(selector: string) { return selector.includes('input[type="color"]') ? input : well; },
    getByRole() { return popup; },
    waitForFunction: async (_check: unknown, expected: { value: string }) => {
      expect(value).toBe(expected.value);
      events.push("verified");
    },
  };
  return { page: page as unknown as Page, events };
}

describe("혼합 그룹의 실제 색상 입력 읽기", () => {
  it.each([true, false])("원생 입력 여부 %s에 맞는 색상 조작 결과를 그대로 돌려준다", async native => {
    const f = colorFixture(native);
    expect(await setStudioPrimaryColorThroughUi(f.page, "#abcdef")).toBe("#abcdef");
    expect(f.events).toEqual(native ? ["native", "verified"] : ["well", "hex", "apply", "verified"]);
  });
});
