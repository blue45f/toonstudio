import { createHash } from "node:crypto";

import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import {
  CreatorMarketplaceStoredResourceManifestSchema,
  canonicalizeCreatorMarketplaceJson,
  creatorMarketplaceJsonByteSize,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@toonstudio/contracts/creator-marketplace-starter-catalog";

import { CreatorMarketplaceService } from "./creator-marketplace.service";

import type { CreatorMarketplaceResourceListQueryDto } from "./creator-marketplace.dto";
import type { CreatorMarketplacePublishGate } from "./creator-marketplace-publish-gate";
import type { CreatorMarketplaceCatalogIdentity, CreatorMarketplaceCatalogPricePolicy } from "./creator-marketplace-catalog-metrics";
import type { CreatorMarketplaceCatalogSort } from "@toonstudio/contracts/creator-marketplace-resource-sorting";
import type {
  CreatorMarketplaceResourceCursor,
  CreatorMarketplaceResourceListInput,
  CreatorMarketplaceResourceRepository,
  CreatorMarketplaceResourceStoredRow,
  CreatorMarketplaceOwnedHeadListInput,
  CreatorMarketplaceLifecycleStoredRow,
} from "./creator-marketplace.repository-contract";

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** projectRecord의 무결성 검사를 통과하는 최소 stored row를 만든다. */
function makeStoredRow(input: {
  id: string;
  createdAt: string;
  name?: string;
  relevanceScore?: number;
  sortValue?: number;
  packageId?: string;
}): CreatorMarketplaceResourceStoredRow {
  const runtimeRef = "studio-asset:sample-v1";
  const manifest = CreatorMarketplaceStoredResourceManifestSchema.parse({
    schemaVersion: 1,
    packageId: input.packageId ?? "tester/sample-asset",
    name: input.name ?? "테스트 에셋",
    description: "목록 병합 테스트용 리소스입니다.",
    kind: "asset",
    resourceVersion: "1.0.0",
    minimumStudioVersion: "0.1.0",
    tags: ["테스트"],
    license: "toonspectrum-standard",
    attributionText: "",
    containsAi: false,
    rightsConfirmed: true,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d"] },
    entries: [
      {
        id: "sample/main",
        kind: "asset",
        name: "샘플 항목",
        delivery: {
          mode: "builtin-ref",
          runtimeRef,
          byteSize: 0,
          sha256: sha256Hex(
            canonicalizeCreatorMarketplaceJson({ mode: "builtin-ref", runtimeRef })
          ),
        },
      },
    ],
  });
  return {
    id: input.id,
    publisherId: ["11111111", "1111", "4111", "8111", "111111111111"].join("-"),
    publisherName: "테스터",
    publisherAvatar: null,
    manifest,
    manifestHash: sha256Hex(canonicalizeCreatorMarketplaceJson(manifest)),
    manifestByteSize: creatorMarketplaceJsonByteSize(manifest),
    createdAt: new Date(input.createdAt),
    updatedAt: new Date(input.createdAt),
    relevanceScore: input.relevanceScore,
    sortValue: input.sortValue,
  };
}

/**
 * 실제 레포지토리의 키셋 계약(정렬·커서 경계·limit+1 조회)을 흉내 내는 가짜.
 * 서비스 병합 로직이 이 계약 위에서 동작하는지를 검증하기 위한 것이다.
 */
function makeRepository(rows: CreatorMarketplaceResourceStoredRow[], values: ReadonlyMap<string, number> = new Map()) {
  const list = vi.fn(async (input: CreatorMarketplaceResourceListInput) => {
    const cursor: CreatorMarketplaceResourceCursor | null = input.cursor;
    const afterCursor = (row: CreatorMarketplaceResourceStoredRow) => {
      if (!cursor) return true;
      if (cursor.sort === "priceAsc" || cursor.sort === "priceDesc"
        || cursor.sort === "reviewCount" || cursor.sort === "helpfulCount") {
        const value = row.sortValue ?? 0;
        if (value !== cursor.sortValue) return cursor.sort === "priceAsc" ? value > cursor.sortValue : value < cursor.sortValue;
      }
      if (cursor.sort === "nameAsc" || cursor.sort === "nameDesc") {
        const key = row.manifest.name.replace(/[A-Z]/gu, (value) => value.toLowerCase());
        const difference = Buffer.compare(Buffer.from(key), Buffer.from(cursor.nameKey));
        if (difference !== 0) return cursor.sort === "nameAsc" ? difference > 0 : difference < 0;
      }
      const ms = row.createdAt.getTime();
      const cursorMs = cursor.createdAt.getTime();
      const afterNewest = ms < cursorMs
        || (ms === cursorMs && row.id.toLowerCase() < cursor.id.toLowerCase());
      if (cursor.sort === "relevance") {
        const score = row.relevanceScore ?? 0;
        return score < cursor.relevanceScore
          || (score === cursor.relevanceScore && afterNewest);
      }
      return afterNewest;
    };
    const sorted = rows.filter(afterCursor).sort((a, b) => {
      if (input.sort === "priceAsc" || input.sort === "priceDesc"
        || input.sort === "reviewCount" || input.sort === "helpfulCount") {
        const difference = (a.sortValue ?? 0) - (b.sortValue ?? 0);
        if (difference !== 0) return input.sort === "priceAsc" ? difference : -difference;
      }
      if (input.sort === "nameAsc" || input.sort === "nameDesc") {
        const fold = (name: string) => name.replace(/[A-Z]/gu, (value) => value.toLowerCase());
        const difference = Buffer.compare(Buffer.from(fold(a.manifest.name)), Buffer.from(fold(b.manifest.name)));
        if (difference !== 0) return input.sort === "nameAsc" ? difference : -difference;
      }
      if (input.sort === "relevance") {
        const diff = (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0);
        if (diff !== 0) return diff;
      }
      const diff = b.createdAt.getTime() - a.createdAt.getTime();
      if (diff !== 0) return diff;
      return a.id < b.id ? 1 : -1;
    });
    return sorted.slice(0, input.limit + 1);
  });
  const findById = vi.fn(async (id: string) => rows.find((row) => row.id === id) ?? null);
  const findListedIds = vi.fn(async (ids: readonly string[]) =>
    rows.filter((row) => ids.includes(row.id)).map((row) => row.id)
  );
  const getCatalogSortContext = vi.fn(async (
    _sort: CreatorMarketplaceCatalogSort,
    identities: readonly CreatorMarketplaceCatalogIdentity[],
  ) => ({
    pricePolicy: { operationMode: "paid", defaultMarketPriceKrw: 4900 } as CreatorMarketplaceCatalogPricePolicy,
    values: new Map(identities.filter(({ id }) => values.has(id)).map(({ id }) => [id, values.get(id)!])),
  }));
  const listOwnedHeads = vi.fn(async (input: CreatorMarketplaceOwnedHeadListInput) =>
    (await list(input)).map((row): CreatorMarketplaceLifecycleStoredRow => ({
      ...row, releaseOrdinal: 1, hidden: false, delistedAt: null,
      packageState: "active", packageRevision: 1, packageHiddenAt: null,
    })),
  );
  return { list, listOwnedHeads, findById, findListedIds, getCatalogSortContext };
}

function makeService(rows: CreatorMarketplaceResourceStoredRow[], values?: ReadonlyMap<string, number>) {
  const repository = makeRepository(rows, values);
  const service = new CreatorMarketplaceService(
    repository as unknown as CreatorMarketplaceResourceRepository,
    {} as unknown as CreatorMarketplacePublishGate
  );
  return { service, repository };
}

function query(
  overrides: Partial<CreatorMarketplaceResourceListQueryDto> = {}
): CreatorMarketplaceResourceListQueryDto {
  return { limit: 20, ...overrides } as CreatorMarketplaceResourceListQueryDto;
}

/** 커서를 끝까지 따라가며 전 항목을 모은다 (페이지 상한 20 안에서 순회). */
async function collectAll(
  service: CreatorMarketplaceService,
  overrides: Partial<CreatorMarketplaceResourceListQueryDto> = {}
) {
  const items: Array<{ id: string; kind: string; name: string; publisher: { id: string } }> = [];
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < 30; pageIndex += 1) {
    const page = await service.list(query({ ...overrides, cursor }));
    items.push(...(page.items as typeof items));
    if (!page.hasMore) return items;
    expect(page.nextCursor).toBeTruthy();
    cursor = page.nextCursor!;
  }
  throw new Error("pagination did not terminate");
}

const QA_STARTER_ID = "e0000001-0000-4000-8000-000000000001";
// 시크릿 스캔 회귀 방지: 게시자 id 리터럴을 두지 않고 공식 카탈로그에서 유도한다.
const OFFICIAL_PUBLISHER_ID = CREATOR_MARKETPLACE_STARTER_RECORDS.find(
  (record) => record.id === QA_STARTER_ID,
)?.publisher.id;

describe("CreatorMarketplaceService.list 공식 스타터 병합", () => {
  it("빈 DB에서도 스타터 카탈로그가 목록에 나온다 (목록-상세 비대칭 해소)", async () => {
    const { service } = makeService([]);
    const items = await collectAll(service);
    const ids = items.map((item) => item.id);
    expect(ids).toContain(QA_STARTER_ID);
    // 상세로 닿는 스타터는 목록으로도 닿아야 한다.
    const detail = await service.getById(QA_STARTER_ID);
    expect(ids).toContain(detail.id);
  });

  it("커서를 끝까지 따라가면 스타터 전수와 정확히 일치한다 (중복·누락 없음)", async () => {
    const { service } = makeService([]);
    const collected: string[] = [];
    let cursor: string | undefined;
    const maxPages = Math.ceil(CREATOR_MARKETPLACE_STARTER_RECORDS.length / 10) + 5;
    let terminated = false;
    for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
      const page = await service.list(query({ limit: 10, cursor }));
      expect(page.items.length).toBeLessThanOrEqual(10);
      collected.push(...page.items.map((item) => item.id));
      if (!page.hasMore) {
        expect(page.nextCursor).toBeNull();
        terminated = true;
        break;
      }
      expect(page.nextCursor).toBeTruthy();
      cursor = page.nextCursor!;
    }
    expect(terminated).toBe(true);
    expect(new Set(collected).size).toBe(collected.length);
    expect([...collected].sort()).toEqual(
      CREATOR_MARKETPLACE_STARTER_RECORDS.map((record) => record.id).sort()
    );
  });

  it("DB 행과 스타터가 newest 순서로 병합된다", async () => {
    const starterTimes = CREATOR_MARKETPLACE_STARTER_RECORDS.map((record) => Date.parse(record.createdAt));
    const fresh = makeStoredRow({
      id: "22222222-2222-4222-8222-222222222222",
      createdAt: new Date(Math.max(...starterTimes) + 1_000).toISOString(),
    });
    const stale = makeStoredRow({
      id: "33333333-3333-4333-8333-333333333333",
      createdAt: new Date(Math.min(...starterTimes) - 1_000).toISOString(),
    });
    const { service } = makeService([stale, fresh]);
    const items = await collectAll(service);
    expect(items[0]?.id).toBe(fresh.id);
    expect(items[items.length - 1]?.id).toBe(stale.id);
    // 현재 카탈로그의 모든 스타터는 두 DB 행 사이에 자리한다.
    const starterIndex = items.findIndex((item) => item.id === QA_STARTER_ID);
    expect(starterIndex).toBeGreaterThan(0);
    expect(starterIndex).toBeLessThan(items.length - 1);
  });

  it("같은 id가 DB에 있으면 DB 행이 정본이고 중복되지 않는다", async () => {
    const dbVersion = makeStoredRow({
      id: QA_STARTER_ID,
      createdAt: "2026-09-18T00:00:00.000Z",
      name: "DB에 등록된 같은 id 리소스",
    });
    const { service } = makeService([dbVersion]);
    const items = await collectAll(service);
    const matches = items.filter((item) => item.id === QA_STARTER_ID);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.name).toBe("DB에 등록된 같은 id 리소스");
  });

  it("kind 필터는 스타터에도 적용된다", async () => {
    const { service } = makeService([]);
    const items = await collectAll(service, { kind: "brush" });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.kind === "brush")).toBe(true);
    const expected = CREATOR_MARKETPLACE_STARTER_RECORDS.filter(
      (record) => record.kind === "brush"
    ).map((record) => record.id);
    expect(items.map((item) => item.id).sort()).toEqual([...expected].sort());
  });

  it("publisher 필터가 다르면 스타터가 빠지고, 공식 게시자면 공식 스타터만 남는다", async () => {
    const { service } = makeService([]);
    const other = await collectAll(service, {
      publisher: ["99999999", "9999", "4999", "8999", "999999999999"].join("-"),
    });
    expect(other).toHaveLength(0);
    const official = await collectAll(service, { publisher: OFFICIAL_PUBLISHER_ID });
    expect(official.length).toBeGreaterThan(0);
    expect(
      official.every((item) => item.publisher.id === OFFICIAL_PUBLISHER_ID)
    ).toBe(true);
    const expected = CREATOR_MARKETPLACE_STARTER_RECORDS.filter(
      (record) => record.publisher.id === OFFICIAL_PUBLISHER_ID
    ).map((record) => record.id);
    expect(official.map((item) => item.id).sort()).toEqual([...expected].sort());
  });

  it("브러시 검색은 카페 조명을 제외하고 브러시 5종만 커서로 이어서 반환한다", async () => {
    const { service } = makeService([]);
    const collected: string[] = [];
    let cursor: string | undefined;
    for (let pageIndex = 0; pageIndex < 10; pageIndex += 1) {
      const page = await service.list(
        query({ limit: 2, sort: "relevance", search: "브러시", cursor })
      );
      collected.push(...page.items.map((item) => item.id));
      if (!page.hasMore) break;
      cursor = page.nextCursor!;
    }
    const cafe = CREATOR_MARKETPLACE_STARTER_RECORDS.find((record) =>
      record.packageId === "official/procedural/space/cafe-counter"
    );
    expect(cafe).toBeDefined();
    expect(collected).not.toContain(cafe?.id);
    expect(collected).toHaveLength(5);
    expect(new Set(collected).size).toBe(collected.length);
    // 검색기의 동의어 확장과 독립적으로 실제 브러시 표기가 있는 상품을 대조한다.
    const expected = CREATOR_MARKETPLACE_STARTER_RECORDS.filter((record) =>
      record.name.toLowerCase().includes("브러시")
      || record.description.toLowerCase().includes("브러시")
      || record.packageId.toLowerCase().includes("브러시")
      || record.tags.some((tag) => tag.toLowerCase().includes("브러시"))
    ).map((record) => record.id);
    expect([...collected].sort()).toEqual([...expected].sort());
  });

  it("검색어 없는 relevance 정렬은 기존대로 거부한다", async () => {
    const { service } = makeService([]);
    await expect(service.list(query({ sort: "relevance" }))).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it("저장소 오류는 기존대로 503으로 매핑한다", async () => {
    const { service, repository } = makeService([]);
    repository.list.mockRejectedValue(new Error("db down"));
    await expect(service.list(query())).rejects.toBeInstanceOf(
      ServiceUnavailableException
    );
  });

  it("containsAi, engine, commercial, origin 패싯 필터를 스타터와 저장소 입력에 동일하게 적용한다", async () => {
    const { service, repository } = makeService([]);
    const threeItems = await collectAll(service, {
      containsAi: false,
      engine: "three",
      commercial: true,
      origin: "original",
    });
    expect(threeItems.length).toBeGreaterThan(0);
    expect(repository.list).toHaveBeenCalledWith(
      expect.objectContaining({
        containsAi: false,
        engine: "three",
        commercial: true,
        origin: "original",
      }),
    );
    const expectedIds = CREATOR_MARKETPLACE_STARTER_RECORDS.filter(
      (record) =>
        record.containsAi === false
        && record.compatibility.engines.includes("three")
        && record.license !== "cc-by-nc-4.0"
        && record.provenance.origin === "original",
    ).map((record) => record.id);
    expect(threeItems.map((item) => item.id).sort()).toEqual([...expectedIds].sort());
  });

  it("패싯 조건이 바뀐 뒤 이전 커서를 재사용하면 queryHash 불일치로 400을 반환한다", async () => {
    const { service } = makeService([]);
    const firstPage = await service.list(
      query({ limit: 5, containsAi: false, engine: "canvas2d" }),
    );
    expect(firstPage.nextCursor).toBeTruthy();
    await expect(
      service.list(
        query({ limit: 5, containsAi: false, engine: "three", cursor: firstPage.nextCursor! }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it.each(["nameAsc", "nameDesc"] as const)("%s는 DB·기본 소재를 전 페이지에서 중복·누락 없이 병합한다", async (sort) => {
    const names = ["Z 회의실", "a 작업실", "A 작업실", "가구", "\uE000 공간", "😀 공간", "가".repeat(80)];
    const rows = names.map((name, index) => makeStoredRow({
      id: ["90000000", "0000", "4000", "8000", "00000000000" + String(index + 1)].join("-"),
      createdAt: index % 2 === 0 ? "2026-12-01T00:00:00.000Z" : "2026-11-01T00:00:00.000Z",
      name,
    }));
    const { service, repository } = makeService(rows);
    const expected = [
      ...CREATOR_MARKETPLACE_STARTER_RECORDS.map((record) => ({
        id: record.id, name: record.name, createdAt: record.createdAt,
      })),
      ...rows.map((row) => ({
        id: row.id, name: row.manifest.name, createdAt: row.createdAt.toISOString(),
      })),
    ];
    const fold = (name: string) => name.replace(/[A-Z]/gu, (value) => value.toLowerCase());
    expected.sort((a, b) => {
      const nameDifference = Buffer.compare(Buffer.from(fold(a.name)), Buffer.from(fold(b.name)));
      if (nameDifference !== 0) return sort === "nameAsc" ? nameDifference : -nameDifference;
      const timeDifference = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      if (timeDifference !== 0) return timeDifference;
      return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
    });
    const collected: string[] = [];
    let cursor: string | undefined;
    const maxPages = Math.ceil(expected.length / 5) + 2;
    for (let index = 0; index < maxPages; index += 1) {
      const page = await service.list(query({ sort, limit: 5, cursor }));
      collected.push(...page.items.map((item) => item.id));
      if (!page.hasMore) {
        expect(page.nextCursor).toBeNull();
        break;
      }
      if (!page.nextCursor) throw new Error("다음 페이지 커서가 필요합니다.");
      expect(page.nextCursor.length).toBeLessThanOrEqual(512);
      cursor = page.nextCursor;
    }
    expect(collected).toEqual(expected.map((record) => record.id));
    expect(new Set(collected).size).toBe(expected.length);
    expect(repository.list).toHaveBeenLastCalledWith(expect.objectContaining({ sort }));
  });

  it.each(["priceAsc", "priceDesc", "reviewCount", "helpfulCount"] as const)("%s는 실제 집계값과 동일값 경계로 모든 페이지를 병합한다", async (sort) => {
    const values = new Map(CREATOR_MARKETPLACE_STARTER_RECORDS.map((record, index) => [
      record.id, [0, 4900, 12000][index % 3]!,
    ]));
    const rows = [0, 4900, 4900, 12000].map((sortValue, index) => makeStoredRow({
      id: ["90000000", "0000", "4000", "8000", "00000000000" + String(index + 1)].join("-"),
      createdAt: "2026-12-01T00:00:00.000Z",
      sortValue,
    }));
    const { service, repository } = makeService(rows, values);
    const expected = [
      ...CREATOR_MARKETPLACE_STARTER_RECORDS.map((record) => ({
        id: record.id, createdAt: Date.parse(record.createdAt), value: values.get(record.id)!,
      })),
      ...rows.map((row) => ({ id: row.id, createdAt: row.createdAt.getTime(), value: row.sortValue! })),
    ].sort((a, b) => (sort === "priceAsc" ? a.value - b.value : b.value - a.value)
      || b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    const ids: string[] = [];
    let cursor: string | undefined;
    for (let index = 0; index < expected.length; index += 1) {
      const page = await service.list(query({ sort, limit: 3, cursor }));
      for (const record of page.items) {
        const value = expected.find((candidate) => candidate.id === record.id)!.value;
        expect(record.catalog).toEqual(sort === "reviewCount"
          ? { reviewCount: value }
          : sort === "helpfulCount" ? { helpfulCount: value } : { priceKrw: value });
      }
      ids.push(...page.items.map((record) => record.id));
      if (!page.hasMore) break;
      expect(page.nextCursor!.length).toBeLessThanOrEqual(512);
      cursor = page.nextCursor!;
    }
    expect(ids).toEqual(expected.map((record) => record.id));
    expect(new Set(ids).size).toBe(expected.length);
    expect(repository.list).toHaveBeenLastCalledWith(expect.objectContaining({
      sort, catalogPricePolicy: { operationMode: "paid", defaultMarketPriceKrw: 4900 },
    }));
  });

  it("가격 운영 설정이 변경되면 이전 가격순 커서를 재사용하지 않는다", async () => {
    const values = new Map(CREATOR_MARKETPLACE_STARTER_RECORDS.map((record) => [record.id, 4900]));
    const { service, repository } = makeService([], values);
    const first = await service.list(query({ sort: "priceAsc", limit: 2 }));
    expect(first.nextCursor).toBeTruthy();
    repository.getCatalogSortContext.mockResolvedValue({
      pricePolicy: { operationMode: "free", defaultMarketPriceKrw: 4900 }, values,
    });
    await expect(service.list(query({ sort: "priceAsc", limit: 2, cursor: first.nextCursor! })))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it("기본 소재의 집계가 누락되면 0으로 꾸미지 않고 실패한다", async () => {
    const { service } = makeService([]);
    await expect(service.list(query({ sort: "reviewCount" })))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it.each(["reviewCount", "helpfulCount"] as const)("%s의 공개 목록 커서는 무료·유료 설정 변경의 영향을 받지 않는다", async (sort) => {
    const values = new Map(CREATOR_MARKETPLACE_STARTER_RECORDS.map((record, index) => [record.id, index % 3]));
    const { service, repository } = makeService([], values);
    const first = await service.list(query({ sort, limit: 2 }));
    if (!first.nextCursor) throw new Error("두 번째 페이지가 필요합니다.");
    repository.getCatalogSortContext.mockResolvedValue({
      pricePolicy: { operationMode: "free", defaultMarketPriceKrw: 0 }, values,
    });
    const second = await service.list(query({ sort, limit: 2, cursor: first.nextCursor }));
    expect(second.items).toHaveLength(2);
    expect(second.items.some((item) => first.items.some((previous) => previous.id === item.id))).toBe(false);
    expect(second.items.every((item) => item.catalog?.[sort] !== undefined)).toBe(true);
  });

  it("소유 목록의 도움 반응순도 동률·0·운영 전환을 보존하며 공개 목록 커서와 분리한다", async () => {
    const rows = [3, 3, 0].map((sortValue, index) => makeStoredRow({
      id: ["90000000", "0000", "4000", "8000", "00000000000" + String(index + 1)].join("-"),
      packageId: `tester/owned-asset-${index + 1}`,
      createdAt: "2026-12-01T00:00:00.000Z", sortValue,
    }));
    const publisherId = rows[0]?.publisherId;
    if (!publisherId) throw new Error("소유 목록 배급자가 필요합니다.");
    const { service, repository } = makeService(rows);
    const first = await service.listOwnedHeads(publisherId, query({ sort: "helpfulCount", limit: 2 }));
    expect(first.items.map((release) => release.resource.id)).toEqual([rows[1]?.id, rows[0]?.id]);
    expect(first.items.map((release) => release.resource.catalog)).toEqual([{ helpfulCount: 3 }, { helpfulCount: 3 }]);
    if (!first.nextCursor) throw new Error("소유 목록 두 번째 페이지가 필요합니다.");
    repository.getCatalogSortContext.mockResolvedValue({
      pricePolicy: { operationMode: "free", defaultMarketPriceKrw: 0 }, values: new Map(),
    });
    const second = await service.listOwnedHeads(publisherId, query({
      sort: "helpfulCount", limit: 2, cursor: first.nextCursor,
    }));
    expect(second.items.map((release) => release.resource.id)).toEqual([rows[2]?.id]);
    expect(second.items[0]?.resource.catalog).toEqual({ helpfulCount: 0 });
    expect(second.hasMore).toBe(false);
    expect(second.nextCursor).toBeNull();
    expect(repository.listOwnedHeads).toHaveBeenLastCalledWith(expect.objectContaining({
      publisherId, sort: "helpfulCount", cursor: expect.objectContaining({ sort: "helpfulCount", sortValue: 3 }),
    }));
    await expect(service.list(query({ sort: "helpfulCount", cursor: first.nextCursor }), { publisherId }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

});
