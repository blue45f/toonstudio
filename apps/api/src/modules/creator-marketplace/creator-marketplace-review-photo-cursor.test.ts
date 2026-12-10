import { randomUUID } from "node:crypto";

import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { encodeMarketplacePhotoCursor, parseMarketplacePhotoCursor } from "./creator-marketplace-review-photo-cursor";

describe("marketplace photo review cursor", () => {
  const key = "toonspectrum:market-package:" + "a".repeat(64);
  const anchor = randomUUID();
  const date = "2026-12-10T00:00:00.123Z";

  it("긴 legacy 후기 ID 대신 보존 원장의 UUID만 담아 512자 안에서 경계를 왕복한다", () => {
    const value = encodeMarketplacePhotoCursor(key, anchor, date);
    expect(value.length).toBeLessThanOrEqual(512);
    expect(parseMarketplacePhotoCursor(value, key)).toMatchObject({ v: 1, anchor, createdAt: date });
  });

  it("같은 커서를 다른 상품 범위에 재사용하지 못한다", () => {
    expect(() => parseMarketplacePhotoCursor(encodeMarketplacePhotoCursor(key, anchor, date), "other-package"))
      .toThrow(BadRequestException);
  });

  it.each(["!", "a".repeat(513), "AAAA=", "e30"])("잘못되거나 비정규적인 커서 %s를 거부한다", (value) => {
    expect(() => parseMarketplacePhotoCursor(value, key)).toThrow(BadRequestException);
  });

  it("버전·알 수 없는 필드·시간 범위·anchor 구조를 엄격히 검증한다", () => {
    const valid = parseMarketplacePhotoCursor(encodeMarketplacePhotoCursor(key, anchor, date), key);
    for (const patch of [{ v: 2 }, { privateBucket: "bad" }, { createdAt: "2026-02-30T00:00:00.000Z" },
      { createdAt: "2026-12-10T00:00:00+00:00" }, { anchor: "../private" }]) {
      const value = Buffer.from(JSON.stringify({ ...valid, ...patch })).toString("base64url");
      expect(() => parseMarketplacePhotoCursor(value, key)).toThrow(BadRequestException);
    }
  });

  it("첫 페이지는 커서가 없고 NULL 날짜에 사용하는 epoch 경계도 지원한다", () => {
    expect(parseMarketplacePhotoCursor(undefined, key)).toBeNull();
    const value = encodeMarketplacePhotoCursor(key, anchor, new Date(0).toISOString());
    expect(parseMarketplacePhotoCursor(value, key)?.createdAt).toBe(new Date(0).toISOString());
  });

  it.each([0, 1, 2])("운영자 배치 우선순위 %i를 별도 버전으로 유지하며 정렬 모드 혼용을 거부한다", (priority) => {
    const value = encodeMarketplacePhotoCursor(key, anchor, date, priority);
    expect(parseMarketplacePhotoCursor(value, key, true)).toMatchObject({ v: 2, anchor, createdAt: date, priority });
    expect(() => parseMarketplacePhotoCursor(value, key)).toThrow(BadRequestException);
    expect(() => parseMarketplacePhotoCursor(encodeMarketplacePhotoCursor(key, anchor, date), key, true)).toThrow(BadRequestException);
  });

  it("순위 경계의 잘못된 타입·범위와 비공개 필드를 거절한다", () => {
    const valid = parseMarketplacePhotoCursor(encodeMarketplacePhotoCursor(key, anchor, date, 1), key, true);
    for (const patch of [{ priority: -1 }, { priority: 3 }, { priority: "0" }, { reason: "private" }]) {
      const value = Buffer.from(JSON.stringify({ ...valid, ...patch })).toString("base64url");
      expect(() => parseMarketplacePhotoCursor(value, key, true)).toThrow(BadRequestException);
    }
  });
});
