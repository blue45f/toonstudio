// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useWatchRemoteCanvasBridge } from "./use-watch-remote-canvas-bridge";

describe("useWatchRemoteCanvasBridge", () => {
  it("dispatches undo, save, and quick-palette commands from storage events", () => {
    const undo = vi.fn();
    const save = vi.fn();
    const togglePalette = vi.fn();
    const announce = vi.fn();

    renderHook(() => useWatchRemoteCanvasBridge({ undo, save, togglePalette, announce }));

    window.dispatchEvent(new StorageEvent("storage", {
      key: "toonstudio:watch-remote-command",
      newValue: JSON.stringify({ action: "undo" }),
    }));
    window.dispatchEvent(new StorageEvent("storage", {
      key: "toonstudio:watch-remote-command",
      newValue: JSON.stringify({ action: "save" }),
    }));
    window.dispatchEvent(new StorageEvent("storage", {
      key: "toonstudio:watch-remote-command",
      newValue: JSON.stringify({ action: "quick-palette" }),
    }));

    expect(undo).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(togglePalette).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledTimes(3);
  });
});
