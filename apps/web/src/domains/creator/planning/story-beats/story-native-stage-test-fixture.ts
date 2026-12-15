import { encodePublishRasterPng } from "../../wasm64/publish-continuity-resilience/publish-raster-png";
import { createDefaultStudioBg3dSceneDocument } from "../../contracts/studio-bg3d-scene-document";
import { createStudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../../workspace/shared-3d-scene-bridge";
import { captureStoryNativeStage, createStoryNativeStageActor } from "./story-native-stage-capture";
import type { StudioBackground3DInsertResult } from "../../scene-3d/studio-3d-insert-contract";

export function storyNativeStageTestPng(seed = 1, width = 4, height = 3): string {
  const rgba = Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => index % 4 === 3 ? 128 + index % 128 : (index * 31 + seed * 53) % 256);
  const bytes = encodePublishRasterPng(rgba, width, height);
  return `data:image/png;base64,${btoa(Array.from(bytes, (value) => String.fromCharCode(value)).join(""))}`;
}

/** 정본·PNG 단위 검증용 데이터다. 실제 VRM 로딩과 WebGL 캡처 증거를 대신하지 않는다. */
export function storyNativeStageTestInput() {
  const scope = { owner: "test-owner", projectId: "test-project", cutId: "test-cut" };
  const actor = (ordinal: number) => createStoryNativeStageActor(`source-${ordinal}`, `배우 ${ordinal}`, {
    pngDataUrl: storyNativeStageTestPng(ordinal), width: 4, height: 3,
    scene: createStudioVrmSceneDocument({ source: "attachment", hash: `sha256:${String(ordinal).repeat(64)}`, byteSize: 1024, mime: "model/vrm", name: `배우 ${ordinal}` }),
  });
  const actors = [actor(1), actor(2)] as const;
  const session = createStudioShared3dSceneSession(actors);
  const result: StudioBackground3DInsertResult = {
    kind: "separated", width: 4, height: 3, compositePngDataUrl: storyNativeStageTestPng(3),
    layers: [{ role: "color", pngDataUrl: storyNativeStageTestPng(3), width: 4, height: 3 }],
    perspectiveGuides: [], bg3dScene: createDefaultStudioBg3dSceneDocument(),
    linkedCharacterCapture: { kind: "full-fidelity-linked-vrm-capture", elementIds: actors.map(({ elementId }) => elementId),
      stagePlacements: session.characters.map((source, index) => ({ elementId: source.elementId, expectedRuntimeKey: source.runtimeKey,
        transform: { position: [index === 0 ? -0.6 : 0.6, index === 0 ? 0.47 : 0.55, 0], rotationY: index === 0 ? 0.2 : -0.2 } })) },
  };
  return { scope, actors, result, captureId: "1a2b3c4d-1111-4111-8111-111111111111", createdAtIso: "2026-12-10T00:00:00.000Z" };
}

export function storyNativeStageTestSnapshot() { return captureStoryNativeStage(storyNativeStageTestInput()); }
