import { useThree } from "@react-three/fiber";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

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
  const invalidate = useThree((state) => state.invalidate);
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
    light.shadow.mapSize.set(fitMapSize, fitMapSize);
    light.shadow.needsUpdate = true;
  }, [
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
        shadow-bias={fit.bias}
        shadow-camera-bottom={fit.bottom}
        shadow-camera-far={fit.far}
        shadow-camera-left={fit.left}
        shadow-camera-near={fit.near}
        shadow-camera-right={fit.right}
        shadow-camera-top={fit.top}
        shadow-normalBias={fit.normalBias}
        shadow-radius={radius}
        shadow-mapSize-height={fit.mapSize}
        shadow-mapSize-width={fit.mapSize}
      />
    </Fragment>
  );
}
