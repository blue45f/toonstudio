import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";

import { readOfflineOwnerReceipt } from "../../offline/studio-offline-owner-receipt";

import {
  isStudioJoinedLiveJamRoom,
  resolveStudioLiveSessionWorkId,
  shouldExpectStudioSharedDocument,
  shouldRequireStudioLiveServer,
  type StudioLiveInviteRole,
} from "../../live/studio-live-jam-session";
import { isStudioSourceHydrationPending } from "../../workspace/editor-scope";
import { StudioWorkAssetHydrator } from "../../project/work-asset-hydrator";
import {
  resolveStudioWorkAssetHydrationScope,
  type StudioWorkAssetSceneReference,
} from "../../project/work-asset-render-projection";
import { projectStudioCollaborationAccessPolicy } from "./studio-collaboration-access-policy";

import type { StudioCrdtDocument } from "../../live/studio-crdt-document";
import type { StudioCrdtSceneGraphRuntime } from "../../live/StudioLiveCollaborationProvider";
import type { StudioDraftCollaborationReadiness } from "../../workspace/draft-collaboration";
import type { StudioSharedDocument } from "../../workspace/shared-document-client";

interface UseStudioCollaborationAccessRuntimeOptions {
  readonly draftCollaboration: StudioDraftCollaborationReadiness | null;
  readonly instantWorkId: string;
  /** Downgrade role from an invite link (`?role=`); applied only to link joiners, never to ACL. */
  readonly liveInviteRole: StudioLiveInviteRole | null;
  readonly liveRoomQueryParam: string | null;
  readonly remixId: string | null;
  readonly sessionDisplayName: string | null;
  readonly setStudioWorkAssetLimitExceeded: Dispatch<SetStateAction<boolean>>;
  readonly setStudioWorkAssetReferences: Dispatch<SetStateAction<StudioWorkAssetSceneReference[]>>;
  readonly studioAuthUserId: string | null;
  readonly studioCrdtDocument: StudioCrdtDocument | null;
  readonly studioCrdtDocumentRef: RefObject<StudioCrdtDocument | null>;
  readonly studioCrdtReconciledDocument: StudioCrdtDocument | null;
  readonly studioCrdtSceneRuntimeRef: RefObject<StudioCrdtSceneGraphRuntime | null>;
  readonly studioWorkAssetHydrator: StudioWorkAssetHydrator;
  readonly workId: string | null;
}

/**
 * Projects server access, hydration, CRDT readiness, and live-session policy into one lock model.
 * Rendering and mutation execution consume this projection instead of re-deriving access rules.
 */
export function useStudioCollaborationAccessRuntime({
  draftCollaboration,
  instantWorkId,
  liveInviteRole,
  liveRoomQueryParam,
  remixId,
  sessionDisplayName,
  setStudioWorkAssetLimitExceeded,
  setStudioWorkAssetReferences,
  studioAuthUserId,
  studioCrdtDocument,
  studioCrdtDocumentRef,
  studioCrdtReconciledDocument,
  studioCrdtSceneRuntimeRef,
  studioWorkAssetHydrator,
  workId,
}: UseStudioCollaborationAccessRuntimeOptions) {
  const workAuthScopeKey = workId ? studioAuthUserId : null;
  const expectsSharedDocument = shouldExpectStudioSharedDocument({
    workAuthScopeKey,
    workId,
    remixId,
  });
  const [workHydrated, setWorkHydrated] = useState(!(workId || remixId));
  const [workHydrationFailed, setWorkHydrationFailed] = useState(false);
  const [workHydrationUnsupportedFormat, setWorkHydrationUnsupportedFormat] = useState(false);
  const [documentReloadRequired, setDocumentReloadRequired] = useState(false);
  const [studioLiveEditsDurablyProtected, setStudioLiveEditsDurablyProtected] = useState(false);
  const [sharedDocumentScope, setSharedDocumentScope] = useState<{
    authScopeKey: string;
    workId: string;
    value: StudioSharedDocument;
  } | null>(null);

  const sharedDocument =
    studioAuthUserId
    && workId
    && sharedDocumentScope?.authScopeKey === studioAuthUserId
    && sharedDocumentScope.workId === workId
      ? sharedDocumentScope.value
      : null;
  const sharedDocumentRef = useRef(sharedDocument);
  sharedDocumentRef.current = sharedDocument;
  const lastOwnerReceiptScopeRef = useRef<{
    readonly authScopeKey: string;
    readonly workId: string;
    readonly revision: number;
    readonly role: StudioSharedDocument["role"];
  } | null>(null);

  useEffect(() => {
    if (!studioAuthUserId || !workId || !sharedDocument) {
      lastOwnerReceiptScopeRef.current = null;
      return;
    }
    if (sharedDocument.role !== "owner") {
      lastOwnerReceiptScopeRef.current = {
        authScopeKey: studioAuthUserId,
        workId,
        revision: sharedDocument.revision,
        role: sharedDocument.role,
      };
      return;
    }
    const previous = lastOwnerReceiptScopeRef.current;
    if (
      !previous
      || previous.authScopeKey !== studioAuthUserId
      || previous.workId !== workId
    ) {
      lastOwnerReceiptScopeRef.current = {
        authScopeKey: studioAuthUserId,
        workId,
        revision: sharedDocument.revision,
        role: "owner",
      };
      return;
    }
    if (previous.revision === sharedDocument.revision && previous.role === "owner") {
      return;
    }
    lastOwnerReceiptScopeRef.current = {
      authScopeKey: studioAuthUserId,
      workId,
      revision: sharedDocument.revision,
      role: "owner",
    };
    const controller = new AbortController();
    void readOfflineOwnerReceipt(workId, controller.signal, true);
    return () => {
      controller.abort();
    };
  }, [sharedDocument, studioAuthUserId, workId]);

  const draftCollaborationWorkId = draftCollaboration?.status === "ready"
    ? draftCollaboration.room.provisionalWorkId
    : draftCollaboration?.identity.draftDocumentId;
  const effectiveWorkId = resolveStudioLiveSessionWorkId({
    workId,
    roomId: liveRoomQueryParam,
    draftWorkId: draftCollaborationWorkId,
    instantWorkId,
  });
  const studioLiveParticipant = useMemo(() => {
    if (sharedDocument?.status === "active" && sharedDocument.capabilities.view) {
      return {
        displayName: sessionDisplayName ?? "내 작업",
        role: sharedDocument.role,
      };
    }
    if (liveRoomQueryParam || expectsSharedDocument || !workId) {
      // An invite link may only lower a joiner's role (viewer/commenter). It applies solely to a
      // tab that joined somebody else's room — never to the room owner, a fresh local draft, or
      // a saved work whose server ACL already resolved in the branch above.
      const joinedViaInviteLink = isStudioJoinedLiveJamRoom({
        roomId: liveRoomQueryParam,
        instantWorkId,
      });
      return {
        displayName: sessionDisplayName ?? (studioAuthUserId ? "게스트 작가" : "익명 게스트"),
        role: joinedViaInviteLink && liveInviteRole ? liveInviteRole : ("editor" as const),
      };
    }
    return null;
  }, [
    expectsSharedDocument,
    instantWorkId,
    liveInviteRole,
    liveRoomQueryParam,
    sessionDisplayName,
    sharedDocument,
    studioAuthUserId,
    workId,
  ]);

  const authorizedWorkAssetScopeId = resolveStudioWorkAssetHydrationScope({
    workId,
    authUserId: studioAuthUserId,
    remixId,
    documentStatus: expectsSharedDocument ? sharedDocument?.status : null,
    canView: Boolean(sharedDocument?.capabilities.view),
  });
  useLayoutEffect(() => {
    studioWorkAssetHydrator.setWorkId(authorizedWorkAssetScopeId);
    if (authorizedWorkAssetScopeId) return;
    studioWorkAssetHydrator.observe([]);
    setStudioWorkAssetReferences((current) => current.length === 0 ? current : []);
    setStudioWorkAssetLimitExceeded(false);
  }, [
    authorizedWorkAssetScopeId,
    setStudioWorkAssetLimitExceeded,
    setStudioWorkAssetReferences,
    studioWorkAssetHydrator,
  ]);

  const collaborationDocumentUnavailable =
    expectsSharedDocument
    && !sharedDocument
    && draftCollaboration?.status !== "provisioning";
  const collaborationReadOnly = Boolean(sharedDocument && sharedDocument.access !== "edit");
  const sourceHydrationPending = isStudioSourceHydrationPending(workId, remixId, workHydrated);
  const studioCrdtDocumentReady = Boolean(
    studioCrdtDocument
    && studioCrdtDocumentRef.current === studioCrdtDocument
    && studioCrdtSceneRuntimeRef.current
    && studioCrdtReconciledDocument === studioCrdtDocument,
  );
  // The owner of a new document still starts the realtime transport in the background so sharing
  // remains instant. Only a tab that joined somebody else's room is editing an authoritative remote
  // frontier and must therefore block mutations until CRDT convergence completes.
  const studioLiveJam = Boolean(liveRoomQueryParam || !workId);
  const joinedStudioLiveJam = isStudioJoinedLiveJamRoom({
    roomId: liveRoomQueryParam,
    instantWorkId,
  });
  const requiresStudioLiveServer = shouldRequireStudioLiveServer({
    expectsSharedDocument,
    draftCollaborationReady: draftCollaboration?.status === "ready",
    liveJam: studioLiveJam,
  });
  const isRealtimeTeamSession = requiresStudioLiveServer;
  const soloUnsavedLocalWorkspace =
    !expectsSharedDocument
    && !joinedStudioLiveJam
    && draftCollaboration?.status !== "ready";
  const {
    documentLocked: collaborationDocumentLocked,
    operationSyncPending: rawCollaborationOperationSyncPending,
    operationSyncReady: studioCrdtOperationSyncReady,
    operationSyncRequired: collaborationOperationSyncRequired,
  } = projectStudioCollaborationAccessPolicy({
    expectsSharedDocument,
    joinedLiveJam: joinedStudioLiveJam,
    realtimeSession: isRealtimeTeamSession,
    participantCanEdit: Boolean(studioLiveParticipant && !collaborationReadOnly),
    documentReady: studioCrdtDocumentReady,
    editsDurablyProtected: studioLiveEditsDurablyProtected,
    documentAccessLocked:
      documentReloadRequired
      || sourceHydrationPending
      || collaborationDocumentUnavailable
      || collaborationReadOnly,
  });
  const collaborationOperationSyncPending = soloUnsavedLocalWorkspace
    ? false
    : rawCollaborationOperationSyncPending;

  return {
    authorizedWorkAssetScopeId,
    collaborationDocumentLocked,
    collaborationDocumentUnavailable,
    collaborationOperationSyncPending,
    collaborationOperationSyncRequired,
    collaborationReadOnly,
    documentReloadRequired,
    effectiveWorkId,
    expectsSharedDocument,
    isRealtimeTeamSession,
    joinedStudioLiveJam,
    requiresStudioLiveServer,
    setDocumentReloadRequired,
    setSharedDocumentScope,
    setStudioLiveEditsDurablyProtected,
    setWorkHydrated,
    setWorkHydrationFailed,
    setWorkHydrationUnsupportedFormat,
    sharedDocument,
    sharedDocumentRef,
    sourceHydrationPending,
    studioCrdtDocumentReady,
    studioCrdtOperationSyncReady,
    studioLiveEditsDurablyProtected,
    studioLiveJam,
    studioLiveParticipant,
    workAuthScopeKey,
    workHydrated,
    workHydrationFailed,
    workHydrationUnsupportedFormat,
  } as const;
}
