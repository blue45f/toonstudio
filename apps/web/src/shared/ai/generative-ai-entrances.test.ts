import { afterEach, describe, expect, it } from "vitest";

import { mayShowEntrance } from "./generative-ai-entrances";
import { setGenerativeAiOn } from "./generative-ai-switch";

const GENERATIVE = [
  "ai.assist",
  "action:ai",
  "/studio/ai-lab",
  "/studio/ai-lab/",
  "/studio/ai-lab#ai-credit-playbook",
  "/studio/ai-runtime?source=menu",
  "/ai",
  "/character-chat",
  "/character-chat?work=blue-moon",
  "/studio/generate",
  "/studio/generate?view=tools&id=work-a",
];

const ORDINARY = [
  "file.save",
  "action:background3d",
  "/studio",
  "/studio/story-tools",
  "/settings/ai",
  "/studio/ai-settings",
  "/character-chat/manage",
  // 컷을 손으로 그리는 화면이다.
  "/studio/generate?document=cut-1",
  "/airport",
  "https://example.com/ai",
];

afterEach(() => { setGenerativeAiOn(true); });

describe("생성형 AI 입구", () => {
  it.each([...GENERATIVE, ...ORDINARY])("켜져 있으면 %s 입구를 그대로 보인다", (target) => {
    expect(mayShowEntrance(target)).toBe(true);
  });

  it.each(GENERATIVE)("꺼져 있으면 %s 입구를 보이지 않는다", (target) => {
    setGenerativeAiOn(false);
    expect(mayShowEntrance(target)).toBe(false);
  });

  it.each(ORDINARY)("꺼져 있어도 %s 입구는 남는다", (target) => {
    setGenerativeAiOn(false);
    expect(mayShowEntrance(target)).toBe(true);
  });

  it("화면이 구독한 값을 넘기면 그 값으로 답한다", () => {
    expect(mayShowEntrance("ai.assist", false)).toBe(false);
    setGenerativeAiOn(false);
    expect(mayShowEntrance("ai.assist", true)).toBe(true);
  });
});
