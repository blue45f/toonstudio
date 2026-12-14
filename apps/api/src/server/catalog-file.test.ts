import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { loadCatalogTitlesFromFile, parseCatalogBuffer } from "./catalog-file";

function sampleTitle(id: string, title = "테스트 작품") {
  return {
    id,
    slug: id,
    title,
    author: "작가A",
    type: "webtoon",
    genres: ["판타지"],
    tags: ["학원"],
    synopsis: '따옴표 "내부" {중괄호} [대괄호] 포함 소개',
    availability: [{ platformId: "naver", url: `https://example.com/${id}` }],
    cover: ["#112233", "#445566"],
    stats: { views: 1000, likes: 100, bookmarks: 50, ratingAvg: 4.5, ratingCount: 10 },
  };
}

describe("parseCatalogBuffer & loadCatalogTitlesFromFile", () => {
  it("parses wrapper object with skipped metadata/merge blocks and trailing sourceVersion/runHash", () => {
    const payload = {
      metadata: {
        nested: { deep: '문자열 안의 "titles":[1,2] 와 } 닫기' },
        counts: [1, 2, 3],
      },
      titles: [sampleTitle("t-1", "첫 번째"), sampleTitle("t-2", "두 번째")],
      count: 2,
      merge: { stages: ["a", "b"] },
      sourceVersion: "manual-2026-12-14",
      runHash: "abc123",
    };
    const parsed = parseCatalogBuffer(Buffer.from(JSON.stringify(payload), "utf8"));
    expect(parsed).not.toBeNull();
    expect(parsed?.titles).toHaveLength(2);
    expect(parsed?.titles[0]?.id).toBe("t-1");
    expect(parsed?.titles[1]?.title).toBe("두 번째");
    expect(parsed?.sourceVersion).toBe("manual-2026-12-14");
    expect(parsed?.runHash).toBe("abc123");
  });

  it("parses bare array JSON with UTF-8 BOM", () => {
    const raw = `\uFEFF${JSON.stringify([sampleTitle("bare-1")])}`;
    const parsed = parseCatalogBuffer(Buffer.from(raw, "utf8"));
    expect(parsed?.titles).toHaveLength(1);
    expect(parsed?.titles[0]?.id).toBe("bare-1");
  });

  it("rejects malformed JSON, non-array titles, or trailing bytes", () => {
    expect(parseCatalogBuffer(Buffer.from('{"titles": "not-an-array"}', "utf8"))).toBeNull();
    expect(parseCatalogBuffer(Buffer.from('{"titles": [{"id":"a"}]', "utf8"))).toBeNull();
    expect(parseCatalogBuffer(Buffer.from('{"titles": []} trailing', "utf8"))).toBeNull();
    expect(parseCatalogBuffer(Buffer.from('{"other": 1}', "utf8"))).toBeNull();
  });

  it("loads gzipped catalog files via WEBDEX_CATALOG_GZ", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "catalog-file-test-"));
    try {
      const gzPath = path.join(dir, "catalog.json.gz");
      const content = JSON.stringify({
        sourceVersion: "gz-ver-1",
        runHash: "hash-99",
        titles: [sampleTitle("gz-1")],
      });
      writeFileSync(gzPath, gzipSync(Buffer.from(content, "utf8")));

      const loaded = loadCatalogTitlesFromFile({ WEBDEX_CATALOG_GZ: gzPath });
      expect(loaded).not.toBeNull();
      expect(loaded?.titles).toHaveLength(1);
      expect(loaded?.titles[0]?.id).toBe("gz-1");
      expect(loaded?.sourceVersion).toBe("gz-ver-1");
      expect(loaded?.runHash).toBe("hash-99");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
