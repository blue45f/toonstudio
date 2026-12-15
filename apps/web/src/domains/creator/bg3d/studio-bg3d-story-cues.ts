import type { StorySceneCue } from "../scene-3d/story-scene-cues";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { computeTdCameraCompositionTransform } from "../scene-3d/studio-3d-character-studio-suite";
import {
  buildStudioCharacterComposition, createStudioCharacterCompositionDraft, resolveStudioCharacterCamera,
} from "./studio-bg3d-character-composition";
import { buildParametricBackgroundKitbashPrimitives } from "./studio-bg3d-kitbash-character-modeler";
import type { StudioBg3dCameraSettings, StudioBg3dLightingSettings } from "./studio-bg3d-scene-document-types";

export function buildStoryCamera(cue: StorySceneCue): StudioBg3dCameraSettings {
  const camera = resolveStudioCharacterCamera(computeTdCameraCompositionTransform(cue));
  if (cue.cast === 1) return camera;
  // 여럿일 때 화면 중앙의 빈 공간만 확대하지 않도록 같은 시선 축에서 물러난다.
  const [x, y, z] = camera.position;
  const target = camera.target[1];
  const distance = Math.hypot(x, y - target, z);
  const halfWidth = 0.48 * (cue.cast - 1) + 0.44;
  const scale = Math.max(1, halfWidth / Math.tan(camera.fovDegrees * Math.PI / 360) / distance);
  return { ...camera, position: [x * scale, target + (y - target) * scale, z * scale] };
}

const expressionIntensity = {
  angry: [12, 35, 66], sad: [36, 72, 22], joy: [47, 56, 43], surprise: [100, 0, 100], focused: [0, 10, 0],
} as const;

export function buildStoryCast(cue: StorySceneCue): readonly BgPrimitive[] {
  const draft = createStudioCharacterCompositionDraft();
  const [brow, eyes, mouth] = expressionIntensity[cue.expression];
  const parts = buildStudioCharacterComposition({
    ...draft,
    model: { ...draft.model, pose: cue.pose === "dash" ? "action-dash" : "contrapposto-idle" },
    expression: {
      ...draft.expression, leftEyebrowIntensity: brow, rightEyebrowIntensity: brow,
      leftEyeIntensity: eyes, rightEyeIntensity: eyes, mouthIntensity: cue.pose === "talk" ? Math.max(30, mouth) : mouth,
    },
  });
  return Array.from({ length: cue.cast }, (_, index) => {
    const offset = (index - (cue.cast - 1) / 2) * 0.96;
    return parts.map((part): BgPrimitive => ({
      ...part, id: "actor-" + index + "-" + part.id,
      position: [part.position[0] + offset, part.position[1], part.position[2]],
    }));
  }).flat();
}

export function buildStoryBackdrop(cue: StorySceneCue): readonly BgPrimitive[] {
  const urban = cue.backdrop === "urban";
  const set = buildParametricBackgroundKitbashPrimitives({
    archetype: urban ? "korean-commercial-facade" : "modern-school-hallway-bay",
    bayCount: urban ? 5 : 3, floorCount: urban ? 2 : 1, detailDensity: "clean", bevelTrimAccent: true,
    paletteMood: cue.light === "Spot" ? "night-neon" : urban ? "daylight-warm" : "pastel-campus",
  });
  return set.primitives.map((part): BgPrimitive => ({
    ...part, position: [part.position[0], part.position[1], part.position[2] - 3.5],
  }));
}

// 정본 장면의 주광·보조광·환경광만 바꾸며 사용자의 HDRI는 보존한다.
export function buildStoryLighting(cue: StorySceneCue): Partial<StudioBg3dLightingSettings> {
  const dark = cue.light === "Spot";
  const soft = cue.light === "Ambient";
  return {
    ambientColor: dark ? "#899bc9" : "#fff7f0", ambientIntensity: dark ? 0.21 : soft ? 0.94 : 0.58,
    key: { color: dark ? "#fce6c8" : "#ffefd5", direction: [0, 0.8, 0.6], intensity: soft ? 0.68 : 1.65, castsShadow: !soft },
    fill: { color: "#dae8ff", direction: [-0.8, 0.6, 0], intensity: dark ? 0.12 : 0.44, castsShadow: false },
  };
}
