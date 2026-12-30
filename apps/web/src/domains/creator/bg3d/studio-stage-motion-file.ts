import { sampleStudioVrmMotionPose, suggestStudioVrmMotionMoments } from "../vrm/studio-vrm-motion-moments";
import { parseStudioVrmaMotion } from "../vrm/studio-vrm-vrma-drop-import";
import { parseStudioBvhMotion } from "../vrm/studio-vrm-bvh-motion";
import { canvasDropNotice } from "../vrm/studio-vrm-canvas-drop-i18n";
import { buildStageMotionPose } from "./studio-stage-motion-pose";
import { sketchStageMotion } from "./studio-stage-motion-preview";

export async function readStageMotion(file: File) {
  const result = await (/\.bvh$/iu.test(file.name) ? parseStudioBvhMotion(file) : parseStudioVrmaMotion(file));
  if (!result.ok) return { ok: false, message: /\.vrma$/iu.test(file.name) ? canvasDropNotice(result.errorId) : null } as const;
  return {
    ok: true, clip: result.clip, build: buildStageMotionPose, sketch: sketchStageMotion,
    suggestions: suggestStudioVrmMotionMoments(result.clip), sample: sampleStudioVrmMotionPose,
  } as const;
}
