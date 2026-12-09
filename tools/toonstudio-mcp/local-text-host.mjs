import { resolve } from "node:path";
import { sanitizeManuscript } from "./creative-assist.mjs";
import { createLocalTextLedger, digestLocalTextInput } from "./local-text-ledger.mjs";

const BRIDGE_PATH = "/v1/bridge/ollama/local-chat";
const MAX_RESPONSE_BYTES = 256_000;
const INPUT_KEYS = new Set(["operationId", "system", "user", "dryRun"]);

function failure(code, status = "failed", retry = "fix_before_send") {
  return {
    ok: false,
    execution: { status, kind: "local_model", aiExecuted: status === "unknown" ? null : false },
    persistence: { status: "not_saved", scope: "device" },
    error: { code, retry },
  };
}

function parseInput(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)
    || Object.keys(args).some((key) => !INPUT_KEYS.has(key))
    || typeof args.operationId !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{7,127}$/u.test(args.operationId)
    || typeof args.system !== "string" || !args.system.trim() || args.system.length > 6_000
    || typeof args.user !== "string" || !args.user.trim() || args.user.length > 12_000
    || (args.dryRun !== undefined && typeof args.dryRun !== "boolean")) return null;
  const system = sanitizeManuscript(args.system.trim());
  const user = sanitizeManuscript(args.user.trim());
  return system && user ? { operationId: args.operationId, system, user, dryRun: args.dryRun === true } : null;
}

function localConfiguration(env, stateFile) {
  if (!stateFile) return { error: "state_file_required" };
  const pairToken = typeof env.TOONSTUDIO_LOCAL_AI_PAIR_TOKEN === "string" ? env.TOONSTUDIO_LOCAL_AI_PAIR_TOKEN.trim() : "";
  const model = typeof env.TOONSTUDIO_LOCAL_AI_MODEL === "string" ? env.TOONSTUDIO_LOCAL_AI_MODEL.trim() : "";
  if (!pairToken || pairToken.length > 1_024 || /[\r\n]/u.test(pairToken)) return { error: "pairing_required" };
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/u.test(model)) return { error: "local_model_required" };
  try {
    const url = new URL(env.TOONSTUDIO_LOCAL_AI_BRIDGE_URL || "http://127.0.0.1:48124");
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.username || url.password
      || url.search || url.hash || url.pathname !== "/") return { error: "loopback_bridge_required" };
    return { pairToken, model, url: url.origin + BRIDGE_PATH, directory: resolve(stateFile) + ".local-ai" };
  } catch { return { error: "loopback_bridge_required" }; }
}

async function readBoundedResponse(response) {
  if (!response.body) throw new Error("empty-response");
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error("response-too-large"); }
      chunks.push(Buffer.from(chunk.value));
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** 명시적으로 선택한 독립 CLI/STDIO 호스트만 이 어댑터를 만든다. 플러그인 권한은 확장하지 않는다. */
export function createLocalTextHost({ env = process.env, stateFile, dryRun = false, fetchImpl = globalThis.fetch, ledger: injectedLedger } = {}) {
  const configuration = localConfiguration(env, stateFile);
  const ledger = injectedLedger ?? (configuration.error ? null : createLocalTextLedger(configuration.directory));
  const inFlight = new Map();
  const completed = new Map();

  async function remember(operationId, inputDigest, response) {
    const durable = { ...response, persistence: { status: "saved", scope: "device" } };
    const entry = { inputDigest, response: durable, persisted: false };
    completed.set(operationId, entry);
    try { await ledger.complete(operationId, inputDigest, durable); entry.persisted = true; return durable; }
    catch {
      return { ...response, persistence: { status: "failed", scope: "device", retry: "save_only" } };
    }
  }

  async function execute(input, inputDigest) {
    const base = { operationId: input.operationId, inputDigest };
    const cached = completed.get(input.operationId);
    if (cached) {
      if (cached.inputDigest !== inputDigest) return { ...base, ...failure("operation_conflict") };
      if (cached.persisted) return { ...cached.response, replayed: true };
      return { ...await remember(input.operationId, inputDigest, cached.response), replayed: true };
    }
    let reservation;
    try { reservation = await ledger.reserve(input.operationId, inputDigest); }
    catch { return { ...base, ...failure("operation_record_unavailable") }; }
    if (!reservation.fresh) {
      if (!reservation.record) return { ...base, ...failure("operation_outcome_unknown", "unknown", "do_not_resend") };
      if (reservation.record.inputDigest !== inputDigest) return { ...base, ...failure("operation_conflict") };
      const saved = reservation.record.response;
      if (saved && ["completed", "failed", "unknown"].includes(saved.execution?.status)
        && saved.operationId === input.operationId && saved.inputDigest === inputDigest) {
        return { ...saved, replayed: true };
      }
      return { ...base, ...failure("operation_outcome_unknown", "unknown", "do_not_resend") };
    }
    let response;
    try {
      response = await fetchImpl(configuration.url, {
        method: "POST",
        headers: { "content-type": "application/json", "X-ToonStudio-Pair-Token": configuration.pairToken },
        body: JSON.stringify({
          model: configuration.model, stream: false,
          messages: [{ role: "system", content: input.system }, { role: "user", content: input.user }],
        }),
        credentials: "omit", redirect: "error", signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) {
        const rejected = [400, 401, 403, 404, 413, 422, 429].includes(response.status);
        return remember(input.operationId, inputDigest, {
          ...base, ...failure(rejected ? "local_request_rejected" : "local_response_unknown",
            rejected ? "failed" : "unknown", rejected ? "new_operation_after_fix" : "do_not_resend"),
          httpStatus: response.status,
        });
      }
      const result = await readBoundedResponse(response);
      if (result?.done !== true || result.message?.role !== "assistant"
        || typeof result.message.content !== "string" || !result.message.content.trim()
        || result.message.content.length > 64_000
        || typeof result.model !== "string" || !result.model.trim() || result.model.length > 160) throw new Error("invalid-model-response");
      const text = sanitizeManuscript(result.message.content.replaceAll(configuration.pairToken, "[페어링 값 마스킹됨]"));
      const model = sanitizeManuscript(result.model.replaceAll(configuration.pairToken, "[페어링 값 마스킹됨]"));
      if (!text || !model) throw new Error("redaction-unavailable");
      return remember(input.operationId, inputDigest, {
        ...base, ok: true,
        execution: { status: "completed", kind: "local_model", aiExecuted: true, provider: "ollama", model },
        result: { text },
      });
    } catch {
      return remember(input.operationId, inputDigest, {
        ...base, ...failure("local_response_unknown", "unknown", "do_not_resend"),
      });
    }
  }

  return {
    async generate(args) {
      const input = parseInput(args);
      if (!input) return failure("invalid_input_or_contract_unavailable");
      if (dryRun || input.dryRun) {
        return { ok: true, operationId: input.operationId,
          execution: { status: "prepared", kind: "none", aiExecuted: false },
          persistence: { status: "not_requested", scope: "device" } };
      }
      if (configuration.error) return failure(configuration.error);
      const inputDigest = digestLocalTextInput({ system: input.system, user: input.user, model: configuration.model });
      const previous = inFlight.get(input.operationId);
      if (previous) return previous.inputDigest === inputDigest
        ? previous.promise : { operationId: input.operationId, inputDigest, ...failure("operation_conflict") };
      const promise = execute(input, inputDigest);
      inFlight.set(input.operationId, { inputDigest, promise });
      try { return await promise; }
      finally { inFlight.delete(input.operationId); }
    },
  };
}

export function createLocalTextMcpTools(host, { dryRun = false } = {}) {
  if (!host) return [];
  return [{
    name: "studio.ai.generate_text",
    description: "명시적으로 연결한 로컬 Ollama에서 집필 프롬프트를 실행하고 기기 실행 기록을 저장합니다. 계정 동기화는 수행하지 않습니다.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        operationId: { type: "string", minLength: 8, maxLength: 128, description: "같은 요청을 복구할 때 유지할 고유 ID" },
        system: { type: "string", minLength: 1, maxLength: 6_000 },
        user: { type: "string", minLength: 1, maxLength: 12_000 },
        dryRun: { type: "boolean" },
      },
      required: ["operationId", "system", "user"],
    },
    handler: (args) => host.generate(dryRun && args && typeof args === "object" && !Array.isArray(args)
      && (args.dryRun === undefined || typeof args.dryRun === "boolean")
      ? { ...args, dryRun: true } : args),
  }];
}
