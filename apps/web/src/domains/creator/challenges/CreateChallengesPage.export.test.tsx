// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreateChallengesPage } from "../CreateChallengesPage";
import { buildChallengesScheduleCsv } from "./challenge-schedule-csv";
import type { ChallengeSummary } from "@/platform/creator-client";

const creatorClient = vi.hoisted(() => ({
  listChallenges: vi.fn(),
  getChallenge: vi.fn(),
}));

vi.mock("@/platform/creator-client", () => ({
  ...creatorClient,
  challengeDday: () => 4,
}));

vi.mock("@/shared/fx", () => ({ useFx: () => ({ sfx: vi.fn(), burstAt: vi.fn() }) }));
vi.mock("@/shared/components/shimmer-title", () => ({
  ShimmerTitle: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/shared/components/reveal-on-scroll", () => ({
  RevealOnScroll: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/shared/components/count-up", () => ({
  CountUp: ({ value }: { value: number }) => <span>{value}</span>,
}));

const CHALLENGES: ChallengeSummary[] = [
  {
    id: "c1",
    slug: "autumn",
    title: "가을밤 산책",
    theme: "가을밤 거리를 한 컷으로",
    startsAt: "2026-10-01T00:00:00.000Z",
    endsAt: "2026-10-08T00:00:00.000Z",
    state: "ongoing",
    entries: 12,
    createdAt: "2026-09-25T00:00:00.000Z",
  },
  {
    id: "c2",
    slug: "winter",
    title: "겨울 눈꽃",
    theme: "첫눈이 내리는 골목",
    startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2026-12-10T00:00:00.000Z",
    state: "ongoing",
    entries: 5,
    createdAt: "2026-11-28T00:00:00.000Z",
  },
];

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="challenge-route">{`${location.pathname}${location.search}`}</output>;
}

beforeEach(() => {
  creatorClient.listChallenges.mockResolvedValue(CHALLENGES);
  creatorClient.getChallenge.mockResolvedValue({ ...CHALLENGES[0]!, works: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CreateChallengesPage 주제 검색 URL 동기화 및 일정 CSV 내보내기", () => {
  it("buildChallengesScheduleCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildChallengesScheduleCsv([
      { ...CHALLENGES[0]!, title: "=SUM(1,2)", theme: "@위험주제" },
    ]);

    expect(csv.startsWith("\uFEFFid,slug,title,state,startsAt,endsAt,dday,entries,theme\r\n")).toBe(true);
    expect(csv).toContain(`c1,autumn,"'=SUM(1,2)",ongoing`);
    expect(csv).toContain("12,'@위험주제");
  });

  it("챌린지 제목·주제 검색을 URL에 동기화하고 일정 CSV를 내려받는다", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:challenge-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/showcase/challenges?c=autumn"]}>
        <CreateChallengesPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    // 챌린지가 적을 때는 검색란을 접어 두고 더보기에서 연다.
    fireEvent.keyDown(await screen.findByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.queryByTestId("challenge-theme-search")).toBeNull();
    fireEvent.click(await screen.findByRole("menuitem", { name: "챌린지 찾기" }));
    const searchInput = await screen.findByTestId("challenge-theme-search");
    fireEvent.change(searchInput, { target: { value: "눈꽃" } });
    expect(screen.getByTestId("challenge-route").textContent).toBe("/showcase/challenges?c=autumn&q=%EB%88%88%EA%BD%83");

    fireEvent.change(searchInput, { target: { value: "없는주제명" } });
    expect(screen.getByText("검색어와 일치하는 챌린지가 없어요.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("challenge-search-reset"));
    expect(screen.getByTestId("challenge-route").textContent).toBe("/showcase/challenges?c=autumn");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "챌린지 일정 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
