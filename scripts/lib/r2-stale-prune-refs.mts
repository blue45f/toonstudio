/// <reference types="node" />

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

import {
  CLOUDFLARE_BUNDLE_V2_PATH_PREFIX,
  CLOUDFLARE_SEARCH_RANGE_INDEX_PATH_PREFIX,
  CLOUDFLARE_WASM_CAS_PATH_PREFIX,
} from "../../deploy/cloudflare-static/src/large-static-assets";

import type { R2RemoteObject, RequestPacer } from "../sync-cloudflare-r2-assets.mts";

export const DEFAULT_LIVE_BASE_URL = "https://www.toonstudio.cloud";
export const CONFIRM_PRUNE_FLAG = "--confirm-prune-stale-r2";
export const DEFAULT_MAX_DELETE_RATIO = 0.5;
export const DEFAULT_PUBLIC_TREE_REF = "HEAD";
const PUBLIC_DIRECTORY_PREFIX = "apps/web/public/";
const LIVE_FETCH_TIMEOUT_MS = 30_000;
const LIVE_CHUNK_CONCURRENCY = 4;
const MAX_LIVE_TARGETED_CHUNKS = 120;
const FORBIDDEN_RETIRED_HOSTS = ["onrender.com", "vercel.app", "neon.tech", "supabase.co"] as const;

export const R2_PROTECTED_PREFIXES = [
  CLOUDFLARE_BUNDLE_V2_PATH_PREFIX.slice(1),
  CLOUDFLARE_WASM_CAS_PATH_PREFIX.slice(1),
  CLOUDFLARE_SEARCH_RANGE_INDEX_PATH_PREFIX.slice(1),
  // 유료 EmacEArt 재질 텍스처(studio-bg3d-plasticine-materials.generated.json 참조, Git 제외 자산)
  "assets/virtual-studio/purchased-materials-v1/",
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
  readonly listObjectsImpl?: (
    accountId: string,
    token: string,
    networkRetryBaseMs?: number,
  ) => Promise<Map<string, R2RemoteObject>>;
  readonly listPublicFilesImpl?: (repoRoot: string, ref: string) => Set<string>;
}

export const USAGE_TEXT = [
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
