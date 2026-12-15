// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { BoxGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { applyStudioBg3dSmartPlacementSelection, prepareStudioBg3dSmartPlacementSelection } from "./studio-bg3d-smart-placement-selection";
import { createStudioBg3dSmartPlacementGeometry, resolveStudioBg3dSmartPlacementTransform } from "./studio-bg3d-smart-placement-geometry";
import { createStudioBg3dPlacementSession, type StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { useStudioBg3dSmartPlacement } from "./useStudioBg3dSmartPlacement";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dViewportHostRef } from "./useStudioBg3dViewportHost";

const box = (id: string, patch: Partial<BgPrimitive> = {}): BgPrimitive => ({ id, name: id, kind: "box", color: "#ffffff", position: [0, 0.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1], ...patch });
const disposes: (() => void)[] = [];
afterEach(() => { cleanup(); for (const dispose of disposes.splice(0)) dispose(); document.body.replaceChildren(); });
function fixture(primitives: BgPrimitive[] = [box("box")]) {
  const document = adaptStudioBg3dRuntimeToDocument({ primitives, customModels: [], attachmentByStorageModelId: new Map() }).document;
  const geometry = new BoxGeometry(), material = new MeshBasicMaterial(), objects = new Map<string, Object3D>(), scene = new Group();
  disposes.push(() => { geometry.dispose(); material.dispose(); });
  for (const primitive of primitives) {
    const mesh = new Mesh(geometry, material); mesh.position.fromArray(primitive.position); mesh.rotation.set(...primitive.rotation); mesh.scale.fromArray(primitive.scale); objects.set(primitive.id, mesh);
  }
  for (const primitive of primitives) { const object = objects.get(primitive.id); if (object) (objects.get(primitive.parentId ?? "") ?? scene).add(object); }
  scene.updateWorldMatrix(true, true);
  const snapshot: StudioBg3dCanonicalDocumentSnapshot = { document, primitives, customModels: [], revision: 0 };
  return { document, objects, snapshot };
}
function pose(selection: ReturnType<typeof prepareStudioBg3dSmartPlacementSelection>, yawDegrees = 0) {
  const geometry = createStudioBg3dSmartPlacementGeometry({ bounds: selection.bounds }); if (!geometry) throw new Error("경계 누락");
  const transform = resolveStudioBg3dSmartPlacementTransform(geometry, { targetKind: "floor", worldPosition: [5, 0, 3], worldNormal: [0, 1, 0], yawDegrees, scaleFactor: 1, axisLock: "none" });
  if (!transform) throw new Error("표면 배치 누락"); return transform;
}

function inputFixture(overrides: Partial<Parameters<typeof useStudioBg3dSmartPlacement>[0]> = {}) {
  const f = fixture(), sourceRef = { current: f.snapshot }, sessionRef: { current: StudioBg3dPlacementSessionState } = { current: createStudioBg3dPlacementSession() };
  const input: Parameters<typeof useStudioBg3dSmartPlacement>[0] = { open: true, sessionKey: "scene", blockedReason: null, selectedIds: new Set(["box"]), sessionRef, sourceRef,
    viewportRef: { current: null }, scopeRef: { current: null }, objectsRef: { current: f.objects }, canonicalRevision: 0,
    readDocument: () => sourceRef.current.document, publishSession: session => { sessionRef.current = session; },
    beforeBegin: vi.fn(), setError: vi.fn(), commit: vi.fn(), ...overrides };
  return { input, sourceRef, sessionRef, initial: f.snapshot };
}

describe("선택 계층의 실제 정본 스마트 배치", () => {
  it("함께 선택한 부모·자식은 루트 한 번만 이동하고 정본 저장 복원 뒤 자식의 로컬 변환을 보존한다", () => {
    const f = fixture([box("parent"), box("child", { parentId: "parent", position: [2, 0, 0] })]);
    const selection = prepareStudioBg3dSmartPlacementSelection(f.document, new Set(["child", "parent"]), f.objects);
    expect(selection.rootIds).toEqual(["parent"]); expect(new Set(selection.subtreeIds)).toEqual(new Set(["parent", "child"]));
    const transform = pose(selection), planned = selection.plan(transform); if (!planned) throw new Error("변환 계획 누락");
    expect([...planned.keys()]).toEqual(["parent"]);
    const after = applyStudioBg3dSmartPlacementSelection(f.snapshot, f.document, planned); if (!after) throw new Error("정본 직렬화 누락");
    expect(after.primitives[1]).toBe(f.snapshot.primitives[1]); expect(after.document.nodes.find(node => node.id === "child")?.transform).toEqual(f.document.nodes.find(node => node.id === "child")?.transform);
    const actual = after.document.nodes.find(node => node.id === "parent")?.transform, expected = planned.get("parent");
    if (!actual || !expected) throw new Error("부모 변환 누락");
    for (const key of ["position", "rotation", "scale"] as const) expected[key].forEach((value, index) => expect(actual[key][index]).toBeCloseTo(value, 10));
    expect(f.objects.get("parent")?.position.toArray()).toEqual([0, 0.5, 0]); expect(f.snapshot.primitives[0].position).toEqual([0, 0.5, 0]);
  });

  it("잠긴 하위 객체와 비균일 부모 아래 전단을 만드는 회전은 일부만 이동하지 않고 거부한다", () => {
    const locked = fixture([box("parent"), box("child", { parentId: "parent", locked: true })]);
    expect(() => prepareStudioBg3dSmartPlacementSelection(locked.document, new Set(["parent"]), locked.objects)).toThrow("잠긴 자식");
    const f = fixture([box("parent", { scale: [2, 1, 1] }), box("child", { parentId: "parent" }), box("other")]);
    const selection = prepareStudioBg3dSmartPlacementSelection(f.document, new Set(["child", "other"]), f.objects);
    expect(selection.plan(pose(selection, 45))).toBeNull(); expect(selection.plan(pose(selection, 0))?.size).toBe(2);
    expect(f.objects.get("child")?.matrix).toEqual(new Matrix4().makeTranslation(0, 0.5, 0));
  });

  it("실제 훅의 preview·취소는 정본을 쓰지 않으며 확정만 한 번 이력 포트와 원자적 교체를 호출한다", async () => {
    const f = fixture(), sourceRef = { current: f.snapshot }, sessionRef: { current: StudioBg3dPlacementSessionState } = { current: createStudioBg3dPlacementSession() };
    const history: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(f.snapshot));
    const commit = vi.fn<Parameters<typeof useStudioBg3dSmartPlacement>[0]["commit"]>((before, after) => {
      commitStudioBg3dHistoryTransition(history, { before: createStudioBg3dHistorySnapshot(before), after: createStudioBg3dHistorySnapshot(after), commandId: "studio.bg3d.smart-placement", source: "canvas" });
      sourceRef.current = { ...after, revision: sourceRef.current.revision + 1 };
    });
    const input: Parameters<typeof useStudioBg3dSmartPlacement>[0] = { open: true, sessionKey: "scene", blockedReason: null, selectedIds: new Set(["box"]), sessionRef, sourceRef,
      viewportRef: { current: null }, scopeRef: { current: null }, objectsRef: { current: f.objects }, canonicalRevision: 0,
      readDocument: () => sourceRef.current.document, publishSession: session => { sessionRef.current = session; }, beforeBegin: vi.fn(), setError: vi.fn(), commit };
    const hook = renderHook((props: typeof input) => useStudioBg3dSmartPlacement(props), { initialProps: input });
    act(() => { expect(hook.result.current.beginSelection()).toBe(true); hook.result.current.controller.move({ floorPoint: [5, 3] }, false); });
    expect(hook.result.current.preview).not.toBeNull(); expect(sourceRef.current).toBe(f.snapshot); expect(commit).not.toHaveBeenCalled();
    expect(history.historyRef.current).toHaveLength(1);
    act(() => hook.result.current.controller.cancel()); expect(hook.result.current.preview).toBeNull(); expect(sourceRef.current).toBe(f.snapshot);
    act(() => { expect(hook.result.current.beginSelection()).toBe(true); hook.result.current.controller.move({ floorPoint: [5, 3] }, false); hook.result.current.controller.scale(2); });
    await act(async () => { expect(await hook.result.current.controller.commit()).toBe(true); expect(await hook.result.current.controller.commit()).toBe(false); });
    expect(commit).toHaveBeenCalledOnce(); expect(sourceRef.current.revision).toBe(1); expect(sourceRef.current.primitives[0].scale).toEqual([2, 2, 2]);
    expect(sourceRef.current.primitives[0].position).toEqual([5, 1.01, 3]); expect(hook.result.current.preview).toBeNull();
    expect(history.historyRef.current).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state.primitives[0].position).toEqual([0, 0.5, 0]);
    expect(stepStudioBg3dCommandHistory(history, "undo")?.status).toBe("empty"); expect(history.historyIndexRef.current).toBe(0);
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state.primitives[0].scale).toEqual([2, 2, 2]);
    act(() => { expect(hook.result.current.beginSelection()).toBe(true); });
    sourceRef.current = { ...sourceRef.current, revision: 2 }; hook.rerender({ ...input, canonicalRevision: 2 });
    expect(hook.result.current.controller.active).toBe(false); expect(hook.result.current.preview).toBeNull(); expect(commit).toHaveBeenCalledOnce();
  });

  it("렌더 전 준비 잠금도 선택 진입을 막되 클립보드 소유 generic begin·확정은 유지한다", async () => {
    let blocked = false;
    const f = inputFixture({ selectionBlocked: () => blocked }), hook = renderHook((input: typeof f.input) => useStudioBg3dSmartPlacement(input), { initialProps: f.input });
    expect(hook.result.current.disabledReason).toBeNull();
    blocked = true;
    act(() => { expect(hook.result.current.beginSelection()).toBe(false); });
    expect(f.input.beforeBegin).not.toHaveBeenCalled(); expect(f.sessionRef.current.phase).toBe("idle");
    expect(hook.result.current.preview).toBeNull(); expect(f.sourceRef.current).toBe(f.initial);
    hook.rerender(f.input); expect(hook.result.current.disabledReason).not.toBeNull();
    const commit = vi.fn(() => true);
    act(() => { expect(hook.result.current.controller.begin({ placementId: "clipboard-request", label: "붙여넣기", sourceKind: "clipboard",
      bounds: { min: [-1, 0, -1], max: [1, 2, 1] }, isCurrent: () => true, preview: vi.fn(), commit, cancel: vi.fn() })).toBe(true); });
    await act(async () => { expect(await hook.result.current.controller.commit()).toBe(true); });
    expect(commit).toHaveBeenCalledOnce(); expect(f.sessionRef.current.phase).toBe("committed");
    blocked = false;
    act(() => { expect(hook.result.current.beginSelection()).toBe(true); });
    expect(hook.result.current.disabledReason).toBeNull(); expect(hook.result.current.preview).not.toBeNull();
    expect(f.sourceRef.current).toBe(f.initial); expect(f.input.commit).not.toHaveBeenCalled();
  });

  it("간편·정밀 전환으로 host DOM이 교체되면 새 캔버스 클릭 포커스와 Tab을 따라간다", () => {
    const viewportRef = createStudioBg3dViewportHostRef(), scope = document.createElement("div"); document.body.append(scope);
    const f = inputFixture({ viewportRef, scopeRef: { current: scope } }), hook = renderHook(() => useStudioBg3dSmartPlacement(f.input));
    const first = document.createElement("div"), next = document.createElement("div"), firstCanvas = document.createElement("canvas"), nextCanvas = document.createElement("canvas");
    first.tabIndex = -1; next.tabIndex = -1; first.append(firstCanvas); next.append(nextCanvas);
    act(() => { scope.append(first); viewportRef.current = first; });
    const bodyTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => { first.dispatchEvent(new Event("pointerenter")); document.body.dispatchEvent(bodyTab); });
    expect(bodyTab.defaultPrevented).toBe(false); expect(f.input.beforeBegin).not.toHaveBeenCalled();
    act(() => { firstCanvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true })); });
    expect(document.activeElement).toBe(first);
    const firstTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => { first.dispatchEvent(firstTab); }); expect(firstTab.defaultPrevented).toBe(true); expect(hook.result.current.controller.active).toBe(true);
    act(() => hook.result.current.controller.cancel());
    act(() => { viewportRef.current = null; first.remove(); scope.append(next); viewportRef.current = next; });
    // 이전 DOM이 다시 붙어도 키보드와 포인터는 현재 등록된 뷰포트만 소유한다.
    scope.append(first);
    act(() => { firstCanvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true })); });
    expect(document.activeElement).not.toBe(first);
    first.focus();
    const staleTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => { first.dispatchEvent(staleTab); });
    expect(staleTab.defaultPrevented).toBe(false); expect(hook.result.current.controller.active).toBe(false);
    act(() => { nextCanvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true })); });
    expect(document.activeElement).toBe(next);
    const nextTab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => { next.dispatchEvent(nextTab); }); expect(nextTab.defaultPrevented).toBe(true); expect(hook.result.current.controller.active).toBe(true);
    expect(f.input.beforeBegin).toHaveBeenCalledTimes(2); expect(f.input.commit).not.toHaveBeenCalled(); expect(f.sourceRef.current).toBe(f.initial);
  });
});
