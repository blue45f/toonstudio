// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioShared3dSceneSession } from "../studio-shared-3d-scene-bridge";
import { useStudioBg3dSharedCharacterStatus } from "../useStudioBg3dSharedCharacterStatus";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { attachStudioBg3dEditorSceneOpsHost } from "./studio-bg3d-editor-scene-ops-host";
import { applyAndCommitStudio3dGradeCommand } from "./studio-bg3d-grade-history-bridge";
import { createStudio3dHistory } from "./studio-bg3d-grade-plates";
import {
  commitStudioBg3dDebouncedHistory, resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dSharedPlacementChange, StudioBg3dSharedStageEditorSessionInput } from "./studio-bg3d-shared-stage-editor-session";

vi.mock("./studio-bg3d-editor-runtime-bindings", async () => ({
  ...await import("react"),
  ...await import("./studio-bg3d-editor-derivations"),
  clonePrimitives: (value: unknown) => structuredClone(value),
  cloneBgCustomModelInstances: (value: unknown) => structuredClone(value),
  isStudioBg3dPhysicsTransientPhase: () => false,
}));

afterEach(cleanup);

const start = { position: [0, 0.4, 2] as const, rotationY: 0.1 };
const moved = { position: [1.3, 0.6, -2] as const, rotationY: -0.9 };
function setup() {
  const session = createStudioShared3dSceneSession([{
    elementId: "hero", label: "주인공", stageId: "room", scene: createStudioVrmSceneDocument(), stageTransform: start,
  }]);
  const input: StudioBg3dSharedStageEditorSessionInput = {
    open: true, operation: "insert", scopeKey: "page", sceneSession: session,
  };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const grade = { current: createStudio3dHistory() };
  const initial = createStudioBg3dHistorySnapshot({ primitives: [], customModels: [], document: grade.current.scene });
  const timeline = resetStudioBg3dCommandHistory(refs, initial);
  const live = { current: initial };
  const replace = vi.fn((next: StudioBg3dHistorySnapshot) => { live.current = next; });
  const host = {
    ...refs, open: true, modelRenderer: {}, primitives: [], customModels: [], selectedIds: new Set<string>(), isRestoringScene: false, physicsPhaseRef: { current: "idle" },
    physicsRuntimeSourceRef: live, gradeHistoryRef: grade, viewportApiRef: { current: null }, captureInFlightRef: { current: false },
    replaceCanonicalDocumentState: replace, applyOrDeferStudioBg3dHistoryCamera: vi.fn(), setError: vi.fn(),
    setCanUndo: vi.fn(), setCanRedo: vi.fn(), sceneBaseDocument: initial.document,
    modelThumbnailGpuLeaseRef: { current: null as { released: Promise<void> } | null },
    recordSharedPlacementHistory: (_change: StudioBg3dSharedPlacementChange) => false,
    doUndo: vi.fn(), doRedo: vi.fn(),
  };
  const hook = renderHook((props: StudioBg3dSharedStageEditorSessionInput) => {
    const status = useStudioBg3dSharedCharacterStatus(props, change => host.recordSharedPlacementHistory(change));
    Object.assign(host, { ...status, sceneBaseDocument: live.current.document });
    attachStudioBg3dEditorSceneOpsHost(host);
    return status;
  }, { initialProps: input });
  const actor = () => {
    const value = hook.result.current.sharedCharacters[0];
    if (!value) throw new Error("연결 인물이 필요합니다.");
    return value;
  };
  const move = () => hook.result.current.commitSharedCharacterTransform({
    elementId: "hero", expectedRuntimeKey: actor().runtimeKey, expectedPlacementHash: actor().placementHash, transform: moved,
  });
  return { actor, grade, hook, host, initial, input, live, move, refs, replace, session, timeline };
}

describe("연결 인물의 주 편집기 이력", () => {
  it("한 번의 이동·방향 편집과 조명 변경을 순서대로 되돌리고 다시 적용한다", () => {
    const f = setup();
    act(() => { expect(f.move()).toMatchObject({ ok: true, changed: true }); });
    expect(f.actor().stageTransform).toEqual(moved);
    const checkpoint = commitStudioBg3dDebouncedHistory(f.refs, { rebasedCurrent: f.initial, next: f.initial });
    expect(checkpoint.commandCommit.status).toBe("noop");
    const light = applyAndCommitStudio3dGradeCommand({
      grade: f.grade.current, refs: f.refs, primitives: [], customModels: [],
      command: { id: "set-light", azimuth: 0.4, elevation: 0.6, intensity: 1.4 },
    });
    f.grade.current = light.grade;
    f.live.current = { ...f.initial, document: light.scene };
    f.hook.rerender(f.input);
    expect(f.timeline.readSnapshot().history.map(item => item.commandId)).toEqual(["bg3d.shared-placement", "bg3d.grade.set-light"]);
    act(() => { f.host.doUndo(); });
    expect(f.actor().stageTransform).toEqual(moved);
    expect(f.live.current.document).toEqual(f.initial.document);
    const gradeAfterUndo = f.grade.current;
    act(() => { f.host.doUndo(); });
    expect(f.actor().stageTransform).toEqual(start);
    expect(f.timeline.canUndo).toBe(false);
    act(() => { f.host.doRedo(); });
    expect(f.actor().stageTransform).toEqual(moved);
    expect(f.grade.current).toBe(gradeAfterUndo);
    expect(f.replace).toHaveBeenCalledOnce();
    expect(f.host.applyOrDeferStudioBg3dHistoryCamera).toHaveBeenCalledOnce();
    act(() => { f.host.doRedo(); });
    expect(f.live.current.document.lighting.key.intensity).toBeCloseTo(1.4);
    expect(f.timeline.canRedo).toBe(false);
    expect(f.session.characters[0]?.stageTransform).toEqual(start);
    expect(f.live.current.document).not.toHaveProperty("sharedPlacement");
  });

  it("인물을 되돌린 직후 지연 기록이 자유 회전만 감지해도 다시 실행할 수 있다", () => {
    const f = setup();
    act(() => { f.move(); });
    act(() => { f.host.doUndo(); });
    const orbit = { ...f.initial, document: { ...f.initial.document,
      camera: { ...f.initial.document.camera, position: [2, 3, 5] as const } } };
    const receipt = commitStudioBg3dDebouncedHistory(f.refs, { rebasedCurrent: orbit, next: orbit });
    expect(receipt.commandCommit.status).toBe("noop");
    expect(receipt.canRedo).toBe(true);
    act(() => { f.host.doRedo(); });
    expect(f.actor().stageTransform).toEqual(moved);
  });

  it("배경 모델의 축소판만 촬영 중이면 첫 이동과 실행 취소가 모두 적용된다", () => {
    const f = setup();
    f.host.captureInFlightRef.current = true;
    f.host.modelThumbnailGpuLeaseRef.current = { released: Promise.resolve() };
    act(() => { expect(f.move()).toMatchObject({ ok: true, changed: true }); });
    expect(f.actor().stageTransform).toEqual(moved);
    act(() => { f.host.doUndo(); });
    expect(f.actor().stageTransform).toEqual(start);
    f.host.modelThumbnailGpuLeaseRef.current = null;
    act(() => { f.host.doRedo(); });
    expect(f.actor().stageTransform).toEqual(start);
    f.host.captureInFlightRef.current = false;
    act(() => { f.host.doRedo(); });
    expect(f.actor().stageTransform).toEqual(moved);
  });

  it("중복 요청·잠금·촬영·세션 교체 때는 배치와 커서를 지킨다", () => {
    const f = setup(), oldCommit = f.hook.result.current.commitSharedCharacterTransform;
    act(() => {
      expect(f.move()).toMatchObject({ ok: true, changed: true });
      expect(f.move()).toMatchObject({ ok: false, code: "stale-source" });
    });
    act(() => { expect(f.move()).toMatchObject({ ok: true, changed: false }); });
    f.host.captureInFlightRef.current = true;
    act(() => { f.host.doUndo(); });
    f.host.captureInFlightRef.current = false;
    f.hook.rerender({ ...f.input, frozenCut: true });
    act(() => { f.host.doUndo(); });
    expect(f.actor().stageTransform).toEqual(moved);
    f.hook.rerender({ ...f.input, scopeKey: "other-page" });
    act(() => {
      f.host.doUndo();
      expect(oldCommit({ elementId: "hero", expectedRuntimeKey: f.actor().runtimeKey, transform: moved }))
        .toMatchObject({ ok: false, code: "stale-source" });
    });
    expect(f.actor().stageTransform).toEqual(start);
    expect(f.timeline.cursor).toBe(1);
    expect(f.replace).not.toHaveBeenCalled();
  });
});
