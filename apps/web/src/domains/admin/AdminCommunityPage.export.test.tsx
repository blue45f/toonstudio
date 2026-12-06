// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildAdminAssetReportsCsv,
  buildAdminCommunityPostsCsv,
  parseAdminCommunityScopeParam,
  parseAdminCommunityVisibilityParam,
} from "./admin-community-moderation-csv";
import { AdminCommunityPage } from "./AdminCommunityPage";

import type { SharedAssetModerationQueueItem } from "@/platform/creator-client";

const mocks = vi.hoisted(() => ({
  adminFetch: vi.fn(),
  listAssetQueue: vi.fn(),
}));

vi.mock("./admin-i18n-loader", () => ({
  loadAdminI18nLocale: vi.fn(async () => undefined),
}));

vi.mock("./components/admin-gate-state", () => ({
  useAdminGate: () => ({ gate: { kind: "admin" as const }, uid: "admin-1" }),
}));

vi.mock("./components/CreatorMarketplaceModerationBoard", () => ({
  CreatorMarketplaceModerationBoard: () => <div data-testid="mock-market-mod-board" />,
}));

vi.mock("./components/admin-client", async (original) => ({
  ...(await original<typeof import("./components/admin-client")>()),
  adminFetch: mocks.adminFetch,
}));

vi.mock("@/platform/creator-client", () => ({
  listSharedAssetModerationQueue: mocks.listAssetQueue,
  moderateSharedAsset: vi.fn(),
  getSharedAssetContent: vi.fn(),
}));

vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="admin-community-location">{location.pathname}{location.search}</output>;
}

const SAMPLE_POST = {
  id: "post-1",
  scope: "cafe",
  targetId: "t1",
  targetLabel: "공식 카페",
  kind: "post",
  title: "=광고 의심 게시글",
  excerpt: "본문 요약",
  imageCount: 2,
  hidden: false,
  createdAt: "2026-10-01T10:00:00.000Z",
  author: { id: "u1", name: "@스패머", email: "spam@example.org" },
  replyCount: 3,
};

const SAMPLE_REPORT = {
  reportId: "rep-1",
  reason: "=권리침해 의심",
  details: "+상세 신고 사유",
  reporter: { id: "rep-user" },
  createdAt: "2026-10-01T09:00:00.000Z",
  asset: {
    id: "asset-1",
    name: "@문제 에셋",
    kind: "brush",
    license: "CC0",
    licenseLabel: "CC0",
    containsAi: false,
    moderationStatus: "open",
    previewDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    reportCount: 2,
    author: { id: "a1", name: "작성자" },
  },
} as unknown as SharedAssetModerationQueueItem;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAssetQueue.mockResolvedValue([SAMPLE_REPORT]);
  mocks.adminFetch.mockResolvedValue({ items: [SAMPLE_POST] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("관리자 커뮤니티 모더레이션 URL 필터 및 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 신고 에셋·게시글 CSV를 생성한다", () => {
    const reportsCsv = buildAdminAssetReportsCsv([SAMPLE_REPORT]);
    expect(reportsCsv.startsWith("\uFEFF신고ID,에셋ID,에셋명,작성자,신고자ID,신고사유,신고횟수,라이선스,AI포함,상세내용\r\n")).toBe(true);
    expect(reportsCsv).toContain("'@문제 에셋");
    expect(reportsCsv).toContain("'=권리침해 의심");
    expect(reportsCsv).toContain("'+상세 신고 사유");

    const postsCsv = buildAdminCommunityPostsCsv([
      {
        id: "post-1",
        scope: "카페",
        targetLabel: "공식 카페",
        title: "=광고 의심 게시글",
        authorName: "@스패머",
        authorEmail: "spam@example.org",
        hidden: true,
        imageCount: 1,
        replyCount: 0,
        createdAt: "2026-10-01T10:00:00.000Z",
      },
    ]);
    expect(postsCsv.startsWith("\uFEFF게시글ID,범위,대상,제목,작성자명,작성자이메일,노출상태,첨부수,댓글수,작성시각\r\n")).toBe(true);
    expect(postsCsv).toContain("'=광고 의심 게시글");
    expect(postsCsv).toContain("'@스패머");

    expect(parseAdminCommunityScopeParam("pencafe")).toBe("pencafe");
    expect(parseAdminCommunityScopeParam("invalid")).toBe("all");
    expect(parseAdminCommunityVisibilityParam("hidden")).toBe("hidden");
    expect(parseAdminCommunityVisibilityParam("bad")).toBe("all");
  });

  it("URL 쿼리로 범위·노출 상태 필터를 동기화하고 에셋·게시글 CSV를 다운로드한다", async () => {
    const createUrl = vi.fn(() => "blob:admin-community-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/admin/community?visibility=hidden"]}>
        <AdminCommunityPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByText("@문제 에셋")).toBeTruthy();
    expect(await screen.findByText("=광고 의심 게시글")).toBeTruthy();
    expect(mocks.adminFetch).toHaveBeenCalledWith(
      expect.stringContaining("visibility=hidden"),
      "admin-1",
    );

    fireEvent.click(screen.getByRole("button", { name: "신고 에셋 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-admin-asset-reports.csv");

    fireEvent.click(screen.getByRole("button", { name: "게시글 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(anchorClick.mock.instances[1]).toHaveProperty("download", "toonstudio-admin-community-posts.csv");

    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    await waitFor(() => expect(screen.getByTestId("admin-community-location").textContent).toBe("/admin/community"));
  });
});
