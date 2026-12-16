import { describe, expect, it } from "vitest";

import {
  buildStudioAgentRouteStates,
  resolveStudioAgentEntry,
} from "./studio-agent-entry";

const READY = { textConfigured: true, imageConfigured: true } as const;

describe("에이전트 단일 진입", () => {
  it("한 줄 지시를 기존 패널 경로로 보낸다", () => {
    expect(
      resolveStudioAgentEntry({ prompt: "이 컷 채색해 줘", context: READY }).routeState
        ?.route.id,
    ).toBe("colorize");
    expect(
      resolveStudioAgentEntry({ prompt: "대사 다듬어 줘", context: READY }).routeState
        ?.route.id,
    ).toBe("dialogue");
    expect(
      resolveStudioAgentEntry({ prompt: "후보 비교하고 승인할래", context: READY })
        .routeState?.route.id,
    ).toBe("review-queue");
  });

  it("직접 고른 경로가 키워드보다 먼저다", () => {
    const resolution = resolveStudioAgentEntry({
      prompt: "배경 그려줘",
      chosenRouteId: "dialogue",
      context: READY,
    });
    expect(resolution.routeState?.route.id).toBe("dialogue");
    expect(resolution.matchedBy).toBe("choice");
  });

  it("연결이 없으면 막힌 이유와 같은 단계 대안을 준다", () => {
    const resolution = resolveStudioAgentEntry({
      prompt: "배경 그려줘",
      context: { textConfigured: true, imageConfigured: false },
    });
    expect(resolution.routeState?.available).toBe(false);
    expect(resolution.routeState?.blockedReasonKo).toContain("이미지 AI 연결");
    expect(resolution.alternative?.available).toBe(true);
  });

  it("화면에서 열 수 없는 경로는 그 사실을 적는다", () => {
    const states = buildStudioAgentRouteStates({
      ...READY,
      availableRouteIds: ["background", "dialogue"],
    });
    const colorize = states.find((item) => item.route.id === "colorize");
    expect(colorize?.available).toBe(false);
    expect(colorize?.blockedReasonKo).toContain("이 화면에서는 열 수 없어요");
  });

  it("맞는 경로가 없으면 고르라고 한다", () => {
    const resolution = resolveStudioAgentEntry({ prompt: "음", context: READY });
    expect(resolution.routeState).toBeNull();
    expect(resolution.summaryKo).toContain("골라 주세요");
  });
});
