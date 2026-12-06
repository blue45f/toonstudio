import { describe, expect, it } from "vitest";

import {
  CENTER_CAMERA_FOCUS_POINT,
  MOTION_CAMERA_FOCUS_PRESETS,
  applyFocusPointToTransform,
  clampCameraFocusPoint,
  detectActiveCameraFocusPreset,
  hasCustomCameraFocus,
  resolveCutFocusEndpoints,
} from "./motion-webtoon-camera-focus";

describe("motion-webtoon-camera-focus", () => {
  it("기본 중앙 좌표 판별과 [0..1] 정규화 클램핑이 정확하다", () => {
    expect(clampCameraFocusPoint(undefined)).toEqual(CENTER_CAMERA_FOCUS_POINT);
    expect(clampCameraFocusPoint({ x: -0.4, y: 1.8 })).toEqual({ x: 0, y: 1 });
    expect(hasCustomCameraFocus({})).toBe(false);
    expect(
      hasCustomCameraFocus({
        focusStart: { x: 0.5, y: 0.5 },
        focusEnd: { x: 0.5, y: 0.5 },
      }),
    ).toBe(false);
    expect(
      hasCustomCameraFocus({
        focusStart: { x: 0.36, y: 0.28 },
        focusEnd: { x: 0.64, y: 0.72 },
      }),
    ).toBe(true);
  });

  it("프리셋 매칭과 오버스캔 무여백 경계 보정(applyFocusPointToTransform)을 보장한다", () => {
    expect(MOTION_CAMERA_FOCUS_PRESETS).toHaveLength(4);
    expect(
      detectActiveCameraFocusPreset({
        focusStart: { x: 0.36, y: 0.28 },
        focusEnd: { x: 0.64, y: 0.72 },
      }),
    ).toBe("face-to-bubble");

    const { start, end } = resolveCutFocusEndpoints({
      focusStart: { x: 0.2, y: 0.25 },
      focusEnd: { x: 0.8, y: 0.75 },
    });

    // 좌상단(0.2, 0.25)을 화면 중앙으로 당기려면 이미지는 우하단(+x, +y)으로 이동하되 검은 여백 노출 한계 이하로 유지된다.
    const startTx = applyFocusPointToTransform({ x: 0, y: 0, scale: 1 }, start);
    expect(startTx.x).toBeGreaterThan(0);
    expect(startTx.y).toBeGreaterThan(0);
    expect(startTx.scale).toBeGreaterThan(1);
    const maxStartBleed = ((startTx.scale - 1) / 2) * 100 + 1e-6;
    expect(Math.abs(startTx.x)).toBeLessThanOrEqual(maxStartBleed);
    expect(Math.abs(startTx.y)).toBeLessThanOrEqual(maxStartBleed);

    // 우하단(0.8, 0.75)은 좌상단(-x, -y)으로 이동한다.
    const endTx = applyFocusPointToTransform({ x: 0, y: 0, scale: 1.18 }, end);
    expect(endTx.x).toBeLessThan(0);
    expect(endTx.y).toBeLessThan(0);
    const maxEndBleed = ((endTx.scale - 1) / 2) * 100 + 1e-6;
    expect(Math.abs(endTx.x)).toBeLessThanOrEqual(maxEndBleed);
    expect(Math.abs(endTx.y)).toBeLessThanOrEqual(maxEndBleed);
  });
});
