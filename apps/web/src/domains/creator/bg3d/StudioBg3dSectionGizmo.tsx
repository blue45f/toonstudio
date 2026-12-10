import { useThree } from "@react-three/fiber";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Object3D, Vector3 } from "three";
import type { StudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { StudioBg3dAttachedTransformControls } from "./StudioBg3dAttachedTransformControls";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { StudioBg3dSectionOrbitLease, type StudioBg3dSectionTransformController } from "./studio-bg3d-section-transform";

interface Orbit { enabled: boolean }
export function StudioBg3dSectionGizmo({ plane, mode, transform, orbitRef, restoreOrbitAllowed }: {
  readonly plane: StudioBg3dSectionPlane;
  readonly mode: "translate" | "rotate";
  readonly transform: StudioBg3dSectionTransformController;
  readonly orbitRef?: { readonly current: Orbit | null };
  readonly restoreOrbitAllowed: () => boolean;
}) {
  const object = useMemo(() => new Object3D(), []), invalidate = useThree((state) => state.invalidate);
  const [resetKey, setResetKey] = useState(0), live = useRef({ plane, restoreOrbitAllowed }); live.current = { plane, restoreOrbitAllowed };
  const orbitLease = useMemo(() => new StudioBg3dSectionOrbitLease(), []);
  const restoreObject = useCallback(() => {
    const current = live.current.plane;
    object.position.set(...current.origin); object.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...current.normal));
    object.scale.set(1, 1, 1); object.updateMatrixWorld(true); invalidate();
  }, [invalidate, object]);
  const releaseOrbit = useCallback(() => {
    orbitLease.release(orbitRef?.current, live.current.restoreOrbitAllowed());
  }, [orbitLease, orbitRef]);
  const applyPreview = () => {
    if (!transform.dragging) return false;
    const normal = new Vector3(0, 0, 1).applyQuaternion(object.quaternion).normalize();
    const accepted = transform.update([object.position.x, object.position.y, object.position.z], [normal.x, normal.y, normal.z]);
    invalidate(); return accepted;
  };
  useLayoutEffect(() => { if (!transform.dragging) restoreObject(); }, [plane, restoreObject, transform]);
  useLayoutEffect(() => () => { transform.cancel(); releaseOrbit(); }, [releaseOrbit, transform]);
  return <group ref={registerStudioBg3dCaptureExcludedObject} name="studio-section-transform">
    <primitive object={object} />
    <StudioBg3dAttachedTransformControls key={resetKey} object={object} mode={mode} space="world" enabled={transform.available()} cancelOnEscape
      onMouseDown={() => { if (!transform.begin(plane.id)) setResetKey((value) => value + 1); }}
      onObjectChange={applyPreview}
      onMouseUp={() => {
        const valid = applyPreview();
        if (!valid || !transform.finish()) { transform.cancel(); restoreObject(); }
        releaseOrbit();
      }}
      onDraggingChanged={(active) => {
        if (!active) { releaseOrbit(); return; }
        orbitLease.acquire(orbitRef?.current);
      }}
      onBeforeDragCancel={() => transform.cancel()}
      onDragCancel={() => { restoreObject(); releaseOrbit(); }} />
  </group>;
}
