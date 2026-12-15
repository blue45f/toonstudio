import { useContext, useState, type Dispatch, type RefObject, type SetStateAction } from "react";

import {
  createEmptyStudioAiImageReferenceDocument,
  type StudioAiImageReferenceDocument,
} from "../../ai/studio-ai-image-reference-roles";
import { studioAutosaveKey } from "../../studio-autosave";
import { studioCheckpointKey } from "../../workspace/checkpoint-loader";
import { studioDocumentPersistenceWorkId } from "../../project/document-persistence-scope";
import { StudioDocumentLayoutContext } from "../../studio-router/studio-document-layout-context";
import { StudioWorkAssetHydrator } from "../../project/work-asset-hydrator";

import { useStudioCollaborationAccessRuntime } from "./useStudioCollaborationAccessRuntime";
import { useStudioDraftCollaborationRuntime } from "./useStudioDraftCollaborationRuntime";
import { useStudioDocumentMutationSetter } from "./useStudioDocumentMutationSetter";
import { useStudioLayerLiftRuntime } from "./useStudioLayerLiftRuntime";
import { useStudioMutationAuthorityRuntime } from "./useStudioMutationAuthorityRuntime";
import { useStudioScopedWriteRuntime } from "./useStudioScopedWriteRuntime";

import type { StudioCrdtDocument } from "../../live/studio-crdt-document";
import type { StudioCrdtSceneGraphRuntime } from "../../live/StudioLiveCollaborationProvider";
import type { StudioLiveInviteRole } from "../../live/studio-live-jam-session";
import type { StudioWorkAssetSceneReference } from "../../project/work-asset-render-projection";

interface UseStudioDocumentAccessRuntimeOptions {
  readonly announce: (message: string) => void;
  readonly getProjectSnapshot: () => unknown;
  readonly instantWorkId: string;
  /** Downgrade role from an invite link (`?role=`); null when the link carries none. */
  readonly liveInviteRole: StudioLiveInviteRole | null;
  readonly liveRoomQueryParam: string | null;
  readonly onAcceptedMutation: () => void;
  /** 편집 세대 전진을 저장 상태 어댑터로 통지하는 선택적 패스스루. */
  readonly onEditGeneration?: (generation: number) => void;
  readonly remixId: string | null;
  readonly reportError: (message: string) => void;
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
 * Composes document-scoped application services for the editor host.
 *
 * Each child hook owns one reason to change: draft-room provisioning, access projection, mutation
 * authority, or layer-lift resources. This seam keeps the host's public bindings stable while the
 * implementations remain independently testable and replaceable.
 */
export function useStudioDocumentAccessRuntime({
  announce,
  getProjectSnapshot,
  instantWorkId,
  liveInviteRole,
  liveRoomQueryParam,
  onAcceptedMutation,
  onEditGeneration,
  remixId,
  reportError,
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
}: UseStudioDocumentAccessRuntimeOptions) {
  const layout = useContext(StudioDocumentLayoutContext);
  const persistenceWorkId = studioDocumentPersistenceWorkId({
    workId,
    remixId,
    projectId: layout?.projectId,
    documentId: layout?.documentId,
    draftId: layout?.draftId,
  });
  const autosaveKey = studioAutosaveKey({ userId: studioAuthUserId, workId: persistenceWorkId, remixId });
  const checkpointKey = studioCheckpointKey({ userId: studioAuthUserId, workId: persistenceWorkId, remixId });
  const [scenarioImageReferenceDocument, setScenarioImageReferenceDocumentState] =
    useState<StudioAiImageReferenceDocument>(createEmptyStudioAiImageReferenceDocument);

  const draftRuntime = useStudioDraftCollaborationRuntime({
    announce,
    autosaveKey,
    getProjectSnapshot,
    liveRoomQueryParam,
    reportError,
    studioAuthUserId,
    workId,
  });
  const collaborationRuntime = useStudioCollaborationAccessRuntime({
    draftCollaboration: draftRuntime.draftCollaboration,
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
  });
  const mutationRuntime = useStudioMutationAuthorityRuntime({
    collaborationDocumentLocked: collaborationRuntime.collaborationDocumentLocked,
    onEditGeneration,
    remixId,
    reportError,
    studioAuthUserId,
    workId,
  });
  const layerLiftRuntime = useStudioLayerLiftRuntime();
  const scopedWriteRuntime = useStudioScopedWriteRuntime({ actorId: studioAuthUserId, workId, accessRef: mutationRuntime.collaborationAccessRef,
    canMutate: !collaborationRuntime.documentReloadRequired && !collaborationRuntime.sourceHydrationPending && !collaborationRuntime.workHydrationFailed
      && !collaborationRuntime.collaborationDocumentUnavailable && collaborationRuntime.studioCrdtDocumentReady && collaborationRuntime.studioLiveEditsDurablyProtected });
  const setScenarioImageReferenceDocument = useStudioDocumentMutationSetter(
    scenarioImageReferenceDocument,
    setScenarioImageReferenceDocumentState,
    { markStudioDocumentChanged: mutationRuntime.markStudioDocumentChanged, onAcceptedMutation },
  );

  return {
    ...collaborationRuntime,
    ...draftRuntime,
    ...layerLiftRuntime,
    ...mutationRuntime,
    scopedWriteRuntime,
    autosaveKey,
    checkpointKey,
    loggedIn: Boolean(studioAuthUserId),
    scenarioImageReferenceDocument,
    setScenarioImageReferenceDocument,
    setScenarioImageReferenceDocumentState,
  } as const;
}
