#!/usr/bin/env node
/**
 * ToonStudio 통합 Native64 + True WASM64(Memory64, Section 5 flags=0x04) + WASM32 폴백 빌드 오케스트레이터.
 */

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = path.join(REPO_ROOT, "crates", "Cargo.toml");
const BUILD_SCRATCH_DIR = process.env.CARGO_TARGET_DIR || "/tmp/toonstudio-polyglot64-build";
const FINAL_TARGET_DIR = path.join(REPO_ROOT, "crates", "target");

function readLeb128(buf, offset) {
  let result = 0;
  let shift = 0;
  let cursor = offset;
  while (cursor < buf.length) {
    const b = buf[cursor];
    cursor += 1;
    result += (b & 0x7f) * 2 ** shift;
    if ((b & 0x80) === 0) return { value: result, next: cursor };
    shift += 7;
  }
  throw new Error("Invalid LEB128 in WASM header");
}

function inspectMemory64Section(buf) {
  if (buf.length < 8 || buf[0] !== 0x00 || buf[1] !== 0x61 || buf[2] !== 0x73 || buf[3] !== 0x6d) {
    throw new Error("Invalid WASM magic header");
  }
  let cursor = 8;
  while (cursor < buf.length) {
    const sectionId = buf[cursor];
    cursor += 1;
    const size = readLeb128(buf, cursor);
    const start = size.next;
    const end = start + size.value;
    if (sectionId === 5) {
      const count = readLeb128(buf, start);
      const flags = readLeb128(buf, count.next);
      return { flags: flags.value, isMemory64: (flags.value & 0x04) !== 0 };
    }
    cursor = end;
  }
  return { flags: 0, isMemory64: false };
}

function buildCargoEnv(envOverrides = {}) {
  const home = homedir();
  const cargoHome = process.env.CARGO_HOME ?? path.join(home, ".cargo");
  const preferredDirs = [
    path.join(cargoHome, "bin"),
    path.join(home, ".cargo", "bin"),
  ];
  const currentPath = (process.env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [...preferredDirs].reverse()) {
    if (existsSync(dir)) {
      const idx = currentPath.indexOf(dir);
      if (idx !== -1) currentPath.splice(idx, 1);
      currentPath.unshift(dir);
    }
  }
  const rustupCargo = path.join(cargoHome, "bin", "cargo");
  return {
    cargoBin: existsSync(rustupCargo) ? rustupCargo : "cargo",
    env: {
      ...process.env,
      PATH: currentPath.join(":"),
      CARGO_TARGET_DIR: BUILD_SCRATCH_DIR,
      ...envOverrides,
    },
  };
}

function runCargo(args, envOverrides = {}) {
  const { cargoBin, env } = buildCargoEnv(envOverrides);
  execFileSync(cargoBin, args, {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env,
  });
}

function stageArtifact(srcPath, destPath) {
  if (!existsSync(srcPath)) {
    throw new Error(`Expected compiled artifact missing: ${srcPath}`);
  }
  mkdirSync(path.dirname(destPath), { recursive: true });
  copyFileSync(srcPath, destPath);
  return statSync(destPath).size;
}

console.log("=== [1/3] Building 64-bit Native Server Daemons (Native64, LTO=fat) ===");
runCargo([
  "build",
  "--manifest-path",
  MANIFEST_PATH,
  "--release",
  "--offline",
  "-p",
  "studio-ai-stream-gateway",
  "-p",
  "studio-realtime-data-plane",
  "-p",
  "studio-native-gpu-npu-bridge",
]);

const nativeDaemons = [
  "studio-ai-gateway-daemon",
  "studio-realtime-data-plane-daemon",
  "studio-gpu-npu-bridge-daemon",
];
for (const bin of nativeDaemons) {
  const bytes = stageArtifact(
    path.join(BUILD_SCRATCH_DIR, "release", bin),
    path.join(FINAL_TARGET_DIR, "release", bin),
  );
  console.log(`  [Native64] ${bin}: ${(bytes / 1024).toFixed(1)} KiB`);
}

const WASM_SIMD_RUSTFLAGS = "-C target-feature=+simd128,+bulk-memory";

console.log("\n=== [2/3] Building True 64-bit WebAssembly (wasm64-unknown-unknown, Memory64) ===");
runCargo([
  "+nightly-aarch64-apple-darwin",
  "build",
  "--manifest-path",
  MANIFEST_PATH,
  "-Z",
  "build-std=core,alloc",
  "--target",
  "wasm64-unknown-unknown",
  "--release",
  "--offline",
  "-p",
  "studio-wasm64-fast-kernels",
  "-p",
  "studio-wasm64-scene3d-kernels",
], { RUSTFLAGS: WASM_SIMD_RUSTFLAGS });

runCargo([
  "+nightly-aarch64-apple-darwin",
  "build",
  "--manifest-path",
  MANIFEST_PATH,
  "-Z",
  "build-std=std,panic_abort",
  "--target",
  "wasm64-unknown-unknown",
  "--release",
  "--offline",
  "-p",
  "studio-wasm64-drawing-core",
  "-p",
  "studio-llm-hybrid-store",
  "-p",
  "studio-crdt-sync-kernel",
]);

runCargo([
  "+nightly-aarch64-apple-darwin",
  "build",
  "--manifest-path",
  MANIFEST_PATH,
  "-Z",
  "build-std=std,panic_abort",
  "--target",
  "wasm64-unknown-unknown",
  "--release",
  "--offline",
  "-p",
  "studio-glb-envelope",
  "--example",
  "browser_shadow",
]);

const wasmModules = [
  { srcSubpath: "studio_wasm64_fast_kernels.wasm", outName: "studio_wasm64_fast_kernels.wasm" },
  { srcSubpath: "studio_wasm64_scene3d_kernels.wasm", outName: "studio_wasm64_scene3d_kernels.wasm" },
  { srcSubpath: "studio_wasm64_drawing_core.wasm", outName: "studio_wasm64_drawing_core.wasm" },
  { srcSubpath: "studio_llm_hybrid_store.wasm", outName: "studio_llm_hybrid_store.wasm" },
  { srcSubpath: "studio_crdt_sync_kernel.wasm", outName: "studio_crdt_sync_kernel.wasm" },
  { srcSubpath: path.join("examples", "browser_shadow.wasm"), outName: "studio_glb_envelope.wasm" },
];

for (const modSpec of wasmModules) {
  const dest = path.join(FINAL_TARGET_DIR, "wasm64-unknown-unknown", "release", modSpec.outName);
  const bytes = stageArtifact(
    path.join(BUILD_SCRATCH_DIR, "wasm64-unknown-unknown", "release", modSpec.srcSubpath),
    dest,
  );
  const memSection = inspectMemory64Section(readFileSync(dest));
  if (!memSection.isMemory64) {
    throw new Error(
      `WASM64 verification failed for ${modSpec.outName}: flags=0x${memSection.flags.toString(16)}`,
    );
  }
  console.log(
    `  [WASM64 Memory64 flags=0x${memSection.flags.toString(16)}] ${modSpec.outName}: ${(bytes / 1024).toFixed(1)} KiB`,
  );
}

console.log("\n=== [3/3] Building WASM32 Compatibility Fallback (wasm32-unknown-unknown) ===");
runCargo([
  "build",
  "--manifest-path",
  MANIFEST_PATH,
  "--target",
  "wasm32-unknown-unknown",
  "--release",
  "--offline",
  "-p",
  "studio-wasm64-fast-kernels",
  "-p",
  "studio-wasm64-scene3d-kernels",
  "-p",
  "studio-wasm64-drawing-core",
  "-p",
  "studio-llm-hybrid-store",
  "-p",
  "studio-crdt-sync-kernel",
], { RUSTFLAGS: WASM_SIMD_RUSTFLAGS });

runCargo([
  "build",
  "--manifest-path",
  MANIFEST_PATH,
  "--target",
  "wasm32-unknown-unknown",
  "--release",
  "--offline",
  "-p",
  "studio-glb-envelope",
  "--example",
  "browser_shadow",
]);

for (const modSpec of wasmModules) {
  const dest = path.join(FINAL_TARGET_DIR, "wasm32-unknown-unknown", "release", modSpec.outName);
  const bytes = stageArtifact(
    path.join(BUILD_SCRATCH_DIR, "wasm32-unknown-unknown", "release", modSpec.srcSubpath),
    dest,
  );
  console.log(`  [WASM32 Fallback] ${modSpec.outName}: ${(bytes / 1024).toFixed(1)} KiB`);
}
