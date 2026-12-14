// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BENCHMARK_AXES, BENCHMARK_PERSONAS, BENCHMARK_TOOLS } from "./competitor-benchmark-data";
import {
  buildStudioBenchmarkMatrixCsv,
  parseStudioBenchmarkAxisParam,
  parseStudioBenchmarkPersonaParam,
} from "./studio-benchmark-csv";
import { StudioCompetitorBenchmarkPage } from "./StudioCompetitorBenchmarkPage";

import { useI18n } from "@/shared/lib/i18n";

describe("StudioCompetitorBenchmarkPage CSV & URL sync", () => {
  beforeEach(() => {
    useI18n.getState().setLang("ko");
  });

  afterEach(() => {
    cleanup();
    useI18n.getState().setLang("ko");
  });

  it("parses persona and axis query params with safe fallbacks", () => {
    const firstPersona = BENCHMARK_PERSONAS[0]!.id;
    expect(parseStudioBenchmarkPersonaParam(firstPersona)).toBe(firstPersona);
    expect(parseStudioBenchmarkPersonaParam("invalid")).toBe("all");
    expect(parseStudioBenchmarkPersonaParam(null)).toBe("all");

    const secondAxis = BENCHMARK_AXES[1]!.id;
    expect(parseStudioBenchmarkAxisParam(secondAxis)).toBe(secondAxis);
    expect(parseStudioBenchmarkAxisParam("invalid")).toBe("install-device");
  });

  it("builds UTF-8 BOM 7x9 CSV with formula prefix neutralization", () => {
    const injectedAxes = [
      {
        ...BENCHMARK_AXES[0]!,
        title: { ko: "=HYPERLINK()", en: "+CMD()" },
      },
    ];
    const koCsv = buildStudioBenchmarkMatrixCsv(injectedAxes, BENCHMARK_TOOLS, "ko");
    expect(koCsv.startsWith("\uFEFF")).toBe(true);
    expect(koCsv).toContain("'=HYPERLINK()");

    const enCsv = buildStudioBenchmarkMatrixCsv(injectedAxes, BENCHMARK_TOOLS, "en");
    expect(enCsv.startsWith("\uFEFF")).toBe(true);
    expect(enCsv).toContain("'+CMD()");
    expect(enCsv).not.toMatch(/[\uAC00-\uD7A3]/u);
  });

  it("hydrates persona/axis from URL and keeps zero Hangul in English mode", () => {
    useI18n.getState().setLang("en");
    const targetAxis = BENCHMARK_AXES[1]!.id;
    render(
      <MemoryRouter initialEntries={[`/compare/studio?axis=${targetAxis}`]}>
        <StudioCompetitorBenchmarkPage />
      </MemoryRouter>,
    );

    const root = screen.getByTestId("studio-benchmark-page");
    expect(screen.getByTestId(`benchmark-axis-panel-${targetAxis}`)).toBeTruthy();
    expect(screen.getByTestId("studio-benchmark-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("studio-benchmark-export-csv").className).toContain("min-h-11");
    expect(root.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);

    const targetPersona = BENCHMARK_PERSONAS[0]!.id;
    fireEvent.click(screen.getByTestId(`benchmark-persona-${targetPersona}`));
    expect(screen.getByTestId(`benchmark-persona-spotlight-${targetPersona}`)).toBeTruthy();

    const heroStage = screen.getByTestId("benchmark-hero-visual-stage");
    expect(heroStage.querySelector('img[src="/assets/studio/vibrant-sprites/emblem-benchmark.webp"]')).toBeTruthy();
    expect(screen.getByTestId("benchmark-hero-spectrum-bars").querySelectorAll("li")).toHaveLength(7);
    expect(screen.getByTestId("benchmark-device-card-digitizer").querySelector('img[src="/assets/studio/vibrant-sprites/device-digitizer.webp"]')).toBeTruthy();
    expect(screen.getByTestId("benchmark-device-card-vr-headset").querySelector('img[src="/assets/studio/vibrant-sprites/device-vr-headset.webp"]')).toBeTruthy();
    expect(root.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);
  });
});
