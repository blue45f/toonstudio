import { describe, expect, it, vi } from "vitest";

import {
  coalesceCatalogRangeSpans,
  collectCatalogRangeTitleKeys,
  createCatalogRangeSearchClient,
  isCatalogRangeTitleRow,
} from "./catalog-range-index-client";
import {
  encodeCatalogRangeIndex,
  parseCatalogRangeIndexManifest,
  type CatalogRangeIndexManifest,
} from "./catalog-range-index-format";

import type { Title } from "@/shared/lib/types";

const OBJECT_PATH = `/assets/search/catalog-range-${"a".repeat(64)}.bin`;
const MANIFEST_URL = "/assets/search/catalog-range-manifest.json";

function title(index: number, name: string): Title {
  return {
    id: `t-${index}`,
    slug: `t-${index}`,
    type: index % 3 === 0 ? "webnovel" : "webtoon",
    title: name,
    author: `작가${index % 50}`,
    genres: ["판타지"],
    tags: [],
    synopsis: "",
    cover: ["#000000", "#ffffff"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2020,
    availability: [],
    stats: {
      views: 1,
      likes: 1,
      bookmarks: 1,
      ratingAvg: 4,
      ratingCount: 1,
      ratingDist: [0, 0, 0, 1, 0],
      rankDelta: 0,
      trendingScore: 0,
      completionRate: 0,
      bingeIndex: 0,
    },
  };
}

function buildCatalog(count: number): Title[] {
  const names = ["나 혼자만 레벨업", "전지적 독자 시점", "화산귀환", "레베카의 정원", "던전 리셋", "외모지상주의"];
  return Array.from({ length: count }, (_, index) => title(index, `${names[index % names.length]} ${index}`));
}

/** R2 + Worker의 Range 응답(206·Content-Range)을 그대로 흉내 내는 테스트 원본. */
function rangeOrigin(bytes: Uint8Array, manifest: CatalogRangeIndexManifest, options: { ignoreRange?: boolean } = {}) {
  const requests: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === MANIFEST_URL) return new Response(JSON.stringify(manifest), { status: 200 });
    if (url !== OBJECT_PATH) return new Response(null, { status: 404 });
    const range = new Headers(init?.headers).get("range") ?? "";
    requests.push(range);
    const match = /^bytes=(\d+)-(\d+)$/u.exec(range);
    if (options.ignoreRange || !match) return new Response(bytes.slice(), { status: 200 });
    const start = Number(match[1]);
    const end = Math.min(Number(match[2]), bytes.byteLength - 1);
    return new Response(bytes.slice(start, end + 1), {
      status: 206,
      headers: { "content-range": `bytes ${start}-${end}/${bytes.byteLength}` },
    });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, requests, spy: fetchImpl };
}

function encode(titles: readonly Title[], chunkBytes = 2048) {
  const encoded = encodeCatalogRangeIndex(
    titles.map((row) => ({ row, keys: collectCatalogRangeTitleKeys(row) })),
    chunkBytes,
  );
  const manifest = parseCatalogRangeIndexManifest({ ...encoded.manifest, objectPath: OBJECT_PATH });
  if (!manifest) throw new Error("manifest invalid");
  return { bytes: encoded.bytes, manifest };
}

describe("R2 206 Range 카탈로그 검색", () => {
  it("6만 편 규모 색인에서 2음절 질의를 게시 목록 청크 + 행 청크 Range 몇 번으로 인기순 처리한다", async () => {
    const titles = buildCatalog(60_000);
    const { bytes, manifest } = encode(titles, 16 * 1024);
    expect(manifest.docCount).toBe(60_000);
    const origin = rangeOrigin(bytes, manifest);
    const client = createCatalogRangeSearchClient({ fetchImpl: origin.fetchImpl, manifestUrl: MANIFEST_URL });

    const page = await client.search("레벨", { page: 1, pageSize: 24 });
    expect(page).not.toBeNull();
    // "레벨"(정확) + "레베…ㄹ"(받침 분리, '레베카' 행은 'ㄹ'로 이어지지 않아 제외)
    expect(page!.total).toBe(10_000);
    expect(page!.items.map((item) => item.id)).toEqual(Array.from({ length: 24 }, (_, index) => `t-${index * 6}`));
    expect(page!.items.every((item) => item.title.includes("레벨"))).toBe(true);
    // 전체 객체를 받지 않았다: 모든 요청이 Range이고 바이트 합계가 객체보다 훨씬 작다.
    const fetchedBytes = origin.requests.reduce((sum, range) => {
      const [, start, end] = /^bytes=(\d+)-(\d+)$/u.exec(range) ?? [];
      return sum + Number(end) - Number(start) + 1;
    }, 0);
    expect(origin.requests.length).toBeGreaterThan(0);
    expect(fetchedBytes).toBeLessThan(bytes.byteLength / 4);
  });

  it("초성 질의와 입력 중 '음절+초성' 질의를 처리하고 2쪽 이상을 같은 순서로 이어 준다", async () => {
    const titles = buildCatalog(600);
    const { bytes, manifest } = encode(titles);
    const client = createCatalogRangeSearchClient({ fetchImpl: rangeOrigin(bytes, manifest).fetchImpl, manifestUrl: MANIFEST_URL });

    const choseong = await client.search("ㅎㅅㄱ", { page: 1, pageSize: 24 });
    expect(choseong!.total).toBe(100);
    expect(choseong!.items.every((item) => item.title.startsWith("화산귀환"))).toBe(true);

    const typing = await client.search("던ㅈ", { page: 2, pageSize: 24 });
    expect(typing!.total).toBe(100);
    expect(typing!.items[0]!.id).toBe(`t-${24 * 6 + 4}`);
  });

  it("지원하지 않는 질의는 네트워크 없이 null을 돌려 API 폴백을 허용한다", async () => {
    const titles = buildCatalog(60);
    const { bytes, manifest } = encode(titles);
    const origin = rangeOrigin(bytes, manifest);
    const client = createCatalogRangeSearchClient({ fetchImpl: origin.fetchImpl, manifestUrl: MANIFEST_URL });
    await expect(client.search("레", { page: 1, pageSize: 24 })).resolves.toBeNull();
    expect(origin.spy).not.toHaveBeenCalled();
  });

  it("Range를 무시한 큰 200 응답·Content-Range 불일치는 거부하고, 매니페스트 404는 쿨다운으로 기억한다", async () => {
    const titles = buildCatalog(6_000);
    const { bytes, manifest } = encode(titles);
    const ignoring = rangeOrigin(bytes, manifest, { ignoreRange: true });
    const client = createCatalogRangeSearchClient({ fetchImpl: ignoring.fetchImpl, manifestUrl: MANIFEST_URL });
    await expect(client.search("화산", { page: 1, pageSize: 24 })).rejects.toThrow(/range request rejected/u);

    let now = 1_000;
    const missing = vi.fn(async () => new Response(null, { status: 404 }));
    const cooling = createCatalogRangeSearchClient({
      fetchImpl: missing as unknown as typeof fetch,
      manifestUrl: MANIFEST_URL,
      now: () => now,
      unavailableCooldownMs: 60_000,
    });
    await expect(cooling.search("화산", { page: 1, pageSize: 24 })).rejects.toThrow(/manifest 404/u);
    await expect(cooling.search("화산", { page: 1, pageSize: 24 })).rejects.toThrow(/cooling down/u);
    expect(missing).toHaveBeenCalledTimes(1);
    now += 60_001;
    await expect(cooling.search("화산", { page: 1, pageSize: 24 })).rejects.toThrow(/manifest 404/u);
    expect(missing).toHaveBeenCalledTimes(2);
  });

  it("같은 청크는 LRU로 재사용하고 가까운 청크는 한 요청으로 합친다", async () => {
    const titles = buildCatalog(600);
    const { bytes, manifest } = encode(titles);
    const origin = rangeOrigin(bytes, manifest);
    const client = createCatalogRangeSearchClient({ fetchImpl: origin.fetchImpl, manifestUrl: MANIFEST_URL });
    await client.search("화산", { page: 1, pageSize: 24 });
    const firstCount = origin.requests.length;
    await client.search("화산", { page: 1, pageSize: 24 });
    expect(origin.requests.length).toBe(firstCount);

    expect(coalesceCatalogRangeSpans([
      { offset: 0, length: 100 },
      { offset: 1_000, length: 100 },
      { offset: 900_000, length: 100 },
    ])).toEqual([
      [{ offset: 0, length: 100 }, { offset: 1_000, length: 100 }],
      [{ offset: 900_000, length: 100 }],
    ]);
  });

  it("매니페스트와 행은 신뢰 경계 밖 입력으로 검증한다", () => {
    const { manifest } = encode(buildCatalog(30));
    expect(parseCatalogRangeIndexManifest({ ...manifest, objectPath: "/assets/search/../secret.bin" })).toBeNull();
    expect(parseCatalogRangeIndexManifest({ ...manifest, objectBytes: 10 })).toBeNull();
    expect(parseCatalogRangeIndexManifest({ ...manifest, docCount: manifest.docCount + 1 })).toBeNull();
    expect(isCatalogRangeTitleRow(title(1, "정상"))).toBe(true);
    expect(isCatalogRangeTitleRow({ id: "x", title: "부족" })).toBe(false);
  });
});
