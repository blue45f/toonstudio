// @vitest-environment jsdom
/**
 * 3D 펜선을 그리는 동안 여러 접촉이 함께 닿을 때의 처리. 뷰포트와 같은 카메라 조작기를 캔버스를 감싼 요소에 달고
 * (화면에서도 그 자리에 달린다) 브라우저가 보내는 순서 그대로 포인터를 보내, 획과 카메라가 실제로 어떻게 되는지 잰다.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene } from "three";
import { OrbitControls } from "three-stdlib";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createEmptyCharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink";
import { bindCharacterCameraContacts, createCharacterCameraContacts } from "../sculpt-workspace/character-camera-contacts";

import { useCharacterSurfaceInkCanvasInput } from "./use-character-surface-ink-canvas-input";

import type { CharacterSurfaceInkDocument, CharacterSurfaceInkStyle } from "../../contracts/character-document/character-surface-ink-schema";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const STYLE: CharacterSurfaceInkStyle = {
  color: "#171717", widthMode: "surface", baseWidth: 0.008, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
  pressureOpacity: 0, smoothing: 0.35, surfaceOffset: 0.0008, cap: "round", join: "round", frontFacesOnly: true,
};

const teardown: (() => void)[] = [];
afterEach(() => { cleanup(); teardown.splice(0).forEach((run) => run()); });

type PointerPhase = "pointerdown" | "pointermove" | "pointerup";

/** 화면 100×100 가운데 24~76 이 캐릭터(1 m 평면), 바깥은 배경이다. */
function fixture({ drawing = true }: { readonly drawing?: boolean } = {}) {
  const scene = new Scene();
  const root = new Group(); root.name = "character";
  const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial()); mesh.name = "face";
  root.add(mesh); scene.add(root);
  const camera = new PerspectiveCamera();
  camera.position.z = 2;
  camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);

  const viewport = document.createElement("div");
  const canvas = document.createElement("canvas");
  viewport.append(canvas);
  document.body.append(viewport);
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  for (const element of [viewport, canvas]) {
    Object.defineProperties(element, { clientWidth: { value: 100 }, clientHeight: { value: 100 } });
    Object.assign(element, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: () => false });
  }
  const controls = new OrbitControls(camera);
  const contacts = createCharacterCameraContacts(viewport, () => controls.enabled);
  controls.connect(contacts.element);
  const unbind = bindCharacterCameraContacts(canvas, contacts);
  teardown.push(() => { unbind(); controls.dispose(); viewport.remove(); });

  const documentRef = { current: createEmptyCharacterSurfaceInkDocument() };
  const commitDocument = vi.fn((next: CharacterSurfaceInkDocument) => { documentRef.current = next; return true; });
  const notify = vi.fn<(notice: string | null) => void>();
  const h = { vrm: { scene: root }, captureSceneGeneration: 1, captureRef: { current: { scene, camera, gl: { domElement: canvas } } } } as unknown as StudioVrmPoserHost;
  const styleRef = { current: STYLE };
  const toolsRef = { current: { tool: "pen", eraseMode: "stroke", eraseRadiusPx: 12, symmetry: false, pressureMode: "auto", layerId: "default" } as const };
  const inkGroupRef = { current: null };
  const deactivate = vi.fn();
  const hook = renderHook(({ active }) => useCharacterSurfaceInkCanvasInput({
    active, editable: true, tool: "pen", h, modelKey: "model-touch", documentRef, styleRef, toolsRef, inkGroupRef, commitDocument, notify, deactivate,
  }), { initialProps: { active: drawing } });
  /** 카메라 조작기가 달린 요소까지 올라온 누름(그 자리에는 3D 장면의 손잡이 · 표식도 함께 달려 있다). */
  const presses: number[] = [];
  viewport.addEventListener("pointerdown", (event) => { presses.push(event.pointerId); });

  /** 화면에 닿아 있는 손가락. 다른 손가락이 없을 때 닿은 손가락이 첫 손가락(isPrimary)이다. */
  const touching = new Map<number, boolean>();
  const send = (pointerType: "touch" | "pen", type: PointerPhase, pointerId: number, x: number, y = 50) => {
    if (pointerType === "touch" && type === "pointerdown") touching.set(pointerId, touching.size === 0);
    const event = new PointerEvent(type, {
      pointerId, pointerType, isPrimary: pointerType === "pen" || touching.get(pointerId) === true, clientX: x, clientY: y,
      button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, pressure: 0.5, bubbles: true, cancelable: true,
    });
    act(() => { canvas.dispatchEvent(event); });
    if (type === "pointerup") touching.delete(pointerId);
  };
  return {
    commitDocument,
    presses,
    touch: (type: PointerPhase, pointerId: number, x: number, y?: number) => send("touch", type, pointerId, x, y),
    pen: (type: PointerPhase, x: number, y?: number) => send("pen", type, 90, x, y),
    /** 「뷰포트에 그리기」를 켜고 끈다. */
    draw: (active: boolean) => { act(() => hook.rerender({ active })); },
    /** 캔버스 밖(패널 등)에 손가락을 댄다. 그동안 캔버스에 닿는 손가락은 첫 손가락이 아니다. */
    restOutside: (pointerId: number) => { touching.set(pointerId, true); },
    /** 떼기 이벤트가 사라진 경우. 브라우저는 손가락이 떨어진 것을 알지만 화면은 듣지 못했다. */
    loseRelease: (pointerId: number) => { touching.delete(pointerId); },
    strokes: () => documentRef.current.layers.flatMap((layer) => layer.strokes),
    lastNotice: () => notify.mock.lastCall?.[0] ?? null,
    view: () => ({ turn: controls.getAzimuthalAngle(), tilt: controls.getPolarAngle(), distance: controls.getDistance() }),
  };
}

type Fixture = ReturnType<typeof fixture>;

/** 두 손가락을 8 px 씩 벌린다(가운데는 그대로). */
function spread(f: Fixture, left: number, right: number) {
  for (let step = 1; step <= 8; step += 1) {
    f.touch("pointermove", 1, left - step);
    f.touch("pointermove", 2, right + step);
  }
}

describe("3D 펜선 캔버스 입력: 여러 손가락", () => {
  it("긋다가 둘째 손가락이 닿으면 획을 버리고 두 손가락 확대로 넘긴다", () => {
    const f = fixture();
    const before = f.view();
    f.touch("pointerdown", 1, 48);
    f.touch("pointermove", 1, 44);
    f.touch("pointerdown", 2, 60);
    spread(f, 44, 60);
    f.touch("pointerup", 1, 36);
    f.touch("pointerup", 2, 68);

    expect(f.commitDocument).not.toHaveBeenCalled();
    expect(f.lastNotice()).toBe("손가락이 하나 더 닿아 그리던 펜선은 저장하지 않았어요.");
    expect(f.view().turn).toBeCloseTo(before.turn, 6);
    expect(f.view().tilt).toBeCloseTo(before.tilt, 6);
    // 손가락 사이가 16 → 32 로 두 배가 되면 거리는 절반 가까이 준다.
    expect(f.view().distance).toBeLessThan(before.distance * 0.6);

    // 두 손가락 모두 카메라만 이어받는다. 누름이 3D 장면까지 올라가면 손목 표식까지 눌러 포즈를 바꾼다.
    expect(f.presses).toEqual([]);

    // 모두 뗀 뒤에는 한 손가락으로 다시 그린다.
    f.touch("pointerdown", 3, 48);
    f.touch("pointermove", 3, 54);
    f.touch("pointerup", 3, 54);
    expect(f.strokes()).toHaveLength(1);
  });

  it("배경을 짚은 손가락이 있으면 몸에 닿은 둘째 손가락으로 획을 시작하지 않는다", () => {
    const f = fixture();
    const before = f.view();
    f.touch("pointerdown", 1, 12);
    f.touch("pointerdown", 2, 50);
    spread(f, 12, 50);
    f.touch("pointerup", 2, 58);
    f.touch("pointerup", 1, 4);

    expect(f.commitDocument).not.toHaveBeenCalled();
    expect(f.view().turn).toBeCloseTo(before.turn, 6);
    expect(f.view().distance).toBeLessThan(before.distance * 0.8);
  });

  it("캔버스 밖에 손가락을 대고 있어도, 배경을 짚었다 뗀 뒤 그릴 수 있다", () => {
    const f = fixture();
    f.restOutside(9);
    f.touch("pointerdown", 1, 12);
    f.touch("pointerup", 1, 12);

    f.touch("pointerdown", 2, 48);
    f.touch("pointermove", 2, 54);
    f.touch("pointerup", 2, 54);
    expect(f.strokes()).toHaveLength(1);
  });

  it("떼기를 놓친 손가락 기록이 남아도 새 첫 손가락으로 그리고, 화면을 돌려도 확대로 바뀌지 않는다", () => {
    const f = fixture();
    const before = f.view();
    f.touch("pointerdown", 1, 12);
    f.loseRelease(1);

    f.touch("pointerdown", 2, 48);
    f.touch("pointermove", 2, 54);
    f.touch("pointerup", 2, 54);
    expect(f.strokes()).toHaveLength(1);

    f.touch("pointerdown", 3, 12);
    f.touch("pointermove", 3, 20);
    f.touch("pointerup", 3, 20);
    expect(f.view().distance).toBeCloseTo(before.distance, 6);
    expect(Math.abs(f.view().turn - before.turn)).toBeGreaterThan(0.1);
  });

  it("떼기를 놓친 손가락 획이 남아도 새 첫 손가락으로 그리고, 사라진 손가락을 카메라에 넘기지 않는다", () => {
    const f = fixture();
    const before = f.view();
    f.touch("pointerdown", 1, 48);
    f.touch("pointermove", 1, 52);
    f.loseRelease(1);

    f.touch("pointerdown", 2, 44);
    f.touch("pointermove", 2, 50);
    f.touch("pointerup", 2, 50);
    expect(f.strokes()).toHaveLength(1);

    // 사라진 손가락이 조작기에 남으면 한 손가락 회전이 두 손가락 확대로 바뀐다.
    f.touch("pointerdown", 3, 12);
    f.touch("pointermove", 3, 20);
    f.touch("pointerup", 3, 20);
    expect(f.view().distance).toBeCloseTo(before.distance, 6);
    expect(Math.abs(f.view().turn - before.turn)).toBeGreaterThan(0.1);
  });
});

describe("3D 펜선 캔버스 입력: 펜과 손바닥", () => {
  it("펜으로 긋는 동안 닿은 손바닥은 획도 카메라도 건드리지 않는다", () => {
    const f = fixture();
    const before = f.view();
    f.pen("pointerdown", 44);
    f.pen("pointermove", 48);
    f.touch("pointerdown", 1, 70, 80);
    f.touch("pointermove", 1, 62, 72);
    f.pen("pointermove", 56);
    f.touch("pointermove", 1, 54, 66);
    f.touch("pointerup", 1, 54, 66);
    f.pen("pointerup", 56);

    expect(f.strokes()).toHaveLength(1);
    expect(f.strokes()[0]?.anchors).toHaveLength(3);
    expect(f.view()).toEqual(before);
  });

  it("손바닥이 먼저 몸에 닿았어도 펜이 닿으면 펜으로 그은 획만 남긴다", () => {
    const f = fixture();
    const before = f.view();
    f.touch("pointerdown", 1, 60, 70);
    f.touch("pointermove", 1, 62, 72);
    f.pen("pointerdown", 40);
    f.touch("pointermove", 1, 66, 74);
    f.pen("pointermove", 46);
    f.pen("pointermove", 52);
    f.pen("pointerup", 52);
    f.touch("pointerup", 1, 66, 74);

    expect(f.strokes()).toHaveLength(1);
    expect(f.strokes()[0]?.anchors).toHaveLength(3);
    expect(f.view()).toEqual(before);
  });

  it("배경에 댄 손바닥이 화면을 쥐고 있어도 펜으로 긋는 동안 카메라가 움직이지 않는다", () => {
    const f = fixture();
    const before = f.view();
    f.touch("pointerdown", 1, 90, 90);
    f.pen("pointerdown", 40);
    f.touch("pointermove", 1, 80, 82);
    f.pen("pointermove", 46);
    f.touch("pointermove", 1, 70, 78);
    f.pen("pointerup", 46);
    f.touch("pointermove", 1, 60, 76);
    f.touch("pointerup", 1, 60, 76);

    expect(f.strokes()).toHaveLength(1);
    expect(f.view()).toEqual(before);
  });

  it("그리기를 켜기 전에 배경에 댄 손바닥도 펜으로 긋는 동안 화면을 돌리지 않는다", () => {
    const f = fixture({ drawing: false });
    const before = f.view();
    f.touch("pointerdown", 1, 90, 90);
    f.draw(true);
    f.pen("pointerdown", 40);
    f.touch("pointermove", 1, 80, 82);
    f.pen("pointermove", 46);
    f.pen("pointerup", 46);
    f.touch("pointerup", 1, 80, 82);

    expect(f.strokes()).toHaveLength(1);
    expect(f.view()).toEqual(before);
  });

  it("펜으로 화면을 쥐고 있을 때 몸에 닿은 손바닥은 획을 남기지 않고, 펜이 돌리던 화면도 끊지 않는다", () => {
    const f = fixture();
    const before = f.view();
    f.pen("pointerdown", 12);
    f.pen("pointermove", 16);
    const half = f.view().turn - before.turn;
    f.touch("pointerdown", 1, 48);
    f.touch("pointermove", 1, 54);
    f.pen("pointermove", 20);
    f.touch("pointerup", 1, 54);
    f.pen("pointermove", 24);
    f.pen("pointerup", 24);

    expect(half).not.toBe(0);
    expect(f.commitDocument).not.toHaveBeenCalled();
    expect(f.view().turn).toBeCloseTo(before.turn + 3 * half, 6);
    expect(f.view().distance).toBeCloseTo(before.distance, 6);
  });

  it("펜 떼기를 놓쳤어도 펜을 다시 대면 새로 긋는다", () => {
    const f = fixture();
    f.pen("pointerdown", 40);
    f.pen("pointermove", 44);

    f.pen("pointerdown", 52);
    f.pen("pointermove", 58);
    f.pen("pointerup", 58);
    expect(f.strokes()).toHaveLength(1);
    expect(f.strokes()[0]?.anchors).toHaveLength(2);
  });
});

/** 펜으로 한 획을 긋는 동안 · 그 전에 손바닥이 닿고, 획이 끝난 뒤에도 그대로 댄 채로 둔다. */
const RESTING_PALMS: readonly (readonly [string, (f: Fixture) => void])[] = [
  ["긋는 동안 닿은", (f) => {
    f.pen("pointerdown", 44);
    f.touch("pointerdown", 1, 84, 84);
    f.pen("pointermove", 52);
    f.pen("pointerup", 52);
  }],
  ["배경에 먼저 댄", (f) => {
    f.touch("pointerdown", 1, 84, 84);
    f.pen("pointerdown", 44);
    f.pen("pointermove", 52);
    f.pen("pointerup", 52);
  }],
  ["몸에 먼저 댄", (f) => {
    f.touch("pointerdown", 1, 60, 70);
    f.touch("pointermove", 1, 62, 72);
    f.pen("pointerdown", 44);
    f.pen("pointermove", 52);
    f.pen("pointerup", 52);
  }],
];

describe.each(RESTING_PALMS)("3D 펜선 캔버스 입력: %s 손바닥을 획이 끝난 뒤에도 댄 채로", (_name, stroke) => {
  it("다른 손가락으로 화면을 돌리면 그 손가락만 따라간다", () => {
    const f = fixture();
    stroke(f);
    expect(f.strokes()).toHaveLength(1);
    const before = f.view();
    f.touch("pointerdown", 2, 8);
    f.touch("pointermove", 2, 14);
    const turned = f.view();
    f.touch("pointermove", 1, 83, 84);
    const jittered = f.view();
    f.touch("pointerup", 1, 83, 84);
    f.touch("pointermove", 2, 20);
    f.touch("pointerup", 2, 20);

    expect(Math.abs(turned.turn - before.turn)).toBeGreaterThan(0.1);
    expect(jittered).toEqual(turned);
    expect(f.view().turn).toBeCloseTo(before.turn + 2 * (turned.turn - before.turn), 6);
    expect(f.view().distance).toBeCloseTo(before.distance, 6);
  });

  it("다른 두 손가락으로 확대하면 손바닥이 거리를 바꾸지 않는다", () => {
    const f = fixture();
    stroke(f);
    const before = f.view();
    f.touch("pointerdown", 2, 8);
    f.touch("pointerdown", 3, 20);
    f.touch("pointermove", 3, 26);
    const zoomed = f.view();
    f.touch("pointermove", 1, 83, 84);

    expect(zoomed.distance).toBeLessThan(before.distance * 0.8);
    expect(f.view()).toEqual(zoomed);
  });

  it("그리기를 꺼도 손바닥이 화면을 움직이지 않는다", () => {
    const f = fixture();
    stroke(f);
    f.draw(false);
    const before = f.view();
    f.touch("pointerdown", 2, 8);
    f.touch("pointermove", 1, 80, 80);
    f.touch("pointerup", 1, 80, 80);

    expect(f.view()).toEqual(before);
  });
});
