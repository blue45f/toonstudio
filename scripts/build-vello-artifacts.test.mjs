import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { buildVelloArtifacts, velloBuildEnvironment } from "./build-vello-artifacts.mjs";
import {
  VELLO_CRATE_PATH,
  VELLO_GENERATED_FILES,
  parseVelloCargoTreePackageKeys,
  validateVelloBuildProvenance,
  velloSha256,
} from "./vello-artifact-contract.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

function fixture(t) {
  const repositoryRoot = mkdtempSync(join(tmpdir(), "toonstudio-vello-contract-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(repositoryRoot, { recursive: true, force: true }));
  const files = [
    `${VELLO_CRATE_PATH}/Cargo.toml`, `${VELLO_CRATE_PATH}/Cargo.lock`,
    `${VELLO_CRATE_PATH}/src/lib.rs`, "scripts/build-vello-artifacts.mjs",
    "scripts/vello-artifact-contract.mjs",
    ...["wgpu-toon", "vello-hybrid", "velato", "vello-svg"].map((name) => `crates/vendor/${name}/src/lib.rs`),
  ];
  for (const path of files) {
    mkdirSync(dirname(join(repositoryRoot, path)), { recursive: true });
    writeFileSync(join(repositoryRoot, path), `source: ${path}\n`);
  }
  const calls = [];
  const crateDirectory = join(repositoryRoot, VELLO_CRATE_PATH);
  const toolDirectory = join(repositoryRoot, "tools");
  const wasmBindgen = join(toolDirectory, process.platform === "win32" ? "wasm-bindgen.exe" : "wasm-bindgen");
  mkdirSync(toolDirectory);
  writeFileSync(wasmBindgen, "locked wasm-bindgen CLI fixture\n");
  function run(command, args, options) {
    calls.push({ command, args, options });
    if (command === "rustc") return "rustc 1.97.0\ncommit-hash: test\n";
    if (["which", "where.exe"].includes(command)) return `${wasmBindgen}\n`;
    if (command === wasmBindgen) return "wasm-bindgen 0.2.129\n";
    if (args[0] === "--version") return `${command} test-version\n`;
    if (command === "cargo" && args[0] === "metadata") {
      return JSON.stringify({ packages: [
        { source: null, manifest_path: join(crateDirectory, "Cargo.toml") },
        { source: "registry+https://github.com/rust-lang/crates.io-index", name: "wasm-bindgen", version: "0.2.129" },
      ] });
    }
    if (command === "cargo" && args[0] === "tree") {
      return `studio-engine-vello v0.1.0 (${crateDirectory})\nparley v0.14.0\nharfrust v0.16.2\nskrifa v0.49.0\nwasm-bindgen v0.2.129\n`;
    }
    assert.equal(command, "wasm-pack");
    assert.equal(args[0], "build");
    assert.ok(args.includes("--locked"));
    assert.ok(args.includes("--no-default-features"));
    assert.equal(args[args.indexOf("--mode") + 1], "no-install");
    const outputDirectory = args[args.indexOf("--out-dir") + 1];
    assert.equal(existsSync(outputDirectory), false, "빌드는 이전 제품 출력 디렉터리를 재사용하지 않는다");
    mkdirSync(outputDirectory, { recursive: true });
    for (const file of VELLO_GENERATED_FILES) {
      writeFileSync(join(outputDirectory, file), file.endsWith(".wasm")
        ? Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0])
        : `generated ${file}\n`);
    }
    return "";
  }
  return { repositoryRoot, crateDirectory, calls, run, wasmBindgen, environment: { PATH: toolDirectory } };
}

test("CPU/GPU 실제 빌드 완료 뒤 source·feature·전체 생성 파일을 고정한다", (t) => {
  const f = fixture(t);
  const result = buildVelloArtifacts(f);
  assert.deepEqual(result.artifacts.map(({ id }) => id), ["pkg", "pkg-gpu"]);
  assert.deepEqual(result.artifacts[1].features, ["hybrid", "lottie", "svg"]);
  const builds = f.calls.filter(({ command, args }) => command === "wasm-pack" && args[0] === "build");
  assert.equal(builds.length, 2);
  assert.ok(builds.every(({ options }) => options.env.CARGO_TARGET_DIR.includes("toonstudio-vello-build-")));
  assert.ok(!builds[0].options.env.CARGO_TARGET_DIR.startsWith(f.crateDirectory));
  assert.equal(validateVelloBuildProvenance(f).provenance.source.sha256, result.source.sha256);
  assert.equal(readFileSync(join(f.crateDirectory, "pkg/INTEGRITY.sha256"), "utf8").trim().split("\n").length, 5);
  assert.equal(result.toolchain.wasmBindgen, "wasm-bindgen 0.2.129");
  assert.equal(result.toolchain.wasmBindgenBinarySha256, velloSha256(readFileSync(f.wasmBindgen)));
});

test("PATH의 CLI가 없거나 Cargo.lock과 버전이 다르면 자동 설치 없이 빌드를 거부한다", (t) => {
  for (const missing of [true, false]) {
    const f = fixture(t);
    const run = (command, args, options) => {
      if (missing && ["which", "where.exe"].includes(command)) throw new Error("not found");
      if (command === f.wasmBindgen) return "wasm-bindgen 0.2.128\n";
      return f.run(command, args, options);
    };
    assert.throws(() => buildVelloArtifacts({ ...f, run }), /cargo install --locked wasm-bindgen-cli --version 0\.2\.129/u);
    assert.ok(!f.calls.some(({ command, args }) => command === "wasm-pack" && args[0] === "build"));
    assert.equal(existsSync(join(f.crateDirectory, "BUILD_PROVENANCE.json")), false);
  }
});

test("버전 문자열이 같아도 빌드 중 CLI 바이트가 바뀌면 산출물을 발행하지 않는다", (t) => {
  const f = fixture(t);
  const run = (command, args, options) => {
    const result = f.run(command, args, options);
    if (command === "wasm-pack" && args[0] === "build") writeFileSync(f.wasmBindgen, "replaced CLI\n");
    return result;
  };
  assert.throws(() => buildVelloArtifacts({ ...f, run }), /빌드 중 wasm-bindgen CLI가 변경/u);
  assert.equal(existsSync(join(f.crateDirectory, "BUILD_PROVENANCE.json")), false);
  assert.equal(existsSync(join(f.crateDirectory, "pkg")), false);
});

test("CLI 해시 누락과 잠긴 WASM 패키지 버전 불일치를 영수증 검사에서 거부한다", (t) => {
  const f = fixture(t);
  const result = buildVelloArtifacts(f);
  const receipt = join(f.crateDirectory, "BUILD_PROVENANCE.json");
  const missingHash = structuredClone(result);
  delete missingHash.toolchain.wasmBindgenBinarySha256;
  writeFileSync(receipt, JSON.stringify(missingHash));
  assert.throws(() => validateVelloBuildProvenance(f), /실제 wasm-bindgen CLI 버전이나 실행 파일 해시/u);
  const wrongVersion = structuredClone(result);
  wrongVersion.toolchain.wasmBindgen = "wasm-bindgen 0.2.128";
  writeFileSync(receipt, JSON.stringify(wrongVersion));
  assert.throws(() => validateVelloBuildProvenance(f), /CLI와 잠긴 패키지 버전이 다릅니다/u);
});

test("두 번째 빌드 실패 시 기존 제품 파일과 영수증을 그대로 유지한다", (t) => {
  const f = fixture(t);
  mkdirSync(join(f.crateDirectory, "pkg"));
  const oldFile = join(f.crateDirectory, "pkg/studio_engine_vello.js");
  const receipt = join(f.crateDirectory, "BUILD_PROVENANCE.json");
  writeFileSync(oldFile, "previous generated bytes");
  writeFileSync(receipt, "previous receipt");
  const run = (command, args, options) => {
    if (command === "wasm-pack" && args.includes("hybrid,lottie,svg")) throw new Error("GPU compile failed");
    return f.run(command, args, options);
  };
  assert.throws(() => buildVelloArtifacts({ ...f, run }), /GPU compile failed/u);
  assert.equal(readFileSync(oldFile, "utf8"), "previous generated bytes");
  assert.equal(readFileSync(receipt, "utf8"), "previous receipt");
});

test("영수증 없는 기존 산출물과 --locked가 빠진 영수증을 거부한다", (t) => {
  const f = fixture(t);
  assert.throws(() => validateVelloBuildProvenance(f), /실제 CPU\/GPU 빌드 영수증이 없습니다/u);
  buildVelloArtifacts(f);
  const receiptPath = join(f.crateDirectory, "BUILD_PROVENANCE.json");
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  receipt.artifacts[1].command = receipt.artifacts[1].command.filter((value) => value !== "--locked");
  writeFileSync(receiptPath, JSON.stringify(receipt));
  assert.throws(() => validateVelloBuildProvenance(f), /--locked 빌드 명령/u);
});

for (const path of [
  `${VELLO_CRATE_PATH}/Cargo.lock`, `${VELLO_CRATE_PATH}/src/lib.rs`,
  "crates/vendor/wgpu-toon/src/lib.rs", "crates/vendor/velato/src/added.rs",
  "scripts/build-vello-artifacts.mjs", ".cargo/config.toml",
]) {
  test(`기존 바이너리의 해시가 맞아도 변경 소스를 거부한다: ${path}`, (t) => {
    const f = fixture(t);
    buildVelloArtifacts(f);
    mkdirSync(dirname(join(f.repositoryRoot, path)), { recursive: true });
    writeFileSync(join(f.repositoryRoot, path), "changed after build\n");
    assert.throws(() => validateVelloBuildProvenance(f), /마지막 실제 빌드 이후 변경/u);
  });
}

test("WASM glue 또는 타입을 바꾸고 INTEGRITY만 갱신해도 빌드 영수증 검증이 실패한다", (t) => {
  const f = fixture(t);
  buildVelloArtifacts(f);
  writeFileSync(join(f.crateDirectory, "pkg/studio_engine_vello.d.ts"), "changed exported contract\n");
  writeFileSync(join(f.crateDirectory, "pkg/INTEGRITY.sha256"), "replaced integrity\n");
  assert.throws(() => validateVelloBuildProvenance(f), /실제 빌드 영수증과 다릅니다/u);
});

test("빌드 중 Rust 소스가 바뀌면 산출물이나 영수증을 발행하지 않는다", (t) => {
  const f = fixture(t);
  const run = (command, args, options) => {
    const result = f.run(command, args, options);
    if (command === "wasm-pack" && args[0] === "build") {
      writeFileSync(join(f.crateDirectory, "src/lib.rs"), "concurrent change\n");
    }
    return result;
  };
  assert.throws(() => buildVelloArtifacts({ ...f, run }), /빌드 중 소스가 변경/u);
  assert.equal(existsSync(join(f.crateDirectory, "BUILD_PROVENANCE.json")), false);
  assert.equal(existsSync(join(f.crateDirectory, "pkg")), false);
});

test("동일 버전 transitive crate를 이름만으로 합치지 않는다", () => {
  assert.deepEqual(parseVelloCargoTreePackageKeys(
    "studio-engine-vello v0.1.0 (/repo/crate)\nskrifa v0.44.0\nskrifa v0.49.0\nskrifa v0.44.0 (*)\n",
  ), ["skrifa@0.44.0", "skrifa@0.49.0"]);
});

test("외부 컴파일 옵션을 제거하고 기록한 SIMD/release 빌드 환경을 사용한다", () => {
  const result = velloBuildEnvironment({
    PATH: "/tools", RUSTUP_TOOLCHAIN: "1.97.0", RUSTFLAGS: "different flags",
    CARGO_ENCODED_RUSTFLAGS: "other flags", CARGO_PROFILE_RELEASE_OPT_LEVEL: "0",
    CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS: "other target flags", RUSTC: "different-rustc", RUSTC_WRAPPER: "wrapper",
  }, "/fresh/target");
  assert.deepEqual(result, {
    PATH: "/tools", RUSTUP_TOOLCHAIN: "1.97.0", RUSTFLAGS: "-C target-feature=+simd128",
    CARGO_TARGET_DIR: "/fresh/target", CARGO_INCREMENTAL: "0", CARGO_TERM_COLOR: "never",
  });
});
