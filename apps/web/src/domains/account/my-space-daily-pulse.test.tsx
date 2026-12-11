// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { buildMySpaceDailyPulse } from "./my-space-daily-pulse";
import { MySpaceDailyPulseRibbon } from "./MySpaceDailyPulseRibbon";

beforeEach(() => {
  useI18n.getState().setLang("ko");
});

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("my-space-daily-pulse 순수 모델 (가짜 통계 0건)", () => {
  it("신규 게스트(기록 0건)에게는 첫 10분 샘플을 안내하고 3대 영역 모두 솔직하게 기록 없음을 표시한다", () => {
    const pulse = buildMySpaceDailyPulse({
      hydrated: true,
      readsCount: 0,
      ratingsCount: 0,
      collectionsCount: 0,
      recentEntries: [],
      sessionStatus: "unauthenticated",
      activeCategory: "all",
    });

    expect(pulse.topAction.kind).toBe("start-sample");
    expect(pulse.topAction.href).toBe("/production/projects/sample-project/overview");
    // 빈 상태 카드가 같은 샘플을 이미 보여 주므로 두 번째 진입으로 그리지 않는다.
    expect(pulse.topAction.duplicatesContinueCard).toBe(true);
    expect(pulse.totalObservedSignals).toBe(0);
    expect(pulse.recommendedRole).toBe("creator");
    for (const domain of pulse.domains) {
      expect(domain.hasActivity).toBe(false);
      expect(domain.count).toBe(0);
      expect(domain).not.toHaveProperty("barRatio");
      expect(domain).not.toHaveProperty("toneVar");
    }
    expect(pulse.domains.map((domain) => domain.summaryKo)).toEqual([
      "아직 읽은 기록이 없어요",
      "아직 연 창작 화면이 없어요",
      "로그인 전이라 기록은 이 브라우저에만 있어요",
    ]);
  });

  it("최근 스튜디오 방문이 있으면 스튜디오 이어가기를 1순위로, 창작 집중을 추천한다", () => {
    const pulse = buildMySpaceDailyPulse({
      hydrated: true,
      readsCount: 2,
      ratingsCount: 1,
      collectionsCount: 1,
      recentEntries: [
        { id: "studio", href: "/studio/p/proj-1/d/doc-1?resume=latest", visitedAt: 1_760_000_000_000 },
        { id: "market", href: "/market", visitedAt: 1_759_999_000_000 },
      ],
      sessionStatus: "authenticated",
      activeCategory: "creator",
    });

    expect(pulse.topAction.kind).toBe("resume-studio");
    expect(pulse.topAction.href).toBe("/studio/p/proj-1/d/doc-1?resume=latest");
    // 위쪽 이어서 하기 카드와 같은 곳이라 화면에는 다시 그리지 않는다.
    expect(pulse.topAction.duplicatesContinueCard).toBe(true);
    expect(pulse.topAction).not.toHaveProperty("toneVar");
    expect(pulse.recommendedRole).toBe("creator");
    expect(pulse.domains[0].summaryKo).toBe("서재 기록 4건");
    expect(pulse.domains[1].summaryKo).toBe("최근에 연 창작 화면 2곳");
    expect(pulse.domains[1].summaryEn).toBe("2 recent creator screens");
    expect(pulse.domains[1].isActiveFilter).toBe(true);
    expect(pulse.domains[2].summaryKo).toBe("로그인한 계정과 이어져 있어요");
  });

  it("스튜디오 방문 없이 서재 기록만 있으면 서재 확인을 1순위로, 독자 집중을 추천한다", () => {
    const pulse = buildMySpaceDailyPulse({
      hydrated: true,
      readsCount: 3,
      ratingsCount: 0,
      collectionsCount: 2,
      recentEntries: [],
      sessionStatus: "unauthenticated",
      activeCategory: "all",
    });

    expect(pulse.topAction.kind).toBe("check-library");
    expect(pulse.topAction.href).toBe("/library");
    // 서재는 이어서 하기 카드(빈 상태)와 다른 목적지라 한 줄로 남긴다.
    expect(pulse.topAction.duplicatesContinueCard).toBe(false);
    expect(pulse.recommendedRole).toBe("reader");
    expect(pulse.domains[0].isRecommended).toBe(true);
    expect(pulse.domains[0].count).toBe(5);
    expect(pulse.domains[1].summaryKo).toBe("아직 연 창작 화면이 없어요");
  });

  it("로그인 상태이나 기록이 0건이면 계정·AI 점검 모드를 추천하고, 미하이드레이션 상태는 불러오는 중으로 표시한다", () => {
    const signedInEmpty = buildMySpaceDailyPulse({
      hydrated: true,
      readsCount: 0,
      ratingsCount: 0,
      collectionsCount: 0,
      recentEntries: [],
      sessionStatus: "authenticated",
      activeCategory: "all",
    });
    expect(signedInEmpty.recommendedRole).toBe("account");
    expect(signedInEmpty.domains[2].hasActivity).toBe(true);

    const loading = buildMySpaceDailyPulse({
      hydrated: false,
      readsCount: 9,
      ratingsCount: 9,
      collectionsCount: 9,
      recentEntries: [],
      sessionStatus: "loading",
      activeCategory: "all",
    });
    expect(loading.domains[0].count).toBe(0);
    expect(loading.domains[0].summaryKo).toBe("불러오는 중");
  });
});

describe("my-space-daily-pulse 문구 (내부어·순위 표시 없음)", () => {
  const cases = [
    { hydrated: true, readsCount: 0, ratingsCount: 0, collectionsCount: 0, recentEntries: [], sessionStatus: "unauthenticated" },
    { hydrated: true, readsCount: 1, ratingsCount: 0, collectionsCount: 0, recentEntries: [], sessionStatus: "authenticated" },
    {
      hydrated: true,
      readsCount: 0,
      ratingsCount: 0,
      collectionsCount: 0,
      recentEntries: [{ id: "studio" as const, href: "/studio", visitedAt: 1_760_000_000_000 }],
      sessionStatus: "unauthenticated",
    },
    {
      hydrated: true,
      readsCount: 0,
      ratingsCount: 0,
      collectionsCount: 0,
      recentEntries: [{ id: "ranking" as const, href: "/ranking", visitedAt: 1_760_000_000_000 }],
      sessionStatus: "loading",
    },
  ];

  it.each(cases)("순위 표시·로컬·'지금 시작' 같은 내부어 없이 사실 문장으로 쓴다 (%#)", (input) => {
    const pulse = buildMySpaceDailyPulse({ ...input, activeCategory: "all" });
    const strings = [
      pulse.topAction.titleKo, pulse.topAction.detailKo, pulse.topAction.ctaKo,
      pulse.topAction.titleEn, pulse.topAction.detailEn, pulse.topAction.ctaEn,
      pulse.recommendedReasonKo, pulse.recommendedReasonEn,
      ...pulse.domains.flatMap((domain) => [domain.summaryKo, domain.summaryEn, domain.hintKo, domain.hintEn, domain.modeLabelKo]),
    ].join("\n");
    expect(strings).not.toMatch(/1순위|로컬|지금 시작|창작 이동|집중|Next ·|stops|Start now/u);
  });

  it("영어 수량은 단수·복수를 맞춘다", () => {
    const single = buildMySpaceDailyPulse({
      hydrated: true,
      readsCount: 1,
      ratingsCount: 0,
      collectionsCount: 0,
      recentEntries: [{ id: "market", href: "/market", visitedAt: 1_760_000_000_000 }],
      sessionStatus: "unauthenticated",
      activeCategory: "all",
    });
    expect(single.domains[0].summaryEn).toBe("1 library record");
    expect(single.domains[0].hintEn).toBe("1 read · 0 ratings · 0 lists");
    expect(single.domains[1].summaryEn).toBe("1 recent creator screen");
  });
});

describe("MySpaceDailyPulseRibbon UI", () => {
  it("3개 1탭 모드 버튼(44px 터치 타깃)이 역할 필터 전환과 재클릭 해제(all)를 수행한다", () => {
    const onSelectCategory = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <MySpaceDailyPulseRibbon
          hydrated
          readsCount={0}
          ratingsCount={0}
          collectionsCount={0}
          recentEntries={[]}
          sessionStatus="unauthenticated"
          activeCategory="all"
          onSelectCategory={onSelectCategory}
        />
      </MemoryRouter>,
    );

    const readerBtn = screen.getByTestId("my-space-pulse-mode-reader");
    const creatorBtn = screen.getByTestId("my-space-pulse-mode-creator");
    const accountBtn = screen.getByTestId("my-space-pulse-mode-account");

    for (const button of [readerBtn, creatorBtn, accountBtn]) {
      expect(button.className).toContain("min-h-11");
      expect(button.getAttribute("aria-pressed")).toBe("false");
    }

    // 샘플 열기는 위쪽 빈 상태 카드가 이미 보여 주므로 이 목록에는 다시 나오지 않는다.
    expect(screen.queryByTestId("my-space-pulse-top-cta")).toBeNull();
    expect(screen.getByRole("heading", { name: "내 기록" })).toBeTruthy();

    fireEvent.click(readerBtn);
    expect(onSelectCategory).toHaveBeenLastCalledWith("reader");

    rerender(
      <MemoryRouter>
        <MySpaceDailyPulseRibbon
          hydrated
          readsCount={0}
          ratingsCount={0}
          collectionsCount={0}
          recentEntries={[]}
          sessionStatus="unauthenticated"
          activeCategory="reader"
          onSelectCategory={onSelectCategory}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("my-space-pulse-mode-reader").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("my-space-pulse-mode-reader"));
    expect(onSelectCategory).toHaveBeenLastCalledWith("all");
  });

  it("이어서 하기 카드와 다른 목적지(서재)일 때만 다음 행동 줄을 보여 준다", () => {
    render(
      <MemoryRouter>
        <MySpaceDailyPulseRibbon
          hydrated
          readsCount={3}
          ratingsCount={0}
          collectionsCount={1}
          recentEntries={[]}
          sessionStatus="unauthenticated"
          activeCategory="all"
          onSelectCategory={vi.fn()}
        />
      </MemoryRouter>,
    );
    const cta = screen.getByTestId("my-space-pulse-top-cta");
    expect(cta.getAttribute("href")).toBe("/library");
    expect(cta.className).toContain("min-h-11");
    expect(cta.textContent).toContain("서재 열기");
  });

  it("바깥 카드·색 머리선 없이 구분선으로 나뉘고, 안쪽 줄은 테두리 카드가 아니다", () => {
    render(
      <MemoryRouter>
        <MySpaceDailyPulseRibbon
          hydrated
          readsCount={0}
          ratingsCount={0}
          collectionsCount={0}
          recentEntries={[{ id: "studio", href: "/studio", visitedAt: 1_760_000_000_000 }]}
          sessionStatus="unauthenticated"
          activeCategory="all"
          onSelectCategory={vi.fn()}
        />
      </MemoryRouter>,
    );
    const ribbon = screen.getByTestId("my-space-daily-pulse-ribbon");
    expect(ribbon.className).toContain("border-t");
    expect(ribbon.className).not.toMatch(/\brounded-|daily-pulse-ribbon/u);
    expect(ribbon.className).not.toMatch(/(?:^|\s)border(?:\s|$)/u);
    for (const role of ["reader", "creator", "account"] as const) {
      expect(screen.getByTestId(`my-space-pulse-mode-${role}`).className).not.toMatch(/(?:^|\s)border(?:\s|$)/u);
    }
    // 같은 곳으로 가는 두 번째 이어서 하기 단추가 없다.
    expect(screen.queryByTestId("my-space-pulse-top-cta")).toBeNull();
    expect(ribbon.querySelectorAll("a")).toHaveLength(0);
  });

  it("영문 로케일(en)에서 한글이 누출되지 않는다", () => {
    useI18n.getState().setLang("en");
    render(
      <MemoryRouter>
        <MySpaceDailyPulseRibbon
          hydrated
          readsCount={2}
          ratingsCount={1}
          collectionsCount={1}
          recentEntries={[{ id: "studio", href: "/studio/p/p1/d/d1?resume=latest", visitedAt: 1_760_000_000_000 }]}
          sessionStatus="authenticated"
          activeCategory="all"
          onSelectCategory={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("my-space-daily-pulse-ribbon").textContent).not.toMatch(/[가-힣]/u);
  });
});
