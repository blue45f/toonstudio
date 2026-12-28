import { Euler, Vector3, type Object3D } from "three";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import { isFiniteStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { frameStudioBg3dPlacedEnvironmentCamera } from "./studio-bg3d-environment-camera";
import { canSelectStudioBg3dBundledAsset, getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { captureStudioBg3dOpeningCamera, type StudioBg3dOpeningCameraHost } from "./studio-bg3d-opening-camera";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";

export function captureStudioBg3dOpeningProp(h: StudioBg3dOpeningCameraHost, id: string) {
  const asset = getStudioBg3dEnvironmentAsset(id);
  if (asset?.kind !== "prop" || asset.id !== id || !canSelectStudioBg3dBundledAsset(id)) return null;
  const readCamera = captureStudioBg3dOpeningCamera(h);
  if (!readCamera) return null;
  return (host: StudioBg3dOpeningCameraHost, preview: StudioBg3dPlacementPreviewAsset, model: BgCustomModelInstance,
    root: Object3D | undefined, attachment: Pick<StudioBg3dModelAttachment, "source" | "hash" | "byteSize">) => {
    if (!root || model.modelId !== id || preview.modelId !== id || attachment.source !== "bundled"
      || attachment.hash !== asset.sha256 || attachment.byteSize !== asset.byteSize) return null;
    const opening = readCamera(host);
    if (!opening) return null;
    const { frame, crop } = opening;

    // 고스트는 이미 미터 환산을 마쳤다. 배치 중 조절한 배율만 더하고, 소품과 함께 구도를
    // 회전시켜 대각선으로 놓아도 축 정렬 경계의 빈 모서리 때문에 멀어지지 않게 한다.
    const camera = frameStudioBg3dPlacedEnvironmentCamera(asset.camera, frame.view, {
      position: [0, 0, 0], rotation: [0, 0, 0], scale: model.scale,
    }, root);
    if (!camera) return null;
    const [x, y, z] = preview.localInsertionPoint;
    const [w, height, depth] = preview.size;
    const scale = new Vector3(...model.scale).divide(new Vector3(...(preview.instanceScale ?? [1, 1, 1])));
    const local = fitStudioBg3dCameraToBounds({
      camera, viewportAspect: frame.viewportAspect, exportAspectRatio: crop, minimumRadius: 0.02,
      bounds: {
        min: new Vector3(x - w / 2, y, z - depth / 2).multiply(scale).toArray(),
        max: new Vector3(x + w / 2, y + height, z + depth / 2).multiply(scale).toArray(),
      },
    });
    if (!local) return null;
    const rotation = new Euler(...model.rotation);
    const origin = new Vector3(...model.position);
    const world = (point: readonly [number, number, number]) => new Vector3(...point).applyEuler(rotation).add(origin).toArray();
    const after = {
      ...local, position: world(local.position), target: world(local.target),
      up: new Vector3(...(local.up ?? [0, 1, 0])).applyEuler(rotation).toArray(),
    };
    return isFiniteStudioBg3dNavigationView(after) ? { before: host.physicsRuntimeSourceRef.current.document.camera, after } : null;
  };
}
