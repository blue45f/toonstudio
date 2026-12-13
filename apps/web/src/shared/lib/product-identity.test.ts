import { describe, expect, it } from "vitest";

import { PRODUCT_IDENTITY, PRODUCT_START_DESTINATIONS, resolveProductLocale } from "./product-identity";

describe("product identity", () => {
  it("defines one plain promise in Korean and English", () => {
    for (const locale of ["ko", "en"] as const) {
      const copy = PRODUCT_IDENTITY[locale];
      expect(copy.brand.length).toBeGreaterThan(0);
      expect(copy.category.length).toBeGreaterThan(0);
      expect(copy.headline).toHaveLength(2);
      expect(copy.description.length).toBeGreaterThan(40);
      expect(copy.seoTitle.length).toBeGreaterThan(10);
      expect(copy.seoDescription.length).toBeGreaterThan(40);
    }
    expect(PRODUCT_IDENTITY.ko.headline.join(" ")).toBe("첫 컷부터 연재까지.");
    expect(PRODUCT_IDENTITY.en.headline.join(" ")).toBe("From sketch to series.");
    expect(PRODUCT_IDENTITY.ko.seoTitle).toBe("툰스튜디오 · 웹툰 제작과 연재 관리");
    expect(PRODUCT_IDENTITY.en.seoTitle).toBe("ToonStudio · Create webtoons and manage your series");
  });

  it("keeps hype and unproven real-time claims out of the identity copy", () => {
    const copy = JSON.stringify(PRODUCT_IDENTITY);
    for (const hype of ["올인원", "모든 것을 한곳에서", "실시간", "차세대", "혁신"]) {
      expect(copy).not.toContain(hype);
    }
    expect(copy).not.toMatch(/all-in-one|real-time|whole webtoon in one place/iu);
  });

  it("offers task-first destinations without duplicate routes", () => {
    expect(PRODUCT_START_DESTINATIONS.map((destination) => destination.id)).toEqual([
      "plan",
      "draw",
      "three-d",
      "assets",
      "collaborate",
      "publish",
    ]);
    expect(new Set(PRODUCT_START_DESTINATIONS.map((destination) => destination.href)).size).toBe(
      PRODUCT_START_DESTINATIONS.length,
    );
    expect(PRODUCT_START_DESTINATIONS.map((destination) => destination.href)).toEqual([
      "/story-lab", "/create", "/studio/bg3d", "/studio/assets", "/production", "/studio/publish",
    ]);
    for (const destination of PRODUCT_START_DESTINATIONS) {
      expect(destination.href).toMatch(/^\//u);
      expect(destination.label.ko.length).toBeGreaterThan(0);
      expect(destination.label.en.length).toBeGreaterThan(0);
      expect(destination.description.ko.length).toBeGreaterThan(8);
      expect(destination.description.en.length).toBeGreaterThan(8);
    }
  });

  it("does not position external drawing software as a required dependency", () => {
    const copy = JSON.stringify({ PRODUCT_IDENTITY, PRODUCT_START_DESTINATIONS });
    for (const obsolete of [
      "그림은 익숙한 도구에서",
      "기존 드로잉 도구 그대로",
      "Keep your drawing tools",
      "No tool migration required",
    ]) {
      expect(copy).not.toContain(obsolete);
    }
  });

  it("normalizes regional language tags safely", () => {
    expect(resolveProductLocale("ko-KR")).toBe("ko");
    expect(resolveProductLocale("ko_KR")).toBe("ko");
    expect(resolveProductLocale("en-US")).toBe("en");
    expect(resolveProductLocale("ja-JP")).toBe("en");
  });
});
