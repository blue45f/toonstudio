import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as accelerators from "../wasm64/runtime-bridge/studio-wasm64-hotpath-accelerators";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { renderStudioBg3dLtLayers, type StudioBg3dLtRasterInput, type StudioBg3dLtRenderResult, type StudioBg3dLtRenderSettings } from "./studio-bg3d-lt-render";
import { interpolateStudioBg3dDistance, studioBg3dLtStyleHalo } from "./studio-bg3d-lt-distance-style";
import { snapshotStudioBg3dDepthProjection } from "./studio-bg3d-three-depth-projection";
import { studioBg3dDepthMeters } from "./studio-bg3d-depth-projection";

afterEach(() => vi.restoreAllMocks());

function surface(meters: number, opaque = false, height = 96): StudioBg3dLtRasterInput {
  const width = 96;
  const rgba = new Uint8Array(width * height * 4);
  const depth = new Float32Array(width * height);
  depth.fill(1);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const index = y * width + x;
    const visible = opaque || (x >= 16 && x < 80 && y >= 8 && y < height - 8);
    if (visible) {
      const gray = opaque ? 128 : x < 48 ? 120 : 230;
      rgba.set([gray, gray, gray, 255], index * 4);
      depth[index] = meters / 100;
    }
  }
  return { width, height, rgba, depth, depthProjection: { kind: "orthographic", nearMeters: 0, farMeters: 100 } };
}

function lineSettings(): StudioBg3dLtRenderSettings {
  return {
    line: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
      widthPx: 1, strength: 1, accuracy: 1, smoothing: 0, scaleAwareAccuracy: false,
      exteriorOutlineStrength: 1, depthEnabled: false, textureLineEnabled: false,
      distanceWidth: { nearPx: 4, farPx: 1, referenceMeters: 20 },
    },
    tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "none" },
  };
}

function toneSettings(): StudioBg3dLtRenderSettings {
  return {
    line: { ...lineSettings().line, enabled: false, distanceWidth: null },
    tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "screentone", type: "pattern", pattern: "line",
      frequency: 60, angleDegrees: 0, opacity: 1, distanceDensity: { nearFrequency: 120, farFrequency: 30, referenceMeters: 20 },
    },
  };
}

function pixels(result: StudioBg3dLtRenderResult, role: "main-line" | "texture-line" | "tone"): Uint8ClampedArray {
  const layer = result.layers.find((candidate) => candidate.role === role);
  if (!layer) throw new Error(`${role} 레이어 없음`);
  return layer.data;
}

function rowMass(data: Uint8ClampedArray, width: number, y: number, start: number, end: number): number {
  let sum = 0;
  for (let x = start; x < end; x++) sum += (data[(y * width + x) * 4 + 3] ?? 0) / 255;
  return sum;
}

describe("실제 카메라 깊이와 거리별 외곽선", () => {
  it.each([35, 75])("원근 카메라 FOV %s에서도 실제 전방 거리를 복원한다", (fov) => {
    const camera = new PerspectiveCamera(fov, 1.5, 0.2, 100);
    camera.position.set(3, 4, 5); camera.updateMatrixWorld();
    const projection = snapshotStudioBg3dDepthProjection(camera);
    if (!projection) throw new Error("깊이 카메라 정보 없음");
    for (const meters of [0.2, 1, 8, 20, 90]) {
      const world = new Vector3(0.03, 0.02, -meters).applyMatrix4(camera.matrixWorld);
      const ndc = world.project(camera);
      expect(studioBg3dDepthMeters((ndc.z + 1) / 2, projection)).toBeCloseTo(meters, 8);
    }
  });

  it("직교 카메라는 투영 확대와 무관하게 깊이를 복원하고 기준 거리 이후 값을 고정한다", () => {
    const camera = new OrthographicCamera(-2, 2, 2, -2, 0, 80);
    camera.zoom = 3; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const projection = snapshotStudioBg3dDepthProjection(camera);
    if (!projection) throw new Error("깊이 카메라 정보 없음");
    const depth = (new Vector3(0, 0, -23).project(camera).z + 1) / 2;
    expect(studioBg3dDepthMeters(depth, projection)).toBeCloseTo(23, 8);
    expect([0, 10, 20, 100].map((meters) => interpolateStudioBg3dDistance(4, 1, meters, 20))).toEqual([4, 2.5, 1, 1]);
  });

  it.each(["orthographic", "perspective"] as const)("%s: far와 무관하게 5m/10m 단차의 앞면에만 한 줄을 그린다", (kind) => {
    const width = 41;
    const height = 21;
    const rgba = new Uint8Array(width * height * 4).fill(255);
    const settings = lineSettings();
    const line = { ...settings.line, depthEnabled: true, depthStrength: 1, depthOutlineOnly: true,
      hiddenLineRemoval: true, exteriorOutlineStrength: 0, distanceWidth: null };
    for (const far of [20, 1000]) {
      const camera = kind === "orthographic" ? new OrthographicCamera(-1, 1, 1, -1, 0.1, far)
        : new PerspectiveCamera(50, 1, 0.1, far);
      const depthProjection = snapshotStudioBg3dDepthProjection(camera);
      if (!depthProjection) throw new Error("깊이 카메라 정보 없음");
      const device = (z: number) => (new Vector3(0, 0, -z).project(camera).z + 1) / 2;
      const front = device(5);
      const back = device(10);
      const depth = Float32Array.from({ length: width * height }, (_, i) => i % width < 20 ? front : back);
      const result = renderStudioBg3dLtLayers({ width, height, rgba, depth, depthProjection }, { ...settings, line });
      const data = pixels(result, "main-line");
      expect(data[(10 * width + 19) * 4 + 3]).toBe(255);
      expect(rowMass(data, width, 10, 0, width)).toBe(1);
    }
  });

  it("전경 외곽선은 가까울수록 굵고 내부 명암선의 픽셀 폭은 바꾸지 않는다", () => {
    const settings = lineSettings();
    const near = pixels(renderStudioBg3dLtLayers(surface(1), settings), "main-line");
    const far = pixels(renderStudioBg3dLtLayers(surface(20), settings), "main-line");
    const beyond = pixels(renderStudioBg3dLtLayers(surface(60), settings), "main-line");
    expect(rowMass(near, 96, 48, 16, 32)).toBeCloseTo(3.85, 1);
    expect(rowMass(far, 96, 48, 16, 32)).toBeCloseTo(1, 1);
    expect(rowMass(beyond, 96, 48, 16, 32)).toBeCloseTo(1, 1);
    expect(rowMass(near, 96, 48, 40, 56)).toBeCloseTo(rowMass(far, 96, 48, 40, 56), 8);
    expect(rowMass(near, 96, 48, 40, 56)).toBeGreaterThan(0.7);
  });

  it("해상도 기준은 실제 출력 높이를 쓰며 타일 로컬 높이로 선을 축소하지 않는다", () => {
    const raster = surface(20, false, 256);
    const fixed = lineSettings();
    const reference = { ...fixed, line: { ...fixed.line, widthReferenceHeight: 64 } };
    const fixedPixels = pixels(renderStudioBg3dLtLayers(raster, fixed), "main-line");
    const scaledPixels = pixels(renderStudioBg3dLtLayers(raster, reference), "main-line");
    expect(rowMass(fixedPixels, 96, 128, 16, 32)).toBeCloseTo(1, 1);
    expect(rowMass(scaledPixels, 96, 128, 16, 32)).toBeCloseTo(4, 1);
    expect(studioBg3dLtStyleHalo({ widthPx: 8, widthReferenceHeight: 64 }, 4096)).toBeGreaterThanOrEqual(512);
    expect(studioBg3dLtStyleHalo({ widthPx: 2, widthReferenceHeight: 64 }, 4096)).toBeGreaterThanOrEqual(165);
    expect(studioBg3dLtStyleHalo(fixed.line, 4096)).toBe(12);
  });

  it("거리 정보 없는 깊이 패스나 잘못된 투영 메타데이터로 효과를 흉내 내지 않는다", () => {
    const source = surface(2);
    expect(() => renderStudioBg3dLtLayers({ width: source.width, height: source.height, rgba: source.rgba, depth: source.depth }, lineSettings()))
      .toThrow("실제 카메라 거리");
    expect(() => renderStudioBg3dLtLayers({ ...source, depthProjection: { kind: "perspective", nearMeters: 0, farMeters: 10 } }, lineSettings()))
      .toThrow("깊이 카메라");
    const tone = toneSettings();
    expect(() => renderStudioBg3dLtLayers({ width: source.width, height: source.height, rgba: source.rgba }, tone)).toThrow("실제 카메라 거리");
    const linearDepth = new Float32Array(source.width * source.height).fill(0.5);
    linearDepth[10] = Number.NaN;
    expect(() => renderStudioBg3dLtLayers({ width: source.width, height: source.height, rgba: source.rgba,
      linearDepth, linearDepthNearMeters: 0, linearDepthFarMeters: 100 }, tone)).toThrow("실제 카메라 거리");
  });

  it("거리 외곽선 값만 바꿔도 내부 법선 모서리와 세부 질감선은 같은 바이트를 유지한다", () => {
    const source = surface(10, true);
    const normalRgba = new Uint8Array(source.rgba.length);
    for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
      const offset = (y * source.width + x) * 4;
      const gray = x % 3 === 0 ? 130 : 120;
      source.rgba.set([gray, gray, gray, 255], offset);
      normalRgba.set(y < 48 ? [128, 128, 255, 255] : [255, 128, 128, 255], offset);
    }
    const settings = lineSettings();
    const first = { ...settings, line: { ...settings.line, depthEnabled: true, depthOutlineOnly: false,
      textureLineEnabled: true, textureLineStrength: 1, creaseAngleDegrees: 0 } };
    const second = { ...first, line: { ...first.line, distanceWidth: { nearPx: 8, farPx: 0.25, referenceMeters: 70 } } };
    const a = renderStudioBg3dLtLayers({ ...source, normalRgba }, first);
    const b = renderStudioBg3dLtLayers({ ...source, normalRgba }, second);
    expect(pixels(a, "texture-line").some((value) => value > 0)).toBe(true);
    expect(pixels(a, "main-line").some((value) => value > 0)).toBe(true);
    expect(a).toEqual(b);
  });

  it("직교·투명 입력은 해당 정보를 받지 않는 WASM 선화로 대체하지 않는다", () => {
    const gbuffer = vi.spyOn(accelerators, "tryWasmExtractLtLineartFromGbuffer").mockReturnValue(null);
    const hairline = vi.spyOn(accelerators, "tryWasmHairlineDarkRidgeBinarizeU8").mockReturnValue(null);
    const settings = lineSettings();
    const options = { ...settings, useWasmAcceleratedPasses: true, line: { ...settings.line,
      distanceWidth: null, depthEnabled: true, textureLineEnabled: true, textureLineStrength: 1 } };
    const source = surface(10, true);
    const normalRgba = new Uint8Array(source.rgba.length).fill(255);
    renderStudioBg3dLtLayers({ ...source, normalRgba }, options);
    const perspective = { ...source, normalRgba,
      depthProjection: { kind: "perspective" as const, nearMeters: 0.1, farMeters: 100 } };
    const rgba = perspective.rgba.slice();
    rgba[3] = 0;
    renderStudioBg3dLtLayers({ ...perspective, rgba }, options);
    expect(gbuffer).not.toHaveBeenCalled();
    expect(hairline).not.toHaveBeenCalled();
    renderStudioBg3dLtLayers(perspective, options);
    expect(gbuffer).toHaveBeenCalledTimes(1);
    expect(hairline).toHaveBeenCalledTimes(1);
  });

  it("화면 기준 폭에서 빈 질감선을 예전 WASM의 고정 폭 결과로 교체하지 않는다", () => {
    const source = { ...surface(10, true),
      depthProjection: { kind: "perspective" as const, nearMeters: 0.1, farMeters: 100 } };
    const hairline = vi.spyOn(accelerators, "tryWasmHairlineDarkRidgeBinarizeU8")
      .mockReturnValue(new Uint8Array(source.width * source.height).fill(1));
    const settings = lineSettings();
    const rendered = renderStudioBg3dLtLayers(source, { ...settings, useWasmAcceleratedPasses: true,
      line: { ...settings.line, distanceWidth: null, widthReferenceHeight: 640, textureLineEnabled: true, textureLineStrength: 1 } });
    expect(hairline).not.toHaveBeenCalled();
    expect(rendered.layers).toHaveLength(0);
  });
});

describe("거리 톤의 실제 LT 픽셀", () => {
  it("높은 근거리 밀도는 더 촘촘하며 기준 거리 밖에서는 같은 패턴을 유지한다", () => {
    const settings = toneSettings();
    const near = pixels(renderStudioBg3dLtLayers(surface(0, true), settings), "tone");
    const far = pixels(renderStudioBg3dLtLayers(surface(20, true), settings), "tone");
    const beyond = pixels(renderStudioBg3dLtLayers(surface(80, true), settings), "tone");
    const changes = (data: Uint8ClampedArray) => {
      let count = 0;
      for (let y = 1; y < 96; y++) if (((data[(y * 96 + 40) * 4 + 3] ?? 0) > 127) !== ((data[((y - 1) * 96 + 40) * 4 + 3] ?? 0) > 127)) count++;
      return count;
    };
    expect(changes(near)).toBeGreaterThan(changes(far) * 3);
    expect(far).toEqual(beyond);
  });

  it("회전·물결은 패턴 픽셀을 바꾸고 진하기만 낮추면 위치는 유지된다", () => {
    const raster = surface(10, true);
    const settings = toneSettings();
    const original = pixels(renderStudioBg3dLtLayers(raster, settings), "tone");
    const rotated = pixels(renderStudioBg3dLtLayers(raster, { ...settings, tone: { ...settings.tone, angleDegrees: 37 } }), "tone");
    const waved = pixels(renderStudioBg3dLtLayers(raster, { ...settings, tone: { ...settings.tone, waveAmount: 0.7 } }), "tone");
    const faint = pixels(renderStudioBg3dLtLayers(raster, { ...settings, tone: { ...settings.tone, inkStrength: 0.5 } }), "tone");
    expect(original).not.toEqual(rotated); expect(original).not.toEqual(waved);
    for (let index = 3; index < original.length; index += 4) expect(Math.abs((faint[index] ?? 0) - (original[index] ?? 0) / 2)).toBeLessThanOrEqual(1);
    expect(renderStudioBg3dLtLayers(raster, { ...settings, tone: { ...settings.tone, inkStrength: 0 } }).layers).toHaveLength(0);
  });
});
