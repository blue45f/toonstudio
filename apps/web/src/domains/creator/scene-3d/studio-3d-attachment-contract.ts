/**
 * Renderer-neutral attachment contract shared by VRM and canonical rigged-GLB workflows.
 *
 * This module owns persistence intent only. It deliberately has no Three.js, VRM, DOM, storage,
 * network, or editor imports. Runtime adapters may read the normalized document, but renderer
 * state never becomes document authority.
 */

import {
  STUDIO_3D_ATTACHMENT_DOCUMENT_KIND,
  STUDIO_3D_ATTACHMENT_DOCUMENT_VERSION,
  STUDIO_3D_ATTACHMENT_GRIP_PRESETS,
  STUDIO_3D_ATTACHMENT_HUMANOID_BONES,
  STUDIO_3D_ATTACHMENT_MAX_ANCHOR_KEY_LENGTH,
  STUDIO_3D_ATTACHMENT_MAX_CONSTRAINTS,
  STUDIO_3D_ATTACHMENT_MAX_DOCUMENT_BYTES,
  STUDIO_3D_ATTACHMENT_MAX_ID_LENGTH,
  STUDIO_3D_ATTACHMENT_MAX_LOCAL_DISTANCE,
  STUDIO_3D_ATTACHMENT_MAX_LOCAL_SCALE,
  STUDIO_3D_ATTACHMENT_MAX_NODES,
  STUDIO_3D_ATTACHMENT_MIN_LOCAL_SCALE,
  STUDIO_3D_ATTACHMENT_ONE_WAY_AUTHORITY,
  canonicalAnchorKey,
  canonicalId,
  hasOnlyKeys,
  snapshotDenseArray,
  snapshotPlainRecord,
  type Studio3dAttachmentAnchorRef,
  type Studio3dAttachmentAssetAnchorRef,
  type Studio3dAttachmentAssetKind,
  type Studio3dAttachmentAuthority,
  type Studio3dAttachmentAuthorityChannel,
  type Studio3dAttachmentAuthorityPolicy,
  type Studio3dAttachmentBindingIssue,
  type Studio3dAttachmentBindingIssueCode,
  type Studio3dAttachmentBindingValidation,
  type Studio3dAttachmentConstraint,
  type Studio3dAttachmentContentHash,
  type Studio3dAttachmentDocument,
  type Studio3dAttachmentDrivenAnchorRef,
  type Studio3dAttachmentGripPreset,
  type Studio3dAttachmentGripPresetId,
  type Studio3dAttachmentHumanoidAnchorRef,
  type Studio3dAttachmentHumanoidBone,
  type Studio3dAttachmentJointAnchorRef,
  type Studio3dAttachmentLocalAnchorRef,
  type Studio3dAttachmentNodeBinding,
  type Studio3dAttachmentQuaternion,
  type Studio3dAttachmentRigAnchorRef,
  type Studio3dAttachmentRuntimeNodeIdentity,
  type Studio3dAttachmentSecondaryHand,
  type Studio3dAttachmentTransform,
  type Studio3dAttachmentVec3,
} from "./studio-3d-attachment-types";

export {
  STUDIO_3D_ATTACHMENT_DOCUMENT_KIND,
  STUDIO_3D_ATTACHMENT_DOCUMENT_VERSION,
  STUDIO_3D_ATTACHMENT_GRIP_PRESETS,
  STUDIO_3D_ATTACHMENT_HUMANOID_BONES,
  STUDIO_3D_ATTACHMENT_MAX_ANCHOR_KEY_LENGTH,
  STUDIO_3D_ATTACHMENT_MAX_CONSTRAINTS,
  STUDIO_3D_ATTACHMENT_MAX_DOCUMENT_BYTES,
  STUDIO_3D_ATTACHMENT_MAX_ID_LENGTH,
  STUDIO_3D_ATTACHMENT_MAX_LOCAL_DISTANCE,
  STUDIO_3D_ATTACHMENT_MAX_LOCAL_SCALE,
  STUDIO_3D_ATTACHMENT_MAX_NODES,
  STUDIO_3D_ATTACHMENT_MIN_LOCAL_SCALE,
  STUDIO_3D_ATTACHMENT_ONE_WAY_AUTHORITY,
};
export type {
  Studio3dAttachmentAnchorRef,
  Studio3dAttachmentAssetAnchorRef,
  Studio3dAttachmentAssetKind,
  Studio3dAttachmentAuthority,
  Studio3dAttachmentAuthorityChannel,
  Studio3dAttachmentAuthorityPolicy,
  Studio3dAttachmentBindingIssue,
  Studio3dAttachmentBindingIssueCode,
  Studio3dAttachmentBindingValidation,
  Studio3dAttachmentConstraint,
  Studio3dAttachmentContentHash,
  Studio3dAttachmentDocument,
  Studio3dAttachmentDrivenAnchorRef,
  Studio3dAttachmentGripPreset,
  Studio3dAttachmentGripPresetId,
  Studio3dAttachmentHumanoidAnchorRef,
  Studio3dAttachmentHumanoidBone,
  Studio3dAttachmentJointAnchorRef,
  Studio3dAttachmentLocalAnchorRef,
  Studio3dAttachmentNodeBinding,
  Studio3dAttachmentQuaternion,
  Studio3dAttachmentRigAnchorRef,
  Studio3dAttachmentRuntimeNodeIdentity,
  Studio3dAttachmentSecondaryHand,
  Studio3dAttachmentTransform,
  Studio3dAttachmentVec3,
};

const SHA256_PATTERN = /^sha256:([a-f0-9]{64})$/iu;
const HUMANOID_BONES = new Set<string>(STUDIO_3D_ATTACHMENT_HUMANOID_BONES);
const ASSET_KINDS = new Set<string>(["vrm", "rigged-glb", "static-glb"]);
const GRIP_PRESETS = new Set<string>(STUDIO_3D_ATTACHMENT_GRIP_PRESETS);

function canonicalHash(value: unknown): Studio3dAttachmentContentHash | null {
  if (typeof value !== "string") return null;
  const match = SHA256_PATTERN.exec(value.trim());
  return match ? `sha256:${match[1].toLowerCase()}` : null;
}

function boundedFinite(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= minimum &&
    value <= maximum
    ? Object.is(value, -0)
      ? 0
      : value
    : null;
}

function normalizeVec3(
  value: unknown,
  minimum: number,
  maximum: number,
): Studio3dAttachmentVec3 | null {
  const values = snapshotDenseArray(value, 3, 3);
  if (!values) return null;
  const x = boundedFinite(values[0], minimum, maximum);
  const y = boundedFinite(values[1], minimum, maximum);
  const z = boundedFinite(values[2], minimum, maximum);
  return x === null || y === null || z === null ? null : Object.freeze([x, y, z]);
}

function canonicalQuaternionSign(
  value: Studio3dAttachmentQuaternion,
): Studio3dAttachmentQuaternion {
  const signProbe = value[3] !== 0
    ? value[3]
    : value[0] !== 0
      ? value[0]
      : value[1] !== 0
        ? value[1]
        : value[2];
  if (signProbe >= 0) return value;
  return Object.freeze(value.map((component) => component === 0 ? 0 : -component)) as
    Studio3dAttachmentQuaternion;
}

function normalizeQuaternion(value: unknown): Studio3dAttachmentQuaternion | null {
  const values = snapshotDenseArray(value, 4, 4);
  if (!values) return null;
  const components = values.map((component) => boundedFinite(component, -1_000_000, 1_000_000));
  if (components.some((component) => component === null)) return null;

  const [x, y, z, w] = components as [number, number, number, number];
  const magnitude = Math.hypot(x, y, z, w);
  if (!Number.isFinite(magnitude) || magnitude < 1e-8) return null;

  const normalized = Object.freeze(
    [x / magnitude, y / magnitude, z / magnitude, w / magnitude].map((component) =>
      Object.is(component, -0) ? 0 : component),
  ) as Studio3dAttachmentQuaternion;
  return canonicalQuaternionSign(normalized);
}

function normalizeTransform(value: unknown): Studio3dAttachmentTransform | null {
  const record = snapshotPlainRecord(value);
  if (!record || !hasOnlyKeys(record, ["position", "rotation", "scale"])) return null;
  const position = normalizeVec3(
    record.position,
    -STUDIO_3D_ATTACHMENT_MAX_LOCAL_DISTANCE,
    STUDIO_3D_ATTACHMENT_MAX_LOCAL_DISTANCE,
  );
  const rotation = normalizeQuaternion(record.rotation);
  const scale = normalizeVec3(
    record.scale,
    STUDIO_3D_ATTACHMENT_MIN_LOCAL_SCALE,
    STUDIO_3D_ATTACHMENT_MAX_LOCAL_SCALE,
  );
  if (!position || !rotation || !scale) return null;
  return Object.freeze({ position, rotation, scale });
}

function normalizeAnchor(value: unknown): Studio3dAttachmentAnchorRef | null {
  const record = snapshotPlainRecord(value);
  if (!record || typeof record.kind !== "string") return null;

  if (record.kind === "asset") {
    if (!hasOnlyKeys(record, ["kind", "anchorId"])) return null;
    const anchorId = canonicalAnchorKey(record.anchorId);
    return anchorId ? Object.freeze({ kind: "asset", anchorId }) : null;
  }
  if (record.kind === "local") {
    if (!hasOnlyKeys(record, ["kind", "transform"])) return null;
    const transform = normalizeTransform(record.transform);
    return transform ? Object.freeze({ kind: "local", transform }) : null;
  }
  if (record.kind === "humanoid") {
    if (
      !hasOnlyKeys(record, ["kind", "bone"]) ||
      typeof record.bone !== "string" ||
      !HUMANOID_BONES.has(record.bone)
    ) {
      return null;
    }
    return Object.freeze({
      kind: "humanoid",
      bone: record.bone as Studio3dAttachmentHumanoidBone,
    });
  }
  if (record.kind === "joint") {
    if (!hasOnlyKeys(record, ["kind", "jointKey"])) return null;
    const jointKey = canonicalAnchorKey(record.jointKey);
    return jointKey ? Object.freeze({ kind: "joint", jointKey }) : null;
  }
  return null;
}

function isDrivenAnchor(
  value: Studio3dAttachmentAnchorRef,
): value is Studio3dAttachmentDrivenAnchorRef {
  return value.kind === "asset" || value.kind === "local";
}

function isRigAnchor(value: Studio3dAttachmentAnchorRef): value is Studio3dAttachmentRigAnchorRef {
  return value.kind === "humanoid" || value.kind === "joint";
}

function normalizeGrip(value: unknown): Studio3dAttachmentGripPreset | null {
  const record = snapshotPlainRecord(value);
  if (
    !record ||
    !hasOnlyKeys(record, ["preset", "strength"]) ||
    typeof record.preset !== "string" ||
    !GRIP_PRESETS.has(record.preset)
  ) {
    return null;
  }
  const strength = boundedFinite(record.strength, 0, 1);
  return strength === null
    ? null
    : Object.freeze({
        preset: record.preset as Studio3dAttachmentGripPresetId,
        strength,
      });
}

function normalizeSecondaryHand(value: unknown): Studio3dAttachmentSecondaryHand | null {
  const record = snapshotPlainRecord(value);
  if (!record || !hasOnlyKeys(record, ["drivenAnchor", "handAnchor", "weight"])) return null;
  const drivenAnchor = normalizeAnchor(record.drivenAnchor);
  const handAnchor = normalizeAnchor(record.handAnchor);
  const weight = boundedFinite(record.weight, 0, 1);
  if (!drivenAnchor || !isDrivenAnchor(drivenAnchor) || !handAnchor || !isRigAnchor(handAnchor)) {
    return null;
  }
  if (
    handAnchor.kind === "humanoid" &&
    handAnchor.bone !== "leftHand" &&
    handAnchor.bone !== "rightHand"
  ) {
    return null;
  }
  return weight === null ? null : Object.freeze({ drivenAnchor, handAnchor, weight });
}

function normalizeNode(value: unknown): Studio3dAttachmentNodeBinding | null {
  const record = snapshotPlainRecord(value);
  if (
    !record ||
    !hasOnlyKeys(record, ["id", "assetKind", "contentHash"], ["skeletonHash"])
  ) {
    return null;
  }
  const id = canonicalId(record.id);
  const contentHash = canonicalHash(record.contentHash);
  const assetKind = typeof record.assetKind === "string" && ASSET_KINDS.has(record.assetKind)
    ? record.assetKind as Studio3dAttachmentAssetKind
    : null;
  const hasSkeletonHash = Object.prototype.hasOwnProperty.call(record, "skeletonHash");
  const skeletonHash = hasSkeletonHash ? canonicalHash(record.skeletonHash) : null;
  if (!id || !contentHash || !assetKind) return null;
  if (assetKind === "static-glb" ? hasSkeletonHash : !skeletonHash) return null;

  return Object.freeze({
    id,
    assetKind,
    contentHash,
    ...(skeletonHash ? { skeletonHash } : {}),
  });
}

function normalizeConstraint(value: unknown): Studio3dAttachmentConstraint | null {
  const record = snapshotPlainRecord(value);
  if (
    !record ||
    !hasOnlyKeys(
      record,
      [
        "id",
        "drivenNodeId",
        "targetNodeId",
        "drivenAnchor",
        "targetAnchor",
        "offset",
        "grip",
        "enabled",
        "weight",
        "authority",
      ],
      ["secondaryHand"],
    ) ||
    record.authority !== "attachment-document" ||
    typeof record.enabled !== "boolean"
  ) {
    return null;
  }

  const id = canonicalId(record.id);
  const drivenNodeId = canonicalId(record.drivenNodeId);
  const targetNodeId = canonicalId(record.targetNodeId);
  const drivenAnchor = normalizeAnchor(record.drivenAnchor);
  const targetAnchor = normalizeAnchor(record.targetAnchor);
  const offset = normalizeTransform(record.offset);
  const grip = normalizeGrip(record.grip);
  const weight = boundedFinite(record.weight, 0, 1);
  const hasSecondary = Object.prototype.hasOwnProperty.call(record, "secondaryHand");
  const secondaryHand = hasSecondary ? normalizeSecondaryHand(record.secondaryHand) : null;

  if (
    !id ||
    !drivenNodeId ||
    !targetNodeId ||
    drivenNodeId === targetNodeId ||
    !drivenAnchor ||
    !isDrivenAnchor(drivenAnchor) ||
    !targetAnchor ||
    !offset ||
    !grip ||
    weight === null ||
    (hasSecondary && !secondaryHand)
  ) {
    return null;
  }

  return Object.freeze({
    id,
    drivenNodeId,
    targetNodeId,
    drivenAnchor,
    targetAnchor,
    offset,
    grip,
    ...(secondaryHand ? { secondaryHand } : {}),
    enabled: record.enabled,
    weight,
    authority: "attachment-document",
  });
}

function normalizeAuthority(value: unknown): Studio3dAttachmentAuthorityPolicy | null {
  const record = snapshotPlainRecord(value);
  if (
    !record ||
    !hasOnlyKeys(record, [
      "constraintIntent",
      "targetPose",
      "drivenWorldTransform",
      "secondaryHandPose",
      "feedback",
    ]) ||
    record.constraintIntent !== "attachment-document" ||
    record.targetPose !== "rig-runtime" ||
    record.drivenWorldTransform !== "attachment-solver" ||
    record.secondaryHandPose !== "secondary-hand-ik" ||
    record.feedback !== "forbidden"
  ) {
    return null;
  }
  return STUDIO_3D_ATTACHMENT_ONE_WAY_AUTHORITY;
}

function anchorsEqual(
  first: Studio3dAttachmentAnchorRef,
  second: Studio3dAttachmentAnchorRef,
): boolean {
  if (first.kind !== second.kind) return false;
  if (first.kind === "asset" && second.kind === "asset") return first.anchorId === second.anchorId;
  if (first.kind === "humanoid" && second.kind === "humanoid") return first.bone === second.bone;
  if (first.kind === "joint" && second.kind === "joint") return first.jointKey === second.jointKey;
  if (first.kind !== "local" || second.kind !== "local") return false;
  return (
    first.transform.position.every((value, index) => value === second.transform.position[index]) &&
    first.transform.rotation.every((value, index) => value === second.transform.rotation[index]) &&
    first.transform.scale.every((value, index) => value === second.transform.scale[index])
  );
}

function hasAttachmentCycle(
  constraints: readonly Studio3dAttachmentConstraint[],
): boolean {
  const targetByDriven = new Map(
    constraints.map((constraint) => [constraint.drivenNodeId, constraint.targetNodeId] as const),
  );
  for (const startNodeId of targetByDriven.keys()) {
    const visited = new Set<string>();
    let cursor: string | undefined = startNodeId;
    while (cursor !== undefined) {
      if (visited.has(cursor)) return true;
      visited.add(cursor);
      cursor = targetByDriven.get(cursor);
    }
  }
  return false;
}

function normalizeDecodedDocument(value: unknown): Studio3dAttachmentDocument | null {
  const record = snapshotPlainRecord(value);
  if (
    !record ||
    !hasOnlyKeys(record, ["kind", "version", "authority", "nodes", "constraints"]) ||
    record.kind !== STUDIO_3D_ATTACHMENT_DOCUMENT_KIND ||
    record.version !== STUDIO_3D_ATTACHMENT_DOCUMENT_VERSION
  ) {
    return null;
  }
  const authority = normalizeAuthority(record.authority);
  const rawNodes = snapshotDenseArray(record.nodes, 0, STUDIO_3D_ATTACHMENT_MAX_NODES);
  const rawConstraints = snapshotDenseArray(
    record.constraints,
    0,
    STUDIO_3D_ATTACHMENT_MAX_CONSTRAINTS,
  );
  if (!authority || !rawNodes || !rawConstraints) return null;

  const nodes: Studio3dAttachmentNodeBinding[] = [];
  const nodeIds = new Set<string>();
  for (const candidate of rawNodes) {
    const node = normalizeNode(candidate);
    if (!node || nodeIds.has(node.id)) return null;
    nodeIds.add(node.id);
    nodes.push(node);
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const constraints: Studio3dAttachmentConstraint[] = [];
  const constraintIds = new Set<string>();
  const drivenNodeIds = new Set<string>();
  for (const candidate of rawConstraints) {
    const constraint = normalizeConstraint(candidate);
    if (
      !constraint ||
      constraintIds.has(constraint.id) ||
      drivenNodeIds.has(constraint.drivenNodeId) ||
      !nodeById.has(constraint.drivenNodeId) ||
      !nodeById.has(constraint.targetNodeId)
    ) {
      return null;
    }

    const targetNode = nodeById.get(constraint.targetNodeId);
    const targetNeedsSkeleton =
      isRigAnchor(constraint.targetAnchor) || constraint.secondaryHand !== undefined;
    if (targetNeedsSkeleton && !targetNode?.skeletonHash) return null;
    if (
      constraint.secondaryHand &&
      (
        anchorsEqual(constraint.drivenAnchor, constraint.secondaryHand.drivenAnchor) ||
        anchorsEqual(constraint.targetAnchor, constraint.secondaryHand.handAnchor)
      )
    ) {
      return null;
    }

    constraintIds.add(constraint.id);
    drivenNodeIds.add(constraint.drivenNodeId);
    constraints.push(constraint);
  }
  if (hasAttachmentCycle(constraints)) return null;

  return Object.freeze({
    kind: STUDIO_3D_ATTACHMENT_DOCUMENT_KIND,
    version: STUDIO_3D_ATTACHMENT_DOCUMENT_VERSION,
    authority,
    nodes: Object.freeze(nodes),
    constraints: Object.freeze(constraints),
  });
}

/**
 * Strict object normalizer. Unknown keys, accessors, sparse arrays, invalid references, duplicate
 * IDs/driven nodes, self-links, and longer dependency cycles are rejected rather than repaired.
 */
export function normalizeStudio3dAttachmentDocument(
  value: unknown,
): Studio3dAttachmentDocument | null {
  return normalizeDecodedDocument(value);
}

/** Parses bounded JSON and then applies the same strict canonical normalizer. */
export function parseStudio3dAttachmentDocument(
  raw: string,
): Studio3dAttachmentDocument | null {
  if (typeof raw !== "string" || raw.length < 2 || raw.length > STUDIO_3D_ATTACHMENT_MAX_DOCUMENT_BYTES) {
    return null;
  }
  let decoded: unknown;
  try {
    if (new TextEncoder().encode(raw).byteLength > STUDIO_3D_ATTACHMENT_MAX_DOCUMENT_BYTES) {
      return null;
    }
    decoded = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  return normalizeDecodedDocument(decoded);
}

/**
 * Runtime identity gate. Every node used by a constraint must still resolve to the exact asset and
 * skeleton used when authoring the binding. A mismatch never falls back to node name or joint
 * ordinal, because doing so can silently attach a prop to the wrong body part.
 */
export function validateStudio3dAttachmentBindings(
  document: unknown,
  runtimeNodes: unknown,
): Studio3dAttachmentBindingValidation {
  const normalizedDocument = normalizeStudio3dAttachmentDocument(document);
  if (!normalizedDocument) {
    return Object.freeze({
      ok: false,
      issues: Object.freeze([{ code: "invalid-document" as const }]),
      validatedNodeIds: Object.freeze([]),
    });
  }

  const rawRuntimeNodes = snapshotDenseArray(
    runtimeNodes,
    0,
    STUDIO_3D_ATTACHMENT_MAX_NODES,
  );
  if (!rawRuntimeNodes) {
    return Object.freeze({
      ok: false,
      issues: Object.freeze([{ code: "invalid-runtime-node" as const }]),
      validatedNodeIds: Object.freeze([]),
    });
  }

  const runtimeById = new Map<string, Studio3dAttachmentRuntimeNodeIdentity>();
  const issues: Studio3dAttachmentBindingIssue[] = [];
  for (let index = 0; index < rawRuntimeNodes.length; index += 1) {
    const record = snapshotPlainRecord(rawRuntimeNodes[index]);
    if (!record || !hasOnlyKeys(record, ["nodeId", "contentHash"], ["skeletonHash"])) {
      issues.push(Object.freeze({ code: "invalid-runtime-node", runtimeIndex: index }));
      continue;
    }
    const nodeId = canonicalId(record.nodeId);
    const contentHash = canonicalHash(record.contentHash);
    const hasSkeletonHash = Object.prototype.hasOwnProperty.call(record, "skeletonHash");
    const skeletonHash = hasSkeletonHash ? canonicalHash(record.skeletonHash) : null;
    if (!nodeId || !contentHash || (hasSkeletonHash && !skeletonHash)) {
      issues.push(Object.freeze({ code: "invalid-runtime-node", runtimeIndex: index }));
      continue;
    }
    if (runtimeById.has(nodeId)) {
      issues.push(Object.freeze({ code: "duplicate-runtime-node", nodeId, runtimeIndex: index }));
      continue;
    }
    runtimeById.set(
      nodeId,
      Object.freeze({
        nodeId,
        contentHash,
        ...(skeletonHash ? { skeletonHash } : {}),
      }),
    );
  }

  const referencedNodeIds = new Set<string>();
  for (const constraint of normalizedDocument.constraints) {
    referencedNodeIds.add(constraint.targetNodeId);
    referencedNodeIds.add(constraint.drivenNodeId);
  }
  const authoredById = new Map(
    normalizedDocument.nodes.map((node) => [node.id, node] as const),
  );
  for (const nodeId of referencedNodeIds) {
    const expected = authoredById.get(nodeId);
    const current = runtimeById.get(nodeId);
    if (!expected || !current) {
      issues.push(Object.freeze({ code: "missing-runtime-node", nodeId }));
      continue;
    }
    if (expected.contentHash !== current.contentHash) {
      issues.push(Object.freeze({ code: "content-hash-mismatch", nodeId }));
      continue;
    }
    if (expected.skeletonHash && !current.skeletonHash) {
      issues.push(Object.freeze({ code: "skeleton-hash-missing", nodeId }));
      continue;
    }
    if (expected.skeletonHash !== current.skeletonHash) {
      issues.push(Object.freeze({ code: "skeleton-hash-mismatch", nodeId }));
    }
  }

  if (issues.length > 0) {
    return Object.freeze({
      ok: false,
      issues: Object.freeze(issues),
      validatedNodeIds: Object.freeze([]),
    });
  }
  return Object.freeze({
    ok: true,
    issues: Object.freeze([]),
    validatedNodeIds: Object.freeze([...referencedNodeIds]),
  });
}

/** Only the declared authority may write a channel; all reverse/sideways writes fail closed. */
export function canStudio3dAttachmentAuthorityWrite(
  authority: Studio3dAttachmentAuthority,
  channel: Studio3dAttachmentAuthorityChannel,
): boolean {
  switch (channel) {
    case "constraint-intent":
      return authority === "attachment-document";
    case "target-pose":
      return authority === "rig-runtime";
    case "driven-world-transform":
      return authority === "attachment-solver";
    case "secondary-hand-pose":
      return authority === "secondary-hand-ik";
  }
}

/**
 * Allowed one-way data dependencies. Notably, secondary IK cannot feed the prop transform back,
 * and the attachment solver cannot overwrite the primary rig pose or persisted constraint.
 */
export function isStudio3dAttachmentAuthorityFlowAllowed(
  source: Studio3dAttachmentAuthority,
  consumer: Studio3dAttachmentAuthority,
): boolean {
  return (
    (source === "attachment-document" && consumer === "attachment-solver") ||
    (source === "rig-runtime" && consumer === "attachment-solver") ||
    (source === "attachment-solver" && consumer === "secondary-hand-ik")
  );
}
