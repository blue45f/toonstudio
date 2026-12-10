// @vitest-environment jsdom
import { useSyncExternalStore } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dShotList } from "./StudioBg3dShotList";
import { StudioBg3dShotThumbnailCache } from "./studio-bg3d-shot-thumbnail-cache";
import { thumbnailScene } from "./studio-bg3d-shot-thumbnail.test-fixture";
import type { StudioBg3dShotThumbnails } from "./useStudioBg3dShotThumbnails";

afterEach(cleanup);
function actions(): StudioBg3dShotThumbnails {
  return { images: [], status: { running: false, progress: null, error: null, completed: 0 }, unavailable: null, busy: false,
    refresh: vi.fn(), cancel: vi.fn(), remove: vi.fn(), clear: vi.fn() };
}
function renderList(thumbnails: StudioBg3dShotThumbnails, disabled = false) {
  const document = thumbnailScene();
  return <StudioBg3dShotList document={document} excludedIds={new Set(["wide"])} onSetExcludedIds={vi.fn()}
    onApply={vi.fn()} onMove={vi.fn()} onRemove={vi.fn()} disabled={disabled} thumbnails={thumbnails} />;
}

describe("저장된 컷 목록의 실제 썸네일 작업", () => {
  it("배치와 같은 선택 집합·개별 컷 갱신을 연결하고 촬영 잠금 중에도 취소할 수 있다", () => {
    const thumbnails = actions(), mounted = render(renderList(thumbnails));
    fireEvent.click(screen.getByRole("button", { name: "선택 컷 미리보기 갱신 (1)" })); expect(thumbnails.refresh).toHaveBeenCalledWith(["portrait"]);
    fireEvent.click(screen.getByRole("button", { name: "직교 컷 · 미리보기 다시 촬영" })); expect(thumbnails.refresh).toHaveBeenCalledWith(["wide"]);
    const running = { ...thumbnails, status: { running: true, progress: { completed: 1, total: 2, name: "직교 컷" }, error: null, completed: 1 } };
    mounted.rerender(renderList(running, true));
    const cancel = screen.getByRole("button", { name: "미리보기 촬영 취소" });
    expect(cancel.hasAttribute("disabled")).toBe(false); expect(cancel.className).toContain("min-h-11");
    fireEvent.click(cancel); expect(thumbnails.cancel).toHaveBeenCalledOnce();
    expect(screen.getByRole("progressbar", { name: "미리보기 촬영 진행" }).getAttribute("aria-valuenow")).toBe("1");
  });

  it("게시된 Blob 이미지·갱신 표시를 보여 주고 깨진 URL은 실제 캐시에서 해제한다", () => {
    const revoke = vi.fn(), cache = new StudioBg3dShotThumbnailCache({ create: () => "blob:actual-shot", revoke });
    const token = cache.begin(); cache.stage(token, { shotId: "portrait", width: 144, height: 256, blob: new Blob(["png"], { type: "image/png" }) });
    cache.commit(token, 1); cache.reconcile(2, new Set(["portrait", "wide"]));
    const controller = actions();
    function Harness() {
      const images = useSyncExternalStore(cache.subscribe, cache.getSnapshot);
      return renderList({ ...controller, images, remove: (id, url) => cache.remove(id, url) });
    }
    render(<Harness />);
    const image = screen.getByRole("img", { name: "세로 컷 · 실제 장면 미리보기" });
    expect(image.getAttribute("src")).toBe("blob:actual-shot"); expect(image.getAttribute("width")).toBe("144");
    expect(screen.getByText("장면 수정됨 · 갱신 필요")).toBeTruthy();
    fireEvent.error(image); expect(screen.queryByRole("img")).toBeNull(); expect(revoke).toHaveBeenCalledWith("blob:actual-shot");
  });

  it("지원하지 않는 엔진에서는 이유를 보여 주고 촬영을 시작하지 않는다", () => {
    const thumbnails = { ...actions(), unavailable: "engine" as const }; render(renderList(thumbnails));
    expect(screen.getByText("미리보기 촬영은 Three 뷰포트에서 지원해요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "선택 컷 미리보기 갱신 (1)" }).hasAttribute("disabled")).toBe(true);
  });
});
