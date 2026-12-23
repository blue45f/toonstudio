// @vitest-environment jsdom
/**
 * 관절 핸들을 끄는 동안 여러 접촉이 함께 닿을 때의 처리. 뷰포트처럼 실제 핸들과 실제 카메라 조작기를 한 장면에 놓고, 브라우저가
 * 보내는 순서와 포인터 캡처 규칙대로 이벤트를 보내 포즈 편집과 카메라가 실제로 어떻게 되는지 잰다. 그리는 장치만 가짜다.
 */
import { act, createRoot, extend } from "@react-three/fiber";
import { useState } from "react";
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { characterCameraContacts } from "../character-platform/sculpt-workspace/character-camera-contacts";
import { CharacterShaperOrbitControls } from "../character-platform/sculpt-workspace/CharacterSculptOrbitControls";
import { createStudio3dPointerEvents } from "../scene-3d/studio-3d-pointer-events";

import { StudioVrmJointHandles } from "./StudioVrmJointHandles";

import type { StudioVrmJointHandleBone } from "./StudioVrmJointHandles";
import type { VRM } from "@pixiv/three-vrm";
import type { OrbitControls } from "three-stdlib";

extend({ Group });
const noop = () => undefined;

/** 뷰포트와 같은 배선 — 핸들을 잡고 있는 동안 카메라를 끄고, 잠금은 한 번 부를 때마다 뒤집는다. */
function Stage({ vrm, visible, record }: { readonly vrm: VRM; readonly visible: boolean; readonly record: (entry: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [locked, setLocked] = useState<readonly StudioVrmJointHandleBone[]>([]);
  return (
    <>
      <StudioVrmJointHandles vrm={vrm} visible={visible} lockedBones={locked} onInteractionActiveChange={setEditing}
        onToggleBoneLock={(bone) => { setLocked((current) => current.includes(bone) ? current.filter((item) => item !== bone) : [...current, bone]); }}
        onBoneRotationGesture={(bone, _delta, phase) => { record(`${bone} ${phase}`); }}
        onEffectorPreview={(bone) => { record(`${bone} move`); }}
        onEffectorCommit={(bone) => { record(`${bone} end`); }}
        onEffectorRollback={(bone) => { record(`${bone} cancel`); }} />
      <CharacterShaperOrbitControls makeDefault enablePan={false} enabled={!editing} />
    </>
  );
}

/** 접촉마다 지금 이벤트를 받는 요소. 손가락은 닿은 요소가 잡고 시작한다. */
const captured = new Map<number, Element>();
const teardown: (() => Promise<void>)[] = [];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  Object.assign(Element.prototype, {
    setPointerCapture(this: Element, pointerId: number) { captured.set(pointerId, this); },
    releasePointerCapture(this: Element, pointerId: number) { if (captured.get(pointerId) === this) captured.delete(pointerId); },
    hasPointerCapture(this: Element, pointerId: number) { return captured.get(pointerId) === this; },
  });
});
afterEach(async () => {
  for (const run of teardown.splice(0)) await run();
  captured.clear();
  for (const name of ["setPointerCapture", "releasePointerCapture", "hasPointerCapture"]) Reflect.deleteProperty(Element.prototype, name);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type PointerPhase = "pointercancel" | "pointerdown" | "pointermove" | "pointerup";
type Point = readonly [x: number, y: number];

async function fixture() {
  const viewport = document.createElement("div");
  const canvas = document.createElement("canvas");
  viewport.append(canvas);
  document.body.append(viewport);
  for (const element of [viewport, canvas]) Object.defineProperties(element, { clientWidth: { value: 400 }, clientHeight: { value: 400 } });
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
  const root = createRoot(canvas);
  await root.configure({
    gl: {
      domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, getPixelRatio: () => 1,
      xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
    } as never,
    events: createStudio3dPointerEvents, frameloop: "never", dpr: 1, size: { width: 400, height: 400, top: 0, left: 0 },
    camera: { position: [0, 1, 3], fov: 50 },
    onCreated: ({ events }) => { events.connect?.(viewport); },
  });
  /** 핸들이 상위에 알린 편집. 같은 말이 이어지면 한 번만 적는다. */
  const edits: string[] = [];
  const vrm = createAuthoringPoseVrm();
  const record = (entry: string) => { if (edits.at(-1) !== entry) edits.push(entry); };
  let store: ReturnType<typeof root.render> | null = null;
  const show = (visible: boolean) => act(async () => { store = root.render(<Stage vrm={vrm} visible={visible} record={record} />); });
  await show(true);
  teardown.push(async () => { await act(async () => { root.unmount(); }); viewport.remove(); });

  const handle = (bone: StudioVrmJointHandleBone) => {
    const button = viewport.querySelector<HTMLButtonElement>(`button[data-bone="${bone}"]`);
    if (!button) throw new Error(`핸들 없음: ${bone}`);
    return button;
  };
  /** 화면에 닿아 있는 손가락. 다른 손가락이 없을 때 닿은 손가락이 첫 손가락(isPrimary)이다. */
  const touching = new Map<number, boolean>();
  const send = (pointerType: "mouse" | "pen" | "touch", type: PointerPhase, pointerId: number, under: Element, [x, y]: Point) => act(async () => {
    if (pointerType === "touch" && type === "pointerdown") {
      touching.set(pointerId, touching.size === 0);
      captured.set(pointerId, under);
    }
    (captured.get(pointerId) ?? under).dispatchEvent(new PointerEvent(type, {
      pointerId, pointerType, isPrimary: pointerType !== "touch" || touching.get(pointerId) === true, clientX: x, clientY: y,
      button: type === "pointermove" ? -1 : 0, buttons: type === "pointerdown" || type === "pointermove" ? 1 : 0, bubbles: true, cancelable: true,
    }));
    if (type === "pointerup" || type === "pointercancel") { touching.delete(pointerId); captured.delete(pointerId); }
    vi.advanceTimersByTime(16);
  });
  const controls = () => store?.getState().controls as unknown as OrbitControls;
  return {
    canvas,
    edits,
    handle,
    show,
    touch: (type: PointerPhase, pointerId: number, under: Element, at: Point) => send("touch", type, pointerId, under, at),
    pen: (type: PointerPhase, under: Element, at: Point) => send("pen", type, 90, under, at),
    mouse: (type: PointerPhase, under: Element, at: Point) => send("mouse", type, 1, under, at),
    wait: (milliseconds: number) => act(async () => { vi.advanceTimersByTime(milliseconds); }),
    locked: () => [...viewport.querySelectorAll("button[data-locked]")].map((button) => button.getAttribute("data-bone")),
    /** 카메라가 따라가는 접촉이 있는지. */
    following: () => characterCameraContacts(canvas)?.busy() ?? false,
    distance: () => controls().getDistance(),
    azimuth: () => controls().getAzimuthalAngle(),
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

/** 펜으로 핸들을 잡아 옆으로 끈다. 떼지는 않는다. */
async function penDrag(f: Fixture, under: Element, steps = 6) {
  await f.pen("pointerdown", under, [200, 200]);
  for (let step = 1; step <= steps; step += 1) await f.pen("pointermove", under, [200 + step * 8, 200]);
}

/** 두 손가락을 8 px 씩 여덟 번 벌린다. */
async function spread(f: Fixture, [aId, ax, ay]: readonly [number, number, number], [bId, bx, by]: readonly [number, number, number]) {
  for (let step = 1; step <= 8; step += 1) {
    await f.touch("pointermove", aId, f.canvas, [ax, ay - step * 8]);
    await f.touch("pointermove", bId, f.canvas, [bx, by + step * 8]);
  }
}

describe("관절 핸들: 펜과 손바닥", () => {
  it.each(["leftLowerLeg", "leftHand"] as const)("펜으로 한 관절을 돌리는 동안 다른 핸들(%s)에 놓인 손바닥은 포즈도 잠금도 바꾸지 않는다", async (under) => {
    const f = await fixture();
    await penDrag(f, f.handle("spine"));
    await f.touch("pointerdown", 7, f.handle(under), [260, 320]);
    await f.wait(700);
    await f.touch("pointermove", 7, f.handle(under), [300, 330]);
    await f.touch("pointerdown", 8, f.handle("rightLowerLeg"), [140, 330]);
    await f.touch("pointerup", 8, f.handle("rightLowerLeg"), [140, 330]);
    await f.pen("pointermove", f.handle("spine"), [260, 200]);
    await f.pen("pointerup", f.handle("spine"), [260, 200]);
    await f.touch("pointermove", 7, f.handle(under), [340, 330]);
    await f.touch("pointerup", 7, f.handle(under), [340, 330]);
    expect(f.edits).toEqual(["spine start", "spine move", "spine end"]);
    expect(f.locked()).toEqual([]);
    expect([f.distance(), f.azimuth()]).toEqual([expect.closeTo(Math.hypot(1, 3), 5), 0]);
  });

  it("핸들에 먼저 놓인 손바닥은 펜이 다른 핸들을 잡으면 물러난다", async () => {
    const f = await fixture();
    await f.touch("pointerdown", 7, f.handle("leftLowerLeg"), [260, 320]);
    await f.touch("pointermove", 7, f.handle("leftLowerLeg"), [272, 320]);
    await penDrag(f, f.handle("spine"));
    await f.wait(700);
    await f.touch("pointermove", 7, f.handle("leftLowerLeg"), [300, 320]);
    await f.touch("pointerup", 7, f.handle("leftLowerLeg"), [300, 320]);
    expect(f.edits.at(-1)).toBe("spine move");
    await f.pen("pointerup", f.handle("spine"), [248, 200]);
    await f.touch("pointerdown", 8, f.handle("head"), [200, 100]);
    await f.touch("pointermove", 8, f.handle("head"), [220, 100]);
    await f.touch("pointerup", 8, f.handle("head"), [220, 100]);
    expect(f.edits).toEqual([
      "leftLowerLeg start", "leftLowerLeg move", "leftLowerLeg cancel", "spine start", "spine move", "spine end",
      "head start", "head move", "head end",
    ]);
    expect(f.locked()).toEqual([]);
  });

  it("빈 곳에 먼저 닿아 있던 손바닥은 펜이 핸들을 잡은 뒤로 화면을 돌리지 않는다", async () => {
    const f = await fixture();
    await f.touch("pointerdown", 7, f.canvas, [60, 340]);
    expect(f.following()).toBe(true);
    await penDrag(f, f.handle("spine"));
    expect(f.following()).toBe(false);
    await f.touch("pointermove", 7, f.canvas, [120, 340]);
    await f.pen("pointerup", f.handle("spine"), [248, 200]);
    await f.touch("pointermove", 7, f.canvas, [180, 340]);
    expect(f.azimuth()).toBe(0);
    expect(f.edits).toEqual(["spine start", "spine move", "spine end"]);
  });

  it("펜으로 핸들을 끄는 동안 다른 핸들을 누른 마우스는 핸들도 카메라도 받지 않는다", async () => {
    const f = await fixture();
    await penDrag(f, f.handle("spine"));
    await f.mouse("pointerdown", f.handle("leftLowerLeg"), [260, 320]);
    await f.mouse("pointermove", f.handle("leftLowerLeg"), [300, 320]);
    expect(f.following()).toBe(false);
    await f.pen("pointerup", f.handle("spine"), [248, 200]);
    await f.mouse("pointermove", f.handle("leftLowerLeg"), [340, 320]);
    await f.mouse("pointerup", f.handle("leftLowerLeg"), [340, 320]);
    expect(f.edits).toEqual(["spine start", "spine move", "spine end"]);
    expect(f.azimuth()).toBe(0);
  });

  it("마우스로 화면을 돌리는 동안 핸들에 닿은 손바닥은 받지 않는다", async () => {
    const f = await fixture();
    await f.mouse("pointerdown", f.canvas, [60, 340]);
    await f.touch("pointerdown", 7, f.handle("leftLowerLeg"), [260, 320]);
    await f.wait(700);
    await f.touch("pointermove", 7, f.handle("leftLowerLeg"), [300, 320]);
    await f.mouse("pointermove", f.canvas, [100, 340]);
    expect(f.azimuth()).not.toBe(0);
    expect(f.edits).toEqual([]);
    expect(f.locked()).toEqual([]);
  });
});

describe("관절 핸들: 두 손가락 확대", () => {
  it.each([
    ["핸들 먼저, 빈 곳 나중", "spine", null, "pointerup", "head"],
    ["빈 곳 먼저, 핸들 나중", null, "spine", "pointerup", "head"],
    ["두 손가락 모두 핸들", "leftLowerLeg", "rightLowerLeg", "pointercancel", "head"],
    ["손 IK 핸들 먼저, 빈 곳 나중", "leftHand", null, "pointerup", "leftFoot"],
    ["빈 곳 먼저, 손 IK 핸들 나중", null, "leftHand", "pointercancel", "leftFoot"],
  ] as const)("%s: 포즈를 바꾸지 않고 확대한다", async (_name, first, second, end, last) => {
    const f = await fixture();
    const under = (bone: StudioVrmJointHandleBone | null) => bone ? f.handle(bone) : f.canvas;
    const before = f.distance();
    await f.touch("pointerdown", 1, under(first), [200, 180]);
    await f.wait(100);
    await f.touch("pointerdown", 2, under(second), [200, 220]);
    await spread(f, [1, 200, 180], [2, 200, 220]);
    await f.wait(700);
    // 손가락이 떨어지는 순간 다른 핸들 위에 있어도 카메라가 놓아야 한다.
    await f.touch(end, 1, f.handle(last), [200, 116]);
    await f.touch(end, 2, f.handle(last), [200, 284]);
    expect(f.distance()).toBeLessThan(before * 0.6);
    // 시작 자세로 되돌리라는 알림은 끌지 않은 IK 핸들도 보낸다. 바꾸거나 저장하라는 알림만 없으면 된다.
    expect(f.edits.filter((entry) => !entry.endsWith("cancel"))).toEqual([]);
    expect(f.locked()).toEqual([]);
    expect(f.following()).toBe(false);
  });

  it("관절을 돌리다가 둘째 손가락이 닿으면 돌리던 것을 되돌리고 그 자리에서 확대한다", async () => {
    const f = await fixture();
    const before = f.distance();
    await f.touch("pointerdown", 1, f.handle("spine"), [200, 180]);
    for (let x = 208; x <= 240; x += 8) await f.touch("pointermove", 1, f.handle("spine"), [x, 180]);
    await f.touch("pointerdown", 2, f.canvas, [240, 220]);
    expect(f.edits).toEqual(["spine start", "spine move", "spine cancel"]);
    await f.touch("pointermove", 2, f.canvas, [240, 221]);
    await f.touch("pointermove", 1, f.canvas, [240, 179]);
    expect(f.distance() / before).toBeCloseTo(1, 1);
    await spread(f, [1, 240, 179], [2, 240, 220]);
    expect(f.distance()).toBeLessThan(before * 0.6);
    expect(f.edits).toHaveLength(3);
  });
});

describe("관절 핸들: 서로 겹칠 때", () => {
  /** 무릎 꿇은 자세처럼 무릎을 돌리는 원이 발을 옮기는 마름모 위에 얹힌 자리. 먼저 적은 것이 위에 놓이고, 누르는 범위는 52px이다. */
  const SPOTS = [["leftLowerLeg", [206, 214]], ["leftFoot", [200, 200]], ["spine", [320, 100]]] as const;
  const [ON_KNEE, ON_FOOT, ON_SPINE] = [[206, 216], [200, 198], [320, 100]] as const satisfies readonly Point[];

  async function overlapped() {
    const f = await fixture();
    for (const [bone, [x, y]] of SPOTS) f.handle(bone).getBoundingClientRect = () => new DOMRect(x - 26, y - 26, 52, 52);
    /** 브라우저처럼 그 자리에서 맨 위에 놓인 요소. 단추가 비키면 단추를 감싼 상자가 그 밑에 있다. */
    const under = ([x, y]: Point): Element => SPOTS.flatMap(([bone]) => {
      const button = f.handle(bone);
      const { left, top, right, bottom } = button.getBoundingClientRect();
      return x > left && x < right && y > top && y < bottom ? [button, button.parentElement!] : [];
    }).find((element) => element.style.pointerEvents !== "none") ?? f.canvas;
    const press = async (pointer: "mouse" | "pen" | "touch", at: Point, end = true) => {
      const send = (type: PointerPhase, target: Element, where: Point) => (
        pointer === "touch" ? f.touch(type, 1, target, where) : f[pointer](type, target, where)
      );
      const target = under(at);
      await send("pointerdown", target, at);
      for (let step = 1; step <= 4; step += 1) await send("pointermove", target, [at[0] + step * 8, at[1]]);
      if (end) await send("pointerup", target, [at[0] + 32, at[1]]);
    };
    return { ...f, under, press };
  }

  it.each(["touch", "pen", "mouse"] as const)("보이는 점이 가장 가까운 핸들을 잡는다(%s)", async (pointer) => {
    const f = await overlapped();
    expect(f.under(ON_FOOT)).toBe(f.handle("leftLowerLeg"));
    await f.press(pointer, ON_FOOT);
    expect(f.edits).toEqual(["leftFoot move", "leftFoot end"]);
    await f.press(pointer, ON_KNEE);
    expect(f.edits.slice(2)).toEqual(["leftLowerLeg start", "leftLowerLeg move", "leftLowerLeg end"]);
    // 끄는 핸들이 다른 핸들에 다가가도 비키지 않는다.
    await f.press(pointer, [ON_KNEE[0] - 32, ON_KNEE[1]], false);
    expect(f.handle("leftFoot").style.pointerEvents).toBe("auto");
  });

  it("길게 누르면 가까운 관절을 잠근다", async () => {
    const f = await overlapped();
    await f.touch("pointerdown", 1, f.under(ON_FOOT), ON_FOOT);
    await f.wait(700);
    await f.touch("pointerup", 1, f.under(ON_FOOT), ON_FOOT);
    expect(f.locked()).toEqual(["leftFoot"]);
  });

  it("겹친 자리에서도 두 손가락이면 확대하고, 펜이 손가락보다 앞선다", async () => {
    const f = await overlapped();
    const before = f.distance();
    await f.press("touch", ON_FOOT, false);
    await f.touch("pointerdown", 2, f.canvas, [232, 240]);
    await spread(f, [1, 232, 198], [2, 232, 240]);
    for (const id of [1, 2]) await f.touch("pointerup", id, f.canvas, [232, 200]);
    expect(f.distance()).toBeLessThan(before * 0.6);
    expect(f.edits).toEqual(["leftFoot move", "leftFoot cancel"]);

    await f.press("pen", ON_SPINE, false);
    await f.touch("pointerdown", 7, f.under(ON_FOOT), ON_FOOT);
    await f.wait(700);
    await f.touch("pointerup", 7, f.under(ON_FOOT), ON_FOOT);
    await f.pen("pointerup", f.handle("spine"), ON_SPINE);
    expect(f.edits.slice(2)).toEqual(["spine start", "spine move", "spine end"]);
    expect(f.locked()).toEqual([]);

    // 손가락으로 끄던 것을 펜이 이어받을 때도 펜 끝에서 가까운 핸들이다.
    await f.press("touch", ON_SPINE, false);
    await f.press("pen", ON_FOOT);
    expect(f.edits.slice(5)).toEqual(["spine start", "spine move", "spine cancel", "leftFoot move", "leftFoot end"]);
  });

  it("핸들 위에 뜬 화면 단추를 누르면 밑의 핸들을 잡지 않는다", async () => {
    const f = await overlapped();
    const undo = document.createElement("button");
    const pressed = vi.fn();
    undo.addEventListener("pointerdown", pressed);
    f.canvas.parentElement?.append(undo);
    await f.touch("pointerdown", 1, undo, ON_FOOT);
    await f.touch("pointermove", 1, undo, [240, 198]);
    await f.touch("pointerup", 1, undo, [240, 198]);
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(f.edits).toEqual([]);
  });

  it("마우스가 지나가면 가장 가까운 핸들만 누름을 받아, 강조되는 핸들과 잡히는 핸들이 같다", async () => {
    const f = await overlapped();
    const hover = async (at: Point) => {
      await act(async () => { f.under(at).dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, pointerType: "mouse", clientX: at[0], clientY: at[1], bubbles: true })); });
      return f.under(at);
    };
    expect(await hover(ON_FOOT)).toBe(f.handle("leftFoot"));
    expect(await hover(ON_KNEE)).toBe(f.handle("leftLowerLeg"));
    // 마우스를 거기 둔 채 손가락으로 무릎에 덮이지 않은 발 쪽을 눌러도 발이 잡힌다.
    expect(f.under([190, 182])).toBe(f.canvas);
    await f.press("touch", [190, 182]);
    expect(f.edits).toEqual(["leftFoot move", "leftFoot end"]);
    await hover([320, 320]);
    expect(f.under(ON_FOOT)).toBe(f.handle("leftLowerLeg"));
    expect(f.under([190, 182])).toBe(f.handle("leftFoot"));
  });
});

describe("관절 핸들: 길게 누르기", () => {
  it.each(["leftLowerLeg", "leftHand"] as const)("손가락으로 길게 누르면 브라우저가 메뉴 이벤트를 함께 보내도 한 번만 잠근다(%s)", async (bone) => {
    const f = await fixture();
    const menu = (pointerType: "mouse" | "touch") => act(async () => {
      f.handle(bone).dispatchEvent(new PointerEvent("contextmenu", { pointerType, button: pointerType === "mouse" ? 2 : 0, bubbles: true, cancelable: true }));
    });
    // 안드로이드는 누르고 있는 동안, 윈도는 뗄 때 메뉴 이벤트를 보낸다.
    await f.touch("pointerdown", 1, f.handle(bone), [260, 320]);
    await f.wait(450);
    await menu("touch");
    await f.wait(200);
    expect(f.locked()).toEqual([bone]);
    await f.touch("pointerup", 1, f.handle(bone), [260, 320]);
    await menu("touch");
    expect(f.locked()).toEqual([bone]);
    await menu("mouse");
    expect(f.locked()).toEqual([]);
  });
});

it("핸들을 끄면 뷰포트의 누름을 가로채지 않는다", async () => {
  const f = await fixture();
  const heard = vi.fn();
  f.canvas.addEventListener("pointerdown", heard);
  const palm = async () => {
    await f.touch("pointerdown", 7, f.canvas, [260, 320]);
    await f.touch("pointerup", 7, f.canvas, [260, 320]);
  };
  await f.mouse("pointerdown", f.canvas, [60, 340]);
  await palm();
  expect(heard).toHaveBeenCalledTimes(1);
  await f.show(false);
  await palm();
  expect(heard).toHaveBeenCalledTimes(2);
});
