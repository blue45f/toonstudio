import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  StudioDraftSaveCenter as StudioDraftSaveCenterImpl,
  type StudioDraftSaveCenterProps,
} from "./StudioDraftSaveCenterImpl";
import { StudioDraftOperationSyncAssistant } from "./StudioDraftOperationSyncAssistant";
import { StudioEnduranceGuardChip } from "./session-endurance";
import { resolveStudioDraftServerRevision } from "./studio-draft-save-center-model";
import {
  clearStudioDraftSaveOutbox,
  consumeRecentlyClearedStudioDraftSaveOutbox,
  readStudioDraftSaveOutbox,
  subscribeStudioDraftSaveOutbox,
  writeStudioDraftSaveOutbox,
  type StudioDraftSaveOutboxStorage,
} from "./studio-draft-save-outbox";

import { studioSaveAcknowledgementVersion, studioSaveIntentScopeKey } from "./studio-durable-save-intent";

export type { StudioDraftSaveCenterProps } from "./StudioDraftSaveCenterImpl";

function outboxStorage(): StudioDraftSaveOutboxStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function resolveOutboxWorkId(props: StudioDraftSaveCenterProps): string | null {
  if (props.saveIntentScope) return studioSaveIntentScopeKey(props.saveIntentScope);
  for (const value of [props.workId, props.loadedWork?.id, props.sharedDocument?.workId]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function resolveServerWorkId(props: StudioDraftSaveCenterProps): string | null {
  for (const value of [props.workId, props.loadedWork?.id, props.sharedDocument?.workId]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function safeCount(value: number | undefined): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/**
 * Reliability adapter around the existing save-center UI.
 *
 * The implementation remains the sole UX/state machine. This adapter only:
 * - keeps a just-cleared offline receipt until the real save Promise succeeds,
 * - coalesces repeated save requests while one is in flight,
 * - holds automatic replay behind the existing sync barrier while a queued receipt
 *   is waiting for the current server revision query to finish, and
 * - surfaces the existing CRDT outbox as an attention-only local/server sync assistant.
 */
export function StudioDraftSaveCenter(props: StudioDraftSaveCenterProps) {
  const { onSaveDraft: saveDraft } = props;
  const workId = resolveOutboxWorkId(props);
  const [hasQueuedReceipt, setHasQueuedReceipt] = useState(() => workId !== null
    && readStudioDraftSaveOutbox({ storage: outboxStorage(), workId }) !== null);
  const saveInFlightRef = useRef<Promise<unknown> | null>(null);

  useEffect(() => {
    if (workId === null) {
      setHasQueuedReceipt(false);
      return;
    }
    setHasQueuedReceipt(readStudioDraftSaveOutbox({
      storage: outboxStorage(),
      workId,
    }) !== null);
    return subscribeStudioDraftSaveOutbox(({ workId: changedWorkId, entry }) => {
      if (changedWorkId === workId) setHasQueuedReceipt(entry !== null);
    });
  }, [workId]);

  useEffect(() => {
    if (typeof window === "undefined" || workId === null) return;
    const onOnline = () => {
      setHasQueuedReceipt(readStudioDraftSaveOutbox({
        storage: outboxStorage(),
        workId,
      }) !== null);
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [workId]);

  const onSaveDraft = useCallback((): Promise<unknown> => {
    if (saveInFlightRef.current !== null) return saveInFlightRef.current;

    const retainedReceipt = workId === null
      ? null
      : consumeRecentlyClearedStudioDraftSaveOutbox(workId);
    if (retainedReceipt !== null) {
      writeStudioDraftSaveOutbox({
        storage: outboxStorage(),
        entry: retainedReceipt,
      });
    }

    const acknowledgementBefore = props.saveIntentScope ? studioSaveAcknowledgementVersion(props.saveIntentScope) : null;
    const save = Promise.resolve()
      .then(() => saveDraft())
      .then((result) => {
        if (props.saveIntentScope && studioSaveAcknowledgementVersion(props.saveIntentScope) === acknowledgementBefore) {
          throw new Error("서버 저장이 끝났는지 확인하지 못해 대기 기록을 남겨 뒀어요. 작품 정보와 연결, 권한을 확인해 주세요.");
        }
        if (retainedReceipt !== null && workId !== null) {
          clearStudioDraftSaveOutbox({ storage: outboxStorage(), workId });
        }
        return result;
      })
      .catch((cause: unknown) => {
        if (retainedReceipt !== null) {
          writeStudioDraftSaveOutbox({
            storage: outboxStorage(),
            entry: retainedReceipt,
          });
        }
        throw cause;
      })
      .finally(() => {
        if (saveInFlightRef.current === save) saveInFlightRef.current = null;
      });
    saveInFlightRef.current = save;
    return save;
  }, [props.saveIntentScope, saveDraft, workId]);

  const effectiveCollaborationSyncPending = useMemo(() => (
    props.collaborationOperationSyncPending === true
    || (
      hasQueuedReceipt
      && (props.serverRevisionLoading === true || Boolean(props.serverRevisionError))
    )
  ), [
    hasQueuedReceipt,
    props.collaborationOperationSyncPending,
    props.serverRevisionError,
    props.serverRevisionLoading,
  ]);
  const serverRevision = resolveStudioDraftServerRevision([
    props.serverCurrentRevision,
    props.sharedDocument?.revision,
    props.loadedWork?.revision,
    ...(props.serverRevisions ?? []).map((entry) => entry.revision),
  ]);

  return (
    <>
      <StudioDraftSaveCenterImpl
        {...props}
        collaborationOperationSyncPending={effectiveCollaborationSyncPending}
        onSaveDraft={onSaveDraft}
      />
      <StudioDraftOperationSyncAssistant
        serverRevision={serverRevision}
        hasServerDocument={resolveServerWorkId(props) !== null}
        localCheckpointCount={safeCount(props.localCheckpointCount)}
        localRole={props.autosaveDocumentLeadership?.role ?? null}
        collaborationSyncPending={effectiveCollaborationSyncPending}
        hydrated={props.workHydrated ?? true}
        hydrationFailed={props.workHydrationFailed ?? false}
        saving={props.saving}
        mobileImmersive={props.mobileImmersive}
        canvasOnlyMode={props.canvasOnlyMode}
        onOpenVersions={props.onOpenVersions}
        onExportBackup={props.onExportBackup}
      />
      <StudioEnduranceGuardChip
        mobileImmersive={props.mobileImmersive}
        canvasOnlyMode={props.canvasOnlyMode}
      />
    </>
  );
}
