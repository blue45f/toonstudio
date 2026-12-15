import { useEffect, useLayoutEffect, useRef } from "react";

import {
  refreshStudioUpdateSafety,
  registerStudioUpdateSafetySource,
  type StudioUpdateSafetySourceSnapshot,
} from "../studio-update-safety";

type StudioEditorUpdateSafetyState = Readonly<{
  saveInProgress: () => boolean;
  hasUnsavedWork: () => boolean;
  collaborationSyncPending: boolean;
  externalWorkspaceSyncPending: boolean;
}>;

function resolveStudioEditorUpdateSafety({
  saveInProgress,
  hasUnsavedWork,
  collaborationSyncPending,
  externalWorkspaceSyncPending,
}: StudioEditorUpdateSafetyState): StudioUpdateSafetySourceSnapshot {
  if (saveInProgress()) {
    return {
      safe: false,
      reason: "save-in-progress",
      message: "원고 저장이 끝났다는 확인을 기다리고 있어요. 저장이 끝난 뒤 업데이트해 주세요.",
    };
  }
  if (hasUnsavedWork()) {
    return {
      safe: false,
      reason: "unsaved-work",
      message: "마지막 편집이나 획이 아직 이 기기에 안전하게 저장되지 않았어요.",
    };
  }
  if (collaborationSyncPending || externalWorkspaceSyncPending) {
    return {
      safe: false,
      reason: "sync-pending",
      pendingCount: collaborationSyncPending ? 1 : 0,
      message: collaborationSyncPending
        ? "공동 편집 변경을 아직 서버가 확인하지 않았어요. 동기화가 끝난 뒤 업데이트해 주세요."
        : "다른 창에서 바꾼 작업공간을 확인하고 있어요. 반영할지 유지할지 정한 뒤 업데이트해 주세요.",
    };
  }
  return { safe: true };
}

export function useStudioEditorUpdateSafety(
  sourceId: string,
  saveInProgress: () => boolean,
  hasUnsavedWork: () => boolean,
  collaborationSyncPending: boolean,
  externalWorkspaceSyncPending: boolean,
): void {
  const stateRef = useRef<StudioEditorUpdateSafetyState>({
    saveInProgress,
    hasUnsavedWork,
    collaborationSyncPending,
    externalWorkspaceSyncPending,
  });
  stateRef.current = {
    saveInProgress,
    hasUnsavedWork,
    collaborationSyncPending,
    externalWorkspaceSyncPending,
  };

  useLayoutEffect(
    () => registerStudioUpdateSafetySource(
      sourceId,
      () => resolveStudioEditorUpdateSafety(stateRef.current),
    ),
    [sourceId],
  );
  useEffect(() => {
    refreshStudioUpdateSafety();
  });
}
