import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import { Matrix4 } from "three";
import { updateStudioBg3dBillboard } from "./studio-bg3d-billboard";
import { applyStudioBg3dSmartPlacementPreview, type StudioBg3dSmartPlacementPreview } from "./studio-bg3d-smart-placement-preview";
import type { StudioBg3dSmartPlacementTransform } from "./studio-bg3d-smart-placement-types";

export interface StudioBg3dSelectedPlacementPreview {
  readonly source: StudioBg3dSmartPlacementPreview;
  readonly transform: StudioBg3dSmartPlacementTransform;
}

export function StudioBg3dSmartPlacementPreview({ preview }: { readonly preview: StudioBg3dSelectedPlacementPreview }) {
  const camera = useThree(state => state.camera), invalidate = useThree(state => state.invalidate);
  const matrix = useMemo(() => new Matrix4().fromArray(preview.transform.worldDelta), [preview.transform]);
  useLayoutEffect(() => {
    applyStudioBg3dSmartPlacementPreview(preview.source, matrix, camera);
    invalidate();
  }, [camera, invalidate, matrix, preview.source]);
  useFrame(({ camera: current }) => { for (const object of preview.source.facing) updateStudioBg3dBillboard(object, current); }, -1);
  return <primitive object={preview.source.root} dispose={null} />;
}
