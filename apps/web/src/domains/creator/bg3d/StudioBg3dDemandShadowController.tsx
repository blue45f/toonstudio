"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h)의 현재 참조를 매 렌더마다 읽어 수요 기반 그림자 무효화 경계에 넘긴다.
import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef } from "react";

import {
  configureStudioBg3dDemandShadows,
  markStudioBg3dShadowMapDirty,
} from "./studio-bg3d-shadow-dirty";

import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";

type ShadowHost = Pick<StudioBg3dEditorHostBag,
  | "primitives" | "customModels" | "sharedCharacters" | "sharedCharacterGroundSurfaceRevision"
  | "sceneBaseDocument" | "renderedBackgroundSettings" | "renderedSkyPresetId" | "lineArtPreview"
  | "isCapturing" | "physicsPreviewRevision" | "scaleGuideVisible" | "wallCutawayConfig" | "immersiveStagePlan"
  | "shadowMapSize" | "staticModelBatches" | "effectivelyVisibleLayerIds" | "readyCloneIds" | "selectedIds" | "frameTimeStore"
> & {
  sectionAuthoring: Pick<StudioBg3dEditorHostBag["sectionAuthoring"], "previewPlanes">;
  placementSession: Pick<StudioBg3dEditorHostBag["placementSession"], "phase">;
  deviceQuality: Pick<StudioBg3dEditorHostBag["deviceQuality"], "shadows">;
};

function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

// 호스트는 재사용되고 표시 목록은 매번 새로 만들어진다. 현재 커밋의 값만 보관한다.
function readShadowInputs(h: ShadowHost) {
  const dirtyDeps = [
    h.primitives,
    h.customModels,
    h.sharedCharacters.length ? h.sharedCharacters : null,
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
    h.scaleGuideVisible,
    h.wallCutawayConfig,
    h.immersiveStagePlan,
    h.placementSession?.phase,
    h.shadowMapSize,
    h.deviceQuality?.shadows,
  ];
  return {
    dirtyDeps, batches: h.staticModelBatches, visible: h.effectivelyVisibleLayerIds,
    ready: h.readyCloneIds, selected: h.selectedIds, camera: h.sceneBaseDocument?.camera,
  };
}

type ShadowInputs = ReturnType<typeof readShadowInputs>;

function sameCasters(a: ShadowInputs, b: ShadowInputs): boolean {
  return a.dirtyDeps.every((value, i) => Object.is(value, b.dirtyDeps[i]))
    && sameIds(a.visible, b.visible) && sameIds(a.ready, b.ready)
    && a.batches.length === b.batches.length && a.batches.every((batch, i) => {
      const next = b.batches[i];
      // 묶음 키에는 인스턴스별 위치·회전·배율이 들어간다. 같은 키에서 원본만 교체될 수도 있다.
      return batch.key === next.key && batch.modelId === next.modelId && batch.sourceRoot === next.sourceRoot;
    });
}

export function StudioBg3dDemandShadowController({ h }: { h: ShadowHost }) {
  const gl = useThree(state => state.gl);
  const invalidate = useThree(state => state.invalidate);
  const previous = useRef<ShadowInputs | null>(null);
  const inputs = readShadowInputs(h);
  const { frameTimeStore } = h;

  useLayoutEffect(() => {
    previous.current = null;
    return configureStudioBg3dDemandShadows(gl) ?? undefined;
  }, [gl]);

  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = inputs;
    // 최초 그림자는 위 렌더러 설정에서 준비한다. 이후에는 화면에 바뀐 내용이 있을 때만 깨운다.
    if (!last) return;
    if (!sameCasters(last, inputs)) markStudioBg3dShadowMapDirty(gl);
    else if (last.camera === inputs.camera && sameIds(last.selected, inputs.selected)) return;
    invalidate();
  }, [gl, inputs, invalidate]);

  useEffect(() => () => { frameTimeStore?.setFrameTimeMs(null); }, [frameTimeStore]);
  return null;
}
