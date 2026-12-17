import { Suspense, useEffect } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import { studioLivePresenceAlwaysVisible } from "../studio-commercial-residuals";

import { useStudioLiveCollaboration } from "./studio-live-collaboration-context";
import { setStudioLiveCursorFocus } from "./studio-live-viewport-preferences";

import type { StudioLiveCollaborationQuickControlsProps } from "./StudioLiveCollaborationQuickControls";

const StudioLiveCollaborationQuickControls = lazyRetry(
  () =>
    import("./StudioLiveCollaborationQuickControls").then((module) => ({
      default: module.StudioLiveCollaborationQuickControls,
    })),
  "StudioLiveCollaborationQuickControls",
);

/**
 * 동료가 들어온 실시간 협업에서만 빠른 협업 조작 청크를 받는다. 본문도 그 밖에서는 아무것도 그리지 않는다.
 * 따라가는 동료와 커서 집중을 맞추는 동기화는 청크와 상관없이 지금처럼 마운트·변경마다 돈다.
 */
export function StudioLiveCollaborationQuickControlsGate(props: StudioLiveCollaborationQuickControlsProps) {
  const live = useStudioLiveCollaboration();
  const { followingSessionId } = props;

  useEffect(() => {
    setStudioLiveCursorFocus(followingSessionId);
  }, [followingSessionId]);

  if (!studioLivePresenceAlwaysVisible(live.availability, live.peers.length)) return null;

  return (
    <Suspense fallback={null}>
      <StudioLiveCollaborationQuickControls {...props} />
    </Suspense>
  );
}
