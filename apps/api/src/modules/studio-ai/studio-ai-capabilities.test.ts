import { describe, expect, it } from "vitest";

import {
  isCloudflareEmbeddingModel,
  isCloudflareImageModel,
  isGeminiEmbeddingModel,
  isGeminiVisionModel,
  isGroqTranscriptionModel,
  isGroqVisionModel,
  resolveStudioAiCapabilityProviders,
  studioAiCapabilityStatuses,
} from "./studio-ai-capabilities";
import { studioAiProviderStatuses } from "./studio-ai-provider";

const groqEnv = {
  NODE_ENV: "production",
  STUDIO_AI_FREE_POOL_ENABLED: "true",
  STUDIO_AI_FREE_GROQ_API_KEY: "groq-capability-key",
  STUDIO_AI_FREE_GROQ_CONFIRMED: "true",
};

describe("Studio AI capability registry — Groq 모달리티", () => {
  it("전사는 기존 Groq 키를 재사용해 신규 키 없이 등록된다", () => {
    const providers = resolveStudioAiCapabilityProviders("transcription", groqEnv);
    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      provider: "groq",
      capability: "transcription",
      model: "whisper-large-v3",
      configured: true,
      endpoint: "https://api.groq.com/openai/v1/audio/transcriptions",
    });
  });

  it("비전은 공식 문서의 현행 모델만 기본값으로 등록된다", () => {
    const providers = resolveStudioAiCapabilityProviders("vision", groqEnv);
    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      provider: "groq",
      capability: "vision",
      model: "qwen/qwen3.8-27b",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
    });
    expect(isGroqVisionModel("qwen/qwen3.8-27b")).toBe(true);
    // 문서에서 내려간 이전 비전 모델은 무료 경계에 넣지 않는다.
    expect(isGroqVisionModel("meta-llama/llama-4-scout-17b-16e-instruct")).toBe(false);
  });

  it("운영자 확인이 없으면 Groq 능력은 등록되지 않는다", () => {
    const { STUDIO_AI_FREE_GROQ_CONFIRMED: _unused, ...withoutConfirm } = groqEnv;
    expect(resolveStudioAiCapabilityProviders("transcription", withoutConfirm)).toEqual([]);
    expect(resolveStudioAiCapabilityProviders("vision", withoutConfirm)).toEqual([]);
    const status = studioAiCapabilityStatuses(withoutConfirm)
      .find((entry) => entry.capability === "transcription");
    expect(status).toMatchObject({ provider: "groq", configured: false });
  });

  it("allowlist 밖 모델로 바꾸면 조용히 넘어가지 않고 비활성화된다", () => {
    expect(resolveStudioAiCapabilityProviders("transcription", {
      ...groqEnv,
      STUDIO_AI_FREE_GROQ_TRANSCRIPTION_MODEL: "whisper-large-v3-turbo",
    })).toHaveLength(1);
    expect(isGroqTranscriptionModel("whisper-large-v3-turbo")).toBe(true);
    expect(resolveStudioAiCapabilityProviders("transcription", {
      ...groqEnv,
      STUDIO_AI_FREE_GROQ_TRANSCRIPTION_MODEL: "whisper-unreviewed",
    })).toEqual([]);
    expect(resolveStudioAiCapabilityProviders("vision", {
      ...groqEnv,
      STUDIO_AI_FREE_GROQ_VISION_MODEL: "meta-llama/llama-4-scout-17b-16e-instruct",
    })).toEqual([]);
  });

  it("상태에는 비밀값이 없고 능력별 모델과 약관 배지가 함께 노출된다", () => {
    const statuses = studioAiCapabilityStatuses(groqEnv);
    const transcription = statuses.find((entry) => entry.capability === "transcription");
    expect(transcription).toMatchObject({
      provider: "groq",
      model: "whisper-large-v3",
      configured: true,
      dataUsage: "no-training",
    });
    expect(JSON.stringify(statuses)).not.toContain("groq-capability-key");
  });
});

describe("Studio AI capability registry — Cloudflare 모달리티", () => {
  const cloudflareEnv = {
    NODE_ENV: "production",
    STUDIO_AI_FREE_POOL_ENABLED: "true",
    STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
    STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: "cloudflare-capability-token",
    STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED: "true",
  };

  it("이미지 생성은 무료 할당 확인 모델만 /ai/run endpoint로 등록된다", () => {
    const providers = resolveStudioAiCapabilityProviders("image-generation", cloudflareEnv);
    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      provider: "cloudflare",
      capability: "image-generation",
      model: "@cf/black-forest-labs/flux-1-schnell",
      configured: true,
      endpoint:
        "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/run/@cf/black-forest-labs/flux-1-schnell",
    });
    expect(isCloudflareImageModel("@cf/black-forest-labs/flux-1-schnell")).toBe(true);
    // Neurons가 수십 배인 계열은 무료 할당 등록에서 제외한다.
    expect(isCloudflareImageModel("@cf/leonardo/phoenix-1.0")).toBe(false);
    expect(isCloudflareImageModel("@cf/black-forest-labs/flux-2-dev")).toBe(false);
  });

  it.each([
    "@cf/stabilityai/stable-diffusion-xl-base-1.0",
    "@cf/runwayml/stable-diffusion-v1-5-inpainting",
    "@cf/bytedance/stable-diffusion-xl-lightning",
    "@cf/lykon/dreamshaper-8-lcm",
  ])("2026-11-20 종료 이미지 모델 %s는 운영 override로도 등록되지 않는다", (model) => {
    expect(resolveStudioAiCapabilityProviders("image-generation", {
      ...cloudflareEnv,
      STUDIO_AI_FREE_CLOUDFLARE_IMAGE_MODEL: model,
    })).toEqual([]);
  });

  it("임베딩은 다국어 bge-m3만 등록되고 영어 전용 모델은 제외된다", () => {
    const providers = resolveStudioAiCapabilityProviders("embedding", cloudflareEnv);
    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      provider: "cloudflare",
      capability: "embedding",
      model: "@cf/baai/bge-m3",
      configured: true,
    });
    expect(isCloudflareEmbeddingModel("@cf/baai/bge-m3")).toBe(true);
    expect(isCloudflareEmbeddingModel("@cf/baai/bge-large-en-v1.5")).toBe(false);
    expect(resolveStudioAiCapabilityProviders("embedding", {
      ...cloudflareEnv,
      STUDIO_AI_FREE_CLOUDFLARE_EMBEDDING_MODEL: "@cf/baai/bge-large-en-v1.5",
    })).toEqual([]);
  });

  it("2026-11-20 종료 embeddinggemma-300m은 운영 override로도 등록되지 않는다", () => {
    expect(resolveStudioAiCapabilityProviders("embedding", {
      ...cloudflareEnv,
      STUDIO_AI_FREE_CLOUDFLARE_EMBEDDING_MODEL: "@cf/google/embeddinggemma-300m",
    })).toEqual([]);
  });

  it("chat 무료 모델 allowlist 밖이면 계정 자체가 미구성이라 미디어 능력도 등록되지 않는다", () => {
    for (const model of ["@cf/qwen/qwen3-30b-a3b-fp8", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"]) {
      const disabledEnv = { ...cloudflareEnv, STUDIO_AI_FREE_CLOUDFLARE_MODEL: model };
      const disabledStatuses = studioAiCapabilityStatuses(disabledEnv);
      for (const capability of ["image-generation", "embedding"] as const) {
        expect(resolveStudioAiCapabilityProviders(capability, disabledEnv)).toEqual([]);
        expect(disabledStatuses.find((entry) => entry.capability === capability))
          .toMatchObject({ provider: "cloudflare", configured: false });
      }
    }
    const statuses = studioAiCapabilityStatuses(cloudflareEnv);
    expect(statuses.find((entry) => entry.capability === "image-generation"))
      .toMatchObject({ provider: "cloudflare", configured: true });
    expect(JSON.stringify(statuses)).not.toContain("cloudflare-capability-token");
  });
});

describe("Studio AI provider 데이터 약관 배지", () => {
  it("무료 티어 학습 사용이 명시된 제공자는 training 배지를 단다", () => {
    const statuses = studioAiProviderStatuses({
      NODE_ENV: "production",
      STUDIO_AI_FREE_POOL_ENABLED: "true",
    });
    const byId = new Map(statuses.map((status) => [status.id, status]));
    expect(byId.get("gemini")).toMatchObject({ dataUsage: "training" });
    expect(byId.get("mistral")).toMatchObject({ dataUsage: "training" });
    expect(byId.get("groq")).toMatchObject({ dataUsage: "no-training" });
    expect(byId.get("cloudflare")).toMatchObject({ dataUsage: "no-training" });
    expect(byId.get("openrouter")).toMatchObject({ dataUsage: "varies" });
    // 확인되지 않은 제공자를 안전하다고 단정하지 않는다.
    expect(byId.get("sambanova")).toMatchObject({ dataUsage: "unconfirmed" });
    for (const status of statuses) {
      expect(status.dataTermsLabel.length).toBeGreaterThan(0);
    }
  });
});

describe("Studio AI capability registry — Gemini 무료 멀티모달 확장", () => {
  const geminiEnv = {
    NODE_ENV: "production",
    STUDIO_AI_FREE_POOL_ENABLED: "true",
    STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: "true",
    STUDIO_AI_FREE_GEMINI_API_KEY: "gemini-capability-secret-key",
    STUDIO_AI_FREE_GEMINI_CONFIRMED: "true",
  };

  it("기존 Gemini 무료 키를 재사용해 신규 키·과금 없이 비전(vision)과 임베딩(embedding)을 등록한다", () => {
    const visionProviders = resolveStudioAiCapabilityProviders("vision", geminiEnv);
    expect(visionProviders).toHaveLength(1);
    expect(visionProviders[0]).toMatchObject({
      provider: "gemini",
      capability: "vision",
      model: "gemini-3.8-flash",
      configured: true,
      endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    });

    const flash25Providers = resolveStudioAiCapabilityProviders("vision", {
      ...geminiEnv,
      STUDIO_AI_FREE_GEMINI_VISION_MODEL: "gemini-2.5-flash",
    });
    expect(flash25Providers).toHaveLength(1);
    expect(flash25Providers[0]).toMatchObject({
      provider: "gemini",
      capability: "vision",
      model: "gemini-2.5-flash",
      configured: true,
    });

    const embeddingProviders = resolveStudioAiCapabilityProviders("embedding", geminiEnv);
    expect(embeddingProviders).toHaveLength(1);
    expect(embeddingProviders[0]).toMatchObject({
      provider: "gemini",
      capability: "embedding",
      model: "gemini-embedding-001",
      configured: true,
      endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/embeddings",
    });

    expect(isGeminiVisionModel("gemini-3.8-flash")).toBe(true);
    expect(isGeminiVisionModel("gemini-2.5-flash")).toBe(true);
    expect(isGeminiVisionModel("gemini-2.5-pro")).toBe(false);
    expect(isGeminiEmbeddingModel("gemini-embedding-001")).toBe(true);
    expect(isGeminiEmbeddingModel("text-embedding-004")).toBe(false);
  });

  it("운영 확인 누락·원고 보호 미동의·allowlist 밖 유료 모델 override 시 fail-closed로 비활성화한다", () => {
    const { STUDIO_AI_FREE_GEMINI_CONFIRMED: _confirmed, ...withoutConfirm } = geminiEnv;
    expect(resolveStudioAiCapabilityProviders("vision", withoutConfirm)).toEqual([]);
    expect(resolveStudioAiCapabilityProviders("embedding", withoutConfirm)).toEqual([]);

    const { STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: _training, ...withoutConsent } = geminiEnv;
    expect(resolveStudioAiCapabilityProviders("vision", withoutConsent)).toEqual([]);
    expect(resolveStudioAiCapabilityProviders("embedding", withoutConsent)).toEqual([]);
    // 명시 opt-in 옵션으로만 허용된다.
    expect(
      resolveStudioAiCapabilityProviders("vision", withoutConsent, { allowTrainingProviders: true }),
    ).toHaveLength(1);

    // 유료 전용 모델 override는 조용히 넘어가지 않고 비활성화한다.
    expect(
      resolveStudioAiCapabilityProviders("vision", {
        ...geminiEnv,
        STUDIO_AI_FREE_GEMINI_VISION_MODEL: "gemini-2.5-pro",
      }),
    ).toEqual([]);
    expect(
      resolveStudioAiCapabilityProviders("embedding", {
        ...geminiEnv,
        STUDIO_AI_FREE_GEMINI_EMBEDDING_MODEL: "text-embedding-004",
      }),
    ).toEqual([]);
  });

  it("Groq·Cloudflare와 함께 구성돼도 학습 비사용 우선순위를 유지하고 상태 응답에 키를 노출하지 않는다", () => {
    const combinedEnv = {
      ...geminiEnv,
      STUDIO_AI_FREE_GROQ_API_KEY: "groq-combined-key",
      STUDIO_AI_FREE_GROQ_CONFIRMED: "true",
      STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
      STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: "cf-combined-token",
      STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED: "true",
    };

    expect(resolveStudioAiCapabilityProviders("vision", combinedEnv).map((item) => item.provider)).toEqual([
      "groq",
      "gemini",
    ]);
    expect(resolveStudioAiCapabilityProviders("embedding", combinedEnv).map((item) => item.provider)).toEqual([
      "cloudflare",
      "gemini",
    ]);

    const statuses = studioAiCapabilityStatuses(combinedEnv);
    expect(statuses.find((entry) => entry.provider === "gemini" && entry.capability === "vision")).toMatchObject({
      model: "gemini-3.8-flash",
      configured: true,
      dataUsage: "training",
    });
    expect(statuses.find((entry) => entry.provider === "gemini" && entry.capability === "embedding")).toMatchObject({
      model: "gemini-embedding-001",
      configured: true,
      dataUsage: "training",
    });
    const serialized = JSON.stringify(statuses);
    expect(serialized).not.toContain("gemini-capability-secret-key");
    expect(serialized).not.toContain("groq-combined-key");
    expect(serialized).not.toContain("cf-combined-token");
  });
});
