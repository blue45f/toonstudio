import { useEffect, useLayoutEffect, useRef } from "react";

import { raceWithCallerSignal } from "@/shared/lib/race-with-caller-signal";

import { installStudioAiCanvasCapture, type StudioAiCanvasCaptureProvider } from "./ai/assist/assist-canvas-ai-capture";

import { createStudioImageExportViewScopeTracker, type StudioImageExportViewScope, type StudioImageExportViewScopeTracker } from "./export/studio-image-export-view-scope";

import { installStudioCanvasCapture } from "./ai/assist/assist-canvas-capture-registry";
import {
  shouldDrawWatermark,
  watermarkPlacement,
  type WatermarkSettings,
} from "./studio-watermark";

import type {
  StudioRasterExportOrchestration,
  StudioRasterExportOrchestrationInput,
} from "./render/studio-raster-export-orchestration-runtime";

type StudioRasterExportIntentInput = Omit<
  StudioRasterExportOrchestrationInput,
  "drawWatermarkOnCanvas" | "imageExportViewScope"
>;

type StudioRasterExportRuntimeModule = Pick<
  typeof import("./studio-page-orchestration-runtime"),
  "createStudioRasterExportOrchestration"
>;

export interface StudioRasterExportIntentLock {
  current: boolean;
}

function loadStudioPageOrchestrationRuntime(): Promise<StudioRasterExportRuntimeModule> {
  return import("./studio-page-orchestration-runtime");
}

function drawStudioWatermarkOnCanvas(
  canvas: HTMLCanvasElement,
  settings: WatermarkSettings,
): void {
  if (!shouldDrawWatermark(settings)) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const placement = watermarkPlacement(canvas.width, canvas.height, settings);
  const text = settings.text.trim();
  context.save();
  context.globalAlpha = Math.min(1, Math.max(0, settings.opacity));
  context.font = `700 ${placement.fontPx}px "Pretendard", system-ui, sans-serif`;
  context.textAlign = placement.textAlign;
  context.textBaseline = placement.textBaseline;
  context.lineJoin = "round";
  context.lineWidth = Math.max(1.5, placement.fontPx * 0.09);
  context.strokeStyle = "rgba(0,0,0,0.72)";
  context.strokeText(text, placement.x, placement.y);
  context.fillStyle = "#ffffff";
  context.fillText(text, placement.x, placement.y);
  context.restore();
}

/** 내보내기와 AI 입력 준비는 같은 캡처 소유권을 공유한다. */
const STUDIO_RASTER_EXPORT_BUSY = "다른 내보내기 작업이 끝난 뒤 다시 시도해 주세요.";

export async function runStudioRasterExportExclusive<Result>(
  lock: StudioRasterExportIntentLock,
  operation: (ownsOperation: () => boolean) => Promise<Result>,
): Promise<Result> {
  if (lock.current) throw new Error(STUDIO_RASTER_EXPORT_BUSY);
  lock.current = true;
  let active = true;
  try { return await operation(() => active); } finally { active = false; lock.current = false; }
}

export function createStudioAiCanvasCaptureIntent(
  getInput: () => import("./render/studio-ai-input-capture").StudioAiInputCaptureHost,
  lock: StudioRasterExportIntentLock,
  loadCapture: () => Promise<Pick<typeof import("./render/studio-ai-input-capture"), "captureStudioAiInput">> =
    () => import("./render/studio-ai-input-capture"),
): StudioAiCanvasCaptureProvider {
  let active: { signal: AbortSignal; finished: Promise<unknown> } | null = null;
  return async (request) => {
    // 이전 캡처가 정리를 마칠 때까지 잠금을 보존하고 새 요청의 대기만 취소한다.
    while (active?.signal.aborted && !request.signal.aborted) {
      await raceWithCallerSignal(active.finished, request.signal);
    }
    if (request.signal.aborted) throw new DOMException("Capture cancelled", "AbortError");
    if (active) throw new Error(STUDIO_RASTER_EXPORT_BUSY);
    const operation = runStudioRasterExportExclusive(lock, async () => {
      const input = getInput();
      const current = () => getInput().activePage === input.activePage
        && getInput().currentPageId === input.currentPageId && !getInput().masterEditMode;
      const runtime = await loadCapture();
      return runtime.captureStudioAiInput(input, request, current);
    });
    const owner = { signal: request.signal, finished: operation.then(() => undefined, () => undefined) };
    active = owner;
    try {
      return await operation;
    } finally {
      if (active === owner) active = null;
    }
  };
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
  const runExclusive = async <Result>(
    operation: (ownsOperation: () => boolean) => Promise<Result>,
  ): Promise<Result> => {
    return runStudioRasterExportExclusive(operationInFlightRef, operation);
  };

  return {
    exportCurrentPageImageAssets: (options) =>
      runExclusive(async (ownsOperation) => {
        const scope = viewScopeTracker.capture(ownsOperation);
        scope.assertCurrent();
        return (await load(scope)).exportCurrentPageImageAssets(options);
      }),
    handleExportPresetSlices: (indices, options) =>
      runExclusive(async () => (await load()).handleExportPresetSlices(indices, options)),
    handleDownload: async () => {
      try {
        await runExclusive(async () => (await load()).handleDownload());
      } catch (error) {
        input.setError(
          error instanceof Error ? error.message : "이미지 내보내기 도구를 불러오지 못했어요.",
        );
      }
    },
    exportCurrentPageToRasterInterchange: (format) =>
      runExclusive(async () =>
        (await load()).exportCurrentPageToRasterInterchange(format)
      ),
    handleCopyToClipboard: async () => {
      try {
        await runExclusive(async () => (await load()).handleCopyToClipboard());
      } catch (error) {
        input.setError(
          error instanceof Error ? error.message : "클립보드 내보내기 도구를 불러오지 못했어요.",
        );
      }
    },
    handleDownloadAll: async (spacing) => {
      try {
        await runExclusive(async () => (await load()).handleDownloadAll(spacing));
      } catch (error) {
        input.setError(
          error instanceof Error ? error.message : "일괄 내보내기 도구를 불러오지 못했어요.",
        );
      }
    },
    handleCapturePagesForPreset: (scope) =>
      runExclusive(async () =>
        (await load()).handleCapturePagesForPreset(scope)
      ),
    handleCapturePagesForIndices: (indices) =>
      runExclusive(async () =>
        (await load()).handleCapturePagesForIndices(indices)
      ),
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
