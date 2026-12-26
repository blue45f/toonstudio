/** 서버와 편집기가 같은 순수 원고 효과 경계를 사용한다. */
export {
  StudioScopedWriteDeniedError,
  admitStudioScopedWriteEffects,
  projectStudioScopedAuthoringDocument,
  scopedEntityIdentity,
  scopedEntityKey,
  scopedRecord,
  studioScopedEntityTouchesTarget,
  validateStudioScopedWriteTarget,
} from "@toonstudio/contracts/studio-scoped-write-effects";
export type {
  StudioScopedDocumentState,
  StudioScopedEntityState,
  StudioScopedWriteEffectAdmission,
  StudioScopedWriteEffectsInput,
} from "@toonstudio/contracts/studio-scoped-write-effects";
