import { useCallback, useEffect, useMemo, useState } from "react";

import { useSiteExperience, type SiteExperienceSettings } from "./site-experience-context";
import { EXPERIENCE_MODE_KEY, parseExperienceMode, type ExperienceMode } from "./site-experience-policy";

import { readBrowserPreference, writeBrowserPreference } from "@/shared/lib/browser-preferences";

interface StoredExperienceMode {
  readonly mode: ExperienceMode;
  /** 저장된 값이 있을 때만 true다. 없으면 기본값을 쓰는 중이다. */
  readonly chosen: boolean;
}

function readStoredMode(): StoredExperienceMode {
  const stored = readBrowserPreference(() => globalThis.localStorage, EXPERIENCE_MODE_KEY);
  return { mode: parseExperienceMode(stored), chosen: stored === "vivid" || stored === "calm" };
}

/** 배경을 만들지 않고 기존 사이트 연출 선택만 읽고 저장한다. */
export function useStoredSiteExperienceMode(): SiteExperienceSettings {
  const [stored, updateStored] = useState<StoredExperienceMode>(readStoredMode);
  const setMode = useCallback((next: ExperienceMode) => {
    updateStored({ mode: next, chosen: true });
    writeBrowserPreference(() => globalThis.localStorage, EXPERIENCE_MODE_KEY, next);
  }, []);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === EXPERIENCE_MODE_KEY || event.key === null) updateStored(readStoredMode());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  return useMemo(() => ({ mode: stored.mode, setMode, modeChosen: stored.chosen }), [stored, setMode]);
}

/** 사이트에서는 즉시 반영하고, 작업 셸에서는 다음 사이트 방문의 선택만 저장한다. */
export function useSiteExperienceMode(): SiteExperienceSettings {
  const experience = useSiteExperience();
  const stored = useStoredSiteExperienceMode();
  return experience ?? stored;
}
