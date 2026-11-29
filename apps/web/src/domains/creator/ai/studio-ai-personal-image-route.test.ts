import { describe, expect, it } from "vitest";

import { EMPTY_AI_CONFIGURATION, type UserAiConfiguration, type UserAiConnection } from "@/shared/ai/user-ai-types";

import { hasStudioPersonalImageRoute, studioPersonalImageRoutes } from "./studio-ai-personal-image-route";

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

  it("자동 사용에 동의하지 않은 유료 이미지 키는 개인 경로가 아니다(동의 없이 과금하지 않는다)", () => {
    const unconsented = { ...connection("img", "image", "gpt-image-1"), paidAutoUse: false };
    expect(hasStudioPersonalImageRoute(configuration([unconsented], { image: "img" }))).toBe(false);
    // 유료 키 자동 사용 자체를 끈 경우도 같다.
    const paidOff = configuration([connection("img", "image", "gpt-image-1")], { image: "img" });
    expect(hasStudioPersonalImageRoute({ ...paidOff, routing: { ...paidOff.routing!, allowPaidFallback: false } })).toBe(false);
  });

  it("키나 주소가 빈 연결은 쓰지 않고, 쓸 수 있는 경로를 순서대로 돌려준다", () => {
    const noKey = { ...connection("nokey", "image", "gpt-image-1"), apiKey: "", apiKeys: [{ id: "nokey-key", label: "key", apiKey: "", enabled: true, priority: 100 }] };
    expect(hasStudioPersonalImageRoute(configuration([noKey], { image: "nokey" }))).toBe(false);
    const routes = studioPersonalImageRoutes(configuration([connection("img", "image", "gpt-image-1")], { image: "img" }));
    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatchObject({ baseUrl: "https://api.example.invalid/v1", imageModel: "gpt-image-1" });
  });

  it("동의하지 않은 유료 키가 앞에 있어도 쓰는 경로는 자동으로 써도 되는 연결이다(출처·요청이 같은 경로)", () => {
    const unconsented = { ...connection("paid", "image", "gpt-image-1"), paidAutoUse: false, priority: 1 };
    const consented = { ...connection("consented", "image", "flux-pro"), priority: 50 };
    const routes = studioPersonalImageRoutes(configuration([unconsented, consented], { image: "paid" }));
    expect(routes.map((route) => route.id)).toEqual(["consented"]);
    expect(routes[0]?.imageModel).toBe("flux-pro");
  });

  it("연결이 없거나 꺼져 있으면 거짓이다", () => {
    expect(hasStudioPersonalImageRoute(EMPTY_AI_CONFIGURATION)).toBe(false);
    expect(hasStudioPersonalImageRoute(configuration([{ ...connection("img", "image", "gpt-image-1"), enabled: false }], { image: "img" }))).toBe(false);
  });
});
