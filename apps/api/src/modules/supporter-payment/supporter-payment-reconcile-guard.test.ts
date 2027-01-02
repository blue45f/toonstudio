import { describe, expect, it } from "vitest";

import { canApplySupporterSnapshot } from "./supporter-payment-reconcile-guard";

describe("canApplySupporterSnapshot", () => {
  it("취소 완료를 승인 상태로 되돌리지 않는다", () => {
    expect(
      canApplySupporterSnapshot(
        { providerStatus: "CANCELED", balanceAmount: 0 },
        { status: "DONE", balanceAmount: 10000 },
      ),
    ).toBe(false);
  });

  it("상태 순위가 뒤로 가는 스냅샷을 거절한다", () => {
    expect(
      canApplySupporterSnapshot(
        { providerStatus: "DONE", balanceAmount: 10000 },
        { status: "IN_PROGRESS", balanceAmount: 10000 },
      ),
    ).toBe(false);
  });

  it("승인 후 잔액이 늘어나는 스냅샷을 거절한다", () => {
    expect(
      canApplySupporterSnapshot(
        { providerStatus: "PARTIAL_CANCELED", balanceAmount: 5000 },
        { status: "PARTIAL_CANCELED", balanceAmount: 10000 },
      ),
    ).toBe(false);
  });

  it("정상 전이와 부분 취소는 허용한다", () => {
    expect(
      canApplySupporterSnapshot(
        { providerStatus: "WAITING_FOR_DEPOSIT", balanceAmount: 0 },
        { status: "DONE", balanceAmount: 10000 },
      ),
    ).toBe(true);
    expect(
      canApplySupporterSnapshot(
        { providerStatus: "DONE", balanceAmount: 10000 },
        { status: "PARTIAL_CANCELED", balanceAmount: 5000 },
      ),
    ).toBe(true);
    expect(
      canApplySupporterSnapshot(
        { providerStatus: "CANCELED", balanceAmount: 0 },
        { status: "CANCELED", balanceAmount: 0 },
      ),
    ).toBe(true);
  });
});
