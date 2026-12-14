import { COMMUNITY_PARTICIPATION_PRIVACY_VERSION } from "@toonstudio/contracts/community-participation";
import { describe, expect, it } from "vitest";

import { filterAdminTeamFeedback, parseAdminTeamFeedbackPage } from "./admin-team-collaboration-feedback";

function row(index: number, answers: Record<string, unknown> = {}) {
  return { receiptId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    createdAt: "2026-12-14T01:00:00.000Z", expiresAt: "2027-06-12T01:00:00.000Z",
    payload: { role: "creator" as const, ageGroup: "18-29", answers,
      consent: { storage: true, contact: false, version: COMMUNITY_PARTICIPATION_PRIVACY_VERSION } } };
}

describe("관리자 제작팀 협업 응답 조회 모델", () => {
  it("저장된 5개 선택값을 보존하고 연락처·자유 본문을 화면 모델에서 제거한다", () => {
    const input = row(1, { teamSize: "4-6", collaborationTools: ["shared-drive", "chat", "chat"],
      collaborationPain: "approval-delay", handoffWait: "one-two-days", collaborationIntent: "maybe", feedback: "비공개 자유 의견" });
    const page = parseAdminTeamFeedbackPage({ items: [{ ...input, payload: { ...input.payload,
      consent: { ...input.payload.consent, contact: true },
      contact: { email: "private@example.test", penName: "비공개 필명", portfolio: "https://example.test/private", workDescription: "비공개 원문" } } }] });
    expect(page.receivedRecordCount).toBe(1);
    expect(page.records[0]?.answers).toEqual({ teamSize: "4-6", collaborationTools: ["chat", "shared-drive"],
      collaborationPain: "approval-delay", handoffWait: "one-two-days", collaborationIntent: "maybe" });
    const serialized = JSON.stringify(page);
    for (const privateValue of ["private@example.test", "비공개 필명", "비공개 원문", "비공개 자유 의견", "https://example.test/private"]) {
      expect(serialized).not.toContain(privateValue);
    }
    expect(serialized).not.toContain("contact");
    expect(serialized).not.toContain("ageGroup");
  });

  it("빈 답변·빈 선택 배열·기존 공개 설문·독자 답변을 협업 응답으로 부풀리지 않는다", () => {
    const reader = row(4, { need: "essential" });
    const page = parseAdminTeamFeedbackPage({ items: [row(1), row(2, { collaborationTools: [] }),
      row(3, { need: "useful", seasonIntent: "yes", feedback: "기존 공개 의견" }),
      { ...reader, payload: { ...reader.payload, role: "reader" } },
      row(5, { collaborationPain: "none" }), row(6, { handoffWait: "not-applicable" })] });
    expect(page.receivedRecordCount).toBe(6);
    expect(page.records.map((record) => record.receiptId)).toEqual([row(5).receiptId, row(6).receiptId]);
  });

  it("한 선택값만 응답해도 보존하고 나머지를 임의의 팀 규모·수요 의사로 채우지 않는다", () => {
    const page = parseAdminTeamFeedbackPage({ items: [row(1, { collaborationTools: ["none"] })] });
    expect(page.records).toHaveLength(1);
    expect(page.records[0]?.answers.collaborationTools).toEqual(["none"]);
    expect(page.records[0]?.answers.teamSize).toBeUndefined();
    expect(page.records[0]?.answers.collaborationIntent).toBeUndefined();
  });

  it("같은 선택지를 가진 접수도 서로 다른 응답으로 보존하며 실제 팀 수를 추정하지 않는다", () => {
    const page = parseAdminTeamFeedbackPage({ items: [row(1, { teamSize: "2-3" }), row(2, { teamSize: "2-3" })] });
    expect(page.records).toHaveLength(2);
    expect(page.records.map((record) => record.receiptId)).toEqual([row(1).receiptId, row(2).receiptId]);
  });

  it("100건 페이지의 다음 커서는 협업 답변만 거른 목록이 아닌 실제 마지막 접수에서 읽는다", () => {
    const rows = Array.from({ length: 100 }, (_, index) => row(index + 1, index === 0 ? { teamSize: "solo" } : {}));
    const page = parseAdminTeamFeedbackPage({ items: rows });
    expect(page.receivedRecordCount).toBe(100);
    expect(page.records).toHaveLength(1);
    expect(page.nextCursor).toBe(row(100).receiptId);
    expect(parseAdminTeamFeedbackPage({ items: rows.slice(0, 99) }).nextCursor).toBeNull();
  });

  it("서버가 확인한 빈 페이지는 0건으로 표시하고 다음 페이지를 꾸며내지 않는다", () => {
    expect(parseAdminTeamFeedbackPage({ items: [] })).toEqual({ records: [], receivedRecordCount: 0, nextCursor: null });
  });

  it.each([
    { items: [row(1, { teamSize: "unknown-size" })] },
    { items: [row(1, { collaborationTools: ["none", "chat"] })] },
    { items: [row(1, { collaborationIntent: "definitely" })] },
    { items: [{ ...row(1), receiptId: "missing-receipt" }] },
    { items: [{ ...row(1), createdAt: "not-a-date" }] },
    { items: [{ ...row(1), expiresAt: "2026-12-13T01:00:00.000Z" }] },
    { items: [row(1), row(1)] },
    { items: Array.from({ length: 101 }, (_, index) => row(index + 1)) },
    { items: null },
    { accepted: true },
  ])("잘못된 API 형태·선택지·중복 접수·조회 한도 초과를 성공으로 해석하지 않는다: %#", (input) => {
    expect(() => parseAdminTeamFeedbackPage(input)).toThrow();
  });

  it("현재 페이지의 제작 인원·사용 의사와 미응답을 서로 구분해 필터링한다", () => {
    const page = parseAdminTeamFeedbackPage({ items: [
      row(1, { teamSize: "solo", collaborationIntent: "yes" }),
      row(2, { teamSize: "2-3", collaborationIntent: "maybe" }),
      row(3, { teamSize: "2-3", collaborationIntent: "no" }),
      row(4, { collaborationPain: "none" }),
    ] });
    expect(filterAdminTeamFeedback(page.records, { teamSize: "2-3", intent: "all" })).toHaveLength(2);
    expect(filterAdminTeamFeedback(page.records, { teamSize: "2-3", intent: "maybe" }).map((record) => record.receiptId)).toEqual([row(2).receiptId]);
    expect(filterAdminTeamFeedback(page.records, { teamSize: "unanswered", intent: "unanswered" }).map((record) => record.receiptId)).toEqual([row(4).receiptId]);
    expect(filterAdminTeamFeedback(page.records, { teamSize: "all", intent: "no" }).map((record) => record.receiptId)).toEqual([row(3).receiptId]);
    expect(page.records).toHaveLength(4);
  });
});
