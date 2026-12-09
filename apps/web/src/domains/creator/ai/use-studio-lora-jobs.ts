import { useEffect, useMemo, useSyncExternalStore } from "react";

import { loadStudioFalApiKey, type StudioLoraClientDeps } from "./studio-lora-fal";
import { createStudioLoraJobManager, isStudioLoraPollingJob } from "./studio-lora-job-manager";
import { currentStudioLoraAccountScope, subscribeStudioLoraConnection } from "./studio-lora-job-scope";
import { browserStudioLoraJobStorage, STUDIO_LORA_JOBS_CHANGED_EVENT } from "./studio-lora-job-storage";

/** 재마운트는 저장된 ID의 조회만 재개한다. 유료 제출은 start를 누를 때만 수행한다. */
export function useStudioLoraJobs(deps: StudioLoraClientDeps) {
  const scope = useSyncExternalStore(subscribeStudioLoraConnection, currentStudioLoraAccountScope, () => null);
  const manager = useMemo(() => createStudioLoraJobManager({
    scope: scope ?? "unconfigured", apiKey: loadStudioFalApiKey(), storage: browserStudioLoraJobStorage(), deps,
    isCurrent: () => Boolean(scope && currentStudioLoraAccountScope() === scope),
  }), [scope, deps]);
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot);
  useEffect(() => {
    manager.activate();
    const reload = () => manager.reload();
    window.addEventListener("storage", reload);
    window.addEventListener(STUDIO_LORA_JOBS_CHANGED_EVENT, reload);
    const poll = () => {
      if (!scope || document.hidden) return;
      for (const job of manager.getSnapshot().jobs) if (isStudioLoraPollingJob(job)) void manager.refresh(job.id);
    };
    poll();
    const timer = setInterval(poll, 15_000);
    return () => {
      clearInterval(timer); window.removeEventListener("storage", reload);
      window.removeEventListener(STUDIO_LORA_JOBS_CHANGED_EVENT, reload); manager.dispose();
    };
  }, [manager, scope]);
  return { ...snapshot, configured: Boolean(scope), scope, manager };
}
