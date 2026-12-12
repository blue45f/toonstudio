import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { expect, it } from "vitest";

import { resolveGpuNpuDaemonBinaryPath } from "./native-gpu-npu-bridge-transport.js";

it("데몬 경로는 직접 지정, 환경변수, Cargo 워크스페이스, 기존 개별 빌드 순으로 찾는다", async () => {
  const repoRoot = await mkdtemp(join(tmpdir(), "studio-daemon-"));
  const binary = process.platform === "win32" ? "studio-gpu-npu-bridge-daemon.exe" : "studio-gpu-npu-bridge-daemon";
  const createBinary = async (folder: string) => {
    const path = join(repoRoot, folder, binary);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "", { mode: 0o700 });
    return path;
  };
  try {
    const options = { repoRoot, env: {} };
    expect(await resolveGpuNpuDaemonBinaryPath(options)).toBeNull();
    const legacy = await createBinary("crates/studio-native-gpu-npu-bridge/target/release");
    expect(await resolveGpuNpuDaemonBinaryPath(options)).toBe(legacy);
    const debug = await createBinary("crates/target/debug");
    expect(await resolveGpuNpuDaemonBinaryPath(options)).toBe(debug);
    const release = await createBinary("crates/target/release");
    expect(await resolveGpuNpuDaemonBinaryPath(options)).toBe(release);
    const env = { TOONSTUDIO_GPU_NPU_DAEMON_BIN: legacy };
    expect(await resolveGpuNpuDaemonBinaryPath({ repoRoot, env })).toBe(legacy);
    expect(await resolveGpuNpuDaemonBinaryPath({ repoRoot, env, explicitPath: debug })).toBe(debug);
  } finally {
    await rm(repoRoot, { force: true, recursive: true });
  }
});
