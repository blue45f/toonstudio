/**
 * Production Vite build -> real Chromium evidence for the complete VRM surface
 * brush path. Run from the repository root:
 *
 *   pnpm exec tsx tests/benchmarks/harness/vrm-surface-brush-browser.ts
 */

import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium } from "playwright";
import { build, preview } from "vite";

import {
  VRM_SURFACE_BRUSH_BROWSER_CASES,
  VRM_SURFACE_BRUSH_BROWSER_REPORT_SCHEMA_VERSION,
  VRM_SURFACE_BRUSH_BROWSER_SAMPLES,
  VRM_SURFACE_BRUSH_BROWSER_WARMUPS,
  nested,
  stringArray,
  validateVrmSurfaceBrushBrowserArtifact,
  validateVrmSurfaceBrushBrowserEvidence,
  type VrmSurfaceBrushBrowserArtifact,
  type VrmSurfaceBrushBrowserDiagnostics,
} from "./vrm-surface-brush-evidence";

import type { Browser, Page, Request } from "playwright";
import type { PreviewServer } from "vite";


export {
  VRM_SURFACE_BRUSH_BROWSER_CASES,
  VRM_SURFACE_BRUSH_BROWSER_REPORT_SCHEMA_VERSION,
  VRM_SURFACE_BRUSH_BROWSER_SAMPLES,
  VRM_SURFACE_BRUSH_BROWSER_WARMUPS,
  validateVrmSurfaceBrushBrowserArtifact,
  validateVrmSurfaceBrushBrowserEvidence,
  type VrmSurfaceBrushBrowserArtifact,
  type VrmSurfaceBrushBrowserDiagnostics,
};

export const VRM_SURFACE_BRUSH_BROWSER_RESULT_GLOBAL =
  "__TOONSPECTRUM_VRM_SURFACE_BRUSH_BROWSER_RESULT__";
export const VRM_SURFACE_BRUSH_BROWSER_BOOTSTRAP_RECEIPT_GLOBAL =
  "__TOONSPECTRUM_VRM_SURFACE_BRUSH_BOOTSTRAP_RECEIPT__";

const RESULT_TIMEOUT_MS = 12 * 60 * 1_000;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const PAGE_ENTRY = join(
  ROOT,
  "tests/benchmarks/harness/vrm-surface-brush-browser-page.ts",
);
const TRACKED_RESULT = join(
  ROOT,
  "tests/benchmarks/results/vrm-surface-brush-browser.json",
);
const BUNDLED_VRM_FIXTURE = join(ROOT, "apps/web/public/vrm/sample.vrm");
const PAGE_ALIAS = "virtual:vrm-surface-brush-browser-page";
const CHROMIUM_ARGS = Object.freeze([
  "--no-sandbox",
  "--enable-precise-memory-info",
  "--enable-webgl",
  "--use-angle=metal",
  "--disable-software-rasterizer",
]);
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "connect-src 'self' blob:",
  "worker-src 'self' blob:",
  "style-src 'none'",
  "img-src 'self' blob: data:",
  "font-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

function findFreePort(): Promise<number> {
  return new Promise((resolvePort, rejectPort) => {
    const server = createServer();
    server.once("error", rejectPort);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close();
        rejectPort(new Error("failed to allocate preview port"));
        return;
      }
      const port = address.port;
      server.close((error) => error ? rejectPort(error) : resolvePort(port));
    });
  });
}

function walkFiles(directory: string, prefix = ""): string[] {
  return readdirSync(directory)
    .sort()
    .flatMap((name) => {
      const absolute = join(directory, name);
      const relative = prefix ? `${prefix}/${name}` : name;
      return statSync(absolute).isDirectory()
        ? walkFiles(absolute, relative)
        : [relative];
    });
}

function createHtml(): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    "<title>VRM surface brush browser benchmark</title>",
    "</head>",
    "<body>",
    '<script type="module" src="/bootstrap.ts"></script>',
    "</body>",
    "</html>",
  ].join("");
}

function emptyDiagnostics(): VrmSurfaceBrushBrowserDiagnostics {
  return {
    browserVersion: "unavailable",
    launchArgs: CHROMIUM_ARGS,
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    requestFailures: [],
    successfulAssetResponseAborts: [],
    errorResponses: [],
    responseHeaders: {
      contentSecurityPolicy: "",
      crossOriginOpenerPolicy: "",
      crossOriginEmbedderPolicy: "",
    },
  };
}

function observePage(
  page: Page,
  browserVersion: string,
): VrmSurfaceBrushBrowserDiagnostics {
  const diagnostics: {
    browserVersion: string;
    launchArgs: readonly string[];
    consoleErrors: string[];
    consoleWarnings: string[];
    pageErrors: string[];
    requestFailures: string[];
    successfulAssetResponseAborts: string[];
    errorResponses: string[];
    responseHeaders: VrmSurfaceBrushBrowserDiagnostics["responseHeaders"];
  } = {
    ...emptyDiagnostics(),
    browserVersion,
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    requestFailures: [],
    successfulAssetResponseAborts: [],
    errorResponses: [],
  };
  const responseStatuses = new WeakMap<Request, number>();
  page.on("console", (message) => {
    if (message.type() === "error") diagnostics.consoleErrors.push(message.text());
    if (message.type() === "warning") diagnostics.consoleWarnings.push(message.text());
  });
  page.on("pageerror", (error) => diagnostics.pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    const errorText = request.failure()?.errorText ?? "unknown";
    const responseStatus = responseStatuses.get(request) ?? null;
    const isSuccessfulFixtureBodyAbort = errorText === "net::ERR_ABORTED"
      && (request.method() === "HEAD" || request.method() === "GET")
      && new URL(request.url()).pathname === "/vrm/sample.vrm"
      && responseStatus !== null
      && responseStatus >= 200
      && responseStatus < 300;
    if (isSuccessfulFixtureBodyAbort) {
      diagnostics.successfulAssetResponseAborts.push(
        `${request.method()} ${request.url()}: HTTP ${responseStatus} then ${errorText}`,
      );
      return;
    }
    diagnostics.requestFailures.push(
      `${request.method()} ${request.url()}: ${errorText}`,
    );
  });
  page.on("response", (response) => {
    responseStatuses.set(response.request(), response.status());
    if (response.status() >= 400) diagnostics.errorResponses.push(`${response.status()} ${response.url()}`);
  });
  return diagnostics;
}

async function waitForBenchmark(page: Page): Promise<unknown> {
  await page.waitForFunction(
    (key) => (window as unknown as Record<string, unknown>)[key] !== undefined,
    VRM_SURFACE_BRUSH_BROWSER_RESULT_GLOBAL,
    { timeout: RESULT_TIMEOUT_MS },
  );
  return page.evaluate(
    (key) => (window as unknown as Record<string, unknown>)[key],
    VRM_SURFACE_BRUSH_BROWSER_RESULT_GLOBAL,
  );
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export async function runVrmSurfaceBrushBrowserBenchmark(
  options: { scratchDirectory?: string; resultPath?: string } = {},
): Promise<VrmSurfaceBrushBrowserArtifact> {
  const scratch = options.scratchDirectory
    ?? mkdtempSync(join(tmpdir(), "toonstudio-vrm-surface-brush-"));
  const sourcePath = join(scratch, "production-source");
  const distributionPath = join(scratch, "production-dist");
  mkdirSync(sourcePath, { recursive: true });
  mkdirSync(distributionPath, { recursive: true });
  const sourceDirectory = realpathSync(sourcePath);
  const distributionDirectory = realpathSync(distributionPath);
  writeFileSync(join(sourceDirectory, "index.html"), createHtml());
  writeFileSync(
    join(sourceDirectory, "bootstrap.ts"),
    [
      "// This dependency-free bootstrap must execute before the production graph.",
      "const root = globalThis;",
      `const receiptKey = ${JSON.stringify(VRM_SURFACE_BRUSH_BROWSER_BOOTSTRAP_RECEIPT_GLOBAL)};`,
      "const receipt = {",
      "  schemaVersion: 1,",
      "  order: [],",
      "  positiveControlViolations: [],",
      "  runtimeViolations: [],",
      "  positiveControlThrew: false,",
      "  captureChannel: 'runtime',",
      "  configRef: null,",
      "};",
      "root[receiptKey] = receipt;",
      "document.addEventListener('securitypolicyviolation', (event) => {",
      "  const target = receipt.captureChannel === 'positive-control'",
      "    ? receipt.positiveControlViolations",
      "    : receipt.runtimeViolations;",
      "  target.push(`${event.effectiveDirective}: ${event.blockedURI || 'inline'}`);",
      "});",
      "receipt.order.push('listener-installed');",
      "const zodConfig = root.__zod_globalConfig ??= {};",
      "zodConfig.jitless = true;",
      "receipt.configRef = zodConfig;",
      "receipt.order.push('zod-jitless-configured');",
      "receipt.captureChannel = 'positive-control';",
      "receipt.order.push('positive-control-started');",
      "try {",
      "  new Function('return 1')();",
      "} catch {",
      "  receipt.positiveControlThrew = true;",
      "  receipt.order.push('positive-control-blocked');",
      "}",
      "await new Promise((resolve) => setTimeout(resolve, 25));",
      "if (receipt.positiveControlViolations.length > 0) {",
      "  receipt.order.push('positive-control-observed');",
      "}",
      "receipt.captureChannel = 'runtime';",
      "receipt.order.push('entry-import-started');",
      'await import("./entry.ts");',
      "receipt.order.push('entry-import-complete');",
      "",
    ].join("\n"),
  );
  writeFileSync(join(sourceDirectory, "entry.ts"), `import ${JSON.stringify(PAGE_ALIAS)};\n`);
  await build({
    root: sourceDirectory,
    configFile: false,
    cacheDir: join(scratch, "vite-cache"),
    clearScreen: false,
    logLevel: "error",
    base: "/",
    resolve: {
      alias: [
        { find: PAGE_ALIAS, replacement: PAGE_ENTRY },
        { find: "@", replacement: ROOT },
      ],
    },
    build: {
      outDir: distributionDirectory,
      emptyOutDir: true,
      target: "es2022",
      minify: true,
      sourcemap: true,
      manifest: true,
    },
  });
  mkdirSync(join(distributionDirectory, "vrm"), { recursive: true });
  copyFileSync(BUNDLED_VRM_FIXTURE, join(distributionDirectory, "vrm/sample.vrm"));
  const assets = walkFiles(distributionDirectory);
  const port = await findFreePort();
  let previewServer: PreviewServer | null = null;
  let browser: Browser | null = null;
  let diagnostics: VrmSurfaceBrushBrowserDiagnostics;
  let benchmark: unknown;
  try {
    previewServer = await preview({
      root: sourceDirectory,
      configFile: false,
      clearScreen: false,
      logLevel: "error",
      build: { outDir: distributionDirectory },
      preview: {
        host: "127.0.0.1",
        port,
        strictPort: true,
        headers: {
          "Cache-Control": "no-store",
          "Content-Security-Policy": CONTENT_SECURITY_POLICY,
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      },
    });
    browser = await chromium.launch({ headless: true, args: [...CHROMIUM_ARGS] });
    const browserSession = await browser.newBrowserCDPSession();
    const commandLine = await browserSession.send("Browser.getBrowserCommandLine") as {
      arguments?: unknown;
    };
    await browserSession.detach();
    const actualLaunchArgs = stringArray(commandLine.arguments)
      ? commandLine.arguments
      : [];
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    diagnostics = observePage(page, browser.version());
    (diagnostics as { launchArgs: readonly string[] }).launchArgs = actualLaunchArgs;
    const response = await page.goto(`http://127.0.0.1:${port}/`, {
      waitUntil: "load",
      timeout: 30_000,
    });
    (diagnostics as { responseHeaders: typeof diagnostics.responseHeaders }).responseHeaders = {
      contentSecurityPolicy: (await response?.headerValue("content-security-policy")) ?? "",
      crossOriginOpenerPolicy: (await response?.headerValue("cross-origin-opener-policy")) ?? "",
      crossOriginEmbedderPolicy: (await response?.headerValue("cross-origin-embedder-policy")) ?? "",
    };
    benchmark = await waitForBenchmark(page);
  } finally {
    await browser?.close().catch(() => undefined);
    await previewServer?.close().catch(() => undefined);
  }
  const validationIssues = validateVrmSurfaceBrushBrowserEvidence(
    benchmark,
    diagnostics,
    assets,
    CONTENT_SECURITY_POLICY,
  );
  const artifact: VrmSurfaceBrushBrowserArtifact = {
    schemaVersion: VRM_SURFACE_BRUSH_BROWSER_REPORT_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    status: validationIssues.length === 0 ? "pass" : "fail",
    pass: validationIssues.length === 0,
    benchmark,
    diagnostics,
    productionBuild: {
      mode: "vite-production-build",
      assets,
      scratchDirectory: scratch,
      bundledVrmFixture: "apps/web/public/vrm/sample.vrm",
    },
    validationIssues,
  };
  writeJson(options.resultPath ?? TRACKED_RESULT, artifact);
  return artifact;
}

async function main(): Promise<void> {
  const resultPath = process.env.TOONSPECTRUM_VRM_SURFACE_BRUSH_RESULT ?? TRACKED_RESULT;
  try {
    const artifact = await runVrmSurfaceBrushBrowserBenchmark({ resultPath });
    console.log(JSON.stringify({
      status: artifact.status,
      pass: artifact.pass,
      result: resultPath,
      browser: nested(artifact.benchmark, "browser"),
      controlledCases: nested(artifact.benchmark, "controlledCases"),
      seamControl: nested(artifact.benchmark, "seamControl"),
      cancellationControl: nested(artifact.benchmark, "cancellationControl"),
      uploadRollbackControl: nested(artifact.benchmark, "uploadRollbackControl"),
      bundledVrmFixture: nested(artifact.benchmark, "bundledVrmFixture"),
      validationIssues: artifact.validationIssues,
    }, null, 2));
    process.exitCode = artifact.pass ? 0 : 1;
  } catch (error) {
    const failure: VrmSurfaceBrushBrowserArtifact = {
      schemaVersion: VRM_SURFACE_BRUSH_BROWSER_REPORT_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      status: "fail",
      pass: false,
      benchmark: {
        schemaVersion: VRM_SURFACE_BRUSH_BROWSER_REPORT_SCHEMA_VERSION,
        status: "error",
        pass: false,
        error: error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack ?? null }
          : { name: "NonError", message: String(error) },
      },
      diagnostics: emptyDiagnostics(),
      productionBuild: {
        mode: "vite-production-build",
        assets: [],
        scratchDirectory: "unavailable",
        bundledVrmFixture: "apps/web/public/vrm/sample.vrm",
      },
      validationIssues: ["benchmark orchestrator failed"],
    };
    writeJson(resultPath, failure);
    console.error(error);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : null;
if (invokedPath === import.meta.url) void main();
