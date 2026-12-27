// @vitest-environment jsdom
import { act, createRoot, extend, getRootState } from "@react-three/fiber";
import { AmbientLight, DirectionalLight, Group, HemisphereLight, Scene } from "three";
import { afterEach, expect, it, vi } from "vitest";

import { StudioVrmViewportLighting } from "./StudioVrmLighting";

extend({ AmbientLight, DirectionalLight, Group, HemisphereLight });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("다른 편집 도구를 갱신해도 같은 조명은 프레임을 예약하지 않고 색온도 변경은 즉시 반영한다", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  const canvas = document.createElement("canvas"), scene = new Scene();
  const root = createRoot(canvas), noop = () => undefined;
  const gl = {
    domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop,
    xr: { addEventListener: noop, removeEventListener: noop, isPresenting: false },
  };
  await root.configure({ scene, gl, frameloop: "demand", dpr: 1, size: { width: 375, height: 480, top: 0, left: 0 } });
  const lighting = { intensity: 1.2, directionDeg: 45, colorTemp: 0.5 };
  const show = async (settings = lighting) => {
    await act(async () => { root.render(<StudioVrmViewportLighting tone="studio" lighting={settings} />); });
  };
  try {
    await show();
    const light = scene.children.find(child => child instanceof DirectionalLight && child.castShadow);
    if (!(light instanceof DirectionalLight)) throw new Error("주광이 없습니다.");
    const state = getRootState(light);
    if (!state) throw new Error("조명 렌더 상태가 없습니다.");
    state.advance(0);
    const color = light.color.clone();
    expect(state.internal.frames).toBe(0);
    await show();
    expect(state.internal.frames).toBe(0);
    expect(light.color.equals(color)).toBe(true);
    await show({ ...lighting, colorTemp: 1 });
    expect(state.internal.frames).toBe(1);
    expect(light.color.b).toBeLessThan(color.b);
  } finally {
    await act(async () => { root.unmount(); });
  }
});
