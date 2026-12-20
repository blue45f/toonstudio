"use no memo";
import { useEffect, useRef } from "react";

import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { composeStageCamera, resolveStageCameraSubjects } from "./studio-bg3d-camera-composition";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dCameraNavigationController } from "./studio-bg3d-camera-navigation-controller";
import { studioBg3dHistoryDocumentAtView } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { commitStudioBg3dDebouncedHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { mountedLinkedStageActor } from "./studio-bg3d-location-linked-actor";
import { readStudioBg3dOpeningActor, type StudioBg3dLocationHost } from "./studio-bg3d-location-offer";
import { readIncomingActorAspect } from "./studio-bg3d-stage-import";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";

type Host = StudioBg3dLocationHost & StudioBg3dHistoryCommandRefs &
  Pick<StudioBg3dEditorHostBag, "readOpeningCamera" | "unappliedDraftEligible" | "openedUnappliedDraft">;
type Navigation = Pick<StudioBg3dCameraNavigationController, "isSettledView" | "reset" | "getSnapshot">;

/** 카메라만 다룬다. 착석하거나 한 발을 든 인물도 옷과 손끝까지 실제 화면과 원고 안에 담는다. */
export function frameStudioBg3dOpeningActor(h: Host, navigation: Navigation) {
  const session = h.modalAssetSessionRef.current;
  const viewport = h.viewportApiRef.current;
  const timeline = h.historyCommandTimelineRef.current;
  const live = h.physicsRuntimeSourceRef.current;
  const state = navigation.getSnapshot();
  if (!h.unappliedDraftEligible || h.openedUnappliedDraft || h.readOpeningCamera || !session || !h.isModalAssetSessionCurrent(session)
    || !viewport || h.pendingInitialCameraRef.current || !timeline || timeline.canUndo || timeline.canRedo
    || timeline.cursor !== 0 || state.count !== 1 || state.mapOpen || state.activeShotId) return false;
  const actor = readStudioBg3dOpeningActor(h);
  const before = viewport.readView();
  if (!actor || !navigation.isSettledView(before) || !readIncomingActorAspect(h, live, before)
    || !mountedLinkedStageActor(h, actor)) return false;
  // 아직 이력에 들어오지 않은 조명·출력 설정까지 첫 상태로 흡수하지 않는다.
  const baseline = timeline.readState();
  if (baseline.primitives.length || baseline.customModels.length || baseline.sharedPlacement
    || !jsonStructuresEqual({ ...baseline.document, camera: live.document.camera }, live.document)) return false;
  const cameraHost = {
    sharedCharacters: [actor], sharedCharacterStatuses: h.sharedCharacterStatuses,
    viewportApiRef: h.viewportApiRef, captureRef: h.captureRef, sceneBaseDocument: live.document,
  };
  const subjects = resolveStageCameraSubjects(cameraHost);
  if (subjects.selected?.linked !== actor || subjects.selected.status !== "ready") return false;
  const portrait = composeStageCamera(cameraHost, subjects, {
    shotId: "full", angleId: "eye-level", orbitId: "front", lensId: "standard",
  });
  if (!portrait || !viewport.applyView(portrait)) return false;
  const view = viewport.readView();
  const document = studioBg3dHistoryDocumentAtView(live.document, view);
  if (!sameStudioBg3dNavigationView(view, portrait, 1e-9) || !sameStudioBg3dNavigationView(document.camera, view, 1e-14)) {
    viewport.applyView(before);
    return false;
  }

  // 지연 체크포인트보다 인물 준비가 늦어도 첫 장소가 두 번째 명령이 되지 않게 기준 구도만 교체한다.
  const anchor = { ...baseline, document };
  commitStudioBg3dDebouncedHistory(h, { rebasedCurrent: anchor, next: anchor });
  const scene = h.replaceCanonicalDocumentState({ document });
  const revision = readStudioBg3dViewportMutationRevision(viewport);
  const page = h.liveSharedSceneSession;
  const historyRevision = timeline.revision;
  // 최초의 먼 구도 한 개만 존재한다. 다음 안정화 프레임을 탐색 이력의 시작점으로 삼는다.
  navigation.reset();
  h.readOpeningCamera = () => h.modalAssetSessionRef.current === session && h.liveSharedSceneSession === page
    && h.physicsRuntimeSourceRef.current === scene && h.viewportApiRef.current === viewport
    && h.historyCommandTimelineRef.current === timeline && timeline.revision === historyRevision
    && readStudioBg3dViewportMutationRevision(viewport) === revision && navigation.getSnapshot().count <= 1
    && h.sharedCharacters.length === 1 && h.sharedCharacters[0]?.placementHash === actor.placementHash
    && h.sharedCharacters[0]?.runtimeKey === actor.runtimeKey ? view : undefined;
  return true;
}

/** 모달을 공유하는 패널·렌더러가 다시 마운트되거나 장소를 취소해도 구도를 다시 잡지 않는다. */
export function useStudioBg3dOpeningCamera(h: StudioBg3dEditorHostBag, openKey: string | null, importing: { readonly current: unknown }) {
  const attempted = useRef(false);
  const candidate = h.initialLocation?.key;
  const navigation = h.cameraNavigation;
  const locked = h.cameraFrameLocked;
  const restoring = h.isRestoringScene;
  useEffect(() => {
    attempted.current = false;
    h.readOpeningCamera = undefined;
  }, [h, openKey]);
  useEffect(() => {
    if (!openKey || attempted.current || restoring) return;
    if (locked || importing.current || h.canUndo || h.canRedo) {
      attempted.current = true;
      return;
    }
    if (!candidate || !navigation.state.ready) return;
    attempted.current = true;
    frameStudioBg3dOpeningActor(h, navigation.controller);
  }, [h, openKey, candidate, restoring, locked, navigation.controller, navigation.state, importing]);
}
