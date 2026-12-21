// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { assessGrowthExperiment, type GrowthExperiment } from "./engagement-model";
import { GrowthVariantVisualCompare } from "./GrowthVariantVisualCompare";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

const SAMPLE_EXP: GrowthExperiment = {
  id: "exp-vis-1",
  projectId: "proj-1",
  name: "Episode 1 Thumbnail Focus",
  hypothesis: "Close-up increases open rate",
  primaryMetric: "open-rate",
  minimumSample: 100,
  status: "running",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  variants: [
    {
      id: "v-a",
      label: "Variant A",
      note: "",
      metrics: { impressions: 100, opens: 25, starts: 18, completes: 12, subscribes: 4 },
    },
    {
      id: "v-b",
      label: "Variant B",
      note: "",
      metrics: { impressions: 100, opens: 45, starts: 32, completes: 22, subscribes: 9 },
    },
  ],
};

describe("GrowthVariantVisualCompare", () => {
  it("renders head-to-head delta percentage points, sample progress, and toggles voice briefing", () => {
    const assessment = assessGrowthExperiment(SAMPLE_EXP);
    render(
      <GrowthVariantVisualCompare
        experiment={SAMPLE_EXP}
        assessment={assessment}
        metricLabel="상세 열기율"
      />,
    );

    const card = screen.getByTestId("growth-variant-visual-compare-exp-vis-1");
    expect(card.textContent).toContain("+20.0%p (Variant B)");
    expect(card.textContent).toContain("100% (100/100)");

    const voiceBtn = screen.getByTestId("growth-verdict-voice-btn-exp-vis-1");
    expect(voiceBtn.className).toContain("min-h-11");
    fireEvent.click(voiceBtn);
    expect(voiceBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(voiceBtn);
    expect(voiceBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("emits zero Hangul when rendered in English locale", () => {
    useI18n.getState().setLang("en");
    const assessment = assessGrowthExperiment(SAMPLE_EXP);
    const { container } = render(
      <GrowthVariantVisualCompare
        experiment={SAMPLE_EXP}
        assessment={assessment}
        metricLabel="Open rate"
      />,
    );

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
