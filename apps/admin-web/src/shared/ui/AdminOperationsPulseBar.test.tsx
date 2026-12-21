// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AdminOperationsPulseBar } from "./AdminOperationsPulseBar";

afterEach(() => {
  cleanup();
});

describe("AdminOperationsPulseBar (shared/ui)", () => {
  it("renders proportional SVG segments, custom testIds, 44px button, and audio toggle without structural role pollution", () => {
    const { container } = render(
      <AdminOperationsPulseBar
        title="운영 검증 펄스"
        testId="ops-custom-pulse"
        buttonTestId="ops-custom-pulse-btn"
        alertActive
        segments={[
          { id: "ok", label: "정상", count: 8, tone: "good" },
          { id: "warn", label: "주의", count: 2, tone: "warn" },
          { id: "bad", label: "경보", count: 1, tone: "bad" },
        ]}
      />,
    );

    const root = screen.getByTestId("ops-custom-pulse");
    expect(root.textContent).toContain("운영 검증 펄스");
    expect(root.querySelectorAll("svg rect")).toHaveLength(3);
    expect(container.querySelector("h1, h2, ul, li, img, [role='status']")).toBeNull();

    const btn = screen.getByTestId("ops-custom-pulse-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });
});
