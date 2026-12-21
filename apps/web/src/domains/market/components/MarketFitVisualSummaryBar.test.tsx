// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketFitVisualSummaryBar } from "./MarketFitVisualSummaryBar";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketFitVisualSummaryBar", () => {
  it("영문 로케일에서 마켓 적합도 비중 미터와 가이드를 한글 없이 렌더링한다", () => {
    render(
      <MarketFitVisualSummaryBar
        counts={{ all: 4, ready: 2, review: 1, blocked: 1 }}
        isKo={false}
      />,
    );

    expect(screen.getByTestId("market-fit-proportion-meter")).toBeTruthy();
    expect(screen.getByTestId("market-fit-lab-guide").textContent).not.toMatch(/[가-힣]/u);
  });
});
