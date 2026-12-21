// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { summarizeMarketComparison } from "../models/market-comparison";
import {
  DEFAULT_MARKET_PRODUCTION_PROFILE,
  evaluateMarketProductionFit,
} from "../models/market-production-fit";

import { MarketCompareReadinessVisualHud } from "./MarketCompareReadinessVisualHud";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  act(() => {
    useI18n.setState({ lang: "ko" });
  });
  cleanup();
});

describe("MarketCompareReadinessVisualHud", () => {
  it("renders per-asset fit SVG bars, rights summary badges, and 44px audio verdict briefing", () => {
    const records = CREATOR_MARKETPLACE_STARTER_RECORDS.slice(0, 2);
    const evaluations = records.map((record) => {
      const evaluation = evaluateMarketProductionFit(record, DEFAULT_MARKET_PRODUCTION_PROFILE);
      const ratioPercent = Math.round(
        (evaluation.passCount / Math.max(1, evaluation.checks.length)) * 100,
      );
      return { record, evaluation, ratioPercent };
    });
    const summary = summarizeMarketComparison(records);

    const { container } = render(
      <MarketCompareReadinessVisualHud evaluations={evaluations} summary={summary} />,
    );

    const hud = screen.getByTestId("market-compare-readiness-visual-hud");
    expect(container.querySelector("svg[viewBox='0 0 420 48']")).not.toBeNull();
    expect(hud.textContent).toContain("No-AI");

    const btn = screen.getByTestId("market-compare-verdict-audio-btn");
    expect(btn.className).toContain("min-h-11");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(hud.textContent).toContain("Fit & rights snapshot");
  });
});
