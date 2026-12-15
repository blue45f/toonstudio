import { describe, expect, it, vi } from "vitest";

import { createStudioImageExportViewScopeTracker } from "./studio-image-export-view-scope";
import { runStudioImageLayerExport, type StudioImageLayerExportRuntimeInput } from "./studio-image-layer-export-runtime";

import type { PageState } from "../project/page-state";

const page: PageState = { id: "page", elements: [], canvasH: 500, bg: "#fff", bgGrad: null };
const result = { blob: new Blob(["png"]), fileName: "layer.png", exportedCount: 1, totalCount: 1, issues: [] };

function fixture() {
  const state: { key: string; selectedId: string | null; master: boolean; busy: boolean; owns: boolean } = { key: "old-document", selectedId: "old-image", master: false, busy: false, owns: true };
  const tracker = createStudioImageExportViewScopeTracker(() => state.key);
  const host: StudioImageLayerExportRuntimeInput = {
    title: "원고", selectedId: state.selectedId, masterEditMode: state.master,
    viewScope: tracker.capture(() => state.owns),
    ensureSharedDocumentAvailableForExport: () => true,
    preparePage: async () => ({ page, assertCurrent: () => undefined }),
    preserveStudioViewBeforeCapture: vi.fn(),
    setSelectedId: vi.fn(value => { state.selectedId = value; }),
    setMasterEditMode: vi.fn(value => { state.master = value; }),
    setIsExporting: vi.fn(value => { state.busy = value; }),
  };
  const move = () => { state.key = "new-document"; state.selectedId = "new-image"; state.master = true; };
  return { state, tracker, host, move };
}

describe("이미지 출력 취소 뒤 다른 원고의 선택 보존", () => {
  it.each(["prepare", "ready", "export"] as const)("%s 단계에서 원고가 바뀌면 이전 선택·마스터를 쓰지 않고 소유 busy만 끝낸다", async stage => {
    const f = fixture();
    const exportStudioImageLayerAssets = vi.fn(async () => {
      if (stage === "export") f.move();
      return result;
    });
    const host = { ...f.host, preparePage: async () => {
      if (stage === "prepare") { f.move(); throw new Error("준비 중 원고 전환"); }
      return { page, assertCurrent: () => { if (stage === "ready") { f.move(); throw new Error("준비 결과가 오래됨"); } } };
    } };
    await expect(runStudioImageLayerExport(host, { kind: "layers" }, async () => ({ exportStudioImageLayerAssets }))).rejects.toThrow();
    expect(f.state).toMatchObject({ key: "new-document", selectedId: "new-image", master: true, busy: false });
    expect(f.host.setSelectedId).toHaveBeenCalledExactlyOnceWith(null);
    expect(f.host.setMasterEditMode).toHaveBeenCalledExactlyOnceWith(false);
    if (stage !== "export") expect(exportStudioImageLayerAssets).not.toHaveBeenCalled();
  });

  it("출력 모듈 로드를 기다리는 사이 원고가 바뀌면 픽셀 처리 자체를 시작하지 않는다", async () => {
    const f = fixture();
    let release: () => void = () => { throw new Error("대기 초기화 전"); };
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const exportStudioImageLayerAssets = vi.fn(async () => result);
    const load = vi.fn(async () => { await waiting; return { exportStudioImageLayerAssets }; });
    const pending = runStudioImageLayerExport(f.host, { kind: "native" }, load);
    const rejected = expect(pending).rejects.toThrow("원고나 페이지");
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    f.move(); release();
    await rejected;
    expect(exportStudioImageLayerAssets).not.toHaveBeenCalled();
    expect(f.state).toMatchObject({ selectedId: "new-image", master: true, busy: false });
  });

  it.each(["owner", "unmount"] as const)("%s 종료 뒤 늦은 출력은 새 작업이나 닫힌 편집기의 UI를 쓰지 않는다", async boundary => {
    const f = fixture();
    const exportStudioImageLayerAssets = vi.fn(async () => {
      if (boundary === "owner") f.state.owns = false;
      else f.tracker.unmount();
      return result;
    });
    await expect(runStudioImageLayerExport(f.host, { kind: "layers" }, async () => ({ exportStudioImageLayerAssets }))).rejects.toThrow();
    expect(f.host.setSelectedId).toHaveBeenCalledExactlyOnceWith(null);
    expect(f.host.setMasterEditMode).toHaveBeenCalledExactlyOnceWith(false);
    expect(f.host.setIsExporting).toHaveBeenCalledExactlyOnceWith(true);
  });
});
