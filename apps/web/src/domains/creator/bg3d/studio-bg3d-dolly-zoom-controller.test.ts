import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dDollyZoomFixture } from "./studio-bg3d-dolly-zoom.test-fixture";

afterEach(() => vi.useRealTimers());
describe("고정점 돌리 줌의 정본·이력 소유권", () => {
  it("오래 멈췄다가 여러 번 드래그해도 확정 한 번으로 기록하고 실제 undo/redo한다", () => {
    vi.useFakeTimers(); const f = createStudioBg3dDollyZoomFixture(), before = f.document();
    expect(f.controller.arm()).toBe(true); expect(f.controller.isActive()).toBe(true);
    expect(f.controller.begin([1, 2, 0], 100, 500)).toBe(true);
    f.controller.move(30); vi.advanceTimersByTime(10000); f.controller.move(-100); vi.advanceTimersByTime(10000);
    expect(f.document()).toBe(before); expect(f.commit).not.toHaveBeenCalled(); const preview = f.read();
    expect(f.controller.finish()).toBe(true); expect(f.commit).toHaveBeenCalledOnce(); expect(f.document().camera).toEqual(preview);
    expect(f.timeline.undo().state.document.camera).toEqual(before.camera); expect(f.timeline.redo().state.document.camera).toEqual(preview);
    expect(f.controller.isActive()).toBe(false); expect(f.controller.finish()).toBe(false);
  });
  it("캔슬·이동 없는 클릭·실패한 저장은 원래 실제 카메라를 복원하고 이력을 추가하지 않는다", () => {
    const f = createStudioBg3dDollyZoomFixture(), before = f.read();
    f.controller.arm(); f.controller.begin([0, 1, 0], 0, 500); expect(f.controller.finish()).toBe(true); expect(f.commit).not.toHaveBeenCalled();
    f.controller.arm(); f.controller.begin([0, 1, 0], 0, 500); f.controller.move(-150); f.controller.cancel(); expect(f.read()).toEqual(before); expect(f.commit).not.toHaveBeenCalled();
    f.controller.arm(); f.controller.begin([0, 1, 0], 0, 500); f.controller.move(-150); f.rejectCommit(true);
    expect(f.controller.finish()).toBe(false); expect(f.read()).toEqual(before); expect(f.timeline.canUndo).toBe(false);
    expect(f.controller.getSnapshot().notice).toBe("saveFailed"); f.controller.cancel(); expect(f.controller.getSnapshot().notice).toBe("saveFailed");
  });
  it.each(["revision", "session", "document", "primitives", "customModels", "camera", "viewport"] as const)("%s 소유자가 바뀌면 옛 카메라를 새 소유자에게 적용하지 않는다", field => {
    const f = createStudioBg3dDollyZoomFixture(); f.controller.arm(); f.controller.begin([0, 1, 0], 0, 500); f.controller.move(-100);
    if (field === "session" || field === "camera") f.replaceSource({ [field]: {} });
    else if (field === "revision") f.replaceSource({ revision: 2 });
    else if (field === "document") f.replaceSource({ document: { ...f.document() } });
    else if (field === "viewport") f.replaceSource({ viewport: { ...f.viewport } });
    else f.replaceSource({ [field]: [] });
    const preview = f.read(); expect(f.controller.move(-120)).toBe(false); expect(f.read()).toBe(preview);
    expect(f.commit).not.toHaveBeenCalled(); expect(f.controller.isActive()).toBe(false); expect(f.controller.getSnapshot().notice).toBe("changed");
  });
  it("캡처·다른 카메라 이동을 덮지 않고 정본 확정을 거부한다", () => {
    const f = createStudioBg3dDollyZoomFixture(); f.controller.arm(); f.controller.begin([0, 1, 0], 0, 500); f.controller.move(-100);
    const external = { ...f.read(), fovDegrees: 77 }; f.viewport.applyView(external); f.controller.reconcile();
    expect(f.read()).toEqual(external); expect(f.controller.isActive()).toBe(false);
    f.controller.arm(); f.controller.begin([0, 1, 0], 0, 500); f.setBlocked(true); expect(f.controller.finish()).toBe(false); expect(f.commit).not.toHaveBeenCalled();
    expect(f.controller.arm()).toBe(false);
  });
  it("소유권이 그대로인 채 잠금만 바뀌면 미확정 카메라를 원래대로 복원한다", () => {
    const f = createStudioBg3dDollyZoomFixture(), before = f.read();
    f.controller.arm(); f.controller.begin([0, 1, 0], 0, 500); f.controller.move(-100); expect(f.read()).not.toEqual(before);
    f.setBlocked(true); f.controller.reconcile(); expect(f.read()).toEqual(before); expect(f.commit).not.toHaveBeenCalled();
    expect(f.controller.getSnapshot()).toMatchObject({ phase: "idle", notice: "changed" });
  });
  it("빈 공간·범위 밖 고정점은 선택 모드를 유지하고 마지막 유효 드래그를 지킨다", () => {
    const f = createStudioBg3dDollyZoomFixture(); f.controller.arm(); expect(f.controller.begin(null, 0, 500)).toBe(false);
    expect(f.controller.getSnapshot()).toMatchObject({ phase: "picking", notice: "miss" });
    expect(f.controller.begin([0, 1, 10], 0, 500)).toBe(false); expect(f.controller.getSnapshot().notice).toBe("range");
    f.controller.begin([0, 1, 0], 0, 500); f.controller.move(-100); const valid = f.read();
    expect(f.controller.move(NaN)).toBe(false); expect(f.read()).toBe(valid); f.controller.cancel(); expect(f.commit).not.toHaveBeenCalled();
  });
  it("중앙 고정점의 키보드 조절도 한 번 적용하며 연결 해제는 미리보기를 복원한다", () => {
    const f = createStudioBg3dDollyZoomFixture(), owner = {}, before = f.read();
    const disconnect = f.controller.connectPicker(owner, () => [0, 1, 0]);
    f.controller.arm(); expect(f.controller.beginCenter()).toBe(true); f.controller.nudge(1, true); expect(f.read().fovDegrees).toBe(50.25);
    disconnect(); expect(f.read()).toEqual(before); expect(f.commit).not.toHaveBeenCalled();
    f.controller.connectPicker({}, () => [0, 1, 0]); f.controller.arm(); f.controller.beginCenter(); f.controller.nudge(-1); f.controller.finish(); expect(f.commit).toHaveBeenCalledOnce();
  });
});
