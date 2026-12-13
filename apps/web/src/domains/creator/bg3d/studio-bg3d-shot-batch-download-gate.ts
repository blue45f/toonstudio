import { assertStudioBg3dShotRequestedOutput, type StudioBg3dShotRequestedOutput } from "./studio-bg3d-shot-output-contract";

export interface StudioBg3dShotBatchDownloadGateInput {
  readonly requestedOutput?: StudioBg3dShotRequestedOutput;
  readonly signal: AbortSignal;
  readonly isActive: () => boolean;
  readonly assertAccess: () => Promise<void>;
  /** 비동기 권한 검사 이후에도 다운로드 직전까지 현재 배역이 같은지 동기 확인한다. */
  readonly assertCastCurrent: () => void;
  readonly markDownloadRequested: () => Promise<void>;
  readonly download: () => void;
}

function downloadAbortError(): Error {
  return Object.assign(new Error("컷 배치 다운로드가 취소됐어요."), { name: "AbortError" });
}

function assertActive(input: StudioBg3dShotBatchDownloadGateInput): void {
  if (input.signal.aborted || !input.isActive()) throw downloadAbortError();
  input.assertCastCurrent();
}

/**
 * Keeps the final authorization decision adjacent to the synchronous browser download gesture.
 * Storage bookkeeping may await IndexedDB, so access and component liveness are checked again after it.
 */
export async function commitStudioBg3dShotBatchDownload(
  input: StudioBg3dShotBatchDownloadGateInput,
): Promise<void> {
  assertActive(input);
  if (input.requestedOutput) assertStudioBg3dShotRequestedOutput(input.requestedOutput);
  await input.assertAccess();
  assertActive(input);
  await input.markDownloadRequested();
  assertActive(input);
  await input.assertAccess();
  assertActive(input);
  input.download();
}
