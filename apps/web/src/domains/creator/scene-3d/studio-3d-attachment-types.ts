export const STUDIO_3D_ATTACHMENT_DOCUMENT_KIND =
  "toonstudio.3d-attachment-document" as const;
export const STUDIO_3D_ATTACHMENT_DOCUMENT_VERSION = 1 as const;

export const STUDIO_3D_ATTACHMENT_MAX_DOCUMENT_BYTES = 128 * 1024;
export const STUDIO_3D_ATTACHMENT_MAX_NODES = 256;
export const STUDIO_3D_ATTACHMENT_MAX_CONSTRAINTS = 256;
export const STUDIO_3D_ATTACHMENT_MAX_ID_LENGTH = 80;
export const STUDIO_3D_ATTACHMENT_MAX_ANCHOR_KEY_LENGTH = 120;
export const STUDIO_3D_ATTACHMENT_MAX_LOCAL_DISTANCE = 1_000;
export const STUDIO_3D_ATTACHMENT_MIN_LOCAL_SCALE = 0.001;
export const STUDIO_3D_ATTACHMENT_MAX_LOCAL_SCALE = 1_000;

export type Studio3dAttachmentContentHash = `sha256:${string}`;
export type Studio3dAttachmentAssetKind = "vrm" | "rigged-glb" | "static-glb";
export type Studio3dAttachmentVec3 = readonly [number, number, number];
export type Studio3dAttachmentQuaternion = readonly [number, number, number, number];

export const STUDIO_3D_ATTACHMENT_HUMANOID_BONES = [
  "hips",
  "spine",
  "chest",
  "upperChest",
  "neck",
  "head",
  "leftEye",
  "rightEye",
  "jaw",
  "leftShoulder",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightShoulder",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "leftToes",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
  "rightToes",
  "leftThumbMetacarpal",
  "leftThumbProximal",
  "leftThumbDistal",
  "leftIndexProximal",
  "leftIndexIntermediate",
  "leftIndexDistal",
  "leftMiddleProximal",
  "leftMiddleIntermediate",
  "leftMiddleDistal",
  "leftRingProximal",
  "leftRingIntermediate",
  "leftRingDistal",
  "leftLittleProximal",
  "leftLittleIntermediate",
  "leftLittleDistal",
  "rightThumbMetacarpal",
  "rightThumbProximal",
  "rightThumbDistal",
  "rightIndexProximal",
  "rightIndexIntermediate",
  "rightIndexDistal",
  "rightMiddleProximal",
  "rightMiddleIntermediate",
  "rightMiddleDistal",
  "rightRingProximal",
  "rightRingIntermediate",
  "rightRingDistal",
  "rightLittleProximal",
  "rightLittleIntermediate",
  "rightLittleDistal",
] as const;

export type Studio3dAttachmentHumanoidBone =
  (typeof STUDIO_3D_ATTACHMENT_HUMANOID_BONES)[number];

export interface Studio3dAttachmentTransform {
  readonly position: Studio3dAttachmentVec3;
  /** Unit quaternion in canonical sign form (`q` and `-q` normalize to the same value). */
  readonly rotation: Studio3dAttachmentQuaternion;
  readonly scale: Studio3dAttachmentVec3;
}

/** Anchor authored inside the immutable asset metadata. */
export interface Studio3dAttachmentAssetAnchorRef {
  readonly kind: "asset";
  readonly anchorId: string;
}

/** Explicit local-space anchor for assets without authored socket metadata. */
export interface Studio3dAttachmentLocalAnchorRef {
  readonly kind: "local";
  readonly transform: Studio3dAttachmentTransform;
}

/** Semantic humanoid anchor, available to VRM and mapped humanoid rigged-GLB assets. */
export interface Studio3dAttachmentHumanoidAnchorRef {
  readonly kind: "humanoid";
  readonly bone: Studio3dAttachmentHumanoidBone;
}

/** Canonical skin/joint key, for example `skin-0:joint-12`. */
export interface Studio3dAttachmentJointAnchorRef {
  readonly kind: "joint";
  readonly jointKey: string;
}

export type Studio3dAttachmentAnchorRef =
  | Studio3dAttachmentAssetAnchorRef
  | Studio3dAttachmentLocalAnchorRef
  | Studio3dAttachmentHumanoidAnchorRef
  | Studio3dAttachmentJointAnchorRef;

export type Studio3dAttachmentDrivenAnchorRef =
  | Studio3dAttachmentAssetAnchorRef
  | Studio3dAttachmentLocalAnchorRef;

export type Studio3dAttachmentRigAnchorRef =
  | Studio3dAttachmentHumanoidAnchorRef
  | Studio3dAttachmentJointAnchorRef;

export const STUDIO_3D_ATTACHMENT_GRIP_PRESETS = [
  "none",
  "auto",
  "power",
  "precision",
  "pinch",
  "flat",
  "support",
  "wear",
] as const;

export type Studio3dAttachmentGripPresetId =
  (typeof STUDIO_3D_ATTACHMENT_GRIP_PRESETS)[number];

export interface Studio3dAttachmentGripPreset {
  readonly preset: Studio3dAttachmentGripPresetId;
  /** Blend weight for the hand-pose preset. Zero keeps the authored hand pose. */
  readonly strength: number;
}

/**
 * Optional two-hand continuation of the one-way solve:
 * primary rig anchor -> driven prop -> secondary-hand IK.
 *
 * The secondary hand never becomes a second transform authority for the prop.
 */
export interface Studio3dAttachmentSecondaryHand {
  readonly drivenAnchor: Studio3dAttachmentDrivenAnchorRef;
  readonly handAnchor: Studio3dAttachmentRigAnchorRef;
  readonly weight: number;
}

export interface Studio3dAttachmentNodeBinding {
  readonly id: string;
  readonly assetKind: Studio3dAttachmentAssetKind;
  readonly contentHash: Studio3dAttachmentContentHash;
  /**
   * Hash of the canonical joint order, parent graph, rest transforms, and humanoid mapping.
   * Required for VRM/rigged GLB and forbidden for static GLB.
   */
  readonly skeletonHash?: Studio3dAttachmentContentHash;
}

export interface Studio3dAttachmentConstraint {
  readonly id: string;
  /** Prop/accessory node whose world transform is owned by the attachment solver. */
  readonly drivenNodeId: string;
  /** Character or scene node that provides the primary anchor. */
  readonly targetNodeId: string;
  readonly drivenAnchor: Studio3dAttachmentDrivenAnchorRef;
  readonly targetAnchor: Studio3dAttachmentAnchorRef;
  /** Fine adjustment applied after aligning the two anchor bases. */
  readonly offset: Studio3dAttachmentTransform;
  readonly grip: Studio3dAttachmentGripPreset;
  readonly secondaryHand?: Studio3dAttachmentSecondaryHand;
  readonly enabled: boolean;
  readonly weight: number;
  /** Persisted intent is always document-owned; runtime writers cannot claim this field. */
  readonly authority: "attachment-document";
}

export type Studio3dAttachmentAuthority =
  | "attachment-document"
  | "rig-runtime"
  | "attachment-solver"
  | "secondary-hand-ik";

export type Studio3dAttachmentAuthorityChannel =
  | "constraint-intent"
  | "target-pose"
  | "driven-world-transform"
  | "secondary-hand-pose";

export interface Studio3dAttachmentAuthorityPolicy {
  readonly constraintIntent: "attachment-document";
  readonly targetPose: "rig-runtime";
  readonly drivenWorldTransform: "attachment-solver";
  readonly secondaryHandPose: "secondary-hand-ik";
  readonly feedback: "forbidden";
}

export const STUDIO_3D_ATTACHMENT_ONE_WAY_AUTHORITY: Studio3dAttachmentAuthorityPolicy =
  Object.freeze({
    constraintIntent: "attachment-document",
    targetPose: "rig-runtime",
    drivenWorldTransform: "attachment-solver",
    secondaryHandPose: "secondary-hand-ik",
    feedback: "forbidden",
  });

export interface Studio3dAttachmentDocument {
  readonly kind: typeof STUDIO_3D_ATTACHMENT_DOCUMENT_KIND;
  readonly version: typeof STUDIO_3D_ATTACHMENT_DOCUMENT_VERSION;
  readonly authority: Studio3dAttachmentAuthorityPolicy;
  readonly nodes: readonly Studio3dAttachmentNodeBinding[];
  readonly constraints: readonly Studio3dAttachmentConstraint[];
}

export interface Studio3dAttachmentRuntimeNodeIdentity {
  readonly nodeId: string;
  readonly contentHash: Studio3dAttachmentContentHash;
  readonly skeletonHash?: Studio3dAttachmentContentHash;
}

export type Studio3dAttachmentBindingIssueCode =
  | "invalid-document"
  | "invalid-runtime-node"
  | "duplicate-runtime-node"
  | "missing-runtime-node"
  | "content-hash-mismatch"
  | "skeleton-hash-missing"
  | "skeleton-hash-mismatch";

export interface Studio3dAttachmentBindingIssue {
  readonly code: Studio3dAttachmentBindingIssueCode;
  readonly nodeId?: string;
  readonly runtimeIndex?: number;
}

export type Studio3dAttachmentBindingValidation =
  | {
      readonly ok: true;
      readonly issues: readonly Studio3dAttachmentBindingIssue[];
      readonly validatedNodeIds: readonly string[];
    }
  | {
      readonly ok: false;
      readonly issues: readonly Studio3dAttachmentBindingIssue[];
      readonly validatedNodeIds: readonly string[];
    };

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/u;
const ANCHOR_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/~-]*$/u;
const RECORD_PROPERTY_LIMIT = 16;

export type DataRecord = Readonly<Record<string, unknown>>;

export function snapshotPlainRecord(value: unknown): DataRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;

  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(descriptors);
  if (keys.length > RECORD_PROPERTY_LIMIT) return null;

  const snapshot = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    if (typeof key !== "string") return null;
    const descriptor = descriptors[key];
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return null;
    Object.defineProperty(snapshot, key, {
      configurable: false,
      enumerable: true,
      value: descriptor.value,
      writable: false,
    });
  }
  return Object.freeze(snapshot);
}

export function hasOnlyKeys(
  value: DataRecord,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const keys = Object.keys(value);
  const allowed = new Set([...required, ...optional]);
  return (
    required.every((key) => Object.prototype.hasOwnProperty.call(value, key)) &&
    keys.every((key) => allowed.has(key))
  );
}

export function snapshotDenseArray(
  value: unknown,
  minimumLength: number,
  maximumLength: number,
): readonly unknown[] | null {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
  const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
  if (!lengthDescriptor || !("value" in lengthDescriptor)) return null;
  const length = lengthDescriptor.value;
  if (
    typeof length !== "number" ||
    !Number.isSafeInteger(length) ||
    length < minimumLength ||
    length > maximumLength
  ) {
    return null;
  }

  const ownKeys = Reflect.ownKeys(value);
  if (
    ownKeys.length !== length + 1 ||
    ownKeys.some((key) => {
      if (key === "length") return false;
      if (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/u.test(key)) return true;
      const index = Number(key);
      return !Number.isSafeInteger(index) || index < 0 || index >= length;
    })
  ) {
    return null;
  }

  const snapshot: unknown[] = [];
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return null;
    snapshot.push(descriptor.value);
  }
  return Object.freeze(snapshot);
}

export function canonicalId(value: unknown, maximumLength = STUDIO_3D_ATTACHMENT_MAX_ID_LENGTH): string | null {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > maximumLength ||
    value.trim() !== value ||
    !ID_PATTERN.test(value)
  ) {
    return null;
  }
  return value;
}

export function canonicalAnchorKey(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > STUDIO_3D_ATTACHMENT_MAX_ANCHOR_KEY_LENGTH ||
    value.trim() !== value ||
    !ANCHOR_KEY_PATTERN.test(value)
  ) {
    return null;
  }
  return value;
}
