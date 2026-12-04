import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  generateCompanionBundleConfig,
  probeLocalCompanionCapabilities,
  runCli,
} from "./index.mjs";

const tempDirs = [];

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-companion-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

async function runCliCapture(argv, cwd = process.cwd()) {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli(argv, {
    cwd,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

describe("toonstudio companion — All-in-One Local Companion CLI", () => {
  it("runs real host capability probe via `--check --offline --json` with honest browser vs native boundary", async () => {
    const { exitCode, stdout, stderr } = await runCliCapture([
      "companion",
      "--check",
      "--offline",
      "--json",
    ]);

    expect(exitCode).toBe(0);
    expect(stderr).toBe("");

    const report = JSON.parse(stdout);
    expect(report.ok).toBe(true);
    expect(report.schemaVersion).toBe(1);
    expect(report.runtimeBoundary.browserSandbox.supported).toContain("wasm64-memory64");
    expect(report.runtimeBoundary.browserSandbox.supported).toContain("wasm32-simd128");
    expect(report.runtimeBoundary.browserSandbox.unsupportedByWebSpec).toContain("cuda");
    expect(report.runtimeBoundary.browserSandbox.unsupportedByWebSpec).toContain("avx512");
    expect(report.cpuIsa.vectorWidthBits).toBeGreaterThanOrEqual(64);
    expect(report.ollama.skippedOffline).toBe(true);
    expect(report.nativeBridge.loopbackEndpoint).toBe("http://127.0.0.1:19318");

    if (process.platform === "darwin" && process.arch === "arm64") {
      expect(report.gpu.appleSiliconMetal).toBe(true);
      expect(report.cpuIsa.features.neon).toBe(true);
      expect(report.cpuIsa.features.avx512f).toBe(false);
    }
  });

  it("accurately probes Linux x86_64 AVX-512BW + NVIDIA CUDA + running Ollama via injected probes", async () => {
    const probe = await probeLocalCompanionCapabilities({
      platform: "linux",
      arch: "x64",
      bridgeBinaryPath: null,
      ollamaBaseUrl: "http://127.0.0.1:11434/",
      offline: false,
      localHardware: {
        os: "linux",
        osRelease: "6.8.0",
        arch: "x64",
        cpuModel: "AMD Ryzen 9 9950X",
        cpuCores: 32,
        totalMemoryGb: 64,
        freeMemoryGb: 48,
        appleSilicon: false,
        acceleratorHint: "Linux 워크스테이션",
      },
      readFile: (path) =>
        path === "/proc/cpuinfo"
          ? "flags\t\t: fpu sse4_2 fma avx2 avx512f avx512bw avx512vl\n"
          : null,
      execCommand: (cmd) => {
        if (cmd === "nvidia-smi") {
          return {
            ok: true,
            status: 0,
            stdout: "NVIDIA GeForce RTX 5090, 32768, 572.42",
            stderr: "",
          };
        }
        if (cmd === "ollama") {
          return {
            ok: true,
            status: 0,
            stdout: "ollama version is 0.6.4",
            stderr: "",
          };
        }
        return { ok: false, status: 1, stdout: "", stderr: "" };
      },
      fetchLocalJson: async (url) => {
        expect(url).toBe("http://127.0.0.1:11434/api/tags");
        return {
          ok: true,
          status: 200,
          data: {
            models: [{ name: "qwen2.5:7b-instruct" }, { name: "llava:7b" }],
          },
        };
      },
    });

    expect(probe.cpuIsa.arch).toBe("x86_64");
    expect(probe.cpuIsa.bestSimdTier).toBe("avx512bw");
    expect(probe.cpuIsa.vectorWidthBits).toBe(512);
    expect(probe.cpuIsa.features.avx512bw).toBe(true);
    expect(probe.cpuIsa.features.neon).toBe(false);
    expect(probe.gpu.profile).toBe("nvidia-cuda-tensorrt-native");
    expect(probe.gpu.nvidiaCuda.detected).toBe(true);
    expect(probe.gpu.nvidiaCuda.gpus[0]).toEqual({
      name: "NVIDIA GeForce RTX 5090",
      vramMb: 32768,
      driverVersion: "572.42",
    });
    expect(probe.ollama.reachable).toBe(true);
    expect(probe.ollama.version).toBe("0.6.4");
    expect(probe.ollama.models).toEqual(["qwen2.5:7b-instruct", "llava:7b"]);
  });

  it("supports `--generate-bundle-config --dry-run` without writing files and enforces zero secrets", async () => {
    const outDir = join(makeTempDir(), "dry-run-out");
    const { exitCode, stdout, stderr } = await runCliCapture([
      "companion",
      "--generate-bundle-config",
      "--client",
      "all",
      "--out",
      outDir,
      "--dry-run",
      "--offline",
      "--json",
    ]);

    expect(exitCode).toBe(0);
    expect(stderr).toBe("");
    expect(existsSync(outDir)).toBe(false);

    const payload = JSON.parse(stdout);
    expect(payload.ok).toBe(true);
    expect(payload.dryRun).toBe(true);
    expect(payload.writtenFiles).toEqual([]);
    expect(payload.filesToWrite).toHaveLength(4);
    expect(payload.manifest.securityPolicy.bindAddress).toBe("127.0.0.1");
    expect(payload.manifest.securityPolicy.zeroSecretsInConfig).toBe(true);
    expect(payload.manifest.launchers.ollama.env.OLLAMA_HOST).toBe("127.0.0.1:11434");
    expect(payload.manifest.launchers.ollama.autoDownload).toBe(false);
    expect(Object.keys(payload.manifest.mcpConfigs)).toEqual(["claude", "cursor", "antigravity"]);
    expect(payload.manifest.mcpConfigs.cursor.config.mcpServers.toonstudio.type).toBe("stdio");
    expect(payload.manifest.mcpConfigs.claude.config.mcpServers.toonstudio.env.TOONSTUDIO_API_KEY).toBe(
      "${TOONSTUDIO_API_KEY}",
    );
  });

  it("writes bundle manifest and per-client MCP JSON files when `--out` is given without `--dry-run`", async () => {
    const outDir = join(makeTempDir(), "bundle-out");
    const result = await generateCompanionBundleConfig({
      client: "all",
      outDir,
      dryRun: false,
      offline: true,
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(false);
    expect(result.writtenFiles).toHaveLength(4);

    const manifestPath = join(outDir, "toonstudio-companion.bundle.json");
    const claudeMcpPath = join(outDir, "mcp.claude.json");
    const cursorMcpPath = join(outDir, "mcp.cursor.json");
    const antigravityMcpPath = join(outDir, "mcp.antigravity.json");

    expect(existsSync(manifestPath)).toBe(true);
    expect(existsSync(claudeMcpPath)).toBe(true);
    expect(existsSync(cursorMcpPath)).toBe(true);
    expect(existsSync(antigravityMcpPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const cursorCfg = JSON.parse(readFileSync(cursorMcpPath, "utf8"));
    expect(manifest.packageName).toBe("toonstudio-local-companion");
    expect(cursorCfg.mcpServers.toonstudio.type).toBe("stdio");
  });

  it("rejects invalid `--client` values with exit code 2", async () => {
    const { exitCode, stderr } = await runCliCapture([
      "companion",
      "--generate-bundle-config",
      "--client",
      "invalid-ide",
    ]);
    expect(exitCode).toBe(2);
    expect(stderr).toContain("지원하지 않는 --client");
  });
});
