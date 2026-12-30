import {
  STUDIO_BG3D_PRIMITIVE_KINDS,
  StudioBg3dSceneDocumentBudgetError,
  normalizeStudioBg3dAnimationPlayback,
  normalizeStudioBg3dConstraintLayer,
  normalizeStudioBg3dMaterialOverride,
  normalizeStudioBg3dModelTexturePaintPayload,
  normalizeStudioBg3dMorphLayer,
  normalizeStudioBg3dPoseLayer,
  type StudioBg3dSceneNode,
} from "./studio-bg3d-scene-document";
import {
  STUDIO_BG3D_RUNTIME_ADAPTER_MAX_DIAGNOSTICS,
  type StudioBg3dRuntimeAdapterDiagnostic,
  type StudioBg3dRuntimeAdapterDiagnosticCode,
  type StudioBg3dRuntimeAdapterDirection,
} from "./studio-bg3d-scene-runtime-contract";
import { readStudioBg3dRuntimeNodeExtras } from "./studio-bg3d-runtime-organization";
import { normalizeStageBodyProportions } from "../contracts/studio-stage-body-proportions";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type {
  BgPrimitive,
  BgPrimitiveKind,
} from "../studio-background-3d-primitives";

type RuntimePayloadNormalization<Value> =
  | { readonly status: "valid"; readonly value: Value }
  | { readonly status: "invalid" | "lossy" };

export type RuntimeModelNodeResult =
  | { readonly node: StudioBg3dSceneNode; readonly diagnosticCode?: never }
  | {
    readonly node: null;
    readonly diagnosticCode:
      | "invalid-custom-model"
      | "lossy-custom-model-normalization";
  };

const NODE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/u;
const COLOR_PATTERN = /^#[a-f0-9]{6}$/iu;
const FORBIDDEN_ID_SET = new Set(["constructor", "prototype", "__proto__"]);
const PRIMITIVE_KIND_SET = new Set<string>(STUDIO_BG3D_PRIMITIVE_KINDS);
const UTF8_ENCODER = new TextEncoder();

export class StudioBg3dRuntimeDiagnosticCollector {
  readonly #direction: StudioBg3dRuntimeAdapterDirection;
  readonly #items: StudioBg3dRuntimeAdapterDiagnostic[] = [];
  #total = 0;

  constructor(direction: StudioBg3dRuntimeAdapterDirection) {
    this.#direction = direction;
  }

  add(
    code: StudioBg3dRuntimeAdapterDiagnosticCode,
    source: StudioBg3dRuntimeAdapterDiagnostic["source"],
    options: { readonly sourceIndex?: number; readonly nodeId?: string; readonly count?: number } = {},
  ): void {
    const count = Math.max(1, Math.floor(options.count ?? 1));
    this.#total += 1;
    if (this.#items.length >= STUDIO_BG3D_RUNTIME_ADAPTER_MAX_DIAGNOSTICS) return;
    this.#items.push(Object.freeze({
      direction: this.#direction,
      code,
      source,
      ...(options.sourceIndex === undefined ? {} : { sourceIndex: options.sourceIndex }),
      ...(options.nodeId === undefined ? {} : { nodeId: options.nodeId }),
      count,
    }));
  }

  finish(): {
    readonly diagnostics: readonly StudioBg3dRuntimeAdapterDiagnostic[];
    readonly omittedDiagnosticCount: number;
  } {
    return {
      diagnostics: Object.freeze([...this.#items]),
      omittedDiagnosticCount: Math.max(0, this.#total - this.#items.length),
    };
  }
}

export function isSafeBg3dNodeId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    NODE_ID_PATTERN.test(value) &&
    !FORBIDDEN_ID_SET.has(value.toLowerCase())
  );
}

export function isFiniteBg3dVec3(value: unknown): value is readonly [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((component) => typeof component === "number" && Number.isFinite(component))
  );
}

export function isSafeBg3dStorageModelId(value: unknown): value is string {
  if (typeof value !== "string" || !value || UTF8_ENCODER.encode(value).byteLength > 512) {
    return false;
  }
  for (const character of value) {
    const point = character.codePointAt(0) ?? 0;
    if (point <= 0x1f || point === 0x7f) return false;
  }
  return true;
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function snapshotJsonValue(value: unknown):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false } {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) return { ok: false };
    return { ok: true, value: JSON.parse(serialized) as unknown };
  } catch {
    return { ok: false };
  }
}

export function bg3dJsonStructuresEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => bg3dJsonStructuresEqual(item, right[index]));
  }
  if (!isJsonRecord(left) || !isJsonRecord(right)) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key, index) => (
    key === rightKeys[index] && bg3dJsonStructuresEqual(left[key], right[key])
  ));
}

function normalizeRuntimePayloadLosslessly<Value>(
  raw: unknown,
  normalize: (value: unknown) => Value | null,
  upgrade?: (value: unknown) => unknown,
): RuntimePayloadNormalization<Value> {
  const snapshot = snapshotJsonValue(raw);
  if (!snapshot.ok) return { status: "invalid" };
  const input = upgrade ? upgrade(snapshot.value) : snapshot.value;
  let normalized: Value | null;
  try {
    normalized = normalize(input);
  } catch (cause) {
    if (cause instanceof StudioBg3dSceneDocumentBudgetError) return { status: "lossy" };
    throw cause;
  }
  if (!normalized) return { status: "invalid" };
  if (!bg3dJsonStructuresEqual(input, normalized)) return { status: "lossy" };
  return { status: "valid", value: normalized };
}

function omitGroundedSoleLift(value: unknown): unknown {
  if (!isJsonRecord(value) || value.soleLift !== 0) return value;
  const { soleLift: _zero, ...pose } = value;
  return pose;
}

function upgradeAimOnlyConstraintLayer(value: unknown): unknown {
  if (
    isJsonRecord(value) &&
    Array.isArray(value.aims) &&
    !Object.prototype.hasOwnProperty.call(value, "twoBoneIks")
  ) {
    return { ...value, twoBoneIks: [] };
  }
  return value;
}

export function primitiveNodeFromBg3dRuntime(value: BgPrimitive): StudioBg3dSceneNode | null {
  if (
    !isSafeBg3dNodeId(value?.id) ||
    typeof value?.kind !== "string" ||
    !PRIMITIVE_KIND_SET.has(value.kind) ||
    !isFiniteBg3dVec3(value.position) ||
    !isFiniteBg3dVec3(value.rotation) ||
    !isFiniteBg3dVec3(value.scale) ||
    typeof value.color !== "string" ||
    !COLOR_PATTERN.test(value.color)
  ) {
    return null;
  }
  const materialOverride = value.materialOverride === undefined
    ? undefined
    : normalizeStudioBg3dMaterialOverride(value.materialOverride);
  return {
    id: value.id,
    name: value.name || value.kind,
    kind: "primitive",
    primitiveKind: value.kind as BgPrimitiveKind,
    color: value.color,
    ...(materialOverride ? { materialOverride } : {}),
    transform: {
      position: [...value.position],
      rotation: [...value.rotation],
      scale: [...value.scale],
    },
    visible: value.visible !== false,
    locked: value.locked === true,
    castsShadow: true,
    receivesShadow: true,
    parentId: value.parentId ?? null,
    ...readStudioBg3dRuntimeNodeExtras(value),
  };
}

export function modelNodeFromBg3dRuntime(
  value: BgCustomModelInstance,
  attachmentId: string,
): RuntimeModelNodeResult {
  if (
    !isSafeBg3dNodeId(value?.id) ||
    !isFiniteBg3dVec3(value.position) ||
    !isFiniteBg3dVec3(value.rotation) ||
    !isFiniteBg3dVec3(value.scale)
  ) {
    return { node: null, diagnosticCode: "invalid-custom-model" };
  }

  const bodyProportions = normalizeStageBodyProportions(value.bodyProportions);
  if (value.bodyProportions !== undefined && !bodyProportions) {
    return { node: null, diagnosticCode: "invalid-custom-model" };
  }
  const payloads = [
    value.materialOverride === undefined
      ? undefined
      : normalizeRuntimePayloadLosslessly(
        value.materialOverride,
        normalizeStudioBg3dMaterialOverride,
      ),
    value.modelTexturePaint === undefined
      ? undefined
      : normalizeRuntimePayloadLosslessly(
        value.modelTexturePaint,
        normalizeStudioBg3dModelTexturePaintPayload,
      ),
    value.animation === undefined
      ? undefined
      : normalizeRuntimePayloadLosslessly(
        value.animation,
        normalizeStudioBg3dAnimationPlayback,
      ),
    value.pose === undefined
      ? undefined
      : normalizeRuntimePayloadLosslessly(value.pose, normalizeStudioBg3dPoseLayer, omitGroundedSoleLift),
    value.morph === undefined
      ? undefined
      : normalizeRuntimePayloadLosslessly(value.morph, normalizeStudioBg3dMorphLayer),
    value.constraints === undefined
      ? undefined
      : normalizeRuntimePayloadLosslessly(
        value.constraints,
        normalizeStudioBg3dConstraintLayer,
        upgradeAimOnlyConstraintLayer,
      ),
  ] as const;
  if (payloads.some((payload) => payload?.status === "invalid")) {
    return { node: null, diagnosticCode: "invalid-custom-model" };
  }
  if (payloads.some((payload) => payload?.status === "lossy")) {
    return { node: null, diagnosticCode: "lossy-custom-model-normalization" };
  }

  const materialOverride = payloads[0]?.status === "valid" ? payloads[0].value : undefined;
  const modelTexturePaint = payloads[1]?.status === "valid" ? payloads[1].value : undefined;
  const animation = payloads[2]?.status === "valid" ? payloads[2].value : undefined;
  const pose = payloads[3]?.status === "valid" ? payloads[3].value : undefined;
  const morph = payloads[4]?.status === "valid" ? payloads[4].value : undefined;
  const constraints = payloads[5]?.status === "valid" ? payloads[5].value : undefined;
  return {
    node: {
      id: value.id,
      name: value.name || "GLB 모델",
      kind: "model",
      attachmentId,
      transform: {
        position: [...value.position],
        rotation: [...value.rotation],
        scale: [...value.scale],
      },
      visible: value.visible !== false,
      locked: value.locked === true,
      castsShadow: true,
      receivesShadow: true,
      parentId: value.parentId ?? null,
      ...readStudioBg3dRuntimeNodeExtras(value),
      ...(bodyProportions ? { bodyProportions } : {}),
      ...(materialOverride ? { materialOverride } : {}),
      ...(modelTexturePaint ? { modelTexturePaint } : {}),
      ...(animation ? { animation } : {}),
      ...(pose ? { pose } : {}),
      ...(morph ? { morph } : {}),
      ...(constraints ? { constraints } : {}),
    },
  };
}
