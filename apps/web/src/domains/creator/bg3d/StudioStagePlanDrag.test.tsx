// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Group } from "three";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StagePlanOption } from "./studio-stage-overhead-plan";
import StudioStageOverheadPlan from "./StudioStageOverheadPlan";

class TestPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly isPrimary: boolean;
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.isPrimary = init.isPrimary ?? true;
    this.pointerType = init.pointerType ?? "mouse";
  }
}
beforeAll(() => vi.stubGlobal("PointerEvent", TestPointerEvent));
afterAll(() => vi.unstubAllGlobals());
afterEach(cleanup);

const nodes = [{ id: "a", name: "민준", active: true }, { id: "b", name: "서연", active: true }];

function setup(overrides: Partial<Host> = {}, options: readonly StagePlanOption[] = nodes) {
  const onPick = vi.fn(), nudge = vi.fn();
  const view: StudioBg3dCameraSettings = { ...defaults.camera, position: [0, 1, 4], target: [0, 1, 0] };
  const read = vi.fn(() => ({ view, viewportAspect: 1 }));
  const h = createHost({ viewportApiRef: { current: { readFramingState: read } },
    selectedIds: new Set(["a", "b"]), nudgeSceneSelection: nudge, cameraFrameLocked: true,
    setCameraFrameLocked: vi.fn(), updateCameraLens: vi.fn(), customModels: [
      { id: "a", modelId: "male", position: [0, 0.8, 0] }, { id: "b", modelId: "female", position: [0, 0.2, 0] },
    ], ...overrides });
  const element = (host: Host) => <StudioStageOverheadPlan h={host} nodes={options} busy={false} onPick={onPick} />;
  const mounted = render(element(h));
  const grid = mounted.container.querySelector<HTMLElement>("[data-stage-plan-grid]");
  if (!grid) throw new Error("평면도 누락");
  const rect = new DOMRect(20, 30, 180, 140);
  vi.spyOn(grid, "getBoundingClientRect").mockReturnValue(rect);
  const preview = () => grid.querySelector("[data-stage-plan-preview]");
  const button = (name: string) => screen.getByRole("button", { name: "평면에서 " + name + " 선택" });
  function pointer(target: HTMLElement, pointerType = "mouse") {
    const capture = vi.fn(), release = vi.fn();
    Object.defineProperties(target, {
      setPointerCapture: { value: capture }, hasPointerCapture: { value: () => true }, releasePointerCapture: { value: release },
    });
    const x = rect.left + Number.parseFloat(target.style.left) * rect.width / 100;
    const y = rect.top + Number.parseFloat(target.style.top);
    const at = (dx = 0, dy = 0) => ({ clientX: x + dx, clientY: y + dy, button: 0, pointerId: 1, pointerType });
    const down = () => fireEvent.pointerDown(target, at());
    const move = (dx: number, dy: number) => fireEvent.pointerMove(target, at(dx, dy));
    const up = (dx: number, dy: number) => fireEvent.pointerUp(target, at(dx, dy));
    return { capture, release, at, down, move, up };
  }
  return { ...mounted, h, view, read, element, onPick, nudge, pointer, button, grid, preview };
}

describe("평면도에서 선택한 번호 끌기", () => {
  it.each(["mouse", "touch"])("%s 드래그는 겹쳐서 밀린 번호를 잡아도 발점 기준으로 움직이고 한 번만 기록한다", input => {
    const f = setup();
    const target = f.button("서연");
    const p = f.pointer(target, input);
    expect(target.style.touchAction).toBe("none");
    expect(target.className).toContain("size-11");
    p.down();
    p.move(-7, 8);
    p.move(-19, 25);
    expect(p.capture).toHaveBeenCalledExactlyOnceWith(1);
    expect(f.nudge).not.toHaveBeenCalled();
    const lines = f.preview()?.querySelectorAll("line");
    expect(lines).toHaveLength(2);
    expect(lines?.[1].getAttribute("x1")).toBe("90");
    expect(lines?.[1].getAttribute("y1")).toBe("70");
    expect(screen.getByRole("status").textContent).toBe("이동 50 cm");
    p.up(-19, 25);
    p.up(-19, 25);
    fireEvent.click(target, { detail: 1 });
    expect(f.preview()).toBeNull();
    expect(f.onPick).not.toHaveBeenCalled();
    expect(f.nudge).toHaveBeenCalledExactlyOnceWith({
      kind: "plan", across: -3, depth: 4, right: { x: 1, z: 0 }, toward: { x: -0, z: 1 },
    }, 1);
    expect(p.release).toHaveBeenCalledOnce();
    expect(f.h.setCameraFrameLocked).not.toHaveBeenCalled();
    expect(f.h.updateCameraLens).not.toHaveBeenCalled();
    expect(f.h.selectedIds).toEqual(new Set(["a", "b"]));
    p.down();
    p.up(1, 1);
    fireEvent.click(target, { detail: 1 });
    expect(f.onPick).toHaveBeenCalledExactlyOnceWith("b");
    expect(f.nudge).toHaveBeenCalledOnce();
  });

  it("미선택 번호와 여백은 스크롤을 가로채지 않고 짧게 누르거나 키보드로 고를 수 있다", () => {
    const f = setup({ selectedIds: new Set(["a"]) }, [nodes[0], { ...nodes[1], active: false }]);
    const target = f.button("서연"), p = f.pointer(target, "touch");
    expect(f.grid.style.touchAction).not.toBe("none");
    expect(target.style.touchAction).not.toBe("none");
    p.down();
    p.move(0, 30);
    p.up(0, 30);
    expect(p.capture).not.toHaveBeenCalled();
    expect(f.nudge).not.toHaveBeenCalled();
    fireEvent.click(target, { detail: 0 });
    expect(f.onPick).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("원고 인물을 사선 시점에서 옮겨도 세로 위치와 회전, 원본 확인값을 유지한다", () => {
    const { characters: [actor] } = createStudioShared3dSceneSession([
      { elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument(),
        stageTransform: { position: [1, 0.32, -2], rotationY: 0.4 } },
    ]);
    if (!actor) throw new Error("원고 인물 누락");
    const commit = vi.fn(() => ({ ok: false, code: "stale-source", message: "배치를 확인하세요." } as const));
    const f = setup({
      selectedIds: new Set(), effectiveSelectedSharedCharacterElementId: actor.elementId, effectiveSelectedSharedCharacter: actor,
      sharedCharacters: [actor], sharedCharacterCaptureElementIds: [actor.elementId], sharedCharacterStatuses: { [actor.runtimeKey]: "ready" },
      commitSharedCharacterTransform: commit,
      viewportApiRef: { current: { readFramingState: () => ({
        viewportAspect: 1, view: { ...defaults.camera, position: [3, 2, 4], target: [0, 1, 0] },
      }) } },
    }, [{ id: "linked:lead", linkedId: "lead", name: "루미", active: true }]);
    const p = f.pointer(f.button("루미"), "touch");
    p.down();
    p.move(19, 25);
    expect(commit).not.toHaveBeenCalled();
    p.up(19, 25);
    expect(commit).toHaveBeenCalledExactlyOnceWith({
      elementId: actor.elementId, expectedRuntimeKey: actor.runtimeKey, expectedPlacementHash: actor.placementHash,
      transform: { position: [1.48, 0.32, -1.86], rotationY: 0.4 },
    });
    expect(f.nudge).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("배치를 확인하세요.");
  });

  it.each(["Escape", "blur", "pointercancel", "lostpointercapture", "outside", "resize", "scroll", "second", "lock", "selection", "camera", "unmount"])(
    "%s 취소 뒤 손을 놓거나 합성 클릭이 와도 배치와 선택을 바꾸지 않는다", reason => {
      const f = setup(), target = f.button("민준"), p = f.pointer(target);
      p.down();
      p.move(20, 0);
      expect(f.preview()).toBeTruthy();
      switch (reason) {
        case "Escape": expect(fireEvent.keyDown(target, { key: "Escape" })).toBe(false); break;
        case "blur": fireEvent(window, new Event("blur")); break;
        case "pointercancel": fireEvent.pointerCancel(target, p.at()); break;
        case "lostpointercapture": fireEvent(target, new PointerEvent("lostpointercapture", { ...p.at(), bubbles: true })); break;
        case "outside": p.up(0, -180); break;
        case "resize": fireEvent(window, new Event("resize")); break;
        case "scroll": fireEvent.scroll(f.grid); break;
        case "second": fireEvent.pointerDown(document.body, { isPrimary: false, pointerId: 2 }); break;
        case "lock": f.rerender(f.element({ ...f.h, frozenCut: true })); break;
        case "selection": f.rerender(f.element({ ...f.h, selectedIds: new Set(["b"]) })); break;
        case "camera": f.read.mockReturnValue({ view: { ...f.view, position: [4, 1, 0] }, viewportAspect: 1 }); break;
        case "unmount": f.unmount(); break;
      }
      p.up(20, 0);
      fireEvent.click(target, { detail: 1 });
      expect(p.release).toHaveBeenCalledOnce();
      expect(f.nudge).not.toHaveBeenCalled();
      expect(f.onPick).not.toHaveBeenCalled();
      if (reason !== "unmount") expect(f.preview()).toBeNull();
    },
  );

  it("조절 중 다른 작업에서 같은 도형의 위치를 바꾸면 이전 끌기를 폐기한다", () => {
    const f = setup({ customModels: [], selectedIds: new Set(["a"]),
      primitives: [{ id: "a", position: [0, 0, 0] }] }, [nodes[0]]);
    const p = f.pointer(f.button("민준"));
    p.down();
    p.move(23, -10);
    expect(f.preview()).toBeTruthy();
    f.rerender(f.element({ ...f.h, primitives: [{ id: "a", position: [0.4, 0, 0] }] }));
    expect(f.preview()).toBeNull();
    p.up(23, -10);
    expect(f.nudge).not.toHaveBeenCalled();
  });

  it("끌다가 제자리로 돌아오면 빈 이력과 합성 클릭을 남기지 않는다", () => {
    const f = setup(), target = f.button("민준"), p = f.pointer(target);
    p.down();
    p.move(20, 10);
    p.move(0, 0);
    p.up(0, 0);
    fireEvent.click(target, { detail: 1 });
    expect(f.onPick).not.toHaveBeenCalled();
    expect(f.nudge).not.toHaveBeenCalled();
    fireEvent.click(target, { detail: 0 });
    expect(f.onPick).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("손에 쥔 소품 단독으로는 끌 수 없고 부모 인물까지 고르면 함께 움직인다", () => {
    const owner = new Group(), held = new Group();
    owner.add(held);
    const f = setup({ selectedIds: new Set(["b"]), customModels: [{ id: "a", modelId: "male" },
      { id: "b", modelId: "cup", parentId: "a", handGrip: { side: "left" } }],
      primitiveObjectsRef: { current: new Map([["a", owner], ["b", held]]) },
    }, [{ ...nodes[0], active: false }, nodes[1]]);
    const target = f.button("서연");
    expect(target.style.touchAction).not.toBe("none");
    const p = f.pointer(target);
    p.down();
    p.up(20, 0);
    expect(p.capture).not.toHaveBeenCalled();
    expect(f.nudge).not.toHaveBeenCalled();
    f.rerender(<StudioStageOverheadPlan nodes={nodes} h={{ ...f.h, selectedIds: new Set(["a", "b"]) }} onPick={f.onPick} busy={false} />);
    p.down();
    p.up(20, 0);
    expect(f.nudge).toHaveBeenCalledOnce();
  });
});
