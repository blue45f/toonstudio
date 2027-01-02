"use no memo";
// React Compiler 옵트아웃: 이 파일들은 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는
// 추출 패턴이라, 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가
// 영구 동결된다(탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { useContext, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { isStudioBg3dUnappliedDraftEligible, persistStudioBg3dUnappliedDraftFromHost } from "./studio-bg3d-draft-session";
import { StudioBg3dFloorDraftOwnerContext } from "./studio-bg3d-floor-draft-owner";
import { StageCharacterEditProvider } from "./StudioStageCharacterEdit";
import { StudioStageCastArrival } from "./StudioStageCastArrival";
import { StudioStageFloorPropArrival } from "./StudioStageFloorPropArrival";
import { StudioBg3dEditorModal } from "./StudioBg3dEditorModal";
import type { StudioBg3dEditorModalHost } from "./StudioBg3dEditorModal";
import { useStudioBg3dEditor } from "./useStudioBg3dEditor";

import type { StudioBackground3DProps } from "./StudioBackground3DTypes";

export type {
  StudioBackground3DInsertResult,
  StudioBackground3DLtLayer,
} from "../scene-3d/studio-3d-insert-contract";

export type {
  BgPanelTab,
  CaptureState,
  LtEditorSection,
  LtUserPresetLibraryStatus,
  LtUserPresetNotice,
  ModelThumbnailGpuLease,
  StudioBackground3DProps,
  StudioBg3dBabylonSpecialistEntry,
  StudioBg3dModelThumbnailRuntime,
  StudioBg3dPhysicsSession,
  TransformModeId,
  TransformSpace,
  ViewEditorSection,
} from "./StudioBackground3DTypes";

const LazyStudioBg3dAssetLibraryPanel = lazyRetry(() => import("./StudioBg3dAssetLibraryPanelWithPresets").then(({ StudioBg3dAssetLibraryPanelWithPresets }) => ({ default: StudioBg3dAssetLibraryPanelWithPresets })), "StudioBg3dAssetLibraryPanelWithPresets");

export function StudioBackground3D(props: StudioBackground3DProps) {
  // 2D 편집기의 동기 갱신이 지연 로드의 첫 렌더를 중단해도 장면 전체를 다시 읽지 않는다.
  // 호스트가 붙은 직후 첫 페인트 전에 한 번만 시작한다. 닫을 때도 XR 정리를 마칠 때까지 유지한다.
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => { setMounted(true); }, []);
  return mounted ? <StudioBg3dEditorSession {...props} /> : null;
}

function StudioBg3dEditorSession(props: StudioBackground3DProps) {
  const h = useStudioBg3dEditor(props);
  const floorDraft = useContext(StudioBg3dFloorDraftOwnerContext);
  useLayoutEffect(() => {
    const key = props.unappliedDraftOwnerKey;
    if (!floorDraft || !key || !props.open || !props.floorPropDraftId || props.entryFloorProp
      || !h?.unappliedDraftEligible || h.operation !== "insert") return;
    const session = h.modalAssetSessionRef.current;
    const source = props.sharedSceneSession;
    const actor = source?.characters[0];
    const opened = h.openedUnappliedDraft;
    const revision = h.canonicalRevision;
    if (!session || !source || !actor) return;
    // 적용과 사용자 닫기는 세션을 먼저 해제한다. 교체 직전에도 이 원고의 마지막 정상 렌더와 일치해야 한다.
    const owner = { key, preserve() {
      const live = h.physicsRuntimeSourceRef.current;
      if (!h.open || h.operation !== "insert" || h.modalAssetSessionRef.current !== session || !h.isModalAssetSessionCurrent(session)
        || h.unappliedDraftOwnerKey !== key || h.floorPropDraftId !== props.floorPropDraftId
        || h.cutDocumentKey !== props.cutDocumentKey || h.cutWorkId !== props.cutWorkId
        || h.draftSourceSession !== source || h.openedUnappliedDraft !== opened
        || h.sharedStageSessionScopeKey !== props.sharedStageSessionScopeKey || h.sharedCharacterStatuses[actor.runtimeKey] !== "ready"
        || h.readinessState.phase !== "ready" || h.hasPendingClone || h.hasCloneFailure || !h.viewportApiRef.current
        || h.isCapturing || h.captureInFlightRef.current || h.ltInsertAbortRef.current || h.isBatchRenderingShots
        || h.isUploadingModel || h.deletingModelId || h.applyingTemplateId || h.destructiveMutationGuardRef.current.blocksClose
        || h.physicsInteractionLocked || h.isTransforming || h.placementSessionRef.current.phase === "preview"
        || live.revision !== revision || h.canonicalRevision !== revision || live.document !== h.sceneBaseDocument) return false;
      // 뷰포트가 먼저 해제돼 구도를 읽을 수 없으면 마지막 초안을 유지하고 원고 전환을 계속한다.
      try { return persistStudioBg3dUnappliedDraftFromHost(h) === "saved"; }
      catch { return false; }
    } };
    floorDraft.current = owner;
    return () => { if (floorDraft.current === owner) floorDraft.current = null; };
  });
  if (!h) return null;
  h.LazyStudioBg3dAssetLibraryPanel = LazyStudioBg3dAssetLibraryPanel;
  if (typeof document === "undefined") return null;
  const incoming = props.open && !props.marketplaceModelId && isStudioBg3dUnappliedDraftEligible(props)
    ? props.sharedSceneSession : undefined;
  const resumeFloorDraft = Boolean(h.initialScene && h.openedUnappliedDraft?.cast && props.floorPropDraftId
    && props.entryFloorProp?.id === props.floorPropDraftId);
  return createPortal(
    <StageCharacterEditProvider value={{ host: h, edit: props.onEditStageCharacter, artworkHost: h }}>
      <StudioBg3dEditorModal h={h as unknown as StudioBg3dEditorModalHost}>
        {!h.initialScene && incoming?.enteringElementId && (incoming.enteringCast || incoming.castBlocked) && (
          <StudioStageCastArrival key={incoming.enteringElementId} host={h}
            cast={incoming.enteringCast} leadId={incoming.enteringElementId} onRetryLead={h.retryCastLead} />
        )}
        {incoming?.enteringElementId && props.entryFloorProp && h.unappliedDraftEligible !== false
          && (!h.initialScene || resumeFloorDraft)
          && (props.floorPropDraftId === undefined || props.floorPropDraftId === props.entryFloorProp.id) && (
          <StudioStageFloorPropArrival key={props.sharedStageSessionScopeKey} host={h}
            request={props.entryFloorProp} resumeDraft={resumeFloorDraft} onRetryLead={h.retryCastLead} />
        )}
      </StudioBg3dEditorModal>
    </StageCharacterEditProvider>,
    document.body,
  );
}
