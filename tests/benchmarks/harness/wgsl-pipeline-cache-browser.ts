/**
 * Production Vite build -> Chromium Metal WebGPU evidence for the bounded WGSL
 * pipeline cache. Run from the repository root:
 *
 *   pnpm exec tsx tests/benchmarks/harness/wgsl-pipeline-cache-browser.ts
 */

import {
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
  WGSL_PIPELINE_CACHE_BENCHMARK_SAMPLES,
  WGSL_PIPELINE_CACHE_BOOTSTRAP_ORDER,
  WGSL_PIPELINE_CACHE_CONTENT_SECURITY_POLICY,
  WGSL_PIPELINE_CACHE_REPORT_SCHEMA_VERSION,
  WGSL_PIPELINE_CACHE_WEBGPU_ARGS,
  actualBrowserCommandLineIsJitSafe,
  bootstrapReceiptIsValid,
  exactStringArray,
  nested,
  record,
  validateWgslPipelineCacheArtifact,
  validateWgslPipelineCacheEvidence,
  type WgslPipelineCacheBootstrapReceipt,
  type WgslPipelineCacheBrowserArtifact,
  type WgslPipelineCacheBrowserDiagnostics,
  type WgslPipelineCacheCspPositiveControl,
} from "./wgsl-pipeline-cache-validators";

import type { Browser, Page } from "playwright";
import type { PreviewServer } from "vite";


export {
  WGSL_PIPELINE_CACHE_BENCHMARK_SAMPLES,
  WGSL_PIPELINE_CACHE_BOOTSTRAP_ORDER,
  WGSL_PIPELINE_CACHE_CONTENT_SECURITY_POLICY,
  WGSL_PIPELINE_CACHE_REPORT_SCHEMA_VERSION,
  WGSL_PIPELINE_CACHE_WEBGPU_ARGS,
  actualBrowserCommandLineIsJitSafe,
  validateWgslPipelineCacheArtifact,
  validateWgslPipelineCacheEvidence,
  type WgslPipelineCacheBootstrapReceipt,
  type WgslPipelineCacheBrowserArtifact,
  type WgslPipelineCacheBrowserDiagnostics,
  type WgslPipelineCacheCspPositiveControl,
};

export const WGSL_PIPELINE_CACHE_RESULT_GLOBAL =
  "__TOONSPECTRUM_WGSL_PIPELINE_CACHE_RESULT__";
export const WGSL_PIPELINE_CACHE_CSP_VIOLATIONS_GLOBAL =
  "__TOONSPECTRUM_WGSL_PIPELINE_CACHE_CSP_VIOLATIONS__";
export const WGSL_PIPELINE_CACHE_BOOTSTRAP_RECEIPT_GLOBAL =
  "__TOONSPECTRUM_WGSL_PIPELINE_CACHE_BOOTSTRAP_RECEIPT__";

const RESULT_TIMEOUT_MS = 5 * 60 * 1_000;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const PAGE_ENTRY = join(
  ROOT,
  "tests/benchmarks/harness/wgsl-pipeline-cache-browser-page.ts",
);
const TRACKED_RESULT = join(
  ROOT,
  "tests/benchmarks/results/wgsl-pipeline-cache.json",
);
const PAGE_ALIAS = "virtual:wgsl-pipeline-cache-browser-page";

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
      server.close((error) => (error ? rejectPort(error) : resolvePort(port)));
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

export function createWgslPipelineCacheCspBootstrapSource(): string {
  return [
    "// Observe strict-CSP before any dependency-bearing module can evaluate.",
    `const cspViolationsGlobal = ${JSON.stringify(WGSL_PIPELINE_CACHE_CSP_VIOLATIONS_GLOBAL)};`,
    `const bootstrapReceiptGlobal = ${JSON.stringify(WGSL_PIPELINE_CACHE_BOOTSTRAP_RECEIPT_GLOBAL)};`,
    "const cspViolations = [];",
    "const bootstrapOrder = [];",
    "globalThis[cspViolationsGlobal] = cspViolations;",
    "const bootstrapReceipt = { schemaVersion: 1, order: bootstrapOrder };",
    "globalThis[bootstrapReceiptGlobal] = bootstrapReceipt;",
    'document.addEventListener("securitypolicyviolation", (event) => {',
    '  const directive = typeof event.effectiveDirective === "string" ? event.effectiveDirective : "unknown";',
    '  const blocked = typeof event.blockedURI === "string" && event.blockedURI.length > 0 ? event.blockedURI : "inline";',
    "  cspViolations.push(`${directive}: ${blocked}`);",
    "});",
    'bootstrapOrder.push("csp-listener-installed");',
    "// Preserve the realm object and all existing properties; disable only Zod parser codegen.",
    "const existingZodConfig = globalThis.__zod_globalConfig;",
    'const zodConfig = existingZodConfig && typeof existingZodConfig === "object"',
    "  ? existingZodConfig",
    "  : {};",
    "if (zodConfig !== existingZodConfig) globalThis.__zod_globalConfig = zodConfig;",
    "zodConfig.jitless = true;",
    'bootstrapOrder.push("zod-jitless-configured");',
    'bootstrapOrder.push("entry-import-started");',
    'await import("./entry.ts");',
    "",
  ].join("\n");
}

function createHtml(): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    "<title>WGSL pipeline cache benchmark</title>",
    "</head>",
    "<body>",
    '<script type="module" src="/bootstrap.ts"></script>',
    "</body>",
    "</html>",
  ].join("");
}

function emptyDiagnostics(): WgslPipelineCacheBrowserDiagnostics {
  return {
    browserVersion: "unavailable",
    launchArgs: WGSL_PIPELINE_CACHE_WEBGPU_ARGS,
    actualBrowserCommandLine: [],
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    requestFailures: [],
    errorResponses: [],
    cspViolations: [],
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
  actualBrowserCommandLine: readonly string[],
): WgslPipelineCacheBrowserDiagnostics {
  const diagnostics: {
    browserVersion: string;
    launchArgs: readonly string[];
    actualBrowserCommandLine: readonly string[];
    consoleErrors: string[];
    consoleWarnings: string[];
    pageErrors: string[];
    requestFailures: string[];
    errorResponses: string[];
    cspViolations: string[];
    responseHeaders: WgslPipelineCacheBrowserDiagnostics["responseHeaders"];
  } = {
    ...emptyDiagnostics(),
    browserVersion,
    actualBrowserCommandLine,
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    requestFailures: [],
    errorResponses: [],
    cspViolations: [],
  };
  page.on("console", (message) => {
    if (message.type() === "error") diagnostics.consoleErrors.push(message.text());
    if (message.type() === "warning") diagnostics.consoleWarnings.push(message.text());
  });
  page.on("pageerror", (error) => diagnostics.pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    diagnostics.requestFailures.push(
      `${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "unknown"}`,
    );
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      diagnostics.errorResponses.push(`${response.status()} ${response.url()}`);
    }
  });
  return diagnostics;
}

async function waitForBenchmark(page: Page): Promise<unknown> {
  await page.waitForFunction(
    (key) => (window as unknown as Record<string, unknown>)[key] !== undefined,
    WGSL_PIPELINE_CACHE_RESULT_GLOBAL,
    { timeout: RESULT_TIMEOUT_MS },
  );
  return page.evaluate(
    (key) => (window as unknown as Record<string, unknown>)[key],
    WGSL_PIPELINE_CACHE_RESULT_GLOBAL,
  );
}

async function chromiumCommandLine(browser: Browser): Promise<readonly string[]> {
  const session = await browser.newBrowserCDPSession();
  try {
    const response = (await session.send("Browser.getBrowserCommandLine")) as {
      readonly arguments?: unknown;
    };
    if (!exactStringArray(response.arguments) || response.arguments.length === 0) {
      throw new Error("CDP Browser.getBrowserCommandLine returned no argv");
    }
    return [...response.arguments];
  } finally {
    await session.detach().catch(() => undefined);
  }
}

async function runCspPositiveControl(
  browser: Browser,
  baseUrl: string,
): Promise<WgslPipelineCacheCspPositiveControl> {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  try {
    const page = await context.newPage();
    const response = await page.goto(`${baseUrl}?mode=csp-control`, {
      waitUntil: "load",
      timeout: 30_000,
    });
    const result = record(await waitForBenchmark(page));
    const violations = result?.cspViolations;
    const responseContentSecurityPolicy =
      (await response?.headerValue("content-security-policy")) ?? "";
    if (
      result?.schemaVersion !== WGSL_PIPELINE_CACHE_REPORT_SCHEMA_VERSION ||
      result.mode !== "csp-control" ||
      result.status !== "ok" ||
      result.pass !== true ||
      result.attempted !== true ||
      result.blocked !== true ||
      result.errorName !== "EvalError" ||
      !exactStringArray(violations) ||
      !violations.includes("script-src: eval") ||
      responseContentSecurityPolicy !==
        WGSL_PIPELINE_CACHE_CONTENT_SECURITY_POLICY ||
      !bootstrapReceiptIsValid(result.bootstrapReceipt)
    ) {
      throw new Error(
        `strict-CSP positive control failed: ${JSON.stringify(result)}`,
      );
    }
    return {
      freshContext: true,
      sameStrictCsp: true,
      attempted: true,
      blocked: true,
      errorName: "EvalError",
      violationCount: violations.length,
      observedPatterns: [...violations],
      responseContentSecurityPolicy,
      bootstrapReceipt:
        result.bootstrapReceipt as unknown as WgslPipelineCacheBootstrapReceipt,
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export async function runWgslPipelineCacheBrowserBenchmark(
  options: { scratchDirectory?: string; resultPath?: string } = {},
): Promise<WgslPipelineCacheBrowserArtifact> {
  const scratch =
    options.scratchDirectory ??
    mkdtempSync(join(tmpdir(), "toonstudio-wgsl-pipeline-cache-"));
  const sourcePath = join(scratch, "production-source");
  const distributionPath = join(scratch, "production-dist");
  mkdirSync(sourcePath, { recursive: true });
  mkdirSync(distributionPath, { recursive: true });
  const sourceDirectory = realpathSync(sourcePath);
  const distributionDirectory = realpathSync(distributionPath);
  writeFileSync(join(sourceDirectory, "index.html"), createHtml());
  writeFileSync(
    join(sourceDirectory, "bootstrap.ts"),
    createWgslPipelineCacheCspBootstrapSource(),
  );
  writeFileSync(
    join(sourceDirectory, "entry.ts"),
    `import ${JSON.stringify(PAGE_ALIAS)};\n`,
  );
  await build({
    root: sourceDirectory,
    configFile: false,
    cacheDir: join(scratch, "vite-cache"),
    clearScreen: false,
    logLevel: "error",
    base: "/",
    resolve: { alias: [{ find: PAGE_ALIAS, replacement: PAGE_ENTRY }] },
    build: {
      outDir: distributionDirectory,
      emptyOutDir: true,
      target: "es2022",
      minify: true,
      sourcemap: true,
      manifest: true,
    },
  });
  const assets = walkFiles(distributionDirectory);
  const port = await findFreePort();
  let previewServer: PreviewServer | null = null;
  let browser: Browser | null = null;
  let diagnostics: WgslPipelineCacheBrowserDiagnostics;
  let benchmark: unknown;
  let cspPositiveControl: WgslPipelineCacheCspPositiveControl;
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
          "Content-Security-Policy": WGSL_PIPELINE_CACHE_CONTENT_SECURITY_POLICY,
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      },
    });
    browser = await chromium.launch({
      headless: true,
      args: [...WGSL_PIPELINE_CACHE_WEBGPU_ARGS],
    });
    const actualBrowserCommandLine = await chromiumCommandLine(browser);
    const baseUrl = `http://127.0.0.1:${port}/`;
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    diagnostics = observePage(
      page,
      browser.version(),
      actualBrowserCommandLine,
    );
    const response = await page.goto(baseUrl, {
      waitUntil: "load",
      timeout: 30_000,
    });
    (diagnostics as { responseHeaders: typeof diagnostics.responseHeaders })
      .responseHeaders = {
      contentSecurityPolicy:
        (await response?.headerValue("content-security-policy")) ?? "",
      crossOriginOpenerPolicy:
        (await response?.headerValue("cross-origin-opener-policy")) ?? "",
      crossOriginEmbedderPolicy:
        (await response?.headerValue("cross-origin-embedder-policy")) ?? "",
    };
    benchmark = await waitForBenchmark(page);
    const pageCspViolations = nested(benchmark, "cspViolations");
    if (
      Array.isArray(pageCspViolations) &&
      pageCspViolations.every((value) => typeof value === "string")
    ) {
      (diagnostics as unknown as { cspViolations: string[] }).cspViolations.push(
        ...(pageCspViolations as string[]),
      );
    }
    cspPositiveControl = await runCspPositiveControl(browser, baseUrl);
  } finally {
    await browser?.close().catch(() => undefined);
    await previewServer?.close().catch(() => undefined);
  }
  const validationIssues = validateWgslPipelineCacheEvidence(
    benchmark,
    diagnostics,
    assets,
    cspPositiveControl,
  );
  const benchmarkStatus = nested(benchmark, "status");
  const status: WgslPipelineCacheBrowserArtifact["status"] =
    benchmarkStatus === "unsupported"
      ? "unsupported"
      : diagnostics.cspViolations.length > 0
        ? "quarantined"
      : validationIssues.length === 0
        ? "pass"
        : "fail";
  const artifact: WgslPipelineCacheBrowserArtifact = {
    schemaVersion: WGSL_PIPELINE_CACHE_REPORT_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    status,
    pass: status === "pass",
    benchmark,
    diagnostics,
    cspPositiveControl,
    productionBuild: {
      mode: "vite-production-build",
      assets,
      scratchDirectory: scratch,
    },
    validationIssues,
  };
  writeJson(options.resultPath ?? TRACKED_RESULT, artifact);
  return artifact;
}

async function main(): Promise<void> {
  const resultPath =
    process.env.TOONSPECTRUM_WGSL_PIPELINE_CACHE_RESULT ?? TRACKED_RESULT;
  try {
    const artifact = await runWgslPipelineCacheBrowserBenchmark({ resultPath });
    console.log(
      JSON.stringify(
        {
          status: artifact.status,
          pass: artifact.pass,
          result: resultPath,
          adapter: nested(artifact.benchmark, "adapter"),
          uncached: nested(
            artifact.benchmark,
            "approaches",
            "uncachedRepeatedCreation",
          ),
          cached: nested(
            artifact.benchmark,
            "approaches",
            "cachedValueUpdates",
          ),
          comparison: nested(artifact.benchmark, "comparison"),
          gates: nested(artifact.benchmark, "gates"),
          validationIssues: artifact.validationIssues,
        },
        null,
        2,
      ),
    );
    process.exitCode =
      artifact.status === "pass" ? 0 : artifact.status === "unsupported" ? 2 : 1;
  } catch (error) {
    const failure: WgslPipelineCacheBrowserArtifact = {
      schemaVersion: WGSL_PIPELINE_CACHE_REPORT_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      status: "fail",
      pass: false,
      benchmark: {
        schemaVersion: WGSL_PIPELINE_CACHE_REPORT_SCHEMA_VERSION,
        status: "error",
        pass: false,
        error:
          error instanceof Error
            ? { name: error.name, message: error.message, stack: error.stack ?? null }
            : { name: "NonError", message: String(error) },
      },
      diagnostics: emptyDiagnostics(),
      cspPositiveControl: null,
      productionBuild: {
        mode: "vite-production-build",
        assets: [],
        scratchDirectory: "unavailable",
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
  : "";
if (invokedPath === import.meta.url) await main();
