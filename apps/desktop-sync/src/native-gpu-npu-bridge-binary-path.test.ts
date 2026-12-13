import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { expect, it } from "vitest";

import { resolveGpuNpuDaemonBinaryPath } from "./native-gpu-npu-bridge-transport.js";

it("Cargo 작업 공간 산출물을 찾고 명시 경로와 기존 crate 경로를 보존한다", async () => {
  const repoRoot = await mkdtemp(join(tmpdir(), "toon-daemon-path-"));
  const name = process.platform === "win32" ? "studio-gpu-npu-bridge-daemon.exe" : "studio-gpu-npu-bridge-daemon";
  const artifact = async (...segments: string[]) => {
    const path = join(repoRoot, ...segments, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "", { mode: 0o755 });
    return path;
  };
  try {
    await expect(resolveGpuNpuDaemonBinaryPath({ repoRoot, env: {} })).resolves.toBeNull();
    const dedicated = await artifact("crates", "studio-native-gpu-npu-bridge", "target", "release");
    await expect(resolveGpuNpuDaemonBinaryPath({ repoRoot, env: {} })).resolves.toBe(dedicated);
    const debug = await artifact("crates", "target", "debug");
    await expect(resolveGpuNpuDaemonBinaryPath({ repoRoot, env: {} })).resolves.toBe(debug);
    const release = await artifact("crates", "target", "release");
    await expect(resolveGpuNpuDaemonBinaryPath({ repoRoot, env: {} })).resolves.toBe(release);
    const custom = await artifact("custom");
    const env = { TOONSTUDIO_GPU_NPU_DAEMON_BIN: custom };
    await expect(resolveGpuNpuDaemonBinaryPath({ repoRoot, env })).resolves.toBe(custom);
    await expect(resolveGpuNpuDaemonBinaryPath({ repoRoot, env, explicitPath: dedicated })).resolves.toBe(dedicated);
  } finally {
    await rm(repoRoot, { recursive: true, force: true });
  }
});
