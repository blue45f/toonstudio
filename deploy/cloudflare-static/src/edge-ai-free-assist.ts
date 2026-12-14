/**
 * Cloudflare Edge 무과금 AI 보조 오프로드 (`/api/studio/ai/edge-assist` 및
 * 무상태 `/api/studio/ai/creative-assist` 원점 장애 폴백).
 *
 * 보안·비용 가드레일:
 * - Cloudflare Workers AI ₩0 무료 허용 모델(`@cf/google/gemma-4-26b-a4b-it`, `@cf/zai-org/glm-4.7-flash`)만 허용한다.
 * - 유료 모델 전환·과금 폴백은 절대 수행하지 않으며, 한도 초과 시 즉시 `429` fail-closed 응답을 반환한다.
 * - 개인·민감 데이터(`dataClass: "personal" | "sensitive"`)는 엣지 추론을 차단(`403`)하고 기본 PII를 마스킹한다.
 * - 인증/세션 헤더가 있는 요청과 `/api/studio-ai/openai-assist` BYOK·쿼터 레인은 코어 API 권위를 유지한다.
 */
import {
  API_LANES,
  API_LANE_HEADER,
  CORE_BYPASS_CACHE_CONTROL,
  EDGE_CACHE_HEADER,
  EDGE_FALLBACK_HEADER,
  hasAuthOrSessionHeaders,
} from "../edge-api-lane-router.mjs";

export const EDGE_AI_DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const EDGE_AI_ALLOWED_MODELS = Object.freeze([
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/zai-org/glm-4.7-flash",
] as const);

const ALLOWED_MODEL_SET = new Set<string>(EDGE_AI_ALLOWED_MODELS);
const ACCOUNT_ID_PATTERN = /^[0-9a-f]{32}$/iu;
const ALLOWED_MODES = new Set([
  "edge-assist",
  "synopsis-draft",
  "logline-hook",
  "dialogue-polish",
  "episode-beat-plan",
  "cut-direction",
  "title-tagline",
]);
const ALLOWED_PLATFORMS = new Set(["vertical-webtoon", "cuttoon", "page-comic", "general"]);
const MAX_BODY_BYTES = 32_768;
const MAX_INPUT_LENGTH = 6_000;
const EDGE_AI_TIMEOUT_MS = 12_000;
const DEFAULT_DAILY_LIMIT = 300;
const PER_IP_WINDOW_MS = 60_000;
const PER_IP_MAX_REQUESTS = 12;

export interface WorkersAiBinding {
  run(
    model: string,
    input: {
      readonly messages: readonly { role: "system" | "user"; content: string }[];
      readonly max_tokens?: number;
      readonly temperature?: number;
    },
  ): Promise<unknown>;
}

export interface EdgeAiEnv {
  readonly AI?: WorkersAiBinding;
  readonly CLOUDFLARE_ACCOUNT_ID?: string;
  readonly CLOUDFLARE_AI_TOKEN?: string;
  readonly EDGE_AI_MODEL?: string;
  readonly EDGE_AI_DAILY_LIMIT?: string;
}

interface ParsedEdgeAiPayload {
  readonly mode: string;
  readonly inputText: string;
  readonly projectTitle?: string;
  readonly genreOrTone?: string;
  readonly targetPlatform: string;
  readonly dataClass: string;
  readonly requestedModel?: string;
  readonly maxTokens: number;
}

const MODE_SYSTEM_GUIDE: Readonly<Record<string, string>> = {
  "edge-assist": "웹툰 창작자의 아이디어를 간결하고 바로 쓸 수 있는 한국어 초안으로 다듬으세요.",
  "synopsis-draft": "작품의 핵심 갈등과 매력이 드러나는 3문장 웹툰 시놉시스를 작성하세요.",
  "logline-hook": "첫 문장에서 시선을 끄는 한 줄 로그라인과 훅 3가지를 제시하세요.",
  "dialogue-polish": "말풍선 길이에 맞게 리듬감 있고 자연스러운 한국어 대사로 다듬으세요.",
  "episode-beat-plan": "세로 스크롤 웹툰 한 화의 기승전결 5비트 콘티 흐름을 제안하세요.",
  "cut-direction": "감정선과 시선 이동이 살아나는 컷 연출 지시문을 간결하게 정리하세요.",
  "title-tagline": "장르 분위기에 어울리는 작품 제목과 짧은 태그라인 후보 3개를 제안하세요.",
};

function edgeAiJson(
  status: number,
  body: Record<string, unknown>,
  extraHeaders?: Readonly<Record<string, string>>,
): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": CORE_BYPASS_CACHE_CONTROL,
    [API_LANE_HEADER]: API_LANES.EDGE_AI_ASSIST,
    [EDGE_CACHE_HEADER]: "BYPASS",
  });
  if (extraHeaders) {
    for (const [name, value] of Object.entries(extraHeaders)) {
      headers.set(name, value);
    }
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function hasValidRestCredentials(env: EdgeAiEnv): boolean {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  const token = env.CLOUDFLARE_AI_TOKEN?.trim() ?? "";
  return ACCOUNT_ID_PATTERN.test(accountId) && token.length >= 16;
}

export function isEdgeAiConfigured(env: EdgeAiEnv): boolean {
  return Boolean(env.AI && typeof env.AI.run === "function") || hasValidRestCredentials(env);
}

export function isEdgeAiDirectPath(pathname: string): boolean {
  return pathname === "/api/studio/ai/edge-assist"
    || pathname === "/api/studio/ai/edge-assist/status";
}

export function isStatelessCreativeAssistOutageFallbackEligible(
  request: Request,
  pathname: string,
  env: EdgeAiEnv,
): boolean {
  if (request.method.toUpperCase() !== "POST") return false;
  if (pathname !== "/api/studio/ai/creative-assist") return false;
  if (hasAuthOrSessionHeaders(request)) return false;
  return isEdgeAiConfigured(env);
}

function redactBasicPii(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, "[이메일]")
    .replace(/(?:\+?82[-\s]?)?0?1[016789][-\s]?\d{3,4}[-\s]?\d{4}/gu, "[연락처]")
    .replace(/\b\d{6}[-\s]?[1-4]\d{6}\b/gu, "[식별번호]");
}

function parseDailyLimit(raw: string | undefined): number {
  if (!raw || !raw.trim()) return DEFAULT_DAILY_LIMIT;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_DAILY_LIMIT;
  return Math.min(5_000, Math.max(1, parsed));
}

function resolveModel(env: EdgeAiEnv, requestedModel?: string): { model?: string; error?: Response } {
  const candidate = (requestedModel?.trim() || env.EDGE_AI_MODEL?.trim() || EDGE_AI_DEFAULT_MODEL);
  if (!ALLOWED_MODEL_SET.has(candidate)) {
    return {
      error: edgeAiJson(403, {
        error: "EDGE_AI_MODEL_NOT_FREE",
        message: "허용된 무과금 Cloudflare Workers AI 모델만 사용할 수 있습니다.",
        allowedModels: [...EDGE_AI_ALLOWED_MODELS],
      }),
    };
  }
  return { model: candidate };
}

async function parsePayload(
  request: Request,
  preReadText?: string,
): Promise<{ payload?: ParsedEdgeAiPayload; error?: Response }> {
  let rawText = preReadText;
  if (rawText === undefined) {
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return { error: edgeAiJson(413, { error: "PAYLOAD_TOO_LARGE" }) };
    }
    rawText = await request.text();
  }
  if (rawText.length > MAX_BODY_BYTES) {
    return { error: edgeAiJson(413, { error: "PAYLOAD_TOO_LARGE" }) };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return { error: edgeAiJson(400, { error: "INVALID_JSON" }) };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: edgeAiJson(400, { error: "INVALID_INPUT" }) };
  }

  const obj = raw as Record<string, unknown>;
  const dataClass = typeof obj.dataClass === "string" ? obj.dataClass.trim().toLowerCase() : "public";
  if (dataClass === "personal" || dataClass === "sensitive") {
    return {
      error: edgeAiJson(403, {
        error: "EDGE_AI_PRIVACY_BLOCKED",
        message: "개인정보·민감정보 등급 입력은 엣지 공용 추론으로 전송할 수 없습니다.",
      }),
    };
  }

  const rawInput = typeof obj.inputText === "string"
    ? obj.inputText
    : (typeof obj.prompt === "string" ? obj.prompt : "");
  const inputText = rawInput.trim();
  if (inputText.length < 2 || inputText.length > MAX_INPUT_LENGTH) {
    return {
      error: edgeAiJson(400, {
        error: "INVALID_INPUT",
        message: `입력 문장은 2~${MAX_INPUT_LENGTH}자 사이여야 합니다.`,
      }),
    };
  }

  const rawMode = typeof obj.mode === "string" ? obj.mode.trim() : "edge-assist";
  const mode = ALLOWED_MODES.has(rawMode) ? rawMode : "edge-assist";
  const rawPlatform = typeof obj.targetPlatform === "string" ? obj.targetPlatform.trim() : "vertical-webtoon";
  const targetPlatform = ALLOWED_PLATFORMS.has(rawPlatform) ? rawPlatform : "vertical-webtoon";
  const projectTitle = typeof obj.projectTitle === "string" ? obj.projectTitle.trim().slice(0, 120) : undefined;
  const genreOrTone = typeof obj.genreOrTone === "string" ? obj.genreOrTone.trim().slice(0, 80) : undefined;
  const requestedModel = typeof obj.model === "string" ? obj.model : undefined;
  const rawMaxTokens = typeof obj.maxTokens === "number" && Number.isFinite(obj.maxTokens)
    ? Math.floor(obj.maxTokens)
    : 512;
  const maxTokens = Math.min(768, Math.max(64, rawMaxTokens));

  return {
    payload: {
      mode,
      inputText,
      projectTitle: projectTitle || undefined,
      genreOrTone: genreOrTone || undefined,
      targetPlatform,
      dataClass,
      requestedModel,
      maxTokens,
    },
  };
}

function buildMessages(payload: ParsedEdgeAiPayload) {
  const modeGuide = MODE_SYSTEM_GUIDE[payload.mode] ?? MODE_SYSTEM_GUIDE["edge-assist"];
  const contextParts = [`플랫폼: ${payload.targetPlatform}`];
  if (payload.projectTitle) contextParts.push(`작품명: ${redactBasicPii(payload.projectTitle)}`);
  if (payload.genreOrTone) contextParts.push(`장르/톤: ${redactBasicPii(payload.genreOrTone)}`);

  return [
    {
      role: "system" as const,
      content:
        "당신은 ToonStudio 웹툰·만화 창작 보조입니다. "
        + `${modeGuide} 한국어 번역투를 피하고 원고에 바로 쓸 문장으로 답하세요.`,
    },
    {
      role: "user" as const,
      content: `[${contextParts.join(" · ")}]\n\n${redactBasicPii(payload.inputText)}`,
    },
  ];
}

function extractAiResponseText(result: unknown): string | null {
  if (!result || typeof result !== "object") return null;
  const record = result as Record<string, unknown>;
  const rootResult = record.result && typeof record.result === "object"
    ? (record.result as Record<string, unknown>)
    : record;

  if (typeof rootResult.response === "string" && rootResult.response.trim()) {
    return rootResult.response.trim();
  }
  const choices = rootResult.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as Record<string, unknown> | undefined;
    const msg = first?.message as Record<string, unknown> | undefined;
    if (typeof msg?.content === "string" && msg.content.trim()) {
      return msg.content.trim();
    }
  }
  return null;
}

export function createEdgeAiFreeAssistHandler(options: {
  readonly fetch: typeof fetch;
  readonly now?: () => number;
}) {
  const now = options.now ?? (() => Date.now());
  let currentDayKey = "";
  let dailyUsedCount = 0;
  const ipBuckets = new Map<string, { windowStartMs: number; count: number }>();

  function dayKeyFor(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
  }

  function consumeQuota(clientIp: string, dailyLimit: number): {
    allowed: boolean;
    remainingToday: number;
  } {
    const currentMs = now();
    const today = dayKeyFor(currentMs);
    if (today !== currentDayKey) {
      currentDayKey = today;
      dailyUsedCount = 0;
      ipBuckets.clear();
    }

    if (dailyUsedCount >= dailyLimit) {
      return { allowed: false, remainingToday: 0 };
    }

    const bucket = ipBuckets.get(clientIp);
    if (!bucket || currentMs - bucket.windowStartMs >= PER_IP_WINDOW_MS) {
      ipBuckets.set(clientIp, { windowStartMs: currentMs, count: 1 });
    } else if (bucket.count >= PER_IP_MAX_REQUESTS) {
      return { allowed: false, remainingToday: Math.max(0, dailyLimit - dailyUsedCount) };
    } else {
      bucket.count += 1;
    }

    dailyUsedCount += 1;
    return { allowed: true, remainingToday: Math.max(0, dailyLimit - dailyUsedCount) };
  }

  async function runWorkersAi(
    env: EdgeAiEnv,
    model: string,
    payload: ParsedEdgeAiPayload,
    signal?: AbortSignal,
  ): Promise<string> {
    const messages = buildMessages(payload);
    if (env.AI && typeof env.AI.run === "function") {
      const timeoutSignal = AbortSignal.timeout(EDGE_AI_TIMEOUT_MS);
      const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
      const aiPromise = env.AI.run(model, {
        messages,
        max_tokens: payload.maxTokens,
        temperature: 0.4,
      });
      const result = await new Promise<unknown>((resolve, reject) => {
        if (combined.aborted) {
          reject(combined.reason);
          return;
        }
        const onAbort = () => reject(combined.reason);
        combined.addEventListener("abort", onAbort, { once: true });
        aiPromise.then(
          (val) => {
            combined.removeEventListener("abort", onAbort);
            resolve(val);
          },
          (err) => {
            combined.removeEventListener("abort", onAbort);
            reject(err);
          },
        );
      });
      const text = extractAiResponseText(result);
      if (!text) throw new Error("EDGE_AI_EMPTY_OUTPUT");
      return text;
    }

    const accountId = env.CLOUDFLARE_ACCOUNT_ID!.trim();
    const token = env.CLOUDFLARE_AI_TOKEN!.trim();
    const timeoutSignal = AbortSignal.timeout(EDGE_AI_TIMEOUT_MS);
    const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    const response = await options.fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messages,
          max_tokens: payload.maxTokens,
          temperature: 0.4,
        }),
        signal: combined,
      },
    );
    if (!response.ok) {
      try {
        await response.body?.cancel();
      } catch {
        // 응답 정리 실패 무시
      }
      throw new Error(`EDGE_AI_HTTP_${response.status}`);
    }
    const json = await response.json();
    const text = extractAiResponseText(json);
    if (!text) throw new Error("EDGE_AI_EMPTY_OUTPUT");
    return text;
  }

  async function handle(
    request: Request,
    url: URL,
    env: EdgeAiEnv,
    optionsForCall: {
      readonly clientIp: string;
      readonly fallbackReason?: string;
      readonly preReadBodyText?: string;
    },
  ): Promise<Response> {
    const method = request.method.toUpperCase();
    const dailyLimit = parseDailyLimit(env.EDGE_AI_DAILY_LIMIT);
    const modelResolution = resolveModel(env);

    if (method === "GET" && isEdgeAiDirectPath(url.pathname)) {
      if (modelResolution.error) return modelResolution.error;
      const currentDay = dayKeyFor(now());
      const used = currentDay === currentDayKey ? dailyUsedCount : 0;
      return edgeAiJson(200, {
        available: isEdgeAiConfigured(env),
        provider: isEdgeAiConfigured(env) ? "cloudflare-workers-ai" : "unconfigured",
        model: modelResolution.model,
        allowedModels: [...EDGE_AI_ALLOWED_MODELS],
        zeroCostOnly: true,
        dailyLimit,
        remainingQuotaToday: Math.max(0, dailyLimit - used),
      });
    }

    if (method !== "POST") {
      return edgeAiJson(405, { error: "METHOD_NOT_ALLOWED" }, { allow: "GET, POST" });
    }

    if (!isEdgeAiConfigured(env)) {
      return edgeAiJson(503, {
        error: "EDGE_AI_NOT_CONFIGURED",
        message: "Cloudflare Workers AI 바인딩 또는 API 토큰이 설정되지 않았습니다.",
      });
    }

    const parsed = await parsePayload(request, optionsForCall.preReadBodyText);
    if (parsed.error || !parsed.payload) {
      return parsed.error!;
    }

    const activeModel = resolveModel(env, parsed.payload.requestedModel);
    if (activeModel.error || !activeModel.model) {
      return activeModel.error!;
    }

    const quota = consumeQuota(optionsForCall.clientIp, dailyLimit);
    if (!quota.allowed) {
      return edgeAiJson(
        429,
        {
          error: "EDGE_AI_QUOTA_EXCEEDED",
          message: "무료 엣지 AI 일일 또는 분당 요청 한도에 도달했습니다. 유료 폴백 없이 차단됩니다.",
          remainingQuotaToday: quota.remainingToday,
        },
        { "retry-after": "60" },
      );
    }

    try {
      const outputText = await runWorkersAi(
        env,
        activeModel.model,
        parsed.payload,
        request.signal,
      );
      const headers = optionsForCall.fallbackReason
        ? { [EDGE_FALLBACK_HEADER]: "edge-ai-workers" }
        : undefined;
      return edgeAiJson(200, {
        ok: true,
        lane: API_LANES.EDGE_AI_ASSIST,
        provider: "cloudflare-workers-ai",
        model: activeModel.model,
        mode: parsed.payload.mode,
        outputText,
        zeroCostOnly: true,
        remainingQuotaToday: quota.remainingToday,
        ...(optionsForCall.fallbackReason ? { fallbackReason: optionsForCall.fallbackReason } : {}),
      }, headers);
    } catch {
      return edgeAiJson(502, {
        error: "EDGE_AI_UPSTREAM_FAILED",
        message: "Cloudflare Workers AI 응답을 가져오지 못했습니다.",
      });
    }
  }

  return { handle };
}
