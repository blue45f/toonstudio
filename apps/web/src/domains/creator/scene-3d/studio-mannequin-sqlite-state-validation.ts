import { normalizeStudioMannequinPose, type StudioMannequinPersistentState } from "./studio-mannequin-poses";

function sameNumber(left: number, right: number): boolean {
  return left === right || (Object.is(left, -0) && right === 0);
}

function sameQuantizedPoseNumber(left: number, right: number): boolean {
  return sameNumber(left, right) || Math.abs(left - right) <= 0.00000051;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 값이 undefined 인 키는 JSON 에 실리지 않으므로 없는 키로 본다. */
function definedKeys(value: Record<string, unknown>): string {
  return Object.keys(value).filter((key) => value[key] !== undefined).sort().join("|");
}

function isCanonicalParams(
  input: unknown,
  canonical: StudioMannequinPersistentState["params"],
): boolean {
  if (!isPlainRecord(input)) return false;
  const inputParamKeys = Object.keys(input).sort();
  const canonicalParamKeys = Object.keys(canonical).sort();
  if (
    inputParamKeys.length !== canonicalParamKeys.length ||
    inputParamKeys.some((key, index) => key !== canonicalParamKeys[index])
  ) {
    return false;
  }
  for (const key of canonicalParamKeys) {
    const param = key as keyof StudioMannequinPersistentState["params"];
    const left = input[param];
    const right = canonical[param];
    if (left === undefined || right === undefined) {
      if (left !== right) return false;
    } else if (typeof left !== "number" || !sameNumber(left, right)) {
      return false;
    }
  }
  return true;
}

function isCanonicalPose(
  input: unknown,
  canonical: StudioMannequinPersistentState["pose"],
): boolean {
  if (!isPlainRecord(input) || Object.keys(input).sort().join("|") !== "joints|pelvisOffset") {
    return false;
  }
  const pose = input as unknown as StudioMannequinPersistentState["pose"];
  if (
    !Array.isArray(pose.pelvisOffset) ||
    pose.pelvisOffset.length !== 3 ||
    pose.pelvisOffset.some((value) => !Number.isFinite(value)) ||
    !isPlainRecord(pose.joints)
  ) {
    return false;
  }
  for (let index = 0; index < 3; index += 1) {
    if (!sameQuantizedPoseNumber(pose.pelvisOffset[index], canonical.pelvisOffset[index])) {
      return false;
    }
  }
  const normalized = normalizeStudioMannequinPose(pose);
  const inputJointKeys = Object.keys(pose.joints).sort();
  const normalizedJointKeys = Object.keys(normalized.joints).sort();
  if (
    inputJointKeys.length !== normalizedJointKeys.length ||
    inputJointKeys.some((key, index) => key !== normalizedJointKeys[index])
  ) {
    return false;
  }
  for (const jointId of normalizedJointKeys) {
    const inputRotation = pose.joints[jointId as keyof typeof pose.joints];
    const normalizedRotation = normalized.joints[jointId as keyof typeof normalized.joints];
    if (!inputRotation || !normalizedRotation) return false;
    for (let index = 0; index < 3; index += 1) {
      if (!sameQuantizedPoseNumber(inputRotation[index], normalizedRotation[index])) return false;
    }
  }
  return true;
}

/** 2인 구도 상대 인형도 주인공과 같은 엄격 계약(무손실·무클램프)을 따른다. */
function isCanonicalPartner(
  input: unknown,
  canonical: NonNullable<StudioMannequinPersistentState["partner"]>,
): boolean {
  const keys = canonical.handPresetId ? "handPresetId|offset|params|pose|yawRad" : "offset|params|pose|yawRad";
  if (!isPlainRecord(input) || definedKeys(input) !== keys || input.handPresetId !== canonical.handPresetId) return false;
  const offset = input.offset;
  if (!Array.isArray(offset) || offset.length !== 3) return false;
  for (let index = 0; index < 3; index += 1) {
    const value: unknown = offset[index];
    if (typeof value !== "number" || !sameQuantizedPoseNumber(value, canonical.offset[index])) {
      return false;
    }
  }
  if (typeof input.yawRad !== "number" || !sameQuantizedPoseNumber(input.yawRad, canonical.yawRad)) {
    return false;
  }
  return isCanonicalParams(input.params, canonical.params) && isCanonicalPose(input.pose, canonical.pose);
}

function isCanonicalRigState(
  input: unknown,
  canonical: NonNullable<StudioMannequinPersistentState["rig"]>,
): boolean {
  if (!isPlainRecord(input) || definedKeys(input) !== definedKeys(canonical as unknown as Record<string, unknown>)) {
    return false;
  }
  if (canonical.handContacts !== undefined) {
    if (
      !isPlainRecord(input.handContacts) ||
      definedKeys(input.handContacts) !== definedKeys(canonical.handContacts as unknown as Record<string, unknown>) ||
      input.handContacts.left !== canonical.handContacts.left ||
      input.handContacts.right !== canonical.handContacts.right
    ) {
      return false;
    }
  } else if (input.handContacts !== undefined) {
    return false;
  }
  if (input.contrapposto !== canonical.contrapposto) return false;
  if (input.quadView !== canonical.quadView) return false;
  if (canonical.cameraFovDeg !== undefined) {
    if (typeof input.cameraFovDeg !== "number" || !sameQuantizedPoseNumber(input.cameraFovDeg, canonical.cameraFovDeg)) {
      return false;
    }
  } else if (input.cameraFovDeg !== undefined) {
    return false;
  }
  return input.projection === canonical.projection;
}

export function isCanonicalMannequinInput(
  input: StudioMannequinPersistentState,
  canonical: StudioMannequinPersistentState,
): boolean {
  if (!isPlainRecord(input)) return false;
  const record = input as unknown as Record<string, unknown>;
  const expectedKeyList = ["params", "pose"];
  if (canonical.partner) expectedKeyList.push("partner");
  if (canonical.rig) expectedKeyList.push("rig");
  if (canonical.imported) expectedKeyList.push("imported");
  const expectedKeys = expectedKeyList.sort().join("|");
  if (definedKeys(record) !== expectedKeys) return false;
  if (!isCanonicalParams(record.params, canonical.params) || !isCanonicalPose(record.pose, canonical.pose)) {
    return false;
  }
  if (canonical.partner && !isCanonicalPartner(record.partner, canonical.partner)) return false;
  return (!canonical.rig || isCanonicalRigState(record.rig, canonical.rig))
    && (!canonical.imported || isCanonicalImportedMetadataValue(record.imported, canonical.imported));
}

/** 저장 모델 metadata는 키 순서만 무시하고, 필드 유실·값 정규화는 그대로 거절한다. */
function isCanonicalImportedMetadataValue(input: unknown, canonical: unknown): boolean {
  if (Array.isArray(canonical)) {
    if (!Array.isArray(input) || input.length !== canonical.length
      || Object.keys(input).sort().join("|") !== Object.keys(canonical).sort().join("|")) return false;
    return canonical.every((value, index) => isCanonicalImportedMetadataValue(input[index], value));
  }
  if (isPlainRecord(canonical)) {
    if (!isPlainRecord(input)) return false;
    const record = input as Record<string, unknown>, expected = canonical as Record<string, unknown>;
    if (definedKeys(record) !== definedKeys(expected)) return false;
    return Object.keys(expected).every(key => expected[key] === undefined
      || isCanonicalImportedMetadataValue(record[key], expected[key]));
  }
  return Object.is(input, canonical);
}
