// @vitest-environment jsdom
/**
 * 브러시 편집기 시험판도 도장마다 다른 질감 깊이를 그림과 같은 값으로 보여 주는지 보는 시험. 시험판은 배럴 압력을 받지 않아 그
 * 입력이 늘 가운데(0.5)이므로, 깊이를 절반으로 고정한 브러시와 같아야 한다.
 */
import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeStudioBrushDynamicsSettings, studioBrushDynamicsPresetSettings } from "./studio-brush-dynamics";
import { StudioBrushLiveTestPad } from "./StudioBrushLiveTestPad";

import type { StudioBrushTextureSettingsV1 } from "./studio-brush-texture-combine";

const DEPTH = 0.8;
const LIVE: StudioBrushTextureSettingsV1 = {
  mode: "multiply", depth: DEPTH, depthControl: { source: "tangential-pressure", perDab: true },
};
const fixed = (scale: number): StudioBrushTextureSettingsV1 => ({ mode: "multiply", depth: DEPTH * scale });

function brush(texture: StudioBrushTextureSettingsV1) {
  return normalizeStudioBrushDynamicsSettings({
    ...studioBrushDynamicsPresetSettings("ink-particle"),
    taper: { enabled: false },
    grain: { amount: 0.9, scale: 5, contrast: 0.5, seed: 9, texture },
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("시험판의 질감 깊이", () => {
  it("예시 획(SVG)이 도장의 깊이로 그려진다", () => {
    const opacities = (texture: StudioBrushTextureSettingsV1) => {
      const { container } = render(<StudioBrushLiveTestPad settings={brush(texture)} strokeWidth={12} color="#1d3557" />);
      const values = [...container.querySelectorAll("svg circle, svg ellipse")].map((mark) => mark.getAttribute("opacity"));
      cleanup();
      return values;
    };
    const painted = opacities(LIVE);
    expect(painted.length).toBeGreaterThan(20);
    expect(painted).toEqual(opacities(fixed(0.5)));
    expect(painted).not.toEqual(opacities(fixed(1)));
  });

  it("직접 그은 획(캔버스)도 도장의 깊이로 그려진다", () => {
    const paintedAlphas = (texture: StudioBrushTextureSettingsV1) => {
      const alphas: number[] = [];
      const context = {
        globalAlpha: 1, fillStyle: "#000",
        clearRect() { alphas.length = 0; },
        save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, ellipse() {}, arc() {},
        fill() { alphas.push(context.globalAlpha); },
      };
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((): unknown => context) as typeof HTMLCanvasElement.prototype.getContext);
      render(<StudioBrushLiveTestPad settings={brush(texture)} strokeWidth={12} color="#1d3557" />);
      const canvas = screen.getByTestId("studio-brush-live-test-canvas");
      // jsdom 은 이벤트 시각을 실제 시계로 채우므로, 속도가 매번 같도록 시각을 직접 적는다.
      const pen = (type: "pointerDown" | "pointerMove" | "pointerUp", clientX: number, clientY: number, timeStamp: number) => {
        const event = createEvent[type](canvas, { button: 0, pointerId: 3, pointerType: "pen", pressure: 0.6, clientX, clientY });
        Object.defineProperty(event, "timeStamp", { value: timeStamp });
        fireEvent(canvas, event);
      };
      pen("pointerDown", 30, 40, 100);
      pen("pointerMove", 120, 56, 124);
      pen("pointerUp", 120, 56, 140);
      const result = [...alphas];
      cleanup();
      vi.restoreAllMocks();
      return result;
    };
    const painted = paintedAlphas(LIVE);
    expect(painted.length).toBeGreaterThan(20);
    expect(painted).toEqual(paintedAlphas(fixed(0.5)));
    expect(painted).not.toEqual(paintedAlphas(fixed(1)));
  });
});
