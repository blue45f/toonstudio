// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioShared3dSceneSession, type StudioShared3dCharacterStageTransform } from "../workspace/shared-3d-scene-bridge";
import { useStudioBg3dSharedCharacterStatus } from "../scene-3d/useStudioBg3dSharedCharacterStatus";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { attachStudioBg3dEditorSceneOpsHost } from "./studio-bg3d-editor-scene-ops-host";
import { stageArtworkChange } from "./studio-stage-linked-artwork";
import { applyAndCommitStudio3dGradeCommand } from "./studio-bg3d-grade-history-bridge";
import { createStudio3dHistory } from "./studio-bg3d-grade-plates";
import {
  commitStudioBg3dDebouncedHistory, resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dSharedPlacementChange, StudioBg3dSharedStageEditorSessionInput } from "./studio-bg3d-shared-stage-editor-session";
import { createStudioBg3dLinkedCharacterCapture } from "./studio-bg3d-shared-stage-projection";
import { applyUnifiedSceneLayoutAction } from "./studio-unified-scene-graph-controller";
import { arrangeCharactersFaceToFaceOnHost, turnStageDialoguePairOnHost } from "./studio-stage-actor-spawner";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
import { planStageCastSeparation } from "./studio-stage-cast-separation";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { commitStageFormationOnHost, type StageFormation } from "./studio-stage-formation";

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
function setup(
  linked: readonly StudioShared3dCharacterStageTransform[] = [start],
  customModels: readonly BgCustomModelInstance[] = [],
) {
  const session = createStudioShared3dSceneSession(linked.map((stageTransform, index) => ({
    elementId: index ? `partner-${index}` : "hero", label: `인물 ${index + 1}`, stageId: "room",
    scene: createStudioVrmSceneDocument(), stageTransform,
  })));
  const input: StudioBg3dSharedStageEditorSessionInput = {
    open: true, operation: "insert", scopeKey: "page", sceneSession: session,
  };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const grade = { current: createStudio3dHistory() };
  const initial = createStudioBg3dHistorySnapshot({ primitives: [], customModels, document: grade.current.scene });
  const timeline = resetStudioBg3dCommandHistory(refs, initial);
  const live = { current: initial };
  const replace = vi.fn((next: Partial<StudioBg3dHistorySnapshot>) => { live.current = { ...live.current, ...next }; });
  const host = {
    ...refs, open: true, modelRenderer: {}, primitives: [], customModels, selectedIds: new Set<string>(), isRestoringScene: false, physicsPhaseRef: { current: "idle" },
    physicsRuntimeSourceRef: live, gradeHistoryRef: grade, viewportApiRef: { current: null }, captureInFlightRef: { current: false },
    replaceCanonicalDocumentState: replace, applyOrDeferStudioBg3dHistoryCamera: vi.fn(), setError: vi.fn(),
    setCanUndo: vi.fn(), setCanRedo: vi.fn(), sceneBaseDocument: initial.document,
    modelThumbnailGpuLeaseRef: { current: null as { released: Promise<void> } | null },
    recordSharedPlacementHistory: (_change: StudioBg3dSharedPlacementChange) => false,
    doUndo: vi.fn(), doRedo: vi.fn(),
  };
  const hook = renderHook((props: StudioBg3dSharedStageEditorSessionInput) => {
    const status = useStudioBg3dSharedCharacterStatus({ ...props, selectedObjectIds: host.selectedIds },
      change => host.recordSharedPlacementHistory(change));
    Object.assign(host, { ...status, sceneBaseDocument: live.current.document, customModels: live.current.customModels });
    attachStudioBg3dEditorSceneOpsHost(host as unknown as StudioBg3dEditorHostBag);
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
  const stage = () => ({ ...hook.result.current, customModels: live.current.customModels });
  const ready = () => act(() => {
    for (const character of stage().sharedCharacters) hook.result.current.updateSharedCharacterStatus(character.runtimeKey, "ready");
  });
  const placements = () => ({
    linked: stage().sharedCharacters.map(character => character.stageTransform),
    models: live.current.customModels,
  });
  return { actor, grade, hook, host, initial, input, live, move, placements, ready, refs, replace, session, stage, timeline };
}

describe("연결 인물의 주 편집기 이력", () => {
  it("이 컷에서만 원화 소품을 쥐고 놓는다. 지연된 준비 신호와 원본 배치는 서로 덮지 않는다", () => {
    const f = setup([start, moved]);
    f.ready();
    const original = f.actor();
    const source = f.hook.result.current.sharedCharacters;
    const stale = f.hook.result.current.updateSharedCharacterStatus;
    const grip = { propNodeId: "card", hash: `sha256:${"2".repeat(64)}`, side: "left" } as const;
    act(() => { expect(f.stage().commitHeldArtwork(stageArtworkChange(original, grip))).toBe(true); });
    expect(f.actor().heldArtwork).toEqual(grip);
    expect(f.stage().sharedCharacterStatuses[original.runtimeKey]).toBe("loading");
    expect(f.actor().stageTransform).toEqual(start);
    expect(f.actor().runtimeKey).toBe(original.runtimeKey);
    expect(f.actor().scene).toBe(original.scene);
    expect(source[0]?.heldArtwork).toBeUndefined();
    act(() => { stale(original.runtimeKey, "ready"); });
    expect(f.stage().sharedCharacterStatuses[original.runtimeKey]).toBe("loading");
    const partner = f.stage().sharedCharacters[1];
    if (!partner) throw new Error("다른 배역이 필요합니다.");
    expect(f.stage().commitHeldArtwork(stageArtworkChange(partner, grip))).toBe(false);
    f.ready();
    act(() => { expect(f.move().ok).toBe(true); });
    expect(f.actor().heldArtwork).toEqual(grip);
    expect(f.stage().commitHeldArtwork(stageArtworkChange(original, null))).toBe(false);
    act(() => { f.host.doUndo(); });
    expect(f.actor().stageTransform).toEqual(start);
    expect(f.actor().heldArtwork).toEqual(grip);
    act(() => { f.host.doUndo(); });
    expect(f.actor().heldArtwork).toBeUndefined();
    act(() => { f.host.doRedo(); });
    expect(f.actor().heldArtwork).toEqual(grip);
    // 손 형태를 맞출 수 없는 경우에도 원본을 고치지 않고 연결을 푼다.
    act(() => { f.stage().updateSharedCharacterStatus(original.runtimeKey, "unavailable"); });
    act(() => { expect(f.stage().commitHeldArtwork(stageArtworkChange(f.actor(), null))).toBe(true); });
    expect(f.actor().heldArtwork).toBeNull();
    act(() => { f.host.doUndo(); });
    expect(f.actor().heldArtwork).toEqual(grip);
    act(() => { f.host.doRedo(); });
    expect(f.actor().heldArtwork).toBeNull();
    expect(f.live.current.customModels).toEqual([]);
  });

  it("다른 원고나 준비되지 않은 인물에 원화 소품을 붙이지 않는다", () => {
    const f = setup();
    const grip = { propNodeId: "card", hash: `sha256:${"d".repeat(64)}`, side: "right" } as const;
    const change = stageArtworkChange(f.actor(), grip);
    const draft = f.stage();
    expect(draft.commitHeldArtwork(change)).toBe(false);
    f.ready();
    f.hook.rerender({ ...f.input, scopeKey: "another" });
    f.ready();
    expect(draft.commitHeldArtwork(change)).toBe(false);
    expect(f.actor().heldArtwork).toBeUndefined();
    expect(f.stage().commitHeldArtwork(stageArtworkChange(f.actor(), { ...grip, hash: "sha256:short" }))).toBe(false);
  });

  it("빈 바닥을 눌러 한 명의 선택을 풀어도 연결과 배치 이력을 유지하고 다시 선택할 수 있다", () => {
    const f = setup();
    expect(f.stage().effectiveSelectedSharedCharacterElementId).toBe("hero");
    act(() => { expect(f.move().ok).toBe(true); });
    act(() => { f.stage().setSelectedSharedCharacterElementId(null); });
    f.ready();
    expect(f.stage().effectiveSelectedSharedCharacterElementId).toBeNull();
    expect(f.stage().effectiveSelectedSharedCharacter).toBeNull();
    expect(f.stage().sharedCharacterCaptureElementIds).toEqual(["hero"]);
    expect(f.timeline.readSnapshot().history).toHaveLength(1);
    act(() => { f.host.doUndo(); });
    expect(f.actor().stageTransform).toEqual(start);
    expect(f.stage().effectiveSelectedSharedCharacter).toBeNull();
    act(() => { f.host.doRedo(); });
    expect(f.stage().effectiveSelectedSharedCharacter).toBeNull();
    act(() => { f.stage().setSelectedSharedCharacterElementId("hero"); });
    expect(f.stage().effectiveSelectedSharedCharacter?.stageTransform).toEqual(moved);
    expect(f.session.characters[0]?.stageTransform).toEqual(start);
  });

  it("가져온 물체를 직접 선택했다가 모두 해제하면 원고 인물을 복구하지 않고 새 원고의 진입 인물은 보존한다", () => {
    const f = setup([start, moved]);
    const entered = { ...f.input, sceneSession: { ...f.session, enteringElementId: "partner-1" } };
    f.hook.rerender(entered);
    expect(f.stage().effectiveSelectedSharedCharacterElementId).toBe("partner-1");
    f.host.selectedIds = new Set(["station", "desk"]);
    f.hook.rerender(entered);
    expect(f.stage().effectiveSelectedSharedCharacter).toBeNull();
    f.host.selectedIds = new Set<string>();
    f.hook.rerender(entered);
    expect(f.stage().effectiveSelectedSharedCharacterElementId).toBeNull();
    act(() => { f.stage().setSelectedSharedCharacterElementId("hero"); });
    f.hook.rerender(entered);
    expect(f.stage().effectiveSelectedSharedCharacterElementId).toBe("hero");
    f.host.selectedIds = new Set(["desk"]);
    f.hook.rerender(entered);
    const restored = { ...entered, operation: "update" as const, scopeKey: "new-page" };
    f.hook.rerender(restored);
    f.host.selectedIds = new Set<string>();
    f.hook.rerender(restored);
    expect(f.stage().effectiveSelectedSharedCharacterElementId).toBe("partner-1");
    expect(f.stage().sharedCharacters.map(actor => actor.stageTransform)).toEqual([start, moved]);
    expect(f.timeline.canUndo).toBe(false);
  });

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

function local(id: string, x: number): BgCustomModelInstance {
  return {
    id, modelId: "stage-vrm-lumi", name: "장면 인물", position: [x, 0.4, 2],
    rotation: [0.2, 0.1, -0.1], scale: [1, 1.1, 1],
  };
}

describe("선택한 두 인물의 겹침 정리", () => {
  it.each([0, 1, 2])("원고 인물 %i명과 장면 인물의 간격만 한 번에 변경하고 복원한다", count => {
    const points = [[1, 0.3, 2], [1, 0.8, 2]] as const;
    const linked = points.slice(0, count).map(position => ({ position, rotationY: -0.4 }));
    const models = points.slice(count).map<BgCustomModelInstance>((position, index) => ({
      ...local("actor-" + index, 1), position: [...position],
    }));
    const prop = { ...local("bag", 1), modelId: "meshy-prop-school-backpack", name: "교복 가방" };
    const f = setup(linked, [...models, prop]);
    f.ready();
    const before = structuredClone(f.placements());
    const [a, b] = resolveStageCast(f.stage()).pair;
    const separate = () => {
      const stage = f.stage();
      const plan = planStageCastSeparation(stage, [a.key, b.key], stage.customModels);
      if (!plan.patches) return plan.reason;
      return commitStageFormationOnHost(stage, plan.patches, stage.customModels);
    };
    act(() => { expect(separate()).toBe(true); });
    const after = structuredClone(f.placements());
    const xs = [...after.linked, ...after.models.slice(0, models.length)]
      .map(actor => actor.position[0]).sort((left, right) => left - right);
    expect(xs[0]).toBeCloseTo(0.6);
    expect(xs[1]).toBeCloseTo(1.4);
    for (const [index, actor] of after.linked.entries()) {
      expect(actor).toEqual({ ...linked[index], position: [actor.position[0], linked[index].position[1], 2] });
    }
    for (const [index, actor] of after.models.slice(0, models.length).entries()) {
      expect(actor).toEqual({ ...models[index], position: [actor.position[0], models[index].position[1], 2] });
    }
    expect(after.models.at(-1)).toEqual(prop);
    act(() => { expect(separate()).toBe("apart"); });
    expect(f.timeline.readSnapshot().history.map(item => item.commandId)).toEqual(["bg3d.stage-formation"]);
    act(() => { f.host.doUndo(); });
    expect(f.placements()).toEqual(before);
    expect(f.timeline.canUndo).toBe(false);
    act(() => { f.host.doRedo(); });
    expect(f.placements()).toEqual(after);
    expect(f.timeline.canRedo).toBe(false);
    expect(f.host.applyOrDeferStudioBg3dHistoryCamera).not.toHaveBeenCalled();
  });
});

describe("두 인물의 마주 보기 명령", () => {
  it.each([0, 1, 2])("원고 인물 %i명과 장면 인물을 각자의 높이에서 돌리고 한 번에 되돌린다", count => {
    const points = [[3, 0.3, -2], [4, 0.9, 0]] as const;
    const linked = points.slice(0, count).map(position => ({ position, rotationY: 0.3 }));
    const models = points.slice(count).map<BgCustomModelInstance>((position, i) => ({
      ...local("guest-" + i, position[0]), position: [...position],
    }));
    const f = setup(linked, models);
    f.ready();
    const before = f.placements();
    const [a, b] = resolveStageCast(f.stage()).pair;
    const turn = () => turnStageDialoguePairOnHost(f.stage(), [a.key, b.key]);
    act(() => { expect(turn()).toBe(true); });
    const after = f.placements();
    const headings = [Math.atan2(1, 2), Math.atan2(-1, -2)];
    expect(after.linked).toEqual(linked.map(({ position }, i) => ({ position, rotationY: headings[i] })));
    expect(after.models).toEqual(models.map((model, i) => ({
      ...model, rotation: [model.rotation[0], headings[count + i], model.rotation[2]],
    })));
    const stage = f.stage();
    const capture = createStudioBg3dLinkedCharacterCapture(stage.sharedCharacterCaptureElementIds, stage.sharedCharacters);
    expect(capture?.stagePlacements.map(item => item.transform) ?? []).toEqual(after.linked);
    expect(f.timeline.readState().customModels).toEqual(after.models);
    act(() => { expect(turn()).toBe(true); });
    expect(f.timeline.readSnapshot().history.map(item => item.commandId)).toEqual(["bg3d.stage-formation"]);
    act(() => { f.host.doUndo(); });
    expect(f.placements()).toEqual(before);
    act(() => { f.host.doRedo(); });
    expect(f.placements()).toEqual(after);
    expect(f.host.applyOrDeferStudioBg3dHistoryCamera).not.toHaveBeenCalled();
  });

  it.each([0, 1, 2])("원고 인물이 %i명일 때 두 사람을 한 번에 정렬하고 한 단계로 되돌린다", (count) => {
    const positions = [start, { ...start, position: [2, 0.4, 2] as const }].slice(0, count);
    const models = [local("one", 0), local("two", 2)].slice(count);
    const f = setup(positions, models);
    f.ready();
    const before = f.placements();
    const saved = () => {
      const stage = f.stage();
      const capture = createStudioBg3dLinkedCharacterCapture(stage.sharedCharacterCaptureElementIds, stage.sharedCharacters);
      return capture?.stagePlacements.map(item => item.transform) ?? [];
    };
    const writes = models.length > 0 ? 1 : 0;
    act(() => { expect(arrangeCharactersFaceToFaceOnHost(f.stage())).toBe(true); });
    const after = f.placements();
    expect([...after.linked, ...after.models.map(model => ({ position: model.position, rotationY: model.rotation[1] }))]).toEqual([
      { position: [-0.65, 0, 2], rotationY: Math.PI / 2 }, { position: [0.65, 0, 2], rotationY: -Math.PI / 2 },
    ]);
    for (const model of after.models) {
      expect([model.rotation[0], model.rotation[2]]).toEqual([0.2, -0.1]);
      expect(model.scale).toEqual([1, 1.1, 1]);
    }
    expect(f.replace).toHaveBeenCalledTimes(writes);
    expect(saved()).toEqual(after.linked);
    expect(f.timeline.readState().customModels).toEqual(after.models);
    act(() => { expect(arrangeCharactersFaceToFaceOnHost(f.stage())).toBe(true); });
    const checkpoint = commitStudioBg3dDebouncedHistory(f.refs, { rebasedCurrent: f.timeline.readState(), next: f.live.current });
    expect(checkpoint.commandCommit.status).toBe("noop");
    expect(f.timeline.readSnapshot().history.map(item => item.commandId)).toEqual(["bg3d.stage-formation"]);
    act(() => { f.host.doUndo(); });
    expect(f.placements()).toEqual(before);
    expect(saved()).toEqual(before.linked);
    expect(f.timeline.canUndo).toBe(false);
    act(() => { f.host.doRedo(); });
    expect(f.placements()).toEqual(after);
    expect(saved()).toEqual(after.linked);
    expect(f.replace).toHaveBeenCalledTimes(writes * 3);
    expect(f.timeline.canRedo).toBe(false);
    expect(f.host.applyOrDeferStudioBg3dHistoryCamera).not.toHaveBeenCalled();
    expect(f.session.characters.map(character => character.stageTransform)).toEqual(positions);
    expect(f.live.current.document).not.toHaveProperty("sharedPlacement");
  });

  it.each([2, -1.3])("세 사람의 위치를 유지하고 원고 인물의 대화 방향을 한 번에 저장한다 (장면 인물 X=%s)", x => {
    const f = setup([start, moved], [local("one", x)]);
    f.ready();
    const before = f.placements();
    act(() => { expect(applyUnifiedSceneLayoutAction(f.stage(), "face-each-other").ok).toBe(true); });
    const after = f.placements();
    expect(after.linked.map(row => row.position)).toEqual(before.linked.map(row => row.position));
    expect(after.models[0].position).toEqual(before.models[0].position);
    // 가운데 배우가 정확히 뒤를 바라보는 경우에도 ±π의 원고 허용 범위를 넘지 않는다.
    if (x === -1.3) expect(Math.abs(after.linked[0].rotationY)).toBe(Math.PI);
    else expect(after.linked[0].rotationY).toBeCloseTo(Math.atan2(3.3, -4));
    expect(f.timeline.cursor).toBe(1);
    act(() => { f.host.doUndo(); });
    expect(f.placements()).toEqual(before);
    act(() => { f.host.doRedo(); });
    expect(f.placements()).toEqual(after);
  });

  it("반복된 장면 ID나 잘못된 좌표가 있으면 모든 모델과 이력을 보존한다", () => {
    const f = setup([], [local("one", 0), local("two", 1)]);
    const collect = vi.fn<(formation: StageFormation) => boolean>(() => true);
    expect(arrangeCharactersFaceToFaceOnHost({ ...f.stage(), commitStageFormation: collect })).toBe(true);
    const [first, second] = collect.mock.calls[0][0].models;
    for (const other of [first, { ...second, after: { ...second.after, rotationY: Infinity } }]) {
      act(() => { expect(f.stage().commitStageFormation({ models: [first, other], linked: [] })).toBe(false); });
    }
    expect(f.timeline.canUndo).toBe(false);
    expect(f.replace).not.toHaveBeenCalled();
  });

  it("두 번째 원고 인물의 목표 좌표가 범위를 벗어나면 첫 사람과 이력도 그대로 둔다", () => {
    const f = setup([9.5, 9.8, -2].map(x => ({ ...start, position: [x, 0, 2] as const })));
    f.ready();
    const before = f.placements();
    expect(before.linked).toHaveLength(3);
    act(() => { expect(arrangeCharactersFaceToFaceOnHost(f.stage())).toBe(false); });
    expect(f.placements()).toEqual(before);
    expect(f.timeline.canUndo).toBe(false);
    expect(f.replace).not.toHaveBeenCalled();
  });

  it("저장 직전 두 번째 원고 인물의 배치가 바뀌면 첫 사람도 움직이지 않는다", () => {
    const f = setup([start, moved]);
    f.ready();
    const collect = vi.fn<(formation: StageFormation) => boolean>(() => true);
    expect(arrangeCharactersFaceToFaceOnHost({ ...f.stage(), commitStageFormation: collect })).toBe(true);
    const formation = collect.mock.calls[0][0];
    const second = f.stage().sharedCharacters[1];
    act(() => {
      expect(f.stage().commitSharedCharacterTransform({
        elementId: second.elementId, expectedRuntimeKey: second.runtimeKey, expectedPlacementHash: second.placementHash,
        transform: start,
      })).toMatchObject({ ok: true, changed: true });
      expect(f.stage().commitStageFormation(formation)).toBe(false);
    });
    expect(f.placements().linked).toEqual([start, start]);
    expect(f.timeline.readSnapshot().history.map(item => item.commandId)).toEqual(["bg3d.shared-placement"]);
  });

  it("배치 시점의 모델 교체, 진행 중인 촬영, 다른 장면으로 전환된 요청을 모두 거절한다", () => {
    const f = setup([start], [local("one", 2)]);
    f.ready();
    const stage = f.stage();
    const collect = vi.fn<(formation: StageFormation) => boolean>(() => true);
    expect(arrangeCharactersFaceToFaceOnHost({ ...stage, commitStageFormation: collect })).toBe(true);
    const formation = collect.mock.calls[0][0];
    f.live.current = { ...f.initial, customModels: [{ ...local("one", 2), modelId: "stage-vrm-robert" }] };
    act(() => { expect(stage.commitStageFormation(formation)).toBe(false); });
    f.live.current = f.initial;
    f.host.captureInFlightRef.current = true;
    act(() => { expect(stage.commitStageFormation(formation)).toBe(false); });
    f.host.captureInFlightRef.current = false;
    f.hook.rerender({ ...f.input, scopeKey: "another-page" });
    f.ready();
    act(() => { expect(stage.commitStageFormation(formation)).toBe(false); });
    expect(f.actor().stageTransform).toEqual(start);
    expect(f.replace).not.toHaveBeenCalled();
    expect(f.timeline.canUndo).toBe(false);
  });

  it("잠긴 로컬 모델이나 준비되지 않은 원고 인물이 있으면 실행 취소·다시 실행 커서를 유지한다", () => {
    const f = setup([start], [local("one", 2)]);
    f.ready();
    const before = f.placements();
    act(() => { expect(arrangeCharactersFaceToFaceOnHost(f.stage())).toBe(true); });
    const aligned = f.live.current;
    const after = f.placements();
    f.live.current = { ...aligned, customModels: aligned.customModels.map(model => ({ ...model, locked: true })) };
    act(() => { f.host.doUndo(); });
    expect(f.actor().stageTransform).toEqual(after.linked[0]);
    expect(f.timeline.cursor).toBe(1);
    expect(f.replace).toHaveBeenCalledOnce();
    f.live.current = aligned;
    act(() => { f.host.doUndo(); });
    expect(f.placements()).toEqual(before);
    act(() => { f.stage().updateSharedCharacterStatus(f.actor().runtimeKey, "unavailable"); });
    act(() => { f.host.doRedo(); });
    expect(f.placements()).toEqual(before);
    expect(f.timeline.cursor).toBe(0);
    expect(f.replace).toHaveBeenCalledTimes(2);
    f.ready();
    act(() => { f.host.doRedo(); });
    expect(f.placements()).toEqual(after);
  });
});
