/**
 * `toonstudio ai-credits` — 3단계 크레딧 소진 워터폴(3-Tier Credit-Exhaustion Waterfall) 진단 명령.
 *
 * 보안 불변식:
 * - 어떠한 API 키·토큰·계정 ID·워크스페이스 ID 원문도 절대 출력하거나 반환하지 않는다.
 * - 모든 환경변수 상태는 오직 `<SET>` 또는 `<MISSING>` 마스킹 표기로만 노출한다.
 * - 로컬 서비스 프로브(Ollama · ComfyUI · GPU 브리지)는 127.0.0.1 / localhost 루프백만 허용한다.
 */

import os from "node:os";
import { parseArgs } from "node:util";

import {
  AI_CREDITS_HELP,
  buildCreditCascadeNextStepsKo,
  formatCliCreditCascadeReport,
  formatCreditCascadeSummaryKo,
} from "./ai-credits-format.mjs";
import {
  buildGoogleAiProPerksReport,
  hasMergedEnvKey,
  maskMergedEnvStatus,
  parseDotEnvKeyPresence,
  readLocalInfraEnvPresence,
} from "./ai-credits-google-pro.mjs";
import {
  DEFAULT_COMFYUI_BASE_URL,
  DEFAULT_GPU_BRIDGE_BASE_URL,
  DEFAULT_LOCAL_PROBE_TIMEOUT_MS,
  DEFAULT_PROBED_CLI_COMMANDS,
  assertLoopbackHttpBaseUrl,
  probeLocalCliAvailability,
  probeLocalComfyUi,
  probeLocalGpuBridge,
  probeLocalRuntimeServices,
  readTrimmedEnv,
  resolveGpuSummary,
  resolveSafeLoopbackEndpoints,
} from "./ai-credits-probes.mjs";
import {
  DEFAULT_OLLAMA_BASE_URL,
  detectLocalGpu,
} from "./gpu-bridge-server.mjs";

export {
  AI_CREDITS_HELP,
  DEFAULT_COMFYUI_BASE_URL,
  DEFAULT_GPU_BRIDGE_BASE_URL,
  DEFAULT_LOCAL_PROBE_TIMEOUT_MS,
  DEFAULT_PROBED_CLI_COMMANDS,
  assertLoopbackHttpBaseUrl,
  buildGoogleAiProPerksReport,
  formatCliCreditCascadeReport,
  parseDotEnvKeyPresence,
  probeLocalCliAvailability,
  probeLocalComfyUi,
  probeLocalGpuBridge,
  readLocalInfraEnvPresence,
};

export const AI_CREDITS_SCHEMA = "toonstudio.cli.ai-credits/1";
export const CREDIT_WATERFALL_POLICY = "three-tier-credit-exhaustion-waterfall";
export const MASK_SET = "<SET>";
export const MASK_MISSING = "<MISSING>";

export const TIER1_USER_KEY_SPECS = Object.freeze([
  Object.freeze({
    envVar: "ANTHROPIC_API_KEY",
    provider: "Anthropic Claude",
    labelKo: "Anthropic Claude 사용자 API 키",
  }),
  Object.freeze({
    envVar: "OPENAI_API_KEY",
    provider: "OpenAI GPT",
    labelKo: "OpenAI GPT 사용자 API 키",
  }),
  Object.freeze({
    envVar: "GEMINI_API_KEY",
    provider: "Google Gemini",
    labelKo: "Google Gemini 사용자 API 키",
  }),
  Object.freeze({
    envVar: "STUDIO_AI_FREE_GEMINI_API_KEY",
    provider: "Google Gemini (ToonStudio 무료 풀)",
    labelKo: "ToonStudio 무료 Gemini 키",
  }),
]);

export const TIER2_CASCADE_SPECS = Object.freeze([
  Object.freeze({
    rank: 1,
    id: "google-gemini",
    provider: "Google Gemini",
    labelKo: "Google Gemini (최우선 무료·크레딧 티어)",
    envKeys: Object.freeze(["GEMINI_API_KEY", "GOOGLE_AI_API_KEY", "STUDIO_AI_FREE_GEMINI_API_KEY"]),
    costModel: "free-tier-first",
  }),
  Object.freeze({
    rank: 2,
    id: "anthropic-claude",
    provider: "Anthropic Claude",
    labelKo: "Anthropic Claude (크레딧·워크스페이스 키)",
    envKeys: Object.freeze(["ANTHROPIC_API_KEY"]),
    costModel: "user-or-credit",
  }),
  Object.freeze({
    rank: 3,
    id: "openai-gpt",
    provider: "OpenAI GPT",
    labelKo: "OpenAI GPT (무료 데이터 공유·크레딧)",
    envKeys: Object.freeze(["OPENAI_API_KEY"]),
    costModel: "free-share-or-credit",
  }),
  Object.freeze({
    rank: 4,
    id: "cloudflare-workers-ai-free",
    provider: "Cloudflare Workers AI Free",
    labelKo: "Cloudflare Workers AI 무료 뉴런",
    envKeys: Object.freeze([
      "STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_WORKERS_AI_API_TOKEN",
    ]),
    accountEnvKeys: Object.freeze([
      "STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID",
      "CLOUDFLARE_ACCOUNT_ID",
    ]),
    costModel: "free-neurons",
  }),
  Object.freeze({
    rank: 5,
    id: "groq-mistral-sambanova-openrouter-free",
    provider: "Groq/Mistral/SambaNova/OpenRouter Free",
    labelKo: "Groq · Mistral · SambaNova · OpenRouter 무료 티어",
    subProviders: Object.freeze([
      Object.freeze({
        id: "groq-free",
        provider: "Groq",
        envKeys: Object.freeze(["GROQ_API_KEY", "STUDIO_AI_FREE_GROQ_API_KEY"]),
      }),
      Object.freeze({
        id: "mistral-free",
        provider: "Mistral",
        envKeys: Object.freeze(["MISTRAL_API_KEY", "STUDIO_AI_FREE_MISTRAL_API_KEY"]),
      }),
      Object.freeze({
        id: "sambanova-free",
        provider: "SambaNova",
        envKeys: Object.freeze(["SAMBANOVA_API_KEY", "STUDIO_AI_FREE_SAMBANOVA_API_KEY"]),
      }),
      Object.freeze({
        id: "openrouter-free",
        provider: "OpenRouter",
        envKeys: Object.freeze(["OPENROUTER_API_KEY", "STUDIO_AI_FREE_OPENROUTER_API_KEY"]),
      }),
    ]),
    costModel: "free-tier-cascade",
  }),
]);

export const AGENT_CLI_SPECS = Object.freeze([
  Object.freeze({ command: "claude", labelKo: "Claude Code CLI" }),
  Object.freeze({ command: "codex", labelKo: "Codex CLI" }),
  Object.freeze({ command: "gemini", labelKo: "Gemini CLI" }),
]);

function hasEnvValue(env, key, localEnvPresence) {
  return hasMergedEnvKey(env, localEnvPresence, key);
}

function hasAnyEnvValue(env, keys, localEnvPresence) {
  return keys.some((key) => hasEnvValue(env, key, localEnvPresence));
}

/**
 * 환경변수 값을 절대 노출하지 않고 `<SET>` 또는 `<MISSING>`으로만 마스킹한다.
 * @param {Record<string, string | undefined>} env
 * @param {string} key
 * @returns {"<SET>" | "<MISSING>"}
 */
export function maskEnvStatus(env, key) {
  return hasEnvValue(env, key) ? MASK_SET : MASK_MISSING;
}

function buildAnthropicWorkspaceHeaderCheck(env, localEnvPresence) {
  const anthropicKey = readTrimmedEnv(env, "ANTHROPIC_API_KEY");
  const orgUserScopedKeyDetected = anthropicKey.startsWith("sk-ant-usr-");
  const workspaceIdConfigured = hasAnyEnvValue(
    env,
    [
      "ANTHROPIC_WORKSPACE_ID",
      "STUDIO_AI_ANTHROPIC_WORKSPACE_ID",
    ],
    localEnvPresence,
  );
  const workspaceIdStatus = workspaceIdConfigured ? MASK_SET : MASK_MISSING;
  const ready = !orgUserScopedKeyDetected || workspaceIdConfigured;

  let noteKo;
  if (orgUserScopedKeyDetected && workspaceIdConfigured) {
    noteKo = "조직 범위 키(sk-ant-usr-*)와 ANTHROPIC_WORKSPACE_ID(<SET>)가 모두 준비되어 anthropic-workspace-id 헤더 전송이 가능합니다.";
  } else if (orgUserScopedKeyDetected && !workspaceIdConfigured) {
    noteKo = "조직 범위 키(sk-ant-usr-*)가 감지되었으나 ANTHROPIC_WORKSPACE_ID가 <MISSING>입니다. 호출 시 anthropic-workspace-id 헤더 주입이 필요합니다.";
  } else {
    noteKo = "조직 범위 키(sk-ant-usr-*)를 사용할 경우 ANTHROPIC_WORKSPACE_ID 설정 및 anthropic-workspace-id 헤더 전송이 필요합니다.";
  }

  return {
    orgUserScopedKeyDetected,
    headerName: "anthropic-workspace-id",
    workspaceIdEnvVar: "ANTHROPIC_WORKSPACE_ID",
    workspaceIdStatus,
    required: orgUserScopedKeyDetected,
    ready,
    noteKo,
  };
}

/**
 * 3단계 크레딧 소진 워터폴 진단 리포트를 순수하게 생성한다.
 * 실제 네트워크 호출·서브프로세스 실행·비밀값 원문 노출이 전혀 없다.
 *
 * @param {{
 *   env?: Record<string, string | undefined>;
 *   localEnvPresence?: Record<string, true>;
 *   localEnvIncluded?: boolean;
 *   cliAvailability?: Record<string, { installed: boolean }>;
 *   gpu?: ReturnType<typeof detectLocalGpu> | null;
 *   hardware?: {
 *     os?: string;
 *     arch?: string;
 *     appleSilicon?: boolean;
 *     totalMemoryGb?: number;
 *     gpu?: ReturnType<typeof detectLocalGpu> | null;
 *   } | null;
 *   ollamaStatus?: {
 *     reachable?: boolean;
 *     endpoint?: string;
 *     modelNames?: string[];
 *     skippedOffline?: boolean;
 *     error?: string | null;
 *   } | null;
 *   comfyuiStatus?: {
 *     reachable?: boolean;
 *     endpoint?: string;
 *     skippedOffline?: boolean;
 *     error?: string | null;
 *   } | null;
 *   gpuBridgeStatus?: {
 *     reachable?: boolean;
 *     endpoint?: string;
 *     requiresAuth?: boolean | null;
 *     zeroCost?: boolean;
 *     skippedOffline?: boolean;
 *     error?: string | null;
 *   } | null;
 *   offline?: boolean;
 *   platform?: NodeJS.Platform;
 *   arch?: string;
 * }} [input]
 */
export function buildCliCreditCascadeReport(input = {}) {
  const env = input.env ?? {};
  const localEnvPresence = input.localEnvPresence ?? {};
  const localEnvIncluded = Boolean(input.localEnvIncluded ?? Object.keys(localEnvPresence).length > 0);
  const offline = Boolean(input.offline);
  const cliAvailability = input.cliAvailability ?? {};
  const fallbackPlatform = input.platform ?? os.platform();
  const fallbackArch = input.arch ?? os.arch();
  const maskKey = (key) => maskMergedEnvStatus(env, localEnvPresence, key);

  // --- Tier 1: User-Configured API Keys ---
  const anthropicWorkspaceHeader = buildAnthropicWorkspaceHeaderCheck(env, localEnvPresence);
  const tier1KeyChecks = TIER1_USER_KEY_SPECS.map((spec) => {
    const configured = hasEnvValue(env, spec.envVar, localEnvPresence);
    const workspaceBlocked = spec.envVar === "ANTHROPIC_API_KEY"
      && configured
      && !anthropicWorkspaceHeader.ready;
    return {
      envVar: spec.envVar,
      provider: spec.provider,
      labelKo: spec.labelKo,
      status: configured ? MASK_SET : MASK_MISSING,
      configured,
      ready: configured && !workspaceBlocked,
      ...(spec.envVar === "ANTHROPIC_API_KEY"
        ? { workspaceHeaderReady: anthropicWorkspaceHeader.ready }
        : {}),
    };
  });
  const tier1KeysMap = Object.fromEntries(
    tier1KeyChecks.map((item) => [item.envVar, item.status]),
  );
  const tier1ConfiguredCount = tier1KeyChecks.filter((item) => item.configured).length;
  const tier1ReadyCount = tier1KeyChecks.filter((item) => item.ready).length;
  const tier1 = {
    tier: 1,
    id: "tier-1-user-api-keys",
    titleKo: "1단계: 사용자 설정 API 키 (최우선 BYOK)",
    activationRuleKo: "사용자가 설정한 API 키가 있으면 최우선으로 호출하며, 조직 범위 sk-ant-usr-* 키는 anthropic-workspace-id 헤더가 준비되어야 합니다.",
    keys: tier1KeysMap,
    keyChecks: tier1KeyChecks,
    anthropicWorkspaceHeader,
    configuredCount: tier1ConfiguredCount,
    readyCount: tier1ReadyCount,
    ready: tier1ReadyCount > 0,
    status: tier1ReadyCount > 0
      ? "ready"
      : tier1ConfiguredCount > 0 && !anthropicWorkspaceHeader.ready
        ? "needs-workspace-header"
        : "unconfigured",
  };

  // --- Tier 2: Highest-Quality Free/Credit Service Cascade + Agent CLIs + Workflows ---
  const cascadeOrder = TIER2_CASCADE_SPECS.map((spec) => {
    if (spec.subProviders) {
      const subProviders = spec.subProviders.map((sub) => {
        const configured = hasAnyEnvValue(env, sub.envKeys, localEnvPresence);
        return {
          id: sub.id,
          provider: sub.provider,
          configured,
          status: configured ? MASK_SET : MASK_MISSING,
          envStatus: Object.fromEntries(sub.envKeys.map((key) => [key, maskKey(key)])),
        };
      });
      const configuredSubCount = subProviders.filter((sub) => sub.configured).length;
      return {
        rank: spec.rank,
        id: spec.id,
        provider: spec.provider,
        labelKo: spec.labelKo,
        costModel: spec.costModel,
        configured: configuredSubCount > 0,
        ready: configuredSubCount > 0,
        status: configuredSubCount > 0 ? MASK_SET : MASK_MISSING,
        configuredSubProviderCount: configuredSubCount,
        subProviders,
      };
    }

    const tokenConfigured = hasAnyEnvValue(env, spec.envKeys, localEnvPresence);
    const accountConfigured = spec.accountEnvKeys
      ? hasAnyEnvValue(env, spec.accountEnvKeys, localEnvPresence)
      : true;
    const configured = tokenConfigured && accountConfigured;
    const workspaceBlocked = spec.id === "anthropic-claude" && configured && !anthropicWorkspaceHeader.ready;
    const ready = configured && !workspaceBlocked;
    const envStatus = Object.fromEntries([
      ...spec.envKeys.map((key) => [key, maskKey(key)]),
      ...(spec.accountEnvKeys ? spec.accountEnvKeys.map((key) => [key, maskKey(key)]) : []),
    ]);
    const noteKo = spec.accountEnvKeys && tokenConfigured !== accountConfigured
      ? "Cloudflare Workers AI 무료 티어는 API 토큰과 Account ID가 모두 <SET>이어야 활성화됩니다."
      : workspaceBlocked
        ? anthropicWorkspaceHeader.noteKo
        : null;

    return {
      rank: spec.rank,
      id: spec.id,
      provider: spec.provider,
      labelKo: spec.labelKo,
      costModel: spec.costModel,
      configured,
      ready,
      status: configured ? MASK_SET : MASK_MISSING,
      envStatus,
      ...(spec.id === "anthropic-claude"
        ? { workspaceHeaderReady: anthropicWorkspaceHeader.ready }
        : {}),
      ...(noteKo ? { noteKo } : {}),
    };
  });

  const agentClis = Object.fromEntries(
    AGENT_CLI_SPECS.map((spec) => {
      const installed = Boolean(cliAvailability[spec.command]?.installed);
      return [
        spec.command,
        {
          command: spec.command,
          labelKo: spec.labelKo,
          installed,
          status: installed ? MASK_SET : MASK_MISSING,
          availabilityLabelKo: installed ? "설치됨" : "미설치",
        },
      ];
    }),
  );

  const meshyConfigured = hasEnvValue(env, "MESHY_API_KEY", localEnvPresence);
  const tripoOpenApiKeyConfigured = hasEnvValue(env, "TRIPO_API_KEY", localEnvPresence);
  const rawTripoApiKey = readTrimmedEnv(env, "TRIPO_API_KEY");
  const tripoClientIdDetected = rawTripoApiKey.startsWith("tcli_");
  const tripoKeyFormat = tripoClientIdDetected
    ? "client-id-tcli"
    : rawTripoApiKey.startsWith("tsk_")
      ? "secret-key-tsk"
      : tripoOpenApiKeyConfigured
        ? "configured"
        : "unconfigured";
  const tripoOpenApiReady = tripoOpenApiKeyConfigured && !tripoClientIdDetected;
  const googleFlowEnvKeys = [
    "GOOGLE_FLOW_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_AI_API_KEY",
    "STUDIO_AI_FREE_GEMINI_API_KEY",
  ];
  const googleFlowKeyConfigured = hasAnyEnvValue(env, googleFlowEnvKeys, localEnvPresence);
  const geminiCliInstalled = Boolean(agentClis.gemini?.installed);
  const gflowCliInstalled = Boolean(cliAvailability.gflow?.installed);
  const googleFlowReady = googleFlowKeyConfigured || geminiCliInstalled || gflowCliInstalled;

  const workflows = {
    meshy: {
      id: "meshy",
      labelKo: "Meshy 3D 워크플로",
      envVar: "MESHY_API_KEY",
      status: meshyConfigured ? MASK_SET : MASK_MISSING,
      ready: meshyConfigured,
      accountVerified: false,
      availableCredits: null,
      noteKo: "키 설정만 점검했습니다. 실제 Meshy 잔액은 `toonstudio design-tools --check meshy`로 확인하세요.",
    },
    tripoStudio: {
      id: "tripo-studio",
      labelKo: "Tripo Studio 3D 이중 지갑 워크플로",
      envVar: "TRIPO_API_KEY",
      status: tripoOpenApiKeyConfigured ? MASK_SET : MASK_MISSING,
      ready: tripoOpenApiReady,
      readinessScope: "local-configuration",
      accountVerified: false,
      availableCredits: null,
      dualWalletSeparated: true,
      openApiWallet: {
        walletId: "tripo-developer-openapi",
        labelKo: "개발자 OpenAPI 지갑 (USD 과금)",
        envVar: "TRIPO_API_KEY",
        status: tripoOpenApiKeyConfigured ? MASK_SET : MASK_MISSING,
        keyFormat: tripoKeyFormat,
        clientIdDetected: tripoClientIdDetected,
        balanceEndpoint: "https://openapi.tripo3d.ai/v3/account/balance",
        checkCommand: "toonstudio design-tools --check tripo",
        accountVerified: false,
        availableCredits: null,
      },
      studioOAuthWallet: {
        walletId: "tripo-studio-web-oauth",
        labelKo: "개인 Tripo Studio 웹 지갑 (OAuth MCP)",
        mcpUrl: "https://msapi.tripo3d.ai/mcp",
        skillName: "tripo-studio-mcp",
        authMethod: "oauth-dcr",
        balanceVisibility: "web-studio-browser",
        webStudioUrl: "https://studio.tripo3d.ai/",
        mcpBalanceToolAvailable: false,
        accountVerified: false,
        availableCredits: null,
      },
      noteKo: tripoClientIdDetected
        ? "TRIPO_API_KEY에 OAuth 앱 client_id(tcli_*)가 입력되었습니다. OpenAPI/CLI 잔액 조회 및 호출에는 `https://platform.tripo3d.ai/api-keys`에서 발급한 시크릿 키(tsk_*)가 필요하며, 개인 웹 크레딧 지갑은 OAuth MCP(`https://msapi.tripo3d.ai/mcp`)로 분리 운영됩니다."
        : "개발자 OpenAPI 키(TRIPO_API_KEY · `toonstudio design-tools --check tripo`)와 개인 웹 OAuth MCP(`https://msapi.tripo3d.ai/mcp` · `tripo-studio-mcp` 스킬)는 지갑이 분리되어 있습니다. 웹 크레딧 잔액은 MCP 조회 API가 없어 `https://studio.tripo3d.ai/` 브라우저에서 직접 확인하세요.",
    },
    googleFlow: {
      id: "google-flow",
      labelKo: "Google Flow 워크플로",
      envStatus: Object.fromEntries(googleFlowEnvKeys.map((key) => [key, maskKey(key)])),
      geminiCliInstalled,
      gflowCliInstalled,
      readinessScope: "local-configuration",
      status: googleFlowReady ? MASK_SET : MASK_MISSING,
      ready: googleFlowReady,
      accountVerified: false,
      availableCredits: null,
      noteKo: "설치와 환경 설정만 점검했습니다. 로그인과 잔액 확인 위치는 `toonstudio design-tools --check flow`에서 확인하세요.",
    },
  };

  const configuredCascadeCount = cascadeOrder.filter((entry) => entry.configured).length;
  const readyCascadeCount = cascadeOrder.filter((entry) => entry.ready).length;
  const installedAgentCliCount = Object.values(agentClis).filter((entry) => entry.installed).length;
  const tier2 = {
    tier: 2,
    id: "tier-2-free-credit-cascade",
    titleKo: "2단계: 고품질 무료·크레딧 서비스 캐스케이드 + 에이전트 CLI",
    activationRuleKo: "1단계 사용자 키가 없거나 한도 소진 시 Google Gemini → Anthropic Claude → OpenAI GPT → Cloudflare Workers AI Free → Groq/Mistral/SambaNova/OpenRouter Free 순으로 자동 폴백합니다.",
    cascadeOrder,
    agentClis,
    workflows,
    configuredCascadeCount,
    readyCascadeCount,
    installedAgentCliCount,
    ready: readyCascadeCount > 0 || installedAgentCliCount > 0,
    status: readyCascadeCount > 0 || installedAgentCliCount > 0 ? "ready" : "unconfigured",
  };

  // --- Tier 3: Local AI / Local GPU Fallback (Activates AFTER Tier 1 & Tier 2 exhausted) ---
  const ollamaCliInstalled = Boolean(cliAvailability.ollama?.installed);
  const ollamaReachable = Boolean(input.ollamaStatus?.reachable);
  const ollamaSkipped = Boolean(input.ollamaStatus?.skippedOffline ?? offline);
  const ollamaEndpoint = input.ollamaStatus?.endpoint ?? DEFAULT_OLLAMA_BASE_URL;
  const ollamaModels = Array.isArray(input.ollamaStatus?.modelNames) ? [...input.ollamaStatus.modelNames] : [];

  const comfyuiReachable = Boolean(input.comfyuiStatus?.reachable);
  const comfyuiSkipped = Boolean(input.comfyuiStatus?.skippedOffline ?? offline);
  const comfyuiEndpoint = input.comfyuiStatus?.endpoint ?? DEFAULT_COMFYUI_BASE_URL;

  const gpuBridgeReachable = Boolean(input.gpuBridgeStatus?.reachable);
  const gpuBridgeSkipped = Boolean(input.gpuBridgeStatus?.skippedOffline ?? offline);
  const gpuBridgeEndpoint = input.gpuBridgeStatus?.endpoint ?? `${DEFAULT_GPU_BRIDGE_BASE_URL}/v1/bridge/health`;

  const gpuSummary = resolveGpuSummary(input.gpu, input.hardware, fallbackPlatform, fallbackArch);

  const tier3 = {
    tier: 3,
    id: "tier-3-local-gpu-fallback",
    titleKo: "3단계: 로컬 AI · 로컬 GPU 최종 폴백 (₩0 오프라인)",
    activatesAfterTier1AndTier2Exhausted: true,
    activationCondition: "after-tier1-tier2-exhausted",
    activationRuleKo: "3단계 로컬 AI·로컬 GPU 폴백은 1단계(사용자 키)와 2단계(무료·크레딧 서비스) 크레딧이 모두 소진된 뒤에만 활성화됩니다.",
    ollama: {
      cliInstalled: ollamaCliInstalled,
      cliStatus: ollamaCliInstalled ? MASK_SET : MASK_MISSING,
      reachable: ollamaReachable,
      endpoint: ollamaEndpoint,
      modelNames: ollamaModels,
      skippedOffline: ollamaSkipped,
      status: ollamaReachable
        ? "ready"
        : ollamaSkipped
          ? "skipped-offline"
          : ollamaCliInstalled
            ? "installed-stopped"
            : "unavailable",
    },
    comfyui: {
      reachable: comfyuiReachable,
      endpoint: comfyuiEndpoint,
      skippedOffline: comfyuiSkipped,
      status: comfyuiReachable ? "ready" : comfyuiSkipped ? "skipped-offline" : "unavailable",
    },
    gpuBridgeServer: {
      reachable: gpuBridgeReachable,
      endpoint: gpuBridgeEndpoint,
      requiresAuth: input.gpuBridgeStatus?.requiresAuth ?? null,
      zeroCost: input.gpuBridgeStatus?.zeroCost !== false,
      startCommand: "toonstudio gpu-pair --serve",
      skippedOffline: gpuBridgeSkipped,
      status: gpuBridgeReachable ? "ready" : gpuBridgeSkipped ? "skipped-offline" : "stopped",
    },
    gpu: gpuSummary,
    ready: ollamaReachable || comfyuiReachable || gpuBridgeReachable,
    status: (ollamaReachable || comfyuiReachable || gpuBridgeReachable)
      ? "ready"
      : (ollamaCliInstalled || gpuSummary.appleSilicon || gpuSummary.cudaCapable)
        ? "standby"
        : "unconfigured",
  };

  // --- Overall Waterfall Summary ---
  let activeRecommendedTier = null;
  let activeRecommendedTierId = "none-configured";
  if (tier1.ready) {
    activeRecommendedTier = 1;
    activeRecommendedTierId = tier1.id;
  } else if (tier2.ready) {
    activeRecommendedTier = 2;
    activeRecommendedTierId = tier2.id;
  } else if (tier3.ready) {
    activeRecommendedTier = 3;
    activeRecommendedTierId = tier3.id;
  }

  const nextStepsKo = buildCreditCascadeNextStepsKo({
    anthropicWorkspaceHeader,
    tier1,
    tier2,
    tier3,
    offline,
  });

  const summaryKo = formatCreditCascadeSummaryKo({
    tier1,
    tier2,
    tier3,
    tier1SpecCount: TIER1_USER_KEY_SPECS.length,
    tier2SpecCount: TIER2_CASCADE_SPECS.length,
    agentCliSpecCount: AGENT_CLI_SPECS.length,
  });

  const googleAiProPerks = buildGoogleAiProPerksReport({
    env,
    localEnvPresence,
    cliAvailability,
    localEnvIncluded,
  });

  return {
    ok: true,
    exitCode: 0,
    schema: AI_CREDITS_SCHEMA,
    policyId: CREDIT_WATERFALL_POLICY,
    secretsMasked: true,
    maskLegend: { set: MASK_SET, missing: MASK_MISSING },
    offline,
    localEnvIncluded,
    activeRecommendedTier,
    activeRecommendedTierId,
    waterfallSequence: [tier1.id, tier2.id, tier3.id],
    waterfallPolicyNoteKo:
      "호출 순서: 1단계 사용자 API 키 → 2단계 고품질 무료·크레딧 캐스케이드(Google Gemini → Anthropic Claude → OpenAI GPT → Cloudflare Workers AI Free → Groq/Mistral/SambaNova/OpenRouter Free) → 1·2단계 무료 크레딧 모두 소진 후 3단계 로컬 AI·로컬 GPU 폴백",
    summaryKo,
    tiers: { tier1, tier2, tier3 },
    tierList: [tier1, tier2, tier3],
    googleAiProPerks,
    nextStepsKo,
  };
}

/**
 * 로컬 환경·CLI 바이너리·GPU·루프백 서비스(Ollama/ComfyUI/GPU 브리지)를 실제 프로브한 뒤
 * 3단계 크레딧 소진 워터폴 진단 리포트를 반환한다.
 *
 * @param {{
 *   cwd?: string;
 *   env?: Record<string, string | undefined>;
 *   offline?: boolean;
 *   includeLocalEnv?: boolean;
 *   skipGpuSubprocess?: boolean;
 *   platform?: NodeJS.Platform;
 *   arch?: string;
 *   ollamaBaseUrl?: string;
 *   comfyuiBaseUrl?: string;
 *   gpuBridgeBaseUrl?: string;
 *   timeoutMs?: number;
 *   fetchImpl?: typeof globalThis.fetch;
 *   gpuDetector?: () => ReturnType<typeof detectLocalGpu>;
 *   cliProber?: (env: Record<string, string | undefined>) => Record<string, { installed: boolean }>;
 *   ollamaProber?: () => Promise<Awaited<ReturnType<typeof import("./gpu-bridge-server.mjs").probeLocalOllama>>>;
 *   comfyuiProber?: () => Promise<Awaited<ReturnType<typeof probeLocalComfyUi>>>;
 *   gpuBridgeProber?: () => Promise<Awaited<ReturnType<typeof probeLocalGpuBridge>>>;
 * }} [options]
 */
export async function auditCliCreditCascade(options = {}) {
  const env = options.env ?? process.env;
  const offline = Boolean(options.offline);
  const includeLocalEnv = Boolean(options.includeLocalEnv);
  const cwd = options.cwd ?? process.cwd();
  const localEnvPresence = includeLocalEnv ? readLocalInfraEnvPresence(cwd) : {};
  const platform = options.platform ?? os.platform();
  const arch = options.arch ?? os.arch();
  const timeoutMs = options.timeoutMs ?? DEFAULT_LOCAL_PROBE_TIMEOUT_MS;
  const totalMemoryGb = Number((os.totalmem() / (1024 ** 3)).toFixed(1));

  const cliAvailability = options.cliProber
    ? options.cliProber(env)
    : probeLocalCliAvailability(env, DEFAULT_PROBED_CLI_COMMANDS, { platform });

  const gpu = options.gpuDetector
    ? options.gpuDetector()
    : options.skipGpuSubprocess
      ? null
      : detectLocalGpu({ platform, arch, totalMemoryGb });

  const { safeOllamaBaseUrl, safeComfyBaseUrl, safeBridgeBaseUrl } = resolveSafeLoopbackEndpoints(options, env);
  const { ollamaStatus, comfyuiStatus, gpuBridgeStatus } = await probeLocalRuntimeServices({
    offline,
    safeOllamaBaseUrl,
    safeComfyBaseUrl,
    safeBridgeBaseUrl,
    timeoutMs,
    fetchImpl: options.fetchImpl,
    ollamaProber: options.ollamaProber,
    comfyuiProber: options.comfyuiProber,
    gpuBridgeProber: options.gpuBridgeProber,
  });

  return buildCliCreditCascadeReport({
    env,
    localEnvPresence,
    localEnvIncluded: includeLocalEnv,
    cliAvailability,
    gpu,
    hardware: {
      os: platform,
      arch,
      appleSilicon: platform === "darwin" && arch === "arm64",
      totalMemoryGb,
      gpu,
    },
    ollamaStatus,
    comfyuiStatus,
    gpuBridgeStatus,
    offline,
    platform,
    arch,
  });
}

/**
 * `toonstudio ai-credits` CLI 핸들러.
 * @param {string[]} argv
 * @param {{
 *   cwd?: string;
 *   env?: Record<string, string | undefined>;
 *   stdout: (text: string) => void;
 *   stderr: (text: string) => void;
 *   gpuDetector?: () => ReturnType<typeof detectLocalGpu>;
 *   cliProber?: (env: Record<string, string | undefined>) => Record<string, { installed: boolean }>;
 *   ollamaProber?: () => Promise<Awaited<ReturnType<typeof import("./gpu-bridge-server.mjs").probeLocalOllama>>>;
 *   comfyuiProber?: () => Promise<Awaited<ReturnType<typeof probeLocalComfyUi>>>;
 *   gpuBridgeProber?: () => Promise<Awaited<ReturnType<typeof probeLocalGpuBridge>>>;
 *   ollamaBaseUrl?: string;
 *   comfyuiBaseUrl?: string;
 *   gpuBridgeBaseUrl?: string;
 *   fetchImpl?: typeof globalThis.fetch;
 * }} io
 */
export async function runAiCreditsCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        offline: { type: "boolean", default: false },
        "local-env": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${AI_CREDITS_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(AI_CREDITS_HELP);
    return 0;
  }

  const report = await auditCliCreditCascade({
    cwd: io.cwd,
    env: io.env,
    offline: parsed.values.offline,
    includeLocalEnv: parsed.values["local-env"],
    gpuDetector: io.gpuDetector,
    cliProber: io.cliProber,
    ollamaProber: io.ollamaProber,
    comfyuiProber: io.comfyuiProber,
    gpuBridgeProber: io.gpuBridgeProber,
    ollamaBaseUrl: io.ollamaBaseUrl,
    comfyuiBaseUrl: io.comfyuiBaseUrl,
    gpuBridgeBaseUrl: io.gpuBridgeBaseUrl,
    fetchImpl: io.fetchImpl,
  });

  if (parsed.values.json) {
    io.stdout(`${JSON.stringify(report, null, 2)}\n`);
    return report.exitCode;
  }

  io.stdout(formatCliCreditCascadeReport(report));
  return report.exitCode;
}
