import { afterEach, describe, expect, it, vi } from "vitest";

import { OgController } from "./og.controller";
import { renderOgPage } from "./og-page";

import type { CreatorMarketplaceService } from "../creator-marketplace/creator-marketplace.service";
import type { Response } from "express";

vi.mock("./og-page", () => ({ renderOgPage: vi.fn() }));
vi.mock("./og-readers", () => ({ PUBLIC_SHARE_OG_READERS: {} }));
vi.mock("../collaboration/collaboration.repository", () => ({ CollaborationRepository: class {} }));
vi.mock("../promotion/promotion.service", () => ({ PromotionService: class {} }));
vi.mock("../creator-marketplace/creator-marketplace.service", () => ({ CreatorMarketplaceService: class {} }));

afterEach(() => vi.clearAllMocks());

describe("OG 응답의 색인 정책 전달", () => {
  it.each(["noindex,nofollow,noarchive", undefined])("HTML의 robots=%j 정책만 HTTP 헤더로 전달한다", async (robots) => {
    const html = "<!doctype html><html><body></body></html>";
    vi.mocked(renderOgPage).mockResolvedValue({
      html,
      cacheControl: "public, max-age=300, s-maxage=86400",
      source: "title",
      robots,
    });
    const marketplace = { getById: vi.fn() } as unknown as CreatorMarketplaceService;
    const response = { status: vi.fn(), setHeader: vi.fn(), send: vi.fn() };

    await new OgController(marketplace).render(
      { slug: "test-title" }, "Googlebot/2.1", response as unknown as Response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.setHeader).toHaveBeenCalledWith("Content-Type", "text/html; charset=utf-8");
    expect(response.setHeader).toHaveBeenCalledWith("X-ToonStudio-OG-Source", "render-core:title");
    if (robots) {
      expect(response.setHeader).toHaveBeenCalledWith("X-Robots-Tag", robots);
    } else {
      expect(response.setHeader).not.toHaveBeenCalledWith("X-Robots-Tag", expect.anything());
    }
    expect(response.send).toHaveBeenCalledWith(html);
  });
});
