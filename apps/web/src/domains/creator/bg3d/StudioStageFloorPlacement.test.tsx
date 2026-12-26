// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Box3, Group, PerspectiveCamera, Scene, Vector3 } from "three";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import * as clearance from "./studio-stage-body-clearance";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { StudioStageFloorPlacement } from "./StudioStageFloorPlacement";

class TestPointer extends MouseEvent {
  readonly isPrimary: boolean;
  readonly pointerId: number;
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.isPrimary = init.isPrimary ?? true;
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? "mouse";
  }
}
beforeAll(() => vi.stubGlobal("PointerEvent", TestPointer));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

const at = (x = 270, y = 330) => ({ button: 0, pointerId: 1, pointerType: "touch", clientX: x, clientY: y });

function stage(overrides: Partial<Host> = {}) {
  const camera = new PerspectiveCamera(90, 1, 0.1, 100);
  camera.position.set(0, 2, 4);
  camera.updateMatrixWorld();
  const target = document.createElement("div"), track = document.createElement("div");
  document.body.append(track, target);
  const bounds = vi.spyOn(track, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 30, 400, 400));
  const selected = { current: new Set(["a"]) };
  const saving = { current: false };
  const view = { ...defaults.camera, position: [0, 2, 4] as const, target: [0, 2, 0] as const };
  const nudge = vi.fn();
  const h = createHost({
    captureRef: { current: { camera } }, captureInFlightRef: saving,
    cameraFrameLocked: true, setCameraFrameLocked: vi.fn(), updateCameraLens: vi.fn(),
    viewportApiRef: { current: { readFramingState: () => ({ view, viewportAspect: 1 }) } },
    selectedIds: selected.current, selectedIdsRef: selected, nudgeSceneSelection: nudge,
    customModels: [{ id: "a", name: "주연", modelId: "actor", position: [0, 0, 0] }],
    genericModelClassifications: new Map([["actor", "character"]]), ...overrides,
  });
  const viewport = { target, track: { current: track }, onOpen: vi.fn() };
  const element = (host: Host) => <StudioStageFloorPlacement h={host} busy={false} viewport={viewport} />;
  const mounted = render(element(h));
  const trigger = () => screen.getByRole("button", { name: "화면에서 발 위치 찍기" });
  const open = () => {
    fireEvent.click(trigger());
    const node = screen.getByRole("button", { name: "발 위치 지정" });
    vi.spyOn(node, "getBoundingClientRect").mockReturnValue(new DOMRect(5, 7, 440, 460));
    const capture = vi.fn(), release = vi.fn();
    Object.defineProperties(node, {
      setPointerCapture: { value: capture }, hasPointerCapture: { value: () => true }, releasePointerCapture: { value: release },
    });
    return { node, capture, release };
  };
  return { ...mounted, h, camera, selected, saving, nudge, bounds, open, trigger, viewport, element };
}

describe("촬영 화면에 인물 배치", () => {
  it("현재 구도를 유지하고 손을 뗄 때까지 실제 이동할 발점만 보여 준다", () => {
    const f = stage();
    const { node, capture, release } = f.open();
    expect(document.activeElement).toBe(node);
    expect(node.style.touchAction).toBe("none");
    fireEvent.pointerDown(node, at(220));
    fireEvent.pointerMove(node, at(271));
    expect(capture).toHaveBeenCalledWith(1);
    const marker = f.viewport.target.querySelector<HTMLElement>("[data-stage-foot-point]");
    expect(parseFloat(marker?.style.left ?? "")).toBeCloseTo(265);
    expect(parseFloat(marker?.style.top ?? "")).toBeCloseTo(323);
    expect(f.nudge).not.toHaveBeenCalled();
    fireEvent.pointerUp(node, at(271));
    expect(release).toHaveBeenCalledExactlyOnceWith(1);
    expect(f.nudge).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "plan", across: 10, depth: 0 }), 1);
    expect(f.h.updateCameraLens).not.toHaveBeenCalled();
    expect(f.h.setCameraFrameLocked).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "발 위치 지정" })).toBeNull();
    expect(document.activeElement).toBe(f.trigger());
  });

  it("모델의 원점과 실제 발점이 다르면 렌더한 바닥에서 이동 거리를 잰다", () => {
    const group = new Group();
    rememberStageModelFootprint(group, new Box3(new Vector3(0.2, 0, -0.1), new Vector3(0.6, 1.6, 0.1)));
    const f = stage({ primitiveObjectsRef: { current: new Map([["a", group]]) } });
    const { node } = f.open();
    fireEvent.pointerDown(node, at());
    fireEvent.pointerUp(node, at());
    expect(f.nudge).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ across: 6, depth: 0 }), 1);
  });

  it("원고 인물은 같은 배치의 원본에만 요청하고 원본이 바뀌면 안내한다", () => {
    const { characters: [actor] } = createStudioShared3dSceneSession([{
      elementId: "hero", scene: createStudioVrmSceneDocument(), label: "윤하",
      stageTransform: { position: [0, 0, 0], rotationY: 1.3 },
    }]);
    if (!actor) throw new Error("원고 인물 누락");
    const change = vi.fn(() => ({ ok: false, code: "stale-source", message: "원고에서 위치가 바뀌었어요." } as const));
    const f = stage({
      selectedIds: new Set(), selectedIdsRef: { current: new Set() },
      sharedCharacters: [actor], sharedCharacterCaptureElementIds: [actor.elementId],
      sharedCharacterStatuses: { [actor.runtimeKey]: "ready" }, commitSharedCharacterTransform: change,
      effectiveSelectedSharedCharacterElementId: actor.elementId, effectiveSelectedSharedCharacter: actor,
    });
    const scene = new Scene(), group = new Group(), model = new Group();
    model.userData.studioShared3dCharacterElementId = actor.elementId;
    group.add(model);
    scene.add(f.camera, group);
    const remove = registerStudioSixPassActor(group, actor);
    try {
      const { node } = f.open();
      fireEvent.pointerDown(node, at());
      fireEvent.pointerUp(node, at());
      expect(change).toHaveBeenCalledExactlyOnceWith({
        elementId: actor.elementId, expectedRuntimeKey: actor.runtimeKey, expectedPlacementHash: actor.placementHash,
        transform: { position: [1, 0, 0], rotationY: actor.stageTransform.rotationY },
      });
      expect(screen.getByText("원고에서 위치가 바뀌었어요.")).toBeTruthy();
      expect(f.nudge).not.toHaveBeenCalled();
    } finally {
      remove?.();
    }
  });

  it("일단 놓은 자리가 막혀 있으면 이유를 알리고 같은 화면에서 다시 지정한다", () => {
    const probe = vi.spyOn(clearance, "createStageBodyClearance").mockReturnValue(step => step.x < 0);
    try {
      const f = stage();
      const { node } = f.open();
      fireEvent.pointerDown(node, at());
      fireEvent.pointerUp(node, at());
      fireEvent.pointerOut(node, at());
      expect(screen.getByText("몸이 벽이나 가구에 걸려요")).toBeTruthy();
      expect(document.querySelector("[data-stage-foot-point]")).toBeNull();
      fireEvent.keyDown(node, { key: "ArrowRight" });
      expect(f.nudge).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(node);
      fireEvent.keyDown(node, { key: "ArrowLeft" });
      expect(f.nudge).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ across: -1, depth: 0 }), 1);
    } finally {
      probe.mockRestore();
    }
  });

  it("마우스로 바닥을 훑다가 화면을 벗어나면 발 표시와 이동 거리를 지운다", () => {
    const f = stage();
    const { node } = f.open();
    const pointer = { ...at(), pointerType: "mouse" };
    fireEvent.pointerMove(node, pointer);
    expect(document.querySelector("[data-stage-foot-point]")).toBeTruthy();
    fireEvent.pointerOut(node, pointer);
    expect(document.querySelector("[data-stage-foot-point]")).toBeNull();
    expect(screen.getByText("발을 놓을 바닥을 짚으세요")).toBeTruthy();
    expect(f.nudge).not.toHaveBeenCalled();
  });

  it("하늘을 누르면 안내하고 현재 발점을 다시 누르면 빈 이력을 남기지 않는다", () => {
    const f = stage();
    const { node } = f.open();
    fireEvent.pointerDown(node, at(220, 50));
    fireEvent.pointerUp(node, at(220, 50));
    fireEvent.pointerOut(node, at(220, 50));
    expect(screen.getByText("가까운 바닥을 짚어 주세요")).toBeTruthy();
    fireEvent.pointerDown(node, at(220));
    fireEvent.pointerUp(node, at(220));
    expect(screen.queryByRole("button", { name: "발 위치 지정" })).toBeNull();
    expect(f.nudge).not.toHaveBeenCalled();
  });

  it.each(["Escape", "lost", "cancel", "blur", "resize", "second", "scroll", "outside", "selection", "scope",
    "position", "frame", "capture", "bounds", "lock", "unmount"])("%s 도중 바뀐 장면에는 놓지 않는다", reason => {
    const f = stage();
    const { node, release } = f.open();
    fireEvent.pointerDown(node, at());
    switch (reason) {
      case "Escape": fireEvent.keyDown(node, { key: "Escape" }); break;
      case "lost": fireEvent(node, new PointerEvent("lostpointercapture", { ...at(), bubbles: true })); break;
      case "cancel": fireEvent.pointerCancel(node, at()); break;
      case "blur": fireEvent.blur(window); break;
      case "resize": fireEvent.resize(window); break;
      case "second": fireEvent.pointerDown(document.body, { isPrimary: false, pointerId: 2 }); break;
      case "scroll": fireEvent.scroll(window); break;
      case "outside": fireEvent.pointerDown(document.body); break;
      case "selection": f.selected.current = new Set(["b"]); break;
      case "scope": Object.assign(f.h, { cutDocumentKey: "다른 컷" }); break;
      case "position": Object.assign(f.h, { getCustomModels: () => [{ ...f.h.customModels?.[0], position: [0.1, 0, 0] }] }); break;
      case "frame": f.camera.position.x += 1; f.camera.updateMatrixWorld(); break;
      case "capture": f.saving.current = true; break;
      case "bounds": f.bounds.mockReturnValue(new DOMRect(20, 30, 390, 400)); break;
      case "lock": f.rerender(f.element({ ...f.h, frozenCut: true })); break;
      case "unmount": f.unmount(); break;
    }
    fireEvent.pointerUp(node, at());
    expect(release).toHaveBeenCalledTimes(1);
    expect(f.nudge).not.toHaveBeenCalled();
  });

  it("취소 버튼과 키보드에서 빠져나올 때 위치를 기록하지 않는다", () => {
    const f = stage();
    f.open();
    const exit = screen.getByRole("button", { name: "발 위치 지정 취소" });
    fireEvent.pointerDown(exit, at());
    fireEvent.click(exit);
    expect(document.activeElement).toBe(f.trigger());
    fireEvent.click(f.open().node, { detail: 0 });
    expect(screen.queryByRole("button", { name: "발 위치 지정" })).toBeNull();
    expect(f.nudge).not.toHaveBeenCalled();
  });

  it("원고만 먼저 이동하고 화면이 갱신되기 전에는 같은 이동을 다시 적용하지 않는다", () => {
    const group = new Group();
    const f = stage({ primitiveObjectsRef: { current: new Map([["a", group]]) },
      customModels: [{ id: "a", modelId: "actor", position: [1, 0, 0] }] });
    const { node } = f.open();
    fireEvent.pointerDown(node, at());
    fireEvent.pointerUp(node, at());
    expect(f.nudge).not.toHaveBeenCalled();
    expect(screen.getByText("인물이 보이면 다시 눌러 주세요.")).toBeTruthy();
    group.position.x = 1;
    group.updateMatrixWorld(true);
    const again = f.open().node;
    fireEvent.pointerDown(again, at());
    fireEvent.pointerUp(again, at());
    expect(f.nudge).not.toHaveBeenCalled();
  });

  it("방향키 한 번으로 카메라 기준 한 칸을 움직인다", () => {
    const f = stage();
    fireEvent.keyDown(f.open().node, { key: "ArrowRight" });
    expect(f.nudge).toHaveBeenCalledExactlyOnceWith({ kind: "plan", across: 1, depth: 0,
      right: { x: 1, z: 0 }, toward: { x: -0, z: 1 } }, 1);
  });

  it("선택이 비었거나 여러 명인 경우 및 소품에는 도구를 열지 않는다", () => {
    const f = stage({ selectedIds: new Set(), selectedIdsRef: undefined });
    for (const patch of [{}, { selectedIds: new Set(["a", "b"]) }, { selectedIds: new Set(["a"]), genericModelClassifications: new Map([["actor", "prop"]]) }]) {
      f.rerender(f.element({ ...f.h, ...patch }));
      expect(screen.queryByRole("button", { name: "화면에서 발 위치 찍기" })).toBeNull();
    }
  });

  it("인물과 손 소품을 함께 고르면 발 위치를 찍을 수 있지만 누른 뒤 손이 바뀌면 취소한다", () => {
    const ids = new Set(["a", "cup"]);
    const actor = { id: "a", modelId: "actor", position: [0, 0, 0] as const };
    const prop = { id: "cup", modelId: "cup", parentId: "a", handGrip: { side: "left" as const } };
    let side: "left" | "right" = "left";
    const f = stage({ selectedIds: ids, selectedIdsRef: { current: ids }, customModels: [actor, prop],
      getCustomModels: () => [actor, { ...prop, handGrip: { side } }] });
    const { node } = f.open();
    fireEvent.pointerDown(node, at());
    fireEvent.pointerUp(node, at());
    expect(f.nudge).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "plan", across: 10, depth: 0 }), 1);
    const next = f.open().node;
    fireEvent.pointerDown(next, at());
    side = "right";
    fireEvent.pointerUp(next, at());
    expect(f.nudge).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "발 위치 지정" })).toBeNull();
  });
});
