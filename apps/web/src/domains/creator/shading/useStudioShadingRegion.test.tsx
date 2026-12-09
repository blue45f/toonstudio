// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { StudioDocumentRuntimeContext, type StudioDocumentRuntimeLifecycle } from "../studio-router/studio-document-runtime-context";
import { DEFAULT_STUDIO_SHADING_REGION } from "./studio-shading-region-mask";
import { useStudioShadingRegion } from "./useStudioShadingRegion";

afterEach(cleanup);

describe("명암 영역 작업 수명", () => {
  it("획 시작과 취소는 앞서 잡은 비동기 적용 권한을 폐기하고 이전 영역은 유지한다", () => {
    const { result } = renderHook(() => useStudioShadingRegion("page/image/src"));
    act(() => result.current.onChange({ ...DEFAULT_STUDIO_SHADING_REGION,
      background: { enabled: true, color: [255, 255, 255], tolerance: 4 } }));
    const snapshot = result.current.capture();
    expect(result.current.isCurrent(snapshot)).toBe(true);
    act(() => result.current.onDrawingChange(true));
    expect(result.current.isCurrent(snapshot)).toBe(false);
    expect(result.current.isCurrent(result.current.capture())).toBe(false);
    act(() => result.current.onDrawingChange(false));
    expect(result.current.settings).toBe(snapshot.settings);
    expect(result.current.isCurrent(snapshot)).toBe(false);
    expect(result.current.isCurrent(result.current.capture())).toBe(true);
  });

  it("원고·대상·원본 키가 바뀌면 이전 영역과 늦은 결과를 새 그림에 적용하지 않는다", () => {
    const { result, rerender } = renderHook(({ scope }) => useStudioShadingRegion(scope), { initialProps: { scope: "page-a/image-a/src-a" } });
    act(() => result.current.onChange({ ...DEFAULT_STUDIO_SHADING_REGION, selection: { kind: "lasso", points: [] } }));
    const old = result.current.capture();
    rerender({ scope: "page-b/image-b/src-b" });
    expect(result.current.settings).toBe(DEFAULT_STUDIO_SHADING_REGION);
    expect(result.current.isCurrent(old)).toBe(false);
    expect(result.current.isCurrent(result.current.capture())).toBe(true);
    rerender({ scope: "page-a/image-a/src-a" });
    expect(result.current.settings).toBe(DEFAULT_STUDIO_SHADING_REGION);
    expect(result.current.isCurrent(old)).toBe(false);
  });


  it("대상·페이지·원본이 같아도 실제 문서 키나 인스턴스가 바뀌면 이전 결과를 폐기한다", () => {
    let lifecycle: StudioDocumentRuntimeLifecycle = { documentKey: "document-a", instanceId: "instance-a" };
    function Wrapper({ children }: PropsWithChildren) {
      return <StudioDocumentRuntimeContext.Provider value={lifecycle}>{children}</StudioDocumentRuntimeContext.Provider>;
    }
    const { result, rerender } = renderHook(() => useStudioShadingRegion("same-page/image/src"), { wrapper: Wrapper });
    for (const next of [
      { documentKey: "document-a", instanceId: "instance-b" },
      { documentKey: "document-b", instanceId: "instance-b" },
    ]) {
      act(() => result.current.onChange({ ...DEFAULT_STUDIO_SHADING_REGION, selection: { kind: "lasso", points: [] } }));
      const old = result.current.capture();
      lifecycle = next;
      rerender();
      expect(result.current.key).not.toBe(old.key);
      expect(result.current.settings).toBe(DEFAULT_STUDIO_SHADING_REGION);
      expect(result.current.isCurrent(old)).toBe(false);
      expect(result.current.isCurrent(result.current.capture())).toBe(true);
    }
  });

  it("패널 해제 이후 완료된 작업은 적용할 수 없다", () => {
    const { result, unmount } = renderHook(() => useStudioShadingRegion("page/image/src"));
    const snapshot = result.current.capture();
    const isCurrent = result.current.isCurrent;
    unmount();
    expect(isCurrent(snapshot)).toBe(false);
  });
});
