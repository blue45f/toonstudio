import { useEffect, useLayoutEffect, useRef } from "react";

import { installStudioAiCanvasCapture } from "../ai/assist/assist-canvas-ai-capture";

import { withStudioDraftExportScope, type StudioDraftExportScope } from "../export/studio-draft-export";
import { createStudioImageExportViewScopeTracker, type StudioImageExportViewScope, type StudioImageExportViewScopeTracker } from "../export/studio-image-export-view-scope";

import { installStudioCanvasCapture } from "../ai/assist/assist-canvas-capture-registry";
import { drawStudioWatermarkOnCanvas } from "../publishing/draw-studio-watermark";
import { createStudioAiCanvasCaptureIntent, runStudioRasterExportExclusive, type StudioRasterExportIntentLock } from "./studio-raster-export-intent-lock";

import type {
  StudioRasterExportOrchestration,
  StudioRasterExportOrchestrationInput,
} from "./studio-raster-export-orchestration-runtime";

type StudioRasterExportIntentInput = Omit<
  StudioRasterExportOrchestrationInput,
  "drawWatermarkOnCanvas" | "imageExportViewScope"
>;

type StudioRasterExportRuntimeModule = Pick<
  typeof import("../studio-page-orchestration-runtime"),
  "createStudioRasterExportOrchestration"
>;

function loadStudioPageOrchestrationRuntime(): Promise<StudioRasterExportRuntimeModule> {
  return import("../studio-page-orchestration-runtime");
}

export function createStudioRasterExportIntentController(
  input: StudioRasterExportIntentInput,
  operationInFlightRef: StudioRasterExportIntentLock,
  loadRuntime: () => Promise<StudioRasterExportRuntimeModule> =
    loadStudioPageOrchestrationRuntime,
  viewScopeTracker: StudioImageExportViewScopeTracker = createStudioImageExportViewScopeTracker(),
): StudioRasterExportOrchestration {
  viewScopeTracker.update(input.getImageExportScopeKey ?? (() => JSON.stringify([input.sourceWorkId, input.currentPageId])));
  const load = async (imageExportViewScope?: StudioImageExportViewScope) => {
    const { createStudioRasterExportOrchestration } = await loadRuntime();
    imageExportViewScope?.assertCurrent();
    return createStudioRasterExportOrchestration({
      ...input, imageExportViewScope,
      drawWatermarkOnCanvas: drawStudioWatermarkOnCanvas,
    });
  };
  /** 한 번에 하나만 돌리고, 도는 동안 캔버스를 그 작업이 차지한다. */
  const runOwned = <Result>(
    draftScope: StudioDraftExportScope | undefined, operation: (runtime: StudioRasterExportOrchestration, owned: StudioDraftExportScope) => Promise<Result>,
  ): Promise<Result> => runStudioRasterExportExclusive(operationInFlightRef, () =>
    withStudioDraftExportScope(draftScope, async (owned) => operation(await load(), owned)));
  const reporting = async (work: Promise<void>, fallback: string): Promise<void> => {
    try { await work; } catch (error) { input.setError(error instanceof Error ? error.message : fallback); }
  };

  return {
    exportCurrentPageImageAssets: (options, draftScope) =>
      runStudioRasterExportExclusive(operationInFlightRef, (ownsOperation) => withStudioDraftExportScope(draftScope, async (owned) => {
        const scope = viewScopeTracker.capture(ownsOperation);
        scope.assertCurrent();
        return (await load(scope)).exportCurrentPageImageAssets(options, owned);
      })),
    handleExportPresetSlices: (indices, options, draftScope) =>
      runOwned(draftScope, (runtime, owned) => runtime.handleExportPresetSlices(indices, options, owned)),
    handleDownload: (draftScope) =>
      reporting(runOwned(draftScope, (runtime, owned) => runtime.handleDownload(owned)), "이미지 내보내기 도구를 불러오지 못했어요."),
    exportCurrentPageToRasterInterchange: (format, draftScope) =>
      runOwned(draftScope, (runtime, owned) => runtime.exportCurrentPageToRasterInterchange(format, owned)),
    handleCopyToClipboard: (draftScope) =>
      reporting(runOwned(draftScope, (runtime, owned) => runtime.handleCopyToClipboard(owned)), "클립보드 내보내기 도구를 불러오지 못했어요."),
    handleDownloadAll: (spacing, draftScope) =>
      reporting(runOwned(draftScope, (runtime, owned) => runtime.handleDownloadAll(spacing, owned)), "일괄 내보내기 도구를 불러오지 못했어요."),
    handleCapturePagesForPreset: (scope, draftScope) =>
      runOwned(draftScope, (runtime, owned) => runtime.handleCapturePagesForPreset(scope, owned)),
    handleCapturePagesForIndices: (indices, draftScope) =>
      runOwned(draftScope, (runtime, owned) => runtime.handleCapturePagesForIndices(indices, owned)),
  };
}

/**
 * The editor owns only these intent closures. Capture, composition and encoder orchestration is
 * fetched after the artist asks to export, keeping it off Studio's initial rendering graph.
 */
export function useStudioRasterExportOrchestration(
  input: StudioRasterExportIntentInput,
): StudioRasterExportOrchestration {
  const operationInFlightRef = useRef(false);
  const viewScopeRef = useRef<StudioImageExportViewScopeTracker | null>(null);
  if (!viewScopeRef.current) viewScopeRef.current = createStudioImageExportViewScopeTracker();
  const viewScope = viewScopeRef.current;
  const orchestration = createStudioRasterExportIntentController(input, operationInFlightRef, undefined, viewScope);
  useLayoutEffect(() => { viewScope.mount(); return () => viewScope.unmount(); }, [viewScope]);
  const latestInput = useRef(input);
  useLayoutEffect(() => { latestInput.current = input; });
  useEffect(() => installStudioAiCanvasCapture(
    createStudioAiCanvasCaptureIntent(() => latestInput.current, operationInFlightRef),
  ), []);
  // AI 보조(아트 디렉터·대체 텍스트)가 "캔버스에서 가져오기"로 현재 페이지를 쓸 수 있게, 에디터가 켜져 있는 동안 같은 캡처 경로를 건넨다.
  // 매 렌더 새로 만들어지는 컨트롤러의 최신 값을 ref로 읽어, 등록은 한 번만 하고 늘 지금 페이지를 찍는다.
  const latest = useRef(orchestration);
  useEffect(() => {
    latest.current = orchestration;
  });
  useEffect(
    () => installStudioCanvasCapture(async () => (await latest.current.handleCapturePagesForPreset("current"))[0] ?? null),
    [],
  );
  return orchestration;
}
