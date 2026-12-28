// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Group } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { StudioStageObjectPicker } from "./StudioStageObjectPicker";

afterEach(cleanup);

const open = async () => {
  fireEvent.click(screen.getByRole("button", { name: "위에서 배치" }));
  return within(await screen.findByRole("group", { name: "위에서 본 장면" }, { timeout: 15_000 }));
};

function scene() {
  const { characters: [actor] } = createStudioShared3dSceneSession([
    { elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument() },
  ]);
  if (!actor) throw new Error("연결할 원고 인물이 없습니다.");
  const view: StudioBg3dCameraSettings = { ...defaults.camera, position: [0, 2, 4], target: [0, 1, 0] };
  const read = vi.fn(() => ({ view, viewportAspect: 1 }));
  const h = createHost({
    sharedCharacters: [actor], sharedCharacterCaptureElementIds: [actor.elementId],
    sharedCharacterStatuses: { [actor.runtimeKey]: "ready" },
    setSelectedSharedCharacterElementId: vi.fn(), commitSharedCharacterTransform: vi.fn(),
    selectedIds: new Set(["guest"]), selectSceneEntity: vi.fn(), nudgeSceneSelection: vi.fn(),
    customModels: [
      { id: "guest", name: "지후", modelId: "male", position: [0.6, 0, 0.8], rotation: [0, Math.PI, 0] },
      { id: "linked:lead", name: "정류장", modelId: "room", position: [0, 0, 0] },
    ],
    genericModelClassifications: new Map([["male", "character"]]),
    cameraFrameLocked: true, viewportApiRef: { current: { readFramingState: read } },
    setCameraFrameLocked: vi.fn(), updateCameraLens: vi.fn(), captureCurrentFraming: vi.fn(),
  });
  return { h, actor, view, read };
}

describe("장면 물체 선택기의 평면도", () => {
  it("열기 전에는 측정하지 않고 원고·배경의 ID가 충돌해도 같은 선택 경로를 사용한다", async () => {
    const { h, read, actor } = scene();
    const mounted = render(<StudioStageObjectPicker h={h} busy={false} />);
    expect(read).not.toHaveBeenCalled();
    const plan = await open();
    const selected = () => mounted.container.querySelector("[data-stage-plan-selection]")?.textContent;
    expect(selected()).toContain("1번 선택 지후");
    const guest = plan.getByRole("button", { name: "평면에서 지후 선택" });
    expect(guest.getAttribute("aria-pressed")).toBe("true");
    guest.focus();
    expect(document.activeElement).toBe(guest);
    expect(plan.getByText("1번과 2번 · 1.00 m")).toBeTruthy();
    expect(plan.getByText("1번이 80 cm 앞")).toBeTruthy();
    fireEvent.click(plan.getByRole("button", { name: "평면에서 정류장 선택" }));
    expect(h.selectSceneEntity).toHaveBeenCalledExactlyOnceWith("linked:lead", false);
    const linked = plan.getByRole("button", { name: "2. 루미 · 원고 인물" });
    linked.focus();
    fireEvent.click(linked);
    expect(h.setSelectedIds).toHaveBeenCalledExactlyOnceWith(new Set());
    expect(h.setSelectedSharedCharacterElementId).toHaveBeenCalledExactlyOnceWith(actor.elementId);
    mounted.rerender(<StudioStageObjectPicker h={{ ...h, selectedIds: new Set(), effectiveSelectedSharedCharacterElementId: actor.elementId }} busy={false} />);
    expect(plan.getByRole("button", { name: "평면에서 루미 · 원고 인물 선택" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("combobox")).toHaveProperty("value", ":linked:lead");
    expect(selected()).toContain("2번 선택 루미 · 원고 인물");
    expect(selected()).not.toContain("지후");
    expect(document.activeElement).toBe(linked);
    fireEvent.click(screen.getByRole("button", { name: "여러 개 선택" }));
    expect(screen.queryByRole("group", { name: "위에서 본 장면" })).toBeNull();
    for (const call of [h.focusSelectedEntity, h.nudgeSceneSelection, h.setCameraFrameLocked, h.applyCameraPreset,
      h.updateCameraLens, h.captureCurrentFraming, h.commitSharedCharacterTransform]) expect(call).not.toHaveBeenCalled();
  });

  it("보이는 물체 중 준비된 것만 표시하고, 잠긴 상위 물체와 작업 중인 장면을 보호한다", async () => {
    const { h, actor } = scene();
    const guarded = {
      ...h, sharedCharacterStatuses: { [actor.runtimeKey]: "loading" as const }, readyCloneIds: new Set(["guest"]),
      primitives: [
        { id: "hidden", visible: false, name: "숨긴 컵", position: [0, 0, 1] as const },
        { id: "locked", locked: true, name: "의자", position: [2, 0, 1] as const },
        { id: "prop", parentId: "locked", name: "가방", position: [1, 0, 1] as const },
        { id: "props", name: "동전", position: [1, 0, 1] as const },
        { id: "coin", name: "동전", position: [1, 0, 1] as const },
      ],
    };
    const mounted = render(<StudioStageObjectPicker h={guarded} busy={false} />);
    const plan = await open();
    expect(plan.queryByRole("button", { name: /루미|정류장|숨긴 컵|가방/u })).toBeNull();
    expect(plan.getByRole("button", { name: "평면에서 의자 · 잠김 선택" })).toHaveProperty("disabled", true);
    fireEvent.click(plan.getByRole("button", { name: "평면에서 2. 동전 선택" }));
    expect(h.selectSceneEntity).toHaveBeenCalledExactlyOnceWith("coin", false);
    for (const blocked of [{ busy: true, frozenCut: false }, { busy: false, frozenCut: true }]) {
      mounted.rerender(<StudioStageObjectPicker h={{ ...guarded, frozenCut: blocked.frozenCut }} busy={blocked.busy} />);
      expect(plan.getByRole("button", { name: "평면에서 지후 선택" })).toHaveProperty("disabled", true);
    }
  });

  it("여러 개 선택을 유지하고 선택 일부가 보이지 않으면 평면도에서 함께 움직이지 않는다", async () => {
    const { h } = scene();
    const together = { ...h, selectedIds: new Set(["guest", "linked:lead"]) };
    const mounted = render(<StudioStageObjectPicker h={together} busy={false} />);
    const plan = await open();
    expect(screen.getByRole("combobox")).toHaveProperty("value", "");
    expect(plan.getAllByRole("button", { name: /^평면에서/u, pressed: true })).toHaveLength(2);
    expect(plan.getByText("2개 함께 · 10 cm씩")).toBeTruthy();
    const selected = () => mounted.container.querySelector("[data-stage-plan-selection]");
    expect(selected()?.textContent).toContain("지후");
    expect(selected()?.textContent).toContain("정류장");
    fireEvent.click(plan.getByRole("button", { name: "화면 오른쪽으로 10 cm" }));
    expect(h.nudgeSceneSelection).toHaveBeenCalledExactlyOnceWith({ x: 1, z: 0 }, 1);
    expect(h.selectSceneEntity).not.toHaveBeenCalled();
    mounted.rerender(<StudioStageObjectPicker h={{ ...together, readyCloneIds: new Set(["guest"]) }} busy={false} />);
    expect(plan.getByRole("status").textContent).toContain("모두 보일 때");
    expect(selected()).toBeNull();
    expect(plan.queryByRole("group", { name: "카메라 기준 이동" })).toBeNull();
  });

  it("평면도에서는 손에서 소품만 빼내지 않고 인물을 함께 선택한 뒤 움직인다", async () => {
    const { h } = scene();
    const [actor, cup] = h.customModels ?? [];
    if (!actor || !cup) throw new Error("인물과 소품이 필요해요.");
    const customModels = [actor, { ...cup, modelId: "cup", name: "잔", parentId: actor.id, handGrip: { side: "right" as const, before: [] } }];
    const body = new Group();
    const primitiveObjectsRef = { current: new Map([[actor.id, body], [cup.id, new Group()]]) };
    const grip = { ...h, customModels, primitiveObjectsRef, selectedIds: new Set([cup.id]) };
    const mounted = render(<StudioStageObjectPicker h={grip} busy={false} />);
    const plan = await open();
    const move = () => plan.getByRole("button", { name: "화면 오른쪽으로 10 cm" });
    expect(plan.getByRole("status").textContent).toContain("손에서 분리");
    expect(move()).toHaveProperty("disabled", true);
    fireEvent.click(move());
    expect(h.nudgeSceneSelection).not.toHaveBeenCalled();
    mounted.rerender(<StudioStageObjectPicker h={{ ...grip, selectedIds: new Set([cup.id, actor.id]) }} busy={false} />);
    expect(plan.queryByText(/손에서 분리/u)).toBeNull();
    // 화면이 아직 원고 좌표를 따라오지 못했다면 손 소품이 있어도 이전 발점에서 옮기지 않는다.
    fireEvent.click(move());
    expect(h.nudgeSceneSelection).not.toHaveBeenCalled();
    if (!actor.position || !actor.rotation) throw new Error("인물의 원고 위치가 필요해요.");
    body.position.set(...actor.position);
    body.rotation.set(...actor.rotation);
    body.updateMatrixWorld(true);
    fireEvent.click(move());
    expect(h.nudgeSceneSelection).toHaveBeenCalledOnce();
  });

  it("카메라 방향을 누르는 순간에 읽고 선택한 물체를 단일 명령으로 이동한다", async () => {
    const { h, view, read } = scene();
    render(<StudioStageObjectPicker h={h} busy={false} />);
    const plan = await open();
    read.mockReturnValue({ view: { ...view, position: [4, 2, 0] }, viewportAspect: 1 });
    fireEvent.click(plan.getByRole("button", { name: "카메라 쪽으로 10 cm" }));
    expect(h.nudgeSceneSelection).toHaveBeenCalledExactlyOnceWith({ x: 1, z: 0 }, 1);
    read.mockReturnValue({ view: { ...view, position: [0, 8, 0] }, viewportAspect: 1 });
    fireEvent.click(plan.getByRole("button", { name: "화면 왼쪽으로 10 cm" }));
    expect(h.nudgeSceneSelection).toHaveBeenCalledOnce();
    for (const call of [h.setCameraFrameLocked, h.applyCameraPreset, h.updateCameraLens, h.commitSharedCharacterTransform]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  it("원고 인물도 촬영축을 따라 한 번에 이동하고 기준점과 높이·몸 방향을 보존한다", async () => {
    const { h, view, actor, read } = scene();
    const commit = vi.fn(() => ({ ok: false, code: "stale-source", message: "인물의 위치를 다시 확인하세요." } as const));
    const focused = { ...h, effectiveSelectedSharedCharacterElementId: actor.elementId,
      effectiveSelectedSharedCharacter: actor, selectedIds: new Set<string>(), commitSharedCharacterTransform: commit };
    read.mockReturnValue({ view: { ...view, position: [3, 2, 4] }, viewportAspect: 1 });
    const mounted = render(<StudioStageObjectPicker h={focused} busy={false} />);
    const plan = await open();
    const left = plan.getByRole("button", { name: "화면 왼쪽으로 10 cm" });
    fireEvent.click(left);
    expect(plan.getByRole("status").textContent).toBe("인물의 위치를 다시 확인하세요.");
    const { position, rotationY } = actor.stageTransform;
    expect(commit).toHaveBeenCalledExactlyOnceWith({
      elementId: actor.elementId, expectedRuntimeKey: actor.runtimeKey, expectedPlacementHash: actor.placementHash,
      transform: { position: [position[0] - 0.08, position[1], position[2] + 0.06], rotationY },
    });
    mounted.rerender(<StudioStageObjectPicker h={{ ...focused, frozenCut: true }} busy={false} />);
    expect(left).toHaveProperty("disabled", true);
    fireEvent.click(left);
    expect(commit).toHaveBeenCalledOnce();
    expect(h.nudgeSceneSelection).not.toHaveBeenCalled();
    expect(h.setCameraFrameLocked).not.toHaveBeenCalled();
  });

  it("화면이 뒤집혀도 좌우만 반전하고 카메라 쪽을 유지하며 90° 기울기에서는 이동을 막는다", async () => {
    const { h, read, view } = scene();
    const straight: StudioBg3dCameraSettings = { ...view, position: [0, 1, 4] };
    read.mockReturnValue({ view: { ...straight, up: [0, -1, 0] }, viewportAspect: 1 });
    render(<StudioStageObjectPicker h={h} busy={false} />);
    const plan = await open();
    const guest = plan.getByRole("button", { name: "평면에서 지후 선택" });
    expect(Number.parseFloat(guest.style.left)).toBeLessThan(50);
    expect(plan.getByText("1번이 80 cm 앞")).toBeTruthy();
    fireEvent.click(plan.getByRole("button", { name: "화면 오른쪽으로 10 cm" }));
    expect(h.nudgeSceneSelection).toHaveBeenCalledWith({ x: -1, z: 0 }, 1);
    fireEvent.click(plan.getByRole("button", { name: "카메라 쪽으로 10 cm" }));
    expect(h.nudgeSceneSelection).toHaveBeenCalledWith({ x: -0, z: 1 }, 1);
    read.mockReturnValue({ view: { ...straight, up: [1, 0, 0] }, viewportAspect: 1 });
    fireEvent.click(plan.getByRole("button", { name: "화면 왼쪽으로 10 cm" }));
    expect(h.nudgeSceneSelection).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(plan.getByRole("status").textContent).toContain("90°"));
    expect(plan.queryByRole("button")).toBeNull();
  });

  it("실시간 카메라 축이 달라지면 카드의 앞뒤 관계도 갱신하고 수직 시점에서는 방향을 추정하지 않는다", async () => {
    const { h, read, view } = scene();
    render(<StudioStageObjectPicker h={h} busy={false} />);
    const plan = await open();
    expect(plan.getByText("1번이 80 cm 앞")).toBeTruthy();
    read.mockReturnValue({ view: { ...view, position: [-2, 2, 0] }, viewportAspect: 1 });
    await waitFor(() => expect(plan.getByText("2번이 60 cm 앞")).toBeTruthy());
    read.mockReturnValue({ view: { ...view, position: [0, 2, 0] }, viewportAspect: 1 });
    await waitFor(() => expect(plan.getByRole("status").textContent).toContain("카메라 방향"));
    expect(plan.queryByRole("button")).toBeNull();
  });
});
