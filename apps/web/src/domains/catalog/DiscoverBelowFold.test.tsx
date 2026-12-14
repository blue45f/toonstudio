// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DiscoverBelowFold } from "./DiscoverBelowFold";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function observe() {
  const observers: { callback: IntersectionObserverCallback; disconnect: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    disconnect = vi.fn();
    constructor(callback: IntersectionObserverCallback) {
      observers.push({ callback, disconnect: this.disconnect });
    }
    observe = vi.fn();
  });
  return observers;
}

function content() {
  return (
    <>
      <button type="button">Before</button>
      <DiscoverBelowFold reserve="h-[19rem]">
        <a href="/title/story">Read story</a>
      </DiscoverBelowFold>
      <button type="button">After</button>
    </>
  );
}

describe("DiscoverBelowFold", () => {
  it("leaves offscreen work unmounted even with reduced motion, then preserves it after the first intersection", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const observers = observe();
    const view = render(content());
    expect(screen.queryByRole("link")).toBeNull();
    expect(view.container.querySelector('[aria-hidden="true"]')?.className).toBe("h-[19rem]");
    const intersect = (isIntersecting: boolean) => act(() => {
      observers[0]!.callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    intersect(false);
    expect(screen.queryByRole("link")).toBeNull();
    intersect(true);
    const link = screen.getByRole("link", { name: "Read story" });
    intersect(false);
    expect(screen.getByRole("link", { name: "Read story" })).toBe(link);
    expect(observers[0]!.disconnect).toHaveBeenCalled();
  });

  it.each([false, true])("reveals before native Tab navigation (reverse %s) without stealing focus", (shiftKey) => {
    observe();
    render(content());
    const focused = screen.getByRole("button", { name: shiftKey ? "After" : "Before" });
    focused.focus();
    let availableDuringDispatch = false;
    focused.addEventListener("keydown", () => {
      availableDuringDispatch = Boolean(document.querySelector('a[href="/title/story"]'));
    }, { once: true });
    const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
    act(() => { focused.dispatchEvent(event); });
    expect(availableDuringDispatch).toBe(true);
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(focused);
  });

  it("does not load a rail for unrelated keys and cleans up when removed", () => {
    const observers = observe();
    const { unmount } = render(content());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("link")).toBeNull();
    unmount();
    expect(observers[0]!.disconnect).toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps content available when IntersectionObserver is unavailable", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(content());
    expect(screen.getByRole("link", { name: "Read story" })).toBeTruthy();
  });
});
