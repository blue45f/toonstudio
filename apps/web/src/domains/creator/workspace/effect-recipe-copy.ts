/** 효과 레시피·분류·부하의 영어 짝. 한국어는 레시피 표에서 온다. */
import type { StudioEffectCostTier, StudioEffectRecipe, StudioEffectRecipeCategory } from "./effects-workspace";

type Bilingual = (ko: string, en: string) => string;
type RecipeCopy = Pick<StudioEffectRecipe, "title" | "description" | "tags">;

const RECIPES_EN: Readonly<Record<string, RecipeCopy>> = {
  "scan-rescue": { title: "Scan repair", description: "Reduces JPEG blocks and paper noise, then tidies the ink edges.", tags: ["scan", "repair", "noise", "line art"] },
  "crisp-ink": { title: "Crisp ink", description: "Cleans up light and dark and strengthens thin lines, so line art stays readable when it's small.", tags: ["ink", "line art", "pen lines", "sharp"] },
  "photo-webtoon-soft": { title: "Photo to soft webtoon", description: "Simplifies areas while keeping color edges, then lightly brings back the outlines.", tags: ["photo", "webtoon", "background", "cel shading"] },
  "cel-color-pop": { title: "Cel color pop", description: "Slightly fewer tones with more midtone contrast and saturation, so cuts are easy to read.", tags: ["cel shading", "saturation", "pop", "anime"] },
  "cinematic-panel": { title: "Cinematic cut", description: "Combines an S curve, teal shadows, warm highlights, and fine film grain.", tags: ["cinematic", "grading", "movie", "film"] },
  "night-neon": { title: "Night neon", description: "Adds glowing outlines and slight color fringing over cool tones, for night scenes.", tags: ["night", "neon", "glow", "city"] },
  "dream-bloom": { title: "Dreamy flashback", description: "Very soft edges and a warm glow, for flashback cuts.", tags: ["flashback", "dream", "bloom", "romance"] },
  "dramatic-rays": { title: "Dramatic rays", description: "Layers light rays you can aim with a soft glow, to pull the eye in.", tags: ["rays", "light", "backlight", "drama"] },
  "focus-pull": { title: "Focus on a character", description: "Keeps the subject in the middle sharp and softly blurs everything around it.", tags: ["character", "focus", "depth", "bokeh"] },
  "speed-impact": { title: "Speed and impact", description: "Uses motion blur and slight color fringing to show the direction of the action.", tags: ["action", "speed", "impact", "motion"] },
  "glitch-panel": { title: "Digital glitch", description: "Layers gentle waves, RGB noise, and color fringing, for system errors or uneasy scenes.", tags: ["glitch", "error", "cyber", "distortion"] },
  "mono-screentone": { title: "Black-and-white screentone", description: "Cleans up grays and levels, then adds one-color dots for a printed manuscript look.", tags: ["black and white", "screentone", "dots", "manga"] },
  "retro-print": { title: "Retro color print", description: "Layers fewer tones, CMYK dots, and worn film, like a vintage magazine.", tags: ["retro", "CMYK", "print", "vintage"] },
  "photocopy-zine": { title: "Photocopied zine", description: "High-contrast copier texture, light dither, and grain, for a rough self-published look.", tags: ["photocopy", "zine", "punk", "dither"] },
  "watercolor-paper": { title: "Watercolor paper", description: "Bleeding color, granulation, and paper texture with fine print grain on top.", tags: ["watercolor", "paper", "granulation", "illustration"] },
};

const CATEGORIES_EN: Readonly<Record<StudioEffectRecipeCategory, string>> = {
  restore: "Repair", "line-art": "Line art", color: "Color", light: "Light · focus", motion: "Motion · distortion", print: "Print · tone", stylize: "Texture · style",
};

const TIERS_EN: Readonly<Record<StudioEffectCostTier, string>> = { light: "Light", balanced: "Medium", heavy: "Heavy" };

/** 화면 언어로 보여 줄 레시피의 이름·설명·검색 태그. */
export function studioEffectRecipeCopy(bt: Bilingual, { id, title, description, tags }: StudioEffectRecipe): RecipeCopy {
  const english = RECIPES_EN[id];
  if (english === undefined) return { title, description, tags };
  return {
    title: bt(title, english.title),
    description: bt(description, english.description),
    tags: english.tags.map((tag, index) => bt(tags[index] ?? tag, tag)),
  };
}

export function studioEffectRecipeCategoryName(bt: Bilingual, category: StudioEffectRecipeCategory, label: string): string {
  return bt(label, CATEGORIES_EN[category]);
}

export function studioEffectCostTierName(bt: Bilingual, tier: StudioEffectCostTier, label: string): string {
  return bt(label, TIERS_EN[tier]);
}

/** 영어로 찾아도 레시피가 나오게 검색 글에 더하는 말. */
export function studioEffectRecipeEnglishWords({ id, category }: StudioEffectRecipe): string {
  const english = RECIPES_EN[id];
  return [english?.title, english?.description, ...(english?.tags ?? []), CATEGORIES_EN[category]].join(" ");
}
