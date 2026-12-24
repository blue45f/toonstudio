/** 채우기 무늬의 영어 이름과 설명. 한국어는 `STUDIO_PATTERNS`에서 온다. */
import type { StudioPatternDef, StudioPatternId } from "./pattern-fill";

const PATTERNS_EN: Readonly<Record<StudioPatternId, readonly [label: string, tip: string]>> = {
  dots: ["Dots", "Staggered dots. A basic pattern for backgrounds and clothes."],
  stripes: ["Stripes", "Even horizontal stripes, like a T-shirt or an awning."],
  diagonal: ["Diagonals", "Parallel 45° lines for speed or hatched shading."],
  grid: ["Grid", "Thin crossing lines, like a notebook or a tiled floor."],
  herringbone: ["Herringbone", "A staggered V weave, like a coat or a wooden floor."],
  raindrops: ["Raindrops", "Round drops for rainy scenes or fresh backgrounds."],
  stars: ["Stars", "Small five-pointed stars for night skies or sparkle."],
  hearts: ["Hearts", "Round hearts for romance and fluttery moments."],
  sand: ["Sand", "Scattered grains of different sizes, for sand or a rough surface."],
  crosshatch: ["Crosshatch", "Hatching at 45° and 135° for ink shading."],
  triangles: ["Triangles", "Rows of triangles for geometric posters or mountain shapes."],
  checker: ["Checks", "A checkerboard for flags or a pixel look."],
  polka: ["Big dots", "Large polka dots with room between them, for pop art or retro backgrounds."],
  "vertical-stripes": ["Vertical stripes", "Long vertical stripes for wallpaper, clothes, or speedy backgrounds."],
  waves: ["Waves", "Soft curves for water, wind, or calm feelings."],
  scallops: ["Scallops", "Overlapping arcs for waves or fantasy clothes."],
  bricks: ["Bricks", "Staggered brick joints for buildings, alleys, or industrial backgrounds."],
  honeycomb: ["Honeycomb", "Six-sided cells for sci-fi screens or tech scenes."],
  diamonds: ["Diamonds", "Repeating argyle diamonds for fashion or retro posters."],
  confetti: ["Confetti", "Scattered scraps for parties and celebrations."],
  sparkles: ["Twinkles", "Four-pointed sparkles of different sizes, for magic or highlights."],
  clouds: ["Clouds", "Small repeating clouds for skies or dreams."],
  lightning: ["Lightning", "Small zigzag bolts for action, anger, or energy."],
  "speed-lines": ["Speed lines", "Horizontal lines of different lengths for movement or tension."],
};

export function patternCopy(bt: (ko: string, en: string) => string, { id, label, tip }: StudioPatternDef): { readonly label: string; readonly tip: string } {
  return { label: bt(label, PATTERNS_EN[id][0]), tip: bt(tip, PATTERNS_EN[id][1]) };
}

/** 영어로도 찾게 검색 글에 더하는 이름과 설명. */
export function patternEnglishText(id: StudioPatternId): string {
  return PATTERNS_EN[id].join(" ");
}
