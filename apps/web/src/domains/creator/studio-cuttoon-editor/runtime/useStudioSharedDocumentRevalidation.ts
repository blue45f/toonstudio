import {
  useEffect,
  useEffectEvent,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";

import { forgetOfflineOwnerReceipt } from "../../offline/studio-offline-owner-receipt";
import { isStudioEditorAsyncScopeCurrent } from "../../workspace/editor-scope";

import type { StudioSharedDocument } from "../../workspace/shared-document-client";

export interface StudioSharedDocumentScope {
  readonly authScopeKey: string;
  readonly workId: string;
  readonly value: StudioSharedDocument;
}

interface UseStudioSharedDocumentRevalidationOptions {
  readonly currentDocumentScopeRef: RefObject<{
    readonly authScopeKey: string | null;
    readonly workId: string | null;
  }>;
  readonly documentRevalidateAbortRef: RefObject<AbortController | null>;
  readonly editorMountedRef: RefObject<boolean>;
  readonly lockMutations: () => void;
  readonly reportError: (message: string) => void;
  readonly setSharedDocumentScope: Dispatch<SetStateAction<StudioSharedDocumentScope | null>>;
  readonly sharedDocument: StudioSharedDocument | null;
  readonly studioAuthUserId: string | null;
  readonly studioTeamCanComment: boolean;
  readonly workHydrated: boolean;
  readonly workId: string | null;
}

/**
 * Revalidates collaborative access on browser focus without silently advancing the document's
 * optimistic revision. Any ambiguous response fails closed to view-only and preserves local export.
 */
export function useStudioSharedDocumentRevalidation({
  currentDocumentScopeRef,
  documentRevalidateAbortRef,
  editorMountedRef,
  lockMutations,
  reportError,
  setSharedDocumentScope,
  sharedDocument,
  studioAuthUserId,
  studioTeamCanComment,
  workHydrated,
  workId,
}: UseStudioSharedDocumentRevalidationOptions): void {
  const lockMutationsEvent = useEffectEvent(lockMutations);
  const reportErrorEvent = useEffectEvent(reportError);

  useEffect(() => {
    if (!workHydrated || !workId || !studioAuthUserId || !sharedDocument) return;
    const requestScope = { authScopeKey: studioAuthUserId, workId };
    let unmounted = false;
    let transientRetries = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const clearRetryTimer = (): void => {
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const revalidate = async (): Promise<void> => {
      documentRevalidateAbortRef.current?.abort();
      const controller = new AbortController();
      documentRevalidateAbortRef.current = controller;
      const requestIsCurrent = (): boolean =>
        isStudioEditorAsyncScopeCurrent(requestScope, {
          ...currentDocumentScopeRef.current,
          mounted: editorMountedRef.current,
          aborted: controller.signal.aborted,
        });

      try {
        const { getStudioSharedDocumentMeta } = await import("../../workspace/shared-document-client");
        if (!requestIsCurrent()) return;
        const fresh = await getStudioSharedDocumentMeta(workId, controller.signal);
        if (!requestIsCurrent()) return;
        transientRetries = 0;
        clearRetryTimer();
        if (fresh.role !== "owner") forgetOfflineOwnerReceipt(workId);
        const revisionChanged = fresh.revision !== sharedDocument.revision;
        let roleNotice: string | null = null;
        if (sharedDocument.role !== fresh.role || sharedDocument.access !== fresh.access) {
          const { describeSharedCanvasRevalidationNotice } = await import(
            "../../production-hub/production-role-transition-model"
          );
          if (!requestIsCurrent()) return;
          roleNotice = describeSharedCanvasRevalidationNotice(
            { role: sharedDocument.role, access: sharedDocument.access },
            { role: fresh.role, access: fresh.access },
            studioTeamCanComment,
          );
        }
        if (fresh.access !== "edit") lockMutationsEvent();
        setSharedDocumentScope((current) =>
          current
          && current.authScopeKey === requestScope.authScopeKey
          && current.workId === requestScope.workId
            ? {
                ...current,
                value: {
                  ...current.value,
                  role: fresh.role,
                  status: fresh.status,
                  capabilities: fresh.capabilities,
                  access: fresh.access,
                  // A remote revision must not silently become the optimistic local base. The next
                  // save keeps its conflict contract and requires an explicit reopen/merge.
                  ...(revisionChanged ? {} : { updatedAt: fresh.updatedAt }),
                },
              }
            : current,
        );
        if (roleNotice) {
          reportErrorEvent(
            fresh.access === "edit" && revisionChanged
              ? `${roleNotice} 다른 팀원이 새 revision을 저장했으니 로컬 원고를 내보낸 뒤 공동 문서를 다시 열어 병합해 주세요.`
              : roleNotice,
          );
        } else if (fresh.access === "edit" && revisionChanged) {
          reportErrorEvent(
            "다른 팀원이 새 revision을 저장했어요. 로컬 원고를 내보낸 뒤 공동 문서를 다시 열어 병합해 주세요.",
          );
        }
      } catch (error) {
        if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) return;
        if (!requestIsCurrent()) return;
        const authDenied = error instanceof Error && "status" in error && [401, 403, 404].some(status => status === error.status);
        if (authDenied) {
          forgetOfflineOwnerReceipt(workId);
        }
        lockMutationsEvent();
        setSharedDocumentScope((current) =>
          current
          && current.authScopeKey === requestScope.authScopeKey
          && current.workId === requestScope.workId
            ? {
                ...current,
                value: {
                  ...current.value,
                  capabilities: { ...current.value.capabilities, edit: false },
                  access: "view",
                },
              }
            : current,
        );
        reportErrorEvent(
          authDenied
            ? "팀 권한을 다시 확인하지 못해 안전하게 읽기 전용으로 전환했어요. 로컬 변경은 내보낸 뒤 다시 접속해 주세요."
            : "연결이 불안정해 임시로 읽기 전용으로 보호 중이에요. 연결이 돌아오면 자동으로 편집 권한을 다시 확인해요.",
        );
        if (!authDenied && !unmounted && transientRetries < 3 && retryTimer === null) {
          const delayMs = 2_500 * 2 ** transientRetries;
          transientRetries += 1;
          retryTimer = setTimeout(() => {
            retryTimer = null;
            if (!unmounted) void revalidate();
          }, delayMs);
        }
      } finally {
        if (documentRevalidateAbortRef.current === controller) {
          documentRevalidateAbortRef.current = null;
        }
      }
    };

    const onFocus = (): void => void revalidate();
    const onOnline = (): void => {
      transientRetries = 0;
      clearRetryTimer();
      void revalidate();
    };
    const onVisibilityChange = (): void => {
      if (document.visibilityState === "visible") void revalidate();
    };
    globalThis.addEventListener("focus", onFocus);
    globalThis.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      unmounted = true;
      clearRetryTimer();
      globalThis.removeEventListener("focus", onFocus);
      globalThis.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      documentRevalidateAbortRef.current?.abort();
    };
  }, [
    currentDocumentScopeRef,
    documentRevalidateAbortRef,
    editorMountedRef,
    setSharedDocumentScope,
    sharedDocument,
    studioAuthUserId,
    studioTeamCanComment,
    workHydrated,
    workId,
  ]);
}
