import { resolve } from "node:path";

import { type StudioBg3dArtifactCaptureRequestV2, STUDIO_BG3D_STABLE_ID_PROFILE, STUDIO_BG3D_ARTIFACT_CAPTURE_VERSION, STUDIO_BG3D_BEAUTY_RGBA8_PROFILE, STUDIO_BG3D_DEPTH_FLOAT32_PROFILE, STUDIO_BG3D_NORMAL_PROFILE } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-artifact-capture";
import { normalizeStudioBg3dSceneDocument, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, serializeStudioBg3dSceneDocument } from "../apps/web/src/domains/creator/bg3d/studio-bg3d-scene-document";

import { DIST_DIR } from "./lib/repo-paths.mjs";

export const previewDist = resolve(process.env.TOONSPECTRUM_VERIFY_DIST?.trim() || DIST_DIR);
export const QUICK_START_KEY = "toonstudio-studio-quick-start-dismissed";
export const MOBILE_HINT_KEY = "toonstudio-studio-mobile-hint-dismissed";
export const UI_DENSITY_KEY = "toonstudio-studio-ui-density:v1";
export const OPTIONAL_STATIC_PREVIEW_API_PATHS = [
  "/api/auth/session",
  "/api/kmas/merge-on-access",
  "/api/studio-ai/status",
  "/api/analytics/traffic/",
] as const;
export const VITE_ERROR_OVERLAY_SELECTOR = [
  "vite-error-overlay",
  ".vite-error-overlay",
  "#vite-error-overlay",
  "[data-vite-error-overlay]",
].join(",");
export const EXPECTED_R3F_VERSION = "9.6.1";
export const EXPECTED_THREE_VERSION = "0.187.0";
export const R3F_CONTEXT_LOSS_DIAGNOSTIC = "THREE.WebGLRenderer: Context Lost.";
export const SHARED_POSE_CATALOG_API_PATH = "/api/creator/assets/catalog";
export function classifyStudio3dPngEncoderWorker(url: string): "vrm" | "bg3d" | null {
  if (url.includes("studio-vrm-png.worker")) return "vrm";
  if (url.includes("studio-bg3d-shot-png.worker")) return "bg3d";
  return null;
}
export const KTX2_SMOKE_MODEL_NAME = "studio-ktx2-runtime-smoke.glb";
export const KTX2_SMOKE_MODEL_LABEL = "studio-ktx2-runtime-smoke";
export const BABYLON_DIAGNOSTIC_BUTTON_TEST_ID =
  "studio-bg3d-babylon-diagnostic-webgl2";
export const BABYLON_DIAGNOSTIC_STATUS_TEST_ID =
  "studio-bg3d-babylon-diagnostic-status";
export const BABYLON_RUNTIME_CHUNK_PATH_FRAGMENT =
  "studio-bg3d-babylon-runtime";
export const BABYLON_SPECIALIST_CHUNK_PATH_PATTERN =
  /studio-bg3d-babylon-(?:specialist-entry|runtime)/u;
export const BABYLON_SPECIALIST_ENTRY_FILE_PATTERN =
  /^studio-bg3d-babylon-specialist-entry-[A-Za-z0-9_-]+\.js$/u;
export const THREE_MODULE_FILE_PATTERN =
  /^three\.module-[A-Za-z0-9_-]+\.js$/u;
export const THREE_WEBGL_CAPTURE_FILE_PATTERN =
  /^studio-bg3d-three-webgl-capture-[A-Za-z0-9_-]+\.js$/u;
export const STUDIO_BG3D_MAGIC_PROOF_ENTRY_FILE_PATTERN =
  /^studio-bg3d-magic-production-proof-[A-Za-z0-9_-]+\.js$/u;
export const STUDIO_BG3D_LT_RENDER_WORKER_FILE_PATTERN =
  /^studio-bg3d-lt-render\.worker-[A-Za-z0-9_-]+\.js$/u;
export const BABYLON_STABLE_ID_PARITY_WIDTHS = [63, 65] as const;
export const BABYLON_STABLE_ID_PARITY_HEIGHT = 64;
export const BABYLON_ALIGNED_RASTER_SMOKE_SIZE = 64;
export const BABYLON_STABLE_ID_ENGINE_INIT_TIMEOUT_MS = 60_000;
export const STUDIO_3D_WEBGPU_MAX_BROWSER_ATTEMPTS = 3;
export const STUDIO_3D_WEBGPU_BROWSER_CHANNEL = "chromium" as const;
export const STUDIO_3D_WEBGPU_DIAGNOSTIC_PREFIX =
  "[verify-studio-3d-console:webgpu-diagnostic]" as const;
export const STUDIO_3D_WEBGPU_DIAGNOSTIC_MAX_LOG_LENGTH = 4_096;
export const STUDIO_3D_WEBGPU_PROOF_SHARDS = Object.freeze([
  "babylon-artifact-parity",
  "magic-layer-alignment",
] as const);

export function formatStudio3dWebGpuDiagnosticConsoleMessage(
  value: unknown,
): string | null {
  if (
    typeof value !== "string" ||
    !value.startsWith(STUDIO_3D_WEBGPU_DIAGNOSTIC_PREFIX)
  ) {
    return null;
  }
  return value.slice(0, STUDIO_3D_WEBGPU_DIAGNOSTIC_MAX_LOG_LENGTH);
}
export type Studio3dWebGpuProofShard =
  (typeof STUDIO_3D_WEBGPU_PROOF_SHARDS)[number];
// Linux CI has no hardware adapter, so pin both Dawn and ANGLE to Vulkan-backed SwiftShader.
// Playwright 1.62 already enables CDPScreenshotNewSurface. Chromium treats duplicate
// --enable-features switches as last-wins, so preserve that default while adding Vulkan.
export const STUDIO_3D_WEBGPU_SWIFTSHADER_LAUNCH_ARGS = Object.freeze([
  "--no-sandbox",
  "--enable-unsafe-webgpu",
  "--enable-features=CDPScreenshotNewSurface,Vulkan",
  "--use-vulkan=swiftshader",
  "--use-webgpu-adapter=swiftshader",
  "--use-gpu-in-tests",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
]);
export const STUDIO_3D_WEBGPU_DARWIN_NATIVE_LAUNCH_ARGS = Object.freeze([
  "--no-sandbox",
  "--enable-unsafe-webgpu",
  "--use-gpu-in-tests",
]);

/**
 * Chromium 151 on macOS can obtain a forced SwiftShader adapter but then wedge requestDevice(),
 * while its native Metal adapter initializes normally. Keep the software adapter pin on Linux CI
 * and use the hardware-backed path on Darwin; other platforms retain the established CI flags.
 */
export function resolveStudio3dWebGpuLaunchArgs(
  platform: NodeJS.Platform = process.platform,
): readonly string[] {
  return platform === "darwin"
    ? STUDIO_3D_WEBGPU_DARWIN_NATIVE_LAUNCH_ARGS
    : STUDIO_3D_WEBGPU_SWIFTSHADER_LAUNCH_ARGS;
}
export const STUDIO_VRM_CHROMA_DELTA_THRESHOLD = 40;
export const STUDIO_VRM_COLOR_MIN_RATIO = 0.002;
export const STUDIO_VRM_MANNEQUIN_MAX_RATIO = 0.005;

export type StudioVrmChromaMetrics = Readonly<{
  chromaticPixels: number;
  pixelCount: number;
  ratio: number;
}>;

export type Studio3dWebGpuRetryReason =
  | "context-or-device-lost"
  | "external-instance-map-readback";

type Studio3dWebGpuRetryErrorEntry = Readonly<{
  code: string | null;
  message: string;
  name: string;
}>;

const STUDIO_3D_WEBGPU_LOSS_MESSAGE_PATTERN =
  /\b(?:WebGPU\s+|GPU\s+)?(?:device|context)(?:\s+(?:is|was))?\s+lost(?=[.:;,()]|$|\s+(?:after|because|due(?:\s+to)?|during|while)\b)/iu;
const STUDIO_3D_WEBGPU_SERIALIZED_ATTEMPT_LOSS_PATTERN =
  /attempts=\[[^\]]{0,2048}"errorCode":"(?:context|device)-lost"/u;

function collectStudio3dWebGpuRetryErrorEntries(
  cause: unknown,
): readonly Studio3dWebGpuRetryErrorEntry[] {
  const entries: Studio3dWebGpuRetryErrorEntry[] = [];
  const seen = new Set<unknown>();
  let current: unknown = cause;
  for (let depth = 0; depth < 8 && current !== undefined; depth += 1) {
    if (typeof current !== "object" || current === null || seen.has(current)) {
      if (current !== undefined && !seen.has(current)) {
        entries.push({ code: null, message: String(current), name: "Error" });
      }
      break;
    }
    seen.add(current);
    const record = current as {
      readonly cause?: unknown;
      readonly code?: unknown;
      readonly message?: unknown;
      readonly name?: unknown;
    };
    entries.push({
      code: typeof record.code === "string" ? record.code : null,
      message: typeof record.message === "string"
        ? record.message
        : Object.prototype.toString.call(current),
      name: typeof record.name === "string" ? record.name : "Error",
    });
    if (!("cause" in record)) break;
    current = record.cause;
  }
  return entries;
}

/**
 * Classifies only transient GPU-process/device lifetime failures. Semantic capture, parity,
 * assertion, and timeout failures deliberately return null so CI cannot turn a product
 * regression into a green retry.
 */
export function classifyStudio3dWebGpuRetryableFailure(
  cause: unknown,
): Studio3dWebGpuRetryReason | null {
  const entries = collectStudio3dWebGpuRetryErrorEntries(cause);
  // An explicit deadline remains authoritative even when cleanup subsequently rejects an
  // in-flight mapAsync. Retrying that chain would hide a real verifier timeout behind a disposal
  // symptom. A device-lost payload may itself mention a GPU watchdog timeout, however, so textual
  // timeout evidence only vetoes a later (inner) or absent structured loss marker.
  if (entries.some((entry) => entry.name === "TimeoutError" || entry.code === "timeout")) {
    return null;
  }
  let firstLossPosition: readonly [entryIndex: number, messageIndex: number] | null = null;
  let firstTimeoutPosition: readonly [entryIndex: number, messageIndex: number] | null = null;
  for (const [entryIndex, entry] of entries.entries()) {
    const structuredLoss = entry.code === "context-lost" || entry.code === "device-lost";
    const bracketedLossIndex = entry.message.search(/\[(?:context|device)-lost\]/u);
    const attemptLossIndex = entry.message.search(
      STUDIO_3D_WEBGPU_SERIALIZED_ATTEMPT_LOSS_PATTERN,
    );
    const serializedLossIndex = bracketedLossIndex < 0
      ? attemptLossIndex
      : attemptLossIndex < 0
        ? bracketedLossIndex
        : Math.min(bracketedLossIndex, attemptLossIndex);
    const ordinaryLossIndex = entry.message.search(STUDIO_3D_WEBGPU_LOSS_MESSAGE_PATTERN);
    const lossIndex = structuredLoss
      ? 0
      : serializedLossIndex < 0
        ? ordinaryLossIndex
        : ordinaryLossIndex < 0
          ? serializedLossIndex
          : Math.min(serializedLossIndex, ordinaryLossIndex);
    if (firstLossPosition === null && lossIndex >= 0) {
      firstLossPosition = [entryIndex, lossIndex];
    }
    const timeoutIndex = entry.message.search(/\b(?:timed out|timeout)\b/iu);
    if (firstTimeoutPosition === null && timeoutIndex >= 0) {
      firstTimeoutPosition = [entryIndex, timeoutIndex];
    }
  }
  if (
    firstTimeoutPosition &&
    (
      !firstLossPosition ||
      firstTimeoutPosition[0] < firstLossPosition[0] ||
      (
        firstTimeoutPosition[0] === firstLossPosition[0] &&
        firstTimeoutPosition[1] < firstLossPosition[1]
      )
    )
  ) {
    return null;
  }
  for (const entry of entries) {
    if (entry.code === "context-lost" || entry.code === "device-lost") {
      return "context-or-device-lost";
    }
    if (/\[(?:context|device)-lost\]/u.test(entry.message)) {
      return "context-or-device-lost";
    }
    if (STUDIO_3D_WEBGPU_SERIALIZED_ATTEMPT_LOSS_PATTERN.test(entry.message)) {
      return "context-or-device-lost";
    }
    if (STUDIO_3D_WEBGPU_LOSS_MESSAGE_PATTERN.test(entry.message)) {
      return "context-or-device-lost";
    }
  }
  for (const entry of entries) {
    const abortError = entry.name === "AbortError" || /\bAbortError\b/u.test(entry.message);
    if (
      abortError &&
      /\bmapAsync\b/u.test(entry.message) &&
      entry.message.includes("A valid external Instance reference no longer exists")
    ) {
      return "external-instance-map-readback";
    }
  }
  return null;
}

export async function runStudio3dWebGpuConformanceWithFreshBrowserRetry(
  runAttempt: (attempt: number) => Promise<void>,
  onRetry?: (details: Readonly<{
    attempt: number;
    cause: unknown;
    reason: Studio3dWebGpuRetryReason;
  }>) => void | Promise<void>,
): Promise<void> {
  for (let attempt = 1; attempt <= STUDIO_3D_WEBGPU_MAX_BROWSER_ATTEMPTS; attempt += 1) {
    try {
      await runAttempt(attempt);
      return;
    } catch (cause) {
      const reason = classifyStudio3dWebGpuRetryableFailure(cause);
      if (reason === null || attempt === STUDIO_3D_WEBGPU_MAX_BROWSER_ATTEMPTS) {
        throw cause;
      }
      await onRetry?.({ attempt, cause, reason });
    }
  }
}

/**
 * Gives each heavyweight proof phase its own Chromium process and retry budget. A device loss in
 * the later Magic proof therefore cannot force an already-passed Babylon artifact proof to replay
 * on the replacement device. The inner retry classifier remains the only recovery gate, so
 * semantic, parity, assertion, and timeout failures still stop the suite immediately.
 */
export async function runStudio3dWebGpuProofShardsWithFreshBrowserRetry(
  runShardAttempt: (
    shard: Studio3dWebGpuProofShard,
    attempt: number,
  ) => Promise<void>,
  onRetry?: (details: Readonly<{
    attempt: number;
    cause: unknown;
    reason: Studio3dWebGpuRetryReason;
    shard: Studio3dWebGpuProofShard;
  }>) => void | Promise<void>,
): Promise<void> {
  for (const shard of STUDIO_3D_WEBGPU_PROOF_SHARDS) {
    await runStudio3dWebGpuConformanceWithFreshBrowserRetry(
      (attempt) => runShardAttempt(shard, attempt),
      async (details) => {
        await onRetry?.({ ...details, shard });
      },
    );
  }
}

type Studio3dWebGpuShardCloseBoundary = Readonly<{
  close: () => Promise<void> | void;
  label: string;
}>;

/**
 * Runs one proof and always attempts every close boundary in order. The proof error remains the
 * authoritative failure when cleanup also fails, while cleanup failures after a successful proof
 * are surfaced so the next shard cannot start under a false fresh-process assumption.
 */
export async function runStudio3dWebGpuShardWithCleanup(
  runProof: () => Promise<void>,
  closeBoundaries: readonly Studio3dWebGpuShardCloseBoundary[],
): Promise<void> {
  let proofFailed = false;
  let proofFailure: unknown;
  try {
    await runProof();
  } catch (cause) {
    proofFailed = true;
    proofFailure = cause;
  }

  const cleanupFailures: { cause: unknown; label: string }[] = [];
  for (const boundary of closeBoundaries) {
    try {
      await boundary.close();
    } catch (cause) {
      cleanupFailures.push({ cause, label: boundary.label });
    }
  }

  if (proofFailed) throw proofFailure;
  if (cleanupFailures.length === 1) throw cleanupFailures[0]!.cause;
  if (cleanupFailures.length > 1) {
    throw new AggregateError(
      cleanupFailures.map(({ cause }) => cause),
      `WebGPU shard cleanup failed at ${cleanupFailures
        .map(({ label }) => label)
        .join(", ")}`,
    );
  }
}

export function createBabylonStableIdParityRequests():
readonly StudioBg3dArtifactCaptureRequestV2[] {
  return Object.freeze(BABYLON_STABLE_ID_PARITY_WIDTHS.map((width) => Object.freeze({
    artifacts: Object.freeze([
      Object.freeze({ kind: "object-id" as const, profile: STUDIO_BG3D_STABLE_ID_PROFILE }),
      Object.freeze({ kind: "material-id" as const, profile: STUDIO_BG3D_STABLE_ID_PROFILE }),
    ]),
    height: BABYLON_STABLE_ID_PARITY_HEIGHT,
    kind: "artifact-capture-v2" as const,
    version: STUDIO_BG3D_ARTIFACT_CAPTURE_VERSION,
    width,
  })));
}

export function createBabylonAlignedRasterSmokeRequest():
StudioBg3dArtifactCaptureRequestV2 {
  return Object.freeze({
    artifacts: Object.freeze([
      Object.freeze({ kind: "beauty" as const, profile: STUDIO_BG3D_BEAUTY_RGBA8_PROFILE }),
      Object.freeze({ kind: "depth" as const, profile: STUDIO_BG3D_DEPTH_FLOAT32_PROFILE }),
      Object.freeze({ kind: "normal" as const, profile: STUDIO_BG3D_NORMAL_PROFILE }),
    ]),
    height: BABYLON_ALIGNED_RASTER_SMOKE_SIZE,
    kind: "artifact-capture-v2" as const,
    version: STUDIO_BG3D_ARTIFACT_CAPTURE_VERSION,
    width: BABYLON_ALIGNED_RASTER_SMOKE_SIZE,
  });
}
export const MAGIC_ALIGNMENT_VIEWPORT = Object.freeze({ width: 320, height: 180 });
export const MAGIC_ALIGNMENT_SELECTED_NODE_ID = "magic-alignment-asymmetric-box";
export const MAGIC_ALIGNMENT_SELECTED_STABLE_ID =
  `obj/${MAGIC_ALIGNMENT_SELECTED_NODE_ID}`;

// Three r184's official 40x40 ETC1S KTX2 example (MIT). The verifier embeds it into a minimal
// self-contained GLB at runtime, so the production smoke exercises admission, the pinned Basis
// Worker/WASM transcoder, GLTFLoader, GPU upload and an actual Canvas frame without network assets.
const KTX2_ETC1S_BASE64 = [
  "q0tUWCAyMLsNChoKAAAAAAEAAAAoAAAAKAAAAAAAAAAAAAAAAQAAAAYAAAABAAAA4AAAACwAAAAMAQAANAAAAEABAAAAAAAADgIA",
  "AAAAAAB/AwAAAAAAAEcAAAAAAAAAAAAAAAAAAABiAwAAAAAAAB0AAAAAAAAAAAAAAAAAAABXAwAAAAAAAAsAAAAAAAAAAAAAAAAA",
  "AABSAwAAAAAAAAUAAAAAAAAAAAAAAAAAAABQAwAAAAAAAAIAAAAAAAAAAAAAAAAAAABOAwAAAAAAAAIAAAAAAAAAAAAAAAAAAAAs",
  "AAAAAAAAAAIAKACjAQIAAwMAAAAAAAAAAAAAAAA/AAAAAAAAAAAA/////zAAAABLVFh3cml0ZXIAa3R4IGNyZWF0ZSB2NC4zLjF+",
  "MSAvIGxpYmt0eCB2NC4zLjB+MQARAEcATgAAAOIAAABSAAAAAAAAAAAAAAAAAAAARwAAAAAAAAAAAAAAAAAAAAAAAAAdAAAAAAAA",
  "AAAAAAAAAAAAAAAAAAsAAAAAAAAAAAAAAAAAAAAAAAAABQAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAIA",
  "AAAAAAAAAAAAAB5ABIEBAIBAYFfmDwwQIJKAAABAQHB2SXmAchEQ4JHAAACAELHeUAcDAYgAAAAAEAhqLNu1NsfYtHSTp3J/U0WP",
  "vYwSIPsfugAGwtwABJgH4gpIw1AUQE9vIk3KgxLURRzukCFqxIc6FtIOXYpgBwvi5qiT6A9cHoKDm+AiDtIpivgLPiz+gIKTHyEC",
  "APwAQwPgIXrwEXA4HHt/RIAGiACRyAIizgE4HP2EPkAHpCNJJ09zVm6lKzf5Jb1aztlud+D7GQbRk+ZLs9HBUJ/ATFUBA8QEIZjB",
  "C4BhmEEAE1Woqh7QZtk8yxRQM5MqBBFpQS1TmKtuFsV4Y3cwjL/xFR7vR5RnH+td9u+OuS4/H1bx3h8C71M4+bKQbKX1ZHJR1P/l",
  "1el4uXk7WjhSN/sJa1MAweMAAQCCom8AhWQeJzMYwRhGMJAVKOXgoqygXP/vRwARAAQAEIRh3aAo0A0RWGs5EAGzd7H3QMYJxiei",
  "0IhGi0RFwhs4ASYCAAAAAACQG0AA8gHy3qGF4QEuYTjZ3nE0bP8GPllu//5Lqne6388gOMYi00HDcP+QIFER2H8Z2lMkgvcuQHWQ",
  "LCvp8ubDLDhx17OZv071GWV3ZrKyXZnEJt9IHqsx0jOHrPtc7ZmCasMv7Mh3dS7JB6XsDRpeoK1x87oqJtwCAAsA",
].join("");

function align4(value: number): number {
  return (value + 3) & ~3;
}

export function createKtx2SmokeGlb(): Buffer {
  const ktx2 = Buffer.from(KTX2_ETC1S_BASE64, "base64");
  const positionOffset = 0;
  const normalOffset = 48;
  const uvOffset = 96;
  const indexOffset = 128;
  const ktx2Offset = 140;
  const binaryLength = align4(ktx2Offset + ktx2.byteLength);
  const binary = Buffer.alloc(binaryLength);
  new Float32Array(binary.buffer, binary.byteOffset + positionOffset, 12).set([
    -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0,
  ]);
  new Float32Array(binary.buffer, binary.byteOffset + normalOffset, 12).set([
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
  ]);
  new Float32Array(binary.buffer, binary.byteOffset + uvOffset, 8).set([
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  new Uint16Array(binary.buffer, binary.byteOffset + indexOffset, 6).set([0, 1, 2, 0, 2, 3]);
  ktx2.copy(binary, ktx2Offset);

  const gltf = {
    asset: { generator: "ToonStudio KTX2 production verifier", version: "2.0" },
    extensionsRequired: ["KHR_texture_basisu"],
    extensionsUsed: ["KHR_texture_basisu"],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: "KTX2 smoke quad" }],
    meshes: [{ primitives: [{
      attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
      indices: 3,
      material: 0,
    }] }],
    materials: [{
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 },
        metallicFactor: 0,
        roughnessFactor: 1,
      },
    }],
    textures: [{ sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images: [{ bufferView: 4, mimeType: "image/ktx2", name: "Official ETC1S fixture" }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [-1, -1, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: 4, type: "VEC2" },
      { bufferView: 3, componentType: 5123, count: 6, type: "SCALAR", min: [0], max: [3] },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: positionOffset, byteLength: 48, target: 34962 },
      { buffer: 0, byteOffset: normalOffset, byteLength: 48, target: 34962 },
      { buffer: 0, byteOffset: uvOffset, byteLength: 32, target: 34962 },
      { buffer: 0, byteOffset: indexOffset, byteLength: 12, target: 34963 },
      { buffer: 0, byteOffset: ktx2Offset, byteLength: ktx2.byteLength },
    ],
    buffers: [{ byteLength: binaryLength }],
  };
  const json = Buffer.from(JSON.stringify(gltf), "utf8");
  const paddedJsonLength = align4(json.byteLength);
  const totalLength = 12 + 8 + paddedJsonLength + 8 + binaryLength;
  const glb = Buffer.alloc(totalLength, 0);
  glb.writeUInt32LE(0x46546c67, 0);
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(totalLength, 8);
  glb.writeUInt32LE(paddedJsonLength, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  json.copy(glb, 20);
  glb.fill(0x20, 20 + json.byteLength, 20 + paddedJsonLength);
  const binaryHeaderOffset = 20 + paddedJsonLength;
  glb.writeUInt32LE(binaryLength, binaryHeaderOffset);
  glb.writeUInt32LE(0x004e4942, binaryHeaderOffset + 4);
  binary.copy(glb, binaryHeaderOffset + 8);
  return glb;
}

export function createBabylonStableIdProofDocumentJson(): string {
  const document = normalizeStudioBg3dSceneDocument({
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    background: {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background,
      mode: "color",
      color: "#f8fafc",
    },
    nodes: [
      {
        id: "babylon-diagnostic-lower",
        name: "Babylon diagnostic lower box",
        kind: "primitive",
        primitiveKind: "box",
        color: "#4f46e5",
        transform: {
          position: [-0.8, -0.9, 0],
          rotation: [0.2, 0.35, 0],
          scale: [0.9, 0.9, 0.9],
        },
        parentId: null,
        visible: true,
        locked: false,
        castsShadow: true,
        receivesShadow: true,
      },
      {
        id: "babylon-diagnostic-upper",
        name: "Babylon diagnostic upper box",
        kind: "primitive",
        primitiveKind: "box",
        color: "#0ea5e9",
        transform: {
          position: [0.8, 1.8, 0],
          rotation: [-0.15, -0.25, 0.1],
          scale: [0.9, 0.9, 0.9],
        },
        parentId: null,
        visible: true,
        locked: false,
        castsShadow: true,
        receivesShadow: true,
      },
    ],
  });
  const serialized = serializeStudioBg3dSceneDocument(document);
  assertCondition(serialized, "could not serialize the Babylon stable-ID proof document");
  return serialized;
}

export function assertCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
