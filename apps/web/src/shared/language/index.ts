export {
  TERMINOLOGY,
  findForbiddenAliases,
  terminologyEntry,
} from "./terminology";
export type {
  TerminologyEntry,
  TerminologyViolation,
} from "./terminology";
export {
  DEFAULT_DATA_SAFETY_NOTE,
  ERROR_ACTION_GUIDANCE_PATTERN,
  ERROR_FAILURE_PATTERN,
  composeErrorCopy,
  hasErrorActionGuidance,
  isFailureCopy,
  violatesErrorPattern,
} from "./error-pattern";
export type { ErrorCopy } from "./error-pattern";
export {
  DEFAULT_SURFACE_KIND,
  TONE_POLICY,
  classifySentenceTone,
  classifyTextTone,
  findToneViolations,
  hasMixedTone,
  registersInFlow,
  resolveToneRegister,
  toneForSurface,
} from "./tone-policy";
export type {
  ClassifiedSentence,
  SentenceTone,
  SurfaceKind,
  ToneRegister,
} from "./tone-policy";
