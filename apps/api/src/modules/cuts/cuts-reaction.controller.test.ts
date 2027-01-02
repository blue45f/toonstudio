import { describe, expect, it, vi } from "vitest";

import { CutsReactionController } from "./cuts-reaction.controller";
import type { CutsReactionRepository } from "./cuts-reaction.repository";

const state = { clipId: "clip-1", views: 3, likes: 2, liked: true, viewed: true };

function controller(repository: Partial<CutsReactionRepository>) {
  return new CutsReactionController({
    setViewed: vi.fn().mockResolvedValue(state),
    setLiked: vi.fn().mockResolvedValue(state),
    list: vi.fn().mockResolvedValue([state]),
    ...repository,
  });
}

describe("CutsReactionController", () => {
  it("로그인 없이는 거절한다", async () => {
    await expect(controller({}).view(undefined, "clip-1")).rejects.toMatchObject({
      status: 401,
    });
    await expect(controller({}).reactions(undefined, "clip-1")).rejects.toMatchObject({
      status: 401,
    });
  });

  it("조회·좋아요·취소를 상태 설정형으로 위임한다", async () => {
    const setViewed = vi.fn().mockResolvedValue(state);
    const setLiked = vi.fn().mockResolvedValue(state);
    const target = controller({ setViewed, setLiked });
    await target.view("user-1", "clip-1");
    await target.like("user-1", "clip-1");
    await target.unlike("user-1", "clip-1");
    expect(setViewed).toHaveBeenCalledWith("user-1", "clip-1");
    expect(setLiked).toHaveBeenNthCalledWith(1, "user-1", "clip-1", true);
    expect(setLiked).toHaveBeenNthCalledWith(2, "user-1", "clip-1", false);
  });

  it("클립 식별자 형식이 틀리면 거절한다", async () => {
    await expect(controller({}).like("user-1", "../etc")).rejects.toMatchObject({
      status: 400,
    });
    await expect(controller({}).reactions("user-1", "ok-1,bad id")).rejects.toMatchObject({
      status: 400,
    });
  });

  it("목록 조회는 중복을 제거하고 상한을 둔다", async () => {
    const list = vi.fn().mockResolvedValue([state]);
    await controller({ list }).reactions("user-1", "clip-1,clip-1,clip-2");
    expect(list).toHaveBeenCalledWith("user-1", ["clip-1", "clip-2"]);
  });
});
