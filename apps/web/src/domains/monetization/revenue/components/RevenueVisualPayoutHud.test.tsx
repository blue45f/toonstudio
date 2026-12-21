// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RevenueVisualPayoutHud } from "./RevenueVisualPayoutHud";

afterEach(() => {
  cleanup();
});

describe("RevenueVisualPayoutHud", () => {
  it("총액·공제·순액 비율 SVG 워터폴과 44px 음성 브리핑 토글을 렌더링한다", () => {
    render(
      <RevenueVisualPayoutHud
        grossKrw={100_000}
        netKrw={85_000}
        entryCount={6}
        isKo={true}
      />,
    );

    const hud = screen.getByTestId("revenue-visual-payout-hud");
    expect(hud.textContent).toContain("85%");
    expect(hud.textContent).toContain("85,000원");
    expect(hud.querySelector("svg[viewBox='0 0 44 44']")).not.toBeNull();
    expect(hud.querySelector("svg[viewBox='0 0 420 38']")).not.toBeNull();

    const btn = screen.getByTestId("revenue-voice-brief-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영어(en) 모드에서 한글 없이 렌더링된다", () => {
    render(
      <RevenueVisualPayoutHud
        grossKrw={200_000}
        netKrw={170_000}
        entryCount={4}
        isKo={false}
      />,
    );

    const hud = screen.getByTestId("revenue-visual-payout-hud");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
    expect(hud.textContent).toContain("170,000 KRW");
  });
});
