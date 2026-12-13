import type { BilingualCopy } from "../ai/ai-creative-director";
import {
  generativeMode,
  VIDEO_FRAMES_PER_SECOND,
} from "./generative-modes";
import type { InferenceKind, InferenceRequest } from "./media-inference-client";

/**
 * 생성 실험실 3단계 클라우드 크레딧 우선 라우팅 순수 어댑터.
 *
 * 1순위 사용자 API 키(BYOK) → 2순위 무료·구독 크레딧 풀(Google Flow · Cloudflare · Meshy)
 * → 3순위 로컬·관리형 GPU 폴백(Wan 2.1 · Hunyuan3D · SDXL) 순서만 허용하며,
 * 크레딧 소진 시에도 외부 유료 초과 결제로 자동 전환하지 않는다.
 */
export const GENERATIVE_TIER_ORDER = Object.freeze([
  "user-key",
  "cloud-free-credit",
  "local-gpu",
] as const);

export type GenerativeRoutingTier = (typeof GENERATIVE_TIER_ORDER)[number];

export type GenerativeTierStatus =
  | "active"
  | "standby"
  | "unconfigured"
  | "exhausted"
  | "privacy-blocked"
  | "setup-required";

export interface GenerativeMediaRouteInput {
  readonly kind: InferenceKind;
  readonly prompt: string;
  readonly negative: string;
  readonly aspect: InferenceRequest["aspect"];
  readonly frames: InferenceRequest["frames"];
  readonly strength: number;
  readonly hasUserApiKey: boolean;
  readonly exhaustedTiers?: readonly GenerativeRoutingTier[];
  readonly managedRuntimeReady: boolean;
  readonly manuscriptVisibility?: "unpublished" | "published";
}

export interface GenerativeTierPlanItem {
  readonly tier: GenerativeRoutingTier;
  readonly priority: 1 | 2 | 3;
  readonly title: BilingualCopy;
  readonly providers: readonly string[];
  readonly quotaSummary: BilingualCopy;
  readonly status: GenerativeTierStatus;
  readonly statusLabel: BilingualCopy;
  readonly detail: BilingualCopy;
  readonly externalUrl?: string;
  readonly externalLabel?: BilingualCopy;
}

export interface GenerativeCloudPayload {
  readonly targetId: "privacy-blocked" | "google-flow-veo" | "cloudflare-flux-gemini-imagen" | "meshy-credit-3d";
  readonly title: BilingualCopy;
  readonly targetService: string;
  readonly copyablePrompt: string;
  readonly externalUrl: string;
  readonly externalLabel: BilingualCopy;
  readonly structuredPayload: Readonly<Record<string, unknown>>;
}

export interface LocalGpuVramTier {
  readonly vramGb: 8 | 12 | 24;
  readonly tierLabel: string;
  readonly recommendedModes: readonly InferenceKind[];
  readonly engines: readonly string[];
  readonly note: BilingualCopy;
}

export interface GenerativeZeroOverageGuard {
  readonly paidOverageBlocked: true;
  readonly maxOverageUsd: 0;
  readonly autoPaidUpgradeBlocked: true;
  readonly confirmationLabel: BilingualCopy;
}

export interface GenerativeNormalizedParams {
  readonly prompt: string;
  readonly negative: string;
  readonly aspect: InferenceRequest["aspect"];
  readonly aspectRatio: "16:9" | "9:16" | "1:1";
  readonly resolution: string;
  readonly frames: InferenceRequest["frames"];
  readonly durationSeconds: number;
  readonly strength: number;
}

export interface GenerativeMediaRoutePlan {
  readonly kind: InferenceKind;
  readonly modeTitle: BilingualCopy;
  readonly cascadeOrder: readonly GenerativeRoutingTier[];
  readonly activeTier: GenerativeRoutingTier;
  readonly activeTierItem: GenerativeTierPlanItem;
  readonly tiers: readonly [GenerativeTierPlanItem, GenerativeTierPlanItem, GenerativeTierPlanItem];
  readonly paidOverageBlocked: true;
  readonly zeroOverageGuard: GenerativeZeroOverageGuard;
  readonly unblockedWithoutLocalGpu: boolean;
  readonly allTiersExhausted: boolean;
  readonly localGpuReady: boolean;
  readonly payload: GenerativeCloudPayload;
  readonly localGpuVramGuide: readonly LocalGpuVramTier[];
  readonly recommendedVramGb: 8 | 12 | 24;
  readonly normalizedParams: GenerativeNormalizedParams;
}

interface UserKeyConnectionLike {
  readonly enabled?: boolean;
  readonly apiKey: string;
  readonly provider?: string;
  readonly id?: string;
  readonly label?: string;
  readonly baseUrl?: string;
  readonly textModel?: string;
  readonly imageModel?: string;
  readonly apiKeys?: readonly { readonly enabled?: boolean; readonly apiKey: string }[];
}

export const LOCAL_GPU_VRAM_GUIDE: readonly LocalGpuVramTier[] = Object.freeze([
  {
    vramGb: 8,
    tierLabel: "8GB VRAM",
    recommendedModes: Object.freeze(["render-to-2d"] as const),
    engines: Object.freeze(["SDXL (FP16 · Tiled VAE)"] as const),
    note: {
      ko: "3D → 웹툰 일러스트(SDXL) 로컬 전환에 적합해요. 영상·3D 생성은 2순위 무료 크레딧을 먼저 쓰세요.",
      en: "Fits local 3D → webtoon illustration (SDXL). Use Tier 2 cloud free credits first for video and 3D.",
    },
  },
  {
    vramGb: 12,
    tierLabel: "12GB VRAM",
    recommendedModes: Object.freeze(["render-to-2d", "image-to-3d", "image-to-video"] as const),
    engines: Object.freeze(["SDXL + ControlNet", "Hunyuan3D", "Wan 2.1 (1.3B)"] as const),
    note: {
      ko: "SDXL·Hunyuan3D·Wan 2.1 1.3B 고속 모델을 기본 해상도로 로컬 실행할 수 있어요.",
      en: "Runs SDXL, Hunyuan3D, and Wan 2.1 1.3B fast checkpoints locally at default resolution.",
    },
  },
  {
    vramGb: 24,
    tierLabel: "24GB VRAM",
    recommendedModes: Object.freeze(["image-to-video", "image-to-3d", "render-to-2d"] as const),
    engines: Object.freeze(["Wan 2.1 (14B)", "Hunyuan3D High-Mesh", "SDXL Batch"] as const),
    note: {
      ko: "Wan 2.1 14B 고화질 영상과 고밀도 Hunyuan3D 메시를 포함한 전 모드를 여유 있게 돌려요.",
      en: "Runs every mode comfortably, including Wan 2.1 14B video and dense Hunyuan3D meshes.",
    },
  },
]);

interface ModeTierCatalog {
  readonly userKeyProviders: readonly string[];
  readonly userKeyQuota: BilingualCopy;
  readonly freePoolProviders: readonly string[];
  readonly freePoolQuota: BilingualCopy;
  readonly freePoolUrl: string;
  readonly freePoolExternalLabel: BilingualCopy;
  readonly localGpuProviders: readonly string[];
  readonly localGpuQuota: BilingualCopy;
  readonly recommendedVramGb: 8 | 12 | 24;
}

const MODE_TIER_CATALOG: Readonly<Record<InferenceKind, ModeTierCatalog>> = Object.freeze({
  "image-to-video": {
    userKeyProviders: Object.freeze(["Google Veo API", "OpenAI Sora"]),
    userKeyQuota: {
      ko: "사용자 API 키 직접 연결 · 초과 과금 ₩0 상한 잠금",
      en: "Direct personal API key · hard cap at $0 overage",
    },
    freePoolProviders: Object.freeze(["Google Flow 무료 크레딧", "Veo 3.1 키프레임 팩"]),
    freePoolQuota: {
      ko: "프롬프트·키프레임 팩 즉시 복사 후 flow.google.com에서 무료 크레딧 소진",
      en: "Copy the prompt & keyframe pack and spend Google Flow free credits at flow.google.com",
    },
    freePoolUrl: "https://flow.google.com",
    freePoolExternalLabel: {
      ko: "flow.google.com 열기",
      en: "Open flow.google.com",
    },
    localGpuProviders: Object.freeze(["Wan 2.1 (ComfyUI)", "관리형 GPU 런타임"]),
    localGpuQuota: {
      ko: "크레딧 소진 후 전환 · 12GB(1.3B) / 24GB(14B) VRAM 권장",
      en: "Fallback after credits · 12 GB (1.3B) or 24 GB (14B) VRAM recommended",
    },
    recommendedVramGb: 12,
  },
  "render-to-2d": {
    userKeyProviders: Object.freeze(["Google Gemini Image", "Imagen", "OpenAI gpt-image-1"]),
    userKeyQuota: {
      ko: "사용자 API 키 직접 연결 · 초과 과금 ₩0 상한 잠금",
      en: "Direct personal API key · hard cap at $0 overage",
    },
    freePoolProviders: Object.freeze([
      "Cloudflare Workers AI (FLUX.1-schnell · FLUX.2-klein-4b)",
      "Google AI Studio 무료 티어",
      "Canva 무료·팀 시안 템플릿",
    ]),
    freePoolQuota: {
      ko: "일 10,000 Neurons 무료 풀 + Google AI Studio 무료 할당 우선 소진",
      en: "10,000 Neurons/day Cloudflare free pool + Google AI Studio free tier first",
    },
    freePoolUrl: "https://aistudio.google.com",
    freePoolExternalLabel: {
      ko: "Google AI Studio 열기",
      en: "Open Google AI Studio",
    },
    localGpuProviders: Object.freeze(["SDXL (ComfyUI)", "관리형 GPU 런타임"]),
    localGpuQuota: {
      ko: "크레딧 소진 후 전환 · 8GB(FP16) / 12GB(ControlNet) VRAM 권장",
      en: "Fallback after credits · 8 GB (FP16) or 12 GB (ControlNet) VRAM recommended",
    },
    recommendedVramGb: 8,
  },
  "image-to-3d": {
    userKeyProviders: Object.freeze(["Meshy BYOK", "Tripo BYOK"]),
    userKeyQuota: {
      ko: "사용자 API 키 직접 연결 · 초과 과금 ₩0 상한 잠금",
      en: "Direct personal API key · hard cap at $0 overage",
    },
    freePoolProviders: Object.freeze(["Meshy 보유 크레딧 풀", "절차적 3D 프리뷰"]),
    freePoolQuota: {
      ko: "보유 크레딧 우선 소진 + 로컬 GPU 없이 즉시 3D 형상 브리프 준비",
      en: "Spend existing Meshy credits first with procedural 3D preview handoff",
    },
    freePoolUrl: "https://www.meshy.ai",
    freePoolExternalLabel: {
      ko: "Meshy 열기",
      en: "Open Meshy",
    },
    localGpuProviders: Object.freeze(["Hunyuan3D (ComfyUI)", "관리형 GPU 런타임"]),
    localGpuQuota: {
      ko: "크레딧 소진 후 전환 · 12GB(형상) / 24GB(고밀도) VRAM 권장",
      en: "Fallback after credits · 12 GB (shape) or 24 GB (high-mesh) VRAM recommended",
    },
    recommendedVramGb: 12,
  },
});

const ASPECT_METADATA: Readonly<
  Record<InferenceRequest["aspect"], { readonly ratio: "16:9" | "9:16" | "1:1"; readonly resolution: string }>
> = Object.freeze({
  landscape: { ratio: "16:9", resolution: "1280x720" },
  portrait: { ratio: "9:16", resolution: "720x1280" },
  square: { ratio: "1:1", resolution: "1024x1024" },
});

const STATUS_LABELS: Readonly<Record<GenerativeTierStatus, BilingualCopy>> = Object.freeze({
  active: { ko: "현재 우선 실행", en: "Active now" },
  standby: { ko: "대기 중", en: "Standby" },
  unconfigured: { ko: "키 미등록", en: "Not connected" },
  exhausted: { ko: "크레딧 소진됨", en: "Credits exhausted" },
  "privacy-blocked": { ko: "비공개 원고 보호 차단", en: "Privacy-blocked" },
  "setup-required": { ko: "GPU 준비 필요", en: "GPU setup needed" },
});

const MODE_PROVIDER_KEYWORDS: Readonly<Record<InferenceKind, readonly string[]>> = Object.freeze({
  "image-to-video": ["gemini", "google", "veo", "openai", "sora", "fal", "runway", "luma"],
  "render-to-2d": ["gemini", "google", "imagen", "openai", "gpt-image", "cloudflare", "workers", "flux"],
  "image-to-3d": ["meshy", "tripo", "hunyuan"],
});

function isConnectionCompatibleWithKind(connection: UserKeyConnectionLike, kind: InferenceKind): boolean {
  const metadataText = [
    connection.provider,
    connection.id,
    connection.label,
    connection.baseUrl,
    connection.imageModel,
    connection.textModel,
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(" ")
    .toLowerCase();
  if (!metadataText) return true;
  if (MODE_PROVIDER_KEYWORDS[kind].some((keyword) => metadataText.includes(keyword))) {
    return true;
  }
  return !connection.provider && !/\b(?:anthropic|claude|groq|cerebras|sambanova|mistral|cohere)\b/u.test(metadataText);
}

function clampStrength(raw: number): number {
  if (!Number.isFinite(raw)) return 0.45;
  return Math.round(Math.min(0.8, Math.max(0.15, raw)) * 100) / 100;
}

function normalizeParams(input: GenerativeMediaRouteInput): GenerativeNormalizedParams {
  const mode = generativeMode(input.kind);
  const prompt = input.prompt.trim() || mode.defaultPrompt.ko;
  const negative = input.negative.trim();
  const aspectMeta = ASPECT_METADATA[input.aspect];
  const durationSeconds = Math.round((input.frames / VIDEO_FRAMES_PER_SECOND) * 10) / 10;

  return {
    prompt,
    negative,
    aspect: input.aspect,
    aspectRatio: aspectMeta.ratio,
    resolution: aspectMeta.resolution,
    frames: input.frames,
    durationSeconds,
    strength: clampStrength(input.strength),
  };
}

function buildModePayload(
  kind: InferenceKind,
  activeTier: GenerativeRoutingTier,
  params: GenerativeNormalizedParams,
  catalog: ModeTierCatalog,
  privacyBlocked: boolean,
): GenerativeCloudPayload {
  // 차단된 입력은 외부 서비스용 프롬프트와 JSON을 구성하기 전에 반환한다.
  if (privacyBlocked) {
    const label = STATUS_LABELS["privacy-blocked"];
    return {
      targetId: "privacy-blocked",
      title: label,
      targetService: "",
      copyablePrompt: "",
      externalUrl: "",
      externalLabel: label,
      structuredPayload: Object.freeze({ privacyBlocked: true }),
    };
  }
  const avoidLine = params.negative ? `\nAvoid: ${params.negative}` : "";

  if (kind === "image-to-video") {
    const copyablePrompt = [
      "[Google Flow · Veo 3.1 Keyframe Pack]",
      `Motion direction: ${params.prompt}`,
      `Format: ${params.aspectRatio} (${params.resolution}) · ${params.durationSeconds}s (${params.frames} frames @ ${VIDEO_FRAMES_PER_SECOND}fps)`,
      "Keyframes: Start from uploaded panel frame → subtle eye blink & hair sway → preserve webtoon line weight & character identity.",
      `Routing guard: ${activeTier} · Zero paid overage ($0 hard cap).${avoidLine}`,
    ].join("\n");

    return {
      targetId: "google-flow-veo",
      title: {
        ko: "Google Flow · Veo 3.1 프롬프트·키프레임 팩",
        en: "Google Flow · Veo 3.1 prompt & keyframe pack",
      },
      targetService: "Google Flow (Veo 3.1) / Veo API · OpenAI Sora BYOK",
      copyablePrompt,
      externalUrl: catalog.freePoolUrl,
      externalLabel: catalog.freePoolExternalLabel,
      structuredPayload: Object.freeze({
        schema: "toonstudio.generative-handoff/1",
        kind,
        activeTier,
        target: "google-flow-veo-3.1",
        byokProviders: catalog.userKeyProviders,
        freePoolUrl: catalog.freePoolUrl,
        privacyBlocked: false,
        prompt: params.prompt,
        negative: params.negative,
        aspect: params.aspect,
        aspectRatio: params.aspectRatio,
        resolution: params.resolution,
        frames: params.frames,
        fps: VIDEO_FRAMES_PER_SECOND,
        durationSeconds: params.durationSeconds,
        keyframes: Object.freeze([
          "0%: Lock uploaded panel silhouette, lighting, and costume anchor",
          "50%: Gentle secondary motion (blink, hair, fabric breeze)",
          "100%: Clean loop-friendly settle without face drift",
        ]),
        paidOverageBlocked: true,
      }),
    };
  }

  if (kind === "render-to-2d") {
    const copyablePrompt = [
      "[Gemini Imagen · Cloudflare FLUX.2-klein Webtoon Pack]",
      `Style direction: ${params.prompt}`,
      `Format: ${params.aspectRatio} (${params.resolution}) · Transform strength ${params.strength.toFixed(2)}`,
      "Free pool models: Cloudflare Workers AI (FLUX.1-schnell / FLUX.2-klein-4b, 10,000 Neurons/day) · Google AI Studio Gemini Image.",
      `Routing guard: ${activeTier} · Preserve 3D pose & camera framing · Zero paid overage ($0 hard cap).${avoidLine}`,
    ].join("\n");

    return {
      targetId: "cloudflare-flux-gemini-imagen",
      title: {
        ko: "Gemini Imagen · Cloudflare FLUX.2-klein 변환 팩",
        en: "Gemini Imagen · Cloudflare FLUX.2-klein pack",
      },
      targetService: "Cloudflare Workers AI (FLUX.1-schnell / FLUX.2-klein-4b) · Google AI Studio",
      copyablePrompt,
      externalUrl: catalog.freePoolUrl,
      externalLabel: catalog.freePoolExternalLabel,
      structuredPayload: Object.freeze({
        schema: "toonstudio.generative-handoff/1",
        kind,
        activeTier,
        target: "cloudflare-flux-gemini-imagen",
        byokProviders: catalog.userKeyProviders,
        privacyBlocked: false,
        freePoolModels: Object.freeze(["FLUX.1-schnell", "FLUX.2-klein-4b", "Google AI Studio Gemini Image"]),
        dailyFreeAllowance: "10,000 Neurons/day",
        prompt: params.prompt,
        negative: params.negative,
        aspect: params.aspect,
        aspectRatio: params.aspectRatio,
        resolution: params.resolution,
        strength: params.strength,
        paidOverageBlocked: true,
      }),
    };
  }

  const copyablePrompt = [
    "[Meshy Credit Pool · 3D Mesh Conversion Pack]",
    `Subject direction: ${params.prompt}`,
    `Reference framing: Front-facing clean character sheet (${params.aspectRatio})`,
    "Geometry rules: Watertight manifold solid, metric scale (1 unit = 1 m), floor grounded at glTF Y=0, preserve silhouette.",
    `Routing guard: ${activeTier} · Spend Meshy free/held credits first · Zero paid overage ($0 hard cap).${avoidLine}`,
  ].join("\n");

  return {
    targetId: "meshy-credit-3d",
    title: {
      ko: "Meshy 보유 크레딧 · 3D 변환 팩",
      en: "Meshy credit pool · 3D conversion pack",
    },
    targetService: "Meshy Credit Pool · Procedural 3D Preview / Tripo BYOK",
    copyablePrompt,
    externalUrl: catalog.freePoolUrl,
    externalLabel: catalog.freePoolExternalLabel,
    structuredPayload: Object.freeze({
      schema: "toonstudio.generative-handoff/1",
      kind,
      activeTier,
      target: "meshy-credit-3d",
      byokProviders: catalog.userKeyProviders,
      freePoolProviders: catalog.freePoolProviders,
      prompt: params.prompt,
      negative: params.negative,
      aspect: params.aspect,
      aspectRatio: params.aspectRatio,
      outputFormat: "glb",
      geometryConstraints: Object.freeze(["manifold-solid", "metric-scale", "gltf-y0-grounded"]),
      paidOverageBlocked: true,
    }),
  };
}

/**
 * 저장된 개인 AI 연결 목록에 활성 API 키가 1개 이상 있는지 순수 판정한다.
 * `kind`가 주어지면 연결 메타데이터(`provider`·URL·모델)를 확인해 해당 생성 모드를 지원하는 키만 인정한다.
 */
export function hasConfiguredUserApiKey(
  connections: readonly UserKeyConnectionLike[],
  kind?: InferenceKind,
): boolean {
  return connections.some(
    (connection) =>
      connection.enabled !== false &&
      (connection.apiKey.trim().length > 0 ||
        Boolean(connection.apiKeys?.some((entry) => entry.enabled !== false && entry.apiKey.trim().length > 0))) &&
      (kind === undefined || isConnectionCompatibleWithKind(connection, kind)),
  );
}

/**
 * 3단계 클라우드 크레딧 우선 → 무료 풀 → 로컬 GPU 폴백 라우팅 계획을 계산한다.
 */
export function planGenerativeMediaRoute(input: GenerativeMediaRouteInput): GenerativeMediaRoutePlan {
  const mode = generativeMode(input.kind);
  const catalog = MODE_TIER_CATALOG[input.kind];
  // 같은 원고를 다른 모드로 전환해도 공개 확인 없이는 외부 무료 풀을 열지 않는다.
  const tier2PrivacyBlocked = input.manuscriptVisibility !== "published";
  const params = normalizeParams(input);
  const exhausted = new Set<GenerativeRoutingTier>(input.exhaustedTiers ?? []);

  const tier1Usable = input.hasUserApiKey && !exhausted.has("user-key");
  const tier2Usable = !tier2PrivacyBlocked && !exhausted.has("cloud-free-credit");
  const tier3Exhausted = exhausted.has("local-gpu");

  const activeTier: GenerativeRoutingTier = tier1Usable
    ? "user-key"
    : tier2Usable
      ? "cloud-free-credit"
      : "local-gpu";

  const tier1Status: GenerativeTierStatus = !input.hasUserApiKey
    ? "unconfigured"
    : exhausted.has("user-key")
      ? "exhausted"
      : activeTier === "user-key"
        ? "active"
        : "standby";

  const tier2Status: GenerativeTierStatus = tier2PrivacyBlocked
    ? "privacy-blocked"
    : exhausted.has("cloud-free-credit")
      ? "exhausted"
      : activeTier === "cloud-free-credit"
        ? "active"
        : "standby";

  const tier3Status: GenerativeTierStatus = tier3Exhausted
    ? "exhausted"
    : activeTier === "local-gpu"
      ? input.managedRuntimeReady
        ? "active"
        : "setup-required"
      : input.managedRuntimeReady
        ? "standby"
        : "setup-required";

  const tier1: GenerativeTierPlanItem = {
    tier: "user-key",
    priority: 1,
    title: { ko: "1순위 · 사용자 API 키", en: "Tier 1 · Personal API key" },
    providers: catalog.userKeyProviders,
    quotaSummary: catalog.userKeyQuota,
    status: tier1Status,
    statusLabel: STATUS_LABELS[tier1Status],
    detail:
      tier1Status === "active"
        ? {
            ko: "등록한 개인 API 키를 ₩0 초과 과금 잠금 상태로 먼저 사용해요.",
            en: "Uses your personal API key first under the $0 overage hard cap.",
          }
        : tier1Status === "exhausted"
          ? {
              ko: "개인 키 한도를 모두 썼어요. 추가 결제 없이 이용 가능한 다음 경로를 확인해 주세요.",
              en: "Personal key quota reached. Check the next available option without extra charges.",
            }
          : {
              ko: "이 작업에 사용할 개인 키가 연결되지 않았어요.",
              en: "No personal key is connected for this task.",
            },
  };

  const tier2: GenerativeTierPlanItem = {
    tier: "cloud-free-credit",
    priority: 2,
    title: { ko: "2순위 · 무료·크레딧 풀", en: "Tier 2 · Free & credit pool" },
    providers: catalog.freePoolProviders,
    quotaSummary: tier2PrivacyBlocked
      ? { ko: "개인 키 한도를 모두 써도 이 단계는 건너뛰어요.", en: "This tier stays blocked even if your key runs out of credits." }
      : catalog.freePoolQuota,
    status: tier2Status,
    statusLabel: STATUS_LABELS[tier2Status],
    detail:
      tier2Status === "privacy-blocked"
        ? {
            ko: "공개 여부를 확인하지 않은 원고는 외부 무료 크레딧을 사용할 수 없어요.",
            en: "External free credits are unavailable until publication is confirmed.",
          }
        : tier2Status === "active"
          ? {
              ko: "로컬 GPU 없이 지금 바로 프롬프트 팩을 복사해 무료·보유 크레딧을 먼저 소진해요.",
              en: "No local GPU needed—copy the tuned prompt pack and spend free/held credits first.",
            }
          : tier2Status === "exhausted"
            ? {
                ko: "무료·보유 크레딧을 모두 써서 유료 결제 대신 3순위 로컬 GPU로 전환했어요.",
                en: "Free/held credits spent; fell back to Tier 3 local GPU instead of paid billing.",
              }
            : {
                ko: "1순위 개인 키 한도가 차면 자동으로 이 무료·크레딧 풀이 이어받아요.",
                en: "Takes over automatically with zero billing once Tier 1 personal quota ends.",
              },
    externalUrl: tier2PrivacyBlocked ? undefined : catalog.freePoolUrl,
    externalLabel: tier2PrivacyBlocked ? undefined : catalog.freePoolExternalLabel,
  };

  const tier3: GenerativeTierPlanItem = {
    tier: "local-gpu",
    priority: 3,
    title: { ko: "3순위 · 로컬 GPU 폴백", en: "Tier 3 · Local GPU fallback" },
    providers: catalog.localGpuProviders,
    quotaSummary: catalog.localGpuQuota,
    status: tier3Status,
    statusLabel: STATUS_LABELS[tier3Status],
    detail:
      tier3Status === "active"
        ? {
            ko: "연결된 추론 서버가 준비돼 있어 아래 ‘실제 모델로 생성’으로 바로 실행할 수 있어요.",
            en: "The inference server is ready—run directly via “Generate with the real model” below.",
          }
        : tier3Status === "exhausted"
          ? {
              ko: "3개 단계가 모두 소진돼 유료 전환을 잠갔어요. 직접 제작 대안 도구를 바로 열 수 있어요.",
              en: "All three tiers are exhausted and paid billing stays locked. Use the direct studio tools instead.",
            }
          : input.managedRuntimeReady
            ? {
                ko: "추론 서버가 대기 중이에요. 1·2순위 크레딧을 다 쓴 뒤에 로컬 GPU를 실행해요.",
                en: "Inference server is ready on standby and activates after Tiers 1–2 are spent.",
              }
            : {
                ko: "아직 로컬·관리형 GPU 서버가 연결되지 않았어요. 1·2순위 크레딧이 끝난 뒤 아래 VRAM 사양에 맞춰 연결하세요.",
                en: "No local/managed GPU server connected yet. Connect after Tiers 1–2 using the VRAM guide below.",
              },
  };

  const tiers = Object.freeze([tier1, tier2, tier3] as const);
  const activeTierItem = activeTier === "user-key" ? tier1 : activeTier === "cloud-free-credit" ? tier2 : tier3;
  const payload = buildModePayload(input.kind, activeTier, params, catalog, tier2PrivacyBlocked);
  const allTiersExhausted = !tier1Usable && !tier2Usable && tier3Exhausted;

  return {
    kind: input.kind,
    modeTitle: mode.title,
    cascadeOrder: GENERATIVE_TIER_ORDER,
    activeTier,
    activeTierItem,
    tiers,
    paidOverageBlocked: true,
    zeroOverageGuard: {
      paidOverageBlocked: true,
      maxOverageUsd: 0,
      autoPaidUpgradeBlocked: true,
      confirmationLabel: {
        ko: "자동 유료 초과 결제 차단 · ₩0 상한 확인",
        en: "Automatic paid overage blocked · $0 hard cap confirmed",
      },
    },
    unblockedWithoutLocalGpu: activeTier === "user-key" || activeTier === "cloud-free-credit",
    allTiersExhausted,
    localGpuReady: input.managedRuntimeReady && !tier3Exhausted,
    payload,
    localGpuVramGuide: LOCAL_GPU_VRAM_GUIDE,
    recommendedVramGb: catalog.recommendedVramGb,
    normalizedParams: tier2PrivacyBlocked ? { ...params, prompt: "", negative: "" } : params,
  };
}

/**
 * 외부 클라우드 도구(Google Flow · Cloudflare · Meshy) 및 팀 공유용 JSON 핸드오프 문자열을 생성한다.
 */
export function buildGenerativeHandoffJson(plan: GenerativeMediaRoutePlan): string {
  if (plan.payload.targetId === "privacy-blocked") {
    throw new Error("공개 여부를 확인하지 않은 원고는 외부로 전달할 수 없습니다.");
  }
  return JSON.stringify(
    {
      schema: "toonstudio.generative-cloud-handoff/1",
      kind: plan.kind,
      modeTitle: plan.modeTitle.ko,
      paidOverageBlocked: plan.paidOverageBlocked,
      maxOverageUsd: plan.zeroOverageGuard.maxOverageUsd,
      cascadeOrder: plan.cascadeOrder,
      activeTier: plan.activeTier,
      localGpuReady: plan.localGpuReady,
      recommendedVramGb: plan.recommendedVramGb,
      payload: plan.payload.structuredPayload,
      copyablePrompt: plan.payload.copyablePrompt,
      tiers: plan.tiers.map((tier) => ({
        priority: tier.priority,
        tier: tier.tier,
        status: tier.status,
        providers: tier.providers,
      })),
      localGpuVramGuide: plan.localGpuVramGuide.map((entry) => ({
        vramGb: entry.vramGb,
        recommendedModes: entry.recommendedModes,
        engines: entry.engines,
      })),
    },
    null,
    2,
  );
}

/**
 * 클라우드 핸드오프 JSON 팩을 브라우저 파일로 내려받는다.
 */
export function downloadGenerativeHandoffJson(plan: GenerativeMediaRoutePlan): string {
  const filename = `toonstudio-cloud-handoff-${plan.kind}.json`;
  const json = buildGenerativeHandoffJson(plan);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  return filename;
}
