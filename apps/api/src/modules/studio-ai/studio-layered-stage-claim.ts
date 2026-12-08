import type { LayeredStageJob, LayeredStageJobRepository } from "./studio-layered-stage-job.repository";

const RENEW_INTERVAL_MS = 30_000;

/** 느린 DB/이미지 호출 중 실행권만 갱신한다. 원장 payload는 checkpoint만 쓴다. */
export function maintainLayeredStageClaim(
  jobs: LayeredStageJobRepository,
  job: Pick<LayeredStageJob, "id" | "userId">,
  token: string,
  clientSignal?: AbortSignal,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | undefined;
  let stopped = false;
  let failed = false;
  let failure: unknown;

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const cancel = () => { clearTimer(); controller.abort(); };
  const schedule = () => {
    if (stopped || controller.signal.aborted) return;
    timer = setTimeout(() => {
      timer = undefined;
      // 이전 갱신이 끝난 뒤에만 다음 타이머를 만든다. 겹친 UPDATE를 만들지 않는다.
      inFlight = Promise.resolve().then(() => jobs.renew(job, token)).catch((error: unknown) => {
        failed = true;
        failure = error;
        cancel();
      }).finally(() => {
        inFlight = undefined;
        schedule();
      });
    }, RENEW_INTERVAL_MS);
    timer.unref?.();
  };
  if (clientSignal?.aborted) cancel();
  else {
    clientSignal?.addEventListener("abort", cancel, { once: true });
    schedule();
  }

  return {
    signal: controller.signal,
    assertActive: () => { if (failed) throw failure; },
    // release보다 먼저 await한다. 진행 중 갱신이 release 뒤 실행권을 되살릴 수 없다.
    stop: async () => {
      stopped = true;
      clearTimer();
      clientSignal?.removeEventListener("abort", cancel);
      await inFlight;
    },
  };
}
