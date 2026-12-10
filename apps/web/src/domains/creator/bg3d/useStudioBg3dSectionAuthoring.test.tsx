// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as BASE, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { useStudioBg3dSectionAuthoring } from "./useStudioBg3dSectionAuthoring";
import type { StudioBg3dSectionHost } from "./studio-bg3d-section-ports";

function fixture() {
  let document: StudioBg3dSceneDocument = BASE;
  const source = { current: { document, primitives: [], customModels: [] } }, capture = { current: false }, scope = { current: "first" };
  const commit = vi.fn(), error = vi.fn();
  const host: StudioBg3dSectionHost = { open: true, cameraLensInteractionLocked: () => false, captureInFlightRef: capture,
    modalAssetSessionRef: scope, physicsRuntimeSourceRef: source, readCurrentCanonicalSceneForShot: () => document, setError: error,
    commitImmediateHistoryTransition: commit, setSceneBaseDocument: (next) => { document = next; source.current.document = next; } };
  return { host, source, capture, scope, commit, error, document: () => document };
}
afterEach(cleanup);
describe("세 점 선택의 원자적 명령과 중단", () => {
  it("세 번째 점 전까지 문서를 건드리지 않고 한 번만 저장한다", () => {
    const f = fixture(), { result } = renderHook(() => useStudioBg3dSectionAuthoring(f.host));
    act(() => { expect(result.current.ports.beginPick("three-points")).toBeNull(); });
    act(() => result.current.onPoint([2, 3, 4], null)); act(() => result.current.onPoint([3, 3, 4], null));
    expect(f.commit).not.toHaveBeenCalled(); expect(result.current.ports.pick?.count).toBe(2);
    act(() => result.current.onPoint([2, 4, 4], null)); expect(f.commit).toHaveBeenCalledOnce();
    expect(f.document().render.sectionPlanes?.[0]).toMatchObject({ origin: [2, 3, 4], normal: [0, 0, 1] }); expect(result.current.ports.pick).toBeNull(); expect(result.current.active).toBe(true);
    expect(result.current.selectedPlane?.origin).toEqual([2, 3, 4]); expect(result.current.busy).toBe(false);
  });
  it("공선 세 번째 점을 거부하며 다시 고르거나 취소할 수 있다", () => {
    const f = fixture(), { result } = renderHook(() => useStudioBg3dSectionAuthoring(f.host));
    act(() => { result.current.ports.beginPick("three-points"); });
    act(() => { result.current.onPoint([0, 0, 0], null); result.current.onPoint([1, 1, 1], null); result.current.onPoint([2, 2, 2], null); });
    expect(f.commit).not.toHaveBeenCalled(); expect(f.error).toHaveBeenLastCalledWith(expect.stringContaining("일직선")); expect(result.current.ports.pick?.count).toBe(2);
    act(() => result.current.cancelPick()); expect(result.current.active).toBe(false); expect(f.document().render).not.toHaveProperty("sectionPlanes");
  });
  it("캡처 잠금·장면 교체·컷 전환 후 오래된 선택을 적용하지 않는다", () => {
    for (const change of ["capture", "scope", "shot"] as const) {
      const f = fixture(), { result, unmount } = renderHook(() => useStudioBg3dSectionAuthoring(f.host));
      act(() => { result.current.ports.beginPick("face"); });
      if (change === "capture") f.capture.current = true;
      else if (change === "scope") f.scope.current = "other";
      else f.source.current.document = { ...BASE, activeShotId: "other" };
      act(() => result.current.onPoint([0, 0, 0], [0, 0, 1])); expect(f.commit).not.toHaveBeenCalled(); expect(result.current.active).toBe(false); unmount();
    }
  });
  it("면 생성은 실제 면만 받아 내부를 남기고 사면 뷰의 picking은 비활성화한다", () => {
    const f = fixture(), { result, rerender } = renderHook((host: StudioBg3dSectionHost) => useStudioBg3dSectionAuthoring(host), { initialProps: f.host });
    act(() => { result.current.ports.beginPick("face"); result.current.onPoint([0, 0, 0], null); }); expect(f.commit).not.toHaveBeenCalled();
    act(() => result.current.onPoint([1, 2, 3], [0, 0, 1])); expect(f.document().render.sectionPlanes?.[0]?.normal).toEqual([0, 0, -1]);
    rerender({ ...f.host, effectiveIsQuadView: true }); expect(result.current.ports.pickDisabled).toBe(true); expect(result.current.ports.beginPick("face")).toContain("단일");
  });
  it("새 단면을 선택해 실제 드래그 상태를 연결하며 마칠 때만 정본을 바꾼다", () => {
    const f = fixture(), transforming = vi.fn(), cancelPlacement = vi.fn();
    const { result, rerender } = renderHook(() => useStudioBg3dSectionAuthoring({ ...f.host, setIsTransforming: transforming, cancelCustomModelPlacement: cancelPlacement }));
    act(() => { result.current.ports.addAxis("z"); }); const plane = result.current.selectedPlane; if (!plane) throw Error("새 단면 선택 없음");
    expect(result.current.active).toBe(true); expect(result.current.busy).toBe(false); expect(cancelPlacement).toHaveBeenCalled();
    act(() => { result.current.transform.begin(plane.id); result.current.transform.update([1, 2, 3], [1, 0, 0]); });
    rerender(); expect(result.current.previewPlanes?.[0]?.origin).toEqual([1, 2, 3]); expect(result.current.busy).toBe(true); expect(result.current.ports.disabled).toBe(true);
    expect(f.document().render.sectionPlanes?.[0]?.origin).toEqual(plane.origin); expect(f.commit).toHaveBeenCalledOnce();
    act(() => { result.current.transform.finish(); }); expect(f.commit).toHaveBeenCalledTimes(2); expect(f.document().render.sectionPlanes?.[0]?.origin).toEqual([1, 2, 3]);
    expect(result.current.previewPlanes).toBeNull(); expect(transforming).toHaveBeenLastCalledWith(false); expect(result.current.active).toBe(true);
    act(() => { result.current.transform.begin(plane.id); result.current.transform.update([9, 8, 7], [0, 1, 0]); });
    f.capture.current = true; rerender(); expect(result.current.previewPlanes).toBeNull(); expect(result.current.active).toBe(false); expect(f.commit).toHaveBeenCalledTimes(2);
  });
});
