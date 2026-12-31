// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { auditEditorRoute, auditSkipLinks, settleRouteAnimations } from "./verify-studio-cross-browser-matrix.mjs";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("cross-browser route evidence", () => {
  it.each(["editor", "comic", "animation", "brushes"])("keeps the %s entry audit before the actual full editor audit", async (routeId) => {
    const actions = [];
    const locator = {
      filter: () => locator,
      first: () => locator,
      or: () => locator,
      waitFor: async (options) => { expect(options.timeout).toBe(60_000); },
    };
    const page = { locator: vi.fn(() => locator) };
    const deps = {
      closeStudioInAppRouteModal: vi.fn(async (_page, id) => { actions.push("close"); expect(id).toBe(routeId); return id === "comic" ? "스토리보드 컨트롤 룸" : null; }),
      ensureStudioFullTools: vi.fn(async () => { actions.push("expand"); return true; }),
      waitForStudioShellHydration: vi.fn(async () => { actions.push("hydrate"); }),
    };
    const result = await auditEditorRoute(page, routeId, deps,
      async () => { actions.push("initial"); return { failures: ["initial regression"] }; },
      async () => { actions.push("expanded"); return { failures: ["expanded regression"] }; });
    expect(actions).toEqual(["initial", "close", "expand", "hydrate", "expanded"]);
    expect(result).toEqual({ initial: { failures: ["initial regression"] }, expanded: { failures: ["expanded regression"] },
      closedRouteModal: routeId === "comic" ? "스토리보드 컨트롤 룸" : null, expandedFocusCanvas: true });
    expect(page.locator).toHaveBeenCalledWith('[data-studio-app-menubar="true"]');
    expect(page.locator).toHaveBeenCalledWith('[data-studio-editor="true"] [data-studio-canvas-viewport="true"]');
  });

  it("does not declare success if the actual full editor never appears", async () => {
    let waits = 0;
    const locator = {
      filter: () => locator, first: () => locator, or: () => locator,
      waitFor: async () => { if (++waits === 3) throw new Error("missing expanded menubar"); },
    };
    const page = { locator: () => locator };
    const expanded = vi.fn();
    await expect(auditEditorRoute(page, "editor", {
      closeStudioInAppRouteModal: async () => null, ensureStudioFullTools: async () => true, waitForStudioShellHydration: async () => {},
    }, async () => ({}), expanded)).rejects.toThrow("missing expanded menubar");
    expect(expanded).not.toHaveBeenCalled();
  });

  it("does not focus a CSS-hidden old menubar link, but audits the same link after expansion", async () => {
    document.body.innerHTML = '<nav style="display:none"><a href="#canvas" data-studio-skip-link="true">Canvas</a></nav><main id="canvas" tabindex="-1"></main>';
    const link = document.querySelector("a");
    const target = document.querySelector("main");
    link.getBoundingClientRect = () => ({ width: 80, height: 44, left: 10, right: 90, top: 10, bottom: 54 });
    link.style.clip = "auto";
    link.style.clipPath = "none";
    const focus = vi.fn(async () => link.focus());
    const press = vi.fn(async (key) => { expect(key).toBe("Enter"); target.focus(); });
    const page = { locator: () => ({ count: async () => 1, nth: () => ({
      evaluate: async (callback) => callback(link), getAttribute: async (name) => link.getAttribute(name), focus, press,
    }) }), evaluate: async (callback, arg) => callback(arg) };
    expect(await auditSkipLinks(page)).toEqual([]);
    expect(focus).not.toHaveBeenCalled();
    document.querySelector("nav").style.display = "";
    expect(await auditSkipLinks(page)).toEqual([]);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(target);
    press.mockImplementation(async () => {});
    expect(await auditSkipLinks(page)).toEqual(["skip link did not focus its target: #canvas"]);
  });

  it("waits for finite active animations with a bounded deadline, not infinite looping or paused ones", async () => {
    const running = (playState, iterations, pending = false) => ({ playState, pending, effect: { getComputedTiming: () => ({ iterations }) } });
    const animations = [running("running", Infinity), running("paused", 1), running("running", 1)];
    Object.defineProperty(document, "getAnimations", { configurable: true, value: () => animations });
    try {
      const page = { waitForFunction: async (predicate, arg, options) => {
        expect(arg).toBeUndefined();
        expect(options).toEqual({ timeout: 60_000, polling: "raf" });
        expect(predicate()).toBe(false);
        animations.pop();
        expect(predicate()).toBe(true);
        animations.push(running("running", 1));
        throw new Error("deadline");
      } };
      await expect(settleRouteAnimations(page)).rejects.toThrow("deadline");
    } finally { delete document.getAnimations; }
  });
});
