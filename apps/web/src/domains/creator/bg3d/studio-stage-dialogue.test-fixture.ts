import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { findStudioStageActorCatalogEntry, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";

export async function dialogueActor(name: string | StudioStageActorCatalogEntry, index: 0 | 1, poseId?: "chair-seated") {
  const entry = typeof name === "string" ? findStudioStageActorCatalogEntry("ts-vrm-hero-v1-" + name) : name;
  if (!entry?.defaultHeightMeters) throw new Error(typeof name === "string" ? name : name.id);
  const { root } = await loadStageMesh(entry.assetUrl);
  const joints = createStudioBg3dThreePoseController(root).joints;
  const x = poseId ? 0.73 : 0.65;
  const contentHash = `sha256:${entry.sha256}` as const;
  const model = placeStudioBg3dImportedModel(
    createBgCustomModelInstance(entry.id, index), { root, joints, record: { contentHash } }, undefined, {
      classification: "character", position: [index ? x : -x, 0, 0], heightMeters: entry.defaultHeightMeters,
      rotationYRadians: (index ? -1 : 1) * Math.PI * (poseId ? 0.42 : 0.5), relaxedPose: true,
      ...(poseId && { poseId, relaxedHands: true }),
    },
  );
  return { root, joints, model, contentHash };
}
