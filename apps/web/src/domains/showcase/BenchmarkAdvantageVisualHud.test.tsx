// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BenchmarkAdvantageVisualHud } from "./BenchmarkAdvantageVisualHud";
import { BENCHMARK_AXES } from "./competitor-benchmark-data";

afterEach(() => {
  cleanup();
});

describe("BenchmarkAdvantageVisualHud", () => {
  it("partitions benchmark axes into live lead, expanding, and candid rival lead with audio briefing toggle", () => {
    render(<BenchmarkAdvantageVisualHud axes={BENCHMARK_AXES} locale="ko" personaLabel="전체 작가" />);

    const hud = screen.getByTestId("benchmark-advantage-visual-hud");
    expect(hud.textContent).toContain("전체 작가");
    expect(hud.textContent).toContain("현재 구현 우위");
    expect(hud.textContent).toContain("타사 강점 인정");
    expect(hud.querySelectorAll("svg rect").length).toBeGreaterThanOrEqual(2);

    const btn = screen.getByTestId("benchmark-advantage-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders zero Hangul in English locale", () => {
    const { container } = render(
      <BenchmarkAdvantageVisualHud axes={BENCHMARK_AXES} locale="en" personaLabel="Tech director" />,
    );
    expect(container.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);
    expect(screen.getByTestId("benchmark-advantage-audio-btn").textContent).toContain("Compare brief");
  });
});
