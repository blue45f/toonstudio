/** 톤 커브의 채널·프리셋과 히스토그램 채널의 영어 짝. 한국어는 곡선 표에서 온다. */
import type { CurvePreset, ToneChannel } from "./curves";

type Bilingual = (ko: string, en: string) => string;
type NameAndTip = { readonly label: string; readonly tip: string };

const CHANNEL_TIPS_EN: Readonly<Record<ToneChannel, string>> = {
  master: "Changes red, green, and blue together.",
  r: "Changes only the red channel.",
  g: "Changes only the green channel.",
  b: "Changes only the blue channel.",
};

const HISTOGRAM_EN = { luma: "Brightness", r: "Red", g: "Green", b: "Blue" } as const;

const CURVES_EN: Readonly<Record<string, NameAndTip>> = {
  linear: { label: "Default", tip: "A straight line with no change." },
  "contrast-s": { label: "Contrast S", tip: "Darker darks and lighter lights, with an S-shaped curve." },
  "fade-s": { label: "Reverse S", tip: "Flattens the midtones for soft, low contrast." },
  brighten: { label: "Brighten", tip: "Lifts the midtones to brighten everything." },
  darken: { label: "Darken", tip: "Lowers the midtones for a calm, heavy look." },
  "film-fade": { label: "Film fade", tip: "Lifts blacks and lowers whites like faded film, with a gentle S curve." },
  "hard-contrast": { label: "Strong contrast", tip: "A deeper S curve for strong, inky contrast." },
  negative: { label: "Negative", tip: "Flips light and dark, like a film negative." },
  "bright-highlight": { label: "Bright highlights", tip: "Keeps the darks and lifts only the light areas." },
};

/** 화면 언어로 보여 줄 채널 설명. 채널 이름(RGB·R·G·B)은 두 언어가 같다. */
export function toneChannelTip(bt: Bilingual, { id, tip }: { readonly id: ToneChannel; readonly tip: string }): string {
  return bt(tip, CHANNEL_TIPS_EN[id]);
}

export function histogramChannelName(bt: Bilingual, channel: keyof typeof HISTOGRAM_EN, label: string): string {
  return bt(label, HISTOGRAM_EN[channel]);
}

/** 화면 언어로 보여 줄 곡선 프리셋의 이름과 설명. */
export function curvePresetCopy(bt: Bilingual, { id, label, tip }: CurvePreset): NameAndTip {
  const english = CURVES_EN[id];
  return english === undefined ? { label, tip } : { label: bt(label, english.label), tip: bt(tip, english.tip) };
}
