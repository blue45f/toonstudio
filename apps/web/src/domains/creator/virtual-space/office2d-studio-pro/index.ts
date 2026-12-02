/**
 * Track-25 순수 2D 실무 협업 스튜디오 Pro 배럴 모듈.
 *
 * WASM64 SoA Float32Array ABI 호환 2D 강체·밀기 물리, 벽체 음향 차폐,
 * 바닥 재질별 발소리 폴리, 10,080+ 조합 레이어 스프라이트 아바타,
 * 실무 협업 워크스페이스 HUD를 단일 진입점으로 제공한다.
 */
export {
  computeSpatialAudioAndProximity,
  createDefaultOffice2dPhysicsWorld,
  createDefaultOffice2dPushableProps,
  findPrivateRoomForPoint,
  OFFICE2D_PHYSICS_LIMITS,
  OFFICE2D_SOA_FLAG_AVATAR,
  OFFICE2D_SOA_FLAG_PROP,
  OFFICE2D_SOA_OFFSET,
  OFFICE2D_WASM64_BODY_STRIDE,
  OFFICE2D_WASM64_WALL_STRIDE,
  Office2dSpatialHashGrid,
  packOffice2dBodiesToSoa,
  raycastWallOcclusions,
  stepOffice2dPhysicsWorld,
  unpackOffice2dBodiesFromSoa,
  type Office2dAvatarBody,
  type Office2dMoveInput,
  type Office2dPhysicsStepResult,
  type Office2dPhysicsWorldState,
  type Office2dPrivateRoomZone,
  type Office2dPushableProp,
  type Office2dPushablePropKind,
  type Office2dSpatialAudioSnapshot,
  type Office2dSpatialPeerAudio,
  type Office2dSpatialPeerPoint,
  type Office2dWallAabb,
} from "./office2d-physics-and-audio-engine";

export {
  advanceOffice2dFootstepTracker,
  DEFAULT_OFFICE2D_FLOOR_ZONES,
  INITIAL_OFFICE2D_FOOTSTEP_TRACKER,
  OFFICE2D_FLOOR_MATERIAL_SPECS,
  OFFICE2D_FOOTSTEP_MAX_GAIN,
  playOffice2dFootstepFoley,
  resolveOffice2dFloorMaterialAt,
  resolveOffice2dFloorMaterialSpec,
  type Office2dAudioContextLike,
  type Office2dFloorMaterial,
  type Office2dFloorMaterialSpec,
  type Office2dFloorMaterialZone,
  type Office2dFootSide,
  type Office2dFootstepAdvanceResult,
  type Office2dFootstepEvent,
  type Office2dFootstepSynthResult,
  type Office2dFootstepTrackerState,
  type Office2dFootstepVfxKind,
} from "./office2d-footstep-foley";

export {
  assignUniqueTeamAvatarLooks,
  AVATAR_COMBINATION_COUNT,
  AVATAR_CUSTOMIZATION_CATALOG,
  avatarLookKey,
  buildOffice2dRenderQueue,
  drawOffice2dAvatarSprite,
  lookFromCombinationIndex,
  OFFICE2D_AVATAR_EXPRESSIONS,
  OFFICE2D_AVATAR_POSES,
  resolveAvatarLookParts,
  snapToDevicePixel,
  stepAvatarPoseExpressionState,
  type AvatarAccessoryOption,
  type AvatarHairstyleOption,
  type AvatarOutfitOption,
  type AvatarSkinToneOption,
  type Office2dAvatarExpressionId,
  type Office2dAvatarExpressionSpec,
  type Office2dAvatarLook,
  type Office2dAvatarPoseId,
  type Office2dAvatarPoseSpec,
  type Office2dAvatarPoseState,
  type Office2dCanvasDrawOptions,
  type Office2dFacingDir,
  type Office2dRenderEntityKind,
  type Office2dRenderQueueInput,
  type Office2dRenderQueueItem,
} from "./office2d-avatar-sprite-system";

export {
  OFFICE2D_STUDIO_CHARACTER_PRESETS,
  resolveOffice2dPoseKinematics,
  studioCharacterPresetById,
  type Office2dArmPoseKind,
  type Office2dBaseCrewRole,
  type Office2dLegPoseKind,
  type Office2dResolvedPoseKinematics,
  type Office2dStudioCharacterPreset,
} from "./office2d-avatar-presets";

export {
  computeWorkspaceSpatialAudio,
  createDefaultOffice2dProWorkspaceState,
  formatOffice2dTimerClock,
  nudgeOffice2dAvatar,
  OFFICE2D_PIPELINE_STAGE_LABELS,
  OFFICE2D_TIMER_PRESET_SECONDS,
  resolveNearbyTeammateDesk,
  setOffice2dDeadlineTimerMode,
  setOffice2dViewMode,
  settleOffice2dAvatarIdle,
  stepOffice2dDeadlineTimer,
  syncOffice2dDeadlineTimer,
  teleportToTeammateDesk,
  toggleOffice2dDeadlineTimer,
  toggleOffice2dDndMode,
  toggleOffice2dPrivateRoom,
  type Office2dDeadlineTimerMode,
  type Office2dDeadlineTimerState,
  type Office2dNearbyDeskContext,
  type Office2dPipelineStageId,
  type Office2dProWorkspaceState,
  type Office2dTeammateDesk,
  type Office2dViewLayoutMode,
  type Office2dWorkActionKind,
} from "./office2d-work-zones-and-hud";

export { Office2dAvatarSvg, type Office2dAvatarSvgProps } from "./Office2dAvatarSvg";
export {
  Office2dAvatarCustomizerDetails,
  type Office2dAvatarCustomizerDetailsProps,
} from "./Office2dAvatarCustomizerDetails";
export { Office2dCompactTeamList, type Office2dCompactTeamListProps } from "./Office2dCompactTeamList";
export { Office2dProWorkspaceHud, type Office2dProWorkspaceHudProps } from "./Office2dProWorkspaceHud";
export { Office2dProLoungePropsCard, type Office2dProLoungePropsCardProps } from "./Office2dProLoungePropsCard";
export {
  appendAsyncCutFeedbackNote,
  createInitialCutFeedbackNotes,
  STUDIO_INTERACTIVE_PROPS,
  toggleAsyncCutFeedbackResolved,
  type Office2dAsyncCutFeedbackNote,
  type StudioInteractivePropId,
  type StudioInteractivePropSpec,
} from "./office2d-pro-props-and-notes";
