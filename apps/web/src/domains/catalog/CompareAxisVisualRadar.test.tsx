// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CompareAxisVisualRadar } from "./CompareAxisVisualRadar";

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("CompareAxisVisualRadar", () => {
  it("4축 레이더 및 코호트 구간 SVG와 44px 음성 브리핑 토글을 렌더링한다", () => {
    render(
      <CompareAxisVisualRadar
        lens="binge-velocity"
        cohort="ep10-lock-in"
        lensLabel="정주행 가속도"
        cohortLabel="10화 유료 전환 구간"
      />,
    );

    const radar = screen.getByTestId("compare-axis-visual-radar");
    expect(radar.querySelector("svg[viewBox='0 0 80 72']")).not.toBeNull();
    expect(radar.querySelector("svg[viewBox='0 0 236 62']")).not.toBeNull();

    const btn = screen.getByTestId("compare-lens-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영어(en) 로케일에서 한글이 전혀 노출되지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <CompareAxisVisualRadar
        lens="global-simulrelease"
        cohort="season-finale"
        lensLabel="Global Simulrelease & DB Rating Delta"
        cohortLabel="Season Finale & Re-Read Cohort"
      />,
    );

    const radar = screen.getByTestId("compare-axis-visual-radar");
    expect(radar.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("compare-lens-audio-btn").textContent).toContain("Lens audio brief");
  });
});
