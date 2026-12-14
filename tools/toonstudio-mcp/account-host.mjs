import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { createLocalTextLedger, digestLocalTextInput } from "./local-text-ledger.mjs";
import { sanitizeManuscript } from "./creative-assist.mjs";

export const ACCOUNT_API_ORIGIN = "https://www.toonstudio.cloud";
const DIRECTOR = "/api/studio-ai/comic-director/sessions";
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u;
const OPERATION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/u;
const require = createRequire(import.meta.url);

function loadContracts() {
  try {
    return {
      world: require("@toonstudio/contracts/studio-comic-world"),
      limits: require("@toonstudio/contracts/studio-ai-comic-director-limits"),
      publication: require("@toonstudio/contracts/studio-ai-comic-director-publication"),
      credit: require("@toonstudio/contracts/studio-ai-credit-limit"),
      languages: require("@toonstudio/contracts/studio-story-tool-input"),
      styles: require("@toonstudio/contracts/studio-comic-art-styles"),
    };
  } catch (cause) {
    if (["MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND", "ERR_PACKAGE_PATH_NOT_EXPORTED", "ERR_UNKNOWN_FILE_EXTENSION", "ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING"].includes(cause?.code)) return null;
    throw cause;
  }
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function accepts(value, keys) { return record(value) && Object.keys(value).every(key => keys.includes(key)); }
function failure(code, status = "failed", retry = "fix_before_send") {
  return { ok: false, execution: { status, kind: "none", aiExecuted: status === "unknown" ? null : false }, error: { code, retry } };
}
function prepared() {
  return { ok: true, execution: { status: "prepared", kind: "none", aiExecuted: false },
    accountVerified: false, persistence: { status: "not_requested", scope: "account" } };
}
function inputDryRun(args) { return args.dryRun === undefined || typeof args.dryRun === "boolean"; }

class AccountRequestError extends Error {
  constructor(code, httpStatus) { super(code); this.code = code; this.httpStatus = httpStatus; }
}

async function readResponse(response) {
  if (!response.body) throw new AccountRequestError("account_response_invalid");
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      bytes += item.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new AccountRequestError("account_response_too_large"); }
      chunks.push(Buffer.from(item.value));
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** 명시적인 계정 호스트만 세션을 읽는다. 토큰·API 주소는 도구 인자로 받지 않는다. */
export function createAccountHost({ env = process.env, stateFile, dryRun = false, fetchImpl = globalThis.fetch,
  ledgerFactory = createLocalTextLedger, illustrations = false } = {}) {
  const contracts = loadContracts();
  const MAX_COMPLETED_CACHE = 1024;
  const inFlight = new Map();
  const completed = new Map();
  const ledgers = new Map();
  let currentToken = null;
  let currentExpectedOwner = null;
  let generation = 0;
  const active = new Set();

  function refreshIdentity() {
    const token = env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN;
    const owner = env.TOONSTUDIO_ACCOUNT_OWNER_ID ?? null;
    if (token !== currentToken || owner !== currentExpectedOwner) {
      for (const controller of active) controller.abort();
      completed.clear();
      generation++;
      currentToken = token;
      currentExpectedOwner = owner;
    }
  }
  function scopeCurrent(scope) {
    refreshIdentity();
    return env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN === scope.token && currentToken === scope.token
      && generation === scope.generation && (env.TOONSTUDIO_ACCOUNT_OWNER_ID ?? null) === scope.expectedOwner;
  }
  function assertCurrent(scope) {
    if (!scopeCurrent(scope)) throw new AccountRequestError("account_changed");
  }
  function capture() {
    if (!contracts) throw new AccountRequestError("account_contract_unavailable");
    const token = env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN;
    const expectedOwner = env.TOONSTUDIO_ACCOUNT_OWNER_ID ?? null;
    if (typeof token !== "string" || token.length < 16 || token.length > 4096 || !/^[A-Za-z0-9._-]+$/u.test(token)) {
      throw new AccountRequestError("account_session_required");
    }
    if (expectedOwner !== null && (typeof expectedOwner !== "string" || !SAFE_ID.test(expectedOwner))) throw new AccountRequestError("invalid_expected_owner");
    if (env.TOONSTUDIO_ACCOUNT_API_ORIGIN && env.TOONSTUDIO_ACCOUNT_API_ORIGIN !== ACCOUNT_API_ORIGIN) throw new AccountRequestError("account_origin_not_supported");
    refreshIdentity();
    return { token, expectedOwner, generation, ownerId: null };
  }

  async function request(scope, path, { method = "GET", body, timeoutMs = 20_000, headers = {} } = {}) {
    assertCurrent(scope);
    const url = new URL(path, ACCOUNT_API_ORIGIN);
    if (url.origin !== ACCOUNT_API_ORIGIN || !url.pathname.startsWith("/api/") || url.username || url.password || url.hash) throw new AccountRequestError("account_origin_not_supported");
    const controller = new AbortController();
    active.add(controller);
    const monitor = setInterval(() => { if (!scopeCurrent(scope)) controller.abort(); }, 25);
    monitor.unref?.();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    timeout.unref?.();
    try {
      const response = await fetchImpl(url.href, { method, headers: { "content-type": "application/json", "x-user-id": scope.token, ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), credentials: "omit", redirect: "error", signal: controller.signal });
      assertCurrent(scope);
      if (controller.signal.aborted) throw new AccountRequestError("account_request_aborted");
      if (response.redirected || (response.url && new URL(response.url).origin !== ACCOUNT_API_ORIGIN)
        || (response.status >= 300 && response.status < 400)) throw new AccountRequestError("account_redirect_rejected");
      if (!response.ok) {
        let code = "account_http_error";
        try {
          const error = await readResponse(response);
          if (["studio_credit_limit_exceeded", "invalid_credit_limit", "credit_guard_unavailable", "credit_reservation_not_active", "credit_limit_unverified", "PAID_OPERATIONS_DISABLED", "OPENROUTER_TRANSMISSION_BLOCKED"].includes(error?.code)
            || (path === "/api/studio-ai/images" && ["FREE_AI_IMAGE_UNAVAILABLE", "FREE_AI_IMAGE_POOL_EXHAUSTED", "FREE_AI_IMAGE_DAILY_LIMIT", "FREE_AI_IMAGE_REJECTED"].includes(error?.code))) code = error.code;
        } catch { /* 에러 본문은 출력·기록하지 않는다. */ }
        throw new AccountRequestError(code, response.status);
      }
      const data = await readResponse(response);
      assertCurrent(scope);
      if (controller.signal.aborted) throw new AccountRequestError("account_request_aborted");
      return data;
    } finally { clearInterval(monitor); clearTimeout(timeout); active.delete(controller); }
  }

  async function authenticate() {
    const scope = capture();
    const result = await request(scope, "/api/auth/session");
    if (result?.authenticated !== true || typeof result.user?.id !== "string" || !SAFE_ID.test(result.user.id)) throw new AccountRequestError("account_not_authenticated");
    if (scope.expectedOwner !== null && scope.expectedOwner !== result.user.id) throw new AccountRequestError("account_owner_mismatch");
    scope.ownerId = result.user.id;
    return scope;
  }
  function redactCredential(value, scope) {
    return JSON.parse(JSON.stringify(value).replaceAll(scope.token, "[세션 값 마스킹됨]"));
  }
  async function readAccount(action, args, keys) {
    if (!accepts(args, keys) || !inputDryRun(args)) return failure("invalid_arguments");
    if (!contracts) return failure("account_contract_unavailable");
    if (dryRun || args.dryRun) return prepared();
    try {
      const scope = await authenticate();
      const result = await action(scope);
      assertCurrent(scope);
      return redactCredential({ ok: true, ownerId: scope.ownerId, ...result }, scope);
    } catch (cause) { return failure(cause instanceof AccountRequestError ? cause.code : "account_request_failed"); }
  }

  function ledgerFor(ownerId) {
    const identity = digestLocalTextInput({ origin: ACCOUNT_API_ORIGIN, ownerId });
    if (!ledgers.has(identity)) ledgers.set(identity, ledgerFactory(join(resolve(stateFile) + ".account", identity)));
    return ledgers.get(identity);
  }
  async function remember(scope, input, inputDigest, response, ledger) {
    const key = `${scope.ownerId}:${input.operationId}`;
    const saved = { ...response, receiptStorage: { status: "saved", scope: "device" } };
    const entry = { inputDigest, response: saved, persisted: false };
    if (!completed.has(key) && completed.size >= MAX_COMPLETED_CACHE) {
      const oldestKey = completed.keys().next().value;
      if (oldestKey !== undefined) completed.delete(oldestKey);
    }
    completed.set(key, entry);
    try { await ledger.complete(input.operationId, inputDigest, saved); entry.persisted = true; return saved; }
    catch { return { ...response, receiptStorage: { status: "failed", scope: "device", retry: "save_only" } }; }
  }
  async function durable(scope, input, kind, run) {
    const inputDigest = digestLocalTextInput({ kind, input, ownerId: scope.ownerId, origin: ACCOUNT_API_ORIGIN });
    const key = `${scope.ownerId}:${input.operationId}`;
    const inference = kind === "generate" || kind === "illustrate";
    const unknown = code => ({ ...failure(code, "unknown", "do_not_resend"),
      execution: { status: "unknown", kind: inference ? "account_model" : "none", aiExecuted: inference ? null : false } });
    const pending = inFlight.get(key);
    if (pending) {
      if (pending.inputDigest !== inputDigest) return failure("operation_conflict");
      const result = await pending.promise;
      return scopeCurrent(scope) ? result : unknown("account_changed");
    }
    const ledger = ledgerFor(scope.ownerId);
    const execute = async () => {
      const cached = completed.get(key);
      if (cached) {
        if (cached.inputDigest !== inputDigest) return failure("operation_conflict");
        return cached.persisted ? { ...cached.response, replayed: true }
          : { ...await remember(scope, input, inputDigest, cached.response, ledger), replayed: true };
      }
      let reservation;
      try { reservation = await ledger.reserve(input.operationId, inputDigest); }
      catch { return failure("operation_record_unavailable"); }
      if (!reservation.fresh) {
        if (reservation.record?.inputDigest && reservation.record.inputDigest !== inputDigest) return failure("operation_conflict");
        const response = reservation.record?.response;
        if (response?.operationId === input.operationId && response.inputDigest === inputDigest && response.ownerId === scope.ownerId
          && ["completed", "failed", "unknown"].includes(response.execution?.status)) return { ...response, replayed: true };
        return unknown("operation_outcome_unknown");
      }
      let result;
      try { assertCurrent(scope); result = await run(scope); assertCurrent(scope); }
      catch (cause) {
        const safe = cause instanceof AccountRequestError
          && ([400, 401, 403, 404, 413].includes(cause.httpStatus)
            || (!inference && cause.httpStatus === 422)
            || (!inference && cause.httpStatus === 409)
            || ["studio_credit_limit_exceeded", "invalid_credit_limit", "credit_guard_unavailable", "credit_reservation_not_active", "credit_limit_unverified", "credit_limit_not_supported"].includes(cause.code));
        const code = cause instanceof AccountRequestError ? cause.code : "account_outcome_unknown";
        result = { ...(safe ? failure(code, "failed", "new_operation_after_fix") : unknown(code)),
          ...(cause instanceof AccountRequestError && cause.httpStatus ? { httpStatus: cause.httpStatus } : {}) };
      }
      return remember(scope, input, inputDigest, redactCredential({ ...result, ownerId: scope.ownerId, operationId: input.operationId, inputDigest }, scope), ledger);
    };
    const promise = execute();
    inFlight.set(key, { inputDigest, promise });
    try { const response = await promise; return scopeCurrent(scope) ? response : unknown("account_changed"); }
    finally { inFlight.delete(key); }
  }
  async function mutate(input, kind, run) {
    if (dryRun || input.dryRun) return prepared();
    if (!stateFile) return failure("state_file_required");
    try {
      const scope = await authenticate();
      if (JSON.stringify(input).includes(scope.token)) return failure("credential_in_arguments");
      return await durable(scope, input, kind, run);
    }
    catch (cause) { return failure(cause instanceof AccountRequestError ? cause.code : "account_request_failed"); }
  }
  function validMutation(args, keys) {
    return contracts && accepts(args, [...keys, "operationId", "dryRun"]) && inputDryRun(args)
      && typeof args.operationId === "string" && OPERATION_ID.test(args.operationId);
  }

  return {
    // 기존 계정 도구와 독립 복사본은 그림 보관소나 캐논 계약을 읽지 않는다.
    ...(illustrations === true ? require("./account-illustration.mjs").createAccountIllustrationHost({
      contracts, stateFile, request, readAccount, mutate, validMutation, assertCurrent, failure, AccountRequestError,
    }) : {}),
    ...(illustrations === true ? {
      getUsage(args = {}) {
        if (!record(args) || args.refreshBenefits !== true) return Promise.resolve(failure("invalid_arguments"));
        // 멤버십 화면과 같은 월 지급·만료 정산이 따를 수 있어 명시적으로 요청한 경우만 조회한다.
        return readAccount(async scope => {
          const detail = await request(scope, "/api/membership/overview");
          const planId = detail?.membership?.planId;
          const { available, reserved } = detail?.wallet?.studioCredits ?? {};
          const remainingToday = detail?.creditCycle?.remainingToday;
          if (typeof planId !== "string" || !SAFE_ID.test(planId)
            || ![available, reserved, remainingToday].every(value => Number.isSafeInteger(value) && value >= 0)) {
            throw new AccountRequestError("invalid_membership_summary");
          }
          return { planId, studioCredits: { available, reserved, remainingToday } };
        }, args, ["refreshBenefits", "dryRun"]);
      },
    } : {}),
    status(args = {}) {
      return readAccount(async scope => ({ account: { id: scope.ownerId }, creditLimit: (await request(scope, "/api/studio-ai/status"))?.creditLimit ?? null }), args, ["dryRun"]);
    },
    listProjects(args = {}) {
      return readAccount(async scope => ({ library: await request(scope, "/api/studio-project-library") }), args, ["dryRun"]);
    },
    listSessions(args = {}) {
      if (!record(args) || (args.limit !== undefined && (!Number.isSafeInteger(args.limit) || args.limit < 1 || args.limit > 100))) return Promise.resolve(failure("invalid_arguments"));
      return readAccount(async scope => {
        const sessions = await request(scope, `${DIRECTOR}?limit=${args.limit ?? 20}`);
        if (!Array.isArray(sessions) || sessions.some(session => session.userId !== scope.ownerId)) throw new AccountRequestError("account_owner_mismatch");
        return { sessions };
      }, args, ["limit", "dryRun"]);
    },
    getSession(args = {}) {
      if (!record(args) || typeof args.sessionId !== "string" || !SAFE_ID.test(args.sessionId)) return Promise.resolve(failure("invalid_arguments"));
      return readAccount(async scope => {
        const bundle = await request(scope, `${DIRECTOR}/${encodeURIComponent(args.sessionId)}`);
        if (bundle?.session?.userId !== scope.ownerId) throw new AccountRequestError("account_owner_mismatch");
        return { bundle };
      }, args, ["sessionId", "dryRun"]);
    },
    getWorld(args = {}) {
      return readAccount(async scope => {
        const parsed = contracts.world.StudioComicWorldSnapshotSchema.safeParse(await request(scope, contracts.world.COMIC_WORLD_SERVER_PATH));
        if (!parsed.success) throw new AccountRequestError("account_response_invalid");
        if (parsed.data.ownerId !== scope.ownerId) throw new AccountRequestError("account_owner_mismatch");
        return { snapshot: parsed.data };
      }, args, ["dryRun"]);
    },
    saveWorld(args = {}) {
      if (!contracts) return Promise.resolve(failure("account_contract_unavailable"));
      if (!validMutation(args, ["expectedOwnerId", "baseRevision", "document"])) return Promise.resolve(failure("invalid_arguments"));
      const parsed = contracts.world.SaveStudioComicWorldSchema.safeParse({ expectedOwnerId: args.expectedOwnerId, baseRevision: args.baseRevision, document: args.document });
      if (!parsed.success) return Promise.resolve(failure("invalid_world_document"));
      return mutate({ ...parsed.data, operationId: args.operationId, dryRun: args.dryRun === true }, "save-world", async scope => {
        if (parsed.data.expectedOwnerId !== scope.ownerId) throw new AccountRequestError("account_owner_mismatch", 403);
        const response = contracts.world.StudioComicWorldSnapshotSchema.safeParse(await request(scope, contracts.world.COMIC_WORLD_SERVER_PATH, { method: "PUT", body: parsed.data }));
        if (!response.success || response.data.ownerId !== scope.ownerId) throw new AccountRequestError("account_response_invalid");
        return { ok: true, execution: { status: "completed", kind: "none", aiExecuted: false },
          persistence: { status: "saved", scope: "account" }, snapshot: { ownerId: response.data.ownerId, revision: response.data.revision, updatedAt: response.data.updatedAt } };
      });
    },
    saveStory(args = {}) {
      if (!contracts) return Promise.resolve(failure("account_contract_unavailable"));
      if (!validMutation(args, ["sessionId", "expectedRevision", "title", "storyText", "language", "artStyleId"])
        || typeof args.sessionId !== "string" || !SAFE_ID.test(args.sessionId)
        || !Number.isSafeInteger(args.expectedRevision) || args.expectedRevision < 0 || args.expectedRevision > 2_147_483_646
        || typeof args.title !== "string" || !contracts.limits.isStudioAiComicDirectorSessionTitle(args.title)
        || typeof args.storyText !== "string" || !args.storyText.trim() || args.storyText.length > 12_000
        || !contracts.languages.STORY_TOOL_LANGUAGES.some(language => language.id === args.language)
        || !contracts.styles.findStudioComicArtStyle(args.artStyleId)) return Promise.resolve(failure("invalid_arguments"));
      return mutate(args, "save-story", async scope => {
        let payload = { entrySource: "short-story", scenes: [] };
        if (args.expectedRevision > 0) {
          const existing = await request(scope, `${DIRECTOR}/${encodeURIComponent(args.sessionId)}`);
          if (existing?.session?.userId !== scope.ownerId) throw new AccountRequestError("account_owner_mismatch", 403);
          if (existing.session.revision !== args.expectedRevision) throw new AccountRequestError("session_revision_conflict", 409);
          if (!record(existing.session.payload)) throw new AccountRequestError("account_response_invalid");
          payload = existing.session.payload;
        }
        payload = { ...payload, storyText: args.storyText, creationSettings: { version: 1, artStyleId: args.artStyleId, dialogueLanguage: args.language } };
        if (!contracts.publication.isStudioAiComicDirectorPayloadWithinLimit(payload)) throw new AccountRequestError("session_payload_too_large", 413);
        const creating = args.expectedRevision === 0;
        const saved = await request(scope, creating ? DIRECTOR : `${DIRECTOR}/${encodeURIComponent(args.sessionId)}`, {
          method: creating ? "POST" : "PATCH", body: { ...(creating ? { id: args.sessionId } : { expectedRevision: args.expectedRevision }), title: args.title, status: "draft", payload },
        });
        if (saved?.userId !== scope.ownerId || saved.id !== args.sessionId || !Number.isSafeInteger(saved.revision)) throw new AccountRequestError("account_response_invalid");
        return { ok: true, execution: { status: "completed", kind: "none", aiExecuted: false },
          persistence: { status: "saved", scope: "account" }, session: { id: saved.id, title: saved.title, revision: saved.revision },
          href: `${ACCOUNT_API_ORIGIN}/studio/compose/${encodeURIComponent(saved.id)}` };
      });
    },
    generate(args = {}) {
      if (!contracts) return Promise.resolve(failure("account_contract_unavailable"));
      if (!validMutation(args, ["system", "user", "maxCredits"])
        || typeof args.system !== "string" || !args.system.trim() || args.system.length > 6000
        || typeof args.user !== "string" || !args.user.trim() || args.user.length > 12000
        || !contracts.credit.isStudioAiCreditLimit(args.maxCredits)) return Promise.resolve(failure("invalid_arguments"));
      const system = sanitizeManuscript(args.system);
      const user = sanitizeManuscript(args.user);
      if (!system || !user) return Promise.resolve(failure("redaction_contract_unavailable"));
      if (system.length > 6000 || user.length > 12000) return Promise.resolve(failure("prompt_limit"));
      const input = { operationId: args.operationId, system, user, maxCredits: args.maxCredits, dryRun: args.dryRun === true };
      return mutate(input, "generate", async scope => {
        const status = await request(scope, "/api/studio-ai/status");
        if (status?.creditLimit?.version !== 1 || status.creditLimit.enforced !== true) throw new AccountRequestError("credit_limit_not_supported");
        const data = await request(scope, "/api/studio-ai/chat", { method: "POST", timeoutMs: 125_000,
          headers: { "Idempotency-Key": input.operationId }, body: { task: "assistant", promptVersion: 1, provider: "auto", allowTrainingProviders: false,
            system: input.system.replaceAll(scope.token, "[세션 값 마스킹됨]"), user: input.user.replaceAll(scope.token, "[세션 값 마스킹됨]"), maxCredits: input.maxCredits } });
        if (typeof data?.content !== "string" || !data.content.trim() || data.content.length > 64_000
          || typeof data.provider !== "string" || !data.provider.trim() || data.provider.length > 160
          || typeof data.model !== "string" || !data.model.trim() || data.model.length > 160) throw new AccountRequestError("account_response_invalid");
        const text = sanitizeManuscript(data.content.replaceAll(scope.token, "[세션 값 마스킹됨]"));
        if (!text) throw new AccountRequestError("account_response_invalid");
        const billing = contracts.credit.isStudioAiCreditBillingReceipt(data.billing) && data.billing.maxCredits === input.maxCredits
          ? data.billing : { status: "unknown", maxCredits: input.maxCredits, chargedCredits: null, retry: "reconciliation_required" };
        return { ok: true, execution: { status: "completed", kind: "account_model", aiExecuted: true, provider: data.provider, model: data.model,
          ...(typeof data.requestId === "string" && data.requestId.length <= 240 ? { requestId: data.requestId } : {}) },
          result: { text }, billing, persistence: { status: "not_requested", scope: "account" } };
      });
    },
  };
}
