// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStudioBg3dPlacementRaycastScratch,
  resolveStudioBg3dPlacementPointerTarget,
  STUDIO_BG3D_PLACEMENT_RAYCAST_IGNORE_USER_DATA_KEY,
  StudioBg3dPlacementPointerController,
} from "./StudioBg3dPlacementPointerController";

import type { StudioBg3dPlacementPointerControllerProps } from "./StudioBg3dPlacementPointerController";

const fiberMock = vi.hoisted(() => ({
  state: null as unknown,
}));

vi.mock("@react-three/fiber", () => ({
  useThree: (selector: (state: unknown) => unknown) => selector(fiberMock.state),
}));

const VIEWPORT_RECT = Object.freeze({ left: 10, top: 20, width: 200, height: 100 });

function makeCamera(
  position: readonly [number, number, number] = [0, 5, 5],
  target: readonly [number, number, number] = [0, 0, 0],
): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 100_000);
  camera.position.set(...position);
  camera.lookAt(...target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      bottom: 120,
      height: 100,
      left: 10,
      right: 210,
      toJSON: () => undefined,
      top: 20,
      width: 200,
      x: 10,
      y: 20,
    } satisfies DOMRect),
  });
  document.body.append(canvas);
  return canvas;
}

function makePointerEvent(
  type: "pointerdown" | "pointermove",
  overrides: {
    readonly button?: number;
    readonly clientX?: number;
    readonly clientY?: number;
    readonly isPrimary?: boolean;
    readonly pointerType?: string;
    readonly shiftKey?: boolean;
    readonly ctrlKey?: boolean;
  } = {},
): PointerEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    button: overrides.button ?? 0,
    cancelable: true,
    clientX: overrides.clientX ?? 110,
    clientY: overrides.clientY ?? 70,
    shiftKey: overrides.shiftKey ?? false,
    ctrlKey: overrides.ctrlKey ?? false,
  });
  Object.defineProperties(event, {
    isPrimary: { configurable: true, value: overrides.isPrimary ?? true },
    pointerType: { configurable: true, value: overrides.pointerType ?? "mouse" },
  });
  return event as PointerEvent;
}

function renderController(
  overrides: Partial<StudioBg3dPlacementPointerControllerProps> = {},
) {
  const props: StudioBg3dPlacementPointerControllerProps = {
    active: true,
    objectsRef: { current: new Map() },
    onCancel: vi.fn(),
    onCommit: vi.fn(),
    onMove: vi.fn(),
    onRotate: vi.fn(),
    ...overrides,
  };
  return {
    props,
    rendered: render(<StudioBg3dPlacementPointerController {...props} />),
  };
}

beforeEach(() => {
  fiberMock.state = {
    camera: makeCamera(),
    events: { connected: undefined },
    gl: { domElement: makeCanvas() },
  };
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("Studio BG3D placement raycast", () => {
  it("선택한 자식은 등록된 부모의 재귀 raycast에서도 제외해 자기 표면에 달라붙지 않는다", () => {
    const parent = new THREE.Group(), selected = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
    selected.position.y = 1; parent.add(selected); parent.updateWorldMatrix(true, true);
    const target = resolveStudioBg3dPlacementPointerTarget({ camera: makeCamera(), clientX: 110, clientY: 70,
      objects: new Map<string, THREE.Object3D>([["parent", parent], ["selected", selected]]), excludedNodeIds: new Set(["selected"]), rect: VIEWPORT_RECT });
    expect(target).toEqual({ floorPoint: [0, 0] }); selected.geometry.dispose(); selected.material.dispose();
  });
  it("prefers the closest actual mapped model surface and returns a normalized world normal", () => {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 1, 2),
      new THREE.MeshBasicMaterial(),
    );
    mesh.position.y = 0.5;
    root.add(mesh);
    root.updateWorldMatrix(true, true);

    const target = resolveStudioBg3dPlacementPointerTarget({
      camera: makeCamera(),
      clientX: 110,
      clientY: 70,
      objects: new Map([["model-1", root]]),
      rect: VIEWPORT_RECT,
    });

    expect(target?.surfaceHit).toBeDefined();
    expect(target?.floorPoint).toBeUndefined();
    expect(Math.hypot(...(target?.surfaceHit?.normal ?? [0, 0, 0]))).toBeCloseTo(1);
    expect(target?.surfaceHit?.point.every(Number.isFinite)).toBe(true);
  });

  it("카메라 앞에서 잘린 벽 너머의 표면을 잡고 원경 밖의 바닥에는 배치하지 않는다", () => {
    const camera = makeCamera([0, 0, 5], [0, 0, 0]);
    camera.near = 2;
    camera.far = 8;
    camera.updateProjectionMatrix();
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshBasicMaterial());
    const rearWall = wall.clone();
    wall.position.z = 4;
    wall.updateMatrixWorld(true);
    rearWall.updateMatrixWorld(true);
    const input = { camera, rect: VIEWPORT_RECT, clientX: 110, clientY: 70, objects: new Map([["front", wall], ["rear", rearWall]]) };
    expect(resolveStudioBg3dPlacementPointerTarget(input)?.surfaceHit?.point).toEqual([0, 0, 0]);
    camera.position.set(0, 20, 20);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    expect(resolveStudioBg3dPlacementPointerTarget(input)).toBeNull();
    wall.geometry.dispose();
    wall.material.dispose();
  });

  it("falls back to the canonical y=0 floor when no mapped surface is hit", () => {
    const target = resolveStudioBg3dPlacementPointerTarget({
      camera: makeCamera(),
      clientX: 110,
      clientY: 70,
      objects: new Map(),
      rect: VIEWPORT_RECT,
    });

    expect(target).toEqual({ floorPoint: [0, 0] });
    expect(Object.isFrozen(target)).toBe(true);
    expect(Object.isFrozen(target?.floorPoint)).toBe(true);
  });

  it("never raycasts preview/helper roots or marked helper descendants", () => {
    const preview = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshBasicMaterial());
    preview.userData[STUDIO_BG3D_PLACEMENT_RAYCAST_IGNORE_USER_DATA_KEY] = true;
    preview.rotateX(-Math.PI / 2);
    preview.position.y = 2;
    preview.updateWorldMatrix(true, true);

    const target = resolveStudioBg3dPlacementPointerTarget({
      camera: makeCamera(),
      clientX: 110,
      clientY: 70,
      objects: new Map([["preview", preview]]),
      rect: VIEWPORT_RECT,
    });

    expect(target).toEqual({ floorPoint: [0, 0] });
  });

  it("fails closed when the closest eligible model reports malformed surface data", () => {
    const broken = new THREE.Mesh();
    broken.raycast = (_raycaster, intersections) => {
      intersections.push({
        distance: 1,
        face: { a: 0, b: 0, c: 0, materialIndex: 0, normal: new THREE.Vector3(0, 0, 0) },
        faceIndex: 0,
        object: broken,
        point: new THREE.Vector3(0, 0, 0),
      });
    };

    expect(resolveStudioBg3dPlacementPointerTarget({
      camera: makeCamera(),
      clientX: 110,
      clientY: 70,
      objects: new Map([["broken", broken]]),
      rect: VIEWPORT_RECT,
    })).toBeNull();
  });

  it("rejects invalid viewports, out-of-viewport samples, non-finite cameras, and world overflow", () => {
    const base = {
      camera: makeCamera(),
      clientX: 110,
      clientY: 70,
      objects: new Map<string, THREE.Object3D>(),
      rect: VIEWPORT_RECT,
    };
    expect(resolveStudioBg3dPlacementPointerTarget({
      ...base,
      rect: { ...VIEWPORT_RECT, width: 0 },
    })).toBeNull();
    expect(resolveStudioBg3dPlacementPointerTarget({ ...base, clientX: 211 })).toBeNull();
    expect(resolveStudioBg3dPlacementPointerTarget({ ...base, clientY: Number.NaN })).toBeNull();

    const brokenCamera = makeCamera();
    brokenCamera.projectionMatrix.elements[0] = Number.NaN;
    expect(resolveStudioBg3dPlacementPointerTarget({ ...base, camera: brokenCamera })).toBeNull();

    const remoteCamera = makeCamera([20_001, 10, 0], [20_001, 0, 0]);
    expect(resolveStudioBg3dPlacementPointerTarget({ ...base, camera: remoteCamera })).toBeNull();
  });

  it("can reuse one bounded scratch allocation without retaining intersections", () => {
    const scratch = createStudioBg3dPlacementRaycastScratch();
    const input = {
      camera: makeCamera(),
      clientX: 110,
      clientY: 70,
      objects: new Map<string, THREE.Object3D>(),
      rect: VIEWPORT_RECT,
    };

    expect(resolveStudioBg3dPlacementPointerTarget(input, scratch)).toEqual({ floorPoint: [0, 0] });
    expect(resolveStudioBg3dPlacementPointerTarget(input, scratch)).toEqual({ floorPoint: [0, 0] });
    expect(scratch.intersections).toHaveLength(0);
    expect(scratch.roots).toHaveLength(0);
    expect(scratch.rootSet.size).toBe(0);
  });
});

describe("스마트 배치의 수정키 포인터 입력", () => {
  const canvas = () => { const value = document.querySelector("canvas"); if (!value) throw new Error("캔버스 누락"); return value; };
  const wheel = (options: WheelEventInit = {}) => new WheelEvent("wheel", { deltaY: 100, clientX: 110, clientY: 70, bubbles: true, cancelable: true, ...options });
  const control = (type: "keydown" | "keyup", code = "ControlLeft") =>
    new KeyboardEvent(type, { key: "Control", code, bubbles: true, cancelable: true, ctrlKey: type === "keydown" });

  it("활성 뷰포트 Alt 휠은 회전, Ctrl 휠은 양수 배율만 전달하며 일반 스크롤은 그대로 둔다", () => {
    const onScale = vi.fn(), onRotate = vi.fn(); renderController({ onScale, onRotate });
    const rotate = wheel({ altKey: true }), scale = wheel({ ctrlKey: true }), ordinary = wheel();
    canvas().dispatchEvent(rotate); window.dispatchEvent(control("keydown")); canvas().dispatchEvent(scale); canvas().dispatchEvent(ordinary);
    expect(rotate.defaultPrevented).toBe(true); expect(scale.defaultPrevented).toBe(true); expect(ordinary.defaultPrevented).toBe(false);
    expect(onRotate).toHaveBeenCalledExactlyOnceWith("clockwise"); expect(onScale).toHaveBeenCalledExactlyOnceWith(Math.exp(-0.15));
    for (const options of [{ shiftKey: true }, { ctrlKey: true, altKey: true }, { metaKey: true }, { ctrlKey: true, clientX: 0 }]) {
      const event = wheel(options); canvas().dispatchEvent(event); expect(event.defaultPrevented).toBe(false);
    }
    expect(onScale).toHaveBeenCalledOnce(); expect(onRotate).toHaveBeenCalledOnce();
  });

  it("Control 키를 누르지 않은 핀치는 소비하지 않고 좌우 키가 모두 해제되면 다시 브라우저에 넘긴다", () => {
    const onScale = vi.fn(); renderController({ onScale });
    const tryScale = () => {
      const event = wheel({ ctrlKey: true }); canvas().dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(tryScale()).toBe(false);
    window.dispatchEvent(control("keydown")); window.dispatchEvent(control("keydown", "ControlRight"));
    window.dispatchEvent(control("keyup"));
    expect(tryScale()).toBe(true);
    const input = document.createElement("input"); document.body.append(input); input.focus();
    const release = control("keyup", "ControlRight"); release.preventDefault(); input.dispatchEvent(release);
    input.blur();
    expect(tryScale()).toBe(false);
    expect(onScale).toHaveBeenCalledExactlyOnceWith(Math.exp(-0.15));
  });

  it("창 초점이나 배치 세션을 잃으면 Control과 누적 회전량을 다음 입력에 넘기지 않는다", () => {
    const onScale = vi.fn(), onRotate = vi.fn(), mounted = renderController({ onScale, onRotate });
    const partial = () => wheel({ altKey: true, deltaY: 60 });
    canvas().dispatchEvent(partial()); window.dispatchEvent(control("keydown"));
    window.dispatchEvent(new Event("blur"));
    const afterBlur = wheel({ ctrlKey: true }); canvas().dispatchEvent(afterBlur); canvas().dispatchEvent(partial());
    expect(afterBlur.defaultPrevented).toBe(false);
    window.dispatchEvent(control("keydown"));
    mounted.rendered.rerender(<StudioBg3dPlacementPointerController {...mounted.props} active={false} />);
    mounted.rendered.rerender(<StudioBg3dPlacementPointerController {...mounted.props} />);
    const afterRestart = wheel({ ctrlKey: true }); canvas().dispatchEvent(afterRestart); canvas().dispatchEvent(partial());
    expect(afterRestart.defaultPrevented).toBe(false);
    expect(onScale).not.toHaveBeenCalled(); expect(onRotate).not.toHaveBeenCalled();
  });

  it("입력기·중첩 편집기 및 비활성 뷰포트의 Ctrl 휠을 브라우저에 남긴다", () => {
    const onScale = vi.fn(), mounted = renderController({ onScale });
    window.dispatchEvent(control("keydown"));
    const input = document.createElement("input"), editable = document.createElement("div"), boundary = document.createElement("div");
    editable.setAttribute("contenteditable", ""); editable.tabIndex = 0; boundary.dataset.studioShortcutBoundary = "true"; boundary.tabIndex = 0;
    for (const element of [input, editable, boundary]) {
      document.body.append(element); element.focus(); const event = wheel({ ctrlKey: true }); canvas().dispatchEvent(event); expect(event.defaultPrevented).toBe(false);
    }
    expect(onScale).not.toHaveBeenCalled();
    mounted.rendered.rerender(<StudioBg3dPlacementPointerController {...mounted.props} active={false} />);
    const inactive = wheel({ ctrlKey: true }); canvas().dispatchEvent(inactive); expect(inactive.defaultPrevented).toBe(false);
  });

  it("활성 배치에서 +·−와 숫자패드 키를 크기 버튼과 같은 배율로 처리한다", () => {
    const onScale = vi.fn();
    renderController({ onScale });
    const keys = [
      { code: "Equal", key: "=" },
      { code: "Equal", key: "+", shiftKey: true },
      { code: "Minus", key: "-" },
      { code: "NumpadAdd", key: "+" },
      { code: "NumpadSubtract", key: "-", repeat: true },
    ];
    for (const key of keys) {
      expect(canvas().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...key }))).toBe(false);
    }
    expect(onScale.mock.calls).toEqual([[1.1], [1.1], [1 / 1.1], [1.1], [1 / 1.1]]);
  });

  it("배치 크기 키가 브라우저 단축키, 이미 처리된 키, 비활성 배치의 입력을 가로채지 않는다", () => {
    const onScale = vi.fn();
    const mounted = renderController();
    const key = (options: KeyboardEventInit = {}) =>
      new KeyboardEvent("keydown", { code: "Equal", key: "+", bubbles: true, cancelable: true, ...options });
    expect(canvas().dispatchEvent(key())).toBe(true);

    mounted.rendered.rerender(<StudioBg3dPlacementPointerController {...mounted.props} onScale={onScale} />);
    for (const options of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) {
      expect(canvas().dispatchEvent(key(options))).toBe(true);
    }
    const handled = key();
    handled.preventDefault();
    canvas().dispatchEvent(handled);
    expect(onScale).not.toHaveBeenCalled();

    mounted.rendered.rerender(<StudioBg3dPlacementPointerController {...mounted.props} onScale={onScale} active={false} />);
    expect(canvas().dispatchEvent(key())).toBe(true);
    expect(onScale).not.toHaveBeenCalled();
  });

  it("Ctrl 클릭의 반복 요청과 Shift 법선 이동을 실제 포인터에서 전달한다", () => {
    const onCommit = vi.fn<StudioBg3dPlacementPointerControllerProps["onCommit"]>(), onMove = vi.fn<StudioBg3dPlacementPointerControllerProps["onMove"]>();
    renderController({ onCommit, onMove, readPlacement: () => ({ targetKind: "surface", worldPosition: [1, 2, 3], worldNormal: [1, 0, 0], yawDegrees: 0, scaleFactor: 1, axisLock: "none" }) });
    canvas().dispatchEvent(makePointerEvent("pointerdown", { ctrlKey: true }));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith({ floorPoint: [0, 0] }, false, true);
    canvas().dispatchEvent(makePointerEvent("pointermove", { shiftKey: true }));
    canvas().dispatchEvent(makePointerEvent("pointermove", { shiftKey: true, clientX: 150 }));
    const hit = onMove.mock.calls[1]?.[0].surfaceHit; expect(hit?.point[0]).toBeGreaterThan(1);
    expect(hit?.point.slice(1)).toEqual([2, 3]); expect(hit?.normal).toEqual([1, 0, 0]);
  });
});

describe("StudioBg3dPlacementPointerController", () => {
  it("commits from the connected R3F event source when the canvas is pointer-transparent", () => {
    const onCommit = vi.fn();
    const state = fiberMock.state as {
      events: { connected: HTMLElement | undefined };
      gl: { domElement: HTMLCanvasElement };
    };
    const viewport = document.createElement("div");
    document.body.append(viewport);
    viewport.append(state.gl.domElement);
    state.events.connected = viewport;

    renderController({ onCommit });
    viewport.dispatchEvent(makePointerEvent("pointerdown"));

    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommit.mock.calls[0]?.[0]).toEqual({ floorPoint: [0, 0] });
  });

  it("does not intercept placement controls inside the connected event source", () => {
    const onCommit = vi.fn();
    const controlPointerDown = vi.fn();
    const state = fiberMock.state as {
      events: { connected: HTMLElement | undefined };
      gl: { domElement: HTMLCanvasElement };
    };
    const viewport = document.createElement("div");
    const controls = document.createElement("div");
    controls.dataset.bg3dViewportControl = "true";
    const rotateButton = document.createElement("button");
    rotateButton.addEventListener("pointerdown", controlPointerDown);
    controls.append(rotateButton);
    viewport.append(state.gl.domElement, controls);
    document.body.append(viewport);
    state.events.connected = viewport;

    renderController({ onCommit });
    const event = makePointerEvent("pointerdown");
    expect(rotateButton.dispatchEvent(event)).toBe(true);

    expect(event.defaultPrevented).toBe(false);
    expect(controlPointerDown).toHaveBeenCalledOnce();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("emits native primary-pointer hover and commit targets with Shift state", () => {
    const onMove = vi.fn();
    const onCommit = vi.fn();
    const canvas = (fiberMock.state as { gl: { domElement: HTMLCanvasElement } }).gl.domElement;
    renderController({ onCommit, onMove });

    canvas.dispatchEvent(makePointerEvent("pointermove", { shiftKey: true }));
    canvas.dispatchEvent(makePointerEvent("pointerdown", { shiftKey: true }));

    expect(onMove).toHaveBeenCalledOnce();
    expect(onMove.mock.calls[0]?.[0]).toEqual({ floorPoint: [0, 0] });
    expect(onMove.mock.calls[0]?.[1]).toBe(true);
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommit.mock.calls[0]?.[0]).toEqual({ floorPoint: [0, 0] });
    expect(onCommit.mock.calls[0]?.[1]).toBe(true);
  });

  it("blocks placement pointerdown before bubble-phase R3F selection/orbit handlers", () => {
    const onCommit = vi.fn();
    const bubbleHandler = vi.fn();
    const canvas = (fiberMock.state as { gl: { domElement: HTMLCanvasElement } }).gl.domElement;
    canvas.addEventListener("pointerdown", bubbleHandler);
    renderController({ onCommit });
    const event = makePointerEvent("pointerdown");

    expect(canvas.dispatchEvent(event)).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect(bubbleHandler).not.toHaveBeenCalled();
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("aims a primary finger tap without committing the model", () => {
    const onMove = vi.fn();
    const onCommit = vi.fn();
    const canvas = (fiberMock.state as { gl: { domElement: HTMLCanvasElement } }).gl.domElement;
    renderController({ onCommit, onMove });

    expect(canvas.dispatchEvent(makePointerEvent("pointerdown", { pointerType: "touch" }))).toBe(false);
    expect(onMove).toHaveBeenCalledExactlyOnceWith({ floorPoint: [0, 0] }, false);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("still commits a primary pen press directly", () => {
    const onMove = vi.fn();
    const onCommit = vi.fn();
    const canvas = (fiberMock.state as { gl: { domElement: HTMLCanvasElement } }).gl.domElement;
    renderController({ onCommit, onMove });

    expect(canvas.dispatchEvent(makePointerEvent("pointerdown", { pointerType: "pen" }))).toBe(false);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith({ floorPoint: [0, 0] }, false, false);
    expect(onMove).not.toHaveBeenCalled();
  });

  it("blocks but never commits secondary pointers or non-primary buttons", () => {
    const onCommit = vi.fn();
    const canvas = (fiberMock.state as { gl: { domElement: HTMLCanvasElement } }).gl.domElement;
    renderController({ onCommit });
    const secondaryPointer = makePointerEvent("pointerdown", { isPrimary: false });
    const rightButton = makePointerEvent("pointerdown", { button: 2 });

    canvas.dispatchEvent(secondaryPointer);
    canvas.dispatchEvent(rightButton);

    expect(secondaryPointer.defaultPrevented).toBe(true);
    expect(rightButton.defaultPrevented).toBe(true);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("supports Escape and bracket rotation shortcuts without hijacking text entry", () => {
    const onCancel = vi.fn();
    const onRotate = vi.fn();
    renderController({ onCancel, onRotate });

    window.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      code: "BracketLeft",
      key: "[",
    }));
    window.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      code: "BracketRight",
      key: "]",
    }));
    window.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      code: "Escape",
      key: "Escape",
    }));

    const input = document.createElement("input");
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      code: "BracketRight",
      key: "]",
    }));
    window.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      code: "BracketRight",
      ctrlKey: true,
      key: "]",
    }));
    window.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      code: "Escape",
      key: "Escape",
      repeat: true,
    }));

    expect(onRotate.mock.calls).toEqual([["counter-clockwise"], ["clockwise"]]);
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("중첩 도구·입력기·텍스트 편집이 배치 취소, 회전, 크기 조절 키를 먼저 받는다", () => {
    const onCancel = vi.fn();
    const onRotate = vi.fn();
    const onScale = vi.fn();
    renderController({ onCancel, onRotate, onScale });
    const dialog = document.createElement("div");
    dialog.dataset.studioShortcutBoundary = "true";
    const button = document.createElement("button");
    dialog.append(button);
    const input = document.createElement("input");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(dialog, input, editable);
    for (const target of [button, input, editable]) {
      target.focus();
      for (const [key, code] of [["Escape", "Escape"], ["]", "BracketRight"], ["+", "Equal"], ["-", "NumpadSubtract"]]) {
        const event = new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true });
        expect(target.dispatchEvent(event)).toBe(true);
      }
    }
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true }));
    expect(onCancel).not.toHaveBeenCalled();
    expect(onRotate).not.toHaveBeenCalled();
    expect(onScale).not.toHaveBeenCalled();
  });

  it("reads the latest callbacks and object map without rebuilding stale event closures", () => {
    const staleMove = vi.fn();
    const latestMove = vi.fn();
    const originalRef = { current: new Map<string, THREE.Object3D>() };
    const canvas = (fiberMock.state as { gl: { domElement: HTMLCanvasElement } }).gl.domElement;
    const { props, rendered } = renderController({ objectsRef: originalRef, onMove: staleMove });

    rendered.rerender(
      <StudioBg3dPlacementPointerController
        {...props}
        onMove={latestMove}
      />,
    );
    canvas.dispatchEvent(makePointerEvent("pointermove"));

    expect(staleMove).not.toHaveBeenCalled();
    expect(latestMove).toHaveBeenCalledOnce();
  });

  it("removes canvas and window listeners when inactive or unmounted", () => {
    const onCancel = vi.fn();
    const onCommit = vi.fn();
    const bubbleHandler = vi.fn();
    const canvas = (fiberMock.state as { gl: { domElement: HTMLCanvasElement } }).gl.domElement;
    canvas.addEventListener("pointerdown", bubbleHandler);
    const { props, rendered } = renderController({ onCancel, onCommit });

    rendered.rerender(
      <StudioBg3dPlacementPointerController
        {...props}
        active={false}
      />,
    );
    const inactiveEvent = makePointerEvent("pointerdown");
    expect(canvas.dispatchEvent(inactiveEvent)).toBe(true);
    expect(inactiveEvent.defaultPrevented).toBe(false);
    expect(bubbleHandler).toHaveBeenCalledOnce();
    expect(onCommit).not.toHaveBeenCalled();

    rendered.unmount();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", key: "Escape" }));
    expect(onCancel).not.toHaveBeenCalled();
  });
});
