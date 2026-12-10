import { useEffect, useEffectEvent } from "react";
import { useThree } from "@react-three/fiber";
import { pickStudioBg3dSectionPoint } from "./StudioBg3dSectionPointer";
import { bindStudioBg3dDollyZoomInput } from "./studio-bg3d-dolly-zoom-input";
import type { StudioBg3dDollyZoom } from "./useStudioBg3dDollyZoom";
import type { StudioBg3dPlacementObjectsRef } from "./StudioBg3dPlacementPointerController";
import type { StudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";

export function StudioBg3dDollyZoomPointer({ dollyZoom, objectsRef, viewportRef, planes }: {
  readonly dollyZoom: StudioBg3dDollyZoom;
  readonly objectsRef: StudioBg3dPlacementObjectsRef;
  readonly viewportRef: { readonly current: HTMLElement | null };
  readonly planes: readonly StudioBg3dSectionPlane[];
}) {
  const camera = useThree(state => state.camera), canvas = useThree(state => state.gl.domElement);
  const connected = useThree(state => state.events.connected), invalidate = useThree(state => state.invalidate);
  const { controller, active } = dollyZoom;
  const pick = useEffectEvent((x: number, y: number) => {
    const objects = objectsRef.current; if (!objects) return null;
    return pickStudioBg3dSectionPoint({ camera, objects, planes, rect: (viewportRef.current ?? canvas).getBoundingClientRect(), x, y, floor: false })?.point ?? null;
  });
  const pickCenter = useEffectEvent(() => {
    const rect = (viewportRef.current ?? canvas).getBoundingClientRect();
    return pick(rect.left + rect.width / 2, rect.top + rect.height / 2);
  });
  useEffect(() => {
    const disconnect = controller.connectPicker({ camera, canvas }, () => pickCenter()), unsubscribe = controller.subscribe(invalidate);
    return () => { disconnect(); unsubscribe(); };
  }, [camera, canvas, controller, invalidate]);
  useEffect(() => {
    if (!active) return undefined;
    const ownerWindow = canvas.ownerDocument.defaultView; if (!ownerWindow) return undefined;
    return bindStudioBg3dDollyZoomInput({ target: connected instanceof HTMLElement ? connected : canvas,
      viewport: viewportRef.current ?? canvas, ownerWindow, controller, pick: (x, y) => pick(x, y) });
  }, [active, camera, canvas, connected, controller, viewportRef]);
  return null;
}
