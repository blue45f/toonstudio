import { describe, expect, it } from "vitest";

import { EMPTY_AI_CONFIGURATION, type UserAiConfiguration, type UserAiConnection } from "@/shared/ai/user-ai-types";

import { hasStudioPersonalImageRoute } from "./studio-ai-personal-image-route";

function connection(id: string, capability: "text" | "image", model: string): UserAiConnection {
  return {
    id,
    label: id,
    baseUrl: "https://api.example.invalid/v1",
    apiKey: `key-${id}`,
    textModel: capability === "text" ? model : "",
    imageModel: capability === "image" ? model : "",
    imageGenerationPath: "/images/generations",
    imageEditPath: "/images/edits",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "user-funded-byok",
    paidAutoUse: true,
    enabled: true,
    priority: 100,
    apiKeys: [{ id: `${id}-key`, label: "key", apiKey: `key-${id}`, enabled: true, priority: 100 }],
    models: [{ id: `${id}-model`, label: model, model, capability, enabled: true, priority: 100 }],
  };
}

function configuration(connections: UserAiConnection[], assignments: Partial<UserAiConfiguration["assignments"]>): UserAiConfiguration {
  return {
    ...EMPTY_AI_CONFIGURATION,
    connections,
    assignments: { ...EMPTY_AI_CONFIGURATION.assignments, ...assignments },
    routing: { ...EMPTY_AI_CONFIGURATION.routing!, allowPaidFallback: true },
  };
}

describe("개인 키 이미지 경로 판정", () => {
  it("이미지 모델이 있는 이미지 연결이 있을 때만 참이다", () => {
    expect(hasStudioPersonalImageRoute(configuration([connection("img", "image", "gpt-image-1")], { image: "img" }))).toBe(true);
  });

  it("텍스트 키만 있으면 거짓이라 서버 무료 이미지 경로를 쓴다", () => {
    expect(hasStudioPersonalImageRoute(configuration([connection("txt", "text", "gemini-text")], { text: "txt" }))).toBe(false);
  });

  it("연결이 없거나 꺼져 있으면 거짓이다", () => {
    expect(hasStudioPersonalImageRoute(EMPTY_AI_CONFIGURATION)).toBe(false);
    expect(hasStudioPersonalImageRoute(configuration([{ ...connection("img", "image", "gpt-image-1"), enabled: false }], { image: "img" }))).toBe(false);
  });
});
