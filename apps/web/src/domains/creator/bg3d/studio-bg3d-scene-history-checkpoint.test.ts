import { afterEach, describe, expect, it, vi } from "vitest";
import { scheduleStudioBg3dSceneHistoryCheckpoint } from "./studio-bg3d-scene-history-checkpoint";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { applyStudioBg3dShot } from "./studio-bg3d-scene-document";

afterEach(() => vi.useRealTimers());
describe("촬영 중 임시 컷과 실제 문서 실행 취소 경계", () => {
  it("촬영 전 예약된 타이머도 잠금을 다시 확인하고 복원 후 대기하던 실제 편집만 기록한다", () => {
    vi.useFakeTimers();
    const f = createShotThumbnailFixture(), refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    const original = createStudioBg3dHistorySnapshot(f.original); resetStudioBg3dCommandHistory(refs, original);
    const applied = applyStudioBg3dShot(f.original.document, "wide"); if (!applied) throw new Error("컷 fixture 누락");
    let capturing = false; const onCommit = vi.fn(), readView = vi.fn(() => applied.camera);
    scheduleStudioBg3dSceneHistoryCheckpoint({ refs, scene: { ...original, document: applied }, isBlocked: () => capturing, readView, onCommit });
    vi.advanceTimersByTime(200); capturing = true; vi.advanceTimersByTime(1_000);
    expect(onCommit).not.toHaveBeenCalled(); expect(readView).not.toHaveBeenCalled(); expect(refs.historyRef.current).toHaveLength(1);
    expect(refs.historyRef.current[0]?.document.activeShotId).toBe(original.document.activeShotId);
    capturing = false;
    const edited = { ...original, primitives: original.primitives.map(item => ({ ...item, color: "#ff8800" })) };
    scheduleStudioBg3dSceneHistoryCheckpoint({ refs, scene: edited, isBlocked: () => capturing, readView: () => original.document.camera, onCommit });
    vi.advanceTimersByTime(400); expect(refs.historyRef.current).toHaveLength(2);
    expect(refs.historyRef.current[1]?.document.activeShotId).toBe(original.document.activeShotId);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.primitives[0]?.color).toBe("#00aa66");
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.primitives[0]?.color).toBe("#ff8800");
  });

  it("effect 정리와 렌즈 제스처 잠금도 실제 타임라인을 변경하지 않는다", () => {
    vi.useFakeTimers(); const f = createShotThumbnailFixture();
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(f.original));
    const onCommit = vi.fn(), input = { refs, scene: f.original, isBlocked: () => false, readView: () => f.original.document.camera, onCommit };
    scheduleStudioBg3dSceneHistoryCheckpoint(input)(); vi.advanceTimersByTime(500); expect(onCommit).not.toHaveBeenCalled();
    scheduleStudioBg3dSceneHistoryCheckpoint({ ...input, isBlocked: () => true }); vi.advanceTimersByTime(500);
    expect(onCommit).not.toHaveBeenCalled(); expect(refs.historyIndexRef.current).toBe(0);
  });
});
