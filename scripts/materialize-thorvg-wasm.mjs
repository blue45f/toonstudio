#!/usr/bin/env node
import { createHash } from "node:crypto";
import { linkSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const UPSTREAM_PACKAGE = "@thorvg/webcanvas";
const WASM_NAME = "thorvg.wasm";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function readRegularFile(path) {
  if (!lstatSync(path).isFile()) throw new Error(`일반 파일이 아닙니다: ${path}`);
  return readFileSync(path);
}

function assertPinnedBytes(bytes, expectedSha256, label) {
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expectedSha256) {
    throw new Error(`${label} SHA-256 불일치: 기대 ${expectedSha256}, 실제 ${actual}`);
  }
}

function verifyDestination(destination, expectedSha256) {
  let installed;
  try {
    installed = readRegularFile(destination);
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  assertPinnedBytes(installed, expectedSha256, "기존 ThorVG WASM");
  return true;
}

/**
 * 브라우저나 CI에서 별도 URL을 조회하지 않는다. 잠금된 의존성에서 받은 동일 바이트만
 * 기존 Vite 정적 자산 경로에 설치한다. 이미 존재하는 산출물은 갱신하지 않는다.
 */
export function materializeThorvgWasm({ root = ROOT, checkOnly = false } = {}) {
  const packageDir = join(root, "packages", "studio-engine-thorvg");
  const wasmDir = join(packageDir, "wasm");
  if (!lstatSync(wasmDir).isDirectory()) throw new Error("ThorVG WASM 경로가 일반 디렉터리가 아닙니다");
  const destination = join(wasmDir, WASM_NAME);
  const sha256Line = readRegularFile(join(wasmDir, "INTEGRITY.sha256")).toString("utf8").trim();
  const expectedSha256 = sha256Line.match(/^([a-f0-9]{64}) {2}thorvg\.wasm$/u)?.[1];
  if (!expectedSha256) throw new Error("ThorVG INTEGRITY.sha256에 고정된 바이트 해시가 없습니다");

  const localPackage = join(packageDir, "package.json");
  const pinnedVersion = readJson(localPackage).dependencies?.[UPSTREAM_PACKAGE];
  if (typeof pinnedVersion !== "string" || !/^\d+\.\d+\.\d+$/u.test(pinnedVersion)) {
    throw new Error("ThorVG 의존성 버전을 package.json에 정확히 고정해야 합니다");
  }

  const resolveFromPackage = createRequire(localPackage).resolve;
  const dist = dirname(resolveFromPackage(UPSTREAM_PACKAGE));
  const upstream = readJson(join(dist, "..", "package.json"));
  if (upstream.name !== UPSTREAM_PACKAGE || upstream.version !== pinnedVersion) {
    throw new Error(`설치된 ThorVG 패키지가 고정 버전 ${pinnedVersion}과 다릅니다`);
  }
  const bytes = readRegularFile(join(dist, WASM_NAME));
  assertPinnedBytes(bytes, expectedSha256, "설치된 ThorVG WASM");

  const verified = { version: pinnedVersion, sha256: expectedSha256, byteLength: bytes.byteLength };
  if (verifyDestination(destination, expectedSha256)) return { ...verified, created: false };
  if (checkOnly) throw new Error("ThorVG WASM이 없습니다. 먼저 pnpm run prepare:thorvg-wasm을 실행하세요");

  const stage = mkdtempSync(join(wasmDir, ".thorvg-wasm-"));
  try {
    const candidate = join(stage, WASM_NAME);
    writeFileSync(candidate, bytes, { flag: "wx", mode: 0o644 });
    try {
      // 같은 디렉터리의 파일로 원자적으로 게시하고 동시 생성본을 덮어쓰지 않는다.
      linkSync(candidate, destination);
    } catch (error) {
      if (error.code !== "EEXIST" || !verifyDestination(destination, expectedSha256)) throw error;
      return { ...verified, created: false };
    }
    return { ...verified, created: true };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length > 3 || (process.argv.length === 3 && process.argv[2] !== "--check")) {
      throw new Error("사용법: node scripts/materialize-thorvg-wasm.mjs [--check]");
    }
    const result = materializeThorvgWasm({ checkOnly: process.argv[2] === "--check" });
    console.log(`ThorVG WASM ${result.created ? "생성" : "확인"}: ${result.version} · ${result.byteLength} B · SHA-256 ${result.sha256}`);
  } catch (error) {
    console.error(`ThorVG WASM 준비 실패: ${error.message}`);
    process.exitCode = 1;
  }
}
