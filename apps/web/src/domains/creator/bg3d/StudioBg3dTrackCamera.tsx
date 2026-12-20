import { useStore, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import type { OrthographicCamera, PerspectiveCamera } from "three";

import { registerStudioBg3dOrthographicTrackCamera, resolveStudioBg3dOrthographicPlanes } from "./studio-bg3d-orthographic-frustum";
import type { createStudioBg3dCameraMountUpdater, StudioBg3dCameraMountState } from "./studio-bg3d-camera-mount";

interface TrackCameraProps extends StudioBg3dCameraMountState {
  readonly orthographic: boolean;
  readonly near: number;
  readonly far: number;
  readonly onUpdate: ReturnType<typeof createStudioBg3dCameraMountUpdater>;
}

/** 같은 구도를 다시 그릴 때 촬영용 픽셀 비율과 외부에서 지정한 투영 행렬을 보존한다.
 * 최초 설정과 실제 렌즈 변경은 onUpdate, 트랙 크기 변경은 syncStudioBg3dViewCamera가 맡는다. */
export function StudioBg3dTrackCamera({ view, viewport, orthographic, near, far, onUpdate }: TrackCameraProps) {
  const store = useStore();
  const perspectiveRef = useRef<PerspectiveCamera>(null), orthoRef = useRef<OrthographicCamera>(null);
  const portalWidth = useThree(state => state.size.width), portalHeight = useThree(state => state.size.height);
  useLayoutEffect(() => {
    const camera = orthographic ? orthoRef.current : perspectiveRef.current;
    if (!camera) return;
    if (orthoRef.current) registerStudioBg3dOrthographicTrackCamera(orthoRef.current);
    const previous = store.getState().camera;
    store.setState({ camera });
    return () => {
      if (store.getState().camera === camera) store.setState({ camera: previous });
    };
  }, [orthographic, store]);

  const position: [number, number, number] = [...view.position];
  // 포털의 상위 상태가 바뀌어도 테두리를 포함한 CSS 크기로 촬영 중인 카메라를 덮지 않는다.
  const common = { manual: true, position, zoom: view.zoom ?? 1, near, far, onUpdate };
  const size = viewport && viewport.width > 0 && viewport.height > 0 ? viewport : { width: portalWidth, height: portalHeight };
  const { width, height } = size;
  if (orthographic) {
    const planes = view.orthographicHeight !== undefined
      ? resolveStudioBg3dOrthographicPlanes(view.orthographicHeight, size)
      : width > 0 && height > 0 && Number.isFinite(width + height)
        ? { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 } : null;
    return <orthographicCamera {...common} ref={orthoRef} {...planes} />;
  }
  const aspect = width / height;
  return <perspectiveCamera {...common} ref={perspectiveRef} fov={view.fovDegrees} aspect={Number.isFinite(aspect) && aspect > 0 ? aspect : 1} />;
}
