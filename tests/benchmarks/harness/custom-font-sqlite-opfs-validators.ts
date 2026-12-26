export const CUSTOM_FONT_SQLITE_OPFS_REPORT_SCHEMA_VERSION = 1 as const;
export const CUSTOM_FONT_SQLITE_OPFS_RESULT_GLOBAL =
  "__TOONSPECTRUM_CUSTOM_FONT_SQLITE_OPFS_RESULT__";
export const CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES = 30;
export const CUSTOM_FONT_MEDIUM_MIN_BYTES = 5 * 1024 * 1024;
export const CUSTOM_FONT_MEDIUM_MAX_BYTES = 30 * 1024 * 1024;
export const CUSTOM_FONT_LARGEST_TTC_MAX_BYTES = 128 * 1024 * 1024;

type JsonRecord = Record<string, unknown>;
export type FontFormat = "ttf" | "otf" | "ttc" | "woff" | "woff2";

export interface CustomFontFixtureDescriptor {
  readonly id: "cjk-medium" | "largest-ttc";
  readonly class: "cjk-5-30-mib" | "largest-ttc-under-128-mib";
  readonly url: string;
  readonly sourcePath: string;
  readonly fileName: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly contentHash: `sha256:${string}`;
  readonly format: FontFormat;
  readonly mimeType: string;
  readonly licenseCaveat: string;
}

export interface CustomFontSqliteOpfsDiagnostics {
  readonly browserVersion: string;
  readonly consoleErrors: readonly string[];
  readonly consoleWarnings: readonly string[];
  readonly pageErrors: readonly string[];
  readonly requestFailures: readonly string[];
  readonly errorResponses: readonly string[];
  readonly requests: readonly Readonly<{
    method: string;
    resourceType: string;
    url: string;
  }>[];
  readonly responses: readonly Readonly<{ status: number; url: string }>[];
  readonly responseHeaders: Readonly<{
    contentSecurityPolicy: string;
    crossOriginOpenerPolicy: string;
    crossOriginEmbedderPolicy: string;
    crossOriginResourcePolicy: string;
  }>;
}

export interface CustomFontProductionAssetReceipt {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface CustomFontSqliteOpfsArtifact {
  readonly schemaVersion: typeof CUSTOM_FONT_SQLITE_OPFS_REPORT_SCHEMA_VERSION;
  readonly generatedAt: string;
  readonly status: "pass" | "fail" | "unsupported";
  readonly pass: boolean;
  readonly fontSources: readonly CustomFontFixtureDescriptor[];
  readonly benchmark: unknown;
  readonly diagnostics: CustomFontSqliteOpfsDiagnostics;
  readonly productionBuild: Readonly<{
    mode: "vite-production-build";
    assets: readonly string[];
    assetReceipts: readonly CustomFontProductionAssetReceipt[];
    fontBytesBundled: false;
    scratchDirectory: string;
  }>;
  readonly validationIssues: readonly string[];
}

function record(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

export function nested(value: unknown, ...keys: readonly string[]): unknown {
  let current: unknown = value;
  for (const key of keys) current = record(current)?.[key];
  return current;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sha256Valid(value: unknown): boolean {
  return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
}

function distributionValid(value: unknown, count: number): boolean {
  const candidate = record(value);
  const samples = candidate?.samplesMs;
  if (
    candidate?.sampleCount !== count
    || candidate?.percentileMethod !== "nearest-rank-ceil"
    || !Array.isArray(samples)
    || samples.length !== count
    || !samples.every((sample) => (finite(sample) ?? -1) >= 0)
  ) return false;
  const sorted = [...samples as number[]].sort((left, right) => left - right);
  const at = (quantile: number): number => {
    const index = Math.max(0, Math.ceil(quantile * sorted.length) - 1);
    return sorted[Math.min(sorted.length - 1, index)] ?? 0;
  };
  const close = (actual: unknown, expected: number): boolean => {
    const numeric = finite(actual);
    return numeric !== null && Math.abs(numeric - expected) <= 0.0002;
  };
  return close(candidate.p50Ms, at(0.5))
    && close(candidate.p95Ms, at(0.95))
    && close(candidate.p99Ms, at(0.99));
}

function memoryReceiptHonest(value: unknown): boolean {
  const receipt = record(value);
  if (!receipt) return false;
  for (const [metric, reason] of [
    ["performanceMemory", "performanceMemoryUnavailableReason"],
    ["userAgentSpecificMemory", "userAgentSpecificMemoryUnavailableReason"],
  ] as const) {
    const measured = receipt[metric];
    const unavailableReason = receipt[reason];
    if (measured === null) {
      if (typeof unavailableReason !== "string" || unavailableReason.length === 0) return false;
    } else if (record(measured) === null || unavailableReason !== null) {
      return false;
    }
  }
  return true;
}

function fallbackZero(value: unknown): boolean {
  const receipt = record(value);
  return receipt?.indexedDbAccessCount === 0
    && receipt.localStorageAccessCount === 0
    && receipt.memoryDatabaseOpenCount === 0
    && receipt.memoryAssetStoreCount === 0
    && receipt.totalFallbackCount === 0;
}

export function validateCustomFontSqliteOpfsEvidence(
  benchmark: unknown,
  diagnostics: CustomFontSqliteOpfsDiagnostics,
  fontSources: readonly CustomFontFixtureDescriptor[],
  productionAssets: readonly string[],
  assetReceipts: readonly CustomFontProductionAssetReceipt[],
): readonly string[] {
  const issues: string[] = [];
  if (
    nested(benchmark, "status") !== "ok"
    || nested(benchmark, "pass") !== true
    || nested(benchmark, "primary", "status") !== "ok"
    || nested(benchmark, "primary", "pass") !== true
    || nested(benchmark, "primary", "execution")
      !== "vite-production-build-chromium-module-dedicated-worker-real-sqlite-opfs-sahpool-product-cas"
  ) {
    issues.push("browser did not produce passing custom-font production evidence");
  }

  const mediumSource = fontSources.find(({ id }) => id === "cjk-medium");
  const largestSource = fontSources.find(({ id }) => id === "largest-ttc");
  if (
    fontSources.length !== 2
    || !mediumSource
    || mediumSource.byteLength < CUSTOM_FONT_MEDIUM_MIN_BYTES
    || mediumSource.byteLength > CUSTOM_FONT_MEDIUM_MAX_BYTES
    || !sha256Valid(mediumSource.sha256)
    || mediumSource.contentHash !== `sha256:${mediumSource.sha256}`
    || !largestSource
    || largestSource.format !== "ttc"
    || largestSource.byteLength <= CUSTOM_FONT_MEDIUM_MAX_BYTES
    || largestSource.byteLength > CUSTOM_FONT_LARGEST_TTC_MAX_BYTES
    || !sha256Valid(largestSource.sha256)
    || largestSource.contentHash !== `sha256:${largestSource.sha256}`
    || fontSources.some(({ licenseCaveat }) => !licenseCaveat.includes("not copied")
      || !licenseCaveat.includes("no redistribution"))
  ) {
    issues.push("system CJK font source classes, receipts, or license caveat are incomplete");
  }

  const opened = nested(benchmark, "primary", "authority", "openedOpfsDatabaseFilenames");
  const installed = nested(benchmark, "primary", "authority", "installedOpfsDirectories");
  if (
    nested(benchmark, "primary", "authority", "repository")
      !== "StudioCustomFontSqliteOpfsRepository"
    || nested(benchmark, "primary", "authority", "repositoryFactory")
      !== "createStudioCustomFontSqliteOpfsRepository-no-options"
    || nested(benchmark, "primary", "authority", "repositoryAuthority") !== "sqlite-opfs"
    || nested(benchmark, "primary", "authority", "runtimeAcquire")
      !== "acquireStudioLocalDatabase"
    || nested(benchmark, "primary", "authority", "requestedVfs") !== "opfs"
    || nested(benchmark, "primary", "authority", "sqliteOpfsDirectory")
      !== "toonstudio-studio-sqlite"
    || nested(benchmark, "primary", "authority", "sqliteDatabaseFilename")
      !== "studio-local-v12.db"
    || nested(benchmark, "primary", "authority", "expectedOpenFilename")
      !== "/studio-local-v12.db"
    || nested(benchmark, "primary", "authority", "casOpfsRoot")
      !== "toonstudio-studio-assets"
    || nested(benchmark, "primary", "authority", "casKind") !== "opfs"
    || nested(benchmark, "primary", "authority", "namespace")
      !== "studio-custom-font-library-v12"
    || nested(benchmark, "primary", "authority", "manifestKey") !== "manifest-v1"
    || nested(benchmark, "primary", "authority", "normalCloseCompleted") !== true
    || !Array.isArray(opened)
    || opened.length !== 1
    || opened[0] !== "/studio-local-v12.db"
    || !Array.isArray(installed)
    || installed.length !== 1
    || installed[0] !== "toonstudio-studio-sqlite"
  ) {
    issues.push("authority receipt does not prove the real shared SQLite/OPFS product repository");
  }

  if (
    nested(benchmark, "primary", "support", "wasm") !== true
    || nested(benchmark, "primary", "support", "opfs") !== true
    || nested(benchmark, "primary", "capabilities", "dedicatedWorker") !== true
    || nested(benchmark, "primary", "capabilities", "secureContext") !== true
    || nested(benchmark, "primary", "capabilities", "crossOriginIsolated") !== true
    || nested(benchmark, "primary", "capabilities", "navigatorStorageGetDirectory") !== true
    || nested(benchmark, "primary", "capabilities", "syncAccessHandle") !== true
    || nested(benchmark, "primary", "capabilities", "cryptoSubtle") !== true
    || nested(benchmark, "primary", "capabilities", "webLocks") !== true
  ) {
    issues.push("required Dedicated Worker/SQLite/OPFS/crypto/Web Locks capabilities are incomplete");
  }

  for (const lane of ["medium", "largestTtc"] as const) {
    if (
      nested(benchmark, "primary", "classes", lane, "saveCycles")
        !== CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES
      || nested(benchmark, "primary", "classes", lane, "loadCycles")
        !== CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES
      || nested(benchmark, "primary", "classes", lane, "saveMismatchCount") !== 0
      || nested(benchmark, "primary", "classes", lane, "loadMismatchCount") !== 0
      || nested(benchmark, "primary", "classes", lane, "exactAfterEveryRepositoryVerifiedLoad")
        !== true
      || nested(benchmark, "primary", "classes", lane, "exactExplicitShaAfterLoads") !== true
      || !sha256Valid(nested(benchmark, "primary", "classes", lane, "finalExplicitSha256"))
      || !distributionValid(
        nested(benchmark, "primary", "classes", lane, "saveDistribution"),
        CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES,
      )
      || !distributionValid(
        nested(benchmark, "primary", "classes", lane, "loadDistribution"),
        CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES,
      )
    ) {
      issues.push(`${lane} does not retain 30 exact save/load samples and SHA verification`);
    }
  }

  if (
    nested(benchmark, "primary", "finalLibrary", "count") !== 2
    || nested(benchmark, "primary", "finalLibrary", "mediumExact") !== true
    || nested(benchmark, "primary", "finalLibrary", "largestTtcExact") !== true
    || nested(benchmark, "primary", "finalLibrary", "manifestCanonical") !== true
    || nested(benchmark, "primary", "finalLibrary", "manifestContainsBinaryEncoding") !== false
    || nested(benchmark, "primary", "operationCounts", "measuredSaves")
      !== CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES * 2
    || nested(benchmark, "primary", "operationCounts", "measuredLoads")
      !== CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES * 2
  ) {
    issues.push("final two-font canonical manifest or operation counts are incomplete");
  }

  const reopenReceipts = nested(benchmark, "normalReopen", "receipts");
  if (
    nested(benchmark, "normalReopen", "pass") !== true
    || nested(benchmark, "normalReopen", "normalCloseReopenInFreshWorker") !== true
    || nested(benchmark, "normalReopen", "recoveryCycles")
      !== CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES
    || nested(benchmark, "normalReopen", "allRecoverySamplesPassed") !== true
    || !distributionValid(
      nested(benchmark, "normalReopen", "reopenDatabaseDistribution"),
      CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES,
    )
    || !distributionValid(
      nested(benchmark, "normalReopen", "verifiedListDistribution"),
      CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES,
    )
    || !distributionValid(
      nested(benchmark, "normalReopen", "recoveryDistribution"),
      CUSTOM_FONT_SQLITE_OPFS_OPERATION_SAMPLES,
    )
    || (finite(nested(benchmark, "normalReopen", "recoveryLatencyMs")) ?? -1) < 0
    || !Array.isArray(reopenReceipts)
    || reopenReceipts.length !== 2
    || reopenReceipts.some((receipt) => record(receipt)?.exact !== true)
  ) {
    issues.push("normal close/reopen did not recover both exact fonts in a fresh Worker");
  }

  const decodeReceipts = nested(benchmark, "fontFace", "decodeReceipts");
  if (
    nested(benchmark, "fontFace", "pass") !== true
    || !Array.isArray(decodeReceipts)
    || decodeReceipts.length !== 2
    || decodeReceipts.some((receipt) => record(receipt)?.pass !== true)
    || nested(benchmark, "fontFace", "render", "deterministic") !== true
    || !sha256Valid(nested(benchmark, "fontFace", "render", "firstPixelSha256"))
    || nested(benchmark, "fontFace", "render", "firstPixelSha256")
      !== nested(benchmark, "fontFace", "render", "secondPixelSha256")
    || !sha256Valid(nested(benchmark, "fontFace", "render", "firstPngSha256"))
    || nested(benchmark, "fontFace", "render", "firstPngSha256")
      !== nested(benchmark, "fontFace", "render", "secondPngSha256")
    || (finite(nested(benchmark, "fontFace", "render", "nonWhitePixels")) ?? 0) <= 1_000
  ) {
    issues.push("recovered ArrayBuffer FontFace decode or deterministic CJK canvas render failed");
  }

  if (
    nested(benchmark, "faults", "pass") !== true
    || nested(benchmark, "faults", "missingCasObject", "failClosed", "pass") !== true
    || nested(benchmark, "faults", "corruptCasObject", "failClosed", "pass") !== true
    || nested(benchmark, "faults", "metadataMismatch", "failClosed", "pass") !== true
    || nested(benchmark, "faults", "missingCasObject", "recoveryExact") !== true
    || nested(benchmark, "faults", "corruptCasObject", "recoveryExact") !== true
    || nested(benchmark, "faults", "metadataMismatch", "recoveryExact") !== true
    || nested(benchmark, "faults", "partialListsReturned") !== 0
    || nested(benchmark, "faults", "silentFallbacks") !== 0
  ) {
    issues.push("missing/corrupt CAS or metadata mismatch did not fail closed and recover exactly");
  }

  if (
    nested(benchmark, "forcedTermination", "pass") !== true
    || nested(benchmark, "forcedTermination", "workerTerminateCalled") !== true
    || nested(benchmark, "forcedTermination", "committedReceipt", "manifestCommitted") !== true
    || nested(benchmark, "forcedTermination", "committedReceipt", "closeCalledBeforeReceipt")
      !== false
    || nested(benchmark, "forcedTermination", "recovery", "pass") !== true
    || nested(benchmark, "forcedTermination", "recovery", "exactHashAndBytes") !== true
    || !distributionValid(
      nested(benchmark, "forcedTermination", "internalRecoveryDistribution"),
      1,
    )
    || !distributionValid(
      nested(benchmark, "forcedTermination", "pageRecoveryDistribution"),
      1,
    )
    || (finite(nested(benchmark, "forcedTermination", "forcedRecoveryElapsedMs")) ?? -1) < 0
  ) {
    issues.push("forced Dedicated Worker termination did not recover the committed exact font");
  }

  for (const fallback of [
    nested(benchmark, "primary", "fallback"),
    nested(benchmark, "normalReopen", "fallback"),
    nested(benchmark, "faults", "fallback"),
    nested(benchmark, "forcedTermination", "committedReceipt", "fallback"),
    nested(benchmark, "forcedTermination", "recovery", "fallback"),
  ]) {
    if (!fallbackZero(fallback)) {
      issues.push("localStorage, IndexedDB, memory DB, or memory CAS fallback was observed");
      break;
    }
  }

  if (
    !memoryReceiptHonest(nested(benchmark, "primary", "memory", "before"))
    || !memoryReceiptHonest(nested(benchmark, "primary", "memory", "after"))
    || !memoryReceiptHonest(nested(benchmark, "pageMemory", "before"))
    || !memoryReceiptHonest(nested(benchmark, "pageMemory", "after"))
  ) {
    issues.push("memory evidence is estimated or omits an unavailable reason");
  }

  if (
    !productionAssets.some((asset) => asset.endsWith(".wasm"))
    || !productionAssets.some((asset) =>
      asset.includes("custom-font-sqlite-opfs-browser-worker") && asset.endsWith(".js"))
    || fontSources.some((source) => assetReceipts.some((asset) =>
      asset.bytes === source.byteLength || asset.sha256 === source.sha256))
  ) {
    issues.push("production bundle lacks Worker/WASM or contains a system-font payload");
  }

  const pageViolations = nested(benchmark, "pageSecurityPolicyViolations");
  const workerViolations = nested(benchmark, "primary", "securityPolicyViolations");
  if (
    !Array.isArray(pageViolations)
    || pageViolations.length !== 0
    || !Array.isArray(workerViolations)
    || workerViolations.length !== 0
  ) {
    issues.push("page or Worker reported CSP violations");
  }
  if (
    diagnostics.consoleErrors.length > 0
    || diagnostics.consoleWarnings.length > 0
    || diagnostics.pageErrors.length > 0
    || diagnostics.requestFailures.length > 0
    || diagnostics.errorResponses.length > 0
  ) {
    issues.push("Chromium diagnostics contain console/page/network errors or warnings");
  }
  if (
    diagnostics.responseHeaders.crossOriginOpenerPolicy !== "same-origin"
    || diagnostics.responseHeaders.crossOriginEmbedderPolicy !== "require-corp"
    || diagnostics.responseHeaders.crossOriginResourcePolicy !== "same-origin"
    || !diagnostics.responseHeaders.contentSecurityPolicy.includes("wasm-unsafe-eval")
  ) {
    issues.push("preview response lacks required COOP/COEP/CORP/wasm CSP headers");
  }
  return issues;
}
