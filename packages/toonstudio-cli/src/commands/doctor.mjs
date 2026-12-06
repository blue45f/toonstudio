/**
 * `toonstudio doctor` — 로컬 Node 런타임, 프로젝트 구조, Rights BOM, MCP 준비 상태, API 연결 진단.
 */

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { auditCliCreditCascade } from "./ai-credits.mjs";
import { evaluateRightsBom } from "./rights-check.mjs";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT_CANDIDATE = resolve(MODULE_DIR, "..", "..", "..", "..");
const DEFAULT_HEALTH_URL = "https://toonstudio-api.onpod.ai/api/health/live";
const MINIMUM_NODE_MAJOR = 24;

export const DOCTOR_HELP = `사용법:
  toonstudio doctor [--project-dir <경로>] [--offline] [--api-url <URL>] [--json]

설명:
  로컬 Node.js 버전, ToonStudio 프로젝트 구조, Rights BOM 상업 권리 상태,
  MCP 연동 준비 상태, 3단계 AI 크레딧 워터폴 요약 및 원격 API 연결 가능 여부를 진단합니다.
  진단은 읽기 전용이며 로컬 파일이나 시크릿 값을 수정·출력하지 않습니다.

옵션:
  --project-dir <경로>  진단할 프로젝트 폴더 (기본값: 현재 디렉터리)
  --offline             외부 네트워크/API 연결 검사를 건너뜀
  --api-url <URL>       API 헬스 체크 대상 URL (기본값: https://toonstudio-api.onpod.ai/api/health/live)
  --json                기계 판독용 JSON 출력
  -h, --help            이 도움말 표시
`;

async function probeApiHealth(apiUrl, timeoutMs = 3000) {
  const started = performance.now();
  try {
    const response = await fetch(apiUrl, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    const latencyMs = Math.round(performance.now() - started);
    if (response.ok) {
      return {
        status: "ok",
        detailKo: `API 응답 정상 (HTTP ${response.status}, ${latencyMs}ms)`,
        httpStatus: response.status,
        latencyMs,
      };
    }
    return {
      status: "warn",
      detailKo: `API가 비정상 상태 코드를 반환했습니다 (HTTP ${response.status}, ${latencyMs}ms).`,
      httpStatus: response.status,
      latencyMs,
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    return {
      status: "warn",
      detailKo: `API 연결을 확인하지 못했습니다 (${error instanceof Error ? error.message : String(error)}, ${latencyMs}ms). 오프라인 작업은 계속 가능합니다.`,
      latencyMs,
    };
  }
}

/**
 * 로컬 ToonStudio CLI 환경을 진단한다.
 * @param {{ cwd?: string; projectDir?: string; offline?: boolean; apiUrl?: string; env?: Record<string, string | undefined> }} options
 */
export async function runDoctorChecks(options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const projectDir = resolve(cwd, options.projectDir ?? ".");
  const env = options.env ?? process.env;
  const checks = [];

  // 1. Node.js version
  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0], 10);
  checks.push({
    id: "node-runtime",
    labelKo: "Node.js 런타임",
    status: nodeMajor >= MINIMUM_NODE_MAJOR ? "ok" : "fail",
    detailKo: nodeMajor >= MINIMUM_NODE_MAJOR
      ? `Node ${process.version} (요구 사항 >= v${MINIMUM_NODE_MAJOR} 충족)`
      : `Node ${process.version} 감지 — Node v${MINIMUM_NODE_MAJOR} 이상이 필요합니다.`,
  });

  // 2. Project structure
  const projectManifestExists = existsSync(join(projectDir, "toonstudio.project.json"));
  const episodesExists = existsSync(join(projectDir, "episodes"));
  const assets3dExists = existsSync(join(projectDir, "assets", "3d"));
  if (projectManifestExists) {
    checks.push({
      id: "project-structure",
      labelKo: "프로젝트 구조",
      status: episodesExists && assets3dExists ? "ok" : "warn",
      detailKo: episodesExists && assets3dExists
        ? "toonstudio.project.json · episodes/ · assets/3d/ 구조 확인 완료"
        : "toonstudio.project.json은 있으나 episodes/ 또는 assets/3d/ 폴더 일부가 비어 있습니다.",
    });
  } else {
    checks.push({
      id: "project-structure",
      labelKo: "프로젝트 구조",
      status: "warn",
      detailKo: "현재 폴더에 toonstudio.project.json이 없습니다. `toonstudio init`으로 새 프로젝트를 만들 수 있습니다.",
    });
  }

  // 3. Rights BOM
  const bomPath = join(projectDir, "rights-bom.json");
  if (existsSync(bomPath)) {
    const rights = evaluateRightsBom({ projectDir });
    checks.push({
      id: "rights-bom",
      labelKo: "Rights BOM 상업 권리",
      status: rights.ok ? "ok" : "fail",
      detailKo: rights.ok ? rights.summaryKo : (rights.summaryKo ?? rights.error),
    });
  } else {
    checks.push({
      id: "rights-bom",
      labelKo: "Rights BOM 상업 권리",
      status: "warn",
      detailKo: "rights-bom.json이 아직 없습니다. 상업 연재 출고 전 `toonstudio rights-check` 구성을 권장합니다.",
    });
  }

  // 4. MCP readiness (never prints key values!)
  const hasApiKey = Boolean(env.TOONSTUDIO_API_KEY && env.TOONSTUDIO_API_KEY.trim().length > 0);
  const localBridgeExists = existsSync(join(REPO_ROOT_CANDIDATE, "tools", "toonstudio-mcp", "server.mjs"));
  checks.push({
    id: "mcp-readiness",
    labelKo: "MCP 연동 준비",
    status: "ok",
    detailKo: [
      localBridgeExists ? "로컬 MCP 브리지 감지됨" : "스탠드얼론 CLI 모드",
      hasApiKey ? "TOONSTUDIO_API_KEY 환경변수 설정됨(값 비공개)" : "TOONSTUDIO_API_KEY 미설정(로컬/오프라인 모드로 동작)",
      "`toonstudio mcp --print-config`로 클라이언트 설정 생성 가능",
    ].join(" · "),
  });

  // 5. 3-Tier AI Credit-Exhaustion Waterfall summary (strictly masked <SET>/<MISSING>)
  const creditCascade = await auditCliCreditCascade({
    env,
    offline: Boolean(options.offline),
    skipGpuSubprocess: Boolean(options.offline),
    gpuDetector: options.gpuDetector,
    cliProber: options.cliProber,
    ollamaProber: options.ollamaProber,
    comfyuiProber: options.comfyuiProber,
    gpuBridgeProber: options.gpuBridgeProber,
    fetchImpl: options.fetchImpl,
  });
  const workspaceReady = creditCascade.tiers.tier1.anthropicWorkspaceHeader.ready;
  const creditStatus = !workspaceReady
    ? "warn"
    : creditCascade.activeRecommendedTier !== null
      ? "ok"
      : "warn";
  const creditDetailParts = [creditCascade.summaryKo];
  if (!workspaceReady) {
    creditDetailParts.push(
      "Anthropic 조직 키(sk-ant-usr-*)는 ANTHROPIC_WORKSPACE_ID(<MISSING>) 설정이 필요합니다",
    );
  }
  creditDetailParts.push("상세 확인: `toonstudio ai-credits`");
  checks.push({
    id: "ai-credits-cascade",
    labelKo: "3단계 AI 크레딧 워터폴",
    status: creditStatus,
    detailKo: creditDetailParts.join(" · "),
  });

  // 6. Network / API reachability
  const apiUrl = options.apiUrl ?? DEFAULT_HEALTH_URL;
  if (options.offline) {
    checks.push({
      id: "network-api",
      labelKo: "원격 API 연결",
      status: "skipped",
      detailKo: "오프라인 모드(--offline)로 네트워크 검사를 건너뛰었습니다.",
    });
  } else {
    const net = await probeApiHealth(apiUrl);
    checks.push({
      id: "network-api",
      labelKo: "원격 API 연결",
      status: net.status,
      detailKo: net.detailKo,
    });
  }

  const failedCount = checks.filter((check) => check.status === "fail").length;
  const warningCount = checks.filter((check) => check.status === "warn").length;
  const ok = failedCount === 0;

  return {
    ok,
    exitCode: ok ? 0 : 1,
    offline: Boolean(options.offline),
    projectDir,
    nodeVersion: process.version,
    summary: {
      total: checks.length,
      ok: checks.filter((check) => check.status === "ok").length,
      warn: warningCount,
      fail: failedCount,
      skipped: checks.filter((check) => check.status === "skipped").length,
    },
    checks,
  };
}

/**
 * `toonstudio doctor` CLI 핸들러.
 * @param {string[]} argv
 * @param {{ cwd?: string; env?: Record<string, string | undefined>; stdout: (text: string) => void; stderr: (text: string) => void }} io
 */
export async function runDoctorCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        "project-dir": { type: "string" },
        offline: { type: "boolean", default: false },
        "api-url": { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${DOCTOR_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(DOCTOR_HELP);
    return 0;
  }

  const result = await runDoctorChecks({
    cwd: io.cwd,
    env: io.env,
    projectDir: parsed.values["project-dir"] ?? ".",
    offline: parsed.values.offline,
    apiUrl: parsed.values["api-url"],
    gpuDetector: io.gpuDetector,
    cliProber: io.cliProber,
    ollamaProber: io.ollamaProber,
    comfyuiProber: io.comfyuiProber,
    gpuBridgeProber: io.gpuBridgeProber,
    fetchImpl: io.fetchImpl,
  });

  if (parsed.values.json) {
    io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    return result.exitCode;
  }

  const badgeOf = (status) => {
    if (status === "ok") return "[통과]";
    if (status === "warn") return "[주의]";
    if (status === "skipped") return "[건너뜀]";
    return "[실패]";
  };

  const lines = [
    `ToonStudio 환경 진단 (${result.ok ? "정상" : "조치 필요"})`,
    `  대상 폴더: ${result.projectDir}`,
    "",
    ...result.checks.map((check) => `  ${badgeOf(check.status)} ${check.labelKo}: ${check.detailKo}`),
  ];
  io.stdout(`${lines.join("\n")}\n`);
  return result.exitCode;
}
