import { describe, expect, it } from "vitest";

import { mergeServerCharacterChatProfiles } from "./character-chat-server-merge";
import type { CharacterChatProfile } from "./character-chat-types";

function profile(overrides: Partial<CharacterChatProfile> = {}): CharacterChatProfile {
  return {
    id: "p1",
    characterName: "미르",
    workTitle: "구름 항해사",
    workSlug: "cloud-voyager",
    authorName: "작가이",
    description: "견습 항해사",
    personality: "호기심이 많다.",
    speechStyle: "밝은 존댓말",
    worldview: "구름 바다",
    greeting: "안녕하세요!",
    forbiddenTopics: [],
    appearanceHint: "",
    avatarUrl: null,
    canonSheetId: null,
    chatEnabled: true,
    isDemo: false,
    ownerId: "user-a",
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("서버 프로필 병합", () => {
  it("서버에만 있는 프로필을 가져오고 소유자를 세션 사용자로 고정한다", () => {
    const result = mergeServerCharacterChatProfiles([], [profile({ ownerId: "spoofed" })], "user-a");
    expect(result.profiles).toHaveLength(1);
    expect(result.profiles[0]?.ownerId).toBe("user-a");
    expect(result.toUpload).toHaveLength(0);
  });

  it("서버의 유효한 음성 선호를 그대로 보존한다", () => {
    const voice = { voiceURI: "browser-voice", gender: "neutral", rate: 1.2, pitch: 0.9 } as const;
    const result = mergeServerCharacterChatProfiles([], [profile({ voice })], "user-a");
    expect(result.profiles[0]?.voice).toEqual(voice);
  });

  it("같은 ID는 최근 수정본이 이기고 로컬이 최신이면 업로드 대상이 된다", () => {
    const local = profile({ personality: "로컬 최신", updatedAt: "2027-01-02T00:00:00.000Z" });
    const server = profile({ personality: "서버 옛것" });
    const result = mergeServerCharacterChatProfiles([local], [server], "user-a");
    expect(result.profiles[0]?.personality).toBe("로컬 최신");
    expect(result.toUpload.map((item) => item.id)).toEqual(["p1"]);

    const serverNewer = mergeServerCharacterChatProfiles(
      [profile()],
      [profile({ personality: "서버 최신", updatedAt: "2027-01-03T00:00:00.000Z" })],
      "user-a",
    );
    expect(serverNewer.profiles[0]?.personality).toBe("서버 최신");
    expect(serverNewer.toUpload).toHaveLength(0);
  });

  it("로컬에만 있는 내 프로필은 유지하며 올리고, 다른 계정·데모는 건드리지 않는다", () => {
    const mine = profile({ id: "mine" });
    const other = profile({ id: "other", ownerId: "user-b" });
    const demo = profile({ id: "demo", isDemo: true, ownerId: null });
    const result = mergeServerCharacterChatProfiles([mine, other, demo], [], "user-a");
    expect(result.profiles.map((item) => item.id).sort()).toEqual(["demo", "mine", "other"]);
    expect(result.toUpload.map((item) => item.id)).toEqual(["mine"]);
  });

  it("삭제 tombstone보다 오래된 로컬·서버 구본은 되살리지 않는다", () => {
    const deleted = [{ profileId: "p1", deletedAt: "2027-01-02T00:00:00.000Z" }];
    const fromLocal = mergeServerCharacterChatProfiles([profile()], [], "user-a", deleted);
    expect(fromLocal.profiles).toHaveLength(0);
    expect(fromLocal.toUpload).toHaveLength(0);
    const fromServer = mergeServerCharacterChatProfiles([], [profile()], "user-a", deleted);
    expect(fromServer.profiles).toHaveLength(0);
    const localDeletion = mergeServerCharacterChatProfiles(
      [profile()], [profile()], "user-a", [], deleted,
    );
    expect(localDeletion.profiles).toHaveLength(0);
  });

  it("삭제보다 최근에 다시 만든 프로필은 유지한다", () => {
    const recreated = profile({ updatedAt: "2027-01-03T00:00:00.000Z" });
    const result = mergeServerCharacterChatProfiles(
      [recreated], [], "user-a",
      [{ profileId: "p1", deletedAt: "2027-01-02T00:00:00.000Z" }],
    );
    expect(result.profiles.map((item) => item.id)).toEqual(["p1"]);
    expect(result.toUpload.map((item) => item.id)).toEqual(["p1"]);
  });

  it("서버 목록을 추가해도 다른 계정의 기기 프로필을 삭제하지 않는다", () => {
    const local = Array.from({ length: 24 }, (_, index) =>
      profile({ id: `other-${index}`, ownerId: "user-b" }),
    );
    const server = profile({ id: "remote", updatedAt: "2027-01-02T00:00:00.000Z" });
    const result = mergeServerCharacterChatProfiles(local, [server], "user-a");
    expect(result.profiles).toHaveLength(25);
    expect(result.profiles).toEqual(expect.arrayContaining(local));
    expect(result.profiles).toContainEqual(server);
    expect(result.toUpload).toEqual([]);
  });

  it("형태가 어긋난 서버 항목은 버린다", () => {
    const result = mergeServerCharacterChatProfiles(
      [],
      [{ id: "bad" }, profile({ id: "ok", avatarUrl: "javascript:alert(1)" }), "nope"],
      "user-a",
    );
    expect(result.profiles).toHaveLength(0);
  });
});
