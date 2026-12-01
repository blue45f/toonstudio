// 자체 연재 DB 로직 단위 테스트 — fake db로 검증한다. 실제 Postgres 통합
// 테스트는 CREATOR_SELF_PUBLISHING_POSTGRES_INTEGRATION 환경에서 CI가
// 수행한다(VM에는 Postgres가 없어 로컬 실행 불가).
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  creatorFollows,
  creatorSeries,
  creatorWorkPublications,
  creatorWorks,
} from "../../platform/database/schema";
import {
  assertSeriesNotOnHiatus,
  listScheduledCreatorPublications,
} from "./community-publishing";
import { getSeriesStats } from "./series";

const context = vi.hoisted(() => {
  const canned = new Map<unknown, unknown[]>();
  class FakeQuery {
    private table: unknown = null;
    from(table: unknown): this {
      this.table = table;
      return this;
    }
    innerJoin(): this {
      return this;
    }
    leftJoin(): this {
      return this;
    }
    where(): this {
      return this;
    }
    orderBy(): this {
      return this;
    }
    limit(): this {
      return this;
    }
    then(
      onFulfilled?: (value: unknown[]) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) {
      const rows = (canned.get(this.table) ?? []) as unknown[];
      return Promise.resolve(rows).then(onFulfilled, onRejected);
    }
  }
  return {
    canned,
    db: { select: () => new FakeQuery() },
  };
});

vi.mock("../../platform/database", async () => {
  const schema = await import("../../platform/database/schema");
  return {
    ...schema,
    dbPool: { query: vi.fn(async () => ({ rows: [] })) },
    get db() {
      return context.db;
    },
  };
});

vi.mock("./community-schema", () => ({
  ensureCreatorCommunitySchema: vi.fn(async () => true),
  ensureCreatorCommunitySchemaForCapability: vi.fn(async () => true),
  requireCreatorCommunitySchema: vi.fn(async () => undefined),
}));


const OWNER_ID = "owner-1";
const OTHER_ID = "other-1";
const SERIES_ID = "series-1";

function setCanned(table: unknown, rows: unknown[]) {
  context.canned.set(table, rows);
}

beforeEach(() => {
  context.canned.clear();
});

describe("assertSeriesNotOnHiatus", () => {
  it("휴재 시리즈면 새 게시를 막는 오류를 던진다", async () => {
    setCanned(creatorSeries, [{ status: "hiatus" }]);
    await expect(assertSeriesNotOnHiatus(context.db as never, SERIES_ID)).rejects.toThrow(
      "휴재 중인 시리즈는 새 회차를 게시할 수 없어요.",
    );
  });

  it("연재 중 시리즈와 시리즈 미지정 작품은 통과한다", async () => {
    setCanned(creatorSeries, [{ status: "ongoing" }]);
    await expect(assertSeriesNotOnHiatus(context.db as never, SERIES_ID)).resolves.toBeUndefined();
    await expect(assertSeriesNotOnHiatus(context.db as never, null)).resolves.toBeUndefined();
    await expect(assertSeriesNotOnHiatus(context.db as never, undefined)).resolves.toBeUndefined();
  });

  it("시리즈 행이 없으면 통과한다", async () => {
    setCanned(creatorSeries, []);
    await expect(assertSeriesNotOnHiatus(context.db as never, SERIES_ID)).resolves.toBeUndefined();
  });
});

describe("listScheduledCreatorPublications", () => {
  it("릴리스 예약과 레거시 예약을 합쳐 예약 시간 순으로 반환한다", async () => {
    setCanned(creatorSeries, [{ id: SERIES_ID, userId: OWNER_ID, status: "hiatus" }]);
    setCanned(creatorWorkPublications, [
      {
        workId: "work-later",
        releaseId: "22222222-2222-4222-8222-222222222222",
        releaseNo: 2,
        episodeNo: 2,
        title: "2화",
        scheduledAt: new Date("2026-12-03T10:00:00.000Z"),
        visibility: "public",
        canonicalSlug: "ep2",
      },
    ]);
    setCanned(creatorWorks, [
      {
        workId: "work-earlier",
        episodeNo: 1,
        title: "1화",
        scheduledAt: "2026-12-02T10:00:00.000Z",
        visibility: "public",
        canonicalSlug: "ep1",
      },
      {
        workId: "work-broken",
        episodeNo: 3,
        title: "망가진 예약",
        scheduledAt: "not-a-date",
        visibility: "public",
        canonicalSlug: "",
      },
    ]);

    const result = await listScheduledCreatorPublications(OWNER_ID, SERIES_ID);

    expect(result.seriesId).toBe(SERIES_ID);
    expect(result.seriesStatus).toBe("hiatus");
    expect(result.items).toEqual([
      {
        workId: "work-earlier",
        releaseId: null,
        releaseNo: null,
        episodeNo: 1,
        title: "1화",
        scheduledAt: "2026-12-02T10:00:00.000Z",
        visibility: "public",
        canonicalSlug: "ep1",
        source: "legacy",
      },
      {
        workId: "work-later",
        releaseId: "22222222-2222-4222-8222-222222222222",
        releaseNo: 2,
        episodeNo: 2,
        title: "2화",
        scheduledAt: "2026-12-03T10:00:00.000Z",
        visibility: "public",
        canonicalSlug: "ep2",
        source: "release",
      },
    ]);
  });

  it("시리즈 소유자가 아니면 찾을 수 없다는 오류를 던진다", async () => {
    setCanned(creatorSeries, [{ id: SERIES_ID, userId: OTHER_ID, status: "ongoing" }]);
    await expect(listScheduledCreatorPublications(OWNER_ID, SERIES_ID)).rejects.toThrow(
      "시리즈를 찾을 수 없어요.",
    );
  });

  it("예약이 없으면 빈 목록을 반환한다", async () => {
    setCanned(creatorSeries, [{ id: SERIES_ID, userId: OWNER_ID, status: "ongoing" }]);
    setCanned(creatorWorkPublications, []);
    setCanned(creatorWorks, []);
    await expect(listScheduledCreatorPublications(OWNER_ID, SERIES_ID)).resolves.toEqual({
      seriesId: SERIES_ID,
      seriesStatus: "ongoing",
      items: [],
    });
  });
});

describe("getSeriesStats", () => {
  it("회차별 조회·좋아요·댓글·북마크와 합계·팔로워 수를 집계한다", async () => {
    setCanned(creatorSeries, [{ id: SERIES_ID, userId: OWNER_ID, status: "ongoing" }]);
    setCanned(creatorWorks, [
      {
        workId: "work-1",
        episodeNo: 1,
        title: "1화",
        views: 10,
        publishedAt: new Date("2026-12-01T10:00:00.000Z"),
        likes: 3,
        comments: 1,
        bookmarks: 2,
      },
      {
        workId: "work-2",
        episodeNo: 2,
        title: "2화",
        views: 5,
        publishedAt: "2026-12-01T11:00:00.000Z",
        likes: 0,
        comments: 4,
        bookmarks: 0,
      },
    ]);
    setCanned(creatorFollows, [{ count: "7" }]);

    const result = await getSeriesStats(OWNER_ID, SERIES_ID);

    expect(result.seriesId).toBe(SERIES_ID);
    expect(result.seriesStatus).toBe("ongoing");
    expect(result.episodes).toEqual([
      {
        workId: "work-1",
        episodeNo: 1,
        title: "1화",
        publishedAt: "2026-12-01T10:00:00.000Z",
        views: 10,
        likes: 3,
        comments: 1,
        bookmarks: 2,
      },
      {
        workId: "work-2",
        episodeNo: 2,
        title: "2화",
        publishedAt: "2026-12-01T11:00:00.000Z",
        views: 5,
        likes: 0,
        comments: 4,
        bookmarks: 0,
      },
    ]);
    expect(result.totals).toEqual({
      episodes: 2,
      views: 15,
      likes: 3,
      comments: 5,
      bookmarks: 2,
      followers: 7,
    });
  });

  it("시리즈 소유자가 아니면 찾을 수 없다는 오류를 던진다", async () => {
    setCanned(creatorSeries, [{ id: SERIES_ID, userId: OTHER_ID, status: "ongoing" }]);
    await expect(getSeriesStats(OWNER_ID, SERIES_ID)).rejects.toThrow("시리즈를 찾을 수 없어요.");
  });
});
