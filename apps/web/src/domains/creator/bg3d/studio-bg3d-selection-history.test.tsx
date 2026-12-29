// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { attachStudioBg3dEditorSceneOpsHost } from "./studio-bg3d-editor-scene-ops-host";
import { createStudio3dHistory } from "./studio-bg3d-grade-plates";
import { hashStudioBg3dCommandState } from "./studio-bg3d-command-core";
import { commitStudioBg3dDebouncedHistory, resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { commitStudioBg3dModelImport } from "./studio-bg3d-stage-import";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";

vi.mock("./studio-bg3d-editor-runtime-bindings", async () => ({
  ...await import("react"),
  ...await import("./studio-bg3d-editor-derivations"),
  ...await import("./studio-bg3d-scene-removal"),
  clonePrimitives: (value: unknown) => structuredClone(value),
  cloneBgCustomModelInstances: (value: unknown) => structuredClone(value),
  isStudioBg3dPhysicsTransientPhase: () => false,
}));
vi.mock("./studio-bg3d-grade-plates-production", () => ({ captureStudio3dPlatesFromAdapter: vi.fn() }));

afterEach(cleanup);

function selectionHost() {
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const grade = { current: createStudio3dHistory() };
  const initial = createStudioBg3dHistorySnapshot({
    primitives: [{ id: "wall", kind: "box", color: "#eeeeee", position: [2, 1, 0], rotation: [0, 0, 0], scale: [3, 2, 0.1] }],
    customModels: ["table", "chair"].map((id, i) => ({
      id, modelId: id + "-model", position: [i, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    })),
    document: grade.current.scene,
  });
  const timeline = resetStudioBg3dCommandHistory(refs, initial);
  const live = { current: initial };
  const replace = vi.fn((patch: Partial<StudioBg3dHistorySnapshot>) => { live.current = { ...live.current, ...patch }; });
  const host = {
    ...refs, ...initial, open: true, modelRenderer: {}, isRestoringScene: false, physicsPhaseRef: { current: "idle" },
    physicsRuntimeSourceRef: live, gradeHistoryRef: grade, viewportApiRef: { current: null }, captureInFlightRef: { current: false },
    selectedIds: new Set(["wall", "chair"]), setSelectedIds: vi.fn(), setIsTransforming: vi.fn(),
    replaceCanonicalDocumentState: replace, applyOrDeferStudioBg3dHistoryCamera: vi.fn(), setError: vi.fn(),
    setCanUndo: vi.fn(), setCanRedo: vi.fn(), setRefTick: vi.fn(), sceneBaseDocument: initial.document,
    nudgeSceneSelection: vi.fn<NonNullable<StudioBg3dSceneAssistantHost["nudgeSceneSelection"]>>(),
    doUndo: vi.fn(), doRedo: vi.fn(), deleteSelected: vi.fn(), duplicateSelected: vi.fn(),
  };
  host.setSelectedIds.mockImplementation((ids: Set<string>) => { host.selectedIds = ids; });
  const editor = host as unknown as StudioBg3dEditorHostBag;
  const { rerender } = renderHook(() => attachStudioBg3dEditorSceneOpsHost(editor));
  const place = (...ids: string[]) => {
    const { commitImmediateHistoryTransition, replaceCanonicalDocumentState, setSelectedIds, setRefTick } = editor;
    commitStudioBg3dModelImport({
      commitImmediateHistoryTransition, replaceCanonicalDocumentState, setSelectedIds, setRefTick,
    }, live.current, ids.map((id, i) => ({
      ...initial.customModels[0], id, modelId: id + "-model", position: [i, 0, 2 + live.current.customModels.length],
    })));
    Object.assign(host, live.current);
    rerender();
  };
  return { host, initial, live, place, replace, timeline };
}

describe("장면 도형과 소품을 함께 선택한 편집 이력", () => {
  it("인물과 교실을 연달아 놓으면 클릭은 기록하지 않고 한 묶음씩 위치와 선택을 함께 복원한다", () => {
    const { host, initial, live, place, timeline } = selectionHost();
    host.selectedIds = new Set(["table"]);
    place("seoyun");
    const cast = live.current;
    expect(host.selectedIds).toEqual(new Set(["seoyun"]));
    expect(timeline.stateHash).toBe(hashStudioBg3dCommandState(createStudioBg3dHistorySnapshot(cast)));
    host.selectedIds = new Set(["wall"]);
    const click = commitStudioBg3dDebouncedHistory(host, {
      rebasedCurrent: timeline.readState(), next: createStudioBg3dHistorySnapshot(cast),
    });
    expect(click.commandCommit.status).toBe("noop");
    host.selectedIds = new Set(["seoyun"]);
    place("blackboard", "desk", "seat");
    const room = live.current;
    expect(host.selectedIds).toEqual(new Set(["seat"]));
    expect(timeline.readSnapshot().history.map(entry => entry.commandId))
      .toEqual(["studio.bg3d.model.import", "studio.bg3d.model.import"]);
    host.doUndo();
    expect(live.current).toEqual(cast);
    expect(host.selectedIds).toEqual(new Set(["seoyun"]));
    host.doUndo();
    expect(live.current).toEqual(initial);
    expect(host.selectedIds).toEqual(new Set(["table"]));
    expect(timeline.canUndo).toBe(false);
    host.doRedo();
    expect(live.current).toEqual(cast);
    expect(host.selectedIds).toEqual(new Set(["seoyun"]));
    host.doRedo();
    expect(live.current).toEqual(room);
    expect(host.selectedIds).toEqual(new Set(["seat"]));
    expect(timeline.canRedo).toBe(false);
  });

  it("배치 후 다른 물체를 고르거나 선택을 해제하면 사라진 항목만 제외하고 다시 실행해도 가로채지 않는다", () => {
    for (const ids of [["table"], ["table", "desk"], ["wall", "chair"], []]) {
      const { host, place } = selectionHost();
      if (ids.length === 0) host.selectedIds = new Set();
      place("desk", "seat");
      host.selectedIds = new Set(ids);
      host.doUndo();
      expect(host.selectedIds).toEqual(new Set(ids.filter(id => id !== "desk")));
      host.doRedo();
      expect(host.selectedIds).toEqual(new Set(ids.filter(id => id !== "desk")));
    }
  });

  it("묶음 안의 다른 소품을 고르면 묶음 전체가 사라질 때 이전 선택으로 돌아간다", () => {
    const { host, place } = selectionHost();
    place("desk", "seat");
    host.selectedIds = new Set(["desk"]);
    host.doUndo();
    expect(host.selectedIds).toEqual(new Set(["wall", "chair"]));
  });

  it("배치한 의자를 지운 뒤 삭제와 배치를 차례로 취소하고 다시 실행한다", () => {
    const { host, initial, live, place, timeline } = selectionHost();
    place("desk", "seat");
    const room = live.current;
    host.deleteSelected();
    const removed = live.current;
    expect(removed.customModels.map(model => model.id)).toEqual(["table", "chair", "desk"]);
    expect(timeline.cursor).toBe(2);
    host.doUndo();
    expect(live.current).toEqual(room);
    expect(host.selectedIds).toEqual(new Set(["seat"]));
    host.doUndo();
    expect(live.current).toEqual(initial);
    expect(host.selectedIds).toEqual(new Set(["wall", "chair"]));
    host.doRedo();
    expect(host.selectedIds).toEqual(new Set(["seat"]));
    host.doRedo();
    expect(live.current).toEqual(removed);
    expect(host.selectedIds.size).toBe(0);
  });

  it("자유 회전으로 현재 시점이 바뀌어도 배치 이력과 함께 선택을 복원한다", () => {
    const { host, initial, live, place, timeline } = selectionHost();
    place("desk", "seat");
    const camera = { ...initial.document.camera, position: [2, 3, 6] as const };
    const rotated = { ...live.current, document: { ...live.current.document, camera } };
    commitStudioBg3dDebouncedHistory(host, { rebasedCurrent: rotated, next: createStudioBg3dHistorySnapshot(rotated) });
    expect(timeline.cursor).toBe(1);
    host.doUndo();
    expect(live.current).toEqual(initial);
    expect(host.selectedIds).toEqual(new Set(["wall", "chair"]));
    host.doRedo();
    expect(live.current).toEqual(rotated);
    expect(host.selectedIds).toEqual(new Set(["seat"]));
  });

  it("연결 인물은 같은 배역일 때만 복원하고 그동안 고른 다른 인물은 유지한다", () => {
    const actor = { elementId: "lead", runtimeKey: "seoyun" };
    const guest = { elementId: "guest", runtimeKey: "dojin" };
    for (const state of ["같은 인물", "배역 교체", "다른 인물 선택"]) {
      const { host, place } = selectionHost();
      const setActor = vi.fn();
      Object.assign(host, {
        selectedIds: new Set(), effectiveSelectedSharedCharacter: actor, sharedCharacters: [actor, guest],
        setSelectedSharedCharacterElementId: setActor,
      });
      place("desk", "seat");
      Object.assign(host, {
        ...(state === "다른 인물 선택" && { selectedIds: new Set() }),
        effectiveSelectedSharedCharacter: state === "다른 인물 선택" ? guest : null,
        sharedCharacters: [state === "배역 교체" ? { ...actor, runtimeKey: "hajun" } : actor, guest],
      });
      host.doUndo();
      expect(host.selectedIds.size).toBe(0);
      if (state === "같은 인물") {
        expect(setActor).toHaveBeenCalledExactlyOnceWith(actor.elementId);
        Object.assign(host, { effectiveSelectedSharedCharacter: actor });
        host.doRedo();
        expect(setActor).toHaveBeenLastCalledWith(null);
        expect(host.selectedIds).toEqual(new Set(["seat"]));
      } else {
        host.doRedo();
        expect(setActor).not.toHaveBeenCalled();
        expect(host.selectedIds.size).toBe(0);
      }
    }
  });

  it("평면도에서 여러 칸을 비스듬히 끌어도 그룹 전체를 한 번만 기록하고 실행 취소·재실행한다", () => {
    const { host, initial, live, replace, timeline } = selectionHost();
    const drag = { kind: "plan", right: { x: 0.8, z: -0.6 }, toward: { x: 0.6, z: 0.8 }, across: 3, depth: 4 } as const;
    host.nudgeSceneSelection(drag, 1);
    expect(timeline.cursor).toBe(1);
    expect(replace).toHaveBeenCalledOnce();
    const after = live.current;
    expect(after.primitives[0].position).toEqual([expect.closeTo(2.48), 1, expect.closeTo(0.14)]);
    expect(after.customModels[1].position).toEqual([expect.closeTo(1.48), 0, expect.closeTo(0.14)]);
    expect(after.customModels[0]).toEqual(initial.customModels[0]);
    expect(after.document?.camera).toEqual(initial.document?.camera);
    host.doUndo();
    expect(live.current).toEqual(initial);
    expect(timeline.canUndo).toBe(false);
    host.doRedo();
    expect(live.current).toEqual(after);
    expect(timeline.canRedo).toBe(false);
    expect(host.setSelectedIds).not.toHaveBeenCalled();
  });

  it("버튼을 그린 뒤 손에 쥔 소품이 생기면 일부만 움직이거나 빈 이력을 남기지 않는다", () => {
    const { host, live, initial, replace, timeline } = selectionHost();
    const [owner, prop] = initial.customModels;
    live.current = { ...initial, customModels: [owner, { ...prop, parentId: owner.id, handGrip: { side: "left", before: [] } }] };
    host.nudgeSceneSelection({ x: 0.6, z: 0.8 }, -1);
    host.nudgeSceneSelection("turn", 1);
    expect(host.setError).toHaveBeenLastCalledWith(expect.stringContaining("손에서 분리"));
    expect(replace).not.toHaveBeenCalled();
    expect(host.setSelectedIds).not.toHaveBeenCalled();
    expect(timeline.canUndo).toBe(false);
    expect(timeline.canRedo).toBe(false);
  });

  it("한 번 누른 동작마다 두 물체의 위치를 함께 되돌리고 다시 실행한다", () => {
    const { host, initial, live, timeline } = selectionHost();
    host.nudgeSceneSelection("x", 1);
    host.nudgeSceneSelection("turn", -1);
    expect(timeline.cursor).toBe(2);
    const turned = live.current;
    host.doUndo();
    expect(live.current.primitives[0].position).toEqual([2.1, 1, 0]);
    expect(live.current.customModels[1].position).toEqual([1.1, 0, 0]);
    expect(live.current.customModels[0]).toEqual(initial.customModels[0]);
    host.doUndo();
    expect(live.current).toEqual(initial);
    expect(timeline.canUndo).toBe(false);
    host.doRedo();
    host.doRedo();
    expect(live.current).toEqual(turned);
    expect(timeline.canRedo).toBe(false);
    expect(host.setSelectedIds).not.toHaveBeenCalled();
  });

  it("다중 삭제를 이력 하나로 보관하고 직접 고르지 않은 소품은 유지한다", () => {
    const { host, initial, live, timeline } = selectionHost();
    host.deleteSelected();
    expect(live.current.primitives).toHaveLength(0);
    expect(live.current.customModels).toEqual([initial.customModels[0]]);
    expect(host.setSelectedIds).toHaveBeenCalledWith(new Set());
    expect(timeline.cursor).toBe(1);
    host.doUndo();
    expect(live.current).toEqual(initial);
    expect(host.selectedIds).toEqual(new Set(["wall", "chair"]));
    expect(timeline.canUndo).toBe(false);
    host.doRedo();
    expect(host.selectedIds.size).toBe(0);
    expect(timeline.canRedo).toBe(false);
    expect(live.current.customModels).toEqual([initial.customModels[0]]);
  });

  it("화면이 갱신되기 전 선택이 바뀌거나 숨겨지면 이동·복제·삭제를 시작하지 않는다", () => {
    const { host, live, initial, replace, timeline } = selectionHost();
    for (const patch of [{ visible: false }, { locked: true }]) {
      live.current = { ...initial, primitives: [{ ...initial.primitives[0], ...patch }] };
      host.nudgeSceneSelection("x", 1);
      host.duplicateSelected();
      host.deleteSelected();
    }
    live.current = initial;
    host.selectedIds = new Set(["chair"]);
    host.deleteSelected();
    expect(host.setSelectedIds).not.toHaveBeenCalled();
    expect(host.setError).toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(timeline.canUndo).toBe(false);
  });
});
