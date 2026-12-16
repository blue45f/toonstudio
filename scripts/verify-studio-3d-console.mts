/**
 * Production-preview console contract for both Studio 3D editors.
 *
 * The smoke test covers the complete Canvas lifetime (mount and delayed unmount)
 * and ensures opening the local character editor does not eagerly contact the
 * optional shared-pose API.
 *
 * Run after a production build:
 *   pnpm run build
 *   pnpm run verify:studio-3d-console
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { chromium, type BrowserContext } from "playwright";

import { runStudioBg3dTextureGpuProof } from "./lib/studio-bg3d-texture-gpu-proof";
import { findFreePort, spawnVitePreview, waitForServer } from "./lib/studio-verify-preview-harness.mjs";
import { runMagicLayerProductionAlignmentProof } from "./verify-studio-3d-console-alignment.mts";
import { findProductionAssetFile, findBabylonSpecialistEntryFile, verifyPatchedThreeRuntime } from "./verify-studio-3d-console-assets.mts";
import { runBabylonStableIdOrientationParityProof } from "./verify-studio-3d-console-babylon.mts";
import { run } from "./verify-studio-3d-console-editor.mts";
import { type Studio3dWebGpuProofShard, resolveStudio3dWebGpuLaunchArgs, STUDIO_3D_WEBGPU_BROWSER_CHANNEL, runStudio3dWebGpuShardWithCleanup, formatStudio3dWebGpuDiagnosticConsoleMessage, THREE_MODULE_FILE_PATTERN, assertCondition, previewDist, runStudio3dWebGpuProofShardsWithFreshBrowserRetry, STUDIO_3D_WEBGPU_MAX_BROWSER_ATTEMPTS } from "./verify-studio-3d-console-runtime.mts";

async function runStudio3dWebGpuConformanceBrowserAttempt(
  rootUrl: string,
  shard: Studio3dWebGpuProofShard,
): Promise<void> {
  // Keep the conformance browser process exclusive. Chromium/Dawn SwiftShader has a materially
  // smaller device-lifetime surface when the normal Studio browser has not been launched yet.
  const webGpuLaunchArgs = resolveStudio3dWebGpuLaunchArgs();
  const webGpuBrowser = await chromium.launch({
    channel: STUDIO_3D_WEBGPU_BROWSER_CHANNEL,
    // GitHub's GPU-less Linux runners repeatedly lose Dawn's SwiftShader device on the first
    // Babylon readback in Chromium's new-headless path. Exercise the regular headed compositor
    // under Xvfb there, but do not force that Linux Vulkan adapter on macOS where it wedges device
    // creation; resolveStudio3dWebGpuLaunchArgs keeps Darwin on its native Metal adapter.
    headless: false,
    args: [...webGpuLaunchArgs],
  });
  console.log(
    `[verify-studio-3d-console] WebGPU browser ` +
      `mode=headed channel=${STUDIO_3D_WEBGPU_BROWSER_CHANNEL} ` +
      `adapterPath=${process.platform === "darwin" ? "native" : "forced-swiftshader"} ` +
      `version=${webGpuBrowser.version()}`,
  );
  let webGpuContext: BrowserContext | null = null;
  await runStudio3dWebGpuShardWithCleanup(
    async () => {
      webGpuContext = await webGpuBrowser.newContext({
        locale: "ko-KR",
        viewport: { width: 1_440, height: 1_000 },
      });
      const webGpuPage = await webGpuContext.newPage();
      webGpuPage.on("console", (message) => {
        const diagnostic = formatStudio3dWebGpuDiagnosticConsoleMessage(message.text());
        if (diagnostic) console.warn(diagnostic);
      });
      switch (shard) {
        case "babylon-artifact-parity":
          await runBabylonStableIdOrientationParityProof(webGpuPage, rootUrl);
          await runStudioBg3dTextureGpuProof(webGpuPage, rootUrl, {
            three: new URL(`assets/${findProductionAssetFile(THREE_MODULE_FILE_PATTERN, "Three module")}`, rootUrl).href,
            gltfLoader: new URL(`assets/${findProductionAssetFile(/^GLTFLoader-[A-Za-z0-9_-]+\.js$/u, "GLTFLoader")}`, rootUrl).href,
            babylon: new URL(`assets/${findBabylonSpecialistEntryFile()}`, rootUrl).href,
          });
          break;
        case "magic-layer-alignment":
          await runMagicLayerProductionAlignmentProof(webGpuPage, rootUrl);
          break;
      }
    },
    [
      {
        close: async () => {
          await webGpuContext?.close();
        },
        label: "browser context",
      },
      { close: () => webGpuBrowser.close(), label: "browser" },
    ],
  );
}

async function main(): Promise<void> {
  verifyPatchedThreeRuntime();
  assertCondition(
    existsSync(join(previewDist, "index.html")),
    'missing dist/index.html; run "pnpm run build" before the browser verifier',
  );

  const port = await findFreePort();
  const rootUrl = `http://127.0.0.1:${port}/`;
  // /studio is the project home; the production editor now lives at its scoped route.
  const studioUrl = `${rootUrl}studio/canvas`;
  const server = spawnVitePreview({ port, runner: "node-vite-bin", outDir: previewDist });
  server.stderr?.on("data", (chunk) => {
    const value = String(chunk);
    if (value.includes("ECONNREFUSED") || value.toLowerCase().includes("proxy error")) return;
    process.stderr.write(chunk);
  });

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    await waitForServer(rootUrl, {
      notReadyMessage: `preview server did not become ready: ${rootUrl}`,
    });
    // Use Playwright's pinned Chromium rather than a machine-global Chrome channel. Linux pins
    // Dawn and ANGLE to SwiftShader because --use-angle alone does not select the WebGPU device;
    // Darwin deliberately keeps Chromium's native Metal adapter because forced Vulkan SwiftShader
    // can obtain an adapter there but leave requestDevice() permanently pending.
    // No normal Chromium process exists until every proof shard has closed. Each shard gets at
    // most two fresh-process retries only for classified device/context lifetime failures; semantic
    // and parity failures remain immediate hard failures and completed shards are never replayed.
    await runStudio3dWebGpuProofShardsWithFreshBrowserRetry(
      async (shard) => {
        await runStudio3dWebGpuConformanceBrowserAttempt(rootUrl, shard);
        console.log(`[verify-studio-3d-console] WebGPU shard PASS ${shard}`);
      },
      ({ attempt, reason, shard }) => {
        console.warn(
          `[verify-studio-3d-console] transient WebGPU ${reason} in ${shard}; ` +
            `closed attempt ${String(attempt)} and starting fresh browser attempt ` +
            `${String(attempt + 1)}/${String(STUDIO_3D_WEBGPU_MAX_BROWSER_ATTEMPTS)}`,
        );
      },
    );
    browser = await chromium.launch({
      headless: true,
      // Use the pinned full Chromium; the old headless shell selects software ANGLE on macOS.
      channel: "chromium",
      args: ["--no-sandbox"],
    });
    // This verifier intentionally asserts the shipped Korean Studio labels below. Pin the browser
    // locale so a developer machine or CI runner whose default locale is English does not turn a
    // healthy 3D runtime check into a menu-locator failure before either editor is opened.
    const context = await browser.newContext({
      locale: "ko-KR",
      viewport: { width: 1_440, height: 1_000 },
    });
    const page = await context.newPage();
    await run(page, studioUrl);
    await context.close();
    console.log(`[verify-studio-3d-console] PASS ${studioUrl}`);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (!server.killed) server.kill("SIGTERM");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exitCode = 1;
  });
}
export { classifyStudio3dPngEncoderWorker, BABYLON_STABLE_ID_PARITY_WIDTHS, BABYLON_STABLE_ID_PARITY_HEIGHT, BABYLON_ALIGNED_RASTER_SMOKE_SIZE, STUDIO_3D_WEBGPU_MAX_BROWSER_ATTEMPTS, STUDIO_3D_WEBGPU_BROWSER_CHANNEL, STUDIO_3D_WEBGPU_DIAGNOSTIC_PREFIX, STUDIO_3D_WEBGPU_DIAGNOSTIC_MAX_LOG_LENGTH, STUDIO_3D_WEBGPU_PROOF_SHARDS, formatStudio3dWebGpuDiagnosticConsoleMessage, type Studio3dWebGpuProofShard, STUDIO_3D_WEBGPU_SWIFTSHADER_LAUNCH_ARGS, STUDIO_3D_WEBGPU_DARWIN_NATIVE_LAUNCH_ARGS, resolveStudio3dWebGpuLaunchArgs, STUDIO_VRM_CHROMA_DELTA_THRESHOLD, STUDIO_VRM_COLOR_MIN_RATIO, STUDIO_VRM_MANNEQUIN_MAX_RATIO, type StudioVrmChromaMetrics, type Studio3dWebGpuRetryReason, classifyStudio3dWebGpuRetryableFailure, runStudio3dWebGpuConformanceWithFreshBrowserRetry, runStudio3dWebGpuProofShardsWithFreshBrowserRetry, runStudio3dWebGpuShardWithCleanup, createBabylonStableIdParityRequests, createBabylonAlignedRasterSmokeRequest } from "./verify-studio-3d-console-runtime.mts";

export { collectStudioVrmMannequinChromaFailures, isExpectedStaticPreviewSocketIoHandshakeClose } from "./verify-studio-3d-console-assets.mts";
export { isStaticPreviewReadinessUnavailable as isStudio3dStaticPreviewReadinessUnavailable } from "./lib/studio-preview-readiness";
