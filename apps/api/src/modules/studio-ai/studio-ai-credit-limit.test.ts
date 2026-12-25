import { ConflictException, HttpException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isStudioAiCreditBillingReceipt } from "@toonstudio/contracts/studio-ai-credit-limit";
import { AI_TRANSMISSION_POLICY_VERSION } from "@toonstudio/contracts/studio-ai-transmission-policy";

import { InMemoryPaidOperationsSettingStore } from "../membership-wallet/paid-operations-gate";
import { reserveStudioCreditsWithLimit } from "../membership-wallet/studio-credit-reservation-limit";
import { StudioAiService } from "./studio-ai.service";
import { StudioAiChatSchema } from "./studio-ai.dto";
import type { StudioAiCreditWallet } from "./studio-ai-credit-charge";

const originalEnv = { ...process.env };
const request = { task: "assistant" as const, promptVersion: 1 as const, provider: "deepseek" as const,
  system: "인물의 행동으로 사건을 전개하세요.", user: "정거장에서 편지를 발견한다.", maxCredits: 5 };
const operationId = "account-writing-operation-0001";

function fixture(options: { price?: number; settlementFailure?: boolean; walletMissing?: boolean; paid?: boolean } = {}) {
  let reserved = 0;
  const debit = vi.fn(async (input: { amount: number }) => {
    reserved = input.amount;
    return { id: "credit-reservation-a", status: "reserved", requestedAmount: reserved };
  });
  const wallet: StudioAiCreditWallet = {
    reserveStudioCredits: vi.fn(input => reserveStudioCreditsWithLimit(input, {
      prepare: async () => 100, estimate: async () => ({ credits: options.price ?? 4 }), reserve: debit,
    })),
    captureCreditReservation: vi.fn(async () => {
      if (options.settlementFailure) throw new Error("private settlement error");
      return { status: "captured", capturedAmount: reserved };
    }),
    releaseCreditReservation: vi.fn(async () => ({ status: "released", capturedAmount: 0 })),
  };
  const usage = { reserve: vi.fn(async () => ({ allowed: true as const, usageDay: "2026-12-09" })), finalize: vi.fn(async () => undefined) };
  const lease = { token: "admission-fixture-lease", fence: "1", expiresAt: new Date("2099-01-01T00:00:00.000Z") };
  const admission = {
    acquire: vi.fn(async () => ({ status: "acquired" as const, lease,
      receipt: { userKeyHash: new Uint8Array(32), requestHash: new Uint8Array(32).fill(1), fence: "1" } })),
    renew: vi.fn(async () => lease), release: vi.fn(async () => true), markSent: vi.fn(async () => true),
    markSucceeded: vi.fn(async () => true), markAmbiguous: vi.fn(async () => true),
    abandonBeforeSend: vi.fn(async () => true), abandonSafeRejection: vi.fn(async () => true),
  };
  const provider = vi.fn(async () => Response.json({ model: "deepseek-v4-flash",
    choices: [{ finish_reason: "stop", message: { content: "편지 속 좌표는 폐쇄된 관측실을 가리켰다." } }],
    usage: { prompt_tokens: 6, completion_tokens: 4, total_tokens: 10 },
  }));
  vi.stubGlobal("fetch", provider);
  return { service: new StudioAiService(usage, admission, null, options.walletMissing ? null : wallet,
    new InMemoryPaidOperationsSettingStore(options.paid ?? true)), wallet, debit, provider, usage, admission };
}

describe("실제 chat 서비스의 요청별 크레딧 상한", () => {
  beforeEach(() => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("STUDIO_AI_") || key.startsWith("ZAI_") || key.startsWith("DEEPSEEK_") || key.startsWith("OPENROUTER_")) delete process.env[key];
    }
    process.env.DEEPSEEK_API_KEY = "fixture-provider-key";
    process.env.DEEPSEEK_USER_ID_SALT = "fixture-user-salt-long-enough";
  });
  afterEach(() => { process.env = { ...originalEnv }; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("API의 maxCredits는 선택형이며 잘못된 값은 DTO에서 거절한다", () => {
    const { maxCredits: _maximum, ...legacy } = request;
    expect(StudioAiChatSchema.parse(legacy)).not.toHaveProperty("maxCredits");
    expect(StudioAiChatSchema.parse({ ...request, maxCredits: 0 }).maxCredits).toBe(0);
    expect(StudioAiChatSchema.parse({ ...request, dataClass: "private", openRouterPolicyVersion: AI_TRANSMISSION_POLICY_VERSION }))
      .toMatchObject({ maxCredits: 5, dataClass: "private", openRouterPolicyVersion: AI_TRANSMISSION_POLICY_VERSION });
    for (const maxCredits of [-1, 1.1, Number.MAX_SAFE_INTEGER + 1, Number.NaN, "5", null]) {
      expect(StudioAiChatSchema.safeParse({ ...request, maxCredits }).success).toBe(false);
    }
  });

  it("비용 상한 지정은 OpenRouter 전송 동의를 대신하지 않으며 예약 전에 거절한다", async () => {
    const { service, provider, debit, wallet, usage, admission } = fixture();
    const error = await service.complete("owner-a", { ...request, provider: "openrouter" }, operationId).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(400);
    expect((error as HttpException).getResponse()).toMatchObject({ code: "OPENROUTER_TRANSMISSION_BLOCKED" });
    expect(admission.acquire).not.toHaveBeenCalled();
    expect(usage.reserve).not.toHaveBeenCalled();
    expect(debit).not.toHaveBeenCalled();
    expect(wallet.reserveStudioCredits).not.toHaveBeenCalled();
    expect(wallet.captureCreditReservation).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  it("동의 후 최종 본문 검증에서 거절되면 AI 송신 없이 비용 예약과 토큰을 해제한다", async () => {
    process.env.OPENROUTER_API_KEY = "fixture-openrouter-key";
    process.env.STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED = "true";
    process.env.STUDIO_AI_OPENROUTER_POLICY_VERSION = AI_TRANSMISSION_POLICY_VERSION;
    process.env.STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS = "testprovider";
    const { service, provider, debit, wallet, usage, admission } = fixture();
    const privateText = "담당자 author@example.com 에게 연락";
    const error = await service.complete("owner-a", { ...request, provider: "openrouter", dataClass: "private",
      openRouterPolicyVersion: AI_TRANSMISSION_POLICY_VERSION, user: privateText }, operationId).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(400);
    expect((error as HttpException).getResponse()).toMatchObject({ code: "OPENROUTER_TRANSMISSION_BLOCKED" });
    expect(JSON.stringify((error as HttpException).getResponse())).not.toContain(privateText);
    expect(debit).toHaveBeenCalledTimes(1);
    expect(wallet.releaseCreditReservation).toHaveBeenCalledWith("credit-reservation-a");
    expect(wallet.captureCreditReservation).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
    expect(admission.markSent).not.toHaveBeenCalled();
    expect(admission.abandonBeforeSend).toHaveBeenCalledTimes(1);
    expect(usage.finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "content_filtered", usage: { totalTokens: 0 } }));
  });

  it("최종 요금이 상한 초과이면 provider·차감 0회이고 사용량 예약도 0 토큰으로 해제한다", async () => {
    const { service, provider, debit, wallet, usage, admission } = fixture({ price: 6 });
    await expect(service.complete("owner-a", request, operationId)).rejects.toBeInstanceOf(ConflictException);
    expect(provider).not.toHaveBeenCalled();
    expect(debit).not.toHaveBeenCalled();
    expect(wallet.captureCreditReservation).not.toHaveBeenCalled();
    expect(usage.finalize).toHaveBeenCalledWith(expect.objectContaining({ usage: { totalTokens: 0 } }));
    expect(admission.markSent).not.toHaveBeenCalled();
    expect(admission.abandonBeforeSend).toHaveBeenCalledTimes(1);
  });

  it("상한 이하의 실제 실행 결과에만 캡처 영수증을 붙인다", async () => {
    const { service, provider, wallet } = fixture();
    const result = await service.complete("owner-a", request, operationId);
    expect(result.content).toContain("관측실");
    expect(result.billing).toEqual({ version: 1, maxCredits: 5, reservedCredits: 4, chargedCredits: 4, status: "captured" });
    expect(isStudioAiCreditBillingReceipt(result.billing)).toBe(true);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(wallet.captureCreditReservation).toHaveBeenCalledTimes(1);
    expect(service.status().creditLimit).toEqual({ version: 1, enforced: true });
  });

  it("생성 후 capture 장애에도 원고와 provider 증거를 보존하고 정산 미확인을 반환한다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { service, provider, wallet } = fixture({ settlementFailure: true });
    const result = await service.complete("owner-a", request, operationId);
    expect(result.content).toContain("관측실");
    expect(result.provider).toBe("deepseek");
    expect(result.billing).toEqual({ version: 1, maxCredits: 5, reservedCredits: 4, chargedCredits: null,
      status: "unknown", retry: "reconciliation_required" });
    expect(JSON.stringify(result)).not.toContain("private settlement error");
    expect(provider).toHaveBeenCalledTimes(1);
    expect(wallet.reserveStudioCredits).toHaveBeenCalledTimes(1);
  });

  it("미주입 지갑은 capped 요청을 HTTP 오류로 차단하고 송신 전 토큰 예약을 해제한다", async () => {
    const { service, provider, usage } = fixture({ walletMissing: true });
    const error = await service.complete("owner-a", request, operationId).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getResponse()).toMatchObject({ code: "credit_guard_unavailable" });
    expect(provider).not.toHaveBeenCalled();
    expect(usage.finalize).toHaveBeenCalledWith(expect.objectContaining({ usage: { totalTokens: 0 } }));
  });

  it("상한이 있어도 기존 유료 운영 OFF를 우회하지 않는다", async () => {
    const { service, provider, debit, usage } = fixture({ paid: false });
    const error = await service.complete("owner-a", request, operationId).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(403);
    expect((error as HttpException).getResponse()).toMatchObject({ code: "PAID_OPERATIONS_DISABLED" });
    expect(debit).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
    expect(usage.finalize).toHaveBeenCalledWith(expect.objectContaining({ usage: { totalTokens: 0 } }));
  });

  it("상한 미지정 기존 호출도 실제 예약·차감 영수증을 반환한다", async () => {
    const { service, wallet, provider } = fixture();
    const { maxCredits: _maximum, ...legacy } = request;
    const result = await service.complete("owner-a", legacy, operationId);
    expect(result.billing).toEqual({ version: 1, maxCredits: 4, reservedCredits: 4, chargedCredits: 4, status: "captured" });
    expect(wallet.reserveStudioCredits).toHaveBeenCalledOnce();
    expect(vi.mocked(wallet.reserveStudioCredits).mock.calls[0]?.[0]).not.toHaveProperty("maxCredits");
    expect(wallet.captureCreditReservation).toHaveBeenCalledOnce();
    expect(provider).toHaveBeenCalledOnce();
  });
});
