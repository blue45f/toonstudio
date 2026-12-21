// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ToolchainPipelineVisualHud } from "./ToolchainPipelineVisualHud";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("ToolchainPipelineVisualHud", () => {
  const sampleCounts = {
    available: 6,
    connector: 3,
    manual: 0,
    unchecked: 8,
    missing: 2,
    blocked: 4,
  } as const;

  it("renders the 3-stage isolation SVG, readiness split, and triggers acoustic ping", () => {
    render(
      <ToolchainPipelineVisualHud
        connected
        counts={sampleCounts}
        totalTools={23}
        activeTrack="comfy-deterministic-seed"
      />,
    );

    const hud = screen.getByTestId("toolchain-pipeline-visual-hud");
    expect(hud.textContent).toContain("ToonBridge 격리 연결됨");
    expect(hud.textContent).toContain("SHA-256 시드 영수증");
    expect(hud.textContent).toContain("준비 6/23");

    const pingBtn = screen.getByTestId("toolchain-runner-ping-btn");
    expect(pingBtn.className).toContain("min-h-11");
    expect(pingBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(pingBtn);
    expect(pingBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("audio-spectrum-meter").getAttribute("data-active")).toBe("true");
  });

  it("emits zero Hangul in English locale", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <ToolchainPipelineVisualHud
        connected={false}
        counts={sampleCounts}
        totalTools={23}
        activeTrack="scribus-cmyk-preflight"
      />,
    );

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});
