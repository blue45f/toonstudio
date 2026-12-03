import { describe, expect, it } from "vitest";

import { GLOBAL_PLAZA_SAMPLE_AVATARS } from "../plaza-global-sourcing-catalog";

import {
  isExamplePersonId,
  isExampleTrustRecord,
  isSeedClassroomId,
  isSeedMessageId,
  isSeedPartyId,
  isServerDefaultStarterKit,
  messageRoleOrNull,
  messageSenderOrNull,
  SERVER_DEFAULTS,
  studioNameOrNull,
} from "./plaza-provenance";

describe("plaza-provenance", () => {
  it("서버 시드는 서버가 줘도 예시로 돌린다", () => {
    expect(isSeedPartyId("party-gate-01")).toBe(true);
    expect(isSeedPartyId("party-2-abc")).toBe(false);
    expect(isSeedMessageId("plaza-msg-seed-1")).toBe(true);
    expect(isSeedMessageId("plaza-msg-seed-2")).toBe(true);
    expect(isSeedMessageId("plaza-msg-3-xyz")).toBe(false);
    expect(isExampleTrustRecord({ avatarId: "av-1", nickname: "누군가" })).toBe(true);
    expect(isExampleTrustRecord({ avatarId: "user-77", nickname: "펜선장인_루나" })).toBe(true);
    expect(isExampleTrustRecord({ avatarId: "user-77", nickname: "실제 작가" })).toBe(false);
  });

  it("예시 카탈로그 ID 전부가 예시로 판정된다", () => {
    expect(GLOBAL_PLAZA_SAMPLE_AVATARS.length).toBe(8);
    for (const avatar of GLOBAL_PLAZA_SAMPLE_AVATARS) expect(isExamplePersonId(avatar.id)).toBe(true);
    expect(isExamplePersonId("user-1")).toBe(false);
  });

  it("서버 기본값 목록이 서버 코드의 값과 같다(바뀌면 이 시험을 서버와 함께 고친다)", () => {
    expect(SERVER_DEFAULTS).toMatchObject({
      partyStudioName: "독립 스튜디오",
      partyGenre: "modern-fantasy",
      partyTitleMinLength: 2,
      partyMinBudgetKrw: 5000,
      presenceNickname: "익명 어시스턴트",
      presenceTools: ["clip-studio-ex"],
      presenceMaxTools: 5,
      presenceCutRateKrw: 15000,
      presenceMinCutRateKrw: 5000,
      messageSenderName: "광장 창작자",
      messageRoleLabel: "어시스턴트·작가",
      classroomSeedId: "acad-seed-01",
      starterKitTitles: ["공유 검수 파티 기본 인계 팩", "작품 스타일시트 인계 팩"],
      starterKitSeedPartyId: "party-gate-01",
    });
  });

  it("기본값은 사실로 쓰지 않는다: 스튜디오·발신자·역할은 null", () => {
    expect(studioNameOrNull("독립 스튜디오")).toBeNull();
    expect(studioNameOrNull("  ")).toBeNull();
    expect(studioNameOrNull("하린 스튜디오")).toBe("하린 스튜디오");
    expect(messageSenderOrNull("광장 창작자")).toBeNull();
    expect(messageSenderOrNull("루나")).toBe("루나");
    expect(messageRoleOrNull("어시스턴트·작가")).toBeNull();
    expect(messageRoleOrNull("채색")).toBe("채색");
    expect(isSeedClassroomId("acad-seed-01")).toBe(true);
    expect(isSeedClassroomId("acad-2")).toBe(false);
  });

  it("서버 기본 시작 묶음: 두 기본 제목과 시드 모집은 true, 저장된 묶음은 false", () => {
    expect(isServerDefaultStarterKit({ partyId: "party-9", workTitle: "공유 검수 파티 기본 인계 팩" })).toBe(true);
    expect(isServerDefaultStarterKit({ partyId: "party-9", workTitle: "작품 스타일시트 인계 팩" })).toBe(true);
    expect(isServerDefaultStarterKit({ partyId: "party-gate-01", workTitle: "헌터 액션" })).toBe(true);
    expect(isServerDefaultStarterKit({ partyId: "party-9", workTitle: "주간 액션물 2화" })).toBe(false);
  });
});
