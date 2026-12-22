// @vitest-environment jsdom
/** 카메라 입구. 화면에서 쓰는 카메라 조작기를 그대로 달고, 받아들인 접촉만 시점을 바꾸는지 잰다. */
import { PerspectiveCamera } from "three";
import { OrbitControls } from "three-stdlib";
import { afterEach, describe, expect, it } from "vitest";

import { bindCharacterCameraContacts, characterCameraContacts, createCharacterCameraContacts } from "./character-camera-contacts";

const teardown: (() => void)[] = [];
afterEach(() => { teardown.splice(0).forEach((run) => run()); });

type Kind = "touch" | "pen" | "mouse";
const FIXED_IDS = { pen: 90, mouse: 1 } as const;

function fixture() {
  const element = document.createElement("div");
  Object.defineProperties(element, { clientWidth: { value: 100 }, clientHeight: { value: 100 } });
  document.body.append(element);
  /** 화면에 닿아 있는 접촉과 첫 접촉 여부. 브라우저는 이미 떨어진 접촉의 캡처를 풀려 하면 예외를 던진다. */
  const touching = new Map<number, boolean>();
  element.releasePointerCapture = (pointerId) => {
    if (!touching.has(pointerId)) throw new DOMException("이미 떨어진 접촉", "NotFoundError");
  };
  const camera = new PerspectiveCamera();
  camera.position.z = 2;
  const controls = new OrbitControls(camera);
  const contacts = createCharacterCameraContacts(element, () => controls.enabled);
  controls.connect(contacts.element);
  teardown.push(() => { controls.dispose(); element.remove(); });

  const send = (kind: Kind, type: string, pointerId: number, x: number) => {
    const touches = [...touching.keys()].filter((id) => id !== FIXED_IDS.pen && id !== FIXED_IDS.mouse);
    if (type === "pointerdown") touching.set(pointerId, kind !== "touch" || touches.length === 0);
    const event = new PointerEvent(type, {
      pointerId, pointerType: kind, isPrimary: touching.get(pointerId) ?? false, clientX: x, clientY: 50,
      button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true,
    });
    element.dispatchEvent(event);
    if (type === "pointerup" || type === "pointercancel") touching.delete(pointerId);
    return event;
  };
  return {
    element, controls, contacts,
    touch: (type: string, pointerId: number, x: number) => send("touch", type, pointerId, x),
    pen: (type: string, x: number) => send("pen", type, FIXED_IDS.pen, x),
    mouse: (type: string, x: number) => send("mouse", type, FIXED_IDS.mouse, x),
    /** 떼기 이벤트가 사라진 경우. */
    loseRelease: (pointerId: number) => { touching.delete(pointerId); },
    turn: () => controls.getAzimuthalAngle(),
    distance: () => controls.getDistance(),
  };
}

/** 100 px 화면에서 10 px 끌면 한 바퀴의 10분의 1을 돈다. */
const TURN_10PX = -2 * Math.PI / 10;

describe("카메라 입구", () => {
  it.each(["pen", "mouse"] as const)("%s 로 돌리는 동안 닿은 손바닥은 받지 않고, 떼어도 돌리던 화면이 이어진다", (kind) => {
    const f = fixture();
    f[kind]("pointerdown", 10);
    f[kind]("pointermove", 15);
    f.touch("pointerdown", 7, 70);
    f.touch("pointermove", 7, 60);
    f[kind]("pointermove", 18);
    f.touch("pointerup", 7, 60);
    f[kind]("pointermove", 20);
    expect(f.turn()).toBeCloseTo(TURN_10PX, 6);
    expect(f.distance()).toBeCloseTo(2, 6);
    f[kind]("pointerup", 20);
    expect(f.contacts.busy()).toBe(false);
  });

  it("두 손가락으로 확대하던 중 펜으로 누르면 손가락을 놓고 펜만 따라간다", () => {
    const f = fixture();
    f.touch("pointerdown", 7, 40);
    f.touch("pointerdown", 8, 60);
    f.touch("pointermove", 8, 70);
    const zoomed = f.distance();
    f.pen("pointerdown", 10);
    f.touch("pointermove", 8, 95);
    f.pen("pointermove", 20);
    f.pen("pointerup", 20);
    f.touch("pointermove", 7, 5);

    expect(zoomed).toBeLessThan(1.5);
    expect(f.distance()).toBeCloseTo(zoomed, 6);
    expect(f.turn()).toBeCloseTo(TURN_10PX, 6);
  });

  it("조작기가 꺼진 동안 닿은 손바닥은 켜진 뒤에도 다른 손가락의 회전을 흔들지 않는다", () => {
    const f = fixture();
    f.controls.enabled = false;
    f.touch("pointerdown", 7, 80);
    f.controls.enabled = true;
    f.touch("pointerdown", 8, 10);
    f.touch("pointermove", 8, 15);
    f.touch("pointermove", 7, 79);
    f.touch("pointerup", 7, 79);
    f.touch("pointermove", 8, 20);

    expect(f.turn()).toBeCloseTo(TURN_10PX, 6);
    expect(f.distance()).toBeCloseTo(2, 6);
  });

  it("넘겨받은 손가락은 누름을 다시 보내지 않아도 따라가고, 놓은 손가락은 다시 누를 때까지 따라가지 않는다", () => {
    const f = fixture();
    f.controls.enabled = false;
    f.touch("pointerdown", 7, 5);
    const latest = f.touch("pointermove", 7, 10);
    f.controls.enabled = true;
    f.contacts.follow(latest);
    f.touch("pointermove", 7, 20);
    expect(f.turn()).toBeCloseTo(TURN_10PX, 6);

    f.contacts.release();
    f.touch("pointermove", 7, 60);
    f.touch("pointerup", 7, 60);
    expect(f.turn()).toBeCloseTo(TURN_10PX, 6);

    f.touch("pointerdown", 8, 10);
    f.touch("pointermove", 8, 20);
    expect(f.turn()).toBeCloseTo(2 * TURN_10PX, 6);
  });

  it("떼기를 놓친 접촉은 같은 종류를 새로 누를 때 놓는다", () => {
    const f = fixture();
    f.touch("pointerdown", 7, 80);
    f.loseRelease(7);
    f.touch("pointerdown", 8, 10);
    f.touch("pointermove", 8, 20);
    f.touch("pointerup", 8, 20);
    expect(f.turn()).toBeCloseTo(TURN_10PX, 6);
    expect(f.distance()).toBeCloseTo(2, 6);

    f.mouse("pointerdown", 80);
    f.loseRelease(FIXED_IDS.mouse);
    f.mouse("pointerdown", 10);
    f.mouse("pointermove", 20);
    f.mouse("pointerup", 20);
    f.mouse("pointermove", 60);
    expect(f.turn()).toBeCloseTo(2 * TURN_10PX, 6);
  });

  it("조작기를 떼었다가 다시 달면 쥐고 있던 손가락이 남지 않는다", () => {
    const f = fixture();
    f.touch("pointerdown", 7, 80);
    f.controls.dispose();
    f.touch("pointermove", 7, 60);
    f.controls.connect(f.contacts.element);
    expect(f.contacts.busy()).toBe(false);

    f.touch("pointerdown", 8, 10);
    f.touch("pointermove", 8, 20);
    expect(f.turn()).toBeCloseTo(TURN_10PX, 6);
    expect(f.distance()).toBeCloseTo(2, 6);
  });

  it("포인터가 아닌 입력과 요소의 성질은 원래 요소 그대로다", () => {
    const f = fixture();
    expect(f.contacts.element).toBeInstanceOf(HTMLElement);
    expect(f.element.style.touchAction).toBe("none");
    f.element.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true }));
    expect(f.distance()).toBeGreaterThan(2);

    const zoomed = f.distance();
    f.controls.dispose();
    f.element.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true }));
    f.touch("pointerdown", 7, 10);
    f.touch("pointermove", 7, 20);
    expect(f.distance()).toBe(zoomed);
    expect(f.turn()).toBeCloseTo(0, 6);
  });

  it("캔버스로 찾은 입구는 거두면 없어지고, 나중에 단 입구를 먼저 단 쪽이 거두지 않는다", () => {
    const canvas = document.createElement("canvas");
    const first = fixture().contacts;
    const second = fixture().contacts;
    expect(characterCameraContacts(canvas)).toBeNull();
    const unbindFirst = bindCharacterCameraContacts(canvas, first);
    const unbindSecond = bindCharacterCameraContacts(canvas, second);
    unbindFirst();
    expect(characterCameraContacts(canvas)).toBe(second);
    unbindSecond();
    expect(characterCameraContacts(canvas)).toBeNull();
  });
});
