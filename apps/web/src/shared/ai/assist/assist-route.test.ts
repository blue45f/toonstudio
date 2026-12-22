import { beforeEach, describe, expect, it } from "vitest";

import { getUserAiSnapshot, lockUserAi, setUserAiConfiguration } from "../user-ai-store";
import { EMPTY_AI_CONFIGURATION, EMPTY_AI_CONNECTION } from "../user-ai-types";

import { resolveAssistRoute } from "./assist-route";

describe("AI 보조 경로", () => {
  beforeEach(() => {
    lockUserAi(false);
  });

  it("등록한 Claude 키가 없으면 키를 만들지 않고 ToonStudio AI 관리형 경로를 쓴다", () => {
    expect(getUserAiSnapshot().configuration.connections).toHaveLength(0);
    setUserAiConfiguration({
      ...structuredClone(EMPTY_AI_CONFIGURATION),
      connections: [
        {
          ...structuredClone(EMPTY_AI_CONNECTION),
          id: "custom-openai",
          label: "Custom OpenAI Path",
          baseUrl: "https://models.github.ai/inference/api.anthropic.com",
          apiKey: "ghp_test_token_0000",
          textModel: "openai/gpt-4o-mini",
          imageModel: "",
          costPolicy: "provider-free-tier",
          priority: 10,
          apiKeys: undefined,
          models: undefined,
        },
      ],
    });
    const route = resolveAssistRoute();
    expect(route.managed).toBe(true);
    expect(route.apiKey).toBe("");
    // 환경변수 키로 연결을 몰래 만들지 않는다(브라우저 번들에 키를 넣는 경로를 없앴다).
    expect(getUserAiSnapshot().configuration.connections.map((connection) => connection.id)).toEqual(["custom-openai"]);
  });
});
