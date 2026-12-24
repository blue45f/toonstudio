/** 내보내기와 AI 입력 준비가 캔버스를 한 번에 하나씩 쓰게 하는 잠금. */
import { raceWithCallerSignal } from "@/shared/lib/race-with-caller-signal";

import { withStudioDraftExportScope } from "../export/studio-draft-export";

import type { StudioAiCanvasCaptureProvider } from "../ai/assist/assist-canvas-ai-capture";

export interface StudioRasterExportIntentLock {
  current: boolean;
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
  getInput: () => import("./studio-ai-input-capture").StudioAiInputCaptureHost,
  lock: StudioRasterExportIntentLock,
  loadCapture: () => Promise<Pick<typeof import("./studio-ai-input-capture"), "captureStudioAiInput">> =
    () => import("./studio-ai-input-capture"),
): StudioAiCanvasCaptureProvider {
  let active: { signal: AbortSignal; finished: Promise<unknown> } | null = null;
  return async (request) => {
    // 이전 캡처가 정리를 마칠 때까지 잠금을 보존하고 새 요청의 대기만 취소한다.
    while (active?.signal.aborted && !request.signal.aborted) {
      await raceWithCallerSignal(active.finished, request.signal);
    }
    if (request.signal.aborted) throw new DOMException("Capture cancelled", "AbortError");
    if (active) throw new Error(STUDIO_RASTER_EXPORT_BUSY);
    const operation = runStudioRasterExportExclusive(lock, async () => withStudioDraftExportScope(undefined, async (draftScope) => {
      const input = getInput();
      const current = () => getInput().activePage === input.activePage
        && getInput().currentPageId === input.currentPageId && !getInput().masterEditMode;
      const runtime = await loadCapture();
      return runtime.captureStudioAiInput({ ...input, captureReadyStageForPage: (page, onReady) =>
        input.captureReadyStageForPage(page, onReady, { draftScope }) }, request, current);
    }));
    const owner = { signal: request.signal, finished: operation.then(() => undefined, () => undefined) };
    active = owner;
    try {
      return await operation;
    } finally {
      if (active === owner) active = null;
    }
  };
}
