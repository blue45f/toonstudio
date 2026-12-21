// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AudioSpectrumMeter } from "./AudioSpectrumMeter";

afterEach(cleanup);

describe("AudioSpectrumMeter", () => {
  it("활성·비활성·단발 파형(burst) 상태와 BPM 주기를 CSS 변수로 반영한다", () => {
    const { rerender } = render(<AudioSpectrumMeter active bpm={150} bars={8} mode="ost" label="OST 파형" />);
    const meter = screen.getByRole("img", { name: "OST 파형" });
    expect(meter.getAttribute("data-active")).toBe("true");
    expect(meter.getAttribute("data-mode")).toBe("ost");
    expect(meter.style.getPropertyValue("--ts-audio-beat-sec")).toBe("0.4s");
    expect(meter.querySelectorAll(".ts-audio-meter__bar")).toHaveLength(8);

    rerender(<AudioSpectrumMeter active={false} pulseKey={2} bars={6} mode="sfx" />);
    const burst = screen.getByTestId("audio-spectrum-meter");
    expect(burst.getAttribute("data-active")).toBe("false");
    expect(burst.getAttribute("data-burst")).toBe("true");
    expect(burst.getAttribute("aria-hidden")).toBe("true");
    expect(burst.querySelectorAll(".ts-audio-meter__bar")).toHaveLength(6);
  });

  it("OKLCH 정본 토큰만 사용하고 3중 접근성·모션 폴백을 보장한다", () => {
    const css = readFileSync(resolve(__dirname, "audio-spectrum-meter.css"), "utf8");
    const tsx = readFileSync(resolve(__dirname, "AudioSpectrumMeter.tsx"), "utf8");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain('data-design-theme="contrast"');
    expect(css).toContain("forced-colors: active");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(css).not.toMatch(/\brgb\s*\(/u);
    expect(tsx).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(tsx).not.toMatch(/\brgb\s*\(/u);
  });
});
