// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildParticipationInput, emptyParticipationDraft, numericAnswerValid, participationDraftProblem, selectParticipationAge, skipParticipationQuestion, toggleParticipationChoice } from "./participation-model";
import { CREATOR_QUESTIONS, READER_QUESTIONS } from "./participation-questions";
import { TEAM_COLLABORATION_QUESTIONS } from "./team-collaboration-questions";
import { appendParticipationReceipt, exportParticipationReceipt, importParticipationReceipt, makeParticipationReceipt, readParticipationReceipts, saveParticipationReceipts } from "./participation-receipts";

const CREDENTIAL = { submissionId: "92d312a9-7b24-48d0-87e1-9b97c4b9a1f4", withdrawalToken: "a".repeat(64) };

afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); });

describe("참여 입력과 철회증 계약", () => {
  it("제작팀 질문 집합은 확인한 선택만 보내고 건너뛴 답변과 일반 작가 응답을 섞지 않는다", () => {
    const draft = { ...emptyParticipationDraft(), storageConsent: true, answers: {
      teamSize: "4-6", collaborationTools: ["chat", "spreadsheet"], collaborationPain: "", handoffWait: "unknown",
      collaborationIntent: "maybe", feedback: "이전 설문 답변", audienceSize: "10000-plus",
    } };
    const input = buildParticipationInput("creator", draft, CREDENTIAL, TEAM_COLLABORATION_QUESTIONS);
    expect(input.answers).toEqual({ teamSize: "4-6", collaborationTools: ["chat", "spreadsheet"], handoffWait: "unknown", collaborationIntent: "maybe" });
    expect(input).not.toHaveProperty("contact");
    expect(buildParticipationInput("creator", { ...emptyParticipationDraft(), storageConsent: true,
      answers: { teamSize: "", collaborationTools: [], collaborationIntent: "" } }, CREDENTIAL, TEAM_COLLABORATION_QUESTIONS).answers).toEqual({});
    expect(() => buildParticipationInput("creator", { ...draft, storageConsent: false }, CREDENTIAL, TEAM_COLLABORATION_QUESTIONS)).toThrow();
    expect(() => buildParticipationInput("creator", { ...draft, answers: { teamSize: "invalid" } }, CREDENTIAL, TEAM_COLLABORATION_QUESTIONS)).toThrow();
  });

  it("독자 10단계·작가 9단계에서 모든 질문을 건너뛰어도 마지막 동의 뒤에만 유효한 입력을 만든다", () => {
    expect(READER_QUESTIONS).toHaveLength(10);
    expect(CREATOR_QUESTIONS).toHaveLength(9);
    for (const role of ["reader", "creator"] as const) {
      let draft = emptyParticipationDraft();
      const count = role === "reader" ? 10 : 9;
      for (let index = 0; index < count - 1; index += 1) draft = skipParticipationQuestion(role, draft);
      expect(draft.step).toBe(count - 1);
      expect(participationDraftProblem(role, draft)).toBe("storage");
      const input = buildParticipationInput(role, { ...draft, storageConsent: true }, CREDENTIAL);
      expect(input).toMatchObject({ role, ageGroup: "undisclosed", answers: {}, consent: { storage: true, contact: false } });
      expect(input).not.toHaveProperty("contact");
    }
  });

  it("없음 선택은 복수 선택과 배타적이고 건너뛴 질문의 기타·추가 입력도 전송하지 않는다", () => {
    expect(toggleParticipationChoice(["episodes", "support"], "none")).toEqual(["none"]);
    expect(toggleParticipationChoice(["none"], "episodes")).toEqual(["episodes"]);
    const draft = { ...emptyParticipationDraft(), step: 2, answers: { activity: ["other"], activityOther: "개인 작업" } };
    const skipped = skipParticipationQuestion("creator", draft);
    expect(skipped.answers).toEqual({});
    expect(skipped.step).toBe(3);
    expect(numericAnswerValid("-1", 1_000_000)).toBe(false);
    expect(numericAnswerValid("1.5", 1_000_000)).toBe(false);
    expect(numericAnswerValid("1000001", 1_000_000)).toBe(false);
    expect(numericAnswerValid("0", 1_000_000)).toBe(true);
  });

  it("연령·별도 동의·올바른 이메일을 갖춘 경우에만 연락 정보를 보낸다", () => {
    const draft = { ...emptyParticipationDraft(), ageGroup: "18-29" as const, storageConsent: true, contactConsent: true,
      contact: { email: "reader@example.test", penName: "작가", portfolio: "https://example.test/works", workDescription: "바다를 여행하는 이야기" } };
    expect(buildParticipationInput("updates", draft, CREDENTIAL).contact).toEqual({ email: "reader@example.test" });
    expect(participationDraftProblem("updates", { ...draft, contactConsent: false })).toBe("contact");
    expect(participationDraftProblem("updates", { ...draft, contact: { ...draft.contact, email: "invalid" } })).toBe("email");
    for (const age of ["under14", "undisclosed"] as const) {
      const changed = selectParticipationAge(draft, age);
      expect(changed.contactConsent).toBe(false);
      expect(changed.contact.email).toBe("");
      expect(buildParticipationInput("reader", changed, CREDENTIAL)).not.toHaveProperty("contact");
      expect(participationDraftProblem("updates", changed)).toBe("age");
    }
    expect(participationDraftProblem("creator", { ...draft, contact: { ...draft.contact, portfolio: "javascript:alert(1)" } })).toBe("portfolio");
  });

  it("철회증 내보내기·저장·복원에는 응답·이메일이 포함되지 않고 오염된 파일은 거부한다", () => {
    const input = buildParticipationInput("reader", { ...emptyParticipationDraft(), ageGroup: "18-29", storageConsent: true,
      contactConsent: true, answers: { feedback: "보내는 내용" }, contact: { email: "reader@example.test", penName: "", portfolio: "", workDescription: "" } }, CREDENTIAL);
    const receipt = makeParticipationReceipt(input, { accepted: true, receiptId: CREDENTIAL.submissionId });
    const raw = exportParticipationReceipt(receipt);
    expect(raw).not.toContain("reader@example.test");
    expect(raw).not.toContain("보내는 내용");
    expect(saveParticipationReceipts([receipt])).toBe(true);
    expect(readParticipationReceipts()).toEqual({ receipts: [receipt], failed: false });
    expect(importParticipationReceipt(raw)).toEqual(receipt);
    expect(importParticipationReceipt(JSON.stringify({ ...receipt, email: "leak@example.test" }))).toBeNull();
    expect(importParticipationReceipt("x".repeat(5_000))).toBeNull();
    const full = Array.from({ length: 20 }, (_, index) => {
      const id = `00000000-0000-4000-8000-0000000000${String(index).padStart(2, "0")}`;
      return { ...receipt, submissionId: id, receiptId: id };
    });
    expect(saveParticipationReceipts(full)).toBe(true);
    const overCapacity = appendParticipationReceipt(full, receipt);
    expect(overCapacity).toHaveLength(21);
    expect(saveParticipationReceipts(overCapacity)).toBe(false);
    expect(readParticipationReceipts().receipts).toEqual(full);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
    expect(saveParticipationReceipts([receipt])).toBe(false);
  });
});
