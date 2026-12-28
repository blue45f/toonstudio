import { useFrame, useThree } from "@react-three/fiber";
import { useContext, useLayoutEffect } from "react";

import { deferStudioBg3dDisplay, StudioBg3dInsertDisplayContext } from "./studio-bg3d-insert-display";
import { installStudioBg3dFrameBackpressure } from "./studio-bg3d-frame-backpressure";
import { deferBusyStageDisplay, watchStageSoftwareFrames } from "../scene-3d/studio-3d-software-frame-queue";
import {
  clearStudioBg3dViewFrame,
  STUDIO_BG3D_VIEW_FRAME_CLEAR_PRIORITY,
  syncStudioBg3dCanvasOrigin,
} from "./studio-bg3d-view-frame-clear";

export function StudioBg3dViewFrameClear({ softwareFrameOwner }: { readonly softwareFrameOwner?: "edit" | AbortSignal }) {
  const insertion = useContext(StudioBg3dInsertDisplayContext);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => installStudioBg3dFrameBackpressure(gl, invalidate), [gl, invalidate]);
  useLayoutEffect(() => {
    if (softwareFrameOwner) return watchStageSoftwareFrames(gl, invalidate);
  }, [gl, invalidate, softwareFrameOwner]);
  useFrame(({ gl, size, setSize }) => {
    syncStudioBg3dCanvasOrigin(gl.domElement, size, setSize);
    // 단일 뷰가 크기 변경 등으로 다시 그릴 때만 그리기 직전에 화면도 함께 지운다.
    if (!deferStudioBg3dDisplay(insertion, gl) && !deferBusyStageDisplay(gl)) clearStudioBg3dViewFrame(gl);
  }, STUDIO_BG3D_VIEW_FRAME_CLEAR_PRIORITY);

  return null;
}
