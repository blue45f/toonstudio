// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

const appShellSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/app/AppShell.tsx"),
  "utf8",
);

function compileDeferredTooltipLayer() {
  const start = appShellSource.indexOf("const TOOLTIP_LAYER_MOUNTED_EVENT =");
  const end = appShellSource.indexOf("function isCompactWatchViewportNow()");
  if (start < 0 || end <= start) {
    throw new Error("DeferredTooltipLayer extraction bounds not found");
  }
  const snippet = appShellSource.slice(start, end);
  const loaded = vi.fn();
  const output = ts.transpileModule(
    `${snippet}\nexports.DeferredTooltipLayer = DeferredTooltipLayer;`,
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
      },
    },
  ).outputText;
  const exports: { DeferredTooltipLayer?: React.ComponentType<{ readonly studioEditor: boolean }> } = {};
  const AccessibleTooltipLayer = () => {
    loaded();
    React.useEffect(() => {
      window.dispatchEvent(new Event("toonstudio:tooltip-layer-mounted"));
    }, []);
    return null;
  };
  new Function("exports", "React", "Suspense", "AccessibleTooltipLayer", "useEffect", "useRef", "useState", output)(
    exports,
    React,
    React.Suspense,
    AccessibleTooltipLayer,
    React.useEffect,
    React.useRef,
    React.useState,
  );
  if (!exports.DeferredTooltipLayer) {
    throw new Error("DeferredTooltipLayer export missing");
  }
  return { DeferredTooltipLayer: exports.DeferredTooltipLayer, loaded };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DeferredTooltipLayer replay contract", () => {
  it("replays the very first pointerover once after AccessibleTooltipLayer mounts", () => {
    const { DeferredTooltipLayer, loaded } = compileDeferredTooltipLayer();
    const button = document.createElement("button");
    button.setAttribute("aria-label", "펜 도구");
    document.body.append(button);
    const seen: Event[] = [];
    const listener = (event: Event) => seen.push(event);
    button.addEventListener("pointerover", listener);
    try {
      render(<DeferredTooltipLayer studioEditor />);
      act(() => {
        button.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
      });
      expect(loaded).toHaveBeenCalledTimes(1);
      expect(seen).toHaveLength(2);
      // Duplicate mount event must not trigger a second replay.
      act(() => {
        window.dispatchEvent(new Event("toonstudio:tooltip-layer-mounted"));
      });
      expect(seen).toHaveLength(2);
    } finally {
      button.removeEventListener("pointerover", listener);
      button.remove();
    }
  });

  it("replays keyboard focusin with the replay keyboard marker and skips disconnected targets", () => {
    const { DeferredTooltipLayer } = compileDeferredTooltipLayer();
    const button = document.createElement("button");
    button.setAttribute("aria-label", "지우개");
    document.body.append(button);
    const seen: Event[] = [];
    button.addEventListener("focusin", (event) => seen.push(event));
    try {
      render(<DeferredTooltipLayer studioEditor />);
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
        button.focus();
      });
      expect(seen.length).toBeGreaterThanOrEqual(2);
      const replayed = seen.at(-1) as unknown as Record<symbol, unknown>;
      expect(replayed[Symbol.for("toonstudio.tooltipReplayKeyboard")]).toBe(true);
    } finally {
      button.remove();
    }

    const stale = compileDeferredTooltipLayer();
    const detached = document.createElement("button");
    document.body.append(detached);
    const staleSeen: Event[] = [];
    detached.addEventListener("pointerover", (event) => staleSeen.push(event));
    render(<stale.DeferredTooltipLayer studioEditor />);
    act(() => {
      const event = new MouseEvent("pointerover", { bubbles: true });
      detached.dispatchEvent(event);
      detached.remove();
    });
    expect(staleSeen).toHaveLength(1);
  });
});
