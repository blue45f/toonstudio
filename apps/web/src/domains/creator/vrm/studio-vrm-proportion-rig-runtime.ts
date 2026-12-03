/**
 * Avatar Forge v4 proportion runtime. `studio-vrm-proportion-core` stops at engine-neutral
 * targets; this module owns the narrow Three.js boundary: capture one raw humanoid generation,
 * translate logical humanoid-parent targets into each node's real local parent space, and run the
 * normalized-rig/spring/pose lifecycle in a deterministic order. It never stretches a bone with a
 * non-uniform scale: length edits are absolute joint translations from the captured rest
 * hierarchy, head/hand/foot edits multiply an already-uniform local rest scale by one scalar.
 * Non-humanoid intermediary parents are supported while finite and uniformly scaled.
 * Girth (`proportions.bodyShape`) is not a joint edit: the adapter owns those skinned-mesh morphs;
 * this runtime only sequences them and puts the committed values back on rollback and recovery.
 */

import * as THREE from "three";

import {
  STUDIO_HUMANOID_BONE_NAMES,
  getStudioHumanoidBoneDescriptor,
  type StudioHumanoidBoneName,
} from "../studio-humanoid-bones";

import { allFinite, classifyProportionFrame, containsNonUniformScale, isFiniteInvertibleMatrix, isUniformPositiveScale, TRANSFORM_EPSILON } from "./studio-vrm-proportion-rig-transforms";
import { resolveActualProportionMetrics } from "./studio-vrm-proportion-rig-metrics";
import type { StudioVrmBodyShape } from "./studio-vrm-body-shape-core";
import {
  NEUTRAL_STUDIO_VRM_PROPORTIONS, STUDIO_VRM_PROPORTION_KEYS,
  STUDIO_VRM_PROPORTION_PRESETS,
  STUDIO_VRM_REQUIRED_HUMANOID_BONES,
  STUDIO_VRM_UNIFORM_SCALE_SUBTREE_ROOTS,
  resolveVrmProportionBoneTargets,
  resolveVrmProportionPlan,
  sanitizeStudioVrmProportions,
  validateStudioVrmProportionPlan,
  type StudioVrmBoneHierarchySnapshot,
  type StudioVrmProportionBoneTarget,
  type StudioVrmProportionMetrics,
  type StudioVrmProportionPlanIssueCode,
  type StudioVrmProportions,
  type StudioVrmVec3,
} from "./studio-vrm-proportion-core";

export const STUDIO_VRM_PROPORTION_RIG_RUNTIME_VERSION = 1 as const;

export type StudioVrmProportionModelGeneration = string | number;

/**
 * A deliberately small adapter around `VRMHumanoid` and the currently authored pose.
 * `rebuildNormalizedRig` must use a distinct fresh `VRMHumanoid` source (self-copy unsupported)
 * and owns normalized-root attachment (save old root position, copy, remove, attach replacement).
 * The authored-pose callback is required so a rebuild can never silently erase the pose.
 */
export type StudioVrmProportionRigAdapter = {
  /** Model/VRM scene root used as the logical parent frame of hips. */
  readonly root: THREE.Object3D;
  /** Must change before a replacement model becomes externally addressable. */
  readonly getModelGeneration: () => StudioVrmProportionModelGeneration;
  readonly getRawBoneNode: (name: StudioHumanoidBoneName) => THREE.Object3D | null;
  /** Must make `root` identity TRS, reset raw/normalized pose, call humanoid.update() and update
   * matrices. Root translation/yaw/bodyScale must be restored by reapplyAuthoredPose. */
  readonly resetNormalizedPoseAndSyncRawRest: () => boolean | void;
  readonly rebuildNormalizedRig: () => boolean | void;
  /** Must call nodeConstraintManager.setInitState(); omission means the VRM has no manager. */
  readonly setNodeConstraintInitState?: () => boolean | void;
  /** Must call springBoneManager.setInitState(); `reset()` is not an equivalent substitute. */
  readonly setSpringBoneInitState?: () => boolean | void;
  /**
   * Rescales spring-bone collider shapes and spring-joint hit radii to the body's new size,
   * absolute from their authored rest so repeated applies cannot accumulate. `setInitState()`
   * recaptures joint rest only -- never collider geometry -- so without this a collider keeps its
   * authored size while the body grows, and hair passes through the torso it should ride on.
   * `scaledSubtreeRoots` (nodes this runtime uniformly scales) is passed rather than inferred
   * because membership, not magnitude, decides: `overallHeight` 1.25 with `headBodyRatio` 0.8
   * leaves `head` at exactly 1, and reading that as "not scaled" would stretch skull capsules 25%.
   */
  readonly syncSpringBoneColliderShapes?: (
    uniformScale: number,
    scaledSubtreeRoots: ReadonlySet<THREE.Object3D>,
    bodyShape?: StudioVrmBodyShape,
  ) => boolean | void;
  /** Sets the girth morphs absolutely from `bodyShape` (undefined = neutral, every influence 0). Runs after the raw
   * targets are written and before colliders and the authored pose, so the fit re-measure sees the shaped body. */
  readonly applyBodyShape?: (bodyShape: StudioVrmBodyShape | undefined) => boolean | void;
  readonly reapplyAuthoredPose: () => boolean | void;
};

export type StudioVrmProportionRigRuntimeOptions = {
  /** Head joint to crown distance, expressed in the root's local unit. */
  readonly headLength: number;
  /** 공유 무대에서 원본 체형만 재생할 때 미세한 축별 배율 차이를 보존한다. */
  readonly allowUnmodifiedSourceRig?: boolean;
  /** Optional provenance retained so UI/capture layers can distinguish measured and estimated data. */
  readonly headMeasurement?: StudioVrmProportionHeadMeasurementProvenance;
};

export type StudioVrmProportionHeadMeasurementProvenance = {
  readonly version: string | number;
  readonly source: string;
  readonly reliable: boolean;
};

export type StudioVrmProportionRigStage =
  | "reset-normalized-pose-and-sync-raw-rest"
  | "write-raw-proportion-targets"
  | "apply-body-shape"
  | "body-shape-unavailable"
  | "rebuild-normalized-rig"
  | "set-node-constraint-init-state"
  | "node-constraint-state-unavailable"
  | "set-spring-bone-init-state"
  | "spring-bone-state-unavailable"
  | "sync-spring-bone-colliders"
  | "spring-bone-colliders-unavailable"
  | "reapply-authored-pose";

export type StudioVrmProportionRigOperation = "apply" | "restore" | "dispose";

export type StudioVrmProportionRigWorldPosition = {
  readonly boneName: StudioHumanoidBoneName;
  /** Root-local position after proportion writes and before the authored pose is reapplied. */
  readonly position: StudioVrmVec3;
};

export type StudioVrmProportionRigReceipt = {
  readonly ok: true;
  readonly runtimeVersion: typeof STUDIO_VRM_PROPORTION_RIG_RUNTIME_VERSION;
  readonly operation: StudioVrmProportionRigOperation;
  readonly modelGeneration: StudioVrmProportionModelGeneration;
  /** Monotonic within one runtime, including failed attempts. */
  readonly applyGeneration: number;
  /** Sanitized user-authored/persisted values. */
  readonly authoredProportions: StudioVrmProportions;
  /** Values resolved against this model's measured rest hierarchy. */
  readonly runtimeProportions: StudioVrmProportions;
  readonly presetResolution: StudioVrmProportionRigPresetResolution | null;
  readonly headMeasurement: StudioVrmProportionHeadMeasurementProvenance | null;
  readonly targets: readonly StudioVrmProportionBoneTarget[];
  readonly worldPositions: readonly StudioVrmProportionRigWorldPosition[];
  readonly metrics: StudioVrmProportionMetrics;
  readonly stages: readonly StudioVrmProportionRigStage[];
};

export type StudioVrmProportionRigPresetResolution = {
  readonly presetId: string;
  readonly targetHeadUnits: number;
  readonly authoredHeadBodyRatio: number;
  readonly runtimeHeadBodyRatio: number;
  /** Actual value derived from the written root-local joint positions and measured head length. */
  readonly achievedHeadUnits: number;
  /** True when the model-specific ratio had to stop at the authored safety limits. */
  readonly clamped: boolean;
};

export type StudioVrmProportionRigFailureCode =
  | "disposed"
  | "invalid-proportion-plan"
  | "lifecycle-failed"
  | "lifecycle-recovery-failed"
  | "stale-model-generation";

export type StudioVrmProportionRigRecovery = "not-needed" | "restored" | "reload-required";

/** 체형 플랜 세부 사유 코드: 코어 검증 issue 6종 + 이 런타임의 안전 타깃 폴백 2종. 표시는 status-i18n 리졸버가 해석한다. */
export type StudioVrmProportionDetailCode = StudioVrmProportionPlanIssueCode | "targetCountMismatch" | "unsafeTargetTransform";
type ProportionDetail = { readonly code: StudioVrmProportionDetailCode; readonly params?: Readonly<Record<string, string>> };

export type StudioVrmProportionRigFailure = {
  readonly ok: false;
  readonly runtimeVersion: typeof STUDIO_VRM_PROPORTION_RIG_RUNTIME_VERSION;
  readonly operation: StudioVrmProportionRigOperation;
  readonly code: StudioVrmProportionRigFailureCode;
  readonly modelGeneration: StudioVrmProportionModelGeneration;
  readonly observedModelGeneration: StudioVrmProportionModelGeneration | null;
  readonly applyGeneration: number;
  readonly recovery: StudioVrmProportionRigRecovery;
  readonly message: string;
  /** `invalid-proportion-plan` 세부 사유. 없는 실패(disposed·stale 등)는 표시 병기를 하지 않는다. */
  readonly detailCode?: StudioVrmProportionDetailCode;
  readonly detailParams?: Readonly<Record<string, string>>;
};

export type StudioVrmProportionRigApplyResult =
  | StudioVrmProportionRigReceipt
  | StudioVrmProportionRigFailure;

export type StudioVrmProportionRigCreateFailureCode =
  | "duplicate-bone-node"
  | "disconnected-bone"
  | "invalid-adapter"
  | "invalid-head-length"
  | "invalid-hierarchy"
  | "invalid-model-generation"
  | "missing-required-bone"
  | "unsafe-transform";

export type StudioVrmProportionRigCreateFailure = {
  readonly ok: false;
  readonly code: StudioVrmProportionRigCreateFailureCode;
  readonly boneName?: StudioHumanoidBoneName;
  readonly message: string;
};

export type StudioVrmProportionRigRuntime = {
  readonly runtimeVersion: typeof STUDIO_VRM_PROPORTION_RIG_RUNTIME_VERSION;
  readonly modelGeneration: StudioVrmProportionModelGeneration;
  readonly snapshot: StudioVrmBoneHierarchySnapshot;
  readonly sourceProportionsOnly?: boolean;
  /** 기존 스킨 메시의 둘레만 미리 본다. 관절 · 포즈 · 커밋 상태는 건드리지 않는다. */
  readonly previewBodyShape?: (shape: StudioVrmBodyShape | undefined) => boolean;
  readonly disposed: boolean;
  readonly apply: (proportions: unknown) => StudioVrmProportionRigApplyResult;
  readonly restore: () => StudioVrmProportionRigApplyResult;
  readonly dispose: () => StudioVrmProportionRigApplyResult;
};

export type StudioVrmProportionRigCreateResult =
  | {
      readonly ok: true;
      readonly runtime: StudioVrmProportionRigRuntime;
    }
  | StudioVrmProportionRigCreateFailure;

type CapturedBone = {
  readonly name: StudioHumanoidBoneName;
  readonly node: THREE.Object3D;
  readonly semanticParentName: StudioHumanoidBoneName | null;
  readonly semanticFrame: THREE.Object3D;
  readonly immediateParent: THREE.Object3D;
  readonly restLocalPosition: THREE.Vector3;
  readonly restLocalScale: THREE.Vector3;
  readonly restLogicalOffset: StudioVrmVec3;
  /** False when no other humanoid bone sits beneath this one, which is what licenses a non-uniform sculpt scale. */
  readonly carriesHumanoidDescendant: boolean;
};

type OwnedTransform = {
  readonly node: THREE.Object3D;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly scale: THREE.Vector3;
};

const PRESET_RATIO_EPSILON = 1e-9;

function freezeVec3(x: number, y: number, z: number): StudioVrmVec3 {
  return Object.freeze([x, y, z]) as StudioVrmVec3;
}

function freezeProportions(proportions: StudioVrmProportions): StudioVrmProportions {
  return Object.freeze({ ...proportions });
}

function freezeTarget(target: StudioVrmProportionBoneTarget): StudioVrmProportionBoneTarget {
  return Object.freeze({
    boneName: target.boneName,
    position: freezeVec3(target.position[0], target.position[1], target.position[2]),
    scale: target.scale,
  });
}

function freezeMetrics(metrics: StudioVrmProportionMetrics): StudioVrmProportionMetrics {
  return Object.freeze({ ...metrics });
}

function freezeHeadMeasurementProvenance(
  value: StudioVrmProportionHeadMeasurementProvenance | undefined
): StudioVrmProportionHeadMeasurementProvenance | null {
  if (!value) return null;
  const validVersion =
    (typeof value.version === "number" && Number.isFinite(value.version)) ||
    (typeof value.version === "string" && value.version.trim().length > 0);
  if (!validVersion || typeof value.source !== "string" || value.source.trim().length === 0) {
    return null;
  }
  return Object.freeze({
    version: value.version,
    source: value.source,
    reliable: value.reliable === true,
  });
}

function createFailure(
  code: StudioVrmProportionRigCreateFailureCode,
  message: string,
  boneName?: StudioHumanoidBoneName
): StudioVrmProportionRigCreateFailure {
  return Object.freeze({
    ok: false,
    code,
    ...(boneName ? { boneName } : {}),
    message,
  });
}

function isObject3D(value: unknown): value is THREE.Object3D {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { readonly isObject3D?: unknown }).isObject3D === true
  );
}

function isValidGeneration(value: unknown): value is StudioVrmProportionModelGeneration {
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && value.trim().length > 0;
}

function expectedPresentParent(
  name: StudioHumanoidBoneName,
  present: ReadonlySet<StudioHumanoidBoneName>
): StudioHumanoidBoneName | null {
  let parent = getStudioHumanoidBoneDescriptor(name).parent;
  while (parent && !present.has(parent)) {
    parent = getStudioHumanoidBoneDescriptor(parent).parent;
  }
  return parent;
}

function actualHumanoidParent(
  node: THREE.Object3D,
  root: THREE.Object3D,
  nameByNode: ReadonlyMap<THREE.Object3D, StudioHumanoidBoneName>
): { readonly connected: boolean; readonly parent: StudioHumanoidBoneName | null } {
  let cursor: THREE.Object3D | null = node.parent;
  while (cursor) {
    if (cursor === root) return { connected: true, parent: null };
    const humanoidName = nameByNode.get(cursor);
    if (humanoidName) return { connected: true, parent: humanoidName };
    cursor = cursor.parent;
  }
  return { connected: false, parent: null };
}

function rootChain(node: THREE.Object3D, root: THREE.Object3D) {
  const chain: THREE.Object3D[] = [];
  let cursor: THREE.Object3D | null = node;
  while (cursor) {
    chain.push(cursor);
    if (cursor === root) return chain;
    cursor = cursor.parent;
  }
  return null;
}

function readGeneration(adapter: StudioVrmProportionRigAdapter) {
  try {
    const value = adapter.getModelGeneration();
    return isValidGeneration(value)
      ? ({ ok: true, value } as const)
      : ({ ok: false, value: null } as const);
  } catch {
    return { ok: false, value: null } as const;
  }
}

function captureRawNodes(adapter: StudioVrmProportionRigAdapter) {
  const nodes = new Map<StudioHumanoidBoneName, THREE.Object3D>();
  const namesByNode = new Map<THREE.Object3D, StudioHumanoidBoneName>();

  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    let node: THREE.Object3D | null;
    try {
      node = adapter.getRawBoneNode(name);
    } catch {
      return createFailure("invalid-adapter", `Raw humanoid accessor failed for ${name}.`, name);
    }
    if (node === null) continue;
    if (!isObject3D(node)) {
      return createFailure("invalid-adapter", `Raw humanoid node ${name} is not a Three.js Object3D.`, name);
    }
    if (namesByNode.has(node)) {
      return createFailure(
        "duplicate-bone-node",
        `Raw humanoid node ${name} aliases ${namesByNode.get(node)}.`,
        name
      );
    }
    nodes.set(name, node);
    namesByNode.set(node, name);
  }

  return { ok: true, nodes, namesByNode } as const;
}

function captureHierarchy(
  adapter: StudioVrmProportionRigAdapter,
  headLength: number,
  allowUnmodifiedSourceRig: boolean
):
  | {
      readonly ok: true;
      readonly captures: readonly CapturedBone[];
      readonly sourceProportionsOnly: boolean;
      readonly snapshot: StudioVrmBoneHierarchySnapshot;
    }
  | StudioVrmProportionRigCreateFailure {
  const rawNodes = captureRawNodes(adapter);
  if (!rawNodes.ok) return rawNodes;
  const { namesByNode, nodes } = rawNodes;
  const present = new Set(nodes.keys());

  for (const required of STUDIO_VRM_REQUIRED_HUMANOID_BONES) {
    if (!nodes.has(required)) {
      return createFailure("missing-required-bone", `Required VRM bone ${required} is missing.`, required);
    }
  }

  // Bones carrying no humanoid bone beneath them may hold a non-uniform rest scale (leaf sculpt;
  // see hasSafeLeafTransform). Requiring uniformity rejected 18 of 21 shipped presets' characters.
  const carryingFrames = new Set<THREE.Object3D>();
  for (const node of nodes.values()) {
    const chain = rootChain(node, adapter.root);
    if (!chain) continue;
    for (const frame of chain) {
      if (frame !== node) carryingFrames.add(frame);
    }
  }

  const checkedFrames = new Set<THREE.Object3D>();
  let sourceProportionsOnly = false;
  for (const [name, node] of nodes) {
    const chain = rootChain(node, adapter.root);
    if (!chain) {
      return createFailure("disconnected-bone", `Raw humanoid bone ${name} is outside the model root.`, name);
    }
    for (const frame of chain) {
      if (checkedFrames.has(frame)) continue;
      checkedFrames.add(frame);
      const mode = classifyProportionFrame(frame, adapter.root, carryingFrames.has(frame), allowUnmodifiedSourceRig);
      if (mode === "original") sourceProportionsOnly = true;
      if (mode === "invalid") {
        return createFailure(
          "unsafe-transform",
          `The root-to-${name} hierarchy contains a non-finite, non-positive, or non-uniform transform.`,
          name
        );
      }
    }

    const actual = actualHumanoidParent(node, adapter.root, namesByNode);
    if (!actual.connected) {
      return createFailure("disconnected-bone", `Raw humanoid bone ${name} has no path to the model root.`, name);
    }
    const expected = expectedPresentParent(name, present);
    if (actual.parent !== expected) {
      return createFailure(
        "invalid-hierarchy",
        `Raw humanoid bone ${name} has logical parent ${String(actual.parent)}, expected ${String(expected)}.`,
        name
      );
    }
  }

  adapter.root.updateMatrixWorld(true);
  const captures: CapturedBone[] = [];
  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    const node = nodes.get(name);
    if (!node) continue;
    const semanticParentName = expectedPresentParent(name, present);
    const semanticFrame = semanticParentName ? nodes.get(semanticParentName) : adapter.root;
    const immediateParent = node.parent;
    if (!semanticFrame || !immediateParent) {
      return createFailure("invalid-hierarchy", `Raw humanoid bone ${name} has no usable parent frame.`, name);
    }
    const logicalOffset = semanticFrame.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
    if (!allFinite(logicalOffset.toArray())) {
      return createFailure("unsafe-transform", `Raw humanoid rest offset ${name} is not finite.`, name);
    }
    captures.push({
      name,
      node,
      semanticParentName,
      semanticFrame,
      immediateParent,
      restLocalPosition: node.position.clone(),
      restLocalScale: node.scale.clone(),
      restLogicalOffset: freezeVec3(logicalOffset.x, logicalOffset.y, logicalOffset.z),
      carriesHumanoidDescendant: carryingFrames.has(node),
    });
  }

  const bones = Object.freeze(
    captures.map((capture) =>
      Object.freeze({
        name: capture.name,
        parent: capture.semanticParentName,
        restOffset: capture.restLogicalOffset,
      })
    )
  );
  const snapshot: StudioVrmBoneHierarchySnapshot = Object.freeze({ headLength, bones });
  return { ok: true, captures: Object.freeze(captures), snapshot, sourceProportionsOnly };
}

function captureOwnedTransforms(
  root: THREE.Object3D,
  captures: readonly CapturedBone[]
): readonly OwnedTransform[] {
  return [root, ...captures.map(({ node }) => node)].map((node) => ({
    node,
    position: node.position.clone(),
    quaternion: node.quaternion.clone(),
    scale: node.scale.clone(),
  }));
}

function restoreOwnedTransforms(root: THREE.Object3D, transforms: readonly OwnedTransform[]) {
  for (const transform of transforms) {
    transform.node.position.copy(transform.position);
    transform.node.quaternion.copy(transform.quaternion);
    transform.node.scale.copy(transform.scale);
    transform.node.updateMatrix();
  }
  root.updateMatrixWorld(true);
}

function isExactRestTarget(capture: CapturedBone, target: StudioVrmProportionBoneTarget) {
  return (
    target.scale === 1 &&
    target.position[0] === capture.restLogicalOffset[0] &&
    target.position[1] === capture.restLogicalOffset[1] &&
    target.position[2] === capture.restLogicalOffset[2]
  );
}

function writeTargets(
  root: THREE.Object3D,
  captures: readonly CapturedBone[],
  targets: ReadonlyMap<StudioHumanoidBoneName, StudioVrmProportionBoneTarget>
) {
  const restoreExactRest = captures.every((capture) => {
    const target = targets.get(capture.name);
    return target ? isExactRestTarget(capture, target) : false;
  });
  for (const capture of captures) {
    const target = targets.get(capture.name);
    if (!target) return false;

    if (restoreExactRest) {
      // Exact cached local assignment is what makes neutral/dispose bit-for-bit reversible even
      // when a non-humanoid intermediary frame exists.
      capture.node.position.copy(capture.restLocalPosition);
      capture.node.scale.copy(capture.restLocalScale);
    } else {
      // A within-tolerance uniform rest scale is float32 noise: collapse it to its mean so
      // repeated applies cannot accumulate drift. A genuinely non-uniform rest scale is a
      // deliberate leaf sculpt; keep it per-axis. The introduced factor stays uniform either way.
      if (isUniformPositiveScale(capture.restLocalScale)) {
        const restUniformScale =
          (capture.restLocalScale.x + capture.restLocalScale.y + capture.restLocalScale.z) / 3;
        capture.node.scale.setScalar(restUniformScale * target.scale);
      } else {
        capture.node.scale.set(
          capture.restLocalScale.x * target.scale,
          capture.restLocalScale.y * target.scale,
          capture.restLocalScale.z * target.scale,
        );
      }

      if (capture.immediateParent === capture.semanticFrame) {
        capture.node.position.set(target.position[0], target.position[1], target.position[2]);
      } else {
        root.updateMatrixWorld(true);
        const desiredWorld = new THREE.Vector3(...target.position).applyMatrix4(
          capture.semanticFrame.matrixWorld
        );
        if (!isFiniteInvertibleMatrix(capture.immediateParent.matrixWorld)) return false;
        const actualParentInverse = capture.immediateParent.matrixWorld.clone().invert();
        capture.node.position.copy(desiredWorld.applyMatrix4(actualParentInverse));
      }
    }
    const scaleStaysSafe = capture.carriesHumanoidDescendant
      ? (restoreExactRest && capture.node.scale.equals(capture.restLocalScale)) || isUniformPositiveScale(capture.node.scale)
      : allFinite(capture.node.scale.toArray()) &&
        capture.node.scale.x > 0 &&
        capture.node.scale.y > 0 &&
        capture.node.scale.z > 0 &&
        containsNonUniformScale(capture.node);
    if (!allFinite(capture.node.position.toArray()) || !scaleStaysSafe) {
      return false;
    }
    capture.node.updateMatrix();
    root.updateMatrixWorld(true);
  }
  return true;
}

function captureWorldPositions(
  root: THREE.Object3D,
  captures: readonly CapturedBone[]
): readonly StudioVrmProportionRigWorldPosition[] {
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  return Object.freeze(
    captures.map(({ name, node }) => {
      const position = node.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInverse);
      return Object.freeze({
        boneName: name,
        position: freezeVec3(position.x, position.y, position.z),
      });
    })
  );
}

function invokeLifecycle(callback: () => boolean | void) {
  try {
    return callback() !== false;
  } catch {
    return false;
  }
}

function resolveRuntimePreset(authored: StudioVrmProportions) {
  return authored.presetId
    ? STUDIO_VRM_PROPORTION_PRESETS.find((candidate) => candidate.id === authored.presetId) ?? null
    : null;
}

function resolveModelSpecificPresetProportions(
  authored: StudioVrmProportions,
  targetHeadUnits: number,
  actualHeadJointY: number,
  snapshot: StudioVrmBoneHierarchySnapshot
) {
  const denominator =
    snapshot.headLength * authored.overallHeight * Math.max(TRANSFORM_EPSILON, targetHeadUnits - 1);
  const requestedHeadBodyRatio = actualHeadJointY / denominator;
  const safeRequestedRatio = Number.isFinite(requestedHeadBodyRatio)
    ? requestedHeadBodyRatio
    : authored.headBodyRatio;
  const runtime = freezeProportions(
    sanitizeStudioVrmProportions({ ...authored, headBodyRatio: safeRequestedRatio })
  );
  return {
    runtime,
    clamped:
      !Number.isFinite(requestedHeadBodyRatio) ||
      Math.abs(runtime.headBodyRatio - requestedHeadBodyRatio) > PRESET_RATIO_EPSILON,
  } as const;
}

function resolveSafeTargets(
  proportions: StudioVrmProportions,
  snapshot: StudioVrmBoneHierarchySnapshot,
  expectedCount: number
):
  | { readonly ok: true; readonly targets: readonly StudioVrmProportionBoneTarget[] }
  | { readonly ok: false; readonly issueCode: StudioVrmProportionDetailCode; readonly params?: Readonly<Record<string, string>> } {
  const issues = validateStudioVrmProportionPlan(resolveVrmProportionPlan(proportions, snapshot), snapshot);
  const rawTargets = resolveVrmProportionBoneTargets(proportions, snapshot);
  const firstIssue = issues[0];
  if (firstIssue) {
    return {
      ok: false,
      issueCode: firstIssue.code,
      params: {
        boneName: firstIssue.boneName,
        ...(firstIssue.ancestorBoneName ? { ancestorBoneName: firstIssue.ancestorBoneName } : {}),
      },
    };
  }
  if (rawTargets.length !== expectedCount) return { ok: false, issueCode: "targetCountMismatch" };
  const targets = Object.freeze(rawTargets.map(freezeTarget));
  const unsafe = targets.some(
    (target) => !Number.isFinite(target.scale) || target.scale <= 0 || !allFinite(target.position)
  );
  return unsafe ? { ok: false, issueCode: "unsafeTargetTransform" } : { ok: true, targets };
}

function adapterContractIsValid(adapter: StudioVrmProportionRigAdapter) {
  return (
    isObject3D(adapter?.root) &&
    typeof adapter.getModelGeneration === "function" &&
    typeof adapter.getRawBoneNode === "function" &&
    typeof adapter.resetNormalizedPoseAndSyncRawRest === "function" &&
    typeof adapter.rebuildNormalizedRig === "function" &&
    (adapter.setNodeConstraintInitState === undefined ||
      typeof adapter.setNodeConstraintInitState === "function") &&
    (adapter.setSpringBoneInitState === undefined ||
      typeof adapter.setSpringBoneInitState === "function") &&
    (adapter.syncSpringBoneColliderShapes === undefined ||
      typeof adapter.syncSpringBoneColliderShapes === "function") &&
    (adapter.applyBodyShape === undefined || typeof adapter.applyBodyShape === "function") &&
    typeof adapter.reapplyAuthoredPose === "function"
  );
}

/**
 * Captures one model generation. Creation validates the complete essential contract before any
 * mutation, so unsupported or malformed rigs fail closed with a typed result.
 */
export function createStudioVrmProportionRigRuntime(
  adapter: StudioVrmProportionRigAdapter,
  options: StudioVrmProportionRigRuntimeOptions
): StudioVrmProportionRigCreateResult {
  if (!adapterContractIsValid(adapter)) {
    return createFailure("invalid-adapter", "The proportion-rig adapter contract is incomplete.");
  }
  if (!Number.isFinite(options?.headLength) || options.headLength <= 0) {
    return createFailure("invalid-head-length", "Head length must be a finite positive number.");
  }
  const initialGeneration = readGeneration(adapter);
  if (!initialGeneration.ok) {
    return createFailure("invalid-model-generation", "The model generation is not a finite number or non-empty string.");
  }
  const hierarchy = captureHierarchy(adapter, options.headLength, options.allowUnmodifiedSourceRig === true);
  if (!hierarchy.ok) return hierarchy;
  const { captures, snapshot } = hierarchy;
  const headMeasurement = freezeHeadMeasurementProvenance(options.headMeasurement);

  let applyGeneration = 0;
  let disposed = false;
  // The uniform body scale that goes with `committedTargets`, so recovery can restore collider
  // geometry to the same size the committed skeleton was built at.
  let committedUniformScale = NEUTRAL_STUDIO_VRM_PROPORTIONS.overallHeight;
  let committedBodyShape: StudioVrmBodyShape | undefined;
  let committedTargets = new Map(
    resolveVrmProportionBoneTargets(NEUTRAL_STUDIO_VRM_PROPORTIONS, snapshot).map((target) => [
      target.boneName,
      freezeTarget(target),
    ])
  );

  const makeFailure = (
    operation: StudioVrmProportionRigOperation,
    code: StudioVrmProportionRigFailureCode,
    message: string,
    observed: StudioVrmProportionModelGeneration | null,
    recovery: StudioVrmProportionRigRecovery = "not-needed",
    detail?: ProportionDetail
  ): StudioVrmProportionRigFailure =>
    Object.freeze({
      ok: false,
      runtimeVersion: STUDIO_VRM_PROPORTION_RIG_RUNTIME_VERSION,
      operation,
      code,
      modelGeneration: initialGeneration.value,
      observedModelGeneration: observed,
      applyGeneration,
      recovery,
      message,
      ...(detail ? { detailCode: detail.code, ...(detail.params ? { detailParams: detail.params } : {}) } : {}),
    });

  const currentGeneration = () => {
    const observed = readGeneration(adapter);
    return {
      current: observed.ok && Object.is(observed.value, initialGeneration.value),
      observed: observed.ok ? observed.value : null,
    } as const;
  };

  const runConstraintInit = () =>
    adapter.setNodeConstraintInitState
      ? invokeLifecycle(adapter.setNodeConstraintInitState)
      : true;
  const runSpringInit = () =>
    adapter.setSpringBoneInitState ? invokeLifecycle(adapter.setSpringBoneInitState) : true;
  // Membership, resolved once from the captured raw bone nodes: which subtrees the runtime scales
  // never depends on the proportions, only on which bones exist.
  const scaledSubtreeRoots: ReadonlySet<THREE.Object3D> = new Set(
    captures
      .filter((capture) => STUDIO_VRM_UNIFORM_SCALE_SUBTREE_ROOTS.includes(capture.name))
      .map((capture) => capture.node),
  );
  const runColliderSync = (uniformScale: number, bodyShape: StudioVrmBodyShape | undefined) =>
    adapter.syncSpringBoneColliderShapes
      ? invokeLifecycle(() => adapter.syncSpringBoneColliderShapes?.(uniformScale, scaledSubtreeRoots, bodyShape))
      : true;
  const runBodyShape = (bodyShape: StudioVrmBodyShape | undefined) =>
    adapter.applyBodyShape ? invokeLifecycle(() => adapter.applyBodyShape?.(bodyShape)) : true;
  // The exact pre-attempt raw TRS plus the committed girth morphs is the last-resort fallback.
  const restoreFallback = (fallback: readonly OwnedTransform[]) => {
    restoreOwnedTransforms(adapter.root, fallback);
    runBodyShape(committedBodyShape);
  };

  /**
   * Restores the last committed proportions, rebuilds every derived runtime, and reapplies pose.
   * The exact pre-attempt raw TRS is the final fallback; a failed recovery is reload-required
   * because raw and normalized ownership can no longer be proven coherent.
   */
  const recoverCommittedLifecycle = (fallback: readonly OwnedTransform[]) => {
    const current = currentGeneration();
    if (!current.current) {
      restoreFallback(fallback);
      return false;
    }
    const recovered =
      invokeLifecycle(adapter.resetNormalizedPoseAndSyncRawRest) &&
      currentGeneration().current &&
      writeTargets(adapter.root, captures, committedTargets) &&
      runBodyShape(committedBodyShape) &&
      currentGeneration().current &&
      invokeLifecycle(adapter.rebuildNormalizedRig) &&
      currentGeneration().current &&
      runConstraintInit() &&
      currentGeneration().current &&
      runColliderSync(committedUniformScale, committedBodyShape) &&
      currentGeneration().current &&
      runSpringInit() &&
      currentGeneration().current &&
      invokeLifecycle(adapter.reapplyAuthoredPose) &&
      currentGeneration().current;
    if (!recovered) restoreFallback(fallback);
    return recovered;
  };

  const applyInternal = (
    proportions: unknown,
    operation: StudioVrmProportionRigOperation
  ): StudioVrmProportionRigApplyResult => {
    applyGeneration += 1;
    if (disposed) {
      return makeFailure(operation, "disposed", "The proportion-rig runtime is already disposed.", null);
    }
    const atStart = currentGeneration();
    if (!atStart.current) {
      return makeFailure(
        operation,
        "stale-model-generation",
        "The captured model generation is no longer current.",
        atStart.observed
      );
    }

    const authoredProportions = freezeProportions(sanitizeStudioVrmProportions(proportions));
    if (hierarchy.sourceProportionsOnly && (authoredProportions.presetId || STUDIO_VRM_PROPORTION_KEYS.some(key => authoredProportions[key] !== NEUTRAL_STUDIO_VRM_PROPORTIONS[key]))) {
      return makeFailure(operation, "invalid-proportion-plan", "이 모델은 원래 체형에서 포즈와 채색을 사용할 수 있어요. 체형 비율을 기본값으로 돌려 주세요.", atStart.observed);
    }
    const runtimePreset = resolveRuntimePreset(authoredProportions);
    let runtimeProportions = authoredProportions;
    const provisionalTargets = resolveSafeTargets(runtimeProportions, snapshot, captures.length);
    if (!provisionalTargets.ok) {
      return makeFailure(operation, "invalid-proportion-plan", provisionalTargets.issueCode, atStart.observed, "not-needed",
        { code: provisionalTargets.issueCode, params: provisionalTargets.params });
    }
    let targets = provisionalTargets.targets;

    const rollback = captureOwnedTransforms(adapter.root, captures);
    const stages: StudioVrmProportionRigStage[] = [];
    const failLifecycle = (stage: StudioVrmProportionRigStage, message: string, detail?: ProportionDetail) => {
      const recovered = recoverCommittedLifecycle(rollback);
      return makeFailure(
        operation,
        recovered ? "lifecycle-failed" : "lifecycle-recovery-failed",
        `${stage}: ${message}`,
        currentGeneration().observed,
        recovered ? "restored" : "reload-required",
        detail
      );
    };
    const failStale = (message: string, observed: StudioVrmProportionModelGeneration | null) => {
      restoreFallback(rollback);
      return makeFailure(operation, "stale-model-generation", message, observed);
    };

    if (!invokeLifecycle(adapter.resetNormalizedPoseAndSyncRawRest)) {
      return failLifecycle(
        "reset-normalized-pose-and-sync-raw-rest",
        "The normalized pose could not be reset and synchronized to raw rest."
      );
    }
    stages.push("reset-normalized-pose-and-sync-raw-rest");
    const afterReset = currentGeneration();
    if (!afterReset.current) {
      return failStale(
        "The model was replaced while synchronizing its raw rest pose.",
        afterReset.observed
      );
    }

    let targetByBone = new Map(targets.map((target) => [target.boneName, target]));
    if (!writeTargets(adapter.root, captures, targetByBone)) {
      return failLifecycle("write-raw-proportion-targets", "A target could not be written safely.");
    }
    stages.push("write-raw-proportion-targets");
    const provisionalWorldPositions = captureWorldPositions(adapter.root, captures);
    const afterProvisionalWrite = currentGeneration();
    if (!afterProvisionalWrite.current) {
      return failStale(
        "The model was replaced while writing raw proportion targets.",
        afterProvisionalWrite.observed
      );
    }

    let presetClamped = false;
    if (runtimePreset) {
      const actualHeadJointY = provisionalWorldPositions.find(
        (entry) => entry.boneName === "head"
      )?.position[1];
      if (typeof actualHeadJointY !== "number" || !Number.isFinite(actualHeadJointY)) {
        return failLifecycle(
          "write-raw-proportion-targets",
          "The model-specific head joint position could not be measured."
        );
      }
      const modelResolved = resolveModelSpecificPresetProportions(
        authoredProportions,
        runtimePreset.targetHeadUnits,
        actualHeadJointY,
        snapshot
      );
      runtimeProportions = modelResolved.runtime;
      presetClamped = modelResolved.clamped;
      const modelTargets = resolveSafeTargets(runtimeProportions, snapshot, captures.length);
      if (!modelTargets.ok) {
        return failLifecycle("write-raw-proportion-targets", modelTargets.issueCode,
          { code: modelTargets.issueCode, params: modelTargets.params });
      }
      targets = modelTargets.targets;
      targetByBone = new Map(targets.map((target) => [target.boneName, target]));
      if (!writeTargets(adapter.root, captures, targetByBone)) {
        return failLifecycle(
          "write-raw-proportion-targets",
          "The model-specific preset targets could not be written safely."
        );
      }
    }

    const worldPositions = captureWorldPositions(adapter.root, captures);
    const afterWrite = currentGeneration();
    if (!afterWrite.current) {
      return failStale(
        "The model was replaced while resolving model-specific proportion targets.",
        afterWrite.observed
      );
    }
    const metrics = freezeMetrics(
      resolveActualProportionMetrics(worldPositions, targetByBone, snapshot)
    );
    const presetResolution: StudioVrmProportionRigPresetResolution | null = runtimePreset
      ? Object.freeze({
          presetId: runtimePreset.id,
          targetHeadUnits: runtimePreset.targetHeadUnits,
          authoredHeadBodyRatio: authoredProportions.headBodyRatio,
          runtimeHeadBodyRatio: runtimeProportions.headBodyRatio,
          achievedHeadUnits: metrics.headUnits,
          clamped: presetClamped,
        })
      : null;

    if (!runBodyShape(runtimeProportions.bodyShape)) {
      return failLifecycle("apply-body-shape", "The body-shape morphs could not be applied.");
    }
    stages.push(adapter.applyBodyShape ? "apply-body-shape" : "body-shape-unavailable");

    if (!invokeLifecycle(adapter.rebuildNormalizedRig)) {
      return failLifecycle("rebuild-normalized-rig", "The normalized humanoid could not be rebuilt.");
    }
    stages.push("rebuild-normalized-rig");
    const afterRebuild = currentGeneration();
    if (!afterRebuild.current) {
      return failStale(
        "The model was replaced while rebuilding its normalized humanoid.",
        afterRebuild.observed
      );
    }

    if (adapter.setNodeConstraintInitState) {
      if (!invokeLifecycle(adapter.setNodeConstraintInitState)) {
        return failLifecycle(
          "set-node-constraint-init-state",
          "The node-constraint initial state could not be captured."
        );
      }
      stages.push("set-node-constraint-init-state");
    } else {
      stages.push("node-constraint-state-unavailable");
    }
    const afterConstraint = currentGeneration();
    if (!afterConstraint.current) {
      return failStale(
        "The model was replaced while initializing node constraints.",
        afterConstraint.observed
      );
    }

    // Colliders first: `setInitState()` recaptures joint rest against whatever collider geometry
    // is current, so a collider resized afterwards would be inconsistent with the captured rest.
    if (adapter.syncSpringBoneColliderShapes) {
      if (!runColliderSync(runtimeProportions.overallHeight, runtimeProportions.bodyShape)) {
        return failLifecycle(
          "sync-spring-bone-colliders",
          "The spring-bone collider shapes could not be resized."
        );
      }
      stages.push("sync-spring-bone-colliders");
    } else {
      stages.push("spring-bone-colliders-unavailable");
    }

    if (adapter.setSpringBoneInitState) {
      if (!invokeLifecycle(adapter.setSpringBoneInitState)) {
        return failLifecycle(
          "set-spring-bone-init-state",
          "The spring-bone initial state could not be captured."
        );
      }
      stages.push("set-spring-bone-init-state");
    } else {
      stages.push("spring-bone-state-unavailable");
    }
    const afterSpring = currentGeneration();
    if (!afterSpring.current) {
      return failStale(
        "The model was replaced while initializing spring bones.",
        afterSpring.observed
      );
    }

    if (!invokeLifecycle(adapter.reapplyAuthoredPose)) {
      return failLifecycle("reapply-authored-pose", "The authored pose could not be reapplied.");
    }
    stages.push("reapply-authored-pose");
    const afterPose = currentGeneration();
    if (!afterPose.current) {
      return failStale(
        "The model was replaced while reapplying the authored pose.",
        afterPose.observed
      );
    }

    committedTargets = targetByBone;
    committedUniformScale = runtimeProportions.overallHeight;
    committedBodyShape = runtimeProportions.bodyShape;
    adapter.root.updateMatrixWorld(true);
    return Object.freeze({
      ok: true,
      runtimeVersion: STUDIO_VRM_PROPORTION_RIG_RUNTIME_VERSION,
      operation,
      modelGeneration: initialGeneration.value,
      applyGeneration,
      authoredProportions,
      runtimeProportions,
      presetResolution,
      headMeasurement,
      targets,
      worldPositions,
      metrics,
      stages: Object.freeze(stages),
    });
  };

  const runtime: StudioVrmProportionRigRuntime = {
    runtimeVersion: STUDIO_VRM_PROPORTION_RIG_RUNTIME_VERSION,
    modelGeneration: initialGeneration.value,
    snapshot,
    sourceProportionsOnly: hierarchy.sourceProportionsOnly,
    ...(adapter.applyBodyShape ? {
      previewBodyShape: (shape: StudioVrmBodyShape | undefined) => !disposed && currentGeneration().current && runBodyShape(shape),
    } : {}),
    get disposed() { return disposed; },
    apply: (proportions) => applyInternal(proportions, "apply"),
    restore: () => applyInternal(NEUTRAL_STUDIO_VRM_PROPORTIONS, "restore"),
    dispose: () => {
      const result = applyInternal(NEUTRAL_STUDIO_VRM_PROPORTIONS, "dispose");
      if (result.ok) disposed = true;
      return result;
    },
  };

  return Object.freeze({ ok: true, runtime: Object.freeze(runtime) });
}
