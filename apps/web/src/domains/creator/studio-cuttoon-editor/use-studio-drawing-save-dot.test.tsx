// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { useStudioDrawingSaveDot } from "./use-studio-drawing-save-dot";

afterEach(cleanup);

describe("새 원고의 저장 표시", () => {
  it("아무것도 안 한 빈 원고는 경고가 아닌 '새 원고', 획 뒤에는 '저장 전 변경 있음' → '이 기기에 저장됨'", () => {
    const store = createStudioSaveSyncSignalStore();
    const pages = [{ elements: [] as unknown[] }];
    const { result, rerender } = renderHook((props: { pages: readonly { elements: readonly unknown[] }[] }) =>
      useStudioDrawingSaveDot({ saving: false, saveSyncStore: store, pages: props.pages }), { initialProps: { pages } });
    expect(result.current.dotLabel).toBe("새 원고");
    expect(result.current.freshDraft).toBe(true);
    act(() => store.noteEditGeneration(1));
    rerender({ pages: [{ elements: [{ id: "stroke" }] }] });
    expect(result.current.dotLabel).toBe("아직 저장 전");
    act(() => store.noteDurableReceipt({ savedAtMs: 1, authority: "opfs-journal", generation: 1, sequence: 1, revision: 1 }));
    expect(result.current.dotLabel).toBe("이 기기에 저장됨");
    act(() => store.noteEditGeneration(2));
    expect(result.current.dotLabel).toBe("저장 전 변경 있음");
  });

  it("페이지 정보가 없거나 그린 것이 있으면 '새 원고'라고 하지 않는다", () => {
    const store = createStudioSaveSyncSignalStore();
    expect(renderHook(() => useStudioDrawingSaveDot({ saving: false, saveSyncStore: store })).result.current.dotLabel).toBe("아직 저장 전");
    expect(renderHook(() => useStudioDrawingSaveDot({ saving: false, saveSyncStore: store, pages: [{ elements: [{ id: "x" }] }] })).result.current.dotLabel).toBe("아직 저장 전");
  });
});
