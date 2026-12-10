import { describe, expect, it } from "vitest";

import { createStudioImageExportViewScopeTracker } from "./studio-image-export-view-scope";

describe("이미지 출력의 화면 생애", () => {
  it("같은 문서의 getter 갱신은 이전 lease를 유지한다", () => {
    const tracker = createStudioImageExportViewScopeTracker(() => "draft:a:page:access1");
    const scope = tracker.capture(() => true);
    tracker.update(() => "draft:a:page:access1");
    expect(() => scope.assertCurrent()).not.toThrow();
    expect(scope.canRestoreView()).toBe(true);
    expect(scope.canReleaseBusy()).toBe(true);
  });

  it("문서를 A에서 B로 갔다가 A로 되돌려도 이전 선택은 복원하지 않는다", () => {
    const tracker = createStudioImageExportViewScopeTracker(() => "a");
    const scope = tracker.capture(() => true);
    tracker.update(() => "b");
    tracker.update(() => "a");
    expect(() => scope.assertCurrent()).toThrow("원고나 페이지");
    expect(scope.canRestoreView()).toBe(false);
    expect(scope.canReleaseBusy()).toBe(true);
  });

  it("렌더 전에 최신 페이지 ref가 바뀌어도 실행과 복원을 거부한다", () => {
    let key = "page-a";
    const tracker = createStudioImageExportViewScopeTracker(() => key);
    const scope = tracker.capture(() => true);
    key = "page-b";
    expect(() => scope.assertCurrent()).toThrow("원고나 페이지");
    expect(scope.canRestoreView()).toBe(false);
  });

  it("작업 소유권을 잃으면 새 작업의 busy도 해제하지 않는다", () => {
    let owns = true;
    const scope = createStudioImageExportViewScopeTracker().capture(() => owns);
    owns = false;
    expect(() => scope.assertCurrent()).toThrow();
    expect(scope.canRestoreView()).toBe(false);
    expect(scope.canReleaseBusy()).toBe(false);
  });

  it("언마운트와 재마운트는 기존 lease를 되살리지 않는다", () => {
    const tracker = createStudioImageExportViewScopeTracker(() => "same");
    const scope = tracker.capture(() => true);
    tracker.unmount();
    expect(scope.canReleaseBusy()).toBe(false);
    tracker.mount();
    expect(scope.canRestoreView()).toBe(false);
    expect(scope.canReleaseBusy()).toBe(false);
    expect(() => tracker.capture(() => true).assertCurrent()).not.toThrow();
  });
});
