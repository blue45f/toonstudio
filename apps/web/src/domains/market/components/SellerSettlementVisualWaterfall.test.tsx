// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MarketCreatorRevenueCalculator } from "../models/market-creator-revenue-calculator";
import { SellerSettlementVisualWaterfall } from "./SellerSettlementVisualWaterfall";

afterEach(() => {
  cleanup();
});

const calculator = new MarketCreatorRevenueCalculator();

describe("SellerSettlementVisualWaterfall", () => {
  it("4단 워터폴 SVG·정산율 도넛 링과 44px 실수령 음성 브리핑 토글을 렌더링한다", () => {
    const breakdown = calculator.calculate({
      priceKrw: 30_000,
      creatorTier: "pro-partner",
      boostTipKrw: 2_000,
    });

    render(<SellerSettlementVisualWaterfall breakdown={breakdown} isKo={true} />);

    const hud = screen.getByTestId("seller-settlement-visual-waterfall");
    expect(hud.querySelector("svg[viewBox='0 0 44 44']")).not.toBeNull();
    expect(hud.querySelector("svg[viewBox='0 0 420 34']")).not.toBeNull();

    const btn = screen.getByTestId("seller-waterfall-voice-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영어(en) 모드에서 한글 없이 렌더링된다", () => {
    const breakdown = calculator.calculate({
      priceKrw: 15_000,
      creatorTier: "standard-creator",
    });

    render(<SellerSettlementVisualWaterfall breakdown={breakdown} isKo={false} />);

    const hud = screen.getByTestId("seller-settlement-visual-waterfall");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
    expect(hud.textContent).toContain("KRW");
  });
});
