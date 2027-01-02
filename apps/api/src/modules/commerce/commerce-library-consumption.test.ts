import { describe, expect, it } from "vitest";
import { isOrderConsumedInLibrary } from "./commerce-library-consumption";

const timestamp = (delta: number) => new Date(1_000 + delta);
const row = {
  productId: "publisher/package",
  resourceId: "release",
  approvedAt: timestamp(0),
  createdAt: timestamp(-100),
};
const item = {
  publisherId: "publisher",
  packageId: "package",
  addedFromReleaseId: "other",
  lastConfirmedReleaseId: null,
  addedAt: timestamp(-1),
  archivedAt: timestamp(-1),
  lastConfirmedAt: null,
  updatedAt: timestamp(1),
};

describe("기존 주문의 라이브러리 사용 판정", () => {
  it("상품·출시 식별자 일치와 구매 이후 사용 시각을 함께 요구한다", () => {
    expect(isOrderConsumedInLibrary(row, [item])).toBe(false);
    expect(isOrderConsumedInLibrary(row, [{ ...item, addedAt: timestamp(0) }])).toBe(true);
    expect(isOrderConsumedInLibrary(row, [{ ...item, archivedAt: null }])).toBe(true);
    expect(isOrderConsumedInLibrary(row, [{ ...item, lastConfirmedAt: timestamp(1) }])).toBe(true);
    expect(isOrderConsumedInLibrary(row, [{ ...item, packageId: "other", addedAt: timestamp(1) }])).toBe(false);
    expect(isOrderConsumedInLibrary(row, [{ ...item, packageId: "other", addedFromReleaseId: "release", addedAt: timestamp(1) }])).toBe(true);
    expect(isOrderConsumedInLibrary(row, [{ ...item, packageId: "other", lastConfirmedReleaseId: "release", lastConfirmedAt: timestamp(1) }])).toBe(true);
    expect(isOrderConsumedInLibrary({ ...row, approvedAt: null }, [item])).toBe(true);
  });
});
