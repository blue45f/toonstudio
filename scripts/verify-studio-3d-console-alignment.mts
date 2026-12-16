import { type Page } from "playwright";

import { STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-lt-render-worker-protocol";

import { resolveStudioProductionThreeExports, readStudioProductionThreeModuleUrls } from "./lib/studio-production-three-exports.mjs";
import { findProductionAssetFile, type MagicLayerAlignmentProofScenario, findBabylonSpecialistEntryFile, createMagicLayerAlignmentProofScenarios } from "./verify-studio-3d-console-assets.mts";
import { createProofTools, type ProductionLtColorLayer } from "./verify-studio-3d-console-proof-tools.mts";
import { assertCondition, THREE_MODULE_FILE_PATTERN, previewDist, STUDIO_BG3D_LT_RENDER_WORKER_FILE_PATTERN, MAGIC_ALIGNMENT_SELECTED_STABLE_ID, STUDIO_BG3D_MAGIC_PROOF_ENTRY_FILE_PATTERN, THREE_WEBGL_CAPTURE_FILE_PATTERN, MAGIC_ALIGNMENT_VIEWPORT, STUDIO_3D_WEBGPU_DIAGNOSTIC_PREFIX } from "./verify-studio-3d-console-runtime.mts";

export async function runMagicLayerProductionAlignmentProof(
  page: Page,
  rootUrl: string,
): Promise<void> {
  // This proof runs in a fresh Chromium process instead of inheriting navigation and GPU state
  // from the Babylon artifact proof. Establish a same-origin document before dynamic imports.
  await page.goto(rootUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
  const graphicsSupport = await page.evaluate(() => {
    const probeCanvas = document.createElement("canvas");
    const webgl2 = probeCanvas.getContext("webgl2");
    const supported = Boolean(webgl2);
    webgl2?.getExtension("WEBGL_lose_context")?.loseContext();
    return { webgl2: supported };
  });
  assertCondition(
    graphicsSupport.webgl2,
    "WebGL2 is unavailable for the Magic Layer production alignment proof",
  );
  const assetUrl = (file: string) => new URL(`assets/${file}`, rootUrl).href;
  // `tsx` preserves local helper names with esbuild's `__name` shim, while Playwright serializes
  // only this callback. Install the same verifier-only no-op used by the other browser harnesses.
  await page.evaluate("globalThis.__name ??= (target) => target");
  const threeExports = await page.evaluate(resolveStudioProductionThreeExports, {
    moduleUrls: readStudioProductionThreeModuleUrls(assetUrl(findProductionAssetFile(THREE_MODULE_FILE_PATTERN, "Three production module")), previewDist),
    scenePrimitives: true,
  } satisfies Parameters<typeof resolveStudioProductionThreeExports>[0]);
  assertCondition(threeExports.scenePrimitives, "프로덕션 Three 장면 생성자를 찾지 못했습니다.");
  const productionConstructors = { ...threeExports, ...threeExports.scenePrimitives };
  console.log(`[verify-studio-3d-console] Magic production Three exports ${JSON.stringify(productionConstructors)}`);
  // Both callbacks execute in the same page realm; Playwright cannot serialize closures.
  const tools = await page.evaluateHandle(createProofTools, {
    ltWorkerProtocolVersion: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
    ltWorkerUrl: assetUrl(findProductionAssetFile(
      STUDIO_BG3D_LT_RENDER_WORKER_FILE_PATTERN,
      "Studio LT render Worker",
    )),
  });
  const result = await page.evaluate(async ({
    babylonEntryUrl,
    expectedStableId,
    productionProofEntryUrl,
    tools,
    scenarios,
    threeCaptureUrl,
    productionConstructors,
    viewport,
    webGpuDiagnosticPrefix,
  }) => {
    type ProductionProofEntry = {
      readonly applyStudioBg3dCaptureFrameViewOffset?: (
        camera: import("three").Camera,
        frame: MagicLayerAlignmentProofScenario["frame"],
        sourceViewport: { readonly height: number; readonly width: number },
      ) => (() => void) | null;
      readonly encodeStudioBg3dLtLayers?: (
        layers: readonly ProductionLtColorLayer[],
      ) => {
        readonly compositePngDataUrl: string;
        readonly layers: readonly {
          readonly height: number;
          readonly pngDataUrl: string;
          readonly role: string;
          readonly width: number;
        }[];
      };
      readonly captureStudioBg3dMagicObjectIds?: typeof import("../apps/web/src/domains/creator/bg3d/studio-bg3d-magic-object-id-capture"
      ).captureStudioBg3dMagicObjectIds;
      readonly createStudioBg3dRuntimeSnapshot?: typeof import("../apps/web/src/domains/creator/bg3d/studio-bg3d-runtime-adapter"
      ).createStudioBg3dRuntimeSnapshot;
    };

    const threeCaptureModule = await import(threeCaptureUrl) as Pick<
      typeof import("../apps/web/src/domains/creator/bg3d/studio-bg3d-three-webgl-capture"),
      "createStudioBg3dThreeWebglCaptureAdapter"
    >;
    const productionProofEntry =
      await import(productionProofEntryUrl) as ProductionProofEntry;
    const babylonEntry = await import(babylonEntryUrl) as Pick<
      typeof import("../apps/web/src/domains/creator/bg3d/studio-bg3d-babylon-specialist-entry"),
      "createStudioBg3dBabylonSpecialist"
    >;
    if (
      typeof threeCaptureModule.createStudioBg3dThreeWebglCaptureAdapter !== "function" ||
      typeof productionProofEntry.applyStudioBg3dCaptureFrameViewOffset !== "function" ||
      typeof productionProofEntry.encodeStudioBg3dLtLayers !== "function" ||
      typeof productionProofEntry.captureStudioBg3dMagicObjectIds !== "function" ||
      typeof productionProofEntry.createStudioBg3dRuntimeSnapshot !== "function" ||
      typeof babylonEntry.createStudioBg3dBabylonSpecialist !== "function"
    ) {
      throw new Error("Magic alignment production entries are malformed");
    }

    const WebGLRenderer = (await import(productionConstructors.WebGLRenderer.moduleUrl))[productionConstructors.WebGLRenderer.exportName] as typeof import("three").WebGLRenderer;
    const Scene = (await import(productionConstructors.Scene.moduleUrl))[productionConstructors.Scene.exportName] as typeof import("three").Scene;
    const PerspectiveCamera = (await import(productionConstructors.PerspectiveCamera.moduleUrl))[productionConstructors.PerspectiveCamera.exportName] as typeof import("three").PerspectiveCamera;
    const BoxGeometry = (await import(productionConstructors.BoxGeometry.moduleUrl))[productionConstructors.BoxGeometry.exportName] as typeof import("three").BoxGeometry;
    const MeshBasicMaterial = (await import(productionConstructors.MeshBasicMaterial.moduleUrl))[productionConstructors.MeshBasicMaterial.exportName] as typeof import("three").MeshBasicMaterial;
    const Mesh = (await import(productionConstructors.Mesh.moduleUrl))[productionConstructors.Mesh.exportName] as typeof import("three").Mesh;

    const { statsForMask, intersectionOverUnion, renderLtColorInProductionWorker, decodePngDataUrl,
      countAlphaDifferences, errorChain } = tools;
    const summaries = [];
    for (const [scenarioIndex, scenario] of scenarios.entries()) {
        const parsed = JSON.parse(scenario.threeCanonicalDocumentJson) as {
          readonly camera: {
            readonly fovDegrees: number;
            readonly nearClip: number;
            readonly position: readonly [number, number, number];
            readonly target: readonly [number, number, number];
            readonly up: readonly [number, number, number];
            readonly zoom: number;
          };
          readonly nodes: readonly [{
            readonly color: string;
            readonly id: string;
            readonly transform: {
              readonly position: readonly [number, number, number];
              readonly rotation: readonly [number, number, number];
              readonly scale: readonly [number, number, number];
            };
          }];
        };
        const node = parsed.nodes[0];
        if (!node || node.id !== expectedStableId.slice(4)) {
          throw new Error(`[${scenario.id}] canonical asymmetric node is missing`);
        }

        const threeCanvas = document.createElement("canvas");
        threeCanvas.width = viewport.width;
        threeCanvas.height = viewport.height;
        threeCanvas.style.cssText =
          "position:fixed;left:-10000px;top:-10000px;width:1px;height:1px;pointer-events:none";
        document.body.append(threeCanvas);
        const renderer = new WebGLRenderer({
          alpha: true,
          antialias: true,
          canvas: threeCanvas,
          failIfMajorPerformanceCaveat: false,
          powerPreference: "high-performance",
          premultipliedAlpha: false,
          preserveDrawingBuffer: false,
        });
        renderer.setPixelRatio(1);
        renderer.setSize(viewport.width, viewport.height, false);
        const scene = new Scene();
        const camera = new PerspectiveCamera(
          parsed.camera.fovDegrees,
          viewport.width / viewport.height,
          parsed.camera.nearClip,
          200,
        );
        camera.position.set(...parsed.camera.position);
        camera.up.set(...parsed.camera.up);
        camera.zoom = parsed.camera.zoom;
        camera.lookAt(...parsed.camera.target);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        const geometry = new BoxGeometry(1, 1, 1);
        const material = new MeshBasicMaterial({ color: node.color });
        const mesh = new Mesh(geometry, material);
        if (!("isWebGLRenderer" in renderer) || renderer.isWebGLRenderer !== true || camera.isPerspectiveCamera !== true || scene.isScene !== true
          || geometry.type !== "BoxGeometry" || material.isMeshBasicMaterial !== true || mesh.isMesh !== true) {
          throw new Error("프로덕션 Three 장면 생성자 브랜드가 일치하지 않습니다.");
        }
        mesh.position.set(...node.transform.position);
        mesh.rotation.set(...node.transform.rotation);
        mesh.scale.set(...node.transform.scale);
        scene.add(mesh);
        scene.updateMatrixWorld(true);

        let threeRgba: Uint8Array | Uint8ClampedArray;
        let releaseCaptureFrameViewOffset: (() => void) | null = null;
        let viewOffsetApplied: boolean;
        try {
          const adapter =
            threeCaptureModule.createStudioBg3dThreeWebglCaptureAdapter({
              camera,
              renderer,
              scene,
            });
          const sourceSize = adapter.getSourceSize();
          if (
            sourceSize.width !== viewport.width ||
            sourceSize.height !== viewport.height
          ) {
            throw new Error(
              `[${scenario.id}] Three source viewport changed: ` +
                `${sourceSize.width}x${sourceSize.height}`,
            );
          }
          releaseCaptureFrameViewOffset =
            productionProofEntry.applyStudioBg3dCaptureFrameViewOffset(
              camera,
              scenario.frame,
              viewport,
            );
          if (!releaseCaptureFrameViewOffset) {
            throw new Error(`[${scenario.id}] shipped capture-frame wrapper rejected the crop`);
          }
          viewOffsetApplied = Boolean(camera.view?.enabled);
          if (
            (scenario.fit === "exact" && viewOffsetApplied) ||
            (scenario.fit !== "exact" && !viewOffsetApplied)
          ) {
            throw new Error(
              `[${scenario.id}] shipped capture-frame wrapper took the wrong path`,
            );
          }
          const capture = await adapter.capture({
            width: scenario.width,
            height: scenario.height,
            background: { alpha: 0, color: "#ffffff" },
            includeDepth: false,
          });
          threeRgba = capture.rgba;
        } finally {
          try {
            releaseCaptureFrameViewOffset?.();
          } finally {
            scene.remove(mesh);
            geometry.dispose();
            material.dispose();
            renderer.dispose();
            threeCanvas.remove();
          }
        }
        if (camera.view?.enabled) {
          throw new Error(`[${scenario.id}] shipped capture-frame wrapper did not restore view`);
        }

        let capturedAlphaPixels = 0;
        for (let offset = 0; offset < threeRgba.length; offset += 4) {
          if (threeRgba[offset + 3]! > 0) capturedAlphaPixels += 1;
        }
        if (capturedAlphaPixels === 0) {
          throw new Error(
            `[${scenario.id}] production Three capture is empty before the LT Worker`,
          );
        }

        const ltColorLayer = await renderLtColorInProductionWorker(
          threeRgba,
          scenario.width,
          scenario.height,
          scenarioIndex + 1,
        );
        const encoded = productionProofEntry.encodeStudioBg3dLtLayers([
          ltColorLayer,
        ]);
        const encodedColorLayer = encoded.layers.find((layer) => layer.role === "color");
        if (
          !encodedColorLayer ||
          encoded.layers.length !== 1 ||
          encodedColorLayer.width !== scenario.width ||
          encodedColorLayer.height !== scenario.height
        ) {
          throw new Error(`[${scenario.id}] shipped LT PNG encoder returned malformed layers`);
        }
        const [decodedColorRgba, decodedCompositeRgba] = await Promise.all([
          decodePngDataUrl(
            encodedColorLayer.pngDataUrl,
            scenario.width,
            scenario.height,
            `[${scenario.id}] encoded LT color layer`,
          ),
          decodePngDataUrl(
            encoded.compositePngDataUrl,
            scenario.width,
            scenario.height,
            `[${scenario.id}] encoded LT composite`,
          ),
        ]);
        const workerToPngAlphaDifferences =
          countAlphaDifferences(ltColorLayer.data, decodedColorRgba);
        const layerToCompositeAlphaDifferences =
          countAlphaDifferences(decodedColorRgba, decodedCompositeRgba);
        if (
          workerToPngAlphaDifferences !== 0 ||
          layerToCompositeAlphaDifferences !== 0
        ) {
          throw new Error(
            `[${scenario.id}] shipped LT Worker/PNG alpha changed: ` +
              `worker-to-layer=${workerToPngAlphaDifferences}, ` +
              `layer-to-composite=${layerToCompositeAlphaDifferences}`,
          );
        }
        let visibleColorPixels = 0;
        const threeMask = new Uint8Array(scenario.width * scenario.height);
        for (let pixel = 0; pixel < threeMask.length; pixel += 1) {
          const byteIndex = pixel * 4;
          const alpha = decodedColorRgba[byteIndex + 3]!;
          // Compare the decoded shipped PNG, not adapter readback. Row flip, crop, Worker and
          // encoder regressions consequently change the mask being admitted below.
          threeMask[pixel] = alpha >= 32 ? 1 : 0;
          if (
            alpha >= 32 &&
            (
              decodedColorRgba[byteIndex]! > 8 ||
              decodedColorRgba[byteIndex + 1]! > 8 ||
              decodedColorRgba[byteIndex + 2]! > 8
            )
          ) {
            visibleColorPixels += 1;
          }
        }
        if (visibleColorPixels === 0) {
          throw new Error(`[${scenario.id}] decoded LT color PNG has no visible RGB`);
        }

        const controller = new AbortController();
        const canonicalDocument = JSON.parse(
          scenario.babylonCanonicalDocumentJson,
        ) as import("../apps/web/src/domains/creator/bg3d/studio-bg3d-scene-document"
        ).StudioBg3dSceneDocument;
        const trustedSnapshot = productionProofEntry.createStudioBg3dRuntimeSnapshot(
          canonicalDocument,
          new Map(),
        );
        type MagicBackend = import("../apps/web/src/domains/creator/bg3d/studio-bg3d-magic-object-id-capture"
        ).StudioBg3dMagicBabylonBackend;
        type MagicCapture = import("../apps/web/src/domains/creator/bg3d/studio-bg3d-magic-object-id-capture"
        ).StudioBg3dMagicObjectIdCaptureResult;

        // Exercise the shipped Magic coordinator, not a specialist runtime shortcut. WebGPU and
        // WebGL2 are independent, explicitly selected jobs: neither capture may create, attempt, or
        // report the other backend.
        async function captureObjectIdsForBackend(
          backend: MagicBackend,
        ): Promise<MagicCapture> {
          const ownedBabylonCanvases: HTMLCanvasElement[] = [];
          const createdBackends: MagicBackend[] = [];
          try {
            const capture = await productionProofEntry.captureStudioBg3dMagicObjectIds!({
              snapshot: trustedSnapshot,
              width: scenario.width,
              height: scenario.height,
              jobId: `magic-production-alignment-${scenario.id}-${backend}`,
              backends: [backend],
              createCanvas: () => {
                const canvas = document.createElement("canvas");
                ownedBabylonCanvases.push(canvas);
                return canvas;
              },
              createRuntime: ({ backend: createdBackend, canvas, capabilities, settings }) => {
                createdBackends.push(createdBackend);
                if (!(canvas instanceof HTMLCanvasElement)) {
                  throw new Error("Magic proof received a non-DOM canvas");
                }
                if (createdBackend !== backend) {
                  throw new Error(
                    `Magic ${backend} proof attempted the ${createdBackend} runtime`,
                  );
                }
                return babylonEntry.createStudioBg3dBabylonSpecialist({
                  backend: createdBackend,
                  canvas,
                  capabilities,
                  onDiagnostic: createdBackend === "webgpu"
                    ? (diagnostic) => {
                        console.warn(
                          `${webGpuDiagnosticPrefix}${JSON.stringify(diagnostic)}`,
                        );
                      }
                    : undefined,
                  settings,
                });
              },
              signal: controller.signal,
            });
            const expectedRuntimeId = backend === "webgpu"
              ? "babylon-webgpu-lab"
              : "babylon-webgl-lab";
            if (
              capture.backend !== backend ||
              createdBackends.length !== 1 ||
              createdBackends[0] !== backend ||
              capture.attempts.length !== 1 ||
              capture.attempts[0]?.runtimeId !== expectedRuntimeId ||
              capture.attempts[0]?.outcome !== "succeeded" ||
              capture.width !== scenario.width ||
              capture.height !== scenario.height ||
              capture.objectIds.length !== scenario.width * scenario.height
            ) {
              throw new Error(
                `[${scenario.id}] malformed product Magic ${backend} capture receipt`,
              );
            }
            return capture;
          } catch (cause) {
            // Playwright transports only the outer Error reliably. Serialize bounded atomic attempt
            // receipts here so a WebGPU device loss remains retryable without starting WebGL2.
            throw new Error(
              `[${scenario.id}] product Magic ${backend} object-ID capture failed: ` +
                `${errorChain(cause)}`,
              { cause },
            );
          } finally {
            for (const canvas of ownedBabylonCanvases) canvas.remove();
          }
        }

        if (scenarioIndex === 0) {
          const failedRuntimeCreations: MagicBackend[] = [];
          let selectedWebGpuRejected = false;
          try {
            await productionProofEntry.captureStudioBg3dMagicObjectIds!({
              snapshot: trustedSnapshot,
              width: 1,
              height: 1,
              jobId: "magic-production-fail-closed-webgpu",
              backends: ["webgpu"],
              createCanvas: () => document.createElement("canvas"),
              createRuntime: ({ backend }) => {
                failedRuntimeCreations.push(backend);
                throw Object.assign(new Error("injected selected WebGPU initialization failure"), {
                  code: "engine-init-failed",
                });
              },
              signal: controller.signal,
            });
          } catch {
            selectedWebGpuRejected = true;
          }
          if (
            !selectedWebGpuRejected ||
            failedRuntimeCreations.length !== 1 ||
            failedRuntimeCreations[0] !== "webgpu" ||
            failedRuntimeCreations.includes("webgl2")
          ) {
            throw new Error(
              "product Magic WebGPU failure invoked WebGL2 instead of failing closed",
            );
          }
        }

        const webGpuObjectIdCapture = await captureObjectIdsForBackend("webgpu");
        const webGlObjectIdCapture = await captureObjectIdsForBackend("webgl2");
        const webGlLegendEntry = webGlObjectIdCapture.legend.find(
          (entry) => entry.stableId === expectedStableId,
        );
        if (!webGlLegendEntry) {
          throw new Error(
            `[${scenario.id}] selected stable ID is absent from the explicit WebGL2 legend`,
          );
        }
        const webGlSelectedPixelCount = webGlObjectIdCapture.objectIds.reduce(
          (count, value) => count + (value === webGlLegendEntry.id ? 1 : 0),
          0,
        );
        if (webGlSelectedPixelCount === 0) {
          throw new Error(
            `[${scenario.id}] explicit WebGL2 object-ID capture is empty`,
          );
        }

        const legendEntry = webGpuObjectIdCapture.legend.find(
          (entry) => entry.stableId === expectedStableId,
        );
        if (!legendEntry) {
          throw new Error(
            `[${scenario.id}] selected stable ID is absent from the Babylon legend`,
          );
        }
        const selectedObjectId = legendEntry.id;
        const babylonMask = Uint8Array.from(
          webGpuObjectIdCapture.objectIds,
          (value) => value === selectedObjectId ? 1 : 0,
        );
        const three = statsForMask(
          threeMask,
          scenario.width,
          scenario.height,
          `[${scenario.id}] Three LT color`,
        );
        const babylon = statsForMask(
          babylonMask,
          scenario.width,
          scenario.height,
          `[${scenario.id}] Babylon object-ID`,
        );
        const iou = {
          direct: intersectionOverUnion(
            threeMask,
            babylonMask,
            scenario.width,
            scenario.height,
            "direct",
          ),
          flipX: intersectionOverUnion(
            threeMask,
            babylonMask,
            scenario.width,
            scenario.height,
            "flip-x",
          ),
          flipY: intersectionOverUnion(
            threeMask,
            babylonMask,
            scenario.width,
            scenario.height,
            "flip-y",
          ),
          rotate180: intersectionOverUnion(
            threeMask,
            babylonMask,
            scenario.width,
            scenario.height,
            "rotate-180",
          ),
        };
        const edgeTolerance = Math.max(
          3,
          Math.ceil(Math.max(scenario.width, scenario.height) * 0.0125),
        );
        const centroidTolerance = edgeTolerance;
        const bboxDelta = {
          maxX: Math.abs(three.bbox.maxX - babylon.bbox.maxX),
          maxY: Math.abs(three.bbox.maxY - babylon.bbox.maxY),
          minX: Math.abs(three.bbox.minX - babylon.bbox.minX),
          minY: Math.abs(three.bbox.minY - babylon.bbox.minY),
        };
        const centroidDelta = {
          x: Math.abs(three.centroidX - babylon.centroidX),
          y: Math.abs(three.centroidY - babylon.centroidY),
        };
        const directionTolerance = Math.max(2, edgeTolerance / 2);
        const directionMatches =
          (
            Math.abs(three.directionX) <= directionTolerance ||
            Math.abs(babylon.directionX) <= directionTolerance ||
            Math.sign(three.directionX) === Math.sign(babylon.directionX)
          ) &&
          (
            Math.abs(three.directionY) <= directionTolerance ||
            Math.abs(babylon.directionY) <= directionTolerance ||
            Math.sign(three.directionY) === Math.sign(babylon.directionY)
          );
        const areaRatio = three.count / babylon.count;
        const pixelCount = scenario.width * scenario.height;
        const coverage = {
          babylon: babylon.count / pixelCount,
          three: three.count / pixelCount,
        };
        const bestMirroredIou = Math.max(iou.flipX, iou.flipY, iou.rotate180);
        const bboxMatches = Object.values(bboxDelta)
          .every((delta) => delta <= edgeTolerance);
        const centroidMatches =
          centroidDelta.x <= centroidTolerance &&
          centroidDelta.y <= centroidTolerance;
        const silhouetteMatches =
          iou.direct >= 0.88 &&
          areaRatio >= 0.85 &&
          areaRatio <= 1.15;
        const nonTrivialSilhouettes =
          coverage.three >= 0.0025 &&
          coverage.three <= 0.8 &&
          coverage.babylon >= 0.0025 &&
          coverage.babylon <= 0.8 &&
          Math.hypot(three.directionX, three.directionY) >= 1 &&
          Math.hypot(babylon.directionX, babylon.directionY) >= 1;
        const orientationIsDiscriminating =
          iou.direct >= bestMirroredIou + 0.01;
        const diagnostics = {
          areaRatio,
          babylon,
          bestMirroredIou,
          bboxDelta,
          centroidDelta,
          coverage,
          edgeTolerance,
          iou,
          three,
          viewOffsetApplied,
          workerToPngAlphaDifferences,
        };
        const passed =
          bboxMatches &&
          centroidMatches &&
          directionMatches &&
          silhouetteMatches &&
          nonTrivialSilhouettes &&
          orientationIsDiscriminating;
        summaries.push({
          areaRatio,
          bboxDelta,
          centroidDelta,
          coverage,
          diagnostics,
          fit: scenario.fit,
          height: scenario.height,
          id: scenario.id,
          iou,
          passed,
          pngBase64Length: encodedColorLayer.pngDataUrl.length,
          viewOffsetApplied,
          width: scenario.width,
          workerToPngAlphaDifferences,
        });
    }
    return summaries;
  }, {
    babylonEntryUrl: assetUrl(findBabylonSpecialistEntryFile()),
    expectedStableId: MAGIC_ALIGNMENT_SELECTED_STABLE_ID,
    productionProofEntryUrl: assetUrl(findProductionAssetFile(
      STUDIO_BG3D_MAGIC_PROOF_ENTRY_FILE_PATTERN,
      "Studio Magic production proof entry",
    )),
    tools,
    scenarios: createMagicLayerAlignmentProofScenarios(),
    threeCaptureUrl: assetUrl(findProductionAssetFile(
      THREE_WEBGL_CAPTURE_FILE_PATTERN,
      "Three WebGL capture entry",
    )),
    productionConstructors,
    viewport: MAGIC_ALIGNMENT_VIEWPORT,
    webGpuDiagnosticPrefix: STUDIO_3D_WEBGPU_DIAGNOSTIC_PREFIX,
  });

  await tools.dispose();
  const expectedScenarios = createMagicLayerAlignmentProofScenarios();
  assertCondition(
    result.length === expectedScenarios.length,
    `Magic alignment returned ${result.length}/${expectedScenarios.length} scenarios`,
  );
  for (const [index, expected] of expectedScenarios.entries()) {
    const actual = result[index];
    assertCondition(
      actual &&
        actual.id === expected.id &&
        actual.fit === expected.fit &&
        actual.width === expected.width &&
        actual.height === expected.height,
      `Magic alignment scenario order/dimensions changed at ${expected.id}`,
    );
    console.log(
      `[verify-studio-3d-console] Magic alignment ${actual.id}/${actual.fit} ` +
        `${actual.width}x${actual.height} ${actual.passed ? "PASS" : "FAIL"} ` +
        `IoU=${actual.iou.direct.toFixed(4)} area=${actual.areaRatio.toFixed(4)} ` +
        `coverage=${actual.coverage.three.toFixed(4)}/` +
        `${actual.coverage.babylon.toFixed(4)} ` +
        `bbox=${JSON.stringify(actual.diagnostics.three.bbox)}/` +
        `${JSON.stringify(actual.diagnostics.babylon.bbox)} ` +
        `bboxΔ=${JSON.stringify(actual.bboxDelta)} ` +
        `centroidΔ=(${actual.centroidDelta.x.toFixed(2)},` +
        `${actual.centroidDelta.y.toFixed(2)}) ` +
        `viewOffset=${actual.viewOffsetApplied ? "applied" : "exact/no-op"} ` +
        `worker-to-png-alpha-delta=${actual.workerToPngAlphaDifferences} ` +
        `png=${actual.pngBase64Length}chars`,
    );
  }
  const failed = result.find((scenario) => !scenario.passed);
  assertCondition(
    !failed,
    `[${failed?.id} ${failed?.fit} ${failed?.width}x${failed?.height}] ` +
      `Three LT/Babylon Magic silhouette alignment failed: ` +
      JSON.stringify(failed?.diagnostics),
  );
}
