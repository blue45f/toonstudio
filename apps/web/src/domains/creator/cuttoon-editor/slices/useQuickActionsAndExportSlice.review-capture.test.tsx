// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";

import type { StudioReviewCaptureHostMountProps } from "../../review/capture/StudioReviewCaptureHostMount";
import {
  useLazyStudioReviewCaptureHost,
  type StudioReviewCaptureHostHookBindings,
} from "./useQuickActionsAndExportSlice";

type MountModule = typeof import("../../review/capture/StudioReviewCaptureHostMount");

function makeBindings(
  search: string,
  workId: string | null = "work-1",
  authUserId: string | null = "user-1",
): StudioReviewCaptureHostHookBindings {
  return {
    studioAuthUserId: authUserId,
    workId,
    available: true,
    editorMountedRef: { current: true },
    studioRevisionProjectGenerationRef: { current: 1 },
    drawingRef: { current: null },
    pendingStrokeCommitsRef: { current: null },
    flushPendingStrokeCommitsRef: { current: () => true },
    captureStudioMutationTicket: () => ({
      authScopeKey: authUserId,
      workId,
      accessGeneration: 0,
      documentGeneration: 1,
    }),
    canApplyStudioMutation: () => true,
    getSnapshot: () => {
      throw new Error("getSnapshot should not run in this test");
    },
    canvasWidth: 720,
    isDurableMask: () => false,
    save: async () => {},
    captureAll: async () => [],
    reviewHandoff: {
      search,
      getCurrentPageId: () => "page-1",
      hasActivePointer: () => false,
      select: () => true,
    },
  };
}

function makeFakeMountModule(openSpy: () => void, seenSearches: string[]): MountModule {
  function FakeMount({ bindings, openRef, pendingOpenRef }: StudioReviewCaptureHostMountProps) {
    seenSearches.push(bindings.reviewHandoff?.search ?? "");
    useEffect(() => {
      openRef.current = openSpy;
      return () => {
        if (openRef.current === openSpy) openRef.current = null;
      };
    }, [openRef]);
    useEffect(() => {
      const pending = pendingOpenRef.current;
      if (!pending) return;
      pendingOpenRef.current = null;
      if (pending.authUserId === bindings.studioAuthUserId && pending.workId === bindings.workId) {
        openSpy();
      }
    }, [pendingOpenRef, bindings.studioAuthUserId, bindings.workId]);
    return <div data-testid="review-capture-host" />;
  }
  return { StudioReviewCaptureHostMount: FakeMount };
}

describe("useLazyStudioReviewCaptureHost", () => {
  it("일반 편집 진입에서는 리뷰 캡처 호스트를 로드하지 않는다", () => {
    const load = vi.fn(async () => makeFakeMountModule(vi.fn(), []));
    let handle!: ReturnType<typeof useLazyStudioReviewCaptureHost>;
    function Harness() {
      handle = useLazyStudioReviewCaptureHost(makeBindings(""), load);
      return <>{handle.dialog}</>;
    }
    const view = render(<Harness />);
    expect(view.queryByTestId("review-capture-host")).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("열기를 누르면 호스트를 로드해 open을 한 번 실행하고 재호출은 동기로 이어진다", async () => {
    const openSpy = vi.fn();
    const load = vi.fn(async () => makeFakeMountModule(openSpy, []));
    let handle!: ReturnType<typeof useLazyStudioReviewCaptureHost>;
    function Harness() {
      handle = useLazyStudioReviewCaptureHost(makeBindings(""), load);
      return <>{handle.dialog}</>;
    }
    const view = render(<Harness />);
    await act(async () => {
      handle.open();
    });
    expect(await view.findByTestId("review-capture-host")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledTimes(1);
    act(() => {
      handle.open();
    });
    expect(openSpy).toHaveBeenCalledTimes(2);
  });

  it("열기 요청 후 모듈 로드 전에 작품이 바뀌면 이전 작품의 open 의도를 버린다", async () => {
    const openSpy = vi.fn();
    let resolveLoad!: (value: MountModule) => void;
    const load = vi.fn(() => new Promise<MountModule>((resolve) => {
      resolveLoad = resolve;
    }));
    let handle!: ReturnType<typeof useLazyStudioReviewCaptureHost>;
    function Harness({ workId }: { readonly workId: string }) {
      handle = useLazyStudioReviewCaptureHost(makeBindings("", workId), load);
      return <>{handle.dialog}</>;
    }
    const view = render(<Harness workId="work-1" />);
    await act(async () => {
      handle.open();
    });
    expect(load).toHaveBeenCalledTimes(1);
    view.rerender(<Harness workId="work-2" />);
    await act(async () => {
      resolveLoad(makeFakeMountModule(openSpy, []));
    });
    expect(await view.findByTestId("review-capture-host")).toBeTruthy();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("리뷰 캡처 URL 파라미터가 있으면 로딩 토스트 없이 호스트를 자동 로드한다", async () => {
    const seenSearches: string[] = [];
    const openSpy = vi.fn();
    const load = vi.fn(async () => makeFakeMountModule(openSpy, seenSearches));
    const search = "?captureArtifact=art-1&captureRevision=rev-1&captureDigest=" + "a".repeat(64);
    let handle!: ReturnType<typeof useLazyStudioReviewCaptureHost>;
    function Harness() {
      handle = useLazyStudioReviewCaptureHost(makeBindings(search), load);
      return <>{handle.dialog}</>;
    }
    const view = render(<Harness />);
    expect(view.queryByLabelText("보조 창 불러오기")).toBeNull();
    expect(await view.findByTestId("review-capture-host")).toBeTruthy();
    expect(seenSearches).toEqual([search]);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("리뷰 핸드오프 URL 파라미터가 있어도 호스트를 자동 로드한다", async () => {
    const seenSearches: string[] = [];
    const load = vi.fn(async () => makeFakeMountModule(vi.fn(), seenSearches));
    const search =
      "?sharedReview=rev-1&artifact=art-1&revision=r1&digest=" +
      "b".repeat(64) +
      "&graphProject=proj-1&reviewComment=cmt-1";
    let handle!: ReturnType<typeof useLazyStudioReviewCaptureHost>;
    function Harness() {
      handle = useLazyStudioReviewCaptureHost(makeBindings(search), load);
      return <>{handle.dialog}</>;
    }
    const view = render(<Harness />);
    expect(await view.findByTestId("review-capture-host")).toBeTruthy();
    expect(seenSearches).toEqual([search]);
  });

  it("모듈 로드 실패 후 다시 시도로 성공하면 대기 중이던 open을 실행하고, 취소하면 토스트를 닫는다", async () => {
    const openSpy = vi.fn();
    const mountModule = makeFakeMountModule(openSpy, []);
    const load = vi.fn<() => Promise<MountModule>>()
      .mockRejectedValueOnce(new Error("chunk failed"))
      .mockResolvedValueOnce(mountModule);
    let handle!: ReturnType<typeof useLazyStudioReviewCaptureHost>;
    function Harness() {
      handle = useLazyStudioReviewCaptureHost(makeBindings(""), load);
      return <>{handle.dialog}</>;
    }
    const view = render(<Harness />);
    await act(async () => {
      handle.open();
    });
    const retryButton = await view.findByRole("button", { name: "다시 시도" });
    await act(async () => {
      fireEvent.click(retryButton);
    });
    expect(await view.findByTestId("review-capture-host")).toBeTruthy();
    expect(openSpy).toHaveBeenCalledTimes(1);

    const failOnly = vi.fn<() => Promise<MountModule>>().mockRejectedValue(new Error("chunk failed"));
    function CancelHarness() {
      handle = useLazyStudioReviewCaptureHost(makeBindings(""), failOnly);
      return <>{handle.dialog}</>;
    }
    const cancelView = render(<CancelHarness />);
    await act(async () => {
      handle.open();
    });
    const cancelButton = await cancelView.findByRole("button", { name: "열기 취소" });
    act(() => {
      fireEvent.click(cancelButton);
    });
    expect(cancelView.queryByLabelText("보조 창 불러오기")).toBeNull();
  });
});
