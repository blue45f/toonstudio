#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  VELLO_BUILD_ARTIFACTS,
  VELLO_BUILD_PROVENANCE_FILE,
  VELLO_BUILD_RUSTFLAGS,
  VELLO_BUILD_TARGET,
  VELLO_CRATE_PATH,
  VELLO_REPOSITORY_ROOT,
  assertVelloLocalPackageRoots,
  collectVelloArtifactFiles,
  collectVelloBuildSource,
  parseVelloCargoTreePackageKeys,
  validateVelloBuildProvenance,
  velloBuildArguments,
  velloSha256,
} from "./vello-artifact-contract.mjs";

function execute(command, args, options) {
  return execFileSync(command, args, {
    ...options, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  });
}

/** 외부 compiler 설정이 기록된 release/SIMD 계약을 조용히 바꾸지 못하게 한다. */
export function velloBuildEnvironment(source, targetDirectory) {
  const env = Object.fromEntries(Object.entries(source).filter(([name]) =>
    !name.startsWith("CARGO_PROFILE_")
    && !/^CARGO_TARGET_.+_RUSTFLAGS$/u.test(name)
    && !["CARGO_ENCODED_RUSTFLAGS", "CARGO_BUILD_RUSTFLAGS", "RUSTC", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER"].includes(name),
  ));
  return {
    ...env, CARGO_TARGET_DIR: targetDirectory, CARGO_INCREMENTAL: "0",
    CARGO_TERM_COLOR: "never", RUSTFLAGS: VELLO_BUILD_RUSTFLAGS,
  };
}

function featureArguments(artifact) {
  return artifact.features.length ? ["--features", artifact.features.join(",")] : [];
}

function cargoPackageKeys(run, artifact, options) {
  return parseVelloCargoTreePackageKeys(run("cargo", [
    "tree", "--locked", "--target", VELLO_BUILD_TARGET, "--edges", "normal",
    "--prefix", "none", "--no-default-features", ...featureArguments(artifact),
  ], options));
}

function wasmBindgenTool(run, metadata, options) {
  const versions = [...new Set(metadata.packages
    .filter(({ name }) => name === "wasm-bindgen").map(({ version }) => version))];
  if (versions.length !== 1 || typeof versions[0] !== "string") {
    throw new Error("Cargo.lock의 wasm-bindgen 버전을 하나로 결정할 수 없습니다. 잠긴 의존성을 확인하세요.");
  }
  const hint = `cargo install --locked wasm-bindgen-cli --version ${versions[0]} 후 실행 파일을 PATH에 넣으세요.`;
  let path;
  try {
    path = run(process.platform === "win32" ? "where.exe" : "which", ["wasm-bindgen"], options)
      .trim().split(/\r?\n/u)[0];
  } catch (error) {
    throw new Error(`PATH에 wasm-bindgen CLI가 없습니다. ${hint}`, { cause: error });
  }
  if (!path) throw new Error(`PATH에 wasm-bindgen CLI가 없습니다. ${hint}`);
  path = resolve(options.cwd, path);
  const version = run(path, ["--version"], options).trim();
  if (version.match(/^wasm-bindgen (\S+)(?:\s.*)?$/u)?.[1] !== versions[0]) {
    throw new Error(`wasm-bindgen CLI와 Cargo.lock 버전이 다릅니다: ${version}. ${hint}`);
  }
  return { path, version, sha256: velloSha256(readFileSync(path)) };
}

function writeIntegrity(directory, files) {
  writeFileSync(join(directory, "INTEGRITY.sha256"), files.map(({ path, sha256 }) =>
    `${sha256}  ${basename(path)}`,
  ).join("\n") + "\n", "utf8");
}

/** 빈 target/output에서 두 빌드가 끝난 뒤에만 제품 산출물과 영수증을 함께 갱신한다. */
export function buildVelloArtifacts({
  repositoryRoot = VELLO_REPOSITORY_ROOT,
  run = execute,
  environment = process.env,
} = {}) {
  const crateDirectory = join(repositoryRoot, VELLO_CRATE_PATH);
  const source = collectVelloBuildSource(repositoryRoot);
  const stagingDirectory = mkdtempSync(join(tmpdir(), "toonstudio-vello-build-"));
  const options = {
    cwd: crateDirectory,
    env: velloBuildEnvironment(environment, join(stagingDirectory, "target")),
    stdio: ["ignore", "pipe", "inherit"],
  };
  try {
    const toolchain = {
      rustc: run("rustc", ["-Vv"], options).trim(),
      cargo: run("cargo", ["--version"], options).trim(),
      wasmPack: run("wasm-pack", ["--version"], options).trim(),
    };
    const metadata = JSON.parse(run("cargo", [
      "metadata", "--locked", "--format-version", "1", "--filter-platform", VELLO_BUILD_TARGET,
      "--no-default-features", "--features", "hybrid,lottie,svg",
    ], options));
    assertVelloLocalPackageRoots(metadata, repositoryRoot);
    const wasmBindgen = wasmBindgenTool(run, metadata, options);
    options.env.PATH = [dirname(wasmBindgen.path), options.env.PATH].filter(Boolean).join(delimiter);
    toolchain.wasmBindgen = wasmBindgen.version;
    toolchain.wasmBindgenBinarySha256 = wasmBindgen.sha256;
    const artifacts = [];
    for (const policy of VELLO_BUILD_ARTIFACTS) {
      const packages = cargoPackageKeys(run, policy, options);
      const outputDirectory = join(stagingDirectory, policy.id);
      run("wasm-pack", velloBuildArguments(policy, outputDirectory), { ...options, stdio: "inherit" });
      if (JSON.stringify(wasmBindgen) !== JSON.stringify(wasmBindgenTool(run, metadata, options))) {
        throw new Error("Vello 빌드 중 wasm-bindgen CLI가 변경됐습니다. 도구 설치가 끝난 뒤 다시 빌드하세요.");
      }
      if (JSON.stringify(packages) !== JSON.stringify(cargoPackageKeys(run, policy, options))) {
        throw new Error(`${policy.id} 빌드 중 잠긴 Cargo 의존성이 변경됐습니다.`);
      }
      artifacts.push({
        id: policy.id,
        features: [...policy.features],
        command: ["wasm-pack", ...velloBuildArguments(policy)],
        packages,
        files: collectVelloArtifactFiles(outputDirectory, policy.id),
      });
    }
    if (JSON.stringify(source) !== JSON.stringify(collectVelloBuildSource(repositoryRoot))) {
      throw new Error("Vello 빌드 중 소스가 변경됐습니다. 변경이 끝난 뒤 다시 빌드하세요.");
    }
    const provenance = {
      schemaVersion: 1, target: VELLO_BUILD_TARGET, profile: "release",
      rustflags: VELLO_BUILD_RUSTFLAGS, freshTargetDirectory: true, toolchain, source, artifacts,
    };
    // NOTICE/LICENSE는 별도 검토 갱신 단계가 소유한다. 생성 파일만 교체한다.
    for (const artifact of artifacts) {
      const directory = join(crateDirectory, artifact.id);
      mkdirSync(directory, { recursive: true });
      for (const { path } of artifact.files) {
        copyFileSync(join(stagingDirectory, path), join(crateDirectory, path));
      }
      writeIntegrity(directory, artifact.files);
    }
    writeFileSync(join(crateDirectory, VELLO_BUILD_PROVENANCE_FILE), `${JSON.stringify(provenance, null, 2)}\n`, "utf8");
    validateVelloBuildProvenance({ repositoryRoot });
    return provenance;
  } finally {
    rmSync(stagingDirectory, { recursive: true, force: true });
  }
}

export function main(args = process.argv.slice(2)) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
    throw new Error("사용법: node scripts/build-vello-artifacts.mjs [--check]");
  }
  if (args[0] === "--check") {
    validateVelloBuildProvenance();
    process.stdout.write("Vello CPU/GPU 소스·잠긴 빌드·산출물 출처가 일치합니다.\n");
    return;
  }
  const result = buildVelloArtifacts();
  process.stdout.write(`Vello CPU/GPU 실제 빌드를 완료했습니다 (${result.artifacts.map((artifact) => `${artifact.id}: ${artifact.packages.length} crates`).join(", ")}).\n`);
  process.stdout.write("다음 단계: node scripts/generate-third-party-notices.mjs --refresh-shipped-engine-notices\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
