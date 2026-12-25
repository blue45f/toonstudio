import { describe, expect, it } from "vitest";

import {
  canBypassMarketPurchaseForStudio,
  formatMarketPriceKrw,
  resolveMarketCardPrice,
} from "./market-price";

describe("resolveMarketCardPrice (P-4: 카드에 가격 표시)", () => {
  it.each([false, true])("서버 상품 가격은 공개 설정의 유료 상태(%s)와 표준 가격보다 우선한다", (isPaidMode) => {
    expect(resolveMarketCardPrice({
      isPaidMode, defaultPriceKrw: 4900, catalogPriceKrw: 1200,
    })).toEqual({ kind: "paid", label: "1,200원", caption: null });
  });

  it.each([false, true])("서버가 무료로 확인한 상품은 유료 상태(%s)에서도 무료로 표시한다", (isPaidMode) => {
    expect(resolveMarketCardPrice({
      isPaidMode, defaultPriceKrw: 4900, catalogPriceKrw: 0,
    })).toEqual({ kind: "free", label: "무료", caption: null });
  });

  it("올바르지 않은 상품 가격은 표시하지 않고 기존 표준 가격으로 돌아간다", () => {
    for (const catalogPriceKrw of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(resolveMarketCardPrice({
        isPaidMode: true, defaultPriceKrw: 4900, catalogPriceKrw,
      })).toEqual({ kind: "paid", label: "4,900원", caption: "표준 가격" });
    }
  });

  it("무료 운영이면 표준 가격이 있어도 무료다", () => {
    expect(resolveMarketCardPrice({ isPaidMode: false, defaultPriceKrw: 4900 })).toEqual({
      kind: "free",
      label: "무료",
      caption: null,
    });
    expect(resolveMarketCardPrice({ isPaidMode: false })).toEqual({
      kind: "free",
      label: "무료",
      caption: null,
    });
  });

  it("유료 운영이면 표준 가격을 캡션과 함께 표시한다 (확정가로 단정하지 않음)", () => {
    expect(resolveMarketCardPrice({ isPaidMode: true, defaultPriceKrw: 4900 })).toEqual({
      kind: "paid",
      label: "4,900원",
      caption: "표준 가격",
    });
  });

  it("유료 운영인데 가격이 미확정이면 금액을 지어내지 않고 유료라고만 한다", () => {
    for (const bad of [null, undefined, 0, -100, Number.NaN, 4900.5]) {
      expect(resolveMarketCardPrice({ isPaidMode: true, defaultPriceKrw: bad }).kind).toBe(
        "paid-unknown",
      );
      expect(resolveMarketCardPrice({ isPaidMode: true, defaultPriceKrw: bad }).label).toBe("유료");
    }
  });
});

describe("formatMarketPriceKrw", () => {
  it("천 단위 구분과 원 단위를 붙인다", () => {
    expect(formatMarketPriceKrw(4900)).toBe("4,900원");
    expect(formatMarketPriceKrw(1000000)).toBe("1,000,000원");
    expect(formatMarketPriceKrw(0)).toBe("0원");
  });
});

describe("canBypassMarketPurchaseForStudio", () => {
  it("allows direct Studio launch only when acquired or explicitly free (fail-closed on pending/paid)", () => {
    expect(canBypassMarketPurchaseForStudio("free", false)).toBe(true);
    expect(canBypassMarketPurchaseForStudio("free", true)).toBe(true);
    expect(canBypassMarketPurchaseForStudio("paid", false)).toBe(false);
    expect(canBypassMarketPurchaseForStudio("paid", true)).toBe(true);
    expect(canBypassMarketPurchaseForStudio("paid-unknown", false)).toBe(false);
    expect(canBypassMarketPurchaseForStudio("paid-unknown", true)).toBe(true);
    expect(canBypassMarketPurchaseForStudio("pending", false)).toBe(false);
    expect(canBypassMarketPurchaseForStudio("pending", true)).toBe(true);
  });
});
