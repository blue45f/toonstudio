import { afterEach, describe, expect, it, vi } from "vitest";
import { response as expressResponse } from "express";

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
  it("사용자 에이전트 분기가 기존 CORS·압축 Vary를 보존한다", async () => {
    vi.mocked(renderOgPage).mockResolvedValue({
      status: 200,
      html: "<!doctype html><html><body><h1>공개 작품</h1></body></html>",
      source: "title",
      cacheControl: "public, max-age=300, s-maxage=86400",
    });
    const headers = new Headers({ Vary: "Origin, Accept-Encoding" });
    const response = {
      status: vi.fn(),
      send: vi.fn(),
      getHeader: (name: string) => headers.get(name) ?? undefined,
      setHeader: (name: string, value: string) => { headers.set(name, value); },
      vary: expressResponse.vary,
    };
    const marketplace = { getById: vi.fn() } as unknown as CreatorMarketplaceService;

    await new OgController(marketplace).render(
      { slug: "public-title" }, "Googlebot/2.1", response as unknown as Response,
    );

    expect(headers.get("Vary")).toBe("Origin, Accept-Encoding, User-Agent");
  });

  it.each(["noindex,nofollow,noarchive", undefined])("HTML의 robots=%j 정책만 HTTP 헤더로 전달한다", async (robots) => {
    const html = "<!doctype html><html><body></body></html>";
    vi.mocked(renderOgPage).mockResolvedValue({
      status: 200,
      html,
      cacheControl: "public, max-age=300, s-maxage=86400",
      source: "title",
      robots,
    });
    const marketplace = { getById: vi.fn() } as unknown as CreatorMarketplaceService;
    const response = { status: vi.fn(), setHeader: vi.fn(), send: vi.fn(), vary: vi.fn() };

    await new OgController(marketplace).render(
      { slug: "test-title" }, "Googlebot/2.1", response as unknown as Response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.setHeader).toHaveBeenCalledWith("Content-Type", "text/html; charset=utf-8");
    expect(response.vary).toHaveBeenCalledExactlyOnceWith("User-Agent");
    expect(response.setHeader).not.toHaveBeenCalledWith("Vary", expect.anything());
    expect(response.setHeader).toHaveBeenCalledWith("X-ToonStudio-OG-Source", "render-core:title");
    if (robots) {
      expect(response.setHeader).toHaveBeenCalledWith("X-Robots-Tag", robots);
    } else {
      expect(response.setHeader).not.toHaveBeenCalledWith("X-Robots-Tag", expect.anything());
    }
    expect(response.send).toHaveBeenCalledWith(html);
  });

  it.each([404, 503] as const)("공개 조회 실패 %s를 200으로 바꾸지 않고 캐시·재시도 정책을 전달한다", async (status) => {
    const html = "<!doctype html><html><body><h1>페이지를 불러올 수 없습니다.</h1></body></html>";
    vi.mocked(renderOgPage).mockResolvedValue({
      status,
      html,
      source: "fallback",
      cacheControl: "no-store",
      robots: "noindex,nofollow,noarchive",
    });
    const marketplace = { getById: vi.fn() } as unknown as CreatorMarketplaceService;
    const response = { status: vi.fn(), setHeader: vi.fn(), send: vi.fn(), vary: vi.fn() };

    await new OgController(marketplace).render(
      { slug: "missing-title" }, "Google-InspectionTool/1.0", response as unknown as Response,
    );

    expect(response.status).toHaveBeenCalledExactlyOnceWith(status);
    expect(response.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(response.setHeader).toHaveBeenCalledWith("X-Robots-Tag", "noindex,nofollow,noarchive");
    expect(response.vary).toHaveBeenCalledExactlyOnceWith("User-Agent");
    expect(response.setHeader).not.toHaveBeenCalledWith("Vary", expect.anything());
    if (status === 503) expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "60");
    else expect(response.setHeader).not.toHaveBeenCalledWith("Retry-After", expect.anything());
    expect(response.send).toHaveBeenCalledWith(html);
  });
});
