import { useMemo, useSyncExternalStore, type MouseEvent } from "react";
import type { StudioProjectLibraryEntry } from "../project/project-library-reader";
import { createWorkspaceResumeStore } from "./studio-workspace-resume-store";

export function useStudioWorkspaceResume(project: StudioProjectLibraryEntry | null, locale: "ko" | "en") {
  const store = useMemo(() => createWorkspaceResumeStore({
    project, locale,
    readStorage: () => window.localStorage,
    host: typeof window === "undefined" ? undefined : window,
  }), [project, locale]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const verify = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented) return;
    const latest = store.refresh();
    if (!latest.target || latest.target.href !== event.currentTarget.getAttribute("href")) event.preventDefault();
  };
  return { ...snapshot, refresh: store.refresh, verify };
}
