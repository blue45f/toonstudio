// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { DeveloperContractVisualHud } from "./DeveloperContractVisualHud";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("DeveloperContractVisualHud", () => {
  it("OAuth·웹훅·MCP·안전 가드 4축 토큰 막대와 계약 오디오 브리핑을 표시한다", () => {
    const { container } = render(
      <DeveloperContractVisualHud
        providersCount={6}
        scopesCount={4}
        eventsCount={3}
        actionsCount={5}
        safetyEnabledCount={4}
        safetyTotalCount={4}
      />,
    );

    expect(screen.getByTestId("developer-contract-visual-hud")).toBeTruthy();
    expect(screen.getByText("계약 표면 16개 토큰 · 안전 가드 4/4")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 12'] rect")).toHaveLength(4);

    const btn = screen.getByTestId("developer-contract-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 계약 지표를 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <DeveloperContractVisualHud
        providersCount={6}
        scopesCount={2}
        eventsCount={2}
        actionsCount={1}
        safetyEnabledCount={3}
        safetyTotalCount={4}
      />,
    );

    expect(screen.getByText("8 contract tokens · 3/4 guards")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
