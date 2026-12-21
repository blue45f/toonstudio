#!/usr/bin/env node
/// <reference types="node" />

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CLOUDFLARE_R2_LARGE_ASSET_BUCKET } from "../deploy/cloudflare-static/src/large-static-assets";

import { isCloudflareAccountId, readLocalWranglerOAuthToken } from "./lib/cloudflare-local-oauth.mjs";
import {
  CONFIRM_PRUNE_FLAG,
  DEFAULT_LIVE_BASE_URL,
  DEFAULT_MAX_DELETE_RATIO,
  DEFAULT_PUBLIC_TREE_REF,
  LARGE_ASSET_KEY_PATTERNS,
  R2_PROTECTED_PREFIXES,
  USAGE_TEXT,
  collectDistReferences,
  collectLiveReferences,
  extractAssetReferencesFromText,
  extractViteManifestReferences,
  listPublicFilesFromGit,
  normalizeObjectKey,
  parsePruneCliArgs,
  validateLiveBaseUrl,
  type PrefixSummary,
  type ProtectionReason,
  type ProtectionReferenceSet,
  type PruneCandidate,
  type PruneCliArgs,
  type PruneMode,
  type PrunePlan,
  type PruneReport,
  type PruneRuntimeOptions,
  type PruneSafetyEvaluation,
} from "./lib/r2-stale-prune-refs.mts";
import {
  createRequestPacer,
  listR2Objects,
  r2RetryDelayMs,
  type R2RemoteObject,
  type RequestPacer,
} from "./sync-cloudflare-r2-assets.mts";

export {
  CONFIRM_PRUNE_FLAG,
  DEFAULT_LIVE_BASE_URL,
  DEFAULT_MAX_DELETE_RATIO,
  DEFAULT_PUBLIC_TREE_REF,
  LARGE_ASSET_KEY_PATTERNS,
  R2_PROTECTED_PREFIXES,
  collectDistReferences,
  collectLiveReferences,
  extractAssetReferencesFromText,
  extractViteManifestReferences,
  listPublicFilesFromGit,
  normalizeObjectKey,
  parsePruneCliArgs,
  validateLiveBaseUrl,
  type PrefixSummary,
  type ProtectionReason,
  type ProtectionReferenceSet,
  type PruneCandidate,
  type PruneCliArgs,
  type PruneMode,
  type PrunePlan,
  type PruneReport,
  type PruneRuntimeOptions,
  type PruneSafetyEvaluation,
};

const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
export const DEFAULT_DELETE_REQUESTS_PER_SECOND = 3;
const DELETE_REQUEST_ATTEMPTS = 5;
const DEFAULT_NETWORK_RETRY_BASE_MS = 1_000;
const MAX_NETWORK_RETRY_DELAY_MS = 16_000;

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, milliseconds));
}

function emptyReasonCounts(): Record<ProtectionReason, number> {
  return {
    "public-file": 0,
    "r2-protected-prefix": 0,
    "live-manifest": 0,
    "live-html": 0,
    "live-chunk": 0,
    "dist-manifest": 0,
    "dist-html": 0,
    "dist-chunk": 0,
    "manifest-sidecar": 0,
    "keep-key": 0,
    "keep-prefix": 0,
  };
}

function summarizeByPrefix(items: readonly { readonly key: string; readonly size: number }[]): PrefixSummary[] {
  const buckets = new Map<string, { count: number; bytes: number }>();
  for (const item of items) {
    const segments = item.key.split("/");
    const directories = segments.slice(0, -1);
    const prefix = directories.length === 0
      ? "(root)"
      : `${directories.slice(0, Math.min(3, directories.length)).join("/")}/`;
    const current = buckets.get(prefix) ?? { count: 0, bytes: 0 };
    current.count += 1;
    current.bytes += item.size;
    buckets.set(prefix, current);
  }
  return [...buckets.entries()]
    .map(([prefix, stats]) => ({ prefix, count: stats.count, bytes: stats.bytes }))
    .sort((left, right) => right.bytes - left.bytes || left.prefix.localeCompare(right.prefix));
}

function matchesAnyLargeAssetPattern(key: string): boolean {
  return LARGE_ASSET_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

/**
 * 객체 키별 보호 사유를 판정한다. 하나라도 해당하면 삭제 후보에서 무조건 제외한다.
 * 매니페스트·HTML·청크로 보호된 키의 `.br`/`.gz` 사전 압축 사이드카도 함께 보호한다.
 */
export function buildProtectionReasonsForKey(
  key: string,
  refs: ProtectionReferenceSet,
): ProtectionReason[] {
  const reasons: ProtectionReason[] = [];
  if (refs.publicFiles.has(key)) reasons.push("public-file");
  if (R2_PROTECTED_PREFIXES.some((prefix) => key.startsWith(prefix))) {
    reasons.push("r2-protected-prefix");
  }
  if (refs.liveManifestRefs.has(key)) reasons.push("live-manifest");
  if (refs.liveHtmlRefs.has(key)) reasons.push("live-html");
  if (refs.liveChunkRefs.has(key)) reasons.push("live-chunk");
  if (refs.distManifestRefs.has(key)) reasons.push("dist-manifest");
  if (refs.distHtmlRefs.has(key)) reasons.push("dist-html");
  if (refs.distChunkRefs.has(key)) reasons.push("dist-chunk");
  if (key.endsWith(".br") || key.endsWith(".gz")) {
    const baseKey = key.slice(0, -3);
    if (
      refs.liveManifestRefs.has(baseKey)
      || refs.liveHtmlRefs.has(baseKey)
      || refs.liveChunkRefs.has(baseKey)
      || refs.distManifestRefs.has(baseKey)
      || refs.distHtmlRefs.has(baseKey)
      || refs.distChunkRefs.has(baseKey)
    ) {
      reasons.push("manifest-sidecar");
    }
  }
  if (refs.keepKeys.has(key)) reasons.push("keep-key");
  if (refs.keepPrefixes.some((prefix) => key.startsWith(prefix))) {
    reasons.push("keep-prefix");
  }
  return reasons;
}

/** 원격 버킷 전체 목록과 보호 집합으로 삭제 후보 계획과 안전 상한 판정을 계산한다. */
export function planR2StaleAssetPrune(
  remoteObjects: ReadonlyMap<string, R2RemoteObject>,
  refs: ProtectionReferenceSet,
  options: {
    readonly mode: PruneMode;
    readonly maxDeleteRatio?: number;
    readonly maxDeleteCount?: number | null;
  },
): PrunePlan {
  const maxDeleteRatio = options.maxDeleteRatio ?? DEFAULT_MAX_DELETE_RATIO;
  const maxDeleteCount = options.maxDeleteCount ?? null;
  const protectedReasonCounts = emptyReasonCounts();
  const protectedPrefixDeleteCounts: Record<string, number> = Object.fromEntries(
    R2_PROTECTED_PREFIXES.map((prefix) => [prefix, 0]),
  );

  let totalBytes = 0;
  let protectedCount = 0;
  let protectedBytes = 0;
  const candidates: PruneCandidate[] = [];

  for (const [key, object] of remoteObjects) {
    totalBytes += object.size;
    const reasons = buildProtectionReasonsForKey(key, refs);
    if (reasons.length > 0) {
      protectedCount += 1;
      protectedBytes += object.size;
      for (const reason of reasons) {
        protectedReasonCounts[reason] += 1;
      }
      continue;
    }
    candidates.push({
      key,
      size: object.size,
      etag: object.etag,
      ...(object.storageClass === undefined ? {} : { storageClass: object.storageClass }),
    });
    for (const prefix of R2_PROTECTED_PREFIXES) {
      if (key.startsWith(prefix)) {
        protectedPrefixDeleteCounts[prefix] = (protectedPrefixDeleteCounts[prefix] ?? 0) + 1;
      }
    }
  }

  candidates.sort((left, right) => right.size - left.size || left.key.localeCompare(right.key));
  const candidateBytes = candidates.reduce((sum, item) => sum + item.size, 0);
  const deleteRatio = totalBytes > 0 ? candidateBytes / totalBytes : 0;
  const ratioExceeded = totalBytes > 0 && deleteRatio >= maxDeleteRatio;
  const countExceeded = maxDeleteCount !== null && candidates.length > maxDeleteCount;
  const blockedReasons: string[] = [];
  if (ratioExceeded) {
    blockedReasons.push(
      `삭제 대상 비율(${(deleteRatio * 100).toFixed(2)}%)이 상한(${(maxDeleteRatio * 100).toFixed(2)}%) 이상입니다.`,
    );
  }
  if (countExceeded) {
    blockedReasons.push(
      `삭제 대상 수(${candidates.length}건)가 상한(${maxDeleteCount}건)을 초과했습니다.`,
    );
  }

  return {
    mode: options.mode,
    bucket: CLOUDFLARE_R2_LARGE_ASSET_BUCKET,
    totalObjects: remoteObjects.size,
    totalBytes,
    protectedCount,
    protectedBytes,
    protectedReasonCounts,
    protectedPrefixDeleteCounts,
    candidateCount: candidates.length,
    candidateBytes,
    deleteRatio,
    candidates,
    candidateByPrefix: summarizeByPrefix(candidates),
    largeAssetCandidates: candidates.filter((item) => matchesAnyLargeAssetPattern(item.key)),
    safety: {
      maxDeleteRatio,
      maxDeleteCount,
      ratioExceeded,
      countExceeded,
      blocked: blockedReasons.length > 0,
      reason: blockedReasons.length > 0 ? blockedReasons.join(" ") : null,
    },
  };
}

export function assertPrunePlanSafeToDelete(plan: PrunePlan): void {
  for (const prefix of R2_PROTECTED_PREFIXES) {
    if ((plan.protectedPrefixDeleteCounts[prefix] ?? 0) > 0) {
      throw new Error(`보호 접두사(${prefix}) 객체가 삭제 후보에 포함돼 즉시 중단합니다.`);
    }
  }
  if (plan.safety.blocked) {
    throw new Error(`R2 GC 안전 상한에 걸려 삭제를 중단했습니다: ${plan.safety.reason}`);
  }
}

async function deleteR2Object(
  key: string,
  accountId: string,
  token: string,
  pacer: RequestPacer,
  fetchImpl: typeof fetch,
  networkRetryBaseMs: number,
): Promise<Response> {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  const url = `${CLOUDFLARE_API}/accounts/${accountId}/r2/buckets/${CLOUDFLARE_R2_LARGE_ASSET_BUCKET}/objects/${encodedKey}`;
  for (let attempt = 1; ; attempt += 1) {
    await pacer.wait();
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "DELETE",
        headers: { authorization: `Bearer ${token}` },
        redirect: "error",
      });
    } catch (error) {
      if (attempt === DELETE_REQUEST_ATTEMPTS) throw error;
      const delay = Math.min(MAX_NETWORK_RETRY_DELAY_MS, networkRetryBaseMs * 2 ** (attempt - 1));
      console.warn(
        `R2 DELETE 네트워크 오류: ${Math.max(1, Math.ceil(delay / 1_000))}초 후 재시도 (${attempt}/${DELETE_REQUEST_ATTEMPTS})`,
      );
      if (delay > 0) await sleep(delay);
      continue;
    }
    const delay = response.ok
      ? null
      : r2RetryDelayMs(response.status, response.headers.get("retry-after"), attempt);
    if (delay === null || attempt === DELETE_REQUEST_ATTEMPTS) return response;
    await response.body?.cancel();
    console.warn(
      `R2 DELETE HTTP ${response.status}: ${Math.ceil(delay / 1_000)}초 후 재시도 (${attempt}/${DELETE_REQUEST_ATTEMPTS})`,
    );
    if (response.status === 429) pacer.pause(delay);
    else await sleep(delay);
  }
}

function writeReportFile(reportPath: string, report: PruneReport): void {
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

export function formatBytesHuman(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${bytes} B`;
}

/** 미참조·퇴역 R2 에셋 GC 실행기. 기본은 읽기 전용 dry-run이며, 이중 플래그 없이 DELETE하지 않는다. */
export async function pruneCloudflareR2StaleAssets(
  args: PruneCliArgs,
  runtime: PruneRuntimeOptions = {},
): Promise<PruneReport> {
  if (args.mode === "execute" && !args.confirmedExecute) {
    throw new Error(
      `실제 R2 삭제를 차단했습니다. --execute는 반드시 ${CONFIRM_PRUNE_FLAG}와 함께 지정해야 합니다.`,
    );
  }
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!isCloudflareAccountId(accountId)) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID에 점검할 계정 ID를 지정해 주세요.");
  }
  const token = args.useLocalOAuth
    ? readLocalWranglerOAuthToken()
    : process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!token) {
    throw new Error("R2 접근 인증(CLOUDFLARE_API_TOKEN 또는 --wrangler-oauth)이 필요합니다.");
  }

  const repoRoot = runtime.repoRoot ?? resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const fetchImpl = runtime.fetchImpl ?? fetch;
  const listObjectsImpl = runtime.listObjectsImpl ?? listR2Objects;
  const listPublicFilesImpl = runtime.listPublicFilesImpl ?? listPublicFilesFromGit;
  const deletePacer = runtime.deletePacer ?? createRequestPacer(DEFAULT_DELETE_REQUESTS_PER_SECOND);
  const networkRetryBaseMs = runtime.networkRetryBaseMs ?? DEFAULT_NETWORK_RETRY_BASE_MS;

  const actionsPerformed: string[] = [];
  const publicFiles = listPublicFilesImpl(repoRoot, args.publicTreeRef);
  actionsPerformed.push("GitLsTreePublic");

  let liveManifestRefs = new Set<string>();
  let liveHtmlRefs = new Set<string>();
  let liveChunkRefs = new Set<string>();
  let liveChunksScanned = 0;
  if (!args.skipLiveManifest) {
    const live = await collectLiveReferences(args.liveBaseUrl, fetchImpl);
    liveManifestRefs = live.liveManifestRefs;
    liveHtmlRefs = live.liveHtmlRefs;
    liveChunkRefs = live.liveChunkRefs;
    liveChunksScanned = live.liveChunksScanned;
    actionsPerformed.push("FetchLiveManifest", "FetchLiveHtml");
    if (liveChunksScanned > 0) actionsPerformed.push("FetchLiveTargetedChunks");
  }

  let distManifestRefs = new Set<string>();
  let distHtmlRefs = new Set<string>();
  let distChunkRefs = new Set<string>();
  let distChunksScanned = 0;
  if (args.distDirectory) {
    const dist = collectDistReferences(args.distDirectory);
    distManifestRefs = dist.distManifestRefs;
    distHtmlRefs = dist.distHtmlRefs;
    distChunkRefs = dist.distChunkRefs;
    distChunksScanned = dist.distChunksScanned;
    actionsPerformed.push("ScanDistManifest", "ScanDistHtml", "ScanDistChunks");
  }

  if (liveManifestRefs.size === 0 && distManifestRefs.size === 0) {
    throw new Error("라이브·로컬 manifest 참조가 모두 비어 있어 삭제 판정을 중단합니다.");
  }

  const remoteObjects = await listObjectsImpl(accountId!, token, networkRetryBaseMs);
  actionsPerformed.push("ListObjects");

  const refs: ProtectionReferenceSet = {
    publicFiles,
    liveManifestRefs,
    liveHtmlRefs,
    liveChunkRefs,
    liveChunksScanned,
    distManifestRefs,
    distHtmlRefs,
    distChunkRefs,
    distChunksScanned,
    keepKeys: new Set(args.keepKeys),
    keepPrefixes: args.keepPrefixes,
  };

  const plan = planR2StaleAssetPrune(remoteObjects, refs, {
    mode: args.mode,
    maxDeleteRatio: args.maxDeleteRatio,
    maxDeleteCount: args.maxDeleteCount,
  });

  const baseReport: PruneReport = {
    schema: "toonstudio.r2-stale-gc-report/1",
    generatedAt: new Date().toISOString(),
    mode: args.mode,
    bucket: plan.bucket,
    liveBaseUrl: args.skipLiveManifest ? null : args.liveBaseUrl,
    distDirectory: args.distDirectory,
    publicTreeRef: args.publicTreeRef,
    publicFileCount: publicFiles.size,
    referenceCounts: {
      liveManifest: liveManifestRefs.size,
      liveHtml: liveHtmlRefs.size,
      liveChunks: liveChunkRefs.size,
      liveChunksScanned,
      distManifest: distManifestRefs.size,
      distHtml: distHtmlRefs.size,
      distChunks: distChunkRefs.size,
      distChunksScanned,
    },
    totalObjects: plan.totalObjects,
    totalBytes: plan.totalBytes,
    protectedCount: plan.protectedCount,
    protectedBytes: plan.protectedBytes,
    protectedReasonCounts: plan.protectedReasonCounts,
    protectedPrefixDeleteCounts: plan.protectedPrefixDeleteCounts,
    candidateCount: plan.candidateCount,
    candidateBytes: plan.candidateBytes,
    deleteRatio: plan.deleteRatio,
    maxDeleteRatio: plan.safety.maxDeleteRatio,
    maxDeleteCount: plan.safety.maxDeleteCount,
    safetyGuardBlocked: plan.safety.blocked,
    safetyGuardReason: plan.safety.reason,
    candidateByPrefix: plan.candidateByPrefix,
    largeAssetCandidates: plan.largeAssetCandidates,
    candidateKeys: plan.candidates.map((item) => item.key),
    actionsPerformed,
  };

  if (args.mode === "dry-run") {
    if (args.reportPath) writeReportFile(args.reportPath, baseReport);
    return baseReport;
  }

  assertPrunePlanSafeToDelete(plan);

  const deletedKeys: string[] = [];
  const failedKeys: Array<{ readonly key: string; readonly reason: string }> = [];
  let deleteAttempted = false;

  for (const candidate of plan.candidates) {
    deleteAttempted = true;
    try {
      const response = await deleteR2Object(
        candidate.key,
        accountId!,
        token,
        deletePacer,
        fetchImpl,
        networkRetryBaseMs,
      );
      if (response.ok) {
        await response.body?.cancel();
        deletedKeys.push(candidate.key);
        continue;
      }
      await response.body?.cancel();
      const reason = `HTTP ${response.status}`;
      failedKeys.push({ key: candidate.key, reason });
      if (response.status === 401 || response.status === 403) {
        break;
      }
    } catch {
      failedKeys.push({ key: candidate.key, reason: "네트워크 오류" });
    }
  }

  const finalReport: PruneReport = {
    ...baseReport,
    deletedKeys,
    failedKeys,
    actionsPerformed: deleteAttempted ? [...actionsPerformed, "DeleteObject"] : actionsPerformed,
  };
  if (args.reportPath) writeReportFile(args.reportPath, finalReport);
  if (failedKeys.length > 0) {
    throw new Error(
      `R2 삭제 중 ${failedKeys.length}건이 실패했습니다 (성공 ${deletedKeys.length}건). 첫 오류: ${failedKeys[0]!.reason}`,
    );
  }
  return finalReport;
}

function printSummary(report: PruneReport, reportPath: string | null): void {
  console.log(
    `R2 GC [${report.mode}] 버킷=${report.bucket} 전체=${report.totalObjects}건 (${formatBytesHuman(report.totalBytes)})`,
  );
  console.log(
    `  보호=${report.protectedCount}건 (${formatBytesHuman(report.protectedBytes)}) | `
      + `삭제후보=${report.candidateCount}건 (${formatBytesHuman(report.candidateBytes)}, ${(report.deleteRatio * 100).toFixed(2)}%)`,
  );
  console.log(`  보호 사유 집계: ${JSON.stringify(report.protectedReasonCounts)}`);
  console.log(`  보호 접두사 삭제 후보 수: ${JSON.stringify(report.protectedPrefixDeleteCounts)}`);
  if (report.safetyGuardBlocked) {
    console.warn(`  [안전 상한 경고] ${report.safetyGuardReason}`);
  }
  if (report.largeAssetCandidates.length > 0) {
    console.log(`  대용량 런타임 삭제 후보 (${report.largeAssetCandidates.length}건):`);
    for (const item of report.largeAssetCandidates.slice(0, 20)) {
      console.log(`    - ${item.key} (${formatBytesHuman(item.size)})`);
    }
  }
  console.log("  상위 삭제 후보 접두사:");
  for (const row of report.candidateByPrefix.slice(0, 15)) {
    console.log(`    - ${row.prefix}: ${row.count}건 (${formatBytesHuman(row.bytes)})`);
  }
  if (report.deletedKeys) {
    console.log(`  실행 결과: 삭제 완료 ${report.deletedKeys.length}건, 실패 ${report.failedKeys?.length ?? 0}건`);
  }
  if (reportPath) {
    console.log(`  리포트 저장: ${reportPath}`);
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const originalCwd = process.cwd();
  const args = parsePruneCliArgs(process.argv.slice(2), originalCwd);
  if (args.help) {
    console.log(USAGE_TEXT);
    process.exit(0);
  }
  // 로컬 Wrangler OAuth CLI가 저장소 의존성을 찾도록 호출 위치를 저장소 루트로 고정한다.
  process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
  const report = await pruneCloudflareR2StaleAssets(args);
  printSummary(report, args.reportPath);
}
