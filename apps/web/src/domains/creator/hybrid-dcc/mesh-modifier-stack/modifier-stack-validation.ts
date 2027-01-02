/**
 * 메시 모디파이어 DTO 디코딩, 런타임 검증, 불리언 바이트 사전 점검 및 복제.
 */

import type { StudioMeshVec3 } from "../../studio-editable-half-edge-mesh";
import type { StudioMeshModifier, StudioMeshModifierResult } from "../../mesh-modifiers/studio-mesh-modifier-types";
import {
  STUDIO_MESH_MODIFIER_STACK_LIMITS,
  ok,
  fail,
  isPlainRecord,
  hasExactKeys,
  hasOnlyEnumerableDataProperties,
  isDenseArray,
  validModifierId,
  validAssetReferenceId,
  finiteInRange,
} from "./modifier-stack-limits";

function decodeVec3(value: unknown, path: string): StudioMeshModifierResult<StudioMeshVec3> {
  if (!isPlainRecord(value) || !hasExactKeys(value, ["x", "y", "z"])) {
    return fail("invalid-stack", `${path} must contain exactly x/y/z`);
  }
  const limit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxCoordinateMagnitude;
  if (![value.x, value.y, value.z].every((entry) => finiteInRange(entry, -limit, limit))) {
    return fail("invalid-parameter", `${path} coordinates must be finite and bounded`);
  }
  return ok({ x: value.x as number, y: value.y as number, z: value.z as number });
}

export function decodeModifier(
  value: unknown,
  index: number,
): StudioMeshModifierResult<StudioMeshModifier> {
  const path = `modifiers[${index}]`;
  if (!isPlainRecord(value)) return fail("invalid-stack", `${path} must be an object`);
  if (!hasOnlyEnumerableDataProperties(value)) {
    return fail("invalid-stack", `${path} must contain only enumerable data properties`);
  }
  if (!validModifierId(value.id)) return fail("invalid-stack", `${path}.id is invalid`);
  if (typeof value.enabled !== "boolean") {
    return fail("invalid-stack", `${path}.enabled must be boolean`);
  }

  if (value.kind === "mirror") {
    if (!hasExactKeys(value, [
      "kind", "id", "enabled", "axis", "merge", "mergeThreshold", "bisect", "clip",
    ])) return fail("invalid-stack", `${path} mirror DTO keys are invalid`);
    if (value.axis !== "x" && value.axis !== "y" && value.axis !== "z") {
      return fail("invalid-parameter", `${path}.axis is invalid`);
    }
    if (typeof value.merge !== "boolean" || typeof value.bisect !== "boolean"
      || typeof value.clip !== "boolean") {
      return fail("invalid-stack", `${path} mirror flags must be boolean`);
    }
    if (!finiteInRange(
      value.mergeThreshold,
      0,
      STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude,
    )) return fail("invalid-parameter", `${path}.mergeThreshold is invalid`);
    return ok({
      kind: "mirror",
      id: value.id,
      enabled: value.enabled,
      axis: value.axis,
      merge: value.merge,
      mergeThreshold: value.mergeThreshold,
      bisect: value.bisect,
      clip: value.clip,
    });
  }

  if (value.kind === "array") {
    const arrayKeys = Object.hasOwn(value, "radialAngleRad")
      ? [
          "kind", "id", "enabled", "count", "offset", "mode", "radialAngleRad",
          "realizeInstances",
        ]
      : ["kind", "id", "enabled", "count", "offset", "mode", "realizeInstances"];
    if (!hasExactKeys(value, [...arrayKeys, ...["useConstantOffset", "useRelativeOffset", "relativeOffset"].filter((key) => Object.hasOwn(value, key))])) {
      return fail("invalid-stack", `${path} array DTO keys are invalid`);
    }
    if (!Number.isSafeInteger(value.count) || (value.count as number) < 1
      || (value.count as number) > 64) {
      return fail("invalid-parameter", `${path}.count must be an integer in 1..64`);
    }
    if (value.mode !== "linear" && value.mode !== "radial") {
      return fail("invalid-parameter", `${path}.mode is invalid`);
    }
    if (typeof value.realizeInstances !== "boolean") {
      return fail("invalid-stack", `${path}.realizeInstances must be boolean`);
    }
    if (Object.hasOwn(value, "radialAngleRad")
      && !finiteInRange(value.radialAngleRad, -Math.PI * 128, Math.PI * 128)) {
      return fail("invalid-parameter", `${path}.radialAngleRad is invalid`);
    }
    const offset = decodeVec3(value.offset, `${path}.offset`);
    if (!offset.ok) return offset;
    for (const key of ["useConstantOffset", "useRelativeOffset"] as const) {
      if (Object.hasOwn(value, key) && typeof value[key] !== "boolean") return fail("invalid-stack", `${path}.${key} must be boolean`);
    }
    if (value.mode === "radial" && value.useRelativeOffset === true) return fail("invalid-parameter", `${path} relative offset requires a linear array`);
    const relative = Object.hasOwn(value, "relativeOffset") ? decodeVec3(value.relativeOffset, `${path}.relativeOffset`) : null;
    if (relative && !relative.ok) return relative;
    return ok({
      kind: "array",
      id: value.id,
      enabled: value.enabled,
      count: value.count as number,
      offset: offset.value,
      mode: value.mode,
      ...(Object.hasOwn(value, "radialAngleRad")
        ? { radialAngleRad: value.radialAngleRad as number }
        : {}),
      realizeInstances: value.realizeInstances,
      ...(Object.hasOwn(value, "useConstantOffset") ? { useConstantOffset: value.useConstantOffset as boolean } : {}),
      ...(Object.hasOwn(value, "useRelativeOffset") ? { useRelativeOffset: value.useRelativeOffset as boolean } : {}),
      ...(relative?.ok ? { relativeOffset: relative.value } : {}),
    });
  }

  if (value.kind === "boolean") {
    const booleanKeys = Object.hasOwn(value, "operandAssetId")
      ? ["kind", "id", "enabled", "operation", "operandAssetId", "operand"]
      : ["kind", "id", "enabled", "operation", "operand"];
    if (!hasExactKeys(value, booleanKeys)) {
      return fail("invalid-stack", `${path} boolean DTO keys are invalid`);
    }
    if (value.operation !== "union" && value.operation !== "difference"
      && value.operation !== "intersection") {
      return fail("invalid-parameter", `${path}.operation is invalid`);
    }
    if (Object.hasOwn(value, "operandAssetId") && !validAssetReferenceId(value.operandAssetId)) {
      return fail("invalid-parameter", `${path}.operandAssetId is invalid`);
    }
    if (!isPlainRecord(value.operand)
      || !hasExactKeys(value.operand, ["positions", "indices"])) {
      return fail("invalid-stack", `${path}.operand DTO keys are invalid`);
    }
    const positions = value.operand.positions;
    const indices = value.operand.indices;
    if (!isDenseArray(positions) || positions.length < 9 || positions.length % 3 !== 0
      || positions.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxBooleanPositionValues) {
      return fail("budget-exceeded", `${path}.operand.positions is empty, malformed, or too large`);
    }
    if (!isDenseArray(indices) || indices.length < 3 || indices.length % 3 !== 0
      || indices.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxBooleanIndexValues) {
      return fail("budget-exceeded", `${path}.operand.indices is empty, malformed, or too large`);
    }
    const coordinateLimit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxCoordinateMagnitude;
    if (!positions.every((entry): entry is number => (
      finiteInRange(entry, -coordinateLimit, coordinateLimit)
    ))) {
      return fail("invalid-parameter", `${path}.operand.positions must be finite and bounded`);
    }
    const vertexCount = positions.length / 3;
    if (!indices.every((entry): entry is number => typeof entry === "number"
      && Number.isSafeInteger(entry) && entry >= 0
      && entry < vertexCount && entry <= 0xffff_ffff)) {
      return fail("invalid-parameter", `${path}.operand.indices contains an invalid vertex index`);
    }
    return ok({
      kind: "boolean",
      id: value.id,
      enabled: value.enabled,
      operation: value.operation,
      ...(Object.hasOwn(value, "operandAssetId")
        ? { operandAssetId: value.operandAssetId as string }
        : {}),
      operand: {
        positions: new Float32Array(positions),
        indices: new Uint32Array(indices),
      },
    });
  }

  if (value.kind === "solidify") {
    if (!hasExactKeys(value, [
      "kind", "id", "enabled", "thickness", "evenThickness", "rim", ...(Object.hasOwn(value, "offset") ? ["offset"] : []),
    ])) return fail("invalid-stack", `${path} solidify DTO keys are invalid`);
    const limit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude;
    if (!finiteInRange(value.thickness, -limit, limit)) {
      return fail("invalid-parameter", `${path}.thickness is invalid`);
    }
    if (typeof value.evenThickness !== "boolean" || typeof value.rim !== "boolean") {
      return fail("invalid-stack", `${path} solidify flags must be boolean`);
    }
    if (Object.hasOwn(value, "offset") && !finiteInRange(value.offset, -limit, limit)) return fail("invalid-parameter", `${path}.offset is invalid`);
    return ok({
      kind: "solidify",
      id: value.id,
      enabled: value.enabled,
      thickness: value.thickness,
      evenThickness: value.evenThickness,
      rim: value.rim,
      ...(Object.hasOwn(value, "offset") ? { offset: value.offset as number } : {}),
    });
  }

  if (value.kind === "bevel") {
    if (!hasExactKeys(value, [
      "kind", "id", "enabled", "amount", "segments", "angleLimitRad", "weightInfluence",
    ])) return fail("invalid-stack", `${path} bevel DTO keys are invalid`);
    const limit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude;
    if (!finiteInRange(value.amount, 0, limit)) {
      return fail("invalid-parameter", `${path}.amount is invalid`);
    }
    if (!Number.isSafeInteger(value.segments) || (value.segments as number) < 1
      || (value.segments as number) > 64) {
      return fail("invalid-parameter", `${path}.segments must be an integer in 1..64`);
    }
    if (!finiteInRange(value.angleLimitRad, 0, Math.PI)
      || !finiteInRange(value.weightInfluence, 0, 1)) {
      return fail("invalid-parameter", `${path} bevel limits are invalid`);
    }
    return ok({
      kind: "bevel",
      id: value.id,
      enabled: value.enabled,
      amount: value.amount,
      segments: value.segments as number,
      angleLimitRad: value.angleLimitRad,
      weightInfluence: value.weightInfluence,
    });
  }

  if (value.kind === "subdivision") {
    if (!hasExactKeys(value, ["kind", "id", "enabled", "levels", "smooth"])) {
      return fail("invalid-stack", `${path} subdivision DTO keys are invalid`);
    }
    if (!Number.isSafeInteger(value.levels) || (value.levels as number) < 1
      || (value.levels as number) > 3) {
      return fail("invalid-parameter", `${path}.levels must be an integer in 1..3`);
    }
    if (typeof value.smooth !== "boolean") {
      return fail("invalid-stack", `${path}.smooth must be boolean`);
    }
    return ok({
      kind: "subdivision",
      id: value.id,
      enabled: value.enabled,
      levels: value.levels as number,
      smooth: value.smooth,
    });
  }

  if (value.kind === "weld") {
    if (!hasExactKeys(value, ["kind", "id", "enabled", "quantum"])) {
      return fail("invalid-stack", `${path} weld DTO keys are invalid`);
    }
    if (!finiteInRange(
      value.quantum,
      1e-6,
      STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude,
    )) return fail("invalid-parameter", `${path}.quantum is invalid`);
    return ok({
      kind: "weld",
      id: value.id,
      enabled: value.enabled,
      quantum: value.quantum,
    });
  }

  if (value.kind === "decimate") {
    if (!hasExactKeys(value, ["kind", "id", "enabled", "ratio"])) {
      return fail("invalid-stack", `${path} decimate DTO keys are invalid`);
    }
    if (!finiteInRange(value.ratio, 0.05, 0.95)) {
      return fail("invalid-parameter", `${path}.ratio must be within 0.05..0.95`);
    }
    return ok({
      kind: "decimate",
      id: value.id,
      enabled: value.enabled,
      ratio: value.ratio,
    });
  }

  if (value.kind === "simple-deform") {
    if (!hasExactKeys(value, [
      "kind", "id", "enabled", "mode", "axis", "angleRad", "factor",
    ])) return fail("invalid-stack", `${path} simple-deform DTO keys are invalid`);
    if (value.mode !== "twist" && value.mode !== "taper" && value.mode !== "stretch") {
      return fail("invalid-parameter", `${path}.mode is invalid`);
    }
    if (value.axis !== "x" && value.axis !== "y" && value.axis !== "z") {
      return fail("invalid-parameter", `${path}.axis is invalid`);
    }
    const limit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude;
    if (!finiteInRange(value.angleRad, -limit, limit)
      || !finiteInRange(value.factor, 0.001, limit)) {
      return fail("invalid-parameter", `${path} simple-deform limits are invalid`);
    }
    return ok({
      kind: "simple-deform",
      id: value.id,
      enabled: value.enabled,
      mode: value.mode,
      axis: value.axis,
      angleRad: value.angleRad,
      factor: value.factor,
    });
  }

  return fail("invalid-stack", `${path}.kind is unsupported`);
}

function booleanOperandByteLength(
  positionsLength: number,
  indicesLength: number,
): number | null {
  const valueCount = positionsLength + indicesLength;
  if (!Number.isSafeInteger(valueCount) || valueCount < 0) return null;
  const bytes = valueCount * Float32Array.BYTES_PER_ELEMENT;
  return Number.isSafeInteger(bytes) ? bytes : null;
}

/** Validate the in-memory authority shape without first cloning its potentially large operands. */
function validateRuntimeModifier(
  modifier: StudioMeshModifier,
  index: number,
): StudioMeshModifierResult<number> {
  const path = `modifiers[${index}]`;
  if (!modifier || typeof modifier !== "object") {
    return fail("invalid-stack", `${path} must be an object`);
  }
  if (!validModifierId(modifier.id) || typeof modifier.enabled !== "boolean") {
    return fail("invalid-stack", `${path} identity/enabled state is invalid`);
  }

  if (modifier.kind === "mirror") {
    if ((modifier.axis !== "x" && modifier.axis !== "y" && modifier.axis !== "z")
      || typeof modifier.merge !== "boolean"
      || typeof modifier.bisect !== "boolean"
      || typeof modifier.clip !== "boolean"
      || !finiteInRange(
        modifier.mergeThreshold,
        0,
        STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude,
      )) {
      return fail("invalid-parameter", `${path} mirror parameters are invalid`);
    }
    return ok(0);
  }

  if (modifier.kind === "array") {
    if (!modifier.offset || typeof modifier.offset !== "object") {
      return fail("invalid-stack", `${path}.offset must be a vector`);
    }
    const limit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxCoordinateMagnitude;
    if (!Number.isSafeInteger(modifier.count) || modifier.count < 1 || modifier.count > 64
      || (modifier.mode !== "linear" && modifier.mode !== "radial")
      || typeof modifier.realizeInstances !== "boolean"
      || !finiteInRange(modifier.offset.x, -limit, limit)
      || !finiteInRange(modifier.offset.y, -limit, limit)
      || !finiteInRange(modifier.offset.z, -limit, limit)
      || (modifier.radialAngleRad !== undefined
        && !finiteInRange(modifier.radialAngleRad, -Math.PI * 128, Math.PI * 128))
      || (modifier.useConstantOffset !== undefined && typeof modifier.useConstantOffset !== "boolean")
      || (modifier.useRelativeOffset !== undefined && typeof modifier.useRelativeOffset !== "boolean")
      || (modifier.mode === "radial" && modifier.useRelativeOffset === true)
      || (modifier.relativeOffset !== undefined && (!modifier.relativeOffset
        || !finiteInRange(modifier.relativeOffset.x, -limit, limit)
        || !finiteInRange(modifier.relativeOffset.y, -limit, limit)
        || !finiteInRange(modifier.relativeOffset.z, -limit, limit)))) {
      return fail("invalid-parameter", `${path} array parameters are invalid`);
    }
    return ok(0);
  }

  if (modifier.kind === "boolean") {
    if (!modifier.operand || typeof modifier.operand !== "object") {
      return fail("invalid-stack", `${path}.operand must be a triangle soup`);
    }
    if ((modifier.operation !== "union" && modifier.operation !== "difference"
      && modifier.operation !== "intersection")
      || (modifier.operandAssetId !== undefined
        && !validAssetReferenceId(modifier.operandAssetId))
      || !(modifier.operand.positions instanceof Float32Array)
      || !(modifier.operand.indices instanceof Uint32Array)) {
      return fail("invalid-parameter", `${path} boolean contract is invalid`);
    }
    const { positions, indices } = modifier.operand;
    if (positions.length < 9 || positions.length % 3 !== 0
      || positions.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxBooleanPositionValues
      || indices.length < 3 || indices.length % 3 !== 0
      || indices.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxBooleanIndexValues) {
      return fail("budget-exceeded", `${path} boolean operand topology budget exceeded`);
    }
    const coordinateLimit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxCoordinateMagnitude;
    for (let positionIndex = 0; positionIndex < positions.length; positionIndex += 1) {
      if (!finiteInRange(positions[positionIndex], -coordinateLimit, coordinateLimit)) {
        return fail("invalid-parameter", `${path} boolean positions must be finite and bounded`);
      }
    }
    const vertexCount = positions.length / 3;
    for (let indexIndex = 0; indexIndex < indices.length; indexIndex += 1) {
      if (indices[indexIndex]! >= vertexCount) {
        return fail("invalid-parameter", `${path} boolean index is out of range`);
      }
    }
    const bytes = booleanOperandByteLength(positions.length, indices.length);
    if (bytes === null) return fail("budget-exceeded", `${path} boolean byte size overflow`);
    return ok(bytes);
  }

  if (modifier.kind === "solidify") {
    if (!finiteInRange(
      modifier.thickness,
      -STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude,
      STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude,
    ) || typeof modifier.evenThickness !== "boolean" || typeof modifier.rim !== "boolean"
      || (modifier.offset !== undefined && !finiteInRange(modifier.offset,
        -STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude, STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude))) {
      return fail("invalid-parameter", `${path} solidify parameters are invalid`);
    }
    return ok(0);
  }

  if (modifier.kind === "bevel") {
    if (!finiteInRange(
      modifier.amount,
      0,
      STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude,
    ) || !Number.isSafeInteger(modifier.segments)
      || modifier.segments < 1 || modifier.segments > 64
      || !finiteInRange(modifier.angleLimitRad, 0, Math.PI)
      || !finiteInRange(modifier.weightInfluence, 0, 1)) {
      return fail("invalid-parameter", `${path} bevel parameters are invalid`);
    }
    return ok(0);
  }

  if (modifier.kind === "subdivision") {
    if (!Number.isSafeInteger(modifier.levels) || modifier.levels < 1 || modifier.levels > 3
      || typeof modifier.smooth !== "boolean") {
      return fail("invalid-parameter", `${path} subdivision parameters are invalid`);
    }
    return ok(0);
  }

  if (modifier.kind === "weld") {
    if (!finiteInRange(
      modifier.quantum,
      1e-6,
      STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude,
    )) return fail("invalid-parameter", `${path} weld parameters are invalid`);
    return ok(0);
  }

  if (modifier.kind === "decimate") {
    if (!finiteInRange(modifier.ratio, 0.05, 0.95)) {
      return fail("invalid-parameter", `${path} decimate parameters are invalid`);
    }
    return ok(0);
  }

  if (modifier.kind === "simple-deform") {
    const limit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxParameterMagnitude;
    if ((modifier.mode !== "twist" && modifier.mode !== "taper" && modifier.mode !== "stretch")
      || (modifier.axis !== "x" && modifier.axis !== "y" && modifier.axis !== "z")
      || !finiteInRange(modifier.angleRad, -limit, limit)
      || !finiteInRange(modifier.factor, 0.001, limit)) {
      return fail("invalid-parameter", `${path} simple-deform parameters are invalid`);
    }
    return ok(0);
  }

  return fail("invalid-stack", `${path}.kind is unsupported`);
}

export function validateRuntimeModifiers(
  modifiers: readonly StudioMeshModifier[],
): StudioMeshModifierResult<undefined> {
  if (modifiers.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxModifiers) {
    return fail("budget-exceeded", "modifier stack budget exceeded");
  }
  const ids = new Set<string>();
  let booleanBytes = 0;
  for (let index = 0; index < modifiers.length; index += 1) {
    const modifier = modifiers[index]!;
    const validated = validateRuntimeModifier(modifier, index);
    if (!validated.ok) return validated;
    if (ids.has(modifier.id)) return fail("invalid-stack", `duplicate modifier id ${modifier.id}`);
    ids.add(modifier.id);
    booleanBytes += validated.value;
    if (!Number.isSafeInteger(booleanBytes)
      || booleanBytes > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxBooleanOperandBytes) {
      return fail("budget-exceeded", "cumulative boolean operand byte budget exceeded");
    }
  }
  return ok(undefined);
}

export function throwForInvalidRuntimeModifiers(modifiers: readonly StudioMeshModifier[]): void {
  const validated = validateRuntimeModifiers(modifiers);
  if (!validated.ok) throw new Error(`invalid modifier stack: ${validated.detail}`);
}

export function preflightSerializedBooleanBytes(
  value: unknown,
  index: number,
): StudioMeshModifierResult<number> {
  if (!isPlainRecord(value) || value.kind !== "boolean" || !isPlainRecord(value.operand)) {
    return ok(0);
  }
  const { positions, indices } = value.operand;
  if (!Array.isArray(positions) || !Array.isArray(indices)) return ok(0);
  const bytes = booleanOperandByteLength(positions.length, indices.length);
  if (bytes === null) {
    return fail("budget-exceeded", `modifiers[${index}] boolean byte size overflow`);
  }
  return ok(bytes);
}

export function cloneModifier(modifier: StudioMeshModifier): StudioMeshModifier {
  if (modifier.kind === "boolean") {
    return {
      ...modifier,
      operand: {
        positions: new Float32Array(modifier.operand.positions),
        indices: new Uint32Array(modifier.operand.indices),
      },
    };
  }
  if (modifier.kind === "array") {
    return { ...modifier, offset: { ...modifier.offset }, ...(modifier.relativeOffset === undefined ? {} : { relativeOffset: { ...modifier.relativeOffset } }) };
  }
  return { ...modifier };
}
