import { describe, expect, it } from "vitest";

import {
  assertCommerceCreateKeyMatchesProduct,
  assertCommerceStatusTransition,
} from "./commerce-order-guards";

describe("주문 생성 멱등키 결합", () => {
  it("같은 상품 재시도는 통과하고 다른 상품 재사용은 거부한다", () => {
    const existing = { productId: "publisher/package-a", resourceId: "release-a" };
    expect(() => assertCommerceCreateKeyMatchesProduct(existing, {
      productId: "publisher/package-a",
      resourceId: "release-a",
    })).not.toThrow();
    expect(() => assertCommerceCreateKeyMatchesProduct(existing, {
      productId: "publisher/package-b",
      resourceId: "release-b",
    })).toThrow();
    expect(() => assertCommerceCreateKeyMatchesProduct(existing, {
      productId: "publisher/package-a",
      resourceId: "release-b",
    })).toThrow();
  });
});

describe("결제 상태 단조성", () => {
  it("확정 전 전이와 DONE 이후 취소 전이는 허용한다", () => {
    expect(() => assertCommerceStatusTransition("READY", "DONE")).not.toThrow();
    expect(() => assertCommerceStatusTransition("IN_PROGRESS", "ABORTED")).not.toThrow();
    expect(() => assertCommerceStatusTransition("DONE", "CANCELED")).not.toThrow();
    expect(() => assertCommerceStatusTransition("DONE", "PARTIAL_CANCELED")).not.toThrow();
    expect(() => assertCommerceStatusTransition("PARTIAL_CANCELED", "CANCELED")).not.toThrow();
    expect(() => assertCommerceStatusTransition("DONE", "DONE")).not.toThrow();
  });

  it("확정 상태를 이전 상태로 되돌리는 전이는 거부한다", () => {
    expect(() => assertCommerceStatusTransition("DONE", "READY")).toThrow();
    expect(() => assertCommerceStatusTransition("DONE", "IN_PROGRESS")).toThrow();
    expect(() => assertCommerceStatusTransition("CANCELED", "DONE")).toThrow();
    expect(() => assertCommerceStatusTransition("EXPIRED", "DONE")).toThrow();
    expect(() => assertCommerceStatusTransition("PARTIAL_CANCELED", "DONE")).toThrow();
  });
});
