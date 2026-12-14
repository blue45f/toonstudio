import { Controller, Get, Headers, Inject, Query, Res } from "@nestjs/common";





import { loadBundledCatalog } from "../../server/catalog-loader";
import { ensureLazyCatalogLoaded } from "../catalog/catalog-load-mode";
import { CollaborationRepository } from "../collaboration/collaboration.repository";
import { CreatorMarketplaceService } from "../creator-marketplace/creator-marketplace.service";
import { PromotionService } from "../promotion/promotion.service";
import { renderOgPage } from "./og-page";
import { PUBLIC_SHARE_OG_READERS } from "./og-readers";

import type { Response } from "express";

@Controller()
export class OgController {
  private readonly collaboration = new CollaborationRepository();
  private readonly promotion = new PromotionService();

  constructor(
    @Inject(CreatorMarketplaceService)
    private readonly marketplace: CreatorMarketplaceService,
  ) {}

  @Get("og")
  async render(
    @Query() query: Record<string, unknown>,
    @Headers("user-agent") userAgent: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    ensureLazyCatalogLoaded(() => loadBundledCatalog());
    const page = await renderOgPage({
      query,
      userAgent,
      canonicalHost: process.env.CANONICAL_HOST,
      readers: {
        ...PUBLIC_SHARE_OG_READERS,
        readMarketResource: (identifier) => this.marketplace.getById(identifier),
      },
    });
    response.status(page.status);
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.setHeader("Cache-Control", page.cacheControl);
    response.vary("User-Agent");
    response.setHeader("X-ToonStudio-OG-Source", `render-core:${page.source}`);
    if (page.robots) response.setHeader("X-Robots-Tag", page.robots);
    if (page.status === 503) response.setHeader("Retry-After", "60");
    response.send(page.html);
  }
}
