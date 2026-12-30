import { ILLUSTRATED_STAGE_FILES, licensedPropFile } from "../contracts/studio-stage-licensed-models";
import { readStageShotActing, STAGE_HEAD, STAGE_NECK } from "../contracts/studio-stage-shot-acting";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import {
  createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dGlbAttachment, normalizeStudioBg3dSceneDocument,
  STUDIO_BG3D_GLB_MIME, type StudioBg3dModelAttachment, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { stageActingKeys } from "./studio-stage-framing-acting";

/** 같은 사람을 다른 의상·자세로 편집한 뒤에도 저장한 목·머리·얼굴만 구도에 맞춰야 한다. */
export function actingFixture(base = createDefaultStudioBg3dSceneDocument(), primitives: BgPrimitive[] = []) {
  const files = [ILLUSTRATED_STAGE_FILES.seoyun.mobile, ILLUSTRATED_STAGE_FILES["kyohan-ink"].desktop, licensedPropFile("meshy-prop-handheld-smartphone")];
  const attachments = new Map<string, StudioBg3dModelAttachment>(files.map((file, i) => {
    const item = normalizeStudioBg3dGlbAttachment({
      id: "attach-" + i, name: "source-" + i + ".glb", source: "local-library",
      byteSize: file.byteLength, hash: "sha256:" + file.sha256, mime: STUDIO_BG3D_GLB_MIME,
      rights: { status: "licensed", licenseName: "paid-api-commercial", commercialUse: true, attributionRequired: false },
    });
    if (!item) throw new Error("구도에 사용할 배역의 첨부가 올바르지 않아요.");
    return ["storage-" + i, item] as const;
  }));
  const joint = (jointKey: string, sign = 1) => ({ jointKey, rotationOffset: [0, sign * 0.6, 0, 0.8] as const });
  const saved: BgCustomModelInstance[] = ["first", "second"].map((id, i) => ({
    id, modelId: "storage-" + i, position: [i, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    ...(i === 0 && {
      pose: { enabled: true, weight: 1, joints: [joint(STAGE_NECK), joint(STAGE_HEAD)] },
      morph: { enabled: true, weight: 0.8, targets: [{ targetKey: "mesh-0:target-0", weightOffset: 0.7 }] },
    }),
  }));
  const current: BgCustomModelInstance[] = [
    {
      ...saved[0], position: [2, 0.06, 1], rotation: [0, 0.4, 0], scale: [1.1, 1.1, 1.1],
      bodyProportions: { headScale: 1.05, legRatio: 1, torsoRatio: 1, shoulderRatio: 1, armRatio: 1.06 },
      pose: { enabled: true, weight: 1, soleLift: 0.06, joints: [joint("skin-0:joint-1"), joint("skin-0:joint-18"), joint(STAGE_NECK, -1)] },
      morph: { enabled: true, weight: 1, targets: [{ targetKey: "mesh-0:target-2", weightOffset: 0.6 }] },
    },
    { ...saved[1], pose: { enabled: true, weight: 1, joints: [joint(STAGE_HEAD)] }, morph: saved[0].morph },
    { id: "phone", modelId: "storage-2", parentId: saved[0].id, locked: true, visible: true,
      handGrip: { side: "right", before: [joint("skin-0:joint-18")] },
      position: [0.17, 1.2, 0.32], rotation: [0.2, 0.3, 0], scale: [0.1, 0.1, 0.1] },
  ];
  const documentFor = (customModels: BgCustomModelInstance[], baseDocument: StudioBg3dSceneDocument = base) =>
    adaptStudioBg3dRuntimeToDocument({ primitives, customModels, baseDocument, attachmentByStorageModelId: attachments }).document;
  const acting = readStageShotActing(documentFor(saved), ["first", "second"]);
  if (!acting) throw new Error("저장할 두 인물을 식별하지 못했어요.");
  const source = documentFor(current);
  const shot = { id: "portrait", name: "두 사람", camera: { ...source.camera, fovDegrees: 32 }, acting };
  const document = normalizeStudioBg3dSceneDocument({ ...source, shots: [shot] });
  return { current, saved, source, acting, shot, document, documentFor, attachments, keys: stageActingKeys(acting) };
}
