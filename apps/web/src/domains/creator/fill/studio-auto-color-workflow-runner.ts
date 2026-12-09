import type { StudioAutoColorHintPlan, StudioAutoColorHintRequest } from "../studio-auto-color-hints";

/** 사용자 실행 시에만 기존 worker를 읽고 동일 취소 신호를 전달한다. */
export async function runStudioAutoColorWorkflowWorker(
  request: StudioAutoColorHintRequest,
  signal?: AbortSignal,
): Promise<StudioAutoColorHintPlan> {
  const { runStudioAutoColorHintsWorker } = await import("../studio-auto-color-hints-worker-client");
  return runStudioAutoColorHintsWorker(request, { signal });
}
