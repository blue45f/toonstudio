// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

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

function renderPage(entry = "/showcase/challenges") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <CreateChallengesPage />
    </MemoryRouter>,
  );
}

function countVisibleInteractiveControls(root: ParentNode): number {
  const controls = root.querySelectorAll<HTMLElement>("a[href], button, summary, input, select, textarea");
  return Array.from(controls).filter((element) => {
    const closedDetails = element.closest("details:not([open])");
    if (closedDetails && element.tagName !== "SUMMARY") return false;
    if (element.closest(".page-extras__panel[data-open='false']")) return false;
    return true;
  }).length;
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
  act(() => useI18n.setState({ lang: "ko" }));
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
    const pastHeading = document.getElementById("challenge-past-title");
    expect(pastHeading?.tagName).toBe("H2");
    expect(pastHeading?.parentElement?.tagName).toBe("SUMMARY");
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

  it("진행 중인 챌린지가 4개 이상이면 첫 화면은 3장·주 CTA 1개·컨트롤 9개 이하만 두고 나머지와 스파크 리믹서는 닫힌 단일 details로 접는다", async () => {
    const many: ChallengeSummary[] = [1, 2, 3, 4, 5].map((num) => ({
      ...ONGOING,
      id: `c${num}`,
      slug: `challenge-${num}`,
      title: `주간 주제 ${num}`,
      theme: `주제 설명 ${num}`,
    }));
    creatorClient.listChallenges.mockResolvedValue(many);
    creatorClient.getChallenge.mockResolvedValue({ ...many[0]!, works: [] });

    const { container } = renderPage();
    const primaryRail = await screen.findByRole("list", { name: "진행 중인 챌린지" });
    expect(within(primaryRail).getAllByRole("listitem")).toHaveLength(3);

    const overflowDetails = screen.getByTestId("challenge-ongoing-more-disclosure") as HTMLDetailsElement;
    expect(overflowDetails.open).toBe(false);
    expect(overflowDetails.querySelectorAll("details")).toHaveLength(0);
    expect(overflowDetails.querySelector("summary")?.className).toContain("min-h-11");
    expect(within(overflowDetails).getAllByRole("listitem")).toHaveLength(2);

    const sparkDetails = screen.getByTestId("challenge-spark-disclosure") as HTMLDetailsElement;
    expect(sparkDetails.open).toBe(false);
    expect(sparkDetails.querySelectorAll("details")).toHaveLength(0);
    expect(sparkDetails.querySelector("summary")?.className).toContain("min-h-11");

    // 주 CTA는 SceneHead의 채운 버튼 1개뿐이며, 스파크 리믹서 안의 17개 컨트롤은 접혀 있다.
    expect(container.querySelectorAll(".scene-action:not([data-tone='line'])")).toHaveLength(1);
    expect(countVisibleInteractiveControls(container)).toBeLessThanOrEqual(9);

    // summary 클릭으로 열고 Escape로 닫으면 summary로 초점이 돌아온다.
    const sparkSummary = sparkDetails.querySelector("summary")!;
    fireEvent.click(sparkSummary);
    expect(sparkDetails.open).toBe(true);
    const shuffleBtn = within(sparkDetails).getByTestId("challenge-spark-shuffle-btn");
    shuffleBtn.focus();
    fireEvent.keyDown(shuffleBtn, { key: "Escape" });
    expect(sparkDetails.open).toBe(false);
    expect(document.activeElement).toBe(sparkSummary);
  });

  it("영문 모드에서 추가된 챌린지 접기 라벨에 한글이 남지 않는다", async () => {
    act(() => useI18n.setState({ lang: "en" }));
    const many: ChallengeSummary[] = [1, 2, 3, 4].map((num) => ({
      ...ONGOING,
      id: `c${num}`,
      slug: `challenge-${num}`,
      title: `Weekly Theme ${num}`,
      theme: `Short prompt ${num}`,
    }));
    creatorClient.listChallenges.mockResolvedValue(many);
    creatorClient.getChallenge.mockResolvedValue({ ...many[0]!, works: [] });

    renderPage();
    const overflowSummary = (await screen.findByTestId("challenge-ongoing-more-disclosure")).querySelector("summary");
    const sparkSummary = screen.getByTestId("challenge-spark-disclosure").querySelector("summary");
    expect(overflowSummary?.textContent).toContain("More ongoing challenges");
    expect(overflowSummary?.textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(sparkSummary?.textContent).toContain("Spin 3- or 4-cut story spark");
    expect(sparkSummary?.textContent ?? "").not.toMatch(/[가-힣]/u);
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
