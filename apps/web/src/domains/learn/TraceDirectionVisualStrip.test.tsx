// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { TraceDirectionVisualStrip } from "./TraceDirectionVisualStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("TraceDirectionVisualStrip", () => {
  it("renders trace variant without repeating '이 이미지로 따라 그리기' and mounts ink-lineart-lofi audio on click", () => {
    const { container } = render(<TraceDirectionVisualStrip variant="trace" />);

    expect(screen.getByTestId("trace-practice-visual-strip")).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.textContent).not.toContain("이 이미지로 따라 그리기");

    const heroImg = screen.getByTestId("hero-learn-trace").querySelector("img");
    expect(heroImg?.getAttribute("src")).toBe(
      "/brand/atelier-page-heroes/trace-direction-vellum-atelier-hero.webp",
    );

    const toggle = screen.getByTestId("trace-direction-audio-toggle-ink-lineart-lofi");
    expect(toggle.className).toContain("min-h-11");
    fireEvent.click(toggle);

    const audio = screen.getByTestId("trace-direction-audio-player-ink-lineart-lofi");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("src")).toBe("/audio/flow-radio/ink-lineart-lofi.mp3");

    const summary = container.querySelector("summary");
    if (summary) fireEvent.click(summary);
    expect(container.textContent).not.toContain("이 이미지로 따라 그리기");

    fireEvent.click(toggle);
    expect(container.querySelector("audio")).toBeNull();
  });

  it("keeps zero Hangul in EN mode for both trace and direction variants", () => {
    useI18n.setState({ lang: "en" });
    for (const variant of ["trace", "direction"] as const) {
      const { container } = render(
        <TraceDirectionVisualStrip variant={variant} completedCount={3} totalLessons={14} />,
      );
      const summary = container.querySelector("summary");
      if (summary) fireEvent.click(summary);
      fireEvent.click(screen.getByTestId("trace-direction-audio-toggle-ink-lineart-lofi"));

      expect(container.textContent).not.toMatch(HANGUL);
      for (const element of container.querySelectorAll("[aria-label], img[alt], track[label]")) {
        const value =
          element.getAttribute("aria-label") ??
          element.getAttribute("alt") ??
          element.getAttribute("label") ??
          "";
        expect(value).not.toMatch(HANGUL);
      }
      cleanup();
    }
  });
});
