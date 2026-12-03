// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { studioCanvasWheelAriaLabel } from "./studio-canvas-wheel-aria-label";

afterEach(() => {
  useI18n.getState().setLang("ko");
});

describe("studioCanvasWheelAriaLabel", () => {
  it("휠 설정마다 실제로 일어나는 동작을 말한다", () => {
    useI18n.getState().setLang("ko");
    expect(studioCanvasWheelAriaLabel("zoom")).toContain("휠로 확대·축소");
    expect(studioCanvasWheelAriaLabel("zoom")).not.toContain("휠로 세로 이동");
    expect(studioCanvasWheelAriaLabel("pan")).toContain("휠로 세로 이동, Shift+휠로 가로 이동");
    // 브러시 크기 모드에서 Shift+휠은 가로 이동이 아니라 5px 단위 크기 조절이다.
    expect(studioCanvasWheelAriaLabel("brush-size")).toContain("휠로 브러시 크기 조절, Shift+휠로 5px씩 조절");
    expect(studioCanvasWheelAriaLabel("brush-size")).not.toContain("가로 이동");
  });

  it("영어 화면에는 한글이 남지 않는다", () => {
    useI18n.getState().setLang("en");
    for (const wheel of ["zoom", "pan", "brush-size"] as const) {
      expect(studioCanvasWheelAriaLabel(wheel)).not.toMatch(/[가-힣]/u);
    }
    expect(studioCanvasWheelAriaLabel("zoom")).toContain("wheel zooms in and out");
    expect(studioCanvasWheelAriaLabel("pan")).toContain("wheel scrolls up and down");
  });

  it("캔버스 뷰포트는 고정 문구 대신 휠 설정에서 이름표를 만든다", () => {
    const viewport = readFileSync(resolve(process.cwd(), "apps/web/src/domains/creator/canvas/StudioCanvasViewport.tsx"), "utf8");
    expect(viewport).toContain("aria-label={studioCanvasWheelAriaLabel(appSettings.mouse.wheel)}");
    expect(viewport).not.toContain("studio.canvas.canvasAriaLabel");
  });
});
