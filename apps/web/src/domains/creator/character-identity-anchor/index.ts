/**
 * 캐릭터 정체성 앵커 공개 배럴.
 * 고정 특징 토큰과 가변 속성을 나눠, 지시문 조립·일관성 점검·
 * 캐릭터 바이블 내보내기가 같은 앵커를 공유하게 한다.
 */

export {
  ANGLE_OPTIONS,
  EMPTY_VARIABLE_ATTRIBUTES,
  EXPRESSION_OPTIONS,
  FIXED_TRAIT_CATEGORY_LABELS,
  IDENTITY_ANCHOR_SERIALIZE_VERSION,
  LIGHTING_OPTIONS,
  POSE_OPTIONS,
  assembleIdentityPrompt,
  createIdentityAnchor,
  fixedTraitTokens,
  identityAnchorCompleteness,
  normalizeIdentityHandle,
  normalizePaletteCode,
  parseIdentityAnchor,
  serializeIdentityAnchor,
  type AssemblePromptOptions,
  type CharacterIdentityAnchor,
  type FixedTraitCategory,
  type FixedTraitToken,
  type IdentityAnchorInput,
  type IdentityFixedTraits,
  type IdentityPaletteColor,
  type IdentityVariableAttributes,
  type SerializedIdentityAnchor,
  type VariableOption,
} from "./character-identity-anchor";

export {
  checkCutConsistency,
  type CutDescriptionInput,
  type IdentityCheckIssue,
  type IdentityCheckResult,
  type IdentityCheckSeverity,
} from "./character-identity-anchor-check";

export {
  anchorFromCharacterSheetBible,
  anchorFromStoryCharacter,
  exportIdentityBibleJson,
  exportIdentityBibleText,
} from "./character-identity-anchor-bible";

export {
  StudioCharacterIdentityAnchorPanel,
  type StudioCharacterIdentityAnchorPanelProps,
} from "./StudioCharacterIdentityAnchorPanel";

export {
  StudioCharacterIdentityAnchorSection,
  type StudioCharacterIdentityAnchorSectionProps,
} from "./StudioCharacterIdentityAnchorSection";
