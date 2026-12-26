/**
 * Actual Vite production build + Chromium module Dedicated Worker evidence for custom fonts.
 *
 * Reproduce from the repository root:
 *   pnpm exec tsx tests/benchmarks/harness/custom-font-sqlite-opfs-browser.ts
 *
 * Locally installed system-font bytes are streamed to the ephemeral preview origin. They are not
 * copied into the repository, scratch source, production bundle, screenshots, or result artifact.
 */

import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  readSync,
  realpathSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { build, preview, type Plugin, type PreviewServer } from "vite";

import {
  CUSTOM_FONT_LARGEST_TTC_MAX_BYTES,
  CUSTOM_FONT_MEDIUM_MAX_BYTES,
  CUSTOM_FONT_MEDIUM_MIN_BYTES,
  CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES,
  CUSTOM_FONT_SQLITE_OPFS_REPORT_SCHEMA_VERSION,
  CUSTOM_FONT_SQLITE_OPFS_RESULT_GLOBAL,
  nested,
  validateCustomFontSqliteOpfsEvidence,
  type CustomFontFixtureDescriptor,
  type CustomFontProductionAssetReceipt,
  type CustomFontSqliteOpfsArtifact,
  type CustomFontSqliteOpfsDiagnostics,
  type FontFormat,
} from "./custom-font-sqlite-opfs-validators";

export {
  CUSTOM_FONT_LARGEST_TTC_MAX_BYTES,
  CUSTOM_FONT_MEDIUM_MAX_BYTES,
  CUSTOM_FONT_MEDIUM_MIN_BYTES,
  CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES,
  CUSTOM_FONT_SQLITE_OPFS_REPORT_SCHEMA_VERSION,
  CUSTOM_FONT_SQLITE_OPFS_RESULT_GLOBAL,
  validateCustomFontSqliteOpfsEvidence,
};
export type {
  CustomFontFixtureDescriptor,
  CustomFontProductionAssetReceipt,
  CustomFontSqliteOpfsArtifact,
  CustomFontSqliteOpfsDiagnostics,
};

const RESULT_TIMEOUT_MS = 30 * 60 * 1_000;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const PAGE_ENTRY = join(
  ROOT,
  "tests/benchmarks/harness/custom-font-sqlite-opfs-browser-page.ts",
);
const TRACKED_RESULT = join(
  ROOT,
  "tests/benchmarks/results/custom-font-sqlite-opfs-browser.json",
);
const PAGE_ALIAS = "virtual:custom-font-sqlite-opfs-browser-page";
const FIXTURE_ROUTE_PREFIX = "/__custom-font-fixture__/";
const LICENSE_CAVEAT =
  "Locally installed macOS system font used only as benchmark input. The file is not copied, "
  + "committed, bundled, or redistributed; use and redistribution remain governed by the OS/font "
  + "license. This evidence grants no redistribution or embedding rights.";
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self'",
  "worker-src 'self'",
  "style-src 'none'",
  "img-src 'self' data:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

interface SelectedFontFixture extends CustomFontFixtureDescriptor {
  readonly sourcePath: string;
}

function sniffFontFormat(path: string): FontFormat {
  const descriptor = openSync(path, "r");
  try {
    const bytes = Buffer.alloc(4);
    if (readSync(descriptor, bytes, 0, 4, 0) !== 4) {
      throw new Error(`font is shorter than four bytes: ${path}`);
    }
    if (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0) return "ttf";
    const magic = bytes.toString("ascii");
    if (magic === "OTTO") return "otf";
    if (magic === "ttcf") return "ttc";
    if (magic === "true") return "ttf";
    if (magic === "wOFF") return "woff";
    if (magic === "wOF2") return "woff2";
    throw new Error(`unrecognized font magic ${JSON.stringify(magic)}: ${path}`);
  } finally {
    closeSync(descriptor);
  }
}

function fontMime(format: FontFormat): string {
  return {
    ttf: "font/ttf",
    otf: "font/otf",
    ttc: "font/collection",
    woff: "font/woff",
    woff2: "font/woff2",
  }[format];
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

function collectTtcFiles(directory: string, result: string[]): void {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) collectTtcFiles(path, result);
    else if (entry.isFile() && extname(entry.name).toLowerCase() === ".ttc") result.push(path);
  }
}

async function selectFontFixtures(): Promise<readonly SelectedFontFixture[]> {
  const preferredMedium = [
    // AppleGothic was measured first but Chromium 140 OTS rejects its legacy table directory
    // (bad rangeShift and missing required OS/2). Arial Unicode is the next local 5–30 MiB CJK
    // candidate and contains Korean, Japanese, and Chinese coverage for the render proof.
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/System/Library/Fonts/Supplemental/AppleMyungjo.ttf",
    "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
    "/System/Library/Fonts/ヒラギノ丸ゴ ProN W4.ttc",
  ];
  const mediumPath = preferredMedium.find((path) => {
    if (!existsSync(path)) return false;
    const size = statSync(path).size;
    return size >= CUSTOM_FONT_MEDIUM_MIN_BYTES && size <= CUSTOM_FONT_MEDIUM_MAX_BYTES;
  });
  if (!mediumPath) {
    throw new Error("no locally installed 5–30 MiB CJK font fixture is available");
  }

  const ttcFiles: string[] = [];
  for (const root of ["/System/Library/Fonts", "/Library/Fonts"]) collectTtcFiles(root, ttcFiles);
  const largestPath = ttcFiles
    .map((path) => ({ path, bytes: statSync(path).size }))
    .filter(({ bytes }) => bytes > CUSTOM_FONT_MEDIUM_MAX_BYTES
      && bytes <= CUSTOM_FONT_LARGEST_TTC_MAX_BYTES)
    .sort((left, right) => right.bytes - left.bytes || left.path.localeCompare(right.path))[0]?.path;
  if (!largestPath) {
    throw new Error("no locally installed 30–128 MiB TTC fixture is available");
  }

  const selected = [
    { id: "cjk-medium", class: "cjk-5-30-mib", path: mediumPath },
    { id: "largest-ttc", class: "largest-ttc-under-128-mib", path: largestPath },
  ] as const;
  return Promise.all(selected.map(async ({ id, class: fontClass, path }) => {
    const sourcePath = realpathSync(path);
    const byteLength = statSync(sourcePath).size;
    const sha256 = await sha256File(sourcePath);
    const format = sniffFontFormat(sourcePath);
    return {
      id,
      class: fontClass,
      url: `${FIXTURE_ROUTE_PREFIX}${id}`,
      sourcePath,
      fileName: basename(sourcePath),
      byteLength,
      sha256,
      contentHash: `sha256:${sha256}` as const,
      format,
      mimeType: fontMime(format),
      licenseCaveat: LICENSE_CAVEAT,
    };
  }));
}

function createFontFixturePlugin(fixtures: readonly SelectedFontFixture[]): Plugin {
  const byRoute = new Map(fixtures.map((fixture) => [fixture.url, fixture]));
  return {
    name: "toonstudio-custom-font-system-fixtures",
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        const requestUrl = request.url
          ? new URL(request.url, "http://127.0.0.1").pathname
          : "";
        const fixture = byRoute.get(requestUrl);
        if (!fixture) {
          next();
          return;
        }
        if (request.method !== "GET" && request.method !== "HEAD") {
          response.statusCode = 405;
          response.end("method not allowed");
          return;
        }
        response.statusCode = 200;
        response.setHeader("Content-Type", fixture.mimeType);
        response.setHeader("Content-Length", String(fixture.byteLength));
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        response.setHeader("X-Content-Type-Options", "nosniff");
        if (request.method === "HEAD") {
          response.end();
          return;
        }
        const stream = createReadStream(fixture.sourcePath);
        stream.once("error", (error) => {
          if (!response.headersSent) response.statusCode = 500;
          response.destroy(error);
        });
        stream.pipe(response);
      });
    },
  };
}

function walkFiles(directory: string, prefix = ""): string[] {
  return readdirSync(directory).flatMap((name) => {
    const absolute = join(directory, name);
    const relative = prefix ? `${prefix}/${name}` : name;
    return statSync(absolute).isDirectory()
      ? walkFiles(absolute, relative)
      : [relative];
  }).sort();
}

function assetReceipts(
  directory: string,
  assets: readonly string[],
): CustomFontProductionAssetReceipt[] {
  return assets.map((path) => {
    const bytes = readFileSync(join(directory, path));
    return {
      path,
      bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  });
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function findFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("could not allocate a custom-font OPFS benchmark port"));
        return;
      }
      server.close((error) => error ? reject(error) : resolvePort(address.port));
    });
  });
}

function createHtml(): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    "<title>Custom font SQLite OPFS production evidence</title>",
    "</head>",
    "<body>",
    "<main>",
    "<h1>Custom font SQLite OPFS production evidence</h1>",
    '<pre data-benchmark-output>running</pre>',
    "</main>",
    '<script type="module" src="/entry.ts"></script>',
    "</body>",
    "</html>",
  ].join("");
}

function observePage(page: Page, browserVersion: string): CustomFontSqliteOpfsDiagnostics {
  const diagnostics = {
    browserVersion,
    consoleErrors: [] as string[],
    consoleWarnings: [] as string[],
    pageErrors: [] as string[],
    requestFailures: [] as string[],
    errorResponses: [] as string[],
    requests: [] as Array<{ method: string; resourceType: string; url: string }>,
    responses: [] as Array<{ status: number; url: string }>,
    responseHeaders: {
      contentSecurityPolicy: "",
      crossOriginOpenerPolicy: "",
      crossOriginEmbedderPolicy: "",
      crossOriginResourcePolicy: "",
    },
  };
  page.on("console", (message) => {
    if (message.type() === "error") diagnostics.consoleErrors.push(message.text());
    if (message.type() === "warning") diagnostics.consoleWarnings.push(message.text());
  });
  page.on("pageerror", (error) => diagnostics.pageErrors.push(error.message));
  page.on("request", (request) => diagnostics.requests.push({
    method: request.method(),
    resourceType: request.resourceType(),
    url: request.url(),
  }));
  page.on("requestfailed", (request) => diagnostics.requestFailures.push(
    `${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "unknown"}`,
  ));
  page.on("response", (response) => {
    diagnostics.responses.push({ status: response.status(), url: response.url() });
    if (response.status() >= 400) {
      diagnostics.errorResponses.push(`${response.status()} ${response.url()}`);
    }
  });
  return diagnostics;
}

async function waitForResult(page: Page): Promise<unknown> {
  await page.waitForFunction(
    (name) => (window as unknown as Record<string, unknown>)[name] !== undefined,
    CUSTOM_FONT_SQLITE_OPFS_RESULT_GLOBAL,
    { timeout: RESULT_TIMEOUT_MS },
  );
  return page.evaluate(
    (name) => (window as unknown as Record<string, unknown>)[name],
    CUSTOM_FONT_SQLITE_OPFS_RESULT_GLOBAL,
  );
}

export async function runCustomFontSqliteOpfsBrowserEvidence(
  options: { scratchDirectory?: string; resultPath?: string } = {},
): Promise<CustomFontSqliteOpfsArtifact> {
  const fixtures = await selectFontFixtures();
  const scratch = options.scratchDirectory
    ?? mkdtempSync(join(tmpdir(), "toonstudio-custom-font-opfs-"));
  const sourceDirectory = join(scratch, "production-source");
  const distributionDirectory = join(scratch, "production-dist");
  mkdirSync(sourceDirectory, { recursive: true });
  mkdirSync(distributionDirectory, { recursive: true });
  const viteSourceDirectory = realpathSync(sourceDirectory);
  const viteDistributionDirectory = realpathSync(distributionDirectory);
  writeFileSync(join(sourceDirectory, "index.html"), createHtml());
  writeFileSync(join(sourceDirectory, "entry.ts"), `import ${JSON.stringify(PAGE_ALIAS)};\n`);
  const fixtureDefine = JSON.stringify(fixtures);
  const plugin = createFontFixturePlugin(fixtures);

  await build({
    root: viteSourceDirectory,
    configFile: false,
    cacheDir: join(scratch, "vite-cache"),
    clearScreen: false,
    logLevel: "error",
    base: "/",
    plugins: [plugin],
    define: { __CUSTOM_FONT_BENCHMARK_FIXTURES__: fixtureDefine },
    resolve: { alias: [{ find: PAGE_ALIAS, replacement: PAGE_ENTRY }] },
    build: {
      outDir: viteDistributionDirectory,
      emptyOutDir: true,
      target: "es2022",
      minify: true,
      sourcemap: true,
      manifest: true,
    },
  });
  const assets = walkFiles(viteDistributionDirectory);
  const receipts = assetReceipts(viteDistributionDirectory, assets);
  const fontBytesBundled = fixtures.some((fixture) => receipts.some((asset) =>
    asset.bytes === fixture.byteLength || asset.sha256 === fixture.sha256));
  if (fontBytesBundled) {
    throw new Error("system font bytes unexpectedly appeared in the production build");
  }

  const port = await findFreePort();
  let previewServer: PreviewServer | null = null;
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let diagnostics: CustomFontSqliteOpfsDiagnostics;
  let benchmark: unknown;
  try {
    previewServer = await preview({
      root: viteSourceDirectory,
      configFile: false,
      clearScreen: false,
      logLevel: "error",
      plugins: [plugin],
      build: { outDir: viteDistributionDirectory },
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
          "Origin-Agent-Cluster": "?1",
          "X-Content-Type-Options": "nosniff",
        },
      },
    });
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--enable-precise-memory-info"],
    });
    context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    diagnostics = observePage(page, browser.version());
    const response = await page.goto(`http://127.0.0.1:${port}/`, {
      waitUntil: "load",
      timeout: 30_000,
    });
    (diagnostics as { responseHeaders: CustomFontSqliteOpfsDiagnostics["responseHeaders"] })
      .responseHeaders = {
        contentSecurityPolicy: await response?.headerValue("content-security-policy") ?? "",
        crossOriginOpenerPolicy: await response?.headerValue("cross-origin-opener-policy") ?? "",
        crossOriginEmbedderPolicy: await response?.headerValue("cross-origin-embedder-policy") ?? "",
        crossOriginResourcePolicy:
          await response?.headerValue("cross-origin-resource-policy") ?? "",
      };
    benchmark = await waitForResult(page);
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    await previewServer?.close().catch(() => undefined);
  }

  const publicFixtures: CustomFontFixtureDescriptor[] = fixtures.map((fixture) => ({ ...fixture }));
  const validationIssues = validateCustomFontSqliteOpfsEvidence(
    benchmark,
    diagnostics,
    publicFixtures,
    assets,
    receipts,
  );
  const browserStatus = nested(benchmark, "status");
  const status: CustomFontSqliteOpfsArtifact["status"] = browserStatus === "unsupported"
    ? "unsupported"
    : validationIssues.length === 0 ? "pass" : "fail";
  const artifact: CustomFontSqliteOpfsArtifact = {
    schemaVersion: CUSTOM_FONT_SQLITE_OPFS_REPORT_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    status,
    pass: status === "pass",
    fontSources: publicFixtures,
    benchmark,
    diagnostics,
    productionBuild: {
      mode: "vite-production-build",
      assets,
      assetReceipts: receipts,
      fontBytesBundled: false,
      scratchDirectory: scratch,
    },
    validationIssues,
  };
  writeJson(options.resultPath ?? TRACKED_RESULT, artifact);
  return artifact;
}

function emptyDiagnostics(): CustomFontSqliteOpfsDiagnostics {
  return {
    browserVersion: "unavailable",
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    requestFailures: [],
    errorResponses: [],
    requests: [],
    responses: [],
    responseHeaders: {
      contentSecurityPolicy: "",
      crossOriginOpenerPolicy: "",
      crossOriginEmbedderPolicy: "",
      crossOriginResourcePolicy: "",
    },
  };
}

async function main(): Promise<void> {
  const resultPath = process.env.TOONSPECTRUM_CUSTOM_FONT_OPFS_RESULT ?? TRACKED_RESULT;
  try {
    const artifact = await runCustomFontSqliteOpfsBrowserEvidence({
      scratchDirectory: process.env.TOONSPECTRUM_CUSTOM_FONT_OPFS_VERIFY_DIR,
      resultPath,
    });
    console.log(JSON.stringify({
      status: artifact.status,
      pass: artifact.pass,
      result: resultPath,
      browserVersion: artifact.diagnostics.browserVersion,
      fontSources: artifact.fontSources,
      medium: nested(artifact.benchmark, "primary", "classes", "medium"),
      largestTtc: nested(artifact.benchmark, "primary", "classes", "largestTtc"),
      normalReopen: nested(artifact.benchmark, "normalReopen"),
      fontFace: nested(artifact.benchmark, "fontFace"),
      faults: nested(artifact.benchmark, "faults"),
      forcedTermination: nested(artifact.benchmark, "forcedTermination"),
      diagnostics: artifact.diagnostics,
      validationIssues: artifact.validationIssues,
    }, null, 2));
    process.exitCode = artifact.status === "pass" ? 0 : artifact.status === "unsupported" ? 2 : 1;
  } catch (error) {
    const failure: CustomFontSqliteOpfsArtifact = {
      schemaVersion: CUSTOM_FONT_SQLITE_OPFS_REPORT_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      status: "fail",
      pass: false,
      fontSources: [],
      benchmark: {
        status: "error",
        error: error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack ?? null }
          : { name: "NonError", message: String(error) },
      },
      diagnostics: emptyDiagnostics(),
      productionBuild: {
        mode: "vite-production-build",
        assets: [],
        assetReceipts: [],
        fontBytesBundled: false,
        scratchDirectory:
          process.env.TOONSPECTRUM_CUSTOM_FONT_OPFS_VERIFY_DIR ?? "unavailable",
      },
      validationIssues: ["benchmark orchestrator failed before valid browser evidence"],
    };
    writeJson(resultPath, failure);
    console.error(error);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (invokedPath === import.meta.url) await main();
