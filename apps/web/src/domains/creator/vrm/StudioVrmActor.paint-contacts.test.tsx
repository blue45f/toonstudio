// @vitest-environment jsdom
/**
 * 표면 드로잉(브러시 · 채우기) 중 여러 접촉이 함께 닿을 때의 처리. 뷰포트처럼 실제 캐릭터 액터와 실제 카메라 조작기를 한 장면에
 * 놓고 브라우저가 보내는 순서대로 포인터를 보내, 칠하기와 카메라가 실제로 어떻게 되는지 잰다. 그리는 장치만 가짜다.
 */
import { act, createRoot } from "@react-three/fiber";
import { useState } from "react";
import { DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { bindCharacterCameraContacts, createCharacterCameraContacts } from "../character-platform/sculpt-workspace/character-camera-contacts";
import { CharacterShaperOrbitControls } from "../character-platform/sculpt-workspace/CharacterSculptOrbitControls";
import { createStudio3dPointerEvents } from "../scene-3d/studio-3d-pointer-events";

import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { DEFAULT_VRM_MATERIAL_FX } from "./studio-vrm-poser-utils";
import { beginStudioVrmTexturePaintContact, interruptedStudioVrmTexturePaint } from "./studio-vrm-texture-paint-contacts";
import { VrmActor } from "./StudioVrmActor";
import { DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS } from "./StudioVrmPoserTypes";

import type { StudioVrmTexturePaintRayHit, StudioVrmTexturePaintRuntime } from "./studio-vrm-texture-paint-runtime";
import type { StudioVrmTexturePaintPanelSettings } from "./StudioVrmTexturePaintPanel";
import type { VRM } from "@pixiv/three-vrm";
import type { OrbitControls } from "three-stdlib";

type PaintTool = Extract<StudioVrmTexturePaintPanelSettings["tool"], "fill" | "surface-brush">;
const noop = () => undefined;
const STILL = {
  bodyRotation: 0, customBones: {}, customYOffset: 0, poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, expressionWeights: {},
  customColors: {}, materialFx: DEFAULT_VRM_MATERIAL_FX, webcamActive: false, trackingDataRef: { current: null }, idleAnimation: false,
  fingerEdits: {}, bodyScale: { height: 1, width: 1 }, rigRevision: 0, texturePaintMutationBlockedRef: { current: false },
  texturePaintEyedropperActive: false, onTexturePaintColorSampled: noop, onTexturePaintEyedropperComplete: noop,
};

/** 뷰포트와 같은 배선 — 획을 모으거나 저장하는 동안, 채우는 동안 카메라를 끈다. 칠하기 모드에서는 회전도 끈다. */
function Stage({ vrm, runtime, tool, painting, filling, onStroke }: {
  readonly vrm: VRM;
  readonly runtime: StudioVrmTexturePaintRuntime;
  readonly tool: PaintTool;
  readonly painting: boolean;
  readonly filling: boolean;
  readonly onStroke: (status: string) => void;
}) {
  const [stroke, setStroke] = useState("ready");
  return (
    <>
      <VrmActor {...STILL} vrm={vrm} texturePaintEnabled={painting} texturePaintRuntime={runtime}
        texturePaintSettings={{ ...DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS, tool }}
        onTexturePaintSurfaceStateChange={(snapshot) => { if (snapshot) { setStroke(snapshot.status); onStroke(snapshot.status); } }} />
      <CharacterShaperOrbitControls makeDefault enablePan={false} enableRotate={false}
        enabled={!filling && !["collecting", "committing", "cancelling"].includes(stroke)} />
    </>
  );
}

const teardown: (() => Promise<void>)[] = [];
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(async () => {
  for (const run of teardown.splice(0)) await run();
  vi.unstubAllGlobals();
});

type PointerPhase = "pointerdown" | "pointermove" | "pointerup";

/** 화면 100×100 가운데 24~76 이 캐릭터(1 m 평면), 바깥은 배경이다. */
async function fixture(tool: PaintTool, painting = true) {
  const vrm = createAuthoringPoseVrm();
  vrm.scene.add(new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ side: DoubleSide })));
  const viewport = document.createElement("div");
  const canvas = document.createElement("canvas");
  viewport.append(canvas);
  document.body.append(viewport);
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  for (const element of [viewport, canvas]) {
    Object.defineProperties(element, { clientWidth: { value: 100 }, clientHeight: { value: 100 } });
    Object.assign(element, { setPointerCapture: noop, releasePointerCapture: noop, hasPointerCapture: () => false });
  }
  const root = createRoot(canvas);
  await root.configure({
    gl: {
      domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, getPixelRatio: () => 1,
      xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
    } as never,
    events: createStudio3dPointerEvents, frameloop: "never", dpr: 1, size: { width: 100, height: 100, top: 0, left: 0 },
    camera: { position: [0, 0, 2], fov: 50 },
    onCreated: ({ events }) => { events.connect?.(viewport); },
  });
  /** 채우기가 끝나는 때는 시험이 정한다. */
  let finishFill: () => void = noop;
  const fill = vi.fn((_input: { readonly hit: StudioVrmTexturePaintRayHit }) => new Promise((resolve) => {
    finishFill = () => { resolve({ ok: true, value: true }); };
  }));
  const runtime = {
    getSnapshot: () => ({ status: "ready", activeOperation: null }), clearError: noop, fillBaseColor: fill,
  } as unknown as StudioVrmTexturePaintRuntime;
  const strokes: string[] = [];
  let store: ReturnType<typeof root.render> | null = null;
  const render = (filling: boolean) => act(async () => {
    store = root.render(<Stage {...{ vrm, runtime, tool, painting, filling }} onStroke={(status) => { strokes.push(status); }} />);
  });
  await render(false);
  teardown.push(async () => { await act(async () => { root.unmount(); }); viewport.remove(); });

  /** 3D 장면과 카메라가 듣는 요소까지 올라온 누름. */
  const presses: number[] = [];
  viewport.addEventListener("pointerdown", (event) => { presses.push(event.pointerId); });

  /** 화면에 닿아 있는 손가락. 다른 손가락이 없을 때 닿은 손가락이 첫 손가락(isPrimary)이다. */
  const touching = new Map<number, boolean>();
  const send = (pointerType: "touch" | "pen", type: PointerPhase, pointerId: number, x: number, y = 50) => act(async () => {
    if (pointerType === "touch" && type === "pointerdown") touching.set(pointerId, touching.size === 0);
    const event = new PointerEvent(type, {
      pointerId, pointerType, isPrimary: pointerType === "pen" || touching.get(pointerId) === true, clientX: x, clientY: y,
      button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, pressure: 0.5, bubbles: true, cancelable: true,
    });
    Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } });
    canvas.dispatchEvent(event);
    if (type === "pointerup") touching.delete(pointerId);
  });
  return {
    /** 채운 자리의 화면 x. 캐릭터 폭 1 m 가 화면 53.6 px 이다. */
    filledAt: () => fill.mock.calls.map(([{ hit }]) => Math.round(((hit.uv?.x ?? Number.NaN) - 0.5) * 53.6 + 50)),
    /** 획 도구가 지나온 상태. */
    strokes,
    presses,
    touch: (type: PointerPhase, pointerId: number, x: number, y?: number) => send("touch", type, pointerId, x, y),
    pen: (type: PointerPhase, x: number, y?: number) => send("pen", type, 90, x, y),
    /** 채우기가 도는 동안 뷰포트가 카메라를 끄고, 끝나면 다시 켠다. */
    startFilling: () => render(true),
    finishFilling: async () => { await act(async () => { finishFill(); }); await render(false); },
    distance: () => (store?.getState().controls as unknown as OrbitControls).getDistance(),
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

/** 두 손가락을 8 px 씩 벌린다(가운데는 그대로). */
async function spread(f: Fixture, [leftId, left]: readonly [number, number], [rightId, right]: readonly [number, number]) {
  for (let step = 1; step <= 8; step += 1) {
    await f.touch("pointermove", leftId, left - step);
    await f.touch("pointermove", rightId, right + step);
  }
}

describe("표면 드로잉: 여러 접촉", () => {
  it("닿은 손가락은 카메라에도 바로 알려 칠하는 동안 쥐고 있게 하고, 펜으로 시작하면 그 손가락을 놓는다", () => {
    const canvas = document.createElement("canvas");
    const camera = createCharacterCameraContacts(canvas, () => true);
    const unbind = bindCharacterCameraContacts(canvas, camera);
    const [finger, pen] = (["touch", "pen"] as const).map((pointerType, pointerId) => new PointerEvent("pointerdown", { pointerId, pointerType, isPrimary: true }));
    // 펜 · 마우스 누름은 보조 키에 맞는 버튼 동작이 정해진 뒤 카메라가 제 차례에 듣는다.
    expect(interruptedStudioVrmTexturePaint(canvas, null, pen)).toBeNull();
    expect(camera.busy()).toBe(false);
    expect(interruptedStudioVrmTexturePaint(canvas, null, finger)).toBeNull();
    expect(camera.busy()).toBe(true);
    expect(beginStudioVrmTexturePaintContact(canvas, finger)).toBe(finger);
    expect(camera.busy()).toBe(true);
    expect(beginStudioVrmTexturePaintContact(canvas, pen)).toBe(pen);
    expect(camera.busy()).toBe(false);
    unbind();
  });

  it("펜으로 칠하는 동안 닿은 손바닥은 획도 카메라도 건드리지 않는다", async () => {
    const f = await fixture("surface-brush");
    await f.pen("pointerdown", 40);
    await f.pen("pointermove", 44);
    await f.touch("pointerdown", 7, 60, 62);
    await f.touch("pointermove", 7, 66, 62);
    await f.pen("pointermove", 48);
    await f.touch("pointerup", 7, 66, 62);
    expect(f.strokes.length).toBeGreaterThan(0);
    expect(new Set(f.strokes)).toEqual(new Set(["collecting"]));
    await f.pen("pointerup", 52);
    expect(f.strokes).toContain("committing");
    expect(f.distance()).toBeCloseTo(2, 6);
  });

  it("펜으로 누른 채우기는 그사이 손바닥이 닿아도 펜을 떼는 순간 펜 자리에 한 번 채운다", async () => {
    const f = await fixture("fill");
    await f.pen("pointerdown", 40);
    await f.touch("pointerdown", 7, 60, 62);
    expect(f.filledAt()).toEqual([]);
    await f.pen("pointerup", 40);
    expect(f.filledAt()).toEqual([40]);
    await f.finishFilling();
    await f.touch("pointerup", 7, 60, 62);
    expect(f.filledAt()).toEqual([40]);
  });

  it.each(["surface-brush", "fill"] as const)("손가락으로 칠하다가(%s) 둘째 손가락이 닿으면 칠하지 않고 두 손가락 확대로 넘긴다", async (tool) => {
    const f = await fixture(tool);
    await f.touch("pointerdown", 1, 48);
    await f.touch("pointermove", 1, 44);
    await f.touch("pointerdown", 2, 60);
    expect(f.distance()).toBeCloseTo(2, 6);
    await spread(f, [1, 44], [2, 60]);
    // 손가락 사이가 16 → 32 px 로 두 배가 되면 거리는 절반 가까이 준다.
    expect(f.distance()).toBeLessThan(1.2);
    expect(f.distance()).toBeGreaterThan(0.95);
    await f.touch("pointerup", 1, 36);
    await f.touch("pointerup", 2, 68);
    expect(f.filledAt()).toEqual([]);
    expect(f.strokes).not.toContain("committing");
    // 둘째 손가락은 카메라만 받는다. 누름이 3D 장면까지 올라가면 그 자리의 손잡이까지 눌린다.
    expect(f.presses).toEqual([1]);
  });

  it("크게 움직여 채우기가 취소된 손가락도 둘째 손가락과 함께 확대한다", async () => {
    const f = await fixture("fill");
    await f.touch("pointerdown", 1, 58);
    await f.touch("pointermove", 1, 44);
    await f.touch("pointerdown", 2, 60);
    await spread(f, [1, 44], [2, 60]);
    expect(f.distance()).toBeLessThan(1.2);
    expect(f.distance()).toBeGreaterThan(0.95);
    await f.touch("pointerup", 1, 36);
    await f.touch("pointerup", 2, 68);
    expect(f.filledAt()).toEqual([]);
  });

  it.each(["surface-brush", "fill"] as const)("펜이 몸 밖을 짚고 있을 때 몸에 닿은 손바닥은 칠하지 않는다(%s)", async (tool) => {
    const f = await fixture(tool);
    await f.pen("pointerdown", 10);
    await f.touch("pointerdown", 7, 50);
    await f.touch("pointerup", 7, 50);
    await f.pen("pointerup", 10);
    expect(f.filledAt()).toEqual([]);
    expect(f.strokes).not.toContain("collecting");
    expect(f.presses).toEqual([90]);
  });

  it("칠하기를 끈 동안에는 다른 손잡이가 받을 누름을 가로채지 않는다", async () => {
    const f = await fixture("fill", false);
    await f.pen("pointerdown", 10);
    await f.touch("pointerdown", 7, 50);
    expect(f.presses).toEqual([90, 7]);
  });

  it.each(["surface-brush", "fill"] as const)("몸에 먼저 닿은 손바닥은 펜에 밀려나고, 뗄 때까지 다른 두 손가락의 확대에 끼지 않는다(%s)", async (tool) => {
    const f = await fixture(tool);
    await f.touch("pointerdown", 7, 60, 62);
    await f.pen("pointerdown", 40);
    await f.touch("pointerdown", 6, 64, 70);
    await f.pen("pointermove", 42);
    await f.pen("pointerup", 42);
    if (tool === "fill") expect(f.filledAt()).toEqual([40]);
    else expect(f.strokes).toContain("committing");
    await f.finishFilling();

    await f.touch("pointerdown", 8, 8, 20);
    await f.touch("pointerdown", 9, 24, 20);
    await spread(f, [8, 8], [9, 24]);
    const zoomed = f.distance();
    expect(zoomed).toBeLessThan(1.2);
    expect(zoomed).toBeGreaterThan(0.95);
    await f.touch("pointermove", 7, 50, 62);
    await f.touch("pointermove", 6, 50, 70);
    expect(f.distance()).toBeCloseTo(zoomed, 6);
  });

  it("채우는 동안 댄 두 손가락은 채우기가 끝나면 다시 대지 않아도 확대한다", async () => {
    const f = await fixture("fill");
    await f.touch("pointerdown", 1, 50);
    await f.touch("pointerup", 1, 50);
    expect(f.filledAt()).toEqual([50]);
    await f.startFilling();
    await f.touch("pointerdown", 2, 44);
    await f.touch("pointerdown", 3, 60);
    await f.touch("pointermove", 3, 62);
    expect(f.distance()).toBeCloseTo(2, 6);
    await f.finishFilling();
    await f.touch("pointermove", 3, 60);
    expect(f.distance()).toBeCloseTo(2, 6);
    await spread(f, [2, 44], [3, 60]);
    expect(f.distance()).toBeLessThan(1.2);
    expect(f.filledAt()).toEqual([50]);
  });
});
