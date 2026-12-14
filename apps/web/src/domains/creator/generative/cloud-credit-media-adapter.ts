import { containsSensitiveAiText } from "@toonstudio/contracts/studio-ai-transmission-policy";

import type { BilingualCopy } from "../ai/ai-creative-director";
import { creditDestinations, type CreditDestination, type CreditHandoffApproval } from "./cloud-credit-destinations";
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
 * 수동 전달 계획만 만든다. 외부 생성·잔액 조회·결제 제한을 실행하지 않는다.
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
  readonly manuscriptVisibility?: "unpublished" | "published" | "unknown";
  readonly handoffApproval?: CreditHandoffApproval;
  readonly simulation?: boolean;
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

type HandoffBlock = "privacy-blocked" | "sensitive-input" | "exhausted" | "simulation" | "approval-required";

export interface GenerativeCloudPayload {
  readonly targetId: HandoffBlock | CreditDestination["id"];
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

export interface GenerativeSpendingPolicy {
  readonly spendScope: "free-or-included";
  readonly requestedMaxOverageUsd: 0;
  readonly paidTopUpAllowed: false;
  readonly billingGuardEnforced: false;
  readonly providerBalanceVerified: false;
  readonly confirmationLabel: BilingualCopy;
}

// 전달받는 작업자가 지켜야 할 요청 조건이며 외부 서비스에 적용된 과금 차단 상태가 아니다.
const HANDOFF_SPENDING_POLICY = Object.freeze({
  spendScope: "free-or-included",
  requestedMaxOverageUsd: 0,
  paidTopUpAllowed: false,
  billingGuardEnforced: false,
  providerBalanceVerified: false,
} as const);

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
  readonly spendingPolicy: GenerativeSpendingPolicy;
  readonly unblockedWithoutLocalGpu: boolean;
  readonly allTiersExhausted: boolean;
  readonly localGpuReady: boolean;
  readonly handoffBlock: HandoffBlock | null;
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
  readonly localGpuProviders: readonly string[];
  readonly localGpuQuota: BilingualCopy;
  readonly recommendedVramGb: 8 | 12 | 24;
}

const MODE_TIER_CATALOG: Readonly<Record<InferenceKind, ModeTierCatalog>> = Object.freeze({
  "image-to-video": {
    userKeyProviders: Object.freeze(["Google Veo API", "OpenAI Sora"]),
    userKeyQuota: {
      ko: "개인 키 연결 상태만 확인해요. 이 패널에서 키를 사용하지 않아요.",
      en: "Connection status only. This panel never uses your API key.",
    },
    freePoolProviders: Object.freeze(["Google Flow 무료 크레딧", "Veo 3.1 키프레임 팩"]),
    freePoolQuota: {
      ko: "Flow에서 잔여 크레딧과 작업 비용을 확인하세요.",
      en: "Check remaining credits and job cost in Flow.",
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
      ko: "개인 키 연결 상태만 확인해요. 이 패널에서 키를 사용하지 않아요.",
      en: "Connection status only. This panel never uses your API key.",
    },
    freePoolProviders: Object.freeze([
      "Google Flow · Nano Banana 3",
      "Cloudflare Workers AI (FLUX.1-schnell · FLUX.2-klein-4b)",
      "Google AI Studio 무료 티어",
      "Canva 무료·팀 시안 템플릿",
    ]),
    freePoolQuota: {
      ko: "Flow는 0크레딧·별도 일일 이미지 한도 확인 · Cloudflare 일 10,000 Neurons · AI Studio 할당은 별도 확인",
      en: "Confirm Flow's 0-credit cost and separate daily image quota · Cloudflare 10,000 Neurons/day · Check AI Studio separately",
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
      ko: "개인 키 연결 상태만 확인해요. 이 패널에서 키를 사용하지 않아요.",
      en: "Connection status only. This panel never uses your API key.",
    },
    freePoolProviders: Object.freeze(["Meshy 보유 크레딧 풀", "절차적 3D 프리뷰"]),
    freePoolQuota: {
      ko: "보유 크레딧 우선 소진 + 로컬 GPU 없이 즉시 3D 형상 브리프 준비",
      en: "Spend existing Meshy credits first with procedural 3D preview handoff",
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
  active: { ko: "우선 경로", en: "First choice" },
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

function handoffDestination(input: GenerativeMediaRouteInput): CreditDestination | undefined {
  const approval = input.handoffApproval;
  if (approval?.privacyAccepted !== true || approval.freeBalanceConfirmed !== true) return undefined;
  return creditDestinations(input.kind).find((entry) => entry.id === approval.provider);
}

function buildModePayload(
  kind: InferenceKind,
  params: GenerativeNormalizedParams,
  destination: CreditDestination | undefined,
  block: HandoffBlock | null,
): GenerativeCloudPayload {
  if (block || !destination) {
    const label = block === "exhausted" ? STATUS_LABELS.exhausted : STATUS_LABELS["privacy-blocked"];
    return {
      targetId: block ?? "approval-required",
      title: label,
      targetService: "",
      copyablePrompt: "",
      externalUrl: "",
      externalLabel: label,
      structuredPayload: Object.freeze({ privacyBlocked: true }),
    };
  }

  const header = destination.id === "google-flow-image" ? "Google Flow · Nano Banana 3 Image Pack"
    : destination.id === "google-flow-veo" ? "Google Flow · Veo 3.1 Keyframe Pack"
    : destination.id === "cloudflare-flux" ? "Cloudflare Workers AI · FLUX.2-klein"
    : destination.id === "google-ai-studio" ? "Google AI Studio · Gemini Image"
    : destination.id === "canva" ? "Canva · Webtoon Design"
    : "Meshy Credit Pool · 3D Mesh Conversion Pack";
  const keyframes = Object.freeze([
    "0%: Lock uploaded panel silhouette, lighting, and costume anchor",
    "50%: Gentle secondary motion (blink, hair, fabric breeze)",
    "100%: Clean loop-friendly settle without face drift",
  ]);
  const format = `${params.aspectRatio} (${params.resolution})`;
  const instructions = kind === "image-to-video"
    ? [`Motion direction: ${params.prompt}`,
       `Format: ${format} · ${params.durationSeconds}s (${params.frames} frames @ ${VIDEO_FRAMES_PER_SECOND}fps)`,
       ...keyframes]
    : kind === "render-to-2d"
      ? [`Style direction: ${params.prompt}`, `Format: ${format} · Transform strength ${params.strength.toFixed(2)}`,
         "Preserve 3D pose and camera framing."]
      : [`Subject direction: ${params.prompt}`, `Reference framing: Front-facing clean character sheet (${params.aspectRatio})`,
         "Geometry rules: Watertight manifold solid, metric scale (1 unit = 1 m), floor grounded at glTF Y=0, preserve silhouette."];
  return {
    targetId: destination.id,
    title: { ko: `${destination.name} 전달용 프롬프트`, en: `${destination.name} prompt pack` },
    targetService: destination.name,
    copyablePrompt: [
      `[${header}]`, ...instructions,
      ...(params.negative ? [`Avoid: ${params.negative}`] : []),
      ...(destination.id === "google-flow-image"
        ? ["Use Flow's separate daily image quota. Confirm a 0-credit cost in Flow. Video credits and Gemini API balances are separate."]
        : []),
      "Manual handoff only. Use free or subscription-included allowance only. Do not use purchased credits, paid top-ups, auto-recharge, or postpaid usage. Recheck the provider's current balance and cost before generation; this pack does not enforce billing limits.",
    ].join("\n"),
    externalUrl: destination.url,
    externalLabel: destination.label,
    structuredPayload: Object.freeze({
      schema: "toonstudio.generative-handoff/2",
      kind,
      target: destination.id,
      manualOnly: true,
      spendingPolicy: HANDOFF_SPENDING_POLICY,
      prompt: params.prompt,
      negative: params.negative,
      aspect: params.aspect,
      aspectRatio: params.aspectRatio,
      ...(destination.id === "google-flow-image" ? {
        // 수동 확인 진술만 받는다. 계정의 실제 남은 한도·재설정 시각은 조회하지 않는다.
        allowance: Object.freeze({
          kind: "daily-image-quota",
          expectedCreditCost: 0,
          remaining: null,
          resetAt: null,
          verification: "user-declared",
          providerBalanceQueried: false,
          confirmInProvider: true,
        }),
      } : {}),
      ...(kind === "image-to-video"
        ? { resolution: params.resolution, frames: params.frames, fps: VIDEO_FRAMES_PER_SECOND, durationSeconds: params.durationSeconds, keyframes }
        : kind === "render-to-2d"
          ? { resolution: params.resolution, strength: params.strength }
          : { outputFormat: "glb", geometryConstraints: Object.freeze(["manifold-solid", "metric-scale", "gltf-y0-grounded"]) }),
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
  // 키 등록이나 시뮬레이션은 현재 원고·공급자별 확인을 대신할 수 없다.
  const published = input.manuscriptVisibility === "published";
  const sensitive = published && (containsSensitiveAiText(input.prompt) || containsSensitiveAiText(input.negative));
  const privacyBlocked = !published || sensitive;
  const destination = handoffDestination(input);
  const exhausted = new Set<GenerativeRoutingTier>(input.exhaustedTiers ?? []);

  const handoffBlock: HandoffBlock | null = !published ? "privacy-blocked"
    : sensitive ? "sensitive-input"
    : exhausted.has("cloud-free-credit") ? "exhausted"
    : input.simulation ? "simulation"
    : !destination ? "approval-required"
    : null;
  const params = normalizeParams(input);
  const tier1Usable = !privacyBlocked && input.hasUserApiKey === true && !exhausted.has("user-key");
  const tier2Usable = !privacyBlocked && !exhausted.has("cloud-free-credit");
  const tier3Exhausted = exhausted.has("local-gpu");

  const activeTier: GenerativeRoutingTier = tier1Usable
    ? "user-key"
    : tier2Usable
      ? "cloud-free-credit"
      : "local-gpu";

  const tier1Status: GenerativeTierStatus = !input.hasUserApiKey
    ? "unconfigured"
    : privacyBlocked
      ? "privacy-blocked"
      : exhausted.has("user-key")
        ? "exhausted"
        : activeTier === "user-key"
          ? "active"
          : "standby";

  const tier2Status: GenerativeTierStatus = privacyBlocked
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
            ko: "개인 키는 별도 요금이 발생할 수 있어요. 무료 크레딧과 구분해 확인하세요.",
            en: "Personal API use may incur charges separate from free credits.",
          }
        : tier1Status === "privacy-blocked"
          ? { ko: "개인 키로도 보호 중인 원고를 보내지 않아요.", en: "Protected material stays off personal APIs too." }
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
    quotaSummary: privacyBlocked
      ? { ko: "개인 키 한도를 모두 써도 이 단계는 건너뛰어요.", en: "This tier stays blocked even if your key runs out of credits." }
      : catalog.freePoolQuota,
    status: tier2Status,
    statusLabel: STATUS_LABELS[tier2Status],
    detail:
      tier2Status === "privacy-blocked"
        ? {
            ko: "미공개 원고나 개인정보가 포함된 입력은 외부로 옮길 수 없어요.",
            en: "Only public material without personal data can be handed off.",
          }
        : tier2Status === "active"
          ? {
              ko: "제공자별 조건을 확인한 뒤 프롬프트를 직접 옮길 수 있어요.",
              en: "Check the provider terms before copying a prompt.",
            }
          : tier2Status === "exhausted"
            ? {
                ko: "무료·보유 크레딧이 소진돼 외부 전달을 중단했어요.",
                en: "Handoff is blocked because credits are exhausted.",
              }
            : {
                ko: "무료 크레딧으로 직접 옮길 때는 해당 서비스의 조건을 확인해 주세요.",
                en: "Check the service terms before a manual free-credit handoff.",
              },
    externalUrl: handoffBlock ? undefined : destination?.url,
    externalLabel: handoffBlock ? undefined : destination?.label,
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
              ko: "3개 단계가 모두 소진돼 외부 전달을 중단했어요. 외부 서비스의 결제 설정은 바꾸지 않으며 직접 제작 도구를 사용할 수 있어요.",
              en: "All three tiers are exhausted, so handoff has stopped. External billing settings are unchanged; use the direct studio tools instead.",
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
  const payload = buildModePayload(input.kind, params, destination, handoffBlock);
  const allTiersExhausted = !tier1Usable && !tier2Usable && tier3Exhausted;

  return {
    kind: input.kind,
    modeTitle: mode.title,
    cascadeOrder: GENERATIVE_TIER_ORDER,
    activeTier,
    activeTierItem,
    tiers,
    spendingPolicy: {
      ...HANDOFF_SPENDING_POLICY,
      confirmationLabel: {
        ko: "무료·구독 포함분만 요청 · 실제 잔액·비용 확인",
        en: "Free or included allowance only · verify balance and cost",
      },
    },
    unblockedWithoutLocalGpu: activeTier === "user-key" || activeTier === "cloud-free-credit",
    allTiersExhausted,
    localGpuReady: input.managedRuntimeReady && !tier3Exhausted,
    handoffBlock,
    payload,
    localGpuVramGuide: LOCAL_GPU_VRAM_GUIDE,
    recommendedVramGb: catalog.recommendedVramGb,
    normalizedParams: handoffBlock ? { ...params, prompt: "", negative: "" } : params,
  };
}

/**
 * 외부 클라우드 도구(Google Flow · Cloudflare · Meshy) 및 팀 공유용 JSON 핸드오프 문자열을 생성한다.
 */
export function buildGenerativeHandoffJson(plan: GenerativeMediaRoutePlan): string {
  const target = creditDestinations(plan.kind).find((item) => item.id === plan.payload.targetId);
  if (plan.handoffBlock !== null || !target || plan.payload.externalUrl !== target.url
    || plan.activeTier === "local-gpu" || plan.allTiersExhausted
    || !["active", "standby"].includes(plan.tiers[1].status)
    || plan.spendingPolicy?.spendScope !== "free-or-included"
    || plan.spendingPolicy.requestedMaxOverageUsd !== 0 || plan.spendingPolicy.paidTopUpAllowed !== false
    || plan.spendingPolicy.billingGuardEnforced !== false || plan.spendingPolicy.providerBalanceVerified !== false
    || containsSensitiveAiText(plan.normalizedParams.prompt) || containsSensitiveAiText(plan.normalizedParams.negative)) {
    throw new Error("원고 공개 여부와 공급자별 보호·비용 조건을 확인한 뒤 전달할 수 있습니다.");
  }
  // 키 설정이나 임의로 추가된 필드는 직렬화하지 않는다.
  const payload = buildModePayload(plan.kind, plan.normalizedParams, target, null);
  return JSON.stringify(
    {
      schema: "toonstudio.generative-cloud-handoff/2",
      kind: plan.kind,
      modeTitle: plan.modeTitle.ko,
      spendingPolicy: HANDOFF_SPENDING_POLICY,
      cascadeOrder: plan.cascadeOrder,
      activeTier: plan.activeTier,
      localGpuReady: plan.localGpuReady,
      recommendedVramGb: plan.recommendedVramGb,
      manualOnly: true,
      payload: payload.structuredPayload,
      copyablePrompt: payload.copyablePrompt,
      tiers: plan.tiers.map((tier) => ({
        priority: tier.priority,
        tier: tier.tier,
        status: tier.status,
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
