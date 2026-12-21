// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SurfaceTelemetryAudioHud } from "./SurfaceTelemetryAudioHud";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SurfaceTelemetryAudioHud", () => {
  it("비례 SVG 분포 막대, 6막대 오디오 스펙트럼 미터, 44px(min-h-11) 음성 브리핑 토글을 렌더링하고 img/heading/status 충돌이 없다", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    const { container } = render(
      <SurfaceTelemetryAudioHud
        title="학습 진도 분포"
        summaryBadge="총 12건"
        locale="ko"
        segments={[
          { id: "done", label: "완료", value: 7, unit: "개", tone: "good" },
          { id: "doing", label: "진행", value: 3, unit: "개", tone: "accent" },
          { id: "notes", label: "메모", value: 2, unit: "개", tone: "cool" },
        ]}
      />,
    );

    const hud = screen.getByTestId("surface-telemetry-audio-hud");
    expect(hud.getAttribute("role")).toBe("group");
    expect(container.querySelectorAll("div[aria-label]:not([role])")).toHaveLength(0);
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(screen.queryAllByRole("heading")).toHaveLength(0);
    expect(screen.queryAllByRole("status")).toHaveLength(0);

    const rects = hud.querySelectorAll("svg rect");
    expect(rects).toHaveLength(3);
    for (const rect of rects) {
      expect(Number.isNaN(Number(rect.getAttribute("width")))).toBe(false);
      expect(Number.isNaN(Number(rect.getAttribute("x")))).toBe(false);
    }

    const btn = screen.getByTestId("surface-telemetry-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.textContent).toContain("브리핑 정지");
    expect(speak).toHaveBeenCalledTimes(1);

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(cancel).toHaveBeenCalled();
  });

  it("영문(en) 로케일과 0값 세그먼트에서도 한글 노출 및 NaN 없이 안전하게 렌더링한다", () => {
    render(
      <SurfaceTelemetryAudioHud
        title="Material Distribution"
        summaryBadge="0 matched"
        locale="en"
        segments={[
          { id: "tex", label: "Textures", value: 0, tone: "accent" },
          { id: "mod", label: "3D Models", value: Number.NaN, tone: "cool" },
        ]}
      />,
    );

    const hud = screen.getByTestId("surface-telemetry-audio-hud");
    expect(hud.textContent).not.toMatch(/[가-힣]/u);
    const rects = hud.querySelectorAll("svg rect");
    expect(rects).toHaveLength(1);
    expect(rects[0]?.getAttribute("width")).toBe("360");
  });
});
