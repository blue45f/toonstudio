"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h)의 현재 참조를 매 렌더마다 읽어 수요 기반 그림자 무효화 경계에 넘긴다.
import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect } from "react";

import {
  configureStudioBg3dDemandShadows,
  markStudioBg3dShadowMapDirty,
} from "./studio-bg3d-shadow-dirty";

import type { Bg3dFrameTimeStore } from "./bg3d-frame-time-store";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";

function DemandShadowLifecycle({
  dirtyDeps,
  frameTimeStore,
}: {
  readonly dirtyDeps: readonly unknown[];
  readonly frameTimeStore?: Bg3dFrameTimeStore;
}) {
  const gl = useThree((state) => state.gl);

  useLayoutEffect(() => {
    const cleanup = configureStudioBg3dDemandShadows(gl);
    return () => {
      cleanup?.();
    };
  }, [gl]);

  useLayoutEffect(() => {
    markStudioBg3dShadowMapDirty(gl);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 장면 변경 신호 목록을 그대로 구독해 순수 카메라 이동·턴테이블에서는 그림자 맵을 다시 굽지 않는다.
  }, [gl, ...dirtyDeps]);

  useEffect(() => () => {
    frameTimeStore?.setFrameTimeMs(null);
  }, [frameTimeStore]);

  return null;
}

/**
 * BG3D 뷰포트의 수요 기반 shadow map 수명주기를 담당한다.
 * 카메라 궤도 회전·이동·줌·턴테이블처럼 장면 형상이나 조명이 바뀌지 않는 렌더에서는 그림자를 재베이킹하지 않는다.
 */
export function StudioBg3dDemandShadowController({ h }: { h: StudioBg3dEditorHostBag }) {
  const dirtyDeps = [
    h.primitives,
    h.customModels,
    h.sharedCharacters,
    h.sharedCharacterGroundSurfaceRevision,
    h.sceneBaseDocument?.lighting,
    h.sceneBaseDocument?.render?.shadows,
    h.sceneBaseDocument?.render?.sectionPlanes,
    h.sceneBaseDocument?.output?.objectScope,
    h.sectionAuthoring?.previewPlanes,
    h.renderedBackgroundSettings,
    h.renderedSkyPresetId,
    h.lineArtPreview,
    h.isCapturing,
    h.physicsPreviewRevision,
    h.readyCloneIds,
    h.staticModelBatches,
    h.scaleGuideVisible,
    h.wallCutawayConfig,
    h.effectivelyVisibleLayerIds,
    h.immersiveStagePlan,
    h.placementSession?.phase,
    h.shadowMapSize,
    h.deviceQuality?.shadows,
  ];
  return <DemandShadowLifecycle dirtyDeps={dirtyDeps} frameTimeStore={h.frameTimeStore} />;
}
