import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  DEFAULT_PROBED_CLI_COMMANDS,
  assertLoopbackHttpBaseUrl,
  buildGoogleAiProPerksReport,
  parseDotEnvKeyPresence,
  readLocalInfraEnvPresence,
} from "./commands/ai-credits.mjs";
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
      TRIPO_API_KEY: "sentinel-tripo-key-9994",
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
    expect(report.tiers.tier2.workflows.tripoStudio).toMatchObject({
      id: "tripo-studio",
      envVar: "TRIPO_API_KEY",
      status: "<MISSING>",
      ready: false,
      readinessScope: "local-configuration",
      accountVerified: false,
      availableCredits: null,
      dualWalletSeparated: true,
      openApiWallet: {
        walletId: "tripo-developer-openapi",
        envVar: "TRIPO_API_KEY",
        status: "<MISSING>",
        balanceEndpoint: "https://openapi.tripo3d.ai/v3/account/balance",
        checkCommand: "toonstudio design-tools --check tripo",
      },
      studioOAuthWallet: {
        walletId: "tripo-studio-web-oauth",
        mcpUrl: "https://msapi.tripo3d.ai/mcp",
        skillName: "tripo-studio-mcp",
        mcpBalanceToolAvailable: false,
      },
    });
    expect(report.tiers.tier2.workflows.googleFlow).toMatchObject({
      geminiCliInstalled: true,
      status: "unverified",
      ready: false,
      accountVerified: false,
      creditBalanceVerified: false,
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

describe("Google 구독·API별 로컬 설정과 혜택 검증 분리", () => {
  it.each([
    { name: "gflow만 설치", env: {}, cliAvailability: { gflow: { installed: true } } },
    { name: "Gemini CLI만 설치", env: {}, cliAvailability: { gemini: { installed: true } } },
    { name: "Antigravity만 설치", env: {}, cliAvailability: { agy: { installed: true } } },
    { name: "Gemini API 키만 설정", env: { GEMINI_API_KEY: "sentinel-api-key" }, cliAvailability: {} },
    { name: "기존 Flow 환경변수만 설정", env: { GOOGLE_FLOW_API_KEY: "sentinel-flow-key" }, cliAvailability: {} },
    { name: "무료 풀 이름의 키만 설정", env: { STUDIO_AI_FREE_GEMINI_API_KEY: "sentinel-free-name-key" }, cliAvailability: {} },
    { name: "Google 키 별칭만 설정", env: { GOOGLE_AI_API_KEY: "sentinel-google-key" }, cliAvailability: {} },
  ])("$name 상태에서 Flow 로그인·무료 잔액을 추정하지 않는다", ({ env, cliAvailability }) => {
    const report = buildCliCreditCascadeReport({ env, cliAvailability, offline: true });
    for (const flow of [report.googleAiProPerks.googleFlow, report.tiers.tier2.workflows.googleFlow]) {
      expect(flow).toMatchObject({
        ready: false,
        status: "unverified",
        localCredentialsConfigured: null,
        localCredentialsChecked: false,
        accountVerified: false,
        creditBalanceVerified: false,
        includedBenefitVerified: false,
        availableCredits: null,
        imageQuotaVerified: false,
        remainingImages: null,
        generationAllowed: false,
        apiKeysApplyToFlow: false,
        authCommand: null,
      });
    }
    const text = JSON.stringify(report);
    for (const value of Object.values(env)) expect(text).not.toContain(value);
  });

  it("모든 CLI와 키가 있어도 네 가지 Google 사용 경로의 실제 혜택은 미확인으로 남긴다", () => {
    const perks = buildGoogleAiProPerksReport({
      localEnvPresence: { GEMINI_API_KEY: true, GOOGLE_APPLICATION_CREDENTIALS: true },
      cliAvailability: Object.fromEntries(["agy", "gemini", "gemini-api", "gflow", "gcloud"].map(
        (command) => [command, { installed: true }],
      )),
    });
    const paths = [perks.googleFlow, perks.antigravity, perks.aiStudioAndCloud.developerApi, perks.aiStudioAndCloud.cloud];
    expect(new Set(paths.map((entry) => entry.walletId)).size).toBe(4);
    for (const entry of paths) {
      expect(entry.ready).toBe(false);
      expect(entry.accountVerified).toBe(false);
      expect(entry.creditBalanceVerified).toBe(false);
      expect(entry.includedBenefitVerified).toBe(false);
      expect(entry.availableCredits).toBeNull();
      expect(entry.generationAllowed).toBe(false);
    }
    expect(perks.antigravity).toMatchObject({
      installed: true, localCredentialsConfigured: null, baselineQuotaVerified: false, paidOverageEnabled: null,
    });
    expect(perks.aiStudioAndCloud.developerApi).toMatchObject({
      localCredentialsConfigured: true, localCredentialsChecked: true, credentialValidityVerified: false, freeTierVerified: false,
    });
    expect(perks.aiStudioAndCloud.cloud.localCredentialsConfigured).toBeNull();
    expect(perks.aiStudioAndCloud.billingGuardEnforced).toBe(false);
    expect(perks.aiStudioAndCloud).not.toHaveProperty("safetyCutoffPercent");
  });

  it("parses .env key presence into boolean-only map without ever retaining raw secret values", () => {
    const rawSecrets = {
      GEMINI_API_KEY: "sentinel-dotenv-gemini-4401",
      GOOGLE_FLOW_API_KEY: "sentinel-dotenv-flow-4402",
      ONPOD_API_ENV_GEMINI_TTS_API_KEY: "sentinel-dotenv-tts-4403",
      ONPOD_API_ENV_PERSONAL_CLOUD_GOOGLE_DRIVE_ENABLED: "true",
      QUOTED_KEY: "sentinel-quoted-value-4404",
      INLINE_COMMENT_KEY: "sentinel-inline-4405",
      CLEARED_KEY: "sentinel-cleared-4406",
    };

    const rawText = [
      "# 주석 줄은 무시",
      "",
      `GEMINI_API_KEY=${rawSecrets.GEMINI_API_KEY}`,
      `export GOOGLE_FLOW_API_KEY="${rawSecrets.GOOGLE_FLOW_API_KEY}"`,
      `ONPOD_API_ENV_GEMINI_TTS_API_KEY='${rawSecrets.ONPOD_API_ENV_GEMINI_TTS_API_KEY}'`,
      `ONPOD_API_ENV_PERSONAL_CLOUD_GOOGLE_DRIVE_ENABLED=${rawSecrets.ONPOD_API_ENV_PERSONAL_CLOUD_GOOGLE_DRIVE_ENABLED}`,
      `QUOTED_KEY="${rawSecrets.QUOTED_KEY}" # inline comment`,
      `INLINE_COMMENT_KEY=${rawSecrets.INLINE_COMMENT_KEY} # trailing comment`,
      "EMPTY_UNQUOTED=",
      "EMPTY_DOUBLE=\"\"",
      "EMPTY_SINGLE=''",
      "COMMENT_VALUE= # empty after comment",
      `CLEARED_KEY=${rawSecrets.CLEARED_KEY}`,
      "CLEARED_KEY=",
      "__proto__=blocked-proto",
      "constructor=blocked-ctor",
      "prototype=blocked-prototype",
    ].join("\n");

    const presence = parseDotEnvKeyPresence(rawText);
    const serialized = JSON.stringify(presence);

    expect(presence).toEqual({
      GEMINI_API_KEY: true,
      GOOGLE_FLOW_API_KEY: true,
      ONPOD_API_ENV_GEMINI_TTS_API_KEY: true,
      ONPOD_API_ENV_PERSONAL_CLOUD_GOOGLE_DRIVE_ENABLED: true,
      QUOTED_KEY: true,
      INLINE_COMMENT_KEY: true,
    });
    expect(Object.values(presence).every((val) => val === true)).toBe(true);
    for (const secret of Object.values(rawSecrets)) {
      if (secret !== "true") {
        expect(serialized).not.toContain(secret);
      }
    }

    const missingDir = createTempDir("toonstudio-no-local-env-");
    expect(readLocalInfraEnvPresence(missingDir)).toEqual({});
    mkdirSync(join(missingDir, ".env.infrastructure.local"));
    expect(readLocalInfraEnvPresence(missingDir)).toEqual({});
  });

  it("never leaks .env.infrastructure.local sentinel secrets in JSON or formatted output and gates merging behind --local-env", async () => {
    const dir = createTempDir("toonstudio-local-env-audit-");
    const sentinels = {
      GOOGLE_FLOW_API_KEY: "sentinel-local-infra-flow-8801",
      GEMINI_API_KEY: "sentinel-local-infra-gemini-8802",
      ONPOD_API_ENV_GEMINI_TTS_API_KEY: "sentinel-local-infra-tts-8803",
      ONPOD_API_ENV_GOOGLE_DRIVE_OAUTH_CLIENT_ID: "sentinel-drive-cid-8804",
      ONPOD_API_ENV_GOOGLE_DRIVE_OAUTH_CLIENT_SECRET: "sentinel-drive-csec-8804",
      ONPOD_API_ENV_PERSONAL_CLOUD_OAUTH_STATE_SECRET: "sentinel-drive-state-secret-32-bytes-min-8804",
      ONPOD_API_ENV_PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY: "sentinel-drive-token-enc-key-32-bytes-8804",
      MESHY_API_KEY: "sentinel-local-infra-meshy-8805",
      TRIPO_API_KEY: "sentinel-local-infra-tripo-8807",
      UNRELATED_PRIVATE_DB_PASSWORD: "sentinel-private-db-pw-8806",
    };

    const envFileContent = [
      "# 로컬 인프라 시크릿 테스트 픽스처",
      ...Object.entries(sentinels).map(([key, value]) => `${key}=${value}`),
    ].join("\n");
    writeFileSync(join(dir, ".env.infrastructure.local"), envFileContent, "utf8");

    const helpRes = await execCli(["ai-credits", "--help"]);
    expect(helpRes.exitCode).toBe(0);
    expect(helpRes.stdout).toContain("--local-env");

    const mockGpuDetector = () => ({
      detected: false,
      source: "mock",
      vendor: "cpu",
      name: "CPU",
      vramMb: null,
      gpuCores: null,
      unifiedMemoryGb: null,
      gpus: [],
    });

    // Default behavior (--local-env omitted) preserves pure io.env isolation
    const defaultRes = await execCli(["ai-credits", "--offline", "--json"], {
      cwd: dir,
      env: {},
      cliProber: () => ({}),
      gpuDetector: mockGpuDetector,
    });
    expect(defaultRes.exitCode).toBe(0);
    const defaultPayload = JSON.parse(defaultRes.stdout);
    expect(defaultPayload.localEnvIncluded).toBe(false);
    expect(defaultPayload.googleAiProPerks.localInfraEnv.included).toBe(false);
    expect(defaultPayload.tiers.tier1.keys.GEMINI_API_KEY).toBe("<MISSING>");
    expect(defaultPayload.googleAiProPerks.googleDriveBackup.status).toBe("<MISSING>");

    // With --local-env enabled, presence is merged strictly as <SET>/<MISSING>
    const jsonRes = await execCli(["ai-credits", "--offline", "--local-env", "--json"], {
      cwd: dir,
      env: {},
      cliProber: () => ({}),
      gpuDetector: mockGpuDetector,
    });
    expect(jsonRes.exitCode).toBe(0);

    const humanRes = await execCli(["ai-credits", "--offline", "--local-env"], {
      cwd: dir,
      env: {},
      cliProber: () => ({}),
      gpuDetector: mockGpuDetector,
    });
    expect(humanRes.exitCode).toBe(0);

    for (const secretValue of Object.values(sentinels)) {
      expect(jsonRes.stdout).not.toContain(secretValue);
      expect(humanRes.stdout).not.toContain(secretValue);
    }
    expect(jsonRes.stdout).not.toContain("UNRELATED_PRIVATE_DB_PASSWORD");
    expect(humanRes.stdout).not.toContain("UNRELATED_PRIVATE_DB_PASSWORD");

    const payload = JSON.parse(jsonRes.stdout);
    expect(payload.localEnvIncluded).toBe(true);
    expect(payload.googleAiProPerks.localInfraEnv).toMatchObject({
      filename: ".env.infrastructure.local",
      included: true,
      detectedKeyCount: Object.keys(sentinels).length,
      secretsMasked: true,
    });
    expect(payload.tiers.tier1.keys.GEMINI_API_KEY).toBe("<SET>");
    expect(payload.googleAiProPerks.googleFlow.envStatus).toEqual({
      GOOGLE_FLOW_API_KEY: "<SET>",
      GEMINI_API_KEY: "<SET>",
    });
    expect(payload.googleAiProPerks.aiStudioAndCloud.envStatus).toEqual({
      GEMINI_API_KEY: "<SET>",
      ONPOD_API_ENV_GEMINI_TTS_API_KEY: "<SET>",
    });
    expect(payload.googleAiProPerks.googleDriveBackup).toMatchObject({
      configContract: "personalCloudProviderConfig('google-drive')",
      configured: true,
      ready: true,
      missing: [],
      reason: null,
      status: "<SET>",
    });
    expect(payload.tiers.tier2.workflows.meshy.status).toBe("<SET>");
    expect(payload.tiers.tier2.workflows.tripoStudio).toMatchObject({
      status: "<SET>",
      ready: true,
      dualWalletSeparated: true,
      openApiWallet: {
        envVar: "TRIPO_API_KEY",
        status: "<SET>",
      },
      studioOAuthWallet: {
        mcpUrl: "https://msapi.tripo3d.ai/mcp",
        skillName: "tripo-studio-mcp",
      },
    });

    expect(humanRes.stdout).toContain("[Google AI 구독 · 계정별 혜택 점검]");
    expect(humanRes.stdout).toContain("Tripo Studio (TRIPO_API_KEY <SET>");
    expect(humanRes.stdout).toContain("https://msapi.tripo3d.ai/mcp");
    expect(humanRes.stdout).not.toContain("gflow auth login");
    expect(humanRes.stdout).not.toContain("95% 안전 차단선");
    expect(humanRes.stdout).toContain("Antigravity 구독 기본 할당");
    expect(humanRes.stdout).toContain("계정·무료 잔액 미확인");
    expect(humanRes.stdout).toContain("생성 요청이나 과금 차단을 수행하지 않습니다");
    expect(humanRes.stdout).toContain("NotebookLM Plus");
    expect(humanRes.stdout).toContain("Google Whisk");
    expect(humanRes.stdout).toContain("소멸 방지 소진 순서");
  });

  it("공식 agy·gemini-api와 기존 CLI 설치를 탐지해 계정 확인과 분리한다", async () => {
    const binDir = createTempDir("toonstudio-google-pro-bin-");
    for (const tool of ["agy", "gemini", "gemini-api", "ollama", "gflow", "gcloud"]) {
      const target = join(binDir, tool);
      writeFileSync(target, "#!/bin/sh\necho ok\n", "utf8");
      chmodSync(target, 0o755);
    }

    expect(DEFAULT_PROBED_CLI_COMMANDS).toEqual([
      "claude",
      "codex",
      "agy",
      "gemini",
      "gemini-api",
      "ollama",
      "gflow",
      "gcloud",
    ]);

    const probed = probeLocalCliAvailability({ PATH: binDir }, undefined, { platform: "darwin" });
    expect(probed).toEqual({
      claude: { installed: false },
      codex: { installed: false },
      agy: { installed: true },
      gemini: { installed: true },
      "gemini-api": { installed: true },
      ollama: { installed: true },
      gflow: { installed: true },
      gcloud: { installed: true },
    });

    const cliRes = await execCli(["ai-credits", "--offline", "--json"], {
      env: { PATH: binDir },
      gpuDetector: () => ({
        detected: false,
        source: "mock",
        vendor: "cpu",
        name: "CPU",
        vramMb: null,
        gpuCores: null,
        unifiedMemoryGb: null,
        gpus: [],
      }),
    });
    expect(cliRes.exitCode).toBe(0);

    const payload = JSON.parse(cliRes.stdout);
    expect(Object.keys(payload.tiers.tier2.agentClis)).toEqual(["claude", "codex", "agy", "gemini"]);
    expect(payload.tiers.tier2.workflows.googleFlow.gflowCliInstalled).toBe(true);

    const perks = payload.googleAiProPerks;
    expect(perks.googleFlow).toMatchObject({
      gflowCliInstalled: true,
      gflowCliStatus: "<SET>",
      authCommand: null,
      ready: false,
      status: "unverified",
    });
    expect(perks.aiStudioAndCloud).toMatchObject({
      gcloudCliInstalled: true,
      gcloudCliStatus: "<SET>",
      geminiApiCliInstalled: true,
      localCredentialsConfigured: false,
      billingGuardEnforced: false,
      ready: false,
    });
    expect(perks.antigravity).toMatchObject({ installed: true, baselineQuotaVerified: false, ready: false });
    expect(perks.aiStudioAndCloud.noteKo).toContain("각 결제 화면에서 따로 확인");
    expect(perks.creativePerks.notebookLmPlus.labelKo).toBe("NotebookLM Plus");
    expect(perks.creativePerks.whisk.url).toBe("https://labs.google/fx/tools/whisk");
    expect(perks.expiryPriorityOrder.map((entry) => entry.id)).toEqual([
      "daily-reset",
      "monthly-expiring",
      "retained-balance",
      "local-zero-cost",
    ]);
    expect(perks.expiryPriorityOrder.map((entry) => entry.ready)).toEqual([
      false,
      false,
      false,
      true,
    ]);

    // 로컬 구성이 모두 있어도 클라우드의 무료 혜택·잔액을 검증한 것은 아니다.
    const fullPerks = buildGoogleAiProPerksReport({
      env: {
        STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: "sentinel-cf-token",
        ANTHROPIC_API_KEY: "sentinel-anthropic-token",
      },
      localEnvPresence: {
        GEMINI_API_KEY: true,
        GOOGLE_DRIVE_OAUTH_CLIENT_ID: true,
        GOOGLE_DRIVE_OAUTH_CLIENT_SECRET: true,
        PERSONAL_CLOUD_OAUTH_STATE_SECRET: true,
        PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY: true,
      },
      localEnvKeyKinds: {
        PERSONAL_CLOUD_OAUTH_STATE_SECRET: "bytes-ge-32",
        PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY: "bytes-ge-32",
      },
      cliAvailability: {
        gflow: { installed: true },
        gcloud: { installed: true },
        ollama: { installed: true },
      },
    });
    expect(fullPerks.googleDriveBackup.configured).toBe(true);
    expect(fullPerks.expiryPriorityOrder.every((entry) => entry.configured)).toBe(true);
    expect(fullPerks.expiryPriorityOrder.filter((entry) => entry.id !== "local-zero-cost").every((entry) => !entry.ready)).toBe(true);
    expect(JSON.stringify(fullPerks)).not.toContain("sentinel-cf-token");
    expect(JSON.stringify(fullPerks)).not.toContain("sentinel-anthropic-token");
  });

  it("flags Tripo tcli_* client_id mistaken for tsk_* secret key without leaking the token", () => {
    const tcliSentinel = ["tcli", "sentinelclientid9995"].join("_");
    const report = buildCliCreditCascadeReport({
      env: { TRIPO_API_KEY: tcliSentinel },
      offline: true,
    });
    const serialized = JSON.stringify(report);
    const formatted = formatCliCreditCascadeReport(report);
    expect(serialized).not.toContain(tcliSentinel);
    expect(formatted).not.toContain(tcliSentinel);

    expect(report.tiers.tier2.workflows.tripoStudio).toMatchObject({
      status: "<SET>",
      ready: false,
      dualWalletSeparated: true,
      openApiWallet: {
        status: "<SET>",
        keyFormat: "client-id-tcli",
        clientIdDetected: true,
      },
    });
    expect(report.tiers.tier2.workflows.tripoStudio.noteKo).toContain("tcli_*");
    expect(report.tiers.tier2.workflows.tripoStudio.noteKo).toContain("tsk_*");
  });
});
