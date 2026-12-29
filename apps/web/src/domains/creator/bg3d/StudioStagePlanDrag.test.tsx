// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Group } from "three";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StagePlanOption } from "./studio-stage-overhead-plan";
import * as contact from "./studio-stage-floor-contact";
import * as clearance from "./studio-stage-body-clearance";
import { StudioStageActorSteps } from "./StudioStageNudgeControls";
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
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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

function seatedHost() {
  const model = { id: "a", modelId: "lead", position: [0, 0, 0] as const };
  const chair = { id: "b", modelId: "stool", position: [0, 0, 0] as const };
  const seat = { center: [0, 0.44, 0] as const, floorY: 0, rotationY: 0, width: 0.4, depth: 0.4 };
  const support = vi.spyOn(contact, "stageSeatedCompanion").mockReturnValue({
    id: chair.id, key: "seat", seat, others: [], blocksMove: () => false,
    fixture: {
      id: chair.id, kind: "linden-stool", position: chair.position, fixed: false,
      heightMeters: seat.center[1] - seat.floorY,
    },
  });
  vi.spyOn(clearance, "createStageBodyClearance").mockReturnValue(step => step.x < 0);
  const ids = new Set([model.id]);
  const selectedIdsRef = { current: ids };
  const h = createHost({
    selectedIds: ids, selectedIdsRef, selectedCustomModel: model, customModels: [model, chair],
    genericModelClassifications: new Map([[model.modelId, "character"]]),
    primitiveObjectsRef: { current: new Map([[model.id, new Group()], [chair.id, new Group()]]) },
  });
  return { h, model, support, selectedIdsRef };
}

function seatedPlan() {
  const { h, support } = seatedHost();
  const nudge = vi.fn();
  const f = setup({ ...h, nudgeSceneSelection: nudge,
    sceneBaseDocument: { ...defaults, camera: { ...defaults.camera, position: [0, 1, 4], target: [0, 1, 0] } },
  }, [nodes[0], { id: "b", name: "의자" }]);
  return { f, support, nudge };
}

describe("의자에 앉은 인물의 위치 조정", () => {
  it("끌면서 부딪히는 쪽과 이동 가능한 쪽을 구분하고, 의자까지 두 점을 보여 준 뒤 한 번만 옮긴다", () => {
    const { f, nudge } = seatedPlan();
    const p = f.pointer(f.button("민준"), "touch");
    p.down();
    p.move(18, 0);
    expect(f.preview()?.getAttribute("data-blocked")).toBe("true");
    expect(screen.getByRole("status").textContent).toContain("몸이 벽이나 가구에 걸려요.");
    p.up(18, 0);
    expect(nudge).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("몸이 벽이나 가구에 걸려요.");
    expect(screen.getByRole("status").parentElement).toBe(screen.getByText("카메라 쪽").parentElement);
    p.down();
    p.move(-18, 0);
    act(() => { p.move(18, 0); p.move(-18, 0); });
    expect(screen.getByRole("status").textContent).toContain("의자와 함께 이동");
    expect(f.preview()?.hasAttribute("data-blocked")).toBe(false);
    expect(f.preview()?.querySelectorAll("line")).toHaveLength(2);
    p.up(-18, 0);
    expect(nudge).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "plan", across: -3, seatId: "b" }), 1);
    expect(f.h.selectedIds).toEqual(new Set(["a"]));
  });

  it("번호를 누른 뒤 좌판 잠금이 바뀌면 인물도 옮기지 않는다", () => {
    const { f, support, nudge } = seatedPlan();
    const p = f.pointer(f.button("민준"));
    p.down();
    p.move(-18, 0);
    support.mockReturnValue("blocked");
    p.up(-18, 0);
    expect(nudge).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("배치가 바뀌었어요.");
  });

  it("한 칸 옮긴 인물이 화면에 도착한 뒤 회전하고 선택하지 않은 손 소품의 잠금도 확인한다", () => {
    const { h, model } = seatedHost();
    const body = h.primitiveObjectsRef?.current.get(model.id);
    if (!body) throw new Error("인물 누락");
    const nudge = vi.fn();
    const moved = { ...model, position: [0.1, 0, 0] as const };
    const cup = { id: "cup", modelId: "cup-file", parentId: model.id, handGrip: { side: "right" as const } };
    const live = (locked: boolean) => [moved, { ...cup, locked }];
    let locked = false;
    const view = (held: boolean) => <StudioStageActorSteps busy={false}
      h={{ ...h, nudgeSceneSelection: nudge, customModels: live(held), getCustomModels: () => live(locked) }}
      placement={{ position: moved.position, rotationY: 0 }} />;
    const mounted = render(view(false));
    const turn = () => screen.getByRole("button", { name: "회전 +15°" });
    fireEvent.click(turn());
    expect(screen.getByRole("status").textContent).toContain("배치가 바뀌었어요.");
    expect(nudge).not.toHaveBeenCalled();
    body.position.fromArray(moved.position);
    fireEvent.click(turn());
    expect(nudge).toHaveBeenCalledExactlyOnceWith("turn", 1);
    locked = true;
    fireEvent.click(turn());
    fireEvent.click(screen.getByRole("button", { name: "가로 -10 cm" }));
    mounted.rerender(view(true));
    expect(turn()).toHaveProperty("disabled", true);
    expect(screen.getByRole("status").textContent).toContain("잠긴 물체");
    expect(nudge).toHaveBeenCalledOnce();
  });

  it("가로 버튼은 의자와 함께 한 칸만 움직이고, 높이 유지로 의자를 남겨도 잠금과 선택을 확인한다", () => {
    const { h, model, support, selectedIdsRef } = seatedHost();
    const nudge = vi.fn();
    const host = { ...h, nudgeSceneSelection: nudge };
    render(<StudioStageActorSteps h={host} busy={false} placement={{ position: model.position, rotationY: 0 }} />);
    const left = screen.getByRole("button", { name: "가로 -10 cm" });
    const fixed = screen.getByRole("checkbox", { name: "높이를 유지하고 인물만 이동" });
    fireEvent.click(left);
    expect(nudge).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "plan", across: -1, seatId: "b" }), 1);
    nudge.mockClear();
    support.mockReturnValue("blocked");
    fireEvent.click(left);
    expect(screen.getByRole("status").textContent).toContain("의자 위치와 잠금을 확인해 주세요.");
    expect(nudge).not.toHaveBeenCalled();
    fireEvent.click(fixed);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(left);
    expect(nudge).toHaveBeenCalledExactlyOnceWith("x", -1);
    selectedIdsRef.current = new Set(["b"]);
    fireEvent.click(left);
    expect(nudge).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain("배치가 바뀌었어요.");
  });
});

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

  it("정지한 카메라의 미세한 계산 오차에도 끌던 번호를 한 번만 옮긴다", () => {
    const f = setup(), p = f.pointer(f.button("민준"), "touch");
    p.down();
    f.read.mockReturnValue({ view: { ...f.view, position: [Number.EPSILON, 1, 4] }, viewportAspect: 1 });
    f.rerender(f.element(f.h));
    p.move(20, 0);
    expect(f.preview()).toBeTruthy();
    p.up(20, 0);
    expect(f.nudge).toHaveBeenCalledTimes(1);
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

  it("손 소품과 함께 고른 인물을 끌면 의자까지 따라오며 다른 물체를 추가 선택하지 않는다", () => {
    const { h, model } = seatedHost();
    const prop = { id: "cup", modelId: "cup", parentId: model.id, handGrip: { side: "left" as const } };
    const ids = new Set([model.id, prop.id]);
    const owner = new Group(), held = new Group();
    owner.add(held);
    const nudge = vi.fn();
    const f = setup({
      ...h, nudgeSceneSelection: nudge, selectedCustomModel: null, selectedIds: ids, selectedIdsRef: { current: ids },
      customModels: [...(h.customModels ?? []), prop],
      primitiveObjectsRef: { current: new Map([[model.id, owner], ["b", new Group()], [prop.id, held]]) },
    }, [nodes[0], { id: "b", name: "의자" }, { id: prop.id, name: "컵", active: true }]);
    const p = f.pointer(f.button("민준"), "touch");
    p.down();
    p.move(-18, 0);
    expect(screen.getByRole("status").textContent).toContain("의자와 함께 이동");
    p.up(-18, 0);
    expect(nudge).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "plan", seatId: "b" }), 1);
    expect(f.h.selectedIds).toEqual(new Set([model.id, prop.id]));
  });
});
