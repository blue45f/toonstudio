import {
  STUDIO_HARFBUZZ_SHAPING_BUDGETS,
  STUDIO_HARFBUZZ_SHAPING_PROVIDER_DESCRIPTOR,
  STUDIO_HARFBUZZ_SHAPING_PROVIDER_REVISION,
  StudioHarfBuzzProviderError,
  digest,
  digestText,
  prepareRequest,
  projectGlyphs,
  type PreparedShapeRequest,
  type StudioHarfBuzzDirection,
  type StudioHarfBuzzFeature,
  type StudioHarfBuzzGlyph,
  type StudioHarfBuzzRuntime,
  type StudioHarfBuzzRuntimeGlyph,
  type StudioHarfBuzzRuntimeLoader,
  type StudioHarfBuzzShapeReceipt,
  type StudioHarfBuzzShapeRequest,
  type StudioHarfBuzzShapingProvider,
} from "./harfbuzz-shaping-validation";

export {
  STUDIO_HARFBUZZ_SHAPING_BUDGETS,
  STUDIO_HARFBUZZ_SHAPING_PROVIDER_DESCRIPTOR,
  STUDIO_HARFBUZZ_SHAPING_PROVIDER_REVISION,
  StudioHarfBuzzProviderError,
};
export type {
  StudioHarfBuzzDirection,
  StudioHarfBuzzFeature,
  StudioHarfBuzzGlyph,
  StudioHarfBuzzRuntime,
  StudioHarfBuzzRuntimeGlyph,
  StudioHarfBuzzRuntimeLoader,
  StudioHarfBuzzShapeReceipt,
  StudioHarfBuzzShapeRequest,
  StudioHarfBuzzShapingProvider,
};

function safeDestroy(
  destroy: (handle: unknown) => void,
  handle: unknown,
): void {
  try {
    destroy(handle);
  } catch {
    // Teardown continues in reverse creation order. A cleanup failure must not
    // leak the remaining resources or replace an operation error.
  }
}

function createReceipt(
  runtime: StudioHarfBuzzRuntime,
  request: PreparedShapeRequest,
  unitsPerEm: number,
  xScale: number,
  yScale: number,
  glyphs: readonly StudioHarfBuzzGlyph[],
): StudioHarfBuzzShapeReceipt {
  const fontHash = digest(request.fontBytes);
  const textHash = digestText(request.text);
  const canonicalRequest = JSON.stringify({
    fontHash,
    textHash,
    faceIndex: request.faceIndex,
    direction: request.direction,
    script: request.script,
    language: request.language,
    features: request.features,
    xScale,
    yScale,
  });
  const glyphHash = digestText(JSON.stringify(glyphs));
  return {
    kind: "studio-harfbuzz-shape-receipt",
    revision: STUDIO_HARFBUZZ_SHAPING_PROVIDER_REVISION,
    providerId: STUDIO_HARFBUZZ_SHAPING_PROVIDER_DESCRIPTOR.id,
    runtimeVersion: runtime.version,
    requestHash: digestText(canonicalRequest),
    fontHash,
    textHash,
    glyphHash,
    fontByteLength: request.fontBytes.byteLength,
    textCodeUnits: request.text.length,
    faceIndex: request.faceIndex,
    unitsPerEm,
    xScale,
    yScale,
    direction: request.direction,
    script: request.script,
    language: request.language,
    features: request.features.map((feature) => ({ ...feature })),
    glyphs: glyphs.map((glyph) => ({ ...glyph })),
    totals: {
      xAdvance: glyphs.reduce((sum, glyph) => sum + glyph.xAdvance, 0),
      yAdvance: glyphs.reduce((sum, glyph) => sum + glyph.yAdvance, 0),
    },
  };
}

function executeShape(
  runtime: StudioHarfBuzzRuntime,
  request: PreparedShapeRequest,
): StudioHarfBuzzShapeReceipt {
  let blob: unknown;
  let face: unknown;
  let font: unknown;
  let buffer: unknown;
  let hasBlob = false;
  let hasFace = false;
  let hasFont = false;
  let hasBuffer = false;
  try {
    blob = runtime.createBlob(request.fontBytes.buffer);
    hasBlob = true;
    face = runtime.createFace(blob, request.faceIndex);
    hasFace = true;
    const unitsPerEm = runtime.getUnitsPerEm(face);
    if (
      !Number.isSafeInteger(unitsPerEm)
      || unitsPerEm <= 0
      || unitsPerEm > STUDIO_HARFBUZZ_SHAPING_BUDGETS.maxScale
    ) {
      throw new StudioHarfBuzzProviderError(
        "invalid-runtime-output",
        "HarfBuzz runtime returned an invalid units-per-em value.",
      );
    }
    const xScale = request.requestedXScale ?? unitsPerEm;
    const yScale = request.requestedYScale ?? unitsPerEm;
    font = runtime.createFont(face);
    hasFont = true;
    runtime.setFontScale(font, xScale, yScale);
    buffer = runtime.createBuffer();
    hasBuffer = true;
    runtime.addText(buffer, request.text);
    runtime.setMonotoneGraphemeClusters(buffer);
    runtime.setDirection(buffer, request.direction);
    runtime.setScript(buffer, request.script);
    runtime.setLanguage(buffer, request.language);
    runtime.shape(font, buffer, request.features);
    const glyphs = projectGlyphs(
      runtime.getGlyphs(buffer),
      request.text.length,
    );
    return createReceipt(
      runtime,
      request,
      unitsPerEm,
      xScale,
      yScale,
      glyphs,
    );
  } finally {
    if (hasBuffer) safeDestroy(runtime.destroyBuffer.bind(runtime), buffer);
    if (hasFont) safeDestroy(runtime.destroyFont.bind(runtime), font);
    if (hasFace) safeDestroy(runtime.destroyFace.bind(runtime), face);
    if (hasBlob) safeDestroy(runtime.destroyBlob.bind(runtime), blob);
  }
}

function asProviderError(error: unknown): StudioHarfBuzzProviderError {
  if (error instanceof StudioHarfBuzzProviderError) return error;
  return new StudioHarfBuzzProviderError(
    "runtime-failed",
    "HarfBuzz shaping runtime failed.",
    { cause: error },
  );
}

export function createStudioHarfBuzzShapingProvider(
  options: Readonly<{
    runtimeLoader?: StudioHarfBuzzRuntimeLoader;
    maxConcurrentShapes?: number;
  }> = {},
): StudioHarfBuzzShapingProvider {
  const runtimeLoader = options.runtimeLoader ?? loadStudioHarfBuzzRuntime;
  const maxConcurrentShapes =
    options.maxConcurrentShapes
    ?? STUDIO_HARFBUZZ_SHAPING_BUDGETS.maxConcurrentShapes;
  if (
    !Number.isSafeInteger(maxConcurrentShapes)
    || maxConcurrentShapes < 1
    || maxConcurrentShapes
      > STUDIO_HARFBUZZ_SHAPING_BUDGETS.maxConcurrentShapes
  ) {
    throw new RangeError("Invalid HarfBuzz concurrent shape budget.");
  }

  let state: "ready" | "destroying" | "destroyed" = "ready";
  let runtimePromise: Promise<StudioHarfBuzzRuntime> | null = null;
  let runtime: StudioHarfBuzzRuntime | null = null;
  let activeShapes = 0;
  let resolveIdle: (() => void) | null = null;
  let destroyPromise: Promise<void> | null = null;

  const loadRuntime = (): Promise<StudioHarfBuzzRuntime> => {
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

  const provider: StudioHarfBuzzShapingProvider = {
    descriptor: STUDIO_HARFBUZZ_SHAPING_PROVIDER_DESCRIPTOR,

    async shape(request) {
      if (state !== "ready") {
        throw new StudioHarfBuzzProviderError(
          "disposed",
          "HarfBuzz shaping provider is not ready.",
        );
      }
      if (activeShapes >= maxConcurrentShapes) {
        throw new StudioHarfBuzzProviderError(
          "backpressure",
          "HarfBuzz concurrent shape budget exceeded.",
        );
      }
      const prepared = prepareRequest(request);
      activeShapes += 1;
      try {
        const loaded = await loadRuntime();
        if (state !== "ready") {
          throw new StudioHarfBuzzProviderError(
            "disposed",
            "HarfBuzz shaping provider was destroyed during initialization.",
          );
        }
        return executeShape(loaded, prepared);
      } catch (error) {
        throw asProviderError(error);
      } finally {
        activeShapes -= 1;
        if (activeShapes === 0) {
          resolveIdle?.();
          resolveIdle = null;
        }
      }
    },

    snapshot() {
      return {
        state,
        runtimeLoaded: runtime !== null,
        activeShapes,
      };
    },

    destroy() {
      if (destroyPromise) return destroyPromise;
      state = "destroying";
      destroyPromise = (async () => {
        if (activeShapes > 0) {
          await new Promise<void>((resolve) => {
            resolveIdle = resolve;
          });
        }
        const loaded = runtime;
        if (loaded) await loaded.destroy();
        runtime = null;
        runtimePromise = null;
        state = "destroyed";
      })();
      return destroyPromise;
    },
  };
  return provider;
}

type HarfBuzzJsModule = typeof import("harfbuzzjs");

interface DisposableUpstreamHandle {
  destroy?: () => void;
  free?: () => void;
  reset?: () => void;
}

function releaseUpstreamHandle(
  value: unknown,
  resetBeforeRelease = false,
): void {
  if (!value || typeof value !== "object") return;
  const handle = value as DisposableUpstreamHandle;
  if (resetBeforeRelease) handle.reset?.();
  if (typeof handle.free === "function") {
    handle.free();
    return;
  }
  handle.destroy?.();
}

function createHarfBuzzJsRuntime(
  hb: HarfBuzzJsModule,
): StudioHarfBuzzRuntime {
  const directions = {
    ltr: hb.Direction.LTR,
    rtl: hb.Direction.RTL,
    ttb: hb.Direction.TTB,
    btt: hb.Direction.BTT,
  } as const;
  return {
    version: hb.versionString(),
    createBlob(fontBytes) {
      return new hb.Blob(fontBytes);
    },
    destroyBlob(blob) {
      releaseUpstreamHandle(blob);
    },
    createFace(blob, faceIndex) {
      return new hb.Face(blob as InstanceType<typeof hb.Blob>, faceIndex);
    },
    destroyFace(face) {
      releaseUpstreamHandle(face);
    },
    getUnitsPerEm(face) {
      return (face as InstanceType<typeof hb.Face>).upem;
    },
    createFont(face) {
      return new hb.Font(face as InstanceType<typeof hb.Face>);
    },
    destroyFont(font) {
      releaseUpstreamHandle(font);
    },
    setFontScale(font, xScale, yScale) {
      (font as InstanceType<typeof hb.Font>).setScale(xScale, yScale);
    },
    createBuffer() {
      return new hb.Buffer();
    },
    destroyBuffer(buffer) {
      releaseUpstreamHandle(buffer, true);
    },
    addText(buffer, text) {
      (buffer as InstanceType<typeof hb.Buffer>).addText(text);
    },
    setDirection(buffer, direction) {
      (buffer as InstanceType<typeof hb.Buffer>)
        .setDirection(directions[direction]);
    },
    setScript(buffer, script) {
      (buffer as InstanceType<typeof hb.Buffer>).setScript(script);
    },
    setLanguage(buffer, language) {
      (buffer as InstanceType<typeof hb.Buffer>).setLanguage(language);
    },
    setMonotoneGraphemeClusters(buffer) {
      (buffer as InstanceType<typeof hb.Buffer>)
        .setClusterLevel(hb.ClusterLevel.MONOTONE_GRAPHEMES);
    },
    shape(font, buffer, features) {
      hb.shape(
        font as InstanceType<typeof hb.Font>,
        buffer as InstanceType<typeof hb.Buffer>,
        features.map(
          (feature) =>
            new hb.Feature(
              feature.tag,
              feature.value,
              feature.start,
              feature.end,
            ),
        ),
      );
    },
    getGlyphs(buffer) {
      return (buffer as InstanceType<typeof hb.Buffer>)
        .getGlyphInfosAndPositions()
        .map((glyph) => ({ ...glyph }));
    },
    destroy() {
      // harfbuzzjs owns one package-global module instance. Per-operation
      // handles have already crossed the explicit adapter teardown boundary.
    },
  };
}

/** Loads the package only when the first valid shape request is admitted. */
export async function loadStudioHarfBuzzRuntime(): Promise<StudioHarfBuzzRuntime> {
  const hb = await import("harfbuzzjs");
  return createHarfBuzzJsRuntime(hb);
}
