// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TechShowcaseTelemetryHud } from "./TechShowcaseTelemetryHud";

afterEach(() => {
  cleanup();
});

describe("TechShowcaseTelemetryHud", () => {
  it("구현 축 및 런타임 API 2트랙 SVG 게이지와 기술 오디오 브리핑을 렌더링한다", () => {
    const { container } = render(
      <TechShowcaseTelemetryHud
        locale="ko"
        currentArchCount={6}
        expandingArchCount={2}
        supportedApis={7}
        totalApis={8}
        activeTab="architecture"
      />,
    );

    expect(screen.getByTestId("tech-showcase-telemetry-hud")).toBeTruthy();
    expect(screen.getByText("구현 축 6/8 · 런타임 API 7/8")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 12'] rect")).toHaveLength(4);

    const btn = screen.getByTestId("tech-showcase-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 지표와 브리핑 라벨을 표시한다", () => {
    const { container } = render(
      <TechShowcaseTelemetryHud
        locale="en"
        currentArchCount={6}
        expandingArchCount={2}
        supportedApis={5}
        totalApis={8}
        activeTab="remotion"
      />,
    );

    expect(screen.getByText("Pillars 6/8 · Runtime APIs 5/8")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
