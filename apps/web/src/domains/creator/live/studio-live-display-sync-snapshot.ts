/** 화면 동기화 상태 둘이 같은지 견준다. */

import type { StudioLiveSyncSnapshot } from "./studio-live-sync-safety";

export function studioLiveDisplaySyncSnapshotsEqual(
  left: StudioLiveSyncSnapshot | undefined,
  right: StudioLiveSyncSnapshot | undefined
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.phase === right.phase
    && left.pendingCount === right.pendingCount
    && left.persistenceDurability === right.persistenceDurability
    && left.transportReady === right.transportReady
    && left.operationSyncReady === right.operationSyncReady
    && left.lastAckAt === right.lastAckAt
    && left.lastAckServerSequence === right.lastAckServerSequence
    && left.editsDurablyProtected === right.editsDurablyProtected
    && left.message === right.message
    && left.mode === right.mode
  );
}
