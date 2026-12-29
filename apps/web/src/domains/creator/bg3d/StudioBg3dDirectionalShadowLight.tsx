import { useThree } from "@react-three/fiber";
import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";
import type { StudioBg3dDirectionalShadowFit } from "./studio-bg3d-shadow-frustum";
import {
  useStudioBg3dLiveLightRigPoseSync,
  type StudioBg3dLightRigSlot,
} from "./useStudioBg3dLiveLightRigPoseSync";

/**
 * Applies the fitted directional-light camera as one isolated R3F leaf. Keeping the imperative
 * Three.js shadow-camera synchronization here prevents the already-large BG3D editor closure from
 * recompiling when only the light implementation changes.
 */
export function StudioBg3dDirectionalShadowLight({
  fit,
  castShadow,
  color,
  intensity,
  radius,
  slot,
  liveSyncEnabled,
  localActorId = null,
}: {
  fit: StudioBg3dDirectionalShadowFit;
  castShadow: boolean;
  color: string;
  intensity: number;
  radius: number;
  slot?: StudioBg3dLightRigSlot;
  liveSyncEnabled?: boolean;
  localActorId?: number | null;
}) {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const prevCastShadowRef = useRef(castShadow);
  const prevMapSizeRef = useRef<{ light: THREE.DirectionalLight; width: number; height: number } | null>(null);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const markShadowDirty = useCallback(() => {
    markStudioBg3dShadowMapDirty(gl);
  }, [gl]);
  const [target] = useState(() => {
    const object = new THREE.Object3D();
    object.name = "ToonStudioDirectionalShadowTarget";
    return object;
  });

  useStudioBg3dLiveLightRigPoseSync({
    slot,
    lightRef,
    fit,
    intensity,
    castShadow,
    invalidate,
    onShadowDirty: markShadowDirty,
    enabled: slot !== undefined && liveSyncEnabled !== false,
    localActorId,
  });

  const fitPosX = fit.position[0];
  const fitPosY = fit.position[1];
  const fitPosZ = fit.position[2];
  const fitTargetX = fit.target[0];
  const fitTargetY = fit.target[1];
  const fitTargetZ = fit.target[2];
  const fitCameraUpX = fit.cameraUp[0];
  const fitCameraUpY = fit.cameraUp[1];
  const fitCameraUpZ = fit.cameraUp[2];
  const {
    left: fitLeft,
    right: fitRight,
    top: fitTop,
    bottom: fitBottom,
    near: fitNear,
    far: fitFar,
    bias: fitBias,
    normalBias: fitNormalBias,
    mapSize: fitMapSize,
  } = fit;

  const stablePosition = useMemo(
    (): readonly [number, number, number] => [fitPosX, fitPosY, fitPosZ],
    [fitPosX, fitPosY, fitPosZ],
  );

  useLayoutEffect(() => {
    const light = lightRef.current;
    if (!light) return;
    light.position.set(fitPosX, fitPosY, fitPosZ);
    light.intensity = intensity;
    target.position.set(fitTargetX, fitTargetY, fitTargetZ);
    target.updateMatrixWorld(true);
    light.target = target;
    light.updateMatrixWorld(true);
    const wasCastingShadow = prevCastShadowRef.current;
    prevCastShadowRef.current = castShadow;
    if (!castShadow) {
      if (wasCastingShadow) markStudioBg3dShadowMapDirty(gl);
      return;
    }
    const shadowCamera = light.shadow.camera;
    shadowCamera.left = fitLeft;
    shadowCamera.right = fitRight;
    shadowCamera.top = fitTop;
    shadowCamera.bottom = fitBottom;
    shadowCamera.near = fitNear;
    shadowCamera.far = fitFar;
    shadowCamera.up.set(fitCameraUpX, fitCameraUpY, fitCameraUpZ);
    shadowCamera.updateProjectionMatrix();
    light.shadow.bias = fitBias;
    light.shadow.normalBias = fitNormalBias;
    light.shadow.radius = radius;
    const prevMapSize = prevMapSizeRef.current;
    const resizedSinceLastCommit = Boolean(
      prevMapSize
      && prevMapSize.light === light
      && (prevMapSize.width !== fitMapSize || prevMapSize.height !== fitMapSize),
    );
    if (resizedSinceLastCommit || light.shadow.mapSize.x !== fitMapSize || light.shadow.mapSize.y !== fitMapSize) {
      light.shadow.map?.dispose();
      light.shadow.map = null;
      light.shadow.mapPass?.dispose();
      light.shadow.mapPass = null;
      light.shadow.mapSize.set(fitMapSize, fitMapSize);
    }
    prevMapSizeRef.current = { light, width: fitMapSize, height: fitMapSize };
    light.shadow.needsUpdate = true;
    markStudioBg3dShadowMapDirty(gl);
  }, [
    castShadow,
    gl,
    fitPosX,
    fitPosY,
    fitPosZ,
    fitTargetX,
    fitTargetY,
    fitTargetZ,
    fitCameraUpX,
    fitCameraUpY,
    fitCameraUpZ,
    fitLeft,
    fitRight,
    fitTop,
    fitBottom,
    fitNear,
    fitFar,
    fitBias,
    fitNormalBias,
    fitMapSize,
    intensity,
    radius,
    target,
  ]);

  return (
    <Fragment>
      <primitive object={target} />
      <directionalLight
        ref={lightRef}
        castShadow={castShadow}
        color={color}
        intensity={intensity}
        position={stablePosition}
        target={target}
      />
    </Fragment>
  );
}
