import { describe, expect, it, vi } from "vitest";

import { createStudioImageExportViewScopeTracker } from "./studio-image-export-view-scope";
import { normalizePageGrade } from "../project/page-grade";
import { createStudioRasterExportIntentController } from "../render/useStudioRasterExportOrchestration";

import type { StudioRasterExportOrchestration, StudioRasterExportOrchestrationInput } from "../render/studio-raster-export-orchestration-runtime";

type IntentInput = Parameters<typeof createStudioRasterExportIntentController>[0];
type RuntimeModule = Awaited<ReturnType<NonNullable<Parameters<typeof createStudioRasterExportIntentController>[2]>>>;

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("대기 초기화 전"); };
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

function input(readKey: () => string): IntentInput {
  const page = { id: "page", elements: [], canvasH: 500, bg: "#fff", bgGrad: null };
  return {
    activePage: page, pages: [page], currentPageId: page.id, selectedId: "selected",
    masterEditMode: false, exportTransparent: true, exportFormat: "png", exportScale: 1,
    effectiveScale: 1, pageGrade: normalizePageGrade(undefined), webtoonTheme: "soft", title: "원고", getImageExportScopeKey: readKey,
    ensureSharedDocumentAvailableForExport: () => true,
    ensureWatermarkLoaded: async () => { throw new Error("이 검증에서는 워터마크를 읽지 않아요."); },
    captureReadyStageForPage: async () => { throw new Error("이 검증에서는 캔버스를 준비하지 않아요."); },
    preserveStudioViewBeforeCapture: vi.fn(), setExportMenuOpen: vi.fn(),
    setSelectedId: vi.fn(), setMasterEditMode: vi.fn(), setIsExporting: vi.fn(),
    setError: vi.fn(), setCurrentPageId: vi.fn(),
  };
}

function runtime() {
  return {
    exportCurrentPageImageAssets: vi.fn(async () => ({ blob: new Blob(["png"]), fileName: "layer.png", exportedCount: 1, totalCount: 1, issues: [] })),
    handleExportPresetSlices: vi.fn(async () => ({ files: 1, oversized: 0, format: "png" as const, targetWidth: 720 })),
    handleDownload: vi.fn(async () => undefined),
    exportCurrentPageToRasterInterchange: vi.fn(async () => { throw new Error("미사용"); }),
    handleCopyToClipboard: vi.fn(async () => undefined), handleDownloadAll: vi.fn(async () => undefined),
    handleCapturePagesForPreset: vi.fn(async () => []), handleCapturePagesForIndices: vi.fn(async () => []),
  } satisfies StudioRasterExportOrchestration;
}

describe("이미지 출력 의도의 비동기 로드 경계", () => {
  it("런타임 로드 전 scope를 잡아 대기 중 문서 전환을 거부한다", async () => {
    let key = "a";
    const waiting = deferred<RuntimeModule>(), lock = { current: false };
    const value = runtime(), factory = vi.fn(() => value);
    const controller = createStudioRasterExportIntentController(input(() => key), lock, () => waiting.promise);
    const pending = controller.exportCurrentPageImageAssets({ kind: "native" });
    const rejected = expect(pending).rejects.toThrow("원고나 페이지");
    key = "b"; waiting.resolve({ createStudioRasterExportOrchestration: factory });
    await rejected;
    expect(factory).not.toHaveBeenCalled();
    expect(value.exportCurrentPageImageAssets).not.toHaveBeenCalled();
    expect(lock.current).toBe(false);
  });

  it("같은 Host의 A→B→A 렌더도 오래된 런타임 로드를 살리지 않는다", async () => {
    const tracker = createStudioImageExportViewScopeTracker(), lock = { current: false };
    const waiting = deferred<RuntimeModule>(), value = runtime(), factory = vi.fn(() => value);
    const create = (key: string) => createStudioRasterExportIntentController(input(() => key), lock, () => waiting.promise, tracker);
    const pending = create("a").exportCurrentPageImageAssets({ kind: "layers" });
    const rejected = expect(pending).rejects.toThrow("원고나 페이지");
    create("b"); create("a");
    waiting.resolve({ createStudioRasterExportOrchestration: factory });
    await rejected;
    expect(factory).not.toHaveBeenCalled();
    expect(lock.current).toBe(false);
  });

  it("같은 원고의 내용 세대가 바뀌어도 identity lease와 독점 실행을 전달한다", async () => {
    let generation = 1;
    const waiting = deferred<RuntimeModule>(), lock = { current: false }, value = runtime();
    const factory = vi.fn((received: StudioRasterExportOrchestrationInput) => {
      if (!received.imageExportViewScope) throw new Error("scope lease 누락");
      received.imageExportViewScope.assertCurrent();
      expect(received.imageExportViewScope.canReleaseBusy()).toBe(true);
      return value;
    });
    const controller = createStudioRasterExportIntentController({ ...input(() => "same"), getDocumentGeneration: () => generation }, lock, () => waiting.promise);
    const pending = controller.exportCurrentPageImageAssets({ kind: "layers" });
    expect(lock.current).toBe(true);
    await expect(controller.exportCurrentPageImageAssets({ kind: "native" })).rejects.toThrow("다른 내보내기");
    generation += 1;
    waiting.resolve({ createStudioRasterExportOrchestration: factory });
    await expect(pending).resolves.toMatchObject({ fileName: "layer.png" });
    expect(value.exportCurrentPageImageAssets).toHaveBeenCalledOnce();
    expect(lock.current).toBe(false);
  });
});
