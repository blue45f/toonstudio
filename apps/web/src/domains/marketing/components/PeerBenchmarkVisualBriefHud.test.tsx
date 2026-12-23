// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PeerBenchmarkVisualBriefHud } from "./PeerBenchmarkVisualBriefHud";

afterEach(() => {
  cleanup();
});

describe("PeerBenchmarkVisualBriefHud", () => {
  it("renders proportional SVG segments and toggles 44px audio brief cleanly in ko and en", () => {
    const { rerender, container } = render(
      <PeerBenchmarkVisualBriefHud
        locale="ko"
        title="비교 슬롯 · 성숙도 요약"
        segments={[
          { id: "peers", label: "비교 중 서비스", count: 4, tone: "accent" },
          { id: "current", label: "현재 구현", count: 3, tone: "good" },
          { id: "target", label: "향후 목표", count: 2, tone: "warn" },
        ]}
      />,
    );

    const hud = screen.getByTestId("peer-benchmark-visual-hud");
    expect(hud.querySelectorAll("svg rect")).toHaveLength(3);
    const btn = screen.getByTestId("peer-benchmark-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.className).toContain("min-w-11");
    expect(btn.textContent).toBe("");
    expect(btn.getAttribute("aria-label")).toBe("요약 듣기");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    rerender(
      <PeerBenchmarkVisualBriefHud
        locale="en"
        title="Peer & maturity balance"
        segments={[
          { id: "peers", label: "Active peers", count: 4, tone: "accent" },
          { id: "current", label: "Current", count: 3, tone: "good" },
          { id: "target", label: "Target", count: 2, tone: "warn" },
        ]}
      />,
    );
    expect(container.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);
  });
});
