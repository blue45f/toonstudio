import type {
  StudioGltfTransformOperation,
  StudioGltfTransformStats,
} from "./gltf-transform-provider";

export const STUDIO_GLTF_TRANSFORM_BUDGETS = Object.freeze({
  maxInputBytes: 256 * 1024 * 1024,
  maxOutputBytes: 256 * 1024 * 1024,
  maxOperations: 4,
  maxScenes: 10_000,
  maxNodes: 500_000,
  maxMeshes: 100_000,
  maxPrimitives: 500_000,
  maxMaterials: 100_000,
  maxTextures: 20_000,
  maxAnimations: 20_000,
  maxAccessors: 1_000_000,
  maxAccessorElements: 500_000_000,
  maxTextureBytes: 256 * 1024 * 1024,
  maxBuffers: 100_000,
  maxSkins: 100_000,
  maxCameras: 100_000,
  maxCoordinateMagnitude: 1_000_000_000,
  maxConcurrentOperations: 1,
} as const);

export class StudioGltfTransformProviderError extends Error {
  constructor(
    readonly code:
      | "invalid-request"
      | "invalid-glb"
      | "budget-exceeded"
      | "epoch-mismatch"
      | "backpressure"
      | "aborted"
      | "runtime-failed"
      | "invalid-runtime-output"
      | "disposed",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StudioGltfTransformProviderError";
  }
}

const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const GLB_JSON_CHUNK = 0x4e4f534a;
const GLB_BIN_CHUNK = 0x004e4942;

const STAT_BUDGETS: Readonly<Record<keyof StudioGltfTransformStats, number>> = {
  scenes: STUDIO_GLTF_TRANSFORM_BUDGETS.maxScenes,
  nodes: STUDIO_GLTF_TRANSFORM_BUDGETS.maxNodes,
  meshes: STUDIO_GLTF_TRANSFORM_BUDGETS.maxMeshes,
  primitives: STUDIO_GLTF_TRANSFORM_BUDGETS.maxPrimitives,
  materials: STUDIO_GLTF_TRANSFORM_BUDGETS.maxMaterials,
  textures: STUDIO_GLTF_TRANSFORM_BUDGETS.maxTextures,
  animations: STUDIO_GLTF_TRANSFORM_BUDGETS.maxAnimations,
  accessors: STUDIO_GLTF_TRANSFORM_BUDGETS.maxAccessors,
  accessorElements: STUDIO_GLTF_TRANSFORM_BUDGETS.maxAccessorElements,
  textureBytes: STUDIO_GLTF_TRANSFORM_BUDGETS.maxTextureBytes,
  buffers: STUDIO_GLTF_TRANSFORM_BUDGETS.maxBuffers,
  skins: STUDIO_GLTF_TRANSFORM_BUDGETS.maxSkins,
  cameras: STUDIO_GLTF_TRANSFORM_BUDGETS.maxCameras,
};

export function invalidGltfRequest(message: string): never {
  throw new StudioGltfTransformProviderError("invalid-request", message);
}

function invalidGlb(message: string): never {
  throw new StudioGltfTransformProviderError("invalid-glb", message);
}

export function gltfBudgetExceeded(message: string): never {
  throw new StudioGltfTransformProviderError("budget-exceeded", message);
}

export function assertGltfNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new StudioGltfTransformProviderError(
      "aborted",
      "glTF Transform operation was aborted.",
    );
  }
}

export function copyBoundedGlbBytes(
  value: ArrayBuffer | ArrayBufferView,
  label: string,
  maxBytes: number,
): Uint8Array {
  const declaredByteLength = value instanceof ArrayBuffer
    ? value.byteLength
    : ArrayBuffer.isView(value)
      ? value.byteLength
      : -1;
  if (declaredByteLength < 0) {
    invalidGltfRequest(`${label} must be an ArrayBuffer or ArrayBufferView.`);
  }
  if (declaredByteLength > maxBytes) {
    gltfBudgetExceeded(`${label} exceeds the GLB byte budget.`);
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value.slice(0));
  }
  return new Uint8Array(
    value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength),
  );
}

export function requestOwnDataProperty(
  input: object,
  key: "glb" | "epoch" | "operations" | "signal",
): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (!descriptor || !("value" in descriptor)) {
    invalidGltfRequest(`glTF Transform request.${key} must be an own data property.`);
  }
  return descriptor.value;
}

export function validateGlbBuffer(bytes: Uint8Array, maxBytes: number, label: string): void {
  if (bytes.byteLength > maxBytes) {
    gltfBudgetExceeded(`${label} exceeds the GLB byte budget.`);
  }
  if (bytes.byteLength < 20) invalidGlb(`${label} is too short for GLB 2.0.`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) {
    invalidGlb(`${label} does not have the GLB magic header.`);
  }
  if (view.getUint32(4, true) !== GLB_VERSION) {
    invalidGlb(`${label} must use GLB version 2.`);
  }
  if (view.getUint32(8, true) !== bytes.byteLength) {
    invalidGlb(`${label} declared length does not match its byte length.`);
  }

  let offset = 12;
  let chunkIndex = 0;
  let jsonChunks = 0;
  let binChunks = 0;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) {
      invalidGlb(`${label} contains a truncated chunk header.`);
    }
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    if (chunkLength % 4 !== 0 || offset + 8 + chunkLength > bytes.byteLength) {
      invalidGlb(`${label} contains an invalid chunk length.`);
    }
    if (chunkIndex === 0 && chunkType !== GLB_JSON_CHUNK) {
      invalidGlb(`${label} must begin with a JSON chunk.`);
    }
    if (chunkType === GLB_JSON_CHUNK) {
      jsonChunks += 1;
      if (jsonChunks > 1) invalidGlb(`${label} contains duplicate JSON chunks.`);
    } else if (chunkType === GLB_BIN_CHUNK) {
      binChunks += 1;
      if (binChunks > 1) invalidGlb(`${label} contains duplicate BIN chunks.`);
    }
    offset += 8 + chunkLength;
    chunkIndex += 1;
  }
  if (offset !== bytes.byteLength || jsonChunks !== 1) {
    invalidGlb(`${label} has an invalid GLB chunk table.`);
  }
}

function ownDataValue(
  source: object,
  key: string,
  label: string,
  required = false,
): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  if (!descriptor) {
    if (required) invalidGltfRequest(`${label}.${key} must be an own data property.`);
    return undefined;
  }
  if (!("value" in descriptor)) {
    invalidGltfRequest(`${label}.${key} must not be an accessor property.`);
  }
  return descriptor.value;
}

function ownArrayValues(source: readonly unknown[], label: string): unknown[] {
  const values: unknown[] = [];
  for (let index = 0; index < source.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(source, String(index));
    if (!descriptor || !("value" in descriptor)) {
      invalidGltfRequest(`${label}[${index}] must be an own data property.`);
    }
    values.push(descriptor.value);
  }
  return values;
}

function finitePivot(pivotValue: unknown): StudioGltfTransformOperation {
  const pivot = pivotValue ?? "center";
  if (pivot === "center" || pivot === "above" || pivot === "below") {
    return { kind: "center", pivot };
  }
  if (!Array.isArray(pivot) || pivot.length !== 3) {
    invalidGltfRequest("center.pivot must be a named pivot or bounded finite vec3.");
  }
  const components = ownArrayValues(pivot, "center.pivot");
  if (
    components.some(
      (component) =>
        !Number.isFinite(component)
        || typeof component !== "number"
        || Math.abs(component) > STUDIO_GLTF_TRANSFORM_BUDGETS.maxCoordinateMagnitude,
    )
  ) {
    invalidGltfRequest("center.pivot must be a named pivot or bounded finite vec3.");
  }
  return {
    kind: "center",
    pivot: [components[0] as number, components[1] as number, components[2] as number],
  };
}

function optionalBoolean(value: unknown, label: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") invalidGltfRequest(`${label} must be boolean.`);
  return value;
}

export function prepareGltfTransformOperations(
  values: readonly StudioGltfTransformOperation[] | undefined,
): readonly StudioGltfTransformOperation[] {
  const operations = values ?? [];
  if (
    !Array.isArray(operations)
    || operations.length > STUDIO_GLTF_TRANSFORM_BUDGETS.maxOperations
  ) {
    invalidGltfRequest("operations exceeds the bounded transform pipeline.");
  }
  const kinds = new Set<string>();
  return ownArrayValues(operations, "operations").map((value, index) => {
    if (!value || typeof value !== "object") {
      invalidGltfRequest(`operations[${index}] is invalid.`);
    }
    const label = `operations[${index}]`;
    const kind = ownDataValue(value, "kind", label, true);
    if (typeof kind !== "string") invalidGltfRequest(`${label}.kind is invalid.`);
    if (kinds.has(kind)) invalidGltfRequest(`${label} duplicates ${kind}.`);
    kinds.add(kind);
    switch (kind) {
      case "dedup":
        return {
          kind: "dedup",
          keepUniqueNames: optionalBoolean(
            ownDataValue(value, "keepUniqueNames", label),
            "dedup.keepUniqueNames",
            false,
          ),
        };
      case "prune":
        return {
          kind: "prune",
          keepLeaves: optionalBoolean(ownDataValue(value, "keepLeaves", label), "prune.keepLeaves", false),
          keepAttributes: optionalBoolean(ownDataValue(value, "keepAttributes", label), "prune.keepAttributes", false),
          keepSolidTextures: optionalBoolean(ownDataValue(value, "keepSolidTextures", label), "prune.keepSolidTextures", false),
          keepExtras: optionalBoolean(ownDataValue(value, "keepExtras", label), "prune.keepExtras", false),
        };
      case "flatten":
        return {
          kind: "flatten",
          cleanup: optionalBoolean(ownDataValue(value, "cleanup", label), "flatten.cleanup", true),
        };
      case "center":
        return finitePivot(ownDataValue(value, "pivot", label));
      default:
        invalidGltfRequest(`operations[${index}] uses an unsupported transform.`);
    }
  });
}

export function validateGltfTransformStats(
  value: StudioGltfTransformStats,
): StudioGltfTransformStats {
  if (!value || typeof value !== "object") {
    throw new StudioGltfTransformProviderError(
      "invalid-runtime-output",
      "glTF Transform runtime returned invalid document statistics.",
    );
  }
  const output = {} as Record<keyof StudioGltfTransformStats, number>;
  for (const key of Object.keys(STAT_BUDGETS) as (keyof StudioGltfTransformStats)[]) {
    const count = value[key];
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new StudioGltfTransformProviderError(
        "invalid-runtime-output",
        `glTF Transform runtime returned an invalid ${key} count.`,
      );
    }
    if (count > STAT_BUDGETS[key]) {
      gltfBudgetExceeded(`glTF document exceeds the ${key} budget.`);
    }
    output[key] = count;
  }
  return output;
}

export function asGltfTransformProviderError(error: unknown): StudioGltfTransformProviderError {
  if (error instanceof StudioGltfTransformProviderError) return error;
  if (error instanceof Error && error.name === "AbortError") {
    return new StudioGltfTransformProviderError(
      "aborted",
      "glTF Transform operation was aborted.",
      { cause: error },
    );
  }
  return new StudioGltfTransformProviderError(
    "runtime-failed",
    "glTF Transform runtime failed.",
    { cause: error },
  );
}
