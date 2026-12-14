#!/usr/bin/env node
/**
 * `crates/studio-wasm64-drawing-core` Rust 크레이트를 `wasm32-unknown-unknown --release`로
 * 재현 가능하게 컴파일해 `apps/web/public/wasm/studio-wasm64-drawing-core.wasm`(< 48 KiB)을 생성·검증한다.
 *
 * 사용법:
 *   node scripts/build-wasm64-drawing-core.mjs           # 빌드 + 검증 + 복사
 *   node scripts/build-wasm64-drawing-core.mjs --check   # 고정 릴리스의 .wasm 바이너리 검증
 * Cargo 산출물이 48 KiB 이상일 때 Cargo와 Binaryen을 이어서 사용한다. 필요하면 WASM_OPT로 경로를 지정한다.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, "..");
export const CRATE_DIR = join(REPO_ROOT, "crates", "studio-wasm64-drawing-core");
export const CRATE_MANIFEST = join(CRATE_DIR, "Cargo.toml");
export const TARGET_WASM_PATH = join(
  CRATE_DIR,
  "target",
  "wasm32-unknown-unknown",
  "release",
  "studio_wasm64_drawing_core.wasm",
);
export const PUBLIC_WASM_PATH = join(
  REPO_ROOT,
  "apps",
  "web",
  "public",
  "wasm",
  "studio-wasm64-drawing-core.wasm",
);

export const MAX_WASM_BYTES = 48 * 1024;
export const EXPECTED_ABI_VERSION = 1;
export const EXPECTED_CAPABILITIES_MASK = 0x7f;

export const REQUIRED_WASM_EXPORTS = Object.freeze([
  "memory",
  "wasm_drawing_core_abi_version",
  "wasm_drawing_pointer_width_bits",
  "wasm_hotpath_capabilities",
  "wasm_alloc",
  "wasm_free",
  "wasm_unsharp_mask_rgba",
  "wasm_gaussian_blur_rgba",
  "wasm_apply_impasto_lighting_rgba",
  "wasm_mix_pigments_km_packed",
  "wasm_mix_pigments_km16_packed",
  "wasm_mix_pigments_km16_strip",
  "wasm_xor_tile_delta_bytes",
  "wasm_fnv1a_checksum",
  "wasm_sample_world_paper_height",
]);

const FORBIDDEN_PATH_MARKERS = Object.freeze(["/Users/", "/home/", "\\Users\\"]);

function buildCargoEnv() {
  const home = homedir();
  const cargoBinCandidates = [join(home, ".cargo", "bin"), "/Users/hjunkim/.cargo/bin"];
  const currentPath = process.env.PATH ?? "";
  const pathParts = currentPath.split(":").filter(Boolean);
  for (const dir of cargoBinCandidates) {
    if (existsSync(dir)) {
      const idx = pathParts.indexOf(dir);
      if (idx !== -1) {
        pathParts.splice(idx, 1);
      }
      pathParts.unshift(dir);
    }
  }

  const cargoHome = process.env.CARGO_HOME ?? join(home, ".cargo");
  const remapFlags = [
    `--remap-path-prefix=${REPO_ROOT}=/toonstudio`,
    `--remap-path-prefix=${cargoHome}=/cargo`,
    `--remap-path-prefix=${home}=/home-redacted`,
  ];
  const existingRustflags = (process.env.RUSTFLAGS ?? "").trim();
  const rustflags = existingRustflags ? `${existingRustflags} ${remapFlags.join(" ")}` : remapFlags.join(" ");

  return {
    ...process.env,
    PATH: pathParts.join(":"),
    RUSTFLAGS: rustflags,
  };
}

function runCargoReleaseWasmBuild() {
  const env = buildCargoEnv();
  const result = spawnSync(
    "cargo",
    [
      "build",
      "--locked",
      "--manifest-path",
      CRATE_MANIFEST,
      "--target-dir",
      join(CRATE_DIR, "target"),
      "--target",
      "wasm32-unknown-unknown",
      "--release",
      // workspace의 속도 우선 O3 대신 이 scalar 산출물에만 크기 최적화를 적용한다.
      "--config",
      'profile.release.opt-level="z"',
    ],
    {
      cwd: REPO_ROOT,
      env,
      stdio: "inherit",
    },
  );
  if (result.error) {
    throw new Error(`cargo 실행 실패: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`cargo wasm32-unknown-unknown --release 빌드 실패 (exit ${result.status ?? -1})`);
  }
  if (!existsSync(TARGET_WASM_PATH)) {
    throw new Error(`컴파일된 .wasm 산출물을 찾을 수 없습니다: ${TARGET_WASM_PATH}`);
  }
}

export async function verifyWasmBinary(wasmPath = PUBLIC_WASM_PATH) {
  if (!existsSync(wasmPath)) {
    throw new Error(`.wasm 바이너리가 존재하지 않습니다: ${wasmPath}`);
  }
  const bytes = readFileSync(wasmPath);
  const byteLength = bytes.byteLength;

  if (byteLength < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error(`유효한 WebAssembly 매직 헤더(\\0asm)가 아닙니다: ${wasmPath}`);
  }
  if (byteLength >= MAX_WASM_BYTES) {
    throw new Error(
      `.wasm 크기 예산 초과: ${byteLength.toLocaleString("en-US")} B >= 상한 ${MAX_WASM_BYTES.toLocaleString("en-US")} B (48 KiB)`,
    );
  }

  const latin1 = bytes.toString("latin1");
  for (const marker of FORBIDDEN_PATH_MARKERS) {
    if (latin1.includes(marker)) {
      throw new Error(`.wasm 바이너리 내부에 로컬 경로 마커(${marker})가 남아 있습니다`);
    }
  }

  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exportsObj = instance.exports;
  const exportNames = Object.keys(exportsObj).sort();
  for (const name of REQUIRED_WASM_EXPORTS) {
    if (!(name in exportsObj)) {
      throw new Error(`필수 Wasm export 누락: ${name}`);
    }
  }

  const abiVersionFn = exportsObj.wasm_drawing_core_abi_version;
  const capFn = exportsObj.wasm_hotpath_capabilities;
  if (typeof abiVersionFn !== "function" || typeof capFn !== "function") {
    throw new Error("ABI 버전 또는 기능 비트마스크 함수 export 형식이 올바르지 않습니다");
  }
  const abiVersion = Number(abiVersionFn());
  if (Number(exportsObj.wasm_drawing_pointer_width_bits()) !== 32) {
    throw new Error("드로잉 코어의 wasm32 주소 폭이 32비트가 아닙니다");
  }
  const capabilities = Number(capFn());
  if (abiVersion !== EXPECTED_ABI_VERSION) {
    throw new Error(`예상 ABI 버전 불일치: expected=${EXPECTED_ABI_VERSION}, actual=${abiVersion}`);
  }
  if (capabilities !== EXPECTED_CAPABILITIES_MASK) {
    throw new Error(
      `예상 기능 비트마스크 불일치: expected=0x${EXPECTED_CAPABILITIES_MASK.toString(16)}, actual=0x${capabilities.toString(16)}`,
    );
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    path: relative(REPO_ROOT, wasmPath),
    byteLength,
    kib: Number((byteLength / 1024).toFixed(2)),
    abiVersion,
    capabilities,
    sha256,
    exportNames,
  };
}

function optimizeWasmBinary(input, output) {
  const optimizer = process.env.WASM_OPT || "wasm-opt";
  const result = spawnSync(
    optimizer,
    [
      "-Oz", "--converge", "--strip-producers",
      "--enable-bulk-memory", "--enable-nontrapping-float-to-int", "--enable-sign-ext",
      input, "-o", output,
    ],
    { cwd: REPO_ROOT, stdio: "inherit" },
  );
  if (result.error?.code === "ENOENT") {
    throw new Error("48 KiB 이상인 Cargo 산출물을 최적화하려면 Binaryen wasm-opt가 필요합니다. PATH나 WASM_OPT를 확인하세요.");
  }
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`wasm-opt 실행 실패 (exit ${result.status ?? -1})`);
  }
}

async function buildAndPublishWasm() {
  runCargoReleaseWasmBuild();
  let artifact = TARGET_WASM_PATH;
  let scratch;
  try {
    if (statSync(artifact).size >= MAX_WASM_BYTES) {
      scratch = mkdtempSync(join(tmpdir(), "toonstudio-drawing-core-wasm-"));
      artifact = join(scratch, "drawing-core.wasm");
      optimizeWasmBinary(TARGET_WASM_PATH, artifact);
    }

    const report = await verifyWasmBinary(artifact);
    mkdirSync(dirname(PUBLIC_WASM_PATH), { recursive: true });
    copyFileSync(artifact, PUBLIC_WASM_PATH);
    const publicPath = relative(REPO_ROOT, PUBLIC_WASM_PATH);
    console.log(`[wasm64-drawing-core] 복사 완료: ${publicPath} (${report.byteLength.toLocaleString("en-US")} B)`);
    return { ...report, path: publicPath };
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

export async function main(argv = process.argv.slice(2)) {
  const report = argv.includes("--check")
    ? await verifyWasmBinary(PUBLIC_WASM_PATH)
    : await buildAndPublishWasm();
  console.log(
    `[wasm64-drawing-core] 검증 통과: ${report.path} · ${report.byteLength.toLocaleString("en-US")} B (${report.kib} KiB < 48 KiB) · ABI v${report.abiVersion} · caps=0x${report.capabilities.toString(16)} · exports=${report.exportNames.length} · sha256=${report.sha256.slice(0, 16)}…`,
  );
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[wasm64-drawing-core] 실패: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
