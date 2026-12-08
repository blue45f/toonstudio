import { STUDIO_LIVE_UNSUPPORTED_JAM_MESSAGE } from "./studio-live-admission-support";
import { isStudioLiveJamWorkId } from "./studio-live-jam-session";
import { isStudioLocalLiveTransportSupported } from "./studio-live-local-transport-support";

export function shouldFallbackLiveJamToLocal(
  message: string | null | undefined,
  workId: string | null | undefined,
): boolean {
  return message === STUDIO_LIVE_UNSUPPORTED_JAM_MESSAGE
    && Boolean(workId)
    && isStudioLiveJamWorkId(workId as string)
    && isStudioLocalLiveTransportSupported();
}

export function resetStudioLiveRoomState(actions: {
  readonly stopVisibilityListener: () => void;
  readonly stopRoomSubscription: () => void;
  readonly closeRoom: () => void;
  readonly clearExposedRoom: () => void;
  readonly clearCrdt: () => void;
  readonly setRoom: (value: null) => void;
  readonly setPeers: (value: never[]) => void;
  readonly setLocks: (value: never[]) => void;
  readonly setChatMessages: (value: never[]) => void;
}): void {
  actions.stopVisibilityListener();
  actions.stopRoomSubscription();
  actions.closeRoom();
  actions.clearExposedRoom();
  actions.clearCrdt();
  actions.setRoom(null);
  actions.setPeers([]);
  actions.setLocks([]);
  actions.setChatMessages([]);
}
