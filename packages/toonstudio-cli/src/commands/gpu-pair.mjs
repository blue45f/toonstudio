/**
 * `toonstudio gpu-pair` — 로컬 PC GPU/NPU·Ollama 점검, 원클릭 페어링 코드 발급 및
 * `127.0.0.1` 루프백 전용 로컬 GPU·Ollama 브리지 데몬(`--serve`).
 */

import { randomInt } from "node:crypto";
import os from "node:os";
import { parseArgs } from "node:util";

import {
  ALLOWED_ORIGIN_SUMMARY,
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
  DEFAULT_OLLAMA_BASE_URL,
  assertLoopbackOllamaBaseUrl,
  detectLocalGpu,
  generateBridgePairToken,
  isAllowedBridgeOrigin,
  parseMacSystemProfilerDisplays,
  parseNvidiaSmiOutput,
  probeLocalOllama,
  startGpuBridgeServer,
  verifyBridgePairToken,
} from "./gpu-bridge-server.mjs";

const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_TTL_SECONDS = 300;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 1800;
const DEFAULT_DEVICES_BASE_URL = "https://www.toonstudio.cloud/devices";
const TIER3_WATERFALL_ROLE = Object.freeze({
  tier: 3,
  role: "local-gpu-fallback",
  activatesAfterTier1AndTier2Exhausted: true,
  inspectCommand: "toonstudio ai-credits --json",
});

export {
  ALLOWED_ORIGIN_SUMMARY,
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
  DEFAULT_OLLAMA_BASE_URL,
  assertLoopbackOllamaBaseUrl,
  detectLocalGpu,
  generateBridgePairToken,
  isAllowedBridgeOrigin,
  parseMacSystemProfilerDisplays,
  parseNvidiaSmiOutput,
  probeLocalOllama,
  startGpuBridgeServer,
  verifyBridgePairToken,
};

export const GPU_PAIR_HELP = `사용법:
  toonstudio gpu-pair [--ttl <초>] [--check-ollama] [--serve [--port <포트>]] [--json]

설명:
  현재 PC의 CPU·메모리·GPU(NVIDIA / Apple Silicon)와 로컬 Ollama(127.0.0.1:11434) 실행 상태를
  확인하고, 웹 스튜디오(/devices)와 1클릭으로 연결할 수 있는 페어링 코드 또는 루프백 브리지 데몬을 실행합니다.

옵션:
  --ttl <초>       페어링 코드 유효 시간 (60~1800초, 기본값: 300)
  --check-ollama   로컬 GPU 및 Ollama(127.0.0.1:11434) 설치 모델만 점검 후 종료
  --serve          127.0.0.1 루프백 전용 로컬 GPU·Ollama 브리지 서버 기동
  --port <포트>    --serve 브리지 포트 (1024~65535, 기본값: ${DEFAULT_BRIDGE_PORT})
  --json           기계 판독용 JSON 출력
  -h, --help       이 도움말 표시
`;

/**
 * 혼동 문자를 제외한 단기 페어링 코드(TS-XXXX-XXXX)를 생성한다.
 */
export function generatePairingCode() {
  let raw = "";
  for (let i = 0; i < 8; i += 1) {
    raw += PAIRING_ALPHABET.charAt(randomInt(PAIRING_ALPHABET.length));
  }
  return `TS-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

/**
 * 로컬 하드웨어 역량과 GPU 정보를 실측한다(미확인 GPU VRAM은 추측하지 않는다).
 * @param {{ gpuDetector?: () => ReturnType<typeof detectLocalGpu>; execFileSyncImpl?: Parameters<typeof detectLocalGpu>[0]["execFileSyncImpl"]; platform?: NodeJS.Platform; arch?: string }} [options]
 */
export function inspectLocalHardware(options = {}) {
  const platform = options.platform ?? os.platform();
  const release = os.release();
  const arch = options.arch ?? os.arch();
  const cpus = os.cpus() ?? [];
  const cpuCores = cpus.length;
  const cpuModel = cpus[0]?.model?.trim() || "알 수 없음";
  const totalMemoryGb = Number((os.totalmem() / (1024 ** 3)).toFixed(1));
  const freeMemoryGb = Number((os.freemem() / (1024 ** 3)).toFixed(1));
  const gpu = options.gpuDetector
    ? options.gpuDetector()
    : detectLocalGpu({ platform, arch, totalMemoryGb, execFileSyncImpl: options.execFileSyncImpl });

  let acceleratorHint = "표준 CPU/WebGPU 보조 연산";
  let appleSilicon = false;

  if (platform === "darwin" && arch === "arm64") {
    appleSilicon = true;
    acceleratorHint = gpu.detected
      ? `${gpu.name} 통합 메모리 (${gpu.gpuCores ? `${gpu.gpuCores}코어 GPU · ` : ""}Metal · WebGPU · 로컬 Ollama 권장)`
      : "Apple Silicon 통합 메모리 (Metal · WebGPU · CoreML/NPU 가속 권장)";
  } else if (gpu.detected) {
    const vramLabel = gpu.vramMb ? ` · VRAM ${Math.round(gpu.vramMb / 1024 * 10) / 10}GB` : "";
    acceleratorHint = `${gpu.name}${vramLabel} (로컬 GPU · Ollama 브리지 가속 권장)`;
  } else if (platform === "win32") {
    acceleratorHint = "Windows PC (DirectX 12 · WebGPU / 외장 GPU 브리지 권장)";
  } else if (platform === "linux") {
    acceleratorHint = "Linux 워크스테이션 (Vulkan · WebGPU / 로컬 GPU 브리지 권장)";
  }

  return {
    os: platform,
    osRelease: release,
    arch,
    cpuModel,
    cpuCores,
    totalMemoryGb,
    freeMemoryGb,
    appleSilicon,
    acceleratorHint,
    gpu,
  };
}

/**
 * 단기 페어링 세션과 딥링크를 생성한다.
 * @param {{ ttlSeconds?: number; nowMs?: number; gpuDetector?: () => ReturnType<typeof detectLocalGpu> }} [options]
 */
export function createGpuPairingSession(options = {}) {
  const ttlSeconds = Number(options.ttlSeconds ?? DEFAULT_TTL_SECONDS);
  if (!Number.isFinite(ttlSeconds) || ttlSeconds < MIN_TTL_SECONDS || ttlSeconds > MAX_TTL_SECONDS) {
    return {
      ok: false,
      exitCode: 2,
      error: `--ttl 값은 ${MIN_TTL_SECONDS}~${MAX_TTL_SECONDS}초 사이의 숫자여야 합니다.`,
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  const pairingCode = generatePairingCode();
  const hardware = inspectLocalHardware({ gpuDetector: options.gpuDetector });
  const issuedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + Math.round(ttlSeconds) * 1000).toISOString();

  const params = new URLSearchParams({
    pair: pairingCode,
    os: hardware.os,
    arch: hardware.arch,
    cores: String(hardware.cpuCores),
    ramGb: String(hardware.totalMemoryGb),
  });
  const deepLink = `${DEFAULT_DEVICES_BASE_URL}?${params.toString()}`;

  return {
    ok: true,
    exitCode: 0,
    pairingCode,
    ttlSeconds: Math.round(ttlSeconds),
    issuedAt,
    expiresAt,
    deepLink,
    hardware,
    instructionsKo: [
      "위 딥링크를 웹 스튜디오가 열린 브라우저에서 여세요(수동 IP 입력 불필요).",
      "보조 기기 허브(/devices)에서 표시된 페어링 코드가 일치하는지 확인한 뒤 연결을 승인하세요.",
      "로컬 Ollama(LLaMA/Qwen/Gemma)를 ₩0으로 바로 쓰려면 `toonstudio gpu-pair --serve`로 루프백 브리지를 켜세요.",
      `보안을 위해 코드는 ${Math.round(ttlSeconds)}초 뒤 자동 만료됩니다.`,
    ],
  };
}

function formatGpuSummary(gpu) {
  if (!gpu?.detected) {
    return `${gpu?.name ?? "CPU / 브라우저 WebGPU 폴백"} (외장 GPU 미감지)`;
  }
  const parts = [gpu.name];
  if (gpu.vramMb) parts.push(`VRAM ${(gpu.vramMb / 1024).toFixed(1)}GB`);
  if (gpu.gpuCores) parts.push(`${gpu.gpuCores}코어 GPU`);
  if (gpu.unifiedMemoryGb) parts.push(`통합 메모리 ${gpu.unifiedMemoryGb}GB`);
  return parts.join(" · ");
}

function formatOllamaSummary(ollama) {
  if (!ollama?.reachable) {
    return `미실행 (${ollama?.error ?? "http://127.0.0.1:11434 응답 없음"})`;
  }
  if (ollama.modelNames.length === 0) {
    return `연결됨 (${ollama.endpoint}) · 설치된 모델 없음 (\`ollama pull qwen2.5:7b\` 권장)`;
  }
  return `연결됨 (${ollama.endpoint}) · 모델 ${ollama.modelNames.length}종: ${ollama.modelNames.slice(0, 6).join(", ")}`;
}

/**
 * `toonstudio gpu-pair` CLI 핸들러.
 * @param {string[]} argv
 * @param {{
 *   stdout: (text: string) => void;
 *   stderr: (text: string) => void;
 *   gpuDetector?: () => ReturnType<typeof detectLocalGpu>;
 *   ollamaProber?: () => Promise<Awaited<ReturnType<typeof probeLocalOllama>>>;
 *   ollamaBaseUrl?: string;
 *   fetchImpl?: typeof globalThis.fetch;
 *   onServerStarted?: (bridge: Awaited<ReturnType<typeof startGpuBridgeServer>>) => void | Promise<void>;
 *   serveStopPromise?: Promise<void>;
 * }} io
 */
export async function runGpuPairCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        ttl: { type: "string" },
        port: { type: "string" },
        "check-ollama": { type: "boolean", default: false },
        serve: { type: "boolean", default: false },
        "allow-dev-origins": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${GPU_PAIR_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(GPU_PAIR_HELP);
    return 0;
  }

  const probeOllama = io.ollamaProber
    ?? (() => probeLocalOllama({
      baseUrl: io.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL,
      fetchImpl: io.fetchImpl,
    }));

  if (parsed.values["check-ollama"] && !parsed.values.serve) {
    const hardware = inspectLocalHardware({ gpuDetector: io.gpuDetector });
    const ollama = await probeOllama();
    const payload = {
      ok: ollama.reachable,
      exitCode: ollama.reachable ? 0 : 1,
      zeroCost: true,
      waterfallRole: TIER3_WATERFALL_ROLE,
      gpu: hardware.gpu,
      hardware,
      ollama,
      nextStepsKo: ollama.reachable
        ? [
            "로컬 브리지를 실행하세요: toonstudio gpu-pair --serve",
            "웹 스튜디오 /devices 카드에서 '로컬 브리지 연결 확인'을 눌러 상태를 검증하세요.",
            "3단계 크레딧 소진 워터폴 전체 상태를 확인하세요: toonstudio ai-credits",
          ]
        : [
            "로컬 Ollama를 먼저 실행하세요: ollama serve",
            "추천 로컬 모델을 내려받으세요: ollama pull qwen2.5:7b (또는 llama3.2)",
            "실행 후 `toonstudio gpu-pair --serve`로 127.0.0.1 루프백 브리지를 켜세요.",
            "1·2단계 무료 크레딧 상태를 먼저 점검하려면 `toonstudio ai-credits`를 실행하세요.",
          ],
    };

    if (parsed.values.json) {
      io.stdout(`${JSON.stringify(payload, null, 2)}\n`);
      return payload.exitCode;
    }

    const lines = [
      "ToonStudio 로컬 GPU · Ollama 점검 결과:",
      `  • 감지된 GPU: ${formatGpuSummary(hardware.gpu)}`,
      `  • 로컬 Ollama: ${formatOllamaSummary(ollama)}`,
      "",
      "다음 단계:",
      ...payload.nextStepsKo.map((step, idx) => `  ${idx + 1}. ${step}`),
    ];
    io.stdout(`${lines.join("\n")}\n`);
    return payload.exitCode;
  }

  const session = createGpuPairingSession({
    ttlSeconds: parsed.values.ttl !== undefined ? Number(parsed.values.ttl) : DEFAULT_TTL_SECONDS,
    gpuDetector: io.gpuDetector,
  });

  if (!session.ok) {
    if (parsed.values.json) {
      io.stdout(`${JSON.stringify(session, null, 2)}\n`);
    } else {
      io.stderr(`오류: ${session.error}\n`);
    }
    return session.exitCode;
  }

  if (parsed.values.serve) {
    const port = parsed.values.port !== undefined ? Number(parsed.values.port) : DEFAULT_BRIDGE_PORT;
    if (!Number.isInteger(port) || (port !== 0 && (port < 1024 || port > 65535))) {
      const errorMsg = "--port 값은 1024~65535 사이의 정수여야 합니다.";
      if (parsed.values.json) {
        io.stdout(`${JSON.stringify({ ok: false, exitCode: 2, error: errorMsg }, null, 2)}\n`);
      } else {
        io.stderr(`오류: ${errorMsg}\n`);
      }
      return 2;
    }

    const pairToken = generateBridgePairToken();
    const initialOllama = await probeOllama();
    let bridge;
    try {
      bridge = await startGpuBridgeServer({
        host: DEFAULT_BRIDGE_HOST,
        port,
        pairingCode: session.pairingCode,
        pairToken,
        ollamaBaseUrl: io.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL,
        allowDevOrigins: parsed.values["allow-dev-origins"] === true,
        fetchImpl: io.fetchImpl,
        gpuDetector: () => session.hardware.gpu,
        ollamaProber: probeOllama,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (parsed.values.json) {
        io.stdout(`${JSON.stringify({ ok: false, exitCode: 1, error: message }, null, 2)}\n`);
      } else {
        io.stderr(`브리지 서버 시작 실패: ${message}\n`);
      }
      return 1;
    }

    if (parsed.values.json) {
      io.stdout(`${JSON.stringify({
        ok: true,
        mode: "serve",
        host: bridge.host,
        port: bridge.port,
        baseUrl: bridge.baseUrl,
        healthUrl: `${bridge.baseUrl}/v1/bridge/health`,
        chatUrl: `${bridge.baseUrl}/v1/bridge/ollama/chat`,
        pairingCode: bridge.pairingCode,
        pairTokenHeader: "X-ToonStudio-Pair-Token",
        pairToken: bridge.pairToken,
        allowedOrigins: ALLOWED_ORIGIN_SUMMARY,
        gpu: bridge.gpu,
        ollama: initialOllama,
        zeroCost: true,
        waterfallRole: TIER3_WATERFALL_ROLE,
      }, null, 2)}\n`);
    } else {
      const lines = [
        "ToonStudio 로컬 GPU · Ollama 루프백 브리지가 실행되었습니다 (외부 네트워크 미노출).",
        "",
        `  브리지 주소: ${bridge.baseUrl} (127.0.0.1 루프백 전용)`,
        `  헬스 체크:   GET  ${bridge.baseUrl}/v1/bridge/health`,
        `  Ollama 채팅: POST ${bridge.baseUrl}/v1/bridge/ollama/chat`,
        `  페어링 코드: ${bridge.pairingCode}`,
        `  세션 토큰 (X-ToonStudio-Pair-Token): ${bridge.pairToken}`,
        `  허용 Origin: ${ALLOWED_ORIGIN_SUMMARY}`,
        "  크레딧 워터폴 역할: 3단계 로컬 AI·GPU 폴백 (1·2단계 무료·크레딧 소진 후 자동 전환 · `toonstudio ai-credits`로 확인)",
        "",
        "감지된 로컬 자원:",
        `  • GPU: ${formatGpuSummary(bridge.gpu)}`,
        `  • Ollama: ${formatOllamaSummary(initialOllama)}`,
        "",
        "종료하려면 Ctrl+C를 누르세요.",
      ];
      io.stdout(`${lines.join("\n")}\n`);
    }

    if (typeof io.onServerStarted === "function") {
      await io.onServerStarted(bridge);
    }

    await new Promise((resolve) => {
      let finished = false;
      const shutdown = async () => {
        if (finished) return;
        finished = true;
        process.off("SIGINT", onSignal);
        process.off("SIGTERM", onSignal);
        try {
          await bridge.close();
        } finally {
          resolve();
        }
      };
      const onSignal = () => {
        if (!parsed.values.json) {
          io.stdout("\n로컬 GPU·Ollama 브리지를 안전하게 종료합니다.\n");
        }
        void shutdown();
      };
      process.once("SIGINT", onSignal);
      process.once("SIGTERM", onSignal);
      if (io.serveStopPromise) {
        void io.serveStopPromise.finally(() => {
          void shutdown();
        });
      }
    });

    return 0;
  }

  const ollama = await probeOllama();
  const fullResult = {
    ...session,
    gpu: session.hardware.gpu,
    ollama,
    zeroCost: true,
    waterfallRole: TIER3_WATERFALL_ROLE,
    serveCommand: "npx toonstudio gpu-pair --serve",
  };

  if (parsed.values.json) {
    io.stdout(`${JSON.stringify(fullResult, null, 2)}\n`);
    return 0;
  }

  const hw = fullResult.hardware;
  const lines = [
    "ToonStudio PC GPU·NPU 원클릭 페어링 코드가 발급되었습니다.",
    "",
    `  페어링 코드: ${fullResult.pairingCode}`,
    `  원클릭 연결 링크: ${fullResult.deepLink}`,
    `  만료 시각: ${fullResult.expiresAt} (${fullResult.ttlSeconds}초 유효)`,
    "",
    "감지된 로컬 하드웨어 · AI 런타임:",
    `  • OS / 아키텍처: ${hw.os} ${hw.osRelease} (${hw.arch})`,
    `  • CPU: ${hw.cpuModel} (${hw.cpuCores}코어)`,
    `  • 메모리: 총 ${hw.totalMemoryGb}GB (가용 ${hw.freeMemoryGb}GB)`,
    `  • 감지된 GPU: ${formatGpuSummary(hw.gpu)}`,
    `  • 가속기 힌트: ${hw.acceleratorHint}`,
    `  • 로컬 Ollama: ${formatOllamaSummary(ollama)}`,
    "",
    "연결 방법:",
    ...fullResult.instructionsKo.map((line, index) => `  ${index + 1}. ${line}`),
  ];
  io.stdout(`${lines.join("\n")}\n`);
  return 0;
}
