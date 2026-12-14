// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { Suspense, type ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { useRouteTitle } from "../route-titles";
import { communityRoutes } from "./community.routes";

vi.mock("@/domains/community/participation/participation-api", () => ({
  getParticipationStatus: vi.fn().mockResolvedValue({ available: true, privacyVersion: "2026-12-09", retentionDays: 180 }),
  getTeamCollaborationDemandSummary: vi.fn().mockResolvedValue({
    source: "self-reported-survey",
    totalResponses: 0,
    minCohortForBreakdown: 5,
    breakdownAvailable: false,
    teamSizeCounts: null,
    collaborationToolCounts: null,
    collaborationPainCounts: null,
    handoffWaitCounts: null,
    collaborationIntentCounts: null,
    updatedAt: "2026-12-14T08:00:00.000Z",
  }),
  submitParticipation: vi.fn(),
  withdrawParticipation: vi.fn(),
}));

const initialLanguage = useI18n.getState().lang;
const initialTitle = document.title;

function ShellTitleBoundary({ children }: { readonly children: ReactNode }) {
  const { pathname, search } = useLocation();
  const title = useRouteTitle(pathname, search);
  return <Suspense fallback={<p role="status">{title}</p>}>{children}</Suspense>;
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  document.title = initialTitle;
  useI18n.setState({ lang: initialLanguage });
});

describe("참여 화면의 지연 로딩 경계", () => {
  it.each([
    { path: "/community/participate", lang: "ko", heading: "당신의 경험을 들려주세요", title: "참여 제안 · 툰스튜디오", breadcrumb: "현재 위치", leaf: "독자·작가 참여" },
    { path: "/community/participate/", lang: "ko", heading: "당신의 경험을 들려주세요", title: "참여 제안 · 툰스튜디오", breadcrumb: "현재 위치", leaf: "독자·작가 참여" },
    { path: "/community/participate", lang: "en", heading: "Tell us about your experience", title: "Participation · ToonStudio", breadcrumb: "Breadcrumb", leaf: "Reader & creator participation" },
  ] as const)("$path ($lang) 진입 후 현재 위치와 페이지 소유 제목을 유지한다", async ({ path, lang, heading, title, breadcrumb, leaf }) => {
    useI18n.setState({ lang });
    const route = communityRoutes.find((item) => item.id === "community-participate");
    if (!route) throw new Error("참여 라우트가 등록되어야 해요.");
    render(
      <MemoryRouter initialEntries={[path]}>
        <ShellTitleBoundary>
          <Routes><Route path={route.path} element={route.element} /></Routes>
        </ShellTitleBoundary>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { level: 1, name: heading }, { timeout: 15_000 });
    const navigation = screen.getByRole("navigation", { name: breadcrumb });
    expect(within(navigation).getAllByRole("link").map((link) => link.getAttribute("href")))
      .toEqual(["/", "/community"]);
    expect(within(navigation).getByText(leaf).getAttribute("aria-current")).toBe("page");
    expect(document.title).toBe(title);
  });
});
