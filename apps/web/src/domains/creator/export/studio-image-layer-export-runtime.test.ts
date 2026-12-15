import { describe, expect, it, vi } from "vitest";
import { createStudioImageExportViewScopeTracker } from "./studio-image-export-view-scope";
import type { PageState } from "../project/page-state";
import { runStudioImageLayerExport, type StudioImageLayerExportRuntimeInput } from "./studio-image-layer-export-runtime";

const page: PageState = { id: "page", elements: [], canvasH: 500, bg: "#fff", bgGrad: null };
function host(): StudioImageLayerExportRuntimeInput {
  return {
    title: "원고", selectedId: "selected", masterEditMode: false,
    viewScope: createStudioImageExportViewScopeTracker().capture(() => true),
    ensureSharedDocumentAvailableForExport: vi.fn(() => true),
    preparePage: vi.fn(async () => ({ page, assertCurrent: vi.fn() })),
    preserveStudioViewBeforeCapture: vi.fn(), setSelectedId: vi.fn(),
    setMasterEditMode: vi.fn(), setIsExporting: vi.fn(),
  };
}
const result = { blob: new Blob(["png"]), fileName: "layer.png", exportedCount: 1, totalCount: 1, issues: [] };

describe("이미지 출력의 정본 호스트 장벽", () => {
  it("공동 문서가 없으면 자산 로더와 문서 준비를 실행하지 않는다", async () => {
    const h = host(); const load = vi.fn(async () => ({ exportStudioImageLayerAssets: vi.fn(async () => result) }));
    await expect(runStudioImageLayerExport({ ...h, ensureSharedDocumentAvailableForExport: () => false }, { kind: "layers" }, load)).rejects.toThrow("공동 문서");
    expect(h.preparePage).not.toHaveBeenCalled(); expect(load).not.toHaveBeenCalled(); expect(h.setIsExporting).not.toHaveBeenCalled();
  });
  it("정본 준비 페이지를 사용하고 실패해도 선택과 UI를 복구한다", async () => {
    const h = host(); const exportStudioImageLayerAssets = vi.fn(async () => { throw new Error("출력 실패"); });
    await expect(runStudioImageLayerExport(h, { kind: "native", selectedId: "selected" }, async () => ({ exportStudioImageLayerAssets }))).rejects.toThrow("출력 실패");
    expect(exportStudioImageLayerAssets).toHaveBeenCalledWith(expect.objectContaining({ page, selectedId: "selected" }));
    expect(h.setSelectedId).toHaveBeenLastCalledWith("selected");
    expect(h.setMasterEditMode).toHaveBeenLastCalledWith(false);
    expect(h.setIsExporting).toHaveBeenLastCalledWith(false);
  });
  it.each([false, true])("채색 원본 묶음은 선택을 내려놓지 않는다 (실패: %s)", async (fails) => {
    const h = host();
    const exportStudioImageLayerAssets = vi.fn(async () => {
      if (fails) throw new Error("묶음 출력 실패");
      return result;
    });
    const execute = runStudioImageLayerExport(h, { kind: "autocolor" }, async () => ({ exportStudioImageLayerAssets }));
    if (fails) await expect(execute).rejects.toThrow("묶음 출력 실패");
    else await expect(execute).resolves.toBe(result);
    expect(exportStudioImageLayerAssets).toHaveBeenCalledWith(expect.objectContaining({
      kind: "autocolor", page, selectedId: "selected",
    }));
    expect(h.preparePage).toHaveBeenCalledOnce();
    expect(h.setSelectedId).not.toHaveBeenCalled();
    expect(h.setMasterEditMode).not.toHaveBeenCalled();
    expect(h.setIsExporting).toHaveBeenNthCalledWith(1, true);
    expect(h.setIsExporting).toHaveBeenNthCalledWith(2, false);
  });
  it("준비 중 취소를 확인하고 내보내기를 실행하지 않는다", async () => {
    const h = host(); const controller = new AbortController();
    const load = vi.fn(async () => ({ exportStudioImageLayerAssets: vi.fn(async () => result) }));
    await expect(runStudioImageLayerExport({ ...h, preparePage: async () => { controller.abort(); return { page, assertCurrent: vi.fn() }; } }, { kind: "layers", signal: controller.signal }, load)).rejects.toMatchObject({ name: "AbortError" });
    expect(load).not.toHaveBeenCalled(); expect(h.setIsExporting).toHaveBeenLastCalledWith(false);
  });
});
