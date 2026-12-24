import { describe, expect, it } from "vitest";

import { generativeRequest } from "./generative-ai-request-policy";

const PAGE = "https://www.toonstudio.cloud";
const API = "https://api.toonstudio.cloud";
const ask = (method: string, path: string) => {
  const url = new URL(path, PAGE);
  return generativeRequest({ method, url, own: [PAGE, API].includes(url.origin) });
};

describe("생성형 AI 요청 가리기: 우리 서버", () => {
  it.each([
    ["POST", "/api/studio-ai/chat", "answer"],
    ["POST", "/api/studio-ai/chat/stream?x=1", "answer"],
    ["POST", "/api/studio/ai/creative-assist", "answer"],
    ["POST", "/api/creator-intelligence/custom-voices/voice-1/convert", "answer"],
    ["POST", "/api/creator/assets/generate", "answer"],
    ["POST", "/api/support/conversations/abc/retry", "answer"],
    ["POST", "/api/studio-ai/3d/jobs", "submission"],
    ["PUT", "/api/studio-ai/inference/uploads/u1/chunks/3", "submission"],
    ["POST", "/api/creator-intelligence/custom-voices", "submission"],
  ] as const)("%s %s 는 %s로 막는다", (method, path, kind) => {
    expect(ask(method, path)).toEqual({ kind, api: true });
    expect(ask(method, API + path)).toEqual({ kind, api: true });
  });

  it.each([
    ["POST", "/api/studio-ai/3d/jobs/j1/advance"],
    ["POST", "/api/studio-ai/3d/jobs/j1/cancel"],
    ["POST", "/api/studio-ai/motion/artifacts/a1?kind=video"],
    ["PUT", "/api/studio-ai/scenario-node/projects/p1"],
    ["PATCH", "/api/studio-ai/comic-director/sessions/s1/jobs/j1"],
    ["POST", "/api/creator-intelligence/custom-voices/v1/refresh"],
    ["POST", "/api/customer-support/ai-chat/autofill-ticket"],
    // 이름이 비슷할 뿐 AI가 아닌 길.
    ["PUT", "/api/studio/projects/p1/document"],
    ["POST", "/api/studio/space/rooms"],
    ["POST", "/api/studio-aid/requests"],
    ["POST", "/api/production/public-reviews/p1/r1/responses"],
    ["POST", "/api/creator/marketplace/resources"],
  ] as const)("%s %s 는 지나간다", (method, path) => {
    expect(ask(method, path)).toBeNull();
    expect(ask(method, API + path)).toBeNull();
  });

  it("표에 없는 새 쓰기 길은 막고, 보내는 중이던 것은 건드리지 않는다", () => {
    expect(ask("POST", "/api/studio-ai/brand-new/thing")).toEqual({ kind: "submission", api: true });
    expect(ask("POST", "/api/studio-ai/brand-new/thing/cancel")).toBeNull();
  });

  it.each(["GET", "HEAD", "DELETE", "OPTIONS"])("%s 는 어디로 가든 지나간다", (method) => {
    for (const url of ["/api/studio-ai/chat", "https://api.openai.com/v1/chat/completions", "https://queue.fal.run/fal-ai/flux-lora"]) {
      expect(ask(method, url)).toBeNull();
    }
  });
});

describe("생성형 AI 요청 가리기: AI 회사와 작가의 서버", () => {
  it.each([
    ["POST", "https://api.openai.com/v1/chat/completions", "answer"],
    ["POST", "https://eu.openrouter.ai/api/v1/chat/completions", "answer"],
    ["POST", "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", "answer"],
    ["POST", "https://generativelanguage.googleapis.com/upload/v1beta/files", "answer"],
    ["POST", "https://workspace-1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions", "answer"],
    ["POST", "https://rest.alpha.fal.ai/storage/upload/initiate", "answer"],
    ["POST", "https://queue.fal.run/fal-ai/flux-lora", "submission"],
    ["POST", "https://my-server.example/v1/chat/completions", "answer"],
    ["POST", "http://127.0.0.1:11434/v1/responses", "answer"],
    ["POST", "http://127.0.0.1:8188/prompt", "submission"],
    ["POST", "http://127.0.0.1:8188/upload/image", "submission"],
  ] as const)("%s %s 는 %s로 막는다", (method, url, kind) => {
    expect(ask(method, url)).toEqual({ kind, api: false });
  });

  it.each([
    ["POST", "https://api.openai.com/v1/audio/transcriptions"],
    ["POST", "https://api.groq.com/openai/v1/audio/transcriptions"],
    ["POST", "https://queue.fal.run/fal-ai/wizper"],
    ["POST", "https://queue.fal.run/fal-ai/bria/background/remove"],
    ["PUT", "https://queue.fal.run/fal-ai/flux-lora/requests/r1/cancel"],
    // 주소 끝이 비슷할 뿐인 다른 서비스.
    ["POST", "https://survey.example/api/surveys/app/responses"],
    ["POST", "https://chat.example/api/conversations/c1/messages"],
    ["POST", "https://notopenai.com/v1/files"],
    ["PUT", "https://my-server.example/v1/chat/completions"],
  ] as const)("%s %s 는 지나간다", (method, url) => {
    expect(ask(method, url)).toBeNull();
  });

  it.each(["blob:https://www.toonstudio.cloud/1", "data:text/plain,hello"])("%s 처럼 밖으로 나가지 않는 주소는 보지 않는다", (url) => {
    expect(ask("POST", url)).toBeNull();
  });
});
