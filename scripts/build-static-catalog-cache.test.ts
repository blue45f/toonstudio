import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { assert, describe, expect, it } from "vitest";

import { createCatalogRangeSearchClient } from "../apps/web/src/platform/catalog-range-search/catalog-range-index-client";
import { parseCatalogRangeIndexManifest } from "../apps/web/src/platform/catalog-range-search/catalog-range-index-format";

import { computeCatalogInputsHash, runStaticCatalogBuild } from "./build-static-catalog";

import type { Title } from "../apps/web/src/shared/lib/types";

function makeSampleTitle(overrides: Partial<Title> = {}): Title {
  return {
    id: "title-1",
    slug: "sample-webtoon",
    title: "샘플 웹툰",
    altTitles: ["Sample Webtoon"],
    type: "webtoon",
    status: "ongoing",
    ageRating: "all",
    genres: ["판타지"],
    tags: ["액션"],
    author: "홍길동",
    synopsis: "테스트용 작품 시놉시스입니다.",
    cover: ["#112233", "#445566"],
    releaseYear: 2026,
    updateDays: ["월"],
    featured: true,
    availability: [
      {
        platformId: "naver-webtoon",
        url: "https://example.invalid/title-1",
        pricing: "free",
      },
    ],
    stats: {
      views: 120_000,
      likes: 4_500,
      ratingAvg: 4.8,
      ratingCount: 320,
      ratingDist: [5, 10, 20, 85, 200],
      bookmarks: 2_100,
      rankDelta: 0,
      trendingScore: 70,
      completionRate: 80,
      bingeIndex: 75,
    },
    ...overrides,
  };
}

function writeCatalogGz(filePath: string, titles: Title[]): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, gzipSync(JSON.stringify({ titles })));
}

describe("build-static-catalog 입력 해시 스킵 캐시", () => {
  it("동일 입력·유효 출력에서는 즉시 건너뛰고, 입력·날짜·출력 손상·--force에서 안전하게 재생성한다", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "toonstudio-catalog-cache-"));
    try {
      const srcGz = path.join(dir, "catalog.json.gz");
      const relatedFile = path.join(dir, "related-info.json");
      const publicDir = path.join(dir, "public");
      const outDir = path.join(publicDir, "data");
      const cacheFile = path.join(dir, "cache/static-catalog.json");

      writeCatalogGz(srcGz, [
        makeSampleTitle({ id: "t-1", slug: "alpha", title: "알파" }),
        makeSampleTitle({ id: "t-2", slug: "beta", title: "베타", type: "webnovel", featured: false }),
      ]);
      writeFileSync(relatedFile, JSON.stringify({}));

      let newsCalls = 0;
      const writeNewsImpl = async ({ outFile }: { outFile: string }) => {
        newsCalls += 1;
        mkdirSync(path.dirname(outFile), { recursive: true });
        const payload = { items: [], generatedAt: "2026-11-22T00:00:00.000Z" };
        writeFileSync(outFile, JSON.stringify(payload));
        return payload;
      };

      const run = (overrides: Partial<Parameters<typeof runStaticCatalogBuild>[0]> = {}) =>
        runStaticCatalogBuild({
          srcGz,
          relatedFile,
          publicDir,
          outDir,
          cacheFile,
          kstDate: "2026-11-22",
          log: () => {},
          writeNewsImpl,
          ...overrides,
        });

      // 1) 최초 실행: 전체 생성
      const first = await run();
      expect(first.skipped).toBe(false);
      expect(first.titleCount).toBe(2);
      expect(newsCalls).toBe(1);
      const home = JSON.parse(readFileSync(path.join(outDir, "home.json"), "utf8")) as {
        newest: Title[]; topRated: Title[]; waitFree: Title[];
      };
      expect(home.newest.map(({ id }) => id)).toEqual(["t-1"]);
      expect(home.topRated.map(({ id }) => id)).toEqual(["t-1"]);
      expect(home.waitFree.map(({ id }) => id)).toEqual(["t-1"]);
      const titlesSnapshot = JSON.parse(readFileSync(path.join(outDir, "titles.json"), "utf8")) as {
        items: Title[];
        meta: { total: number; query: string | null; ids: string[]; sort: string; generatedAt: string; source: string };
      };
      expect(titlesSnapshot.items.map(({ id }) => id)).toEqual(["t-1", "t-2"]);
      expect(titlesSnapshot.meta).toMatchObject({
        total: 2,
        query: null,
        ids: [],
        sort: "popular",
        source: "static-catalog",
      });
      expect(titlesSnapshot.meta.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
      expect(existsSync(path.join(outDir, "ranking/popular-all.json"))).toBe(true);
      expect(existsSync(path.join(outDir, "explore.json"))).toBe(false);
      expect(existsSync(path.join(outDir, "catalog/manifest.json"))).toBe(true);
      expect(existsSync(path.join(publicDir, "sitemap.xml"))).toBe(true);

      const rangeFile = path.join(publicDir, "assets/search/catalog-range-manifest.json");
      const range = parseCatalogRangeIndexManifest(JSON.parse(readFileSync(rangeFile, "utf8")));
      assert.isNotNull(range);
      const objectFile = path.join(publicDir, range.objectPath);
      const bytes = readFileSync(objectFile);
      const digest = createHash("sha256").update(bytes).digest("hex");
      expect(range).toMatchObject({
        docCount: 2, objectBytes: bytes.length, objectPath: `/assets/search/catalog-range-${digest}.bin`,
      });
      const client = createCatalogRangeSearchClient({
        fetchImpl: async (url) => new Response(readFileSync(path.join(publicDir, String(url)))),
      });
      const page = await client.search("알파", { page: 1, pageSize: 10 });
      expect(page?.items.map((row) => row.slug)).toEqual(["alpha"]);

      // 2) 동일 입력·동일 날짜 재실행: 캐시 적중으로 즉시 스킵
      const second = await run();
      expect(second.skipped).toBe(true);
      expect(second.reason).toBe("cache-hit");
      expect(second.inputsHash).toBe(first.inputsHash);
      expect(newsCalls).toBe(1);

      // 3) --force 옵션: 캐시 무시하고 강제 재생성
      const forced = await run({ force: true });
      expect(forced.skipped).toBe(false);
      expect(forced.reason).toBe("forced");
      expect(newsCalls).toBe(2);

      // 4) 출력 샤드 파일 1개 삭제 시 캐시 미스 → 자동 복구
      const manifest = JSON.parse(readFileSync(path.join(outDir, "catalog/manifest.json"), "utf8")) as {
        shards: Array<{ file: string }>;
      };
      const firstShardPath = path.join(outDir, manifest.shards[0].file);
      rmSync(firstShardPath);
      const afterShardMissing = await run();
      expect(afterShardMissing.skipped).toBe(false);
      expect(existsSync(firstShardPath)).toBe(true);
      expect(newsCalls).toBe(3);

      // 4-b) titles.json 누락 시에도 캐시 미스 → 자동 복구
      const titlesPath = path.join(outDir, "titles.json");
      rmSync(titlesPath);
      const afterTitlesMissing = await run();
      expect(afterTitlesMissing.skipped).toBe(false);
      expect(existsSync(titlesPath)).toBe(true);
      expect(newsCalls).toBe(4);

      // 5) manifest 변조 시 캐시 미스 → 자동 복구
      writeFileSync(path.join(outDir, "catalog/manifest.json"), '{"version":1,"count":0,"shards":[]}');
      const afterManifestTamper = await run();
      expect(afterManifestTamper.skipped).toBe(false);
      expect(newsCalls).toBe(5);

      // 6) KST 날짜 변경 시 캐시 무효화
      const nextDay = await run({ kstDate: "2026-11-23" });
      expect(nextDay.skipped).toBe(false);
      expect(nextDay.inputsHash).not.toBe(first.inputsHash);
      expect(newsCalls).toBe(6);

      // 7) 입력 카탈로그 gz 내용 변경 시 캐시 무효화
      writeCatalogGz(srcGz, [
        makeSampleTitle({ id: "t-1", slug: "alpha", title: "알파 개정판" }),
        makeSampleTitle({ id: "t-2", slug: "beta", title: "베타", type: "webnovel", featured: false }),
        makeSampleTitle({ id: "t-3", slug: "gamma", title: "감마" }),
      ]);
      const afterInputChange = await run({ kstDate: "2026-11-23" });
      expect(afterInputChange.skipped).toBe(false);
      expect(afterInputChange.titleCount).toBe(3);
      expect(newsCalls).toBe(7);
      expect(existsSync(objectFile)).toBe(false);

      // 8) 검색 매니페스트 또는 해당 바이너리 누락 시 같은 입력으로도 재생성한다.
      const updated = parseCatalogRangeIndexManifest(JSON.parse(readFileSync(rangeFile, "utf8")));
      assert.isNotNull(updated);
      expect(updated.docCount).toBe(3);
      for (const file of [rangeFile, path.join(publicDir, updated.objectPath)]) {
        rmSync(file);
        expect((await run({ kstDate: "2026-11-23" })).skipped).toBe(false);
        expect(existsSync(file)).toBe(true);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("--print-cache-key CLI는 computeCatalogInputsHash와 일치하는 64자리 SHA-256을 출력한다", () => {
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const tsxBin = path.join(rootDir, "node_modules", ".bin", "tsx");
    const output = execFileSync(tsxBin, ["scripts/build-static-catalog.ts", "--print-cache-key"], {
      cwd: rootDir,
      encoding: "utf8",
    }).trim();
    expect(output).toMatch(/^[0-9a-f]{64}$/u);
    expect(output).toBe(computeCatalogInputsHash());
  });
});
