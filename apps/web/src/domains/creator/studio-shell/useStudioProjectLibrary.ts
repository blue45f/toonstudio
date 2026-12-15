import { useCallback, useEffect, useMemo, useState } from "react";

import { useT } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";

import {
  STUDIO_PROJECT_LIBRARY_STORAGE_KEY,
  STUDIO_PROJECT_LIBRARY_UPDATED_EVENT,
  activateStudioProject,
  archiveStudioProject,
  duplicateStudioProject,
  markStudioProjectOpened,
  permanentlyDeleteStudioProject,
  readStudioProjectLibrary,
  renameStudioProject,
  restoreStudioProject,
  trashStudioProject,
  type StudioProjectLibraryEntry,
  type StudioProjectLibraryState,
  type StudioProjectStatus,
} from "../project/project-library-store";


const STORAGE_ERROR = "이 기기에서 프로젝트 목록을 저장하지 못했어요. 브라우저 저장 공간과 개인정보 보호 설정을 확인해 주세요.";

type LibrarySnapshot =
  | { readonly kind: "ready"; readonly state: StudioProjectLibraryState }
  | { readonly kind: "unavailable" }
  | { readonly kind: "failed" };

/** 로컬 우선 목록은 서버 응답을 기다리지 않고 첫 렌더에서 바로 읽는다. */
function readLibrarySnapshot(): LibrarySnapshot {
  if (typeof window === "undefined") return { kind: "unavailable" };
  try {
    return { kind: "ready", state: readStudioProjectLibrary(window.localStorage) };
  } catch {
    return { kind: "failed" };
  }
}

export interface StudioProjectLibraryController {
  readonly state: StudioProjectLibraryState | null;
  readonly error: string | null;
  readonly projects: readonly StudioProjectLibraryEntry[];
  readonly reload: () => void;
  readonly rename: (projectId: string, title: string) => StudioProjectLibraryEntry | null;
  readonly duplicate: (projectId: string) => StudioProjectLibraryEntry | null;
  readonly archive: (projectId: string) => StudioProjectLibraryEntry | null;
  readonly activate: (projectId: string) => StudioProjectLibraryEntry | null;
  readonly trash: (projectId: string) => StudioProjectLibraryEntry | null;
  readonly restore: (projectId: string) => StudioProjectLibraryEntry | null;
  readonly removePermanently: (projectId: string) => boolean;
  readonly touch: (projectId: string, documentId?: string | null) => StudioProjectLibraryEntry | null;
}


export function useStudioProjectLibrary(
  _locale: string,
  status?: StudioProjectStatus,
): StudioProjectLibraryController {
  const t = useT();
  const userId = useApp((state) => state.userId);

  // 로그인한 사용자는 라이브러리를 계정과 동기화한다 (이어가기 계정 연속성).
  // 동기화가 쓴 상태는 UPDATED 이벤트로 들어와 아래 리스너가 다시 읽는다.
  // 게스트는 동기화를 걸지 않는다 — 기기 로컬이 정본인 채로 남는다.
  useEffect(() => {
    if (!userId) return;
    void import("../project/project-library-sync").then(({ startStudioProjectLibrarySync }) => {
      startStudioProjectLibrarySync(userId);
    });
  }, [userId]);
  const [initialSnapshot] = useState(readLibrarySnapshot);
  const [state, setState] = useState<StudioProjectLibraryState | null>(
    initialSnapshot.kind === "ready" ? initialSnapshot.state : null,
  );
  const [error, setError] = useState<string | null>(
    initialSnapshot.kind === "failed" ? t(STORAGE_ERROR) : null,
  );

  const reload = useCallback(() => {
    const snapshot = readLibrarySnapshot();
    if (snapshot.kind === "unavailable") return;
    if (snapshot.kind === "failed") {
      setError(t(STORAGE_ERROR));
      return;
    }
    setState(snapshot.state);
    setError(null);
  }, [t]);

  useEffect(() => {
    reload();
    if (typeof window === "undefined") return undefined;
    // Events only invalidate the view; persisted canonical state is authoritative.
    const handleProjectUpdate = () => reload();
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== STUDIO_PROJECT_LIBRARY_STORAGE_KEY) return;
      try {
        if (event.storageArea === window.localStorage) reload();
      } catch {
        // Access can be revoked while a tab is open. Let reload expose recovery.
        reload();
      }
    };
    const handleVisible = () => { if (document.visibilityState === "visible") reload(); };
    window.addEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, handleProjectUpdate);
    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", reload);
    window.addEventListener("pageshow", reload);
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      window.removeEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, handleProjectUpdate);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", reload);
      window.removeEventListener("pageshow", reload);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [reload]);

  const run = useCallback(<T,>(operation: () => T): T | null => {
    if (typeof window === "undefined") return null;
    try {
      const value = operation();
      setError(null);
      return value;
    } catch {
      setError(t(STORAGE_ERROR));
      return null;
    }
  }, [t]);

  const rename = useCallback((projectId: string, title: string) => run(() => (
    renameStudioProject(window.localStorage, projectId, title, { target: window })
  )), [run]);
  const duplicate = useCallback((projectId: string) => run(() => (
    duplicateStudioProject(window.localStorage, projectId, { target: window })
  )), [run]);
  const archive = useCallback((projectId: string) => run(() => (
    archiveStudioProject(window.localStorage, projectId, { target: window })
  )), [run]);
  const activate = useCallback((projectId: string) => run(() => (
    activateStudioProject(window.localStorage, projectId, { target: window })
  )), [run]);
  const trash = useCallback((projectId: string) => run(() => (
    trashStudioProject(window.localStorage, projectId, { target: window })
  )), [run]);
  const restore = useCallback((projectId: string) => run(() => (
    restoreStudioProject(window.localStorage, projectId, { target: window })
  )), [run]);
  const removePermanently = useCallback((projectId: string) => run(() => {
    permanentlyDeleteStudioProject(window.localStorage, projectId, { target: window });
    // 영구 삭제는 동기화에도 전파돼야 한다 — 삭제 명단에 올려 두면 다음 동기화가 서버에 알린다.
    void import("../project/project-library-sync")
      .then(({ recordPendingDeletedId }) => recordPendingDeletedId(window.localStorage, projectId))
      .catch(() => undefined);
    // 작품을 지우면 로컬 저장 썸네일 바이트도 함께 정리한다(실패해도 삭제는 완료로 본다).
    void import("../project/project-thumbnail")
      .then(({ deleteStudioProjectThumbnail }) => deleteStudioProjectThumbnail(projectId))
      .catch(() => undefined);
    return true;
  }) ?? false, [run]);
  const touch = useCallback((projectId: string, documentId: string | null = null) => run(() => (
    markStudioProjectOpened(window.localStorage, projectId, documentId, { target: window })
  )), [run]);

  const projects = useMemo(() => {
    const values = state?.projects ?? [];
    return status ? values.filter((project) => project.status === status) : values;
  }, [state, status]);

  return Object.freeze({
    state,
    error,
    projects,
    reload,
    rename,
    duplicate,
    archive,
    activate,
    trash,
    restore,
    removePermanently,
    touch,
  });
}
