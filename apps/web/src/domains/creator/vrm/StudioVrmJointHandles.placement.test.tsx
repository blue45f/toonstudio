// @vitest-environment jsdom
/** 뷰포트는 바뀐 것이 있을 때만 한 장씩 그린다. 그때도 핸들 단추가 관절 위에 서는지 실제 렌더 루프로 잰다. 그리는 장치만 가짜다. */
import { act, createRoot, extend } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { createStudio3dPointerEvents } from "../scene-3d/studio-3d-pointer-events";

import { StudioVrmJointHandles } from "./StudioVrmJointHandles";

import type { VRMHumanBoneName } from "@pixiv/three-vrm";

extend({ Group });
const SIZE = 400;
const noop = () => undefined;
const teardown: (() => Promise<void>)[] = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
});
afterEach(async () => {
  for (const run of teardown.splice(0)) await run();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function fixture() {
  const viewport = document.createElement("div");
  const canvas = document.createElement("canvas");
  viewport.append(canvas);
  document.body.append(viewport);
  const root = createRoot(canvas);
  await root.configure({
    gl: {
      domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, getPixelRatio: () => 1,
      xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
    } as never,
    events: createStudio3dPointerEvents, frameloop: "demand", dpr: 1, size: { width: SIZE, height: SIZE, top: 0, left: 0 },
    camera: { position: [0, 1, 3], fov: 50 },
    onCreated: ({ events }) => { events.connect?.(viewport); },
  });
  const vrm = createAuthoringPoseVrm();
  let store: ReturnType<typeof root.render> | null = null;
  /** 요청된 그림을 모두 그릴 때까지 기다린다. */
  const settle = () => act(async () => { vi.advanceTimersByTime(500); });
  const show = async (visible: boolean) => {
    await act(async () => { store = root.render(<StudioVrmJointHandles vrm={vrm} visible={visible} />); });
    await settle();
  };
  teardown.push(async () => { await act(async () => { root.unmount(); }); viewport.remove(); });
  /** 핸들마다 단추가 관절에서 벗어난 거리(px) */
  const misplaced = () => [...viewport.querySelectorAll<HTMLButtonElement>("button[data-bone]")].map((button) => {
    const [x, y] = /translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/u.exec(button.parentElement!.parentElement!.style.transform)!.slice(1).map(Number);
    const joint = vrm.humanoid.getNormalizedBoneNode(button.dataset.bone as VRMHumanBoneName)!.getWorldPosition(new Vector3()).project(store!.getState().camera);
    return Math.hypot(x! - (joint.x + 1) * SIZE / 2, y! - (1 - joint.y) * SIZE / 2);
  });
  return { misplaced, settle, show, vrm, invalidate: () => { store!.getState().invalidate(); } };
}

it("다른 탭에 갔다 돌아와도 핸들이 관절 위에 선다", async () => {
  const f = await fixture();
  await f.show(true);
  await f.show(false);
  await f.show(true);
  expect(f.misplaced().length).toBeGreaterThan(10);
  expect(Math.max(...f.misplaced())).toBeLessThan(0.5);
});

it("한 장만 다시 그려도 핸들이 옮겨 간 몸을 따라간다", async () => {
  const f = await fixture();
  await f.show(true);
  f.vrm.scene.position.y += 0.3;
  f.invalidate();
  await f.settle();
  expect(Math.max(...f.misplaced())).toBeLessThan(0.5);
});
