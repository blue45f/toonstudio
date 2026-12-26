import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";

export async function dialogueActor(name: string, index: 0 | 1, poseId?: "chair-seated") {
  const entry = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-" + name);
  if (!entry?.defaultHeightMeters) throw new Error(name);
  const { root } = await loadStageMesh(entry.assetUrl);
  const joints = createStudioBg3dThreePoseController(root).joints;
  const x = poseId ? 0.73 : 0.65;
  const model = placeStudioBg3dImportedModel(
    createBgCustomModelInstance(entry.id, index), { root, joints }, undefined, {
      classification: "character", position: [index ? x : -x, 0, 0], heightMeters: entry.defaultHeightMeters,
      rotationYRadians: (index ? -1 : 1) * Math.PI * (poseId ? 0.42 : 0.5), relaxedPose: true,
      ...(poseId && { poseId, relaxedHands: true }),
    },
  );
  return { root, joints, model, contentHash: `sha256:${entry.sha256}` as const };
}
