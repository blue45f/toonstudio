import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useCallback, useEffect, useState } from "react";

import {
  STUDIO_PROJECT_FEATURE_SUITE_UPDATED_EVENT,
  ensureStudioProjectFeatureSuite,
  readStudioProjectFeatureSuite,
  studioProjectFeatureSuiteStorageKey,
  updateStudioProjectFeatureSuite,
  type StudioProjectFeatureSuiteState,
  type StudioProjectFeatureSuiteUpdater,
} from "../project/project-feature-suite-store";
import { matchesStudioProjectStorageEvent } from "../project/project-storage-event";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("useStudioProjectFeatureSuite", ko, en);

export interface StudioProjectFeatureSuiteController {
  readonly state: StudioProjectFeatureSuiteState | null;
  readonly error: string | null;
  readonly update: (updater: StudioProjectFeatureSuiteUpdater) => StudioProjectFeatureSuiteState | null;
  readonly reload: () => void;
}

function storageError(_locale: string): string {
  return bi("이 기기에서 프로젝트 기능 변경 내용을 저장하지 못했어요. 브라우저 저장 공간과 권한을 확인해 주세요.", "Project feature changes could not be stored on this device. Check browser storage space and permissions.");
}

function eventState(value: unknown, projectId: string): StudioProjectFeatureSuiteState | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<StudioProjectFeatureSuiteState>;
  return candidate.schemaVersion === 1 && candidate.projectId === projectId
    ? candidate as StudioProjectFeatureSuiteState
    : null;
}

/** 컷 계획과 고른 템플릿을 여러 화면이 한 상태로 함께 쓴다. */
export function useStudioProjectFeatureSuite(
  projectId: string,
  locale: string,
): StudioProjectFeatureSuiteController {
  useBilingualI18nRevision();
  const [state, setState] = useState<StudioProjectFeatureSuiteState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    if (typeof window === "undefined" || !projectId.trim()) return;
    try {
      setState(ensureStudioProjectFeatureSuite(window.localStorage, projectId));
      setError(null);
    } catch {
      setError(storageError(locale));
    }
  }, [locale, projectId]);

  useEffect(() => {
    reload();
    if (typeof window === "undefined") return undefined;

    let projectStorageKey: string | null = null;
    try {
      projectStorageKey = studioProjectFeatureSuiteStorageKey(projectId);
    } catch {
      return undefined;
    }

    const handleUpdate = (event: Event) => {
      const next = eventState((event as CustomEvent<unknown>).detail, projectId);
      if (!next) return;
      setState(next);
      setError(null);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage) return;
      if (!matchesStudioProjectStorageEvent(event.key, projectStorageKey)) return;
      try {
        const next = readStudioProjectFeatureSuite(window.localStorage, projectId);
        if (!next) { setError(storageError(locale)); return; }
        setState(next);
        setError(null);
      } catch {
        setError(storageError(locale));
      }
    };

    window.addEventListener(STUDIO_PROJECT_FEATURE_SUITE_UPDATED_EVENT, handleUpdate);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(STUDIO_PROJECT_FEATURE_SUITE_UPDATED_EVENT, handleUpdate);
      window.removeEventListener("storage", handleStorage);
    };
  }, [projectId, locale, reload]);

  const update = useCallback((updater: StudioProjectFeatureSuiteUpdater) => {
    if (typeof window === "undefined" || !projectId.trim()) return null;
    try {
      if (window.localStorage.getItem(studioProjectFeatureSuiteStorageKey(projectId)) === null) {
        setError(storageError(locale));
        return null;
      }
      const next = updateStudioProjectFeatureSuite(
        window.localStorage,
        projectId,
        updater,
        window,
      );
      setState(next);
      setError(null);
      return next;
    } catch (error) {
      setError(typeof error === "object" && error !== null && "name" in error && error.name === "QuotaExceededError"
        ? bi("이 기기의 저장 공간이 부족해요. 여러 화를 추가 중이라면 목표 컷 수를 줄이거나 한 화씩 추가해 보세요.",
          "Device storage is full. For episode groups, try fewer panels or add one episode at a time.")
        : storageError(locale));
      return null;
    }
  }, [locale, projectId]);

  return Object.freeze({ state, error, update, reload });
}
