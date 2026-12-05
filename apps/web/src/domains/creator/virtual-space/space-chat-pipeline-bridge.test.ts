import { describe, expect, it } from "vitest";

import {
  SPACE_CHAT_STAGE_TAGS,
  applySpaceChatStageTag,
  formatSpaceChatRoomJumpLabel,
  parseSpaceChatPipelineIntent,
} from "./space-chat-pipeline-bridge";

describe("space-chat-pipeline-bridge", () => {
  it("exposes 6 active stage tags and replaces existing stage tags cleanly within max length", () => {
    expect(SPACE_CHAT_STAGE_TAGS).toHaveLength(6);
    expect(applySpaceChatStageTag("18컷 확인 부탁해요", "[채색]")).toBe("[채색] 18컷 확인 부탁해요");
    expect(applySpaceChatStageTag("[선화] 18컷 확인 부탁해요", "[채색]")).toBe("[채색] 18컷 확인 부탁해요");
    expect(applySpaceChatStageTag("@all [선화] 모여 주세요", "[검수]")).toBe("@all [검수] 모여 주세요");
    expect(applySpaceChatStageTag("가".repeat(140), "[채색]", 20).length).toBeLessThanOrEqual(20);
  });

  it("parses structured arrow handoff messages into episode, cut, transition, and canonical room id", () => {
    const intent = parseSpaceChatPipelineIntent(
      "[긴급 인계] EP.12 #18컷 · 선화 → 채색 (담당: 채색팀) — 역광 레이어 분리 완료",
    );
    expect(intent).not.toBeNull();
    expect(intent).toMatchObject({
      episodeLabel: "EP.12",
      cutLabel: "#18컷",
      fromStage: "line",
      toStage: "color",
      targetStage: "color",
      roomId: "hq-color-lab",
      urgent: true,
    });
    expect(formatSpaceChatRoomJumpLabel(intent!.targetStage)).toBe("채색실 이동");
  });

  it("parses natural Korean webtoon production chat with episode 화 and cut range", () => {
    const intent = parseSpaceChatPipelineIntent("[채색] 5화 24-26컷 밑색 분리 완료했어요!");
    expect(intent).toMatchObject({
      episodeLabel: "EP.05",
      cutLabel: "#24-26컷",
      fromStage: "line",
      toStage: "color",
      targetStage: "color",
      roomId: "hq-color-lab",
      urgent: false,
    });
  });

  it("supports stage room callouts without cut numbers while ignoring casual chat", () => {
    const roomOnly = parseSpaceChatPipelineIntent("@all [검수] 지금 PD 리뷰룸으로 모여 주세요");
    expect(roomOnly).toMatchObject({
      cutLabel: null,
      targetStage: "review",
      roomId: "hq-review-room",
    });

    expect(parseSpaceChatPipelineIntent("안녕하세요 오늘 점심 메뉴 추천해 주세요")).toBeNull();
    expect(parseSpaceChatPipelineIntent("   ")).toBeNull();
  });
});
