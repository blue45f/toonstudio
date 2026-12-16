// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { createPanelDockStore, parsePersistedDockLayout } from "../panels/panelDockStore";
import { PanelDock } from "../panels/PanelDock";
import { LAZY_PANEL_REGISTRY } from "../panels/panelRegistry";

describe("panelDockStore and PanelDock (S4)", () => {
  it("persists panel widths clamped to valid range and recovers safely from corrupt storage", () => {
    const memory = new Map<string, string>();
    const storage = {
      read: (k: string) => memory.get(k) ?? null,
      write: (k: string, v: string) => { memory.set(k, v); },
    };

    const store = createPanelDockStore();
    store.setPanelWidth("left", 900);
    store.setPanelWidth("right", 50);
    store.togglePanel("left");
    store.persistLayout("dock:test", storage);

    const restored = createPanelDockStore();
    restored.applyPersistedLayout("dock:test", storage);
    expect(restored.getState().leftWidth).toBe(520);
    expect(restored.getState().rightWidth).toBe(200);
    expect(restored.getState().leftPanelOpen).toBe(false);

    expect(parsePersistedDockLayout("{corrupt-json")).toBeNull();
  });

  it("isolates panel render failures inside ErrorBoundary without crashing editor", () => {
    const store = createPanelDockStore({ activeLazyPanel: "checkpoint" });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const descriptor = LAZY_PANEL_REGISTRY.checkpoint;
    const Original = descriptor.Component;
    (descriptor as { Component: unknown }).Component = () => {
      throw new Error("boom panel");
    };

    try {
      render(<PanelDock store={store} />);
      expect(screen.getByRole("alert")).toBeTruthy();
      act(() => {
        fireEvent.click(screen.getByRole("button", { name: "다시 열기" }));
      });
      expect(store.getState().activeLazyPanel).toBeNull();
    } finally {
      (descriptor as { Component: unknown }).Component = Original;
      spy.mockRestore();
    }
  });
});
