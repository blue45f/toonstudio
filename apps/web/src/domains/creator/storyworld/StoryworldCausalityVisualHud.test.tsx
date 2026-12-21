// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StoryworldCausalityVisualHud } from "./StoryworldCausalityVisualHud";

import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  act(() => {
    useI18n.setState({ lang: "ko" });
  });
  cleanup();
});

describe("StoryworldCausalityVisualHud", () => {
  it("renders 4-node causality pipeline SVG, paradox count badge, 44px audio scan button, and zero Hangul in English", () => {
    const { container } = render(
      <StoryworldCausalityVisualHud
        sceneCount={6}
        characterCount={3}
        factCount={8}
        issueCount={2}
      />,
    );

    const hud = screen.getByTestId("storyworld-causality-visual-hud");
    expect(container.querySelector("svg[viewBox='0 0 524 62']")).not.toBeNull();
    expect(hud.textContent).toContain("점검 필요 2");

    const btn = screen.getByTestId("storyworld-causality-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.className).toContain("focus-visible:outline-2");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(hud.textContent).toContain("Causality Flow Pipeline");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
  });
});
