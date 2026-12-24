// 어떤 요청이 생성형 AI로 가는지 가리는 표. `generative-ai-request-guard.ts`가 요청마다 묻는다.
//
// 종류는 껐을 때 이미 보낸 요청을 어떻게 할지를 정한다.
// - answer: 답을 그 자리에서 받는다. 끄는 순간 취소한다.
// - submission: 돈이 드는 작업을 접수한다. 끊으면 접수됐는지 알 수 없게 되므로 보내던 것은 끝까지 둔다.
//
// 서버의 AI 접두사 아래에 쓰기 길을 더하면 아래 표에도 적는다. 적지 않은 길은 꺼졌을 때 막히고,
// `tests/generative-ai-request-coverage.test.ts`가 실패한다.

export type GenerativeRequestKind = "answer" | "submission";
export interface GenerativeRequest {
  readonly kind: GenerativeRequestKind;
  /** 우리 서버로 가는 요청인지. 거절하는 모양이 다르다. */
  readonly api: boolean;
}

/** 이 아래의 쓰기 길은 표에 «open»으로 적힌 것만 꺼져 있을 때 지나간다. */
export const GENERATIVE_API_PREFIXES = ["/studio-ai", "/studio/ai", "/studio-music", "/creator-intelligence"] as const;

/** 우리 서버의 쓰기 길. 주소의 `:이름`은 한 칸을 뜻한다. */
export const GENERATIVE_API_ROUTES: Readonly<Record<GenerativeRequestKind | "open", readonly string[]>> = {
  answer: [
    "POST /studio-ai/chat",
    "POST /studio-ai/chat/stream",
    "POST /studio-ai/messages",
    "POST /studio-ai/images",
    "POST /studio-ai/openai-assist",
    "POST /studio-ai/openai-assist/approved-dialogue-review",
    "POST /studio-ai/scenario-node/synopsis-assist",
    "POST /studio-ai/scenario-node/chat-edit",
    "POST /studio-ai/scenario-node/writer-batch",
    "POST /studio-ai/scenario-node/conti-batch",
    "POST /studio-ai/scenario-node/retake",
    "POST /studio/ai/creative-assist",
    "POST /studio-music/generate",
    "POST /creator-intelligence/voice/synthesize",
    "POST /creator-intelligence/voice/stream",
    "POST /creator-intelligence/sfx/generate",
    "POST /creator-intelligence/translate",
    "POST /creator-intelligence/custom-voices/:id/convert",
    "POST /creator-intelligence/custom-voices/:id/synthesize",
    "POST /creator/assets/generate",
    "POST /creator/marketplace/resources/recommendations",
    "POST /customer-support/ai-chat",
    "POST /support/conversations/:id/retry",
  ],
  submission: [
    "POST /studio-ai/layered-stage/region-generate",
    "POST /studio-ai/layered-stage/character-sheet",
    "POST /studio-ai/motion/requests",
    "POST /studio-ai/motion/uploads/:kind",
    "POST /studio-ai/media/jobs",
    "POST /studio-ai/3d/jobs",
    "POST /studio-ai/scenario-node/upload-comfy-input",
    "POST /studio-ai/scenario-node/dispatch-comfy",
    "POST /studio-ai/inference/uploads",
    "PUT /studio-ai/inference/uploads/:id/chunks/:index",
    "POST /studio-ai/inference/uploads/cleanup",
    "POST /studio-ai/inference/uploads/:id/complete",
    "POST /studio-ai/inference/jobs",
    "POST /creator-intelligence/mesh/jobs",
    // 목소리 등록은 화면이 끊겨도 서버가 끝까지 등록하고 값을 매긴다.
    "POST /creator-intelligence/custom-voices",
  ],
  open: [
    // 원고와 작업 기록 저장
    "POST /studio-ai/comic-director/sessions",
    "PATCH /studio-ai/comic-director/sessions/:id",
    "POST /studio-ai/comic-director/sessions/:id/visual-bible",
    "POST /studio-ai/comic-director/sessions/:id/jobs",
    "PATCH /studio-ai/comic-director/sessions/:id/jobs/:jobId",
    "POST /studio-ai/comic-director/sessions/:id/artifacts",
    "POST /studio-ai/comic-director/sessions/:id/approval",
    "PUT /studio-ai/scenario-node/projects/:id",
    "POST /studio-ai/scenario-node/parse",
    // 이미 접수한 작업의 확인, 내려받기, 취소
    "POST /studio-ai/motion/artifacts/:id",
    "POST /studio-ai/3d/jobs/:id/advance",
    "POST /studio-ai/3d/jobs/:id/cancel",
    "POST /studio-ai/media/jobs/:id/cancel",
    "POST /studio-ai/inference/jobs/:id/cancel",
    "POST /creator-intelligence/custom-voices/:id/refresh",
    // 만들지 않고 계산하거나 검사만 하는 길
    "POST /studio-ai/3d/smart-broker/plan-route",
    "POST /studio-ai/3d/smart-broker/plan-cross-mcp",
    "POST /studio-ai/3d/rights-bom/attest",
    "POST /studio-ai/3d/rights-bom/verify",
    "POST /studio-ai/credit-cascade/plan",
    "POST /studio-ai/credit-cascade/cross-pipeline-plan",
    "POST /studio-ai/credit-cascade/burn-rate-plan",
    "POST /studio/ai/lora-eligibility",
    "POST /studio/ai/monthly-credits/activity-reward",
    "POST /studio/ai/monthly-credits/check-gpu-budget",
    "POST /creator-intelligence/preflight/safe-search",
    "POST /creator-intelligence/glb/preflight",
  ],
};

/** 사용자의 키로 곧장 부르는 AI 회사. 읽기가 아닌 요청은 아래 예외만 빼고 모두 생성이다. */
export const GENERATIVE_PROVIDER_HOSTS: Readonly<Record<GenerativeRequestKind, readonly string[]>> = {
  answer: [
    "api.anthropic.com", "api.openai.com", "openrouter.ai", "us.openrouter.ai", "eu.openrouter.ai",
    "generativelanguage.googleapis.com", "api.z.ai", "api.deepseek.com", "api.groq.com", "api.mistral.ai",
    "api.cerebras.ai", "router.huggingface.co", "models.github.ai", "api.siliconflow.cn", "api.sambanova.ai",
    "api.x.ai", "rest.alpha.fal.ai",
  ],
  submission: ["queue.fal.run"],
};
/** 작업 공간마다 앞 이름이 다른 주소. */
const PROVIDER_HOST_SUFFIX = ".maas.aliyuncs.com";
/** 그림이나 소리를 읽기만 하는 fal 모델. 꺼도 쓴다. */
export const RECOGNITION_FAL_MODELS = ["fal-ai/wizper", "fal-ai/bria/background/remove"] as const;

/** 작가가 직접 적은 서버. 주소를 미리 알 수 없어 널리 쓰는 API의 끝 모양으로 가린다. */
const OTHER_SERVER_PATHS: Readonly<Record<GenerativeRequestKind, RegExp>> = {
  answer: /\/(?:chat\/completions|v1\/responses|images\/(?:generations|edits)|audio\/speech|videos\/generations|v1\/messages|[^/]+:(?:stream)?generateContent)$/iu,
  submission: /\/(?:prompt|upload\/image)$/u,
};

const KINDS = ["answer", "submission"] as const;
const READ_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "DELETE", "OPTIONS"]);

const compile = (routes: readonly string[]): RegExp =>
  new RegExp(`^(?:${routes.map((route) => route.replace(/:\w+/gu, "[^/]+")).join("|")})$`, "u");
const API_ROUTES = {
  answer: compile(GENERATIVE_API_ROUTES.answer),
  submission: compile(GENERATIVE_API_ROUTES.submission),
  open: compile(GENERATIVE_API_ROUTES.open),
};

function apiRequest(method: string, path: string): GenerativeRequest | null {
  const route = `${method} ${path}`;
  for (const kind of KINDS) if (API_ROUTES[kind].test(route)) return { kind, api: true };
  const underPrefix = GENERATIVE_API_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  if (!underPrefix || path.endsWith("/cancel") || API_ROUTES.open.test(route)) return null;
  return { kind: "submission", api: true };
}

function providerKind(host: string): GenerativeRequestKind | null {
  return KINDS.find((kind) => GENERATIVE_PROVIDER_HOSTS[kind].includes(host)) ?? (host.endsWith(PROVIDER_HOST_SUFFIX) ? "answer" : null);
}

function readsOnly(path: string): boolean {
  return path.endsWith("/audio/transcriptions") || path.endsWith("/cancel") || RECOGNITION_FAL_MODELS.some((model) => path === `/${model}`);
}

/** 생성형 AI 요청이면 종류를, 아니면 null을 돌려준다. `own`은 우리 화면이나 우리 서버로 가는지다. */
export function generativeRequest({ method, url, own }: { readonly method: string; readonly url: URL; readonly own: boolean }): GenerativeRequest | null {
  const verb = method.toUpperCase();
  if (READ_METHODS.has(verb) || !/^https?:$/u.test(url.protocol)) return null;
  const path = url.pathname.replace(/\/+$/u, "");
  if (path.startsWith("/api/")) {
    const request = apiRequest(verb, path.slice("/api".length));
    if (request) return request;
  }
  if (own) return null;
  const provider = providerKind(url.hostname);
  if (provider) return readsOnly(path) ? null : { kind: provider, api: false };
  const kind = verb === "POST" ? KINDS.find((candidate) => OTHER_SERVER_PATHS[candidate].test(path)) : undefined;
  return kind ? { kind, api: false } : null;
}
