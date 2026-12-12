/**
 * `@toonstudio/cli` 공식 진입점 및 프로그래매틱 API.
 *
 * 외부 런타임 의존성 0개(순수 Node 24 내장 모듈)로 동작한다.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AI_CREDITS_HELP,
  AI_CREDITS_SCHEMA,
  CREDIT_WATERFALL_POLICY,
  DEFAULT_COMFYUI_BASE_URL,
  DEFAULT_GPU_BRIDGE_BASE_URL,
  TIER2_CASCADE_SPECS,
  auditCliCreditCascade,
  buildCliCreditCascadeReport,
  formatCliCreditCascadeReport,
  maskEnvStatus,
  probeLocalCliAvailability,
  probeLocalComfyUi,
  probeLocalGpuBridge,
  runAiCreditsCommand,
} from "./commands/ai-credits.mjs";
import {
  COMPANION_MCP_CLIENT_TARGETS,
  generateCompanionBundleConfig,
  probeLocalCompanionCapabilities,
  resolveNativeBridgeBinaryPath,
  runCompanionCommand,
} from "./commands/companion.mjs";
import { runDesignToolsCommand } from "./commands/design-tools.mjs";
import { runDoctorCommand, runDoctorChecks } from "./commands/doctor.mjs";
import {
  DEFAULT_BRIDGE_PORT,
  DEFAULT_OLLAMA_BASE_URL,
  createGpuPairingSession,
  detectLocalGpu,
  generatePairingCode,
  inspectLocalHardware,
  isAllowedBridgeOrigin,
  probeLocalOllama,
  runGpuPairCommand,
  startGpuBridgeServer,
} from "./commands/gpu-pair.mjs";
import { initProject, PROJECT_TEMPLATES, runInitCommand } from "./commands/init.mjs";
import {
  MCP_CLIENTS,
  MCP_READONLY_TOOL_DESCRIPTORS,
  TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL,
  buildMcpConfig,
  executeCreditCascadeStatusMcpTool,
  runMcpCommand,
} from "./commands/mcp.mjs";
import { classifyLicense, evaluateRightsBom, runRightsCheckCommand } from "./commands/rights-check.mjs";
import { analyzeSliceInput, planCutSafeSlices, PLATFORM_SPECS, runSliceCommand } from "./commands/slice.mjs";
import {
  BROWSER_DIRECT_BUDGET_BYTES,
  BROWSER_DIRECT_BUDGET_MIB,
  DEFAULT_MAX_CHUNK_MB,
  buildLocalCompanionHandoff,
  createStreamPack,
  evaluateBrowserBudget,
  inspectLargeAssetHeader,
  parseGlbHeader,
  parseLargeAssetHeaderFromBuffer,
  parsePsdHeader,
  parseSkpHeader,
  planStreamChunks,
  runStreamPackCommand,
} from "./commands/stream-pack.mjs";
import { inspectImageFileHeader, parseImageDimensionsFromBuffer } from "./image-header.mjs";

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const PACKAGE_META = JSON.parse(readFileSync(join(SRC_DIR, "..", "package.json"), "utf8"));

export const CLI_VERSION = PACKAGE_META.version;
export const CLI_NAME = "toonstudio";

export const ROOT_HELP = `ToonStudio CLI v${CLI_VERSION} — 창작자·개발자용 로컬 제작 도구 (Creator & Developer CLI)

사용법:
  toonstudio <명령> [옵션]

핵심 명령:
  init [폴더]              웹·데스크톱 스튜디오 호환 프로젝트 폴더 초기화 (OPFS/ZIP 준비)
  slice <경로>             네이버·카카오·글로벌·리디 웹툰 규격 프리플라이트 및 컷 안전 분할 계획
  rights-check [폴더]      rights-bom.json 상업 연재 출고 권리 검증 (차단 시 종료 코드 2)
  mcp                      Claude·Codex·Gemini·Cursor·Antigravity·Blender/Tripo/Meshy MCP 설정 및 읽기 전용 도구 출력
  design-tools             디자인 도구 설치 점검, 이미지 요청 사전 검증과 계정별 잔액 조회
  ai-credits               3단계 AI 크레딧 소진 워터폴(사용자 키 → 무료·크레딧 캐스케이드 → 로컬 GPU 폴백) 진단
  gpu-pair                 로컬 PC GPU·Ollama 점검, 페어링 링크 발급 및 루프백 브리지(--serve)
  companion                올인원 로컬 컴패니언(ISA·GPU·Ollama·MCP·Native Bridge) 진단 및 번들 설정 생성
  stream-pack <파일>       초대형 3D(.skp/.glb)·장편 .psd/.psb 헤더 검사 및 로컬 스트리밍 분할 팩 생성
  doctor                   Node 런타임·프로젝트·Rights BOM·MCP·3단계 AI 크레딧·API 연결 종합 진단

공통 옵션:
  -h, --help               전체 또는 하위 명령 도움말 보기
  -v, --version            CLI 버전 출력

빠른 예시:
  toonstudio init ./my-episode --title "첫 번째 에피소드" --template webtoon-vertical
  toonstudio slice ./episodes/ep01 --platform naver --dry-run
  toonstudio rights-check ./my-episode
  toonstudio mcp --client cursor --print-config
  toonstudio design-tools --brief
  toonstudio ai-credits --json
  toonstudio gpu-pair
  toonstudio stream-pack ./assets/academy-hall.skp --max-chunk-mb 64 --out ./chunks
  toonstudio doctor --offline --json
`;

/**
 * CLI 명령을 실행하고 종료 코드를 반환한다.
 * @param {string[]} argv
 * @param {{ cwd?: string; env?: Record<string, string | undefined>; stdout?: (text: string) => void; stderr?: (text: string) => void }} [options]
 * @returns {Promise<number>}
 */
export async function runCli(argv = [], options = {}) {
  const io = {
    cwd: options.cwd ?? process.cwd(),
    env: options.env ?? process.env,
    stdout: options.stdout ?? ((text) => process.stdout.write(text)),
    stderr: options.stderr ?? ((text) => process.stderr.write(text)),
    gpuDetector: options.gpuDetector,
    cliProber: options.cliProber,
    ollamaProber: options.ollamaProber,
    comfyuiProber: options.comfyuiProber,
    gpuBridgeProber: options.gpuBridgeProber,
    ollamaBaseUrl: options.ollamaBaseUrl,
    comfyuiBaseUrl: options.comfyuiBaseUrl,
    gpuBridgeBaseUrl: options.gpuBridgeBaseUrl,
    fetchImpl: options.fetchImpl,
    onServerStarted: options.onServerStarted,
    serveStopPromise: options.serveStopPromise,
  };

  const [command, ...rest] = argv;

  if (!command || command === "-h" || command === "--help" || command === "help") {
    io.stdout(ROOT_HELP);
    return 0;
  }

  if (command === "-v" || command === "--version" || command === "version") {
    io.stdout(`${CLI_NAME} v${CLI_VERSION}\n`);
    return 0;
  }

  switch (command) {
    case "init":
      return runInitCommand(rest, io);
    case "slice":
      return runSliceCommand(rest, io);
    case "rights-check":
      return runRightsCheckCommand(rest, io);
    case "mcp":
      return runMcpCommand(rest, io);
    case "design-tools":
      return runDesignToolsCommand(rest, io);
    case "ai-credits":
      return runAiCreditsCommand(rest, io);
    case "gpu-pair":
      return runGpuPairCommand(rest, io);
    case "companion":
      return runCompanionCommand(rest, io);
    case "stream-pack":
      return runStreamPackCommand(rest, io);
    case "doctor":
      return runDoctorCommand(rest, io);
    default:
      io.stderr(`알 수 없는 명령입니다: ${command}\n\`toonstudio --help\`로 사용 가능한 명령을 확인하세요.\n`);
      return 2;
  }
}

export {
  PROJECT_TEMPLATES,
  PLATFORM_SPECS,
  MCP_CLIENTS,
  MCP_READONLY_TOOL_DESCRIPTORS,
  TOONSTUDIO_CREDIT_CASCADE_STATUS_TOOL,
  AI_CREDITS_HELP,
  AI_CREDITS_SCHEMA,
  CREDIT_WATERFALL_POLICY,
  DEFAULT_COMFYUI_BASE_URL,
  DEFAULT_GPU_BRIDGE_BASE_URL,
  TIER2_CASCADE_SPECS,
  COMPANION_MCP_CLIENT_TARGETS,
  initProject,
  planCutSafeSlices,
  analyzeSliceInput,
  classifyLicense,
  evaluateRightsBom,
  buildMcpConfig,
  executeCreditCascadeStatusMcpTool,
  maskEnvStatus,
  probeLocalCliAvailability,
  probeLocalComfyUi,
  probeLocalGpuBridge,
  buildCliCreditCascadeReport,
  auditCliCreditCascade,
  formatCliCreditCascadeReport,
  runAiCreditsCommand,
  generatePairingCode,
  inspectLocalHardware,
  createGpuPairingSession,
  detectLocalGpu,
  probeLocalOllama,
  startGpuBridgeServer,
  isAllowedBridgeOrigin,
  DEFAULT_BRIDGE_PORT,
  DEFAULT_OLLAMA_BASE_URL,
  probeLocalCompanionCapabilities,
  generateCompanionBundleConfig,
  resolveNativeBridgeBinaryPath,
  runDoctorChecks,
  parseImageDimensionsFromBuffer,
  inspectImageFileHeader,
  BROWSER_DIRECT_BUDGET_MIB,
  BROWSER_DIRECT_BUDGET_BYTES,
  DEFAULT_MAX_CHUNK_MB,
  parseSkpHeader,
  parseGlbHeader,
  parsePsdHeader,
  parseLargeAssetHeaderFromBuffer,
  inspectLargeAssetHeader,
  evaluateBrowserBudget,
  planStreamChunks,
  buildLocalCompanionHandoff,
  createStreamPack,
  runStreamPackCommand,
};
