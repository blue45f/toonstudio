import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { D1_TRAFFIC_OVERVIEW_QUERY, D1_TRAFFIC_PULSE_QUERY } from "./admin-traffic-d1-query";

const NOW = new Date("2026-09-26T12:34:56.789Z");
const parameters = {
  "1": new Date(NOW.getTime() - 300_000).toISOString(),
  "2": new Date(NOW.getTime() - 1_800_000).toISOString(),
  "3": NOW.toISOString(),
};
const overviewParameters = {
  "1": new Date(NOW.getTime() - 86_400_000).toISOString(),
  "2": 3_600,
  "3": NOW.toISOString(),
  "4": 1,
  "5": 90,
};
const databases: DatabaseSync[] = [];

function fixture() {
  const database = new DatabaseSync(":memory:");
  databases.push(database);
  database.exec(readFileSync(new URL("../../../../../deploy/federated-data-plane/d1/traffic-analytics.sql", import.meta.url), "utf8"));
  return database;
}

function session(database: DatabaseSync, key: string, visitor: string, lastSeen: Date, bot = false) {
  database.prepare(`INSERT INTO traffic_session (
    session_hash, visitor_hash, first_seen_at, last_seen_at, entry_path, last_path,
    source, medium, device_type, browser, os, screen_class, is_bot, updated_at
  ) VALUES (?, ?, ?, ?, '/home', '/home', 'direct', 'none', 'desktop', 'Chrome', 'macOS', 'large', ?, ?)`)
    .run(key.repeat(64), visitor.repeat(64), new Date(NOW.getTime() - 3_600_000).toISOString(),
      lastSeen.toISOString(), Number(bot), lastSeen.toISOString());
}

function pulse(database: DatabaseSync): Record<string, unknown> {
  return JSON.parse(database.prepare(D1_TRAFFIC_PULSE_QUERY).get(parameters)?.pulse as string) as Record<string, unknown>;
}

function overview(database: DatabaseSync): Record<string, unknown> {
  return JSON.parse(
    database.prepare(D1_TRAFFIC_OVERVIEW_QUERY).get(overviewParameters)?.analytics as string,
  ) as Record<string, unknown>;
}

function countTableScans(
  database: DatabaseSync,
  query: string,
  params: Record<string, string | number>,
  tableName: string,
): number {
  const rows = database.prepare(`EXPLAIN QUERY PLAN ${query}`).all(params) as Array<{ detail?: string }>;
  const pattern = new RegExp(`\\b(?:SCAN|SEARCH)\\s+${tableName}\\b`, "u");
  return rows.filter((row) => typeof row.detail === "string" && pattern.test(row.detail)).length;
}

function seedOverviewFixture(database: DatabaseSync) {
  const insertSession = database.prepare(`INSERT INTO traffic_session (
    session_hash, visitor_hash, first_seen_at, last_seen_at, entry_path, last_path,
    source, medium, device_type, browser, os, screen_class, page_views, engaged_seconds, is_bot, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, 'direct', 'none', 'desktop', 'Chrome', 'macOS', 'large', 0, ?, ?, ?)`);
  const insertPageView = database.prepare(`INSERT INTO traffic_page_view (
    id, occurred_at, session_hash, visitor_hash, path, title, source, medium, campaign,
    country_code, device_type, browser, os, screen_class, load_time_ms, is_bot
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'macOS', 'large', ?, ?)`);
  const insertShare = database.prepare(`INSERT INTO traffic_share_event (
    id, occurred_at, visitor_hash, session_hash, path, channel, outcome, country_code, device_type, browser, os
  ) VALUES (?, ?, ?, ?, ?, ?, ?, 'KR', 'desktop', 'Chrome', 'macOS')`);

  const oneMinAgo = new Date(NOW.getTime() - 60_000);
  const twentyMinAgo = new Date(NOW.getTime() - 20 * 60_000);
  const twoHoursAgo = new Date(NOW.getTime() - 2 * 3_600_000);
  const twoDaysAgo = new Date(NOW.getTime() - 2 * 86_400_000);

  insertSession.run("a".repeat(64), "1".repeat(64), oneMinAgo.toISOString(), NOW.toISOString(), "/studio", "/studio", 25, 0, NOW.toISOString());
  insertSession.run("b".repeat(64), "1".repeat(64), twoHoursAgo.toISOString(), twoHoursAgo.toISOString(), "/discover", "/discover", 2, 0, twoHoursAgo.toISOString());
  insertSession.run("c".repeat(64), "2".repeat(64), twentyMinAgo.toISOString(), twentyMinAgo.toISOString(), "/home", "/home", 15, 0, twentyMinAgo.toISOString());
  insertSession.run("d".repeat(64), "3".repeat(64), oneMinAgo.toISOString(), NOW.toISOString(), "/bot", "/bot", 30, 1, NOW.toISOString());
  insertSession.run("e".repeat(64), "4".repeat(64), twoDaysAgo.toISOString(), twoDaysAgo.toISOString(), "/old", "/old", 15, 0, twoDaysAgo.toISOString());

  insertPageView.run("pv-1", NOW.toISOString(), "a".repeat(64), "1".repeat(64), "/studio", "스튜디오", "google", "organic", "content_share", "KR", "desktop", "Chrome", 400, 0);
  insertPageView.run("pv-2", oneMinAgo.toISOString(), "a".repeat(64), "1".repeat(64), "/studio", "스튜디오", "google", "organic", null, "KR", "desktop", "Chrome", 600, 0);
  insertPageView.run("pv-3", twentyMinAgo.toISOString(), "c".repeat(64), "2".repeat(64), "/home", "홈", "direct", "none", null, null, "mobile", "Safari", null, 0);
  insertPageView.run("pv-4", twoHoursAgo.toISOString(), "b".repeat(64), "1".repeat(64), "/discover", "작품 찾기", "naver", "referral", "content_share", "US", "desktop", "Edge", 800, 0);
  insertPageView.run("pv-bot", NOW.toISOString(), "d".repeat(64), "3".repeat(64), "/bot", "Bot", "direct", "none", null, "KR", "desktop", "Chrome", 100, 1);
  insertPageView.run("pv-old", twoDaysAgo.toISOString(), "e".repeat(64), "4".repeat(64), "/old", "Old", "direct", "none", null, "KR", "desktop", "Chrome", 100, 0);

  insertShare.run("share-0000000000001", NOW.toISOString(), "1".repeat(64), "a".repeat(64), "/studio", "kakao", "opened");
  insertShare.run("share-0000000000002", oneMinAgo.toISOString(), "1".repeat(64), "a".repeat(64), "/studio", "kakao", "completed");
  insertShare.run("share-0000000000003", twentyMinAgo.toISOString(), "2".repeat(64), "c".repeat(64), "/home", "copy", "failed");
  insertShare.run("share-0000000000004", twoHoursAgo.toISOString(), "1".repeat(64), "b".repeat(64), "/discover", "x", "cancelled");
  insertShare.run("share-0000000000005", twoDaysAgo.toISOString(), "4".repeat(64), "e".repeat(64), "/old", "copy", "completed");
}

afterEach(() => { for (const database of databases.splice(0)) database.close(); });

describe("D1 실시간 집계의 시간·방문자 계약", () => {
  it("빈 저장소에서도 집계 0과 빈 30개 분 bucket을 반환한다", () => {
    const report = pulse(fixture());
    expect(report).toMatchObject({ generatedAt: NOW.toISOString(), windowMinutes: 5,
      activeVisitors: 0, activeSessions: 0, pageViews5m: 0, pageViews30m: 0, latestAt: null });
    expect(report.series).toHaveLength(30);
    expect((report.series as { pageViews: number; visitors: number }[])
      .every((row) => row.pageViews === 0 && row.visitors === 0)).toBe(true);
  });

  it("밀리초 경계·첫 부분 분·중복 방문자·봇·미래 이벤트를 각각 보존한다", () => {
    const database = fixture();
    session(database, "a", "a", NOW);
    session(database, "b", "a", NOW);
    session(database, "c", "c", new Date(NOW.getTime() - 360_000));
    session(database, "d", "d", NOW, true);
    const insert = database.prepare(`INSERT INTO traffic_page_view (
      id, occurred_at, session_hash, visitor_hash, path, source, medium, device_type, browser, os, screen_class, is_bot
    ) VALUES (?, ?, ?, ?, '/home', 'direct', 'none', 'desktop', 'Chrome', 'macOS', 'large', ?)`);
    [-1_800_001, -1_800_000, -1_799_999, -300_001, -300_000, 0, 1].forEach((offset, index) => {
      insert.run(`boundary-${index}`, new Date(NOW.getTime() + offset).toISOString(),
        (index % 2 ? "b" : "a").repeat(64), "a".repeat(64), 0);
    });
    insert.run("bot-event", NOW.toISOString(), "d".repeat(64), "d".repeat(64), 1);
    const report = pulse(database);
    expect(report).toMatchObject({ activeVisitors: 1, activeSessions: 2,
      pageViews5m: 2, pageViews30m: 5, latestAt: NOW.toISOString() });
    const series = report.series as { bucket: string; pageViews: number; visitors: number }[];
    expect(series).toHaveLength(30);
    expect(series[0].bucket).toBe("2026-09-26T12:05:00.000Z");
    expect(series.at(-1)).toEqual({ bucket: "2026-09-26T12:34:00.000Z", pageViews: 1, visitors: 1 });
    // 30분 범위의 첫 부분 분은 totals에 포함하지만 기존 30개 분 차트에는 포함하지 않는다.
    expect(series.reduce((sum, row) => sum + row.pageViews, 0)).toBe(3);
    expect(series.find((row) => row.bucket === "2026-09-26T12:29:00.000Z"))
      .toEqual({ bucket: "2026-09-26T12:29:00.000Z", pageViews: 2, visitors: 1 });
  });
});

describe("D1 관리자 트래픽 개요(overview) 집계 및 스캔 최소화 계약", () => {
  it("빈 저장소에서도 0 집계와 25개 기간·30개 실시간 bucket을 반환한다", () => {
    const report = overview(fixture());
    expect(report).toMatchObject({
      generatedAt: NOW.toISOString(),
      rangeDays: 1,
      bucketSeconds: 3_600,
      status: "empty",
      storageMode: "first-party-cloudflare-d1-v1",
      retentionDays: 90,
      realtime: { windowMinutes: 5, activeVisitors: 0, activeSessions: 0, pageViews5m: 0, pageViews30m: 0, latestAt: null },
      totals: { pageViews: 0, uniqueVisitors: 0, sessions: 0, returningVisitors: 0, coverageStartAt: null, latestAt: null, averageLoadTimeMs: null },
      engagement: { engagedSessions: 0, bounceRate: 0, averageEngagedSeconds: 0, pageViewsPerSession: 0 },
      sharing: { attempts: 0, opened: 0, completed: 0, failed: 0, cancelled: 0, uniqueSharers: 0, attributedPageViews: 0, attributedVisitors: 0, attributedSessions: 0, channels: [], topContent: [] },
      topPages: [],
      sources: [],
      devices: [],
      browsers: [],
      countries: [],
      recent: [],
    });
    expect(report.series).toHaveLength(25);
    expect(report.realtimeSeries).toHaveLength(30);
  });

  it("실데이터 fixture에서 지표·세션·공유·분류 집계와 봇/기간 외 제외를 정확히 계산한다", () => {
    const database = fixture();
    seedOverviewFixture(database);
    const report = overview(database);

    expect(report).toMatchObject({
      status: "live",
      realtime: { activeVisitors: 1, activeSessions: 1, pageViews5m: 2, pageViews30m: 3, latestAt: NOW.toISOString() },
      totals: {
        pageViews: 4,
        uniqueVisitors: 2,
        sessions: 3,
        returningVisitors: 1,
        averageLoadTimeMs: 600,
      },
      engagement: {
        engagedSessions: 2,
        bounceRate: 33.3,
        averageEngagedSeconds: 14,
        pageViewsPerSession: 1.33,
      },
      sharing: {
        attempts: 4,
        opened: 1,
        completed: 1,
        failed: 1,
        cancelled: 1,
        uniqueSharers: 2,
        attributedPageViews: 2,
        attributedVisitors: 1,
        attributedSessions: 2,
      },
    });
    expect(report.topPages).toEqual([
      { path: "/studio", title: "스튜디오", pageViews: 2, visitors: 1, sessions: 1, averageLoadTimeMs: 500 },
      { path: "/discover", title: "작품 찾기", pageViews: 1, visitors: 1, sessions: 1, averageLoadTimeMs: 800 },
      { path: "/home", title: "홈", pageViews: 1, visitors: 1, sessions: 1, averageLoadTimeMs: null },
    ]);
    expect(report.countries).toEqual([
      { label: "KR", pageViews: 2, visitors: 1 },
      { label: "US", pageViews: 1, visitors: 1 },
      { label: "Unknown", pageViews: 1, visitors: 1 },
    ]);
    expect(report.devices).toEqual([
      { label: "desktop", pageViews: 3, visitors: 1 },
      { label: "mobile", pageViews: 1, visitors: 1 },
    ]);
    expect((report.recent as Array<{ path: string }>).map((row) => row.path)).toEqual([
      "/studio",
      "/studio",
      "/home",
      "/discover",
    ]);
  });

  it("EXPLAIN QUERY PLAN에서 traffic_page_view와 traffic_share_event를 쿼리당 1회만 스캔한다", () => {
    const emptyDb = fixture();
    const populatedDb = fixture();
    seedOverviewFixture(populatedDb);

    for (const database of [emptyDb, populatedDb]) {
      expect(countTableScans(database, D1_TRAFFIC_OVERVIEW_QUERY, overviewParameters, "traffic_page_view")).toBe(1);
      expect(countTableScans(database, D1_TRAFFIC_OVERVIEW_QUERY, overviewParameters, "traffic_share_event")).toBe(1);
      expect(countTableScans(database, D1_TRAFFIC_OVERVIEW_QUERY, overviewParameters, "traffic_session")).toBe(2);

      expect(countTableScans(database, D1_TRAFFIC_PULSE_QUERY, parameters, "traffic_page_view")).toBe(1);
      expect(countTableScans(database, D1_TRAFFIC_PULSE_QUERY, parameters, "traffic_session")).toBe(1);
    }
  });
});
