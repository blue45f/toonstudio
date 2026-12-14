/**
 * `toonstudio ai-credits` 로컬 프로브 모듈.
 *
 * 보안 불변식:
 * - 로컬 서비스 프로브(Ollama · ComfyUI · GPU 브리지)는 127.0.0.1 / localhost 루프백만 허용한다.
 * - CLI 설치 여부 탐지는 서브프로세스를 띄우지 않고 PATH 실행 파일 권한만 확인한다.
 * - 어떠한 시크릿·토큰 원문도 반환하거나 기록하지 않는다.
 */

import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import {
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
  DEFAULT_OLLAMA_BASE_URL,
  assertLoopbackOllamaBaseUrl,
  probeLocalOllama,
} from "./gpu-bridge-server.mjs";

export const DEFAULT_COMFYUI_BASE_URL = "http://127.0.0.1:8188";
export const DEFAULT_GPU_BRIDGE_BASE_URL = `http://${DEFAULT_BRIDGE_HOST}:${DEFAULT_BRIDGE_PORT}`;
export const DEFAULT_LOCAL_PROBE_TIMEOUT_MS = 800;
export const DEFAULT_PROBED_CLI_COMMANDS = Object.freeze([
  "claude",
  "codex",
  "agy",
  "gemini",
  "gemini-api",
  "ollama",
  "gflow",
  "gcloud",
]);

/**
 * 환경변수 값을 앞뒤 공백 없이 문자열로 읽는다(내부 판정 전용, 출력 금지).
 * @param {Record<string, string | undefined> | undefined} env
 * @param {string} key
 */
export function readTrimmedEnv(env, key) {
  const raw = env?.[key];
  return typeof raw === "string" ? raw.trim() : "";
}

/**
 * 루프백 HTTP 로컬 서비스 주소(`127.0.0.1` / `localhost`)만 허용해 SSRF를 방지한다.
 * @param {string} rawUrl
 * @param {number} defaultPort
 */
export function assertLoopbackHttpBaseUrl(rawUrl, defaultPort) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("유효하지 않은 로컬 서비스 주소입니다.");
  }
  if (parsed.protocol !== "http:" || (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost")) {
    throw new Error("보안상 로컬 AI·GPU 프로브는 루프백(http://127.0.0.1) 주소만 허용합니다.");
  }
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("로컬 서비스 주소에는 경로·쿼리·자격증명을 포함할 수 없습니다.");
  }
  const port = parsed.port ? Number(parsed.port) : defaultPort;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("로컬 서비스 포트 번호가 올바르지 않습니다.");
  }
  return `http://127.0.0.1:${port}`;
}

function isExecutableFile(candidatePath) {
  try {
    const stat = statSync(candidatePath);
    if (!stat.isFile()) return false;
    if (process.platform === "win32") return true;
    accessSync(candidatePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * 서브프로세스를 띄우지 않고 `PATH`에서 CLI 바이너리 설치 여부를 빠르게 탐지한다.
 * @param {Record<string, string | undefined>} [env]
 * @param {readonly string[]} [commands]
 * @param {{ platform?: NodeJS.Platform }} [options]
 */
export function probeLocalCliAvailability(
  env = process.env,
  commands = DEFAULT_PROBED_CLI_COMMANDS,
  options = {},
) {
  const platform = options.platform ?? process.platform;
  const pathValue = readTrimmedEnv(env, "PATH") || (platform === "win32" ? readTrimmedEnv(env, "Path") : "");
  const searchDirs = pathValue ? pathValue.split(delimiter).filter(Boolean) : [];
  const winExts = platform === "win32"
    ? (readTrimmedEnv(env, "PATHEXT") || ".EXE;.CMD;.BAT;.COM")
      .split(";")
      .map((ext) => ext.trim())
      .filter(Boolean)
    : [""];

  /** @type {Record<string, { installed: boolean }>} */
  const availability = {};
  for (const cmd of commands) {
    let found = false;
    for (const dir of searchDirs) {
      for (const ext of winExts) {
        const candidate = join(dir, `${cmd}${ext}`);
        if (isExecutableFile(candidate)) {
          found = true;
          break;
        }
      }
      if (found) break;
    }
    availability[cmd] = { installed: found };
  }
  return availability;
}

/**
 * 로컬 ComfyUI(`http://127.0.0.1:8188/system_stats`) 실행 여부를 루프백 전용으로 확인한다.
 * @param {{ baseUrl?: string; timeoutMs?: number; fetchImpl?: typeof globalThis.fetch }} [options]
 */
export async function probeLocalComfyUi(options = {}) {
  const endpoint = assertLoopbackHttpBaseUrl(options.baseUrl ?? DEFAULT_COMFYUI_BASE_URL, 8188);
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_LOCAL_PROBE_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  if (typeof fetchImpl !== "function") {
    return {
      reachable: false,
      endpoint,
      skippedOffline: false,
      error: "현재 Node 런타임에서 fetch API를 사용할 수 없습니다.",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${endpoint}/system_stats`, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        reachable: false,
        endpoint,
        skippedOffline: false,
        error: `로컬 ComfyUI 응답 오류 (HTTP ${response.status})`,
      };
    }
    return {
      reachable: true,
      endpoint,
      skippedOffline: false,
      error: null,
    };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      reachable: false,
      endpoint,
      skippedOffline: false,
      error: isAbort
        ? `로컬 ComfyUI 응답 시간 초과 (${timeoutMs}ms)`
        : "로컬 ComfyUI(127.0.0.1:8188)가 실행 중이지 않습니다.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 로컬 ToonStudio GPU 브리지 서버(`http://127.0.0.1:48124/v1/bridge/health`) 실행 상태를 확인한다.
 * @param {{ baseUrl?: string; timeoutMs?: number; fetchImpl?: typeof globalThis.fetch }} [options]
 */
export async function probeLocalGpuBridge(options = {}) {
  const baseUrl = assertLoopbackHttpBaseUrl(options.baseUrl ?? DEFAULT_GPU_BRIDGE_BASE_URL, DEFAULT_BRIDGE_PORT);
  const endpoint = `${baseUrl}/v1/bridge/health`;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_LOCAL_PROBE_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  if (typeof fetchImpl !== "function") {
    return {
      reachable: false,
      endpoint,
      requiresAuth: null,
      zeroCost: true,
      skippedOffline: false,
      error: "현재 Node 런타임에서 fetch API를 사용할 수 없습니다.",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        reachable: false,
        endpoint,
        requiresAuth: null,
        zeroCost: true,
        skippedOffline: false,
        error: `로컬 GPU 브리지 응답 오류 (HTTP ${response.status})`,
      };
    }
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    return {
      reachable: Boolean(payload?.ok ?? true),
      endpoint,
      requiresAuth: typeof payload?.requiresAuth === "boolean" ? payload.requiresAuth : true,
      zeroCost: payload?.zeroCost !== false,
      skippedOffline: false,
      error: null,
    };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      reachable: false,
      endpoint,
      requiresAuth: null,
      zeroCost: true,
      skippedOffline: false,
      error: isAbort
        ? `로컬 GPU 브리지 응답 시간 초과 (${timeoutMs}ms)`
        : "로컬 GPU 브리지 서버(127.0.0.1:48124)가 실행 중이지 않습니다.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 로컬 GPU/하드웨어 탐지 결과를 가속 등급과 한국어 안내 힌트로 정규화한다.
 * @param {ReturnType<typeof import("./gpu-bridge-server.mjs").detectLocalGpu> | null | undefined} gpuInput
 * @param {{ os?: string; arch?: string; appleSilicon?: boolean; totalMemoryGb?: number; gpu?: ReturnType<typeof import("./gpu-bridge-server.mjs").detectLocalGpu> | null } | null | undefined} hardwareInput
 * @param {NodeJS.Platform | string} fallbackPlatform
 * @param {string} fallbackArch
 */
export function resolveGpuSummary(gpuInput, hardwareInput, fallbackPlatform, fallbackArch) {
  const gpu = gpuInput ?? hardwareInput?.gpu ?? null;
  const platform = hardwareInput?.os ?? fallbackPlatform;
  const arch = hardwareInput?.arch ?? fallbackArch;
  const appleSilicon = Boolean(
    hardwareInput?.appleSilicon
      ?? (gpu != null ? gpu.vendor === "apple" : platform === "darwin" && arch === "arm64"),
  );
  const cudaCapable = gpu?.vendor === "nvidia";

  let accelerationClass = "cpu-webgpu-fallback";
  if (appleSilicon) {
    accelerationClass = "apple-silicon";
  } else if (cudaCapable) {
    accelerationClass = "nvidia-cuda";
  } else if (gpu?.detected) {
    accelerationClass = "discrete-gpu";
  }

  let hintKo;
  if (appleSilicon) {
    const chipName = gpu?.name && gpu.vendor === "apple" ? gpu.name : "Apple Silicon";
    const memText = gpu?.unifiedMemoryGb
      ? ` · 통합 메모리 ${gpu.unifiedMemoryGb}GB`
      : hardwareInput?.totalMemoryGb
        ? ` · 통합 메모리 ${hardwareInput.totalMemoryGb}GB`
        : "";
    hintKo = `${chipName}${memText} (Apple Silicon Metal · 로컬 Ollama/ComfyUI 가속 가능)`;
  } else if (cudaCapable) {
    const vramText = gpu?.vramMb ? ` · VRAM ${(gpu.vramMb / 1024).toFixed(1)}GB` : "";
    hintKo = `${gpu.name}${vramText} (NVIDIA CUDA · 로컬 Ollama/ComfyUI 가속 가능)`;
  } else if (gpu?.detected) {
    hintKo = `${gpu.name} (로컬 GPU 보조 연산 가능)`;
  } else {
    hintKo = "외장 CUDA/Apple Silicon GPU 미감지 — CPU / 브라우저 WebGPU 폴백 권장";
  }

  return {
    detected: Boolean(gpu?.detected || appleSilicon),
    vendor: gpu?.vendor ?? (appleSilicon ? "apple" : "cpu"),
    name: gpu?.name ?? (appleSilicon ? "Apple Silicon 통합 GPU" : "CPU / 브라우저 WebGPU 폴백"),
    accelerationClass,
    appleSilicon,
    cudaCapable,
    vramMb: gpu?.vramMb ?? null,
    unifiedMemoryGb: gpu?.unifiedMemoryGb ?? (appleSilicon ? (hardwareInput?.totalMemoryGb ?? null) : null),
    hintKo,
  };
}

/**
 * 옵션·환경변수로부터 루프백 전용 로컬 서비스 주소를 안전하게 정규화한다.
 * 유효하지 않거나 비루프백 주소가 들어오면 기본 루프백 주소로 폴백한다.
 * @param {{ ollamaBaseUrl?: string; comfyuiBaseUrl?: string; gpuBridgeBaseUrl?: string }} options
 * @param {Record<string, string | undefined>} env
 */
export function resolveSafeLoopbackEndpoints(options, env) {
  let safeOllamaBaseUrl = DEFAULT_OLLAMA_BASE_URL;
  const rawOllamaHost = options.ollamaBaseUrl ?? readTrimmedEnv(env, "OLLAMA_HOST");
  if (rawOllamaHost) {
    const normalizedOllama = rawOllamaHost.startsWith("http://") || rawOllamaHost.startsWith("https://")
      ? rawOllamaHost
      : `http://${rawOllamaHost}`;
    try {
      safeOllamaBaseUrl = assertLoopbackOllamaBaseUrl(normalizedOllama);
    } catch {
      safeOllamaBaseUrl = DEFAULT_OLLAMA_BASE_URL;
    }
  }

  let safeComfyBaseUrl = DEFAULT_COMFYUI_BASE_URL;
  const rawComfyUrl = options.comfyuiBaseUrl ?? readTrimmedEnv(env, "COMFYUI_BASE_URL");
  if (rawComfyUrl) {
    try {
      safeComfyBaseUrl = assertLoopbackHttpBaseUrl(rawComfyUrl, 8188);
    } catch {
      safeComfyBaseUrl = DEFAULT_COMFYUI_BASE_URL;
    }
  }

  let safeBridgeBaseUrl = DEFAULT_GPU_BRIDGE_BASE_URL;
  const rawBridgeUrl = options.gpuBridgeBaseUrl ?? readTrimmedEnv(env, "TOONSTUDIO_GPU_BRIDGE_URL");
  if (rawBridgeUrl) {
    try {
      safeBridgeBaseUrl = assertLoopbackHttpBaseUrl(rawBridgeUrl, DEFAULT_BRIDGE_PORT);
    } catch {
      safeBridgeBaseUrl = DEFAULT_GPU_BRIDGE_BASE_URL;
    }
  }

  return { safeOllamaBaseUrl, safeComfyBaseUrl, safeBridgeBaseUrl };
}

/**
 * 로컬 Ollama · ComfyUI · GPU 브리지 상태를 오프라인/온라인 모드에 따라 병렬 프로브한다.
 * @param {{
 *   offline: boolean;
 *   safeOllamaBaseUrl: string;
 *   safeComfyBaseUrl: string;
 *   safeBridgeBaseUrl: string;
 *   timeoutMs: number;
 *   fetchImpl?: typeof globalThis.fetch;
 *   ollamaProber?: () => Promise<Awaited<ReturnType<typeof probeLocalOllama>>>;
 *   comfyuiProber?: () => Promise<Awaited<ReturnType<typeof probeLocalComfyUi>>>;
 *   gpuBridgeProber?: () => Promise<Awaited<ReturnType<typeof probeLocalGpuBridge>>>;
 * }} params
 */
export async function probeLocalRuntimeServices(params) {
  const {
    offline,
    safeOllamaBaseUrl,
    safeComfyBaseUrl,
    safeBridgeBaseUrl,
    timeoutMs,
    fetchImpl,
    ollamaProber,
    comfyuiProber,
    gpuBridgeProber,
  } = params;

  if (offline) {
    return {
      ollamaStatus: {
        reachable: false,
        endpoint: safeOllamaBaseUrl,
        modelNames: [],
        skippedOffline: true,
        error: null,
      },
      comfyuiStatus: {
        reachable: false,
        endpoint: safeComfyBaseUrl,
        skippedOffline: true,
        error: null,
      },
      gpuBridgeStatus: {
        reachable: false,
        endpoint: `${safeBridgeBaseUrl}/v1/bridge/health`,
        requiresAuth: null,
        zeroCost: true,
        skippedOffline: true,
        error: null,
      },
    };
  }

  const [ollamaRes, comfyRes, bridgeRes] = await Promise.all([
    ollamaProber
      ? ollamaProber()
      : probeLocalOllama({ baseUrl: safeOllamaBaseUrl, timeoutMs, fetchImpl }),
    comfyuiProber
      ? comfyuiProber()
      : probeLocalComfyUi({ baseUrl: safeComfyBaseUrl, timeoutMs, fetchImpl }),
    gpuBridgeProber
      ? gpuBridgeProber()
      : probeLocalGpuBridge({ baseUrl: safeBridgeBaseUrl, timeoutMs, fetchImpl }),
  ]);

  return {
    ollamaStatus: { ...ollamaRes, skippedOffline: false },
    comfyuiStatus: comfyRes,
    gpuBridgeStatus: bridgeRes,
  };
}
