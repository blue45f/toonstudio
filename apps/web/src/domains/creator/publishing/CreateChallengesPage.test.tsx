// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreateChallengesPage } from "../CreateChallengesPage";

import type { ChallengeSummary } from "@/platform/creator-client";

const creatorClient = vi.hoisted(() => ({
  listChallenges: vi.fn(),
  getChallenge: vi.fn(),
}));

vi.mock("@/platform/creator-client", () => ({
  ...creatorClient,
  challengeDday: () => 5,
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

const ONGOING: ChallengeSummary = {
  id: "c1",
  slug: "autumn",
  title: "가을밤 산책",
  theme: "가을밤 거리를 한 컷으로",
  startsAt: null,
  endsAt: "2026-10-05T00:00:00.000Z",
  state: "ongoing",
  entries: 0,
  createdAt: "2026-09-20T00:00:00.000Z",
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/showcase/challenges"]}>
      <CreateChallengesPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  creatorClient.listChallenges.mockResolvedValue([ONGOING]);
  creatorClient.getChallenge.mockResolvedValue({ ...ONGOING, works: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("CreateChallengesPage", () => {
  it("참여 방법 3단계와 갤러리로 돌아가는 길을 보여 준다", async () => {
    renderPage();
    const steps = screen.getByRole("list", { name: "챌린지 참여 방법" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(3);
    // 같은 제목이 '챌린지 공유: 제목' 버튼 이름에도 들어가므로 목록 안에서 카드를 고른다.
    const rail = await screen.findByRole("list", { name: "진행 중인 챌린지" });
    expect(within(rail).getByRole("button", { name: /가을밤 산책/u })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect((await screen.findByRole("menuitem", { name: "창작 갤러리" })).getAttribute("href")).toBe("/showcase");
  });

  it("진행 중 챌린지는 이름 붙은 목록(좁은 화면에서는 가로 레일)으로 보여 주고 선택하면 참여작 영역이 따라온다", async () => {
    const second: ChallengeSummary = { ...ONGOING, id: "c2", slug: "winter", title: "겨울 편지", theme: "눈 오는 날의 편지" };
    creatorClient.listChallenges.mockResolvedValue([ONGOING, second]);
    renderPage();
    const rail = await screen.findByRole("list", { name: "진행 중인 챌린지" });
    expect(within(rail).getAllByRole("listitem")).toHaveLength(2);
    expect(within(rail).getByRole("button", { name: /가을밤 산책/u }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(rail).getByRole("button", { name: /겨울 편지/u }));
    expect(within(rail).getByRole("button", { name: /겨울 편지/u }).getAttribute("aria-pressed")).toBe("true");
    expect(await screen.findByRole("heading", { level: 2, name: /겨울 편지 참여작/u })).toBeTruthy();
    expect(creatorClient.getChallenge).toHaveBeenCalledWith("winter", expect.anything());
  });

  it("선택한 챌린지를 공유 창으로 알릴 수 있고, 마감된 챌린지에는 참여 대신 공유만 남긴다", async () => {
    const ended: ChallengeSummary = { ...ONGOING, id: "c3", slug: "rain", title: "비 오는 날", state: "ended" };
    creatorClient.listChallenges.mockResolvedValue([ended]);
    creatorClient.getChallenge.mockResolvedValue({ ...ended, works: [] });
    renderPage();
    expect(await screen.findByRole("button", { name: "챌린지 공유: 비 오는 날" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "스튜디오에서 참여하기" })).toBeNull();
    expect(screen.queryByTestId("challenge-spark-remix-bar")).toBeNull();
  });

  it("진행 중인 챌린지 상세에서 주제→3컷 스파크 리믹서로 3컷 구상을 섞고 스튜디오로 바로 이동할 수 있다", async () => {
    renderPage();
    const remixBar = await screen.findByTestId("challenge-spark-remix-bar");
    expect(within(remixBar).getByTestId("challenge-spark-cut-1").textContent).toContain("가을밤 거리를 한 컷으로");
    fireEvent.click(within(remixBar).getByTestId("challenge-spark-mood-tension"));
    fireEvent.click(within(remixBar).getByTestId("challenge-spark-shuffle-btn"));
    expect(within(remixBar).getByTestId("challenge-spark-seed-badge").textContent).toContain("#2");
    expect(within(remixBar).getByTestId("challenge-spark-studio-cta").getAttribute("href")).toBe(
      "/studio?challengeId=c1",
    );
  });

  it("챌린지 스파크를 5렌즈 시드로 전달하거나 스튜디오 CTA를 누르면 Konva 3·4컷 대본 시드를 즉시 예약한다", async () => {
    renderPage();
    const remixBar = await screen.findByTestId("challenge-spark-remix-bar");

    fireEvent.click(within(remixBar).getByTestId("challenge-spark-cut-count-4"));
    fireEvent.click(within(remixBar).getByTestId("challenge-spark-send-fresh-ideas-btn"));

    const rawFourCut = window.sessionStorage.getItem("toonstudio:pending-script-seed");
    expect(rawFourCut).not.toBeNull();
    const parsedFourCut = JSON.parse(rawFourCut!) as {
      readonly cutCount: number;
      readonly dialogueCount: number;
      readonly scriptText: string;
    };
    expect(parsedFourCut.cutCount).toBe(4);
    expect(parsedFourCut.dialogueCount).toBeGreaterThanOrEqual(4);
    expect(parsedFourCut.scriptText).toContain("[컷 4");

    window.sessionStorage.removeItem("toonstudio:pending-script-seed");
    fireEvent.click(within(remixBar).getByTestId("challenge-spark-cut-count-3"));
    const studioCta = within(remixBar).getByTestId("challenge-spark-studio-cta");
    studioCta.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(studioCta);

    const rawThreeCut = window.sessionStorage.getItem("toonstudio:pending-script-seed");
    expect(rawThreeCut).not.toBeNull();
    const parsedThreeCut = JSON.parse(rawThreeCut!) as {
      readonly cutCount: number;
      readonly scriptText: string;
    };
    expect(parsedThreeCut.cutCount).toBe(3);
    expect(parsedThreeCut.scriptText).toContain("[컷 3");
  });

  it("참여작이 없으면 스튜디오 참여 행동을 함께 안내한다", async () => {
    renderPage();
    expect(await screen.findByText("아직 참여작이 없어요.")).toBeTruthy();
    const joinLinks = screen.getAllByRole("link", { name: "스튜디오에서 참여하기" });
    expect(joinLinks.every((link) => link.getAttribute("href") === "/studio?challengeId=c1")).toBe(true);
  });

  it("참여작 불러오기 실패를 ‘참여작 없음’으로 오표시하지 않고 재시도를 제공한다", async () => {
    creatorClient.getChallenge.mockRejectedValueOnce(new Error("일시적으로 사용할 수 없습니다."));
    renderPage();
    expect(await screen.findByText("참여작을 잠시 불러올 수 없어요")).toBeTruthy();
    expect(screen.queryByText("아직 참여작이 없어요.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("아직 참여작이 없어요.")).toBeTruthy();
    expect(creatorClient.getChallenge).toHaveBeenCalledTimes(2);
  });

  it("챌린지 목록을 불러오지 못하면 다음 행동과 함께 연결 상태를 알린다", async () => {
    creatorClient.listChallenges.mockRejectedValueOnce(new Error("offline"));
    renderPage();
    const title = await screen.findByText("챌린지를 잠시 불러올 수 없어요");
    const panel = title.closest("[data-slot='showcase-unavailable']") as HTMLElement;
    expect(within(panel).getByRole("link", { name: "웹툰 그리기" }).getAttribute("href")).toBe("/studio");
    expect(within(panel).getByRole("button", { name: "다시 시도" })).toBeTruthy();
  });
});
