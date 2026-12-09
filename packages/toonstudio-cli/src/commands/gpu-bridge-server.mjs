/**
 * 로컬 PC 유휴 GPU · Ollama 실동작 루프백 브리지 서버 및 하드웨어/Ollama 탐지 모듈.
 *
 * 보안 불변식:
 * - 바인딩 호스트는 항상 `127.0.0.1` 루프백 전용으로 고정한다(0.0.0.0/외부 바인딩 원천 거부).
 * - CORS는 `https://www.toonstudio.cloud`, `http://localhost:*`, `http://127.0.0.1:*`만 허용한다.
 * - `POST /v1/bridge/ollama/chat`은 세션별 `X-ToonStudio-Pair-Token` 일치(상수시간 비교)가 필수이며,
 *   요청 본문의 임의 URL을 절대 읽지 않고 로컬 `http://127.0.0.1:<port>/api/chat`으로만 중계한다.
 */

import { execFileSync } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import os from "node:os";
import { Readable } from "node:stream";
import { verifyLocalOllamaModel } from "./gpu-local-model-guard.mjs";

export const DEFAULT_BRIDGE_HOST = "127.0.0.1";
export const DEFAULT_BRIDGE_PORT = 48124;
export const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";
export const DEFAULT_OLLAMA_PROBE_TIMEOUT_MS = 1500;
export const DEFAULT_OLLAMA_CHAT_TIMEOUT_MS = 30_000;
export const MAX_CHAT_REQUEST_BYTES = 2 * 1024 * 1024;
export const ALLOWED_ORIGIN_SUMMARY = "https://www.toonstudio.cloud (개발 Origin은 --allow-dev-origins 명시 시에만 허용)";

const ALLOWED_OLLAMA_CHAT_FIELDS = Object.freeze([
  "model",
  "messages",
  "stream",
  "format",
  "options",
  "keep_alive",
  "tools",
]);

/**
 * 허용된 브라우저 Origin인지 엄격히 판정한다.
 * 기본값은 프로덕션 `https://www.toonstudio.cloud`만 허용하며,
 * `allowDevOrigins: true`(--allow-dev-origins) 명시 시에만 `http://localhost:*`·`http://127.0.0.1:*`를 허용한다.
 * @param {string | undefined | null} rawOrigin
 * @param {{ allowDevOrigins?: boolean }} [options]
 */
export function isAllowedBridgeOrigin(rawOrigin, options = {}) {
  if (typeof rawOrigin !== "string" || rawOrigin.length === 0 || rawOrigin.length > 256) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    return false;
  }
  if (parsed.origin !== rawOrigin || parsed.username || parsed.password) {
    return false;
  }
  if (parsed.protocol === "https:" && parsed.hostname === "www.toonstudio.cloud" && parsed.port === "") {
    return true;
  }
  if (
    options?.allowDevOrigins === true
    && parsed.protocol === "http:"
    && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }
  return false;
}

/**
 * Ollama 업스트림 주소가 루프백 `http://127.0.0.1:<port>`인지 검증해 SSRF를 원천 차단한다.
 * @param {string} rawUrl
 */
export function assertLoopbackOllamaBaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("유효하지 않은 Ollama 로컬 주소입니다.");
  }
  if (parsed.protocol !== "http:" || (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost")) {
    throw new Error("보안상 Ollama 프록시는 로컬 루프백(http://127.0.0.1)만 허용합니다.");
  }
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("Ollama 로컬 주소에는 경로·쿼리·자격증명을 포함할 수 없습니다.");
  }
  const port = parsed.port || "11434";
  const numericPort = Number(port);
  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
    throw new Error("Ollama 로컬 포트 번호가 올바르지 않습니다.");
  }
  return `http://127.0.0.1:${numericPort}`;
}

/** 세션별 CSPRNG 페어링 토큰(`X-ToonStudio-Pair-Token`)을 발급한다. */
export function generateBridgePairToken() {
  return `ts_pair_${randomBytes(24).toString("base64url")}`;
}

/** 상수시간 비교로 `X-ToonStudio-Pair-Token` 일치 여부를 확인한다. */
export function verifyBridgePairToken(expectedToken, providedToken) {
  if (typeof expectedToken !== "string" || typeof providedToken !== "string") {
    return false;
  }
  if (expectedToken.length === 0 || providedToken.length === 0) {
    return false;
  }
  const a = Buffer.from(expectedToken, "utf8");
  const b = Buffer.from(providedToken, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * 메모리 문자열("24564 MiB", "16 GB" 등)을 정수 MB로 파싱한다.
 * @param {string} raw
 * @returns {number | null}
 */
function parseVramStringToMb(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = /^([\d.]+)\s*(GiB|GB|MiB|MB)?$/iu.exec(trimmed);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = (match[2] ?? "MiB").toLowerCase();
  if (unit === "gb" || unit === "gib") {
    return Math.round(value * 1024);
  }
  return Math.round(value);
}

function classifyGpuVendor(nameOrVendor) {
  const lower = String(nameOrVendor ?? "").toLowerCase();
  if (lower.includes("nvidia") || lower.includes("geforce") || lower.includes("rtx") || lower.includes("quadro")) {
    return "nvidia";
  }
  if (lower.includes("apple")) return "apple";
  if (lower.includes("amd") || lower.includes("radeon")) return "amd";
  if (lower.includes("intel") || lower.includes("arc")) return "intel";
  return "unknown";
}

/**
 * `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader` 출력을 파싱한다.
 * @param {string} stdout
 */
export function parseNvidiaSmiOutput(stdout) {
  const gpus = [];
  for (const rawLine of String(stdout ?? "").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line) continue;
    const [rawName, rawMem] = line.split(",");
    const name = rawName?.trim();
    if (!name) continue;
    gpus.push({
      name,
      vramMb: parseVramStringToMb(rawMem ?? ""),
      vendor: "nvidia",
      gpuCores: null,
    });
  }
  return gpus;
}

/**
 * macOS `system_profiler SPDisplaysDataType` 텍스트 출력을 파싱한다.
 * @param {string} stdout
 */
export function parseMacSystemProfilerDisplays(stdout) {
  const gpus = [];
  let current = null;
  const flush = () => {
    if (current?.name) {
      gpus.push(current);
    }
    current = null;
  };

  for (const rawLine of String(stdout ?? "").split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const chipsetMatch = /^Chipset Model:\s*(.+)$/iu.exec(trimmed);
    if (chipsetMatch) {
      flush();
      const name = chipsetMatch[1].trim();
      current = {
        name,
        vramMb: null,
        vendor: classifyGpuVendor(name),
        gpuCores: null,
      };
      continue;
    }
    if (!current) continue;
    const vendorMatch = /^Vendor:\s*(.+)$/iu.exec(trimmed);
    if (vendorMatch) {
      current.vendor = classifyGpuVendor(`${current.name} ${vendorMatch[1]}`);
      continue;
    }
    const coresMatch = /^Total Number of Cores:\s*(\d+)/iu.exec(trimmed);
    if (coresMatch) {
      current.gpuCores = Number(coresMatch[1]);
      continue;
    }
    const vramMatch = /^VRAM(?:\s*\([^)]*\))?:\s*(.+)$/iu.exec(trimmed);
    if (vramMatch) {
      const parsedMb = parseVramStringToMb(vramMatch[1]);
      if (parsedMb !== null) {
        current.vramMb = parsedMb;
      }
    }
  }
  flush();
  return gpus;
}

/**
 * OS별 로컬 GPU를 탐지하고, 감지 실패 시 정직한 CPU 폴백 정보를 반환한다.
 * @param {{ platform?: NodeJS.Platform; arch?: string; totalMemoryGb?: number; execFileSyncImpl?: typeof execFileSync }} [options]
 */
export function detectLocalGpu(options = {}) {
  const platform = options.platform ?? os.platform();
  const arch = options.arch ?? os.arch();
  const totalMemoryGb = options.totalMemoryGb ?? Number((os.totalmem() / (1024 ** 3)).toFixed(1));
  const runCmd = options.execFileSyncImpl ?? execFileSync;

  if (platform === "linux" || platform === "win32") {
    try {
      const stdout = runCmd(
        "nvidia-smi",
        ["--query-gpu=name,memory.total", "--format=csv,noheader"],
        { encoding: "utf8", timeout: 1500, stdio: ["ignore", "pipe", "ignore"] },
      );
      const gpus = parseNvidiaSmiOutput(stdout);
      if (gpus.length > 0) {
        const primary = gpus[0];
        return {
          detected: true,
          source: "nvidia-smi",
          vendor: primary.vendor,
          name: primary.name,
          vramMb: primary.vramMb,
          gpuCores: primary.gpuCores,
          unifiedMemoryGb: null,
          gpus,
        };
      }
    } catch {
      // nvidia-smi 미설치 또는 외장 NVIDIA GPU 없음 -> 아래 CPU 폴백으로 진행
    }
  } else if (platform === "darwin") {
    try {
      const stdout = runCmd(
        "system_profiler",
        ["SPDisplaysDataType"],
        { encoding: "utf8", timeout: 2500, stdio: ["ignore", "pipe", "ignore"] },
      );
      const gpus = parseMacSystemProfilerDisplays(stdout);
      if (gpus.length > 0) {
        const primary = gpus[0];
        const isAppleUnified = primary.vendor === "apple" && arch === "arm64";
        return {
          detected: true,
          source: "system_profiler",
          vendor: primary.vendor,
          name: primary.name,
          vramMb: primary.vramMb,
          gpuCores: primary.gpuCores,
          unifiedMemoryGb: isAppleUnified ? totalMemoryGb : null,
          gpus,
        };
      }
    } catch {
      // system_profiler 실행 불가 시 CPU 폴백
    }
  }

  return {
    detected: false,
    source: "cpu-fallback",
    vendor: "cpu",
    name: "CPU / 브라우저 WebGPU 폴백",
    vramMb: null,
    gpuCores: null,
    unifiedMemoryGb: null,
    gpus: [],
  };
}

/**
 * 로컬 Ollama(`http://127.0.0.1:11434/api/tags`) 실행 상태와 설치된 로컬 모델 목록을 조회한다.
 * @param {{ baseUrl?: string; timeoutMs?: number; fetchImpl?: typeof globalThis.fetch }} [options]
 */
export async function probeLocalOllama(options = {}) {
  const endpoint = assertLoopbackOllamaBaseUrl(options.baseUrl ?? DEFAULT_OLLAMA_BASE_URL);
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_OLLAMA_PROBE_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  if (typeof fetchImpl !== "function") {
    return {
      reachable: false,
      endpoint,
      models: [],
      modelNames: [],
      error: "현재 Node 런타임에서 fetch API를 사용할 수 없습니다.",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`${endpoint}/api/tags`, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        reachable: false,
        endpoint,
        models: [],
        modelNames: [],
        error: `로컬 Ollama 응답 오류 (HTTP ${response.status})`,
      };
    }
    const payload = await response.json();
    const rawModels = Array.isArray(payload?.models) ? payload.models : [];
    const models = rawModels
      .filter((entry) => entry && typeof entry.name === "string" && entry.name.trim().length > 0)
      .map((entry) => ({
        name: entry.name.trim(),
        sizeMb: Number.isFinite(entry.size) && entry.size > 0
          ? Math.round(entry.size / (1024 * 1024))
          : null,
        family: typeof entry.details?.family === "string" ? entry.details.family : null,
        parameterSize: typeof entry.details?.parameter_size === "string" ? entry.details.parameter_size : null,
      }));
    return {
      reachable: true,
      endpoint,
      models,
      modelNames: models.map((item) => item.name),
      error: null,
    };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      reachable: false,
      endpoint,
      models: [],
      modelNames: [],
      error: isAbort
        ? `로컬 Ollama 응답 시간 초과 (${timeoutMs}ms)`
        : "로컬 Ollama(127.0.0.1:11434)가 실행 중이지 않습니다.",
    };
  } finally {
    clearTimeout(timer);
  }
}

function writeJsonResponse(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

/**
 * 최대 바이트 한도를 강제하며 HTTP 요청 본문을 안전하게 읽는다.
 * @param {http.IncomingMessage} req
 * @param {number} maxBytes
 */
function readBoundedRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on("data", (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        const err = new Error("요청 본문이 허용 용량(2MB)을 초과했습니다.");
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/**
 * Ollama `/api/chat` 요청 본문에서 허용된 필드만 추출한다(임의 URL/호스트 필드 차단).
 * @param {unknown} raw
 */
function sanitizeOllamaChatPayload(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "JSON 객체 본문이 필요합니다." };
  }
  const model = typeof raw.model === "string" ? raw.model.trim() : "";
  if (!model || model.length > 160) {
    return { ok: false, error: "유효한 로컬 Ollama 모델 이름(model)이 필요합니다." };
  }
  if (!Array.isArray(raw.messages) || raw.messages.length === 0) {
    return { ok: false, error: "최소 1개 이상의 대화 메시지 배열(messages)이 필요합니다." };
  }
  const clean = {};
  for (const key of ALLOWED_OLLAMA_CHAT_FIELDS) {
    if (Object.hasOwn(raw, key) && raw[key] !== undefined) {
      clean[key] = raw[key];
    }
  }
  clean.model = model;
  return { ok: true, payload: clean };
}

/**
 * `127.0.0.1` 루프백 전용 로컬 GPU · Ollama 브리지 HTTP 서버를 기동한다.
 * @param {{
 *   port?: number;
 *   host?: string;
 *   pairingCode: string;
 *   pairToken?: string;
 *   ollamaBaseUrl?: string;
 *   ollamaProbeTimeoutMs?: number;
 *   ollamaChatTimeoutMs?: number;
 *   fetchImpl?: typeof globalThis.fetch;
 *   gpuDetector?: () => ReturnType<typeof detectLocalGpu>;
 *   ollamaProber?: () => Promise<Awaited<ReturnType<typeof probeLocalOllama>>>;
 * }} options
 */
export async function startGpuBridgeServer(options) {
  const host = options?.host ?? DEFAULT_BRIDGE_HOST;
  if (host !== DEFAULT_BRIDGE_HOST) {
    throw new Error(`보안상 브리지 서버는 루프백(${DEFAULT_BRIDGE_HOST})에만 바인딩할 수 있습니다.`);
  }

  const requestedPort = options?.port ?? DEFAULT_BRIDGE_PORT;
  if (!Number.isInteger(requestedPort) || (requestedPort !== 0 && (requestedPort < 1024 || requestedPort > 65535))) {
    throw new Error("--port 값은 1024~65535 사이의 정수여야 합니다.");
  }

  const pairingCode = typeof options?.pairingCode === "string" && options.pairingCode.trim().length > 0
    ? options.pairingCode.trim()
    : null;
  if (!pairingCode) {
    throw new Error("유효한 pairingCode가 필요합니다.");
  }

  const pairToken = typeof options?.pairToken === "string" && options.pairToken.trim().length > 0
    ? options.pairToken.trim()
    : generateBridgePairToken();
  const safeOllamaBaseUrl = assertLoopbackOllamaBaseUrl(options?.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL);
  const probeTimeoutMs = options?.ollamaProbeTimeoutMs ?? DEFAULT_OLLAMA_PROBE_TIMEOUT_MS;
  const chatTimeoutMs = options?.ollamaChatTimeoutMs ?? DEFAULT_OLLAMA_CHAT_TIMEOUT_MS;
  const allowDevOrigins = options?.allowDevOrigins === true;
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const gpu = (options?.gpuDetector ?? detectLocalGpu)();
  const probeOllama = options?.ollamaProber
    ?? (() => probeLocalOllama({ baseUrl: safeOllamaBaseUrl, timeoutMs: probeTimeoutMs, fetchImpl }));

  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");

    const originHeader = req.headers.origin;
    if (originHeader !== undefined) {
      if (!isAllowedBridgeOrigin(originHeader, { allowDevOrigins })) {
        writeJsonResponse(res, 403, {
          ok: false,
          error: "허용되지 않은 Origin입니다. ToonStudio 공식 도메인(또는 --allow-dev-origins 활성 시 로컬 개발 서버)만 허용됩니다.",
        });
        return;
      }
      res.setHeader("Access-Control-Allow-Origin", originHeader);
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-ToonStudio-Pair-Token");
      res.setHeader("Access-Control-Max-Age", "600");
      if (req.headers["access-control-request-private-network"] === "true") {
        res.setHeader("Access-Control-Allow-Private-Network", "true");
      }
    }

    const method = (req.method ?? "GET").toUpperCase();
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;

    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (method === "GET" && pathname === "/v1/bridge/health") {
      const providedToken = req.headers["x-toonstudio-pair-token"];
      const hasProvidedToken = typeof providedToken === "string";
      const tokenVerified = hasProvidedToken && verifyBridgePairToken(pairToken, providedToken);
      // 미인증 요청에는 pairingCode·설치 모델 목록·상세 GPU 하드웨어 지문을 노출하지 않는다.
      if (!tokenVerified) {
        writeJsonResponse(res, 200, {
          ok: true,
          requiresAuth: true,
          zeroCost: true,
          tokenRequiredForChat: true,
          waterfallTier: 3,
          activatesAfterCloudCreditsExhausted: true,
          gpuSummary: {
            detected: gpu.detected,
            vendor: gpu.vendor,
          },
          ...(hasProvidedToken ? { tokenVerified: false } : {}),
        });
        return;
      }
      const ollamaStatus = await probeOllama();
      writeJsonResponse(res, 200, {
        ok: true,
        requiresAuth: false,
        tokenVerified: true,
        pairingCode,
        gpu,
        ollama: {
          reachable: ollamaStatus.reachable,
          endpoint: ollamaStatus.endpoint,
          models: ollamaStatus.models,
          modelNames: ollamaStatus.modelNames,
        },
        zeroCost: true,
        tokenRequiredForChat: true,
        localOnlyChatSupported: true,
        creditWaterfall: {
          tier: 3,
          role: "local-gpu-fallback",
          activatesAfterTier1AndTier2Exhausted: true,
        },
      });
      return;
    }

    const localOnlyChat = pathname === "/v1/bridge/ollama/local-chat";
    if (method === "POST" && (pathname === "/v1/bridge/ollama/chat" || localOnlyChat)) {
      const providedToken = req.headers["x-toonstudio-pair-token"];
      if (!verifyBridgePairToken(pairToken, typeof providedToken === "string" ? providedToken : "")) {
        writeJsonResponse(res, 401, {
          ok: false,
          error: "세션 페어링 토큰(X-ToonStudio-Pair-Token)이 누락되었거나 일치하지 않습니다.",
        });
        return;
      }

      let rawBody;
      try {
        rawBody = await readBoundedRequestBody(req, MAX_CHAT_REQUEST_BYTES);
      } catch (error) {
        const statusCode = error && typeof error === "object" && "statusCode" in error ? Number(error.statusCode) : 400;
        writeJsonResponse(res, statusCode, {
          ok: false,
          error: error instanceof Error ? error.message : "요청 본문을 읽지 못했습니다.",
        });
        return;
      }

      let parsedBody;
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        writeJsonResponse(res, 400, { ok: false, error: "올바른 JSON 요청 본문이 필요합니다." });
        return;
      }

      const sanitized = sanitizeOllamaChatPayload(parsedBody);
      if (!sanitized.ok) {
        writeJsonResponse(res, 400, { ok: false, error: sanitized.error });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), chatTimeoutMs);
      const onClientClose = () => {
        if (!res.writableEnded) controller.abort();
      };
      req.on("close", onClientClose);

      try {
        if (localOnlyChat) {
          const verified = await verifyLocalOllamaModel({
            baseUrl: safeOllamaBaseUrl, model: sanitized.payload.model, fetchImpl, signal: controller.signal,
          });
          if (!verified.ok) {
            writeJsonResponse(res, 422, {
              ok: false, code: verified.code,
              error: "설치된 로컬 모델인지 확인하지 못했습니다. 원격 모델 또는 별칭을 선택하지 않았는지 확인하세요.",
            });
            return;
          }
        }
        const upstream = await fetchImpl(`${safeOllamaBaseUrl}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sanitized.payload),
          signal: controller.signal,
          redirect: "error",
          credentials: "omit",
        });
        const contentType = upstream.headers.get("content-type") ?? "application/json; charset=utf-8";
        res.writeHead(upstream.status, { "Content-Type": contentType });

        if (upstream.body) {
          const nodeStream = Readable.fromWeb(upstream.body);
          await new Promise((resolve, reject) => {
            nodeStream.on("error", reject);
            res.on("error", reject);
            res.on("finish", resolve);
            nodeStream.pipe(res);
          });
        } else {
          res.end(await upstream.text());
        }
      } catch (error) {
        if (!res.headersSent) {
          const isAbort = error instanceof Error && error.name === "AbortError";
          writeJsonResponse(res, isAbort ? 504 : 502, {
            ok: false,
            error: isAbort
              ? `로컬 Ollama 채팅 응답 시간이 초과되었습니다(${Math.round(chatTimeoutMs / 1000)}초).`
              : "로컬 Ollama(127.0.0.1:11434)에 연결하지 못했습니다. `ollama serve` 실행 상태를 확인해 주세요.",
          });
        } else if (!res.writableEnded) {
          res.end();
        }
      } finally {
        clearTimeout(timer);
        req.off("close", onClientClose);
      }
      return;
    }

    writeJsonResponse(res, 404, {
      ok: false,
      error: "지원하지 않는 브리지 경로입니다.",
    });
  });

  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(requestedPort, DEFAULT_BRIDGE_HOST);
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : requestedPort;
  let closed = false;

  const close = () => new Promise((resolve, reject) => {
    if (closed) {
      resolve();
      return;
    }
    closed = true;
    server.closeIdleConnections?.();
    server.close((err) => {
      if (err) reject(err);
      else resolve();
    });
  });

  return {
    server,
    host: DEFAULT_BRIDGE_HOST,
    port: actualPort,
    baseUrl: `http://${DEFAULT_BRIDGE_HOST}:${actualPort}`,
    pairingCode,
    pairToken,
    gpu,
    close,
  };
}
