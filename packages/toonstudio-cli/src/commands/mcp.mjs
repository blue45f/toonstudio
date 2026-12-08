/**
 * `toonstudio mcp` — Claude / Codex / Gemini / Cursor / Antigravity / 범용 MCP 클라이언트 연동 설정 생성기.
 *
 * - 시크릿·API 키 원문을 절대 하드코딩하거나 출력하지 않고 `${ENV_VAR}` 플레이스홀더만 사용한다.
 * - ToonStudio MCP 브리지, 읽기 전용 3단계 크레딧 워터폴 도구(`toonstudio_credit_cascade_status`),
 *   Blender 5.3 / Tripo / Meshy 3D 워크플로 구성을 즉시 복붙할 수 있게 생성한다.
 */

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { auditCliCreditCascade } from "./ai-credits.mjs";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIR = resolve(MODULE_DIR, "..", "..");
const REPO_ROOT_CANDIDATE = resolve(PACKAGE_DIR, "..", "..");

export const MCP_CLIENTS = Object.freeze({
  claude: Object.freeze({
    id: "claude",
    labelKo: "Claude Code / Claude Desktop",
    configPathHint: ".mcp.json 또는 ~/Library/Application Support/Claude/claude_desktop_config.json",
    includeStdioType: false,
  }),
  codex: Object.freeze({
    id: "codex",
    labelKo: "Codex CLI",
    configPathHint: "~/.codex/config.toml 또는 프로젝트 mcp.json",
    includeStdioType: true,
  }),
  gemini: Object.freeze({
    id: "gemini",
    labelKo: "Gemini CLI",
    configPathHint: "~/.gemini/settings.json",
    includeStdioType: false,
  }),
  cursor: Object.freeze({
    id: "cursor",
    labelKo: "Cursor IDE",
    configPathHint: ".cursor/mcp.json",
    includeStdioType: true,
  }),
  antigravity: Object.freeze({
    id: "antigravity",
    labelKo: "Antigravity",
    configPathHint: "~/.gemini/antigravity/mcp_config.json",
    includeStdioType: false,
  }),
  generic: Object.freeze({
    id: "generic",
    labelKo: "범용 MCP 클라이언트",
    configPathHint: "mcp_config.json",
    includeStdioType: false,
  }),
});

export const TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL = Object.freeze({
  name: "toonstudio_credit_cascade_status",
  title: "ToonStudio 3단계 크레딧 소진 워터폴 상태 조회",
  description:
    "ToonStudio 3단계 AI 크레딧 소진 워터폴(1단계 사용자 API 키 및 sk-ant-usr-* 워크스페이스 헤더 준비 여부 → 2단계 무료·크레딧 캐스케이드 + claude/codex/gemini CLI + Meshy/Google Flow → 1·2단계 소진 후 3단계 로컬 Ollama/ComfyUI/GPU 브리지)을 읽기 전용으로 점검합니다. 모든 비밀값은 <SET>/<MISSING>으로 마스킹됩니다.",
  readOnly: true,
  annotations: Object.freeze({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  inputSchema: Object.freeze({
    type: "object",
    additionalProperties: false,
    properties: Object.freeze({
      offline: Object.freeze({
        type: "boolean",
        default: true,
        description: "true이면 로컬 루프백 HTTP 점검(Ollama · ComfyUI · GPU 브리지)을 건너뛰고 즉시 환경·CLI 상태만 반환합니다.",
      }),
    }),
  }),
  cliCommand: Object.freeze(["toonstudio", "ai-credits", "--json"]),
  supportedClients: Object.freeze(["claude", "codex", "gemini", "cursor", "antigravity", "generic"]),
});

export const MCP_READONLY_TOOL_DESCRIPTORS = Object.freeze([
  TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL,
]);

/**
 * 읽기 전용 MCP 도구 `toonstudio_credit_cascade_status`를 실행해 마스킹된 워터폴 리포트를 반환한다.
 * @param {{ offline?: boolean }} [args]
 * @param {Parameters<typeof auditCliCreditCascade>[0]} [options]
 */
export async function executeCreditCascadeStatusMcpTool(args = {}, options = {}) {
  const offline = args?.offline !== undefined ? Boolean(args.offline) : Boolean(options.offline ?? true);
  const report = await auditCliCreditCascade({
    ...options,
    offline,
  });
  return {
    tool: TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL.name,
    readOnly: true,
    isError: false,
    structuredContent: report,
    content: [
      {
        type: "text",
        text: JSON.stringify(report, null, 2),
      },
    ],
  };
}

export const MCP_HELP = `사용법:
  toonstudio mcp [--client claude|codex|gemini|cursor|antigravity|generic] [--print-config] [--toonstudio-only] [--list-tools] [--json]

설명:
  ToonStudio MCP 브리지, 읽기 전용 3단계 크레딧 워터폴 도구(toonstudio_credit_cascade_status),
  Blender 5.3 / Tripo / Meshy 워크플로 연동을 위한 복붙용 mcp_config.json 스니펫을 출력합니다.
  모든 인증 키는 \${TOONSTUDIO_API_KEY} 같은 환경변수 플레이스홀더로만 생성됩니다.

옵션:
  --client <이름>     claude | codex | gemini | cursor | antigravity | generic (기본값: generic)
  --print-config      순수 mcp_config.json 본문만 출력 (파일 리다이렉션용)
  --toonstudio-only   Blender/Tripo/Meshy 보조 서버 없이 toonstudio 항목만 출력
  --list-tools        노출되는 읽기 전용 MCP 도구 디스크립터 목록 출력
  --json              클라이언트 경로 안내와 설정 객체를 JSON으로 출력
  -h, --help          이 도움말 표시
`;

function resolveLocalMcpServerPath() {
  const localServer = join(REPO_ROOT_CANDIDATE, "tools", "toonstudio-mcp", "server.mjs");
  return existsSync(localServer) ? localServer : null;
}

/**
 * 클라이언트별 MCP 설정 객체를 생성한다.
 * @param {{ client?: string; includeWorkflowServers?: boolean }} options
 */
export function buildMcpConfig(options = {}) {
  const clientKey = String(options.client ?? "generic").toLowerCase();
  const clientSpec = MCP_CLIENTS[clientKey];
  if (!clientSpec) {
    return {
      ok: false,
      exitCode: 2,
      error: `지원하지 않는 MCP 클라이언트입니다: ${options.client} (허용: ${Object.keys(MCP_CLIENTS).join(", ")})`,
    };
  }

  const localServerPath = resolveLocalMcpServerPath();
  const stdioPrefix = clientSpec.includeStdioType ? { type: "stdio" } : {};

  const toonstudioServer = localServerPath
    ? {
        ...stdioPrefix,
        command: "node",
        args: [localServerPath, "--state-file", ".cache/toonstudio-mcp-state.json"],
        env: {
          TOONSTUDIO_API_KEY: "${TOONSTUDIO_API_KEY}",
          TOONSTUDIO_ZERO_BILL_GUARD: "1",
        },
      }
    : {
        ...stdioPrefix,
        command: "npx",
        args: ["-y", "@toonstudio/cli", "doctor", "--offline"],
        env: {
          TOONSTUDIO_API_KEY: "${TOONSTUDIO_API_KEY}",
          TOONSTUDIO_ZERO_BILL_GUARD: "1",
        },
      };

  const mcpServers = {
    toonstudio: toonstudioServer,
  };

  if (options.includeWorkflowServers !== false) {
    mcpServers["blender-53"] = {
      ...stdioPrefix,
      command: "uvx",
      args: ["blender-mcp"],
      env: {
        BLENDER_HOST: "127.0.0.1",
        BLENDER_PORT: "9877",
      },
    };
    mcpServers.tripo = {
      ...stdioPrefix,
      command: "npx",
      args: ["-y", "tripo-mcp"],
      env: {
        TRIPO_API_KEY: "${TRIPO_API_KEY}",
      },
    };
    mcpServers.meshy = {
      ...stdioPrefix,
      command: "npx",
      args: ["-y", "@meshy-ai/meshy-mcp-server@0.6.13"],
      env: {
        MESHY_API_KEY: "${MESHY_API_KEY}",
      },
    };
  }

  return {
    ok: true,
    exitCode: 0,
    client: clientSpec.id,
    clientLabelKo: clientSpec.labelKo,
    configPathHint: clientSpec.configPathHint,
    localMcpBridgeDetected: Boolean(localServerPath),
    config: { mcpServers },
    readOnlyTools: MCP_READONLY_TOOL_DESCRIPTORS,
    securityNotes: [
      "API 키 원문은 파일에 직접 적지 말고 셸 환경변수(TOONSTUDIO_API_KEY, TRIPO_API_KEY, MESHY_API_KEY)로 주입하세요.",
      "TOONSTUDIO_ZERO_BILL_GUARD=1 설정으로 의도치 않은 유료 AI 자동 전환을 차단합니다.",
      "읽기 전용 MCP 도구 `toonstudio_credit_cascade_status`로 3단계 크레딧 워터폴을 마스킹된(<SET>/<MISSING>) 상태로 점검할 수 있습니다.",
    ],
  };
}

/**
 * `toonstudio mcp` CLI 핸들러.
 * @param {string[]} argv
 * @param {{ stdout: (text: string) => void; stderr: (text: string) => void }} io
 */
export function runMcpCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        client: { type: "string", default: "generic" },
        "print-config": { type: "boolean", default: false },
        "toonstudio-only": { type: "boolean", default: false },
        "list-tools": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${MCP_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(MCP_HELP);
    return 0;
  }

  if (parsed.values["list-tools"]) {
    if (parsed.values.json) {
      io.stdout(`${JSON.stringify({ ok: true, tools: MCP_READONLY_TOOL_DESCRIPTORS }, null, 2)}\n`);
      return 0;
    }
    const toolLines = [
      "ToonStudio CLI 읽기 전용 MCP 도구 디스크립터:",
      ...MCP_READONLY_TOOL_DESCRIPTORS.map(
        (tool) => `  • ${tool.name} [readOnly=${tool.annotations.readOnlyHint}]: ${tool.title} (CLI: ${tool.cliCommand.join(" ")})`,
      ),
    ];
    io.stdout(`${toolLines.join("\n")}\n`);
    return 0;
  }

  const result = buildMcpConfig({
    client: parsed.values.client,
    includeWorkflowServers: !parsed.values["toonstudio-only"],
  });

  if (!result.ok) {
    if (parsed.values.json) {
      io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      io.stderr(`오류: ${result.error}\n`);
    }
    return result.exitCode;
  }

  if (parsed.values["print-config"]) {
    io.stdout(`${JSON.stringify(result.config, null, 2)}\n`);
    return 0;
  }

  if (parsed.values.json) {
    io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  }

  const lines = [
    `ToonStudio MCP 연동 설정 [${result.clientLabelKo}]`,
    `  권장 설정 파일 경로: ${result.configPathHint}`,
    "",
    JSON.stringify(result.config, null, 2),
    "",
    "노출 읽기 전용 MCP 도구:",
    ...result.readOnlyTools.map((tool) => `  - ${tool.name}: ${tool.title}`),
    "",
    "보안 안내:",
    ...result.securityNotes.map((note) => `  - ${note}`),
  ];
  io.stdout(`${lines.join("\n")}\n`);
  return 0;
}
