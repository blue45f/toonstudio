/**
 * VRM 1.0 extension spec constants and plain-data input contracts — no Three.js, DOM, or GPU.
 */

import type { StudioHumanoidBoneName } from "./humanoid-bones";

export const STUDIO_VRM_EXPORT_SPEC_VERSION = "1.0" as const;
export const STUDIO_VRM_EXPORT_VRM_EXTENSION = "VRMC_vrm" as const;
export const STUDIO_VRM_EXPORT_SPRING_BONE_EXTENSION = "VRMC_springBone" as const;
export const STUDIO_VRM_EXPORT_MTOON_EXTENSION = "VRMC_materials_mtoon" as const;
/** The only licence URL `@pixiv/three-vrm`'s meta loader accepts without custom options. */
export const STUDIO_VRM_EXPORT_LICENSE_URL = "https://vrm.dev/licenses/1.0/" as const;

/** Mirrors `VRMRequiredHumanBoneName` in `@pixiv/three-vrm` 3.5.3. */
export const STUDIO_VRM_EXPORT_REQUIRED_BONES = Object.freeze([
  "hips",
  "spine",
  "head",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
] as const satisfies readonly StudioHumanoidBoneName[]);

export const STUDIO_VRM_EXPORT_EXPRESSION_PRESETS = Object.freeze([
  "happy",
  "angry",
  "sad",
  "relaxed",
  "surprised",
  "aa",
  "ih",
  "ou",
  "ee",
  "oh",
  "blink",
  "blinkLeft",
  "blinkRight",
  "lookUp",
  "lookDown",
  "lookLeft",
  "lookRight",
  "neutral",
] as const);

export type StudioVrmExportExpressionPreset =
  (typeof STUDIO_VRM_EXPORT_EXPRESSION_PRESETS)[number];

export const STUDIO_VRM_EXPORT_OUTLINE_WIDTH_MODES = Object.freeze([
  "none",
  "worldCoordinates",
  "screenCoordinates",
] as const);

export type StudioVrmExportOutlineWidthMode =
  (typeof STUDIO_VRM_EXPORT_OUTLINE_WIDTH_MODES)[number];

export type StudioVrmExportAvatarPermission =
  | "onlyAuthor"
  | "onlySeparatelyLicensedPerson"
  | "everyone";
export type StudioVrmExportCommercialUsage = "personalNonProfit" | "personalProfit" | "corporation";
export type StudioVrmExportCreditNotation = "required" | "unnecessary";
export type StudioVrmExportModification =
  | "prohibited"
  | "allowModification"
  | "allowModificationRedistribution";
export type StudioVrmExportExpressionOverride = "none" | "block" | "blend";
export type StudioVrmExportFirstPersonType =
  | "auto"
  | "both"
  | "thirdPersonOnly"
  | "firstPersonOnly";

export interface StudioVrmExportMeta {
  readonly name: string;
  readonly authors: readonly string[];
  /** Optional; defaults to (and is only allowed to be) the canonical VRM 1.0 licence URL. */
  readonly licenseUrl?: string;
  readonly version?: string;
  readonly copyrightInformation?: string;
  readonly contactInformation?: string;
  readonly references?: readonly string[];
  readonly thirdPartyLicenses?: string;
  /** Index into `gltf.images`. */
  readonly thumbnailImage?: number;
  readonly avatarPermission?: StudioVrmExportAvatarPermission;
  readonly allowExcessivelyViolentUsage?: boolean;
  readonly allowExcessivelySexualUsage?: boolean;
  readonly commercialUsage?: StudioVrmExportCommercialUsage;
  readonly allowPoliticalOrReligiousUsage?: boolean;
  readonly allowAntisocialOrHateUsage?: boolean;
  readonly creditNotation?: StudioVrmExportCreditNotation;
  readonly allowRedistribution?: boolean;
  readonly modification?: StudioVrmExportModification;
  readonly otherLicenseUrl?: string;
}

export type StudioVrmExportHumanoidBones = Readonly<Partial<Record<StudioHumanoidBoneName, number>>>;

export interface StudioVrmExportMorphTargetBind {
  readonly node: number;
  readonly index: number;
  readonly weight: number;
}

export interface StudioVrmExportExpression {
  readonly morphTargetBinds?: readonly StudioVrmExportMorphTargetBind[];
  readonly isBinary?: boolean;
  readonly overrideBlink?: StudioVrmExportExpressionOverride;
  readonly overrideLookAt?: StudioVrmExportExpressionOverride;
  readonly overrideMouth?: StudioVrmExportExpressionOverride;
}

export interface StudioVrmExportExpressions {
  readonly preset?: Readonly<Partial<Record<StudioVrmExportExpressionPreset, StudioVrmExportExpression>>>;
  readonly custom?: Readonly<Record<string, StudioVrmExportExpression>>;
}

export interface StudioVrmExportFirstPersonAnnotation {
  readonly node: number;
  readonly type: StudioVrmExportFirstPersonType;
}

export interface StudioVrmExportSpringJoint {
  readonly node: number;
  readonly hitRadius: number;
  readonly stiffness: number;
  readonly gravityPower: number;
  readonly dragForce: number;
  readonly gravityDir?: readonly [number, number, number];
}

export interface StudioVrmExportSpring {
  readonly name?: string;
  readonly joints: readonly StudioVrmExportSpringJoint[];
  readonly colliderGroups?: readonly number[];
  readonly center?: number;
}

export interface StudioVrmExportSphereCollider {
  readonly node: number;
  readonly shape: "sphere";
  readonly offset: readonly [number, number, number];
  readonly radius: number;
}

export interface StudioVrmExportCapsuleCollider {
  readonly node: number;
  readonly shape: "capsule";
  readonly offset: readonly [number, number, number];
  readonly radius: number;
  readonly tail: readonly [number, number, number];
}

export type StudioVrmExportCollider =
  | StudioVrmExportSphereCollider
  | StudioVrmExportCapsuleCollider;

export interface StudioVrmExportColliderGroup {
  readonly name?: string;
  readonly colliders: readonly number[];
}

export interface StudioVrmExportSpringBoneConfig {
  readonly colliders?: readonly StudioVrmExportCollider[];
  readonly colliderGroups?: readonly StudioVrmExportColliderGroup[];
  readonly springs?: readonly StudioVrmExportSpring[];
}

export interface StudioVrmExportMToonParams {
  readonly transparentWithZWrite?: boolean;
  readonly renderQueueOffsetNumber?: number;
  readonly shadeColorFactor?: readonly [number, number, number];
  readonly shadingShiftFactor?: number;
  readonly shadingToonyFactor?: number;
  readonly giEqualizationFactor?: number;
  readonly matcapFactor?: readonly [number, number, number];
  readonly parametricRimColorFactor?: readonly [number, number, number];
  readonly rimLightingMixFactor?: number;
  readonly parametricRimFresnelPowerFactor?: number;
  readonly parametricRimLiftFactor?: number;
  readonly outlineWidthMode?: StudioVrmExportOutlineWidthMode;
  readonly outlineWidthFactor?: number;
  readonly outlineColorFactor?: readonly [number, number, number];
  readonly outlineLightingMixFactor?: number;
  readonly uvAnimationScrollXSpeedFactor?: number;
  readonly uvAnimationScrollYSpeedFactor?: number;
  readonly uvAnimationRotationSpeedFactor?: number;
}

export interface StudioVrmExtensionContext {
  readonly nodeCount: number;
  readonly imageCount: number;
  /** Morph-target count of the mesh attached to each node; `null` when the node carries no mesh. */
  readonly morphTargetCountByNode: readonly (number | null)[];
}
