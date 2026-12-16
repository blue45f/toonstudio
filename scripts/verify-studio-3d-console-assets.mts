import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";

import { resolveStudioBg3dCaptureFrame, resolveStudioBg3dCaptureFrameCameraSettings } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-capture-frame-geometry";
import { normalizeStudioBg3dSceneDocument, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, serializeStudioBg3dSceneDocument } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-scene-document";

import { MAGIC_ALIGNMENT_SELECTED_NODE_ID, MAGIC_ALIGNMENT_VIEWPORT, assertCondition, previewDist, BABYLON_SPECIALIST_ENTRY_FILE_PATTERN, type StudioVrmChromaMetrics, STUDIO_VRM_COLOR_MIN_RATIO, STUDIO_VRM_MANNEQUIN_MAX_RATIO, OPTIONAL_STATIC_PREVIEW_API_PATHS, EXPECTED_R3F_VERSION, EXPECTED_THREE_VERSION } from "./verify-studio-3d-console-runtime.mts";

export interface MagicLayerAlignmentProofScenario {
  readonly babylonCanonicalDocumentJson: string;
  readonly fit: "exact" | "letterbox" | "pillarbox";
  readonly frame: NonNullable<ReturnType<typeof resolveStudioBg3dCaptureFrame>>;
  readonly height: number;
  readonly id: "exact" | "letterbox" | "pillarbox";
  readonly threeCanonicalDocumentJson: string;
  readonly width: number;
}

export function createMagicLayerAlignmentProofScenarios():
  readonly MagicLayerAlignmentProofScenario[] {
  const baseDocument = normalizeStudioBg3dSceneDocument({
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    background: {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background,
      mode: "transparent",
      color: "#ffffff",
      skyPresetId: "blank",
    },
    render: {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.render,
      shadows: false,
    },
    nodes: [{
      id: MAGIC_ALIGNMENT_SELECTED_NODE_ID,
      name: "Magic alignment asymmetric box",
      kind: "primitive",
      primitiveKind: "box",
      color: "#f97316",
      transform: {
        // An off-centre, non-uniform, three-axis rotation makes X/Y mirroring and crop drift
        // visible in both the silhouette centroid and its projected bounding box.
        position: [0.72, 1.12, -0.32],
        rotation: [0.43, -0.61, 0.29],
        scale: [1.74, 0.68, 1.06],
      },
      parentId: null,
      visible: true,
      locked: false,
      castsShadow: false,
      receivesShadow: false,
    }],
  });
  const definitions = [
    { id: "exact", aspectRatio: MAGIC_ALIGNMENT_VIEWPORT.width /
      MAGIC_ALIGNMENT_VIEWPORT.height, expectedFit: "exact" },
    { id: "pillarbox", aspectRatio: 1, expectedFit: "pillarbox" },
    { id: "letterbox", aspectRatio: 4, expectedFit: "letterbox" },
  ] as const;

  return Object.freeze(definitions.map(({ aspectRatio, expectedFit, id }) => {
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: MAGIC_ALIGNMENT_VIEWPORT.width,
      viewportHeight: MAGIC_ALIGNMENT_VIEWPORT.height,
      aspectRatio,
    });
    assertCondition(frame, `could not resolve the ${id} Magic alignment frame`);
    assertCondition(
      frame.fit === expectedFit,
      `unexpected ${id} Magic alignment frame fit: ${frame.fit}`,
    );
    const width = Math.round(frame.width);
    const height = Math.round(frame.height);
    assertCondition(
      Math.abs(width / height - frame.aspectRatio) <= 1e-9,
      `the ${id} Magic alignment frame is not integer-exact`,
    );
    const threeDocument = normalizeStudioBg3dSceneDocument({
      ...baseDocument,
      output: {
        ...baseDocument.output,
        exportAspectRatio: aspectRatio,
      },
    });
    const babylonDocument = normalizeStudioBg3dSceneDocument({
      ...threeDocument,
      camera: resolveStudioBg3dCaptureFrameCameraSettings(
        threeDocument.camera,
        frame,
      ),
    });
    const threeCanonicalDocumentJson =
      serializeStudioBg3dSceneDocument(threeDocument);
    const babylonCanonicalDocumentJson =
      serializeStudioBg3dSceneDocument(babylonDocument);
    assertCondition(
      threeCanonicalDocumentJson && babylonCanonicalDocumentJson,
      `could not serialize the ${id} Magic alignment documents`,
    );
    return Object.freeze({
      babylonCanonicalDocumentJson,
      fit: frame.fit,
      frame,
      height,
      id,
      threeCanonicalDocumentJson,
      width,
    });
  }));
}

export function findProductionAssetFile(pattern: RegExp, label: string): string {
  const assetsDirectory = join(previewDist, "assets");
  const entries = readdirSync(assetsDirectory).filter((name) => pattern.test(name));
  assertCondition(entries.length === 1, `expected one ${label}, found ${entries.length}`);
  return entries[0]!;
}

export function findBabylonSpecialistEntryFile(): string {
  return findProductionAssetFile(
    BABYLON_SPECIALIST_ENTRY_FILE_PATTERN,
    "Babylon specialist entry",
  );
}

export function collectStudioVrmMannequinChromaFailures(
  baseline: StudioVrmChromaMetrics,
  mannequin: StudioVrmChromaMetrics,
  restored: StudioVrmChromaMetrics,
): readonly string[] {
  const failures: string[] = [];
  if (baseline.pixelCount <= 0 || baseline.ratio < STUDIO_VRM_COLOR_MIN_RATIO) {
    failures.push(
      `the VRM color fixture is not demonstrably colored (${baseline.ratio.toFixed(4)})`,
    );
  }
  if (mannequin.pixelCount <= 0 || mannequin.ratio > STUDIO_VRM_MANNEQUIN_MAX_RATIO) {
    failures.push(
      `the mannequin frame did not become neutral (${mannequin.ratio.toFixed(4)})`,
    );
  }
  if (restored.pixelCount <= 0 || restored.ratio < STUDIO_VRM_COLOR_MIN_RATIO) {
    failures.push(
      `the VRM frame stayed grayscale after mannequin mode was disabled (${restored.ratio.toFixed(4)})`,
    );
  }
  if (
    baseline.ratio >= STUDIO_VRM_COLOR_MIN_RATIO
    && restored.ratio < baseline.ratio * 0.65
  ) {
    failures.push(
      `the restored VRM frame retained less than 65% of its baseline chroma ` +
        `(${restored.ratio.toFixed(4)} vs ${baseline.ratio.toFixed(4)})`,
    );
  }
  return failures;
}


export function isExpectedStaticPreviewApiMessage(message: string): boolean {
  return OPTIONAL_STATIC_PREVIEW_API_PATHS.some((path) => message.includes(path));
}

export function isExpectedStaticPreviewSocketIoHandshakeClose(
  message: string,
  studioUrl: string,
): boolean {
  let previewUrl: URL;
  try {
    previewUrl = new URL(studioUrl);
  } catch {
    return false;
  }
  if (
    previewUrl.protocol !== "http:"
    || previewUrl.hostname !== "127.0.0.1"
    || !previewUrl.port
  ) {
    return false;
  }

  return message === [
    "WebSocket connection to ",
    `'ws://127.0.0.1:${previewUrl.port}/socket.io/?EIO=4&transport=websocket' failed: `,
    "Connection closed before receiving a handshake response",
  ].join("");
}

export function isExpectedHeadlessGraphicsDiagnostic(message: string): boolean {
  return /GL Driver Message .*GPU stall due to ReadPixels/u.test(message) ||
    message.startsWith("No available adapters.");
}

export function verifyPatchedThreeRuntime(): void {
  const require = createRequire(import.meta.url);
  const readPackageVersion = (entryPoint: string): unknown => {
    const packagePath = join(dirname(require.resolve(entryPoint)), "..", "package.json");
    return (JSON.parse(readFileSync(packagePath, "utf8")) as { version?: unknown }).version;
  };
  const r3fVersion = readPackageVersion("@react-three/fiber");
  const threeVersion = readPackageVersion("three");
  assertCondition(
    r3fVersion === EXPECTED_R3F_VERSION,
    `unexpected @react-three/fiber version: ${String(r3fVersion)}`,
  );
  assertCondition(
    threeVersion === EXPECTED_THREE_VERSION,
    `unexpected three version: ${String(threeVersion)}`,
  );

  const r3fDistDirectory = dirname(require.resolve("@react-three/fiber"));
  const eventRuntimeFiles = readdirSync(r3fDistDirectory)
    .filter((name) => /^events-.*\.js$/u.test(name));
  assertCondition(eventRuntimeFiles.length === 3, "could not identify all patched R3F event runtimes");
  for (const name of eventRuntimeFiles) {
    const source = readFileSync(join(r3fDistDirectory, name), "utf8");
    assertCondition(source.includes("createLegacyClock"), `${name} is missing the Timer clock adapter`);
    assertCondition(
      source.includes("handlePlannedContextLoss") &&
        source.includes("removeEventListener('webglcontextlost'") &&
        source.includes("forceContextLoss"),
      `${name} is missing the bounded planned-context-loss handler`,
    );
    assertCondition(
      !/new THREE(?:__namespace)?\.Clock\(/u.test(source),
      `${name} still constructs deprecated THREE.Clock`,
    );
  }
}
