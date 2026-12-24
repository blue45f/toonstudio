// @vitest-environment jsdom
/**
 * 손 표식을 끄는 동안 다른 손가락 · 손바닥이 함께 닿을 때의 처리. 실제 장면에 표식을 놓고 브라우저가 보내는 순서대로
 * 포인터를 보낸다. 그리는 장치만 가짜다.
 */
import { act, createRoot, extend } from "@react-three/fiber";
import { Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { createStudio3dPointerEvents } from "../scene-3d/studio-3d-pointer-events";
import { VrmPoseBoneOverlay } from "./StudioVrmPoseBoneOverlay";

import type { VRMHumanBoneName } from "@pixiv/three-vrm";

extend({ Group, Mesh, MeshBasicMaterial, SphereGeometry });

const noop = () => undefined;
const teardown: (() => Promise<void>)[] = [];
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(async () => {
  for (const run of teardown.splice(0)) await run();
  vi.unstubAllGlobals();
});

async function fixture() {
  const vrm = createAuthoringPoseVrm();
  vrm.scene.updateMatrixWorld(true);
  const viewport = document.createElement("div");
  const canvas = document.createElement("canvas");
  viewport.append(canvas);
  document.body.append(viewport);
  for (const element of [viewport, canvas]) {
    element.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
    Object.assign(element, { setPointerCapture: noop, releasePointerCapture: noop, hasPointerCapture: () => false });
  }
  const at = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3());
  const root = createRoot(canvas);
  await root.configure({
    gl: {
      domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, getPixelRatio: () => 1,
      xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
    } as never,
    events: createStudio3dPointerEvents, frameloop: "never", dpr: 1, size: { width: 400, height: 400, top: 0, left: 0 },
    camera: { position: [0, at("hips").y, 4], fov: 40 },
    onCreated: ({ events }) => { events.connect?.(viewport); },
  });
  const onSelect = vi.fn();
  const onDrag = vi.fn();
  let store: ReturnType<typeof root.render> | undefined;
  await act(async () => {
    store = root.render(
      <VrmPoseBoneOverlay vrm={vrm} selectedBone={null} lockedBones={[]} handIkEnabled onSelect={onSelect} onDrag={onDrag} />,
    );
  });
  const { advance, camera, scene } = store!.getState();
  // 한 프레임이 지나야 표식이 관절 자리로 간다.
  await act(async () => { advance(0); });
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  teardown.push(async () => { await act(async () => { root.unmount(); }); viewport.remove(); });

  /** 관절이 화면에 그려진 자리(px). */
  const on = (bone: VRMHumanBoneName) => {
    const { x, y } = at(bone).project(camera);
    return [(x + 1) * 200, (1 - y) * 200] as const;
  };
  const send = (type: string, pointerId: number, [x, y]: readonly [number, number]) => act(async () => {
    const event = new PointerEvent(type, {
      pointerId, pointerType: "touch", isPrimary: pointerId === 1, clientX: x, clientY: y, button: 0, buttons: 1, bubbles: true, cancelable: true,
    });
    Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } });
    canvas.dispatchEvent(event);
  });
  const phases = () => onDrag.mock.calls.map(([bone, , phase]) => `${bone} ${phase}`);
  return { on, send, phases, onDrag, onSelect };
}

describe("손 표식을 끄는 동안 함께 닿은 손가락", () => {
  it("다른 손가락의 움직임과 떼기는 끌던 손을 옮기거나 끝내지 않는다", async () => {
    const { on, send, phases, onDrag } = await fixture();
    const hand = on("leftHand");
    await send("pointerdown", 1, hand);
    await send("pointermove", 1, [hand[0] + 20, hand[1]]);
    expect(phases()).toEqual(["leftHand start", "leftHand move"]);

    for (const type of ["pointerdown", "pointermove", "pointerup"]) await send(type, 2, hand);
    for (const type of ["pointerdown", "pointercancel", "lostpointercapture"]) await send(type, 3, hand);
    expect(phases(), "둘째 · 셋째 손가락").toEqual(["leftHand start", "leftHand move"]);

    await send("pointermove", 1, [hand[0] + 40, hand[1]]);
    await send("pointerup", 1, [hand[0] + 40, hand[1]]);
    expect(phases()).toEqual(["leftHand start", "leftHand move", "leftHand move", "leftHand end"]);
    const [first, last] = [onDrag.mock.calls[1]![1], onDrag.mock.calls.at(-1)![1]];
    expect(last[0] - first[0], "끝까지 첫 손가락을 따라간다").toBeGreaterThan(0.05);
  });

  it("반대쪽 손 표식에 닿은 손바닥도 끌기를 가로채거나 다른 관절을 고르지 않는다", async () => {
    const { on, send, phases, onSelect } = await fixture();
    await send("pointerdown", 1, on("leftHand"));
    for (const type of ["pointerdown", "pointermove", "pointerup", "click"]) await send(type, 2, on("rightHand"));
    expect(phases()).toEqual(["leftHand start"]);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("leftHand");
  });

  it.each(["pointercancel", "lostpointercapture"])("끌던 손가락의 %s는 끌기를 되돌리고, 다음 손가락이 다시 잡을 수 있다", async (type) => {
    const { on, send, phases } = await fixture();
    await send("pointerdown", 1, on("leftHand"));
    await send(type, 1, on("leftHand"));
    expect(phases()).toEqual(["leftHand start", "leftHand cancel"]);
    await send("pointerdown", 4, on("rightHand"));
    await send("pointerup", 4, on("rightHand"));
    expect(phases().slice(2)).toEqual(["rightHand start", "rightHand end"]);
  });
});
