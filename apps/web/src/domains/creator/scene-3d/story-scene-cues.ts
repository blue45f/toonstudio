import type { TgLinkedTdCutSpec } from "../ai/story-cut-splitter-suite";

// v1은 서로 다른 탭 사이에서 연출 값만 전달한다. 항목 순서는 저장 형식의 일부다.
const shots = ["ExtremeCloseUp", "CloseUpShot", "BustShot", "WaistShot", "KneeShot", "FullShot", "LongShot"] as const;
const angles = ["BirdEyesAngle", "HighAngle", "EyeLevelAngle", "LowAngle", "WormsEyeAngle"] as const;
const positions = ["Front", "FrontLeft", "LeftSide", "BackLeft", "Back", "BackRight", "RightSide", "FrontRight"] as const;
const lenses = ["Telephoto", "Standard", "WideAngle"] as const;
const lights = ["Spot", "Directional", "Ambient"] as const;
const backdrops = ["urban", "interior"] as const;
const poses = ["dash", "talk", "stand"] as const;
const faces = ["angry", "sad", "joy", "surprise", "focused"] as const;
const prefix = "#story-cues-v1=";
const maxCuts = 60;
const stride = 9;

export interface StorySceneCue {
  readonly shotSize: typeof shots[number];
  readonly angle: typeof angles[number];
  readonly position: typeof positions[number];
  readonly lens: typeof lenses[number];
  readonly light: typeof lights[number];
  readonly backdrop: typeof backdrops[number];
  readonly pose: typeof poses[number];
  readonly expression: typeof faces[number];
  readonly cast: number;
}

/** 원고·사용자 ID·인물명·프롬프트를 URL, storage, 서버에 담지 않는다. */
export function storySceneHref(cuts: readonly TgLinkedTdCutSpec[]): string | null {
  if (!cuts.length || cuts.length > maxCuts) return null;
  let data = "";
  for (const [index, cut] of cuts.entries()) {
    if (cut.cutNumber !== index + 1 || !cut.storyboardContent.trim()) return null;
    const digits = [
      shots.indexOf(cut.cameraShotSize), angles.indexOf(cut.cameraAngle),
      positions.indexOf(cut.cameraPosition), lenses.indexOf(cut.cameraLens),
      lights.indexOf(cut.lightingPreset), backdrops.indexOf(cut.backgroundPreset === "citadel-plaza-3d" ? "urban" : "interior"),
      poses.indexOf(cut.recommendedPose === "action-sprint-slash" ? "dash" : cut.recommendedPose === "standing-dramatic-talk" ? "talk" : "stand"),
      faces.indexOf(cut.recommendedExpression === "rage-furious" ? "angry"
        : cut.recommendedExpression === "cry-grief" ? "sad"
        : cut.recommendedExpression === "joy-radiant" ? "joy"
        : cut.recommendedExpression === "shock-aghast" ? "surprise" : "focused"),
      Math.min(4, Math.max(1, cut.characterNames.length)),
    ];
    if (digits.some((n) => n < 0)) return null;
    data += digits.join("");
  }
  return "/studio/bg3d" + prefix + data;
}

export function parseStorySceneHash(hash: string): readonly StorySceneCue[] | null {
  if (!hash.startsWith(prefix) || hash.length > prefix.length + stride * maxCuts) return null;
  const data = hash.slice(prefix.length);
  if (!data || data.length % stride || /[^0-9]/u.test(data)) return null;
  const result: StorySceneCue[] = [];
  for (let i = 0; i < data.length; i += stride) {
    const shotSize = shots[Number(data[i])];
    const angle = angles[Number(data[i + 1])];
    const position = positions[Number(data[i + 2])];
    const lens = lenses[Number(data[i + 3])];
    const light = lights[Number(data[i + 4])];
    const backdrop = backdrops[Number(data[i + 5])];
    const pose = poses[Number(data[i + 6])];
    const expression = faces[Number(data[i + 7])];
    const cast = Number(data[i + 8]);
    if (!shotSize || !angle || !position || !lens || !light || !backdrop || !pose || !expression || cast < 1 || cast > 4) return null;
    result.push({ shotSize, angle, position, lens, light, backdrop, pose, expression, cast });
  }
  return result;
}

export function readStorySceneCues(): readonly StorySceneCue[] | null {
  return typeof window === "undefined" ? null : parseStorySceneHash(window.location.hash);
}
