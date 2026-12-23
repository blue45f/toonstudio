import { sha256HexPortable } from "../studio-sha256";
import {
  STUDIO_GLTF_TRANSFORM_BUDGETS,
  StudioGltfTransformProviderError,
  asGltfTransformProviderError as asProviderError,
  assertGltfNotAborted as aborted,
  copyBoundedGlbBytes as copyBytes,
  gltfBudgetExceeded as budget,
  invalidGltfRequest as invalid,
  prepareGltfTransformOperations as prepareOperations,
  requestOwnDataProperty as requestDataProperty,
  validateGlbBuffer as validateGlb,
  validateGltfTransformStats as validateStats,
} from "./gltf-transform-validation";

export { STUDIO_GLTF_TRANSFORM_BUDGETS, StudioGltfTransformProviderError };

export const STUDIO_GLTF_TRANSFORM_PROVIDER_REVISION = 1 as const;

export interface StudioGltfTransformStats {
  readonly scenes: number;
  readonly nodes: number;
  readonly meshes: number;
  readonly primitives: number;
  readonly materials: number;
  readonly textures: number;
  readonly animations: number;
  readonly accessors: number;
  readonly accessorElements: number;
  readonly textureBytes: number;
  readonly buffers: number;
  readonly skins: number;
  readonly cameras: number;
}

export type StudioGltfTransformOperation =
  | Readonly<{
      kind: "dedup";
      keepUniqueNames?: boolean;
    }>
  | Readonly<{
      kind: "prune";
      keepLeaves?: boolean;
      keepAttributes?: boolean;
      keepSolidTextures?: boolean;
      keepExtras?: boolean;
    }>
  | Readonly<{
      kind: "flatten";
      cleanup?: boolean;
    }>
  | Readonly<{
      kind: "center";
      pivot?: "center" | "above" | "below" | readonly [number, number, number];
    }>;

export interface StudioGltfTransformRuntime {
  readonly version: string;
  readBinary(glb: Uint8Array): Promise<unknown>;
  inspectDocument(document: unknown): StudioGltfTransformStats;
  transform(
    document: unknown,
    operation: StudioGltfTransformOperation,
  ): Promise<void>;
  writeBinary(document: unknown): Promise<Uint8Array>;
  destroyDocument(document: unknown): void;
  destroy(): Promise<void> | void;
}

export type StudioGltfTransformRuntimeLoader =
  () => Promise<StudioGltfTransformRuntime> | StudioGltfTransformRuntime;

export interface StudioGltfTransformReceipt {
  readonly kind: "studio-gltf-transform-receipt";
  readonly revision: typeof STUDIO_GLTF_TRANSFORM_PROVIDER_REVISION;
  readonly providerId: "gltf-transform";
  readonly runtimeVersion: string;
  readonly epoch: number;
  readonly sequence: number;
  readonly operations: readonly StudioGltfTransformOperation[];
  readonly input: {
    readonly byteLength: number;
    readonly hash: `sha256:${string}`;
  };
  readonly output: {
    readonly byteLength: number;
    readonly hash: `sha256:${string}`;
    readonly glb: Uint8Array;
  };
  readonly before: StudioGltfTransformStats;
  readonly after: StudioGltfTransformStats;
  readonly receiptHash: `sha256:${string}`;
}

export interface StudioGltfTransformProvider {
  transform(input: Readonly<{
    glb: ArrayBuffer | ArrayBufferView;
    epoch: number;
    operations?: readonly StudioGltfTransformOperation[];
    signal?: AbortSignal;
  }>): Promise<StudioGltfTransformReceipt>;
  snapshot(): Readonly<{
    state: "ready" | "destroying" | "destroyed";
    runtimeLoaded: boolean;
    epoch: number;
    sequence: number;
    activeOperations: number;
  }>;
  destroy(): Promise<void>;
}

function hashBytes(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${sha256HexPortable(bytes)}`;
}

export function createStudioGltfTransformProvider(
  options: Readonly<{
    epoch?: number;
    runtimeLoader?: StudioGltfTransformRuntimeLoader;
  }> = {},
): StudioGltfTransformProvider {
  const epoch = options.epoch ?? 0;
  if (!Number.isSafeInteger(epoch) || epoch < 0) {
    invalid("epoch must be a non-negative safe integer.");
  }
  const runtimeLoader = options.runtimeLoader ?? loadStudioGltfTransformRuntime;
  let state: "ready" | "destroying" | "destroyed" = "ready";
  let runtimePromise: Promise<StudioGltfTransformRuntime> | null = null;
  let runtime: StudioGltfTransformRuntime | null = null;
  let sequence = 0;
  let activeOperations = 0;
  let resolveIdle: (() => void) | null = null;
  let destroyPromise: Promise<void> | null = null;

  const loadRuntime = (): Promise<StudioGltfTransformRuntime> => {
    if (runtime) return Promise.resolve(runtime);
    if (!runtimePromise) {
      runtimePromise = Promise.resolve()
        .then(runtimeLoader)
        .then((loaded) => {
          runtime = loaded;
          return loaded;
        })
        .catch((error: unknown) => {
          runtimePromise = null;
          throw error;
        });
    }
    return runtimePromise;
  };

  const enter = (signal?: AbortSignal): number => {
    if (state !== "ready") {
      throw new StudioGltfTransformProviderError(
        "disposed",
        "glTF Transform provider is not ready.",
      );
    }
    aborted(signal);
    if (
      activeOperations
      >= STUDIO_GLTF_TRANSFORM_BUDGETS.maxConcurrentOperations
    ) {
      throw new StudioGltfTransformProviderError(
        "backpressure",
        "glTF Transform operation budget exceeded.",
      );
    }
    activeOperations += 1;
    sequence += 1;
    return sequence;
  };

  const leave = (): void => {
    activeOperations -= 1;
    if (activeOperations === 0) {
      resolveIdle?.();
      resolveIdle = null;
    }
  };

  const provider: StudioGltfTransformProvider = {
    transform(input) {
      let inputBytes: Uint8Array;
      let operations: readonly StudioGltfTransformOperation[];
      let admittedSequence: number;
      let signal: AbortSignal | undefined;
      try {
        if (!input || typeof input !== "object") {
          invalid("A glTF Transform request is required.");
        }
        const glb = requestDataProperty(input, "glb") as
          | ArrayBuffer
          | ArrayBufferView;
        const epochValue = requestDataProperty(input, "epoch");
        const operationsValue = Object.hasOwn(input, "operations")
          ? requestDataProperty(input, "operations")
          : undefined;
        const signalValue = Object.hasOwn(input, "signal")
          ? requestDataProperty(input, "signal")
          : undefined;
        if (
          signalValue !== undefined
          && (
            typeof AbortSignal === "undefined"
            || !(signalValue instanceof AbortSignal)
          )
        ) {
          invalid("glTF Transform request.signal must be an AbortSignal.");
        }
        signal = signalValue as AbortSignal | undefined;
        inputBytes = copyBytes(
          glb,
          "glb",
          STUDIO_GLTF_TRANSFORM_BUDGETS.maxInputBytes,
        );
        validateGlb(
          inputBytes,
          STUDIO_GLTF_TRANSFORM_BUDGETS.maxInputBytes,
          "Input GLB",
        );
        if (!Number.isSafeInteger(epochValue) || epochValue !== epoch) {
          throw new StudioGltfTransformProviderError(
            "epoch-mismatch",
            "glTF Transform request epoch does not match.",
          );
        }
        operations = prepareOperations(
          operationsValue as readonly StudioGltfTransformOperation[] | undefined,
        );
        admittedSequence = enter(signal);
      } catch (error) {
        return Promise.reject(error);
      }
      return (async () => {
        let document: unknown = null;
        try {
          const loaded = await loadRuntime();
          aborted(signal);
          document = await loaded.readBinary(inputBytes);
          if (!document) {
            throw new StudioGltfTransformProviderError(
              "invalid-runtime-output",
              "glTF Transform runtime returned an empty Document handle.",
            );
          }
          aborted(signal);
          const before = validateStats(loaded.inspectDocument(document));
          for (const operation of operations) {
            aborted(signal);
            await loaded.transform(document, operation);
            aborted(signal);
            validateStats(loaded.inspectDocument(document));
          }
          const after = validateStats(loaded.inspectDocument(document));
          const runtimeOutput = await loaded.writeBinary(document);
          aborted(signal);
          if (!(runtimeOutput instanceof Uint8Array)) {
            throw new StudioGltfTransformProviderError(
              "invalid-runtime-output",
              "glTF Transform runtime returned non-binary output.",
            );
          }
          if (
            runtimeOutput.byteLength
            > STUDIO_GLTF_TRANSFORM_BUDGETS.maxOutputBytes
          ) {
            budget("Output GLB exceeds the GLB byte budget.");
          }
          const outputBytes = new Uint8Array(
            runtimeOutput.buffer.slice(
              runtimeOutput.byteOffset,
              runtimeOutput.byteOffset + runtimeOutput.byteLength,
            ),
          );
          validateGlb(
            outputBytes,
            STUDIO_GLTF_TRANSFORM_BUDGETS.maxOutputBytes,
            "Output GLB",
          );
          const inputRecord = {
            byteLength: inputBytes.byteLength,
            hash: hashBytes(inputBytes),
          };
          const outputRecord = {
            byteLength: outputBytes.byteLength,
            hash: hashBytes(outputBytes),
          };
          const receiptWithoutHash = {
            kind: "studio-gltf-transform-receipt" as const,
            revision: STUDIO_GLTF_TRANSFORM_PROVIDER_REVISION,
            providerId: "gltf-transform" as const,
            runtimeVersion: loaded.version,
            epoch,
            sequence: admittedSequence,
            operations,
            input: inputRecord,
            output: outputRecord,
            before,
            after,
          };
          return {
            ...receiptWithoutHash,
            output: { ...outputRecord, glb: outputBytes },
            receiptHash: hashBytes(
              new TextEncoder().encode(JSON.stringify(receiptWithoutHash)),
            ),
          };
        } catch (error) {
          throw asProviderError(error);
        } finally {
          if (document && runtime) {
            try {
              runtime.destroyDocument(document);
            } catch {
              // The original result/error wins; all references are dropped below.
            }
          }
          leave();
        }
      })();
    },

    snapshot() {
      return {
        state,
        runtimeLoaded: runtime !== null,
        epoch,
        sequence,
        activeOperations,
      };
    },

    destroy() {
      if (destroyPromise) return destroyPromise;
      state = "destroying";
      destroyPromise = (async () => {
        if (activeOperations > 0) {
          await new Promise<void>((resolve) => {
            resolveIdle = resolve;
          });
        }
        if (runtime) await runtime.destroy();
        runtime = null;
        runtimePromise = null;
        state = "destroyed";
      })();
      return destroyPromise;
    },
  };
  return provider;
}

type GltfCoreModule = typeof import("@gltf-transform/core");
type GltfExtensionsModule = typeof import("@gltf-transform/extensions");
type GltfFunctionsModule = typeof import("@gltf-transform/functions");
type GltfDocument = import("@gltf-transform/core").Document;
type GltfProperty = import("@gltf-transform/core").Property;

function createGltfTransformRuntime(
  core: GltfCoreModule,
  extensions: GltfExtensionsModule,
  functions: GltfFunctionsModule,
): StudioGltfTransformRuntime {
  const io = new core.WebIO()
    .registerExtensions(extensions.KHRONOS_EXTENSIONS)
    .setStrictResources(true);

  return {
    version: "gltf-transform-4.4.2",
    readBinary(bytes) {
      return io.readBinary(bytes);
    },
    inspectDocument(documentValue) {
      const root = (documentValue as GltfDocument).getRoot();
      const meshes = root.listMeshes();
      const textures = root.listTextures();
      const accessors = root.listAccessors();
      return {
        scenes: root.listScenes().length,
        nodes: root.listNodes().length,
        meshes: meshes.length,
        primitives: meshes.reduce(
          (sum, mesh) => sum + mesh.listPrimitives().length,
          0,
        ),
        materials: root.listMaterials().length,
        textures: textures.length,
        animations: root.listAnimations().length,
        accessors: accessors.length,
        accessorElements: accessors.reduce(
          (sum, accessor) => sum + accessor.getCount(),
          0,
        ),
        textureBytes: textures.reduce(
          (sum, texture) => sum + (texture.getImage()?.byteLength ?? 0),
          0,
        ),
        buffers: root.listBuffers().length,
        skins: root.listSkins().length,
        cameras: root.listCameras().length,
      };
    },
    async transform(documentValue, operation) {
      const document = documentValue as GltfDocument;
      switch (operation.kind) {
        case "dedup":
          await document.transform(functions.dedup({
            keepUniqueNames: operation.keepUniqueNames,
          }));
          return;
        case "prune":
          await document.transform(functions.prune({
            keepLeaves: operation.keepLeaves,
            keepAttributes: operation.keepAttributes,
            keepSolidTextures: operation.keepSolidTextures,
            keepExtras: operation.keepExtras,
          }));
          return;
        case "flatten":
          await document.transform(functions.flatten({
            cleanup: operation.cleanup,
          }));
          return;
        case "center": {
          const pivot = operation.pivot;
          await document.transform(functions.center({
            pivot: pivot === undefined || typeof pivot === "string"
              ? pivot
              : [pivot[0], pivot[1], pivot[2]],
          }));
        }
      }
    },
    writeBinary(document) {
      return io.writeBinary(document as GltfDocument);
    },
    destroyDocument(documentValue) {
      const root = (documentValue as GltfDocument).getRoot();
      const extensionsUsed = [...root.listExtensionsUsed()];
      const properties: GltfProperty[] = [
        ...root.listScenes(),
        ...root.listAnimations(),
        ...root.listSkins(),
        ...root.listNodes(),
        ...root.listMeshes(),
        ...root.listMaterials(),
        ...root.listTextures(),
        ...root.listAccessors(),
        ...root.listBuffers(),
        ...root.listCameras(),
      ];
      for (const property of properties) property.dispose();
      for (const extension of extensionsUsed) extension.dispose();
    },
    destroy() {
      // WebIO and transform factories do not retain per-document resources.
    },
  };
}

/** Loads only the browser-safe glTF Transform adapters on first use. */
export async function loadStudioGltfTransformRuntime():
Promise<StudioGltfTransformRuntime> {
  const [core, extensions, functions] = await Promise.all([
    import("@gltf-transform/core"),
    import("@gltf-transform/extensions"),
    import("@gltf-transform/functions"),
  ]);
  return createGltfTransformRuntime(core, extensions, functions);
}
