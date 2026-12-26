import { OPENROUTER_FREE_REQUEST_OPTIONS } from "@toonstudio/contracts/studio-openrouter-free";

import { assertFreeAiConnection } from "./free-ai-policy";
import { resetStudioAiStatusCircuit } from "./studio-ai-status-circuit";
import { UserAiTransportError } from "./user-ai-transport-error";

import type {
  UserAiCapability,
  UserAiConnection,
} from "./user-ai-types";

export const FREE_AI_RUNTIME_BUDGET_STORAGE_KEY = "toonstudio:user-ai:runtime-budget:v1";

/**
 * These are ToonStudio's own conservative safety caps, not provider-advertised quotas.
 * The provider account must still have billing disabled; this guard deliberately fails closed.
 */
export const MANAGED_FREE_DAILY_REQUEST_LIMIT = 25;
export const MANAGED_FREE_DAILY_RESERVED_TOKEN_LIMIT = 64_000;
export const MANAGED_FREE_MAX_OUTPUT_TOKENS = 1_024;
export const MANAGED_FREE_MAX_REQUEST_BYTES = 256 * 1024;
export const MANAGED_FREE_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

/**
 * 하루 경계는 서버(`utcUsageDay`)와 같은 UTC 자정이다. 한국 시간(UTC+9, 서머타임 없음)으로는
 * 오전 9시이므로 사용자 문구에 "한국 시간 자정"이라고 쓰지 않는다.
 */
const DAILY_RESET_NOTICE = "다음 UTC 자정(한국 시간 오전 9시)";

const FIRST_RATE_LIMIT_COOLDOWN_MS = 15 * 60 * 1_000;
const AUTH_FAILURE_COOLDOWN_MS = 10 * 60 * 1_000;
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1_000;
const BUDGET_LOCK_NAME = "toonstudio:user-ai:runtime-budget";
const MAX_LEDGER_ENTRIES = 64;
const LEDGER_KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,220}$/u;
const KEY_TAG_PATTERN = /^[0-9a-f]{8}$/u;

type FreeAiBlockReason =
  | "daily-request-budget"
  | "daily-token-budget"
  | "rate-limit"
  | "payment-required"
  | "authentication";

export class FreeAiRuntimeBudgetError extends Error {
  readonly code = "free-quota-exhausted" as const;

  constructor(message: string) {
    super(message);
    this.name = "FreeAiRuntimeBudgetError";
  }
}

interface FreeAiBudgetEntry {
  day: string;
  requests: number;
  reservedTokens: number;
  quotaFailures: number;
  blockedReason: FreeAiBlockReason | null;
  /** null means either unblocked or manually blocked when blockedReason is payment-required. */
  blockedUntil: number | null;
  updatedAt: number;
  /** 이 기록을 쌓은 키의 짧은 표식(`keyTagOf`). 칸 이름에도 들어 있다. 표식이 없으면 칸 이름에 표식을 넣기 전의 옛 기록이다. */
  keyTag?: string;
}

interface FreeAiBudgetLedger {
  version: 1;
  entries: Record<string, FreeAiBudgetEntry>;
}

export interface FreeAiRuntimeBudgetSnapshot {
  guarded: boolean;
  requests: number;
  requestLimit: number | null;
  reservedTokens: number;
  reservedTokenLimit: number | null;
  remainingRequests: number | null;
  remainingReservedTokens: number | null;
  blockedReason: FreeAiBlockReason | null;
  blockedUntil: number | null;
  resetsAt: number | null;
}

export interface GuardedFreeAiRequest {
  body: unknown;
  guarded: boolean;
  reservedTokens: number;
  maxOutputTokens: number | null;
}

const EMPTY_LEDGER: FreeAiBudgetLedger = { version: 1, entries: {} };
let memoryLedger: FreeAiBudgetLedger = structuredClone(EMPTY_LEDGER);

function isManagedFreeConnection(connection: UserAiConnection): boolean {
  return connection.costPolicy === "provider-free-tier"
    || connection.costPolicy === "openrouter-free";
}

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function nextUtcDay(now: number): number {
  const date = new Date(now);
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
  );
}

function finiteNonNegative(value: unknown, maximum = Number.MAX_SAFE_INTEGER): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(Math.floor(value), maximum)
    : 0;
}

function cleanBlockReason(value: unknown): FreeAiBlockReason | null {
  return value === "daily-request-budget"
    || value === "daily-token-budget"
    || value === "rate-limit"
    || value === "payment-required"
    || value === "authentication"
    ? value
    : null;
}

function cleanEntry(value: unknown): FreeAiBudgetEntry | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  if (typeof source.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(source.day)) {
    return null;
  }
  const blockedReason = cleanBlockReason(source.blockedReason);
  const blockedUntil = source.blockedUntil === null
    ? null
    : finiteNonNegative(source.blockedUntil, 9_999_999_999_999);
  return {
    day: source.day,
    requests: finiteNonNegative(source.requests, MANAGED_FREE_DAILY_REQUEST_LIMIT),
    reservedTokens: finiteNonNegative(
      source.reservedTokens,
      MANAGED_FREE_DAILY_RESERVED_TOKEN_LIMIT,
    ),
    quotaFailures: finiteNonNegative(source.quotaFailures, 10),
    blockedReason,
    blockedUntil: blockedReason ? blockedUntil : null,
    updatedAt: finiteNonNegative(source.updatedAt, 9_999_999_999_999),
    ...(typeof source.keyTag === "string" && KEY_TAG_PATTERN.test(source.keyTag) ? { keyTag: source.keyTag } : {}),
  };
}

function cleanLedger(value: unknown): FreeAiBudgetLedger {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return structuredClone(EMPTY_LEDGER);
  }
  const source = value as Record<string, unknown>;
  if (source.version !== 1 || !source.entries || typeof source.entries !== "object") {
    return structuredClone(EMPTY_LEDGER);
  }
  const entries: Array<[string, FreeAiBudgetEntry]> = [];
  for (const [key, entry] of Object.entries(source.entries as Record<string, unknown>)) {
    if (!LEDGER_KEY_PATTERN.test(key)) continue;
    const cleaned = cleanEntry(entry);
    if (cleaned) entries.push([key, cleaned]);
  }
  return { version: 1, entries: Object.fromEntries(keptLedgerEntries(entries)) };
}

/**
 * 기록이 상한을 넘으면 아직 쓰이는 기록을 남긴다. 먼저 지난 날짜의 기록(결제 잠금 제외)을 버리고, 그래도 많으면 오래 쓰지
 * 않은 기록부터 버린다. 방금 쓴 기록을 버리면 그 경로의 하루 한도가 걸리지 않으므로(fail-open) 들어온 순서로 자르지 않는다.
 */
function keptLedgerEntries(entries: Array<[string, FreeAiBudgetEntry]>): Array<[string, FreeAiBudgetEntry]> {
  if (entries.length <= MAX_LEDGER_ENTRIES) return entries;
  const today = utcDay(entries.reduce((latest, [, entry]) => Math.max(latest, entry.updatedAt), 0));
  const live = (entry: FreeAiBudgetEntry) => entry.day === today
    || (entry.blockedReason === "payment-required" && entry.keyTag !== undefined);
  return [...entries]
    .sort(([, left], [, right]) => Number(live(right)) - Number(live(left)) || right.updatedAt - left.updatedAt)
    .slice(0, MAX_LEDGER_ENTRIES);
}

function browserStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === "undefined"
      ? null
      : globalThis.localStorage;
  } catch {
    return null;
  }
}

function readLedger(): FreeAiBudgetLedger {
  const storage = browserStorage();
  if (!storage) return structuredClone(memoryLedger);
  try {
    const raw = storage.getItem(FREE_AI_RUNTIME_BUDGET_STORAGE_KEY);
    const ledger = raw ? cleanLedger(JSON.parse(raw) as unknown) : structuredClone(EMPTY_LEDGER);
    memoryLedger = structuredClone(ledger);
    return ledger;
  } catch {
    return structuredClone(memoryLedger);
  }
}

function writeLedger(ledger: FreeAiBudgetLedger): void {
  const cleaned = cleanLedger(ledger);
  memoryLedger = structuredClone(cleaned);
  try {
    browserStorage()?.setItem(
      FREE_AI_RUNTIME_BUDGET_STORAGE_KEY,
      JSON.stringify(cleaned),
    );
  } catch {
    // The in-memory guard remains active when persistent storage is unavailable.
  }
}

/**
 * 기록 칸. 주소·실제 모델 이름·키 표식으로 정한다. 연결·모델·키의 자리 ID(`quick-groq:text-1:key-1` 같은 경로 ID)는
 * 등록 순서로 정해져, 새로 고친 뒤 다른 키가 같은 ID를 받거나 같은 키가 다른 자리로 갈 수 있으므로 칸 이름에 넣지 않는다.
 * 그래서 탭마다 다른 키를 붙여도 서로의 기록을 덮어쓰지 않고, 같은 키는 어느 자리에 다시 붙여도 오늘 기록을 이어 쓴다.
 */
interface LedgerScope {
  readonly key: string;
  /** 칸 이름에 키 표식을 넣기 전의 칸(`주소:경로 ID`). 그 기록을 어떻게 이어 받는지는 `legacyEntry`가 정한다. */
  readonly legacyKey: string;
  readonly keyTag: string;
}

function ledgerScope(connection: UserAiConnection): LedgerScope {
  let host = "managed-provider";
  try {
    host = new URL(connection.baseUrl).hostname.toLowerCase();
  } catch {
    // The free-connection policy validates the URL before this guard runs.
  }
  const routeId = "routeId" in connection && typeof connection.routeId === "string"
    ? connection.routeId
    : connection.id;
  const keyTag = keyTagOf(connection);
  // 모델 이름의 "/"·":" 등은 칸 이름에 쓸 수 없어 바꾼다. 겹치는 이름은 한도를 함께 쓸 뿐이라 더 엄격한 쪽이다.
  const model = connection.textModel.replace(/[^A-Za-z0-9_.-]/gu, "_");
  return {
    // 표식이 잘리지 않게 앞부분만 자른다(211 + 1 + 8 = 220자).
    key: `${`${host}:${model}`.slice(0, 211)}:${keyTag}`,
    legacyKey: `${host}:${routeId}`.slice(0, 220),
    keyTag,
  };
}

/**
 * 키를 구별하는 짧은 표식. 키를 되살릴 수 없는 32비트 FNV-1a 해시이고, 키 값 자체는 저장하지 않는다. 다른 키가 같은
 * 표식을 얻는 드문 경우에는 두 키가 한도를 함께 쓸 뿐이다(더 엄격한 쪽).
 */
function keyTagOf(connection: UserAiConnection): string {
  const text = `${connection.baseUrl}\n${connection.apiKey}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** 경로가 쓰는 기록 칸 이름. 같은 칸을 쓰는 경로(같은 주소·모델·키)를 한 번만 셀 때 쓴다. 키 값은 들어 있지 않다. */
export function freeAiRuntimeBudgetEntryId(connection: UserAiConnection): string {
  return ledgerScope(connection).key;
}

function freshEntry(now: number, keyTag: string): FreeAiBudgetEntry {
  return {
    day: utcDay(now),
    requests: 0,
    reservedTokens: 0,
    quotaFailures: 0,
    blockedReason: null,
    blockedUntil: null,
    updatedAt: now,
    keyTag,
  };
}

/**
 * 칸 이름에 표식을 넣기 전의 옛 칸 기록. 표식이 같은 키의 것이면 그대로 쓰고, 다른 키의 것이면 쓰지 않는다. 표식이 없는
 * 기록(그 전 버전)은 어느 키의 것인지 알 수 없다: 오늘 횟수·토큰은 하루 한도를 지키려고 이어 받고, 키에 묶인 잠금
 * (결제·인증·속도 제한)은 다른 키에 걸리지 않게 버린다. 같은 키였다면 다음 402·401·429 응답이 표식과 함께 다시 잠근다.
 */
function legacyEntry(ledger: FreeAiBudgetLedger, scope: LedgerScope): FreeAiBudgetEntry | undefined {
  const entry = ledger.entries[scope.legacyKey];
  if (!entry || scope.legacyKey === scope.key) return undefined;
  if (entry.keyTag !== undefined) return entry.keyTag === scope.keyTag ? entry : undefined;
  const keyBound = entry.blockedReason === "payment-required"
    || entry.blockedReason === "authentication"
    || entry.blockedReason === "rate-limit";
  return keyBound ? { ...entry, quotaFailures: 0, blockedReason: null, blockedUntil: null } : entry;
}

function currentEntry(
  ledger: FreeAiBudgetLedger,
  scope: LedgerScope,
  now: number,
): FreeAiBudgetEntry {
  const existing = ledger.entries[scope.key] ?? legacyEntry(ledger, scope);
  if (!existing || (existing.keyTag !== undefined && existing.keyTag !== scope.keyTag)) {
    return freshEntry(now, scope.keyTag);
  }
  if (existing.day === utcDay(now)) return { ...existing, keyTag: scope.keyTag };

  // A provider asking for payment remains blocked until the user explicitly resets it.
  if (existing.blockedReason === "payment-required") {
    return {
      ...freshEntry(now, scope.keyTag),
      blockedReason: "payment-required",
      blockedUntil: null,
    };
  }
  return freshEntry(now, scope.keyTag);
}

interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode: "exclusive" },
    callback: () => T | Promise<T>,
  ): Promise<T>;
}

async function withBudgetLock<T>(callback: () => T | Promise<T>): Promise<T> {
  const locks = typeof globalThis.navigator === "undefined"
    ? undefined
    : (globalThis.navigator as unknown as { locks?: LockManagerLike }).locks;
  return locks
    ? locks.request(BUDGET_LOCK_NAME, { mode: "exclusive" }, async () => await callback())
    : callback();
}

function positiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : null;
}

// 검색 도구·대체 모델·첨부 파일 등이 유료 작업을 켤 수 있어 텍스트 채팅에 필요한 값만 보낸다.
const OPENROUTER_TEXT_FIELDS = new Set([
  "temperature", "top_p", "stop", "seed", "frequency_penalty", "presence_penalty", "response_format",
  "max_tokens", "max_completion_tokens", "reasoning_effort", "n", "best_of", "logprobs", "store",
]);

function openRouterFreeTextBody(body: Record<string, unknown>): Record<string, unknown> {
  if (body.tools || body.web_search_options || body.modalities || body.audio) {
    throw new Error("OpenRouter 무료 요청은 검색, 도구, 미디어 출력을 지원하지 않아요.");
  }
  if (!Array.isArray(body.messages)) throw new Error("OpenRouter 무료 요청에는 텍스트 메시지가 필요해요.");
  const messages = body.messages.map((message: unknown) => {
    if (typeof message === "object" && message !== null && "role" in message && "content" in message) {
      const { role, content } = message;
      if (typeof content === "string") return { role, content };
      if (Array.isArray(content) && content.every((part: unknown) =>
        typeof part === "object" && part !== null && "type" in part && part.type === "text"
        && "text" in part && typeof part.text === "string")) {
        return { role, content: content.map((part: { text: string }) => ({ type: "text", text: part.text })) };
      }
    }
    throw new Error("OpenRouter 무료 요청은 텍스트 메시지만 지원해요.");
  });
  const parameters = Object.fromEntries(Object.entries(body).filter(([field]) => OPENROUTER_TEXT_FIELDS.has(field)));
  return { ...parameters, messages, ...OPENROUTER_FREE_REQUEST_OPTIONS };
}

function prepareManagedBody(
  connection: UserAiConnection,
  body: unknown,
): { body: unknown; reservedTokens: number; maxOutputTokens: number } {
  if (
    typeof FormData !== "undefined"
    && body instanceof FormData
  ) {
    throw new Error("자동 무료 텍스트 경로에는 파일·이미지 폼 요청을 전송하지 않아요. 이미지용 클라우드 BYOK 경로를 구성하세요.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("외부 무료 티어 텍스트 요청은 JSON 객체 형식이어야 해요.");
  }

  const fields = body as Record<string, unknown>;
  if (fields.stream === true) {
    throw new Error("무료량 보호를 위해 외부 무료 티어의 스트리밍 응답을 사용하지 않아요.");
  }

  const request = connection.costPolicy === "openrouter-free" ? openRouterFreeTextBody(fields) : { ...fields };
  // Never trust a caller-provided model for a managed endpoint.
  request.model = connection.textModel;
  if ("n" in request) request.n = 1;
  if ("best_of" in request) request.best_of = 1;
  if ("logprobs" in request) request.logprobs = false;
  if ("top_logprobs" in request) delete request.top_logprobs;
  if ("store" in request) request.store = false;

  const completionField = "max_completion_tokens" in request
    ? "max_completion_tokens"
    : "max_tokens";
  const requestedOutput = positiveInteger(request[completionField])
    ?? positiveInteger(request.max_tokens)
    ?? MANAGED_FREE_MAX_OUTPUT_TOKENS;
  const maxOutputTokens = Math.min(
    requestedOutput,
    MANAGED_FREE_MAX_OUTPUT_TOKENS,
  );
  delete request.max_tokens;
  delete request.max_completion_tokens;
  request[completionField] = maxOutputTokens;

  let serialized: string;
  try {
    serialized = JSON.stringify(request);
  } catch (error) {
    throw new Error("무료 AI 요청 본문을 안전하게 직렬화할 수 없어요.", { cause: error });
  }
  const bytes = new TextEncoder().encode(serialized).byteLength;
  if (bytes > MANAGED_FREE_MAX_REQUEST_BYTES) {
    throw new Error("외부 무료 티어 요청이 256KiB 안전 한도를 초과했어요. 작업을 나누거나 명시적 클라우드 BYOK 경로를 사용하세요.");
  }

  // UTF-8 bytes / 2 intentionally over-reserves for many Latin prompts and is
  // conservative for Korean text. The ledger stores counts only, never prompts.
  const estimatedInputTokens = Math.max(1, Math.ceil(bytes / 2));
  return {
    body: request,
    reservedTokens: estimatedInputTokens + maxOutputTokens,
    maxOutputTokens,
  };
}

function blockMessage(entry: FreeAiBudgetEntry, now: number): string | null {
  if (entry.blockedReason === "payment-required") {
    return "제공자가 결제를 요구해 이 연결을 잠갔어요. 결제 없는 무료 계정인지 확인한 뒤 연결을 삭제하고 다시 등록하세요.";
  }
  if (!entry.blockedReason || entry.blockedUntil === null || entry.blockedUntil <= now) {
    return null;
  }
  const reset = new Date(entry.blockedUntil).toLocaleString("ko-KR");
  if (entry.blockedReason === "authentication") {
    return `인증 오류가 반복되지 않도록 ${reset}까지 무료 AI 연결을 일시 중지했어요.`;
  }
  if (entry.blockedReason === "rate-limit") {
    return `공급자 무료 한도 또는 속도 제한으로 ${reset}까지 요청을 중지했어요. 유료 모델로 전환하지 않아요.`;
  }
  return `앱의 무료 사용 안전 한도에 도달해 ${reset}까지 요청을 중지했어요. 유료 모델로 전환하지 않아요.`;
}

function assertManagedEndpoint(
  connection: UserAiConnection,
  path: string,
  method: string,
  body: unknown,
): void {
  const metadata = path === "/models" || (connection.costPolicy === "openrouter-free" && path === "/key");
  if (method === "GET" && metadata && body === undefined) return;
  if (method === "POST" && path === "/chat/completions" && body !== undefined) return;
  throw new Error("자동 무료 텍스트 경로는 GET /models와 POST /chat/completions만 허용해요. 다른 작업은 기능별 클라우드 BYOK 경로를 사용하세요.");
}

export async function guardFreeAiRuntimeRequest(
  connection: UserAiConnection,
  capability: UserAiCapability,
  path: string,
  method: string,
  body: unknown,
  now = Date.now(),
): Promise<GuardedFreeAiRequest> {
  if (!isManagedFreeConnection(connection)) {
    return {
      body,
      guarded: false,
      reservedTokens: 0,
      maxOutputTokens: null,
    };
  }
  if (capability !== "text") {
    throw new Error("자동 무료 경로는 텍스트 요청만 허용해요. 이미지, 영상, 3D는 기능별 클라우드 BYOK 경로를 사용하세요.");
  }

  const normalizedMethod = method.toUpperCase();
  assertManagedEndpoint(connection, path, normalizedMethod, body);
  if (connection.costPolicy === "openrouter-free" && body !== undefined) assertFreeAiConnection(connection, capability);
  const prepared = body === undefined
    ? { body, reservedTokens: 0, maxOutputTokens: 0 }
    : prepareManagedBody(connection, body);

  return reserveManagedFreeBudget(connection, prepared, now);
}

/** Native Gemini 호출도 동일한 일일 원장을 사용한다. 공급자 토큰의 정확한 계측값은 아니다.
 * 인라인 이미지의 Base64 전송 문자열은 토큰 수가 아니므로 이미지당 별도 보수적 예약량을 더한다.
 * 호출자는 기존 Native 본문·응답 크기와 출력 토큰 제한을 계속 적용해야 한다.
 */
export async function reserveGeminiNativeFreeAiRequest(
  connection: UserAiConnection,
  body: unknown,
  maxOutputTokens: number,
  now = Date.now(),
): Promise<void> {
  if (connection.costPolicy !== "provider-free-tier") return;
  const url = new URL(connection.baseUrl);
  if (url.protocol !== "https:" || url.hostname !== "generativelanguage.googleapis.com"
      || url.port || url.username || url.password || url.search || url.hash) {
    throw new Error("Gemini 공식 HTTPS 연결만 무료 Native 요청을 예약할 수 있어요.");
  }
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens <= 0
      || maxOutputTokens > MANAGED_FREE_MAX_OUTPUT_TOKENS) {
    throw new Error("무료 Gemini 출력 토큰 상한을 확인해 주세요.");
  }
  let imageTokens = 0;
  const textBody = JSON.stringify(body, (key, value: unknown) => {
    if (key === "inlineData" && value && typeof value === "object" && "data" in value && typeof value.data === "string") {
      // 1280px 비전 이미지용 앱 자체 안전 예약. 이미지 크기는 기존 Native 본문 제한으로 검증한다.
      imageTokens += 4096;
      return { ...value, data: "" };
    }
    return value;
  });
  const estimatedInputTokens = Math.max(1, Math.ceil(new TextEncoder().encode(textBody).byteLength / 2)) + imageTokens;
  await reserveManagedFreeBudget(connection, { body, reservedTokens: estimatedInputTokens + maxOutputTokens, maxOutputTokens }, now);
}

function reserveManagedFreeBudget(
  connection: UserAiConnection,
  prepared: { body: unknown; reservedTokens: number; maxOutputTokens: number },
  now: number,
): Promise<GuardedFreeAiRequest> {
  return withBudgetLock(() => {
    const ledger = readLedger();
    const scope = ledgerScope(connection);
    const entry = currentEntry(ledger, scope, now);
    const blocked = blockMessage(entry, now);
    if (blocked) {
      // 최근 인증 오류로 쉬는 연결은 요청을 보내지 않았으므로, 인증 거절과 같은 종류로 알려 다음 키·ToonStudio AI로 넘기게 한다.
      if (entry.blockedReason === "authentication") throw new UserAiTransportError("authentication", blocked);
      throw new FreeAiRuntimeBudgetError(blocked);
    }
    if (entry.blockedUntil !== null && entry.blockedUntil <= now) {
      entry.blockedReason = null;
      entry.blockedUntil = null;
    }

    if (entry.requests + 1 > MANAGED_FREE_DAILY_REQUEST_LIMIT) {
      entry.blockedReason = "daily-request-budget";
      entry.blockedUntil = nextUtcDay(now);
      entry.updatedAt = now;
      ledger.entries[scope.key] = entry;
      writeLedger(ledger);
      throw new FreeAiRuntimeBudgetError(`오늘의 앱 무료 요청 안전 한도에 도달했어요. ${DAILY_RESET_NOTICE}까지 차단하며 유료 모델로 전환하지 않아요.`);
    }
    if (
      entry.reservedTokens + prepared.reservedTokens
      > MANAGED_FREE_DAILY_RESERVED_TOKEN_LIMIT
    ) {
      entry.blockedReason = "daily-token-budget";
      entry.blockedUntil = nextUtcDay(now);
      entry.updatedAt = now;
      ledger.entries[scope.key] = entry;
      writeLedger(ledger);
      throw new FreeAiRuntimeBudgetError(`오늘의 앱 무료 토큰 예약 한도에 도달했어요. ${DAILY_RESET_NOTICE}까지 차단하며 유료 모델로 전환하지 않아요.`);
    }

    entry.requests += 1;
    entry.reservedTokens += prepared.reservedTokens;
    entry.updatedAt = now;
    ledger.entries[scope.key] = entry;
    writeLedger(ledger);
    return {
      body: prepared.body,
      guarded: true,
      reservedTokens: prepared.reservedTokens,
      maxOutputTokens: prepared.maxOutputTokens,
    };
  });
}

function retryAfterUntil(headers: Headers, now: number): number | null {
  const value = headers.get("retry-after")?.trim();
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return now + Math.min(seconds * 1_000, MAX_RETRY_AFTER_MS);
  }
  const date = Date.parse(value);
  return Number.isFinite(date)
    ? Math.min(Math.max(date, now), now + MAX_RETRY_AFTER_MS)
    : null;
}

export async function recordFreeAiRuntimeResponse(
  connection: UserAiConnection,
  status: number,
  headers: Headers,
  now = Date.now(),
): Promise<void> {
  if (!isManagedFreeConnection(connection)) return;
  try {
    await withBudgetLock(() => {
      const ledger = readLedger();
      const scope = ledgerScope(connection);
      const entry = currentEntry(ledger, scope, now);

      if (status === 402) {
        entry.blockedReason = "payment-required";
        entry.blockedUntil = null;
      } else if (status === 429) {
        entry.quotaFailures += 1;
        entry.blockedReason = "rate-limit";
        entry.blockedUntil = entry.quotaFailures >= 2
          ? nextUtcDay(now)
          : Math.max(
            now + FIRST_RATE_LIMIT_COOLDOWN_MS,
            retryAfterUntil(headers, now) ?? 0,
          );
      } else if (status === 401 || status === 403) {
        entry.blockedReason = "authentication";
        entry.blockedUntil = now + AUTH_FAILURE_COOLDOWN_MS;
      } else if (status >= 200 && status < 400) {
        entry.quotaFailures = 0;
        if (
          entry.blockedReason === "rate-limit"
          || entry.blockedReason === "authentication"
        ) {
          entry.blockedReason = null;
          entry.blockedUntil = null;
        }
      }

      entry.updatedAt = now;
      ledger.entries[scope.key] = entry;
      writeLedger(ledger);
    });
  } catch {
    // A response must never be replaced by bookkeeping failure. The reservation
    // was already made before network I/O and remains the conservative fallback.
  }
}

export function getFreeAiRuntimeBudgetSnapshot(
  connection: UserAiConnection,
  now = Date.now(),
): FreeAiRuntimeBudgetSnapshot {
  if (!isManagedFreeConnection(connection)) {
    return {
      guarded: false,
      requests: 0,
      requestLimit: null,
      reservedTokens: 0,
      reservedTokenLimit: null,
      remainingRequests: null,
      remainingReservedTokens: null,
      blockedReason: null,
      blockedUntil: null,
      resetsAt: null,
    };
  }
  const ledger = readLedger();
  const entry = currentEntry(ledger, ledgerScope(connection), now);
  if (
    entry.blockedReason !== "payment-required"
    && entry.blockedUntil !== null
    && entry.blockedUntil <= now
  ) {
    entry.blockedReason = null;
    entry.blockedUntil = null;
  }
  return {
    guarded: true,
    requests: entry.requests,
    requestLimit: MANAGED_FREE_DAILY_REQUEST_LIMIT,
    reservedTokens: entry.reservedTokens,
    reservedTokenLimit: MANAGED_FREE_DAILY_RESERVED_TOKEN_LIMIT,
    remainingRequests: Math.max(0, MANAGED_FREE_DAILY_REQUEST_LIMIT - entry.requests),
    remainingReservedTokens: Math.max(
      0,
      MANAGED_FREE_DAILY_RESERVED_TOKEN_LIMIT - entry.reservedTokens,
    ),
    blockedReason: entry.blockedReason,
    blockedUntil: entry.blockedUntil,
    resetsAt: nextUtcDay(now),
  };
}

/**
 * 사용자가 지웠거나 키 값·주소를 바꾼 경로의 사용량·잠금 기록을 지운다. 결제 잠금 안내("연결을 삭제하고 다시 등록하세요")가
 * 이 동작에 기댄다. 남은 경로(`kept`, 호출 쪽이 실제로 요청을 보낼 수 있는 경로만 넘긴다) 가운데 이 기록을 쓰는 무료 경로가
 * 같은 칸(같은 주소·모델·키)을 쓰면 그 키는 아직 쓰이므로 기록을 남긴다.
 */
export function forgetFreeAiRuntimeRoutes(
  routes: readonly UserAiConnection[],
  kept: readonly UserAiConnection[] = [],
): void {
  if (routes.length === 0) return;
  const keptKeys = new Set(kept.filter(isManagedFreeConnection).map((route) => ledgerScope(route).key));
  const ledger = readLedger();
  let changed = false;
  for (const route of routes) {
    const scope = ledgerScope(route);
    if (keptKeys.has(scope.key)) continue;
    changed = forgetScope(ledger, scope) || changed;
  }
  if (changed) writeLedger(ledger);
}

function forgetScope(ledger: FreeAiBudgetLedger, scope: LedgerScope): boolean {
  let changed = false;
  for (const key of [scope.key, scope.legacyKey]) {
    if (key in ledger.entries) {
      delete ledger.entries[key];
      changed = true;
    }
  }
  return changed;
}

export function resetFreeAiRuntimeBudget(connection?: UserAiConnection): void {
  resetStudioAiStatusCircuit();
  const ledger = readLedger();
  if (connection) {
    forgetScope(ledger, ledgerScope(connection));
    writeLedger(ledger);
    return;
  }
  memoryLedger = structuredClone(EMPTY_LEDGER);
  try {
    browserStorage()?.removeItem(FREE_AI_RUNTIME_BUDGET_STORAGE_KEY);
  } catch {
    // The in-memory ledger was already cleared.
  }
}
