import { describe, expect, it } from "vitest";

import {
  BG3D_REF_CAMERA_TTL_MS,
  consumeBg3dCameraHandoff,
  describePerspectiveEstimateKo,
  estimateBackgroundCameraPerspective,
  parseBackgroundPerspectiveEstimate,
  stageBg3dCameraHandoff,
} from "./reverse-perspective-estimator";

const SAMPLE_UUID = "223e4567-e89b-42d3-a456-426614174000";

function makeBlankCanvas(width: number, height: number, fill = 245): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = fill;
    rgba[i * 4 + 1] = fill;
    rgba[i * 4 + 2] = fill;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

function drawLine(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness = 2,
): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const cx = Math.round(x0 + (x1 - x0) * t);
    const cy = Math.round(y0 + (y1 - y0) * t);
    for (let dy = -thickness; dy <= thickness; dy += 1) {
      for (let dx = -thickness; dx <= thickness; dx += 1) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || px >= width || py < 0 || py >= height) continue;
        const idx = (py * width + px) * 4;
        rgba[idx] = 15;
        rgba[idx + 1] = 15;
        rgba[idx + 2] = 15;
        rgba[idx + 3] = 255;
      }
    }
  }
}

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(k) { return map.get(k) ?? null; },
    key(i) { return [...map.keys()][i] ?? null; },
    removeItem(k) { map.delete(k); },
    setItem(k, v) { map.set(k, v); },
  };
}

describe("reverse-perspective-estimator", () => {
  it("중앙 소실점 1점 투시 복도 래스터를 eye-level one-point 로 추정한다", () => {
    const w = 160;
    const h = 120;
    const rgba = makeBlankCanvas(w, h);
    const vx = w * 0.5;
    const vy = h * 0.5;
    // 중앙 소실점으로 모이는 8개의 복도 투시선
    for (const [ex, ey] of [
      [0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1],
      [0, 26], [w - 1, 26], [0, h - 26], [w - 1, h - 26],
    ] as const) {
      drawLine(rgba, w, h, ex, ey, vx, vy, 1);
    }

    const estimate = estimateBackgroundCameraPerspective(rgba, w, h);
    expect(estimate.perspectiveKind).toBe("one-point");
    expect(estimate.horizonYRatio).toBeGreaterThan(0.38);
    expect(estimate.horizonYRatio).toBeLessThan(0.62);
    expect(estimate.angleId).toBe("eye-level");
    expect(estimate.confidence).toBeGreaterThan(0.45);
    expect(describePerspectiveEstimateKo(estimate)).toContain("1점 투시");
  });

  it("상단 수평선 하이앵글과 하단 수평선 로우앵글의 pitchDeg 부호와 angleId 를 구분한다", () => {
    const w = 160;
    const h = 120;

    // 하이앵글: 수평선이 화면 위쪽(y = 0.16 * h)
    const highRgba = makeBlankCanvas(w, h);
    for (const [ex, ey] of [
      [0, h - 1], [w - 1, h - 1], [20, h - 1], [w - 20, h - 1],
      [0, h * 0.65], [w - 1, h * 0.65],
    ] as const) {
      drawLine(highRgba, w, h, ex, ey, w * 0.5, h * 0.16, 1);
    }
    const highEst = estimateBackgroundCameraPerspective(highRgba, w, h);
    expect(highEst.horizonYRatio).toBeLessThan(0.32);
    expect(highEst.pitchDeg).toBeGreaterThan(10);
    expect(["high", "birds-eye"]).toContain(highEst.angleId);

    // 로우앵글: 수평선이 화면 아래쪽(y = 0.84 * h)
    const lowRgba = makeBlankCanvas(w, h);
    for (const [ex, ey] of [
      [0, 0], [w - 1, 0], [20, 0], [w - 20, 0],
      [0, h * 0.35], [w - 1, h * 0.35],
    ] as const) {
      drawLine(lowRgba, w, h, ex, ey, w * 0.5, h * 0.84, 1);
    }
    const lowEst = estimateBackgroundCameraPerspective(lowRgba, w, h);
    expect(lowEst.horizonYRatio).toBeGreaterThan(0.68);
    expect(lowEst.pitchDeg).toBeLessThan(-10);
    expect(["low", "worms-eye"]).toContain(lowEst.angleId);
  });

  it("좌우 양쪽 외부 소실점이 뚜렷한 2점 투시 구도를 two-point 로 판정한다", () => {
    const w = 160;
    const h = 120;
    const rgba = makeBlankCanvas(w, h);
    const hy = h * 0.5;
    const leftVpX = -w * 0.25;
    const rightVpX = w * 1.25;

    // 좌측 소실점으로 모이는 우측 벽면 투시선들
    for (const y of [10, 28, 46, 74, 92, 110]) {
      drawLine(rgba, w, h, w * 0.55, y, leftVpX, hy, 1);
    }
    // 우측 소실점으로 모이는 좌측 벽면 투시선들
    for (const y of [10, 28, 46, 74, 92, 110]) {
      drawLine(rgba, w, h, w * 0.45, y, rightVpX, hy, 1);
    }

    const estimate = estimateBackgroundCameraPerspective(rgba, w, h);
    expect(estimate.perspectiveKind).toBe("two-point");
    expect(estimate.confidence).toBeGreaterThan(0.4);
  });

  it("좌우 수직선이 위로 강하게 수렴하는 3점 투시 구도를 three-point 로 판정한다", () => {
    const w = 160;
    const h = 120;
    const rgba = makeBlankCanvas(w, h);
    // 좌측 건물 기둥(오른쪽 위로 기울어짐)
    drawLine(rgba, w, h, 18, h - 4, 34, 8, 1);
    drawLine(rgba, w, h, 36, h - 4, 48, 8, 1);
    drawLine(rgba, w, h, 52, h - 4, 60, 8, 1);
    // 우측 건물 기둥(왼쪽 위로 기울어짐)
    drawLine(rgba, w, h, w - 18, h - 4, w - 34, 8, 1);
    drawLine(rgba, w, h, w - 36, h - 4, w - 48, 8, 1);
    drawLine(rgba, w, h, w - 52, h - 4, w - 60, 8, 1);
    // 바닥 대각선 투시선
    drawLine(rgba, w, h, 10, h - 10, w * 0.5, h * 0.82, 1);
    drawLine(rgba, w, h, w - 10, h - 10, w * 0.5, h * 0.82, 1);

    const estimate = estimateBackgroundCameraPerspective(rgba, w, h);
    expect(estimate.perspectiveKind).toBe("three-point");
    expect(estimate.fovDegrees).toBeGreaterThanOrEqual(46);
  });

  it("단색 이미지는 낮은 신뢰도의 eye-level 기본값을 반환한다", () => {
    const blank = makeBlankCanvas(64, 64, 200);
    const estimate = estimateBackgroundCameraPerspective(blank, 64, 64);
    expect(estimate.confidence).toBeLessThan(0.25);
    expect(estimate.angleId).toBe("eye-level");
    expect(estimate.lensId).toBe("standard");
  });

  it("stageBg3dCameraHandoff / consumeBg3dCameraHandoff 는 단일 소비 및 5분 TTL 만료를 보장한다", () => {
    const storage = makeStorage();
    const estimate = parseBackgroundPerspectiveEstimate({
      perspectiveKind: "two-point",
      horizonYRatio: 0.42,
      pitchDeg: 18,
      angleId: "high",
      fovDegrees: 44,
      lensId: "standard",
      confidence: 0.81,
    })!;

    const staged = stageBg3dCameraHandoff(storage, {
      labelKo: "학교 복도",
      estimate,
      projectId: "proj-9",
      now: () => 20_000,
      generateId: () => SAMPLE_UUID,
    });
    expect(staged.href).toBe(`/studio/bg3d?project=proj-9&refCamera=${SAMPLE_UUID}`);
    expect(staged.expiresAt).toBe(20_000 + BG3D_REF_CAMERA_TTL_MS);

    const first = consumeBg3dCameraHandoff(storage, SAMPLE_UUID, 20_500);
    expect(first?.labelKo).toBe("학교 복도");
    expect(first?.estimate.fovDegrees).toBe(44);
    // 단일 소비 검증
    expect(consumeBg3dCameraHandoff(storage, SAMPLE_UUID, 20_600)).toBeNull();

    // 만료 검증
    stageBg3dCameraHandoff(storage, {
      labelKo: "만료 테스트",
      estimate,
      now: () => 20_000,
      generateId: () => SAMPLE_UUID,
    });
    expect(consumeBg3dCameraHandoff(storage, SAMPLE_UUID, 20_000 + BG3D_REF_CAMERA_TTL_MS)).toBeNull();
    expect(storage.length).toBe(0);
  });
});
