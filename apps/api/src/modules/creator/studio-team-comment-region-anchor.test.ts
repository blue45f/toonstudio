import { describe, expect, it } from "vitest";

import { StudioTeamCommentAnchorSchema } from "./studio-team-comment.dto";
import { hashStudioTeamCommentMutation } from "./studio-team-comment.repository";

const region = {
  type: "region",
  pageId: "page-1",
  x: 0.1,
  y: 0.2,
  width: 0.3,
  height: 0.25,
} as const;

describe("팀 댓글 영역 앵커", () => {
  it("페이지 안의 영역 앵커를 받는다", () => {
    expect(StudioTeamCommentAnchorSchema.parse(region)).toEqual(region);
    expect(
      StudioTeamCommentAnchorSchema.safeParse({
        ...region,
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      }).success,
    ).toBe(true);
  });

  it("핀보다 작은 영역과 페이지를 벗어난 영역을 거절한다", () => {
    expect(
      StudioTeamCommentAnchorSchema.safeParse({ ...region, width: 0.009 }).success,
    ).toBe(false);
    expect(
      StudioTeamCommentAnchorSchema.safeParse({ ...region, height: 0 }).success,
    ).toBe(false);
    expect(
      StudioTeamCommentAnchorSchema.safeParse({ ...region, x: 0.8, width: 0.3 })
        .success,
    ).toBe(false);
    expect(
      StudioTeamCommentAnchorSchema.safeParse({ ...region, zoom: 2 }).success,
    ).toBe(false);
  });

  it("영역 크기가 다르면 멱등 해시가 다르다", () => {
    const base = hashStudioTeamCommentMutation({
      operation: "thread_create",
      anchor: region,
      body: "이 영역을 봐주세요",
      mentions: [],
    });
    const resized = hashStudioTeamCommentMutation({
      operation: "thread_create",
      anchor: { ...region, width: 0.31 },
      body: "이 영역을 봐주세요",
      mentions: [],
    });
    expect(resized).not.toBe(base);
  });
});
