// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { InsightsExecutiveAudioVisualHud } from "./InsightsExecutiveAudioVisualHud";

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("InsightsExecutiveAudioVisualHud", () => {
  it("4대 시장 핵심 지표 SVG 바와 44px 트렌드 음성 브리핑 토글을 렌더링한다", () => {
    render(
      <InsightsExecutiveAudioVisualHud
        totalWorks={120}
        webtoonCount={84}
        webnovelCount={36}
        fourPlusPct={78}
        freeSharePct={64}
        adaptPct={42}
        topGenreName="판타지"
      />,
    );

    const hud = screen.getByTestId("insights-executive-audiovisual-hud");
    expect(hud.querySelector("svg[viewBox='0 0 440 54']")).not.toBeNull();
    expect(hud.textContent).toContain("70%");
    expect(hud.textContent).toContain("78%");

    const btn = screen.getByTestId("insights-voice-brief-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영어(en) 로케일에서 한글 없이 렌더링된다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <InsightsExecutiveAudioVisualHud
        totalWorks={80}
        webtoonCount={50}
        webnovelCount={30}
        fourPlusPct={81}
        freeSharePct={55}
        adaptPct={35}
        topGenreName="Fantasy"
      />,
    );

    const hud = screen.getByTestId("insights-executive-audiovisual-hud");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("insights-voice-brief-btn").textContent).toContain("Trend audio brief");
  });
});
