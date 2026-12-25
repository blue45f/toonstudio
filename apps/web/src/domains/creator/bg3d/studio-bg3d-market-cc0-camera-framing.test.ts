import { describe, expect, it } from "vitest";

import {
  createDefaultStudioBg3dSceneDocument,
  normalizeStudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import {
  frameMarketCc0ModelSceneCameraIfDefault,
  STUDIO_MARKET_CC0_MODEL_NODE_ID,
} from "./studio-bg3d-market-cc0-camera-framing";

function marketCc0Scene(cameraOverride?: Partial<ReturnType<typeof createDefaultStudioBg3dSceneDocument>["camera"]>) {
  const base = createDefaultStudioBg3dSceneDocument();
  return normalizeStudioBg3dSceneDocument({
    ...base,
    camera: cameraOverride ? { ...base.camera, ...cameraOverride } : base.camera,
    attachments: [{
      id: "att-cc0-1",
      name: "prop.glb",
      mime: "model/gltf-binary",
      byteSize: 1024,
      hash: `sha256:${"a".repeat(64)}`,
      source: "local-library",
      rights: {
        status: "public-domain",
        commercialUse: true,
        attributionRequired: false,
        licenseName: "CC0 1.0",
        attribution: "Poly Haven",
      },
    }],
    nodes: [{
      id: STUDIO_MARKET_CC0_MODEL_NODE_ID,
      name: "CC0 모델",
      kind: "model",
      attachmentId: "att-cc0-1",
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      visible: true,
      locked: false,
      castsShadow: true,
      receivesShadow: true,
    }],
  });
}

function cameraDistance(camera: { readonly position: readonly [number, number, number]; readonly target: readonly [number, number, number] }): number {
  return Math.hypot(
    camera.position[0] - camera.target[0],
    camera.position[1] - camera.target[1],
    camera.position[2] - camera.target[2],
  );
}

describe("frameMarketCc0ModelSceneCameraIfDefault", () => {
  it("frames tiny CC0 props close-up and large architectural models pulled back automatically", () => {
    const scene = marketCc0Scene();
    const defaultDistance = cameraDistance(scene.camera);

    const tinyFramed = frameMarketCc0ModelSceneCameraIfDefault({
      document: scene,
      bounds: { min: [-0.06, 0, -0.06], max: [0.06, 0.12, 0.06] },
      viewportAspect: 16 / 9,
    });
    expect(tinyFramed).not.toBeNull();
    expect(cameraDistance(tinyFramed!)).toBeLessThan(defaultDistance * 0.25);

    const largeFramed = frameMarketCc0ModelSceneCameraIfDefault({
      document: scene,
      bounds: { min: [-9, 0, -6], max: [9, 12, 6] },
      viewportAspect: 16 / 9,
    });
    expect(largeFramed).not.toBeNull();
    expect(cameraDistance(largeFramed!)).toBeGreaterThan(defaultDistance * 2);
  });

  it("preserves a user-modified camera when reopening an already framed Market CC0 cut", () => {
    const customScene = marketCc0Scene({ position: [12, 5, 9], target: [1, 2, 0] });
    const framed = frameMarketCc0ModelSceneCameraIfDefault({
      document: customScene,
      bounds: { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] },
      viewportAspect: 16 / 9,
    });
    expect(framed).toBeNull();
  });
});
