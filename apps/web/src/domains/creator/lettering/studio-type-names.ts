/** 글꼴·글자 효과·곡선 글자가 보여 주는 이름과 도움말의 영어 짝. 한국어는 각 표에서 온다. */
import type { BrandKitFontOption } from "../workspace/brand-kit";
import type { TEXT_FX_PRESETS } from "./studio-text-effects";
import type { TEXT_PATH_SHAPES, TextPathPreset } from "./studio-text-path";

type Bilingual = (ko: string, en: string) => string;
type Copy = { readonly label: string; readonly tip: string };

const FONTS_EN: Readonly<Record<string, string>> = {
  "Pretendard, sans-serif": "Sans",
  "'Nanum Myeongjo', serif": "Serif",
  "'Jua', sans-serif": "Round comic",
  "'Black Han Sans', sans-serif": "Title · heavy",
  "'Gaegu', cursive": "Handwriting",
  "'Nanum Pen Script', cursive": "Pen",
  "'Gamja Flower', cursive": "Cute",
  "'Yeon Sung', cursive": "Brush · old style",
  "'East Sea Dokdo', cursive": "Rage · horror",
};

const EFFECTS_EN: Readonly<Record<string, Copy>> = {
  plain: { label: "Default", tip: "Removes text effects and keeps the current text color." },
  "outline-bold": { label: "Bold outline", tip: "White text with a black outline that stands out on any background." },
  impact: { label: "Impact", tip: "Red text with a black outline and shadow, for hard-hitting sound effects." },
  scream: { label: "Scream", tip: "Bold text with a strong outline, for a scream that bursts out." },
  whisper: { label: "Whisper", tip: "Pale gray text with a faint shadow, for quiet lines." },
  horror: { label: "Horror", tip: "Black text with a bleeding, blood-red shadow, for a chilling mood." },
  metal: { label: "Metal", tip: "A light-to-dark gray gradient that looks like metal." },
  neon: { label: "Neon", tip: "Bright text with a wide glow in the same color, like a neon sign." },
  "cartoon-sfx": { label: "Cartoon SFX", tip: "Yellow text with a thick black outline, for bouncy cartoon sound effects." },
  rainbow: { label: "Rainbow gradient", tip: "A rainbow gradient from purple to red, for a bright accent." },
  sunset: { label: "Sunset gradient", tip: "A sunset gradient from orange to pink." },
  ice: { label: "Ice", tip: "A sky-blue gradient with a white outline, for freezing sound effects." },
  flame: { label: "Flame", tip: "A burning gradient from red to yellow, for fiery sound effects." },
  "shadow-pop": { label: "Pop shadow", tip: "A black shadow set well off the text, so it lifts away from the background." },
  punch: { label: "Punch", tip: "Bold text with a big outline and a heavy shadow, for a solid hit." },
  vintage: { label: "Vintage", tip: "Sepia text with a brown outline, like old printed type." },
};

const PATH_SHAPES_EN: Readonly<Record<(typeof TEXT_PATH_SHAPES)[number]["id"], string>> = {
  none: "Straight",
  arcUp: "Arch ▲",
  arcDown: "Arch ▼",
  wave: "Wave",
  circleUp: "Circle top",
  circleDown: "Circle bottom",
};

const PATH_PRESETS_EN: Readonly<Record<string, Copy>> = {
  straight: { label: "Straight", tip: "A plain, level line. Turns the path effect off." },
  arch: { label: "Arch", tip: "Lifts the text into a rounded arch." },
  "arch-deep": { label: "Deep arch", tip: "Bends as far as it goes, into a steep rainbow arch." },
  valley: { label: "Valley", tip: "Lets the text sag into a valley." },
  wave: { label: "Wave", tip: "Runs the text along a wave with one dip and one crest." },
  "circle-up": { label: "Circle top", tip: "Wraps the text around the top of a large circle." },
};

/** 화면 언어로 보여 줄 기본 글꼴 이름. */
export function studioBaseFontName(bt: Bilingual, { label, value }: BrandKitFontOption): string {
  const english = FONTS_EN[value];
  return english === undefined ? label : bt(label, english);
}

/** 화면 언어로 보여 줄 글자 효과의 이름과 도움말. */
export function studioTextFxCopy(bt: Bilingual, { id, label, tip }: (typeof TEXT_FX_PRESETS)[number]): Copy {
  const english = EFFECTS_EN[id];
  return english === undefined ? { label, tip } : { label: bt(label, english.label), tip: bt(tip, english.tip) };
}

/** 화면 언어로 보여 줄 곡선 글자의 모양 이름. */
export function studioTextPathShapeName(bt: Bilingual, { id, label }: (typeof TEXT_PATH_SHAPES)[number]): string {
  return bt(label, PATH_SHAPES_EN[id]);
}

/** 화면 언어로 보여 줄 곡선 글자 프리셋의 이름과 도움말. */
export function studioTextPathPresetCopy(bt: Bilingual, { id, label, tip }: TextPathPreset): Copy {
  const english = PATH_PRESETS_EN[id];
  return english === undefined ? { label, tip } : { label: bt(label, english.label), tip: bt(tip, english.tip) };
}
