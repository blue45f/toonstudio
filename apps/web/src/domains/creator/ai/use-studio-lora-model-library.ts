import { useMemo, useSyncExternalStore } from "react";
import { currentStudioLoraAccountScope, subscribeStudioLoraConnection } from "./studio-lora-job-scope";
import { browserStudioLoraJobStorage, loadStudioLoraJobs, STUDIO_LORA_JOBS_CHANGED_EVENT, studioLoraJobsStorageKey } from "./studio-lora-job-storage";
import type { StudioLoraTrainingJob } from "./studio-lora-training";

function subscribe(listener: () => void): () => void {
  const unsubscribe = subscribeStudioLoraConnection(listener);
  window.addEventListener(STUDIO_LORA_JOBS_CHANGED_EVENT, listener);
  return () => { unsubscribe(); window.removeEventListener(STUDIO_LORA_JOBS_CHANGED_EVENT, listener); };
}
function snapshot(): string {
  const scope = currentStudioLoraAccountScope();
  if (!scope) return "";
  try { return `${scope}\n${browserStudioLoraJobStorage()?.getItem(studioLoraJobsStorageKey(scope)) ?? "[]"}`; }
  catch { return `${scope}\nunavailable`; }
}

/** 다른 제작 패널에서는 조회·제출 없이 검증된 현재 계정의 모델 원장 변경만 구독한다. */
export function useStudioLoraModelLibrary(): readonly StudioLoraTrainingJob[] {
  const value = useSyncExternalStore(subscribe, snapshot, () => "");
  return useMemo(() => value ? loadStudioLoraJobs(browserStudioLoraJobStorage()) : [], [value]);
}
