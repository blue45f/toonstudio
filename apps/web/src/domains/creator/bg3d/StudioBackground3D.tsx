"use no memo";
// React Compiler 옵트아웃: 이 파일들은 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는
// 추출 패턴이라, 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가
// 영구 동결된다(탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { lazy, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { isStudioBg3dUnappliedDraftEligible } from "./studio-bg3d-draft-session";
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

const LazyStudioBg3dAssetLibraryPanel = lazy(() =>
  import("./StudioBg3dAssetLibraryPanelWithPresets").then(({ StudioBg3dAssetLibraryPanelWithPresets }) => ({
    default: StudioBg3dAssetLibraryPanelWithPresets,
  }))
);

export function StudioBackground3D(props: StudioBackground3DProps) {
  // 2D 편집기의 동기 갱신이 지연 로드의 첫 렌더를 중단해도 장면 전체를 다시 읽지 않는다.
  // 호스트가 붙은 직후 첫 페인트 전에 한 번만 시작한다. 닫을 때도 XR 정리를 마칠 때까지 유지한다.
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => { setMounted(true); }, []);
  return mounted ? <StudioBg3dEditorSession {...props} /> : null;
}

function StudioBg3dEditorSession(props: StudioBackground3DProps) {
  const h = useStudioBg3dEditor(props);
  if (!h) return null;
  h.LazyStudioBg3dAssetLibraryPanel = LazyStudioBg3dAssetLibraryPanel;
  if (typeof document === "undefined") return null;
  const incoming = props.open && !props.marketplaceModelId && isStudioBg3dUnappliedDraftEligible(props)
    ? props.sharedSceneSession : undefined;
  const resumeFloorDraft = Boolean(h.initialScene && h.openedUnappliedDraft?.cast && props.floorPropDraftId
    && props.entryFloorProp?.id === props.floorPropDraftId);
  return createPortal(
    <StageCharacterEditProvider value={{ host: h, edit: props.onEditStageCharacter }}>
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
