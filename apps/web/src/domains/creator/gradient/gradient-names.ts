/** 그라데이션·그라디언트 맵 프리셋과 종류의 영어 짝. 한국어는 각 편집 표에서 온다. */
import type { GRADIENT_TYPES, GradientEnginePreset } from "../workspace/gradient-editing";
import type { GradientMapPreset } from "../workspace/gradient-map";

type Bilingual = (ko: string, en: string) => string;
type GradientTypeOption = (typeof GRADIENT_TYPES)[number];

const PRESETS_EN: Readonly<Record<string, { readonly label: string; readonly tip: string }>> = {
  "dawn-glow": { label: "Dawn glow", tip: "Dawn breaking from deep navy through purple to pale pink." },
  "blazing-sunset": { label: "Blazing sunset", tip: "A sunset burning through gold, orange, crimson, and deep purple." },
  "neon-sign": { label: "Neon sign", tip: "Cyberpunk neon running sideways from magenta through purple to cyan." },
  "gold-foil": { label: "Gold foil", tip: "Five steps of dark gold and highlights, for shiny metal lettering." },
  chrome: { label: "Chrome", tip: "Five silver reflections for smooth chrome. Good for sci-fi logos and sound effects." },
  "rainbow-pop": { label: "Rainbow pop", tip: "Red, yellow, green, blue, and purple running sideways." },
  "mint-soda": { label: "Mint soda", tip: "Cool soda falling diagonally (135°) from pale mint to teal." },
  "berry-milk": { label: "Strawberry milk", tip: "Three pale pinks melting diagonally (45°), for pastel romance." },
  "deep-sea": { label: "Deep sea", tip: "Sinks from bright teal in the center to deep navy at the edges." },
  spotlight: { label: "Spotlight", tip: "Stage lighting: a dazzling center that fades into the dark." },
  "cherry-glow": { label: "Cherry glow", tip: "A blush that turns from rosy in the center to plum at the edges." },
  "ink-wash": { label: "Ink wash", tip: "Ink on paper, spreading and darkening from the center." },
};

const MAP_PRESETS_EN: Readonly<Record<string, { readonly label: string; readonly tip: string }>> = {
  mono: { label: "Black and white", tip: "A plain black-and-white conversion that maps brightness from black to white." },
  sepia: { label: "Sepia", tip: "Classic sepia: deep brown darks and warm cream lights." },
  "teal-orange": { label: "Teal and orange", tip: "Blockbuster look: teal shadows, muted midtones, and orange highlights." },
  cyberpunk: { label: "Cyberpunk", tip: "Neon cyberpunk colors from purple to cyan to pink." },
  sunset: { label: "Sunset", tip: "Dusk burning from black through magenta and orange to yellow." },
  gold: { label: "Gold", tip: "Golden duotone: deep brown darks and shining gold lights." },
  "ice-blue": { label: "Ice blue", tip: "Cool icy colors from navy through sky blue to white." },
  "duotone-pink": { label: "Duotone pink", tip: "Pink duotone: deep magenta darks and soft pink lights." },
};

const TYPES_EN: Readonly<Record<GradientTypeOption["id"], string>> = { linear: "Linear", radial: "Radial" };

/** 화면 언어로 보여 줄 그라데이션 프리셋의 이름과 설명. */
export function gradientPresetCopy(bt: Bilingual, { id, label, tip }: GradientEnginePreset): { readonly label: string; readonly tip: string } {
  const english = PRESETS_EN[id];
  return english === undefined ? { label, tip } : { label: bt(label, english.label), tip: bt(tip, english.tip) };
}

/** 화면 언어로 보여 줄 그라디언트 맵 프리셋의 이름과 설명. */
export function gradientMapPresetCopy(bt: Bilingual, { id, label, tip }: GradientMapPreset): { readonly label: string; readonly tip: string } {
  const english = MAP_PRESETS_EN[id];
  return english === undefined ? { label, tip } : { label: bt(label, english.label), tip: bt(tip, english.tip) };
}

/** 화면 언어로 보여 줄 그라데이션 종류 이름. */
export function gradientTypeName(bt: Bilingual, { id, label }: GradientTypeOption): string {
  return bt(label, TYPES_EN[id]);
}
