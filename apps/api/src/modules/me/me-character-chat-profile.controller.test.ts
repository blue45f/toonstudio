import { describe, expect, it, vi } from "vitest";

import { MeCharacterChatProfileController } from "./me-character-chat-profile.controller";
import type { MeCharacterChatProfileRepository } from "./me-character-chat-profile.repository";

const profile = {
  id: "profile-1",
  characterName: "하루",
  workTitle: "봄의 기록",
  workSlug: null,
  authorName: "작가",
  description: "",
  personality: "차분하다",
  speechStyle: "존댓말",
  worldview: "",
  greeting: "",
  forbiddenTopics: [],
  appearanceHint: "",
  avatarUrl: null,
  canonSheetId: null,
  chatEnabled: false,
  isDemo: false,
  ownerId: "user-1",
  createdAt: "2027-01-02T00:00:00.000Z",
  updatedAt: "2027-01-02T00:00:00.000Z",
};

function controller(repository: Partial<MeCharacterChatProfileRepository>) {
  return new MeCharacterChatProfileController({
    list: vi.fn().mockResolvedValue([]),
    listDeleted: vi.fn().mockResolvedValue([]),
    save: vi.fn().mockResolvedValue(true),
    remove: vi.fn().mockResolvedValue(undefined),
    ...repository,
  });
}

describe("MeCharacterChatProfileController", () => {
  it("로그인 없이는 거절한다", async () => {
    await expect(controller({}).list(undefined)).rejects.toMatchObject({
      status: 401,
    });
  });

  it("소유자를 세션 사용자로 고정해 저장한다", async () => {
    const save = vi.fn().mockResolvedValue(true);
    const result = await controller({ save }).save("user-1", profile);
    expect(save).toHaveBeenCalledWith("user-1", profile);
    expect(result.profile.ownerId).toBe("user-1");
  });

  it("다른 계정 소유 프로필은 거절한다", async () => {
    await expect(
      controller({}).save("user-2", profile),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("형식이 틀리면 거절한다", async () => {
    await expect(
      controller({}).save("user-1", { id: "x" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("상한 초과 저장은 429로 알린다", async () => {
    const save = vi.fn().mockResolvedValue(false);
    await expect(controller({ save }).save("user-1", profile)).rejects.toMatchObject({
      status: 429,
    });
  });

  it("목록에 삭제 tombstone을 함께 돌려준다", async () => {
    const deleted = [{ profileId: "gone-1", deletedAt: "2027-01-02T01:00:00.000Z" }];
    const result = await controller({
      listDeleted: vi.fn().mockResolvedValue(deleted),
    }).list("user-1");
    expect(result.deletedItems).toEqual(deleted);
  });

  it("삭제는 소유자 범위에서만 수행한다", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    await controller({ remove }).remove("user-1", "profile-1");
    expect(remove).toHaveBeenCalledWith("user-1", "profile-1");
  });
});
