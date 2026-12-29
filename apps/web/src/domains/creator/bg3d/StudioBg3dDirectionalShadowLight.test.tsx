// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import {
  configureStudioBg3dDemandShadows,
  markStudioBg3dShadowMapDirty,
  prepareStudioBg3dViewShadowMap,
} from "./studio-bg3d-shadow-dirty";
import { StudioBg3dDirectionalShadowLight } from "./StudioBg3dDirectionalShadowLight";

import type { StudioBg3dDirectionalShadowFit } from "./studio-bg3d-shadow-frustum";

const mockRenderer = vi.hoisted(() => ({
  gl: { shadowMap: { autoUpdate: false, needsUpdate: false, enabled: true } },
  invalidate: vi.fn(),
}));

vi.mock("@react-three/fiber", () => ({
  useThree: (selector: (state: typeof mockRenderer) => unknown) => selector(mockRenderer),
}));

function createFit(mapSize = 1024, bias = -0.0004): StudioBg3dDirectionalShadowFit {
  return {
    position: [4, 8, 6],
    target: [0, 0, 0],
    cameraUp: [0, 1, 0],
    left: -5,
    right: 5,
    top: 5,
    bottom: -5,
    near: 1,
    far: 20,
    bias,
    normalBias: 0.02,
    mapSize,
    worldUnitsPerTexel: 10 / mapSize,
    source: "scene",
    clamped: false,
  };
}

/**
 * 실제 R3F prop 적용 순서를 모사한다: 만약 JSX `shadow-*` prop이 남아 있다면
 * `useLayoutEffect` 실행 전에 `light.shadow`에 먼저 기록되도록 감시한다.
 */
function setupMockDirectionalLight(initialMapSize = 512) {
  let createdLight: THREE.DirectionalLight | null = null;
  const origCreate = document.createElement.bind(document);
  const leakedShadowProps: string[] = [];
  const createSpy = vi.spyOn(document, "createElement").mockImplementation((tag: string, options?: ElementCreationOptions) => {
    if (tag === "directionalLight") {
      const el = origCreate("div") as unknown as HTMLDivElement & {
        position: THREE.Vector3;
        intensity: number;
        target: THREE.Object3D;
        updateMatrixWorld: () => void;
        shadow: THREE.DirectionalLightShadow;
      };
      const light = new THREE.DirectionalLight();
      light.shadow.mapSize.set(initialMapSize, initialMapSize);
      createdLight = light;
      vi.spyOn(light.shadow.camera, "updateProjectionMatrix");
      vi.spyOn(light.shadow.mapSize, "set");
      const origSetAttr = el.setAttribute.bind(el);
      el.setAttribute = (name: string, value: string) => {
        if (name.startsWith("shadow-")) leakedShadowProps.push(name);
        return origSetAttr(name, value);
      };
      el.position = light.position;
      el.intensity = light.intensity;
      el.target = light.target;
      el.updateMatrixWorld = light.updateMatrixWorld.bind(light);
      el.shadow = light.shadow;
      return el as unknown as HTMLElement;
    }
    return origCreate(tag, options);
  });
  return {
    getLight: () => createdLight!,
    leakedShadowProps,
    restore: () => createSpy.mockRestore(),
  };
}

afterEach(() => {
  cleanup();
  mockRenderer.gl.shadowMap.autoUpdate = false;
  mockRenderer.gl.shadowMap.needsUpdate = false;
  mockRenderer.gl.shadowMap.enabled = true;
  mockRenderer.invalidate.mockClear();
  vi.restoreAllMocks();
});

describe("StudioBg3dDirectionalShadowLight", () => {
  it("never passes shadow-* JSX props and skips shadow camera mutation when castShadow is false", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const harness = setupMockDirectionalLight(512);
    try {
      render(
        <StudioBg3dDirectionalShadowLight
          fit={createFit(2048, -0.001)}
          castShadow={false}
          color="#ffffff"
          intensity={0.5}
          radius={1.25}
        />,
      );
      const light = harness.getLight();
      expect(harness.leakedShadowProps).toEqual([]);
      expect(light.shadow.camera.updateProjectionMatrix).not.toHaveBeenCalled();
      expect(light.shadow.mapSize.set).not.toHaveBeenCalled();
      expect(light.shadow.mapSize.x).toBe(512);
      expect(light.shadow.bias).toBe(0);
      expect(light.shadow.normalBias).toBe(0);
      expect(light.shadow.radius).toBe(1);
      expect(light.shadow.needsUpdate).toBe(false);
      expect(mockRenderer.gl.shadowMap.needsUpdate).toBe(false);
    } finally {
      harness.restore();
      errorSpy.mockRestore();
    }
  });

  it("handles castShadow true -> false -> true and 1024 -> 2048 resize with stale map disposal", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const harness = setupMockDirectionalLight(1024);
    try {
      const { rerender } = render(
        <StudioBg3dDirectionalShadowLight
          fit={createFit(1024, -0.0004)}
          castShadow
          color="#ffffff"
          intensity={1.1}
          radius={1.5}
        />,
      );

      const light = harness.getLight();
      expect(harness.leakedShadowProps).toEqual([]);
      expect(light.shadow.mapSize.set).not.toHaveBeenCalled();
      expect(light.shadow.needsUpdate).toBe(true);
      expect(mockRenderer.gl.shadowMap.needsUpdate).toBe(true);

      const staleMap = { dispose: vi.fn() } as unknown as THREE.RenderTarget;
      const staleMapPass = { dispose: vi.fn() } as unknown as THREE.RenderTarget;
      light.shadow.map = staleMap;
      light.shadow.mapPass = staleMapPass;
      light.shadow.needsUpdate = false;
      mockRenderer.gl.shadowMap.needsUpdate = false;

      // true -> false: shadow 속성 변경 없이 렌더러 dirty만 표시해 이전 그림자를 지운다.
      rerender(
        <StudioBg3dDirectionalShadowLight
          fit={createFit(1024, -0.002)}
          castShadow={false}
          color="#ffffff"
          intensity={1.1}
          radius={2.5}
        />,
      );
      expect(light.shadow.bias).toBe(-0.0004);
      expect(light.shadow.radius).toBe(1.5);
      expect(light.shadow.needsUpdate).toBe(false);
      expect(staleMap.dispose).not.toHaveBeenCalled();
      expect(mockRenderer.gl.shadowMap.needsUpdate).toBe(true);

      // false -> true (동일 1024): 불필요한 mapSize.set/dispose 없이 다시 활성화한다.
      mockRenderer.gl.shadowMap.needsUpdate = false;
      rerender(
        <StudioBg3dDirectionalShadowLight
          fit={createFit(1024, -0.0004)}
          castShadow
          color="#ffffff"
          intensity={1.1}
          radius={1.5}
        />,
      );
      expect(staleMap.dispose).not.toHaveBeenCalled();
      expect(light.shadow.mapSize.set).not.toHaveBeenCalled();
      expect(light.shadow.needsUpdate).toBe(true);
      expect(mockRenderer.gl.shadowMap.needsUpdate).toBe(true);

      // 1024 -> 2048 리사이즈: 기존 map/mapPass를 해제하고 새 해상도로 재할당한다.
      mockRenderer.gl.shadowMap.needsUpdate = false;
      rerender(
        <StudioBg3dDirectionalShadowLight
          fit={createFit(2048, -0.0004)}
          castShadow
          color="#ffffff"
          intensity={1.1}
          radius={1.5}
        />,
      );
      expect(staleMap.dispose).toHaveBeenCalledTimes(1);
      expect(staleMapPass.dispose).toHaveBeenCalledTimes(1);
      expect(light.shadow.map).toBeNull();
      expect(light.shadow.mapPass).toBeNull();
      expect(light.shadow.mapSize.set).toHaveBeenCalledExactlyOnceWith(2048, 2048);
      expect(mockRenderer.gl.shadowMap.needsUpdate).toBe(true);
    } finally {
      harness.restore();
      errorSpy.mockRestore();
    }
  });
});

describe("studio-bg3d-shadow-dirty", () => {
  it("disables autoUpdate, marks initial and context-restore bakes, and tolerates missing shadowMap", () => {
    expect(markStudioBg3dShadowMapDirty(null)).toBe(false);
    expect(markStudioBg3dShadowMapDirty({})).toBe(false);

    const canvas = document.createElement("canvas");
    const renderer = {
      shadowMap: { autoUpdate: true, needsUpdate: false },
      domElement: canvas,
    };

    const cleanup = configureStudioBg3dDemandShadows(renderer);
    expect(renderer.shadowMap.autoUpdate).toBe(false);
    expect(renderer.shadowMap.needsUpdate).toBe(true);

    renderer.shadowMap.needsUpdate = false;
    act(() => {
      canvas.dispatchEvent(new Event("webglcontextrestored"));
    });
    expect(renderer.shadowMap.needsUpdate).toBe(true);

    cleanup?.();
    renderer.shadowMap.needsUpdate = false;
    act(() => {
      canvas.dispatchEvent(new Event("webglcontextrestored"));
    });
    expect(renderer.shadowMap.needsUpdate).toBe(false);
  });

  it("bakes each of 4 Quad View scenes once per dirty generation and skips camera-only rerenders", () => {
    const renderer = { shadowMap: { autoUpdate: false, needsUpdate: false, enabled: true } };
    const views = [new THREE.Scene(), new THREE.Scene(), new THREE.Scene(), new THREE.Scene()];

    configureStudioBg3dDemandShadows(renderer);
    const bakedOnInitial = views.map((scene) => {
      const baked = prepareStudioBg3dViewShadowMap(renderer, scene);
      // WebGLRenderer.render 소비 동작 모사
      renderer.shadowMap.needsUpdate = false;
      return baked;
    });
    expect(bakedOnInitial).toEqual([true, true, true, true]);

    // 카메라만 움직인 다음 프레임: 4개 장면 모두 재베이킹 생략
    const bakedOnCameraMove = views.map((scene) => prepareStudioBg3dViewShadowMap(renderer, scene));
    expect(bakedOnCameraMove).toEqual([false, false, false, false]);
    expect(renderer.shadowMap.needsUpdate).toBe(false);

    // 장면 변경 세대 증가: 4개 장면 모두 다시 1회씩 베이킹
    markStudioBg3dShadowMapDirty(renderer);
    const bakedAfterDirty = views.map((scene) => {
      const baked = prepareStudioBg3dViewShadowMap(renderer, scene);
      renderer.shadowMap.needsUpdate = false;
      return baked;
    });
    expect(bakedAfterDirty).toEqual([true, true, true, true]);

    // shadowMap.enabled === false일 때는 베이킹 세대를 소비하지 않는다.
    renderer.shadowMap.enabled = false;
    markStudioBg3dShadowMapDirty(renderer);
    expect(prepareStudioBg3dViewShadowMap(renderer, views[0])).toBe(false);
    renderer.shadowMap.enabled = true;
    expect(prepareStudioBg3dViewShadowMap(renderer, views[0])).toBe(true);
  });
});
