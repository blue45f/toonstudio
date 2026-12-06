/**
 * 3단계 AI 크레딧 자동 소진 · 로컬 GPU 전환 정책의 카탈로그 및 타입 정의.
 *
 * - 2순위 서비스별 최상급 무료·크레딧 모델 프리셋과 안전 차단선(기본 90%) 정의
 * - 3순위 로컬 AI · 로컬 GPU 프로파일(WebGPU · Ollama/llama.cpp/LM Studio · ComfyUI · 결정론 코치)
 * - VRAM 사양별(8GB · 12GB · 24GB+) 권장 로컬 모델 안내
 */

export type CreditCascadeServiceId =
  | "google-gemini"
  | "anthropic-claude"
  | "openai-gpt"
  | "cloudflare-free"
  | "groq-free"
  | "openrouter-free";

export type CascadeExhaustionReason =
  | "http_402"
  | "http_429"
  | "quota_exhausted"
  | "safety_cutoff"
  | "unavailable";

export type LocalGpuRuntimeId =
  | "webgpu-browser"
  | "ollama-local-gpu"
  | "comfyui-local-gpu"
  | "deterministic-local";

export type LocalGpuVramTierId = "8gb" | "12gb" | "24gb-plus";

export type CreditCascadeTierNumber = 1 | 2 | 3;

export interface CreditCascadeServiceSpec {
  readonly id: CreditCascadeServiceId;
  readonly labelKo: string;
  readonly shortLabelKo: string;
  readonly poolKindKo: string;
  readonly bestQualityModel: string;
  readonly fastFallbackModel: string;
  readonly defaultSafetyCutoffPercent: number;
  readonly strengthKo: string;
  readonly cutoffNoteKo: string;
}

export interface LocalGpuTierProfile {
  readonly id: LocalGpuRuntimeId;
  readonly labelKo: string;
  readonly shortLabelKo: string;
  readonly category: "browser-gpu" | "local-llm" | "local-media-gpu" | "deterministic";
  readonly defaultEndpoint: string | null;
  readonly recommendedModel: string;
  readonly minVramGb: number;
  readonly costLabelKo: string;
  readonly summaryKo: string;
  readonly setupHintKo: string;
}

export interface LocalGpuVramGuide {
  readonly id: LocalGpuVramTierId;
  readonly labelKo: string;
  readonly hardwareClassKo: string;
  readonly llmModels: readonly string[];
  readonly mediaModels: readonly string[];
  readonly summaryKo: string;
}

export interface BrowserWebGpuProbe {
  readonly supported: boolean;
  readonly statusLabelKo: string;
  readonly detailKo: string;
  readonly probeSource: "navigator.gpu" | "unavailable";
}

export interface UserByokCascadeBinding {
  readonly configured: boolean;
  readonly providerId: string;
  readonly providerLabelKo: string;
  readonly modelId: string;
  readonly keyFingerprint: string | null;
  readonly endpointUrl: string | null;
  readonly isLocalEndpoint: boolean;
  readonly exhausted?: boolean;
}

export interface CreditServicePoolState {
  readonly serviceId: CreditCascadeServiceId;
  readonly enabled: boolean;
  readonly usedPercent: number;
  readonly safetyCutoffPercent: number;
  readonly exhausted: boolean;
  readonly exhaustedReason: CascadeExhaustionReason | null;
  readonly exhaustedAtIso: string | null;
}

export interface CreditCascadeTransitionEvent {
  readonly fromServiceId: CreditCascadeServiceId;
  readonly fromLabelKo: string;
  readonly reason: CascadeExhaustionReason;
  readonly reasonLabelKo: string;
  readonly nextTier: CreditCascadeTierNumber;
  readonly nextTargetLabelKo: string;
  readonly blockedPaidOverage: boolean;
  readonly summaryKo: string;
  readonly timestampIso: string;
}

export interface CreditCascadeState {
  readonly tier1UserByok: UserByokCascadeBinding | null;
  readonly tier2Order: readonly CreditCascadeServiceId[];
  readonly tier2Pools: Readonly<Record<CreditCascadeServiceId, CreditServicePoolState>>;
  readonly blockPaidOverage: boolean;
  readonly webGpu: BrowserWebGpuProbe;
  readonly localOllamaConnected: boolean;
  readonly localComfyUiConnected: boolean;
  readonly preferredVramTier: LocalGpuVramTierId;
  readonly lastTransition: CreditCascadeTransitionEvent | null;
}

export interface CreditCascadePersistedPreferences {
  readonly tier2Order: readonly CreditCascadeServiceId[];
  readonly safetyCutoffs: Readonly<Record<CreditCascadeServiceId, number>>;
  readonly exhaustedServices: readonly CreditCascadeServiceId[];
  readonly preferredVramTier: LocalGpuVramTierId;
}

export interface CreditCascadeTierSummary {
  readonly tier: CreditCascadeTierNumber;
  readonly titleKo: string;
  readonly status: "active" | "standby" | "exhausted" | "not-configured";
  readonly statusLabelKo: string;
  readonly detailKo: string;
}

export interface CreditCascadeExecutionPlan {
  readonly activeTier: CreditCascadeTierNumber;
  readonly tierLabelKo: string;
  readonly activeServiceId: CreditCascadeServiceId | null;
  readonly activeLocalProfile: LocalGpuTierProfile | null;
  readonly activeProviderLabelKo: string;
  readonly activeModelId: string;
  readonly zeroPaidOverageEnforced: boolean;
  readonly safetyCutoffPercent: number | null;
  readonly headlineKo: string;
  readonly sublineKo: string;
  readonly nextFallbackLabelKo: string;
  readonly availableTier2Count: number;
  readonly totalTier2Count: number;
  readonly allCloudExhausted: boolean;
  readonly tierSummaries: readonly [
    CreditCascadeTierSummary,
    CreditCascadeTierSummary,
    CreditCascadeTierSummary,
  ];
}

export interface CascadeAdvancementResult {
  readonly nextState: CreditCascadeState;
  readonly nextPlan: CreditCascadeExecutionPlan;
  readonly transitionedToTier3: boolean;
  readonly transition: CreditCascadeTransitionEvent;
}

export interface CreateCreditCascadeStateInput {
  readonly tier1UserByok?: UserByokCascadeBinding | null;
  readonly tier2Order?: readonly CreditCascadeServiceId[];
  readonly safetyCutoffs?: Partial<Record<CreditCascadeServiceId, number>>;
  readonly usedPercents?: Partial<Record<CreditCascadeServiceId, number>>;
  readonly exhaustedServices?: readonly CreditCascadeServiceId[];
  readonly disabledServices?: readonly CreditCascadeServiceId[];
  readonly blockPaidOverage?: boolean;
  readonly webGpu?: BrowserWebGpuProbe;
  readonly localOllamaConnected?: boolean;
  readonly localComfyUiConnected?: boolean;
  readonly preferredVramTier?: LocalGpuVramTierId;
  readonly lastTransition?: CreditCascadeTransitionEvent | null;
}

export const CREDIT_CASCADE_STORAGE_KEY = "toonstudio:ai-lab:credit-cascade-preferences";
export const DEFAULT_SAFETY_CUTOFF_PERCENT = 90;
export const MIN_SAFETY_CUTOFF_PERCENT = 50;
export const MAX_SAFETY_CUTOFF_PERCENT = 95;

export const DEFAULT_CREDIT_CASCADE_ORDER: readonly CreditCascadeServiceId[] = Object.freeze([
  "google-gemini",
  "anthropic-claude",
  "openai-gpt",
  "cloudflare-free",
  "groq-free",
  "openrouter-free",
]);

export const EXHAUSTION_REASON_LABELS_KO: Readonly<Record<CascadeExhaustionReason, string>> = Object.freeze({
  http_402: "HTTP 402 크레딧 잔액 소진",
  http_429: "HTTP 429 무료 호출 한도 도달",
  quota_exhausted: "일일 무료 할당량 소진",
  safety_cutoff: "안전 차단선 도달(초과 과금 차단)",
  unavailable: "서비스 일시 중단",
});

export const CREDIT_CASCADE_SERVICES: Readonly<Record<CreditCascadeServiceId, CreditCascadeServiceSpec>> = Object.freeze({
  "google-gemini": Object.freeze({
    id: "google-gemini",
    labelKo: "Google Gemini",
    shortLabelKo: "Gemini",
    poolKindKo: "무료 티어 · 크레딧",
    bestQualityModel: "gemini-2.5-pro",
    fastFallbackModel: "gemini-2.5-flash",
    defaultSafetyCutoffPercent: DEFAULT_SAFETY_CUTOFF_PERCENT,
    strengthKo: "긴 회차 문맥과 멀티모달 구도 점검",
    cutoffNoteKo: "무료 할당량과 크레딧의 90% 도달 전 자동 중단해 추가 청구를 막아요.",
  }),
  "anthropic-claude": Object.freeze({
    id: "anthropic-claude",
    labelKo: "Anthropic Claude",
    shortLabelKo: "Claude",
    poolKindKo: "운영 · 보유 크레딧",
    bestQualityModel: "claude-sonnet-4-5",
    fastFallbackModel: "claude-haiku-4-5",
    defaultSafetyCutoffPercent: DEFAULT_SAFETY_CUTOFF_PERCENT,
    strengthKo: "자연스러운 한국어 대사와 연출 각색",
    cutoffNoteKo: "설정된 크레딧 상한 90%에서 멈추고 다음 서비스로 자동 전환해요.",
  }),
  "openai-gpt": Object.freeze({
    id: "openai-gpt",
    labelKo: "OpenAI GPT",
    shortLabelKo: "GPT",
    poolKindKo: "무료 · 보유 크레딧",
    bestQualityModel: "gpt-4.1",
    fastFallbackModel: "gpt-4.1-mini",
    defaultSafetyCutoffPercent: DEFAULT_SAFETY_CUTOFF_PERCENT,
    strengthKo: "구조화된 컷 콘티와 장면 설계",
    cutoffNoteKo: "할당 크레딧 90% 상한으로 유료 자동 결제를 차단해요.",
  }),
  "cloudflare-free": Object.freeze({
    id: "cloudflare-free",
    labelKo: "Cloudflare Workers AI",
    shortLabelKo: "Cloudflare 무료",
    poolKindKo: "일일 무료 뉴런",
    bestQualityModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    fastFallbackModel: "@cf/meta/llama-3.1-8b-instruct-fast",
    defaultSafetyCutoffPercent: DEFAULT_SAFETY_CUTOFF_PERCENT,
    strengthKo: "엣지 저지연 텍스트 초안과 무료 보조",
    cutoffNoteKo: "일일 무료 뉴런의 90%까지만 쓰고 ₩0 초과를 원천 차단해요.",
  }),
  "groq-free": Object.freeze({
    id: "groq-free",
    labelKo: "Groq 무료 풀",
    shortLabelKo: "Groq 무료",
    poolKindKo: "무료 초고속 추론",
    bestQualityModel: "llama-3.3-70b-versatile",
    fastFallbackModel: "llama-3.1-8b-instant",
    defaultSafetyCutoffPercent: DEFAULT_SAFETY_CUTOFF_PERCENT,
    strengthKo: "빠른 대사 교정과 실시간 회차 요약",
    cutoffNoteKo: "무료 호출 한도 도달(429) 전 90% 구간에서 다음 풀로 회전해요.",
  }),
  "openrouter-free": Object.freeze({
    id: "openrouter-free",
    labelKo: "OpenRouter 무료 풀",
    shortLabelKo: "OpenRouter 무료",
    poolKindKo: "무료 전용 라우터",
    bestQualityModel: "qwen/qwen3-coder:free",
    fastFallbackModel: "openrouter/free",
    defaultSafetyCutoffPercent: DEFAULT_SAFETY_CUTOFF_PERCENT,
    strengthKo: "무료 전용(:free) 최상위 모델 자동 선별",
    cutoffNoteKo: "무료 전용 모델만 호출하고 유료 과금 전환을 차단해요.",
  }),
});

export const LOCAL_GPU_TIER_PROFILES: Readonly<Record<LocalGpuRuntimeId, LocalGpuTierProfile>> = Object.freeze({
  "webgpu-browser": Object.freeze({
    id: "webgpu-browser",
    labelKo: "브라우저 WebGPU 내장 추론",
    shortLabelKo: "WebGPU 브라우저",
    category: "browser-gpu",
    defaultEndpoint: null,
    recommendedModel: "Qwen2.5-3B-Instruct (WebGPU Q4)",
    minVramGb: 4,
    costLabelKo: "₩0 · 기기 내부 실행",
    summaryKo: "별도 서버 설치 없이 브라우저 GPU에서 대사·구도 보조를 바로 실행해요.",
    setupHintKo: "Chrome·Edge·Safari 최신 버전에서 하드웨어 가속이 켜져 있으면 즉시 사용할 수 있어요.",
  }),
  "ollama-local-gpu": Object.freeze({
    id: "ollama-local-gpu",
    labelKo: "로컬 LLM 서버 (Ollama · llama.cpp · LM Studio)",
    shortLabelKo: "로컬 LLM GPU",
    category: "local-llm",
    defaultEndpoint: "http://127.0.0.1:11434",
    recommendedModel: "qwen2.5:14b (Q4_K_M)",
    minVramGb: 8,
    costLabelKo: "₩0 · 내 PC GPU 직결",
    summaryKo: "브라우저에서 내 PC의 Ollama(11434), LM Studio(1234), llama.cpp(8080)로 직접 연결해요.",
    setupHintKo: "로컬 서버 실행 시 OLLAMA_ORIGINS에 현재 주소를 허용하면 브라우저에서 바로 호출돼요.",
  }),
  "comfyui-local-gpu": Object.freeze({
    id: "comfyui-local-gpu",
    labelKo: "로컬 GPU 미디어 런타임 (ComfyUI)",
    shortLabelKo: "ComfyUI 로컬 GPU",
    category: "local-media-gpu",
    defaultEndpoint: "http://127.0.0.1:8188",
    recommendedModel: "FLUX.1-schnell / SDXL (FP8)",
    minVramGb: 8,
    costLabelKo: "₩0 · 로컬 그래픽카드",
    summaryKo: "배경 시안, 선화 참조, 3D-2D 변환을 내 PC의 ComfyUI 워크플로로 무제한 처리해요.",
    setupHintKo: "ComfyUI를 `--listen 127.0.0.1 --port 8188 --enable-cors-header` 옵션으로 실행해 연결하세요.",
  }),
  "deterministic-local": Object.freeze({
    id: "deterministic-local",
    labelKo: "결정론 로컬 스마트 코치",
    shortLabelKo: "로컬 스마트 코치",
    category: "deterministic",
    defaultEndpoint: null,
    recommendedModel: "local-deterministic-storyboard-coach",
    minVramGb: 0,
    costLabelKo: "₩0 · GPU·네트워크 불필요",
    summaryKo: "외부 API와 GPU가 모두 없어도 6컷 콘티 구조와 대사 리듬 초안을 즉시 만들어 줘요.",
    setupHintKo: "별도 설치 없이 AI 크리에이티브 디렉터에서 바로 호출해 원고를 이어갈 수 있어요.",
  }),
});

export const LOCAL_GPU_VRAM_GUIDES: readonly LocalGpuVramGuide[] = Object.freeze([
  Object.freeze({
    id: "8gb",
    labelKo: "8GB VRAM",
    hardwareClassKo: "보급형 GPU · 통합 메모리 16GB",
    llmModels: Object.freeze(["Qwen2.5 7B (Q4_K_M)", "Llama 3.1 8B (Q4_K_M)"]),
    mediaModels: Object.freeze(["SDXL Turbo", "FLUX.1-schnell (GGUF Q4/FP8)"]),
    summaryKo: "브라우저 WebGPU 모델과 7~8B 양자화 로컬 LLM, 빠른 참고 컷 생성을 안정적으로 돌려요.",
  }),
  Object.freeze({
    id: "12gb",
    labelKo: "12GB VRAM",
    hardwareClassKo: "중급형 데스크톱 GPU",
    llmModels: Object.freeze(["Qwen2.5 14B (Q4_K_M)", "Gemma 3 12B (Q4_K_M)"]),
    mediaModels: Object.freeze(["FLUX.1-dev (FP8)", "SDXL + ControlNet 선화·구도"]),
    summaryKo: "한국어 웹툰 대사 각색에 강한 12~14B 모델과 ControlNet 선화 보조를 쾌적하게 처리해요.",
  }),
  Object.freeze({
    id: "24gb-plus",
    labelKo: "24GB+ VRAM",
    hardwareClassKo: "워크스테이션 GPU · Apple Silicon 32GB+",
    llmModels: Object.freeze(["Qwen2.5 32B (Q4_K_M)", "Llama 3.3 70B (Q2/Q3)"]),
    mediaModels: Object.freeze(["FLUX.1-dev 풀 정밀도", "멀티 ControlNet · 로컬 숏폼 영상"]),
    summaryKo: "클라우드 상위 모델에 가까운 로컬 품질로 긴 회차 기획과 고해상도 컷 보조를 오프라인 실행해요.",
  }),
]);
