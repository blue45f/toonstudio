// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  PIPELINE_READINESS_METRICS,
  TELEMETRY_CHART_PIGMENTS,
} from "./drawing-benchmark-telemetry-data";
import { DrawingBenchmarkTelemetrySvgChart } from "./DrawingBenchmarkTelemetrySvgChart";

const WORKTREE_ROOT = resolve(import.meta.dirname, "../../../../../../..");

function extractOklchHue(oklchValue: string): number {
  const match = /oklch\(\s*[\d.]+\s+[\d.]+\s+([\d.]+)/.exec(oklchValue);
  return match ? Number(match[1]) : -1;
}

describe("DrawingBenchmarkTelemetrySvgChart", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders cumulative stroke chart by default and switches between all 3 SVG telemetry tabs", () => {
    render(<DrawingBenchmarkTelemetrySvgChart locale="ko" />);

    expect(screen.getByTestId("telemetry-svg-cumulative-stroke")).toBeTruthy();
    expect(screen.getByTestId("telemetry-tab-cumulative-stroke").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("telemetry-boundary-current").textContent).toContain("p50=0.180ms");
    expect(screen.getByTestId("telemetry-boundary-target")).toBeTruthy();

    fireEvent.click(screen.getByTestId("telemetry-tab-wasm64-filters"));
    expect(screen.getByTestId("telemetry-svg-wasm64-filters")).toBeTruthy();
    expect(screen.getByTestId("telemetry-tab-wasm64-filters").getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByTestId("telemetry-tab-pipeline-parity"));
    expect(screen.getByTestId("telemetry-svg-pipeline-parity")).toBeTruthy();
    expect(screen.getByTestId("telemetry-tab-pipeline-parity").getAttribute("aria-selected")).toBe("true");
  });

  it("contains zero Hangul in English mode and uses minimum 44px touch targets", () => {
    const { container } = render(<DrawingBenchmarkTelemetrySvgChart locale="en" />);
    expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);

    fireEvent.click(screen.getByTestId("telemetry-tab-wasm64-filters"));
    expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);

    fireEvent.click(screen.getByTestId("telemetry-tab-pipeline-parity"));
    expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);

    const tabs = screen.getAllByRole("tab");
    expect(tabs.length).toBe(3);
    for (const tab of tabs) {
      expect(tab.className).toContain("min-h-11");
    }
  });

  it("uses violet-free OKLCH pigments without raw hex/rgb/hsl colors in SVG", () => {
    for (const color of Object.values(TELEMETRY_CHART_PIGMENTS)) {
      expect(color).toMatch(/^oklch\(/);
      const hue = extractOklchHue(color);
      expect(hue < 270 || hue > 320).toBe(true);
    }

    const { container } = render(<DrawingBenchmarkTelemetrySvgChart locale="en" />);
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|rgba\(|hsl\(/);
  });

  it("references existing disk evidence files and enforces <= 300 lines per new module", () => {
    for (const metric of PIPELINE_READINESS_METRICS) {
      expect(
        existsSync(resolve(WORKTREE_ROOT, metric.evidencePath)),
        `missing telemetry evidence: ${metric.evidencePath}`,
      ).toBe(true);
    }

    const files = [
      "apps/web/src/domains/legal/technology/benchmarks/drawing-benchmark-telemetry-data.ts",
      "apps/web/src/domains/legal/technology/benchmarks/DrawingBenchmarkTelemetrySvgPanels.tsx",
      "apps/web/src/domains/legal/technology/benchmarks/DrawingBenchmarkTelemetrySvgChart.tsx",
      "apps/web/src/domains/legal/technology/benchmarks/DrawingBenchmarkTelemetrySvgChart.test.tsx",
    ];
    for (const relPath of files) {
      const lines = readFileSync(resolve(WORKTREE_ROOT, relPath), "utf8").split("\n").length;
      expect(lines).toBeLessThanOrEqual(300);
    }
  });
});
