/**
 * 캐릭터 탭의 단계 이름과 표정 탭의 ko/en 사전.
 *
 * 단계 · 표정 · 표정 조합 이름의 한국어 정본은 각 데이터 표의 `label`·`tone`이고, 여기서는 id로 영어를 짝지운다.
 */
import { EXPRESSION_PRESETS, type StudioExpressionPreset } from "../studio-pose-presets";

import {
  STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES,
  studioVrmCustomExpressionLabel,
  type StudioVrmCustomExpressionTemplateId,
} from "./studio-vrm-generate-expressions";
import { defineStudioVrmTexts } from "./studio-vrm-i18n";
import {
  CHARACTER_PANEL_SECTIONS,
  EXPRESSION_LABELS,
  NEUTRAL_EXPRESSION_ACTION,
  type CharacterPanelSection,
  type ExpressionAction,
} from "./studio-vrm-poser-catalogs";

export const { useText: useFaceText } = defineStudioVrmTexts("studio.vrmFace.", {
  sections: "캐릭터 빌더 단계",
  eyeLandmarkEstimate: "눈 랜드마크 기반 모델 추정",
  modelBoundsEstimate: "모델 경계 기반 추정",
  proportionClamped: "{target}두신 목표를 이 모델의 안전 범위에서 {achieved}두신까지 적용했어요.",
  title: "표정",
  presets: "원클릭 표정 조합 ({count})",
  presetPreview: "{name} 표정 미리보기",
  mixTitle: "표정 세부 조절 (Blendshape Mix)",
  mixHint: "각 표정 슬라이더를 조절하여 여러 표정을 믹스해 보세요.",
  categoryEmotion: "감정",
  categoryEye: "눈/시선",
  categoryMouth: "입모양",
  categoryCustom: "기타/커스텀",
  toggle: "{name} 켜기/끄기",
  strength: "{name} 표정 강도",
  resetMix: "표정 믹스 초기화",
  emptyCategory: "이 카테고리에 해당하는 표정이 없어요.",
}, {
  sections: "Character builder steps",
  eyeLandmarkEstimate: "Eye landmark estimate",
  modelBoundsEstimate: "Model bounds estimate",
  proportionClamped: "This model’s safe range limits the {target}-head target to {achieved} heads.",
  title: "Expression",
  presets: "One-click expressions ({count})",
  presetPreview: "{name} expression preview",
  mixTitle: "Fine-tune expressions (blendshape mix)",
  mixHint: "Move the sliders to blend several expressions.",
  categoryEmotion: "Emotion",
  categoryEye: "Eyes/gaze",
  categoryMouth: "Mouth",
  categoryCustom: "Other/custom",
  toggle: "{name} on/off",
  strength: "{name} expression strength",
  resetMix: "Reset expression mix",
  emptyCategory: "No expressions belong to this category.",
});

const SECTIONS_EN: Readonly<Record<CharacterPanelSection, string>> = {
  library: "Model",
  forge: "Sculpt",
  appearance: "Body & color",
  wardrobe: "Outfit",
  surface: "Surface",
};

const EXPRESSIONS_EN: Readonly<Record<string, string>> = {
  neutral: "Reset",
  happy: "Happy",
  angry: "Angry",
  sad: "Sad",
  relaxed: "Relaxed",
  surprised: "Surprised",
  blink: "Eyes closed",
  blinkLeft: "Left eye closed",
  blinkRight: "Right eye closed",
  aa: "Mouth A",
  ih: "Mouth I",
  ou: "Mouth U",
  ee: "Mouth E",
  oh: "Mouth O",
  lookUp: "Look up",
  lookDown: "Look down",
  lookLeft: "Look left",
  lookRight: "Look right",
};

const CUSTOM_EXPRESSIONS_EN: Readonly<Record<StudioVrmCustomExpressionTemplateId, string>> = {
  mine: "My expression",
  wink: "Wink",
  jitome: "Half-lidded",
  smug: "Smug",
  pout: "Pout",
  shock: "Shock",
  determined: "Determined",
  teary: "Teary",
  sleepy: "Sleepy",
  strained: "Forced smile",
  aching: "Choked up",
  deadpan: "Deadpan",
  fuming: "Flare up",
  laugh: "Big laugh",
};

const TONES_KO = {
  neutral: NEUTRAL_EXPRESSION_ACTION.tone,
  basic: "기본",
  eye: "눈",
  mouth: "입모양",
  gaze: "시선",
  custom: "커스텀",
  expression: "표정",
};
const TONES_EN: Readonly<Record<keyof typeof TONES_KO, string>> = {
  neutral: "Neutral",
  basic: "Basic",
  eye: "Eyes",
  mouth: "Mouth",
  gaze: "Gaze",
  custom: "Custom",
  expression: "Expression",
};
const toneIdByValue = new Map(Object.entries(TONES_KO).map(([id, value]) => [value, id]));

const PRESETS_EN: Readonly<Record<string, readonly [name: string, mood: string]>> = {
  xf_joy: ["Joy", "Bright smile"],
  xf_grin: ["Big grin", "Smiling eyes and a wide grin"],
  xf_sad: ["Sadness", "Downcast face"],
  xf_tears: ["Tears", "About to cry"],
  xf_angry: ["Anger", "Stern and angry"],
  xf_grudge: ["Annoyed", "Smiling but angry"],
  xf_surprised: ["Surprise", "Shaken eyes"],
  xf_blank: ["Blank", "Spaced-out face"],
  xf_shy: ["Shy", "Looking away"],
  xf_wink: ["Wink", "One eye closed"],
  xf_sleepy: ["Sleepy", "Half-closed eyes"],
  xf_neutral: ["Neutral", "Resets the expression"],
  xf_determined: ["Resolve", "Burning determination"],
  xf_pout: ["Sulky", "Pouting lips"],
  xf_smirk: ["Smirk", "Full of confidence"],
  xf_awe: ["Awe", "Open-mouthed wonder"],
  xf_evil: ["Wicked", "Sly and scheming"],
  xf_cry_laugh: ["Tears of joy", "Laughing until it hurts"],
  xf_confused: ["Confused", "Puzzled"],
  xf_love: ["Love", "Heart eyes"],
  xf_scream: ["Scream", "Terror"],
  xf_cool: ["Cool", "Sunglasses mood"],
  xf_focus: ["Focused", "Absorbed in work"],
  xf_yawn: ["Yawn", "Tired"],
  xf_sassy: ["Haughty", "Proud"],
  xf_innocent: ["Innocent", "Naive"],
  xf_serious: ["Serious", "Solemn"],
  xf_excited: ["Excited", "Heart racing"],
};

const keyed = (group: string, texts: Readonly<Record<string, string>>) =>
  Object.entries(texts).map(([id, value]) => [`${group}.${id}`, value] as const);

const { useText: useFaceNameText } = defineStudioVrmTexts("studio.vrmFaceNames.", Object.fromEntries([
  ...CHARACTER_PANEL_SECTIONS.map(({ id, label }) => [`section.${id}`, label] as const),
  ...keyed("expression", { neutral: NEUTRAL_EXPRESSION_ACTION.label, ...EXPRESSION_LABELS }),
  ...STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES.map(({ id, label }) => [`custom.${id}`, label] as const),
  ...keyed("tone", TONES_KO),
  ...EXPRESSION_PRESETS.flatMap(({ id, label, tone }) => [
    [`preset.${id}.name`, label] as const,
    [`preset.${id}.mood`, tone] as const,
  ]),
]), Object.fromEntries([
  ...keyed("section", SECTIONS_EN),
  ...keyed("expression", EXPRESSIONS_EN),
  ...keyed("custom", CUSTOM_EXPRESSIONS_EN),
  ...keyed("tone", TONES_EN),
  ...Object.entries(PRESETS_EN).flatMap(([id, [name, mood]]) => [
    [`preset.${id}.name`, name] as const,
    [`preset.${id}.mood`, mood] as const,
  ]),
]));

const isStandardExpression = (id: string) => id === NEUTRAL_EXPRESSION_ACTION.id || Object.hasOwn(EXPRESSION_LABELS, id);

/** 번역된 이름이 있는 표정인지. 모델 고유 표정은 파일에 적힌 이름을 그대로 쓴다. */
export const hasExpressionName = (id: string): boolean =>
  isStandardExpression(id) || studioVrmCustomExpressionLabel(id) !== null;

/** 단계 · 표정 · 표정 조합의 이름을 고른 언어로 읽는다. */
export function useFaceNames() {
  const text = useFaceNameText();
  return {
    section: (id: CharacterPanelSection) => text(`section.${id}`),
    expression: ({ id, label }: Pick<ExpressionAction, "id" | "label">) => {
      if (isStandardExpression(id)) return text(`expression.${id}`);
      if (!hasExpressionName(id)) return label;
      const [templateId, number] = id.split("_");
      const name = text(`custom.${templateId}`);
      return number ? `${name} ${number}` : name;
    },
    tone: ({ tone }: Pick<ExpressionAction, "tone">) => {
      const id = toneIdByValue.get(tone);
      return id ? text(`tone.${id}`) : tone;
    },
    preset: ({ id }: Pick<StudioExpressionPreset, "id">, field: "name" | "mood") => text(`preset.${id}.${field}`),
  };
}
