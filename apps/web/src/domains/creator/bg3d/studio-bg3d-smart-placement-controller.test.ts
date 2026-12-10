import { describe, expect, it, vi } from "vitest";
import { StudioBg3dSmartPlacementController } from "./studio-bg3d-smart-placement-controller";
import { createStudioBg3dPlacementSession, type StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import type { StudioBg3dSmartPlacementRequest } from "./studio-bg3d-smart-placement-types";

function fixture(overrides: Partial<StudioBg3dSmartPlacementRequest> = {}) {
  let state: StudioBg3dPlacementSessionState = createStudioBg3dPlacementSession(), current = true;
  const preview = vi.fn<StudioBg3dSmartPlacementRequest["preview"]>(), commit = vi.fn<StudioBg3dSmartPlacementRequest["commit"]>(() => true), cancel = vi.fn(), error = vi.fn();
  const controller = new StudioBg3dSmartPlacementController({ blocked: () => false, readSession: () => state,
    publishSession: next => { state = next; }, reportError: error });
  const request: StudioBg3dSmartPlacementRequest = { placementId: "clipboard-group", label: "객체 묶음", bounds: { min: [-1, 0, -1], max: [1, 2, 1] },
    isCurrent: () => current, preview, commit, cancel, ...overrides };
  return { controller, request, preview, commit, cancel, error, state: () => state, stale: () => { current = false; } };
}
function deferred() {
  let resolver: ((value: boolean) => void) | undefined;
  const promise = new Promise<boolean>(resolve => { resolver = resolve; });
  return { promise, resolve(value: boolean) { if (!resolver) throw new Error("확정 promise 누락"); resolver(value); } };
}

describe("스마트 배치의 원자적 확정과 소유권", () => {
  it("미리보기는 확정 콜백을 호출하지 않고 마지막 면·회전·배율을 같은 행렬로 한 번 전달한다", async () => {
    const f = fixture(); expect(f.controller.begin(f.request)).toBe(true);
    f.controller.move({ surfaceHit: { point: [10, 3, 5], normal: [1, 0, 0] } }, false);
    f.controller.rotate("clockwise"); f.controller.scale(2); f.controller.offset(0.3);
    const last = f.preview.mock.calls.at(-1)?.[0]; expect(last?.placement).toMatchObject({ worldNormal: [1, 0, 0], yawDegrees: 15, scaleFactor: 2 });
    expect(f.commit).not.toHaveBeenCalled(); expect(f.state().phase).toBe("preview");
    expect(await f.controller.commit()).toBe(true); expect(f.commit).toHaveBeenCalledTimes(1);
    expect(f.commit.mock.calls[0]?.[0]).toEqual(last); expect(f.state().phase).toBe("committed");
    expect(await f.controller.commit()).toBe(false); expect(f.commit).toHaveBeenCalledTimes(1); expect(f.controller.active).toBe(false);
  });

  it("Ctrl 반복 배치는 매번 새 token과 한 확정이며 마지막 일반 클릭은 preview를 끝낸다", async () => {
    const f = fixture(); f.controller.begin(f.request); const before = f.state();
    expect(await f.controller.commit(undefined, false, true)).toBe(true); const repeated = f.state();
    if (before.phase !== "preview" || repeated.phase !== "preview") throw new Error("반복 preview 누락");
    expect(repeated.identity.placementToken).not.toBe(before.identity.placementToken);
    expect(f.commit.mock.calls[0]?.[1].repeat).toBe(true); expect(f.controller.active).toBe(true);
    expect(await f.controller.commit()).toBe(true); expect(f.commit).toHaveBeenCalledTimes(2); expect(f.state().phase).toBe("committed");
  });

  it("권리 재조회 await 동안 모든 조작·이중 클릭을 잠그고 취소 signal은 해당 request만 폐기한다", async () => {
    const result = deferred(), commit = vi.fn<StudioBg3dSmartPlacementRequest["commit"]>(() => result.promise);
    const f = fixture({ commit }); f.controller.begin(f.request);
    const pending = f.controller.commit(undefined, false, true), previewCount = f.preview.mock.calls.length;
    expect(f.controller.committing).toBe(true);
    f.controller.move({ floorPoint: [5, 6] }, false); f.controller.rotate("clockwise"); f.controller.scale(2);
    expect(await f.controller.commit()).toBe(false); expect(commit).toHaveBeenCalledTimes(1); expect(f.preview).toHaveBeenCalledTimes(previewCount);
    const signal = commit.mock.calls[0]?.[1].signal; expect(signal?.aborted).toBe(false);
    f.controller.cancel(); expect(signal?.aborted).toBe(true); expect(f.cancel).toHaveBeenCalledOnce(); expect(f.state().phase).toBe("cancelled");
    const next = { ...f.request, placementId: "new-request", commit: vi.fn(() => true) };
    expect(f.controller.begin(next)).toBe(true); const nextState = f.state();
    result.resolve(true); await pending;
    expect(f.state()).toBe(nextState); expect(f.controller.active).toBe(true); expect(f.controller.committing).toBe(false);
  });

  it("정본 세대 교체·거절·잘못된 최종 좌표는 이전 위치의 확정으로 바뀌지 않는다", async () => {
    const f = fixture(); f.controller.begin(f.request);
    expect(await f.controller.commit({ floorPoint: [Infinity, 0] })).toBe(false); expect(f.commit).not.toHaveBeenCalled();
    f.stale(); f.controller.reconcile(); expect(f.cancel).toHaveBeenCalledOnce(); expect(f.controller.active).toBe(false);
    const denied = fixture({ commit: () => false }); denied.controller.begin(denied.request);
    expect(await denied.controller.commit()).toBe(false); expect(denied.state().phase).toBe("preview"); expect(denied.controller.committing).toBe(false);
  });

  it("표현할 수 없는 새 포즈만 거부하고 다른 preview의 begin 거부는 소유자를 취소하지 않는다", () => {
    const f = fixture({ preview: transform => transform.placement.scaleFactor <= 1 });
    expect(f.controller.begin(f.request)).toBe(true); const before = f.state();
    f.controller.scale(2); expect(f.state()).toBe(before);
    const cancelOther = vi.fn(); expect(f.controller.begin({ ...f.request, placementId: "other", cancel: cancelOther })).toBe(false);
    expect(f.cancel).not.toHaveBeenCalled(); expect(cancelOther).not.toHaveBeenCalled();
    f.controller.cancel(); f.controller.cancel(); expect(f.cancel).toHaveBeenCalledTimes(1);
  });
});
