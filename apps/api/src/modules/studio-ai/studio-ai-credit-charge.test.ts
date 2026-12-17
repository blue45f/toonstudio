/**
 * studio-ai-credit-charge.test.ts — 서버 AI 크레딧 차감 오케스트레이션 단위 테스트.
 * 지갑은 스텁으로 대체한다 (DB 없음). 정식 실행은 vitest(CI 확인 항목).
 *
 * 케이스: 작업별 단가 키 매핑, 무료 풀 제외, 운영자 부담 경로 예약,
 * 성공 시 캡처 / 실패 시 해제 / 무료 풀 성공 시 해제, 지갑 미주입 시 건너뜀.
 */
import { describe, expect, it, vi } from "vitest";

import {
  beginStudioAiCreditCharge,
  finalizeStudioAiCreditCharge,
  settleStudioAiCreditCharge,
  shouldChargeStudioAiCredits,
  studioAiCreditFeatureForTask,
  studioAiCreditIdempotencyKey,
  type StudioAiCreditWallet,
} from "./studio-ai-credit-charge";
import { InMemoryPaidOperationsSettingStore } from "../membership-wallet/paid-operations-gate";

function stubWallet() {
  const calls = { reserve: 0, capture: 0, release: 0 };
  const wallet: StudioAiCreditWallet = {
    reserveStudioCredits: vi.fn(async () => {
      calls.reserve += 1;
      return { id: "credit-reservation-1", status: "reserved", requestedAmount: 1 };
    }),
    captureCreditReservation: vi.fn(async () => {
      calls.capture += 1;
      return { status: "captured", capturedAmount: 1 };
    }),
    releaseCreditReservation: vi.fn(async () => {
      calls.release += 1;
      return { status: "released", capturedAmount: 0 };
    }),
  };
  return { wallet, calls };
}

describe("studioAiCreditFeatureForTask", () => {
  it("translation은 ai.translation, 그 외 채팅 작업은 ai.text.generate를 쓴다 (새 단가 키 없음)", () => {
    expect(studioAiCreditFeatureForTask("translation")).toBe("ai.translation");
    for (const task of ["assistant", "composition", "scenario", "dialogue", "palette"]) {
      expect(studioAiCreditFeatureForTask(task)).toBe("ai.text.generate");
    }
  });

  it("멱등키는 지갑 상한(200자) 안에 든다", () => {
    const key = studioAiCreditIdempotencyKey("a".repeat(128));
    expect(key.startsWith("studio-ai-credit:")).toBe(true);
    expect(key.length).toBeLessThanOrEqual(200);
  });
});

describe("명시적 상한·정산 영수증", () => {
  const capped = { userId: "owner-a", task: "assistant", idempotencyKey: "account-writing-0001", providers: [{ freePool: false }], maxCredits: 5 };
  const paid = new InMemoryPaidOperationsSettingStore(true);

  it("지갑이 없으면 capped 유료 경로는 실행을 허용하지 않는다", async () => {
    await expect(beginStudioAiCreditCharge(null, capped, paid)).rejects.toMatchObject({ code: "credit_guard_unavailable" });
  });

  it.each(["captured", "released", "expired"])("기존 %s 예약은 두 번째 AI 실행을 허용하지 않는다", async status => {
    const { wallet } = stubWallet();
    vi.mocked(wallet.reserveStudioCredits).mockResolvedValue({ id: "old-reservation", status, requestedAmount: 4 });
    await expect(beginStudioAiCreditCharge(wallet, capped, paid)).rejects.toMatchObject({ code: "credit_reservation_not_active" });
    expect(wallet.captureCreditReservation).not.toHaveBeenCalled();
  });

  it("상한을 검증할 수 없는 예약은 해제하고 실행을 거절한다", async () => {
    const { wallet } = stubWallet();
    vi.mocked(wallet.reserveStudioCredits).mockResolvedValue({ id: "bad-reservation", status: "reserved", requestedAmount: 6 });
    await expect(beginStudioAiCreditCharge(wallet, capped, paid)).rejects.toMatchObject({ code: "credit_limit_unverified" });
    expect(wallet.releaseCreditReservation).toHaveBeenCalledWith("bad-reservation");
    expect(wallet.captureCreditReservation).not.toHaveBeenCalled();
  });

  it("정산된 실제 금액만 캡처 영수증으로 보고한다", async () => {
    const { wallet } = stubWallet();
    vi.mocked(wallet.reserveStudioCredits).mockResolvedValue({ id: "reservation", status: "reserved", requestedAmount: 4 });
    vi.mocked(wallet.captureCreditReservation).mockResolvedValue({ status: "captured", capturedAmount: 4 });
    const charge = await beginStudioAiCreditCharge(wallet, capped, paid);
    expect(wallet.reserveStudioCredits).toHaveBeenCalledWith(expect.objectContaining({ maxCredits: 5 }));
    await expect(settleStudioAiCreditCharge(wallet, charge, { succeeded: true, providerFreePool: false })).resolves.toEqual({
      version: 1, maxCredits: 5, reservedCredits: 4, chargedCredits: 4, status: "captured",
    });
  });

  it("capture 실패·잘못된 반환은 재추론 대신 정산 미확인으로 남긴다", async () => {
    const { wallet } = stubWallet();
    const charge = { charged: true, reservationId: "reservation", maxCredits: 5, reservedCredits: 4 };
    const onFailure = vi.fn();
    vi.mocked(wallet.captureCreditReservation).mockRejectedValueOnce(new Error("private database detail"));
    vi.mocked(wallet.captureCreditReservation).mockResolvedValueOnce({ status: "captured", capturedAmount: 6 });
    for (let i = 0; i < 2; i++) {
      await expect(finalizeStudioAiCreditCharge(wallet, charge, { succeeded: true, providerFreePool: false }, onFailure)).resolves.toEqual({
        version: 1, maxCredits: 5, reservedCredits: 4, chargedCredits: null, status: "unknown", retry: "reconciliation_required",
      });
    }
    expect(onFailure).toHaveBeenCalledTimes(2);
    expect(wallet.reserveStudioCredits).not.toHaveBeenCalled();
  });

  it("무료·후원 경로의 0 상한은 지갑을 부르지 않고 0 청구 영수증을 반환한다", async () => {
    const { wallet } = stubWallet();
    for (const providers of [[{ freePool: true }], [{ freePool: false, sponsored: true }]]) {
      const charge = await beginStudioAiCreditCharge(wallet, { ...capped, providers, maxCredits: 0 });
      await expect(settleStudioAiCreditCharge(wallet, charge, { succeeded: true, providerFreePool: true })).resolves.toEqual({
        version: 1, maxCredits: 0, reservedCredits: 0, chargedCredits: 0, status: "not_charged",
      });
    }
    expect(wallet.reserveStudioCredits).not.toHaveBeenCalled();
  });
});

describe("shouldChargeStudioAiCredits", () => {
  it("무료 풀만 있으면 차감 대상이 아니다", () => {
    expect(shouldChargeStudioAiCredits([{ freePool: true }])).toBe(false);
    expect(shouldChargeStudioAiCredits([])).toBe(false);
  });

  it("후보에 운영자 부담 제공자가 있으면 차감 대상이다", () => {
    expect(
      shouldChargeStudioAiCredits([{ freePool: true }, { freePool: false }]),
    ).toBe(true);
  });
});

describe("begin/settleStudioAiCreditCharge", () => {
  it("운영자 부담 경로에서 예약하고 성공 시 캡처한다", async () => {
    const { wallet, calls } = stubWallet();
    const charge = await beginStudioAiCreditCharge(wallet, {
      userId: "user-1",
      task: "composition",
      idempotencyKey: "studio-ai-operation-0000000000000001",
      providers: [{ freePool: false }],
    }, new InMemoryPaidOperationsSettingStore(true));
    expect(charge).toEqual({
      charged: true,
      reservationId: "credit-reservation-1",
      feature: "ai.text.generate",
      reservedCredits: 1,
    });
    expect(wallet.reserveStudioCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey:
          "studio-ai-credit:studio-ai-operation-0000000000000001",
      }),
    );
    await settleStudioAiCreditCharge(wallet, charge, {
      succeeded: true,
      providerFreePool: false,
    });
    expect(calls.capture).toBe(1);
    expect(calls.release).toBe(0);
  });

  it("실패 시 예약을 해제한다 (해제 케이스)", async () => {
    const { wallet, calls } = stubWallet();
    const charge = await beginStudioAiCreditCharge(wallet, {
      userId: "user-1",
      task: "composition",
      idempotencyKey: "studio-ai-operation-0000000000000001",
      providers: [{ freePool: false }],
    }, new InMemoryPaidOperationsSettingStore(true));
    await settleStudioAiCreditCharge(wallet, charge, {
      succeeded: false,
      providerFreePool: false,
    });
    expect(calls.release).toBe(1);
    expect(calls.capture).toBe(0);
  });

  it("무료 풀 제공자로 성공했으면 예약했던 크레딧을 해제한다", async () => {
    const { wallet, calls } = stubWallet();
    const charge = await beginStudioAiCreditCharge(wallet, {
      userId: "user-1",
      task: "translation",
      idempotencyKey: "studio-ai-operation-0000000000000001",
      providers: [{ freePool: true }, { freePool: false }],
    }, new InMemoryPaidOperationsSettingStore(true));
    expect(charge.feature).toBe("ai.translation");
    await settleStudioAiCreditCharge(wallet, charge, {
      succeeded: true,
      providerFreePool: true,
    });
    expect(calls.release).toBe(1);
    expect(calls.capture).toBe(0);
  });

  it("무료 풀만 있으면 예약을 잡지 않는다", async () => {
    const { wallet, calls } = stubWallet();
    const charge = await beginStudioAiCreditCharge(wallet, {
      userId: "user-1",
      task: "composition",
      idempotencyKey: "studio-ai-operation-0000000000000001",
      providers: [{ freePool: true }],
    });
    expect(charge).toEqual({ charged: false });
    expect(calls.reserve).toBe(0);
    await settleStudioAiCreditCharge(wallet, charge, {
      succeeded: true,
      providerFreePool: true,
    });
    expect(calls.capture).toBe(0);
    expect(calls.release).toBe(0);
  });

  it("지갑이 주입되지 않았으면 차감을 건너뛴다", async () => {
    const charge = await beginStudioAiCreditCharge(null, {
      userId: "user-1",
      task: "composition",
      idempotencyKey: "studio-ai-operation-0000000000000001",
      providers: [{ freePool: false }],
    });
    expect(charge).toEqual({ charged: false, settlementUnknown: true });
    await expect(
      settleStudioAiCreditCharge(null, charge, {
        succeeded: true,
        providerFreePool: false,
      }),
    ).resolves.toBeUndefined();
  });

  it("유료 운영 OFF면 운영자 부담 예약을 PAID_OPERATIONS_DISABLED로 거부하고 지갑을 호출하지 않는다", async () => {
    const { wallet, calls } = stubWallet();
    const input = {
      userId: "user-1",
      task: "composition",
      idempotencyKey: "studio-ai-operation-0000000000000001",
      providers: [{ freePool: false }],
    };
    await expect(beginStudioAiCreditCharge(wallet, input)).rejects.toMatchObject({
      code: "PAID_OPERATIONS_DISABLED",
      status: 403,
    });
    await expect(
      beginStudioAiCreditCharge(wallet, input, new InMemoryPaidOperationsSettingStore(false)),
    ).rejects.toMatchObject({ code: "PAID_OPERATIONS_DISABLED" });
    expect(calls.reserve).toBe(0);
  });

  it("무료 풀만이면 스토어 OFF에서도 게이트를 거치지 않고 통과한다", async () => {
    const { wallet, calls } = stubWallet();
    const charge = await beginStudioAiCreditCharge(wallet, {
      userId: "user-1",
      task: "composition",
      idempotencyKey: "studio-ai-operation-0000000000000001",
      providers: [{ freePool: true }],
    }, new InMemoryPaidOperationsSettingStore(false));
    expect(charge).toEqual({ charged: false });
    expect(calls.reserve).toBe(0);
  });

  it("스토어 토글 ON→OFF→ON이 호출마다 즉시 반영된다", async () => {
    const { wallet, calls } = stubWallet();
    const store = new InMemoryPaidOperationsSettingStore(false);
    const input = {
      userId: "user-1",
      task: "composition",
      idempotencyKey: "studio-ai-operation-0000000000000001",
      providers: [{ freePool: false }],
    };
    await expect(beginStudioAiCreditCharge(wallet, input, store)).rejects.toMatchObject({
      code: "PAID_OPERATIONS_DISABLED",
    });
    await store.setPaidOperationsEnabled(true);
    const charge = await beginStudioAiCreditCharge(wallet, input, store);
    expect(charge.charged).toBe(true);
    await store.setPaidOperationsEnabled(false);
    await expect(beginStudioAiCreditCharge(wallet, input, store)).rejects.toMatchObject({
      code: "PAID_OPERATIONS_DISABLED",
    });
    expect(calls.reserve).toBe(1);
  });
});
