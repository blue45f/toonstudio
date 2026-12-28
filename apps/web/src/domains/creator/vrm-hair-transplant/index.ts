export {
  DEFAULT_HAIR_BONE_WEIGHT_CONFIG,
  DEFAULT_HAIR_COLOR_HARMONY_CONFIG,
  DONOR_HAIR_CATALOG,
  TARGET_HEAD_PROPORTION_PRESETS,
} from "./types";
export type {
  BoneWeightZoneBand,
  ExtractedDonorHairMesh,
  HairBoneWeightConfig,
  HairColorHarmonyConfig,
  HairHarmonyGrade,
  HairMtoonHarmonyReport,
  HairTransplantDonorCatalogEntry,
  HairTransplantDonorId,
  HairZoneKind,
  ReboundSkinMetrics,
  SkullAlignmentTransform,
  SkullFrameMetrics,
  TargetHeadProportionId,
  TargetHeadProportionPreset,
  Vec3Tuple,
  VrmHairTransplantManifest,
  VrmHairTransplantOptions,
  VrmHairTransplantResultHandle,
  VrmHairVirtualSpringChain,
  VrmTransplantActorLike,
} from "./types";
export {
  STUDIO_VRM_HAIR_TRANSPLANT_KEY,
  buildHairTransplantManifest,
  computeQuantizedHairVertexWeights,
  computeSkullToSkullAlignment,
  extractDonorHairMeshes,
  getDonorHairCatalogEntry,
  getTargetHeadProportionPreset,
  isHairMeshCandidate,
  measureVrmSkullFrame,
  transplantVrmHair,
} from "./vrm-hair-transplant-engine";
export {
  StudioVrmHairTransplantPanel,
  type StudioVrmHairTransplantPanelProps,
} from "./StudioVrmHairTransplantPanel";
