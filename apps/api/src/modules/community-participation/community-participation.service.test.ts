import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { CommunityParticipationService, type ParticipationAdminAccess } from "./community-participation.service";
import type { CommunityParticipationStore, ParticipationRecord } from "./community-participation.store";

vi.mock("../../platform/database", () => ({ dbPool: { query: vi.fn() } }));
vi.mock("../../server/app-config", () => ({ isAdminUser: vi.fn().mockResolvedValue(false) }));

const submissionId = "f03dc793-3858-42ab-94d4-015649474b76";
const withdrawalToken = "c".repeat(64);
const input = {
  submissionId, withdrawalToken, role: "reader", ageGroup: "18-29", answers: { need: "useful" },
  consent: { storage: true, contact: true, version: "2026-12-09" }, contact: { email: "reader@example.test" },
};

describe("공개 참여 저장 서비스", () => {
  const store: CommunityParticipationStore = {
    ready: vi.fn(), accept: vi.fn(), withdraw: vi.fn(), expire: vi.fn(), list: vi.fn(),
  };
  const adminAccess: ParticipationAdminAccess = { isAdmin: vi.fn() };
  let service: CommunityParticipationService;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(store.accept).mockResolvedValue(true);
    vi.mocked(store.withdraw).mockResolvedValue(true);
    vi.mocked(store.list).mockResolvedValue([]);
    service = new CommunityParticipationService(store, adminAccess);
  });

  it("정규화한 응답을 저장하며 원문 철회 키는 DB나 영수증에 넣지 않는다", async () => {
    expect(await service.create(input)).toEqual({ accepted: true, receiptId: submissionId });
    const saved = vi.mocked(store.accept).mock.calls[0]?.[0];
    expect(saved?.payload.contact?.email).toBe("reader@example.test");
    expect(saved?.withdrawalHash).toBe(createHash("sha256").update(withdrawalToken).digest("hex"));
    expect(saved?.requestHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(JSON.stringify(saved)).not.toContain(withdrawalToken);
    expect(saved?.payload).not.toHaveProperty("submissionId");
    expect(saved?.payload).not.toHaveProperty("withdrawalToken");
  });

  it("동일한 ID와 정규화한 내용의 재시도는 같은 영수증이며 변경된 내용은 409다", async () => {
    let accepted: ParticipationRecord | undefined;
    vi.mocked(store.accept).mockImplementation(async (record) => {
      if (!accepted) { accepted = record; return true; }
      return accepted.requestHash === record.requestHash && accepted.withdrawalHash === record.withdrawalHash;
    });
    await service.create(input);
    await expect(service.create({ ...input, contact: { email: " Reader@Example.test " } })).resolves.toEqual({ accepted: true, receiptId: submissionId });
    await expect(service.create({ ...input, answers: { need: "essential" } })).rejects.toMatchObject({ status: 409 });
    await expect(service.create({ ...input, withdrawalToken: "d".repeat(64) })).rejects.toMatchObject({ status: 409 });
  });

  it("동의 거부·연락처 미확인 연령·예상하지 않은 필드는 DB 호출 전에 거부한다", async () => {
    await expect(service.create({ ...input, consent: { ...input.consent, storage: false } })).rejects.toMatchObject({ status: 400 });
    await expect(service.create({ ...input, consent: { ...input.consent, contact: false } })).rejects.toMatchObject({ status: 400 });
    await expect(service.create({ ...input, ageGroup: "under14" })).rejects.toMatchObject({ status: 400 });
    await expect(service.create({ ...input, answers: { accountPassword: "unexpected" } })).rejects.toMatchObject({ status: 400 });
    expect(store.accept).not.toHaveBeenCalled();
  });

  it("본문은 UTF-8 바이트 수로 제한하고 파싱할 수 없는 내부 호출도 닫는다", async () => {
    await expect(service.create({ ...input, answers: { feedback: "가".repeat(6_000) } })).rejects.toMatchObject({ status: 413 });
    await expect(service.create(undefined)).rejects.toMatchObject({ status: 400 });
    expect(store.accept).not.toHaveBeenCalled();
  });

  it("준비 상태는 DB 확인 후에만 available을 반환한다", async () => {
    await expect(service.status()).resolves.toEqual({ available: true, privacyVersion: "2026-12-09", retentionDays: 180 });
    vi.mocked(store.ready).mockRejectedValue(new Error("private SQL detail"));
    await expect(service.status()).rejects.toMatchObject({ status: 503 });
  });

  it.each(["create", "withdraw"] as const)("%s 영속 저장 오류는 개인정보 없이 503으로 끝난다", async (operation) => {
    vi.mocked(store.accept).mockRejectedValue(new Error("reader@example.test"));
    vi.mocked(store.withdraw).mockRejectedValue(new Error(withdrawalToken));
    const body = operation === "create" ? input : { submissionId, withdrawalToken };
    const error = await service[operation](body).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 503 });
    expect(JSON.stringify(error)).not.toContain("reader@example.test");
    expect(JSON.stringify(error)).not.toContain(withdrawalToken);
  });

  it("철회는 키 해시를 비교하고 재시도도 성공하며 잘못된 영수증은 404다", async () => {
    const receipt = { withdrawn: true, receiptId: submissionId };
    await expect(service.withdraw({ submissionId, withdrawalToken })).resolves.toEqual(receipt);
    await expect(service.withdraw({ submissionId, withdrawalToken })).resolves.toEqual(receipt);
    expect(store.withdraw).toHaveBeenCalledWith(submissionId, createHash("sha256").update(withdrawalToken).digest("hex"));
    vi.mocked(store.withdraw).mockResolvedValue(false);
    await expect(service.withdraw({ submissionId, withdrawalToken })).rejects.toMatchObject({ status: 404 });
    await expect(service.withdraw({ submissionId, withdrawalToken: "short" })).rejects.toMatchObject({ status: 400 });
  });

  it("비로그인·일반 사용자는 응답 목록에 접근하지 못한다", async () => {
    vi.mocked(adminAccess.isAdmin).mockResolvedValue(false);
    await expect(service.listForAdmin("", {})).rejects.toMatchObject({ status: 403 });
    expect(adminAccess.isAdmin).not.toHaveBeenCalled();
    await expect(service.listForAdmin("member", {})).rejects.toMatchObject({ status: 403 });
    expect(store.list).not.toHaveBeenCalled();
  });

  it("관리자는 한도가 있는 ID 커서 조회만 사용할 수 있다", async () => {
    vi.mocked(adminAccess.isAdmin).mockResolvedValue(true);
    await expect(service.listForAdmin("admin", { limit: "25", before: submissionId })).resolves.toEqual({ items: [] });
    expect(store.list).toHaveBeenCalledWith(25, submissionId);
    await expect(service.listForAdmin("admin", { limit: "10000" })).rejects.toMatchObject({ status: 400 });
    await expect(service.listForAdmin("admin", { email: "someone@example.test" })).rejects.toMatchObject({ status: 400 });
  });
});
