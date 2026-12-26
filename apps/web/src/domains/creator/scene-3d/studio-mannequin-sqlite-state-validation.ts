import { canonicalizeStudioMannequinHands, normalizeStudioMannequinPose, type StudioMannequinPersistentState } from "./studio-mannequin-poses";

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
function definedKeys(value: object): string {
  return Object.entries(value).filter(([, field]) => field !== undefined).map(([key]) => key).sort().join("|");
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

/** 장면에 담긴 자세도 정규화 전후가 일치할 때만 배역에 옮긴다. */
export function readMannequinPoseAndHands(pose: unknown, hands: unknown) {
  const resolvedHands = canonicalizeStudioMannequinHands(hands);
  if (!resolvedHands || !isCanonicalMetadataValue(hands, resolvedHands, sameNumber)) return null;
  const resolvedPose = normalizeStudioMannequinPose(pose);
  if (!isCanonicalMetadataValue(pose, resolvedPose, sameQuantizedPoseNumber)) return null;
  return { pose: resolvedPose, hands: resolvedHands };
}

/** 2인 구도 상대 인형도 주인공과 같은 엄격 계약(무손실·무클램프)을 따른다. */
function isCanonicalPartner(
  input: unknown,
  canonical: NonNullable<StudioMannequinPersistentState["partner"]>,
): boolean {
  if (!isPlainRecord(input) || definedKeys(input) !== definedKeys(canonical)
    || input.handPresetId !== canonical.handPresetId
    || !isCanonicalMetadataValue(input.hands, canonical.hands, sameNumber)) return false;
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
  if (!isPlainRecord(input) || definedKeys(input) !== definedKeys(canonical)) {
    return false;
  }
  if (canonical.handContacts !== undefined) {
    if (
      !isPlainRecord(input.handContacts) ||
      definedKeys(input.handContacts) !== definedKeys(canonical.handContacts) ||
      input.handContacts.left !== canonical.handContacts.left ||
      input.handContacts.right !== canonical.handContacts.right
    ) {
      return false;
    }
  } else if (input.handContacts !== undefined) {
    return false;
  }
  if (input.expression !== canonical.expression || input.contrapposto !== canonical.contrapposto) return false;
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
  if (definedKeys(record) !== definedKeys(canonical)) return false;
  if (!isCanonicalMetadataValue(record.hands, canonical.hands, sameNumber)) return false;
  if (!isCanonicalParams(record.params, canonical.params) || !isCanonicalPose(record.pose, canonical.pose)) {
    return false;
  }
  if (canonical.partner && !isCanonicalPartner(record.partner, canonical.partner)) return false;
  return (!canonical.rig || isCanonicalRigState(record.rig, canonical.rig))
    && (!canonical.imported || isCanonicalMetadataValue(record.imported, canonical.imported));
}

/** 손과 모델의 필드 누락·추가·클램프를 거부한다. 손의 각도는 JSON에서 0이 되는 -0도 허용한다. */
function isCanonicalMetadataValue(
  input: unknown,
  canonical: unknown,
  equalNumber: (left: number, right: number) => boolean = Object.is,
): boolean {
  if (typeof canonical === "number") return typeof input === "number" && equalNumber(input, canonical);
  if (Array.isArray(canonical)) {
    if (!Array.isArray(input) || input.length !== canonical.length
      || Object.keys(input).sort().join("|") !== Object.keys(canonical).sort().join("|")) return false;
    return canonical.every((value, index) => isCanonicalMetadataValue(input[index], value, equalNumber));
  }
  if (isPlainRecord(canonical)) {
    if (!isPlainRecord(input)) return false;
    const record = input as Record<string, unknown>, expected = canonical as Record<string, unknown>;
    if (definedKeys(record) !== definedKeys(expected)) return false;
    return Object.keys(expected).every(key => expected[key] === undefined
      || isCanonicalMetadataValue(record[key], expected[key], equalNumber));
  }
  return Object.is(input, canonical);
}
