/**
 * 합성 모드 이름·설명의 영어 짝.
 *
 * 한국어 이름표가 «곱하기 (Multiply)»처럼 업계 이름을 괄호에 함께 적고, 영어 화면은 그 업계 이름만 쓴다.
 */
import { studioLayerBlendModeLabel } from "../studio-blend-preview";

import type { StudioBlendModeGroupId } from "../studio-blend-preview";

type Bilingual = (ko: string, en: string) => string;

const GROUPS_EN: Readonly<Record<StudioBlendModeGroupId, string>> = {
  normal: "Basic",
  darken: "Darker · shadows",
  lighten: "Lighter · glow",
  contrast: "Contrast · mood",
  component: "Color only",
};

const MODES_EN: Readonly<Record<string, { readonly name: string; readonly tip: string }>> = {
  "source-over": { name: "Normal", tip: "Covers the layer below as it is." },
  multiply: { name: "Multiply", tip: "White disappears and colors get darker. Good for shadows and line art." },
  screen: { name: "Screen", tip: "Black disappears and colors get softly lighter." },
  overlay: { name: "Overlay", tip: "Light areas get lighter and dark areas darker, for more depth." },
  darken: { name: "Darken", tip: "Keeps the darker of the two colors." },
  lighten: { name: "Lighten", tip: "Keeps the lighter of the two colors." },
  "color-dodge": { name: "Color Dodge", tip: "Burns bright, like strong backlight or a highlight." },
  lighter: { name: "Add (Glow)", tip: "Adds dazzling light. Good for glow, fire, and magic." },
  "color-burn": { name: "Color Burn", tip: "Presses colors down, deep and heavy." },
  "hard-light": { name: "Hard Light", tip: "Crisp contrast, as if lit by a strong spotlight." },
  "soft-light": { name: "Soft Light", tip: "Natural contrast, like soft indirect light." },
  difference: { name: "Difference", tip: "Inverts where the colors differ, for an unusual effect." },
  exclusion: { name: "Exclusion", tip: "Inverts colors more softly than Difference." },
  hue: { name: "Hue", tip: "Keeps the light and dark below and changes only the hue." },
  saturation: { name: "Saturation", tip: "Keeps the brightness and hue below and changes only how vivid it is." },
  color: { name: "Color", tip: "The usual choice for coloring over grayscale shading." },
  luminosity: { name: "Luminosity", tip: "Keeps the colors below and covers only light and dark." },
  "linear-dodge": { name: "Linear Dodge", tip: "Adds both colors together for a bright, neon-like glow." },
  "linear-burn": { name: "Linear Burn", tip: "Darker and stronger than Multiply, for deep shadows." },
  "vivid-light": { name: "Vivid Light", tip: "Pushes contrast to the limit: darker darks, brighter lights." },
  "linear-light": { name: "Linear Light", tip: "Pushes light and dark apart from the midtones, strong and sharp." },
  "pin-light": { name: "Pin Light", tip: "Leaves midtones alone and covers only very dark or bright colors. Good for noise and texture." },
  "hard-mix": { name: "Hard Mix", tip: "Drops the midtones: bold, poster-like primaries, black, and white." },
  "darker-color": { name: "Darker Color", tip: "Keeps whichever color is darker, without mixing them." },
  "lighter-color": { name: "Lighter Color", tip: "Keeps whichever color is lighter, without mixing them." },
  subtract: { name: "Subtract", tip: "Takes this color's light out of the picture below, for a dark, contrasty look." },
  divide: { name: "Divide", tip: "Cancels out a similar tint or lighting and brightens what's below." },
  marker: { name: "Marker", tip: "Colors mix as in Normal, but opacity never goes past the stronger of the two." },
};

/** 화면 언어로 보여 줄 합성 모드 이름. 모르는 모드는 받은 이름 그대로다. */
export function studioBlendModeName(bt: Bilingual, mode: string, label = studioLayerBlendModeLabel(mode)): string {
  const english = MODES_EN[mode];
  return english === undefined ? label : bt(label, english.name);
}

/** 화면 언어로 보여 줄 합성 모드 설명. */
export function studioBlendModeTip(bt: Bilingual, mode: string, tip: string): string {
  const english = MODES_EN[mode];
  return english === undefined ? tip : bt(tip, english.tip);
}

/** 화면 언어로 보여 줄 합성 모드 묶음 이름. */
export function studioBlendModeGroupName(bt: Bilingual, { id, label }: { readonly id: StudioBlendModeGroupId; readonly label: string }): string {
  return bt(label, GROUPS_EN[id]);
}
