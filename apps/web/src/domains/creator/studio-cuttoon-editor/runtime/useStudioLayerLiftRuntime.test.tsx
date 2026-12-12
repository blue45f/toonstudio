// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioLayerLiftRuntime } from "./useStudioLayerLiftRuntime";

afterEach(cleanup);

describe("문서별 레이어 분리 준비", () => {
  it("첫 실행 요청이 겹쳐도 두 분석기와 합성기는 문서마다 한 번만 만들고 닫을 때 회수한다", async () => {
    const first = renderHook(useStudioLayerLiftRuntime);
    const second = renderHook(useStudioLayerLiftRuntime);
    const refs = first.result.current;
    expect(refs.studioLayerLiftCompositorRef.current).toBeNull();
    await Promise.all([refs.ensureStudioLayerLiftRuntime(), refs.ensureStudioLayerLiftRuntime()]);

    const compositor = refs.studioLayerLiftCompositorRef.current;
    if (!compositor) throw new Error("합성기가 준비되지 않았어요.");
    expect(compositor.currentGeneration).toBe(0);
    expect(refs.studioLayerLiftProviderRef.current?.capability).toMatch(/^person-character-/u);
    expect(refs.studioLayerLiftGeneralProviderRef.current?.capability).toMatch(/^general-subject-/u);
    expect(second.result.current.studioLayerLiftRegistryRef.current).toBeNull();
    await refs.ensureStudioLayerLiftRuntime();
    expect(refs.studioLayerLiftCompositorRef.current).toBe(compositor);
    await second.result.current.ensureStudioLayerLiftRuntime();
    expect(second.result.current.studioLayerLiftCompositorRef.current).not.toBe(compositor);

    const dispose = vi.spyOn(compositor, "dispose");
    first.unmount();
    expect(dispose).toHaveBeenCalledOnce();
    expect(refs.studioLayerLiftRegistryRef.current).toBeNull();
    expect(second.result.current.studioLayerLiftRegistryRef.current).not.toBeNull();
  });

  it("코드를 불러오는 동안 닫은 문서의 리소스를 뒤늦게 생성하지 않는다", async () => {
    const { result, unmount } = renderHook(useStudioLayerLiftRuntime);
    const refs = result.current;
    const pending = refs.ensureStudioLayerLiftRuntime();
    unmount();
    await pending;
    expect(refs.studioLayerLiftCompositorRef.current).toBeNull();
    expect(refs.studioLayerLiftProviderRef.current).toBeNull();
    expect(refs.studioLayerLiftGeneralProviderRef.current).toBeNull();
    expect(refs.studioLayerLiftRegistryRef.current).toBeNull();
  });
});
