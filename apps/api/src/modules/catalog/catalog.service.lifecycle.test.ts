import "reflect-metadata";

import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadBundledCatalog } from "../../server/catalog-loader";

import { CatalogService } from "./catalog.service";
import {
  ensureLazyCatalogLoaded,
  isCatalogLazyLoadEnabled,
  resetLazyCatalogLoadAttemptForTest,
} from "./catalog-load-mode";
import { replaceCatalogData, resetCatalogToEmpty } from "../../../../../packages/core/src/catalog";

import type { INestApplicationContext } from "@nestjs/common";

vi.mock("../../platform/database", async () => ({
  ...await import("../../platform/database/schema"),
  db: {},
  dbClient: {},
}));

vi.mock("../../server/catalog-loader", () => ({
  loadBundledCatalog: vi.fn(),
}));

@Module({ providers: [CatalogService] })
class CatalogLifecycleTestModule {}

const emptyCatalog = {
  loaded: false as const,
  source: "empty",
  titleCount: 0,
  generatedAt: "2026-09-15T00:00:00.000Z",
};
let context: INestApplicationContext | null = null;
const ORIGINAL_CATALOG_LOAD_MODE = process.env.CATALOG_LOAD_MODE;
const ORIGINAL_CATALOG_EAGER_INIT = process.env.CATALOG_EAGER_INIT;

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.CATALOG_LOAD_MODE;
  delete process.env.CATALOG_EAGER_INIT;
  resetLazyCatalogLoadAttemptForTest();
  vi.mocked(loadBundledCatalog).mockReturnValue(emptyCatalog);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  await context?.close();
  context = null;
  if (ORIGINAL_CATALOG_LOAD_MODE === undefined) delete process.env.CATALOG_LOAD_MODE;
  else process.env.CATALOG_LOAD_MODE = ORIGINAL_CATALOG_LOAD_MODE;
  if (ORIGINAL_CATALOG_EAGER_INIT === undefined) delete process.env.CATALOG_EAGER_INIT;
  else process.env.CATALOG_EAGER_INIT = ORIGINAL_CATALOG_EAGER_INIT;
  resetLazyCatalogLoadAttemptForTest();
  resetCatalogToEmpty("lifecycle-test-cleanup");
  vi.restoreAllMocks();
});

describe("CatalogService bundled catalog lifecycle", () => {
  it("loads the reviewed catalog artifact exactly once during ordinary startup", async () => {
    context = await NestFactory.createApplicationContext(CatalogLifecycleTestModule, { logger: false });

    expect(loadBundledCatalog).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("catalog file missing"));
  });

  it("does not fail application startup when the bundled catalog is unreadable", async () => {
    vi.mocked(loadBundledCatalog).mockImplementation(() => {
      throw new Error("invalid gzip");
    });

    context = await NestFactory.createApplicationContext(CatalogLifecycleTestModule, { logger: false });

    expect(loadBundledCatalog).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith(
      "catalog load failed; runtime catalog is empty",
      expect.any(Error),
    );
  });

  it("looks up decoded route names without changing a literal percent or a percent sequence", async () => {
    const service = new CatalogService();
    vi.spyOn(service, "mergeKmasOnSiteAccess").mockResolvedValue({
      enabled: false, attempted: 0, updated: 0, cached: false, cacheTtlMs: 0,
      generatedAt: emptyCatalog.generatedAt,
    });
    const names = ["윤하늘 %", "윤하늘 %41", "윤하늘 A"];
    replaceCatalogData(names.map((author, index) => ({
      id: `author-boundary-${index}`, slug: `author-boundary-${index}`, type: "webtoon",
      title: `참여작 ${index}`, author, tags: [], genres: [], availability: [], cover: ["#333333", "#111111"],
      stats: { views: 0, ratingAvg: 0 },
    })));
    try {
      for (const [index, name] of names.entries()) {
        const record = await service.getAuthorData(name);
        expect(record?.author).toBe(name);
        expect(record?.works.map((work) => work.id)).toEqual([`author-boundary-${index}`]);
      }
      await expect(service.getAuthorData("없는 이름 %")).resolves.toBeNull();
    } finally {
      resetCatalogToEmpty("author-route-boundary-test");
    }
  });

  it("defers bundled catalog loading until first catalog read when CATALOG_LOAD_MODE=lazy", async () => {
    process.env.CATALOG_LOAD_MODE = "lazy";
    vi.mocked(loadBundledCatalog).mockReturnValue({
      loaded: true,
      source: "file-snapshot",
      titleCount: 245,
      generatedAt: emptyCatalog.generatedAt,
    });

    context = await NestFactory.createApplicationContext(CatalogLifecycleTestModule, { logger: false });
    expect(loadBundledCatalog).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("catalog lazy-load mode enabled"));

    const service = context.get(CatalogService);
    vi.spyOn(service, "mergeKmasOnSiteAccess").mockResolvedValue({
      enabled: false, attempted: 0, updated: 0, cached: false, cacheTtlMs: 0,
      generatedAt: emptyCatalog.generatedAt,
    });

    await service.getTagCloud();
    expect(loadBundledCatalog).toHaveBeenCalledTimes(1);

    await service.getAuthorDirectory();
    await service.getInsightsData();
    expect(loadBundledCatalog).toHaveBeenCalledTimes(1);
  });

  it("supports CATALOG_EAGER_INIT=false and lets explicit CATALOG_LOAD_MODE=eager override it", async () => {
    process.env.CATALOG_EAGER_INIT = "false";
    expect(isCatalogLazyLoadEnabled()).toBe(true);

    context = await NestFactory.createApplicationContext(CatalogLifecycleTestModule, { logger: false });
    expect(loadBundledCatalog).not.toHaveBeenCalled();
    await context.close();
    context = null;

    process.env.CATALOG_LOAD_MODE = "eager";
    expect(isCatalogLazyLoadEnabled()).toBe(false);
    context = await NestFactory.createApplicationContext(CatalogLifecycleTestModule, { logger: false });
    expect(loadBundledCatalog).toHaveBeenCalledOnce();
  });

  it("loads lazily at most once via ensureLazyCatalogLoaded helper", () => {
    process.env.CATALOG_LOAD_MODE = "lazy";
    const loader = vi.fn(() => ({ loaded: true, titleCount: 12 }));

    ensureLazyCatalogLoaded(loader);
    ensureLazyCatalogLoaded(loader);

    expect(loader).toHaveBeenCalledTimes(1);
  });
});
