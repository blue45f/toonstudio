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

const BASE_CHALLENGE: ChallengeSummary = {
  id: "c1",
  slug: "challenge-1",
  title: "주간 주제 1",
  theme: "주제 설명 1",
  startsAt: null,
  endsAt: "2026-10-05T00:00:00.000Z",
  state: "ongoing",
  entries: 0,
  createdAt: "2026-09-20T00:00:00.000Z",
};

const MANY_CHALLENGES: readonly ChallengeSummary[] = [1, 2, 3, 4, 5].map((num) => ({
  ...BASE_CHALLENGE,
  id: `c${num}`,
  slug: `challenge-${num}`,
  title: `주간 주제 ${num}`,
  theme: `주제 설명 ${num}`,
}));

function renderChallenges(entry = "/showcase/challenges") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <CreateChallengesPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  creatorClient.listChallenges.mockResolvedValue([...MANY_CHALLENGES]);
  creatorClient.getChallenge.mockImplementation(async (slugOrId: string) => ({
    ...(MANY_CHALLENGES.find((entry) => entry.slug === slugOrId || entry.id === slugOrId) ?? MANY_CHALLENGES[0]!),
    works: [],
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.sessionStorage.clear();
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("CreateChallengesPage overflow disclosure", () => {
  it("더 보기 목록을 연 뒤 더 보기 항목과 첫 화면 3개 항목을 차례로 골라도 더 보기 <details>가 닫히지 않는다", async () => {
    renderChallenges();
    const overflowDetails = (await screen.findByTestId("challenge-ongoing-more-disclosure")) as HTMLDetailsElement;
    expect(overflowDetails.open).toBe(false);

    fireEvent.click(overflowDetails.querySelector("summary")!);
    expect(overflowDetails.open).toBe(true);

    fireEvent.click(within(overflowDetails).getByRole("button", { name: /주간 주제 4/u }));
    expect(screen.getByTestId("challenge-ongoing-more-disclosure")).toBe(overflowDetails);
    expect(overflowDetails.open).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /주간 주제 1/u }));
    expect(screen.getByTestId("challenge-ongoing-more-disclosure")).toBe(overflowDetails);
    expect(overflowDetails.open).toBe(true);

    fireEvent.click(overflowDetails.querySelector("summary")!);
    expect(overflowDetails.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /주간 주제 2/u }));
    expect(overflowDetails.open).toBe(false);
  });

  it("더 보기 챌린지 링크로 진입하면 처음에는 열려 있고 Escape로 닫은 뒤 재렌더링해도 닫힘 상태를 유지한다", async () => {
    renderChallenges("/showcase/challenges?c=challenge-4");
    const overflowDetails = (await screen.findByTestId("challenge-ongoing-more-disclosure")) as HTMLDetailsElement;
    expect(overflowDetails.open).toBe(true);

    const selected = within(overflowDetails).getByRole("button", { name: /주간 주제 4/u });
    selected.focus();
    fireEvent.keyDown(selected, { key: "Escape" });
    expect(overflowDetails.open).toBe(false);
    expect(document.activeElement).toBe(overflowDetails.querySelector("summary"));

    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByTestId("challenge-ongoing-more-disclosure")).toBe(overflowDetails);
    expect(overflowDetails.open).toBe(false);
  });
});
