import { useEffect, useState } from "react";
import {
  ensureStudioProjectPlanning, readStudioProjectPlanning, studioPlanningStorageKey,
  STUDIO_PLANNING_UPDATED_EVENT, type StudioProjectPlanningState,
} from "./studio-planning-store";

function loadPlanning(projectId: string, create: boolean) {
  if (typeof window === "undefined") return null;
  try {
    return create ? ensureStudioProjectPlanning(window.localStorage, projectId)
      : readStudioProjectPlanning(window.localStorage, projectId);
  } catch {
    return null;
  }
}

/** 열려 있는 편집기는 보존하고, 저장 직전의 원본 비교는 각 편집 동작에서 다시 한다. */
export function useProjectPlanning(projectId: string) {
  const [planning, setPlanning] = useState<StudioProjectPlanningState | null>(() => loadPlanning(projectId, true));
  useEffect(() => {
    setPlanning(loadPlanning(projectId, true));
    if (!projectId.trim()) return;
    const reload = () => {
      const next = loadPlanning(projectId, false);
      if (next) setPlanning(next);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === studioPlanningStorageKey(projectId) && event.storageArea === window.localStorage) reload();
    };
    window.addEventListener(STUDIO_PLANNING_UPDATED_EVENT, reload);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(STUDIO_PLANNING_UPDATED_EVENT, reload);
      window.removeEventListener("storage", onStorage);
    };
  }, [projectId]);
  return [planning?.projectId === projectId ? planning : null, setPlanning] as const;
}
