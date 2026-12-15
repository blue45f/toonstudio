#!/usr/bin/env node
import {
  closeSync, constants, fstatSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, readSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { collectVelloBuildSource, velloSha256 } from "./vello-artifact-contract.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MANIFEST_PATH = "config/studio-wasm-artifacts.json";
const DOWNLOAD_TIMEOUT_MS = 30_000;
const RETRYABLE_DOWNLOAD_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_DOWNLOAD_ATTEMPTS = 4;
const RETRY_BASE_DELAY_MS = 400;
const SHA256 = /^[a-f0-9]{64}$/u;
const RELEASE_ORIGIN = "https://github.com";
const DOWNLOAD_ORIGINS = new Set([
  RELEASE_ORIGIN, "https://release-assets.githubusercontent.com", "https://objects.githubusercontent.com",
]);
export const STUDIO_WASM_ARTIFACTS = Object.freeze([
  ["apps/web/public/wasm/studio-wasm64-extended-suite.wasm", "studio-wasm64-extended-suite.wasm", 496 * 1024],
  ["apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm", "studio-wasm64-extended-suite-memory64.wasm", 496 * 1024],
  ["apps/web/public/wasm/studio-wasm64-fast-kernels.wasm", "studio-wasm64-fast-kernels.wasm", 128 * 1024],
  ["apps/web/public/wasm/studio-wasm64-fast-kernels-memory64.wasm", "studio-wasm64-fast-kernels-memory64.wasm", 128 * 1024],
  ["apps/web/public/wasm/studio-wasm64-drawing-core.wasm", "studio-wasm64-drawing-core.wasm", 64 * 1024],
  ["apps/web/public/wasm/studio-wasm64-drawing-core-simd.wasm", "studio-wasm64-drawing-core-simd.wasm", 64 * 1024],
  ["apps/web/public/wasm/studio-wasm64-drawing-core-relaxed-simd.wasm", "studio-wasm64-drawing-core-relaxed-simd.wasm", 64 * 1024],
  ["apps/web/public/wasm/studio-wasm64-drawing-core-memory64.wasm", "studio-wasm64-drawing-core-memory64.wasm", 64 * 1024],
  ["crates/studio-engine-vello/pkg/studio_engine_vello_bg.wasm", "studio-engine-vello-cpu.wasm", 16 * 1024 * 1024],
  ["crates/studio-engine-vello/pkg-gpu/studio_engine_vello_bg.wasm", "studio-engine-vello-gpu.wasm", 16 * 1024 * 1024],
  ["packages/studio-hokusai-wasm/pkg/studio_hokusai_wasm_bg.wasm", "studio-hokusai.wasm", 16 * 1024 * 1024],
].map(([path, assetName, maxBytes]) => Object.freeze({ path, assetName, maxBytes })));
const ADDITIONAL_SOURCE_ROOTS = Object.freeze([
  "crates/Cargo.toml", "crates/Cargo.lock",
  "crates/studio-wasm64-drawing-core/Cargo.toml", "crates/studio-wasm64-drawing-core/src",
  "crates/studio-wasm64-fast-kernels/Cargo.toml", "crates/studio-wasm64-fast-kernels/src",
  "scripts/build-wasm64-drawing-core.mjs", "scripts/build-wasm64-fast-kernels.mjs", "scripts/build-wasm64-extended-suite.mjs",
  "scripts/build-wasm64-memory64.mjs", "scripts/lib/wasm64-extended-suite-smoke.mjs",
  "scripts/lib/wasm64-memory64-abi-adapter.mjs", "scripts/lib/wasm64-wave3-smoke.mjs",
  "packages/studio-hokusai-wasm/Cargo.toml", "packages/studio-hokusai-wasm/Cargo.lock",
  "packages/studio-hokusai-wasm/src", "scripts/studio-hokusai-wasm-release-contract.mjs",
  "scripts/verify-studio-hokusai-wasm.mjs",
]);
const OPTIONAL_SOURCE_ROOTS = Object.freeze([
  ...["crates/studio-engine-vello", "crates/studio-wasm64-drawing-core", "crates/studio-wasm64-fast-kernels", "packages/studio-hokusai-wasm"]
    .flatMap((path) => ["build.rs", ".cargo", "rust-toolchain", "rust-toolchain.toml"].map((name) => `${path}/${name}`)),
  ".cargo", "rust-toolchain", "rust-toolchain.toml", "crates/.cargo", "crates/rust-toolchain", "crates/rust-toolchain.toml",
]);

function fail(message) {
  throw new Error(`Studio WASM 준비 실패: ${message}`);
}

function failRetryableHttp(status, path) {
  const error = new Error(`Studio WASM 준비 실패: 릴리스 다운로드 HTTP ${status}: ${path}`);
  error.retryableHttpStatus = status;
  throw error;
}

function retryDelayMs(attempt, timeoutMs) {
  const cap = Math.max(1, Math.floor(timeoutMs / 4));
  const jitter = Math.floor(Math.random() * Math.min(50, cap));
  return Math.min(cap, RETRY_BASE_DELAY_MS * 2 ** attempt + jitter);
}

function plainDirectory(path) {
  if (!lstatSync(path).isDirectory()) fail("심볼릭 링크가 아닌 일반 디렉터리가 필요합니다.");
}

/** 저장소 밖의 경로에 읽기나 쓰기가 이어지지 않도록 모든 부모를 확인한다. */
function guardParents(root, path, create = false) {
  plainDirectory(root);
  let parent = root;
  for (const segment of dirname(path).split("/").filter((value) => value !== ".")) {
    parent = join(parent, segment);
    try { plainDirectory(parent); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (!create) return false;
      try { mkdirSync(parent, { mode: 0o755 }); }
      catch (creationError) { if (creationError.code !== "EEXIST") throw creationError; }
      plainDirectory(parent);
    }
  }
  return true;
}

function sourceFiles(root, path) {
  if (!guardParents(root, path)) fail(`필수 소스 경로가 없습니다: ${path}`);
  const absolute = join(root, path), stat = lstatSync(absolute);
  if (stat.isSymbolicLink()) fail(`소스 심볼릭 링크를 허용하지 않습니다: ${path}`);
  if (stat.isFile()) return [{ path, sha256: velloSha256(readFileSync(absolute)) }];
  if (!stat.isDirectory()) fail(`일반 소스 파일이나 디렉터리가 아닙니다: ${path}`);
  return readdirSync(absolute).sort().flatMap((name) =>
    [".git", "target"].includes(name) ? [] : sourceFiles(root, `${path}/${name}`),
  );
}

/** 산출물이 없는 새 checkout에서도 실제 빌드 입력만으로 출처를 계산한다. */
export function collectStudioWasmSource(root = ROOT) {
  root = resolve(root);
  for (const path of ["crates/studio-engine-vello/input", "crates/vendor/input", "scripts/input"]) {
    if (!guardParents(root, path)) fail(`필수 소스 경로가 없습니다: ${path}`);
  }
  const roots = [...collectVelloBuildSource(root).roots];
  const optional = OPTIONAL_SOURCE_ROOTS.filter((path) => {
    if (!guardParents(root, path)) return false;
    try { lstatSync(join(root, path)); return true; }
    catch (error) { if (error.code === "ENOENT") return false; throw error; }
  });
  for (const path of [...ADDITIONAL_SOURCE_ROOTS, ...optional]) {
    if (roots.some((entry) => entry.path === path)) continue;
    const files = sourceFiles(root, path);
    roots.push({ path, files: files.length, sha256: velloSha256(JSON.stringify(files)) });
  }
  roots.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return { sha256: velloSha256(JSON.stringify(roots)), roots };
}

function exactKeys(value, keys, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || !isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort())) fail(`${label} 형식이 올바르지 않습니다.`);
}

export function validateStudioWasmManifest(manifest, { root = ROOT } = {}) {
  exactKeys(manifest, ["schemaVersion", "releaseTag", "source", "artifacts"], "매니페스트");
  if (manifest.schemaVersion !== 1) fail("지원하지 않는 매니페스트 버전입니다.");
  if (typeof manifest.source?.sha256 !== "string" || !SHA256.test(manifest.source.sha256)
    || manifest.releaseTag !== `studio-wasm-${manifest.source.sha256}`) fail("소스 해시로 고정된 릴리스 태그가 필요합니다.");
  if (!Array.isArray(manifest.artifacts) || manifest.artifacts.length !== STUDIO_WASM_ARTIFACTS.length) {
    fail(`필수 WASM 산출물 ${STUDIO_WASM_ARTIFACTS.length}개를 모두 명시해야 합니다.`);
  }
  const byPath = new Map();
  for (const entry of manifest.artifacts) {
    exactKeys(entry, ["path", "assetName", "sha256", "byteLength"], "산출물");
    const policy = STUDIO_WASM_ARTIFACTS.find(({ path }) => path === entry.path);
    if (!policy || entry.assetName !== policy.assetName || byPath.has(entry.path)) fail("허용하지 않거나 중복된 산출물 경로입니다.");
    if (typeof entry.sha256 !== "string" || !SHA256.test(entry.sha256) || !Number.isSafeInteger(entry.byteLength)
      || entry.byteLength < 8 || entry.byteLength > policy.maxBytes) fail(`산출물 해시나 크기가 올바르지 않습니다: ${entry.path}`);
    byPath.set(entry.path, entry);
  }
  if (!isDeepStrictEqual(manifest.source, collectStudioWasmSource(root))) {
    fail("현재 소스가 릴리스의 빌드 입력과 다릅니다. 소스에서 재빌드한 산출물과 매니페스트를 함께 갱신하세요.");
  }
  return { ...manifest, artifacts: STUDIO_WASM_ARTIFACTS.map(({ path }) => byPath.get(path)) };
}

function readRegularFile(path, maxBytes) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes) fail("일반 파일이 아니거나 허용 크기를 초과했습니다.");
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    if (readSync(fd, Buffer.alloc(1), 0, 1, null) !== 0) fail("읽는 중 파일 크기가 변경됐습니다.");
    return bytes.subarray(0, offset);
  } finally { closeSync(fd); }
}

function readManifest(root) {
  if (!guardParents(root, MANIFEST_PATH)) fail("WASM 산출물 매니페스트가 없습니다.");
  return JSON.parse(readRegularFile(join(root, MANIFEST_PATH), 64 * 1024).toString("utf8"));
}

function verifyBytes(bytes, artifact) {
  if (bytes.length !== artifact.byteLength || velloSha256(bytes) !== artifact.sha256) fail(`바이트 크기 또는 SHA-256 불일치: ${artifact.path}`);
  if (!bytes.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))) fail(`WASM 헤더가 올바르지 않습니다: ${artifact.path}`);
}

function verifyExisting(root, artifact) {
  if (!guardParents(root, artifact.path)) return false;
  let bytes;
  try { bytes = readRegularFile(join(root, artifact.path), artifact.byteLength); }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
  verifyBytes(bytes, artifact);
  return true;
}

async function abortable(promise, signal) {
  let rejectAbort;
  const aborted = new Promise((_, reject) => { rejectAbort = () => reject(signal.reason); });
  signal.addEventListener("abort", rejectAbort, { once: true });
  if (signal.aborted) rejectAbort();
  try { return await Promise.race([promise, aborted]); }
  finally { signal.removeEventListener("abort", rejectAbort); }
}

async function readDownload(response, artifact, signal) {
  const length = response.headers.get("content-length");
  if (length !== null && (!/^\d+$/u.test(length) || Number(length) !== artifact.byteLength)) fail(`다운로드 크기가 고정값과 다릅니다: ${artifact.path}`);
  if (!response.body) fail(`다운로드 본문이 없습니다: ${artifact.path}`);
  const reader = response.body.getReader(), bytes = Buffer.alloc(artifact.byteLength);
  let received = 0;
  try {
    while (true) {
      const chunk = await abortable(reader.read(), signal);
      if (chunk.done) break;
      if (received + chunk.value.byteLength > bytes.length) fail(`다운로드 크기 상한을 초과했습니다: ${artifact.path}`);
      bytes.set(chunk.value, received);
      received += chunk.value.byteLength;
    }
  } finally { reader.releaseLock(); }
  if (received !== artifact.byteLength) fail(`다운로드 바이트 크기가 부족합니다: ${artifact.path}`);
  verifyBytes(bytes, artifact);
  return bytes;
}

async function downloadArtifactOnce(artifact, releaseTag, fetchImpl, timeoutMs) {
  let url = new URL(`/blue45f/toonstudio/releases/download/${releaseTag}/${artifact.assetName}`, RELEASE_ORIGIN);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`WASM 다운로드 시간 초과: ${artifact.path}`)), timeoutMs);
  try {
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      const response = await abortable(fetchImpl(url.href, {
        redirect: "manual", signal: controller.signal, credentials: "omit",
      }), controller.signal);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (redirects === 3) fail("다운로드 리다이렉트 횟수를 초과했습니다.");
        const location = response.headers.get("location");
        if (!location) fail("다운로드 리다이렉트 주소가 없습니다.");
        const next = new URL(location, url);
        if (!DOWNLOAD_ORIGINS.has(next.origin) || next.username || next.password || next.hash
          || (next.origin === RELEASE_ORIGIN && next.href !== url.href)) fail("허용하지 않은 다운로드 리다이렉트입니다.");
        if (response.body) await abortable(response.body.cancel(), controller.signal);
        url = next;
        continue;
      }
      if (response.status !== 200) {
        if (response.body) await abortable(response.body.cancel().catch(() => {}), controller.signal);
        if (RETRYABLE_DOWNLOAD_STATUSES.has(response.status)) failRetryableHttp(response.status, artifact.path);
        fail(`릴리스 다운로드 HTTP ${response.status}: ${artifact.path}`);
      }
      return await readDownload(response, artifact, controller.signal);
    }
    fail("다운로드가 완료되지 않았습니다.");
  } finally { clearTimeout(timer); controller.abort(); }
}

async function downloadArtifact(artifact, releaseTag, fetchImpl, timeoutMs) {
  for (let attempt = 0; attempt < MAX_DOWNLOAD_ATTEMPTS; attempt += 1) {
    try {
      return await downloadArtifactOnce(artifact, releaseTag, fetchImpl, timeoutMs);
    } catch (error) {
      if (!error?.retryableHttpStatus || attempt === MAX_DOWNLOAD_ATTEMPTS - 1) throw error;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, retryDelayMs(attempt, timeoutMs)));
    }
  }
  fail("다운로드가 완료되지 않았습니다.");
}

function publishArtifact(root, artifact, bytes) {
  guardParents(root, artifact.path, true);
  const destination = join(root, artifact.path);
  const staging = mkdtempSync(join(dirname(destination), ".studio-wasm-"));
  let created = true;
  try {
    const candidate = join(staging, "artifact.wasm");
    writeFileSync(candidate, bytes, { flag: "wx", mode: 0o644 });
    try { linkSync(candidate, destination); }
    catch (error) { if (error.code !== "EEXIST") throw error; created = false; }
    if (!verifyExisting(root, artifact)) fail(`게시한 산출물을 읽을 수 없습니다: ${artifact.path}`);
    return created;
  } finally { rmSync(staging, { recursive: true, force: true }); }
}

/** 검증된 릴리스 파일만 원래 정적 자산 경로에 놓으며 기존 잘못된 파일은 덮어쓰지 않는다. */
export async function materializeStudioWasm({
  root = ROOT, checkOnly = false, fetchImpl = globalThis.fetch, timeoutMs = DOWNLOAD_TIMEOUT_MS,
} = {}) {
  root = resolve(root);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > DOWNLOAD_TIMEOUT_MS) fail("다운로드 제한 시간은 1~30000ms여야 합니다.");
  const manifest = readManifest(root);
  const validated = validateStudioWasmManifest(manifest, { root });
  const missing = validated.artifacts.filter((artifact) => !verifyExisting(root, artifact));
  if (checkOnly && missing.length) fail(`누락된 산출물 ${missing.length}개가 있습니다. pnpm run prepare:studio-wasm을 실행하세요.`);
  const downloads = [];
  for (const artifact of missing) {
    downloads.push({ artifact, bytes: await downloadArtifact(artifact, validated.releaseTag, fetchImpl, timeoutMs) });
  }
  if (!isDeepStrictEqual(manifest, readManifest(root))) fail("다운로드 중 매니페스트가 변경됐습니다.");
  validateStudioWasmManifest(manifest, { root });
  for (const artifact of validated.artifacts) {
    if (!verifyExisting(root, artifact) && !missing.includes(artifact)) fail(`검증한 산출물이 사라졌습니다: ${artifact.path}`);
  }
  let created = 0;
  for (const { artifact, bytes } of downloads) if (publishArtifact(root, artifact, bytes)) created += 1;
  for (const artifact of validated.artifacts) if (!verifyExisting(root, artifact)) fail(`산출물 검증을 완료하지 못했습니다: ${artifact.path}`);
  return { releaseTag: validated.releaseTag, created, verified: validated.artifacts.length };
}

export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) fail("사용법: node scripts/materialize-studio-wasm.mjs [--check]");
  const result = await materializeStudioWasm({ checkOnly: args[0] === "--check" });
  console.log(`Studio WASM ${result.verified}개 검증 완료 · ${result.created}개 생성`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
