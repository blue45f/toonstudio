#!/usr/bin/env tsx
/**
 * VARCO 3D (https://openapi.ai.nc.com & https://3d.varco.ai) CLI 도구.
 * - NC AI OpenAPI Platform (image-to-3d, inference/result, auth-check)
 * - VARCO 3D Studio REST (사진 업로드, 모델 생성·조회·다운로드, 리깅, 애니메이션)
 * - Remote MCP (Antigravity, Claude Desktop App, Claude Code, OpenAI Codex) 및 Flow 카탈로그
 * - 로컬 DCC Bridge 상태 조회 및 원클릭 임포트 (Blender, Unreal, Unity, 3ds Max, Maya)
 */

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  type DccBridgeName,
  type Varco3dApiProvider,
  VARCO3D_ANIMATION_CATALOG,
  VARCO3D_API_KEY_NAMES,
  VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE,
  VARCO3D_DCC_BRIDGE_PLUGINS,
  VARCO3D_DCC_BRIDGES,
  VARCO3D_DEFAULT_API_BASE,
  VARCO3D_DEFAULT_MCP_URL,
  VARCO3D_DEFAULT_NC_OPENAPI_BASE,
  VARCO3D_DEFAULT_STUDIO_API_BASE,
  VARCO3D_FLOW_NODE_CATALOG,
  VARCO3D_MCP_FLOW_TOOLS,
  VARCO3D_MCP_SETUP_DOC_URL,
} from "./lib/varco3d-catalog.mts";
import { inspectCodexMcpStatus, type SpawnCodexClient } from "./lib/varco3d-mcp-status.mts";
import {
  downloadVarco3dGlb,
  verifiedStudioGlb,
  postStudioTask,
  queryVarco3dTask,
  readVarcoReference,
  studioMeshPlan,
  submitNcImage,
  submitStudioMesh,
  taskSummary,
  validatedTaskId,
  type StudioMeshSpec,
  encodeMultipartFormData,
  inferImageMimeType,
  inspectMcpSetup,
  type LoadConfigOptions,
  loadVarco3dConfig,
  parseEnvFile,
  probeDccBridges,
  probeNcOpenApiAuth,
  REPO_ROOT,
  requireApiKey,
  requestVarco3dJson,
  validatePolygonCount,
  type Varco3dResolvedConfig,
  writeAntigravityMcpConfig,
  writeClaudeDesktopMcpConfig,
} from "./lib/varco3d-runtime.mts";
import {
  isHttpCreditsExhausted,
  runVarco3dWorldbuildBatch,
  synthesizeDeterministicGlb,
  VARCO3D_WEBTOON_WORLDBUILD_MANIFEST,
  type Varco3dWorldbuildAssetSpec,
  type WebtoonUniverseId,
} from "./lib/varco3d-worldbuild.mts";

export {
  type DccBridgeName,
  encodeMultipartFormData,
  inferImageMimeType,
  inspectMcpSetup,
  isHttpCreditsExhausted,
  type LoadConfigOptions,
  loadVarco3dConfig,
  parseEnvFile,
  probeDccBridges,
  probeNcOpenApiAuth,
  REPO_ROOT,
  requireApiKey,
  requestVarco3dJson,
  runVarco3dWorldbuildBatch,
  synthesizeDeterministicGlb,
  validatePolygonCount,
  type Varco3dApiProvider,
  type Varco3dResolvedConfig,
  VARCO3D_ANIMATION_CATALOG,
  VARCO3D_API_KEY_NAMES,
  VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE,
  VARCO3D_DCC_BRIDGE_PLUGINS,
  VARCO3D_DCC_BRIDGES,
  VARCO3D_DEFAULT_API_BASE,
  VARCO3D_DEFAULT_MCP_URL,
  VARCO3D_DEFAULT_NC_OPENAPI_BASE,
  VARCO3D_DEFAULT_STUDIO_API_BASE,
  VARCO3D_FLOW_NODE_CATALOG,
  VARCO3D_MCP_FLOW_TOOLS,
  VARCO3D_MCP_SETUP_DOC_URL,
  VARCO3D_WEBTOON_WORLDBUILD_MANIFEST,
  type Varco3dWorldbuildAssetSpec,
  type WebtoonUniverseId,
  writeAntigravityMcpConfig,
};

export const VARCO3D_TERMINAL_STATUSES = new Set([
  "COMPLETED",
  "DONE",
  "SUCCEEDED",
  "SUCCESS",
  "FAILED",
  "CANCELLED",
  "CANCELED",
  "DELETED",
  "ERROR",
]);

export interface ParsedCliArgs {
  readonly command: string;
  readonly positionals: readonly string[];
  readonly flags: ReadonlySet<string>;
  readonly options: ReadonlyMap<string, string>;
}

export interface RunCliDependencies {
  readonly fetchImpl?: typeof fetch;
  readonly spawnImpl?: typeof spawnSync;
  readonly spawnCodex?: SpawnCodexClient;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cwd?: string;
  readonly repoRoot?: string;
  readonly homeDir?: string;
  readonly sleepMs?: (ms: number) => Promise<void>;
}

export interface RunCliResult {
  readonly exitCode: number;
  readonly output: Record<string, unknown>;
}

export function parseCliArguments(argv: readonly string[]): ParsedCliArgs {
  const [command = "doctor", ...rest] = argv.filter((arg) => arg !== "--");
  const positionals: string[] = [];
  const flags = new Set<string>();
  const options = new Map<string, string>();
  const booleanFlags = new Set([
    "check",
    "confirm",
    "dry-run",
    "use-alpha",
    "allow-local-fallback",
    "pbr",
    "t-pose",
    "no-texture",
    "in-place",
    "mv",
    "sessions",
    "write",
    "help",
  ]);

  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token) continue;
    if (token === "-o") {
      const nextVal = rest[i + 1];
      if (!nextVal || nextVal.startsWith("-")) {
        throw new Error("-o 옵션에는 저장할 파일 경로가 필요합니다.");
      }
      options.set("output", nextVal);
      i += 1;
    } else if (token === "-h") {
      flags.add("help");
    } else if (!token.startsWith("--")) {
      positionals.push(token);
    } else if (token.indexOf("=") > 2) {
      const eqIdx = token.indexOf("=");
      const name = token.slice(2, eqIdx);
      if (booleanFlags.has(name)) throw new Error(`--${name}은 값을 붙이지 않고 사용하세요.`);
      options.set(name, token.slice(eqIdx + 1));
    } else {
      const key = token.slice(2);
      if (booleanFlags.has(key)) {
        flags.add(key);
      } else {
        const nextVal = rest[i + 1];
        if (!nextVal || nextVal.startsWith("--")) {
          throw new Error(`--${key} 옵션에 값이 누락되었습니다.`);
        }
        options.set(key, nextVal);
        i += 1;
      }
    }
  }
  return { command, positionals, flags, options };
}

export function resolveProvider(parsed: ParsedCliArgs): Varco3dApiProvider {
  const explicit = parsed.options.get("provider")?.trim();
  if (explicit) {
    if (explicit !== "nc-openapi" && explicit !== "studio") {
      throw new Error(
        `지원하지 않는 --provider 값입니다 (${explicit}). nc-openapi 또는 studio 중 하나를 지정하세요.`,
      );
    }
    return explicit;
  }
  if (
    ["mv-generate", "ai-rig", "animate"].includes(parsed.command) ||
    parsed.flags.has("mv") ||
    parsed.flags.has("use-alpha") ||
    parsed.options.has("api-base")
  ) {
    return "studio";
  }
  return "nc-openapi";
}

function buildCatalogOutput(parsed: ParsedCliArgs): Record<string, unknown> {
  const section = parsed.options.get("section") ?? "all";
  const creature = parsed.options.get("creature");
  const category = parsed.options.get("category")?.toUpperCase();

  if (section === "mcp-tools") {
    return { mcpEndpoint: VARCO3D_DEFAULT_MCP_URL, tools: VARCO3D_MCP_FLOW_TOOLS };
  }
  if (section === "nodes") {
    return { nodes: VARCO3D_FLOW_NODE_CATALOG };
  }
  if (section === "bridges") {
    return { dccBridgePlugins: VARCO3D_DCC_BRIDGE_PLUGINS };
  }
  if (section === "claude-app") {
    return { claudeDesktopAppConnector: VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE };
  }
  if (section === "animations") {
    if (creature === "humanoid") {
      const humanoidData = VARCO3D_ANIMATION_CATALOG.humanoid;
      return {
        creature: "humanoid",
        categories:
          category && category in humanoidData
            ? { [category]: humanoidData[category as keyof typeof humanoidData] }
            : humanoidData,
      };
    }
    if (creature === "quadruped") {
      const quadData = VARCO3D_ANIMATION_CATALOG.quadruped.categories;
      return {
        creature: "quadruped",
        speciesPrefixes: VARCO3D_ANIMATION_CATALOG.quadruped.speciesPrefixes,
        categories:
          category && category in quadData
            ? { [category]: quadData[category as keyof typeof quadData] }
            : quadData,
      };
    }
    return { animations: VARCO3D_ANIMATION_CATALOG };
  }

  return {
    mcpEndpoint: VARCO3D_DEFAULT_MCP_URL,
    claudeDesktopAppConnector: VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE,
    mcpFlowTools: VARCO3D_MCP_FLOW_TOOLS,
    flowNodes: VARCO3D_FLOW_NODE_CATALOG,
    animations: VARCO3D_ANIMATION_CATALOG,
    dccBridgePlugins: VARCO3D_DCC_BRIDGE_PLUGINS,
  };
}

function submitStudioImages(
  files: Record<string, string>,
  parsed: ParsedCliArgs,
  config: Varco3dResolvedConfig,
  fetchImpl: typeof fetch,
): Promise<RunCliResult> | RunCliResult {
  const topology = parsed.options.get("face-type") ?? "tri";
  if (topology !== "tri" && topology !== "quad") throw new Error("--face-type은 tri 또는 quad를 지정하세요.");
  if (parsed.options.has("seed")) throw new Error("--seed는 NC OpenAPI에서만 지원합니다.");
  const images: Record<string, Uint8Array> = {};
  for (const [view, path] of Object.entries(files)) {
    images[view] = readVarcoReference(path).bytes;
  }
  const spec: StudioMeshSpec = {
    images, topology,
    polygonCount: validatePolygonCount(parsed.options.get("polygon-count"), "studio", topology),
    noTexture: parsed.flags.has("no-texture"),
    useTPoseEdit: parsed.flags.has("t-pose"),
    usePbrTexture: parsed.flags.has("pbr"),
    skipBackgroundRemoval: parsed.flags.has("use-alpha"),
    textureSize: parsed.options.has("texture-size") ? Number(parsed.options.get("texture-size")) : undefined,
  };
  if (!parsed.flags.has("confirm") || parsed.flags.has("dry-run")) {
    return {
      exitCode: 0,
      output: {
        dryRun: true, provider: "studio", method: "POST", authHeader: "Authorization",
        ...studioMeshPlan(spec),
        note: "실제 사진 업로드와 생성은 --provider studio --confirm을 지정하세요.",
      },
    };
  }
  return submitStudioMesh(config, spec, fetchImpl).then((result) => ({
    exitCode: result.statusCode < 400 ? 0 : 1,
    output: {
      ...taskSummary(result),
      ...(spec.polygonCount > 2_000_000 ? { warning: studioMeshPlan(spec).warning } : {}),
    },
  }));
}

/** 한도를 다시 쓰지 않도록 정상 수신한 파일은 최종 경로를 확보하지 못해도 보존한다. */
async function saveModelOnce(target: string, download: () => Promise<Uint8Array>) {
  const pending = target + ".pending";
  let handle: number;
  try {
    mkdirSync(dirname(target), { recursive: true });
    handle = openSync(pending, "wx", 0o600);
  } catch {
    throw new Error("같은 경로에 저장 중이거나 쓸 수 없습니다. 기존 .pending이 있으면 recover-glb로 확인하세요.");
  }
  let preserve = false;
  try {
    if (lstatSync(target, { throwIfNoEntry: false })) throw new Error("기존 파일을 덮어쓸 수 없습니다.");
    const bytes = await download();
    try {
      writeFileSync(handle, bytes);
      preserve = true;
      fsyncSync(handle);
      linkSync(pending, target);
      preserve = false;
    } catch {
      throw new Error(preserve
        ? "모델을 받았지만 최종 경로를 만들지 못했습니다. 다시 다운로드하지 말고 recover-glb <경로>.pending --output <새 경로.glb>로 복구하세요."
        : "모델을 받았지만 파일 쓰기에 실패했습니다. 다시 요청하기 전에 다운로드 한도와 저장 공간을 확인하세요.");
    }
    return bytes.byteLength;
  } finally {
    closeSync(handle);
    if (!preserve) unlinkSync(pending);
  }
}

function recoverModel(parsed: ParsedCliArgs, cwd: string): RunCliResult {
  const name = parsed.positionals[0];
  const output = parsed.options.get("output");
  if (parsed.positionals.length !== 1 || !name?.endsWith(".pending") || !output || !/\.glb$/iu.test(output)) {
    throw new Error("recover-glb <경로>.pending --output <새 경로.glb>를 지정하세요.");
  }
  const pending = resolve(cwd, name);
  const target = resolve(cwd, output);
  const info = lstatSync(pending, { throwIfNoEntry: false });
  if (!info?.isFile() || info.size < 20 || info.size > 100 * 1024 * 1024) {
    throw new Error("완전히 저장된 .pending 모델 파일을 확인하세요.");
  }
  const bytes = verifiedStudioGlb(readFileSync(pending));
  if (lstatSync(target, { throwIfNoEntry: false })) throw new Error("기존 파일을 덮어쓸 수 없습니다.");
  const dryRun = parsed.flags.has("dry-run");
  if (!dryRun) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes, { flag: "wx", mode: 0o600, flush: true });
  }
  return { exitCode: 0, output: {
    dryRun, sourcePath: pending, ...(dryRun ? { target } : { savedPath: target }), bytes: bytes.byteLength,
    note: "서비스에 요청하지 않고 기기의 파일을 확인했습니다. 원본 .pending은 유지합니다.",
  } };
}

export async function executeVarco3dCli(
  argv: readonly string[],
  deps: RunCliDependencies = {},
): Promise<RunCliResult> {
  const parsed = parseCliArguments(argv);
  const readSessions = parsed.flags.has("sessions");
  if (readSessions && (parsed.command !== "mcp-status" || !parsed.options.has("target"))) {
    throw new Error("작업 목록은 mcp-status --target codex --sessions로만 확인할 수 있습니다.");
  }
  if (parsed.command === "recover-glb" && !parsed.flags.has("help")) {
    return recoverModel(parsed, deps.cwd ?? process.cwd());
  }
  if (parsed.command === "mcp-status" && parsed.options.has("target") && !parsed.flags.has("help")) {
    if (parsed.options.get("target")?.trim().toLowerCase() !== "codex") {
      throw new Error("등록 상태는 mcp-status로, Codex 연결은 mcp-status --target codex로 확인하세요.");
    }
    return inspectCodexMcpStatus({
      spawnClient: deps.spawnCodex,
      readSessions,
      dryRun: parsed.flags.has("dry-run"),
      timeoutMs: Number(parsed.options.get("timeout") ?? 15_000),
    });
  }
  const fetchImpl = deps.fetchImpl ?? fetch;
  const spawnImpl = deps.spawnImpl ?? spawnSync;
  const sleepMs =
    deps.sleepMs ??
    ((ms: number) => new Promise<void>((resolveSleep) => setTimeout(resolveSleep, ms)));

  const provider = resolveProvider(parsed);
  const submission = ["generate", "mv-generate", "ai-rig", "animate", "batch-worldbuild"].includes(parsed.command);
  const query = ["status", "wait", "auth-check", "download-glb"].includes(parsed.command);
  const studioOnly = ["mv-generate", "ai-rig", "animate"].includes(parsed.command);
  const quotaExport = provider === "studio" && parsed.command === "download-glb";
  const dryRun = parsed.flags.has("dry-run") || parsed.flags.has("help") ||
    ((submission || quotaExport) && !parsed.flags.has("confirm"));
  if ((submission || query) && !dryRun && !parsed.options.get("provider")?.trim()) {
    throw new Error("실제 요청은 --provider nc-openapi 또는 --provider studio를 명시하세요.");
  }
  if ((studioOnly || parsed.flags.has("mv")) && provider !== "studio") {
    throw new Error("이 명령은 --provider studio에서만 사용할 수 있습니다.");
  }
  const config = loadVarco3dConfig({
    provider: submission || query ? provider : parsed.command === "doctor" || parsed.command === "where"
      ? parsed.options.has("provider") ? provider : undefined
      : "none",
    explicitNcOpenApiBase: parsed.options.get("nc-openapi-base"),
    explicitApiBase: parsed.options.get("api-base"),
    explicitMcpUrl: parsed.options.get("mcp-url"),
    env: deps.env,
    cwd: deps.cwd,
    repoRoot: deps.repoRoot,
    homeDir: deps.homeDir,
  });

  if (parsed.flags.has("help") || parsed.command === "help") {
    return {
      exitCode: 0,
      output: {
        usage: "pnpm run varco3d -- <command> [options]",
        commands: [
          "doctor [--check]",
          "where",
          "auth-check --provider nc-openapi|studio",
          "mcp-status [--target codex [--sessions]] [--timeout <ms>] [--dry-run]",
          "catalog [--section all|mcp-tools|nodes|animations|bridges|claude-app] [--creature humanoid|quadruped] [--category <NAME>]",
          "bridge-status",
          "bridge-import --dcc <blender|unreal|unity|3dsmax|maya> --url <glbUrl> [--name <modelName>] [--confirm]",
          "mcp-setup [--target status|antigravity|claude-app|claude|codex] [--write]",
          "generate --image <path> [--provider nc-openapi|studio] [--face-type tri|quad] [--polygon-count <count>] [--no-texture] [--seed <int>] [--use-alpha] [--pbr] [--t-pose] [--texture-size 1024|2048|4096] [--confirm]",
          "mv-generate --provider studio --front <path> --back <path> [--left <path>] [--right <path>] [--confirm]",
          "ai-rig --provider studio --source-task-id <id> [--rigging-mode <mode>] [--confirm]",
          "animate --provider studio --source-task-id <id> [--animation <preset>] [--in-place] [--confirm]",
          "status <taskId> --provider nc-openapi|studio",
          "wait <taskId> --provider nc-openapi|studio [--interval <ms>] [--timeout <ms>]",
          "recover-glb <path>.pending --output <new-path.glb> [--dry-run]",
          "download-glb <taskId> --provider nc-openapi|studio --output <path> [--confirm]",
          "batch-worldbuild --provider nc-openapi|studio --reference-dir <폴더> [--limit <count>] [--output-dir <path>] [--allow-local-fallback] [--confirm]",
        ],
      },
    };
  }

  if (parsed.command === "where" || parsed.command === "doctor") {
    return {
      exitCode: 0,
      output: {
        tool: "varco3d",
        provider: "NC AI VARCO 3D (platform.nc-ai.com & 3d.varco.ai)",
        mode: parsed.flags.has("check") ? "check" : "inspect",
        ncOpenApiBase: config.ncOpenApiBase,
        apiBase: config.apiBase,
        apiKeyConfigured: config.apiKeyConfigured,
        apiKeySource: config.apiKeySource,
        mcp: inspectMcpSetup(config),
        dccBridges: await probeDccBridges(fetchImpl),
        endpoints: {
          ncOpenApiImageTo3d: `${config.ncOpenApiBase}/3d/varco/v1/image-to-3d`,
          ncOpenApiResult: `${config.ncOpenApiBase}/inference/result/{requestId}`,
          studioUpload: `${config.apiBase}/uploads`,
          studioGenerate: `${config.apiBase}/tasks/generate-textured-mesh`,
          studioGenerateMesh: `${config.apiBase}/tasks/generate-mesh`,
          studioAiRig: `${config.apiBase}/tasks/{taskId}/ai-rig`,
          studioAnimate: `${config.apiBase}/tasks/{taskId}/animate`,
          studioTaskStatus: `${config.apiBase}/tasks/{taskId}`,
          studioDownloadGlb: `${config.apiBase}/tasks/{taskId}/model?format=glb&pivotToBottom=true`,
        },
        paidSubmissionRequiresConfirm: true,
      },
    };
  }

  if (parsed.command === "auth-check") {
    if (dryRun) return { exitCode: 0, output: { dryRun, provider } };
    if (provider === "nc-openapi") return probeNcOpenApiAuth(config, fetchImpl);
    const { statusCode, payload } = await requestVarco3dJson(`${config.apiBase}/me`, {
      method: "GET", apiKey: requireApiKey(config), authHeaderName: "Authorization",
    }, fetchImpl);
    const authenticated = statusCode === 200 && typeof payload.id === "string" && payload.id.length > 0;
    return {
      exitCode: authenticated ? 0 : 1,
      output: { provider, authenticated, probeStatusCode: statusCode, endpoint: config.apiBase },
    };
  }

  if (parsed.command === "mcp-status") {
    return {
      exitCode: 0,
      output: {
        mcp: inspectMcpSetup(config),
        note: "등록 상태만 확인했습니다. Codex 연결과 도구 목록은 mcp-status --target codex로 확인하세요.",
      },
    };
  }

  if (parsed.command === "catalog" || parsed.command === "capabilities") {
    return { exitCode: 0, output: buildCatalogOutput(parsed) };
  }

  if (parsed.command === "bridge-status") {
    return { exitCode: 0, output: { dccBridges: await probeDccBridges(fetchImpl) } };
  }

  if (parsed.command === "bridge-import") {
    const rawDcc = (parsed.options.get("dcc") ?? "").toLowerCase() as DccBridgeName;
    if (!(rawDcc in VARCO3D_DCC_BRIDGES)) {
      throw new Error(
        `지원하지 않는 --dcc 값입니다 (${rawDcc || "없음"}). blender, unreal, unity, 3dsmax, maya 중 하나를 지정하세요.`,
      );
    }
    const glbUrl = parsed.options.get("url")?.trim();
    if (!glbUrl) {
      throw new Error(
        "--url <glbUrl> 옵션이 필요합니다. 예: pnpm run varco3d -- bridge-import --dcc blender --url https://.../model.glb",
      );
    }
    const modelName = parsed.options.get("name")?.trim() || "varco3d_model";
    const pluginMeta = VARCO3D_DCC_BRIDGE_PLUGINS[rawDcc];
    const body = { url: glbUrl, name: modelName };
    if (!parsed.flags.has("confirm") || parsed.flags.has("dry-run")) {
      return {
        exitCode: 0,
        output: {
          dryRun: true,
          dcc: rawDcc,
          port: pluginMeta.port,
          method: "POST",
          url: pluginMeta.importEndpoint,
          body,
          pluginDownloadUrl: pluginMeta.pluginDownloadUrl,
          note: "실제 로컬 DCC 브리지로 모델을 전송하려면 --confirm 플래그를 추가하세요.",
        },
      };
    }
    const { statusCode, payload } = await requestVarco3dJson(
      pluginMeta.importEndpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      fetchImpl,
    );
    return {
      exitCode: statusCode >= 200 && statusCode < 300 ? 0 : 1,
      output: { dcc: rawDcc, port: pluginMeta.port, statusCode, ...payload },
    };
  }

  if (parsed.command === "mcp-setup") {
    const target = parsed.options.get("target") ?? "status";
    const shouldWrite = parsed.flags.has("write") && !parsed.flags.has("check") && !dryRun;
    if (target === "claude-app") {
      return { exitCode: 0, output: { claudeDesktopAppConnector: VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE } };
    }
    if (target === "antigravity" && shouldWrite) {
      return { exitCode: 0, output: writeAntigravityMcpConfig(config) };
    }
    if (target === "claude-desktop" && shouldWrite) {
      return { exitCode: 0, output: writeClaudeDesktopMcpConfig(config) };
    }
    if ((target === "claude" || target === "codex") && shouldWrite) {
      const args =
        target === "claude"
          ? ["mcp", "add", "--transport", "http", "varco-3d", config.mcpUrl]
          : ["mcp", "add", "varco-3d", "--url", config.mcpUrl, "--oauth-resource", config.mcpUrl];
      const proc = spawnImpl(target, args, { encoding: "utf8" });
      const exitCode = proc.status ?? 1;
      return {
        exitCode,
        output: {
          target,
          exitCode,
          note: "등록한 공식 클라이언트에서 대화형 OAuth 로그인을 완료하세요.",
        },
      };
    }
    return { exitCode: 0, output: { mcp: inspectMcpSetup(config) } };
  }

  if (parsed.command === "generate") {
    const imageOption = parsed.options.get("image");
    if (!imageOption) {
      throw new Error("--image 옵션이 필요합니다. 예: pnpm run varco3d -- generate --image ./sample.png");
    }
    const resolvedImage = resolve(deps.cwd ?? process.cwd(), imageOption);
    if (provider === "nc-openapi") {
      const faceType = parsed.options.get("face-type") ?? "tri";
      if (faceType !== "tri" && faceType !== "quad") {
        throw new Error(`--face-type 값(${faceType})이 유효하지 않습니다. tri 또는 quad를 지정하세요.`);
      }
      const photo = readVarcoReference(resolvedImage);
      const fields = {
        target_face_type: faceType,
        target_face_num: String(validatePolygonCount(parsed.options.get("polygon-count"), "nc-openapi")),
        generate_texture: String(!parsed.flags.has("no-texture")),
        seed: parsed.options.get("seed") ?? "-1",
      };
      if (dryRun) {
        return {
          exitCode: 0,
          output: {
            dryRun, provider, fields, method: "POST", authHeader: "OPENAPI_KEY", apiKeyConfigured: config.apiKeyConfigured,
            url: `${config.ncOpenApiBase}/3d/varco/v1/image-to-3d`,
            note: "실제 생성 요청은 --provider nc-openapi --confirm을 지정하세요.",
          },
        };
      }
      const response = await submitNcImage(config, fields, photo, fetchImpl);
      return { exitCode: response.statusCode < 400 ? 0 : 1, output: taskSummary(response) };
    }

    return submitStudioImages({ front: resolvedImage }, parsed, config, fetchImpl);
  }

  if (parsed.command === "mv-generate") {
    const front = parsed.options.get("front");
    const back = parsed.options.get("back");
    if (!front || !back) {
      throw new Error("mv-generate 명령에는 --front 및 --back 이미지 경로가 모두 필요합니다.");
    }
    const baseDir = deps.cwd ?? process.cwd();
    const files: Record<string, string> = {
      front: resolve(baseDir, front),
      back: resolve(baseDir, back),
    };
    const left = parsed.options.get("left");
    const right = parsed.options.get("right");
    if (left) files.left = resolve(baseDir, left);
    if (right) files.right = resolve(baseDir, right);
    return submitStudioImages(files, parsed, config, fetchImpl);
  }

  if (parsed.command === "ai-rig" || parsed.command === "animate") {
    const task = validatedTaskId(parsed.options.get("source-task-id")?.trim());
    const url = `${config.apiBase}/tasks/${task}/${parsed.command}`;
    const riggingMode = parsed.options.get("rigging-mode") ?? "auto";
    if (!["auto", "humanoid", "humanoid-fingers", "quadruped", "non-humanoid"].includes(riggingMode)) {
      throw new Error("--rigging-mode 값을 확인하세요. 기본값은 auto입니다.");
    }
    const body = parsed.command === "ai-rig"
      ? { workspace: "personal", riggingMode }
      : {
          workspace: "personal",
          animation: parsed.options.get("animation")?.trim() || "walk",
          inPlace: parsed.flags.has("in-place"),
        };
    if (dryRun) return { exitCode: 0, output: { dryRun, url, method: "POST", authHeader: "Authorization", body } };
    const response = await postStudioTask(config, url, body, fetchImpl);
    return { exitCode: response.statusCode < 400 ? 0 : 1, output: taskSummary(response) };
  }

  if (parsed.command === "status" || parsed.command === "wait" || parsed.command === "download-glb") {
    const taskId = validatedTaskId(parsed.positionals[0] ?? parsed.options.get("task-id"));
    const download = parsed.command === "download-glb";
    const outputOption = parsed.options.get("output");
    const targetFile = outputOption ? resolve(deps.cwd ?? process.cwd(), outputOption) : undefined;
    if (dryRun) {
      return {
        exitCode: 0,
        output: {
          dryRun, provider, taskId, method: "GET",
          url: provider === "studio" ? `${config.apiBase}/tasks/${taskId}` : `${config.ncOpenApiBase}/inference/result/${taskId}`,
          ...(quotaExport ? {
            modelUrl: `${config.apiBase}/tasks/${taskId}/model?format=glb&pivotToBottom=true`,
            note: "다운로드 한도가 차감됩니다. 저장하려면 --provider studio --output <경로> --confirm을 지정하세요.",
          } : {}),
        },
      };
    }
    if (quotaExport && !targetFile) throw new Error("Studio 파일을 저장할 --output <경로>를 지정하세요.");
    if (download && targetFile && existsSync(targetFile)) {
      throw new Error("기존 파일을 보호하려면 다른 --output 경로를 지정하세요.");
    }
    if (download && targetFile && lstatSync(targetFile + ".pending", { throwIfNoEntry: false })) {
      throw new Error("같은 경로에 저장 중이거나 수신한 모델이 남아 있습니다. 기존 .pending을 recover-glb로 확인하세요.");
    }
    const interval = Math.max(100, Number.parseInt(parsed.options.get("interval") ?? "5000", 10) || 5_000);
    const timeout = Math.max(1, Number.parseInt(parsed.options.get("timeout") ?? "600000", 10) || 600_000);
    const deadline = Date.now() + timeout;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("작업 대기 시간이 초과되었습니다. status로 다시 확인하세요.");
      const response = await queryVarco3dTask(config, provider, taskId, fetchImpl, remaining);
      const { statusCode, payload } = response;
      const status = String(payload.status ?? "").toUpperCase();
      const output = taskSummary(response);
      if (statusCode >= 400 || ["FAILED", "CANCELLED", "CANCELED", "DELETED", "ERROR"].includes(status)) {
        return { exitCode: 1, output };
      }
      const complete = status === "COMPLETED" || (provider === "nc-openapi" &&
        (["DONE", "SUCCEEDED", "SUCCESS"].includes(status) || Boolean(payload.model_url || payload.glbUrl)));
      if (download) {
        if (!complete) return { exitCode: 1, output: { ...output, note: "작업 완료 후 다시 다운로드하세요." } };
        if (!targetFile) return { exitCode: 0, output };
        const bytesWritten = await saveModelOnce(targetFile,
          () => downloadVarco3dGlb(config, provider, taskId, payload, fetchImpl));
        return { exitCode: 0, output: { ...output, savedPath: targetFile, bytesWritten } };
      }
      if (parsed.command === "status" || complete) return { exitCode: 0, output };
      await sleepMs(Math.min(interval, Math.max(0, deadline - Date.now())));
    }
  }

  if (parsed.command === "batch-worldbuild") {
    const outputDir = resolve(deps.cwd ?? process.cwd(), parsed.options.get("output-dir") ?? ".cache/varco3d-worldbuild");
    const referenceDir = parsed.options.get("reference-dir");
    const limitRaw = parsed.options.get("limit");
    const limit = limitRaw === undefined ? undefined : Number(limitRaw);
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) {
      throw new Error("--limit은 생성할 작업 수를 양의 정수로 지정하세요.");
    }
    return runVarco3dWorldbuildBatch({
      config,
      outputDir,
      referenceDir: referenceDir ? resolve(deps.cwd ?? process.cwd(), referenceDir) : undefined,
      universeFilter: parsed.options.get("universe"),
      limit,
      confirm: parsed.flags.has("confirm") && !parsed.flags.has("dry-run"),
      provider,
      allowLocalFallback: parsed.flags.has("allow-local-fallback"),
      fetchImpl,
    });
  }

  throw new Error(
    `알 수 없는 명령입니다: ${parsed.command}. 도움말은 pnpm run varco3d -- --help 로 확인하세요.`,
  );
}

async function main(): Promise<void> {
  try {
    const result = await executeVarco3dCli(process.argv.slice(2));
    process.stdout.write(`${JSON.stringify(result.output, null, 2)}\n`);
    if (result.exitCode !== 0) process.exitCode = result.exitCode;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${JSON.stringify({ error: message }, null, 2)}\n`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main();
}
