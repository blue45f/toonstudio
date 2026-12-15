import { Suspense, useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import {
  readStudioLiveInviteRoleQuery,
  readStudioLiveRoomQuery,
  resolveStudioLiveInstantWorkIdForTab,
  shouldPublishStudioLiveJamRoom,
  withStudioLiveJamRoom,
} from "../live/studio-live-jam-session";
import { StudioDocumentWorkspaceDock } from "../studio-shell/StudioDocumentWorkspaceDock";
import { StudioDocumentWorkspaceSwitcher } from "../studio-shell/StudioDocumentWorkspaceSwitcher";
import { StudioEpisodeStageChipSlot } from "../studio-shell/StudioEpisodeStageChipSlot";
import { StudioMarketplaceReturnNotice } from "../studio-shell/StudioMarketplaceReturnNotice";
import { ReturnContextBanner } from "../workspace/ReturnContextBanner";
import { startStudioConnectivityRuntime } from "../offline/studio-connectivity";

import {
  StudioDocumentLayoutContext,
  type StudioDocumentLayoutRuntime,
} from "./studio-document-layout-context";
import { useStudioDocumentRuntime } from "./studio-document-runtime-context";
import { useStudioLocalDraftOwner } from "./useStudioLocalDraftOwner";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import type { StudioWorkspaceRoute } from "../project/workspace-route";

const StudioShellFloatingLayoutHost = lazyRetry(
  () => import("../studio-shell/StudioShellFloatingLayoutHost").then((module) => ({
    default: module.StudioShellFloatingLayoutHost,
  })),
  "StudioShellFloatingLayoutHost",
);

interface StudioDocumentLayoutProps {
  readonly children: ReactNode;
  /** Guest-draft adoption epoch owned by `StudioRouter`; part of the boundary key above. */
  readonly draftSessionEpoch: number;
  readonly studioRoute: StudioWorkspaceRoute;
}

function currentStudioSessionStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Parent layout for one Studio document instance.
 *
 * It renders INSIDE `StudioDocumentRuntimeBoundary` on purpose. The boundary keys by
 * `studioEditorInstanceKey` (identity + auth + draft epoch) and `RouteStage` keys by the route
 * `lifecycleKey` (identity + presentation, no auth/epoch); collapsing those two layers breaks
 * guest-draft adoption. Sitting inside the boundary means this layout — and everything it owns —
 * tears down before the next identity mounts, while surviving every workspace switch within one
 * identity. Canonical document routes expose their workspace selector and contextual project tools
 * here, inside that preserved boundary, instead of redirecting through another editor URL.
 */
export function StudioDocumentLayout({
  children,
  draftSessionEpoch,
  studioRoute,
}: StudioDocumentLayoutProps) {
  const { documentKey } = useStudioDocumentRuntime();
  const [params] = useSearchParams();
  const { pathname, hash, state } = useLocation();
  const navigate = useNavigate();
  useEffect(() => startStudioConnectivityRuntime(), []);
  const liveRoomParam = readStudioLiveRoomQuery(params);
  const liveInviteRoleParam = readStudioLiveInviteRoleQuery(params);
  const workId = studioRoute.workId;
  const remixId = studioRoute.remixSourceWorkId;
  // Keep the owner room stable across this page's remounts and real reloads. A duplicated tab may
  // inherit a cloned sessionStorage receipt, so the resolver also checks the page lifecycle and
  // gives every non-reload companion a distinct id that stays locked until CRDT convergence.
  const [initialInstantWorkId] = useState(() => resolveStudioLiveInstantWorkIdForTab({
    workId,
    remixId,
    roomId: liveRoomParam,
    storage: currentStudioSessionStorage(),
  }));
  const { data: session } = useSession();
  const { instantWorkId, canPublishRoom } = useStudioLocalDraftOwner({
    initialInstantWorkId, roomId: liveRoomParam, workId, remixId,
    ownerId: session?.user?.id ?? null,
    projectId: studioRoute.projectId, documentId: studioRoute.documentId, draftId: studioRoute.draftId,
  });
  useEffect(() => {
    if (!canPublishRoom || !shouldPublishStudioLiveJamRoom({
      remixId,
      roomId: liveRoomParam,
      workId,
    })) return;
    // The published id is always the per-tab instant id, never the local draft-collaboration id.
    // That guard holds because the draft identity is `null` on the first commit (it is provisioned
    // asynchronously) and is force-cleared the moment `?room=` exists — so it can never reach the
    // one frame in which this publish runs. Keeping the draft id out of the layout is what lets the
    // room query move up here without dragging the draft-provisioning state out of StudioPage.
    navigate({ pathname, search: withStudioLiveJamRoom(params, instantWorkId).toString(), hash }, { replace: true, state });
  }, [canPublishRoom, hash, instantWorkId, liveRoomParam, navigate, params, pathname, remixId, state, workId]);

  const runtime: StudioDocumentLayoutRuntime = {
    documentKey,
    documentId: studioRoute.documentId,
    documentWorkspace: studioRoute.documentWorkspace,
    draftId: studioRoute.draftId,
    draftSessionEpoch,
    instantWorkId,
    liveInviteRoleParam,
    liveRoomParam,
    projectId: studioRoute.projectId,
    remixId,
    workId,
  };

  return (
    <StudioDocumentLayoutContext value={runtime}>
      <StudioDocumentWorkspaceSwitcher />
      <StudioEpisodeStageChipSlot />
      <StudioDocumentWorkspaceDock />
      <StudioMarketplaceReturnNotice />
      <ReturnContextBanner />
      {children}
      <Suspense fallback={null}>
        <StudioShellFloatingLayoutHost />
      </Suspense>
    </StudioDocumentLayoutContext>
  );
}
