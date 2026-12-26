import { useFrame, useThree } from "@react-three/fiber";
import { useContext, useLayoutEffect } from "react";

import { deferStudioBg3dDisplay, isStudioBg3dWebGLDisplay, StudioBg3dInsertDisplayContext } from "./studio-bg3d-insert-display";
import { installStudioBg3dFrameBackpressure } from "./studio-bg3d-frame-backpressure";
import { deferBusyStageDisplay, limitStageSoftwareFrames } from "./studio-bg3d-software-frame-queue";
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
    if (!softwareFrameOwner || !isStudioBg3dWebGLDisplay(gl)) return;
    const canvas = gl.domElement;
    let release: (() => void) | undefined;
    const stop = () => {
      release?.();
      release = undefined;
    };
    const start = () => {
      stop();
      let context: ReturnType<typeof gl.getContext>;
      try {
        context = gl.getContext();
      } catch {
        // 복구 중에는 제한을 두지 않고 다음 복구 알림을 기다린다.
        return;
      }
      if (context && "fenceSync" in context) release = limitStageSoftwareFrames(gl, context, invalidate);
    };
    // Three가 같은 렌더러를 복구해도 이전 컨텍스트의 신호는 더 이상 유효하지 않다.
    canvas.addEventListener("webglcontextlost", stop);
    canvas.addEventListener("webglcontextrestored", start);
    start();
    return () => {
      canvas.removeEventListener("webglcontextlost", stop);
      canvas.removeEventListener("webglcontextrestored", start);
      stop();
    };
  }, [gl, invalidate, softwareFrameOwner]);
  useFrame(({ gl, size, setSize }) => {
    syncStudioBg3dCanvasOrigin(gl.domElement, size, setSize);
    // 단일 뷰가 크기 변경 등으로 다시 그릴 때만 그리기 직전에 화면도 함께 지운다.
    if (!deferStudioBg3dDisplay(insertion, gl) && !deferBusyStageDisplay(gl)) clearStudioBg3dViewFrame(gl);
  }, STUDIO_BG3D_VIEW_FRAME_CLEAR_PRIORITY);

  return null;
}
