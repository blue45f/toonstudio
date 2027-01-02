import { describe, expect, it } from "vitest";

import {
  apply3dRelightToColorLayers,
  buildCustomSerial3dReshootPreset,
  DEFAULT_CUT_3D_CAMERA_CONFIG,
  resolveLightVector,
} from "./cut-3d-relight-bridge";
import { CUT_PSD_FOLDERS, createCutRgbaBuffer, type CutProductionLayer } from "./cut-production-types";

import type { Serial3dReshootFrame } from "../serial-asset-automation/serial-asset-automation-types";

function makeLayer(
  id: string,
  role: CutProductionLayer["role"],
  blendMode: CutProductionLayer["blendMode"],
  clipBelow: boolean,
  width: number,
  height: number,
  fillRgba?: readonly [number, number, number, number],
): CutProductionLayer {
  const rgba = createCutRgbaBuffer(width, height);
  if (fillRgba) {
    for (let i = 0; i < rgba.data.length; i += 4) {
      rgba.data.set(fillRgba, i);
    }
  }
  return {
    id,
    name: id,
    role,
    folder: CUT_PSD_FOLDERS.characterColor,
    rgba,
    blendMode,
    opacity: 1,
    clipBelow,
    visible: true,
    source: { isServerAi: false },
  };
}

describe("cut-3d-relight-bridge", () => {
  it("자유 카메라·광원 방향 파라미터를 안전한 범위로 클램프해 커스텀 프리셋을 만든다", () => {
    const preset = buildCustomSerial3dReshootPreset({
      yawDeg: 240,
      pitchDeg: -80,
      fovDeg: 10,
      distanceMultiplier: 5,
      lightDirection: "back-rim",
      rimIntensity: 0.9,
    });
    expect(preset.yawDeg).toBe(180);
    expect(preset.pitchDeg).toBe(-45);
    expect(preset.fovDeg).toBe(24);
    expect(preset.distanceMultiplier).toBe(1.65);
    expect(preset.lightDir).toEqual(resolveLightVector("back-rim"));
    expect(preset.labelKo).toContain("180°");

    const defaultPreset = buildCustomSerial3dReshootPreset(DEFAULT_CUT_3D_CAMERA_CONFIG);
    expect(defaultPreset.yawDeg).toBe(-24);
  });

  it("3D 재촬영 명암 프레임을 2D 셀 명암(multiply) 및 하이라이트(screen) 레이어에 합성한다", () => {
    const size = 16;
    const base = makeLayer("base", "base-color", "normal", false, size, size, [220, 180, 160, 255]);
    const shadow = makeLayer("shadow", "cel-shadow", "multiply", true, size, size);
    const highlight = makeLayer("highlight", "highlight", "screen", true, size, size);

    const shadedRgba = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * 4;
        if (x < 8) {
          shadedRgba.set([40, 42, 60, 255], i);
        } else {
          shadedRgba.set([235, 232, 220, 255], i);
        }
      }
    }
    const frame: Serial3dReshootFrame = {
      id: "front",
      labelKo: "정면",
      width: size,
      height: size,
      yawDeg: 0,
      pitchDeg: 0,
      shadedRgba,
      lineartRgba: new Uint8ClampedArray(size * size * 4),
      coverageRatio: 1,
      inkPixelCount: 0,
    };

    const result = apply3dRelightToColorLayers({
      baseColorLayer: base,
      celShadowLayer: shadow,
      highlightLayer: highlight,
      reshootFrame: frame,
      mood: "dramatic-rim",
      rimIntensity: 0.85,
    });

    expect(result.relitShadowPixels).toBeGreaterThan(0);
    expect(result.relitHighlightPixels).toBeGreaterThan(0);
    expect(result.celShadowLayer.blendMode).toBe("multiply");
    expect(result.celShadowLayer.clipBelow).toBe(true);
    expect(result.highlightLayer.blendMode).toBe("screen");
    expect(result.highlightLayer.clipBelow).toBe(true);
    expect(result.celShadowLayer.rgba.data[(4 * size + 2) * 4 + 3]).toBeGreaterThan(0);
    expect(result.highlightLayer.rgba.data[(4 * size + 12) * 4 + 3]).toBeGreaterThan(0);
  });

  it("레이어 해상도 불일치와 비정상 재촬영 프레임 크기를 RangeError로 차단한다", () => {
    const base = makeLayer("base", "base-color", "normal", false, 8, 8, [220, 180, 160, 255]);
    const wrongShadow = makeLayer("shadow", "cel-shadow", "multiply", true, 4, 4);
    const shadow = makeLayer("shadow", "cel-shadow", "multiply", true, 8, 8);
    const highlight = makeLayer("highlight", "highlight", "screen", true, 8, 8);
    const validFrame: Serial3dReshootFrame = {
      id: "front",
      labelKo: "정면",
      width: 8,
      height: 8,
      yawDeg: 0,
      pitchDeg: 0,
      shadedRgba: new Uint8ClampedArray(8 * 8 * 4),
      lineartRgba: new Uint8ClampedArray(8 * 8 * 4),
      coverageRatio: 1,
      inkPixelCount: 0,
    };

    expect(() => apply3dRelightToColorLayers({
      baseColorLayer: base,
      celShadowLayer: wrongShadow,
      highlightLayer: highlight,
      reshootFrame: validFrame,
    })).toThrow(RangeError);

    expect(() => apply3dRelightToColorLayers({
      baseColorLayer: base,
      celShadowLayer: shadow,
      highlightLayer: highlight,
      reshootFrame: { ...validFrame, width: 0, shadedRgba: new Uint8ClampedArray(0) },
    })).toThrow(RangeError);

    expect(() => apply3dRelightToColorLayers({
      baseColorLayer: base,
      celShadowLayer: shadow,
      highlightLayer: highlight,
      reshootFrame: { ...validFrame, shadedRgba: new Uint8ClampedArray(12) },
    })).toThrow(RangeError);
  });
});
