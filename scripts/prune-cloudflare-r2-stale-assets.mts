#!/usr/bin/env node
/// <reference types="node" />

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CLOUDFLARE_BUNDLE_V2_PATH_PREFIX,
  CLOUDFLARE_R2_LARGE_ASSET_BUCKET,
  CLOUDFLARE_SEARCH_RANGE_INDEX_PATH_PREFIX,
  CLOUDFLARE_WASM_CAS_PATH_PREFIX,
} from "../deploy/cloudflare-static/src/large-static-assets";

import { isCloudflareAccountId, readLocalWranglerOAuthToken } from "./lib/cloudflare-local-oauth.mjs";
import {
  createRequestPacer,
  listR2Objects,
  r2RetryDelayMs,
  type R2RemoteObject,
  type RequestPacer,
} from "./sync-cloudflare-r2-assets.mts";

const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
export const DEFAULT_LIVE_BASE_URL = "https://www.toonstudio.cloud";
export const CONFIRM_PRUNE_FLAG = "--confirm-prune-stale-r2";
export const DEFAULT_MAX_DELETE_RATIO = 0.5;
export const DEFAULT_DELETE_REQUESTS_PER_SECOND = 3;
export const DEFAULT_PUBLIC_TREE_REF = "HEAD";
const PUBLIC_DIRECTORY_PREFIX = "apps/web/public/";
const DELETE_REQUEST_ATTEMPTS = 5;
const DEFAULT_NETWORK_RETRY_BASE_MS = 1_000;
const MAX_NETWORK_RETRY_DELAY_MS = 16_000;
const LIVE_FETCH_TIMEOUT_MS = 30_000;
const LIVE_CHUNK_CONCURRENCY = 4;
const MAX_LIVE_TARGETED_CHUNKS = 120;
const FORBIDDEN_RETIRED_HOSTS = ["onrender.com", "vercel.app", "neon.tech", "supabase.co"] as const;

export const R2_PROTECTED_PREFIXES = [
  CLOUDFLARE_BUNDLE_V2_PATH_PREFIX.slice(1),
  CLOUDFLARE_WASM_CAS_PATH_PREFIX.slice(1),
  CLOUDFLARE_SEARCH_RANGE_INDEX_PATH_PREFIX.slice(1),
  "turbo-cache/",
] as const;

export const LARGE_ASSET_KEY_PATTERNS = [
  /^assets\/tag2pix-[A-Za-z0-9._-]+\.onnx$/u,
  /^assets\/opencascade\.wasm-[A-Za-z0-9._-]+\.wasm$/u,
  /^assets\/whisper-base-decoder-merged-q8-[A-Za-z0-9._-]+\.onnx$/u,
  /^assets\/ort-wasm-simd-threaded\.[A-Za-z0-9._-]+$/u,
] as const;

const TARGETED_LIVE_CHUNK_NAME_PATTERN =
  /(?:tag2pix|onnx|whisper|opencascade|ort-wasm|colorize|model-registry|wasm64)/iu;

const PATH_ASSET_REFERENCE_PATTERN =
  /(?:^|["'`(\s=:,])(?:https?:\/\/[^/"'`\s)]+)?(?:\/|\.\.?\/)?((?:assets|brand|vrm|models|audio|fonts|images|i18n)\/[A-Za-z0-9._~%/-]+)/gu;

const BARE_LARGE_ASSET_REFERENCE_PATTERN =
  /\b((?:tag2pix|opencascade\.wasm|whisper-base-decoder-merged-q8)-[A-Za-z0-9._-]+\.(?:onnx|wasm)|ort-wasm-simd-threaded\.[A-Za-z0-9._-]+\.(?:wasm|m?js))/giu;

export type ProtectionReason =
  | "public-file"
  | "r2-protected-prefix"
  | "live-manifest"
  | "live-html"
  | "live-chunk"
  | "dist-manifest"
  | "dist-html"
  | "dist-chunk"
  | "manifest-sidecar"
  | "keep-key"
  | "keep-prefix";
export type PruneMode = "dry-run" | "execute";

export interface PruneCliArgs {
  readonly help: boolean;
  readonly mode: PruneMode;
  readonly confirmedExecute: boolean;
  readonly useLocalOAuth: boolean;
  readonly liveBaseUrl: string;
  readonly skipLiveManifest: boolean;
  readonly distDirectory: string | null;
  readonly publicTreeRef: string;
  readonly keepKeys: readonly string[];
  readonly keepPrefixes: readonly string[];
  readonly maxDeleteRatio: number;
  readonly maxDeleteCount: number | null;
  readonly reportPath: string | null;
}

export interface PruneCandidate {
  readonly key: string;
  readonly size: number;
  readonly etag: string;
  readonly storageClass?: string;
}

export interface PrefixSummary {
  readonly prefix: string;
  readonly count: number;
  readonly bytes: number;
}

export interface ProtectionReferenceSet {
  readonly publicFiles: ReadonlySet<string>;
  readonly liveManifestRefs: ReadonlySet<string>;
  readonly liveHtmlRefs: ReadonlySet<string>;
  readonly liveChunkRefs: ReadonlySet<string>;
  readonly liveChunksScanned: number;
  readonly distManifestRefs: ReadonlySet<string>;
  readonly distHtmlRefs: ReadonlySet<string>;
  readonly distChunkRefs: ReadonlySet<string>;
  readonly distChunksScanned: number;
  readonly keepKeys: ReadonlySet<string>;
  readonly keepPrefixes: readonly string[];
}

export interface PruneSafetyEvaluation {
  readonly maxDeleteRatio: number;
  readonly maxDeleteCount: number | null;
  readonly ratioExceeded: boolean;
  readonly countExceeded: boolean;
  readonly blocked: boolean;
  readonly reason: string | null;
}

export interface PrunePlan {
  readonly mode: PruneMode;
  readonly bucket: string;
  readonly totalObjects: number;
  readonly totalBytes: number;
  readonly protectedCount: number;
  readonly protectedBytes: number;
  readonly protectedReasonCounts: Record<ProtectionReason, number>;
  readonly protectedPrefixDeleteCounts: Record<string, number>;
  readonly candidateCount: number;
  readonly candidateBytes: number;
  readonly deleteRatio: number;
  readonly candidates: readonly PruneCandidate[];
  readonly candidateByPrefix: readonly PrefixSummary[];
  readonly largeAssetCandidates: readonly PruneCandidate[];
  readonly safety: PruneSafetyEvaluation;
}

export interface PruneReport {
  readonly schema: "toonstudio.r2-stale-gc-report/1";
  readonly generatedAt: string;
  readonly mode: PruneMode;
  readonly bucket: string;
  readonly liveBaseUrl: string | null;
  readonly distDirectory: string | null;
  readonly publicTreeRef: string;
  readonly publicFileCount: number;
  readonly referenceCounts: {
    readonly liveManifest: number;
    readonly liveHtml: number;
    readonly liveChunks: number;
    readonly liveChunksScanned: number;
    readonly distManifest: number;
    readonly distHtml: number;
    readonly distChunks: number;
    readonly distChunksScanned: number;
  };
  readonly totalObjects: number;
  readonly totalBytes: number;
  readonly protectedCount: number;
  readonly protectedBytes: number;
  readonly protectedReasonCounts: Record<ProtectionReason, number>;
  readonly protectedPrefixDeleteCounts: Record<string, number>;
  readonly candidateCount: number;
  readonly candidateBytes: number;
  readonly deleteRatio: number;
  readonly maxDeleteRatio: number;
  readonly maxDeleteCount: number | null;
  readonly safetyGuardBlocked: boolean;
  readonly safetyGuardReason: string | null;
  readonly candidateByPrefix: readonly PrefixSummary[];
  readonly largeAssetCandidates: readonly PruneCandidate[];
  readonly candidateKeys: readonly string[];
  readonly deletedKeys?: readonly string[];
  readonly failedKeys?: readonly { readonly key: string; readonly reason: string }[];
  readonly actionsPerformed: readonly string[];
}

export interface PruneRuntimeOptions {
  readonly repoRoot?: string;
  readonly fetchImpl?: typeof fetch;
  readonly deletePacer?: RequestPacer;
  readonly networkRetryBaseMs?: number;
  readonly listObjectsImpl?: (accountId: string, token: string, networkRetryBaseMs?: number) => Promise<Map<string, R2RemoteObject>>;
  readonly listPublicFilesImpl?: (repoRoot: string, ref: string) => Set<string>;
}

const USAGE_TEXT = [
  "사용법: pnpm exec tsx scripts/prune-cloudflare-r2-stale-assets.mts [옵션]",
  "",
  "기본 동작은 읽기 전용 --dry-run 입니다. 실제 DELETE는 --execute 와 --confirm-prune-stale-r2 가 모두 있을 때만 수행합니다.",
  "",
  "옵션:",
  "  --dry-run                     삭제 없이 대상·보호 집계만 계산 (기본값)",
  "  --execute                     실제 R2 DELETE 실행 (확인 플래그 필수)",
  `  ${CONFIRM_PRUNE_FLAG}  --execute 확인 플래그`,
  "  --wrangler-oauth              로컬 Wrangler OAuth 세션 사용 (CI 비허용)",
  `  --live-base-url <url>         라이브 배포 원점 (기본: ${DEFAULT_LIVE_BASE_URL})`,
  "  --dist <dir>                  로컬 빌드 dist 디렉터리(.vite/manifest.json·HTML·JS 청크) 추가 검사",
  "  --skip-live-manifest          라이브 조회 생략 (--dist 지정 시에만 허용)",
  `  --public-tree-ref <ref>       apps/web/public 기준 Git ref (기본: ${DEFAULT_PUBLIC_TREE_REF})`,
  "  --keep-key <key>              추가 보호할 정확 키 (반복 지정 가능)",
  "  --keep-prefix <prefix>        추가 보호할 접두사 (반복 지정 가능)",
  `  --max-delete-ratio <0..1>     삭제 바이트 비율 상한 (기본: ${DEFAULT_MAX_DELETE_RATIO}, 이상이면 차단)`,
  "  --max-delete-count <정수>     삭제 객체 수 상한 (초과 시 차단)",
  "  --report <path>               JSON 리포트 저장 경로",
  "  --help, -h                    도움말 출력",
].join("\n");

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

export function normalizeObjectKey(raw: string): string {
  const withoutFragmentOrQuery = raw.trim().split("#", 1)[0]!.split("?", 1)[0]!;
  return withoutFragmentOrQuery.replace(/^(?:\.\.?\/)+/u, "").replace(/^\/+/u, "");
}

function addNormalizedAssetKey(target: Set<string>, raw: string): void {
  const normalized = normalizeObjectKey(raw).replace(/[),.;'"]+$/u, "");
  if (!normalized || normalized.includes("..") || normalized.includes("\\")) return;
  target.add(normalized);
  try {
    const decoded = decodeURIComponent(normalized);
    if (decoded && decoded !== normalized && !decoded.includes("..")) {
      target.add(decoded);
    }
  } catch {
    // 잘못된 퍼센트 인코딩 조각은 원문만 유지한다.
  }
}

export function validateLiveBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("--live-base-url 값이 비어 있습니다.");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("--live-base-url은 유효한 HTTPS 원점이어야 합니다.");
  }
  if (
    parsed.protocol !== "https:"
    || parsed.username !== ""
    || parsed.password !== ""
    || parsed.search !== ""
    || parsed.hash !== ""
    || (parsed.pathname !== "/" && parsed.pathname !== "")
  ) {
    throw new Error("--live-base-url은 경로·쿼리·자격증명이 없는 HTTPS 원점이어야 합니다.");
  }
  const host = parsed.hostname.toLowerCase();
  if (FORBIDDEN_RETIRED_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
    throw new Error(`--live-base-url에 퇴역 호스트(${host})를 사용할 수 없습니다.`);
  }
  return parsed.origin;
}

export function parsePruneCliArgs(argv: readonly string[], originalCwd = process.cwd()): PruneCliArgs {
  let help = false;
  let explicitDryRun = false;
  let explicitExecute = false;
  let confirmedExecute = false;
  let useLocalOAuth = false;
  let liveBaseUrl = DEFAULT_LIVE_BASE_URL;
  let skipLiveManifest = false;
  let distDirectory: string | null = null;
  let publicTreeRef = DEFAULT_PUBLIC_TREE_REF;
  const keepKeys: string[] = [];
  const keepPrefixes: string[] = [];
  let maxDeleteRatio = DEFAULT_MAX_DELETE_RATIO;
  let maxDeleteCount: number | null = null;
  let reportPath: string | null = null;

  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index]!;
    if (raw === "--help" || raw === "-h") {
      help = true;
      continue;
    }
    if (raw === "--dry-run") {
      explicitDryRun = true;
      continue;
    }
    if (raw === "--execute") {
      explicitExecute = true;
      continue;
    }
    if (raw === CONFIRM_PRUNE_FLAG) {
      confirmedExecute = true;
      continue;
    }
    if (raw === "--wrangler-oauth") {
      useLocalOAuth = true;
      continue;
    }
    if (raw === "--skip-live-manifest") {
      skipLiveManifest = true;
      continue;
    }

    const eqIndex = raw.indexOf("=");
    const flag = eqIndex >= 0 ? raw.slice(0, eqIndex) : raw;
    const readValue = (): string => {
      if (eqIndex >= 0) {
        const inline = raw.slice(eqIndex + 1);
        if (!inline) throw new Error(`${flag} 값이 비어 있습니다.`);
        return inline;
      }
      const next = argv[index + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new Error(`${flag} 옵션에는 값이 필요합니다.`);
      }
      index += 1;
      return next;
    };

    switch (flag) {
      case "--live-base-url":
        liveBaseUrl = readValue();
        break;
      case "--dist":
        distDirectory = resolve(originalCwd, readValue());
        break;
      case "--public-tree-ref":
        publicTreeRef = readValue().trim();
        if (!publicTreeRef || publicTreeRef.startsWith("-")) {
          throw new Error("--public-tree-ref 값이 올바르지 않습니다.");
        }
        break;
      case "--keep-key": {
        const normalized = normalizeObjectKey(readValue());
        if (!normalized) throw new Error("--keep-key 값이 비어 있습니다.");
        keepKeys.push(normalized);
        break;
      }
      case "--keep-prefix": {
        const normalized = normalizeObjectKey(readValue());
        if (!normalized) throw new Error("--keep-prefix 값이 비어 있습니다.");
        keepPrefixes.push(normalized);
        break;
      }
      case "--max-delete-ratio": {
        const parsed = Number(readValue());
        if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1) {
          throw new Error("--max-delete-ratio는 0 초과 1 이하의 숫자여야 합니다.");
        }
        maxDeleteRatio = parsed;
        break;
      }
      case "--max-delete-count": {
        const text = readValue();
        const parsed = Number(text);
        if (!/^\d+$/u.test(text) || !Number.isSafeInteger(parsed) || parsed < 0) {
          throw new Error("--max-delete-count는 0 이상의 정수여야 합니다.");
        }
        maxDeleteCount = parsed;
        break;
      }
      case "--report":
        reportPath = resolve(originalCwd, readValue());
        break;
      default:
        throw new Error(`알 수 없는 옵션입니다: ${raw}\n${USAGE_TEXT}`);
    }
  }

  if (help) {
    return {
      help: true,
      mode: "dry-run",
      confirmedExecute: false,
      useLocalOAuth,
      liveBaseUrl,
      skipLiveManifest,
      distDirectory,
      publicTreeRef,
      keepKeys,
      keepPrefixes,
      maxDeleteRatio,
      maxDeleteCount,
      reportPath,
    };
  }

  if (explicitDryRun && explicitExecute) {
    throw new Error("--dry-run과 --execute는 동시에 지정할 수 없습니다.");
  }
  if (explicitExecute && !confirmedExecute) {
    throw new Error(
      `실제 R2 삭제를 차단했습니다. --execute는 반드시 ${CONFIRM_PRUNE_FLAG}와 함께 지정해야 합니다.`,
    );
  }
  if (confirmedExecute && !explicitExecute) {
    throw new Error(
      `${CONFIRM_PRUNE_FLAG}는 --execute와 함께 지정해야 합니다. 읽기 전용 점검은 --dry-run만 사용하세요.`,
    );
  }
  if (skipLiveManifest && !distDirectory) {
    throw new Error(
      "--skip-live-manifest는 --dist를 함께 지정해 로컬 manifest 검증이 보장될 때만 사용할 수 있습니다.",
    );
  }

  return {
    help: false,
    mode: explicitExecute ? "execute" : "dry-run",
    confirmedExecute,
    useLocalOAuth,
    liveBaseUrl: skipLiveManifest ? DEFAULT_LIVE_BASE_URL : validateLiveBaseUrl(liveBaseUrl),
    skipLiveManifest,
    distDirectory,
    publicTreeRef,
    keepKeys,
    keepPrefixes,
    maxDeleteRatio,
    maxDeleteCount,
    reportPath,
  };
}

/** Git 트리의 apps/web/public 현역 파일 목록을 NUL 구분자로 안전하게 읽는다. */
export function listPublicFilesFromGit(
  repoRoot: string,
  ref = DEFAULT_PUBLIC_TREE_REF,
): Set<string> {
  const result = spawnSync(
    "git",
    ["ls-tree", "-r", "-z", "--name-only", ref, "--", "apps/web/public"],
    {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (result.error || result.status !== 0) {
    throw new Error(`git ls-tree로 apps/web/public 현역 파일 목록을 읽지 못했습니다 (ref=${ref}).`);
  }
  const files = new Set<string>();
  for (const entry of result.stdout.split("\0")) {
    if (!entry || !entry.startsWith(PUBLIC_DIRECTORY_PREFIX)) continue;
    const key = normalizeObjectKey(entry.slice(PUBLIC_DIRECTORY_PREFIX.length));
    if (key) files.add(key);
  }
  if (files.size === 0) {
    throw new Error("apps/web/public 현역 파일 목록이 비어 있어 안전을 위해 중단합니다.");
  }
  return files;
}

interface ParsedViteManifest {
  readonly refs: Set<string>;
  readonly targetedChunkFiles: string[];
}

/** Vite manifest JSON에서 출력 파일·CSS·assets 참조를 추출하고 대용량 관련 JS 청크를 식별한다. */
export function extractViteManifestReferences(manifest: unknown): ParsedViteManifest {
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("Vite manifest JSON 형식이 올바르지 않아 삭제 판정을 중단합니다.");
  }
  const entries = Object.entries(manifest as Record<string, unknown>);
  if (entries.length === 0) {
    throw new Error("Vite manifest가 비어 있어 삭제 판정을 중단합니다.");
  }
  const refs = new Set<string>();
  const targetedChunkSet = new Set<string>();

  for (const [manifestKey, value] of entries) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    const file = typeof record.file === "string" ? record.file : null;
    if (file) {
      addNormalizedAssetKey(refs, file);
      if (
        /\.(?:m?js)$/iu.test(file)
        && (TARGETED_LIVE_CHUNK_NAME_PATTERN.test(manifestKey) || TARGETED_LIVE_CHUNK_NAME_PATTERN.test(file))
      ) {
        targetedChunkSet.add(normalizeObjectKey(file));
      }
    }
    if (Array.isArray(record.css)) {
      for (const cssPath of record.css) {
        if (typeof cssPath === "string") addNormalizedAssetKey(refs, cssPath);
      }
    }
    if (Array.isArray(record.assets)) {
      for (const assetPath of record.assets) {
        if (typeof assetPath === "string") addNormalizedAssetKey(refs, assetPath);
      }
    }
  }

  if (refs.size === 0) {
    throw new Error("Vite manifest에서 참조 파일을 하나도 찾지 못해 삭제 판정을 중단합니다.");
  }
  return { refs, targetedChunkFiles: [...targetedChunkSet].sort() };
}

/** HTML·JS·CSS 텍스트에서 정적 에셋 경로 및 대용량 런타임 파일명 참조를 추출한다. */
export function extractAssetReferencesFromText(text: string): Set<string> {
  const refs = new Set<string>();
  PATH_ASSET_REFERENCE_PATTERN.lastIndex = 0;
  let pathMatch: RegExpExecArray | null;
  while ((pathMatch = PATH_ASSET_REFERENCE_PATTERN.exec(text)) !== null) {
    if (pathMatch[1]) addNormalizedAssetKey(refs, pathMatch[1]);
  }
  BARE_LARGE_ASSET_REFERENCE_PATTERN.lastIndex = 0;
  let bareMatch: RegExpExecArray | null;
  while ((bareMatch = BARE_LARGE_ASSET_REFERENCE_PATTERN.exec(text)) !== null) {
    if (bareMatch[1]) addNormalizedAssetKey(refs, `assets/${bareMatch[1]}`);
  }
  return refs;
}

function walkFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

/** 로컬 dist 디렉터리의 .vite/manifest.json, HTML, JS/MJS/CSS 청크에서 참조 집합을 수집한다. */
export function collectDistReferences(distDirectory: string): {
  readonly distManifestRefs: Set<string>;
  readonly distHtmlRefs: Set<string>;
  readonly distChunkRefs: Set<string>;
  readonly distChunksScanned: number;
} {
  if (!existsSync(distDirectory) || !statSync(distDirectory).isDirectory()) {
    throw new Error(`--dist 디렉터리를 찾을 수 없습니다: ${distDirectory}`);
  }
  const manifestPath = resolve(distDirectory, ".vite/manifest.json");
  if (!existsSync(manifestPath)) {
    throw new Error(`--dist에 .vite/manifest.json이 없습니다: ${manifestPath}`);
  }
  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch {
    throw new Error(`--dist의 .vite/manifest.json을 파싱하지 못했습니다: ${manifestPath}`);
  }
  const distManifestRefs = extractViteManifestReferences(manifestJson).refs;
  const distHtmlRefs = new Set<string>();
  const distChunkRefs = new Set<string>();
  let distChunksScanned = 0;

  for (const filePath of walkFiles(distDirectory)) {
    const rel = relative(distDirectory, filePath).split(sep).join("/");
    if (rel.endsWith(".html")) {
      const html = readFileSync(filePath, "utf8");
      for (const ref of extractAssetReferencesFromText(html)) distHtmlRefs.add(ref);
      continue;
    }
    if ((rel.startsWith("assets/") || rel === "sw.js") && /\.(?:m?js|css)$/iu.test(rel)) {
      const content = readFileSync(filePath, "utf8");
      for (const ref of extractAssetReferencesFromText(content)) distChunkRefs.add(ref);
      distChunksScanned += 1;
    }
  }

  return { distManifestRefs, distHtmlRefs, distChunkRefs, distChunksScanned };
}

/** 라이브 배포 원점에서 /.vite/manifest.json, HTML, 대용량 관련 JS 청크 참조를 fail-closed로 수집한다. */
export async function collectLiveReferences(
  liveBaseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  readonly liveManifestRefs: Set<string>;
  readonly liveHtmlRefs: Set<string>;
  readonly liveChunkRefs: Set<string>;
  readonly liveChunksScanned: number;
}> {
  const origin = validateLiveBaseUrl(liveBaseUrl);
  const manifestUrl = `${origin}/.vite/manifest.json`;
  const manifestResponse = await fetchImpl(manifestUrl, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(LIVE_FETCH_TIMEOUT_MS),
  });
  if (!manifestResponse.ok) {
    await manifestResponse.body?.cancel();
    throw new Error(`라이브 manifest 조회에 실패해 삭제 판정을 중단합니다 (HTTP ${manifestResponse.status}: ${manifestUrl}).`);
  }
  let manifestJson: unknown;
  try {
    manifestJson = await manifestResponse.json();
  } catch {
    throw new Error("라이브 manifest JSON 파싱에 실패해 삭제 판정을 중단합니다.");
  }
  const parsedManifest = extractViteManifestReferences(manifestJson);

  const indexUrl = `${origin}/`;
  const indexResponse = await fetchImpl(indexUrl, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(LIVE_FETCH_TIMEOUT_MS),
  });
  if (!indexResponse.ok) {
    await indexResponse.body?.cancel();
    throw new Error(`라이브 HTML 조회에 실패해 삭제 판정을 중단합니다 (HTTP ${indexResponse.status}: ${indexUrl}).`);
  }
  const contentType = indexResponse.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("text/html")) {
    await indexResponse.body?.cancel();
    throw new Error("라이브 루트 응답이 text/html이 아니라 삭제 판정을 중단합니다.");
  }
  const liveHtmlRefs = extractAssetReferencesFromText(await indexResponse.text());

  const chunksToScan = parsedManifest.targetedChunkFiles.slice(0, MAX_LIVE_TARGETED_CHUNKS);
  const liveChunkRefs = new Set<string>();
  let nextIndex = 0;
  const workerCount = Math.min(LIVE_CHUNK_CONCURRENCY, chunksToScan.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < chunksToScan.length) {
        const chunkKey = chunksToScan[nextIndex]!;
        nextIndex += 1;
        const encoded = chunkKey.split("/").map(encodeURIComponent).join("/");
        const chunkUrl = `${origin}/${encoded}`;
        const chunkResponse = await fetchImpl(chunkUrl, {
          method: "GET",
          redirect: "error",
          signal: AbortSignal.timeout(LIVE_FETCH_TIMEOUT_MS),
        });
        if (!chunkResponse.ok) {
          await chunkResponse.body?.cancel();
          throw new Error(
            `라이브 청크 참조 확인에 실패해 삭제 판정을 중단합니다 (HTTP ${chunkResponse.status}: ${chunkKey}).`,
          );
        }
        const chunkText = await chunkResponse.text();
        for (const ref of extractAssetReferencesFromText(chunkText)) {
          liveChunkRefs.add(ref);
        }
      }
    }),
  );

  return {
    liveManifestRefs: parsedManifest.refs,
    liveHtmlRefs,
    liveChunkRefs,
    liveChunksScanned: chunksToScan.length,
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
