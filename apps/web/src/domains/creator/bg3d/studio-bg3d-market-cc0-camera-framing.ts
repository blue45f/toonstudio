import type * as THREE from "three";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import {
  fitStudioBg3dCameraToBounds,
  type FitStudioBg3dCameraToBoundsInput,
} from "./studio-bg3d-camera-framing";
import type {
  StudioBg3dCameraSettings,
  StudioBg3dSceneDocument,
  StudioBg3dVec3,
} from "./studio-bg3d-scene-document-types";

export const STUDIO_MARKET_CC0_MODEL_NODE_ID = "market-cc0-model" as const;

function vec3Close(left: StudioBg3dVec3, right: StudioBg3dVec3): boolean {
  return Math.abs(left[0] - right[0]) <= 1e-4
    && Math.abs(left[1] - right[1]) <= 1e-4
    && Math.abs(left[2] - right[2]) <= 1e-4;
}

export function isDefaultUnframedStudioBg3dCamera(
  camera: StudioBg3dCameraSettings,
): boolean {
  const baseline = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;
  return camera.projection === baseline.projection
    && Math.abs(camera.fovDegrees - baseline.fovDegrees) <= 1e-4
    && Math.abs((camera.zoom ?? 1) - (baseline.zoom ?? 1)) <= 1e-4
    && vec3Close(camera.position, baseline.position)
    && vec3Close(camera.target, baseline.target);
}

export function frameMarketCc0ModelSceneCameraIfDefault(input: {
  readonly document: StudioBg3dSceneDocument;
  readonly modelRoot?: THREE.Object3D | null;
  readonly bounds?: FitStudioBg3dCameraToBoundsInput["bounds"] | null;
  readonly viewportAspect?: number;
  readonly orthographicFrustumAtZoomOne?: FitStudioBg3dCameraToBoundsInput["orthographicFrustumAtZoomOne"];
}): StudioBg3dCameraSettings | null {
  const { document } = input;
  if (document.nodes.length !== 1) return null;
  const soleNode = document.nodes[0];
  if (!soleNode || soleNode.id !== STUDIO_MARKET_CC0_MODEL_NODE_ID || soleNode.kind !== "model") {
    return null;
  }
  if (!isDefaultUnframedStudioBg3dCamera(document.camera)) return null;
  const rawBounds = input.bounds
    ?? (input.modelRoot
      ? readStudioBg3dObjectWorldBounds(input.modelRoot, { visibleOnly: true })
        ?? readStudioBg3dObjectWorldBounds(input.modelRoot)
      : null);
  if (!rawBounds) return null;
  const [px, py, pz] = soleNode.transform.position;
  const [sx, sy, sz] = soleNode.transform.scale;
  const minX = Math.min(rawBounds.min[0] * sx, rawBounds.max[0] * sx) + px;
  const maxX = Math.max(rawBounds.min[0] * sx, rawBounds.max[0] * sx) + px;
  const minY = Math.min(rawBounds.min[1] * sy, rawBounds.max[1] * sy) + py;
  const maxY = Math.max(rawBounds.min[1] * sy, rawBounds.max[1] * sy) + py;
  const minZ = Math.min(rawBounds.min[2] * sz, rawBounds.max[2] * sz) + pz;
  const maxZ = Math.max(rawBounds.min[2] * sz, rawBounds.max[2] * sz) + pz;
  const bounds: FitStudioBg3dCameraToBoundsInput["bounds"] = {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
  const viewportAspect =
    typeof input.viewportAspect === "number"
    && Number.isFinite(input.viewportAspect)
    && input.viewportAspect > 0
      ? input.viewportAspect
      : document.output.exportAspectRatio ?? 16 / 9;
  return fitStudioBg3dCameraToBounds({
    camera: document.camera,
    bounds,
    viewportAspect,
    exportAspectRatio: document.output.exportAspectRatio,
    ...(input.orthographicFrustumAtZoomOne
      ? { orthographicFrustumAtZoomOne: input.orthographicFrustumAtZoomOne }
      : {}),
  });
}
