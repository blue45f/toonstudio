import type { StudioBg3dShotBatchPublicRenderPlan } from "./studio-bg3d-shot-batch";

export function freezePublicRenderPlan(
  plan: StudioBg3dShotBatchPublicRenderPlan,
): StudioBg3dShotBatchPublicRenderPlan {
  Object.freeze(plan.implementation);
  Object.freeze(plan.captureProfile);
  Object.freeze(plan.artifactProfiles);
  Object.freeze(plan.artifactRequests);
  Object.freeze(plan.passes);
  for (const shot of plan.shots) {
    Object.freeze(shot.capture.background);
    Object.freeze(shot.capture);
    for (const file of shot.files) Object.freeze(file);
    Object.freeze(shot.files);
    Object.freeze(shot);
  }
  Object.freeze(plan.shots);
  return Object.freeze(plan);
}
