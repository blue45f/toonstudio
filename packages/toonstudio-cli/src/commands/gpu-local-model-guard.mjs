const MAX_METADATA_BYTES = 1_048_576;
const METADATA_TIMEOUT_MS = 5_000;
const CLOUD_MARKER = /(?:^|[/:._-])cloud(?:$|[/:._-])/iu;
const LOCAL_FORMATS = new Set(["gguf", "safetensors"]);

function denied(code) { return { ok: false, code }; }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function isLabel(value) { return typeof value === "string" && value.trim().length > 0 && value.length <= 128; }
function isPositiveInteger(value) { return Number.isSafeInteger(value) && value > 0; }

function localEndpoint(baseUrl) {
  if (typeof baseUrl !== "string") return null;
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)
      || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    const port = url.port || "11434";
    if (Number(port) < 1) return null;
    // localhost를 이름 조회하지 않고 기존 브리지와 같은 IPv4 루프백으로 고정한다.
    return `http://127.0.0.1:${port}/api/show`;
  } catch { return null; }
}

async function discardBody(response) {
  try { await response?.body?.cancel(); }
  catch { return false; }
  return true;
}

async function readMetadata(response) {
  if (!response.body) throw new Error("missing-metadata-body");
  const declaredLength = Number(response.headers.get("content-length"));
  if (declaredLength > MAX_METADATA_BYTES) {
    await discardBody(response);
    throw new Error("metadata-too-large");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_METADATA_BYTES) {
        await reader.cancel();
        throw new Error("metadata-too-large");
      }
      chunks.push(Buffer.from(part.value));
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function inspectMetadata(metadata) {
  if (!isRecord(metadata) || Object.hasOwn(metadata, "error")) return denied("local_model_metadata_invalid");
  // Ollama ShowResponse는 로컬 모델의 원격 필드를 생략한다. null 등 잘못된 형식도 허용하지 않는다.
  if (["remote_model", "remote_host"].some((key) => Object.hasOwn(metadata, key) && metadata[key] !== "")) {
    return denied("local_model_remote");
  }
  const details = metadata.details;
  const info = metadata.model_info;
  if (!isRecord(details) || !LOCAL_FORMATS.has(details.format) || !isLabel(details.family)
    || !isRecord(info) || !isLabel(info["general.architecture"])) return denied("local_model_metadata_insufficient");
  const architecture = info["general.architecture"];
  if (![info["general.parameter_count"], info[`${architecture}.context_length`], info[`${architecture}.embedding_length`]].some(isPositiveInteger)) {
    return denied("local_model_metadata_insufficient");
  }
  if (!Array.isArray(metadata.capabilities) || !metadata.capabilities.every((item) => typeof item === "string")
    || !metadata.capabilities.includes("completion")) return denied("local_model_completion_required");
  return { ok: true };
}

/**
 * 원고 없이 설치 모델의 /api/show 정보만 조회한다. 반환값에 모델 정보·경로·오류 본문을 노출하지 않는다.
 * 원격 alias도 remote_model/remote_host로 거절하며, 각 추론 직전에 다시 확인해야 한다.
 * 계약 근거: https://docs.ollama.com/api-reference/show-model-details
 * https://github.com/ollama/ollama/blob/main/api/types.go (ShowResponse)
 * https://github.com/ollama/ollama/blob/main/server/routes.go (getModelInfo)
 * @param {{ baseUrl: string; model: string; fetchImpl?: typeof globalThis.fetch; signal?: AbortSignal }} options
 * @returns {Promise<{ ok: true } | { ok: false; code: string }>}
 */
export async function verifyLocalOllamaModel({ baseUrl, model, fetchImpl = globalThis.fetch, signal } = {}) {
  if (typeof model !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/u.test(model)
    || model.includes("://")) return denied("local_model_invalid_name");
  // 명시적인 cloud 이름은 /api/show 자체의 원격 메타데이터 조회도 시작하지 않는다.
  if (CLOUD_MARKER.test(model)) return denied("local_model_cloud_name");
  const endpoint = localEndpoint(baseUrl);
  if (!endpoint) return denied("local_model_loopback_required");
  if (signal?.aborted) return denied("local_model_verification_aborted");
  try {
    const requestSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(METADATA_TIMEOUT_MS)])
      : AbortSignal.timeout(METADATA_TIMEOUT_MS);
    const response = await fetchImpl(endpoint, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, verbose: false }),
      credentials: "omit", redirect: "error", cache: "no-store", signal: requestSignal,
    });
    if (!response?.ok || response.status !== 200) {
      await discardBody(response);
      return denied("local_model_metadata_unavailable");
    }
    if (response.redirected || (response.url && response.url !== endpoint)) {
      await discardBody(response);
      return denied("local_model_metadata_invalid");
    }
    const metadata = await readMetadata(response);
    if (requestSignal.aborted) return denied("local_model_verification_aborted");
    return inspectMetadata(metadata);
  } catch {
    return denied(signal?.aborted ? "local_model_verification_aborted" : "local_model_metadata_unavailable");
  }
}
