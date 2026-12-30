import {
  AVATAR_FORGE_HAIR_STYLE_RECIPES, AVATAR_FORGE_PRESETS, createAvatarForgeState, sanitizeAvatarForgeState,
  type AvatarForgeHairParams, type AvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { addStudioVrmCustomExpression, countStudioVrmEditedExpressions, type StudioVrmExpressionAuthoring } from "./studio-vrm-generate-expressions";
import { FACE_SHAPE_PRESETS, type StudioFaceShape } from "./studio-vrm-face-shapes";
import { STUDIO_VRM_PROPORTION_PRESETS } from "./studio-vrm-proportion-core";
import type { StudioWebtoonStyleId, WebtoonEyes } from "./studio-vrm-webtoon-face";

export type StudioWebtoonOptions = {
  readonly style?: StudioWebtoonStyleId | "classic";
  readonly scale?: string;
  readonly face?: StudioFaceShape;
  readonly eyes?: WebtoonEyes;
  readonly iris?: string;
};

const actionCast = new Set(["action-pony", "hero-crop", "wolf-rebel", "ink-twin", "pixie-sport", "androgynous-crop"]);
const eyeShapes: Readonly<Record<string, WebtoonEyes>> = {
  "soft-bob": "downturned", "action-pony": "upturned", "pop-twin": "round", "elegant-bun": "narrow",
  "androgynous-crop": "downturned", "silver-senior": "narrow", "fiery-long": "upturned",
  "mint-bob": "round", "gold-pony": "almond", "ink-twin": "upturned", "sakura-bun": "downturned",
  "hero-crop": "narrow", "wave-diva": "upturned", "braid-scholar": "downturned", "twin-braid-village": "round",
  "wolf-rebel": "narrow", "halfup-idol": "round", "pixie-sport": "almond",
};
const irisPalette: Readonly<Record<string, string>> = {
  "natural-short": "#965742", "soft-bob": "#a5714f", "romance-long": "#b481be",
  "action-pony": "#5391ac", "pop-twin": "#cb7b95", "elegant-bun": "#8c6250",
  "androgynous-crop": "#728599", "silver-senior": "#87a4ac", "fiery-long": "#c47845",
  "mint-bob": "#876c73", "gold-pony": "#976347", "ink-twin": "#756173",
  "sakura-bun": "#be7278", "hero-crop": "#818a92", "wave-diva": "#b97961",
  "braid-scholar": "#868a55", "twin-braid-village": "#ab753f", "hime-noble": "#996598",
  "wolf-rebel": "#b5674e", "halfup-idol": "#639c92", "pixie-sport": "#518997",
};
const castHair: Readonly<Record<string, Partial<AvatarForgeHairParams>>> = {
  "mint-bob": { bangStyle: "full", fringe: 0.62, length: 0.73, volume: 1.08, strandWidth: 1.22 },
  "gold-pony": { bangStyle: "side-swept", tailHeight: 1, fringe: 0.5, wave: 0.24, curl: 0.3 },
  "ink-twin": { bangStyle: "split", tailHeight: 0.29, fringe: 0.69, strandWidth: 0.84, wave: 0.21 },
  "pop-twin": { bangStyle: "blunt", tailHeight: 0.86, fringe: 0.47 },
  "sakura-bun": { bangStyle: "curtain", fringe: 0.54 },
  "romance-long": { bangStyle: "curtain", fringe: 0.8 },
  "fiery-long": { bangStyle: "side-swept", fringe: 0.52, wave: 0.28 },
};

export function recommendedWebtoonStyle(id?: string): StudioWebtoonStyleId {
  return id && actionCast.has(id) ? "kr-webtoon-action" : "kr-webtoon-romance";
}

/** Only style untouched preset hair. Section edits, custom colours and sway always win. */
function portraitHair(hair: AvatarForgeHairParams, id: string | undefined) {
  const original = AVATAR_FORGE_PRESETS.find((preset) => preset.id === id)?.state.hair;
  if (!original || !id || hair.style !== original.style) return hair;
  const recipe = AVATAR_FORGE_HAIR_STYLE_RECIPES[hair.style];
  const details: Partial<AvatarForgeHairParams> = {
    ...(recipe?.bangStyle ? { bangStyle: recipe.bangStyle } : {}),
    ...(recipe?.tailHeight !== undefined ? { tailHeight: recipe.tailHeight } : {}),
    ...castHair[id],
  };
  const keys = Object.keys(details) as (keyof AvatarForgeHairParams)[];
  return keys.every((key) => original[key] === hair[key]) ? { ...hair, ...details } : hair;
}

export function studioWebtoonCharacter(state: AvatarForgeState, options: StudioWebtoonOptions) {
  const { presetId } = state;
  const style = options.style ?? recommendedWebtoonStyle(presetId);
  const small = style === "sd-chibi";
  const scale = options.scale ?? (small ? "sd-chibi-3" : undefined);
  const face = options.face ?? (small ? "chibi" : undefined);
  const proportions = STUDIO_VRM_PROPORTION_PRESETS.find((entry) => entry.id === scale)?.proportions;
  const shape = FACE_SHAPE_PRESETS.find((entry) => entry.id === face)?.face;
  const hair = style === "classic" ? state.hair : portraitHair(state.hair, presetId);
  return {
    state: sanitizeAvatarForgeState({
      ...state, hair, face: shape ?? state.face,
      proportions: proportions ? { ...proportions, bodyShape: state.proportions.bodyShape } : state.proportions,
    }),
    webtoonStyle: style === "classic" ? undefined : style,
    webtoonEyes: style === "classic" ? undefined : options.eyes ?? eyeShapes[presetId ?? ""] ?? "almond",
    webtoonIris: style === "classic" ? undefined : options.iris ?? irisPalette[presetId ?? ""] ?? "#955f4d",
  };
}

function webtoonReactions() {
  let expressions: StudioVrmExpressionAuthoring | undefined;
  for (const template of ["strained", "aching", "deadpan", "fuming"] as const) {
    expressions = addStudioVrmCustomExpression(expressions, template).authoring;
  }
  return expressions;
}

const reactions = webtoonReactions();

/** Seed only the new-character drawer. A removed or renamed expression stays that way. */
export function createWebtoonCharacterDraft(presetId: string): AvatarForgeState {
  return withAvatarForgeVrmAuthoring(createAvatarForgeState(presetId), { expressions: reactions });
}

export function editedWebtoonExpressions(expressions?: StudioVrmExpressionAuthoring) {
  const custom = expressions?.custom?.filter((entry) => {
    const original = reactions?.custom?.find((candidate) => candidate.name === entry.name);
    return !original || JSON.stringify(original) !== JSON.stringify(entry);
  });
  return countStudioVrmEditedExpressions({ ...expressions, custom });
}
