/**
 * Non-destructive mesh modifier stack (MOD-012…016).
 *
 * Evaluates Mirror / Array / Boolean / Solidify / Bevel on an editable-mesh source.
 * Source mesh is never mutated; stack params are pure data and undo reverts params.
 * Boolean commit uses a solid backend (Manifold-class) with failure diagnostics.
 */

import { createStudioUnitCubeMesh, hashStudioEditableMesh, type StudioEditableMesh } from "./studio-editable-half-edge-mesh";
import { studioModifierSoupToMesh as soupToMesh, studioModifierUvBudget } from "./mesh-uv/studio-mesh-modifier-uv";
import { studioModifierSurfaceBudget } from "./mesh-surface/studio-mesh-modifier-surface";
import { validateStudioMeshUvLayer } from "./mesh-uv/studio-mesh-uv-authority";
import { sha256HexPortable } from "./studio-sha256";
import { createStudioDefaultSolidBooleanBackend } from "./studio-solid-boolean-backend";
import {
  STUDIO_MESH_MODIFIER_STACK_REVISION,
  type StudioMeshModifier,
  type StudioMeshModifierDto,
  type StudioMeshModifierStackDto,
  type StudioMeshModifierStack,
  type StudioMeshModifierResult,
  type StudioSolidBooleanBackend,
} from "./mesh-modifiers/studio-mesh-modifier-types";
import {
  STUDIO_MESH_MODIFIER_STACK_LIMITS,
  ok,
  fail,
  isPlainRecord,
  hasExactKeys,
  isDenseArray,
} from "./hybrid-dcc/mesh-modifier-stack/modifier-stack-limits";
import {
  decodeModifier,
  validateRuntimeModifiers,
  throwForInvalidRuntimeModifiers,
  preflightSerializedBooleanBytes,
  cloneModifier,
} from "./hybrid-dcc/mesh-modifier-stack/modifier-stack-validation";
import {
  createEvaluationBudget,
  checkedProduct,
  checkedSum,
  reserveEvaluationBudget,
  inspectEvaluationMesh,
  materializeTriangleSoup,
} from "./hybrid-dcc/mesh-modifier-stack/modifier-stack-evaluation-budget";
import { applyMirror, applyArray, applySolidify } from "./hybrid-dcc/mesh-modifier-stack/modifier-stack-surface-ops";
import { applyBevel } from "./hybrid-dcc/mesh-modifier-stack/modifier-stack-bevel-ops";
import {
  applySubdivision,
  applyWeld,
  applyDecimate,
  applySimpleDeform,
  validateBooleanBackendOutput,
} from "./hybrid-dcc/mesh-modifier-stack/modifier-stack-deform-boolean";

export { STUDIO_MESH_MODIFIER_STACK_LIMITS } from "./hybrid-dcc/mesh-modifier-stack/modifier-stack-limits";
export { createStudioAabbSolidBooleanBackend } from "./hybrid-dcc/mesh-modifier-stack/modifier-stack-deform-boolean";
export { STUDIO_MESH_MODIFIER_STACK_REVISION } from "./mesh-modifiers/studio-mesh-modifier-types";
export type {
  StudioMeshModifierKind,
  StudioMeshBooleanOp,
  StudioMeshMirrorModifier,
  StudioMeshArrayModifier,
  StudioMeshBooleanModifier,
  StudioMeshSolidifyModifier,
  StudioMeshBevelModifier,
  StudioMeshSubdivisionModifier,
  StudioMeshWeldModifier,
  StudioMeshDecimateModifier,
  StudioMeshSimpleDeformMode,
  StudioMeshSimpleDeformModifier,
  StudioMeshModifier,
  StudioMeshModifierDto,
  StudioMeshModifierStackDto,
  StudioMeshModifierStackSnapshot,
  StudioMeshModifierStack,
  StudioMeshModifierFailureCode,
  StudioMeshModifierResult,
  StudioSolidBooleanBackend,
} from "./mesh-modifiers/studio-mesh-modifier-types";

function serializeModifier(modifier: StudioMeshModifier, index: number): StudioMeshModifierDto {
  if (modifier.kind === "boolean") {
    const { positions, indices } = modifier.operand;
    if (positions.length < 9 || positions.length % 3 !== 0
      || positions.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxBooleanPositionValues
      || indices.length < 3 || indices.length % 3 !== 0
      || indices.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxBooleanIndexValues) {
      throw new Error(`invalid modifier stack: modifiers[${index}] boolean operand budget`);
    }
  }
  let dto: StudioMeshModifierDto;
  if (modifier.kind === "boolean") {
    dto = {
      kind: "boolean",
      id: modifier.id,
      enabled: modifier.enabled,
      operation: modifier.operation,
      ...(modifier.operandAssetId === undefined
        ? {}
        : { operandAssetId: modifier.operandAssetId }),
      operand: {
        positions: Array.from(modifier.operand.positions),
        indices: Array.from(modifier.operand.indices),
      },
    };
  } else if (modifier.kind === "array") {
    dto = {
      kind: "array",
      id: modifier.id,
      enabled: modifier.enabled,
      count: modifier.count,
      offset: { ...modifier.offset },
      mode: modifier.mode,
      ...(modifier.radialAngleRad === undefined
        ? {}
        : { radialAngleRad: modifier.radialAngleRad }),
      realizeInstances: modifier.realizeInstances,
      ...(modifier.useConstantOffset === undefined ? {} : { useConstantOffset: modifier.useConstantOffset }),
      ...(modifier.useRelativeOffset === undefined ? {} : { useRelativeOffset: modifier.useRelativeOffset }),
      ...(modifier.relativeOffset === undefined ? {} : { relativeOffset: { ...modifier.relativeOffset } }),
    };
  } else if (modifier.kind === "mirror") {
    dto = {
      kind: "mirror",
      id: modifier.id,
      enabled: modifier.enabled,
      axis: modifier.axis,
      merge: modifier.merge,
      mergeThreshold: modifier.mergeThreshold,
      bisect: modifier.bisect,
      clip: modifier.clip,
    };
  } else if (modifier.kind === "solidify") {
    dto = {
      kind: "solidify",
      id: modifier.id,
      enabled: modifier.enabled,
      thickness: modifier.thickness,
      evenThickness: modifier.evenThickness,
      rim: modifier.rim,
      ...(modifier.offset === undefined ? {} : { offset: modifier.offset }),
    };
  } else if (modifier.kind === "bevel") {
    dto = {
      kind: "bevel",
      id: modifier.id,
      enabled: modifier.enabled,
      amount: modifier.amount,
      segments: modifier.segments,
      angleLimitRad: modifier.angleLimitRad,
      weightInfluence: modifier.weightInfluence,
    };
  } else if (modifier.kind === "subdivision") {
    dto = {
      kind: "subdivision",
      id: modifier.id,
      enabled: modifier.enabled,
      levels: modifier.levels,
      smooth: modifier.smooth,
    };
  } else if (modifier.kind === "weld") {
    dto = {
      kind: "weld",
      id: modifier.id,
      enabled: modifier.enabled,
      quantum: modifier.quantum,
    };
  } else if (modifier.kind === "decimate") {
    dto = {
      kind: "decimate",
      id: modifier.id,
      enabled: modifier.enabled,
      ratio: modifier.ratio,
    };
  } else {
    dto = {
      kind: "simple-deform",
      id: modifier.id,
      enabled: modifier.enabled,
      mode: modifier.mode,
      axis: modifier.axis,
      angleRad: modifier.angleRad,
      factor: modifier.factor,
    };
  }
  return dto;
}

/** Serialize only non-destructive modifier authority; the source mesh is stored once by its asset. */
export function serializeStudioMeshModifierStack(
  stack: StudioMeshModifierStack,
): StudioMeshModifierStackDto {
  if (stack.revision !== STUDIO_MESH_MODIFIER_STACK_REVISION) {
    throw new Error("invalid modifier stack revision");
  }
  if (stack.modifiers.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxModifiers) {
    throw new Error("invalid modifier stack: modifier budget exceeded");
  }
  throwForInvalidRuntimeModifiers(stack.modifiers);
  const modifiers = stack.modifiers.map(serializeModifier);
  return { revision: STUDIO_MESH_MODIFIER_STACK_REVISION, modifiers };
}

/** Decode untrusted JSON without partially accepting or truncating corrupt modifier data. */
export function deserializeStudioMeshModifierStack(
  snapshot: unknown,
  source: StudioEditableMesh,
): StudioMeshModifierResult<StudioMeshModifierStack> {
  if (!isPlainRecord(snapshot)
    || !hasExactKeys(snapshot, ["revision", "modifiers"])
    || snapshot.revision !== STUDIO_MESH_MODIFIER_STACK_REVISION
    || !isDenseArray(snapshot.modifiers)) {
    return fail("invalid-stack", "modifier stack DTO header is invalid");
  }
  if (snapshot.modifiers.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxModifiers) {
    return fail("budget-exceeded", "modifier stack budget exceeded");
  }
  const modifiers: StudioMeshModifier[] = [];
  const ids = new Set<string>();
  let booleanBytes = 0;
  for (let index = 0; index < snapshot.modifiers.length; index += 1) {
    const bytePreflight = preflightSerializedBooleanBytes(snapshot.modifiers[index], index);
    if (!bytePreflight.ok) return bytePreflight;
    booleanBytes += bytePreflight.value;
    if (!Number.isSafeInteger(booleanBytes)
      || booleanBytes > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxBooleanOperandBytes) {
      return fail("budget-exceeded", "cumulative boolean operand byte budget exceeded");
    }
    const decoded = decodeModifier(snapshot.modifiers[index], index);
    if (!decoded.ok) return decoded;
    if (ids.has(decoded.value.id)) {
      return fail("invalid-stack", `duplicate modifier id ${decoded.value.id}`);
    }
    ids.add(decoded.value.id);
    modifiers.push(decoded.value);
  }
  return ok(createStudioMeshModifierStack(source, modifiers));
}

/** Stable content hash: source identity, modifier order, params, and boolean operand all bind. */
export function hashStudioMeshModifierStack(stack: StudioMeshModifierStack): string {
  const canonical = JSON.stringify({
    sourceHash: hashStudioEditableMesh(stack.source),
    ...serializeStudioMeshModifierStack(stack),
  });
  return `modifier-stack:sha256:${sha256HexPortable(new TextEncoder().encode(canonical))}`;
}

export function createStudioMeshModifierStack(
  source: StudioEditableMesh = createStudioUnitCubeMesh(),
  modifiers: readonly StudioMeshModifier[] = [],
): StudioMeshModifierStack {
  throwForInvalidRuntimeModifiers(modifiers);
  return {
    revision: STUDIO_MESH_MODIFIER_STACK_REVISION,
    source,
    modifiers: modifiers.map(cloneModifier),
  };
}

export function withStudioMeshModifier(
  stack: StudioMeshModifierStack,
  modifier: StudioMeshModifier,
): StudioMeshModifierStack {
  const modifiers = [...stack.modifiers, modifier];
  throwForInvalidRuntimeModifiers(modifiers);
  return { ...stack, modifiers: [...stack.modifiers, cloneModifier(modifier)] };
}

export function replaceStudioMeshModifier(
  stack: StudioMeshModifierStack,
  id: string,
  modifier: StudioMeshModifier,
): StudioMeshModifierResult<StudioMeshModifierStack> {
  const idx = stack.modifiers.findIndex((m) => m.id === id);
  if (idx < 0) return fail("invalid-stack", `modifier ${id} not found`);
  const modifiers = stack.modifiers.map((m, i) => (i === idx ? modifier : m));
  const validated = validateRuntimeModifiers(modifiers);
  if (!validated.ok) return validated;
  return ok({
    ...stack,
    modifiers: modifiers.map((entry, index) => (index === idx ? cloneModifier(entry) : entry)),
  });
}

export function removeStudioMeshModifier(
  stack: StudioMeshModifierStack,
  id: string,
): StudioMeshModifierResult<StudioMeshModifierStack> {
  if (!stack.modifiers.some((m) => m.id === id)) {
    return fail("invalid-stack", `modifier ${id} not found`);
  }
  return ok({
    ...stack,
    modifiers: stack.modifiers.filter((m) => m.id !== id),
  });
}

export async function evaluateStudioMeshModifierStack(
  stack: StudioMeshModifierStack,
  options: { readonly booleanBackend?: StudioSolidBooleanBackend } = {},
): Promise<StudioMeshModifierResult<{
  readonly mesh: StudioEditableMesh;
  readonly sourceHash: string;
  readonly resultHash: string;
}>> {
  if (stack.revision !== STUDIO_MESH_MODIFIER_STACK_REVISION) {
    return fail("invalid-stack", "modifier stack revision is invalid");
  }
  const runtimeValidation = validateRuntimeModifiers(stack.modifiers);
  if (!runtimeValidation.ok) return runtimeValidation;
  const budget = createEvaluationBudget();
  let current = stack.source;
  let currentMetrics = inspectEvaluationMesh(current, budget, "modifier source");
  if (!currentMetrics.ok) return currentMetrics;
  const invalidUv = validateStudioMeshUvLayer(current);
  if (invalidUv) return fail("invalid-stack", invalidUv);
  // MOD-014: commit path defaults to Manifold solid CSG (with pure convex fallback).
  const backend = options.booleanBackend ?? createStudioDefaultSolidBooleanBackend();
  for (const mod of stack.modifiers) {
    if (!mod.enabled) continue;
    try {
      const uvBudget = studioModifierUvBudget(current, currentMetrics.value.indexCount, mod);
      if (uvBudget) {
        const reserved = reserveEvaluationBudget(budget, uvBudget, `${mod.kind} ${mod.id} UV 코너 전파`);
        if (!reserved.ok) return reserved;
      }
      const surfaceBudget = studioModifierSurfaceBudget(current, currentMetrics.value.indexCount, mod);
      if (surfaceBudget) { const reserved = reserveEvaluationBudget(budget, surfaceBudget, `${mod.kind} ${mod.id} 면 속성 전파`); if (!reserved.ok) return reserved; }
      let applied: StudioMeshModifierResult<StudioEditableMesh>;
      if (mod.kind === "mirror") {
        applied = applyMirror(current, currentMetrics.value, mod, budget);
      } else if (mod.kind === "array") {
        applied = applyArray(current, currentMetrics.value, mod, budget);
      } else if (mod.kind === "solidify") {
        applied = applySolidify(current, currentMetrics.value, mod, budget);
      } else if (mod.kind === "bevel") {
        applied = applyBevel(current, currentMetrics.value, mod, budget);
      } else if (mod.kind === "subdivision") {
        applied = applySubdivision(current, currentMetrics.value, mod, budget);
      } else if (mod.kind === "weld") {
        applied = applyWeld(current, currentMetrics.value, mod, budget);
      } else if (mod.kind === "decimate") {
        applied = applyDecimate(current, currentMetrics.value, mod, budget);
      } else if (mod.kind === "simple-deform") {
        applied = applySimpleDeform(current, currentMetrics.value, mod, budget);
      } else {
        const leftResult = materializeTriangleSoup(
          current,
          currentMetrics.value,
          budget,
          `boolean ${mod.id}`,
        );
        if (!leftResult.ok) return leftResult;
        const left = leftResult.value;
        const backendInputBytes = checkedSum(
          left.positions.byteLength,
          left.indices.byteLength,
          mod.operand.positions.byteLength,
          mod.operand.indices.byteLength,
        );
        const backendWork = checkedSum(
          left.positions.length,
          left.indices.length,
          mod.operand.positions.length,
          mod.operand.indices.length,
        );
        const backendPreflight = reserveEvaluationBudget(budget, {
          bytes: checkedProduct(backendInputBytes ?? Number.NaN, 2) ?? Number.NaN,
          workUnits: backendWork ?? Number.NaN,
        }, `boolean ${mod.id} backend input`);
        if (!backendPreflight.ok) return backendPreflight;
        try {
          const out = await backend.boolean({
            left,
            right: mod.operand,
            operation: mod.operation,
          });
          const validatedOutput = validateBooleanBackendOutput(
            out,
            budget,
            `boolean ${mod.id} backend output`,
          );
          if (!validatedOutput.ok) return validatedOutput;
          const tris = validatedOutput.value.indices.length / 3;
          const leftTris = left.indices.length / 3;
          // Reject empty or degenerate solids (e.g. pure-convex 2-tri garbage on inverted cubes).
          if (tris < 4) {
            return fail("boolean-empty", "boolean produced empty/degenerate mesh", [
              out.diagnostic ?? "empty",
              `tris=${tris}`,
            ]);
          }
          // Unit-cube / closed solid inputs (≥12 tris) must yield a real shell after difference.
          if (mod.operation === "difference" && leftTris >= 12 && tris < 8) {
            return fail(
              "boolean-failed",
              `boolean difference degenerate solid (tris=${tris}, need ≥8 for closed input)`,
              [out.diagnostic ?? "degenerate", `tris=${tris}`],
            );
          }
          applied = ok(soupToMesh(
            validatedOutput.value.positions,
            validatedOutput.value.indices,
          ));
        } catch (error) {
          return fail(
            "boolean-failed",
            error instanceof Error ? error.message : "boolean failed",
            [error instanceof Error ? error.message : "unknown"],
          );
        }
      }
      if (!applied.ok) return applied;
      current = applied.value;
      const inspected = inspectEvaluationMesh(
        current,
        budget,
        `modifier ${mod.id} result`,
        false,
      );
      if (!inspected.ok) return inspected;
      currentMetrics = inspected;
    } catch (error) {
      return fail(
        "invalid-stack",
        error instanceof Error ? error.message : "modifier evaluation failed",
      );
    }
  }
  const hashBytes = checkedSum(
    checkedProduct(stack.source.vertices.length + current.vertices.length, 96) ?? Number.NaN,
    checkedProduct(stack.source.halfEdges.length + current.halfEdges.length, 48) ?? Number.NaN,
    checkedProduct(stack.source.faces.length + current.faces.length, 48) ?? Number.NaN,
  );
  const hashWork = checkedSum(
    stack.source.vertices.length,
    stack.source.halfEdges.length,
    stack.source.faces.length,
    current.vertices.length,
    current.halfEdges.length,
    current.faces.length,
  );
  const hashPreflight = reserveEvaluationBudget(budget, {
    bytes: hashBytes ?? Number.NaN,
    workUnits: hashWork ?? Number.NaN,
  }, "modifier result hashing");
  if (!hashPreflight.ok) return hashPreflight;
  return ok({
    mesh: current,
    sourceHash: hashStudioEditableMesh(stack.source),
    resultHash: hashStudioEditableMesh(current),
  });
}
