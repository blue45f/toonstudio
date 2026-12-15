#!/usr/bin/env node
/**
 * config/studio-wasm-artifacts.json에 검증된 Studio WASM 바이너리를
 * Cloudflare R2 콘텐츠 주소 지정 경로(`assets/studio/wasm-cas/<sha256>.wasm`)로 멱등 업로드한다.
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync, constants as zlibConstants } from "node:zlib";

import {
  isCloudflareAccountId,
  readLocalWranglerOAuthToken,
  resolveLocalCloudflareAccountId,
} from "./lib/cloudflare-local-oauth.mjs";
import { parseDotenvContent } from "./lib/deploy-auth-env.mjs";
import {
  assertR2StorageBudget,
  planR2StorageBudget,
  validateR2ObjectListPage,
} from "./lib/r2-storage-budget.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MANIFEST_PATH = "config/studio-wasm-artifacts.json";
const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
export const STUDIO_WASM_CAS_BUCKET = "toonspectrum-public-assets";
export const STUDIO_WASM_CAS_KEY_PREFIX = "assets/studio/wasm-cas/";
export const STUDIO_WASM_CAS_CACHE_CONTROL = "public, max-age=31536000, immutable";
const SHA256_RE = /^[a-f0-9]{64}$/u;
const WASM_MAGIC = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_HTTP_ATTEMPTS = 4;

function fail(message) {
  throw new Error(`Studio WASM CAS 업로드 실패: ${message}`);
}

function digestHex(algorithm, bytes) {
  return createHash(algorithm).update(bytes).digest("hex");
}

function normalizeEtag(etag) {
  return String(etag ?? "").trim().replace(/^W\//u, "").replace(/^"|"$/gu, "").toLowerCase();
}

export function studioWasmCasKey(sha256) {
  if (typeof sha256 !== "string" || !SHA256_RE.test(sha256)) {
    fail("올바른 64자리 소문자 SHA-256 해시가 필요합니다.");
  }
  return `${STUDIO_WASM_CAS_KEY_PREFIX}${sha256}.wasm`;
}

export function collectLocalStudioWasmCasObjects(root = ROOT) {
  const manifestAbs = resolve(root, MANIFEST_PATH);
  if (!existsSync(manifestAbs) || lstatSync(manifestAbs).isSymbolicLink()) {
    fail("매니페스트 파일이 없거나 심볼릭 링크입니다.");
  }
  const manifest = JSON.parse(readFileSync(manifestAbs, "utf8"));
  if (!Array.isArray(manifest?.artifacts) || manifest.artifacts.length === 0) {
    fail("매니페스트의 artifacts 목록이 비어 있습니다.");
  }
  const seenKeys = new Set();
  const candidates = [];
  for (const artifact of manifest.artifacts) {
    if (typeof artifact?.path !== "string" || !Number.isSafeInteger(artifact?.byteLength) || artifact.byteLength < 8) {
      fail(`매니페스트 산출물 정의가 올바르지 않습니다: ${artifact?.path ?? "unknown"}`);
    }
    const key = studioWasmCasKey(artifact.sha256);
    const absPath = resolve(root, artifact.path);
    if (!existsSync(absPath)) {
      fail(`로컬 WASM 파일이 없습니다(${artifact.path}). 먼저 pnpm run prepare:studio-wasm 또는 빌드를 실행하세요.`);
    }
    const stat = lstatSync(absPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      fail(`일반 파일이 아닙니다: ${artifact.path}`);
    }
    const bytes = readFileSync(absPath);
    if (bytes.byteLength !== artifact.byteLength) {
      fail(`바이트 크기 불일치: ${artifact.path} (${bytes.byteLength} != ${artifact.byteLength})`);
    }
    if (digestHex("sha256", bytes) !== artifact.sha256) {
      fail(`SHA-256 불일치: ${artifact.path}`);
    }
    if (!bytes.subarray(0, 8).equals(WASM_MAGIC)) {
      fail(`WASM 헤더 불일치: ${artifact.path}`);
    }
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    candidates.push({
      path: artifact.path,
      key,
      sha256: artifact.sha256,
      md5: digestHex("md5", bytes),
      bytes: bytes.byteLength,
      body: bytes,
      contentType: "application/wasm",
      cacheControl: STUDIO_WASM_CAS_CACHE_CONTROL,
      contentDisposition: "inline",
    });
    const compressed = brotliCompressSync(bytes, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
    });
    if (compressed.byteLength < bytes.byteLength) {
      candidates.push({
        path: `${artifact.path}.br`,
        key: `${key}.br`,
        sha256: artifact.sha256,
        md5: digestHex("md5", compressed),
        bytes: compressed.byteLength,
        body: compressed,
        contentType: "application/wasm",
        contentEncoding: "br",
        cacheControl: STUDIO_WASM_CAS_CACHE_CONTROL,
        contentDisposition: "inline",
      });
    }
  }
  return candidates.sort((left, right) => left.key.localeCompare(right.key));
}

export function planStudioWasmCasUploads(candidates, remoteObjects) {
  const uploads = [];
  const unchanged = [];
  for (const candidate of candidates) {
    const remote = remoteObjects.get(candidate.key);
    const remoteEtag = remote ? normalizeEtag(remote.etag) : "";
    const same = remote !== undefined
      && remote.size === candidate.bytes
      && !remoteEtag.includes("-")
      && remoteEtag === candidate.md5;
    (same ? unchanged : uploads).push(candidate);
  }
  return { uploads, unchanged };
}

function readLocalDotenv(root, env) {
  const dotenvPath = resolve(root, ".env.infrastructure.local");
  if (!existsSync(dotenvPath)) return env;
  const parsed = parseDotenvContent(readFileSync(dotenvPath, "utf8"));
  const merged = { ...parsed, ...env };
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof env[key] === "string" && env[key].trim() === "" && value) merged[key] = value;
  }
  return merged;
}

function resolveCredentials(root, env, { useWranglerOAuth, readOAuthToken }) {
  const merged = readLocalDotenv(root, env);
  const candidateAccount = resolveLocalCloudflareAccountId(root, merged) ?? merged.R2_ACCOUNT_ID?.trim();
  if (!isCloudflareAccountId(candidateAccount)) {
    fail("CLOUDFLARE_ACCOUNT_ID(32자리 hex)를 확인할 수 없습니다.");
  }
  const explicitToken = useWranglerOAuth ? "" : merged.CLOUDFLARE_API_TOKEN?.trim() ?? "";
  const token = explicitToken || readOAuthToken(merged);
  if (!token) fail("Cloudflare 인증 토큰을 확인할 수 없습니다.");
  return { accountId: candidateAccount, token };
}

async function fetchWithRetry(fetchImpl, url, init, retryBaseMs) {
  for (let attempt = 0; attempt < MAX_HTTP_ATTEMPTS; attempt += 1) {
    const response = await fetchImpl(url, { ...init, redirect: "error" });
    if (response.ok || !RETRYABLE_STATUSES.has(response.status) || attempt === MAX_HTTP_ATTEMPTS - 1) {
      return response;
    }
    await response.body?.cancel?.().catch(() => {});
    const waitMs = Math.max(0, retryBaseMs) * 2 ** attempt;
    if (waitMs > 0) await new Promise((resolveDelay) => setTimeout(resolveDelay, waitMs));
  }
  fail("요청 재시도 횟수를 초과했습니다.");
}

async function listCasObjects({ accountId, token, fetchImpl, retryBaseMs }) {
  const objects = new Map();
  const seenKeys = new Set();
  const seenCursors = new Set();
  let pageNumber = 0;
  let cursor;
  do {
    const query = new URLSearchParams({ prefix: STUDIO_WASM_CAS_KEY_PREFIX, per_page: "1000" });
    if (cursor) query.set("cursor", cursor);
    const url = `${CLOUDFLARE_API}/accounts/${accountId}/r2/buckets/${STUDIO_WASM_CAS_BUCKET}/objects?${query}`;
    const response = await fetchWithRetry(fetchImpl, url, { headers: { authorization: `Bearer ${token}` } }, retryBaseMs);
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {});
      fail(`R2 객체 목록 조회 HTTP ${response.status}`);
    }
    const body = await response.json();
    const page = validateR2ObjectListPage(body, { seenKeys, seenCursors, pageNumber: ++pageNumber });
    for (const obj of page.objects) {
      objects.set(obj.key, { size: obj.size, etag: obj.etag, storageClass: obj.storageClass });
      seenKeys.add(obj.key);
    }
    cursor = page.nextCursor;
    if (cursor) seenCursors.add(cursor);
  } while (cursor);
  return objects;
}

export async function publishStudioWasmCas({
  root = ROOT,
  dryRun = false,
  useWranglerOAuth = false,
  env = process.env,
  fetchImpl = globalThis.fetch,
  readOAuthToken = readLocalWranglerOAuthToken,
  retryBaseMs = 250,
} = {}) {
  root = resolve(root);
  const candidates = collectLocalStudioWasmCasObjects(root);
  const totalBytes = candidates.reduce((sum, entry) => sum + entry.bytes, 0);
  if (dryRun) {
    return { mode: "dry-run", verified: candidates.length, unchanged: 0, uploaded: 0, totalBytes, keys: candidates.map((c) => c.key) };
  }
  const { accountId, token } = resolveCredentials(root, env, { useWranglerOAuth, readOAuthToken });
  const remote = await listCasObjects({ accountId, token, fetchImpl, retryBaseMs });
  const plan = planStudioWasmCasUploads(candidates, remote);
  const budget = planR2StorageBudget({
    remoteObjects: remote,
    uploads: plan.uploads.map((item) => ({ key: item.key, bytes: item.bytes })),
  });
  if (budget.growthBytes > 0 && budget.status === "blocked") assertR2StorageBudget(budget);

  for (const asset of plan.uploads) {
    const encodedKey = asset.key.split("/").map(encodeURIComponent).join("/");
    const url = `${CLOUDFLARE_API}/accounts/${accountId}/r2/buckets/${STUDIO_WASM_CAS_BUCKET}/objects/${encodedKey}`;
    const response = await fetchWithRetry(fetchImpl, url, {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": asset.contentType,
        "cache-control": asset.cacheControl,
        "content-disposition": asset.contentDisposition ?? "inline",
        ...(asset.contentEncoding ? { "content-encoding": asset.contentEncoding } : {}),
      },
      body: asset.body,
    }, retryBaseMs);
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {});
      fail(`R2 PUT ${asset.key} HTTP ${response.status}`);
    }
  }
  return {
    mode: "production",
    verified: candidates.length,
    unchanged: plan.unchanged.length,
    uploaded: plan.uploads.length,
    totalBytes,
    keys: candidates.map((c) => c.key),
  };
}

export async function main(args = process.argv.slice(2)) {
  const unknown = args.filter((arg) => arg !== "--dry-run" && arg !== "--wrangler-oauth");
  if (unknown.length > 0) fail(`사용법: node scripts/publish-studio-wasm-cas.mjs [--dry-run] [--wrangler-oauth]`);
  const summary = await publishStudioWasmCas({
    dryRun: args.includes("--dry-run"),
    useWranglerOAuth: args.includes("--wrangler-oauth"),
  });
  console.log(
    `Studio WASM CAS (${summary.mode}): verified=${summary.verified} unchanged=${summary.unchanged} uploaded=${summary.uploaded} bytes=${summary.totalBytes}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
