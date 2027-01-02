/**
 * 메시 모디파이어 스택의 한도 상수와 검증·결과 헬퍼.
 */

import type { StudioMeshVec3 } from "../../studio-editable-half-edge-mesh";
import type { StudioMeshModifierFailureCode, StudioMeshModifierResult } from "../../mesh-modifiers/studio-mesh-modifier-types";

/** Persistence/import budgets. Invalid data is rejected instead of being truncated. */
export const STUDIO_MESH_MODIFIER_STACK_LIMITS = Object.freeze({
  maxModifiers: 128,
  maxModifierIdLength: 160,
  maxBooleanPositionValues: 750_000,
  maxBooleanIndexValues: 3_000_000,
  /** All Boolean operands are copied for immutable authority, so the whole stack shares this cap. */
  maxBooleanOperandBytes: 16 * 1024 * 1024,
  maxCoordinateMagnitude: 10_000_000,
  maxParameterMagnitude: 1_000_000,
  /** Browser-safe evaluated topology caps. Every generated mesh is checked before allocation. */
  maxEvaluatedVertices: 100_000,
  maxEvaluatedIndexValues: 600_000,
  maxEvaluatedHalfEdges: 600_000,
  /** Cumulative allocation/work caps cover an entire evaluation, not only its final mesh. */
  maxEvaluationAllocatedVertices: 1_000_000,
  maxEvaluationAllocatedIndexValues: 4_000_000,
  maxEvaluationAllocatedBytes: 192 * 1024 * 1024,
  maxEvaluationWorkUnits: 20_000_000,
});

export function ok<T>(value: T): StudioMeshModifierResult<T> {
  return { ok: true, value };
}

export function fail<T>(
  code: StudioMeshModifierFailureCode,
  detail: string,
  diagnostics?: readonly string[],
): StudioMeshModifierResult<T> {
  return { ok: false, code, detail, diagnostics };
}

export function v(x: number, y: number, z: number): StudioMeshVec3 {
  return { x, y, z };
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const ownKeys = Reflect.ownKeys(value);
  return ownKeys.length === keys.length
    && ownKeys.every((key) => typeof key === "string")
    && keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor?.enumerable === true && Object.hasOwn(descriptor, "value");
    });
}

export function hasOnlyEnumerableDataProperties(value: Record<string, unknown>): boolean {
  return Reflect.ownKeys(value).every((key) => {
    if (typeof key !== "string") return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor?.enumerable === true && Object.hasOwn(descriptor, "value");
  });
}

export function isDenseArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  const keys = Reflect.ownKeys(value);
  if (!keys.every((key) => key === "length" || (typeof key === "string"
    && /^(?:0|[1-9][0-9]*)$/u.test(key) && Number(key) < value.length))) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) return false;
  }
  return true;
}

export function validModifierId(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= STUDIO_MESH_MODIFIER_STACK_LIMITS.maxModifierIdLength
    && /^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/u.test(value);
}

export function validAssetReferenceId(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0
    || value.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxModifierIdLength) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

export function finiteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
