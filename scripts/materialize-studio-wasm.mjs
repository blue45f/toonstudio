#!/usr/bin/env node
import {
  closeSync, constants, fstatSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, readSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { brotliDecompressSync } from "node:zlib";

import { collectVelloBuildSource, velloSha256 } from "./vello-artifact-contract.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MANIFEST_PATH = "config/studio-wasm-artifacts.json";
const WASM_HEADER = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
const DOWNLOAD_TIMEOUT_MS = 30_000;
const DOWNLOAD_CONCURRENCY = 4;
const MAX_DOWNLOAD_CONCURRENCY = 16;
const MAX_BROTLI_LENGTH_OVERHEAD_BYTES = 1024;
const RETRYABLE_DOWNLOAD_STATUSES = new Set([429, 500, 502, 503, 504]);
const RETRYABLE_TRANSPORT_CODES = new Set([
  "EAI_AGAIN", "ECONNRESET", "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET",
]);
const MAX_DOWNLOAD_ATTEMPTS = 4;
const RETRY_BASE_DELAY_MS = 400;
const SHA256 = /^[a-f0-9]{64}$/u;
const CAS_STORAGE_KIND = "cloudflare-r2-cas";
const CAS_ORIGIN = "https://www.toonstudio.cloud";
const CAS_PATH_PREFIX = "/assets/studio/wasm-cas";
export const STUDIO_WASM_ARTIFACTS = Object.freeze([
  ["apps/web/public/wasm/studio-wasm64-extended-suite.wasm", "studio-wasm64-extended-suite.wasm", 496 * 1024],
  ["apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm", "studio-wasm64-extended-suite-memory64.wasm", 496 * 1024],
  ["apps/web/public/wasm/studio-wasm64-fast-kernels.wasm", "studio-wasm64-fast-kernels.wasm", 224 * 1024],
  ["apps/web/public/wasm/studio-wasm64-fast-kernels-memory64.wasm", "studio-wasm64-fast-kernels-memory64.wasm", 224 * 1024],
  ["apps/web/public/wasm/studio-wasm64-scene3d-kernels.wasm", "studio-wasm64-scene3d-kernels.wasm", 192 * 1024],
  ["apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm", "studio-wasm64-scene3d-kernels-memory64.wasm", 192 * 1024],
  ["apps/web/public/wasm/studio-wasm64-workflow-kernels.wasm", "studio-wasm64-workflow-kernels.wasm", 128 * 1024],
  ["apps/web/public/wasm/studio-wasm64-workflow-kernels-memory64.wasm", "studio-wasm64-workflow-kernels-memory64.wasm", 128 * 1024],
  ["apps/web/public/wasm/studio-wasm64-wet-mix.wasm", "studio-wasm64-wet-mix.wasm", 64 * 1024],
  ["apps/web/public/wasm/studio-wasm64-wet-mix-memory64.wasm", "studio-wasm64-wet-mix-memory64.wasm", 64 * 1024],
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
  "crates/studio-wasm-ffi-core/Cargo.toml", "crates/studio-wasm-ffi-core/src",
  "crates/studio-wasm64-drawing-core/Cargo.toml", "crates/studio-wasm64-drawing-core/src",
  "crates/studio-wasm64-fast-kernels/Cargo.toml", "crates/studio-wasm64-fast-kernels/src",
  "crates/studio-wasm64-scene3d-kernels/Cargo.toml", "crates/studio-wasm64-scene3d-kernels/src",
  "crates/studio-wasm64-wet-mix/Cargo.toml", "crates/studio-wasm64-wet-mix/src",
  "crates/studio-wasm64-workflow-kernels/Cargo.toml", "crates/studio-wasm64-workflow-kernels/src",
  "scripts/build-wasm64-drawing-core.mjs", "scripts/build-wasm64-fast-kernels.mjs", "scripts/build-wasm64-scene3d-kernels.mjs", "scripts/build-wasm64-wet-mix.mjs", "scripts/build-wasm64-workflow-kernels.mjs", "scripts/build-wasm64-extended-suite.mjs",
  "scripts/build-wasm64-memory64.mjs", "scripts/lib/wasm64-extended-suite-smoke.mjs",
  "scripts/lib/wasm64-memory64-abi-adapter.mjs", "scripts/lib/wasm64-scene3d-kernels-smoke.mjs", "scripts/lib/wasm64-slicer-audio-color-smoke.mjs",
  "packages/studio-hokusai-wasm/Cargo.toml", "packages/studio-hokusai-wasm/Cargo.lock",
  "packages/studio-hokusai-wasm/src", "scripts/studio-hokusai-wasm-release-contract.mjs",
  "scripts/verify-studio-hokusai-wasm.mjs",
]);
const OPTIONAL_SOURCE_ROOTS = Object.freeze([
  ...["crates/studio-engine-vello", "crates/studio-wasm64-drawing-core", "crates/studio-wasm64-fast-kernels", "crates/studio-wasm64-scene3d-kernels", "crates/studio-wasm64-wet-mix", "crates/studio-wasm64-workflow-kernels", "packages/studio-hokusai-wasm"]
    .flatMap((path) => ["build.rs", ".cargo", "rust-toolchain", "rust-toolchain.toml"].map((name) => `${path}/${name}`)),
  ".cargo", "rust-toolchain", "rust-toolchain.toml", "crates/.cargo", "crates/rust-toolchain", "crates/rust-toolchain.toml",
]);
export const WASM_WORKSPACE_CRATE_NAMES = Object.freeze([
  "studio-wasm-ffi-core",
  "studio-wasm64-drawing-core",
  "studio-wasm64-fast-kernels",
  "studio-wasm64-scene3d-kernels",
  "studio-wasm64-wet-mix",
  "studio-wasm64-workflow-kernels",
]);

function fail(message) {
  throw new Error(`Studio WASM 준비 실패: ${message}`);
}

function failRetryableHttp(status, path) {
  const error = new Error(`Studio WASM 준비 실패: R2 CAS 다운로드 HTTP ${status}: ${path}`);
  error.retryableHttpStatus = status;
  throw error;
}

class WasmDownloadTimeoutError extends Error {}
class WasmDownloadTruncatedError extends Error {}

function isRetryableTransportError(error) {
  if (!(error instanceof TypeError)) return false;
  const cause = error.cause;
  if (RETRYABLE_TRANSPORT_CODES.has(cause?.code)) return true;
  return cause instanceof AggregateError && cause.errors.length > 0
    && cause.errors.every((entry) => RETRYABLE_TRANSPORT_CODES.has(entry?.code));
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

function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function parseTomlBasicString(raw) {
  if (!raw.startsWith("\"") || !raw.endsWith("\"") || raw.length < 2) {
    fail(`crates/Cargo.lock 문자열 형식이 올바르지 않습니다: ${raw}`);
  }
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch { fail(`crates/Cargo.lock 문자열을 해석할 수 없습니다: ${raw}`); }
  if (typeof parsed !== "string") fail(`crates/Cargo.lock 문자열 값이 아닙니다: ${raw}`);
  return parsed;
}

function parseInlineStringArray(raw) {
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch { fail(`crates/Cargo.lock dependencies 배열을 해석할 수 없습니다: ${raw}`); }
  if (!Array.isArray(parsed) || parsed.some((entry) => typeof entry !== "string")) {
    fail(`crates/Cargo.lock dependencies 항목은 문자열이어야 합니다.`);
  }
  return parsed;
}

function parseCargoLockPackages(lockText) {
  const lines = lockText.replaceAll("\r\n", "\n").split("\n");
  let section = "header";
  let lockfileVersion = null;
  let current = null;
  let inDeps = false;
  let allowMoreDeps = true;
  let depItems = [];
  const packages = [];
  const flushPackage = () => {
    if (!current) return;
    if (typeof current.name !== "string" || typeof current.version !== "string") {
      fail("crates/Cargo.lock [[package]]에 name과 version이 필요합니다.");
    }
    packages.push(current);
    current = null;
  };
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (inDeps) {
      if (trimmed === "" || trimmed.startsWith("#")) continue;
      if (trimmed === "]") {
        current.dependencies = depItems;
        inDeps = false;
        allowMoreDeps = true;
        depItems = [];
        continue;
      }
      if (!allowMoreDeps) fail(`crates/Cargo.lock dependencies 배열에 쉼표가 누락됐습니다: ${trimmed}`);
      const hasComma = trimmed.endsWith(",");
      const itemRaw = hasComma ? trimmed.slice(0, -1).trimEnd() : trimmed;
      depItems.push(parseTomlBasicString(itemRaw));
      allowMoreDeps = hasComma;
      continue;
    }
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    if (trimmed === "[[package]]") { flushPackage(); current = Object.create(null); section = "package"; continue; }
    if (trimmed === "[[patch.unused]]") { flushPackage(); section = "patch-unused"; continue; }
    if (trimmed === "[metadata]") { flushPackage(); section = "metadata"; continue; }
    if (trimmed.startsWith("[")) fail(`알 수 없는 crates/Cargo.lock 섹션입니다: ${trimmed}`);
    if (section === "patch-unused" || section === "metadata") continue;
    const match = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/u.exec(trimmed);
    if (!match) fail(`crates/Cargo.lock 행을 해석할 수 없습니다: ${trimmed}`);
    const [, key, value] = match;
    if (section === "header") {
      if (key === "version" && /^\d+$/u.test(value)) { lockfileVersion = Number(value); continue; }
      fail(`알 수 없는 crates/Cargo.lock 헤더 항목입니다: ${key}`);
    }
    if (Object.hasOwn(current, key)) fail(`crates/Cargo.lock 패키지 필드가 중복됐습니다: ${key}`);
    if (key === "dependencies") {
      if (value === "[") { inDeps = true; allowMoreDeps = true; depItems = []; }
      else current.dependencies = parseInlineStringArray(value);
    } else {
      current[key] = parseTomlBasicString(value);
    }
  }
  if (inDeps) fail("crates/Cargo.lock dependencies 배열이 닫히지 않았습니다.");
  flushPackage();
  if (!Number.isSafeInteger(lockfileVersion) || lockfileVersion < 1) {
    fail("crates/Cargo.lock version 헤더가 없거나 올바르지 않습니다.");
  }
  return { lockfileVersion, packages };
}

function packageIdentity(pkg) {
  return `${pkg.name}\0${pkg.version}\0${pkg.source ?? ""}`;
}

function resolveCargoLockDependency(spec, packagesByName) {
  const match = /^([^\s]+)(?: ([^\s]+)(?: \((.+)\))?)?$/u.exec(spec);
  if (!match) fail(`crates/Cargo.lock 의존성 표기가 올바르지 않습니다: ${spec}`);
  const [, name, version, source] = match;
  const matches = (packagesByName.get(name) ?? []).filter((pkg) => (
    (version === undefined || pkg.version === version)
    && (source === undefined || pkg.source === source)
  ));
  if (matches.length !== 1) fail(`crates/Cargo.lock 의존성을 유일하게 찾을 수 없습니다: ${spec}`);
  return matches[0];
}

/** 서버 전용 크레이트 변경이 WASM 출처 해시를 깨지 않도록 WASM 워크스페이스 크레이트의 도달 가능 의존성 폐포만 해싱한다. */
export function computeCargoLockWasmClosureSha256(lockBytes) {
  const { lockfileVersion, packages } = parseCargoLockPackages(Buffer.from(lockBytes).toString("utf8"));
  const seenIds = new Set();
  const packagesByName = new Map();
  for (const pkg of packages) {
    const id = packageIdentity(pkg);
    if (seenIds.has(id)) fail(`crates/Cargo.lock에 중복 패키지가 있습니다: ${pkg.name}@${pkg.version}`);
    seenIds.add(id);
    const list = packagesByName.get(pkg.name) ?? [];
    list.push(pkg);
    packagesByName.set(pkg.name, list);
  }
  const visited = new Map();
  const queue = [];
  for (const rootName of WASM_WORKSPACE_CRATE_NAMES) {
    const matches = packagesByName.get(rootName) ?? [];
    if (matches.length !== 1) fail(`crates/Cargo.lock에서 WASM 루트 크레이트를 유일하게 찾을 수 없습니다: ${rootName}`);
    const rootPkg = matches[0];
    const id = packageIdentity(rootPkg);
    visited.set(id, rootPkg);
    queue.push(rootPkg);
  }
  while (queue.length > 0) {
    const current = queue.pop();
    for (const spec of current.dependencies ?? []) {
      const target = resolveCargoLockDependency(spec, packagesByName);
      const id = packageIdentity(target);
      if (!visited.has(id)) {
        visited.set(id, target);
        queue.push(target);
      }
    }
  }
  const canonicalPackages = [...visited.values()]
    .sort((left, right) => compareCodeUnits(left.name, right.name)
      || compareCodeUnits(left.version, right.version)
      || compareCodeUnits(left.source ?? "", right.source ?? ""))
    .map((pkg) => {
      const sorted = {};
      for (const key of Object.keys(pkg).sort(compareCodeUnits)) {
        sorted[key] = key === "dependencies" ? [...pkg[key]].sort(compareCodeUnits) : pkg[key];
      }
      return sorted;
    });
  return velloSha256(JSON.stringify({ lockfileVersion, path: "crates/Cargo.lock", packages: canonicalPackages }));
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
    const sha256 = path === "crates/Cargo.lock"
      ? computeCargoLockWasmClosureSha256(readFileSync(join(root, path)))
      : velloSha256(JSON.stringify(files));
    roots.push({ path, files: files.length, sha256 });
  }
  roots.sort((left, right) => compareCodeUnits(left.path, right.path));
  return { sha256: velloSha256(JSON.stringify(roots)), roots };
}

function exactKeys(value, keys, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || !isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort())) fail(`${label} 형식이 올바르지 않습니다.`);
}

export function validateStudioWasmManifest(manifest, { root = ROOT } = {}) {
  exactKeys(manifest, ["schemaVersion", "storage", "source", "artifacts"], "매니페스트");
  if (manifest.schemaVersion !== 2) fail("지원하지 않는 매니페스트 버전입니다.");
  exactKeys(manifest.storage, ["kind", "origin", "pathPrefix"], "저장소");
  if (manifest.storage.kind !== CAS_STORAGE_KIND
    || manifest.storage.origin !== CAS_ORIGIN
    || manifest.storage.pathPrefix !== CAS_PATH_PREFIX) {
    fail("고정된 Cloudflare R2 CAS 저장소 설정이 필요합니다.");
  }
  if (typeof manifest.source?.sha256 !== "string" || !SHA256.test(manifest.source.sha256)) {
    fail("유효한 소스 해시가 필요합니다.");
  }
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
    fail("현재 소스가 매니페스트의 빌드 입력과 다릅니다. 소스에서 재빌드한 산출물과 매니페스트를 함께 갱신하세요.");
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
  if (!bytes.subarray(0, WASM_HEADER.length).equals(WASM_HEADER)) fail(`WASM 헤더가 올바르지 않습니다: ${artifact.path}`);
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

// 일부 CAS 응답은 fetch가 전송 압축을 풀고도 본문 자체에 Brotli 압축이 한 겹 남는다.
// 짧게 도착한 일반 WASM은 기존 재시도 경로로 보내고, 추가 압축 해제는 한 번만 허용한다.
function unpackShortBody(body, artifact) {
  if (body.length === 0 || body.subarray(0, 4).equals(WASM_HEADER.subarray(0, 4))) return null;
  let decoded;
  try {
    decoded = brotliDecompressSync(body, { maxOutputLength: artifact.byteLength, info: true });
  } catch (error) {
    if (error.code === "ERR_BUFFER_TOO_LARGE") fail(`Brotli 다운로드 크기 상한을 초과했습니다: ${artifact.path}`);
    // 끊긴 바이트열은 Brotli 스트림으로 읽을 수 없으므로 전송을 다시 시도한다.
    return null;
  }
  if (decoded.engine.bytesWritten !== body.length) fail(`Brotli 본문 뒤에 추가 바이트가 있습니다: ${artifact.path}`);
  verifyBytes(decoded.buffer, artifact);
  return decoded.buffer;
}

async function readDownload(response, artifact, signal, acceptEncoding) {
  const contentEncoding = (response.headers.get("content-encoding") ?? "").trim().toLowerCase();
  const length = response.headers.get("content-length");
  if (contentEncoding === "" || contentEncoding === "identity") {
    if (length !== null && (!/^\d+$/u.test(length) || Number(length) !== artifact.byteLength)) fail(`다운로드 크기가 고정값과 다릅니다: ${artifact.path}`);
  } else if (contentEncoding === "br") {
    // fetch()는 br 본문을 투명하게 해제하지만 Content-Length 헤더는 압축 전송 크기를 유지한다.
    if (length !== null) {
      const wireBytes = /^\d+$/u.test(length) ? Number(length) : NaN;
      if (!Number.isSafeInteger(wireBytes) || wireBytes < 1 || wireBytes > artifact.byteLength + MAX_BROTLI_LENGTH_OVERHEAD_BYTES) {
        fail(`다운로드 크기가 고정값과 다릅니다: ${artifact.path}`);
      }
    }
  } else {
    fail(`허용하지 않은 다운로드 인코딩입니다(${contentEncoding}): ${artifact.path}`);
  }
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
  if (received !== artifact.byteLength) {
    const unpacked = unpackShortBody(bytes.subarray(0, received), artifact);
    if (unpacked) return unpacked;
    throw new WasmDownloadTruncatedError(`Studio WASM 준비 실패: 다운로드 바이트 크기가 부족합니다: ${artifact.path} (received=${received}, expected=${artifact.byteLength}, requested=${acceptEncoding}, encoding=${contentEncoding || "identity"})`);
  }
  verifyBytes(bytes, artifact);
  return bytes;
}

function waitForRetry(delayMs, signal) {
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolveDelay, rejectDelay) => {
    const onAbort = () => {
      clearTimeout(timer);
      rejectDelay(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolveDelay();
    }, delayMs);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function downloadArtifactOnce(artifact, storage, fetchImpl, timeoutMs, parentSignal, acceptEncoding) {
  if (parentSignal?.aborted) throw parentSignal.reason;
  const casUrl = new URL(`${storage.pathPrefix}/${artifact.sha256}.wasm`, storage.origin);
  if (casUrl.origin !== CAS_ORIGIN || casUrl.username || casUrl.password || casUrl.hash) {
    fail("허용하지 않은 R2 CAS 다운로드 주소입니다.");
  }
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parentSignal.reason);
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(new WasmDownloadTimeoutError(`WASM 다운로드 시간 초과: ${artifact.path}`)), timeoutMs);
  try {
    const response = await abortable(fetchImpl(casUrl.href, {
      redirect: "manual",
      signal: controller.signal,
      credentials: "omit",
      headers: { "accept-encoding": acceptEncoding },
    }), controller.signal);
    if (response.status >= 300 && response.status < 400) {
      if (response.body) await abortable(response.body.cancel().catch(() => {}), controller.signal);
      fail("허용하지 않은 다운로드 리다이렉트입니다.");
    }
    if (response.status !== 200) {
      if (response.body) await abortable(response.body.cancel().catch(() => {}), controller.signal);
      if (RETRYABLE_DOWNLOAD_STATUSES.has(response.status)) failRetryableHttp(response.status, artifact.path);
      fail(`R2 CAS 다운로드 HTTP ${response.status}: ${artifact.path}`);
    }
    return await readDownload(response, artifact, controller.signal, acceptEncoding);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onParentAbort);
    controller.abort();
  }
}

async function downloadArtifact(artifact, storage, fetchImpl, timeoutMs, parentSignal) {
  let acceptEncoding = "br";
  for (let attempt = 0; attempt < MAX_DOWNLOAD_ATTEMPTS; attempt += 1) {
    if (parentSignal?.aborted) throw parentSignal.reason;
    try {
      return await downloadArtifactOnce(artifact, storage, fetchImpl, timeoutMs, parentSignal, acceptEncoding);
    } catch (error) {
      if (parentSignal?.aborted) throw error;
      const retryable = error instanceof WasmDownloadTimeoutError || error instanceof WasmDownloadTruncatedError
        || Boolean(error?.retryableHttpStatus) || isRetryableTransportError(error);
      if (!retryable || attempt === MAX_DOWNLOAD_ATTEMPTS - 1) throw error;
      // Retry the same immutable artifact without compression after a clean premature EOF.
      if (error instanceof WasmDownloadTruncatedError) acceptEncoding = "identity";
      await waitForRetry(retryDelayMs(attempt, timeoutMs), parentSignal);
    }
  }
  fail("다운로드가 완료되지 않았습니다.");
}

async function downloadArtifacts(missing, storage, fetchImpl, timeoutMs, concurrency) {
  if (missing.length === 0) return [];
  const results = new Array(missing.length);
  const batchController = new AbortController();
  let nextIndex = 0;
  let failed = false;
  let firstError;
  const workerCount = Math.min(concurrency, missing.length);
  const worker = async () => {
    while (!batchController.signal.aborted) {
      const index = nextIndex;
      if (index >= missing.length) break;
      nextIndex += 1;
      const artifact = missing[index];
      try {
        const bytes = await downloadArtifact(artifact, storage, fetchImpl, timeoutMs, batchController.signal);
        results[index] = { artifact, bytes };
      } catch (error) {
        if (!failed) {
          failed = true;
          firstError = error;
          batchController.abort(firstError);
        }
        break;
      }
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  if (failed) throw firstError;
  return results;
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

/** 검증된 R2 CAS 파일만 원래 정적 자산 경로에 놓으며 기존 잘못된 파일은 덮어쓰지 않는다. */
export async function materializeStudioWasm({
  root = ROOT, checkOnly = false, fetchImpl = globalThis.fetch,
  timeoutMs = DOWNLOAD_TIMEOUT_MS, concurrency = DOWNLOAD_CONCURRENCY,
} = {}) {
  root = resolve(root);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > DOWNLOAD_TIMEOUT_MS) fail("다운로드 제한 시간은 1~30000ms여야 합니다.");
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > MAX_DOWNLOAD_CONCURRENCY) {
    fail(`다운로드 동시 실행 수는 1~${MAX_DOWNLOAD_CONCURRENCY}여야 합니다.`);
  }
  const manifest = readManifest(root);
  const validated = validateStudioWasmManifest(manifest, { root });
  const missing = validated.artifacts.filter((artifact) => !verifyExisting(root, artifact));
  if (checkOnly && missing.length) fail(`누락된 산출물 ${missing.length}개가 있습니다. pnpm run prepare:studio-wasm을 실행하세요.`);
  const downloads = await downloadArtifacts(missing, validated.storage, fetchImpl, timeoutMs, concurrency);
  if (!isDeepStrictEqual(manifest, readManifest(root))) fail("다운로드 중 매니페스트가 변경됐습니다.");
  validateStudioWasmManifest(manifest, { root });
  for (const artifact of validated.artifacts) {
    if (!verifyExisting(root, artifact) && !missing.includes(artifact)) fail(`검증한 산출물이 사라졌습니다: ${artifact.path}`);
  }
  let created = 0;
  for (const { artifact, bytes } of downloads) if (publishArtifact(root, artifact, bytes)) created += 1;
  for (const artifact of validated.artifacts) if (!verifyExisting(root, artifact)) fail(`산출물 검증을 완료하지 못했습니다: ${artifact.path}`);
  return { storageKind: validated.storage.kind, created, verified: validated.artifacts.length };
}

export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) fail("사용법: node scripts/materialize-studio-wasm.mjs [--check]");
  const result = await materializeStudioWasm({ checkOnly: args[0] === "--check" });
  console.log(`Studio WASM ${result.verified}개 검증 완료 · ${result.created}개 생성`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
