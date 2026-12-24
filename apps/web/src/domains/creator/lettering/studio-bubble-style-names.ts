/** 말풍선 분위기 스와치와 외곽선 스타일의 영어 짝. 한국어는 각 표에서 온다. */
import type { BUBBLE_OUTLINE_STYLE_OPTIONS } from "./studio-bubble-outline-style";
import type { BubbleStylePreset } from "./studio-bubble-style-presets";

type Bilingual = (ko: string, en: string) => string;
type OutlineOption = (typeof BUBBLE_OUTLINE_STYLE_OPTIONS)[number];

const PRESETS_EN: Readonly<Record<string, { readonly label: string; readonly description: string }>> = {
  classic_white: { label: "Plain white", description: "The usual webtoon balloon" },
  classic_black: { label: "Inner voice", description: "Dark moods and monologues" },
  warm_cream: { label: "Warm cream", description: "Cozy days and quiet talks" },
  pastel_pink: { label: "Blush pink", description: "Heart-fluttering romance" },
  action_red: { label: "Rage red", description: "Anger, clashes, and shouting" },
  horror_purple: { label: "Horror purple", description: "Eerie horror and mystery" },
  cyber_cyan: { label: "Neon cyan", description: "Sci-fi, machines, and status windows" },
  phone_green: { label: "Messenger", description: "Looks like a chat app" },
  narration_box: { label: "Narration box", description: "Captions for scene, time, and place" },
  deadpan_sarcasm: { label: "Deadpan", description: "Sarcasm and dry reactions" },
  flashback_memory: { label: "Flashback", description: "Faint, hazy memories" },
  hushed_whisper: { label: "Whisper", description: "Soft whispers in the ear" },
  mecha_transmission: { label: "Phone · radio", description: "Stiff voices from phones, radios, and machines" },
  trembling_fear: { label: "Panic · fear", description: "Shaky, frightened, urgent lines" },
};

const OUTLINES_EN: Readonly<Record<OutlineOption["id"], { readonly label: string; readonly tip: string }>> = {
  smooth: { label: "Smooth", tip: "The default vector outline, with a clean digital finish." },
  rough: { label: "Rough pen", tip: "A slightly rough outline, as if pressed with an ink pen." },
  wobbly: { label: "Hand-drawn", tip: "A wavy outline, as if drawn slowly by hand." },
};

/** 화면 언어로 보여 줄 분위기 스와치의 이름과 설명. */
export function studioBubbleStyleCopy(bt: Bilingual, { id, label, description }: BubbleStylePreset): { readonly label: string; readonly description: string } {
  const english = PRESETS_EN[id];
  return english === undefined ? { label, description } : { label: bt(label, english.label), description: bt(description, english.description) };
}

/** 화면 언어로 보여 줄 외곽선 스타일의 이름과 설명. */
export function studioBubbleOutlineCopy(bt: Bilingual, { id, label, tip }: OutlineOption): { readonly label: string; readonly tip: string } {
  return { label: bt(label, OUTLINES_EN[id].label), tip: bt(tip, OUTLINES_EN[id].tip) };
}
