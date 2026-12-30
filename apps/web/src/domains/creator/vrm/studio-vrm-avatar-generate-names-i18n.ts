/**
 * "새 VRM 캐릭터" 구역이 데이터 표에서 가져와 보여 주는 이름의 ko/en 사전.
 *
 * 한국어 정본은 각 데이터 파일의 `label`·`hint`이고 여기서는 id로만 잇는다.
 */
import { AVATAR_FORGE_PRESETS } from "./studio-vrm-avatar-forge";
import {
  STUDIO_VRM_AVATAR_PERMISSION_OPTIONS,
  STUDIO_VRM_COMMERCIAL_USAGE_OPTIONS,
  STUDIO_VRM_MODIFICATION_OPTIONS,
  STUDIO_VRM_USAGE_FLAG_OPTIONS,
  STUDIO_VRM_USAGE_PRESETS,
  type StudioVrmUsageConditions,
  type StudioVrmUsagePresetId,
} from "./studio-vrm-generate-export-meta";
import {
  STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES,
  STUDIO_VRM_EDITABLE_EXPRESSION_PRESETS,
  STUDIO_VRM_EXPRESSION_PARAM_KEYS,
  STUDIO_VRM_EXPRESSION_PARAMS,
  STUDIO_VRM_EXPRESSION_PARTS,
  studioVrmCustomExpressionDisplayName,
  type StudioVrmCustomExpression,
  type StudioVrmCustomExpressionTemplateId,
  type StudioVrmEditableExpressionPreset,
  type StudioVrmExpressionParamKey,
  type StudioVrmExpressionPart,
} from "./studio-vrm-generate-expressions";
import {
  STUDIO_VRM_HAIR_SWAY_BONES,
  STUDIO_VRM_HAIR_SWAY_GROUPS,
  STUDIO_VRM_HAIR_SWAY_LIMITS,
  STUDIO_VRM_HAIR_SWAY_PARAM_KEYS,
  STUDIO_VRM_HAIR_SWAY_PRESETS,
  type StudioVrmHairSwayGroupId,
  type StudioVrmHairSwayParamKey,
  type StudioVrmHairSwayPresetId,
} from "./studio-vrm-generate-hair-sway";
import { STUDIO_VRM_SKIRT_LIMITS, type StudioVrmSkirtParamKey } from "./studio-vrm-generate-outfit";
import { resolveStudioVrmGeneratePresetLabel } from "./studio-vrm-generate-recipe";
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

type WithHint = readonly [label: string, hint: string];
type UsageFlag = (typeof STUDIO_VRM_USAGE_FLAG_OPTIONS)[number]["id"];

const CUSTOM_STYLE_ID = "custom";
const SKIRT_PARAM_KEYS = ["length", "flare"] as const satisfies readonly StudioVrmSkirtParamKey[];

const STYLES_EN: Readonly<Record<string, string>> = {
  "natural-short": "Natural short",
  "soft-bob": "Soft bob",
  "romance-long": "Romance long",
  "action-pony": "Action ponytail",
  "pop-twin": "Pop twintails",
  "elegant-bun": "Elegant bun",
  "androgynous-crop": "Androgynous",
  "silver-senior": "Silver senior",
  "fiery-long": "Fiery long",
  "mint-bob": "Mint bob",
  "gold-pony": "Golden ponytail",
  "ink-twin": "Ink twintails",
  "sakura-bun": "Cherry blossom bun",
  "hero-crop": "Hero crop",
  "wave-diva": "Wavy diva",
  "braid-scholar": "Braided scholar",
  "twin-braid-village": "Twin braids",
  "hime-noble": "Hime noble",
  "wolf-rebel": "Wolf rebel",
  "halfup-idol": "Half-up idol",
  "pixie-sport": "Sporty pixie",
  [CUSTOM_STYLE_ID]: "Custom character",
};

const PERMISSIONS_EN: Readonly<Record<StudioVrmUsageConditions["avatarPermission"], string>> = {
  onlyAuthor: "Author only",
  onlySeparatelyLicensedPerson: "People with separate permission",
  everyone: "Everyone",
};
const COMMERCIAL_EN: Readonly<Record<StudioVrmUsageConditions["commercialUsage"], string>> = {
  personalNonProfit: "Personal non-profit use only",
  personalProfit: "Personal for-profit use allowed",
  corporation: "Commercial use by corporations and organizations allowed",
};
const MODIFICATIONS_EN: Readonly<Record<StudioVrmUsageConditions["modification"], string>> = {
  prohibited: "Modification prohibited",
  allowModification: "Modification allowed",
  allowModificationRedistribution: "Modification and redistribution of modified versions allowed",
};
const FLAGS_EN: Readonly<Record<UsageFlag, string>> = {
  allowRedistribution: "Allow redistribution of the original",
  allowExcessivelyViolentUsage: "Allow use in excessively violent content",
  allowExcessivelySexualUsage: "Allow use in excessively sexual content",
  allowPoliticalOrReligiousUsage: "Allow political or religious purposes",
  allowAntisocialOrHateUsage: "Allow antisocial or hateful purposes",
};
const USAGES_EN: Readonly<Record<StudioVrmUsagePresetId, WithHint>> = {
  "author-only": ["Author only", "A character used only in my work (default)"],
  collaborators: ["Collaborators allowed", "Permitted assistants and co-authors can also use it in paid works"],
  community: ["Anyone, non-profit", "Anyone can use it for fan art and non-profit creations, credit required"],
  open: ["Free use", "Commercial use, redistribution, and modification allowed, credit not required"],
};

const EXPRESSIONS_EN: Readonly<Record<StudioVrmEditableExpressionPreset, string>> = {
  happy: "Happy",
  angry: "Angry",
  sad: "Sad",
  relaxed: "Relaxed",
  surprised: "Surprised",
  aa: "Mouth A",
  ih: "Mouth I",
  ou: "Mouth U",
  ee: "Mouth E",
  oh: "Mouth O",
};
const TEMPLATES_EN: Readonly<Record<StudioVrmCustomExpressionTemplateId, WithHint>> = {
  mine: ["My expression", "Build it yourself from neutral"],
  wink: ["Wink", "Left eye closed with a smile"],
  jitome: ["Half-lidded", "Unimpressed, half-closed eyes"],
  smug: ["Smug", "Narrowed eyes and a smirk"],
  pout: ["Pout", "Pursed lips and a frown"],
  shock: ["Shock", "Wide eyes and an open mouth"],
  determined: ["Determined", "Lowered brows and a closed mouth"],
  teary: ["Teary", "Drooping brows and a twisted mouth"],
  sleepy: ["Sleepy", "Heavy eyelids"],
  strained: ["Forced smile", "A smile with downturned brows"],
  aching: ["Choked up", "Wide eyes and a quivering lip"],
  deadpan: ["Deadpan", "Half-closed eyes and tight lips"],
  fuming: ["Flare up", "Flaring eyes and an open mouth"],
  laugh: ["Big laugh", "Eyes shut in a big laugh"],
};
const PARTS_EN: Readonly<Record<StudioVrmExpressionPart, string>> = { brow: "Brows", eye: "Eyes", mouth: "Mouth" };
const EXPRESSION_PARAMS_EN: Readonly<Record<StudioVrmExpressionParamKey, readonly [label: string, low: string, high: string]>> = {
  browRaise: ["brow height", "Lower", "Raise"],
  browAngle: ["brow angle", "Droop", "Slant up"],
  eyeClose: ["eye closing", "More open", "Closed"],
  eyeSmile: ["smiling eyes", "None", "Crescent"],
  eyeWiden: ["eye widening", "Default", "Wide-eyed"],
  irisSize: ["iris size", "Small", "Large"],
  mouthOpen: ["mouth opening", "Closed", "Wide open"],
  mouthWidth: ["mouth width", "Pursed", "Wide"],
  mouthCurve: ["mouth corners", "Down", "Up"],
};

const SWAY_GROUPS_EN: Readonly<Record<StudioVrmHairSwayGroupId, string>> = {
  bang: "Bangs",
  side: "Side hair",
  back: "Back hair",
  tail: "Tails and braids",
  ahoge: "Stray strand",
};
const SWAY_PRESETS_EN: Readonly<Record<StudioVrmHairSwayPresetId, WithHint>> = {
  auto: ["Auto", "Default sway for each strand length"],
  still: ["Nearly still", "Keeps hair neat in still shots"],
  calm: ["Calm", "Heavy hair that follows slowly"],
  bouncy: ["Bouncy", "Light, lively movement"],
  heavy: ["Heavy", "Hangs down like long straight hair"],
};
const SWAY_PARAMS_EN: Readonly<Record<StudioVrmHairSwayParamKey | "bones", WithHint>> = {
  stiffness: ["stiffness", "Higher values return to the original shape faster"],
  gravity: ["droop", "Higher values hang lower"],
  drag: ["air resistance", "Higher values settle faster"],
  hitRadius: ["collision radius", "Higher values keep more distance from the head and body"],
  bones: ["bone count", "Number of joints that bend. More joints bend more softly, and fewer stay straighter. Droop at rest stays similar."],
};
const SKIRT_PARAMS_EN: Readonly<Record<StudioVrmSkirtParamKey, WithHint>> = {
  length: ["Skirt length", "0% ends just below the hips, 100% at mid-thigh."],
  flare: ["Flare", "Higher values spread the hem wider."],
};

type HintedNameId =
  | `usage.${StudioVrmUsagePresetId}`
  | `template.${StudioVrmCustomExpressionTemplateId}`
  | `swayPreset.${StudioVrmHairSwayPresetId}`
  | `swayParam.${StudioVrmHairSwayParamKey | "bones"}`
  | `skirt.${StudioVrmSkirtParamKey}`;
export type StudioVrmAvatarGenerateNameId =
  | `style.${string}`
  | `permission.${StudioVrmUsageConditions["avatarPermission"]}`
  | `commercial.${StudioVrmUsageConditions["commercialUsage"]}`
  | `modification.${StudioVrmUsageConditions["modification"]}`
  | `flag.${UsageFlag}`
  | `expression.${StudioVrmEditableExpressionPreset}`
  | `part.${StudioVrmExpressionPart}`
  | `param.${StudioVrmExpressionParamKey}`
  | `param.${StudioVrmExpressionParamKey}.${"low" | "high"}`
  | `swayGroup.${StudioVrmHairSwayGroupId}`
  | HintedNameId
  | `${HintedNameId}.hint`;
type Names = Readonly<Record<StudioVrmAvatarGenerateNameId, string>>;
type LabelRow = { readonly id: string; readonly label: string; readonly hint?: string };

const koRows = (kind: string, rows: readonly LabelRow[]) => rows.flatMap(({ id, label, hint }) => [
  [`${kind}.${id}`, label],
  ...(hint === undefined ? [] : [[`${kind}.${id}.hint`, hint]]),
]);
const enNames = (kind: string, names: Readonly<Record<string, string>>) =>
  Object.entries(names).map(([id, name]) => [`${kind}.${id}`, name]);
const enHinted = (kind: string, names: Readonly<Record<string, WithHint>>) =>
  Object.entries(names).flatMap(([id, [label, hint]]) => [[`${kind}.${id}`, label], [`${kind}.${id}.hint`, hint]]);

const { useText: useAvatarGenerateNames } = defineStudioVrmTexts("studio.vrmAvatarGenerateNames.", Object.fromEntries([
  ...koRows("style", [
    ...AVATAR_FORGE_PRESETS.map(({ id, label }) => ({ id, label })),
    { id: CUSTOM_STYLE_ID, label: resolveStudioVrmGeneratePresetLabel(null) },
  ]),
  ...koRows("permission", STUDIO_VRM_AVATAR_PERMISSION_OPTIONS),
  ...koRows("commercial", STUDIO_VRM_COMMERCIAL_USAGE_OPTIONS),
  ...koRows("modification", STUDIO_VRM_MODIFICATION_OPTIONS),
  ...koRows("flag", STUDIO_VRM_USAGE_FLAG_OPTIONS),
  ...koRows("usage", STUDIO_VRM_USAGE_PRESETS),
  ...koRows("expression", STUDIO_VRM_EDITABLE_EXPRESSION_PRESETS.map(({ name, label }) => ({ id: name, label }))),
  ...koRows("template", STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES),
  ...koRows("part", STUDIO_VRM_EXPRESSION_PARTS),
  ...STUDIO_VRM_EXPRESSION_PARAM_KEYS.flatMap((id) => {
    const { label, lowHint, highHint } = STUDIO_VRM_EXPRESSION_PARAMS[id];
    return [[`param.${id}`, label], [`param.${id}.low`, lowHint], [`param.${id}.high`, highHint]];
  }),
  ...koRows("swayGroup", STUDIO_VRM_HAIR_SWAY_GROUPS),
  ...koRows("swayPreset", STUDIO_VRM_HAIR_SWAY_PRESETS),
  ...koRows("swayParam", [
    ...STUDIO_VRM_HAIR_SWAY_PARAM_KEYS.map((id) => ({ id, ...STUDIO_VRM_HAIR_SWAY_LIMITS[id] })),
    { id: "bones", ...STUDIO_VRM_HAIR_SWAY_BONES },
  ]),
  ...koRows("skirt", SKIRT_PARAM_KEYS.map((id) => ({ id, ...STUDIO_VRM_SKIRT_LIMITS[id] }))),
]) as Names, Object.fromEntries([
  ...enNames("style", STYLES_EN),
  ...enNames("permission", PERMISSIONS_EN),
  ...enNames("commercial", COMMERCIAL_EN),
  ...enNames("modification", MODIFICATIONS_EN),
  ...enNames("flag", FLAGS_EN),
  ...enHinted("usage", USAGES_EN),
  ...enNames("expression", EXPRESSIONS_EN),
  ...enHinted("template", TEMPLATES_EN),
  ...enNames("part", PARTS_EN),
  ...Object.entries(EXPRESSION_PARAMS_EN).flatMap(([id, [label, low, high]]) => [
    [`param.${id}`, label], [`param.${id}.low`, low], [`param.${id}.high`, high],
  ]),
  ...enNames("swayGroup", SWAY_GROUPS_EN),
  ...enHinted("swayPreset", SWAY_PRESETS_EN),
  ...enHinted("swayParam", SWAY_PARAMS_EN),
  ...enHinted("skirt", SKIRT_PARAMS_EN),
]) as Names);

export { useAvatarGenerateNames };
type NameText = ReturnType<typeof useAvatarGenerateNames>;

/** 생성 레시피의 스타일 이름. 고른 스타일이 없거나 모르는 스타일이면 레시피와 같이 "커스텀 캐릭터"다. */
export function avatarGenerateStyleName(names: NameText, presetId: string | null): string {
  const known = AVATAR_FORGE_PRESETS.some((preset) => preset.id === presetId);
  return names(`style.${known ? presetId : CUSTOM_STYLE_ID}`);
}

/** 커스텀 표정 이름. 작가가 지은 이름은 그대로 두고, 템플릿에서 만든 이름(번호 포함)만 고른 언어로 바꾼다. */
export function avatarGenerateCustomExpressionName(
  names: NameText,
  entry: Pick<StudioVrmCustomExpression, "name" | "template">,
): string {
  const canonical = studioVrmCustomExpressionDisplayName(entry);
  const template = STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES.find(({ id }) => id === entry.template);
  if (canonical === entry.name || !template) return canonical;
  return `${names(`template.${template.id}`)}${canonical.slice(template.label.length)}`;
}
