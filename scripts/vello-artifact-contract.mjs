import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const VELLO_REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const VELLO_CRATE_PATH = "crates/studio-engine-vello";
export const VELLO_BUILD_PROVENANCE_FILE = "BUILD_PROVENANCE.json";
export const VELLO_BUILD_TARGET = "wasm32-unknown-unknown";
export const VELLO_BUILD_RUSTFLAGS = "-C target-feature=+simd128";
export const VELLO_BUILD_ARTIFACTS = Object.freeze([
  Object.freeze({ id: "pkg", features: Object.freeze([]) }),
  Object.freeze({ id: "pkg-gpu", features: Object.freeze(["hybrid", "lottie", "svg"]) }),
]);
export const VELLO_GENERATED_FILES = Object.freeze([
  "package.json",
  "studio_engine_vello.d.ts",
  "studio_engine_vello.js",
  "studio_engine_vello_bg.wasm",
  "studio_engine_vello_bg.wasm.d.ts",
]);
const SOURCE_ROOTS = Object.freeze([
  `${VELLO_CRATE_PATH}/Cargo.toml`,
  `${VELLO_CRATE_PATH}/Cargo.lock`,
  `${VELLO_CRATE_PATH}/src`,
  "crates/vendor/wgpu-toon",
  "crates/vendor/vello-hybrid",
  "crates/vendor/velato",
  "crates/vendor/vello-svg",
  "scripts/build-vello-artifacts.mjs",
  "scripts/vello-artifact-contract.mjs",
]);
const OPTIONAL_SOURCE_ROOTS = Object.freeze([
  ".cargo",
  "rust-toolchain",
  "rust-toolchain.toml",
  `${VELLO_CRATE_PATH}/.cargo`,
  `${VELLO_CRATE_PATH}/build.rs`,
  `${VELLO_CRATE_PATH}/rust-toolchain`,
  `${VELLO_CRATE_PATH}/rust-toolchain.toml`,
]);
const REBUILD_HINT = "node scripts/build-vello-artifacts.mjs로 CPU/GPU 산출물을 다시 빌드하세요.";

export function velloSha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function fail(message) {
  throw new Error(`Vello 빌드 출처 검증 실패: ${message} ${REBUILD_HINT}`);
}

function stableJson(value) {
  return JSON.stringify(value);
}

function sourceFiles(repositoryRoot, path) {
  const absolutePath = join(repositoryRoot, path);
  if (!existsSync(absolutePath)) fail(`필수 소스가 없습니다: ${path}.`);
  const stat = lstatSync(absolutePath);
  if (stat.isSymbolicLink()) fail(`소스 심볼릭 링크를 허용하지 않습니다: ${path}.`);
  if (stat.isFile()) return [{ path, sha256: velloSha256(readFileSync(absolutePath)) }];
  if (!stat.isDirectory()) fail(`일반 소스 파일이나 디렉터리가 아닙니다: ${path}.`);
  return readdirSync(absolutePath).sort().flatMap((name) => {
    if (name === ".git" || name === "target") return [];
    return sourceFiles(repositoryRoot, `${path}/${name}`);
  });
}

/** 생성물과 무관한 실제 Rust/vendor/빌드 설정을 고정한다. 새 소스 파일도 digest에 포함된다. */
export function collectVelloBuildSource(repositoryRoot = VELLO_REPOSITORY_ROOT) {
  const paths = [
    ...SOURCE_ROOTS,
    ...OPTIONAL_SOURCE_ROOTS.filter((path) => existsSync(join(repositoryRoot, path))),
  ].sort();
  const roots = paths.map((path) => {
    const files = sourceFiles(repositoryRoot, path);
    return { path, files: files.length, sha256: velloSha256(stableJson(files)) };
  });
  return { sha256: velloSha256(stableJson(roots)), roots };
}

export function velloBuildArguments(artifact, outputDirectory = artifact.id) {
  return [
    "build", "--target", "web", "--release", "--mode", "no-install", "--out-dir", outputDirectory,
    "--", "--locked", "--no-default-features",
    ...(artifact.features.length ? ["--features", artifact.features.join(",")] : []),
  ];
}

export function parseVelloCargoTreePackageKeys(treeText) {
  const packages = new Set();
  for (const rawLine of treeText.split("\n")) {
    const line = rawLine.trim().replace(/ \(\*\)$/u, "")
      .replace(/ \(proc-macro\)$/u, "").replace(/ \([^)]*[\\/][^)]*\)$/u, "");
    if (!line) continue;
    const match = line.match(/^([^ ]+) v([^ ]+)$/u);
    if (!match) fail(`cargo tree 행을 읽을 수 없습니다: ${rawLine}.`);
    if (match[1] !== "studio-engine-vello") packages.add(`${match[1]}@${match[2]}`);
  }
  if (packages.size === 0) fail("cargo tree 외부 의존성이 비어 있습니다.");
  return [...packages].sort();
}

export function collectVelloArtifactFiles(directory, artifactId) {
  return VELLO_GENERATED_FILES.map((name) => {
    const file = join(directory, name);
    if (!existsSync(file) || !lstatSync(file).isFile()) fail(`빌드 산출물이 없습니다: ${artifactId}/${name}.`);
    const contents = readFileSync(file);
    if (contents.length === 0) fail(`빈 빌드 산출물입니다: ${artifactId}/${name}.`);
    if (name.endsWith(".wasm") && !WebAssembly.validate(contents)) {
      fail(`WASM 모듈을 읽을 수 없습니다: ${artifactId}/${name}.`);
    }
    return { path: `${artifactId}/${name}`, sha256: velloSha256(contents) };
  });
}

function validateArtifactShape(artifact, policy) {
  if (!artifact || stableJson(artifact.features) !== stableJson(policy.features)
    || stableJson(artifact.command) !== stableJson(["wasm-pack", ...velloBuildArguments(policy)])) {
    fail(`${policy.id}의 --locked 빌드 명령이나 feature 목록이 다릅니다.`);
  }
  if (!Array.isArray(artifact.packages) || artifact.packages.length === 0
    || artifact.packages.some((key) => typeof key !== "string" || !/^[a-zA-Z0-9_-]+@[^\s@]+$/u.test(key))
    || stableJson(artifact.packages) !== stableJson([...new Set(artifact.packages)].sort())) {
    fail(`${policy.id}의 잠긴 패키지 목록이 올바르지 않습니다.`);
  }
}

/** Rust 설치 없이 릴리스·CI에서 같은 source/feature/JS/WASM 조합인지 검사한다. */
export function validateVelloBuildProvenance({ repositoryRoot = VELLO_REPOSITORY_ROOT } = {}) {
  const directory = join(repositoryRoot, VELLO_CRATE_PATH);
  const provenancePath = join(directory, VELLO_BUILD_PROVENANCE_FILE);
  if (!existsSync(provenancePath)) fail("실제 CPU/GPU 빌드 영수증이 없습니다.");
  const contents = readFileSync(provenancePath, "utf8");
  let provenance;
  try { provenance = JSON.parse(contents); } catch { fail("빌드 영수증 JSON을 읽을 수 없습니다."); }
  if (provenance === null || typeof provenance !== "object") fail("빌드 영수증이 객체가 아닙니다.");
  if (provenance.schemaVersion !== 1 || provenance.target !== VELLO_BUILD_TARGET
    || provenance.profile !== "release" || provenance.rustflags !== VELLO_BUILD_RUSTFLAGS
    || provenance.freshTargetDirectory !== true
    || !Array.isArray(provenance.artifacts) || provenance.artifacts.length !== VELLO_BUILD_ARTIFACTS.length) {
    fail("빌드 영수증 헤더가 올바르지 않습니다.");
  }
  for (const name of ["rustc", "cargo", "wasmPack", "wasmBindgen"]) {
    if (typeof provenance.toolchain?.[name] !== "string" || !provenance.toolchain[name].trim()) {
      fail(`빌드 도구 버전이 없습니다: ${name}.`);
    }
  }
  const wasmBindgenVersion = provenance.toolchain.wasmBindgen.match(/^wasm-bindgen (\S+)(?:\s.*)?$/u)?.[1];
  if (!wasmBindgenVersion || !/^[0-9a-f]{64}$/u.test(provenance.toolchain.wasmBindgenBinarySha256 ?? "")) {
    fail("실제 wasm-bindgen CLI 버전이나 실행 파일 해시가 없습니다.");
  }
  if (stableJson(provenance.source) !== stableJson(collectVelloBuildSource(repositoryRoot))) {
    fail("Rust/Cargo/vendor 소스 또는 빌드 설정이 마지막 실제 빌드 이후 변경됐습니다.");
  }
  const ids = provenance.artifacts.map(({ id }) => id);
  if (stableJson(ids) !== stableJson(VELLO_BUILD_ARTIFACTS.map(({ id }) => id))) {
    fail("CPU/GPU 산출물 목록이 중복되거나 누락됐습니다.");
  }
  for (const policy of VELLO_BUILD_ARTIFACTS) {
    const artifact = provenance.artifacts.find(({ id }) => id === policy.id);
    validateArtifactShape(artifact, policy);
    if (stableJson(artifact.packages.filter((key) => key.startsWith("wasm-bindgen@")))
      !== stableJson([`wasm-bindgen@${wasmBindgenVersion}`])) {
      fail(`${policy.id}의 wasm-bindgen CLI와 잠긴 패키지 버전이 다릅니다.`);
    }
    const actualFiles = collectVelloArtifactFiles(join(directory, policy.id), policy.id);
    if (stableJson(artifact.files) !== stableJson(actualFiles)) {
      fail(`${policy.id}의 JS/WASM/타입 파일이 실제 빌드 영수증과 다릅니다.`);
    }
  }
  return { provenance, sha256: velloSha256(contents) };
}

export function assertVelloLocalPackageRoots(metadata, repositoryRoot = VELLO_REPOSITORY_ROOT) {
  const allowed = new Set([VELLO_CRATE_PATH, ...SOURCE_ROOTS.filter((path) => path.startsWith("crates/vendor/"))]);
  for (const entry of metadata.packages) {
    if (entry.source !== null) continue;
    const path = relative(repositoryRoot, dirname(entry.manifest_path)).replaceAll("\\", "/");
    if (!allowed.has(path)) fail(`출처를 고정하지 않은 로컬 Cargo 의존성입니다: ${path}.`);
  }
}
