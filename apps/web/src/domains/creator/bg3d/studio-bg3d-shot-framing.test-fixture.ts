import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, applyStudioBg3dShot, normalizeStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, STUDIO_BG3D_THREE_WEBGL_CAPTURE_IMPLEMENTATION_V1 } from "./studio-bg3d-capture-adapter";
import { STUDIO_BG3D_SHOT_BATCH_LT_PIPELINE_V1, STUDIO_BG3D_SHOT_BATCH_PNG_ENCODING_V1, STUDIO_BG3D_SHOT_BATCH_PSD_ENCODING_V1,
  resolveStudioBg3dShotCaptureSize, type CreateStudioBg3dShotBatchPlanOptions, type StudioBg3dShotBatchCaptureOwner, type StudioBg3dShotBatchSourceShot } from "./studio-bg3d-shot-batch-plan";
import { STUDIO_BG3D_SHOT_FRAMING_PROFILE } from "./studio-bg3d-shot-framing-contract";
import { createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot } from "./studio-bg3d-capture-background";

export const FRAMING_OWNER: StudioBg3dShotBatchCaptureOwner = {
  framingProfileId: STUDIO_BG3D_SHOT_FRAMING_PROFILE,
  backend: "three-webgl", engineId: "three", engineRevision: "184",
  implementationRevision: STUDIO_BG3D_THREE_WEBGL_CAPTURE_IMPLEMENTATION_V1, graphicsApi: "webgl2",
  profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, sourceWidth: 1600, sourceHeight: 900,
  maxPixels: 8_388_608, maxEdge: 4096, deviceProfile: "desktop", textureScale: 1, lodBias: 0,
  ltPipelineId: STUDIO_BG3D_SHOT_BATCH_LT_PIPELINE_V1, pngEncodingId: STUDIO_BG3D_SHOT_BATCH_PNG_ENCODING_V1,
  psdEncodingId: STUDIO_BG3D_SHOT_BATCH_PSD_ENCODING_V1,
};

export function shotAspectDocument(aspects: readonly (number | null | undefined)[] = [1, 9 / 16, null]): StudioBg3dSceneDocument {
  return normalizeStudioBg3dSceneDocument({ ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    output: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output, exportAspectRatio: 16 / 9, line: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line, depthEnabled: false } },
    activeShotId: "shot-0", shots: aspects.map((aspect, i) => ({ id: `shot-${i}`, name: `컷 ${i + 1}`,
      output: { exportHeight: 640, ...(aspect === undefined ? {} : { exportAspectRatio: aspect }) } })),
  });
}

export function shotAspectPlanInput(document = shotAspectDocument(), owner = FRAMING_OWNER): CreateStudioBg3dShotBatchPlanOptions & { readonly shots: readonly StudioBg3dShotBatchSourceShot[] } {
  const sourceRevision = serializeStudioBg3dSceneDocument(document);
  if (!sourceRevision) throw new Error("정본 테스트 문서 직렬화 실패");
  const shots = document.shots ?? [];
  return { shots: shots.map(({ id, name }) => ({ id, name })), sourceRevision, passes: ["beauty"], exportHeight: "per-shot",
    scope: { durability: "memory", authUserId: "guest", workId: "work", pageId: "page", elementId: "element" },
    capture: { owner, shots: shots.map(shot => {
      const applied = applyStudioBg3dShot(document, shot.id);
      if (!applied) throw new Error("테스트 컷 적용 실패");
      const exportAspectRatio = owner.exportAspectRatio ?? applied.output.exportAspectRatio ?? null;
      const size = resolveStudioBg3dShotCaptureSize({ sourceWidth: owner.sourceWidth, sourceHeight: owner.sourceHeight,
        requestedHeight: applied.output.exportHeight, maxPixels: owner.maxPixels, maxEdge: owner.maxEdge, exportAspectRatio });
      if (!size) throw new Error("테스트 컷 해상도 계산 실패");
      return { shotId: shot.id, width: size.width, height: size.height, requestedHeight: applied.output.exportHeight, wasReduced: size.wasReduced,
        ...(owner.framingProfileId ? { exportAspectRatio } : {}), includeDepth: false, shadows: false, shadowMapSize: 0,
        background: studioBg3dCaptureBackgroundRequestFromSnapshot(createStudioBg3dCaptureBackgroundSnapshot({
          background: applied.background, transparent: applied.output.transparentBackground })) };
    }) },
  };
}
