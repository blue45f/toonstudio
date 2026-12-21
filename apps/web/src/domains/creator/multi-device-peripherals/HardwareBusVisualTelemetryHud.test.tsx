// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { HardwareBusVisualTelemetryHud } from "./HardwareBusVisualTelemetryHud";

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("HardwareBusVisualTelemetryHud", () => {
  it("5종 주변기기 노드 SVG·지연 시간 배지와 44px 버스 응답음 시험 버튼을 렌더링한다", () => {
    render(
      <HardwareBusVisualTelemetryHud
        readyCapabilityCount={4}
        totalCapabilityCount={5}
        lastLatencyMs={0.8}
        lastCommandSummary="풋 페달 펜 클러치"
        connectedGamepadCount={1}
      />,
    );

    const hud = screen.getByTestId("hardware-bus-visual-telemetry-hud");
    expect(hud.querySelector("svg[viewBox='0 0 430 42']")).not.toBeNull();
    expect(hud.textContent).toContain("0.8 ms");
    expect(hud.querySelectorAll("kbd")).toHaveLength(3);

    const btn = screen.getByTestId("hardware-bus-sound-check-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });

  it("영어(en) 로케일에서 한글 없이 렌더링된다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <HardwareBusVisualTelemetryHud
        readyCapabilityCount={3}
        totalCapabilityCount={5}
        lastLatencyMs={null}
        lastCommandSummary={null}
        connectedGamepadCount={0}
      />,
    );

    const hud = screen.getByTestId("hardware-bus-visual-telemetry-hud");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("hardware-bus-sound-check-btn").textContent).toContain("Bus signal test");
  });
});
