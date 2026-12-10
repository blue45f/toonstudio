import type { StorySceneCue } from "./story-scene-cues";

export const STORY_PROMPT_MAX_CUTS = 60;
export const STORY_PROMPT_STYLE_LIMIT = 180;
export const STORY_PROMPT_NOTE_LIMIT = 500;

const framing = {
  ExtremeCloseUp: "extreme close-up", CloseUpShot: "close-up", BustShot: "bust shot",
  WaistShot: "waist-up shot", KneeShot: "knee-up shot", FullShot: "full-body shot", LongShot: "long shot",
};
const angle = {
  BirdEyesAngle: "bird's-eye view", HighAngle: "high angle", EyeLevelAngle: "eye level",
  LowAngle: "low angle", WormsEyeAngle: "worm's-eye view",
};
const direction = {
  Front: "front", FrontLeft: "front left", LeftSide: "left side", BackLeft: "rear left",
  Back: "back", BackRight: "rear right", RightSide: "right side", FrontRight: "front right",
};
const lens = { Telephoto: "telephoto", Standard: "standard", WideAngle: "wide-angle" };
const lighting = { Spot: "dramatic night lighting", Directional: "directional daylight", Ambient: "soft ambient light" };
const settings = { urban: "a city street with storefronts", interior: "an indoor school corridor" };
const pose = { dash: "running", talk: "speaking", stand: "standing" };
const face = { angry: "angry", sad: "sad", joy: "joyful", surprise: "surprised", focused: "focused" };

export interface StoryImagePrompt {
  readonly cut: number;
  readonly prompt: string;
}

export interface StoryPromptOptions {
  readonly commonStyle: string;
  readonly commonNotes: string;
  readonly cutNotes: Readonly<Record<number, string>>;
  /** 0부터 시작하는 선택 위치. 전체 범위에서는 null이다. */
  readonly selectedIndex: number | null;
}

const line = (value: string) => value.trim().replace(/\s+/gu, " ");

/** 연출 표의 항목만 조합한다. 원고·캐릭터 이름이나 저장 문서를 입력으로 사용하지 않는다. */
export function buildStoryImagePrompts(
  cues: readonly StorySceneCue[],
  { commonStyle, commonNotes, cutNotes, selectedIndex }: StoryPromptOptions,
): readonly StoryImagePrompt[] {
  if (cues.length < 1 || cues.length > STORY_PROMPT_MAX_CUTS) return [];
  const style = line(commonStyle) || "clean webtoon linework with cel shading";
  const shared = line(commonNotes);
  const result: StoryImagePrompt[] = [];
  for (const [index, cue] of cues.entries()) {
    if (selectedIndex !== null && selectedIndex !== index) continue;
    if (!Number.isInteger(cue.cast) || cue.cast < 1 || cue.cast > 4) return [];
    const prompt = [
      `A single webtoon panel. ${style}.`,
      `${cue.cast} ${cue.cast === 1 ? "character" : "characters"}, ${pose[cue.pose]}, ${face[cue.expression]} expression.`,
      `${framing[cue.shotSize]}, ${angle[cue.angle]}, viewed from the ${direction[cue.position]}, ${lens[cue.lens]} lens.`,
      `${settings[cue.backdrop]}, ${lighting[cue.light]}.`,
      "Keep character designs consistent. No lettering, captions or speech bubbles.",
      shared,
      line(cutNotes[index] ?? ""),
    ].filter(Boolean).join(" ");
    result.push({ cut: index + 1, prompt });
  }
  return result;
}
