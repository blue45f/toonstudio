import { type Page } from "playwright";

import { STUDIO_BG3D_BEAUTY_RGBA8_PROFILE, STUDIO_BG3D_DEPTH_FLOAT32_PROFILE, STUDIO_BG3D_NORMAL_PROFILE, STUDIO_BG3D_STABLE_ID_PROFILE } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-artifact-capture";

import { findBabylonSpecialistEntryFile } from "./verify-studio-3d-console-assets.mts";
import { assertCondition, createBabylonStableIdProofDocumentJson, createBabylonAlignedRasterSmokeRequest, createBabylonStableIdParityRequests, STUDIO_3D_WEBGPU_DIAGNOSTIC_PREFIX, BABYLON_STABLE_ID_ENGINE_INIT_TIMEOUT_MS, BABYLON_ALIGNED_RASTER_SMOKE_SIZE, BABYLON_STABLE_ID_PARITY_WIDTHS, BABYLON_STABLE_ID_PARITY_HEIGHT } from "./verify-studio-3d-console-runtime.mts";

/**
 * Runs the actual minified production specialist on both backends. The raster smoke stays on a
 * row-aligned 64px target, while only object/material ID planes use the intentionally unaligned
 * 63/65px widths needed to prove compact WebGPU row packing and canonical top-down parity.
 */
export async function runBabylonStableIdOrientationParityProof(
  page: Page,
  rootUrl: string,
): Promise<void> {
  await page.goto(rootUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
  const graphicsSupport = await page.evaluate(() => {
    const probeCanvas = document.createElement("canvas");
    const webgl2 = probeCanvas.getContext("webgl2");
    const supported = Boolean(webgl2);
    webgl2?.getExtension("WEBGL_lose_context")?.loseContext();
    return {
      gpu: "gpu" in navigator && Boolean(navigator.gpu),
      webgl2: supported,
    };
  });
  assertCondition(graphicsSupport.gpu, "WebGPU is unavailable for the stable-ID alignment proof");
  assertCondition(graphicsSupport.webgl2, "WebGL2 is unavailable beside the WebGPU proof");

  const entryUrl = new URL(
    `assets/${findBabylonSpecialistEntryFile()}`,
    rootUrl,
  ).href;
  const canonicalDocumentJson = createBabylonStableIdProofDocumentJson();
  const alignedRasterRequest = createBabylonAlignedRasterSmokeRequest();
  const stableIdRequests = createBabylonStableIdParityRequests();
  // `tsx` may retain local helper names through esbuild's verifier-only
  // `__name` shim. Playwright serializes only the callback, so provide the
  // no-op shim in this isolated proof page before evaluating it.
  await page.evaluate("globalThis.__name ??= (target) => target");
  const result = await page.evaluate(async ({
    alignedRasterRequest: rasterRequest,
    canonicalDocumentJson: documentJson,
    entryUrl: specialistEntryUrl,
    stableIdRequests: idRequests,
    webGpuDiagnosticPrefix,
    webGpuEngineInitializationTimeoutMs,
  }) => {
    type CaptureRequest = {
      readonly artifacts: readonly {
        readonly kind: string;
        readonly profile: string;
      }[];
      readonly height: number;
      readonly kind: "artifact-capture-v2";
      readonly version: number;
      readonly width: number;
    };
    type RawArtifact = {
      readonly data: unknown;
      readonly height: unknown;
      readonly kind: unknown;
      readonly legend?: unknown;
      readonly profile: unknown;
      readonly width: unknown;
    };
    type RawCapture = {
      readonly artifacts: readonly RawArtifact[];
      readonly height: unknown;
      readonly profile: unknown;
      readonly width: unknown;
    };
    type Runtime = {
      readonly dispose: () => void | Promise<void>;
      readonly getState?: () => unknown;
      readonly runIsolated: (job: {
        readonly id: string;
        readonly request: CaptureRequest;
        readonly signal: AbortSignal;
        readonly snapshot: {
          readonly assets: readonly [];
          readonly canonicalDocumentJson: string;
          readonly totalAssetBytes: 0;
        };
      }) => Promise<unknown>;
    };
    const entry = await import(specialistEntryUrl) as {
      readonly createStudioBg3dBabylonSpecialist?: (options: {
        readonly backend: "webgl2" | "webgpu";
        readonly canvas: HTMLCanvasElement;
        readonly engineInitializationTimeoutMs?: number;
        readonly onDiagnostic?: (diagnostic: unknown) => void;
        readonly settings: {
          readonly failIfMajorPerformanceCaveat: boolean;
        };
      }) => Runtime;
    };
    if (typeof entry.createStudioBg3dBabylonSpecialist !== "function") {
      throw new Error("production Babylon specialist entry is malformed");
    }

    const emptyAssets = Object.freeze([]) as readonly [];
    const snapshot = Object.freeze({
      assets: emptyAssets,
      canonicalDocumentJson: documentJson,
      totalAssetBytes: 0 as const,
    });
    const errorChain = (cause: unknown): string => {
      const seen = new Set<unknown>();
      const entries: string[] = [];
      let current: unknown = cause;
      for (let depth = 0; depth < 8 && current !== undefined; depth += 1) {
        if (seen.has(current)) {
          entries.push("[circular cause]");
          break;
        }
        seen.add(current);
        if (typeof current !== "object" || current === null) {
          entries.push(String(current));
          break;
        }
        const record = current as {
          readonly cause?: unknown;
          readonly code?: unknown;
          readonly message?: unknown;
          readonly name?: unknown;
        };
        const name = typeof record.name === "string" ? record.name : "Error";
        const code = typeof record.code === "string" ? `[${record.code}]` : "";
        const message = typeof record.message === "string"
          ? record.message
          : Object.prototype.toString.call(current);
        entries.push(`${name}${code}: ${message}`);
        if (!("cause" in record)) break;
        current = record.cause;
      }
      return entries.join(" <- ");
    };
    const runCapture = async (
      runtime: Runtime,
      backend: "webgl2" | "webgpu",
      request: CaptureRequest,
      label: string,
    ): Promise<RawCapture> => {
      let raw: unknown;
      try {
        raw = await runtime.runIsolated({
          id: `${backend}-${label}-${request.width}x${request.height}`,
          request,
          signal: new AbortController().signal,
          snapshot,
        });
      } catch (cause) {
        const runtimeState = typeof runtime.getState === "function"
          ? runtime.getState()
          : null;
        throw new Error(
          `${backend} ${request.width}x${request.height} ${label} failed: ` +
            `${errorChain(cause)}; runtimeState=${JSON.stringify(runtimeState)}`,
          { cause },
        );
      }
      if (
        typeof raw !== "object" ||
        raw === null ||
        (raw as { readonly kind?: unknown }).kind !== "studio-bg3d-artifact-capture" ||
        !Array.isArray((raw as { readonly artifacts?: unknown }).artifacts)
      ) {
        throw new Error(
          `unexpected ${backend} ${request.width}x${request.height} ${label} envelope`,
        );
      }
      return raw as RawCapture;
    };
    const summarizeRasterCapture = (capture: RawCapture, backend: string) => {
      const beauty = capture.artifacts.find((artifact) => artifact.kind === "beauty");
      const depth = capture.artifacts.find((artifact) => artifact.kind === "depth");
      const normal = capture.artifacts.find((artifact) => artifact.kind === "normal");
      if (
        !(beauty?.data instanceof Uint8Array) ||
        !(depth?.data instanceof Float32Array) ||
        !(normal?.data instanceof Uint8Array)
      ) {
        throw new Error(`unexpected ${backend} aligned beauty/depth/normal data`);
      }
      let beautyReferencePixel = -1;
      let beautyVariation = false;
      for (let pixel = 0; pixel < beauty.data.length / 4; pixel += 1) {
        if (beauty.data[pixel * 4 + 3]! > 0) {
          beautyReferencePixel = pixel;
          break;
        }
      }
      if (beautyReferencePixel >= 0) {
        const referenceOffset = beautyReferencePixel * 4;
        for (
          let pixel = beautyReferencePixel + 1;
          pixel < beauty.data.length / 4;
          pixel += 1
        ) {
          const offset = pixel * 4;
          if (beauty.data[offset + 3]! <= 0) continue;
          const difference =
            Math.abs(beauty.data[offset]! - beauty.data[referenceOffset]!) +
            Math.abs(beauty.data[offset + 1]! - beauty.data[referenceOffset + 1]!) +
            Math.abs(beauty.data[offset + 2]! - beauty.data[referenceOffset + 2]!);
          if (difference >= 12) {
            beautyVariation = true;
            break;
          }
        }
      }
      let minimumDepth = 1;
      let maximumDepth = 0;
      let depthValuesValid = true;
      for (const value of depth.data) {
        if (!Number.isFinite(value) || value < 0 || value > 1) {
          depthValuesValid = false;
          break;
        }
        minimumDepth = Math.min(minimumDepth, value);
        maximumDepth = Math.max(maximumDepth, value);
      }
      const depthVariation =
        depthValuesValid &&
        minimumDepth < 0.999 &&
        maximumDepth >= 0.999 &&
        maximumDepth - minimumDepth >= 0.01;
      let minimumNormalRed = 255;
      let maximumNormalRed = 0;
      let minimumNormalGreen = 255;
      let maximumNormalGreen = 0;
      let normalGeometryPixels = 0;
      if (normal.data.length === depth.data.length * 2) {
        for (let pixel = 0; pixel < depth.data.length; pixel += 1) {
          if (depth.data[pixel]! >= 0.999) continue;
          normalGeometryPixels += 1;
          const offset = pixel * 2;
          minimumNormalRed = Math.min(minimumNormalRed, normal.data[offset]!);
          maximumNormalRed = Math.max(maximumNormalRed, normal.data[offset]!);
          minimumNormalGreen = Math.min(minimumNormalGreen, normal.data[offset + 1]!);
          maximumNormalGreen = Math.max(maximumNormalGreen, normal.data[offset + 1]!);
        }
      }
      const normalVariation =
        normalGeometryPixels > 0 &&
        Math.max(
          maximumNormalRed - minimumNormalRed,
          maximumNormalGreen - minimumNormalGreen,
        ) >= 8;
      return {
        artifacts: [
          {
            byteLength: beauty.data.byteLength,
            dataLength: beauty.data.length,
            height: beauty.height,
            kind: beauty.kind,
            profile: beauty.profile,
            variation: beautyVariation,
            width: beauty.width,
          },
          {
            byteLength: depth.data.byteLength,
            dataLength: depth.data.length,
            height: depth.height,
            kind: depth.kind,
            profile: depth.profile,
            variation: depthVariation,
            width: depth.width,
          },
          {
            byteLength: normal.data.byteLength,
            dataLength: normal.data.length,
            height: normal.height,
            kind: normal.kind,
            profile: normal.profile,
            variation: normalVariation,
            width: normal.width,
          },
        ],
        height: capture.height,
        profile: capture.profile,
        width: capture.width,
      };
    };
    const summarizeStableIdCapture = (capture: RawCapture, backend: string) => ({
      artifacts: capture.artifacts.map((artifact) => {
        if (
          (artifact.kind !== "object-id" && artifact.kind !== "material-id") ||
          !(artifact.data instanceof Uint32Array)
        ) {
          throw new Error(
            `unexpected ${backend} ${String(capture.width)}x${String(capture.height)} ` +
              `stable-ID data`,
          );
        }
        return {
          byteLength: artifact.data.byteLength,
          data: Uint32Array.from(artifact.data),
          height: artifact.height,
          kind: artifact.kind,
          legend: artifact.legend,
          profile: artifact.profile,
          width: artifact.width,
        };
      }),
      height: capture.height,
      profile: capture.profile,
      width: capture.width,
    });

    const rasterByBackend = [];
    const stableByBackend = [];
    for (const backend of ["webgpu", "webgl2"] as const) {
      const canvas = document.createElement("canvas");
      canvas.width = rasterRequest.width;
      canvas.height = rasterRequest.height;
      canvas.style.cssText =
        "position:fixed;left:-10000px;top:-10000px;width:1px;height:1px;pointer-events:none";
      document.body.append(canvas);
      const runtime = entry.createStudioBg3dBabylonSpecialist!({
        backend,
        canvas,
        engineInitializationTimeoutMs: backend === "webgpu"
          ? webGpuEngineInitializationTimeoutMs
          : undefined,
        onDiagnostic: backend === "webgpu"
          ? (diagnostic) => {
              console.warn(`${webGpuDiagnosticPrefix}${JSON.stringify(diagnostic)}`);
            }
          : undefined,
        settings: { failIfMajorPerformanceCaveat: false },
      });
      const stableSummaries = [];
      try {
        const rasterRaw = await runCapture(
          runtime,
          backend,
          rasterRequest,
          "aligned-raster-smoke",
        );
        rasterByBackend.push(summarizeRasterCapture(rasterRaw, backend));
        for (const request of idRequests) {
          const stableRaw = await runCapture(
            runtime,
            backend,
            request,
            "stable-ID-parity",
          );
          stableSummaries.push(summarizeStableIdCapture(stableRaw, backend));
        }
      } finally {
        await runtime.dispose();
        canvas.remove();
      }
      stableByBackend.push(stableSummaries);
    }

    const webGpuRaster = rasterByBackend[0]!;
    const webGlRaster = rasterByBackend[1]!;
    if (webGpuRaster.artifacts.length !== webGlRaster.artifacts.length) {
      throw new Error("missing aligned WebGL2 beauty/depth/normal oracle");
    }
    const raster = {
      artifacts: webGpuRaster.artifacts.map((artifact, artifactIndex) => {
        const oracle = webGlRaster.artifacts[artifactIndex];
        if (!oracle || oracle.kind !== artifact.kind) {
          throw new Error(`invalid aligned WebGL2 ${String(artifact.kind)} oracle`);
        }
        return { ...artifact, webGlVariation: oracle.variation };
      }),
      height: webGpuRaster.height,
      profile: webGpuRaster.profile,
      width: webGpuRaster.width,
    };

    const webGpuCaptures = stableByBackend[0]!;
    const webGlCaptures = stableByBackend[1]!;
    const stableCaptures = webGpuCaptures.map((capture, captureIndex) => {
      const webGlCapture = webGlCaptures[captureIndex];
      if (!webGlCapture || webGlCapture.artifacts.length !== capture.artifacts.length) {
        throw new Error(`missing WebGL2 oracle for ${String(capture.width)}px capture`);
      }
      if (capture.artifacts.length !== 2) {
        throw new Error(`missing WebGPU stable-ID artifacts for ${String(capture.width)}px`);
      }
      const objectData = capture.artifacts[0]!.data;
      const materialData = capture.artifacts[1]!.data;
      if (
        objectData.length !== materialData.length ||
        objectData.some((value, index) => value !== materialData[index])
      ) {
        throw new Error(
          `WebGPU object/material masks diverged for ${String(capture.width)}px`,
        );
      }
      const request = idRequests[captureIndex]!;
      return {
        artifacts: capture.artifacts.map((artifact, artifactIndex) => {
          const oracle = webGlCapture.artifacts[artifactIndex];
          if (
            !oracle ||
            oracle.kind !== artifact.kind ||
            oracle.data.length !== artifact.data.length
          ) {
            throw new Error(
              `invalid WebGL2 ${String(artifact.kind)} oracle for ` +
                `${String(capture.width)}px`,
            );
          }
          let parityDifferencePixels = 0;
          let flipXDifferencePixels = 0;
          let flipYDifferencePixels = 0;
          let rotate180DifferencePixels = 0;
          for (let y = 0; y < request.height; y += 1) {
            for (let x = 0; x < request.width; x += 1) {
              const pixel = y * request.width + x;
              const flipXPixel = y * request.width + (request.width - x - 1);
              const flipYPixel = (request.height - y - 1) * request.width + x;
              const rotate180Pixel =
                (request.height - y - 1) * request.width + (request.width - x - 1);
              if (artifact.data[pixel] !== oracle.data[pixel]) parityDifferencePixels += 1;
              if (artifact.data[pixel] !== oracle.data[flipXPixel]) {
                flipXDifferencePixels += 1;
              }
              if (artifact.data[pixel] !== oracle.data[flipYPixel]) {
                flipYDifferencePixels += 1;
              }
              if (artifact.data[pixel] !== oracle.data[rotate180Pixel]) {
                rotate180DifferencePixels += 1;
              }
            }
          }
          if (parityDifferencePixels !== 0) {
            throw new Error(
              `WebGPU/WebGL2 ${String(artifact.kind)} spatial parity failed for ` +
                `${request.width}px: direct=${parityDifferencePixels}, ` +
                `flipX=${flipXDifferencePixels}, flipY=${flipYDifferencePixels}, ` +
                `rotate180=${rotate180DifferencePixels}`,
            );
          }
          const foregroundStats = [...new Set(artifact.data)]
            .filter((id) => id > 0)
            .sort((left, right) => left - right)
            .map((id) => {
              let count = 0;
              let minX = request.width;
              let maxX = -1;
              let minY = request.height;
              let maxY = -1;
              let sumY = 0;
              for (let y = 0; y < request.height; y += 1) {
                for (let x = 0; x < request.width; x += 1) {
                  if (artifact.data[y * request.width + x] !== id) continue;
                  count += 1;
                  minX = Math.min(minX, x);
                  maxX = Math.max(maxX, x);
                  minY = Math.min(minY, y);
                  maxY = Math.max(maxY, y);
                  sumY += y;
                }
              }
              if (count === 0) {
                throw new Error(
                  `empty ${String(artifact.kind)} foreground ID ${id} for ${request.width}px`,
                );
              }
              return {
                centroidY: sumY / count,
                count,
                id,
                maxX,
                maxY,
                minX,
                minY,
              };
            });
          return {
            byteLength: artifact.byteLength,
            dataLength: artifact.data.length,
            foregroundStats,
            height: artifact.height,
            kind: artifact.kind,
            legend: artifact.legend,
            parityDifferencePixels,
            profile: artifact.profile,
            uniqueIds: [...new Set(artifact.data)].sort((a, b) => a - b),
            width: artifact.width,
          };
        }),
        height: capture.height,
        profile: capture.profile,
        width: capture.width,
      };
    });
    return { raster, stableCaptures };
  }, {
    alignedRasterRequest,
    canonicalDocumentJson,
    entryUrl,
    stableIdRequests,
    webGpuDiagnosticPrefix: STUDIO_3D_WEBGPU_DIAGNOSTIC_PREFIX,
    webGpuEngineInitializationTimeoutMs: BABYLON_STABLE_ID_ENGINE_INIT_TIMEOUT_MS,
  });

  const expectedRasterArtifacts = [
    {
      bytesPerElement: Uint8Array.BYTES_PER_ELEMENT,
      channels: 4,
      kind: "beauty",
      profile: STUDIO_BG3D_BEAUTY_RGBA8_PROFILE,
    },
    {
      bytesPerElement: Float32Array.BYTES_PER_ELEMENT,
      channels: 1,
      kind: "depth",
      profile: STUDIO_BG3D_DEPTH_FLOAT32_PROFILE,
    },
    {
      bytesPerElement: Uint8Array.BYTES_PER_ELEMENT,
      channels: 2,
      kind: "normal",
      profile: STUDIO_BG3D_NORMAL_PROFILE,
    },
  ] as const;
  assertCondition(
    result.raster.width === BABYLON_ALIGNED_RASTER_SMOKE_SIZE &&
      result.raster.height === BABYLON_ALIGNED_RASTER_SMOKE_SIZE,
    "unexpected aligned Babylon beauty/depth/normal dimensions",
  );
  assertCondition(
    result.raster.profile === "studio-bg3d-multi-artifact-v2",
    "unexpected aligned Babylon beauty/depth/normal profile",
  );
  assertCondition(
    result.raster.artifacts.length === expectedRasterArtifacts.length,
    "missing aligned Babylon beauty/depth/normal artifacts",
  );
  for (const [artifactIndex, expectedArtifact] of expectedRasterArtifacts.entries()) {
    const artifact = result.raster.artifacts[artifactIndex];
    const expectedValues =
      BABYLON_ALIGNED_RASTER_SMOKE_SIZE ** 2 * expectedArtifact.channels;
    assertCondition(
      artifact?.kind === expectedArtifact.kind &&
        artifact.profile === expectedArtifact.profile,
      `unexpected aligned ${expectedArtifact.kind} artifact`,
    );
    assertCondition(
      artifact.width === BABYLON_ALIGNED_RASTER_SMOKE_SIZE &&
        artifact.height === BABYLON_ALIGNED_RASTER_SMOKE_SIZE,
      `unexpected aligned ${expectedArtifact.kind} dimensions`,
    );
    assertCondition(
      artifact.dataLength === expectedValues &&
        artifact.byteLength === expectedValues * expectedArtifact.bytesPerElement,
      `unexpected aligned ${expectedArtifact.kind} readback length`,
    );
    assertCondition(
      artifact.variation && artifact.webGlVariation,
      `missing aligned ${expectedArtifact.kind} variation on WebGPU or WebGL2`,
    );
  }

  for (const [index, width] of BABYLON_STABLE_ID_PARITY_WIDTHS.entries()) {
    const capture = result.stableCaptures[index];
    assertCondition(
      capture,
      `missing ${width}px WebGPU/WebGL2 canonical stable-ID parity proof`,
    );
    assertCondition(capture.width === width, `unexpected ${width}px capture width`);
    assertCondition(
      capture.height === BABYLON_STABLE_ID_PARITY_HEIGHT,
      `unexpected ${width}px capture height`,
    );
    assertCondition(
      capture.profile === "studio-bg3d-multi-artifact-v2",
      `unexpected ${width}px artifact bundle profile`,
    );
    assertCondition(capture.artifacts.length === 2, `missing ${width}px stable-ID artifacts`);

    const expected = [
      {
        kind: "object-id",
        legend: [
          {
            label: "Babylon diagnostic lower box",
            stableId: "obj/babylon-diagnostic-lower",
          },
          {
            label: "Babylon diagnostic upper box",
            stableId: "obj/babylon-diagnostic-upper",
          },
        ],
      },
      {
        kind: "material-id",
        legend: [
          {
            label: "Babylon diagnostic lower box · 기본 재질",
            stableId: "mat/babylon-diagnostic-lower/primitive",
          },
          {
            label: "Babylon diagnostic upper box · 기본 재질",
            stableId: "mat/babylon-diagnostic-upper/primitive",
          },
        ],
      },
    ] as const;
    for (const [artifactIndex, expectedArtifact] of expected.entries()) {
      const artifact = capture.artifacts[artifactIndex];
      assertCondition(
        artifact?.kind === expectedArtifact.kind,
        `unexpected ${width}px artifact order`,
      );
      assertCondition(
        artifact.profile === STUDIO_BG3D_STABLE_ID_PROFILE,
        `unexpected ${width}px ${expectedArtifact.kind} profile`,
      );
      assertCondition(
        artifact.width === width &&
          artifact.height === BABYLON_STABLE_ID_PARITY_HEIGHT,
        `unexpected ${width}px ${expectedArtifact.kind} dimensions`,
      );
      const expectedPixels = width * BABYLON_STABLE_ID_PARITY_HEIGHT;
      assertCondition(
        artifact.dataLength === expectedPixels &&
          artifact.byteLength === expectedPixels * Uint32Array.BYTES_PER_ELEMENT,
        `unexpected ${width}px ${expectedArtifact.kind} compact readback length`,
      );
      assertCondition(
        artifact.uniqueIds.length === 3 &&
          artifact.uniqueIds[0] === 0 &&
          artifact.uniqueIds[1] === 1 &&
          artifact.uniqueIds[2] === 2,
        `unexpected ${width}px ${expectedArtifact.kind} IDs: ` +
          JSON.stringify(artifact.uniqueIds),
      );
      const legend = artifact.legend;
      assertCondition(
        Array.isArray(legend),
        `unexpected ${width}px ${expectedArtifact.kind} legend type`,
      );
      assertCondition(
        legend.length === expectedArtifact.legend.length &&
          expectedArtifact.legend.every((entry, legendIndex) =>
            legend[legendIndex]?.id === legendIndex + 1 &&
            legend[legendIndex]?.stableId === entry.stableId &&
            legend[legendIndex]?.label === entry.label
          ),
        `unexpected ${width}px ${expectedArtifact.kind} legend`,
      );
      const lower = artifact.foregroundStats.find((entry) => entry.id === 1);
      const upper = artifact.foregroundStats.find((entry) => entry.id === 2);
      assertCondition(
        lower && upper && upper.centroidY < lower.centroidY,
        `non-canonical ${width}px ${expectedArtifact.kind} row orientation: ` +
          JSON.stringify(artifact.foregroundStats),
      );
    }
  }

  console.log(
    `[verify-studio-3d-console] Babylon WebGPU/WebGL2 aligned ` +
      `beauty/depth/normal PASS ${BABYLON_ALIGNED_RASTER_SMOKE_SIZE}x` +
      `${BABYLON_ALIGNED_RASTER_SMOKE_SIZE}`,
  );
  console.log(
    `[verify-studio-3d-console] Babylon WebGPU/WebGL2 canonical top-down ` +
      `stable-ID parity PASS ${BABYLON_STABLE_ID_PARITY_WIDTHS.join("/")}x` +
      `${BABYLON_STABLE_ID_PARITY_HEIGHT}`,
  );
}
