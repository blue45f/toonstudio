import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { assertLoopbackHttpBaseUrl } from "./commands/ai-credits.mjs";
import {
  AI_CREDITS_SCHEMA,
  CREDIT_WATERFALL_POLICY,
  MCP_READONLY_TOOL_DESCRIPTORS,
  TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL,
  buildCliCreditCascadeReport,
  buildMcpConfig,
  executeCreditCascadeStatusMcpTool,
  formatCliCreditCascadeReport,
  probeLocalCliAvailability,
  probeLocalComfyUi,
  probeLocalGpuBridge,
  runCli,
  startGpuBridgeServer,
} from "./index.mjs";

const tempDirs = [];
const activeClosers = [];

function createTempDir(prefix = "toonstudio-ai-credits-test-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startLoopbackMockServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const close = () => new Promise((resolve) => {
    server.closeIdleConnections?.();
    server.close(() => resolve());
  });
  activeClosers.push(close);
  return { baseUrl, close };
}

async function execCli(argv, options = {}) {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli(argv, {
    ...options,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

afterEach(async () => {
  while (activeClosers.length > 0) {
    const close = activeClosers.pop();
    await close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("buildCliCreditCascadeReport — 3-Tier Credit-Exhaustion Waterfall pure planner", () => {
  it("masks every secret strictly as <SET>/<MISSING> and never leaks any credential value", () => {
    const sentinels = {
      ANTHROPIC_API_KEY: ["sk-ant-usr", "sentinel-anthropic-9911"].join("-"),
      ANTHROPIC_WORKSPACE_ID: "sentinel-workspace-id-9922",
      OPENAI_API_KEY: "sentinel-openai-key-9933",
      GEMINI_API_KEY: "sentinel-gemini-key-9944",
      STUDIO_AI_FREE_GEMINI_API_KEY: "sentinel-studio-free-gemini-9955",
      STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: "sentinel-cf-token-9966",
      STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID: "sentinel-cf-account-9977",
      GROQ_API_KEY: "sentinel-groq-key-9988",
      MISTRAL_API_KEY: "sentinel-mistral-key-9989",
      SAMBANOVA_API_KEY: "sentinel-sambanova-key-9990",
      OPENROUTER_API_KEY: "sentinel-openrouter-key-9991",
      MESHY_API_KEY: "sentinel-meshy-key-9992",
      GOOGLE_FLOW_API_KEY: "sentinel-google-flow-key-9993",
    };

    const report = buildCliCreditCascadeReport({
      env: sentinels,
      cliAvailability: {
        claude: { installed: true },
        codex: { installed: true },
        gemini: { installed: true },
        ollama: { installed: true },
      },
      gpu: {
        detected: true,
        source: "system_profiler",
        vendor: "apple",
        name: "Apple M3 Max",
        vramMb: null,
        gpuCores: 40,
        unifiedMemoryGb: 64,
        gpus: [],
      },
      ollamaStatus: {
        reachable: true,
        endpoint: "http://127.0.0.1:11434",
        modelNames: ["qwen2.5:7b"],
        skippedOffline: false,
      },
      comfyuiStatus: {
        reachable: true,
        endpoint: "http://127.0.0.1:8188",
        skippedOffline: false,
      },
      gpuBridgeStatus: {
        reachable: true,
        endpoint: "http://127.0.0.1:48124/v1/bridge/health",
        requiresAuth: true,
        zeroCost: true,
        skippedOffline: false,
      },
      offline: false,
    });

    const serialized = JSON.stringify(report);
    const formatted = formatCliCreditCascadeReport(report);

    for (const secretValue of Object.values(sentinels)) {
      expect(serialized).not.toContain(secretValue);
      expect(formatted).not.toContain(secretValue);
    }

    expect(report.ok).toBe(true);
    expect(report.schema).toBe(AI_CREDITS_SCHEMA);
    expect(report.policyId).toBe(CREDIT_WATERFALL_POLICY);
    expect(report.secretsMasked).toBe(true);
    expect(report.activeRecommendedTier).toBe(1);
    expect(report.tiers.tier1.keys).toEqual({
      ANTHROPIC_API_KEY: "<SET>",
      OPENAI_API_KEY: "<SET>",
      GEMINI_API_KEY: "<SET>",
      STUDIO_AI_FREE_GEMINI_API_KEY: "<SET>",
    });
    expect(report.tiers.tier1.anthropicWorkspaceHeader).toMatchObject({
      orgUserScopedKeyDetected: true,
      headerName: "anthropic-workspace-id",
      workspaceIdStatus: "<SET>",
      required: true,
      ready: true,
    });
  });

  it("flags org-wide sk-ant-usr-* keys that are missing ANTHROPIC_WORKSPACE_ID", () => {
    const orgKey = ["sk-ant-usr", "org-scoped-without-workspace"].join("-");
    const report = buildCliCreditCascadeReport({
      env: { ANTHROPIC_API_KEY: orgKey },
      offline: true,
    });

    expect(JSON.stringify(report)).not.toContain(orgKey);
    expect(report.tiers.tier1.keys.ANTHROPIC_API_KEY).toBe("<SET>");
    expect(report.tiers.tier1.keys.OPENAI_API_KEY).toBe("<MISSING>");
    expect(report.tiers.tier1.status).toBe("needs-workspace-header");
    expect(report.tiers.tier1.ready).toBe(false);
    expect(report.tiers.tier1.anthropicWorkspaceHeader).toMatchObject({
      orgUserScopedKeyDetected: true,
      workspaceIdStatus: "<MISSING>",
      required: true,
      ready: false,
    });
    expect(report.tiers.tier1.anthropicWorkspaceHeader.noteKo).toContain("anthropic-workspace-id");
    expect(report.tiers.tier2.cascadeOrder[1]).toMatchObject({
      id: "anthropic-claude",
      configured: true,
      ready: false,
      workspaceHeaderReady: false,
    });
    expect(report.activeRecommendedTier).toBeNull();
  });

  it("enforces the exact Tier 2 cascade order, agent CLIs, and Meshy/Google Flow workflow readiness", () => {
    const report = buildCliCreditCascadeReport({
      env: {
        STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: "cf-free-token-only",
        GROQ_API_KEY: "groq-free-placeholder",
        MESHY_API_KEY: "meshy-placeholder",
      },
      cliAvailability: {
        claude: { installed: true },
        codex: { installed: false },
        gemini: { installed: true },
        ollama: { installed: false },
      },
      offline: true,
    });

    expect(report.tiers.tier2.cascadeOrder.map((entry) => entry.id)).toEqual([
      "google-gemini",
      "anthropic-claude",
      "openai-gpt",
      "cloudflare-workers-ai-free",
      "groq-mistral-sambanova-openrouter-free",
    ]);
    expect(report.tiers.tier2.cascadeOrder.map((entry) => entry.provider)).toEqual([
      "Google Gemini",
      "Anthropic Claude",
      "OpenAI GPT",
      "Cloudflare Workers AI Free",
      "Groq/Mistral/SambaNova/OpenRouter Free",
    ]);

    // Cloudflare token without account ID is not yet complete
    expect(report.tiers.tier2.cascadeOrder[3].configured).toBe(false);
    expect(report.tiers.tier2.cascadeOrder[3].noteKo).toContain("Account ID");

    // Groq is set inside slot 5
    expect(report.tiers.tier2.cascadeOrder[4].configured).toBe(true);
    expect(report.tiers.tier2.cascadeOrder[4].status).toBe("<SET>");

    expect(report.tiers.tier2.agentClis.claude.installed).toBe(true);
    expect(report.tiers.tier2.agentClis.codex.installed).toBe(false);
    expect(report.tiers.tier2.agentClis.gemini.installed).toBe(true);

    expect(report.tiers.tier2.workflows.meshy).toMatchObject({
      status: "<SET>",
      ready: true,
    });
    expect(report.tiers.tier2.workflows.googleFlow).toMatchObject({
      geminiCliInstalled: true,
      status: "<SET>",
      ready: true,
    });
    expect(report.activeRecommendedTier).toBe(2);
  });

  it("routes to Tier 3 local AI/GPU fallback only after Tier 1 & Tier 2 are unconfigured/exhausted and reports CUDA & Apple Silicon hints", () => {
    const cudaReport = buildCliCreditCascadeReport({
      env: {},
      cliAvailability: {
        claude: { installed: false },
        codex: { installed: false },
        gemini: { installed: false },
        ollama: { installed: true },
      },
      gpu: {
        detected: true,
        source: "nvidia-smi",
        vendor: "nvidia",
        name: "NVIDIA GeForce RTX 4090",
        vramMb: 24564,
        gpuCores: null,
        unifiedMemoryGb: null,
        gpus: [],
      },
      ollamaStatus: {
        reachable: true,
        endpoint: "http://127.0.0.1:11434",
        modelNames: ["qwen2.5:7b", "llama3.2:latest"],
        skippedOffline: false,
      },
      comfyuiStatus: {
        reachable: false,
        endpoint: "http://127.0.0.1:8188",
        skippedOffline: false,
      },
      gpuBridgeStatus: {
        reachable: true,
        endpoint: "http://127.0.0.1:48124/v1/bridge/health",
        requiresAuth: true,
        zeroCost: true,
        skippedOffline: false,
      },
      offline: false,
      platform: "linux",
      arch: "x64",
    });

    expect(cudaReport.activeRecommendedTier).toBe(3);
    expect(cudaReport.tiers.tier3.activatesAfterTier1AndTier2Exhausted).toBe(true);
    expect(cudaReport.tiers.tier3.activationCondition).toBe("after-tier1-tier2-exhausted");
    expect(cudaReport.tiers.tier3.activationRuleKo).toContain("1단계");
    expect(cudaReport.tiers.tier3.activationRuleKo).toContain("2단계");
    expect(cudaReport.tiers.tier3.activationRuleKo).toContain("소진");
    expect(cudaReport.tiers.tier3.gpu.cudaCapable).toBe(true);
    expect(cudaReport.tiers.tier3.gpu.accelerationClass).toBe("nvidia-cuda");
    expect(cudaReport.tiers.tier3.gpu.hintKo).toContain("NVIDIA CUDA");
    expect(cudaReport.tiers.tier3.ollama.status).toBe("ready");
    expect(cudaReport.tiers.tier3.gpuBridgeServer.status).toBe("ready");
    expect(cudaReport.tiers.tier3.ready).toBe(true);

    const appleReport = buildCliCreditCascadeReport({
      env: {},
      hardware: {
        os: "darwin",
        arch: "arm64",
        appleSilicon: true,
        totalMemoryGb: 32,
      },
      offline: true,
      platform: "darwin",
      arch: "arm64",
    });
    expect(appleReport.tiers.tier3.gpu.appleSilicon).toBe(true);
    expect(appleReport.tiers.tier3.gpu.accelerationClass).toBe("apple-silicon");
    expect(appleReport.tiers.tier3.gpu.hintKo).toContain("Apple Silicon Metal");
  });
});

describe("toonstudio ai-credits CLI, local probes, doctor, and MCP integration", () => {
  it("discovers installed CLI executables cleanly from PATH without spawning binaries", () => {
    const binDir = createTempDir("toonstudio-bin-");
    for (const tool of ["claude", "gemini", "ollama"]) {
      const target = join(binDir, tool);
      writeFileSync(target, "#!/bin/sh\necho ok\n", "utf8");
      chmodSync(target, 0o755);
    }

    const found = probeLocalCliAvailability(
      { PATH: binDir },
      ["claude", "codex", "gemini", "ollama"],
      { platform: "darwin" },
    );
    expect(found).toEqual({
      claude: { installed: true },
      codex: { installed: false },
      gemini: { installed: true },
      ollama: { installed: true },
    });
  });

  it("blocks non-loopback SSRF URLs for ComfyUI and GPU Bridge probes", async () => {
    expect(() => assertLoopbackHttpBaseUrl("https://evil.example.com", 8188)).toThrow(/127\.0\.0\.1/u);
    expect(() => assertLoopbackHttpBaseUrl("http://169.254.169.254", 48124)).toThrow(/127\.0\.0\.1/u);
    await expect(probeLocalComfyUi({ baseUrl: "http://10.0.0.5:8188" })).rejects.toThrow(/127\.0\.0\.1/u);
    await expect(probeLocalGpuBridge({ baseUrl: "https://external.example.com" })).rejects.toThrow(/127\.0\.0\.1/u);
  });

  it("wires `ai-credits` into root CLI help, runs `--json` against live loopback Tier 3 servers, and verifies GPU bridge waterfall health", async () => {
    const rootHelp = await execCli(["--help"]);
    expect(rootHelp.exitCode).toBe(0);
    expect(rootHelp.stdout).toContain("ai-credits");

    const subHelp = await execCli(["ai-credits", "--help"]);
    expect(subHelp.exitCode).toBe(0);
    expect(subHelp.stdout).toContain("toonstudio ai-credits");

    const mockOllama = await startLoopbackMockServer((req, res) => {
      if (req.url === "/api/tags") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ models: [{ name: "qwen2.5:7b", size: 4_500_000_000 }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const mockComfy = await startLoopbackMockServer((req, res) => {
      if (req.url === "/system_stats") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ system: { os: "posix" } }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const bridge = await startGpuBridgeServer({
      port: 0,
      pairingCode: "TS-ABCD-2345",
      ollamaBaseUrl: mockOllama.baseUrl,
      gpuDetector: () => ({
        detected: true,
        source: "nvidia-smi",
        vendor: "nvidia",
        name: "NVIDIA RTX 4080",
        vramMb: 16384,
        gpuCores: null,
        unifiedMemoryGb: null,
        gpus: [],
      }),
    });
    activeClosers.push(bridge.close);

    // Verify gpu-bridge-server /v1/bridge/health declares Tier 3 waterfall metadata
    const unauthBridgeHealth = await fetch(`${bridge.baseUrl}/v1/bridge/health`);
    const unauthBridgeJson = await unauthBridgeHealth.json();
    expect(unauthBridgeJson.waterfallTier).toBe(3);
    expect(unauthBridgeJson.activatesAfterCloudCreditsExhausted).toBe(true);

    const authBridgeHealth = await fetch(`${bridge.baseUrl}/v1/bridge/health`, {
      headers: { "X-ToonStudio-Pair-Token": bridge.pairToken },
    });
    const authBridgeJson = await authBridgeHealth.json();
    expect(authBridgeJson.creditWaterfall).toEqual({
      tier: 3,
      role: "local-gpu-fallback",
      activatesAfterTier1AndTier2Exhausted: true,
    });

    const secretSentinel = "placeholder-gemini-cli-test-secret-0001";
    const cliRes = await execCli(["ai-credits", "--json"], {
      env: { GEMINI_API_KEY: secretSentinel },
      ollamaBaseUrl: mockOllama.baseUrl,
      comfyuiBaseUrl: mockComfy.baseUrl,
      gpuBridgeBaseUrl: bridge.baseUrl,
      gpuDetector: () => ({
        detected: true,
        source: "nvidia-smi",
        vendor: "nvidia",
        name: "NVIDIA RTX 4080",
        vramMb: 16384,
        gpuCores: null,
        unifiedMemoryGb: null,
        gpus: [],
      }),
    });

    expect(cliRes.exitCode).toBe(0);
    expect(cliRes.stdout).not.toContain(secretSentinel);
    const payload = JSON.parse(cliRes.stdout);
    expect(payload.tiers.tier1.keys.GEMINI_API_KEY).toBe("<SET>");
    expect(payload.tiers.tier3.ollama.reachable).toBe(true);
    expect(payload.tiers.tier3.comfyui.reachable).toBe(true);
    expect(payload.tiers.tier3.gpuBridgeServer.reachable).toBe(true);
    expect(payload.tiers.tier3.ready).toBe(true);

    const humanRes = await execCli(["ai-credits", "--offline"], {
      env: { GEMINI_API_KEY: secretSentinel },
    });
    expect(humanRes.exitCode).toBe(0);
    expect(humanRes.stdout).not.toContain(secretSentinel);
    expect(humanRes.stdout).toContain("<SET>");
    expect(humanRes.stdout).toContain("<MISSING>");
    expect(humanRes.stdout).toContain("1·2단계");
  });

  it("integrates a masked 3-tier AI credits check into `toonstudio doctor` without breaking offline runs", async () => {
    const dir = createTempDir("toonstudio-doctor-credits-");
    await execCli(["init", dir, "--title", "워터폴 진단"]);

    const orgSecret = ["sk-ant-usr", "doctor-test-placeholder-777"].join("-");
    const warnRes = await execCli(["doctor", "--project-dir", dir, "--offline", "--json"], {
      env: { ANTHROPIC_API_KEY: orgSecret },
    });
    expect(warnRes.exitCode).toBe(0);
    expect(warnRes.stdout).not.toContain(orgSecret);
    const warnPayload = JSON.parse(warnRes.stdout);
    expect(warnPayload.ok).toBe(true);
    const creditCheck = warnPayload.checks.find((check) => check.id === "ai-credits-cascade");
    expect(creditCheck).toBeDefined();
    expect(creditCheck.status).toBe("warn");
    expect(creditCheck.detailKo).toContain("ANTHROPIC_WORKSPACE_ID");

    const okRes = await execCli(["doctor", "--project-dir", dir, "--offline", "--json"], {
      env: { GEMINI_API_KEY: "doctor-gemini-placeholder-888" },
    });
    expect(okRes.exitCode).toBe(0);
    expect(okRes.stdout).not.toContain("doctor-gemini-placeholder-888");
    const okPayload = JSON.parse(okRes.stdout);
    expect(okPayload.checks.find((check) => check.id === "ai-credits-cascade")?.status).toBe("ok");
  });

  it("exposes read-only MCP tool descriptor `toonstudio_credit_cascade_status` for Claude, Codex, and Gemini CLI clients", async () => {
    expect(TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL.name).toBe("toonstudio_credit_cascade_status");
    expect(TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL.readOnly).toBe(true);
    expect(TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL.annotations.readOnlyHint).toBe(true);
    expect(TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL.annotations.destructiveHint).toBe(false);
    expect(MCP_READONLY_TOOL_DESCRIPTORS).toContain(TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL);

    for (const client of ["claude", "codex", "gemini", "cursor", "antigravity", "generic"]) {
      const cfg = buildMcpConfig({ client });
      expect(cfg.ok).toBe(true);
      expect(cfg.readOnlyTools.some((tool) => tool.name === "toonstudio_credit_cascade_status")).toBe(true);
    }

    const listRes = await execCli(["mcp", "--list-tools", "--json"]);
    expect(listRes.exitCode).toBe(0);
    const listed = JSON.parse(listRes.stdout);
    expect(listed.ok).toBe(true);
    expect(listed.tools[0].name).toBe("toonstudio_credit_cascade_status");
    expect(listed.tools[0].annotations.readOnlyHint).toBe(true);

    const mcpSecret = "mcp-readonly-tool-placeholder-555";
    const toolOut = await executeCreditCascadeStatusMcpTool(
      { offline: true },
      {
        env: { STUDIO_AI_FREE_GEMINI_API_KEY: mcpSecret },
        skipGpuSubprocess: true,
      },
    );
    expect(toolOut.tool).toBe("toonstudio_credit_cascade_status");
    expect(toolOut.readOnly).toBe(true);
    expect(toolOut.isError).toBe(false);
    expect(toolOut.content[0].text).not.toContain(mcpSecret);
    expect(toolOut.structuredContent.tiers.tier1.keys.STUDIO_AI_FREE_GEMINI_API_KEY).toBe("<SET>");
    expect(toolOut.structuredContent.tiers.tier3.activatesAfterTier1AndTier2Exhausted).toBe(true);
  });
});
